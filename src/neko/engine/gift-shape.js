// @ts-nocheck
import { pixelate, pixelInner, PIXEL_LOOK } from "./pixelate.js";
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
 * 재질(도형마다, 선택 — 사용자 결정 2026-12-22): m = MATERIALS 가운데 하나(윤기·유리·쇠·천·나무·털). 없으면 재질 없는 면. 곡선(poly 에만): curve = true 면 점을 모두
 * 지나는 매끈한 닫힌 곡선. 둘 다 모양과 같이 저장·동기화되고, 이 칸을 모르는 옛 버전은 재질 없는 면·모서리가 둥근 다각형으로 그린다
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
/** 재질(툴 스키마의 enum): 윤기 도는 것(도자기·플라스틱·껍질)·유리·쇠·천·나무·털 */
export const MATERIALS = ["shiny", "glass", "metal", "cloth", "wood", "fur"];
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

/** 옷의 장식(네코가 고른다 — 안 고르면 없다): 목·밑단·여밈·주머니·길이. c = 장식 색(팔레트 이름) */
export const DECO = { neck: ["rib", "collar", "lace", "hood"], hem: ["rib", "wave", "lace", "trim"], close: ["buttons", "bow", "clasp"], pocket: ["patch", "flap"], len: ["short"] };
/** 받은 장식에서 아는 값만. 남는 것이 없으면 null */
export function validDeco(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const k of Object.keys(DECO)) if (DECO[k].includes(raw[k])) out[k] = raw[k];
  if (!Object.keys(out).length) return null;
  if (GIFT_COLORS.includes(raw.c)) out.c = raw.c;
  return out;
}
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
      if (pts.length >= 3 && pts.some((q) => q[0] !== pts[0][0] || q[1] !== pts[0][1])) parts.push({ t: "poly", pts, round: num(p.round, 0, 6, 1.2), c, ...(p.curve === true ? { curve: true } : {}) });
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
    if (q && parts.length > kept && MATERIALS.includes(p.m)) q.m = p.m;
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
  const deco = validDeco(raw && raw.deco); if (deco) out.deco = deco;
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
  if (p.curve) return tightBox(p); // 곡선은 점 밖으로 조금 부푼다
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
export function rgbFor(c) {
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
  } else if (p.curve) { // 점을 모두 지나는 닫힌 곡선(Catmull-Rom)
    const q = p.pts, n = q.length; ctx.moveTo(q[0][0], q[0][1]);
    for (let i = 0; i < n; i++) { const [b1, b2] = curveCtl(q, i), c = q[(i + 1) % n]; ctx.bezierCurveTo(b1[0], b1[1], b2[0], b2[1], c[0], c[1]); }
    ctx.closePath();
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
 * 도트로 줄일 그림은 음영을 부드럽게 번지지 않고 단계로 칠한다(사용자 2026-12-26: 달이 도트가 아니라 2D 그림으로 보인다). 번지는 색은 줄여도 칸마다
 * 조금씩 달라, 도트 테두리 안에 원래 그림이 든 것처럼 보인다. 도트로 줄일 캔버스에
 * 도트 한 칸이 몇 px 인지(dot) 표시해 둔다. 0 이면 표시를 뺀다
 */
const STEPPED = new WeakMap();
export function setShapeStepped(ctx, dot) { STEPPED.set(ctx, dot); }
/** 그라디언트에 색 자리 [[자리, 색]…]를 넣는다. step 이면 두 자리의 한가운데에서 뚝 바뀌는 색 띠로 */
function ramp(g, stops, step) {
  stops.forEach(([k, c], i) => {
    if (!step) { g.addColorStop(k, c); return; }
    if (i) g.addColorStop((stops[i - 1][0] + k) / 2, c);
    g.addColorStop(i < stops.length - 1 ? (k + stops[i + 1][0]) / 2 : 1, c);
  });
  return g;
}
/** 평평한 면의 위→아래 음영. 단계로 칠할 땐 위 한 줄만 밝고 아래 한 줄만 어둡게 — 넓은 면이 세 토막으로 갈리지 않는다 */
const faceStops = (rgb, light, dark, step) => {
  const top = css(mixRgb(rgb, WHITE, light)), mid = css(rgb), low = css(mixRgb(rgb, INK, dark));
  return step ? [[0, top], [0.2, mid], [0.74, mid], [1, low]] : [[0, top], [0.45, mid], [1, low]];
};
/** 납작하게 칠한다(액자 속 그림·옷감 무늬·구울 수 없는 곳): 면은 위가 밝고 아래가 살짝 어둡게, 선·점은 고른 색 그대로 */
function paintParts(ctx, shape, min, t) {
  const step = STEPPED.get(ctx) > 0;
  for (const p of shape.parts) {
    const rgb = rgbFor(p.c);
    if (p.t === "line" || p.t === "dot") { paintPart(ctx, p, css(rgb), min, t); continue; }
    const [, y0, , y1] = rawBox(p), g = ctx.createLinearGradient(0, y0, 0, y1);
    ramp(g, faceStops(rgb, 0.3, 0.16, step), step);
    paintPart(ctx, p, g, 0, t);
  }
}

const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;
const seeded = (i) => { const x = Math.sin(i * 91.7 + 12.3) * 43758.5; return x - Math.floor(x); };
/**
 * 입체로 칠하기(사용자 결정 2026-12-22, 시안 확정): 빛은 왼쪽 위. 둥근 면은 둥근 음영, 겹친 도형은 앞 도형이 뒤에 그늘을 드리우고, 면마다 안쪽 모서리(두께)와 재질을 입힌다.
 * 모델이 적는 모양은 그대로라 이미 받은 선물·가구도 같이 좋아진다. ctx 는 이 모양만 그리는 캔버스여야 한다 — 그늘을 앞서 칠한 것 위에만(source-atop) 드리운다
 */
function paintSolid(ctx, shape, min, t, step = 0) {
  let first = true; const groups = mergeGroups(shape.parts);
  for (const p of shape.parts) {
    const rgb = rgbFor(p.c), mv = p.mv && t != null, line = p.t === "line" || p.t === "dot";
    ctx.save(); if (mv) applyMove(ctx, p, t);
    const m0 = ctx.getTransform(), sc = Math.hypot(m0.a, m0.b), grp = groups.get(p), [x0, y0, x1, y1] = grp ? grp.box : tightBox(p), w = x1 - x0, h = y1 - y0, sz = Math.min(w, h);
    if (!line && !(w > 0 || h > 0)) { ctx.restore(); continue; } // 넓이가 없는 도형: 칠할 것이 없다(그라디언트가 NaN 이면 그리기가 통째로 멈춘다)
    const tiny = step > 0 && !line && sz * sc < 4.5 * step; // 도트 몇 칸짜리: 음영과 그늘을 나누면 얼룩이 된다 — 한 색으로
    const shadeIt = !first && !tiny && !(p.a < 1) && !(grp && grp.first !== p);
    if (shadeIt && (!line || p.w > 1 || p.r > 1)) { // 앞선 도형 위에 드리우는 그늘
      ctx.save(); ctx.globalCompositeOperation = "source-atop"; const d = line ? 0.35 : Math.min(1, 0.35 + sz * 0.05), off = step ? 1.8 : 1; // 단계: 옅고 굵은 그늘 하나(진하고 가는 초승달은 도트에서 톱니로 끊긴다)
      ctx.shadowColor = rgba(INK, line ? 0.3 : step ? 0.2 : 0.42); ctx.shadowBlur = step ? 0 : d * 1.7 * sc; ctx.shadowOffsetX = d * 0.45 * off * sc; ctx.shadowOffsetY = d * 0.8 * off * sc;
      partPath(ctx, p); if (p.t === "line") { ctx.lineWidth = Math.max(p.w, min); ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = css(rgb); ctx.stroke(); } else { ctx.fillStyle = css(rgb); ctx.fill(); }
      ctx.restore();
    }
    first = false;
    if (line) {
      paintPart(ctx, { ...p, mv: undefined }, css(p.t === "line" && p.w >= 1.2 ? mixRgb(rgb, INK, 0.16) : rgb), min, null);
      if (p.t === "line" && p.w >= 1.2) { ctx.save(); ctx.translate(-p.w * 0.14, -p.w * 0.16); paintPart(ctx, { ...p, mv: undefined, w: p.w * 0.5 }, css(mixRgb(rgb, WHITE, p.m === "metal" ? 0.6 : 0.24)), 0, null); ctx.restore(); }
      ctx.restore(); continue;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.hypot(w, h) / 2, round = p.t === "circle" || p.t === "ellipse" || p.curve, m = p.m;
    const ga = ctx.globalAlpha; if (p.a < 1) ctx.globalAlpha = ga * p.a;
    // 바탕
    let g;
    if (tiny) g = css(rgb);
    else if (m === "metal") { g = h > w * 1.8 ? ctx.createLinearGradient(x0, y0, x1, y0) : w > h * 1.8 ? ctx.createLinearGradient(x0, y0, x0, y1) : ctx.createLinearGradient(x0, y0, x0 + w * 0.94 + h * 0.2, y0 + h * 0.5); ramp(g, [[0, 0.1, 0], [0.2, 0.7, 0], [0.34, 0.08, 0], [0.55, 0, 0.4], [0.72, 0.35, 0], [0.86, 0, 0.12], [1, 0, 0.42]].map(([k, l, d]) => [k, css(l ? mixRgb(rgb, WHITE, l) : mixRgb(rgb, INK, d))]), step); }
    else if (round) { const s = m === "cloth" || m === "fur" ? 0.8 : 1; g = ctx.createRadialGradient(cx - w * 0.2, cy - h * 0.26, R * 0.06, cx - w * 0.06, cy - h * 0.08, R * 1.02); ramp(g, [[0, css(mixRgb(rgb, WHITE, 0.36 * s))], [0.42, css(mixRgb(rgb, WHITE, 0.06))], [0.78, css(mixRgb(rgb, INK, 0.13 * s))], [1, css(mixRgb(rgb, INK, 0.3 * s))]], step); }
    else { const lean = step ? 0 : sz * 0.22 * Math.min(1, h / w); g = ctx.createLinearGradient(cx - lean, y0, cx + lean, y1); // 넓적한 면은 위에서 아래로만(좌우로 갈리지 않게)
      ramp(g, faceStops(rgb, 0.26, 0.22, step), step); }
    if (m === "glass") ctx.globalAlpha *= 0.5;
    partPath(ctx, p); ctx.fillStyle = g; ctx.fill();
    if (m === "glass") ctx.globalAlpha = p.a < 1 ? ga * p.a : ga;
    if (m === "fur") { // 털 보풀: 가장자리와 속에 짧은 결
      const q = outlineOf(p, 0.4); ctx.lineCap = "round"; ctx.lineWidth = Math.max(0.5, min);
      q.forEach(([x, y, nx, ny], i) => { const k = step ? Math.round(seeded(i)) : seeded(i), L = 0.25 + k * 0.55, b = y < cy ? mixRgb(rgb, WHITE, 0.22 * k) : mixRgb(rgb, INK, 0.12 + 0.12 * k); ctx.strokeStyle = css(b); ctx.beginPath(); ctx.moveTo(x - nx * 0.8, y - ny * 0.8); ctx.quadraticCurveTo(x + nx * L * 0.5, y + ny * L * 0.5, x + nx * L + (k - 0.5) * 0.6, y + ny * L + 0.35); ctx.stroke(); });
    }
    ctx.save(); partPath(ctx, p); ctx.clip();
    if (m === "wood" && sz > 2.5) { // 나뭇결: 긴 쪽을 따라
      const along = w >= h, n = Math.max(2, Math.round((along ? h : w) / 1.5)); ctx.strokeStyle = rgba(INK, 0.2); ctx.lineWidth = Math.max(0.28, min);
      for (let i = 0; i < n; i++) { const v = (i + 0.3 + seeded(i + p.c.length) * 0.5) / n, a = 0.5 * (seeded(i * 3) - 0.5); ctx.beginPath(); if (along) { ctx.moveTo(x0, y0 + v * h); ctx.bezierCurveTo(x0 + w * 0.3, y0 + v * h + a * 2, x0 + w * 0.6, y0 + v * h - a * 2, x1, y0 + v * h + a); } else { ctx.moveTo(x0 + v * w, y0); ctx.bezierCurveTo(x0 + v * w + a * 2, y0 + h * 0.3, x0 + v * w - a * 2, y0 + h * 0.6, x0 + v * w + a, y1); } ctx.stroke(); }
    }
    if (m === "cloth" && sz > 2.5 && !step) { // 올: 엇갈린 가는 결 + 가장자리 박음질
      ctx.lineWidth = Math.max(0.16, min * 0.8); const st = 0.85;
      for (const [dx, col] of [[1, rgba(WHITE, 0.13)], [-1, rgba(INK, 0.1)]]) { ctx.strokeStyle = col; ctx.beginPath(); for (let k = -h; k < w + h; k += st) { ctx.moveTo(dx > 0 ? x0 + k : x1 - k, y0); ctx.lineTo((dx > 0 ? x0 + k : x1 - k) + dx * -h, y1); } ctx.stroke(); }
      if (sz > 6) { ctx.save(); ctx.translate(cx, cy); ctx.scale(1 - 1.7 / w, 1 - 1.7 / h); ctx.translate(-cx, -cy); partPath(ctx, p); ctx.restore(); ctx.setLineDash([0.9, 0.7]); ctx.strokeStyle = rgba(mixRgb(rgb, WHITE, 0.7), 0.6); ctx.lineWidth = Math.max(0.28, min); ctx.stroke(); ctx.setLineDash([]); }
    }
    if (sz > 2.2 && !grp && (!step || m === "glass" || m === "metal")) { // 두께: 왼쪽 위 안쪽 모서리는 밝고, 오른쪽 아래는 어둡다
      const e = Math.min(1.5, sz * 0.12), soft = m === "cloth" || m === "fur" ? 0.5 : 1;
      ctx.lineJoin = "round"; ctx.lineWidth = e;
      const hard = m === "glass" || m === "metal", steps = hard ? [1] : [1.5, 1, 0.5]; // 유리·쇠만 또렷한 모서리, 나머지는 세 겹으로 부드럽게
      for (const k of steps) { edge(ctx, p, -1, e * k, rgba(WHITE, (m === "glass" ? 0.75 : m === "metal" ? 0.6 : 0.1) * soft)); edge(ctx, p, 1, e * 1.25 * k, rgba(INK, (m === "glass" ? 0.28 : m === "metal" ? 0.2 : 0.065) * soft)); }
    }
    if ((m === "shiny" || m === "glass" || m === "metal") && sz > 2.5) { // 반짝임
      const G = (x, y, rx, ry, rot, a) => { ctx.fillStyle = rgba(WHITE, a); ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); };
      if (m === "glass") { ctx.lineCap = "round"; ctx.strokeStyle = rgba(WHITE, 0.8); ctx.lineWidth = Math.min(1.5, w * 0.09); ctx.beginPath(); ctx.moveTo(x0 + w * 0.22, y0 + h * 0.24); ctx.lineTo(x0 + w * 0.2, y0 + h * 0.66); ctx.stroke(); G(x1 - w * 0.2, y1 - h * 0.2, w * 0.05, h * 0.07, 0.3, 0.55); }
      else if (m === "shiny") { G(cx - w * 0.2, cy - h * 0.25, w * 0.13, h * 0.075, -0.5, 0.75); G(cx - w * 0.31, cy - h * 0.1, w * 0.035, h * 0.035, 0, 0.6); const r = ctx.createRadialGradient(cx + w * 0.18, y1, 0, cx + w * 0.18, y1, sz * 0.4); ramp(r, [[0, rgba(mixRgb(rgb, WHITE, 0.5), 0.45)], [1, rgba(rgb, 0)]], step); ctx.fillStyle = r; ctx.fillRect(x0, y0, w, h); }
    }
    ctx.restore(); ctx.globalAlpha = ga; ctx.restore();
  }
}
/** 같은 색·비슷한 크기로 깊이 겹친 도형들은 한 덩어리다(사과의 두 볼): 사이에 그늘·모서리를 안 넣고 음영도 묶어서 하나로 */
function mergeGroups(parts) {
  const out = new Map(), face = parts.filter((p) => p.t !== "line" && p.t !== "dot" && !p.mv && !(p.a < 1));
  for (let i = 0; i < face.length; i++) for (let j = 0; j < i; j++) {
    const a = face[j], b = face[i]; if (a.c !== b.c || a.m !== b.m) continue;
    const A = tightBox(a), B = tightBox(b), ra = Math.hypot(A[2] - A[0], A[3] - A[1]) / 2, rb = Math.hypot(B[2] - B[0], B[3] - B[1]) / 2;
    if (Math.min(ra, rb) / Math.max(ra, rb) < 0.6 || Math.hypot((A[0] + A[2] - B[0] - B[2]) / 2, (A[1] + A[3] - B[1] - B[3]) / 2) > 0.42 * (ra + rb)) continue;
    const g = out.get(a) || { first: a, box: A }; g.box = [Math.min(g.box[0], B[0]), Math.min(g.box[1], B[1]), Math.max(g.box[2], B[2]), Math.max(g.box[3], B[3])]; out.set(a, g); out.set(b, g); break;
  }
  return out;
}
/** 도형이 실제로 차지하는 칸(rawBox 는 돌린 네모·타원을 둘레 원으로 넉넉히 잡는다) */
function tightBox(p) { if (p.t === "line" || p.t === "dot") return rawBox(p); let q = outlineOf(p, 1); if (!q.length) q = p.pts || [[p.x, p.y]]; /* 한 점에 뭉친 도형 */ const xs = q.map((a) => a[0]), ys = q.map((a) => a[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
/** 안쪽 가장자리 띠: 도형에서 (dir·d) 만큼 옮긴 자신을 뺀 나머지(evenodd) — 부르는 쪽이 도형으로 오려 뒀다 */
function edge(ctx, p, dir, d, col) {
  ctx.save(); ctx.fillStyle = col; const P = new Path2D(), [x0, y0, x1, y1] = rawBox(p); P.rect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
  const q = outlineOf(p, 0.35); q.forEach(([x, y], i) => (i ? P.lineTo(x - dir * d * 0.6, y - dir * d * 0.8) : P.moveTo(x - dir * d * 0.6, y - dir * d * 0.8))); P.closePath(); ctx.fill(P, "evenodd"); ctx.restore();
}
/** 곡선 i 번째 조각의 두 조절점 */
function curveCtl(q, i) { const n = q.length, a = q[(i + n - 1) % n], b = q[i], c = q[(i + 1) % n], d = q[(i + 2) % n]; return [[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6]]; }
/** 도형 둘레를 step 칸마다 찍은 점과 바깥쪽 방향 [x, y, nx, ny] */
function outlineOf(p, step) {
  const pts = []; const add = (x, y) => pts.push([x, y]);
  if (p.t === "circle" || p.t === "ellipse") { const rx = p.rx ?? p.r, ry = p.ry ?? p.r, n = Math.max(12, Math.round((Math.PI * (rx + ry)) / step)), c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry; add(p.x + x * c - y * s, p.y + x * s + y * c); } }
  else if (p.t === "rrect") { const r = Math.min(p.rad, p.w / 2, p.h / 2), c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0), put = (x, y) => add(p.x + x * c - y * s, p.y + x * s + y * c); for (const [sx, sy, a0] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]]) for (let i = 0; i <= 5; i++) { const a = a0 + (i / 5) * (Math.PI / 2); put(sx * (p.w / 2 - r) + Math.cos(a) * r, sy * (p.h / 2 - r) + Math.sin(a) * r); } }
  else { const q = p.pts, n = q.length; for (let i = 0; i < n; i++) { const b = q[i], c = q[(i + 1) % n]; if (p.curve) { const m = 8, [b1, b2] = curveCtl(q, i); for (let k = 0; k < m; k++) { const u = k / m, v = 1 - u; add(v ** 3 * b[0] + 3 * v * v * u * b1[0] + 3 * v * u * u * b2[0] + u ** 3 * c[0], v ** 3 * b[1] + 3 * v * v * u * b1[1] + 3 * v * u * u * b2[1] + u ** 3 * c[1]); } } else { const a = q[(i + n - 1) % n], r = Math.min(p.round ?? 0, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1]) / 2), to = (z) => { const L = Math.hypot(z[0] - b[0], z[1] - b[1]) || 1; return [b[0] + ((z[0] - b[0]) * r) / L, b[1] + ((z[1] - b[1]) * r) / L]; }, A = to(a), C = to(c); for (let k = 0; k <= 4; k++) { const u = k / 4, v = 1 - u; add(v * v * A[0] + 2 * v * u * b[0] + u * u * C[0], v * v * A[1] + 2 * v * u * b[1] + u * u * C[1]); } } } }
  // 고르게 다시 찍고 바깥 방향
  const out = [], n = pts.length; let ar = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; } const sg = ar > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue; const m = Math.max(1, Math.round(L / step)); for (let k = 0; k < m; k++) out.push([a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m, (sg * (b[1] - a[1])) / L, (-sg * (b[0] - a[0])) / L]); }
  return out;
}

/* 구운 그림: 입체 칠은 도형마다 할 일이 많아 모양·크기마다 한 번 그려 두고 다시 찍는다. 움직이는 모양은 같이 움직이는 도형끼리 묶어(runsOf) 묶음마다 한 번만 굽고,
   매 프레임엔 묶음의 움직임을 입혀 찍기만 한다(묶음끼리는 그늘을 안 드리운다) */
const BAKE_PAD = 3, BAKE_MAX = 200, baked = new Map(), RUNS = new WeakMap(), JSONS = new WeakMap();
const accentKey = (parts) => (parts.some((p) => String(p.c).startsWith("accent")) ? shapeAccent : "");
const jsonOf = (parts) => { let v = JSONS.get(parts); if (!v) JSONS.set(parts, (v = JSON.stringify(parts))); return v; };
function bakeOf(parts, sc, step) {
  const key = `${sc}|${step}|${accentKey(parts)}|${jsonOf(parts)}`, hit = baked.get(key);
  if (hit) { baked.delete(key); baked.set(key, hit); return hit; }
  if (typeof document === "undefined" || typeof Path2D === "undefined") return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of parts) { const b = rawBox(p); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  x0 = Math.floor((x0 - BAKE_PAD) * sc) / sc; y0 = Math.floor((y0 - BAKE_PAD) * sc) / sc; // 원점이 px 경계에 오게 — 어긋나면 도트로 바꿀 때 곧은 선에 이가 튄다
  const w = Math.ceil((x1 + BAKE_PAD - x0) * sc), h = Math.ceil((y1 + BAKE_PAD - y0) * sc);
  if (!(w > 0 && h > 0) || w * h > 9e6) return null;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true }); if (!g || !g.getTransform) return null; // 도트로 다시 읽는 캔버스에도 찍는다 — GPU 캔버스면 찍을 때마다 되읽느라 느리다
  g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
  if (!Number.isFinite(g.getTransform()?.a)) return null; // 그리는 척만 하는 캔버스(시험)
  paintSolid(g, { parts }, 1 / sc, null, step);
  const b = { cv, x0, y0, w, h };
  baked.set(key, b); if (baked.size > BAKE_MAX) baked.delete(baked.keys().next().value);
  return b;
}
/** 이어서 같이 움직이는(또는 안 움직이는) 도형끼리의 묶음: [{ parts, mv: 움직이는 도형 | null }] */
function runsOf(parts) {
  let out = RUNS.get(parts);
  if (out) return out;
  out = [];
  // 축이 같은 돌기·흔들기는 같이 움직인다. 통통(bob)은 축이 없어 모두 같이
  const k = (p) => (p.mv ? `${p.mv}|${p.mv === "bob" ? "" : `${p.ax}|${p.ay}`}` : "");
  for (const p of parts) { const last = out[out.length - 1]; if (last && last.k === k(p)) last.parts.push(p); else out.push({ k: k(p), parts: [p], mv: p.mv ? p : null }); }
  RUNS.set(parts, out);
  return out;
}
/** 지금 변환 자리에 모양을 입체로 찍는다(ctx 는 칸 좌표). 구울 수 없는 곳(캔버스가 없는 시험 등)이면 납작하게 */
function stampParts(ctx, shape, m, min, t) {
  const sc = m ? Math.round(Math.hypot(m.a, m.b) * 50) / 50 : 0, runs = t != null && shape.parts.some((p) => p.mv) ? runsOf(shape.parts) : [{ parts: shape.parts, mv: null }];
  const bs = sc > 0 ? runs.map((q) => bakeOf(q.parts, sc, STEPPED.get(ctx) || 0)) : [null];
  if (bs.some((b) => !b)) { paintParts(ctx, shape, min, t); return; }
  const straight = Math.abs(m.b) < 1e-4 && Math.abs(m.c) < 1e-4 && m.a > 0 && Math.abs(m.d - m.a) < 1e-3 * m.a;
  runs.forEach((q, i) => {
    const b = bs[i]; ctx.save();
    if (straight && !q.mv) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(b.cv, Math.round(m.e + m.a * b.x0), Math.round(m.f + m.d * b.y0)); } // 돌리지 않았다: 기기 px 에 맞춰 또렷하게
    else { if (q.mv) applyMove(ctx, q.mv, t); ctx.drawImage(b.cv, b.x0, b.y0, b.w / sc, b.h / sc); }
    ctx.restore();
  });
}

/* ---------- 픽셀 모드(docs/neko-pixel-mode.md §4) ----------
   문맥에 표시해 두면(setShapePixel) 그 문맥에 그리는 모양(선물·액자·가구·꿈 속 물건)이 네코와 같은 크기의 도트로 나온다.
   도형은 다 도트로 바꾼다 — 네코가 그린 그림 액자는 안의 그림도(사용자 2026-12-26: 안쪽에 원래 그림이 그대로 보인다). 사진·낙서(img)만 그 위에 원래대로 그린다.
   도트 그림은 모양·크기마다 한 번 만들어 두고 다시 쓴다. 움직이는 도형(mv)이 있으면 1초에 12장으로 끊어 새로 만든다. */
const PIXEL_CTX = new WeakMap();
/**
 * 이 캔버스 문맥에 그리는 모양을 도트로. cell = 도트 한 칸의 캔버스 px(0·null 이면 원래대로),
 * fine = 작은 무늬(fineParts)와 액자 속 그림을 몇 배 가늘게 그리나(기본 1. 2 면 바깥 모양·윤곽선과 큰 도형은 cell 그대로, 그것들만 반 칸 — pixelate 의 inner·fineAt).
 * 잔 칸이 기기 1px 이 되면 속이 원래 그림과 똑같아 보여 큰 칸으로 그린다(pixelInner)
 */
/** 이 문맥의 도트 한 칸(캔버스 px). 픽셀 모드가 아니면 0 */
export const shapeCell = (ctx) => PIXEL_CTX.get(ctx)?.cell ?? 0;
export function setShapePixel(ctx, cell, fine = 1, glow = PIXEL_GLOW) { if (ctx) { if (cell > 0) PIXEL_CTX.set(ctx, { cell, fine: pixelInner(cell, Math.round(fine)) ? Math.round(fine) : 1, glow }); else PIXEL_CTX.delete(ctx); } }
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
/** 모양 전체를 지금 변환 자리에 원래 그림대로: 입체(기본) · 납작하게(flat) · 액자(frame)면 틀·속지만 입체로, 그림은 그 위에 납작하게 */
function paintWhole(ctx, shape, m, min, t, flat, frame) {
  const fr = !flat && frame ? framedOf(shape) : null;
  if (flat) paintParts(ctx, shape, min, t);
  else if (fr) { stampParts(ctx, fr.frame, m, min, t); paintParts(ctx, fr.picture, min, t); }
  else stampParts(ctx, shape, m, min, t);
}
/**
 * 잔 칸으로 그릴 도형: 물건에 견줘 작은 무늬(달의 구덩이·눈·글줄·꼭지)와 액자 속 그림. 큰 도형은 그 가장자리도 음영도 바깥 모양과 같은 큰 칸으로 —
 * 큰 원의 가장자리가 잔 칸이면 큰 계단으로 꺾이는 바깥과 따로 놀아 두 그림을 겹쳐 둔 것 같았다(사용자 2026-12-26: 겉 도트랑 이어지는 그림이 아니라
 * 2개 그림 겹쳐둔 거 같아서). 네코의 몸(큰 칸)에 눈(잔 칸)이 얹히는 것과 같은 규칙이다. dpu = 한 단위의 도트 수
 */
export function fineParts(shape, dpu, frame = false) {
  const picture = frame ? framedOf(shape)?.picture.parts : null;
  if (picture) return new Set(picture);
  const b = shapeBounds(shape), most = Math.max(1.5, Math.min(6, 0.4 * Math.min(b.w, b.h) * dpu)); // 여섯 칸까지, 작은 물건에선 물건의 0.4 까지. 한 칸 반보다 가는 것은 늘
  return new Set(shape.parts.filter((p) => { const q = tightBox(p); return (p.t === "line" ? p.w : Math.min(q[2] - q[0], q[3] - q[1])) * dpu < most; }));
}
/** 그 도형들이 보이는 자리만 칠한다(뒤에 그린 넓은 도형에 가린 데는 뺀다) */
function paintFineParts(ctx, shape, fine, min, t) {
  ctx.save();
  for (const p of shape.parts) {
    if (!fine.has(p) && p.a < 1) continue; // 비치는 도형은 가리지 않는다
    ctx.globalCompositeOperation = fine.has(p) ? "source-over" : "destination-out";
    paintPart(ctx, { ...p, a: undefined }, "#000", min, t);
  }
  ctx.restore();
}
const SPRITE_PAD = 3, SPRITE_MAX = 240; // 둘레 여유(단위) · 간직하는 그림 수
const sprites = new Map(); // 열쇠(모양·크기) → { cv, cols, rows, x0, y0, du }
const moving = new WeakMap(); // 움직이는 모양(parts 배열) → 마지막에 만든 것 하나
let spriteCv = null, spriteG = null;
function spriteOf(shape, dpu, t, fine, flat, frame) {
  const live = t != null && shape.parts.some((p) => p.mv), tq = live ? Math.round(t * 12) / 12 : null;
  let key = null;
  if (live) { const k = moving.get(shape.parts); if (k && k.tq === tq && k.dpu === dpu && k.fine === fine) return k.sp; }
  else { key = dpu + "|" + fine + "|" + (flat ? "flat" : frame ? "frame" : "") + "|" + accentKey(shape.parts) + "|" + jsonOf(shape.parts); const hit = sprites.get(key); if (hit) return hit; }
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
  spriteG.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc); setShapeStepped(spriteG, SPRITE_Q / fine);
  paintWhole(spriteG, shape, spriteG.getTransform?.() ?? null, 1 / sc, tq, flat, frame);
  const src = spriteG.getImageData(0, 0, w, h), small = fine > 1 ? fineParts(shape, dpu, frame) : null;
  if (small?.size) { spriteG.save(); spriteG.setTransform(1, 0, 0, 1, 0, 0); spriteG.clearRect(0, 0, w, h); spriteG.restore(); paintFineParts(spriteG, shape, small, 1 / sc, tq); }
  const r = pixelate(src, { ...PIXEL_LOOK, cell: SPRITE_Q, ox: 0, oy: 0, samples: Math.min(5, SPRITE_Q), eyes: null, fine, inner: !!small?.size, fineAt: small?.size ? spriteG.getImageData(0, 0, w, h) : null, steady: true });
  const cv = document.createElement("canvas"); cv.width = r.cols; cv.height = r.rows;
  cv.getContext("2d").putImageData(new ImageData(r.data, r.cols, r.rows), 0, 0);
  const skip = r.fine || 1; // 결과의 한 칸 = 큰 칸의 1/skip. 첫 skip 칸·줄은 자투리(비어 있다)
  const sp = { cv, cols: r.cols - skip, rows: r.rows - skip, skip, x0, y0, du: du / skip };
  if (live) moving.set(shape.parts, { tq, dpu, fine, sp });
  else { if (sprites.size >= SPRITE_MAX) sprites.delete(sprites.keys().next().value); sprites.set(key, sp); }
  return sp;
}
/** 도트 그림을 지금 변환 자리에 찍는다. 돌리지 않은 그림은 기기 px 에 맞춰 칸마다 고르게, 돌린 것(구르는 중)은 변환 그대로 */
function paintPixel(ctx, shape, m, cell, fine, t, flat, frame) {
  const unitDev = Math.hypot(m.a, m.b);
  if (!(unitDev > 0)) return false;
  const dpu = Math.max(1 / 16, Math.round((unitDev / cell) * 16) / 16);
  const sp = spriteOf(shape, dpu, t, fine, flat, frame);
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
/** 액자의 속지(그림이 놓이는 네모): 앞의 두 도형이 가운데가 같은 큰 네모(나무 틀)와 작은 네모일 때 그 작은 네모. 아니면 null */
export function matOf(shape) {
  const [a, b] = shape.parts;
  return b && a.t === "rrect" && b.t === "rrect" && a.x === b.x && a.y === b.y && b.w < a.w && b.h < a.h && !a.rot && !b.rot ? b : null;
}
/**
 * 액자에 넣은 그림(네코가 그린 그림 — neko-drawing 의 framed)을 틀과 그림으로 가른다: 앞의 두 도형이 나무 틀과 속지(같은 가운데의 큰 네모·작은 네모)이고
 * 그 뒤가 그림이다. 저장된 선물엔 표시가 따로 없어 모양으로 알아본다(액자 선물일 때만 부른다). 액자 모양이 아니면 null.
 * 사진·낙서 액자(img)는 그림이 도형이 아니라 가를 것이 없다
 */
export function framedOf(shape) {
  return !shape.img && shape.parts.length > 2 && matOf(shape) ? { frame: { v: 1, parts: shape.parts.slice(0, 2) }, picture: { v: 1, parts: shape.parts.slice(2) } } : null;
}

/**
 * frame = 액자 선물인가(선물의 frame 표시): 틀·속지만 입체로, 안의 그림(도형)은 납작하게. 픽셀 모드에선 그림도 틀과 같은 도트로(사용자 2026-12-26)
 * flat = 입체 없이 납작하게(옷감 무늬 — 무늬가 구슬처럼 솟지 않게)
 */
export function drawShape(ctx, shape, x, bottom, unit, edge = 0, t = null, frame = false, flat = false) {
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
  // 픽셀 모드에선 도형을 도트 그림으로 바꿔 찍는다(가장자리 그림자 대신 윤곽선). 빛무리(위)와 사진·낙서(아래 — img)는 그대로
  if (!(pix && paintPixel(ctx, shape, m, pix.cell, pix.fine, t, flat, frame))) {
    if (edge > 0) {
      ctx.save(); ctx.shadowColor = "rgba(40, 28, 48, 0.32)"; ctx.shadowBlur = edge;
      for (const p of shape.parts) if (!(p.a < 1) && p.m !== "glass") paintPart(ctx, p, GIFT_PALETTE.gray, min, t);
      ctx.restore();
    }
    paintWhole(ctx, shape, m, min, t, flat, frame);
  }
  const p = shape.img, im = p && imageOf(p.src), iw = im && (im.naturalWidth || im.width), ih = im && (im.naturalHeight || im.height);
  if (iw && ih) { // 칸 안에 비율 그대로, 가운데
    const k = Math.min(p.w / iw, p.h / ih);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im, p.x - (iw * k) / 2, p.y - (ih * k) / 2, iw * k, ih * k);
  }
  ctx.restore();
}
