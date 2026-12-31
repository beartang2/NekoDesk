// @ts-nocheck
/**
 * 네코 도트화(픽셀 모드, docs/neko-pixel-mode.md): 큰 해상도로 그린 고양이 한 장(투명 배경)을 도트 격자로 줄인다.
 * 한 칸(도트)마다 원본을 n×n 번 찍어 보고 그 칸의 색·불투명·윤곽선을 정한다. 엔진(neko-engine.js)이 프레임마다 부른다.
 *
 * 그냥 줄이면(평균·한 점 찍기) 예쁠 때와 못생길 때가 갈렸다(사용자 2026-12-19). 까닭과 여기서 하는 일:
 *  - 색: 평균은 탁해지고 한 점은 거칠다 → 칸에서 가장 넓은 색을 고른다(mode). 번지는 무늬는 가까운 색끼리만 평균(blend)
 *  - 눈: 눈 색 테두리가 한 칸 굵기쯤이라 격자가 걸리는 자리에 따라 두 눈이 다른 모양이 되고 끊겼다 → 눈마다 격자에 맞춰
 *    찍고(eyeSnap) 테두리 한 칸을 잇는다(eyeRing). 감은 눈·웃는 눈은 한 칸 굵기 선으로
 *  - 윤곽선: 원본엔 선이 없다 → 몸 바깥 한 칸에 옆 털색을 어둡게 한 선을 두른다(out·shade)
 */
/** 도트 크기: 서 있을 때 키가 몇 칸인가(사용자 2026-12-19 — 작게 80 · 기본 44 · 크게 30) */
export const PIXEL_DOTS = { small: 80, normal: 44, large: 30 };
/** 서 있는 네코의 키(S 단위) */
export const PIXEL_REF = 128;
/**
 * 앱이 쓰는 도트 그림의 기본값(사용자가 도트 실험실에서 맞춰 정했다, 2026-12-19): 윤곽선은 바깥 한 칸에 털색을 30% 어둡게,
 * 눈은 격자에 맞추지 않고(2배 가늘게 그리면 안 맞춰도 고르다) 테두리·반짝임은 살리고, 가까운 색 묶기는 끄고, 가는 무늬 살리기 85%.
 * 네코·소품·선물·가구와 스프라이트 뽑기(스킬)가 같이 쓴다
 */
export const PIXEL_LOOK = Object.freeze({ pick: "mode", soft: 0, outline: "out", diag: false, lineColor: "shade", shadeAmt: 0.3, eyeSnap: false, eyeRing: true, glint: true, palette: null, detail: 0.5 - 0.85 * 0.3 });

const rawCell = (S, dpr, size) => (PIXEL_REF * S * dpr) / (PIXEL_DOTS[size] || PIXEL_DOTS.normal);
const cellOf = (raw) => (raw >= 3.5 ? Math.max(4, Math.round(raw / 2) * 2) : Math.max(2, Math.round(raw)));
/** 기준 화면: 도트 크기는 배율 2 화면에서 정하고(REF_DPR), 다른 배율의 화면에선 같은 실제 크기가 되게 px 수만 바꾼다 */
const REF_DPR = 2;
/**
 * 기준 화면(배율 2)에서의 도트 한 칸(px). 눈을 2배 가늘게 그리는 굵기(3.5px 부터)에선 짝수로 맞춘다(반 칸도 정수 px 가 되게).
 * 세 크기는 늘 서로 2px 넘게 벌린다(작게 → 기본 → 크게): 짝수로 맞추다 보니 방 크기에서 작게 3px·기본 4px 로 붙어 같은 크기로 보였다(사용자 2026-12-21).
 * 기본은 4px 부터(짝수) — 기본·크게는 늘 눈·수염을 가늘게 그린다.
 * 네코가 아주 작은 자리(폰 거실)는 도트도 네코를 따라 한 단계 줄인다(사용자 2026-12-31): 4px 로 붙들면 방과 같은 '기본'인데 도트가 두 배로 커 보였다.
 * 2px 보다 잘면 도트로 안 보여, 여기서만 작게와 기본이 같다
 */
const TINY = 3; // 기본의 한 칸이 이보다 잘게 나오면(S 약 0.5 아래) 4px 보다 2px 이 제 비율에 가깝다
const refCell = (S, size) => {
  if (rawCell(S, REF_DPR, "normal") < TINY) return size === "large" ? 4 : 2;
  const n0 = cellOf(rawCell(S, REF_DPR, "normal")), s = Math.max(2, Math.min(cellOf(rawCell(S, REF_DPR, "small")), n0 - (n0 >= 4 ? 2 : 1)));
  if (size === "small") return s;
  const n = Math.max(n0, s + 2);
  return size === "large" ? Math.max(cellOf(rawCell(S, REF_DPR, "large")), n + 2) : n;
};
/**
 * 도트 한 칸의 캔버스 px(정수 — 고르게 찍힌다). S = 네코 배율, dpr = 캔버스 배율. 네코·선물·가구가 같은 값을 쓴다.
 * 도트의 실제 크기는 화면이 달라도 같다(사용자 2026-12-21: "모니터마다 다르게 보이는데 절대적인 크기로 맞춰줬으면"): 기준 화면의 칸을 그 화면의 px 로 옮긴다 —
 * 마당 기본 배율에서 배율 2 화면은 2·4·6px, 배율 1 모니터는 1·2·3px(같은 고양이에 같은 칸 수). 전엔 화면 px 로 따로 세어 배율 1 모니터에서
 * 작게·기본이 둘 다 최소 2px 에 눌려 같아지고 기본에 세밀 얼굴이 빠졌다
 */
export const pixelCell = (S, dpr, size) => Math.max(1, Math.round((refCell(S, size) * dpr) / REF_DPR));
/**
 * 눈·수염을 몇 배 가늘게 그리나(사용자 2026-12-19: 2배가 낫다). '작게'도 켠다(사용자 2026-12-22 — 빼 두니 눈 테두리가 끊기고 수염이 사라졌고, 네코 크기에 따라 켜졌다 꺼졌다 했다).
 * 칸이 짝수 px 면 2. 홀수 px 면 반으로 못 나눠 가장 작은 약수(3)로 — 잔 칸이 정수 px 여야 고르게 찍힌다.
 * 한 칸이 1px 이면(배율 1 모니터의 '작게') 더 나눌 수 없어 1 — 이때도 눈·수염은 한 칸 굵기 선으로 이어 그린다(pixelate 의 crisp)
 */
export const pixelFine = (S, dpr, size) => {
  const c = pixelCell(S, dpr, size);
  for (const k of [2, 3, 5, 7]) if (c % k === 0) return k;
  return 1;
};
/** 이 칸을 몇 배까지 가늘게 나누나(이젤의 그림). 잔 칸이 정수 px 인 가장 큰 배수 — 보통 기기 1px 이다 */
export const pixelTiny = (cell) => [7, 6, 5, 4, 3, 2].find((k) => cell % k === 0) ?? 1;
/**
 * 소품의 속을 잔 칸으로 그려도 되나(사용자 2026-12-24: 도트 속에 원래 그림이 그대로 보인다). cell = 도트 한 칸의 기기 px.
 * 잔 칸이 기기 1px 이면 캔버스의 한 점과 같아 속이 원래 그림과 똑같아진다 — 잔 칸이 2px 은 돼야 도트로 보인다.
 * 안 되면 속도 큰 칸으로 그린다. 눈·수염의 가늘기(pixelFine)는 그대로다
 */
export const pixelInner = (cell, fine) => fine > 1 && cell / fine >= 2;

const BK = 8; // 한 칸에서 따로 세는 색 묶음 수
const K_FILL = 1, K_LINE = 2, K_SHADOW = 3, K_GHOST = 4;
const INK = [20, 18, 22], LIGHT = [247, 243, 236];
const FLAT_TILT = 0.12; // 동그랗지 않은 눈의 윗선이 따라 기울지 않는 고개 각(라디안)

export const PIXEL_DEFAULTS = {
  cell: 8,          // 도트 한 칸의 원본 px(소수 가능)
  ox: 0, oy: 0,     // 격자 시작 자리(원본 px) — 캐릭터에 격자를 붙일 때
  samples: 5,       // 칸마다 가로·세로로 찍는 수
  pick: "mode",     // 칸 색: mode(가장 많은 색) · avg(평균) · center(가운데 한 점)
  blend: 40,        // mode 일 때 가장 많은 색과 이만큼 가까운 색은 같이 평균(번지는 무늬가 얼룩지지 않게)
  keep: 0.5,        // 이만큼 덮인 칸부터 몸으로 본다
  fill: 0.8,        // outline 이 mid 일 때 이만큼 덮인 칸부터 속(털색)으로 칠한다
  outline: "none",  // none · out(바깥) · mid(가운데) · in(안쪽)
  diag: false,      // 윤곽선을 대각선 칸까지(8방) 두른다
  lineColor: "shade", // ink(진한 한 색) · shade(옆 털색을 어둡게) · light(밝은 한 색)
  shadeAmt: 0.42,   // shade 일 때 어둡게 하는 정도
  detail: 0.5,      // 가장 많은 색보다 뚜렷이 어두운 색(줄무늬처럼 가는 것)이 이기는 최소 몫. 0.5 면 끔
  steady: false,    // 칸 색을 고를 때 가까운 색(blend 안)을 한 무리로 센다 — 음영이 번지는 면은 색이 잘게 갈려 표를 나눠 갖고, 면의 경계 칸이 줄마다 다른 쪽으로 뒤집혀 톱니가 됐다(액자 속지·책장 가장자리, 사용자 2026-12-26). 소품용: 네코의 털은 정해 둔 모습이라 켜지 않는다
  soft: 0,          // 0 또렷 … 1 평균(부드러움): 칸 안 색 섞기
  softEdge: 0,      // 가장자리 반투명(윤곽선이 없을 때만)
  shadow: false,    // 바닥 그림자를 도트로 남긴다
  floorY: null,     // 바닥 높이(원본 px) — 그림자는 이 둘레에서만
  palette: null,    // { tol, colors: [[r,g,b]…] } 가까운 색을 한 색으로 묶는다(색 띠가 또렷해진다). colors 는 프레임 사이에 이어 쓴다
  eyes: null,       // [{ x, y, r, rx, iris: [r,g,b], glint: {x,y}|null, shape }] 눈 가운데·반지름(원본 px). shape = 동그랗지 않은 눈의 윤곽(없으면 원)
  eyeSnap: true,    // 눈을 격자에 맞춰 찍는다(두 눈이 같은 모양, 움직여도 모양이 안 흔들림)
  eyeRing: true,    // 눈 테두리(눈 색) 한 칸을 끊기지 않게
  glint: true,      // 눈 반짝임 한 칸
  lines: null,      // fine 일 때만: [[[x, y]…]…] 가는 선(수염)의 가운데 선(원본 px). 잔 칸 한 줄로 긋는다
  eyeLine: 0.8,     // fine 일 때만: 눈 윤곽선의 밝기(눈 색에 곱한다. 작을수록 진하다 — 0.5·0.68 을 보고 사용자가 80% 로 정했다, 2026-12-19)
  shutLine: 0.6,    // 감은 눈·웃는 눈의 선(eyes[].line): 밝은 털 위에선 눈 색에 이만큼 곱해 진하게(검정 말고 자연스러운 색으로 — 사용자 2026-12-21). 어두운 털 위에선 눈 색 그대로
  ghost: false,     // 반투명한 것(서서히 사라지는 효과·옅은 빛)을 면으로 된 반투명 도트로 남긴다(불투명도는 다섯 단계). 끄면 절반 넘게 덮인 칸만 남는다
  inner: false,     // fine 일 때만: 속(큰 칸으로 정한 몸 안쪽)의 색을 잔 칸으로 줄인 것으로 채운다 — 소품(책의 글줄·화면). 바깥 모양과 윤곽선은 큰 칸 그대로
  fineAt: null,     // inner 일 때만: 이 그림(src 와 같은 크기)이 칠해진 큰 칸만 속을 잔 칸으로 채운다. 나머지 속은 바깥 모양과 같은 큰 칸 — 큰 도형의 가장자리까지 잔 칸이면 바깥의 큰 계단과 따로 놀아 두 그림을 겹쳐 둔 것 같다(사용자 2026-12-26). null 이면 속 전부
  fineIn: null,     // inner 일 때만: 이 네모 { x, y, w, h }(원본 px) 안에 통째로 든 큰 칸만 속을 잔 칸으로(이젤의 그림)
  thin: false,      // fine 일 때만: 큰 칸으로 줄이면 사라지는 가는 것(풍선 줄·낙하산 줄·막대 — 굵기가 잔 칸 둘까지)을 잔 칸으로 남긴다. 바깥 모양의 가장자리는 건드리지 않는다
  crisp: false,     // 도트가 잘 때(작게): 눈 테두리를 찍힌 색이 아니라 눈 모양대로 끊김 없이 잇는다. fine 이 1 이어도(칸이 1px 이라 더 못 나눌 때) 눈·수염·가는 줄을 fine 처럼 따로, 한 칸 굵기로 그린다
  fine: 1,          // 2·3 이면 몸은 큰 칸 그대로 두고 눈과 윤곽선만 그 배수만큼 잔 칸으로 그린다(결과는 잔 칸 단위, pixelateFine)
};

/**
 * 눈꺼풀 사이로 보이는 틈의 가운데 선 — 감은 눈(‿)·웃는 눈(^)을 도트 한 줄로 긋는 데 쓴다(엔진 pixelEyes 가 불러 eyes[].line 으로 넘긴다).
 * 눈 가운데 기준·아래가 +, 엔진 drawEye 가 오려 내는 모양 그대로다: 위는 위 눈꺼풀(가운데 yU, 반지름 rlU 의 원호 — 옆이 올라간다)과 웃을 때 내려오는
 * 눈 윗선(cS 만큼 내려온 눈 원의 윗변), 아래는 솟아오른 아래 눈꺼풀(가운데 yD, 반지름 rlD — 옆이 처진다)과 눈 원(R).
 * pts = [[x, y]…], half = 틈이 가장 두꺼운 곳의 절반. 보이는 틈이 없으면 null
 */
export function eyeSliver(R, yU, yD, cS, rlU, rlD, n = 24) {
  const sag = (rl, x) => rl - Math.sqrt(Math.max(0, rl * rl - x * x)), pts = [];
  let half = 0;
  for (let i = 0; i <= n; i++) {
    const x = -R + (2 * R * i) / n, h = Math.sqrt(Math.max(0, R * R - x * x));
    const top = Math.max(yU - sag(rlU, x), cS - h), bottom = Math.min(h, yD + sag(rlD, x));
    if (bottom <= top) continue;
    pts.push([x, (top + bottom) / 2]); half = Math.max(half, (bottom - top) / 2);
  }
  return pts.length > 1 ? { pts, half } : null;
}
/** 동그랗지 않은 눈(엔진이 shape 를 준다)이 눈 반지름의 몇 배까지 뻗나 */
const spanOf = (e) => (e.shape ? e.shape.span : 1);
/** 선으로 긋는 눈인가: 감은 눈·웃는 눈(0.85 부터)이고 엔진이 가운데 선을 알려 줬다 */
const isLineEye = (e) => (e.closed || 0) >= 0.85 && !!e.iris && !!e.line && e.line.length > 1;
/** 점 (x, y)에서 꺾은선 pts 까지 거리의 제곱 */
function lineDist2(x, y, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0] - ax, by = pts[i][1] - ay, L = bx * bx + by * by;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L)) : 0, dx = x - ax - bx * t, dy = y - ay - by * t;
    if (dx * dx + dy * dy < best) best = dx * dx + dy * dy;
  }
  return best;
}
/**
 * 꺾은선 pts(원본 px, 가로로 이어지는 선)를 칸으로: 가로 한 칸에 하나씩, 그 칸 가운데에서 선의 높이를 읽는다 — 칸 번호들을 돌려준다.
 * 첫 칸의 왼쪽 위가 (x0, y0), 한 칸이 cell px 인 cols×rows 격자. 이웃 칸과 두 줄 넘게 벌어지는 가파른 데는 그 사이를 세로로 잇는다
 */
function lineCells(pts, x0, y0, cell, cols, rows) {
  const p = pts[0][0] <= pts[pts.length - 1][0] ? pts : pts.slice().reverse(), xa = p[0][0], xb = p[p.length - 1][0];
  const i0 = Math.floor((xa - x0) / cell), i1 = Math.floor((xb - x0) / cell), js = [];
  for (let i = i0, k = 1; i <= i1; i++) {
    const x = Math.max(xa, Math.min(xb, x0 + (i + 0.5) * cell));
    while (k < p.length - 1 && p[k][0] < x) k++;
    const a = p[k - 1], b = p[k], t = b[0] > a[0] ? Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0]))) : 0;
    js.push(Math.floor((a[1] + (b[1] - a[1]) * t - y0) / cell));
  }
  // 한 칸만 튀어나온 자리(양옆 칸은 같은 줄인데 혼자 한 줄 위·아래)는 그 줄에 맞춘다 — 호의 꼭대기가 칸 경계에 걸치면 뾰루지처럼 솟고, 움직일 때마다 깜빡인다
  for (let k = 1; k < js.length - 1; k++) if (js[k - 1] === js[k + 1] && Math.abs(js[k] - js[k - 1]) === 1) js[k] = js[k - 1];
  const out = new Set(), put = (i, j) => { if (i >= 0 && j >= 0 && i < cols && j < rows) out.add(j * cols + i); };
  for (let k = 0; k < js.length; k++) {
    put(i0 + k, js[k]);
    if (k) for (let j = js[k - 1] + Math.sign(js[k] - js[k - 1]); j !== js[k] && Math.abs(js[k] - js[k - 1]) > 1; j += Math.sign(js[k] - js[k - 1])) put(i0 + k, j);
  }
  return out;
}
/**
 * 감은 눈·웃는 눈의 선 색: 눈 색 그대로와 진하게 한 것(f 배) 가운데 밑의 털(r, g, b)과 밝기가 더 벌어지는 쪽 —
 * 어두운 털 위에선 눈 색, 밝은 털 위에선 진한 눈 색(전엔 밝은 털이면 늘 검정이었다 — 사용자 2026-12-21: 무조건 검은색 말고 자연스러운 색으로)
 */
function shutColor(iris, f, r, g, b) {
  const u = r * 0.3 + g * 0.59 + b * 0.11, l = iris[0] * 0.3 + iris[1] * 0.59 + iris[2] * 0.11, m = Math.abs(l - u) >= Math.abs(l * f - u) ? 1 : f;
  return [iris[0] * m, iris[1] * m, iris[2] * m];
}

/** src: { data, width, height }(ImageData 꼴). 돌려주는 data 는 cols×rows 칸의 RGBA, box 는 몸(속·윤곽선)이 있는 칸의 둘레 */
export function pixelate(src, opts) {
  const o = Object.assign({}, PIXEL_DEFAULTS, opts);
  if (o.fine > 1 || o.crisp) return pixelateFine(src, o);
  const W = src.width, H = src.height, D = src.data;
  const cell = Math.max(1, o.cell), n = Math.max(1, o.samples | 0), nn = n * n;
  const ox = ((o.ox % cell) + cell) % cell, oy = ((o.oy % cell) + cell) % cell;
  // 첫 칸은 격자 시작 자리 왼쪽·위의 자투리. 칸 i 는 [ox + (i-1)·cell, ox + i·cell)
  const cols = Math.ceil((W - ox) / cell) + 1, rows = Math.ceil((H - oy) / cell) + 1;
  const N = cols * rows;
  const cov = new Float32Array(N), maxA = new Uint8Array(N);
  const col = new Uint8ClampedArray(N * 3), avg = new Uint8ClampedArray(N * 3);
  const keys = new Int32Array(BK), cnt = new Int32Array(BK), near = new Int32Array(BK), sr = new Float64Array(BK), sg = new Float64Array(BK), sb = new Float64Array(BK);
  const sx = new Int32Array(n), sy = new Int32Array(n), sy0 = new Int32Array(n);
  const eyeScore = new Float32Array(N), eyeInk = new Uint8Array(N);

  // 눈: 지름이 짝수 칸이면 격자 선에, 홀수 칸이면 칸 가운데에 눈 가운데를 맞춘다. 그 둘레 칸은 그만큼 밀어서 찍는다
  // maskEyes(큰 칸·잔 칸 섞기의 큰 칸 쪽): 눈을 그리지 않는다 — 눈 안에 든 표본은 색 고르기에서 빼서 눈 둘레 칸이 털색만 갖게 한다.
  // 눈 색이 큰 칸에 남으면 잔 칸 눈 둘레로 삐져나와 눈이 움직일 때마다 몇 칸씩 일렁였다(사용자 2026-12-19: 눈물 흘리듯이 울렁거린다)
  // 선으로 긋는 눈(감은 눈·웃는 눈 — 엔진이 가운데 선 line 과 틈의 두께 lineW 를 알려 준다): 그 틈에 그려진 것(눈 색·검은 띠)은 찍지 않고
  // 털색으로 메운 뒤 그 선을 한 줄로 긋는다. 색을 보고 눈 선을 찾지 않는다 — 털·줄무늬 색이 눈 색과 비슷하면(치즈 고양이의 노란 눈) 털 칸이
  // 눈 선으로 뽑혀 눈 위에 엉뚱한 칸이 찍혔다(사용자 2026-12-21)
  const drawn = o.maskEyes ? [] : (o.eyes || []).filter(isLineEye);
  const masks = o.maskEyes ? (o.eyes || []).map((e) => ({ x: e.x, y: e.y, r: e.r * 1.06, rx: Math.max(1, (e.rx || e.r) * 1.06), reach: e.r * 1.06 * spanOf(e) + cell, cs: Math.cos(e.rot || 0), sn: Math.sin(e.rot || 0), cover: e.shape ? e.shape.cover : null }))
    : drawn.map((e) => ({ x: e.x, y: e.y, reach: e.r + cell, line: e.line, w2: ((e.lineW || 0) + 1.5) ** 2 }));
  const holes = []; // 눈 안에 통째로 들어가 털색을 못 정한 칸
  const eyes = (o.maskEyes ? [] : (o.eyes || []).filter((e) => !isLineEye(e))).map((e) => {
    const even = Math.round((2 * e.r) / cell) % 2 === 0;
    const snap = (v, off) => (even ? off + Math.round((v - off) / cell) * cell : off + (Math.floor((v - off) / cell) + 0.5) * cell);
    const tx = o.eyeSnap ? snap(e.x, ox) : e.x, ty = o.eyeSnap ? snap(e.y, oy) : e.y;
    return { tx, ty, dx: e.x - tx, dy: e.y - ty, r: e.r, rx: Math.max(cell * 0.5, e.rx || e.r), reach: e.r + cell * 0.9, iris: e.iris || null, glint: e.glint || null, shape: e.shape || null, dots: (2 * e.r) / cell, closed: e.closed || 0, cells: [],
      // rot = 고개 기울기(눈 타원이 그만큼 돈다). top·bottom = 눈꺼풀 선(눈 가운데에서 잰 높이, 원본 px, 눈의 위아래 방향으로):
      // top 위·bottom 아래는 눈꺼풀에 가렸다. 없으면 다 뜬 눈
      cs: Math.cos(e.rot || 0), sn: Math.sin(e.rot || 0), rot: e.rot || 0,
      top: Number.isFinite(e.top) ? e.top : -Infinity, bottom: Number.isFinite(e.bottom) ? e.bottom : Infinity, bottomR: e.bottomR > 0 ? e.bottomR : 0, topDrop: e.topDrop > 0 ? e.topDrop : 0 };
  });

  for (let j = 0; j < rows; j++) {
    const y0 = oy + (j - 1) * cell;
    for (let b = 0; b < n; b++) sy0[b] = Math.floor(y0 + ((b + 0.5) / n) * cell);
    for (let i = 0; i < cols; i++) {
      let x0 = ox + (i - 1) * cell, eye = null; const c = j * cols + i, cx = x0 + cell / 2, cy = y0 + cell / 2;
      for (const e of eyes) { const ux = cx - e.tx, uy = cy - e.ty; if (ux * ux + uy * uy <= e.reach * e.reach) { eye = e; break; } }
      if (eye) { x0 += eye.dx; for (let b = 0; b < n; b++) sy[b] = Math.floor(y0 + eye.dy + ((b + 0.5) / n) * cell); }
      else for (let b = 0; b < n; b++) sy[b] = sy0[b];
      for (let a = 0; a < n; a++) sx[a] = Math.floor(x0 + ((a + 0.5) / n) * cell);
      const iris = eye && eye.iris;
      let mask = null; for (const m of masks) { const ux = cx - m.x, uy = cy - m.y; if (ux * ux + uy * uy <= m.reach * m.reach) { mask = m; break; } }
      // 빈 칸은 바로 넘긴다(상자의 절반 넘게 비어 있다): 가운데와 네 귀퉁이 쪽이 모두 투명하면 덮인 정도 0 으로 둔다.
      // 그런 칸이 조금 덮여 있어도 속 칸이 못 되고(절반 미만), 윤곽선은 옆 칸을 보고 정하니 결과가 같다
      if (!eye) {
        const xa = sx[0], xb = sx[n - 1], xm = sx[n >> 1], ya = sy[0], yb = sy[n - 1], ym = sy[n >> 1];
        const al = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : D[(y * W + x) * 4 + 3]);
        if (!al(xm, ym) && !al(xa, ya) && !al(xb, ya) && !al(xa, yb) && !al(xb, yb)) continue;
      }
      let used = 0, sumA = 0, mA = 0, ar = 0, ag = 0, ab = 0, aw = 0, opaque = 0, nIris = 0, nInk = 0;
      const ii2 = iris ? iris[0] * iris[0] + iris[1] * iris[1] + iris[2] * iris[2] : 1;
      for (let b = 0; b < n; b++) {
        const y = sy[b]; if (y < 0 || y >= H) continue;
        for (let a = 0; a < n; a++) {
          const x = sx[a]; if (x < 0 || x >= W) continue;
          const p = (y * W + x) * 4, A = D[p + 3];
          if (!A) continue;
          sumA += A; if (A > mA) mA = A;
          const r = D[p], g = D[p + 1], bl = D[p + 2];
          ar += r * A; ag += g * A; ab += bl * A; aw += A;
          if (A < 128) continue;
          opaque++;
          if (mask) {
            if (mask.line) { if (lineDist2(x + 0.5, y + 0.5, mask.line) <= mask.w2) continue; }
            else if (mask.cover) { const dx = x + 0.5 - mask.x, dy = y + 0.5 - mask.y; if (mask.cover((dx * mask.cs + dy * mask.sn) / mask.rx, (dy * mask.cs - dx * mask.sn) / mask.r)) continue; }
            else { const ux = (x + 0.5 - mask.x) / mask.rx, uy = (y + 0.5 - mask.y) / mask.r; if (ux * ux + uy * uy <= 1) continue; }
          }
          if (iris) {
            const t = (r * iris[0] + g * iris[1] + bl * iris[2]) / ii2, dr = r - t * iris[0], dg = g - t * iris[1], db = bl - t * iris[2];
            if (t >= 0.45 && t <= 1.1 && dr * dr + dg * dg + db * db < 1600) nIris++;
            else if (r + g + bl < 110) nInk++;
          }
          const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3);
          let q = 0; for (; q < used; q++) if (keys[q] === k) break;
          if (q === used) { if (used === BK) continue; keys[q] = k; cnt[q] = 0; sr[q] = sg[q] = sb[q] = 0; used++; }
          cnt[q]++; sr[q] += r; sg[q] += g; sb[q] += bl;
        }
      }
      cov[c] = sumA / (255 * nn); maxA[c] = mA;
      if (aw > 0) { avg[c * 3] = ar / aw; avg[c * 3 + 1] = ag / aw; avg[c * 3 + 2] = ab / aw; }
      const c3 = c * 3;
      if (!used) { col[c3] = avg[c3]; col[c3 + 1] = avg[c3 + 1]; col[c3 + 2] = avg[c3 + 2]; if (mask && opaque) holes.push(c); continue; }
      // 눈 테두리: 눈 가장자리 한 칸 띠에 눈 색이 조금이라도 걸치면 눈 색으로
      if (iris) { eyeScore[c] = nIris / opaque; eyeInk[c] = Math.min(255, Math.round((nInk / opaque) * 255)); eye.cells.push(c); }
      if (iris && o.eyeRing && eye.closed < 0.85 && nIris / opaque >= 0.05) {
        const dx0 = cx - eye.tx, dy0 = cy - eye.ty, lv = -dx0 * eye.sn + dy0 * eye.cs; // 눈의 방향으로 돌린 자리
        const ux = (dx0 * eye.cs + dy0 * eye.sn) / eye.rx, uy = lv / eye.r, q = Math.sqrt(ux * ux + uy * uy), band = cell / Math.min(eye.rx, eye.r);
        if (q >= 1 - 0.8 * band && q <= 1.02 && lv > eye.top && lv < eye.bottom) { col[c3] = iris[0]; col[c3 + 1] = iris[1]; col[c3 + 2] = iris[2]; continue; }
      }
      if (o.pick === "avg") { col[c3] = avg[c3]; col[c3 + 1] = avg[c3 + 1]; col[c3 + 2] = avg[c3 + 2]; continue; }
      if (o.pick === "center") {
        const y = sy[n >> 1], x = sx[n >> 1];
        if (x >= 0 && x < W && y >= 0 && y < H && D[(y * W + x) * 4 + 3] >= 128) { const p = (y * W + x) * 4; col[c3] = D[p]; col[c3 + 1] = D[p + 1]; col[c3 + 2] = D[p + 2]; continue; }
      }
      let votes = cnt; // 색 묶음마다의 표
      if (o.steady && used > 2) {
        votes = near; const lim = o.blend * o.blend;
        for (let q = 0; q < used; q++) {
          near[q] = 0;
          for (let k = 0; k < used; k++) {
            const dr = sr[k] / cnt[k] - sr[q] / cnt[q], dg = sg[k] / cnt[k] - sg[q] / cnt[q], db = sb[k] / cnt[k] - sb[q] / cnt[q];
            if (dr * dr + dg * dg + db * db <= lim) near[q] += cnt[k];
          }
        }
      }
      let best = 0; for (let q = 1; q < used; q++) if (votes[q] > votes[best]) best = q;
      // 가는 무늬 살리기: 가장 많은 색보다 뚜렷이 어두운 색이 몫을 det 넘게 차지하면 그 색을 고른다(줄무늬·입처럼 가는 어두운 것).
      // '적은 쪽'을 고르면 두 색의 경계 칸마다 뒤집혀 톱니가 생긴다 — 늘 어두운 쪽으로만 기운다. 눈 안은 눈 규칙이 맡는다
      if (!eye && o.detail < 0.5 && used > 1) {
        const bl0 = (sr[best] * 0.3 + sg[best] * 0.59 + sb[best] * 0.11) / cnt[best];
        let pickQ = -1, pickL = bl0 - 36;
        for (let q = 0; q < used; q++) {
          if (q === best || votes[q] / opaque < o.detail) continue;
          const l = (sr[q] * 0.3 + sg[q] * 0.59 + sb[q] * 0.11) / cnt[q];
          if (l < pickL) { pickL = l; pickQ = q; }
        }
        if (pickQ >= 0) best = pickQ;
      }
      // 가까운 색은 같이 평균(번지는 색이 칸마다 튀지 않게). 뚜렷이 다른 색은 섞지 않는다
      let wr = sr[best], wg = sg[best], wb = sb[best], wn = cnt[best];
      if (o.blend > 0) {
        const br = sr[best] / cnt[best], bg = sg[best] / cnt[best], bb = sb[best] / cnt[best], lim = o.blend * o.blend;
        for (let q = 0; q < used; q++) {
          if (q === best) continue;
          const dr = sr[q] / cnt[q] - br, dg = sg[q] / cnt[q] - bg, db = sb[q] / cnt[q] - bb;
          if (dr * dr + dg * dg + db * db <= lim) { wr += sr[q]; wg += sg[q]; wb += sb[q]; wn += cnt[q]; }
        }
      }
      col[c3] = wr / wn; col[c3 + 1] = wg / wn; col[c3 + 2] = wb / wn;
    }
  }

  // 눈 안에 통째로 든 칸(holes)은 옆 칸의 털색으로 메운다(바깥에서 안으로 번져 들어간다)
  if (holes.length) {
    const open = new Set(holes);
    while (open.size) { // 다 메울 때까지(깊이를 정해 두면 도트가 잘 때 눈 한가운데에 눈 색이 남는다). 번질 옆 칸이 없으면 아래에서 멈춘다
      const done = [];
      for (const c of open) {
        let nn = 0, r = 0, g = 0, b = 0;
        for (const d of [c - 1, c + 1, c - cols, c + cols]) { if (d < 0 || d >= N || open.has(d) || cov[d] < o.keep) continue; r += col[d * 3]; g += col[d * 3 + 1]; b += col[d * 3 + 2]; nn++; }
        if (nn) done.push([c, r / nn, g / nn, b / nn]);
      }
      if (!done.length) break;
      for (const [c, r, g, b] of done) { col[c * 3] = r; col[c * 3 + 1] = g; col[c * 3 + 2] = b; open.delete(c); }
    }
  }

  // 가운데 선을 못 받은 감은 눈·웃는 눈(스프라이트 뽑기 — 앱은 위의 선으로 긋는다): 세로로 이어진 후보 가운데 가장 많이 걸친 칸 하나씩만 골라 한 칸 굵기의 선으로 남긴다.
  // 밝은 털이면 눈꺼풀의 검은 띠를, 어두운 털이면 눈 색 가장자리를 선 색으로 쓴다
  if (o.eyeRing) for (const e of eyes) {
    if (e.closed < 0.85 || !e.iris || !e.cells.length) continue;
    let inky = 0; for (const c of e.cells) if (eyeInk[c] > 230) inky++;
    const dark = inky / e.cells.length > 0.4; // 털이 어둡다: 검은 띠는 안 보이니 눈 색 가장자리만 센다
    const set = new Set(e.cells), raw = (c) => (set.has(c) ? eyeScore[c] + (dark ? 0 : eyeInk[c] / 255) : 0);
    const k = dark ? e.iris : INK, bestOf = new Map(); // 열 → [점수, 칸]
    for (const c of e.cells) {
      const s0 = raw(c); if (s0 < 0.04) continue;
      const sm = s0 + 0.5 * (raw(c - cols) + raw(c + cols)), i = c % cols, cur = bestOf.get(i);
      if (sm >= 0.1 && (!cur || sm > cur[0])) bestOf.set(i, [sm, c]);
    }
    for (const [, c] of bestOf.values()) { col[c * 3] = k[0]; col[c * 3 + 1] = k[1]; col[c * 3 + 2] = k[2]; }
  }

  // 감은 눈·웃는 눈: 엔진이 알려 준 가운데 선을 한 칸 굵기로 긋는다
  for (const e of drawn) for (const c of lineCells(e.line, ox - cell, oy - cell, cell, cols, rows)) {
    if (cov[c] < o.keep) continue;
    col.set(shutColor(e.iris, o.shutLine, col[c * 3], col[c * 3 + 1], col[c * 3 + 2]), c * 3);
  }

  // 칸 종류
  const kind = new Uint8Array(N);
  const keep = o.keep, mid = o.outline === "mid", fillT = mid ? Math.max(o.fill, keep) : keep;
  for (let c = 0; c < N; c++) if (cov[c] >= fillT) kind[c] = K_FILL;
  if (o.outline !== "none") {
    const isFill = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows && kind[j * cols + i] === K_FILL;
    const line = new Uint8Array(N), inner = o.outline === "in";
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const c = j * cols + i, f = kind[c] === K_FILL;
      if (inner) { // 몸 가장자리 칸을 선으로(모양이 한 칸도 안 커진다)
        if (!f) continue;
        const edge = !isFill(i - 1, j) || !isFill(i + 1, j) || !isFill(i, j - 1) || !isFill(i, j + 1) ||
          (o.diag && (!isFill(i - 1, j - 1) || !isFill(i + 1, j - 1) || !isFill(i - 1, j + 1) || !isFill(i + 1, j + 1)));
        if (edge) line[c] = 1;
      } else {
        if (f) continue;
        const adj = isFill(i - 1, j) || isFill(i + 1, j) || isFill(i, j - 1) || isFill(i, j + 1) ||
          (o.diag && (isFill(i - 1, j - 1) || isFill(i + 1, j - 1) || isFill(i - 1, j + 1) || isFill(i + 1, j + 1)));
        // 속 칸에 붙은 칸은 윤곽선. 속이 못 된 가는 부위(꼬리 끝)도 몸이면 선으로 남긴다
        if (adj || (mid && cov[c] >= keep)) line[c] = 1;
      }
    }
    for (let c = 0; c < N; c++) if (line[c]) kind[c] = K_LINE;
  }
  if (o.shadow) for (let j = 0; j < rows; j++) {
    if (o.floorY != null && oy + j * cell < o.floorY - cell * 1.5) continue;
    for (let i = 0; i < cols; i++) { const c = j * cols + i; if (!kind[c] && cov[c] >= 0.06 && maxA[c] < 110) kind[c] = K_SHADOW; }
  }

  // 반투명 도트: 몸도 선도 아닌 칸 가운데, 불투명한 것의 가장자리가 아니라(가장 진한 점도 반투명) 옅게 덮인 칸
  if (o.ghost) for (let c = 0; c < N; c++) if (!kind[c] && maxA[c] < 235 && cov[c] >= 0.1) kind[c] = K_GHOST;

  // 색 묶기: 가까운 색을 먼저 본 색 하나로
  const pal = o.palette && o.palette.tol > 0 ? o.palette : null;
  const quant = (r, g, b, out, p) => {
    if (!pal) { out[p] = r; out[p + 1] = g; out[p + 2] = b; return; }
    const cs = pal.colors; let bi = -1, bd = Infinity;
    for (let q = 0; q < cs.length; q++) { const dr = cs[q][0] - r, dg = cs[q][1] - g, db = cs[q][2] - b, d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11; if (d < bd) { bd = d; bi = q; } }
    if (bi < 0 || (bd > pal.tol * pal.tol * 0.33 && cs.length < 96)) { cs.push([r, g, b]); bi = cs.length - 1; }
    out[p] = cs[bi][0]; out[p + 1] = cs[bi][1]; out[p + 2] = cs[bi][2];
  };

  // 색 내기
  const out = new Uint8ClampedArray(N * 4);
  let bx0 = cols, by0 = rows, bx1 = -1, by1 = -1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const c = j * cols + i, k = kind[c], p = c * 4, c3 = c * 3;
    if (k === K_FILL) {
      const s = o.soft;
      quant(col[c3] + (avg[c3] - col[c3]) * s, col[c3 + 1] + (avg[c3 + 1] - col[c3 + 1]) * s, col[c3 + 2] + (avg[c3 + 2] - col[c3 + 2]) * s, out, p);
      out[p + 3] = 255;
    } else if (k === K_LINE) {
      let r = INK[0], g = INK[1], b = INK[2];
      if (o.lineColor === "light") { r = LIGHT[0]; g = LIGHT[1]; b = LIGHT[2]; }
      else if (o.lineColor === "shade") {
        let n2 = 0, rr = 0, gg = 0, bb = 0;
        if (o.outline === "in") { rr = col[c3]; gg = col[c3 + 1]; bb = col[c3 + 2]; n2 = 1; }
        else for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
          const cc = jj * cols + ii; if (kind[cc] !== K_FILL) continue;
          rr += col[cc * 3]; gg += col[cc * 3 + 1]; bb += col[cc * 3 + 2]; n2++;
        }
        if (!n2 && cov[c] >= keep) { rr = col[c3]; gg = col[c3 + 1]; bb = col[c3 + 2]; n2 = 1; }
        if (n2) { const m = 1 - o.shadeAmt; r = (rr / n2) * m * 0.98; g = (gg / n2) * m * 0.94; b = (bb / n2) * m * 1.04; }
      }
      quant(r, g, b, out, p); out[p + 3] = 255;
    } else if (k === K_GHOST) {
      out[p] = avg[c3]; out[p + 1] = avg[c3 + 1]; out[p + 2] = avg[c3 + 2]; out[p + 3] = (Math.max(1, Math.round(cov[c] * 5)) / 5) * 255;
    } else if (k === K_SHADOW) {
      out[p] = 20; out[p + 1] = 14; out[p + 2] = 24; out[p + 3] = 46;
    } else if (o.softEdge > 0 && o.outline === "none" && cov[c] > 0.03 && maxA[c] >= 128) {
      out[p] = col[c3]; out[p + 1] = col[c3 + 1]; out[p + 2] = col[c3 + 2]; out[p + 3] = 255 * cov[c] * o.softEdge;
    }
    if (k === K_FILL || k === K_LINE) { if (i < bx0) bx0 = i; if (i > bx1) bx1 = i; if (j < by0) by0 = j; if (j > by1) by1 = j; }
  }
  if (o.softEdge > 0 && o.outline === "none") for (let c = 0; c < N; c++) if (kind[c] === K_FILL && cov[c] < 0.98) out[c * 4 + 3] = 255 * (1 - (1 - cov[c]) * o.softEdge);
  // 눈 반짝임: 눈이 네 칸보다 크면 한 칸
  if (o.glint) for (const e of eyes) {
    if (!e.glint || e.dots < 4) continue;
    const i = Math.floor((e.glint.x - e.dx - ox) / cell) + 1, j = Math.floor((e.glint.y - e.dy - oy) / cell) + 1;
    if (i < 0 || j < 0 || i >= cols || j >= rows || kind[j * cols + i] !== K_FILL) continue;
    const p = (j * cols + i) * 4; out[p] = 255; out[p + 1] = 255; out[p + 2] = 255;
  }
  // x0·y0 = 첫 칸의 왼쪽 위(원본 px): 원본 자리 x 는 칸 floor((x - x0) / cell)
  return { cols, rows, data: out, kind, maxA, eyes: eyes.map((e) => ({ x: e.tx, y: e.ty, r: e.r, rx: e.rx, closed: e.closed, iris: e.iris, top: e.top, bottom: e.bottom, bottomR: e.bottomR, topDrop: e.topDrop, cs: e.cs, sn: e.sn, rot: e.rot, shape: e.shape, glint: e.glint && { x: e.glint.x - e.dx, y: e.glint.y - e.dy } })), ox, oy, cell, x0: ox - cell, y0: oy - cell, fine: 1, box: bx1 < 0 ? null : { x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1 } };
}

/** 눈들의 둘레만 잘라 낸 그림(눈 자리도 그만큼 옮긴다). 자르는 자리(x, y)는 (x0, y0)에서 시작하는 cf 칸의 경계에 맞춘다 */
function cropEyes(src, eyes, cf, x0, y0) {
  const m = cf * 4, lo = (v, o) => Math.max(0, Math.ceil(-o / cf), Math.floor((v - o) / cf)) * cf + o;
  let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
  for (const e of eyes) { const r = e.r * spanOf(e) + m; ax = Math.min(ax, e.x - r); ay = Math.min(ay, e.y - r); bx = Math.max(bx, e.x + r); by = Math.max(by, e.y + r); }
  const x = lo(ax, x0), y = lo(ay, y0), ix = Math.round(x), iy = Math.round(y);
  const w = Math.max(1, Math.min(src.width, Math.ceil(bx)) - ix), h = Math.max(1, Math.min(src.height, Math.ceil(by)) - iy);
  // 칸 경계가 정수 px 이 아니면(숨은 캔버스 배율이 소수) 자르지 않는다 — 반 px 어긋나면 눈 색이 흔들린다
  if (Math.abs(x - ix) + Math.abs(y - iy) > 1e-6 || ix < 0 || iy < 0 || ix >= src.width || iy >= src.height) return { data: src.data, width: src.width, height: src.height, eyes: eyes.map((e) => ({ ...e })), x: 0, y: 0 };
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) { const p = ((iy + j) * src.width + ix) * 4; data.set(src.data.subarray(p, p + w * 4), j * w * 4); }
  const mv = (p) => p && { ...p, x: p.x - ix, y: p.y - iy };
  return { data, width: w, height: h, x: ix, y: iy, eyes: eyes.map((e) => ({ ...mv(e), glint: mv(e.glint), line: e.line && e.line.map(([a, b]) => [a - ix, b - iy]) })) };
}

/** 그림 at 이 least px 넘게 칠해진 칸(big 의 격자, 한 칸 = cell px)을 1 로 */
function touchedCells(at, big, cell, least) {
  const n = new Uint16Array(big.cols * big.rows), D = at.data;
  for (let y = 0; y < at.height; y++) for (let x = 0; x < at.width; x++) if (D[(y * at.width + x) * 4 + 3] >= 128) n[Math.floor((y - big.y0) / cell) * big.cols + Math.floor((x - big.x0) / cell)]++;
  return n.map((v) => (v >= least ? 1 : 0));
}

/** 이 네모(원본 px) 안에 통째로 든 큰 칸 = 1 */
function cellsIn({ x, y, w, h }, big, cell) {
  const n = new Uint8Array(big.cols * big.rows);
  for (let j = 0; j < big.rows; j++) for (let i = 0; i < big.cols; i++) { const l = big.x0 + i * cell, t = big.y0 + j * cell; if (l >= x && t >= y && l + cell <= x + w && t + cell <= y + h) n[j * big.cols + i] = 1; }
  return n;
}

/**
 * 큰 칸과 잔 칸 섞기(실험, 사용자 2026-12-19: "픽셀 크기는 작은데 큰 것처럼 보이게 찍고, 디테일 필요한 부분은 얇게" →
 * "완전 외곽 테두리는 기존 윤곽선으로, 디테일이 필요한 소품이나 네코 눈 같은 테두리는 세밀 2배나 3배로").
 * 몸·털 무늬와 바깥 윤곽선은 큰 칸(o.cell) 그대로 k×k 잔 칸 덩어리로 찍고, 눈만 잔 칸(o.cell / k)으로 따로 줄여 얹는다
 * (눈 둘레에는 잔 칸 한 줄의 윤곽선). 결과는 잔 칸 단위다(cell = 잔 칸의 원본 px)
 */
function pixelateFine(src, o) {
  const k = Math.max(1, Math.min(7, Math.round(o.fine))), cf = o.cell / k;
  const big = pixelate(src, { ...o, fine: 1, crisp: false, inner: false, maskEyes: true, glint: false, lines: null });
  const cols = big.cols * k, rows = big.rows * k, out = new Uint8ClampedArray(cols * rows * 4), body = new Uint8Array(cols * rows);
  for (let j = 0; j < big.rows; j++) for (let i = 0; i < big.cols; i++) {
    const cb = j * big.cols + i, p = cb * 4; if (!big.data[p + 3]) continue;
    const fill = big.kind[cb] === K_FILL;
    for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) {
      const c = (j * k + b) * cols + i * k + a, q = c * 4;
      out[q] = big.data[p]; out[q + 1] = big.data[p + 1]; out[q + 2] = big.data[p + 2]; out[q + 3] = big.data[p + 3]; if (fill) body[c] = 1; // 윤곽선 칸은 몸이 아니다(눈이 덮지 않는다)
    }
  }
  // 속을 잔 칸으로(inner, 사용자 2026-12-19: "소품들도 유르미처럼 바깥 테두리는 기본 도트 크기로 하고 내부는 2배 가늘기로"):
  // 큰 칸으로 정한 몸 안쪽 칸마다, 잔 칸으로 줄인 그림에서 그 칸이 덮여 있으면 그 색을 쓴다(안 덮였으면 큰 칸 색 그대로 — 바깥 모양은 안 바뀐다)
  if (o.inner || o.thin) {
    // 가는 것 살리기(thin)엔 조금만 덮인 잔 칸도 센다: 칸보다 가는 줄은 잔 칸의 절반도 못 덮는다. 속 채우기(inner)는 몸 안쪽 칸의 색만 가져가니 달라지지 않는다
    const det = pixelate(src, { ...o, fine: 1, crisp: false, inner: false, thin: false, cell: cf, ox: big.x0, oy: big.y0, samples: Math.max(2, Math.min(4, Math.round(cf))), outline: "none", eyes: null, lines: null, maskEyes: false, ghost: false, keep: o.thin ? Math.min(o.keep, 0.12) : o.keep });
    const di = Math.round((big.x0 - det.x0) / cf), dj = Math.round((big.y0 - det.y0) / cf);
    const at = (i, j) => { const si = i + di, sj = j + dj; return si < 0 || sj < 0 || si >= det.cols || sj >= det.rows ? -1 : (sj * det.cols + si) * 4; }; // 잔 칸 (i, j)의 det 자리. 밖이면 -1
    const some = !o.inner ? null : o.fineAt ? touchedCells(o.fineAt, big, o.cell, (cf * cf) / 3) : o.fineIn ? cellsIn(o.fineIn, big, o.cell) : null;
    if (o.inner) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const c = j * cols + i; if (!body[c] || (some && !some[Math.floor(j / k) * big.cols + Math.floor(i / k)])) continue;
      const sp = at(i, j); if (sp < 0 || det.data[sp + 3] < 255) continue;
      out[c * 4] = det.data[sp]; out[c * 4 + 1] = det.data[sp + 1]; out[c * 4 + 2] = det.data[sp + 2];
    }
    // 가는 것 살리기(사용자 2026-12-21: 그냥 줄이면 뭉개질 디테일은 세밀 2배로 그 부분만 살리기): 큰 칸에선 비었는데 잔 칸에선 덮인 칸 가운데,
    // 가로나 세로로 이어진 굵기가 잔 칸 둘까지인 것만 남긴다 — 큰 모양의 가장자리(잔 칸으로 보면 큰 덩어리의 끝이라 양쪽으로 길게 이어진다)는 큰 칸 그대로 둔다
    if (o.thin) {
      const on = (i, j) => { const sp = at(i, j); return sp >= 0 && det.data[sp + 3] === 255; };
      const run = (i, j, di2, dj2) => { let n = 1; for (const d of [1, -1]) for (let k = 1; k <= 2 && on(i + di2 * k * d, j + dj2 * k * d); k++) n++; return n; };
      const add = [];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const c = j * cols + i; if (out[c * 4 + 3] === 255 || !on(i, j)) continue; // 빈 칸과 반투명 도트(가는 반투명 줄이 큰 칸 통째로 옅게 번진 것)만
        if (Math.min(run(i, j, 1, 0), run(i, j, 0, 1)) <= 2) add.push(i, j);
      }
      // 그 줄이 큰 칸에 남긴 옅은 반투명 도트는 지운다(넓고 흐린 띠가 줄 옆에 같이 남는다) — 그 자리에 잔 칸의 줄만 긋는다
      // (색이 그 줄과 비슷한 칸만 — 줄 뒤에 깔린 다른 빛은 남긴다)
      for (let n = 0; n < add.length; n += 2) {
        const bi = Math.floor(add[n] / k) * k, bj = Math.floor(add[n + 1] / k) * k, sp = at(add[n], add[n + 1]);
        for (let b2 = 0; b2 < k; b2++) for (let a2 = 0; a2 < k; a2++) {
          const q = ((bj + b2) * cols + bi + a2) * 4; if (!out[q + 3] || out[q + 3] === 255) continue;
          const dr = out[q] - det.data[sp], dg = out[q + 1] - det.data[sp + 1], db = out[q + 2] - det.data[sp + 2];
          if (dr * dr + dg * dg + db * db < 3600) out[q + 3] = 0;
        }
      }
      // 반투명한 줄(풍선 줄은 60%)은 반투명하게 남긴다(다섯 단계): 불투명하게 찍으면 원래보다 짙고, 서서히 사라질 때 끝까지 진하다가 뚝 끊긴다
      for (let n = 0; n < add.length; n += 2) {
        const c = (add[n + 1] * cols + add[n]) * 4, sp = at(add[n], add[n + 1]), a = det.maxA[sp >> 2];
        out[c] = det.data[sp]; out[c + 1] = det.data[sp + 1]; out[c + 2] = det.data[sp + 2]; out[c + 3] = a >= 235 ? 255 : (Math.max(1, Math.round((a / 255) * 5)) / 5) * 255;
      }
    }
  }
  // 눈: 잔 칸으로 따로 줄인 것에서 눈(격자에 맞춘 타원) 안만 가져온다. 타원 밖의 털은 큰 칸 그대로 — 잔 칸 털까지 가져오면
  // 번지는 무늬가 눈 둘레에서 칸마다 달라 일렁인다. 감은 눈·웃는 눈은 선(눈 색·검정)인 칸만 가져온다
  if ((o.eyes || []).some((e) => !isLineEye(e))) {
    // 눈 둘레만 잘라 줄인다: 그림 전체를 잔 칸으로 훑으면 몸까지 네 배(3배면 아홉 배) 더 찍는다
    const part = cropEyes(src, o.eyes, cf, big.x0, big.y0);
    const det = pixelate(part, { ...o, fine: 1, crisp: false, inner: false, cell: cf, ox: 0, oy: 0, eyes: part.eyes, samples: Math.max(2, Math.min(4, Math.round(cf))), outline: "none", lines: null });
    det.x0 += part.x; det.y0 += part.y; for (const e of det.eyes) for (const p of [e, e.glint]) if (p) { p.x += part.x; p.y += part.y; }
    const di = Math.round((big.x0 - det.x0) / cf), dj = Math.round((big.y0 - det.y0) / cf); // 잔 칸 번호의 어긋남
    for (const e of det.eyes) {
      const shut = e.closed >= 0.85, reach = e.r * spanOf(e) + cf * 2, shape = shut ? null : e.shape;
      const i0 = Math.max(1, Math.floor((e.x - reach - big.x0) / cf)), i1 = Math.min(cols - 2, Math.ceil((e.x + reach - big.x0) / cf));
      const j0 = Math.max(1, Math.floor((e.y - reach - big.y0) / cf)), j1 = Math.min(rows - 2, Math.ceil((e.y + reach - big.y0) / cf));
      const eyeish = (r, g, b) => { // 눈 색·눈동자(검정)·반짝임
        if (r + g + b < 110 || (r > 235 && g > 235 && b > 235)) return true;
        if (!e.iris) return false;
        const dr = r - e.iris[0], dg = g - e.iris[1], db = b - e.iris[2]; return dr * dr + dg * dg + db * db < 2500;
      };
      const inEye = new Uint8Array(cols * rows); // 1 = 눈 안이지만 눈꺼풀에 가린 칸, 2 = 보이는 눈(눈 색·눈동자)
      // 눈꺼풀 선은 잔 칸 줄에 맞춘 곧은 선으로 자른다: 찍어 본 색으로 정하면 선이 걸친 줄이 칸마다 달라 윗선이 들쭉날쭉했다
      // (사용자 2026-12-19: 신문 읽는 눈 찡그린 부분이 이상하다)
      // (눈 타원은 고개 기울기만큼 돌려서 본다 — 안 돌리면 고개를 숙인 눈의 윗선이 한쪽만 솟는다)
      // 동그랗지 않은 눈(shape)은 윗눈꺼풀까지 제 모양대로 자른다. 고개가 조금 기운 만큼은 못 본 척한다(FLAT_TILT): 윗선이 늘 보이는 눈이라,
      // 그대로 따라 기울이면 선이 가운데서 한 칸 꺾였다(사용자 2026-12-30: 이건 왜이럼)
      const lean = shape ? Math.sign(e.rot) * Math.max(0, Math.abs(e.rot) - FLAT_TILT) : 0, lc = Math.cos(lean), ls = Math.sin(lean);
      const top = !shape && Number.isFinite(e.top) ? Math.round(e.top / cf) * cf : -Infinity, bottom = Number.isFinite(e.bottom) ? Math.round(e.bottom / cf) * cf : Infinity;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx0 = big.x0 + (i + 0.5) * cf - e.x, dy0 = big.y0 + (j + 0.5) * cf - e.y, lv = -dx0 * e.sn + dy0 * e.cs;
        const ux = (dx0 * e.cs + dy0 * e.sn) / e.rx, uy = lv / e.r, far = ux * ux + uy * uy;
        const vx = (dx0 * lc + dy0 * ls) / e.rx, vy = (dy0 * lc - dx0 * ls) / e.r, tail = !!shape && far > 1.04 && shape.cover(vx, vy); // tail = 원 밖으로 나온 눈꼬리
        if (far > 1.04 && !tail) continue;
        // 웃는 눈은 곧은 선이 아니라 제 곡선대로 자른다. 아래 눈꺼풀(bottomR — 옆으로 갈수록 처진다): 곧게 자르면 웃음이 번지는 동안 밑이 평평한 반달이 된다.
        // 웃을 때 내려오는 눈 윗선(topDrop 만큼 내려온 눈 원의 윗변): 색으로만 보면 검은 털이 눈동자와 구별되지 않아, 가려진 윗부분까지 눈으로 보고 둥근 테두리를 둘렀다
        const xl = ux * e.r, low = bottom + (e.bottomR > 0 ? e.bottomR - Math.sqrt(Math.max(0, e.bottomR * e.bottomR - xl * xl)) : 0);
        const high = e.topDrop > 0 ? Math.max(top, e.topDrop - Math.sqrt(Math.max(0, e.r * e.r - xl * xl))) : top;
        if (!shut && ((shape && !shape.inside(vx, vy)) || (!tail && (lv < high || lv > low)))) { if (body[j * cols + i]) inEye[j * cols + i] = 1; continue; } // 가린 칸: 큰 칸 털색 그대로
        const si = i + di, sj = j + dj; if (si < 0 || sj < 0 || si >= det.cols || sj >= det.rows) continue;
        const c = j * cols + i, sp = (sj * det.cols + si) * 4; if (!body[c] || det.data[sp + 3] < 255) continue;
        let r = det.data[sp], g = det.data[sp + 1], b = det.data[sp + 2], vis = eyeish(r, g, b);
        if (shut && !vis) continue;
        if (tail && e.iris) { [r, g, b] = e.iris; vis = true; }
        // 반짝임 둘레의 흰색과 눈동자가 섞인 칸도 눈동자다: 털로 보면 눈 한가운데에 테두리 색이 찍힌다(사용자 2026-12-30)
        else if (!vis && !o.crisp && e.glint && Math.hypot(dx0 + e.x - e.glint.x, dy0 + e.y - e.glint.y) < 0.16 * e.r + cf) { [r, g, b] = INK; vis = true; }
        out[c * 4] = r; out[c * 4 + 1] = g; out[c * 4 + 2] = b; inEye[c] = vis || o.crisp ? 2 : 1; // (crisp: 반짝임 둘레의 섞인 색도 눈 안이다 — 거기에 테두리를 긋지 않게)
      }
      // 눈 윤곽선(사용자: 눈 같은 건 윤곽선이 있어야): 뜬 눈이면 보이는 눈 바로 바깥의 털 칸 한 줄을 눈 색을 어둡게 한 색으로.
      // 감은 눈·웃는 눈은 선 하나라 두르지 않는다(두르면 굵어진다)
      if (!e.iris || shut) continue;
      // 눈꺼풀이 조금 내려온 눈(찡그림·졸림): 눈꺼풀에 가린 자리는 털색이라 선이 없으면 눈알 한쪽을 파먹은 것처럼 보였다(사용자 2026-12-19).
      // 보이는 눈과 맞닿은 눈꺼풀 칸에도 선을 긋는다 — 눈 윤곽선과 같은 색으로(색을 하나 더 쓰지 않는다, 사용자)
      const ring = [];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = j * cols + i; if (!body[c]) continue;
        // crisp: 보이는 눈의 가장자리 칸은 찍힌 색과 상관없이 눈 색 — 눈꺼풀 밑의 검은 띠가 한두 칸씩 비쳐 윗선에 점이 남지 않게
        if (o.crisp && inEye[c] === 2 && (inEye[c - 1] !== 2 || inEye[c + 1] !== 2 || inEye[c - cols] !== 2 || inEye[c + cols] !== 2)) ring.push([c, 1]);
        // 늘 내려와 있는 윗눈꺼풀(shape) 밑은 눈동자가 바로 닿는다: 옆·아래처럼 밝은 눈 색 한 줄을 둘러 윗선만 어둡고 얇지 않게
        if (shape && inEye[c] === 2 && inEye[c - cols] !== 2) { ring.push([c, 1]); continue; }
        if (k === 1) continue; // 더 못 나누는 칸: 바깥에 한 줄 더 두르면 두 눈이 안경처럼 붙는다
        if (inEye[c] === 2) continue;
        if (inEye[c - 1] === 2 || inEye[c + 1] === 2 || inEye[c - cols] === 2 || inEye[c + cols] === 2) ring.push([c, o.eyeLine]);
      }
      for (const [c, k2] of ring) { out[c * 4] = e.iris[0] * k2; out[c * 4 + 1] = e.iris[1] * k2; out[c * 4 + 2] = e.iris[2] * Math.min(1, k2 * 1.08); }
    }
  }
  // 감은 눈·웃는 눈: 엔진이 알려 준 가운데 선을 잔 칸 한 줄로 긋는다(눈 자리는 큰 칸 쪽에서 털색으로 메워 뒀다)
  for (const e of (o.eyes || []).filter(isLineEye)) for (const c of lineCells(e.line, big.x0, big.y0, cf, cols, rows)) {
    if (body[c]) out.set(shutColor(e.iris, o.shutLine, out[c * 4], out[c * 4 + 1], out[c * 4 + 2]), c * 4);
  }
  // 가는 선(수염): 가운데 선을 잔 칸 한 줄로 잇는다. 어두운 털 위에선 밝은 회색, 그 밖엔 짙은 회색 — 어느 털에서도 보이게
  for (const pts of o.lines || []) {
    let pi = null, pj = null;
    for (const [x, y] of pts) {
      const i = Math.floor((x - big.x0) / cf), j = Math.floor((y - big.y0) / cf);
      if (pi !== null) {
        const n = Math.max(Math.abs(i - pi), Math.abs(j - pj), 1);
        for (let s2 = 1; s2 <= n; s2++) {
          const a = Math.round(pi + ((i - pi) * s2) / n), b = Math.round(pj + ((j - pj) * s2) / n); if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
          const q = (b * cols + a) * 4, dark = out[q + 3] === 255 && out[q] * 0.3 + out[q + 1] * 0.59 + out[q + 2] * 0.11 < 70, k2 = dark ? [168, 162, 174] : [92, 84, 98];
          out[q] = k2[0]; out[q + 1] = k2[1]; out[q + 2] = k2[2]; out[q + 3] = 255;
        }
      }
      pi = i; pj = j;
    }
  }
  let bx0 = cols, by0 = rows, bx1 = -1, by1 = -1;
  const mark = (i, j) => { if (i < bx0) bx0 = i; if (i > bx1) bx1 = i; if (j < by0) by0 = j; if (j > by1) by1 = j; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (out[(j * cols + i) * 4 + 3] === 255) mark(i, j);
  return { cols, rows, data: out, ox: big.ox, oy: big.oy, cell: cf, x0: big.x0, y0: big.y0, fine: k, box: bx1 < 0 ? null : { x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1 } };
}
