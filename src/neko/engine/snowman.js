/**
 * 마당에 남는 눈사람(사용자 2026-12-17): 눈덩이 자리(엔진이 쌓는 그림과 같은 식 — 넘겨받을 때 안 움직이게), 녹은 만큼 작아지기,
 * 부서지기. 남은 눈사람은 모니터 선물 창(NekoDecorScreen)이 고양이 창 아래 캔버스 하나에 그린다.
 * 눈은 희고(weather-play drawSnowball), 눈·목도리·단추는 포인트 색 — 엔진 ptc 와 같은 섞기.
 */
import { drawFlake, drawPuddle, drawSnowball, drawSnowmanDeco } from "./weather-play.js";

/** 눈덩이 반지름(S): 아래부터 — 세 단이면 앉은 고양이 키쯤 */
export const SNOW_R = [24, 18, 13];

/** 아래부터 쌓은 눈덩이 가운데 높이(위 눈덩이는 아래 눈덩이에 조금 파묻힌다) */
export function stackYs(radii, floorY) {
  const ys = [floorY - radii[0]];
  for (let i = 1; i < radii.length; i++) ys.push(ys[i - 1] - (radii[i - 1] + radii[i]) * 0.8);
  return ys;
}

/** 남은 눈사람의 눈덩이들. v = { u(모니터 폭에서), levels, m(남은 눈 1→0) }, g = { W, floorY, S }. 녹을수록 작아진다 */
export function snowBalls(v, g) {
  const k = 0.45 + 0.55 * v.m, r = SNOW_R.slice(0, v.levels).map((x) => x * g.S * k), ys = stackYs(r, g.floorY);
  return r.map((r, i) => ({ x: v.u * g.W, y: ys[i], r }));
}

const hitSnowman = (balls, x, y) => balls.some((b) => Math.hypot(x - b.x, y - b.y) <= b.r);
/** 클릭을 받을 칸: 눈덩이마다(칸 밖은 뒤로 흘린다) */
const snowBoxes = (balls) => balls.map((b) => [b.x - b.r, b.y - b.r, 2 * b.r, 2 * b.r]);

const INK = [40, 30, 50], WHITE = [255, 255, 255];
function ptc(hex, k) {
  const to = k >= 0 ? WHITE : INK, n = parseInt(hex.slice(1), 16);
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (to[i] - v) * Math.abs(k))).join(",")})`;
}

/** v = 남은 눈사람({ m, accent, dark }), balls = snowBalls 가 준 것 */
export function drawYardSnowman(ctx, balls, v, g) {
  const base = balls[0], accent = /^#[0-9a-f]{6}$/i.test(v.accent || "") ? v.accent : v.dark ? "#a78bfa" : "#6a4fd3";
  // 녹은 물: 작아질수록 넓게
  if (v.m < 0.95) drawPuddle(ctx, base.x, g.floorY, base.r * (1 + 1.6 * (1 - v.m)), g.S * (1.2 + 3 * (1 - v.m)));
  ctx.fillStyle = v.dark ? "rgba(0,0,0,0.32)" : "rgba(20,14,24,0.18)";
  ctx.beginPath(); ctx.ellipse(base.x, g.floorY + 0.6 * g.S, base.r * 0.95, 2.2 * g.S, 0, 0, Math.PI * 2); ctx.fill();
  for (const b of balls) drawSnowball(ctx, b.x, b.y, b.r);
  drawSnowmanDeco(ctx, balls, 1, { eye: ptc(accent, -0.65), scarf: ptc(accent, 0), scarfLo: ptc(accent, -0.22), button: ptc(accent, -0.3) });
}

const BIT_LIFE = 0.9;
/** 부서지기: 눈덩이마다 눈 조각 여럿이 바깥으로 튀었다 떨어져 사라진다 */
function crumbleBits(balls, S) {
  return balls.flatMap((b) => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2 + Math.random() * 0.6, d = Math.random() * 0.7 * b.r;
    return { x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vx: Math.cos(a) * (30 + Math.random() * 60) * S, vy: (Math.sin(a) * 30 - 40 - Math.random() * 80) * S, r: b.r * (0.16 + Math.random() * 0.2), t: 0 };
  }));
}

/**
 * 선물 창의 눈사람 층. set(남은 눈사람 | null)마다 다시 그리고, 보이던 것이 없어지거나 바뀌면(다 녹음) 부서진다.
 * hit(x, y) 로 누르면 부서지고 그 id 를 준다 — 메인 창이 치우기 전에 다시 온 같은 것은 안 그린다.
 * next = { id, u, levels, m, W, H, floorY, scale, accent, dark }. onChange: 클릭 칸이 바뀌었다
 */
export function snowLayer(canvas, { onChange = () => {}, still = () => false } = {}) {
  let view = null, geo = null, balls = [], bits = [], raf = 0, last = 0, broken = "";
  const paint = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx || !geo) return;
    const dpr = window.devicePixelRatio || 1, w = Math.round(geo.W * dpr), h = Math.round(geo.H * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, geo.W, geo.H);
    if (view) drawYardSnowman(ctx, balls, view, geo);
    for (const b of bits) drawFlake(ctx, b.x, b.y, b.r, 1 - b.t / BIT_LIFE);
  };
  const tick = (now) => {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    for (const b of bits) {
      b.t += dt; b.vy += 420 * geo.S * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y > geo.floorY - b.r) { b.y = geo.floorY - b.r; b.vy = 0; b.vx *= 0.9; }
    }
    bits = bits.filter((b) => b.t < BIT_LIFE);
    paint();
    raf = bits.length ? requestAnimationFrame(tick) : 0;
  };
  const crumble = () => {
    if (still()) return;
    bits.push(...crumbleBits(balls, geo.S));
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  };
  return {
    set(next) {
      if (next) geo = { W: next.W, H: next.H, floorY: next.floorY, S: Math.min(1.4, Math.max(0.35, next.scale || 1)) };
      const to = next && next.id !== broken ? next : null;
      if (view && view.id !== to?.id) crumble();
      view = to;
      balls = view ? snowBalls(view, geo) : [];
      paint();
      onChange();
    },
    boxes: () => snowBoxes(balls),
    hit(x, y) {
      if (!view || !hitSnowman(balls, x, y)) return null;
      broken = view.id;
      crumble();
      view = null;
      balls = [];
      paint();
      onChange();
      return broken;
    },
    destroy() { cancelAnimationFrame(raf); },
  };
}
