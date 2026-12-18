/**
 * 도트 렌더(개발자 스위치, 맥만) — 엔진이 그린 그림은 그대로 두고, 화면에 나가기 직전 래스터만 도트 아트처럼 바꾼다.
 *
 * 길: 엔진이 '도트 한 칸 = 한 픽셀'인 작은 그림(DPR = 1/dot)으로 그린다 → 알파 컷(반투명 없음) → 윤곽선(1칸)
 * → 화면 캔버스에 1:1 로 옮기고, CSS(image-rendering: pixelated)가 정수배로 키운다. 색을 박아 두지 않는다 — 털색·무늬·옷·포인트색은
 * 엔진이 그린 그대로 따라오고, 여기선 픽셀의 밝기·알파·이웃만 본다.
 * 같은 길을 엔진 밖 층(창문·가구·선물 정지 그림·엔진의 벽 층)도 createDot 으로 탄다(pixel-layer).
 * 토글 둘(모두 기본 꺼짐): keep 색 보존 톤(밝기를 세 단계로 끊되 곱해서 색 비율을 지킨다 — 선명일 땐 램프가 대신한다) ·
 * sharp 선명(pixelfx 의 아이디어를 후처리로 — 섞지 않고 고르기: 2배로 그린 뒤 칸마다 가장 많은 색 · 램프 스냅: 털색·포인트색에서 만든
 * 어두움→밝음 램프의 가장 가까운 단계로(톤 단계를 대신한다) · 4×4 베이어 반투명: 옅은 칸을 임계값 표로 찍거나 비운다).
 * 꺼져 있으면(setPixel(null)) 이 모듈은 불리지도 않는다 — 버퍼·리스너·프레임당 일 0.
 */
import { createRamp } from "./pixel-palette.js";

/** 도트 한 칸의 CSS px — 작게·보통·크게. 마당 기본 크기(0.8배)에서 고양이 키가 약 53·43·36 칸 */
export const DOT_CSS = [2, 2.5, 3];

/**
 * 도트 한 칸(CSS px). 기기 픽셀의 정수배로 맞춘다: 레티나(2배)에선 4·5·6 기기 픽셀, 1배에선 2·3·3 — 반 칸 어긋나면 칸 너비가 들쭉날쭉해진다
 */
export function dotSize(level, dpr) {
  const css = DOT_CSS[level] ?? DOT_CSS[1], r = dpr || 1;
  return Math.max(1, Math.round(css * r)) / r;
}

const CUT = 128;       // 알파가 이 이상이면 꽉 채우고 아니면 비운다
const FAINT = 26;      // 옅은 것(그림자·입자 꼬리)의 아래 끝: 알파 0.1 미만은 생략한다
const EDGE = 96;       // 옅지만 평평하지 않은 칸(실루엣 가장자리): 이 이상이면 꽉 채우고 아니면 비운다 — 가장자리가 점선이 되지 않게
const DOT_ALPHA = 102; // 옅은 평평한 칸에 찍는 점의 알파(0.4): 점은 아주 반투명하게 — 진한 체크무늬가 되지 않게. 밀도는 진짜 알파(a / 255)
const TONE_STEP = 0.1; // 톤 한 단계: 밝기의 제곱근(지각 밝기에 가깝다) 0.1 — 한 재질의 명암이 두세 단으로 끊긴다(색 보존 톤)
const TONE_FLOOR = 0.27; // 가장 어두운 톤: 완전 검정보다 살짝 위 — 검은 털이 윤곽선과 구분된다
const OUTLINE_K = 0.4; // 윤곽선 = 이웃 부위 색 × 이 값
const KEEP_MAX = 3;    // 색 보존 톤이 한 번에 곱하는 가장 큰 값(아주 어두운 색의 잡티를 키우지 않게)

/** 4×4 베이어(순서 있는 디더) 임계값 표 — 표준 행렬. 도트 변환의 옅은 칸이 쓰고, 이후 페이드·그림자·입자 효과도 같은 함수를 쓸 수 있게 한 곳에 둔다 */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** 화면 칸 (x, y) 의 디더 임계값(0..1 사이, 칸마다 다르다). 알파 a(0..1)가 이보다 크면 찍는다 — 같은 알파면 칸 자리가 같아 가만히 있는 반투명은 무늬도 가만히 있다 */
export const bayerAt = (x, y) => (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
/** 8×8 베이어(4×4 를 되풀이해 키운 표준 행렬) — 점 무늬가 덜 규칙적이다. 비교용 */
const BAYER8 = (() => { const t = new Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const q = BAYER4[((y & 3) << 2) | (x & 3)], r = (y >> 2) * 2 + (x >> 2); t[y * 8 + x] = 4 * q + [0, 2, 3, 1][r]; } return t; })();
export const bayerAt8 = (x, y) => (BAYER8[((y & 7) << 3) | (x & 7)] + 0.5) / 64;
/** 옅은 칸에 쓰는 베이어: 4×4 (BAYER_SIZE 8 로 바꾸면 8×8) */
const BAYER_SIZE = 4;
const thr = BAYER_SIZE === 8 ? bayerAt8 : bayerAt;

/** 평평한 반투명 칸(옅은 그림자·입자 꼬리): 알파가 0 과 255 사이이고 가로 이웃 하나·세로 이웃 하나가 거의 같은 알파(±FLAT_TOL)다. 실루엣 가장자리(바깥은 0, 안은 짙음)·흐린 가장자리 그림자는 빠진다 */
const FLAT_TOL = 8;
let flat = new Uint8Array(0);
/** 평평한 칸 표를 만들어 돌려준다(원래 알파로 — 알파를 바꾸기 전에 불러야 한다). 평평한 칸이 하나도 없으면 null */
function flatMask(d, w, h) {
  const n = w * h;
  if (flat.length < n) flat = new Uint8Array(n);
  let any = false;
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const a = d[p * 4 + 3];
      if (a < FAINT || a >= CUT) { flat[p] = 0; continue; }
      const hs = (x > 0 && Math.abs(d[(p - 1) * 4 + 3] - a) <= FLAT_TOL) || (x < w - 1 && Math.abs(d[(p + 1) * 4 + 3] - a) <= FLAT_TOL);
      const vs = (y > 0 && Math.abs(d[(p - w) * 4 + 3] - a) <= FLAT_TOL) || (y < h - 1 && Math.abs(d[(p + w) * 4 + 3] - a) <= FLAT_TOL);
      flat[p] = hs && vs ? 1 : 0;
      if (hs && vs) any = true;
    }
  }
  return any ? flat : null;
}

/** 톤을 끊은 목표 밝기(0..255) */
const toneOf = (y) => { const q = Math.max(TONE_FLOOR, Math.round(Math.sqrt(y / 255) / TONE_STEP) * TONE_STEP); return q * q * 255; };
/** 0..255 밝기 → 곱할 값(색 보존 톤). 거의 검정(밝기 4 미만)은 곱할 수 없어 0 — 바닥 톤까지 올려 준다 */
const TONE_F = (() => { const t = new Float32Array(256); for (let y = 4; y < 256; y++) t[y] = Math.min(KEEP_MAX, toneOf(y) / y); return t; })();

let mask = new Uint8Array(0), inner = new Int32Array(0);

/**
 * 한 프레임의 픽셀을 도트로. d: ImageData.data(RGBA, 곱해지지 않은 색), o: { outline, keep, sharp },
 * ramp: createRamp()(sharp 일 때 — 톤 단계 대신), ownRamp: 램프 바탕 색을 층의 지배색으로(엔진은 털색·포인트색을 따로 준다)
 * 이웃을 보는 윤곽선은 톤·램프·팔레트를 거친 색을 쓴다
 */
export function dotPass(d, w, h, o, ramp, ownRamp) {
  const n = w * h;
  if (mask.length < n) mask = new Uint8Array(n);
  const fl = flatMask(d, w, h);
  // 1) 알파 컷 + 톤. mask: 1 칠함, 0 빔, 2 윤곽선, 3 옅은 평평한 칸에 찍은 반투명 점(이웃을 볼 땐 1 만 센다)
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++, i += 4) {
      const a = d[i + 3];
      // 옅은 칸: 평평한 것(그림자·입자 꼬리)은 진짜 알파(a / 255)만큼의 밀도로 베이어 점을 아주 반투명하게(DOT_ALPHA), 평평하지 않은 것(실루엣 가장자리)은
      // EDGE 이상이면 꽉 채우고 아니면 비운다 — 가장자리가 점선이 되지 않게
      let on = 0;
      if (a >= CUT) on = 255;
      else if (a >= FAINT) on = fl !== null && fl[p] === 1 ? (a / 255 > thr(x, y) ? DOT_ALPHA : 0) : a >= EDGE ? 255 : 0;
      if (on) {
        mask[p] = on === 255 ? 1 : 3; d[i + 3] = on; // 3: 반투명 점 — 윤곽선은 두르지 않는다
        if (o.keep && !o.sharp) { // 색 보존 톤: 밝기를 단계로 끊되 곱해서 세 색의 비율을 지킨다(선명일 땐 램프 스냅이 대신한다)
          const yy = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0, f = TONE_F[yy];
          if (f) { d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; } // Uint8ClampedArray 가 0..255 로 자른다
          else { const dy = Math.round(toneOf(yy) - yy); d[i] += dy; d[i + 1] += dy; d[i + 2] += dy; } // 거의 검정: 곱할 수 없다 — 바닥 톤으로 올린다
        }
      } else { mask[p] = 0; d[i + 3] = 0; }
    }
  }
  // 2) 램프 스냅(sharp): 톤 단계 대신 — 바탕 색의 램프 단계로
  if (ramp) ramp.snap(d, mask, w, h, ownRamp);
  // 3) 홀로 남은 점 지우기(가는 수염·반짝이가 알파 컷에서 한 칸만 살아남은 것) — 위·아래·왼·오른쪽에 칠한 칸이 하나도 없는 칸
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p] !== 1) continue;
      if ((y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w]) || (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1])) continue;
      mask[p] = 0; d[p * 4 + 3] = 0;
    }
  }
  // 4) 윤곽선: 칸 단위로 선명하게(평균·블러 없이).
  //  "in"(안쪽): 몸 가장자리 칸(위·아래·왼·오른쪽 중 칠하지 않은 칸에 닿는 칠한 칸)의 색을 어둡게 — 실루엣이 커지지 않는다.
  //  "out"(바깥, 옛 방식): 빈 칸이 칠한 칸에 닿으면 그 이웃들 색의 평균을 어둡게 한 줄을 몸 밖에 붙인다 — 몸이 사방으로 한 칸씩 커진다(검은 털은 윤곽색이 털과 같아 두꺼워지기만 한다).
  //  "mid"(중간, 기본): 위·왼쪽 가장자리는 안쪽(칠한 칸을 어둡게), 아래·오른쪽은 바깥(빈 칸에 한 줄 덧붙임) — 한쪽만 커져 총 한 칸, 아래·오른쪽이 두꺼워 입체감이 남는다.
  //  한 칸 두께의 선·끝(수염·귀 끝: 마주 보는 두 쪽이 비었거나 세 쪽 이상이 빈 칸)은 안쪽 윤곽색이 되지 않고 원래 색 그대로. 몸 안쪽 경계(눈·무늬)는 안 건드린다.
  const ol = o.outline === "in" ? 1 : o.outline === "mid" ? 3 : o.outline ? 2 : 0;
  if (!ol) return;
  let ni = 0;
  if (ol !== 2) { // 안쪽으로 어둡게 할 칸 목록 — 바깥 한 줄을 붙이기 전의 칠한 칸 모양으로 정한다
    if (inner.length < n) inner = new Int32Array(n);
    for (let y = 0, p = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p++) {
        if (mask[p] !== 1) continue;
        const up = y > 0 && mask[p - w] !== 1, dn = y < h - 1 && mask[p + w] !== 1, lf = x > 0 && mask[p - 1] !== 1, rt = x < w - 1 && mask[p + 1] !== 1;
        if (ol === 3 ? !(up || lf) : !(up || dn || lf || rt)) continue; // 몸 안쪽(중간이면 위·왼쪽 가장자리만)
        if ((up && dn) || (lf && rt) || up + dn + lf + rt >= 3) continue; // 한 칸 두께의 선·끝: 원래 색
        inner[ni++] = p;
      }
    }
  }
  if (ol !== 1) { // 바깥 한 줄: 중간이면 위·왼쪽 이웃만(몸의 아래·오른쪽에 붙는다), 바깥이면 네 이웃 모두
    for (let y = 0, p = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p++) {
        if (mask[p]) continue;
        let r = 0, g = 0, b = 0, c = 0;
        if (y > 0 && mask[p - w] === 1) { const j = (p - w) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
        if (x > 0 && mask[p - 1] === 1) { const j = (p - 1) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
        if (ol === 2) {
          if (y < h - 1 && mask[p + w] === 1) { const j = (p + w) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
          if (x < w - 1 && mask[p + 1] === 1) { const j = (p + 1) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
        }
        if (!c) continue;
        const k = OUTLINE_K / c, i = p * 4;
        d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k; d[i + 3] = 255;
        mask[p] = 2;
      }
    }
  }
  for (let q = 0; q < ni; q++) { const i = inner[q] * 4; d[i] *= OUTLINE_K; d[i + 1] *= OUTLINE_K; d[i + 2] *= OUTLINE_K; } // 안쪽: 바깥 한 줄의 색을 읽은 뒤에 어둡게(원래 색을 읽도록)
}

/**
 * 슈퍼샘플 줄이기: 2배로 그린 s(2w×2h)에서 한 칸(2×2 샘플)마다 한 점 — 알파는 따로 표결(불투명 표가 둘 이상이면 칠함), 색은 불투명 샘플을
 * 색 덩이(채널당 4비트)로 묶어 표를 센 가장 센 덩이의 평균(섞지 않고 하나를 고른다 — 탁한 중간색이 안 생긴다).
 * 표는 채도로 가중(VOTE_CHROMA): 눈 고리 노랑·코 분홍 같은 작고 얇은 색이 검은 털에 한 표 차로 지지 않게 — 순수 개수로만 세면 한 칸 두께의
 * 눈 고리가 끊겼다(2026-12-17 측정). 동률이면 밝은 쪽. 2×2 라 '가운데 샘플'은 없다.
 * o: w×h RGBA 에 쓴다
 */
const VOTE_CHROMA = 64;
export function reduceSS(s, o, w, h) {
  const sw = w * 2, q = new Int32Array(4), k4 = new Int32Array(4), bk = new Int32Array(4), wt = new Float32Array(4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a0 = (2 * y * sw + 2 * x) * 4, oi = (y * w + x) * 4;
      k4[0] = a0; k4[1] = a0 + 4; k4[2] = a0 + sw * 4; k4[3] = a0 + sw * 4 + 4;
      let opq = 0, sa = 0;
      for (let t = 0; t < 4; t++) { const a = s[k4[t] + 3]; sa += a; if (a >= CUT) opq++; }
      // 후보 샘플: 불투명이 둘 이상이면 불투명한 것만, 아니면 조금이라도 보이는 것
      let nq = 0;
      for (let t = 0; t < 4; t++) if (opq >= 2 ? s[k4[t] + 3] >= CUT : s[k4[t] + 3] > 0) q[nq++] = k4[t];
      if (!nq) { o[oi] = o[oi + 1] = o[oi + 2] = o[oi + 3] = 0; continue; }
      for (let a = 0; a < nq; a++) {
        const k = q[a];
        bk[a] = ((s[k] >> 4) << 8) | ((s[k + 1] >> 4) << 4) | (s[k + 2] >> 4);
        wt[a] = 1 + (Math.max(s[k], s[k + 1], s[k + 2]) - Math.min(s[k], s[k + 1], s[k + 2])) / VOTE_CHROMA;
      }
      let best = 0, bs = -1, bluma = -1;
      for (let a = 0; a < nq; a++) {
        let sc = 0;
        for (let b = 0; b < nq; b++) if (bk[b] === bk[a]) sc += wt[b];
        const ka = q[a], luma = s[ka] + s[ka + 1] + s[ka + 2];
        if (sc > bs + 1e-6 || (Math.abs(sc - bs) <= 1e-6 && luma > bluma)) { best = a; bs = sc; bluma = luma; }
      }
      let r = 0, g = 0, b = 0, c = 0;
      for (let a = 0; a < nq; a++) if (bk[a] === bk[best]) { const k = q[a]; r += s[k]; g += s[k + 1]; b += s[k + 2]; c++; }
      o[oi] = r / c; o[oi + 1] = g / c; o[oi + 2] = b / c; o[oi + 3] = opq >= 2 ? 255 : sa / 4;
    }
  }
}

/** 엔진 밖 층(createDot 의 layer)이 쓴 시간(ms) 누적 — 엔진이 비용을 알릴 때 한 번에 가져가 층 합계로 보여 준다 */
let layerMs = 0;
export const takeLayerMs = () => { const v = layerMs; layerMs = 0; return v; };

/**
 * 그릴 곳과 화면 캔버스 사이. 그리는 쪽은 begin() 이 준 문맥(ctx — 화면 캔버스를 안 건드려 읽기에 알맞은 소프트웨어 캔버스, buf)에 그리고,
 * end() 가 도트로 바꿔 화면 캔버스(canvas)에 1:1 로 옮긴다.
 * o.layer: 엔진 밖 층(비용을 알리지 않고 layerMs 에 더한다). sharp(set)면 버퍼가 화면 캔버스의 2배 크기다(size).
 * set(o).bases: 램프의 바탕 색(RGB 배열)을 돌려주는 함수 — 안 주면 층에서 많이 쓰인 색으로
 */
export function createDot(canvas, onCost, o0 = {}) {
  const buf = document.createElement("canvas");
  const g = buf.getContext("2d", { willReadFrequently: true });
  const show = canvas.getContext("2d");
  const layer = !!o0.layer;
  // blit: 화면 캔버스(canvas)는 기기 해상도로 호스트가 크기를 정하고, 도트 그림은 따로 낮은 해상도 캔버스(low)에 놓은 뒤 정수배로 키워(보간 없이) 화면 캔버스에 얹는다.
  // 그래서 화면 캔버스 위에 도트가 아닌 것(번지는 빛 — 엔진의 빛 층)을 매끈하게 먼저 깔 수 있다(begin 이 화면 캔버스를 지우고, 그 위에 end 가 도트를 얹는다)
  const low = o0.blit ? document.createElement("canvas") : null, lowG = low && low.getContext("2d");
  let opt = { outline: "mid" }, ss = 1, ramp = null, n = 0, tDraw = 0, tPass = 0, t0 = 0;
  return {
    ctx: g, buf, low,
    set(o) {
      opt = o; ss = o.sharp ? 2 : 1;
      if (o.sharp) ramp ||= createRamp(); else ramp = null;
      n = tDraw = tPass = 0;
    },
    /** w×h = 화면 캔버스의 도트 칸 수. 버퍼는 ss 배 — 크기를 바꾸면 그림이 지워진다 */
    size(w, h) {
      const t = low || canvas; // blit 이면 도트 그림(low)의 크기 — 화면 캔버스는 호스트 몫
      if (t.width !== w) t.width = w;
      if (t.height !== h) t.height = h;
      if (buf.width !== w * ss) buf.width = w * ss;
      if (buf.height !== h * ss) buf.height = h * ss;
    },
    /** keep: 지우지 않고 이어 그린다(일부만 다시 그리는 층) */
    begin(keep) {
      t0 = performance.now();
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!keep) g.clearRect(0, 0, buf.width, buf.height);
      if (low) { show.setTransform(1, 0, 0, 1, 0, 0); show.clearRect(0, 0, canvas.width, canvas.height); } // 빛 층도 새로
    },
    end() {
      const t1 = performance.now(), w = (low || canvas).width, h = (low || canvas).height;
      if (w && h && buf.width === w * ss && buf.height === h * ss) {
        let img;
        if (ss > 1) { img = show.createImageData(w, h); reduceSS(g.getImageData(0, 0, w * ss, h * ss).data, img.data, w, h); }
        else img = g.getImageData(0, 0, w, h);
        if (ramp && opt.bases) ramp.setBases(opt.bases());
        dotPass(img.data, w, h, opt, ramp, !opt.bases);
        if (low) { // 도트 그림을 low 에 놓고, 정수배로(보간 없이) 키워 화면 캔버스에 얹는다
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
