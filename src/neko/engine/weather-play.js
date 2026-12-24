/**
 * 날씨 놀이(사용자 결정 2026-12-15): 어느 날씨에 어느 놀이를 하나, 그리고 놀이 소품 그림. 엔진(neko-engine defineActivity)·
 * 감독(director/needs soloBlock)·네코가 직접 고르는 도구(nekoAct)가 같이 쓴다. 엔진 상태는 안 쓴다.
 *
 * 날씨는 호스트가 엔진 setWeather({ kind, leaves }) 로 넘긴다(방·거실·마당·폰 같은 값 — neko/weatherNow nekoWeather).
 * kind = 창밖 그림 6가지(weatherWindowDraw weatherKind), leaves = 가을이거나 바람이 셀 때. 모르면 null — 날씨 놀이는 하나도 없다.
 * 고르는 무게는 없다: 날씨가 맞을 때만 후보에 든다(조건이지 확률이 아니다).
 * 마당은 12/20~25 면 눈이 안 와도 눈사람("xmas" — neko/snowman yardWeather).
 *
 * 그림은 네코 그림체: 선 없이 면과 옅은 그림자, 위가 밝고 아래가 살짝 짙다. 여기 소품은 다 자연 색(눈·비·물·잎·번개)이라 제 색이다
 * — 포인트 색을 따르는 꾸밈(눈사람 목도리·단추·눈)은 엔진이 ptc 로 색을 넘긴다(사용자 2026-12-15).
 */

/** 놀이 → 그 놀이를 하는 날씨(kind, 또는 "leaves" = 낙엽 날) */
export const WEATHER_PLAYS = {
  snowcatch: ["snow"],
  snowman: ["snow", "xmas"],
  raindrop: ["rain", "storm"],
  leafbrella: ["rain", "storm"],
  leafchase: ["leaves"],
  thunder: ["storm"],
};

/** 그 놀이를 지금 날씨에 할 수 있나. 날씨 놀이가 아닌 것은 늘 참, 날씨를 모르면(null) 날씨 놀이는 다 거짓 */
export function weatherFits(key, w) {
  const need = WEATHER_PLAYS[key];
  if (!need) return true;
  return !!w && need.some((k) => (k === "leaves" ? !!w.leaves : k === "xmas" ? !!w.xmas : w.kind === k));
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
 * balls = 아래부터 [{ x, y, r }], col = { eye, scarf, scarfLo, button } — 엔진이 포인트 색(ptc)으로 준다.
 * parts.dot = { c, floorY }: 도트 한 칸(css px)이 눈보다 큰 때 — 눈을 격자(가로는 무대 왼쪽 끝, 세로는 바닥선)의 한 칸에 딱 맞춰 찍는다. 안 그러면 줄이다 사라진다
 * parts = { scarf, buttons }(기본 둘 다 참): 소품 눈사람(props.stones 가 있는 것)은 목도리·돌 단추를 소품(propParts)으로 따로 달아 눈만 그린다
 */
export function drawSnowmanDeco(g, balls, k, col, wind = 0, parts = {}) {
  if (k <= 0.01 || balls.length < 2) return;
  const top = balls[balls.length - 1], mid = balls[balls.length - 2];
  // 목도리: 위 눈덩이 아래 끝에 두른 띠와 한쪽으로 늘어진 끝
  const sy = top.y + top.r * 0.78, sw = top.r * 1.02 * k, sh = top.r * 0.26 * k;
  if (parts.scarf !== false) {
    // wind(−1~1): 늘어진 끝이 매인 곳(위 끝)을 축으로 살랑 — 0 이면 그대로(엔진이 쌓는 동안 그림과 같다)
    const tx = top.x + top.r * 0.45, ty = sy + sh * 1.8, ry = sh * 2.2;
    if (wind) { const ex = tx + Math.sin(-0.25) * ry, ey = ty - Math.cos(-0.25) * ry; g.save(); g.translate(ex, ey); g.rotate(0.3 * wind); g.translate(-ex, -ey); }
    g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(tx, ty, sh * 0.9, ry, -0.25, 0, TAU); g.fill();
    if (wind) g.restore();
    g.fillStyle = col.scarf; g.beginPath(); g.ellipse(top.x, sy, sw, sh, 0, 0, TAU); g.fill();
  }
  // 눈
  g.fillStyle = col.eye;
  const eye = Math.max(0.6, top.r * 0.11 * k), dot = parts.dot && parts.dot.c > eye * 1.2 && k > 0.5 ? parts.dot : null;
  for (const d of [-1, 1]) {
    const x = top.x + d * top.r * 0.33, y = top.y - top.r * 0.12;
    if (dot) { g.fillRect(Math.floor(x / dot.c) * dot.c, dot.floorY + Math.floor((y - dot.floorY) / dot.c) * dot.c, dot.c, dot.c); continue; }
    g.beginPath(); g.arc(x, y, eye, 0, TAU); g.fill();
  }
  // 단추(가운데 눈덩이 — 둘뿐이면 아래 눈덩이)
  if (parts.buttons === false) return;
  g.fillStyle = col.button;
  for (const f of [-0.3, 0.15]) { g.beginPath(); g.arc(mid.x, mid.y + f * mid.r, Math.max(0.6, mid.r * 0.1 * k), 0, TAU); g.fill(); }
}

/* ── 눈사람 소품(사용자 2026-12-17): 나뭇가지 팔 둘·당근 코·작은 모자. 가지·당근은 자연 색이라 제 색, 모자만 포인트 색 ── */
const TWIG = [132, 96, 62], TWIG_LO = [86, 60, 40], CARROT = [246, 146, 56], CARROT_LO = [204, 96, 30];
const STONE_HI = [118, 116, 122], STONE_LO = [58, 56, 64]; // 돌 단추: 어두운 돌(돌마다 조금씩 — shade)
const frac = (v) => v - Math.floor(v);
/** 돌 단추가 가운데 눈덩이 세로 중심선에서 놓이는 높이(눈덩이 반지름 배, 위는 −) */
const STONE_AT = { 2: [-0.26, 0.24], 3: [-0.42, 0.02, 0.44] };
/** 모자 챙 반폭(머리 반지름 배) */
export const HAT_BRIM = 0.64;
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/**
 * 소품이 눈덩이에 붙는 자리(눈덩이는 아래부터). p = { nose: ±1(당근이 향한 쪽), tilt(모자 기울기), arm: [왼팔·오른팔이 위로 든 각도] }.
 * 팔은 가운데 눈덩이 옆구리(둘뿐이면 아래 눈덩이)에서 바깥 위로, 당근은 머리 가운데에서 옆으로, 모자는 머리 꼭대기에 얹힌다.
 * 선택: p.scarf(목도리를 둘렀나) · p.stones(돌 단추 2~3개의 수 — 있으면 목도리·단추를 소품으로 달고 눈만 꾸밈으로 그린다)
 */
export function propSpots(balls, p) {
  const head = balls[balls.length - 1], body = balls[Math.max(0, balls.length - 2)], n = p.nose === -1 ? -1 : 1;
  return {
    arm: [-1, 1].map((d, i) => ({ d, x: body.x + d * body.r * 0.94, y: body.y - body.r * 0.2, a: p.arm?.[i] ?? 0.45, len: body.r * 1.5, dep: body.r * 0.27, w: Math.max(1.2, body.r * 0.1) })), // dep: 눈 속에 박힌 길이(보이는 길이 len 말고)
    nose: { n, x: head.x + n * head.r * 0.08, y: head.y + head.r * 0.1, len: head.r * 0.85 },
    hat: { x: head.x, y: head.y - head.r * 0.86, r: head.r, tilt: p.tilt ?? 0 },
    // 돌 단추: p.stones = 돌마다 정해 둔 수(0~1) — 놓인 옆걸음·크기·짙기·납작한 정도가 거기서 나온다(저장돼 복원돼도 그대로)
    stone: (p.stones || []).map((sd, i, a) => ({ x: body.x + (frac(sd * 7.3) - 0.5) * body.r * 0.16, y: body.y + (STONE_AT[a.length] || STONE_AT[3])[i % 3] * body.r, r: body.r * (0.1 + 0.035 * frac(sd * 3.7)), sh: frac(sd * 5.1), sq: 0.82 + 0.16 * frac(sd * 9.3) })),
    // 목도리(p.scarf 일 때만 둘러 준다): 머리와 가운데 눈덩이 사이 목을 감싼 띠
    scarf: { x: head.x, y: head.y + head.r * 0.78, w: head.r * 1.02, h: head.r * 0.26 },
  };
}

/**
 * 붙어 있는 소품들의 그림 조각(그리는 차례대로: 팔 → 당근 → 모자). m = 소품마다 더하는 움직임 — 없으면 가만히 선 모습:
 * m.stone[i] = { lift(떠 있는 정도 — 돌 반지름 배, 눌러 박는 동안), press(눌린 정도 0~1, 기본 1), dy, off } · m.scarf = { wind(−1~1), drape(막 둘러 느슨한 정도 0~1), dx, dy, off }
 * m.arm[i] = { rot(위로 드는 각도 더하기), slide(바깥으로 빠진 정도 — 밀어 넣는 동안, 가지 길이 배), off } · m.nose = { rot(끝이 내려가는 각도), slide, k, off, dx, dy } · m.hat = { rot(시계 방향), k, off, dx, dy }.
 * 팔은 눈 속에 박힌 만큼(dep)까지 한 조각이고 눈덩이 안쪽은 가려서(cut) 꽂힌 것으로 보인다
 */
export function propParts(balls, p, m = {}) {
  if (!p || balls.length < 2) return [];
  const s = propSpots(balls, p), out = [], body = balls[Math.max(0, balls.length - 2)];
  s.arm.forEach((a, i) => {
    const q = m.arm?.[i];
    if (q?.off) return;
    const e = a.a + (q?.rot || 0), dx = a.d * Math.cos(e), dy = -Math.sin(e);
    const tot = a.len + a.dep, sl = (q?.slide || 0) * a.len; // 박힌 끝이 안쪽에, 밀어 넣는 동안엔 그만큼 바깥으로
    out.push({ key: "arm" + i, kind: "twig", x: a.x - dx * a.dep + (dx * (tot / 2 + sl)), y: a.y - dy * a.dep + (dy * (tot / 2 + sl)), ang: Math.atan2(dy, dx), len: tot, w: a.w, k: q?.k ?? 1, cut: { x: body.x, y: body.y, r: body.r } });
  });
  s.stone.forEach((t, i) => {
    const q = m.stone?.[i];
    if (!q?.off) out.push({ key: "st" + i, kind: "stone", x: t.x, y: t.y + (q?.dy || 0) - (q?.lift || 0) * t.r, r: t.r, sh: t.sh, sq: t.sq, k: q?.k ?? 1, press: q?.press ?? 1, dent: true });
  });
  if (p.scarf && !m.scarf?.off) out.push({ key: "scarf", kind: "scarf", x: s.scarf.x + (m.scarf?.dx || 0), y: s.scarf.y + (m.scarf?.dy || 0), w: s.scarf.w, h: s.scarf.h, wind: m.scarf?.wind || 0, drape: m.scarf?.drape || 0, flat: 0, k: m.scarf?.k ?? 1 });
  const nz = m.nose;
  if (!nz?.off) {
    const ang = s.nose.n > 0 ? 0.12 + (nz?.rot || 0) : Math.PI - 0.12 - (nz?.rot || 0), sl = (nz?.slide || 0) * s.nose.len;
    out.push({ key: "nose", kind: "carrot", x: s.nose.x + (nz?.dx || 0) + Math.cos(ang) * sl, y: s.nose.y + (nz?.dy || 0) + Math.sin(ang) * sl, ang, len: s.nose.len, k: nz?.k ?? 1 });
  }
  const h = m.hat;
  if (!h?.off) out.push({ key: "hat", kind: "hat", x: s.hat.x + (h?.dx || 0), y: s.hat.y + (h?.dy || 0), rot: s.hat.tilt + (h?.rot || 0), r: s.hat.r, k: h?.k ?? 1 });
  return out;
}

/**
 * 목도리 한 조각(소품). 목에 둘렀을 때(flat 0)는 위 눈덩이 아래 끝을 감싼 띠 + 한쪽으로 늘어진 끝 + 매듭, 막 둘러 느슨할 땐(drape) 띠가 넓고 두툼하고,
 * 떨어져 바닥에 누우면(flat 1) 납작하게 퍼지고 끝이 옆으로 눕는다. wind: 늘어진 끝이 매인 곳을 축으로 살랑(−1~1)
 */
function drawScarfPart(g, p, col) {
  const k = p.k ?? 1, dr = p.drape || 0, f = p.flat || 0, w = p.w * k * (1 + 0.3 * dr + 0.12 * f), h = p.h * k * (1 + 0.45 * dr), wind = p.wind || 0;
  const tx = p.x + w * 0.44 + f * w * 0.75, ty = p.y + h * 1.8 * (1 - 0.7 * f), ry = h * 2.2 * (1 - 0.2 * f), a0 = -0.25 + f * 1.25;
  const ex = tx + Math.sin(a0) * ry, ey = ty - Math.cos(a0) * ry;
  g.save(); g.translate(ex, ey); g.rotate(0.3 * wind); g.translate(-ex, -ey);
  g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(tx, ty, h * 0.9, ry, a0, 0, TAU); g.fill(); // 늘어진 끝
  g.restore();
  g.fillStyle = col.scarf; g.beginPath(); g.ellipse(p.x, p.y, w, h * (1 - 0.45 * f), 0, 0, TAU); g.fill(); // 띠(앞)
  g.save(); g.globalAlpha *= 0.3; g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(p.x, p.y + h * 0.45, w * 0.97, h * 0.55 * (1 - 0.45 * f), 0, 0, Math.PI); g.fill(); g.restore(); // 띠 아래쪽이 짙다(둥글게 감긴 느낌)
  g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(p.x + w * 0.5, p.y + h * 0.15, h * 0.6, h * 0.55 * (1 - 0.3 * f), 0, 0, TAU); g.fill(); // 매듭
}

/** 목도리 둘러 감긴 뒤쪽 — 눈덩이 뒤에 먼저 그린다(눈덩이가 가려 양 끝만 짙게 비친다). 앞 띠(drawProp scarf)와 한 쌍이라 앞·뒤 겹이 맞는다 */
export function drawScarfBack(g, balls, p, col, m) {
  const q = propParts(balls, p, m).find((o) => o.key === "scarf");
  if (!q) return;
  const k = q.k ?? 1, w = q.w * k * (1 + 0.3 * (q.drape || 0)), h = q.h * k * (1 + 0.45 * (q.drape || 0));
  g.fillStyle = col.scarfLo; g.beginPath(); g.ellipse(q.x, q.y - h * 0.3, w * 1.04, h * 1.0, 0, 0, TAU); g.fill();
}

/** 소품 하나. part = propParts 의 조각(떨어진 것·튀는 것도 같은 모양). col = { hat, hatLo, hatHi, scarf, scarfLo } */
export function drawProp(g, part, col) {
  const k = part.k ?? 1;
  if (k <= 0.01) return;
  if (part.kind === "twig") { // 가운데·방향·길이 → 붙은 끝을 기준으로 k 만큼 자란다. cut 이 있으면 그 눈덩이 안쪽은 가린다(눈 속에 박힌 부분)
    const dx = Math.cos(part.ang), dy = Math.sin(part.ang), L = part.len * k, bx = part.x - (dx * part.len) / 2, by = part.y - (dy * part.len) / 2;
    const tx = bx + dx * L, ty = by + dy * L, w = part.w * Math.min(1, 0.4 + k), up = dx >= 0 ? -1 : 1; // 곁가지는 위쪽으로
    const fork = (a0) => { const fa = part.ang + up * 0.7, fx = bx + dx * L * a0, fy = by + dy * L * a0, fl = L * 0.36; return [fx, fy, fx + Math.cos(fa) * fl, fy + Math.sin(fa) * fl]; };
    const f = fork(0.55);
    g.save();
    if (part.cut) { g.beginPath(); g.rect(-1e5, -1e5, 2e5, 2e5); g.arc(part.cut.x, part.cut.y, part.cut.r, 0, TAU); g.clip("evenodd"); }
    g.lineCap = "round";
    for (const [c, ww, off] of [[TWIG_LO, w, 0], [TWIG, w * 0.5, -w * 0.2]]) {
      g.strokeStyle = rgb(c); g.lineWidth = ww;
      g.beginPath(); g.moveTo(bx, by + off); g.lineTo(tx, ty + off); g.moveTo(f[0], f[1] + off); g.lineTo(f[2], f[3] + off); g.stroke();
    }
    g.restore();
  } else if (part.kind === "stone") { // 돌 단추: 눌려 박혀 둘레가 패여 어둡다(dent). 짙기·납작함은 돌마다
    const r = part.r * k, sq = part.sq ?? 0.88, press = part.dent ? Math.min(1, Math.max(0, part.press ?? 1)) : 0, base = mix(STONE_HI, STONE_LO, part.sh ?? 0.5), y = part.y + r * 0.1 * press;
    if (part.dent) { g.fillStyle = "rgba(60,70,100,0.3)"; g.beginPath(); g.ellipse(part.x - r * 0.1, part.y - r * 0.05, r * (1.12 + 0.3 * press), r * sq * (1.12 + 0.3 * press), 0, 0, TAU); g.fill(); }
    const gr = g.createRadialGradient(part.x - r * 0.35, y - r * 0.4, r * 0.1, part.x, y, r * 1.1);
    gr.addColorStop(0, rgb(mix(base, WHITE, 0.35))); gr.addColorStop(0.6, rgb(base)); gr.addColorStop(1, rgb(mix(base, INK, 0.35)));
    g.fillStyle = gr; g.beginPath(); g.ellipse(part.x, y, r, r * sq, (part.ang || 0) * 0.3, 0, TAU); g.fill();
  } else if (part.kind === "scarf") {
    drawScarfPart(g, part, col);
  } else if (part.kind === "carrot") { // 밑동이 얼굴에 박히고 끝이 뾰족하게 나온다
    const L = part.len * k, hw = part.len * 0.2 * Math.min(1, 0.5 + k / 2);
    g.save(); g.translate(part.x, part.y); g.rotate(part.ang);
    g.fillStyle = "rgba(60,70,100,0.16)"; g.beginPath(); g.moveTo(0, hw * 0.2); g.lineTo(L * 0.96, hw * 0.45); g.lineTo(0, hw * 1.5); g.closePath(); g.fill(); // 얼굴에 드리운 그늘(떠 있는 게 아니라 박혀 있다)
    g.fillStyle = rgb(CARROT); g.beginPath(); g.moveTo(0, -hw); g.lineTo(L, 0); g.lineTo(0, hw); g.closePath(); g.fill();
    g.fillStyle = rgb(CARROT_LO, 0.6); g.beginPath(); g.moveTo(0, hw * 0.05); g.lineTo(L, 0); g.lineTo(0, hw); g.closePath(); g.fill();
    g.strokeStyle = rgb(CARROT_LO, 0.55); g.lineWidth = Math.max(0.6, hw * 0.22); g.lineCap = "round";
    for (const u of [0.32, 0.6]) { const hh = hw * (1 - u) * 0.8; g.beginPath(); g.moveTo(L * u, -hh); g.lineTo(L * u, hh * 0.2); g.stroke(); }
    g.restore();
  } else if (part.kind === "hat") { // 작은 중절모: 챙·몸통·띠·윗면. 머리 위에 얹힌다
    const r = part.r, bw = r * HAT_BRIM, cw = r * 0.4, ch = r * 0.62, th = r * 0.11;
    g.save(); g.translate(part.x, part.y); g.rotate(part.rot); g.scale(k, k);
    g.fillStyle = "rgba(60,70,100,0.18)"; g.beginPath(); g.ellipse(0, th * 1.15, bw * 0.9, th * 1.3, 0, 0, TAU); g.fill(); // 챙 밑 머리에 드리운 그늘
    g.fillStyle = col.hatLo; g.beginPath(); g.ellipse(0, 0, bw, th, 0, 0, TAU); g.fill();
    g.fillStyle = col.hat; g.beginPath(); g.moveTo(-cw, 0); g.lineTo(-cw * 0.94, -ch); g.lineTo(cw * 0.94, -ch); g.lineTo(cw, 0); g.closePath(); g.fill();
    g.save(); g.globalAlpha *= 0.32; g.fillStyle = col.hatLo; g.beginPath(); g.moveTo(cw * 0.34, 0); g.lineTo(cw * 0.3, -ch); g.lineTo(cw * 0.94, -ch); g.lineTo(cw, 0); g.closePath(); g.fill(); g.restore(); // 오른쪽이 살짝 짙다
    g.fillStyle = col.hatHi; g.beginPath(); g.rect(-cw * 0.98, -ch * 0.3, cw * 1.96, ch * 0.2); g.fill();
    g.save(); g.globalAlpha *= 0.8; g.fillStyle = col.hatHi; g.beginPath(); g.ellipse(0, -ch, cw * 0.94, th * 0.8, 0, 0, TAU); g.fill(); g.restore();
    g.restore();
  }
}

/** 소품을 눈사람 위에 그린다(눈덩이·꾸밈 다음). 붙은 자리에 작은 흠(꽂힌 곳)을 먼저 내고 */
export function drawSnowmanProps(g, balls, p, col, m) {
  const parts = propParts(balls, p, m);
  for (const q of parts) {
    if (q.kind !== "twig" || (q.k ?? 1) <= 0.3 || !q.cut) continue;
    // 꽂힌 자리(눈덩이 겉면 위): 둘레가 살짝 패여 어둡다. 겉면 = 눈덩이 중심에서 가지 쪽으로 반지름만큼
    const dx = Math.cos(q.ang), dy = Math.sin(q.ang), ax = q.x - (dx * q.len) / 2, ay = q.y - (dy * q.len) / 2;
    const bd = Math.hypot(ax - q.cut.x, ay - q.cut.y) || 1, sx = q.cut.x + ((ax - q.cut.x) / bd) * q.cut.r, sy = q.cut.y + ((ay - q.cut.y) / bd) * q.cut.r;
    g.fillStyle = "rgba(60,70,100,0.24)"; g.beginPath(); g.ellipse(sx, sy, q.w * 1.1, q.w * 0.75, Math.atan2(sy - q.cut.y, sx - q.cut.x) + Math.PI / 2, 0, TAU); g.fill();
  }
  for (const q of parts) drawProp(g, q, col);
}

/**
 * 나뭇잎 우산(사용자 2026-12-16 — 작은 양산 같았다: 개구리가 쓴 큰 잎처럼): 큰 잎이 머리 위로 둥글게 덮이고, 앞(dir 쪽)으로
 * 길게 늘어져 끝이 처진다(물이 떨어지는 끝). w = 잎 길이. 잎 위는 밝고 테두리로 갈수록 짙고, 앞쪽 테두리 밑으로 잎 뒷면이 살짝 보인다.
 * 줄기는 앞발 (sx, sy)에서 올라와 잎 가운데(LEAF_J)에 닿고, 거기서 그대로 가운데 잎맥이 되어 앞끝·뒤끝으로 뻗는다
 * (토란잎처럼 — 사용자 2026-12-16: 손잡이와 잎줄기가 이어지게). tilt 만큼 앞으로 기운다(고인 물을 쏟을 때)
 */
const LEAF_B = [-0.62, 0.13], LEAF_T = [0.43, 0.22], LEAF_J = [0, -0.04]; // 잎 뒤끝·앞끝·줄기가 닿는 곳((x, y) 기준, 잎 길이 배) — 잎은 뒤로 몸까지 덮고 앞이 더 처진다
const leafTopC = [LEAF_B, [-0.54, -0.2], [0.06, -0.31], LEAF_T], leafRimC = [LEAF_T, [0.26, 0.1], [-0.24, 0.07], LEAF_B];
const midF = [LEAF_J, [0.12, -0.04], [0.28, 0.02], LEAF_T], midB = [LEAF_J, [-0.2, -0.1], [-0.42, -0.04], [-0.56, 0.1]]; // 가운데 잎맥(앞·뒤)
const bez = (c, t) => [0, 1].map((i) => (1 - t) ** 3 * c[0][i] + 3 * (1 - t) ** 2 * t * c[1][i] + 3 * (1 - t) * t * t * c[2][i] + t ** 3 * c[3][i]);
const samp = (c, n) => Array.from({ length: n + 1 }, (_, i) => bez(c, i / n));
const LEAF_TOP = samp(leafTopC, 32), LEAF_RIM = samp(leafRimC, 32).reverse(); // 윗면·아래 테두리 윤곽(뒤 → 앞)
/** 윤곽점(x 오름차순)에서 x = u 인 곳의 y. 잎 밖이면 null */
function yAt(pts, u) {
  if (u < pts[0][0] || u > pts[pts.length - 1][0]) return null;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (u <= b[0]) return a[1] + ((u - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]);
  }
  return null;
}
export function drawUmbrellaLeaf(g, x, y, w, sx, sy, tilt = 0, dir = 1) {
  const col = LEAF_GREEN, P = (p) => [p[0] * w, p[1] * w];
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
  // 갈라진 잎맥(옅게): 가운데 잎맥에서 윗면·테두리로, 앞쪽은 앞끝을 향해 뒤쪽은 뒤끝을 향해 뻗는다
  g.strokeStyle = css(WHITE, 0.22); g.lineWidth = w * 0.006; g.lineCap = "round"; g.beginPath();
  for (const [mid, ts, k] of [[midF, [0.25, 0.5, 0.75], 1], [midB, [0.3, 0.6], -1]]) for (const t of ts) {
    const [mx, my] = bez(mid, t), u = mx + 0.08 * k, up = yAt(LEAF_TOP, u), lo = yAt(LEAF_RIM, u);
    if (up == null || lo == null) continue;
    for (const ey of [up + 0.02, lo - 0.06]) { g.moveTo(mx * w, my * w); g.quadraticCurveTo((mx + 0.02 * k) * w, ((my + ey) / 2) * w, u * w, ey * w); }
  }
  g.stroke();
  // 줄기 → 가운데 잎맥: 앞발에서 올라온 줄기가 잎에 닿아 그대로 잎맥이 된다(같은 색, 점점 가늘게)
  const c = Math.cos(tilt), s = Math.sin(tilt), R = [(sx - x) * dir, sy - y], paw = [R[0] * c + R[1] * s, -R[0] * s + R[1] * c];
  const j = P(LEAF_J), q = [j[0] - w * 0.03, (j[1] + paw[1]) / 2];
  const stem = Array.from({ length: 11 }, (_, i) => { const t = i / 10; return [0, 1].map((k) => (1 - t) ** 2 * paw[k] + 2 * (1 - t) * t * q[k] + t * t * j[k]); });
  const taper = (pts, a, b) => { for (let i = 1; i < pts.length; i++) { g.lineWidth = (a + ((b - a) * i) / (pts.length - 1)) * w; g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke(); } };
  g.strokeStyle = css(mix(col, WHITE, 0.3));
  taper(stem, 0.028, 0.02); taper(samp(midF, 12).map(P), 0.02, 0.004); taper(samp(midB, 10).map(P), 0.014, 0.004);
  g.restore();
}
/** 나뭇잎 우산 윗면 높이: 줄기 끝에서 가로로 dx(dir 쪽 +) 떨어진 곳의 잎 윗면 y(줄기 끝 기준, 위가 −). 잎 밖이면 null */
export function leafTop(w, dx, dir = 1) {
  const y = yAt(LEAF_TOP, (dx * dir) / w);
  return y == null ? null : y * w;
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
