/**
 * 도트 렌더(개발자 스위치, 맥만) — 엔진이 그린 그림은 그대로 두고, 화면에 나가기 직전 래스터만 도트 아트처럼 바꾼다.
 *
 * 길: 엔진이 '도트 한 칸 = 한 픽셀'인 작은 그림(DPR = 1/dot)으로 그린다 → 알파 정리(불투명은 컷, 원래 반투명인 면은 6단의 납작한 반투명 면) → 윤곽선(1칸)
 * → 화면 캔버스에 1:1 로 옮기고, CSS(image-rendering: pixelated)가 정수배로 키운다. 색을 박아 두지 않는다 — 털색·무늬·옷·포인트색은
 * 엔진이 그린 그대로 따라오고, 여기선 픽셀의 밝기·알파·이웃만 본다.
 * 같은 길을 엔진 밖 층(창문·가구·선물 정지 그림·엔진의 벽 층)도 createDot 으로 탄다(pixel-layer).
 * 토글 둘(모두 기본 꺼짐): keep 색 보존 톤(밝기를 세 단계로 끊되 곱해서 색 비율을 지킨다) ·
 * sharp 선명(섞인 중간색만 정리 — 경계의 1~2칸 번짐이 이웃한 두 색 사이의 탁한 색이면 그 칸만 둘 중 한 색으로. 눈처럼 작고 얇은 부분의 고유 색은 안 건드린다).
 * 꺼져 있으면(setPixel(null)) 이 모듈은 불리지도 않는다 — 버퍼·리스너·프레임당 일 0.
 */

/** 도트 한 칸의 CSS px — 작게·보통·크게(보통이 기본). 마당 기본 크기(0.8배)에서 서 있는 고양이 키가 약 51·35·26 칸(방은 49·33·25, 윤곽선 포함) — 4px 는 얼굴이 작아 눈을 4칸(눈동자 2×2칸 + 홍채 한 칸 고리)까지 줄이고 두 눈을 한 칸 틈이 남게 벌린다 */
export const DOT_CSS = [2, 3, 4];

/**
 * 도트 한 칸(CSS px). 기기 픽셀의 정수배로 맞춘다: 레티나(2배)에선 4·6·8 기기 픽셀, 1배에선 2·3·4 — 반 칸 어긋나면 칸 너비가 들쭉날쭉해진다
 */
export function dotSize(level, dpr) {
  const css = DOT_CSS[level] ?? DOT_CSS[1], r = dpr || 1;
  return Math.max(1, Math.round(css * r)) / r;
}

export const STEPS = 6;       // 반투명 단계: 비움(0)과 불투명(255) 사이를 6등분 — 알파 1/6..5/6 다섯 단이 반투명 면, 양 끝이 비움·불투명(사용자 결정 2026-12-18)
export const LVA = Array.from({ length: STEPS + 1 }, (_, k) => Math.round((k * 255) / STEPS)); // 단 → 알파(0..255)
const OPQ = ((STEPS - 0.5) * 255) / STEPS; // 이 이상은 불투명(맨 위 단과의 가운데)
const FAINT = 21;      // 옅은 면(그림자·입자 꼬리)의 아래 끝: 맨 아래 단(1/6)의 반 미만(알파 0.08 미만)은 비운다
const EDGE = 96;       // 반투명 면 곁이 아닌 옅은 가장자리 칸(불투명 실루엣의 안티앨리어싱·가는 선): 이 이상이면 꽉 채우고 아니면 비운다 — 가장자리가 또렷하게
const LV_HYST = 0.15;  // 단 경계 히스테리시스(단 간격의 비율): 지난 프레임의 단에서 이만큼 더 벗어나야 바뀐다 — 알파가 조금씩 변해도 경계 칸이 오락가락하지 않게
const KEEP_FRAC = 0.5; // 반투명 면 가장자리 칸을 남기는 기준: 면 알파의 이 비율 이상(= 칸의 절반 이상이 덮임)
const KEEP_HYST = 0.15; // 위 기준의 히스테리시스(지난 프레임에 남겼으면 기준을 이만큼 낮추고, 안 남겼으면 높인다)
const LV_BODY = 3;     // 윤곽선을 두르는 반투명 몸의 가장 옅은 단(알파 0.5 이상) — 그보다 옅은 건 그림자·입자 꼬리라 윤곽선이 없다. 윤곽 세기는 단에 비례
const TONE_STEP = 0.1; // 톤 한 단계: 밝기의 제곱근(지각 밝기에 가깝다) 0.1 — 한 재질의 명암이 두세 단으로 끊긴다(색 보존 톤)
const TONE_FLOOR = 0.27; // 가장 어두운 톤: 완전 검정보다 살짝 위 — 검은 털이 윤곽선과 구분된다
const OUTLINE_K = 0.4; // 윤곽선 = 이웃 부위 색 × 이 값
const KEEP_MAX = 3;    // 색 보존 톤이 한 번에 곱하는 가장 큰 값(아주 어두운 색의 잡티를 키우지 않게)

/**
 * 칸의 종류(알파로만): 평평한 반투명 칸 = 알파가 FAINT~OPQ 사이이고 가로 이웃 하나·세로 이웃 하나가 거의 같은 알파(±FLAT_TOL)다 — 그림자·페이드 중인 물건 안쪽·입자 꼬리의 완만한 띠.
 * 불투명 실루엣의 안티앨리어싱 가장자리(한쪽 이웃은 짙고 반대쪽은 빔)는 어느 한 방향에 비슷한 이웃이 없어 평평하지 않다. 불투명 = OPQ 이상
 */
const FLAT_TOL = 14;
const K_FLAT = 1, K_OPQ = 2;
let kind = new Uint8Array(0);
/** 칸 종류 표(kind)를 만든다 — 원래 알파로, 알파를 바꾸기 전에 불러야 한다 */
function kindMask(d, w, h) {
  const n = w * h;
  if (kind.length < n) kind = new Uint8Array(n);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const a = d[p * 4 + 3];
      if (a >= OPQ) { kind[p] = K_OPQ; continue; }
      if (a < FAINT) { kind[p] = 0; continue; }
      const hs = (x > 0 && Math.abs(d[(p - 1) * 4 + 3] - a) <= FLAT_TOL) || (x < w - 1 && Math.abs(d[(p + 1) * 4 + 3] - a) <= FLAT_TOL);
      const vs = (y > 0 && Math.abs(d[(p - w) * 4 + 3] - a) <= FLAT_TOL) || (y < h - 1 && Math.abs(d[(p + w) * 4 + 3] - a) <= FLAT_TOL);
      kind[p] = hs && vs ? K_FLAT : 0;
    }
  }
}
/**
 * 반투명 면의 크기 배율 0..1: 실효 알파(0..1)가 맨 아래 단 밑으로 내려가면 면이 한 번에 사라지지 않고 크기가 졸아든다(나올 땐 거꾸로).
 * 반투명이 6단뿐이라 그림자처럼 옅은 면은 1~2단이고, 단 하나가 사라지는 건 곧 면 전체가 사라지는 것이라서 — 알파 DISSOLVE_ZERO 에서 0, 그보다 DISSOLVE_SPAN 위에서 1
 */
const DISSOLVE_ZERO = 0.075, DISSOLVE_SPAN = 0.07; // FAINT(알파 0.082)에서 거의 0 이라 비움 직전엔 한 칸도 안 남는다
export const dissolve = (alpha) => { const t = Math.min(1, Math.max(0, (alpha - DISSOLVE_ZERO) / DISSOLVE_SPAN)); return t * t * (3 - 2 * t); };
/** 알파 → 반투명 단(1..STEPS-1). prev: 지난 프레임에 이 칸이 있던 단(0 = 없었다) — 경계에서 LV_HYST 만큼 더 벗어나야 바뀐다 */
const levelOf = (a, prev) => {
  const r = (a * STEPS) / 255;
  if (prev && Math.abs(r - prev) < 0.5 + LV_HYST) return prev;
  const l = Math.round(r);
  return l < 1 ? 1 : l > STEPS - 1 ? STEPS - 1 : l;
};

/** 톤을 끊은 목표 밝기(0..255) */
const toneOf = (y) => { const q = Math.max(TONE_FLOOR, Math.round(Math.sqrt(y / 255) / TONE_STEP) * TONE_STEP); return q * q * 255; };
/** 0..255 밝기 → 곱할 값(색 보존 톤). 거의 검정(밝기 4 미만)은 곱할 수 없어 0 — 바닥 톤까지 올려 준다 */
const TONE_F = (() => { const t = new Float32Array(256); for (let y = 4; y < 256; y++) t[y] = Math.min(KEEP_MAX, toneOf(y) / y); return t; })();

/* ---------- 지각 균등 색 거리(Lab) ---------- */
const LIN = (() => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; } return t; })();
const LF = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
/** sRGB(0..255 정수) → Lab. out = [L, a, b] */
export function labOf(r, g, b, out) {
  const lr = LIN[r], lg = LIN[g], lb = LIN[b];
  const fx = LF((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047), fy = LF(0.2126 * lr + 0.7152 * lg + 0.0722 * lb), fz = LF((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883);
  out[0] = 116 * fy - 16; out[1] = 500 * (fx - fy); out[2] = 200 * (fy - fz);
}

/**
 * 섞인 중간색 정리(선명): 칠한 칸의 색이 이웃한 두 색 A·B 사이의 중간 값(A–B 선분 위, 둘 다에서 충분히 멂)이면 — 경계 한두 칸의 안티앨리어싱 번짐 — 그 칸만
 * 둘 중 한 색으로 맞춘다. 더 가까운 쪽, 비슷하면 채도가 높은 쪽(코 분홍이 검정에 먹히지 않게). A·B 는 '안정된 색'(비슷한 색의 이웃이 하나라도 있는 칸 —
 * 면·굵은 선의 색)만 센다: 완만하게 이어지는 명암 띠는 칸마다 색이 달라 안정된 색이 없으니 안 건드리고, 경계를 따라 같은 번짐이 이어지는 띠(번짐 칸끼리 비슷)는 잡는다.
 * 두 색 사이에 놓이지 않은 고유 색(하이라이트·한 점)도 안 건드린다. 이웃을 읽은 뒤에 한꺼번에 바꿔 번지는 순서가 없다.
 * zones: 호스트가 정리에서 뺄 원들([중심 x, 중심 y, 반지름(칸)]) — 눈은 홍채·눈 고리·눈동자가 한두 칸 두께라 번진 띠와 구별이 안 돼, 그린 그대로 둔다.
 * (눈 홍채색을 고유 색으로 끌어다 맞추던 방식은 털 무늬·눈 고리까지 노랗게 번지게 해 뺐다)
 * 처리 순서: 알파 컷·톤 뒤, 홀로 남은 점 지우기·윤곽선 앞 — 반투명 면(mask 3)은 이웃으로도 대상으로도 안 센다. 문턱(ΔE76)은 1~2칸 폭의 번짐만 잡게:
 */
const BLEND = { near: 10, span: 40, perp: 10, t0: 0.2, t1: 0.8, tie: 5 };
let labL = new Float32Array(0), labA = new Float32Array(0), labB = new Float32Array(0), stable = new Uint8Array(0), differs = new Uint8Array(0), fixAt = new Int32Array(0), fixRGB = new Uint8Array(0);
const NBX = [-1, 0, 1, -1, 1, -1, 0, 1], NBY = [-1, -1, -1, 0, 0, 1, 1, 1], FWX = [1, -1, 0, 1], FWY = [0, 1, 1, 1];
const nbBuf = new Int32Array(8), labTmp = [0, 0, 0];
/** 점 (l,a,b) 가 선분 (li,ai,bi)–(lj,aj,bj) 위(t0..t1 사이)에서 perp 안에 있으면 그 수직 오차, 아니면 -1 (선분이 span 보다 짧아도 -1) */
function segErr(l, a, b, li, ai, bi, lj, aj, bj, perp) {
  const vx = lj - li, vy = aj - ai, vz = bj - bi, ll = vx * vx + vy * vy + vz * vz;
  if (ll < BLEND.span * BLEND.span) return -1;
  const t = ((l - li) * vx + (a - ai) * vy + (b - bi) * vz) / ll;
  if (t < BLEND.t0 || t > BLEND.t1) return -1;
  const ex = l - (li + t * vx), ey = a - (ai + t * vy), ez = b - (bi + t * vz), e = Math.sqrt(ex * ex + ey * ey + ez * ez);
  return e < perp ? e : -1;
}
/** (x, y) 가 zones([중심 x, 중심 y, 반지름]들) 중 한 원 안인가 */
const inZones = (zones, x, y) => { for (const z of zones) { const dx = x - z[0], dy = y - z[1], r = z[2] + 0.5; if (dx * dx + dy * dy <= r * r) return true; } return false; };
export function cleanBlend(d, mask, w, h, zones) {
  const n = w * h, { near, tie } = BLEND, near2 = near * near;
  if (labL.length < n) { labL = new Float32Array(n); labA = new Float32Array(n); labB = new Float32Array(n); stable = new Uint8Array(n); differs = new Uint8Array(n); fixAt = new Int32Array(n); fixRGB = new Uint8Array(n * 3); }
    let pr = -1, pg = -1, pb = -1; // 앞 칸과 같은 색이면 Lab 을 다시 안 구한다(면)
  for (let p = 0; p < n; p++) {
    if (mask[p] !== 1) continue;
    const r = d[p * 4], g = d[p * 4 + 1], bl = d[p * 4 + 2];
    if (r === pr && g === pg && bl === pb) { labL[p] = labTmp[0]; labA[p] = labTmp[1]; labB[p] = labTmp[2]; continue; }
    labOf(r, g, bl, labTmp); labL[p] = labTmp[0]; labA[p] = labTmp[1]; labB[p] = labTmp[2]; pr = r; pg = g; pb = bl;
  }
  // 안정된 색: 비슷한 색의 이웃이 하나라도 있다. differs: 다른 색의 이웃도 있다(없으면 면·완만한 명암 안쪽 — 아래에서 바로 건너뛴다). 이웃 쌍은 앞쪽 네 방향만 한 번씩 보고 양쪽에 적는다
  stable.fill(0, 0, n); differs.fill(0, 0, n);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p] !== 1) continue;
      const l = labL[p], a = labA[p], b = labB[p];
      for (let k = 0; k < 4; k++) {
        const xx = x + FWX[k], yy = y + FWY[k];
        if (xx < 0 || yy >= h || xx >= w) continue;
        const q = yy * w + xx;
        if (mask[q] !== 1) continue;
        const dl = labL[q] - l, da = labA[q] - a, db = labB[q] - b;
        if (dl * dl + da * da + db * db < near2) stable[p] = stable[q] = 1; else differs[p] = differs[q] = 1;
      }
    }
  }
  let nf = 0;
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (!differs[p]) continue; // 모든 이웃이 비슷하거나 칠한 이웃이 없다 — A·B 후보가 없다
      if (zones && inZones(zones, x + 0.5, y + 0.5)) continue; // 눈 안(zones)은 그린 그대로 — 홍채·눈 고리·눈동자 경계는 얇아도 진짜 색이다
      const l = labL[p], a = labA[p], b = labB[p];
      let cnt = 0;
      for (let k = 0; k < 8; k++) {
        const xx = x + NBX[k], yy = y + NBY[k];
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (mask[q] !== 1 || !stable[q]) continue;
        const dl = labL[q] - l, da = labA[q] - a, db = labB[q] - b;
        if (dl * dl + da * da + db * db >= near2) nbBuf[cnt++] = q; // 안정된 색이고 이 칸과 다른 이웃만 A·B 후보
      }
      if (cnt < 1) continue;
      // 후보 끝점: 안정된 이웃 칸 둘. 둘 사이의 사이값이면 둘 중 하나로
      let bp = BLEND.perp, bi = -1, bj = -1; // 끝점 이웃 칸 둘(오차가 가장 작은 쌍)
      for (let i = 0; i < cnt; i++) {
        const qi = nbBuf[i];
        for (let j = i + 1; j < cnt; j++) { const qj = nbBuf[j], e = segErr(l, a, b, labL[qi], labA[qi], labB[qi], labL[qj], labA[qj], labB[qj], bp); if (e >= 0) { bp = e; bi = qi; bj = qj; } }
      }
      if (bi < 0) continue; // 두 색 사이에 놓이지 않은 고유 색
      // 어느 쪽으로: 더 가까운 쪽, 비슷하면 채도 높은 쪽(경계 한두 칸 번짐이라 색 왜곡이 작다)
      const di = Math.hypot(l - labL[bi], a - labA[bi], b - labB[bi]), dj = Math.hypot(l - labL[bj], a - labA[bj], b - labB[bj]);
      const pickI = Math.abs(di - dj) <= tie ? Math.hypot(labA[bi], labB[bi]) >= Math.hypot(labA[bj], labB[bj]) : di < dj;
      const q = pickI ? bi : bj;
      fixAt[nf] = p; fixRGB[nf * 3] = d[q * 4]; fixRGB[nf * 3 + 1] = d[q * 4 + 1]; fixRGB[nf * 3 + 2] = d[q * 4 + 2]; nf++;
    }
  }
  for (let k = 0; k < nf; k++) { const i = fixAt[k] * 4; d[i] = fixRGB[k * 3]; d[i + 1] = fixRGB[k * 3 + 1]; d[i + 2] = fixRGB[k * 3 + 2]; }
  return nf;
}

let mask = new Uint8Array(0), inner = new Int32Array(0), lvl = new Uint8Array(0), pend = new Int32Array(0);
const NB4X = [0, -1, 1, 0], NB4Y = [-1, 0, 0, 1]; // 위·왼·오른·아래

/** 색 보존 톤 한 칸(i = 데이터 인덱스): 밝기를 단계로 끊되 곱해서 세 색의 비율을 지킨다 */
function toneCell(d, i) {
  const yy = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0, f = TONE_F[yy];
  if (f) { d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; } // Uint8ClampedArray 가 0..255 로 자른다
  else { const dy = Math.round(toneOf(yy) - yy); d[i] += dy; d[i + 1] += dy; d[i + 2] += dy; } // 거의 검정: 곱할 수 없다 — 바닥 톤으로 올린다
}

/**
 * 한 프레임의 픽셀을 도트로. d: ImageData.data(RGBA, 곱해지지 않은 색), o: { outline, keep, sharp, mem },
 * 이웃을 보는 윤곽선은 톤·섞인 색 정리를 거친 색을 쓴다.
 * mem: 지난 프레임의 반투명 단을 기억하는 곳({ lv, w, h } — createDot 이 쥔다). 없으면 매 프레임 알파만 본다
 */
export function dotPass(d, w, h, o) {
  const n = w * h, mem = o.mem;
  if (mask.length < n) { mask = new Uint8Array(n); lvl = new Uint8Array(n); pend = new Int32Array(n); }
  if (mem && (mem.w !== w || mem.h !== h)) { mem.lv = new Uint8Array(n); mem.w = w; mem.h = h; }
  const prevLv = mem ? mem.lv : null;
  kindMask(d, w, h);
  // 1) 알파 정리. mask: 1 불투명 · 0 빔 · 2 윤곽선 · 3 반투명 면(칸마다 lvl 단의 알파 한 값 — 점을 찍지 않고 납작하게. 이웃을 볼 땐 1 만 센다)
  //  · 불투명(OPQ 이상) → 꽉 채움.
  //  · 평평한 반투명 칸 → 알파를 STEPS 단으로 끊은 면(그림자·페이드 중인 물건 안쪽·입자 꼬리).
  //  · 그 밖의 옅은 칸(실루엣 가장자리): 불투명 칸 곁이면 예전 그대로(EDGE 이상 꽉 채움·아니면 비움 — 불투명한 것의 가장자리는 또렷하게),
  //    아니고 평평한 반투명 면 곁이면 그 면의 단으로 — 칸의 절반 이상이 덮였을 때만(면이 칸 모양으로 또렷하게 끝난다), 둘 다 아니면(가는 선) 예전 그대로.
  let np = 0;
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++, i += 4) {
      const a = d[i + 3], k = kind[p];
      lvl[p] = 0;
      if (k === K_OPQ) { mask[p] = 1; d[i + 3] = 255; if (o.keep) toneCell(d, i); if (prevLv) prevLv[p] = 0; continue; }
      if (k === K_FLAT) {
        const l = levelOf(a, prevLv ? prevLv[p] : 0);
        mask[p] = 3; lvl[p] = l; d[i + 3] = LVA[l]; if (o.keep) toneCell(d, i); if (prevLv) prevLv[p] = l; continue;
      }
      if (a < 8) { mask[p] = 0; d[i + 3] = 0; if (prevLv) prevLv[p] = 0; continue; }
      mask[p] = 255; pend[np++] = p; // 가장자리 후보 — 이웃 칸이 다 정해진 뒤에 정한다
    }
  }
  for (let q = 0; q < np; q++) {
    const p = pend[q], i = p * 4, a = d[i + 3], x = p % w, y = (p - x) / w;
    let nOpq = 0, top = 0;
    for (let m = 0; m < 4; m++) {
      const xx = x + NB4X[m], yy = y + NB4Y[m];
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const kk = kind[yy * w + xx];
      if (kk === K_OPQ) nOpq++; else if (kk === K_FLAT && lvl[yy * w + xx] > top) top = lvl[yy * w + xx];
    }
    let l = 0, on = 0;
    if (!nOpq && top) { // 평평한 반투명 면의 가장자리: 그 면의 단으로, 칸의 절반 이상이 덮였을 때만
      const was = prevLv ? prevLv[p] : 0, need = LVA[top] * KEEP_FRAC * (was ? 1 - KEEP_HYST : 1 + KEEP_HYST);
      if (a >= need) { l = top; on = 1; }
    } else if (a >= EDGE) on = 2; // 불투명 실루엣 가장자리·가는 선: 꽉 채운다
    if (on === 1) { mask[p] = 3; lvl[p] = l; d[i + 3] = LVA[l]; if (o.keep) toneCell(d, i); }
    else if (on === 2) { mask[p] = 1; d[i + 3] = 255; if (o.keep) toneCell(d, i); }
    else { mask[p] = 0; d[i + 3] = 0; }
    if (prevLv) prevLv[p] = on === 1 ? l : 0;
  }
  // 2) 섞인 중간색 정리(sharp): 경계 한두 칸의 탁한 색을 이웃한 두 색 중 하나로(윤곽선·반투명 면보다 먼저 — 윤곽선은 정리된 색에서 만든다)
  if (o.sharp) cleanBlend(d, mask, w, h, o.zones);
  // 3) 홀로 남은 점 지우기(가는 수염·반짝이가 알파 컷에서 한 칸만 살아남은 것) — 위·아래·왼·오른쪽에 칠한 칸이 하나도 없는 칸
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p] !== 1) continue;
      if ((y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w]) || (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1])) continue;
      mask[p] = 0; d[p * 4 + 3] = 0;
    }
  }
  // 4) 윤곽선(켜면): 칸 단위로 선명하게(평균·블러 없이). 위·왼쪽 가장자리는 안쪽(칠한 칸을 어둡게), 아래·오른쪽은 바깥(빈 칸에 한 줄 덧붙임) —
  //  한쪽만 커져 총 한 칸이고, 아래·오른쪽이 두꺼워 입체감이 남는다(사용자 결정 2026-12-18: 안쪽·바깥 대신 이 중간 하나로 고정, 켬/끔 스위치만).
  //  한 칸 두께의 선·끝(수염·귀 끝: 마주 보는 두 쪽이 비었거나 세 쪽 이상이 빈 칸)은 안쪽 윤곽색이 되지 않고 원래 색 그대로. 몸 안쪽 경계(눈·무늬)는 안 건드린다.
  //  몸 = 불투명 칸 + 반투명 면 중 LV_BODY 단 이상(페이드 중인 물건). 반투명 몸의 윤곽은 단에 비례해 옅다 — 안쪽 어둡기는 단 비율만큼만, 바깥 한 줄은 그 몸의 알파로(끝에 가서 한꺼번에 튀지 않게).
  //  그림자 같은 옅은 면(LV_BODY 미만)엔 윤곽선이 없다. 바깥 한 줄은 빈 칸과 몸보다 옅은 반투명 칸(발밑 그림자) 위에 얹는다
  if (!o.outline) return;
  if (inner.length < n) inner = new Int32Array(n);
  const solid = (q) => mask[q] === 1 || (mask[q] === 3 && lvl[q] >= LV_BODY);
  const strength = (q) => (mask[q] === 1 ? 1 : (lvl[q] - LV_BODY + 1) / (STEPS - LV_BODY));
  let ni = 0; // 안쪽으로 어둡게 할 칸 목록 — 바깥 한 줄을 붙이기 전의 몸 모양으로 정한다
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (!solid(p)) continue;
      const up = y > 0 && !solid(p - w), dn = y < h - 1 && !solid(p + w), lf = x > 0 && !solid(p - 1), rt = x < w - 1 && !solid(p + 1);
      if (!(up || lf)) continue; // 몸 안쪽·아래·오른쪽 가장자리는 안쪽 윤곽 대상이 아니다
      if ((up && dn) || (lf && rt) || up + dn + lf + rt >= 3) continue; // 한 칸 두께의 선·끝: 원래 색
      inner[ni++] = p;
    }
  }
  for (let y = 0, p = 0; y < h; y++) { // 바깥 한 줄: 위·왼쪽 이웃(몸의 아래·오른쪽에 붙는다)의 색을 어둡게
    for (let x = 0; x < w; x++, p++) {
      const m = mask[p];
      if (m === 1 || m === 2) continue;
      if (m === 3 && lvl[p] >= LV_BODY) continue;
      let r = 0, g = 0, b = 0, c = 0, al = 0;
      if (y > 0 && solid(p - w)) { const j = (p - w) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; al = Math.max(al, d[j + 3]); }
      if (x > 0 && solid(p - 1)) { const j = (p - 1) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; al = Math.max(al, d[j + 3]); }
      if (!c) continue;
      const i = p * 4;
      if (m === 3 && d[i + 3] >= al) continue; // 이미 이 줄보다 짙은 반투명 칸
      const k = OUTLINE_K / c;
      d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k; d[i + 3] = al;
      mask[p] = 2; lvl[p] = 0;
    }
  }
  for (let q = 0; q < ni; q++) { // 안쪽: 바깥 한 줄의 색을 읽은 뒤에 어둡게(원래 색을 읽도록). 반투명 몸은 단에 비례해
    const j = inner[q], i = j * 4, f = 1 - (1 - OUTLINE_K) * strength(j);
    d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
  }
}

/**
 * 받아 둔 그림들의 자리를 정한다: 버퍼 좌표의 사각형(변환 m 을 거친 네 꼭짓점)에 가운데가 드는 칸을 비우고(알파 0) 그림을 기기 해상도로 그 칸에 얹는다.
 * 안 돌아간 사각형(보통)은 칸 경계로 어림해 그 칸 사각형 그대로(틈·겹침 없이 — 그림이 반 칸 안쪽에서 늘거나 줄 뿐), 돌아가거나 기울었으면(흔들림) 칸 가운데가
 * 사각형 안인 칸들로 오려 낸다
 */
function placePictures(data, w, h, pics, show, sx, sy) {
  for (const p of pics) {
    const { m } = p, hw = p.w / 2, hh = p.h / 2, pt = (u, v) => [m.a * u + m.c * v + m.e, m.b * u + m.d * v + m.f];
    const q = [pt(p.x - hw, p.y - hh), pt(p.x + hw, p.y - hh), pt(p.x + hw, p.y + hh), pt(p.x - hw, p.y + hh)];
    const xs = q.map((c) => c[0]), ys = q.map((c) => c[1]);
    const flat = Math.abs(m.b) < 1e-4 && Math.abs(m.c) < 1e-4;
    if (flat) { // 칸 경계로 어림: 가장 가까운 칸 경계
      const x0 = Math.max(0, Math.round(Math.min(...xs))), x1 = Math.min(w, Math.round(Math.max(...xs))), y0 = Math.max(0, Math.round(Math.min(...ys))), y1 = Math.min(h, Math.round(Math.max(...ys)));
      if (x1 <= x0 || y1 <= y0) continue;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[(y * w + x) * 4 + 3] = 0;
      show.save(); show.setTransform(sx, 0, 0, sy, 0, 0); show.imageSmoothingEnabled = true; show.imageSmoothingQuality = "high";
      show.drawImage(p.im, x0, y0, x1 - x0, y1 - y0); show.restore();
      continue;
    }
    const cx0 = Math.max(0, Math.floor(Math.min(...xs)) - 1), cx1 = Math.min(w, Math.ceil(Math.max(...xs)) + 1), cy0 = Math.max(0, Math.floor(Math.min(...ys)) - 1), cy1 = Math.min(h, Math.ceil(Math.max(...ys)) + 1);
    // 기울었다: 가운데가 사각형 안인 칸만 비우고, 그 칸들의 줄 구간으로 오려 낸 안에 그림을 변환 그대로(반 칸 키워) 얹는다
    const inside = (cx, cy) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (cy - a[1]) - (b[1] - a[1]) * (cx - a[0]); if (c !== 0) { if (s && s !== Math.sign(c)) return false; s = Math.sign(c); } } return true; };
    show.save(); show.setTransform(sx, 0, 0, sy, 0, 0); show.beginPath();
    for (let y = cy0; y < cy1; y++) {
      let x = cx0;
      while (x < cx1) {
        if (!inside(x + 0.5, y + 0.5)) { x++; continue; }
        const x0 = x; while (x < cx1 && inside(x + 0.5, y + 0.5)) { data[(y * w + x) * 4 + 3] = 0; x++; }
        show.rect(x0, y, x - x0, 1);
      }
    }
    show.clip(); show.imageSmoothingEnabled = true; show.imageSmoothingQuality = "high";
    show.setTransform(sx * m.a, sy * m.b, sx * m.c, sy * m.d, sx * m.e, sy * m.f);
    const e = 0.75 / Math.hypot(m.a, m.b); // 칸 가장자리까지 덮도록 반 칸 남짓 키운다
    show.drawImage(p.im, p.x - hw - e, p.y - hh - e, p.w + 2 * e, p.h + 2 * e);
    show.restore();
  }
}

/** 엔진 밖 층(createDot 의 layer)이 쓴 시간(ms) 누적 — 엔진이 비용을 알릴 때 한 번에 가져가 층 합계로 보여 준다 */
let layerMs = 0;
export const takeLayerMs = () => { const v = layerMs; layerMs = 0; return v; };

/**
 * 그릴 곳과 화면 캔버스 사이. 그리는 쪽은 begin() 이 준 문맥(ctx — 화면 캔버스를 안 건드려 읽기에 알맞은 소프트웨어 캔버스, buf)에 그리고,
 * end() 가 도트로 바꿔 화면 캔버스(canvas)에 1:1 로 옮긴다.
 * o.layer: 엔진 밖 층(비용을 알리지 않고 layerMs 에 더한다)
 */
export function createDot(canvas, onCost, o0 = {}) {
  const buf = document.createElement("canvas");
  const g = buf.getContext("2d", { willReadFrequently: true });
  const show = canvas.getContext("2d");
  const layer = !!o0.layer;
  // blit: 화면 캔버스(canvas)는 기기 해상도로 호스트가 크기를 정하고, 도트 그림은 따로 낮은 해상도 캔버스(low)에 놓은 뒤 정수배로 키워(보간 없이) 화면 캔버스에 얹는다.
  // 그래서 화면 캔버스 위에 도트가 아닌 것(번지는 빛 — 엔진의 빛 층)을 매끈하게 먼저 깔 수 있다(begin 이 화면 캔버스를 지우고, 그 위에 end 가 도트를 얹는다)
  const low = o0.blit ? document.createElement("canvas") : null, lowG = low && low.getContext("2d");
  let opt = { outline: true }, n = 0, tDraw = 0, tPass = 0, t0 = 0;
  const mem = { lv: null, w: 0, h: 0 }; // 지난 프레임의 반투명 단(dotPass 가 채운다) — 단 경계에서 칸이 오락가락하지 않게
  const pics = []; // 이번 프레임에 받은 그림(picture) — end 가 도트 칸을 비우고 기기 해상도로 얹는다(blit 만)
  return {
    ctx: g, buf, low,
    set(o) { opt = o; n = tDraw = tPass = 0; },
    /** w×h = 도트 칸 수(버퍼도 같은 크기) — 크기를 바꾸면 그림이 지워진다 */
    size(w, h) {
      const t = low || canvas; // blit 이면 도트 그림(low)의 크기 — 화면 캔버스는 호스트 몫
      if (t.width !== w) t.width = w;
      if (t.height !== h) t.height = h;
      if (buf.width !== w) buf.width = w;
      if (buf.height !== h) buf.height = h;
    },
    /**
     * 그림(액자 안의 그림·폴라로이드 사진)은 도트로 안 바꾼다: 그리는 쪽이 (그리는 때의 변환 m, 그림, 가운데 x·y, 폭·높이 — 버퍼 좌표)를 넘기면
     * end 가 그 자리의 도트 칸을 비우고(칸 경계에 맞춰, 틈·겹침 없이) 그 밑 화면 캔버스에 그림을 기기 해상도로 부드럽게 얹는다. blit 일 때만
     */
    picture(m, im, x, y, w, h) { if (low) pics.push({ m: { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f }, im, x, y, w, h }); },
    /** keep: 지우지 않고 이어 그린다(일부만 다시 그리는 층) */
    begin(keep) {
      t0 = performance.now();
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!keep) g.clearRect(0, 0, buf.width, buf.height);
      pics.length = 0;
      if (low) { show.setTransform(1, 0, 0, 1, 0, 0); show.clearRect(0, 0, canvas.width, canvas.height); } // 빛 층도 새로
    },
    end() {
      const t1 = performance.now(), w = (low || canvas).width, h = (low || canvas).height;
      if (w && h && buf.width === w && buf.height === h) {
        const img = g.getImageData(0, 0, w, h);
        dotPass(img.data, w, h, opt.zonesFn ? { ...opt, mem, zones: opt.zonesFn() } : { ...opt, mem });
        if (low) { // 도트 그림을 low 에 놓고, 정수배로(보간 없이) 키워 화면 캔버스에 얹는다
          if (pics.length) placePictures(img.data, w, h, pics, show, canvas.width / w, canvas.height / h); // 그림 자리는 도트를 비우고 그 밑에 그림을 기기 해상도로
          lowG.putImageData(img, 0, 0);
          show.setTransform(1, 0, 0, 1, 0, 0); show.imageSmoothingEnabled = false;
          show.drawImage(low, 0, 0, w, h, 0, 0, canvas.width, canvas.height);
          show.imageSmoothingEnabled = true;
        } else { show.setTransform(1, 0, 0, 1, 0, 0); show.putImageData(img, 0, 0); }
      }
      const t2 = performance.now();
      if (layer) { layerMs += t2 - t0; return; }
      tDraw += t1 - t0; tPass += t2 - t1;
      if (++n === 120) { onCost?.({ draw: tDraw / n, pass: tPass / n, w, h, layers: takeLayerMs() / n }); n = tDraw = tPass = 0; }
    },
  };
}
