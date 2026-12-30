/**
 * 마당에 남는 눈사람(사용자 2026-12-17): 눈덩이 자리(엔진이 쌓는 그림과 같은 식 — 넘겨받을 때 안 움직이게), 녹는 모습, 살랑·반짝,
 * 부서지기. 남은 눈사람은 모니터 선물 창(NekoDecorScreen)이 고양이 창 아래 캔버스 하나에 그린다.
 * 눈은 희고(weather-play drawSnowball), 눈·목도리·단추는 포인트 색 — 엔진 ptc 와 같은 섞기. 물·반짝은 자연색.
 *
 * 움직임은 일이 있을 때만 돈다: 목도리가 바람결에 한 번 살랑이고(몇 초) 가만히 있다가, 가끔 반짝, 녹는 중이면 물방울이 똑.
 * 아무 일도 없는 동안엔 다시 안 그린다(선물 창은 배경 쓰로틀링을 껐다). 움직임 줄이기면 다 끄고 멈춘 그림만.
 *
 * 소품(사용자 2026-12-17: 나뭇가지 팔·당근 코·작은 모자): 눈덩이에 붙어 몸 따라 줄고, 바람에 같이 살랑이고, 녹아 몸이 낮아지면
 * 모자가 미끄러져 먼저 떨어지고 → 당근이 숙이다 툭 → 팔이 처지다 떨어져 바닥에 눕는다(다 녹아 가라앉을 땐 웅덩이와 함께 옅어진다).
 * 부서질 땐 눈 뭉치와 같이 튀어 나간다. 가지·당근은 자연 색, 모자만 포인트 색.
 */
import { drawDrop, drawFlake, drawProp, drawPuddle, drawRipple, drawSnowball, drawSnowmanDeco, drawScarfBack, drawSnowmanProps, HAT_BRIM, propParts, propSpots } from "./weather-play.js";
import { pixelate, pixelCell, pixelFine, pixelInner, PIXEL_LOOK } from "./pixelate.js";

/** 눈덩이 반지름(S): 아래부터 — 세 단이면 앉은 고양이 키쯤 */
export const SNOW_R = [24, 18, 13];

/** 아래부터 쌓은 눈덩이 가운데 높이(위 눈덩이는 아래 눈덩이에 조금 파묻힌다) */
export function stackYs(radii, floorY) {
  const ys = [floorY - radii[0]];
  for (let i = 1; i < radii.length; i++) ys.push(ys[i - 1] - (radii[i - 1] + radii[i]) * 0.8);
  return ys;
}

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
/** 녹은 크기: 다 쌓은 모습(m=1)은 1배, 다 녹기 직전(m=0)은 0.3배 */
export const meltK = (m) => 0.3 + 0.7 * m;

/**
 * 남은 눈사람의 눈덩이들. v = { u(모니터 폭에서), levels, m(남은 눈 1→0), rot(눈덩이마다 구른 각도) }, g = { W, floorY, S }.
 * 녹을수록 작아진다. s 는 다 녹아 가라앉는 중의 배율
 */
export function snowBalls(v, g, m = v.m, s = 1) {
  const k = meltK(m) * s, r = SNOW_R.slice(0, v.levels).map((x) => x * g.S * k), ys = stackYs(r, g.floorY);
  return r.map((r, i) => ({ x: v.u * g.W, y: ys[i], r, rot: v.rot?.[i] ?? 0 }));
}

const hitSnowman = (balls, x, y) => balls.some((b) => Math.hypot(x - b.x, y - b.y) <= b.r);
/** 클릭을 받을 칸: 눈덩이마다(칸 밖은 뒤로 흘린다) */
const snowBoxes = (balls) => balls.map((b) => [b.x - b.r, b.y - b.r, 2 * b.r, 2 * b.r]);

const INK = [40, 30, 50], WHITE = [255, 255, 255], ICE = [190, 202, 224];
const okHex = (c) => /^#[0-9a-f]{6}$/i.test(c || "");
function ptc(hex, k) {
  const to = k >= 0 ? WHITE : INK, n = parseInt(hex.slice(1), 16);
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (to[i] - v) * Math.abs(k))).join(",")})`;
}
const decoCols = (accent) => ({ eye: ptc(accent, -0.65), scarf: ptc(accent, 0), scarfLo: ptc(accent, -0.22), button: ptc(accent, -0.3), hat: ptc(accent, 0), hatLo: ptc(accent, -0.28), hatHi: ptc(accent, 0.5) });

/** 소품이 떨어지는 때(남은 눈 m 이 이보다 낮아지면) — 모자가 미끄러져 먼저, 목도리가 풀려, 단추 돌·당근·팔이 번갈아. SLIDE 만큼 앞서 미끄러지고·숙이고·처지기 시작한다 */
export const FALL_AT = { hat: 0.62, scarf: 0.58, st0: 0.54, nose: 0.5, st1: 0.44, arm1: 0.4, st2: 0.36, arm0: 0.32 };
/** 이 눈사람에 달린 소품들의 이름(목도리는 두른 것만, 돌 단추는 수만큼) */
const partKeys = (p) => (p ? ["arm0", "arm1", "nose", "hat", ...(p.scarf ? ["scarf"] : []), ...(p.stones || []).map((_, i) => "st" + i)] : []);
/** 소품 눈사람(돌 단추가 있는 것)은 목도리·단추를 소품으로 달고 눈만 꾸밈으로 그린다. 그 전 저장분(props 만 있고 stones 없음)·소품 없는 것은 예전 꾸밈 그대로 */
const newStyle = (p) => Array.isArray(p?.stones);
const SLIDE = 0.16;
/** 떨어질 때가 가까운 정도 0(아직 멀다)~1(떨어질 때) */
const lean = (m, at) => smooth((at + SLIDE - m) / SLIDE);

/** 네 갈래 반짝(별): 가운데 옅은 푸른 무리 위에 흰 별 — 흰 바탕에서도 보인다 */
function drawGlint(g, x, y, s, a) {
  if (a <= 0.01 || s <= 0.3) return;
  g.save(); g.globalAlpha *= a;
  g.fillStyle = `rgba(${ICE[0]},${ICE[1]},${ICE[2]},0.55)`; g.beginPath(); g.arc(x, y, s * 0.8, 0, TAU); g.fill();
  g.fillStyle = "#fff"; g.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 - Math.PI / 2, rr = i % 2 ? s * 0.22 : s;
    g[i ? "lineTo" : "moveTo"](x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
  }
  g.closePath(); g.fill(); g.restore();
}

/**
 * 한 장: 물웅덩이 → 그림자 → 눈덩이 → 목도리·눈·단추 → 반짝.
 * v = { m, accent, dark, sw(목도리 살랑 −1~1), deco(꾸밈 크기 0~1), props(소품 모양)·pm(소품 움직임 — propParts), wet(웅덩이 0~1), puddleA(웅덩이 투명도), glint,
 *       lift(들린 높이 px — 몸만 뜨고 그림자는 바닥에 남아 옅고 작아진다), tilt(바닥 닿은 점을 축으로 기운 각도), squash(내려앉을 때 납작해진 정도, 음수면 길쭉), propA(소품 등장 투명도) }, g = { floorY, S }
 */
export function drawYardSnowman(ctx, balls, v, g) {
  const base = balls[0], accent = okHex(v.accent) ? v.accent : v.dark ? "#a78bfa" : "#6a4fd3";
  const wet = v.wet ?? clamp01((1 - v.m) * 5);
  if (wet > 0.02) {
    ctx.save(); ctx.globalAlpha *= v.puddleA ?? 1;
    drawPuddle(ctx, base.x, g.floorY, SNOW_R[0] * g.S * (0.6 + 1.5 * (1 - v.m)) * wet, g.S * (1.5 + 4 * (1 - v.m)) * wet);
    ctx.restore();
  }
  if (v.ripples) for (const r of v.ripples) drawRipple(ctx, r.x, g.floorY + g.S, 18 * g.S, r.t / 0.9, 1);
  const lift = v.lift || 0, hi = clamp01(lift / (90 * g.S)), tilt = v.tilt || 0, sq = v.squash || 0, moved = lift > 0 || tilt !== 0 || sq !== 0;
  ctx.save(); ctx.globalAlpha *= 1 - 0.3 * hi; // 들리면 그림자는 바닥에 남아 작고 조금 옅어진다(도트에선 이보다 옅으면 칸이 사라져 뚝 없어진다)
  ctx.fillStyle = v.dark ? "rgba(0,0,0,0.32)" : "rgba(20,14,24,0.18)";
  ctx.beginPath(); ctx.ellipse(base.x, g.floorY + 0.6 * g.S, base.r * 0.95 * (1 - 0.35 * hi), 2.2 * g.S * (1 - 0.25 * hi), 0, 0, TAU); ctx.fill();
  ctx.restore();
  if (moved) { // 몸 전체: 바닥에 닿는 점을 축으로 기울고 납작해지고, 들린 만큼 뜬다
    ctx.save(); ctx.translate(base.x, g.floorY - lift); ctx.rotate(tilt); ctx.scale(1 + 0.6 * sq, 1 - sq); ctx.translate(-base.x, -g.floorY);
  }
  const pa = v.propA ?? 1;
  if (pa < 1) { ctx.save(); ctx.globalAlpha *= pa; }
  if (v.pm && v.props?.scarf && newStyle(v.props)) drawScarfBack(ctx, balls, v.props, decoCols(accent), v.pm); // 목도리 뒤쪽은 눈덩이 뒤
  if (pa < 1) ctx.restore();
  for (const b of balls) drawSnowball(ctx, b.x, b.y, b.r, b.rot);
  drawSnowmanDeco(ctx, balls, v.deco ?? 1, decoCols(accent), v.sw ?? 0, { ...(newStyle(v.props) ? { scarf: false, buttons: false } : null), dot: v.dot });
  if (v.props) {
    if (pa < 1) { ctx.save(); ctx.globalAlpha *= pa; }
    drawSnowmanProps(ctx, balls, v.props, decoCols(accent), v.pm);
    if (pa < 1) ctx.restore();
  }
  if (v.glint) drawGlint(ctx, v.glint.x, v.glint.y, v.glint.s, 1);
  if (moved) ctx.restore();
}

/** 부서지기: 눈덩이마다 눈 뭉치가 튀고, 가루가 흩날리고, 목도리·단추·눈이 떨어진다 */
function crumbleBits(balls, S, accent, rand, parts = [], old = true) {
  const bits = [], top = balls[balls.length - 1], mid = balls[Math.max(0, balls.length - 2)], c = decoCols(accent);
  const at = (b, lo, hi) => { const a = rand() * TAU, d = (lo + rand() * (hi - lo)) * b.r; return [b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, Math.cos(a), Math.sin(a)]; };
  for (const b of balls) {
    for (let i = 0; i < 8; i++) {
      const [x, y, dx, dy] = at(b, 0.2, 0.85), sp = (80 + rand() * 110) * S;
      bits.push({ kind: "chunk", x, y, vx: dx * sp, vy: dy * sp - (70 + rand() * 90) * S, r: b.r * (0.2 + rand() * 0.22), rot: rand() * TAU, vr: (rand() - 0.5) * 12, t: 0, life: 0.85 + rand() * 0.35 });
    }
    for (let i = 0; i < 9; i++) {
      const [x, y, dx, dy] = at(b, 0.1, 1), sp = (25 + rand() * 60) * S;
      bits.push({ kind: "dust", x, y, vx: dx * sp, vy: dy * sp - 30 * S, r: (1 + rand() * 1.2) * S, t: 0, life: 0.55 + rand() * 0.4 });
    }
  }
  const fall = (kind, x, y, extra) => bits.push({ kind, x, y, vx: (rand() - 0.5) * 120 * S, vy: -(60 + rand() * 80) * S, t: 0, life: 1.0, rot: rand() * TAU, vr: (rand() - 0.5) * 10, ...extra });
  if (old) { // 예전 꾸밈(목도리·포인트 색 단추)은 이 조각들로, 소품 눈사람은 목도리·돌 단추도 아래 소품 조각으로
    fall("scarf", top.x + top.r * 0.45, top.y + top.r * 1.3, { r: top.r * 0.28, col: c.scarf });
    fall("scarf", top.x, top.y + top.r * 0.8, { r: top.r * 0.3, col: c.scarfLo });
    for (const f of [-0.3, 0.15]) fall("dot", mid.x, mid.y + f * mid.r, { r: Math.max(1, mid.r * 0.1), col: c.button });
  }
  for (const d of [-1, 1]) fall("dot", top.x + d * top.r * 0.33, top.y - top.r * 0.12, { r: Math.max(1, top.r * 0.11), col: c.eye });
  for (const q of parts) { // 소품도 조각과 함께 튀어 나간다(붙어 있던 것·떨어져 누운 것 모두)
    const a = Math.atan2(q.y - top.y, q.x - top.x + (rand() - 0.5) * 8), sp = (70 + rand() * 90) * S;
    bits.push({ kind: "prop", part: { ...q, k: 1, cut: null, dent: false }, col: c, x: q.x, y: q.y, vx: Math.cos(a) * sp, vy: -(110 + rand() * 90) * S, r: Math.max(2, (q.r || q.len || q.w || 8) * 0.25), spin: 0, vr: (rand() - 0.5) * 14, t: 0, life: 1.1 + rand() * 0.3 });
  }
  return bits;
}

function stepBits(bits, dt, floorY, S) {
  for (const b of bits) {
    b.t += dt;
    if (b.kind === "dust") { b.vy += 70 * S * dt; b.vx *= Math.exp(-3 * dt); b.vy *= Math.exp(-1.5 * dt); }
    else {
      b.vy += 620 * S * dt; b.rot += (b.vr || 0) * dt; if (b.kind === "prop") b.spin += b.vr * dt;
      if (b.y + b.r > floorY && b.vy > 0) { b.y = floorY - b.r; b.vy = Math.abs(b.vy) > 90 * S ? -b.vy * 0.28 : 0; b.vx *= 0.6; b.vr = (b.vr || 0) * 0.5; }
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  return bits.filter((b) => b.t < b.life);
}

function drawBits(ctx, bits) {
  for (const b of bits) {
    const a = Math.min(1, (b.life - b.t) / 0.3);
    if (a <= 0.01) continue;
    ctx.save(); ctx.globalAlpha *= a;
    if (b.kind === "dust") drawFlake(ctx, b.x, b.y, b.r, 1);
    else if (b.kind === "chunk") drawSnowball(ctx, b.x, b.y, b.r, b.rot);
    else if (b.kind === "prop") drawProp(ctx, { ...b.part, x: b.x, y: b.y, ang: (b.part.ang || 0) + b.spin, rot: (b.part.rot || 0) + b.spin }, b.col);
    else {
      ctx.fillStyle = b.col; ctx.beginPath();
      if (b.kind === "dot") ctx.arc(b.x, b.y, b.r, 0, TAU); else ctx.ellipse(b.x, b.y, b.r * 1.7, b.r, b.rot, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}

const GUST_LEN = 3.2;
const GHOST = 0.14;
/** 끌어 옮기기(사용자 2026-12-21): 집어 들면 바닥에서 이만큼(S) 뜬다 · 놓으면 떨어지는 중력(px/s², S 배) */
const PICK_LIFT = 7, DROP_G = 1900;
/** 처음 나타날 때(쌓는 걸 이 창이 못 봤다): 눈덩이가 아래부터 차례로 자라고(눈덩이마다 GROW_GAP 늦게 시작해 GROW_LEN 동안) 꾸밈·소품이 따라 나온다 */
const GROW_GAP = 0.2, GROW_LEN = 0.5, GROW_DECO = 0.4;
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;

/**
 * 픽셀 모드(docs/neko-pixel-mode.md, 사용자 2026-12-21: 눈사람은 만들 땐 도트인데 완성되면 혼자 원래 그림) — 남은 눈사람도 엔진이
 * 만드는 동안 그린 것과 같은 도트로 그린다. 엔진은 활동 소품(눈사람)을 무대 전체를 한 겹으로 줄여(neko-engine pixelLayer, 격자는 세계에 붙인다:
 * 가로는 모니터 왼쪽 끝에서, 세로는 바닥선에서 칸 단위) 찍는다 — 넘겨받는 순간 같은 칸에 같은 색이 나오려면 격자·칸 크기·줄이는 값이 같아야 한다.
 * 칸은 엔진의 DPR(기기 배율, 최대 2)로 센다 — 엔진 캔버스는 그 배율로 만들어 CSS 로 늘어나니, 이 창도 그 격자에 그려 기기 배율만큼 키워 얹는다
 */
const GRID_DPR = 2;
/**
 * 눈사람 둘레 reg([x, y, w, h] css px)를 도트 격자에 맞춘 상자. 격자 배율(gd)의 px 로: x0·y0 = 왼쪽 위(칸 선), w·h = 크기(칸의 배수),
 * cell = 도트 한 칸, fine = 속을 몇 배 가늘게 그리나, k = 이 창 캔버스 px / 격자 px. 캔버스 밖이면 null
 */
export function pixelBox(g, reg, dpr, size) {
  const gd = Math.min(dpr, GRID_DPR), cell = pixelCell(g.S, gd, size), fine = pixelFine(g.S, gd, size);
  const floor = Math.round(g.floorY * gd), cw = Math.round(g.W * gd), ch = Math.round(g.H * gd);
  const lo = (v, o) => o + Math.floor((v - o) / cell) * cell, hi = (v, o) => o + Math.ceil((v - o) / cell) * cell;
  const x0 = Math.max(0, lo(reg[0] * gd, 0)), x1 = Math.min(hi(cw, 0), hi((reg[0] + reg[2]) * gd, 0));
  const y0 = Math.max(hi(0, floor), lo(reg[1] * gd, floor)), y1 = Math.min(hi(ch, floor), hi((reg[1] + reg[3]) * gd, floor));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, w: x1 - x0, h: y1 - y0, cell, fine, gd, k: dpr / gd };
}

/**
 * 선물 창의 눈사람 층. set(남은 눈사람 | null)마다 다시 그리고, 보이던 눈사람이 없어지면 — 거의 다 녹은 것은 가라앉아 웅덩이로,
 * 그 밖엔(치움·바뀜) 부서진다. hit(x, y) 로 누르면 부서지고 그 id 를 준다 — 메인 창이 치우기 전에 다시 온 같은 것은 안 그린다.
 * next = { id, u, levels, m, rot, melting(녹는 중 — 물방울), hold(고양이 창이 아직 같은 눈사람을 그린다), W, H, floorY, scale, accent, dark }.
 * onChange: 클릭 칸이 바뀌었다. still: 움직임 줄이기. manual: 스스로 안 돌고 step(초) 로만(시험·QA 캡처). rand: 흩어짐
 */
export function snowLayer(canvas, { onChange = () => {}, still = () => false, rand = Math.random, manual = false } = {}) {
  let view = null, geo = null, balls = [], anchor = null, painted = null, shown = 1, lastView = null;
  let t = 0, broken = "", gust = { at: 0, left: 0 }, glint = { at: 0, left: 0, x: 0, y: 0, s: 0 }, dripAt = 0;
  let bits = [], drops = [], ripples = [], away = null, ghost = null, fall = {}; // fall: 몸에서 떨어졌거나 누운 소품(key → { part, vx, vy, to, lie })
  let raf = 0, timer = 0, wall = 0;
  // 픽셀 모드(사용자 2026-12-21): pix = 도트 크기 이름(끄면 null) · 숨은 캔버스(그려서 읽는다)·도트 그림 · 만들어 둔 도트 그림(kept) · 지난번 그린 방식
  let pix = null, hid = null, hidG = null, outC = null, outG = null, kept = null, lastMode = null;
  // 끌어 옮기기·등장: pend = 눌렀지만 아직 안 끌었다 · hold = 들고 있다 · drop = 놓아서(또는 다른 모니터에서 와서) 내려앉는 중 · override = 옮긴 자리(메인 창이 저장한 값이 올 때까지) ·
  // grow = 처음 나타나는 중 · hint = 다른 모니터에서 떨어져 올 자리 · leftId = 다른 모니터로 건너가 이 창에서 치운 눈사람 · squash = 내려앉아 찌그러진 정도(스프링)
  let pend = null, hold = null, drop = null, override = null, grow = null, hint = null, leftId = null, squash = 0, squashV = 0, lastLift = 0, freshWall = 0;
  let guest = false; // 다른 모니터에서 들고 와 보이는 중(visit) — 아직 이 모니터 것이 아니다

  const accent = () => (view ?? lastView)?.accent;
  /** 살랑·반짝·물방울을 시작할 때를 잡는다. 고양이 창이 같은 눈사람을 아직 그리는 동안(hold)은 가만히 — 가려 보이지 않을 움직임이 걷힐 때 튀어나오지 않게 */
  const arm = () => {
    const at = view.hold ? Infinity : t + 1.5;
    gust = { at: at + rand() * 4, left: 0 }; glint = { at: at + 1.5 + rand() * 5, left: 0, x: 0, y: 0, s: 0 }; dripAt = at;
  };
  const sway = () => (gust.left > 0 ? Math.sin(Math.PI * (1 - gust.left / GUST_LEN)) * Math.sin((GUST_LEN - gust.left) * 8) : 0);
  /** 눈사람 가운데 x: 들고 있으면 손을 따라, 내려앉는 중·막 옮겼으면 놓은 자리, 아니면 저장된 자리 */
  const posX = () => { if (hold) return hold.x; if (drop) return drop.x; if (override) return override.x; const v = view ?? lastView; return v ? v.u * geo.W : null; };
  const clampX = (x) => { const m = Math.min(geo.W / 2, 70 * geo.S); return Math.min(geo.W - m, Math.max(m, x)); };
  const growEnd = (n) => (n - 1) * GROW_GAP + GROW_LEN;
  /** 나타나는 중: 눈덩이가 바닥(아래 눈덩이 꼭대기)에 닿은 점을 고정한 채 아래부터 차례로 자란다 */
  const growBalls = (bs) => bs.map((b, i) => { const k = easeOut((grow.t - i * GROW_GAP) / GROW_LEN); return { ...b, r: b.r * k, y: b.y + b.r * (1 - k) }; });
  const growDeco = () => (grow ? smooth((grow.t - (growEnd(balls.length || 2) - 0.1)) / GROW_DECO) : 1);
  const rebuild = () => {
    let bs;
    if (view) bs = snowBalls(view, geo, shown);
    else if (away && lastView) bs = snowBalls(lastView, geo, lastView.m, 1 - smooth(away.t / 1.1));
    else bs = [];
    const x = posX();
    if (bs.length && x != null) bs = bs.map((b) => ({ ...b, x }));
    balls = bs.length && grow ? growBalls(bs) : bs;
  };
  const holdSw = () => (hold ? Math.max(-1, Math.min(1, -hold.vx / 700)) : 0);
  const noseDir = () => ((view ?? lastView)?.props?.nose === -1 ? -1 : 1);
  /** 붙어 있는 소품들의 움직임: 바람에 같이 살랑이고(sw), 떨어질 때가 가까우면 모자는 미끄러지고(당근 반대쪽으로) 팔은 처지고 당근은 숙인다 */
  const motion = (m, sw) => {
    const head = balls[balls.length - 1], hs = -noseDir(), hat = lean(m, FALL_AT.hat), r = head ? head.r : 0;
    const body = balls[Math.max(0, balls.length - 2)], rb = body ? body.r : 0, sc = lean(m, FALL_AT.scarf);
    return {
      stone: (view?.props?.stones || []).map((_, i) => ({ dy: rb * 0.3 * lean(m, FALL_AT["st" + i]), off: !!fall["st" + i] })), // 떨어질 때가 가까우면 눈이 녹아 돌이 아래로 흘러내린다
      scarf: { wind: sw + 0.6 * sc, dy: r * 0.45 * sc, off: !!fall.scarf }, // 풀리며 아래로 처지고 끝이 흔들린다
      arm: [0, 1].map((i) => ({ rot: (i ? -1 : 1) * 0.12 * sw - 0.95 * lean(m, FALL_AT["arm" + i]), off: !!fall["arm" + i] })),
      nose: { rot: 0.7 * lean(m, FALL_AT.nose), off: !!fall.nose },
      hat: hatOnSphere(r, hs * 0.6 * hat + 0.07 * sw, !!fall.hat),
    };
  };
  /** 모자는 머리 곡면에 얹혀 있다: 기울면(phi) 곡면을 따라 미끄러지며 접한 면 방향으로 돈다(꼭대기 접점 = 머리 반지름의 0.86) */
  const hatOnSphere = (r, phi, off) => ({ rot: phi, dx: 0.86 * r * Math.sin(phi), dy: 0.86 * r * (1 - Math.cos(phi)), off });
  const rotKey = (q) => (q.kind === "hat" ? "rot" : "ang");
  const toward = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return a + d * k; };
  /** 소품이 바닥에 닿는 아랫끝 */
  const lowest = (q) => (q.kind === "twig" ? q.y + (Math.abs(Math.sin(q.ang)) * q.len) / 2 + q.w / 2 : q.kind === "carrot" ? q.y + Math.abs(Math.sin(q.ang)) * q.len + q.len * 0.1 : q.kind === "stone" ? q.y + q.r * (q.sq ?? 0.88) : q.kind === "scarf" ? q.y + q.h * (1 - 0.45 * (q.flat || 0)) : q.y + q.r * 0.1);
  /** 눕는 자리(밑 눈덩이 옆, 가까운 쪽부터 당근 · 모자(당근 반대쪽) · 팔) — 지금 눈덩이 크기 기준 */
  function lieAt(key) {
    const sp = propSpots(balls, view.props), base = balls[0], n = noseDir(), S = geo.S, hw = sp.hat.r * HAT_BRIM, edge = { [n]: base.r + sp.nose.len + 4 * S, [-n]: base.r + 2 * hw + 4 * S };
    if (key === "nose") return { x: base.x + n * (base.r + sp.nose.len * 0.5 + 4 * S), to: n > 0 ? 0.07 : Math.PI - 0.07 };
    if (key === "scarf") return { x: base.x + n * base.r * 0.55, to: 0 }; // 밑 눈덩이 앞(눈 위)에 널브러진다
    if (key[0] === "s" && key[1] === "t") { const i = +key.slice(2), c = view.props.stones.length; return { x: base.x - n * base.r * 0.35 + (i - (c - 1) / 2) * base.r * 0.5, to: 0 }; } // 돌은 앞쪽 눈 위에 흩어진다
    if (key === "hat") return { x: base.x - n * (base.r + hw + 4 * S), to: -n * 0.22 };
    const d = key === "arm1" ? 1 : -1;
    return { x: base.x + d * (edge[d] + sp.arm[0].len * 0.5 + 3 * S), to: d > 0 ? 0.09 : Math.PI - 0.09 };
  }
  /** 소품 하나가 몸에서 떨어진다. settled: 이미 떨어져 누운 채로(낮은 눈으로 복원할 때·움직임 줄이기) */
  function dropPart(key, settled) {
    if (fall[key] || !view?.props || balls.length < 2) return;
    const S = geo.S, part = propParts(balls, view.props, motion(shown, 0)).find((q) => q.key === key);
    if (!part) return;
    const spot = lieAt(key), q = { ...part, k: 1, cut: null, dent: false, ang: part.ang ?? 0 }, rk = rotKey(q); // 떨어지면 눈에서 빠진다(cut·패인 자국 없음)
    const ground = geo.floorY + S;
    if (settled) { q.x = spot.x; q[rk] = spot.to; if (q.kind === "scarf") { q.flat = 1; q.wind = 0; } q.y = ground - (lowest({ ...q, y: 0 })); fall[key] = { part: q, vx: 0, vy: 0, to: spot.to, lie: true }; return; }
    const v0 = 0, h = Math.max(1, ground - lowest(q)), T = (-v0 + Math.sqrt(v0 * v0 + 2 * 620 * S * h)) / (620 * S);
    fall[key] = { part: q, vx: (spot.x - q.x) / (T * 1.1), vy: v0, to: spot.to, lie: false };
  }
  function stepFall(f, dt) {
    const q = f.part, S = geo.S, rk = rotKey(q), ground = geo.floorY + S;
    f.vy += 620 * S * dt; q.x += f.vx * dt; q.y += f.vy * dt;
    if (q.kind === "stone") q.ang += (f.vx / Math.max(1, q.r)) * dt; // 돌은 구르며 떨어진다
    else q[rk] = toward(q[rk], f.to, Math.min(1, dt * 7));
    if (q.kind === "scarf") { q.flat = Math.min(1, (q.flat || 0) + dt * 2.2); q.wind *= Math.exp(-4 * dt); } // 떨어지며 납작하게 펼쳐진다
    const low = lowest(q);
    if (low < ground || f.vy <= 0) return;
    q.y -= low - ground;
    const bounce = q.kind === "stone" ? 0.36 : q.kind === "scarf" ? 0.05 : 0.26;
    if (f.vy > 110 * S && bounce > 0.1) { f.vy = -f.vy * bounce; f.vx *= 0.5; } else { f.vy = 0; f.vx = 0; f.lie = true; if (q.kind === "scarf") q.flat = 1; else if (q.kind !== "stone") q[rk] = f.to; }
  }
  const liftNow = () => (hold ? hold.lift : drop ? Math.max(0, drop.lift) : 0);
  /** 눈사람 한 장면(물웅덩이 → 그림자 → 눈덩이 → 꾸밈·소품 → 반짝 → 떨어진 소품 → 부서지는 조각). 그리는 곳(ctx)만 다르다: 화면 캔버스, 또는 도트로 줄일 숨은 캔버스 */
  /** dot: 속까지 큰 칸으로 줄일 때의 격자(눈을 칸에 맞춘다). 아니면 없다 */
  function scene(ctx, v, dot = null) {
    if (balls.length && v) {
      const f = away ? 1 - smooth(away.t / 1.1) : growDeco(), sw = sway() + holdSw();
      drawYardSnowman(ctx, balls, {
        m: away ? v.m : shown, accent: v.accent, dark: v.dark, sw, deco: f, ripples, props: v.props, pm: view && v.props ? motion(shown, sw) : undefined,
        puddleA: away ? 1 - smooth((away.t - 1.1) / 0.5) : 1, wet: away ? clamp01((1 - v.m) * 5) : undefined,
        glint: glint.left > 0 ? { x: glint.x, y: glint.y, s: glint.s * Math.sin(Math.PI * (1 - glint.left / 0.7)) } : null,
        lift: liftNow(), tilt: hold ? hold.tilt : drop ? drop.tilt : 0, squash, propA: grow ? f : 1, dot,
      }, geo);
    }
    if (balls.length && v?.props) { // 떨어졌거나 누운 소품(다 녹아 가라앉을 땐 웅덩이와 같이 옅어진다)
      const cols = decoCols(okHex(v.accent) ? v.accent : v.dark ? "#a78bfa" : "#6a4fd3");
      const fade = away ? 1 - smooth((away.t - 1.1) / 0.5) : 1, sink = away ? 2 * geo.S * smooth((away.t - 0.8) / 0.8) : 0; // 가라앉는 웅덩이에 살짝 잠기며 옅어진다
      ctx.save(); ctx.globalAlpha *= fade;
      for (const f of Object.values(fall)) { // 바닥 그림자(떨어지는 동안은 높을수록 옅고 작다)
        const q = f.part, h = Math.max(0, geo.floorY - lowest(q)), k = 1 - Math.min(1, h / (70 * geo.S)), w = (q.kind === "hat" ? q.r * 0.6 : q.kind === "stone" ? q.r * 0.9 : q.kind === "scarf" ? q.w * 0.8 : q.len * (q.kind === "twig" ? 0.42 : 0.4)) * (0.6 + 0.4 * k);
        ctx.fillStyle = v.dark ? `rgba(0,0,0,${0.3 * k})` : `rgba(20,14,24,${0.17 * k})`; ctx.beginPath(); ctx.ellipse(q.x, geo.floorY + 0.8 * geo.S, w, 1.5 * geo.S, 0, 0, TAU); ctx.fill();
      }
      for (const f of Object.values(fall)) drawProp(ctx, sink ? { ...f.part, y: f.part.y + sink } : f.part, cols);
      ctx.restore();
    }
    if (ghost) { // 부서지는 순간 몸이 바로 사라지지 않고 조각으로 나뉘며 옅어진다
      ctx.save(); ctx.globalAlpha *= 1 - ghost.t / GHOST;
      for (const b of ghost.balls) drawSnowball(ctx, b.x, b.y, b.r * (1 + 0.1 * ghost.t / GHOST), b.rot);
      ctx.restore();
    }
    for (const d of drops) drawDrop(ctx, d.x, d.y, d.r, d.vy * 0.02, 1);
    drawBits(ctx, bits);
  }
  /**
   * 픽셀 모드: 장면을 숨은 캔버스에 격자 상자만큼 그려(엔진 소품 겹과 같은 격자·배율) 도트로 줄이고 화면에 칸 크기로 키워 찍는다.
   * 줄이는 값은 엔진의 소품 겹(neko-engine pixelLayer 의 G.prop)과 같다: 윤곽선·가장 넓은 색·속은 2배 가늘게(inner)·반투명은 반투명 도트(ghost).
   * 그린 것이 안 바뀌었으면(움직이는 중이 아니고 같은 모습) 만들어 둔 도트 그림을 다시 찍기만 한다
   */
  function paintPixel(ctx, v, reg, dpr) {
    const B = pixelBox(geo, reg, dpr, pix);
    if (!B) return;
    // 속을 잔 칸으로 그려도 되나는 격자 px 로 잰다 — 엔진이 쌓는 동안의 소품 겹과 같은 답이라야 넘겨받을 때 안 튄다
    const fine = pixelInner(B.cell, B.fine) ? B.fine : 1;
    const sig = active() ? null : JSON.stringify([view, shown, geo, pix, dpr, sway(), Object.values(fall).map((f) => f.part)]);
    if (!sig || !kept || kept.sig !== sig) {
      // 숨은 캔버스를 키워 그리는 배율: 속을 잔 칸으로 그릴 때 잔 칸 하나가 3px 은 되게(엔진과 같은 식). 상자가 크면 안 키운다
      const q0 = Math.max(1, (fine > 1 ? 3 * fine : 0) / B.cell), q = B.w * B.h * q0 * q0 > 3.2e6 ? 1 : q0, w = Math.ceil(B.w * q), h = Math.ceil(B.h * q);
      if (!hid) { hid = document.createElement("canvas"); hidG = hid.getContext("2d", { willReadFrequently: true }); }
      if (!outC) { outC = document.createElement("canvas"); outG = outC.getContext("2d"); }
      if (!hidG || !outG) return;
      if (hid.width < w || hid.height < h) { hid.width = Math.max(hid.width, w); hid.height = Math.max(hid.height, h); }
      hidG.save();
      hidG.setTransform(1, 0, 0, 1, 0, 0); hidG.clearRect(0, 0, hid.width, hid.height);
      hidG.setTransform(B.gd * q, 0, 0, B.gd * q, -B.x0 * q, -B.y0 * q); // 격자 상자의 왼쪽 위가 숨은 캔버스 (0, 0)
      hidG.beginPath(); hidG.rect(...reg); hidG.clip(); // 원래 그림과 같은 둘레만
      scene(hidG, v, fine === 1 ? { c: B.cell / B.gd, floorY: Math.round(geo.floorY * B.gd) / B.gd } : null);
      hidG.restore();
      const cell = B.cell * q;
      const r = pixelate(hidG.getImageData(0, 0, w, h), { ...PIXEL_LOOK, cell, ox: 0, oy: 0, samples: Math.min(5, Math.max(2, Math.round(cell))), eyes: null, fine, inner: fine > 1, ghost: true, keep: 0.5, lines: null });
      const skip = r.fine || 1; // 결과의 한 칸 = 큰 칸의 1/skip. 첫 skip 칸·줄은 격자 앞 자투리(비어 있다)
      if (outC.width < r.cols || outC.height < r.rows) { outC.width = Math.max(outC.width, r.cols); outC.height = Math.max(outC.height, r.rows); }
      outG.clearRect(0, 0, outC.width, outC.height);
      outG.putImageData(new ImageData(r.data, r.cols, r.rows), 0, 0);
      kept = { sig, skip, cols: r.cols - skip, rows: r.rows - skip, px: B.cell / skip };
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(B.x0 * B.k, B.y0 * B.k, B.w * B.k, B.h * B.k);
    ctx.imageSmoothingEnabled = false; // 칸이 또렷하게
    ctx.drawImage(outC, kept.skip, kept.skip, kept.cols, kept.rows, B.x0 * B.k, B.y0 * B.k, kept.cols * kept.px * B.k, kept.rows * kept.px * B.k);
    ctx.restore();
  }
  function paint() {
    const ctx = canvas.getContext("2d"), v = view ?? (away && lastView);
    if (!ctx || !geo || (anchor == null && !v)) return;
    const dpr = window.devicePixelRatio || 1, w = Math.round(geo.W * dpr), h = Math.round(geo.H * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; painted = null; kept = null; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const px = posX();
    if (px != null) anchor = px;
    // 눈사람 둘레(조각·반짝·물방울이 닿는 곳)만 다시 칠한다 — 자리가 바뀌거나 그리는 방식(도트 ↔ 원래)이 바뀌거나 들려 있으면(둘레가 위로 늘어난다) 처음부터
    const S = geo.S, lift = liftNow(), wide = hold || drop ? 130 : 220, reg = [anchor - wide * S, geo.floorY - 300 * S - lift, 2 * wide * S, 330 * S + lift], mode = pix ? "pixel" : "plain";
    if (painted != null && (painted !== anchor || lastMode !== mode || lift > 0 || lastLift > 0)) { ctx.clearRect(0, 0, geo.W, geo.H); kept = null; }
    painted = anchor; lastMode = mode; lastLift = lift;
    if (pix) { paintPixel(ctx, v, reg, dpr); return; }
    ctx.save(); ctx.beginPath(); ctx.rect(...reg); ctx.clip(); ctx.clearRect(...reg);
    scene(ctx, v);
    ctx.restore();
  }
  const active = () => bits.length || ghost || drops.length || hold || drop || grow || Object.values(fall).some((f) => !f.lie) || ripples.length || away || gust.left > 0 || glint.left > 0 || (view && Math.abs(view.m - shown) > 0.0005);
  const quiet = () => (still() ? Infinity : Math.min(gust.at, glint.at, view?.melting && shown < 0.97 ? dripAt : Infinity));

  /** 시간을 dt 초 흘린다(스스로 돌 때는 화면 갱신 틈에, 시험·캡처는 직접) */
  function step(dt) {
    t += dt;
    if (!geo) return; // 아직 눈사람이 한 번도 안 왔다
    const s = Math.min(dt, 0.05);
    let sized = false;
    if (view) {
      if (Math.abs(view.m - shown) > 0.0005) { shown += (view.m - shown) * Math.min(1, dt * 2.5); sized = true; } else shown = view.m; // 한 번에 줄지 않고 녹아내린다
      if (!still()) {
        if (gust.left <= 0 && t >= gust.at) gust.left = GUST_LEN;
        if (gust.left > 0 && (gust.left -= dt) <= 0) { gust.left = 0; gust.at = t + 8 + rand() * 8; }
        if (glint.left <= 0 && t >= glint.at && balls.length) {
          const top = balls[balls.length - 1];
          glint = { at: 0, left: 0.7, x: top.x + top.r * (0.55 + rand() * 0.45), y: top.y - top.r * (0.45 + rand() * 0.45), s: (6.5 + rand() * 3) * geo.S };
        }
        if (glint.left > 0 && (glint.left -= dt) <= 0) { glint.left = 0; glint.at = t + 6 + rand() * 8; }
        if (view.melting && shown < 0.97 && t >= dripAt && balls.length) { // 녹는 중: 눈덩이 아래 가장자리에서 물방울이 똑
          const b = balls[Math.floor(rand() * balls.length)];
          drops.push({ x: b.x + (rand() - 0.5) * b.r * 1.3, y: b.y + b.r * 0.8, vy: 0, r: (2.1 + rand() * 1) * geo.S });
          dripAt = t + (3 - 2.1 * clamp01((1 - shown) * 1.5)) * (0.6 + rand() * 0.8);
        }
      }
    }
    if (view?.props && !view.hold && balls.length >= 2) for (const k of partKeys(view.props)) if (!fall[k] && shown <= FALL_AT[k]) dropPart(k, still());
    for (const f of Object.values(fall)) if (!f.lie) stepFall(f, s);
    for (const d of drops) { d.vy += 700 * geo.S * s; d.y += d.vy * s; }
    drops = drops.filter((d) => {
      if (d.y < geo.floorY - 1) return true;
      ripples.push({ x: d.x, t: 0 });
      return false;
    });
    for (const r of ripples) r.t += dt;
    ripples = ripples.filter((r) => r.t < 0.9);
    if (away && (away.t += dt) > 1.6) { away = null; lastView = null; fall = {}; }
    if (ghost && (ghost.t += dt) > GHOST) ghost = null;
    let landed = false;
    if (hold) stepHold(s);
    if (drop) landed = stepDrop(s);
    else if (!hold) { springSquash(s); if (Math.abs(squash) < 0.002 && Math.abs(squashV) < 0.05) squash = squashV = 0; }
    if (grow) stepGrow(dt);
    if (override && !drop && !hold && t - override.t0 > 2.5) override = null; // 메인 창이 저장한 자리가 안 오면(거절) 저장된 자리로
    bits = stepBits(bits, s, geo.floorY, geo.S);
    rebuild();
    paint();
    if (sized || landed) onChange(); // 클릭 칸이 눈사람 크기·자리를 따라간다
  }
  /**
   * 납작해진 눈이 스프링으로 돌아온다. 잘게(1/120초) 나눠 흘린다 — 이 식은 한 걸음이 44ms 를 넘으면 줄지 않고 커진다: 화면이 늦게 그려질 때
   * (도트 모드는 33ms 마다 그려 한 장만 밀려도 50ms, 맥이 바쁠 때) 옮겨 놓은 눈사람이 점점 크게 출렁이다 그림이 깨졌다(사용자 2026-12-23)
   */
  function springSquash(s) {
    for (let left = s; left > 1e-6; left -= 1 / 120) { const h = Math.min(left, 1 / 120); squashV += (-squash * 900 - squashV * 26) * h; squash += squashV * h; }
  }
  /** 들고 있다: 손을 부드럽게 따라가고(조금 늦게), 움직임 반대로 몸이 기울고 소품이 휘날린다 */
  function stepHold(s) {
    const px = hold.x;
    hold.x += (hold.tx - hold.x) * (1 - Math.exp(-s * 28));
    hold.lift += (hold.tl - hold.lift) * (1 - Math.exp(-s * 22));
    if (s > 0) hold.vx += ((hold.x - px) / s - hold.vx) * Math.min(1, s * 20);
    hold.tiltV += ((Math.max(-0.18, Math.min(0.18, -hold.vx / 4000)) - hold.tilt) * 220 - hold.tiltV * 16) * s;
    hold.tilt += hold.tiltV * s;
  }
  /** 내려앉는 중: 중력으로 떨어지며 기울기가 가라앉고, 닿으면 눈이 납작해졌다 돌아오고 가루가 튄다. 다 서면 true */
  function stepDrop(s) {
    const S = geo.S;
    drop.x += (drop.tx - drop.x) * (1 - Math.exp(-s * 28));
    drop.tiltV += (-drop.tilt * 220 - drop.tiltV * 16) * s; drop.tilt += drop.tiltV * s;
    if (!drop.landed) {
      drop.vy += DROP_G * S * s; drop.lift -= drop.vy * s;
      if (drop.lift > 0) return false;
      drop.landed = true; drop.lift = 0;
      const v = drop.vy;
      squash = Math.min(0.14, v / 9000); squashV = 0;
      if (v > 260 * S && !still()) { // 닿는 순간 가루가 옆으로 튄다
        const b0 = balls[0];
        for (let i = 0; i < 8; i++) { const side = i % 2 ? 1 : -1; bits.push({ kind: "dust", x: drop.x + side * (b0 ? b0.r : 24 * S) * (0.7 + rand() * 0.4), y: geo.floorY - 2 * S, vx: side * (25 + rand() * 55) * S, vy: -(15 + rand() * 30) * S, r: (1.1 + rand() * 1.2) * S, t: 0, life: 0.45 + rand() * 0.3 }); }
      }
    } else springSquash(s);
    if (drop.landed && Math.abs(squash) < 0.002 && Math.abs(squashV) < 0.05 && Math.abs(drop.tilt) < 0.003 && Math.abs(drop.x - drop.tx) < 0.3) { squash = squashV = 0; drop = null; return true; }
    return false;
  }
  /** 나타나는 중: 눈덩이가 다 자라고 꾸밈이 나올 때까지. 그동안 위에서 눈 가루가 내려앉는다 */
  function stepGrow(dt) {
    const n = balls.length || 2, top = balls[balls.length - 1];
    if ((grow.t += dt) >= growEnd(n) + GROW_DECO) { grow = null; return; }
    if (top && (grow.sp = (grow.sp ?? 0) - dt) <= 0) {
      grow.sp = 0.09;
      const b0 = balls[0], S = geo.S;
      for (let i = 0; i < 2; i++) bits.push({ kind: "dust", x: b0.x + (rand() - 0.5) * b0.r * 1.6, y: top.y - top.r - (14 + rand() * 26) * S, vx: (rand() - 0.5) * 10 * S, vy: 20 * S, r: (1 + rand() * 1.2) * S, t: 0, life: 0.5 + rand() * 0.4 });
    }
  }
  /** 막 떨어져 나타난다(다른 모니터에서 끌어 놓았다): x·높이(px)에서 내려앉는다. 움직임 줄이기면 바로 바닥에 선다 */
  function startArrival(h) {
    const x = clampX(h.x);
    override = { x, t0: t };
    drop = { x, tx: x, lift: still() ? 0 : Math.max(0, h.lift), vy: 0, tilt: 0, tiltV: 0, landed: false };
    grow = null;
  }

  /** 지금 모습 그대로 부순다(조각이 튄다). 움직임 줄이기면 바로 사라진다 */
  const crumble = () => {
    if (still() || !balls.length) return;
    const pv = view ?? lastView, parts = pv?.props ? [...(view ? propParts(balls, pv.props, motion(shown, sway())) : []), ...Object.values(fall).map((f) => f.part)] : [];
    bits.push(...crumbleBits(balls, geo.S, accent(), rand, parts, !newStyle(pv?.props)));
    fall = {};
    ghost = { balls: balls.map((b) => ({ ...b })), t: 0 };
  };

  const tick = () => {
    const now = performance.now(), dt = (now - wall) / 1000;
    wall = now; raf = 0; timer = 0;
    step(dt);
    drive();
  };
  const frame = (now) => {
    raf = 0;
    // 가만한 움직임은 1초 20장쯤, 조각이 튀는 동안은 매 프레임(도트로는 1초 30장 — 도트 그림을 새로 만드는 값, 엔진 PIXEL_HOLD 와 같다)
    const fast = bits.length || hold || drop || grow;
    if ((fast && !pix) || now - wall >= (fast ? 33 : 45)) tick(); else raf = requestAnimationFrame(frame);
  };
  /** 다음에 언제 깰지 정한다: 움직이는 중이면 곧바로 다음 장, 아니면 다음 일(살랑·반짝·물방울)까지 잔다 */
  function drive() {
    if (manual) return;
    const now = performance.now();
    if (timer) t += (now - wall) / 1000; // 자는 동안 흐른 시간(깬 적이 없어 step 이 못 센 것)
    cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0;
    wall = now;
    if (active()) raf = requestAnimationFrame(frame);
    else { const next = quiet(); if (Number.isFinite(next)) timer = setTimeout(tick, Math.max(50, (next - t) * 1000)); }
  }

  /** 손(x, y)이 있는 모니터(on = [x, y, w, h, 바닥 y], 없으면 이 창) 안에서 몸이 갈 자리 [가운데 x, 바닥 y] */
  const aim = (x, y, on) => {
    const [ox, , w, , ground] = on ?? [0, 0, geo.W, geo.H, geo.floorY], m = Math.min(w / 2, 70 * geo.S);
    return [Math.min(ox + w - m, Math.max(ox + m, x - hold.gx)), Math.min(y - hold.gy, ground - PICK_LIFT * geo.S)];
  };
  const follow = ([x, bottom]) => {
    hold.tx = x; hold.tl = geo.floorY - bottom;
    if (still()) { hold.x = hold.tx; hold.lift = hold.tl; }
    rebuild(); paint(); drive();
  };
  /** 든(또는 떨어지는) 자리에서 tx 로 내려앉기 시작 */
  const dropFrom = (h, tx) => { drop = { x: h.x, tx, lift: still() ? 0 : Math.max(0, h.lift), vy: 0, tilt: still() ? 0 : h.tilt, tiltV: h.tiltV, landed: false }; };

  const layer = {
    set(next) {
      if (guest && next?.id !== view.id) return; // 들고 와 보이는 동안 '이 모니터엔 없다'는 소식은 흘린다
      const landing = guest ? hold : null; guest = false; // 여기에 놓았다: 들려 있던 자리에서 내려앉는다
      if (next) { geo = { W: next.W, H: next.H, floorY: next.floorY, S: Math.min(1.4, Math.max(0.35, next.scale || 1)) }; pix = next.pixel || null; }
      const to = next && next.id !== broken && next.id !== leftId ? next : null;
      if (leftId && next?.id !== leftId) leftId = null; // 메인 창이 알아챘다(이 모니터엔 이제 없다): 나중에 다시 오면 그린다
      if (view && view.id !== to?.id) { // 보이던 눈사람이 없어졌다
        if (shown < 0.3) { away = { t: 0 }; lastView = { ...view, m: shown }; } // 거의 다 녹았다: 가라앉는다
        else { crumble(); lastView = { ...view }; }
      }
      const fresh = !!to && to.id !== view?.id, held = !!view?.hold;
      if (fresh) { shown = to.m; t = 0; away = null; fall = {}; pend = hold = drop = override = grow = null; squash = squashV = 0; freshWall = performance.now(); }
      if (override && to && Math.abs(to.u * geo.W - override.x) < 1.5) override = null; // 메인 창이 옮긴 자리를 저장했다
      view = to;
      if (landing && view) { hold = hint = null; override = { x: view.u * geo.W, t0: t }; dropFrom(landing, override.x); }
      if (view && (fresh || (held && !view.hold))) arm(); // 새 눈사람이거나 고양이 창의 그림이 걷혔다: 조금 있다 움직이기 시작
      if (view) lastView = null;
      if (!geo) return;
      if (fresh && view) { // 처음 보이는 눈사람: 다른 모니터에서 끌려 왔으면 떨어져 내려앉고, 방금 쌓은 것(고양이 창이 그리는 중)이면 쌓이듯 자라며 나온다(고양이 창이 안 보이는 데스크탑에서 갑자기 생기지 않게). 창이 새로 떴을 뿐이면 그냥 서 있는다
        if (hint && hint.id === view.id && performance.now() - hint.at < 3000) { startArrival(hint); hint = null; }
        else if (view.hold && !still()) grow = { t: 0 };
      }
      rebuild();
      if (fresh && view?.props) for (const k of partKeys(view.props)) if (shown <= FALL_AT[k]) dropPart(k, true); // 이미 많이 녹은 눈사람(다시 켰을 때): 떨어진 소품은 누운 채로
      paint();
      onChange();
      drive();
    },
    boxes: () => snowBoxes(away || hold ? [] : balls),
    /**
     * 끌어 옮기기(사용자 2026-12-21): grab 은 눈사람을 눌렀나(눌렀으면 아직 아무 일 없다 — 안 끌고 떼면 호스트가 hit 로 부순다),
     * move 는 끌기 시작·손을 따라감(처음 부르면 집어 올린다), release 는 놓는다(그 자리 u 를 돌려주고 바닥으로 내려앉는다), leave 는 다른 모니터로 건너가 이 창에서 치운다
     */
    grab(x, y) {
      if (!view || !geo || away || ghost || drop || grow || !hitSnowman(balls, x, y)) return false;
      pend = { gx: x - balls[0].x, gy: y - geo.floorY }; // 잡은 점이 몸 바닥 가운데에서 얼마 떨어졌나(들고 있는 동안 그대로)
      return true;
    },
    move(x, y, on) {
      if (!pend && !hold) return;
      if (!hold) { hold = { gx: pend.gx, gy: pend.gy, x: balls[0].x, lift: 0, vx: 0, tilt: 0, tiltV: 0, tx: 0, tl: 0 }; pend = null; override = null; }
      follow(aim(x, y, on));
    },
    /** 다른 모니터에서 들고 온 눈사람(v — 이 창 크기에 맞춘 것)을 보인다. 저쪽 창에 있던 몸 자리 from 에서 이어져 to 로 간다(둘 다 [가운데 x, 바닥 y] — 끄는 창이 정해 두 창이 같은 자리를 그린다). 놓으면 set 이 온다, 도로 데려가면 unvisit */
    visit(v, { from, to }) {
      if (!guest) {
        if (view || v.id === broken) return;
        leftId = null; layer.set({ ...v, hold: false }); guest = true;
        hold = { gx: 0, gy: 0, x: from[0], lift: geo.floorY - from[1], vx: 0, tilt: 0, tiltV: 0, tx: 0, tl: 0 };
      }
      follow(to);
    },
    unvisit() {
      if (!guest) return;
      guest = false; view = hold = override = null; balls = [];
      paint(); onChange(); drive();
    },
    release() {
      if (pend) { pend = null; return null; } // 안 끌고 뗐다
      if (!hold || !view) return null;
      const tx = hold.tx;
      override = { x: tx, t0: t };
      dropFrom(hold, tx);
      hold = null;
      rebuild(); paint(); drive();
      return { id: view.id, u: tx / geo.W };
    },
    /** 들고 있는 눈사람(없으면 null): 잡은 점, 지금 몸 자리(from)와 갈 자리(to) — 다른 모니터에 보이고 놓을 때 알린다 */
    holding: () => (hold && view ? { id: view.id, gx: hold.gx, gy: hold.gy, from: [hold.x, geo.floorY - hold.lift], to: [hold.tx, geo.floorY - hold.tl] } : null),
    leave() {
      if (!view) return;
      leftId = view.id;
      pend = hold = drop = override = grow = null; squash = squashV = 0;
      view = null; balls = [];
      paint(); onChange(); drive();
    },
    /** 다른 모니터에서 끌려 온 눈사람이 떨어질 자리(그 모니터 선물 창 x, 바닥 위 높이 px) — 눈사람이 오면 거기서부터 내려앉는다 */
    hint(h) {
      if (guest) return; // 들려 있던 자리에서 내려앉는다(set)
      hint = { ...h, at: performance.now() };
      if (view && hint.id === view.id && performance.now() - freshWall < 1500) { startArrival(hint); hint = null; rebuild(); paint(); drive(); }
    },
    hit(x, y) {
      pend = null;
      if (!view || !hitSnowman(balls, x, y)) return null;
      broken = view.id;
      crumble();
      view = null;
      balls = [];
      paint();
      onChange();
      drive();
      return broken;
    },
    step,
    /** 지금 보이는 움직임(시험·캡처) */
    peek: () => ({ sway: sway(), fallen: Object.keys(fall).filter((k) => fall[k].lie), falling: Object.keys(fall).filter((k) => !fall[k].lie), lie: Object.fromEntries(Object.entries(fall).filter(([, f]) => f.lie).map(([k, f]) => [k, [f.part.x, f.part.y]])), glint: glint.left > 0, drops: drops.length, ripples: ripples.length, bits: bits.length, ghost: !!ghost, away: !!away, m: shown, held: !!hold, dropping: !!drop, growing: !!grow, lift: liftNow(), tilt: hold ? hold.tilt : drop ? drop.tilt : 0, squash, x: posX() }),
    destroy() { cancelAnimationFrame(raf); clearTimeout(timer); },
  };
  return layer;
}
