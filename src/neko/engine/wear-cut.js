// @ts-nocheck
/**
 * 몸에 입는 옷의 '옷 본'(docs/neko-wear-look.md §4). 사용자 결정 2026-12-11: 무늬만 다른 쫄쫄이 하나가 아니라 옷의 스타일이
 * 제각각이게 — 전신 옷·윗옷·자켓·바지·망토·치마 달린 옷, 그리고 본이 자르지 않는 자유 옷(특별한 옷: 판타지·개그).
 * 기본 본의 모양은 실제 고양이 옷을 따랐다(사용자: 외부 레퍼런스를 찾아보고): 윗옷은 등이 꼬리 앞까지 길고 배가 짧다, 전신 옷은
 * 네 다리를 덮고 엉덩이 둘레가 열려 있다, 코트는 등을 덮고 배에 끈을 두른다, 망토는 목에 묶는다, 치마는 허리에서 엉덩이 쪽으로 퍼진다.
 *
 * 모델이 그린 도형은 옷감(색·무늬)이다. 옷의 모양은 본이 정한다: 몸통의 어디를 덮는지(on), 목둘레를 파는지(scoop), 몸 밖으로
 * 늘어지는 자락이 있는지(over — 자켓 밑단·망토 자락·치마), 다리를 어디까지 덮는지(legs — 소매·바짓가랑이).
 * 좌표는 몸통 로컬(오른쪽을 보는 고양이: +x 가슴, -x 엉덩이, -y 등, +y 배. 몸통은 x -46~50, y -31~31).
 *
 * composeGarment 가 옷 한 벌을 그림 두 장(몸 위·몸 밖 자락)으로 미리 굽는다 — 단(가장자리 띠)과 그늘까지. 엔진은 매 프레임 그 두 장을
 * 몸통 변환 그대로 찍기만 한다(몸 위 것은 몸통 외곽으로 오려 내고, 자락은 그대로). 미리보기(WearThumb)도 같은 그림을 쓴다
 */
import { drawShape, rgbFor } from "./gift-shape.js";
import { WEAR_FRAME, WEAR_BODY_OUTLINE } from "./wear-frame.js";

export const WEAR_CUTS = ["full", "top", "jacket", "pants", "cape", "dress", "free"];
/** 옷 그림 한 장이 덮는 로컬 상자: 몸통보다 넉넉하다(늘어지는 자락 몫) */
export const GARMENT_BOX = { x0: -66, y0: -44, w: 126, h: 100 };
/** 다리 뿌리(몸통 로컬) — 엔진 LEG_DEFS 순서: 먼 뒷발, 먼 앞발, 가까운 뒷발, 가까운 앞발 */
export const GARMENT_HIPS = [[-22, 13], [28, 13], [-27, 16], [23, 16]];
const HIPS = GARMENT_HIPS;
const B = 400; // 본의 바깥쪽 끝(몸통 밖은 엔진이 외곽으로 잘라 낸다)
const BODY = WEAR_BODY_OUTLINE.segs;
const INK = "58, 44, 52";

/** 본마다: on(경로) = 몸통에서 덮는 곳, scoop = 목둘레 [x, y, r], over(경로) = 몸 밖 자락, legs = 다리마다 덮는 길이(0~1, 뿌리→발) */
const capeHem = (D) => D.len === "short"
  ? (D.hem === "wave" ? [-42, 6, -36, 13, -30, 8, -22, 16, -14, 9, -5, 15, 3, 8, 12, 11, 20, 5] : [-42, 6, -10, 17, 20, 5])
  : D.hem === "wave" ? [-65, 32, -55, 34, -49, 26, -41, 34, -32, 25, -23, 31, -14, 21, -5, 25, 3, 14, 13, 15, 20, 6] : [-65, 32, -30, 35, 20, 6];
/** 접힌 모자(망토 말고 다른 옷): 목덜미 위로 솟은 주머니 */
const hoodPath = (p) => { p.moveTo(25, -36); p.quadraticCurveTo(22, -18, 5, -17.5); p.quadraticCurveTo(-13, -16.5, -23, -26.5); p.quadraticCurveTo(-17, -36, -3, -39); p.quadraticCurveTo(14, -44, 25, -36); p.closePath(); };
const CUTS = {
  // 전신 옷(우주복·잠옷): 목에서 엉덩이 앞까지와 네 다리. 엉덩이·꼬리 둘레는 열려 있다
  full: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-34, -B); p.lineTo(-34, -44); p.quadraticCurveTo(-44, 0, -32, 44); p.lineTo(-32, B); p.lineTo(B, B); p.closePath(); },
    scoop: [36, -27, 10], legs: [0.6, 0.6, 0.6, 0.6],
  },
  // 윗옷(티셔츠·스웨터): 등은 꼬리 앞까지 길고 배는 짧다(뒤 밑단이 비스듬하다). 앞다리에 짧은 소매
  top: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-30, -B); p.lineTo(-30, -44); p.quadraticCurveTo(-30, -6, -2, 44); p.lineTo(-2, B); p.lineTo(B, B); p.closePath(); },
    scoop: [36, -27, 11], legs: [0, 0.32, 0, 0.32],
  },
  // 자켓(코트): 등과 옆구리를 덮고 배는 열려 있다 — 배에는 끈 하나만 두른다. 가슴 앞이 열려 있고 앞다리에 긴 소매
  jacket: {
    on: (p) => {
      p.moveTo(44, -B); p.lineTo(-32, -B); p.lineTo(-32, -44); p.quadraticCurveTo(-42, -10, -30, 15); p.quadraticCurveTo(4, 21, 37, 15); p.quadraticCurveTo(48, -6, 44, -44); p.closePath();
      p.moveTo(-3, 12); p.lineTo(8, 12); p.lineTo(8, B); p.lineTo(-3, B); p.closePath(); // 배 끈
    },
    scoop: [35, -26, 12], legs: [0, 0.72, 0, 0.72],
  },
  // 바지: 허리에서 엉덩이까지와 뒷다리 발목 위까지
  pants: {
    on: (p) => { p.moveTo(-B, -B); p.lineTo(6, -B); p.lineTo(6, -44); p.quadraticCurveTo(15, 0, 4, 44); p.lineTo(4, B); p.lineTo(-B, B); p.closePath(); },
    legs: [0.84, 0, 0.84, 0],
  },
  // 망토: 목에 묶고 등을 덮으며 엉덩이 뒤로 자락이 늘어진다. 배와 다리는 안 덮는다
  cape: {
    on: (p, D) => {
      if (D.len === "short") { p.moveTo(B, -B); p.lineTo(-30, -B); p.lineTo(-30, 2); p.quadraticCurveTo(-8, 8, 22, 4); }
      else { p.moveTo(B, -B); p.lineTo(-B, -B); p.lineTo(-B, 22); p.quadraticCurveTo(-10, 24, 22, 8); }
      p.quadraticCurveTo(36, 8, 50, 6); p.lineTo(B, 6); p.closePath();
    },
    over: (p, D) => {
      p.moveTo(24, -34);
      if (D.neck === "hood") { p.quadraticCurveTo(14, -44, -3, -39); p.quadraticCurveTo(-17, -36, -23, -29); } else p.quadraticCurveTo(8, -33, -10, -31);
      if (D.len === "short") { p.quadraticCurveTo(-22, -32, -31, -26); p.quadraticCurveTo(-39, -14, -42, 6); }
      else { p.quadraticCurveTo(-26, -34, -37, -28); p.quadraticCurveTo(-49, -20, -54, 0); p.quadraticCurveTo(-58, 18, -65, 32); }
      const h = capeHem(D); for (let i = 2; i < h.length; i += 4) p.quadraticCurveTo(h[i], h[i + 1], h[i + 2], h[i + 3]);
      p.quadraticCurveTo(34, 12, 49, 5); p.lineTo(47, -6); p.quadraticCurveTo(34, -14, 24, -34); p.closePath();
    },
    legs: [0, 0, 0, 0],
  },
  // 치마 달린 옷: 윗옷에 허리에서 엉덩이 쪽으로 퍼지는 치마(튀튀)가 달렸다 — 치마는 몸 둘레보다 크게 퍼지고 끝이 물결이다
  dress: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-14, -B); p.lineTo(-14, B); p.lineTo(B, B); p.closePath(); },
    over: (p, D) => {
      const X = (x) => -6 + (x + 6) * (D.len === "short" ? 0.68 : 1), Y = (y) => y * (D.len === "short" ? 0.86 : 1);
      p.moveTo(-6, -33); p.quadraticCurveTo(X(-24), Y(-40), X(-39), Y(-47));
      if (D.hem === "wave" || D.hem === "lace") for (let i = 0; i < 4; i++) { const y0 = -47 + i * 23.5; p.quadraticCurveTo(X(-50), Y(y0 + 11.75), X(-40), Y(y0 + 23.5)); }
      else p.quadraticCurveTo(X(-47), 0, X(-39), Y(47));
      p.quadraticCurveTo(X(-24), Y(40), -6, 34); p.quadraticCurveTo(-12, 0, -6, -33); p.closePath();
    },
    scoop: [36, -27, 10], legs: [0, 0.3, 0, 0.3],
  },
  // 자유(특별한 옷): 본이 자르지 않는다 — 그린 것이 그대로 옷이다. 몸통 밖(위·뒤·아래)에 그린 것도 잘리지 않고 보인다
  free: { on: (p) => p.rect(-B, -B, 2 * B, 2 * B), free: true, legs: [0, 0, 0, 0] },
};

/** 본마다 차지하는 자리(앞의 것이 그 옷이 놓이는 자리). 전신 옷·치마 달린 옷은 윗옷·아랫옷을 다 차지한다 */
export const WEAR_CUT_SLOTS = { top: ["top"], jacket: ["top"], cape: ["top"], pants: ["bottom"], full: ["top", "bottom"], dress: ["top", "bottom"], free: ["top", "bottom"] };
/** 아는 본이면 그대로. 아니면 그 자리의 기본 본: 아랫옷 자리는 바지, 윗옷 자리는 윗옷, 자리를 모르면(옛 몸 자리) 전신 옷 */
export const cutOf = (cut, slot) => (typeof cut === "string" && Object.hasOwn(CUTS, cut) ? cut : slot === "bottom" ? "pants" : slot === "top" ? "top" : "full");

/** 옷 종류마다의 손질(몸통 로컬 좌표, 이미 옷감 위에만 칠해지는 문맥). 색은 옷감 바탕색에서 */
function kit(g, d) {
  const mix = (to, k, a = 1) => `rgba(${[0, 1, 2].map((j) => Math.round(d[j] + (to[j] - d[j]) * k)).join(",")},${a})`, dk = (k, a) => mix([58, 44, 52], k, a), lt = (k, a) => mix([255, 255, 255], k, a), ink = (a) => `rgba(${INK}, ${a})`, wh = (a) => `rgba(255,255,255,${a})`;
  /** 점 목록 [x, y, cx, cy, x, y …](첫 점 + 2차 곡선들)을 잇는 선 */
  const line = (p, w, col, dash) => { g.save(); g.lineCap = dash ? "butt" : "round"; g.lineJoin = "round"; g.lineWidth = w; g.strokeStyle = col; if (dash) g.setLineDash(dash); g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 4) g.quadraticCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3]); g.stroke(); g.restore(); };
  /** 당겨진 주름: 넓고 옅은 골 + 바로 위의 옅은 등 */
  const drag = (p, k = 1) => { for (const [w, a] of [[9, 0.018], [6.6, 0.022], [4.4, 0.026], [2.4, 0.03]]) line(p, w * k, ink(a)); const up = p.map((v, i) => v + (i % 2 ? -3.6 : -2) * k); for (const [w, a] of [[6, 0.022], [4, 0.028], [2, 0.034]]) line(up, w * k, wh(a)); };
  const stitch = (p, a = 0.55) => line(p, 0.7, wh(a), [1.8, 1.4]);
  const pt = (p, t) => { const u = 1 - t; return [u * u * p[0] + 2 * u * t * p[2] + t * t * p[4], u * u * p[1] + 2 * u * t * p[3] + t * t * p[5]]; };
  /** 띠(밑단·깃·허리단): 곡선 p 를 따라 폭 w. rib 이면 가로지르는 골, 양옆에 그늘 선 */
  const band = (p, w, col, rib) => {
    line(p, w + 1.6, ink(0.1)); g.save(); g.lineCap = "butt"; g.restore(); line(p, w, col);
    const n = rib ? Math.round((Math.hypot(p[4] - p[0], p[5] - p[1]) * 1.12) / rib) : 0;
    for (let i = 0; i <= n; i++) { const t = i / n, [x, y] = pt(p, t), [x2, y2] = pt(p, Math.min(1, t + 0.01)), [x1, y1] = pt(p, Math.max(0, t - 0.01)), L = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / L, ny = (x2 - x1) / L; g.lineWidth = rib * 0.32; g.strokeStyle = ink(0.17); g.beginPath(); g.moveTo(x - nx * w * 0.46, y - ny * w * 0.46); g.lineTo(x + nx * w * 0.46, y + ny * w * 0.46); g.stroke(); }
    const off = (k) => { const [a, b] = [pt(p, 0.02), pt(p, 0)], q = [p[2] - p[0], p[3] - p[1], p[4] - p[2], p[5] - p[3]].map((v) => v), N = (x, y) => { const L = Math.hypot(x, y) || 1; return [-y / L, x / L]; }, A = N(q[0], q[1]), B = N(q[2], q[3]), M = N(q[0] + q[2], q[1] + q[3]); void a; void b; return [p[0] + A[0] * k, p[1] + A[1] * k, p[2] + M[0] * k, p[3] + M[1] * k, p[4] + B[0] * k, p[5] + B[1] * k]; };
    line(off(-w * 0.3), w * 0.22, wh(0.14)); line(off(w / 2), 0.8, ink(0.24)); return off;
  };
  const button = (x, y, r = 2, col = lt(0.62)) => { g.fillStyle = ink(0.28); g.beginPath(); g.arc(x + 0.5, y + 0.8, r, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = ink(0.25); g.lineWidth = 0.4; g.beginPath(); g.arc(x, y, r * 0.72, 0, 7); g.stroke(); g.fillStyle = ink(0.6); for (const k of [-0.55, 0.55]) { g.beginPath(); g.arc(x + k, y, 0.36, 0, 7); g.fill(); } };
  return { mix, dk, lt, ink, wh, line, drag, stitch, band, button, pt };
}
/** 머리 밑으로 드러나는 목둘레 선(머리는 몸통 앞 위를 넓게 덮는다): 등 쪽 목덜미 → 턱 밑 가슴 */
const NECK = [6, -36, 14, -7, 50, 0];
/** 본마다 달 수 있는 장식. 나머지는 골라도 안 그린다 */
export const DECO_FOR = {
  full: ["neck", "hem", "close", "pocket"], top: ["neck", "hem", "close", "pocket"], jacket: ["neck", "hem", "close", "pocket"],
  pants: ["hem", "close", "pocket"], cape: ["neck", "hem", "close", "len"], dress: ["neck", "hem", "close", "len"], free: [],
};
const decoFor = (cut, deco) => { const ok = DECO_FOR[cutOf(cut)], out = {}; for (const k of ok) if (deco && deco[k]) out[k] = deco[k]; if (deco && deco.c) out.c = deco.c; return out; };
/** 점 목록 [x, y, cx, cy, x, y …] 의 곡선마다 하나씩 */
const segs = (p) => { const o = []; for (let i = 0; i + 5 < p.length; i += 4) o.push(p.slice(i, i + 6)); return o; };
/** 장식을 그리는 붓들. T = 네코가 고른 장식 색(없으면 옷감에서 만든 색) */
function trims(g, d, T, pix) {
  const K = kit(g, d), { dk, lt, ink, wh, line, stitch, band, button, pt } = K, dark = d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11 < 110;
  const css = (k = 0) => (T ? `rgb(${T.map((v, j) => Math.round(v + ([58, 44, 52][j] - v) * k)).join(",")})` : null), pale = T ? css() : lt(0.75);
  const beads = (p, r, col, hole) => { for (const q of segs(p)) { const L = Math.hypot(q[4] - q[0], q[5] - q[1]) * 1.1, n = Math.max(1, Math.round(L / (r * 1.7))); for (let i = 0; i <= n; i++) { const [x, y] = pt(q, i / n); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = ink(0.16); g.lineWidth = 0.55; g.beginPath(); g.arc(x, y, r, 0.2, 2.8); g.stroke(); if (hole) { g.fillStyle = ink(0.2); g.beginPath(); g.arc(x, y, r * 0.26, 0, 7); g.fill(); } } } };
  /** 밑단 하나: p 를 따라 */
  const hem = (kind, p, w = 7) => {
    if (kind === "rib") for (const q of segs(p)) band(q, w, css() || dk(0.09), 2.1);
    else if (kind === "wave") { beads(p, w * 0.55, css() || lt(0.14)); line(p, 0.8, ink(0.2)); }
    else if (kind === "lace") { beads(p, w * 0.42, pale, true); line(p, 1.1, ink(0.12)); }
    else if (kind === "trim") { line(p, w * 0.62, css() || (dark ? lt(0.45) : dk(0.5))); line(p.map((v, i) => v + (i % 2 ? -0.6 : 0.6)), 0.7, wh(0.25)); }
    else { line(p, w * 0.7, dk(0.07)); stitch(p.map((v, i) => v + (i % 2 ? 0 : 2.8)), 0.4); } // 접어 박은 단
  };
  const neck = (kind) => {
    if (kind === "rib") band(NECK, 7, css() || dk(0.08), 2.1);
    else if (kind === "collar") { band(NECK, 9.5, css() || dk(0.14)); line([11.2, -36.5, 18, -11, 50, -4], 0.9, wh(0.25)); g.fillStyle = css(0.06) || dk(0.18); g.beginPath(); g.moveTo(24, -8); g.lineTo(41, 1); g.lineTo(29, 10.5); g.quadraticCurveTo(24, 4, 20, -2); g.closePath(); g.fill(); line([29, 10.5, 24, 4, 20, -2], 0.8, ink(0.3)); }
    else if (kind === "lace") { band(NECK, 6, pale); beads([3.4, -36, 11, -4, 50, 4], 2.6, pale, true); }
    else if (kind === "hood") { band(NECK, 8, dk(0.1)); }
    else line(NECK, 4, dk(0.1)); // 민깃: 가는 단
  };
  const bow = (x, y, k = 1, tail = true) => {
    const col = css() || dk(0.2), kn = css(pix ? 0.45 : 0.18) || dk(pix ? 0.55 : 0.32); g.save(); g.translate(x, y);
    if (pix) { // 픽셀 모드: 잔 선은 뭉개진다 — 크고 단순하게(고리 둘과 진한 매듭만)
      const q = Math.max(1, k * 1.15); g.scale(q, q); g.fillStyle = col; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(0, -2); g.lineTo(s * 8.6, -5.2); g.lineTo(s * 8.6, 5.2); g.lineTo(0, 2); g.closePath(); } g.fill();
      g.fillStyle = kn; g.fillRect(-1.9, -2.4, 3.8, 4.8); g.restore(); return;
    }
    g.scale(k, k);
    if (tail) { line([1, 1, -6, 7, -9, 17], 3.2, ink(0.12)); line([0, 1, -7, 7, -10, 17], 2.8, col); line([1, 1, -2, 10, 0, 19], 2.8, col); }
    for (const s of [-1, 1]) { g.fillStyle = col; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 4, -8, s * 13, -8, s * 12.4, -1); g.bezierCurveTo(s * 12, 6, s * 4, 5, 0, 0); g.fill(); g.strokeStyle = ink(0.2); g.lineWidth = 0.7; g.stroke(); line([s * 2, 0, s * 6, -2.4, s * 9, -2.6], 0.8, ink(0.25)); line([s * 5, -4.8, s * 9, -6, s * 11, -3], 0.8, wh(0.4)); }
    g.fillStyle = kn; g.beginPath(); g.ellipse(0, 0, 2.9, 2.6, 0, 0, 7); g.fill(); g.restore();
  };
  const clasp = (x, y) => { g.fillStyle = ink(0.3); g.beginPath(); g.arc(x + 0.6, y + 1, 4.4, 0, 7); g.fill(); const c = T || [232, 185, 62], m = (to, k) => `rgb(${c.map((v, j) => Math.round(v + (to[j] - v) * k)).join(",")})`, mg = g.createRadialGradient(x - 1.6, y - 1.6, 0.4, x, y, 4.4); mg.addColorStop(0, m([255, 255, 255], 0.75)); mg.addColorStop(0.5, m([255, 255, 255], 0)); mg.addColorStop(1, m([58, 44, 52], 0.5)); g.fillStyle = mg; g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill(); g.strokeStyle = ink(0.3); g.lineWidth = 0.7; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.stroke(); };
  /** 여밈 줄: 겹친 단과 단추 n 개 */
  const placket = (p, n = 3) => { line(p, 6, dk(0.05)); line(p.map((v, i) => v + (i % 2 ? 0 : -3)), 0.9, ink(0.28)); for (let i = 0; i < n; i++) { const [x, y] = pt(p, (i + 0.6) / n); button(x, y, 2.2, css() || lt(0.62)); } };
  const pocket = (kind, x, y, w = 17, h = 15) => {
    g.fillStyle = ink(0.16); g.beginPath(); g.roundRect(x + 0.6, y + 0.8, w, h, 2.6); g.fill(); g.fillStyle = dk(0.06); g.beginPath(); g.roundRect(x, y, w, h, 2.6); g.fill();
    const b = y + h - 1.7; stitch([x + 1.7, y + 3, x + 1.7, b, x + 3.4, b, x + w / 2, b, x + w - 3.4, b, x + w - 1.7, b, x + w - 1.7, y + 3], 0.5);
    if (kind === "flap") { g.fillStyle = css() || dk(0.18); g.beginPath(); g.moveTo(x - 0.8, y - 0.6); g.lineTo(x + w + 0.8, y - 0.6); g.lineTo(x + w + 0.6, y + 4.8); g.quadraticCurveTo(x + w / 2, y + 8.6, x - 0.6, y + 4.8); g.closePath(); g.fill(); line([x - 0.6, y + 4.8, x + w / 2, y + 8.6, x + w + 0.6, y + 4.8], 0.9, ink(0.3)); button(x + w / 2, y + 4, 1.9); }
    else line([x, y + 1, x + w / 2, y + 1.4, x + w, y + 1], 2.2, css() || dk(0.18));
  };
  return { ...K, hem, neck, bow, clasp, placket, pocket, css, pale };
}
/** 몸 위 그림의 손질. 늘 있는 것은 주름·솔기·접어 박은 단뿐이고, 나머지는 네코가 고른 장식(D)만 그린다 */
function details(g, cut, d, D, T, pix) {
  const t = trims(g, d, T, pix), { dk, lt, ink, wh, line, drag, stitch, band } = t;
  if (cut === "top") {
    if (D.hem === "rib") for (let i = 0; i < 17; i++) { const x = -34 + i * 4.6; line([x, -40, x + 4, 0, x + 15, 40], 0.9, ink(0.055)); line([x - 1.2, -40, x + 2.8, 0, x + 13.8, 40], 0.7, wh(0.075)); } // 뜨개 골
    drag([24, 6, 10, 2, -4, 8]); drag([26, 12, 14, 16, 4, 24], 0.8); drag([4, -28, -6, -16, -10, -4], 0.9);
    t.hem(D.hem, [-27, -44, -27, -6, 1, 44], 7.5);
    if (D.close === "buttons") t.placket([-7, -32, -4, -8, 9, 22]);
    if (D.pocket) t.pocket(D.pocket, -21, -8, 15, 14);
  } else if (cut === "full") {
    drag([24, 6, 12, 4, 2, 12]); drag([-12, 26, -2, 18, 8, 22], 0.9); drag([2, -28, -6, -14, -4, -2], 0.8);
    t.hem(D.hem, [-31.5, -44, -41, 0, -29.5, 44], 6);
    if (D.close === "buttons") { // 엉덩이 덮개와 단추
      g.fillStyle = dk(0.07); g.beginPath(); g.moveTo(-60, -40); g.lineTo(-20, -40); g.quadraticCurveTo(-13, -12, -21, 12); g.lineTo(-60, 12); g.closePath(); g.fill();
      line([-20, -40, -13, -12, -21, 12], 1, ink(0.3)); line([-21, 12, -30, 14, -40, 12], 1, ink(0.22)); for (const [x, y] of [[-20.6, -25], [-18.6, -8], [-22.2, 8]]) t.button(x, y, 2.1, t.css() || lt(0.62));
    } else line([-8, -34, -4, -6, -10, 24], 0.8, ink(0.15));
    if (D.pocket) t.pocket(D.pocket, -14, -10, 16, 14);
  } else if (cut === "jacket") {
    drag([28, 2, 16, -2, 4, 2]); drag([-22, -22, -26, -10, -24, 4], 0.8);
    t.hem(D.hem, [-31, -44, -40.5, -10, -29, 14, 4, 20, 36, 14, 47, -6, 43, -44], D.hem === "rib" ? 6.5 : 5);
    if (D.close === "buttons") t.placket([0, -34, 5, -8, 7, 13]);
    if (D.pocket) t.pocket(D.pocket, -21, -10);
    g.strokeStyle = "#c9cdd2"; g.lineWidth = 1.7; g.beginPath(); g.roundRect(-5.6, 17, 16, 7, 1.4); g.stroke(); line([2.4, 17, 2.4, 20, 2.4, 24], 1.2, "#e3e6ea"); // 배 끈의 버클
  } else if (cut === "pants") {
    const W1 = [1.6, -44, 10.2, 0, -0.4, 44]; drag([-6, 10, -16, 14, -22, 24]); drag([-4, -4, -12, 0, -16, 8], 0.8);
    line([-20, -30, -12, 2, -24, 30], 0.8, ink(0.17)); stitch([-18.4, -30, -10.4, 2, -22.4, 30], 0.35);
    if (D.hem === "rib") for (let i = 0; i < 11; i++) { const y = -30 + i * 6, x = t.pt(W1, (y + 44) / 88)[0]; line([x - 4, y, x - 10, y + 1, x - 15 + (i % 3) * 2, y + (i % 2 ? 2.4 : -1)], 1.6, ink(0.07)); line([x - 4, y - 1.5, x - 9, y - 0.8, x - 13, y], 0.9, wh(0.1)); }
    t.hem(D.hem, W1, 8);
    if (D.close === "buttons") { t.button(4.6, -13, 2.3, t.css() || lt(0.62)); t.button(5.6, -1, 2.3, t.css() || lt(0.62)); }
    if (D.close === "clasp") { g.strokeStyle = "#c9cdd2"; g.lineWidth = 1.8; g.beginPath(); g.roundRect(0.6, -6, 10, 9, 1.6); g.stroke(); line([5.6, -1.5, 8, -1.5, 10.6, -1.5], 1.3, "#e3e6ea"); }
    if (D.pocket) t.pocket(D.pocket, -38, -15, 16, 15);
  } else if (cut === "dress") {
    drag([24, 6, 12, 4, 4, 12], 0.8); drag([20, 14, 12, 18, 4, 26], 0.8);
    if (D.close === "buttons") t.placket([2, -34, 5, -8, 8, 22]);
    band([-9, -44, -6.4, 0, -9, 44], 4.6, t.css() || dk(0.13)); // 허리선
  }
  if (cut !== "pants" && cut !== "cape") { t.neck(D.neck); if (D.close === "clasp") t.clasp(37, 5); }
  if (D.close === "bow") { if (cut === "pants") t.bow(pix ? -2 : 5.6, -3, 0.8); else if (cut === "top" || cut === "full" || cut === "jacket") t.bow(pix ? 30 : 36, pix ? 6 : 7, 0.78); } // 목 앞에서 묶는다(옆구리에 떠 있지 않게)
}
/** 접힌 모자(자락 그림에) */
function hoodArt(g, t) {
  const { dk, lt, ink, line, drag } = t;
  g.fillStyle = dk(0.06); g.beginPath(); hoodPath(g); g.fill();
  g.fillStyle = t.css() || lt(0.55); g.beginPath(); g.moveTo(25, -37); g.quadraticCurveTo(14, -44, -1, -38.4); g.quadraticCurveTo(-9, -35, -3, -32.5); g.quadraticCurveTo(9, -28.5, 25, -32); g.closePath(); g.fill(); line([25, -32, 9, -28.5, -3, -32.5], 1.1, ink(0.3)); line([-3, -32.5, -12, -30, -20, -26.5], 1, ink(0.16)); drag([20, -26, 8, -22, -7, -27], 0.6);
}
/** 몸 밖 자락(치마·망토·모자)의 손질 */
function overDetails(g, cut, d, D, T, pix) {
  const t = trims(g, d, T, pix), { line, ink, wh, lt, dk } = t;
  if (cut === "dress") {
    const sx = D.len === "short" ? 0.68 : 1, sy = D.len === "short" ? 0.86 : 1, X = (x) => -6 + (x + 6) * sx, n = 7, frill = D.hem === "wave" || D.hem === "lace";
    const tier = (x, amp) => { g.moveTo(X(x), -47 * sy); for (let i = 0; i <= n; i++) { const y = (-47 + (i * 94) / n) * sy; g.quadraticCurveTo(X(x - amp), y - (47 / n) * sy, X(x + (i % 2 ? 0.8 : -0.8)), y); } };
    if (frill) for (const [x, amp, a] of [[-36, 3.4, 0.34], [-27, 3, 0.26], [-19, 2.6, 0.2]]) { g.fillStyle = lt(0.55, a); g.beginPath(); tier(x, amp); g.lineTo(-6, 46); g.lineTo(-6, -46); g.closePath(); g.fill(); g.strokeStyle = ink(0.13); g.lineWidth = 0.9; g.beginPath(); tier(x, amp); g.stroke(); }
    for (let i = 0; i < 12; i++) { const v = i / 11, y0 = -27 + v * 54, y1 = (-45 + v * 90) * sy, L = X(i % 2 ? -44 : frill ? -30 : -38); line([-9, y0, X(-20), (y0 * 1.2 + y1) / 2.2, L, y0 + (y1 - y0) * 0.9], i % 2 ? 1.8 : 1.2, ink(frill ? 0.05 : 0.075)); line([-9, y0 - 1.6, X(-20), (y0 * 1.2 + y1) / 2.2 - 1.8, L, y0 + (y1 - y0) * 0.9 - 2], 1, wh(0.1)); }
    const edge = [X(-38), -47 * sy, X(-46), 0, X(-38), 47 * sy];
    if (D.hem === "lace") t.hem("lace", [X(-40), -46 * sy, X(-46), 0, X(-40), 46 * sy], 7.5); else if (D.hem === "wave") line([X(-41), -47 * sy, X(-50), 0, X(-41), 47 * sy], 1.4, wh(0.4)); else t.hem(D.hem, edge, 6);
    if (D.close === "bow") t.bow(-11, -20, 0.95);
  }
  if (cut === "cape") {
    const h = capeHem(D), short = D.len === "short";
    const sh = g.createLinearGradient(0, -34, 0, 32); sh.addColorStop(0, wh(0.1)); sh.addColorStop(0.45, ink(0)); sh.addColorStop(1, ink(0.16)); g.fillStyle = sh; g.fillRect(-70, -46, 130, 90);
    const folds = short ? [[[2, -30, -22, -24, -34, 6], 0.8], [[8, -27, -8, -14, -18, 12], 0.85], [[15, -21, 5, -8, -2, 11], 0.8]] : [[[2, -30, -30, -24, -50, 28], 1], [[6, -28, -16, -14, -32, 26], 1.05], [[12, -24, 0, -8, -15, 22], 1], [[18, -18, 12, -6, 3, 14], 0.8]];
    for (const [p, k] of folds) { for (const [w, a] of [[8, 0.045], [5, 0.055], [2.4, 0.08]]) line(p, w * k, ink(a)); const u = p.map((v, i) => v + (i % 2 ? -1 : -5) * k); for (const [w, a] of [[5, 0.05], [2.2, 0.08]]) line(u, w * k, wh(a)); }
    if (D.hem === "wave") { line(h, 7, t.css() || lt(0.62)); line(h.map((v, i) => v + (i % 2 ? -3.7 : 0.6)), 0.9, ink(0.28)); }
    else if (D.hem) t.hem(D.hem, h.map((v, i) => v + (i % 2 ? -2 : 0)), 6.5); else { line(h, 5, dk(0.1)); t.stitch(h.map((v, i) => v + (i % 2 ? -4 : 0.5)), 0.4); }
    // 목을 둘러 가슴 앞에서 여미는 깃
    line([20, -24, 27, -2, 50, 0], 9, D.neck && D.neck !== "hood" && t.css() || dk(0.16)); line([17, -20, 23, 5, 50, 5], 0.9, ink(0.26)); line([23.4, -25, 30, -6, 50, -3.6], 1, wh(0.25));
    if (D.neck === "rib") t.neck("rib"); if (D.neck === "lace") { const q = [18, -22, 24, 5, 50, 5.4]; t.hem("lace", q, 7); }
    if (D.neck === "collar") { g.fillStyle = t.css(0.05) || dk(0.22); g.beginPath(); g.moveTo(24, -34); g.quadraticCurveTo(10, -30, 6, -20); g.quadraticCurveTo(20, -2, 40, 6); g.lineTo(48, -4); g.quadraticCurveTo(32, -12, 24, -34); g.closePath(); g.fill(); line([6, -20, 20, -2, 40, 6], 0.9, ink(0.3)); }
    if (D.neck === "hood") { g.fillStyle = ink(0.16); g.beginPath(); g.moveTo(25, -33); g.quadraticCurveTo(24, -15, 5, -14.5); g.quadraticCurveTo(-14, -14, -26, -26); g.closePath(); g.fill(); hoodArt(g, t); }
    if (D.close === "clasp") t.clasp(33, 2); if (D.close === "bow") t.bow(33, 3, 0.62); if (D.close === "buttons") { t.button(30, 0, 2.2, t.css() || lt(0.62)); t.button(38, 1.5, 2.2, t.css() || lt(0.62)); }
  } else if (D.neck === "hood") hoodArt(g, t);
}
/** 옷감의 바탕색: 모델이 그린 면 중 가장 넓은 것의 색(모델이 칸을 다 안 칠해도 옷에 구멍이 나지 않게 밑에 깐다) */
function baseColor(shape) {
  let best = "gray", area = -1;
  for (const p of shape.parts) {
    const a = p.t === "circle" ? Math.PI * p.r * p.r : p.t === "ellipse" ? Math.PI * p.rx * p.ry : p.t === "rrect" ? p.w * p.h
      : p.t === "poly" ? Math.abs(p.pts.reduce((s, q, i) => { const w = p.pts[(i + 1) % p.pts.length]; return s + q[0] * w[1] - w[0] * q[1]; }, 0)) / 2 : 0;
    if (a > area && !(p.a < 1)) { area = a; best = p.c; }
  }
  return best;
}

/**
 * 옷 한 벌을 굽는다. R = 로컬 1 의 px, makeCanvas(w, h) = 그림판을 만드는 함수.
 * 돌려주는 것: on(몸 위 — 엔진이 몸통 외곽으로 오려 내 찍는다) · over(몸 밖 자락, 없으면 null) · box(둘의 로컬 상자) ·
 * legs(다리마다 { reach, col, cuff } 또는 null — 소매·바짓가랑이의 길이와 색) · covers(x, y)(그 로컬 점을 옷이 덮나 — 털 다발 숨기기)
 */
export function composeGarment(shape, cut, R, makeCanvas, pix = false) {
  cut = cutOf(cut);
  const D = decoFor(cut, shape.deco), T = D.c ? rgbFor(D.c) : null, spec0 = CUTS[cut], hood = D.neck === "hood" && cut !== "cape" && cut !== "pants" && !spec0.free,
    spec = { ...spec0, on: (p) => spec0.on(p, D), over: spec0.over || hood ? (p) => { spec0.over?.(p, D); if (hood) hoodPath(p); } : undefined }, box = GARMENT_BOX, f = WEAR_FRAME.top;
  const W = Math.ceil(box.w * R), H = Math.ceil(box.h * R);
  const local = (g) => g.setTransform(R, 0, 0, R, -box.x0 * R, -box.y0 * R);
  // 옷감: 바탕색을 상자 전체에 깔고(선물과 같은 입체 칠), 그 위에 모델이 그린 무늬
  const fabric = makeCanvas(W, H), fg = fabric.getContext("2d");
  if (!fg) return null;
  local(fg);
  // 자유 본은 바탕을 깔지 않는다: 그린 것만 옷이다(가장자리 그림자도 선물처럼)
    if (!spec.free) drawShape(fg, { parts: [{ t: "rrect", x: 0, y: -16, w: 32, h: 32, rad: 0, rot: 0, c: baseColor(shape) }] }, box.x0 + box.w / 2, box.y0 + box.h + 14, (box.w + 28) / 32, 0, null, false, true);
  // 소매·바짓가랑이의 색은 바탕색에서(무늬 위에서 집으면 물방울 하나의 색이 소매 전체가 된다): 무늬를 얹기 전에 다리 뿌리 자리를 읽어 둔다
  const pick = (x, y) => { try { return fg.getImageData(Math.round((x - box.x0) * R), Math.round((y - box.y0) * R), 1, 1).data; } catch { return null; } };
  const hipRgb = HIPS.map(([x, y]) => pick(x, y));
  drawShape(fg, shape, f.ox, f.oy, f.u, 0, null, false, !spec.free);
  /** 본의 한 조각: 경로 안에만 옷감을 옮기고, 그 위에 단(가장자리 띠)과 그늘을 얹는다 */
  const piece = (path, scoop, shade) => {
    const cv = makeCanvas(W, H), g = cv.getContext("2d");
    if (!g) return null;
    local(g);
    g.save(); g.beginPath(); path(g); g.clip();
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fabric, 0, 0); local(g);
    g.restore();
    if (scoop) { g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(scoop[0], scoop[1], scoop[2], 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = "source-atop";
    // 단: 잘린 가장자리를 따라 살짝 어두운 띠(몸통 밖으로 나간 가장자리는 엔진이 잘라 내 안 보인다). 자유 본은 자르지 않아 단이 없다
    if (!spec.free) {
      g.strokeStyle = `rgba(${INK}, 0.2)`; g.lineWidth = 3.4; g.lineJoin = "round";
      g.beginPath(); path(g); g.stroke();
      if (scoop) { g.beginPath(); g.arc(scoop[0], scoop[1], scoop[2], 0, Math.PI * 2); g.stroke(); }
    }
    shade(g);
    g.globalCompositeOperation = "source-over";
    return cv;
  };
  // 몸 위: 배 쪽으로 갈수록 그늘
  const on = piece(spec.on, spec.scoop, (g) => {
    const gr = g.createLinearGradient(0, -6, 0, 34);
    gr.addColorStop(0, `rgba(${INK}, 0)`); gr.addColorStop(1, `rgba(${INK}, 0.17)`);
    g.fillStyle = gr; g.fillRect(box.x0, box.y0, box.w, box.h);
    if (!spec.free) details(g, cut, hipRgb.find((d) => d && d[3]) || [167, 163, 156], D, T, pix);
  });
  // 자락: 몸에 붙은 쪽에 그늘, 늘어지는 결을 따라 옅은 주름 선 셋
  // 자유 본의 몸 밖 그림: 그린 것 전부에서 몸통 안쪽(쉬는 자세의 외곽을 조금 줄인 것)을 뺀 나머지 — 몸통 가장자리에서 몸 위 그림과 겹쳐 틈이 없다
  const outside = spec.free ? piece(spec.on, null, (g) => {
    g.globalCompositeOperation = "destination-out";
    g.save(); g.translate(2, 0); g.scale(0.9, 0.86); g.translate(-2, 0);
    g.beginPath(); g.moveTo(-45, 2);
    for (const [a, b2, d] of BODY) g.bezierCurveTo(a[0], a[1], b2[0], b2[1], d[0], d[1]);
    g.closePath(); g.fill(); g.restore();
  }) : null;
  const over = outside || (spec.over ? piece(spec.over, null, (g) => {
    g.strokeStyle = `rgba(${INK}, 0.1)`; g.lineWidth = 1.2; g.lineCap = "round";
    const fold = cut === "dress" ? [[-10, -22, -42, -30], [-12, -2, -46, -4], [-10, 22, -42, 30]] : [];
    for (const [x0, y0, x1, y1] of fold) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + 2, (y0 + y1) / 2, x1, y1); g.stroke(); }
    overDetails(g, cut, hipRgb.find((d) => d && d[3]) || [167, 163, 156], D, T, pix);
  }) : null);
  if (!on) return null;
  // 소매·바짓가랑이: 다리 뿌리 자리의 바탕색(끝동은 조금 어둡게)
  const legs = spec.legs.map((reach, i) => {
    if (!reach) return null;
    const d = hipRgb[i] && hipRgb[i][3] ? hipRgb[i] : [167, 163, 156, 255];
    const mix = (k) => `rgb(${[0, 1, 2].map((j) => Math.round(d[j] + ((j === 0 ? 58 : j === 1 ? 44 : 52) - d[j]) * k)).join(",")})`;
    return { reach, col: mix(0.06), cuff: T && D.hem && D.hem !== "plain" ? `rgb(${T.join(",")})` : mix(D.hem === "rib" ? 0.2 : 0.13), rib: D.hem === "rib" };
  });
  // 덮는 곳: 몸 위 그림의 불투명한 자리(한 번 읽어 둔다)
  let alpha = null;
  try { alpha = on.getContext("2d").getImageData(0, 0, W, H).data; } catch { alpha = null; }
  const covers = (x, y) => {
    const px = Math.round((x - box.x0) * R), py = Math.round((y - box.y0) * R);
    return !!alpha && px >= 0 && py >= 0 && px < W && py < H && alpha[(py * W + px) * 4 + 3] > 96;
  };
  return { on, over, box, legs, covers };
}
