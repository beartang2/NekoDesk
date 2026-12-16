/**
 * 날씨 놀이(사용자 결정 2026-12-15): 어느 날씨에 어느 놀이를 하나, 그리고 놀이 소품 그림. 엔진(neko-engine defineActivity)·
 * 감독(director/needs soloBlock)·네코가 직접 고르는 도구(nekoAct)가 같이 쓴다. 엔진 상태는 안 쓴다.
 *
 * 날씨는 호스트가 엔진 setWeather({ kind, leaves }) 로 넘긴다(방·거실·마당·폰 같은 값 — neko/weatherNow nekoWeather).
 * kind = 창밖 그림 6가지(weatherWindowDraw weatherKind), leaves = 가을이거나 바람이 셀 때. 모르면 null — 날씨 놀이는 하나도 없다.
 * 고르는 무게는 없다: 날씨가 맞을 때만 후보에 든다(조건이지 확률이 아니다).
 *
 * 그림은 네코 그림체: 선 없이 면과 옅은 그림자, 위가 밝고 아래가 살짝 짙다. 여기 소품은 다 자연 색(눈·비·물·잎·번개)이라 제 색이다
 * — 포인트 색을 따르는 꾸밈(눈사람 목도리·단추·눈)은 엔진이 ptc 로 색을 넘긴다(사용자 2026-12-15).
 */

/** 놀이 → 그 놀이를 하는 날씨(kind, 또는 "leaves" = 낙엽 날) */
export const WEATHER_PLAYS = {
  snowcatch: ["snow"],
  snowman: ["snow"],
  raindrop: ["rain", "storm"],
  leafbrella: ["rain", "storm"],
  leafchase: ["leaves"],
  thunder: ["storm"],
};

/** 그 놀이를 지금 날씨에 할 수 있나. 날씨 놀이가 아닌 것은 늘 참, 날씨를 모르면(null) 날씨 놀이는 다 거짓 */
export function weatherFits(key, w) {
  const need = WEATHER_PLAYS[key];
  if (!need) return true;
  return !!w && need.some((k) => (k === "leaves" ? !!w.leaves : w.kind === k));
}

/** 지금 날씨에 할 수 있는 날씨 놀이들 */
export const weatherPlays = (w) => Object.keys(WEATHER_PLAYS).filter((k) => weatherFits(k, w));

const TAU = Math.PI * 2;
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const WHITE = [255, 255, 255], INK = [58, 44, 52];
/** 면 칠하기: 위는 밝게, 아래는 INK 쪽으로 살짝(창밖 그림·선물과 같은 입체) */
function shade(g, rgb, y0, y1, a = 1) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, css(mix(rgb, WHITE, 0.32), a)); gr.addColorStop(0.5, css(rgb, a)); gr.addColorStop(1, css(mix(rgb, INK, 0.18), a));
  return gr;
}

const SNOW = [238, 243, 252], SNOW_LO = [190, 202, 224];
const WATER = [118, 160, 204], DROP = [196, 224, 248];
const LEAF_GREEN = [96, 166, 88];
const BOLT = [255, 214, 94], CLOUD = [92, 96, 120];
/** 낙엽 색(주황·빨강·노랑·갈색) */
export const LEAF_COLORS = ["#e0893c", "#d4573b", "#e8b54a", "#b8693c"];

/** 눈송이: 흰 점, 밝은 바탕에서도 보이게 아주 옅은 푸른 그늘을 한 겹 */
export function drawFlake(g, x, y, r, a = 1) {
  if (a <= 0.01) return;
  g.fillStyle = css(SNOW_LO, 0.35 * a); g.beginPath(); g.arc(x, y + r * 0.25, r * 1.15, 0, TAU); g.fill();
  g.fillStyle = css(WHITE, 0.95 * a); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}

/** 유리를 흘러내리는 빗방울: 둥근 머리 + 위로 옅어지는 짧은 꼬리(tr) + 반짝임 */
export function drawDrop(g, x, y, r, tr = 0, a = 1) {
  if (a <= 0.01) return;
  if (tr > r) {
    const gr = g.createLinearGradient(0, y - tr, 0, y);
    gr.addColorStop(0, css(DROP, 0)); gr.addColorStop(1, css(DROP, 0.45 * a));
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y - tr / 2, r * 0.45, tr / 2, 0, 0, TAU); g.fill();
  }
  g.fillStyle = css(mix(DROP, INK, 0.12), 0.75 * a); g.beginPath(); g.ellipse(x, y, r, r * 1.12, 0, 0, TAU); g.fill();
  g.fillStyle = css(WHITE, 0.8 * a); g.beginPath(); g.arc(x - r * 0.35, y - r * 0.4, r * 0.32, 0, TAU); g.fill();
}

/** 떨어지는 빗방울 하나(길쭉한 면 — 선 없이) */
export function drawRainStreak(g, x, y, len, w, a = 1) {
  if (a <= 0.01) return;
  g.fillStyle = css(DROP, 0.8 * a); g.beginPath(); g.ellipse(x, y - len / 2, w, len / 2, 0, 0, TAU); g.fill();
}

/** 바닥 물웅덩이(가운데 x, 바닥 y, 반폭 w, 반높이 h): 납작한 물, 하늘빛 반사 한 줄 */
export function drawPuddle(g, x, y, w, h) {
  g.fillStyle = shade(g, WATER, y - h, y + h, 0.55); g.beginPath(); g.ellipse(x, y, w, h, 0, 0, TAU); g.fill();
  g.fillStyle = css(WHITE, 0.28); g.beginPath(); g.ellipse(x - w * 0.25, y - h * 0.25, w * 0.42, h * 0.28, 0, 0, TAU); g.fill();
}

/** 물웅덩이에 번지는 동그라미(k 0→1 커지며 옅어진다). 고리는 두 타원 사이를 칠한다(선 없이) */
export function drawRipple(g, x, y, rx, k, str = 1) {
  const R = rx * (0.25 + 0.75 * k), a = (1 - k) * 0.55 * str;
  if (a <= 0.01) return;
  g.fillStyle = css(WHITE, a); g.beginPath();
  g.ellipse(x, y, R, R * 0.3, 0, 0, TAU); g.ellipse(x, y, R * 0.78, R * 0.3 * 0.7, 0, 0, TAU);
  g.fill("evenodd");
}

/** 눈덩이: 위가 밝은 둥근 눈, 구른 만큼(rot) 도는 옅은 얼룩 둘로 굴러가는 게 보인다 */
export function drawSnowball(g, x, y, r, rot = 0) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, css(WHITE)); gr.addColorStop(0.62, css(SNOW)); gr.addColorStop(1, css(SNOW_LO));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.fillStyle = css(SNOW_LO, 0.5);
  for (const a0 of [0, 2.5]) {
    const q = rot + a0;
    g.beginPath(); g.ellipse(x + Math.cos(q) * r * 0.5, y + Math.sin(q) * r * 0.5, r * 0.2, r * 0.12, q, 0, TAU); g.fill();
  }
}

/**
 * 눈사람 꾸밈(k 0→1 = 뿅 나오는 정도): 맨 위 눈덩이에 눈 둘, 그 아래 이음매에 목도리(늘어진 끝 하나), 가운데 눈덩이에 단추.
 * balls = 아래부터 [{ x, y, r }], col = { eye, scarf, scarfLo, button } — 엔진이 포인트 색(ptc)으로 준다
 */
export function drawSnowmanDeco(g, balls, k, col) {
  if (k <= 0.01 || balls.length < 2) return;
  const top = balls[balls.length - 1], mid = balls[balls.length - 2];
  // 목도리: 위 눈덩이 아래 끝에 두른 띠와 한쪽으로 늘어진 끝
  const sy = top.y + top.r * 0.78, sw = top.r * 1.02 * k, sh = top.r * 0.26 * k;
  g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(top.x + top.r * 0.45, sy + sh * 1.8, sh * 0.9, sh * 2.2, -0.25, 0, TAU); g.fill();
  g.fillStyle = col.scarf; g.beginPath(); g.ellipse(top.x, sy, sw, sh, 0, 0, TAU); g.fill();
  // 눈
  g.fillStyle = col.eye;
  for (const d of [-1, 1]) { g.beginPath(); g.arc(top.x + d * top.r * 0.33, top.y - top.r * 0.12, Math.max(0.6, top.r * 0.11 * k), 0, TAU); g.fill(); }
  // 단추(가운데 눈덩이 — 둘뿐이면 아래 눈덩이)
  g.fillStyle = col.button;
  for (const f of [-0.3, 0.15]) { g.beginPath(); g.arc(mid.x, mid.y + f * mid.r, Math.max(0.6, mid.r * 0.1 * k), 0, TAU); g.fill(); }
}

/**
 * 나뭇잎 우산(사용자 2026-12-16 — 작은 양산 같았다: 개구리가 쓴 큰 잎처럼): 줄기 끝 (x, y) 에 붙은 큰 잎이 머리 위로 둥글게 덮이고, 앞(dir 쪽)으로
 * 길게 늘어져 끝이 처진다(물이 떨어지는 끝). w = 잎 길이. 잎 위는 밝고 테두리로 갈수록 짙고, 앞쪽 테두리 밑으로 잎 뒷면이 살짝 보인다.
 * 가운데 잎맥에서 잎맥이 갈라진다. tilt 만큼 앞으로 기운다(고인 물을 쏟을 때). 줄기는 (sx, sy)(앞발)에서 곧게 올라온다
 */
const LEAF_B = [-0.62, 0.13], LEAF_T = [0.43, 0.22]; // 잎 뒤끝·앞끝(줄기 끝 기준, 잎 길이 배) — 줄기는 얼굴 앞, 잎은 뒤로 몸까지 덮고 앞이 더 처진다
const leafTopC = [LEAF_B, [-0.54, -0.2], [0.06, -0.31], LEAF_T], leafRimC = [LEAF_T, [0.26, 0.1], [-0.24, 0.07], LEAF_B];
const bez = (c, t) => [0, 1].map((i) => (1 - t) ** 3 * c[0][i] + 3 * (1 - t) ** 2 * t * c[1][i] + 3 * (1 - t) * t * t * c[2][i] + t ** 3 * c[3][i]);
const LEAF_TOP = Array.from({ length: 33 }, (_, i) => bez(leafTopC, i / 32)); // 윗면 윤곽(뒤 → 앞)
export function drawUmbrellaLeaf(g, x, y, w, sx, sy, tilt = 0, dir = 1) {
  const col = LEAF_GREEN, P = (p) => [p[0] * w, p[1] * w];
  // 줄기: 앞발에서 줄기 끝까지(가는 면, 잎 밑으로 들어간다)
  const dx = x - sx, dy = y - sy, L = Math.hypot(dx, dy) || 1, nx = (-dy / L) * w * 0.013, ny = (dx / L) * w * 0.013;
  g.fillStyle = css(mix(col, INK, 0.22)); g.beginPath();
  g.moveTo(sx + nx, sy + ny); g.lineTo(x + nx * 0.8, y + ny * 0.8); g.lineTo(x - nx * 0.8, y - ny * 0.8); g.lineTo(sx - nx, sy - ny); g.closePath(); g.fill();
  g.save(); g.translate(x, y); g.scale(dir, 1); g.rotate(tilt);
  const curve = (c, first) => { const [a, b, c2, d] = c.map(P); if (first) g.moveTo(a[0], a[1]); g.bezierCurveTo(b[0], b[1], c2[0], c2[1], d[0], d[1]); };
  // 잎(윗면 윤곽 → 테두리): 위가 밝고 테두리 쪽으로 짙게
  g.fillStyle = shade(g, col, -0.26 * w, 0.18 * w); g.beginPath(); curve(leafTopC, true); curve(leafRimC, false); g.closePath(); g.fill();
  // 앞쪽 테두리 밑으로 보이는 잎 뒷면(짙은 띠 — 처진 끝이 말려 내려간다)
  const rim = Array.from({ length: 17 }, (_, i) => P(bez(leafRimC, i / 16)));
  g.fillStyle = css(mix(col, INK, 0.38)); g.beginPath(); g.moveTo(rim[0][0], rim[0][1]);
  for (const q of rim) g.lineTo(q[0], q[1]);
  for (let i = rim.length - 1; i >= 0; i--) { const u = 1 - i / (rim.length - 1); g.lineTo(rim[i][0], rim[i][1] - w * 0.045 * Math.sin(Math.PI * Math.min(1, u * 1.4)) * (1 - u * 0.4)); }
  g.closePath(); g.fill();
  // 가운데 잎맥과 갈라진 잎맥(옅게)
  const mid = [[-0.56, 0.1], [-0.32, -0.1], [0.12, -0.16], LEAF_T];
  g.strokeStyle = css(WHITE, 0.32); g.lineWidth = w * 0.011; g.lineCap = "round"; g.beginPath(); curve(mid, true); g.stroke();
  g.strokeStyle = css(WHITE, 0.2); g.lineWidth = w * 0.006; g.beginPath();
  for (const t of [0.18, 0.36, 0.54, 0.72]) {
    const m = P(bez(mid, t)), up = P(bez(leafTopC, Math.min(1, t + 0.1))), lo = P(bez(leafRimC, Math.max(0, 1 - t - 0.12)));
    g.moveTo(m[0], m[1]); g.quadraticCurveTo((m[0] + up[0]) / 2 + w * 0.04, (m[1] + up[1]) / 2, up[0], up[1] + w * 0.012);
    g.moveTo(m[0], m[1]); g.quadraticCurveTo((m[0] + lo[0]) / 2 + w * 0.05, (m[1] + lo[1]) / 2, lo[0], lo[1] - w * 0.02);
  }
  g.stroke();
  g.restore();
}
/** 나뭇잎 우산 윗면 높이: 줄기 끝에서 가로로 dx(dir 쪽 +) 떨어진 곳의 잎 윗면 y(줄기 끝 기준, 위가 −). 잎 밖이면 null */
export function leafTop(w, dx, dir = 1) {
  const u = (dx * dir) / w;
  if (u < LEAF_TOP[0][0] || u > LEAF_TOP[LEAF_TOP.length - 1][0]) return null;
  for (let i = 1; i < LEAF_TOP.length; i++) {
    const [a, b] = [LEAF_TOP[i - 1], LEAF_TOP[i]];
    if (u <= b[0]) return (a[1] + ((u - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1])) * w;
  }
  return null;
}
/** 나뭇잎 우산 앞끝(물이 떨어지는 곳): 줄기 끝 기준 [dx, dy] */
export const leafTip = (w, dir = 1) => [LEAF_T[0] * w * dir, LEAF_T[1] * w];

/**
 * 굴러가는 낙엽(가운데 x, y, 반길이 len, 구른 각 rot): 끝이 뾰족한 잎, 가운데 옅은 잎맥, 짧은 꼭지.
 * 바닥에 누운 채 뒤집히며 구른다 — 구른 만큼 납작해졌다 펴지고(뒤집힘) 조금만 기운다(세로로 서지 않게)
 */
export function drawFallenLeaf(g, x, y, len, rot, col, a = 1) {
  if (a <= 0.01) return;
  g.save(); g.globalAlpha *= a; g.translate(x, y); g.rotate(Math.sin(rot) * 0.35); g.scale(1, Math.max(0.3, Math.abs(Math.cos(rot * 0.6))));
  const rgb = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
  g.fillStyle = css(mix(rgb, INK, 0.3)); g.fillRect(-len * 1.25, -len * 0.05, len * 0.3, len * 0.1); // 꼭지
  g.fillStyle = shade(g, rgb, -len * 0.5, len * 0.5); g.beginPath();
  g.moveTo(-len, 0); g.quadraticCurveTo(-len * 0.1, -len * 0.62, len, 0); g.quadraticCurveTo(-len * 0.1, len * 0.62, -len, 0); g.fill();
  g.fillStyle = css(WHITE, 0.3); g.beginPath();
  g.moveTo(-len * 0.9, 0); g.quadraticCurveTo(0, -len * 0.05, len * 0.85, 0); g.quadraticCurveTo(0, len * 0.05, -len * 0.9, 0); g.fill();
  g.restore();
}

/**
 * 작은 먹구름(마당 천둥 — 창이 없을 때): 가운데 (x, y), 크기 s. flash 0..1 이면 아래로 번개, 구름이 밝아진다.
 * glow = false(움직임 줄이기)면 구름은 그대로 두고 번개 모양만
 */
export function drawStormCloud(g, x, y, s, flash = 0, glow = true) {
  if (flash > 0.01) {
    g.fillStyle = css(BOLT, flash); g.beginPath();
    g.moveTo(x - s * 0.05, y + s * 0.2); g.lineTo(x - s * 0.32, y + s * 0.85); g.lineTo(x - s * 0.06, y + s * 0.78);
    g.lineTo(x - s * 0.2, y + s * 1.3); g.lineTo(x + s * 0.28, y + s * 0.62); g.lineTo(x + s * 0.02, y + s * 0.68); g.lineTo(x + s * 0.18, y + s * 0.2);
    g.closePath(); g.fill();
  }
  const c = flash > 0.01 && glow ? mix(CLOUD, WHITE, 0.35 * flash) : CLOUD;
  g.fillStyle = shade(g, c, y - s * 0.75, y + s * 0.35, 0.95); g.beginPath();
  g.arc(x - s * 0.5, y, s * 0.36, 0, TAU); g.arc(x, y - s * 0.24, s * 0.5, 0, TAU); g.arc(x + s * 0.52, y - s * 0.02, s * 0.36, 0, TAU);
  g.fill();
  g.beginPath(); g.ellipse(x, y + s * 0.12, s * 0.86, s * 0.24, 0, 0, TAU); g.fill();
}
