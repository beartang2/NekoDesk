// @ts-nocheck
import { pixelate, PIXEL_LOOK } from "./pixelate.js";
/**
 * 선물 모양: 모델이 적은 도형 목록(데이터)을 검사하고, 네코와 같은 그림체로 그린다. 설계: docs/neko-gifts.md §2.
 *
 * 모델은 모양만 정하고 그림체는 여기서 입힌다 — 선 없는 면에 위는 밝고 아래는 살짝 어두운 입체, 옅은 가장자리
 * 그림자, 팔레트 색. 그래야 어떤 모양이 와도 네코·소품(상자·그릇)과 어울린다. 모양은 데이터일 뿐이라 eval 하지
 * 않고, 이상한 값은 잘라 내거나 버린다.
 *
 * 알아보게 하는 건 모양의 몫이다: 정확한 실루엣(poly 는 round 0 이면 뾰족), 특징을 긋는 line(잎맥·꼭지·주름),
 * 같은 색의 .dark·.light 로 그늘과 무늬.
 *
 * 좌표: 32×32 칸, 가운데 x = 0, 바닥 y = 0(위가 음수). 그릴 때 unit(px/칸)을 곱한다.
 *
 * img(모양에 하나): 그림(작은 PNG data URL)을 칸 (x, y 가운데, w×h) 안에 비율 그대로, 도형 위에 — 채팅에서 그린 낙서를 액자에 넣은 선물.
 * 모델에게는 안 알린다(툴 스키마에 없다). 그림은 처음 그릴 때 읽기 시작해 다 읽으면 onShapeImage 구독자에게 알린다.
 *
 * 움직임(도형마다, 선택 — docs/neko-gifts.md §2-1): mv = "spin"(축 둘레로 계속 돈다)·"swing"(축에 매달려 좌우로)·"bob"(위아래로 살짝),
 * ax·ay = 축(spin·swing). 같은 축을 적은 도형은 같이 움직인다. 적힌 대로가 멈춘 모습이고(썸네일·움직임 줄이기), 시각 t 를 주면 움직인다.
 * 잘못된 mv 는 버리고 도형은 그대로 그린다. 도형 안에 두어 모양과 같이 저장·동기화된다 — 이 칸을 모르는 옛 버전은 멈춘 그림으로 그린다
 *
 * 비침(도형마다, 선택): a = 0.2~0.9(0.05 단위). 적은 도형은 그만큼만 칠해 뒤의 도형·배경이 비쳐 보인다. 없으면 안 비친다(1 은 적지 않는다).
 * 모양과 같이 저장·동기화되고, 이 칸을 모르는 옛 버전은 안 비치게 그린다. 가장자리 그림자는 안 비치는 도형에만 둔다(drawShape)
 *
 * run(모양에 하나, true 만): 혼자 달리는 물건 — 바닥에 놓여 있으면 가끔 짧게 달리다 선다(decor-draw isRunner·runRest·runKick)
 */

/** 팔레트 이름 → 실제 색. 소품과 같은 채도·밝기로 맞춰 둔다. 이름 뒤에 .dark·.light 를 붙이면 같은 색의 그늘·밝은 쪽 */
export const GIFT_PALETTE = {
  red: "#e46a5e", orange: "#f0a04b", yellow: "#f5cf55", green: "#7fbf6a", teal: "#5fc0b0", blue: "#6fa8e0",
  purple: "#a98ad8", pink: "#f2a7b8", brown: "#b07a4a", gray: "#a7a39c", white: "#f4f1ea", black: "#3a3634",
  gold: "#e8b93e", silver: "#c9cdd2",
};
/** 모델에게 보여 줄 색 이름 전부(툴 스키마의 enum) */
export const GIFT_COLORS = Object.keys(GIFT_PALETTE).flatMap((c) => [c, `${c}.dark`, `${c}.light`]);
const KINDS = new Set(["circle", "ellipse", "rrect", "poly", "line", "dot"]);
/** 도형의 움직임 종류(툴 스키마의 enum) */
export const MOVES = ["spin", "swing", "bob"];
/** 그림 data URL: png·webp·jpeg base64 만, 길이 상한(긴 변 256px 낙서가 수십 KB) */
const IMG_SRC = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;
export const IMG_MAX = 120_000;
/** 도형 상한. 넘는 것은 뒤에서부터 버린다(뒤에 적은 게 위라 마무리 도형이 먼저 사라진다) — 그리기 호출이 버린 수를 로그에 남긴다(gift-draw partsCut) */
export const MAX_PARTS = 40;
/** 비침(a) 범위: 이보다 옅으면 안 보이고, A_MAX 를 넘으면 안 비치는 것으로 친다(칸을 안 둔다) */
const A_MIN = 0.2, A_MAX = 0.9;
const HALF = 16;

const num = (v, lo, hi, dflt) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
// 자기 칸만 본다: "constructor"·"toString" 같은 이름이 프로토타입을 타고 통과하면 그릴 때 예외가 나고,
// 그 모양이 선물함에 저장돼 켤 때마다 엔진이 멈췄다
function color(c) {
  if (typeof c !== "string") return "gray";
  const [base, tone, extra] = c.split(".");
  if (extra !== undefined || (base !== "accent" && base !== "santa" && !Object.hasOwn(GIFT_PALETTE, base))) return "gray";
  return tone === "dark" || tone === "light" ? `${base}.${tone}` : base;
}
/** 빛 색(glow): 팔레트 이름만. 아니면 빛 없음(undefined) — 색 칸처럼 회색으로 바꾸지 않는다 */
const glowColor = (c) => (typeof c === "string" && color(c) === c ? c : undefined);
const point = (q) => [num(q[0], -HALF, HALF, 0), num(q[1], -2 * HALF, 0, 0)];
const points = (pts, max) => (Array.isArray(pts) ? pts.filter((q) => Array.isArray(q) && q.length >= 2).slice(0, max).map(point) : []);

/** 동글동글한 조약돌. 모양이 다 망가졌을 때 대신 쓴다. */
export const DEFAULT_SHAPE = Object.freeze({
  v: 1,
  parts: [
    { t: "ellipse", x: 0, y: -6, rx: 9, ry: 6, rot: 0, c: "gray" },
    { t: "ellipse", x: 2.5, y: -4, rx: 3, ry: 1.4, rot: 0.3, c: "gray.dark" },
    { t: "dot", x: -3, y: -9, r: 1.2, c: "white" },
  ],
});

/** 받은 모양을 그릴 수 있는 꼴로 바꾼다. 쓸 만한 도형이 없으면 DEFAULT_SHAPE. */
export function validateShape(raw) {
  const list = raw && Array.isArray(raw.parts) ? raw.parts : [];
  const parts = [];
  let kept = 0;
  for (const p of list) {
    if (parts.length >= MAX_PARTS) break;
    if (!p || typeof p !== "object" || !KINDS.has(p.t)) continue;
    const x = num(p.x, -HALF, HALF, 0), y = num(p.y, -2 * HALF, 0, -HALF), c = color(p.c);
    if (p.t === "circle") parts.push({ t: "circle", x, y, r: num(p.r, 0.8, HALF, 4), c });
    else if (p.t === "ellipse") parts.push({ t: "ellipse", x, y, rx: num(p.rx, 0.8, HALF, 4), ry: num(p.ry, 0.8, HALF, 4), rot: num(p.rot, -Math.PI, Math.PI, 0), c });
    else if (p.t === "rrect") parts.push({ t: "rrect", x, y, w: num(p.w, 1, 2 * HALF, 8), h: num(p.h, 1, 2 * HALF, 8), rad: num(p.rad, 0, HALF, 2), rot: num(p.rot, -Math.PI, Math.PI, 0), c });
    else if (p.t === "dot") parts.push({ t: "dot", x, y, r: num(p.r, 0.3, 2, 1.2), c }); // 반짝임은 크게, 결·알갱이는 작게
    else if (p.t === "poly") {
      const pts = points(p.pts, 24);
      if (pts.length >= 3) parts.push({ t: "poly", pts, round: num(p.round, 0, 6, 1.2), c });
    } else if (p.t === "line") {
      const pts = points(p.pts, 12);
      if (pts.length >= 2) parts.push({ t: "line", pts, w: num(p.w, 0.3, 4, 0.8), c });
    }
    // 움직임: 방금 넣은 도형에만. 축을 안 적으면 돌기는 도형 가운데, 흔들기는 도형 맨 위 가운데(매달린 자리)
    const q = parts[parts.length - 1];
    if (q && !q.mv && MOVES.includes(p.mv) && parts.length > kept) {
      q.mv = p.mv;
      if (p.mv !== "bob") { const b = rawBox(q); q.ax = num(p.ax, -HALF, HALF, (b[0] + b[2]) / 2); q.ay = num(p.ay, -2 * HALF, 0, p.mv === "swing" ? b[1] : (b[1] + b[3]) / 2); }
    }
    // 비침: 방금 넣은 도형에만, 0.05 단위. 범위 밖(안 비침·숫자 아님)은 칸을 안 둔다
    if (q && parts.length > kept && typeof p.a === "number" && Number.isFinite(p.a) && p.a <= A_MAX) q.a = Math.round(Math.max(A_MIN, p.a) * 20) / 20;
    kept = parts.length;
  }
  // 너무 작아 안 보이면(다 점·선뿐) 조약돌로
  const big = parts.some((p) => p.t !== "dot" && p.t !== "line");
  if (!big) return DEFAULT_SHAPE;
  const im = raw && raw.img, glow = glowColor(raw && raw.glow), out = { v: 1, parts };
  if (im && typeof im.src === "string" && im.src.length <= IMG_MAX && IMG_SRC.test(im.src)) {
    out.img = { x: num(im.x, -HALF, HALF, 0), y: num(im.y, -2 * HALF, 0, -HALF), w: num(im.w, 1, 2 * HALF, 8), h: num(im.h, 1, 2 * HALF, 8), src: im.src };
  }
  if (glow) out.glow = glow;
  if (raw && raw.run === true) out.run = true;
  if (raw && Number.isFinite(raw.fit) && raw.fit < 0 && raw.fit >= -4 * HALF) out.fit = raw.fit;
  return out;
}

/** 비치는 도형이 하나라도 있나 */
export const hasSheer = (shape) => !!shape && Array.isArray(shape.parts) && shape.parts.some((p) => p && p.a < 1);
/** 움직이는 도형이 하나라도 있나 */
export const hasMotion = (shape) => !!shape && Array.isArray(shape.parts) && shape.parts.some((p) => p && p.mv);
/**
 * 움직임 시각(초, 0~12 를 되돈다 — 돌기 4초·흔들기 3초·통통 2초가 다 이어진다). 벽시계라 창이 달라도(엔진 무대·마당 선물 창) 같은 박자다.
 * 움직임 줄이기(prefers-reduced-motion)면 null = 멈춘 그림
 */
let reducedMq;
export function motionNow() {
  if (reducedMq === undefined) reducedMq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  return reducedMq && reducedMq.matches ? null : (Date.now() % 12000) / 1000;
}
const TAU = Math.PI * 2;
const SWING = 0.2; // 흔들기 각(라디안, 양쪽으로)
const BOB = 1.4;   // 통통 뜨는 높이(칸)
/** 시각 t 에 뜬 높이(bob, 위가 음수)와 돈 각(spin·swing) */
const bobAt = (t) => -(BOB / 2) * (1 - Math.cos((TAU * t) / 2));
const turnAt = (p, t) => (p.mv === "spin" ? (TAU * t) / 4 : SWING * Math.sin((TAU * t) / 3));
/** 시각 t 의 움직임을 ctx 에 건다(save 는 부르는 쪽). t 가 없으면 멈춘 그림 */
function applyMove(ctx, p, t) {
  if (!p.mv || t == null) return;
  if (p.mv === "bob") { ctx.translate(0, bobAt(t)); return; }
  ctx.translate(p.ax, p.ay); ctx.rotate(turnAt(p, t)); ctx.translate(-p.ax, -p.ay);
}
/** 도형 p 위의 점 (x, y) 가 시각 t 에 가 있는 자리(applyMove 와 같은 변환) */
function movePoint(p, t, x, y) {
  if (!p.mv || t == null) return [x, y];
  if (p.mv === "bob") return [x, y + bobAt(t)];
  const a = turnAt(p, t), c = Math.cos(a), s = Math.sin(a), dx = x - p.ax, dy = y - p.ay;
  return [p.ax + dx * c - dy * s, p.ay + dx * s + dy * c];
}

/** 한 도형의 칸 [x0, y0, x1, y1](바닥 기준 좌표). 도는 도형은 축 둘레로 쓸고 지나가는 원 */
function partBox(p) {
  const b = rawBox(p);
  if (p.mv !== "spin") return b;
  const r = Math.max(...[[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => Math.hypot(x - p.ax, y - p.ay)));
  return [p.ax - r, p.ay - r, p.ax + r, p.ay + r];
}
function rawBox(p) {
  if (p.t === "circle") return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
  if (p.t === "ellipse") { const m = Math.max(p.rx, p.ry); return [p.x - m, p.y - m, p.x + m, p.y + m]; }
  if (p.t === "rrect") { const m = Math.hypot(p.w, p.h) / 2; return [p.x - m, p.y - m, p.x + m, p.y + m]; }
  if (p.t === "dot") return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
  const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]), e = p.t === "line" ? p.w / 2 : 0;
  return [Math.min(...xs) - e, Math.min(...ys) - e, Math.max(...xs) + e, Math.max(...ys) + e];
}

/**
 * 그린 모양의 맨 위 y(바닥 기준, 음수). shapeBounds 의 칸은 돌려도 안 넘치게 회전한 네모·타원을 둘레 원으로 잡아 실제보다
 * 높다 — 벽에 건 선물의 압정은 이 값(실제로 칠한 맨 위)에 꽂는다. 크기 맞추기는 그대로 칸을 쓴다(크기가 바뀌지 않게)
 */
export function shapeTop(shape) {
  let y0 = 0;
  for (const p of shape.parts) {
    let t;
    if (p.mv === "spin") t = partBox(p)[1];
    else if (p.t === "ellipse") { const s = Math.sin(p.rot || 0), c = Math.cos(p.rot || 0); t = p.y - Math.sqrt((p.rx * s) ** 2 + (p.ry * c) ** 2); }
    else if (p.t === "rrect") { const s = Math.abs(Math.sin(p.rot || 0)), c = Math.abs(Math.cos(p.rot || 0)); t = p.y - ((p.w / 2) * s + (p.h / 2) * c); }
    else t = partBox(p)[1];
    y0 = Math.min(y0, t);
  }
  const im = shape.img;
  if (im) y0 = Math.min(y0, im.y - im.h / 2);
  return y0;
}

/** 모양이 차지하는 칸(바닥 기준). 크기 맞추기·누르기 판정에 쓴다. */
export function shapeBounds(shape) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity;
  for (const p of shape.parts) { const b = partBox(p); x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[2]); y0 = Math.min(y0, b[1]); }
  const im = shape.img;
  if (im) { x0 = Math.min(x0, im.x - im.w / 2); x1 = Math.max(x1, im.x + im.w / 2); y0 = Math.min(y0, im.y - im.h / 2); }
  if (Number.isFinite(shape.fit)) y0 = Math.min(y0, shape.fit); // fit: 단계마다 모양이 바뀌는 그림(크리스마스 트리·상자)이 단계마다 크기가 변하지 않게 칸 높이를 고정
  return { x0, x1, top: Math.min(0, y0), w: Math.max(1, x1 - x0), h: Math.max(1, -Math.min(0, y0)) };
}

/**
 * 빛무리가 따라갈 도형(사용자: 움직이는 가구의 빛이 따라가게). 빛은 모양 전체에 하나(glow)라 어느 도형이 빛을 내는지는 어림한다:
 *   ① 움직이는 도형 가운데 빛 색과 같은 색 — 그중 가장 큰 것   ② 그런 게 없는데 안 움직이는 도형이 빛 색이면 빛은 제자리(null)
 *   ③ 빛 색인 도형이 아예 없으면 움직이는 도형 가운데 가장 큰 것
 * 도형마다 빛 표시를 받지 않은 까닭: 그리기 스키마 칸이 늘면 작은 모델이 채울 게 늘고, 이미 받은 선물·가구에는 그 표시가 없어 그대로 멈춰
 * 있다. 어림이 틀려도 빛은 그 도형이 움직인 만큼만 옮겨 가고(glowAt), 멈춘 그림은 예전과 똑같다.
 * ponytail: 어림이 자주 틀리면 도형에 빛 표시 칸을 받는다(validateShape + GIFT_SHAPE_SCHEMA)
 */
function glowPart(shape) {
  const base = (c) => String(c).split(".")[0], lit = shape.parts.filter((p) => base(p.c) === base(shape.glow)), mv = shape.parts.filter((p) => p.mv);
  const pool = lit.some((p) => p.mv) ? lit.filter((p) => p.mv) : lit.length ? [] : mv;
  const area = (p) => { const b = rawBox(p); return (b[2] - b[0]) * (b[3] - b[1]); };
  return pool.reduce((a, p) => (!a || area(p) > area(a) ? p : a), null);
}
/**
 * 빛무리 원 { x, y, r }(칸, 바닥 기준). 멈춘 자리는 모양 칸의 가운데(예전 그대로)이고, t 를 주면 빛을 내는 도형(glowPart)이 움직인 만큼
 * 같이 옮겨 간다. 빛이 없으면 null
 */
export function glowAt(shape, t = null) {
  if (!shape || !shape.glow) return null;
  const b = shapeBounds(shape), r = Math.max(b.w, b.h) * 0.85, e = t == null ? null : glowPart(shape);
  let x = (b.x0 + b.x1) / 2, y = -b.h / 2;
  if (e) { const q = rawBox(e), cx = (q[0] + q[2]) / 2, cy = (q[1] + q[3]) / 2, [mx, my] = movePoint(e, t, cx, cy); x += mx - cx; y += my - cy; }
  return { x, y, r };
}
/** 빛무리가 움직이는 동안 닿는 칸 [x0, y0, x1, y1](칸, 바닥 기준) — 그 칸만 다시 그리는 곳이 빛이 잘리지 않게 잡는다. 빛이 없으면 null */
export function glowBox(shape) {
  const g = glowAt(shape);
  if (!g) return null;
  const e = glowPart(shape);
  let d = 0; // 빛을 내는 도형의 가운데가 멈춘 자리에서 가장 멀리 가는 거리
  if (e && e.mv === "bob") d = BOB;
  else if (e) { const q = rawBox(e), far = Math.hypot((q[0] + q[2]) / 2 - e.ax, (q[1] + q[3]) / 2 - e.ay); d = 2 * far * (e.mv === "spin" ? 1 : Math.sin(SWING / 2)); }
  return [g.x - g.r - d, g.y - g.r - d, g.x + g.r + d, g.y + g.r + d];
}

/**
 * 색 "accent"(.dark·.light) = 고른 포인트 색 — 크기가 아니라 색을 따르는 꾸밈(크리스마스 트리·상자, neko/xmasShapes). 모델의 색
 * 목록(GIFT_COLORS)엔 없다. 창마다 하나: 엔진은 readTheme·물들이기 때, 마당 선물 창·빈 방 그림은 그리기 전에 넣는다
 */
let shapeAccent = "#e8618c";
/** 색 "santa"(.dark·.light) = 산타 모자의 빨강. 팔레트의 red 는 산호색에 가까워 모자만 따로 둔다. 모델의 색 목록(GIFT_COLORS)엔 없다 */
const SANTA = "#cc2230";
export function setShapeAccent(hex) { if (/^#[0-9a-f]{6}$/i.test(hex || "")) shapeAccent = hex; }
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mixRgb = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const css = ([r, g, b]) => `rgb(${r},${g},${b})`;
const INK = [58, 44, 52]; // 그늘은 검정이 아니라 고양이 그림자와 같은 보랏빛 갈색 쪽으로
const WHITE = [255, 255, 255];
/** 칠할 색. .dark 는 그늘 쪽, .light 는 밝은 쪽. "#rrggbb" 도 받는다(가구 그림의 포인트 색 — 모델 모양은 validateShape 가 팔레트 이름으로만 둔다) */
function rgbFor(c) {
  const [base, tone] = c.split("."), rgb = rgbOf(base === "accent" ? shapeAccent : base === "santa" ? SANTA : base[0] === "#" ? base : GIFT_PALETTE[base]);
  return tone === "dark" ? mixRgb(rgb, INK, 0.32) : tone === "light" ? mixRgb(rgb, WHITE, 0.45) : rgb;
}

/** 모양 하나의 경로 */
function partPath(ctx, p) {
  ctx.beginPath();
  if (p.t === "circle") ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
  else if (p.t === "ellipse") ctx.ellipse(p.x, p.y, p.rx, p.ry, p.rot, 0, Math.PI * 2);
  else if (p.t === "dot") ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
  else if (p.t === "rrect") {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    const w = p.w, h = p.h, r = Math.min(p.rad, w / 2, h / 2);
    ctx.moveTo(-w / 2 + r, -h / 2); ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r); ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r);
    ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r); ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r); ctx.closePath();
    ctx.restore();
  } else if (p.t === "poly") { // 꼭짓점을 round 만큼 둥글게(0 이면 뾰족 — 단풍잎·별·보석)
    const q = p.pts, n = q.length, s = [(q[n - 1][0] + q[0][0]) / 2, (q[n - 1][1] + q[0][1]) / 2];
    ctx.moveTo(s[0], s[1]);
    for (let i = 0; i < n; i++) {
      const a = q[i], b = q[(i + 1) % n], z = q[(i + n - 1) % n];
      const r = Math.min(p.round, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(z[0] - a[0], z[1] - a[1]) / 2);
      ctx.arcTo(a[0], a[1], b[0], b[1], r);
    }
    ctx.closePath();
  } else { // line: 점이 셋 이상이면 그 사이를 매끄럽게(줄기·잎맥·끈)
    const q = p.pts; ctx.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < q.length - 1; i++) ctx.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
    ctx.lineTo(q[q.length - 1][0], q[q.length - 1][1]);
  }
}
/** min = 캔버스 1px 이 몇 칸인지: 그보다 가는 선·작은 점은 1px 로 올린다(작게 그리면 1px 이 안 돼 흐릿하게 번졌다) */
function paintPart(ctx, p, fill, min = 0, t = null) {
  if (p.t === "dot" && p.r < min / 2) p = { ...p, r: min / 2 };
  const moving = p.mv && t != null, ga = ctx.globalAlpha;
  if (moving) { ctx.save(); applyMove(ctx, p, t); }
  if (p.a < 1) ctx.globalAlpha = ga * p.a; // 비치는 도형: 지금 투명도(뿅·앞 겹 서서히)에 곱한다
  partPath(ctx, p);
  if (p.t === "line") { ctx.lineWidth = Math.max(p.w, min); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = fill; ctx.stroke(); }
  else { ctx.fillStyle = fill; ctx.fill(); }
  if (p.a < 1) ctx.globalAlpha = ga;
  if (moving) ctx.restore();
}

// 그림(img) 캐시: data URL → 읽은 그림. 다 읽으면 구독자(한 번만 그리는 곳: 선물함 칸·선물 창·방)가 다시 그린다
const IMGS = new Map();
const imgSubs = new Set();
function imageOf(src) {
  let e = IMGS.get(src);
  if (!e) {
    if (typeof Image === "undefined") return null;
    const el = new Image();
    e = { el, ok: false };
    IMGS.set(src, e);
    el.onload = () => { e.ok = true; imgSubs.forEach((f) => f()); };
    el.src = src;
  }
  return e.ok ? e.el : null;
}
/** 그림을 다 읽으면 부른다(그 전에 그린 곳은 매트만 보인다). 끄는 함수를 돌려준다 */
export function onShapeImage(fn) { imgSubs.add(fn); return () => imgSubs.delete(fn); }
/** 이미 그려 둔 그림(캔버스 등)을 그 data URL 자리에 넣어 둔다 — 방금 만든 그림은 읽기를 안 기다린다 */
export function primeShapeImage(src, source) { IMGS.set(src, { el: source, ok: true }); }

/**
 * 가장자리 그림자 흐림(캔버스 px): 그린 크기(긴 변 size — 지금 변환의 좌표)의 3%, 1~5 로 묶고 변환 배율(DPR·뿅·미리보기 축소)을 곱한다.
 * 예전엔 그리는 곳마다 크기와 상관없는 고정 px(4·3·7 × DPR, 엔진이 그리는 가구는 DPR 도 빠졌다)이라 작게 그린 것(작은 선물·썸네일·
 * 물고 있는 것)만 뿌옇고 큰 가구는 또렷했다(사용자: 가구랑 물건들마다 선명도가 다르다). k = 세기(든 것은 더 흐리게)
 */
export function edgeBlur(ctx, size, k = 1) {
  const m = ctx.getTransform ? ctx.getTransform() : null;
  return k * Math.min(5, Math.max(1, 0.03 * size)) * (m ? Math.hypot(m.a, m.b) : 1);
}

/**
 * 빛무리 받는 곳(도트 렌더, 정지 가구 층): 정하면 도형은 빛무리를 제 캔버스에 안 그리고 sink(변환, 가운데 x·y, 반지름, 'r,g,b')로 돌린다 —
 * 빛은 도트로 바꾸지 않고 따로 부드러운 캔버스에 얹는다. null 이면 예전처럼 도형 안에 그린다
 */
let glowSink = null;
export function setGlowSink(fn) { glowSink = fn || null; }

/**
 * 그림 받는 곳(도트 렌더, 벽에 건 선물 층): 정하면 도형 안의 그림(img — 그림 선물·폴라로이드 사진)은 도트 버퍼에 안 그리고
 * sink(변환, 그림, 가운데 x·y, 폭·높이 — 도형 좌표)로 돌린다 — 틀·몸체만 도트로 바꾸고 그림은 기기 해상도로 틀 안에 얹는다.
 * null 이면 예전처럼 도형 안에 그린다
 */
let imageSink = null;
export function setImageSink(fn) { imageSink = fn || null; }

/** 도형들을 칠한다: 면은 위가 밝고 아래가 살짝 어두운 입체로, 선·점은 고른 색 그대로 */
function paintParts(ctx, shape, min, t) {
  for (const p of shape.parts) {
    const rgb = rgbFor(p.c);
    if (p.t === "line" || p.t === "dot") { paintPart(ctx, p, css(rgb), min, t); continue; }
    const [, y0, , y1] = rawBox(p), g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, css(mixRgb(rgb, WHITE, 0.3)));
    g.addColorStop(0.45, css(rgb));
    g.addColorStop(1, css(mixRgb(rgb, INK, 0.16)));
    paintPart(ctx, p, g, 0, t);
  }
}

/* ---------- 픽셀 모드(docs/neko-pixel-mode.md §4) ----------
   문맥에 표시해 두면(setShapePixel) 그 문맥에 그리는 모양(선물·액자·가구·꿈 속 물건)이 네코와 같은 크기의 도트로 나온다.
   도형만 도트로 바꾸고 그림(img — 액자 안 그림)은 그 위에 원래대로 그린다(사용자 2026-12-19: 액자는 테두리만 도트).
   도트 그림은 모양·크기마다 한 번 만들어 두고 다시 쓴다. 움직이는 도형(mv)이 있으면 1초에 12장으로 끊어 새로 만든다. */
const PIXEL_CTX = new WeakMap();
/**
 * 이 캔버스 문맥에 그리는 모양을 도트로. cell = 도트 한 칸의 캔버스 px(0·null 이면 원래대로),
 * fine = 속을 몇 배 가늘게 그리나(기본 1. 2 면 바깥 모양·윤곽선은 cell 그대로, 속만 반 칸 — pixelate 의 inner)
 */
export function setShapePixel(ctx, cell, fine = 1, glow = PIXEL_GLOW) { if (ctx) { if (cell > 0) PIXEL_CTX.set(ctx, { cell, fine: fine > 1 ? Math.round(fine) : 1, glow }); else PIXEL_CTX.delete(ctx); } }
/**
 * 픽셀 모드에서 빛무리를 그리는 방식(사용자 2026-12-19: 빛나는 물건은 일반 빛과 면으로 된 반투명 픽셀을 섞어서):
 *   soft 부드러운 빛 그대로 · steps 반투명 도트 띠 셋 · mix 부드러운 빛(옅게) 위에 도트 띠 · dither 도트 띠 + 바깥은 바둑판으로 흩어짐
 */
export const PIXEL_GLOW = "mix";
/**
 * 픽셀 모드의 빛(모양의 빛무리 말고 따로 그리는 빛 — 조명의 빛 웅덩이): 이 문맥이 픽셀 모드면 (cx, cy) 둘레 r 에 반투명 도트 띠를 얹고
 * 부드러운 빛에 곱할 세기를 돌려준다(③ 섞기: 부드러운 빛은 옅게 + 도트 띠). 픽셀 모드가 아니면 아무것도 안 그리고 1.
 * 부르는 쪽은 돌려받은 세기로 부드러운 빛을 그린다. rgb = "r,g,b", peak = 가운데 불투명도
 */
export function pixelGlow(ctx, cx, cy, r, rgb, peak) {
  const pix = ctx && ctx.getTransform ? PIXEL_CTX.get(ctx) : null;
  if (!pix || pix.glow === "soft") return 1;
  paintGlowDots(ctx, ctx.getTransform(), pix.cell, cx, cy, r, rgb, pix.glow, peak);
  return pix.glow === "mix" ? 0.55 : 0;
}
function paintGlowDots(ctx, m, cell, cx, cy, r, rgb, style, peak = 0.36) {
  const X = m.e + m.a * cx + m.c * cy, Y = m.f + m.b * cx + m.d * cy, R = r * Math.hypot(m.a, m.b), k = (style === "mix" ? 0.62 : 1) * (peak / 0.36);
  const ax = Math.round(m.e), ay = Math.round(m.f); // 모양의 기준점(바닥 가운데)이 도트 경계
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let j = Math.floor((Y - R - ay) / cell); j <= Math.ceil((Y + R - ay) / cell); j++) for (let i = Math.floor((X - R - ax) / cell); i <= Math.ceil((X + R - ax) / cell); i++) {
    const d = Math.hypot(ax + (i + 0.5) * cell - X, ay + (j + 0.5) * cell - Y) / R; if (d >= 1) continue;
    let a = d < 0.38 ? 0.36 : d < 0.66 ? 0.2 : 0.09;
    if (style === "dither" && d >= 0.66) { if ((i + j) & 1) continue; a = 0.17; }
    ctx.fillStyle = `rgba(${rgb},${a * k})`; ctx.fillRect(ax + i * cell, ay + j * cell, cell, cell);
  }
  ctx.restore();
}
/**
 * 픽셀 모드의 작은 타원(선물·가구의 바닥 그림자, 벽에 건 것의 압정): 문맥에 도트 표시(setShapePixel)가 있으면 타원 (cx, cy, rx, ry)을 그 도트 칸으로 채우고 true.
 * 색·불투명도는 부르는 쪽이 정해 둔 fillStyle·globalAlpha 그대로다. 표시가 없으면 아무것도 안 그리고 false(부르는 쪽이 원래대로 그린다).
 * 가로는 가운데가 칸 경계에(모양의 기준점과 같다). 세로는 높이가 짝수 칸이면 칸 경계에, 홀수 칸이면 칸 한가운데에 — 납작한 그림자가 위아래 고른 줄로 남는다
 */
export function pixelEllipse(ctx, cx, cy, rx, ry) {
  const pix = ctx && ctx.getTransform ? PIXEL_CTX.get(ctx) : null;
  if (!pix) return false;
  const m = ctx.getTransform(), cell = pix.cell, X = m.a * cx + m.c * cy + m.e, Y = m.b * cx + m.d * cy + m.f;
  const RX = Math.max(cell, rx * Math.hypot(m.a, m.b)), RY = Math.max(cell * 0.5, ry * Math.hypot(m.c, m.d)), ax = Math.round(X);
  const half = Math.max(1, Math.round((2 * RY) / cell)) % 2 ? 0 : 0.5, ay = Math.round(Y - (half ? 0 : cell / 2)); // half: 짝수 칸 높이 — 줄의 가운데가 타원 가운데에서 반 칸씩
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let j = -Math.ceil(RY / cell) - 1; j <= Math.ceil(RY / cell); j++) for (let i = -Math.ceil(RX / cell); i < Math.ceil(RX / cell); i++) {
    const ux = ((i + 0.5) * cell) / RX, uy = ((j + half) * cell) / RY;
    if (ux * ux + uy * uy <= 1) ctx.fillRect(ax + i * cell, ay + j * cell, cell, cell);
  }
  ctx.restore();
  return true;
}
const SPRITE_PAD = 3, SPRITE_MAX = 240; // 둘레 여유(단위) · 간직하는 그림 수
const sprites = new Map(); // 열쇠(모양·크기) → { cv, cols, rows, x0, y0, du }
const moving = new WeakMap(); // 움직이는 모양(parts 배열) → 마지막에 만든 것 하나
let spriteCv = null, spriteG = null;
function spriteOf(shape, dpu, t, fine) {
  const live = t != null && shape.parts.some((p) => p.mv), tq = live ? Math.round(t * 12) / 12 : null;
  let key = null;
  if (live) { const k = moving.get(shape.parts); if (k && k.tq === tq && k.dpu === dpu && k.fine === fine) return k.sp; }
  else { key = dpu + "|" + fine + "|" + JSON.stringify(shape.parts); const hit = sprites.get(key); if (hit) return hit; }
  const SPRITE_Q = fine > 1 ? 3 * fine : 5; // 도트 한 칸을 찍어 보는 px(잔 칸 하나에 3px)
  const b = shapeBounds(shape), du = 1 / dpu, sc = dpu * SPRITE_Q;
  // 바닥(y = 0)과 가운데(x = 0)가 도트 경계에 오게 상자를 잡는다
  const x0 = -Math.ceil((SPRITE_PAD - b.x0) * dpu) * du, y0 = -Math.ceil((SPRITE_PAD - b.top) * dpu) * du;
  const w = Math.ceil((b.x1 + SPRITE_PAD - x0) * dpu) * SPRITE_Q, h = Math.ceil((SPRITE_PAD - y0) * dpu) * SPRITE_Q;
  if (!(w > 0 && h > 0) || w * h > 4e6) return null;
  if (!spriteCv) { spriteCv = document.createElement("canvas"); spriteG = spriteCv.getContext("2d", { willReadFrequently: true }); }
  if (!spriteG) return null;
  if (spriteCv.width < w || spriteCv.height < h) { spriteCv.width = Math.max(spriteCv.width, w); spriteCv.height = Math.max(spriteCv.height, h); }
  spriteG.setTransform(1, 0, 0, 1, 0, 0); spriteG.clearRect(0, 0, w, h);
  spriteG.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
  paintParts(spriteG, shape, 1 / sc, tq);
  const r = pixelate(spriteG.getImageData(0, 0, w, h), { ...PIXEL_LOOK, cell: SPRITE_Q, ox: 0, oy: 0, samples: Math.min(5, SPRITE_Q), eyes: null, fine, inner: fine > 1 });
  const cv = document.createElement("canvas"); cv.width = r.cols; cv.height = r.rows;
  cv.getContext("2d").putImageData(new ImageData(r.data, r.cols, r.rows), 0, 0);
  const skip = r.fine || 1; // 결과의 한 칸 = 큰 칸의 1/skip. 첫 skip 칸·줄은 자투리(비어 있다)
  const sp = { cv, cols: r.cols - skip, rows: r.rows - skip, skip, x0, y0, du: du / skip };
  if (live) moving.set(shape.parts, { tq, dpu, fine, sp });
  else { if (sprites.size >= SPRITE_MAX) sprites.delete(sprites.keys().next().value); sprites.set(key, sp); }
  return sp;
}
/** 도트 그림을 지금 변환 자리에 찍는다. 돌리지 않은 그림은 기기 px 에 맞춰 칸마다 고르게, 돌린 것(구르는 중)은 변환 그대로 */
function paintPixel(ctx, shape, m, cell, fine, t) {
  const unitDev = Math.hypot(m.a, m.b);
  if (!(unitDev > 0)) return false;
  const dpu = Math.max(1 / 16, Math.round((unitDev / cell) * 16) / 16);
  const sp = spriteOf(shape, dpu, t, fine);
  if (!sp) return false;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  if (Math.abs(m.b) < 1e-4 && Math.abs(m.c) < 1e-4 && m.a > 0 && m.d > 0 && Math.abs(m.d - m.a) < 1e-3 * m.a) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sp.cv, sp.skip, sp.skip, sp.cols, sp.rows, Math.round(m.e + m.a * sp.x0), Math.round(m.f + m.d * sp.y0), (sp.cols * cell) / sp.skip, (sp.rows * cell) / sp.skip);
    ctx.restore();
  } else ctx.drawImage(sp.cv, sp.skip, sp.skip, sp.cols, sp.rows, sp.x0, sp.y0, sp.cols * sp.du, sp.rows * sp.du);
  ctx.imageSmoothingEnabled = smooth;
  return true;
}

/**
 * (x, bottom) 에 모양을 그린다. unit = 한 칸의 px, edge = 가장자리 그림자 흐림(캔버스 px — edgeBlur 로 정한다, 0 이면 없음).
 * 면은 위가 밝고 아래가 살짝 어두운 입체로 — 고양이 털처럼 선 없이 덩어리로 읽히게. 선·점은 고른 색 그대로.
 * t = 움직임 시각(motionNow) — 주면 mv 가 적힌 도형이 움직이고, 없으면 멈춘 그림(썸네일·정지 그림 층)
 */
/**
 * 액자에 넣은 그림(네코가 그린 그림 — neko-drawing 의 framed)을 틀과 그림으로 가른다: 앞의 두 도형이 나무 틀과 속지(같은 가운데의 큰 네모·작은 네모)이고
 * 그 뒤가 그림이다. 저장된 선물엔 표시가 따로 없어 모양으로 알아본다(액자 선물일 때만 부른다). 액자 모양이 아니면 null.
 * 사진·낙서 액자(img)는 그림이 도형이 아니라 가를 것이 없다
 */
export function framedOf(shape) {
  const [a, b] = shape.parts;
  const ok = !shape.img && shape.parts.length > 2 && a.t === "rrect" && b.t === "rrect" && a.x === b.x && a.y === b.y && b.w < a.w && b.h < a.h && !a.rot && !b.rot;
  return ok ? { frame: { v: 1, parts: shape.parts.slice(0, 2) }, picture: { v: 1, parts: shape.parts.slice(2) } } : null;
}

/**
 * frame = 액자 선물인가(선물의 frame 표시): 픽셀 모드에서 틀·속지만 도트로 바꾸고 안의 그림(도형)은 원래대로 그린다
 * (사용자 2026-12-21: 액자의 프레임은 도트화되는 게 좋은데, 안의 그림은 픽셀화 안 되고 원본이 보였으면)
 */
export function drawShape(ctx, shape, x, bottom, unit, edge = 0, t = null, frame = false) {
  ctx.save();
  ctx.translate(x, bottom); ctx.scale(unit, unit);
  const m = ctx.getTransform ? ctx.getTransform() : null, min = m ? 1 / (Math.hypot(m.a, m.b) || 1) : 0;
  const pix = m ? PIXEL_CTX.get(ctx) : null; // 픽셀 모드: 이 문맥의 도트 한 칸(캔버스 px)과 속의 가늘기
  // 스스로 빛나는 물건(glow): 둘레에 은은한 빛무리. 빛을 내는 도형이 움직이면 같이 옮겨 간다(glowAt — t 가 없으면 멈춘 자리)
  if (shape.glow) {
    const { x: cx, y: cy, r } = glowAt(shape, t), rgb = mixRgb(rgbFor(shape.glow), WHITE, 0.25);
    const style = pix ? pix.glow || "soft" : "soft", sk = style === "mix" ? 0.55 : 1; // 픽셀 모드: 빛무리 방식
    if (style === "soft" || style === "mix") {
      const g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
      g.addColorStop(0, `rgba(${rgb},${0.5 * sk})`); g.addColorStop(0.55, `rgba(${rgb},${0.2 * sk})`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
    if (style !== "soft") paintGlowDots(ctx, m, pix.cell, cx, cy, r, rgb, style);
  }
  // 고양이처럼 아주 옅은 그림자로 가장자리만 띄운다(선 없이도 흰 물건이 밝은 바닥에 묻히지 않게).
  // 실루엣을 먼저 한 번 칠해 그림자를 바깥에만 두고, 도형은 그 위에 그림자 없이 칠한다.
  // 비치는 도형은 실루엣을 안 깐다 — 깔면 회색 밑칠과 그림자가 비쳐 탁해진다(가장자리 그림자는 안 비치는 도형에만)
  // 픽셀 모드에선 도형을 도트 그림으로 바꿔 찍는다(가장자리 그림자 대신 윤곽선). 빛무리(위)와 그림(아래 — 액자 안 그림)은 그대로
  const fr = pix && frame ? framedOf(shape) : null; // 액자: 틀·속지만 도트로, 그림은 그 위에 원래대로
  if (fr && paintPixel(ctx, fr.frame, m, pix.cell, pix.fine, t)) paintParts(ctx, fr.picture, min, t);
  else if (pix && paintPixel(ctx, shape, m, pix.cell, pix.fine, t)) { /* 찍었다 */ }
  else {
    if (edge > 0) {
      ctx.save(); ctx.shadowColor = "rgba(40, 28, 48, 0.32)"; ctx.shadowBlur = edge;
      for (const p of shape.parts) if (!(p.a < 1)) paintPart(ctx, p, GIFT_PALETTE.gray, min, t);
      ctx.restore();
    }
    paintParts(ctx, shape, min, t);
  }
  const p = shape.img, im = p && imageOf(p.src), iw = im && (im.naturalWidth || im.width), ih = im && (im.naturalHeight || im.height);
  if (iw && ih) { // 칸 안에 비율 그대로, 가운데
    const k = Math.min(p.w / iw, p.h / ih);
    const mi = imageSink && ctx.getTransform && ctx.getTransform();
    if (mi) imageSink(mi, im, p.x, p.y, iw * k, ih * k);
    else {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(im, p.x - (iw * k) / 2, p.y - (ih * k) / 2, iw * k, ih * k);
    }
  }
  ctx.restore();
}
