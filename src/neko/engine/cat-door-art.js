/**
 * 2D 방의 고양이 문(사용자 2026-12-26 — 시안에서 고른 모양): 방 옆 끝에 비스듬히 선 작은 벽. 안쪽 끝은 멀고 무대 끝 쪽은 가까워, 네코는 먼 반쪽 앞을 지나
 * 가까운 반쪽 뒤로 들어간다. 문은 네코보다 먼저 통째로 그리고(drawDoor), 문에 가려질 몸은 네코를 그릴 때 오려 낸다(doorClip).
 * 길이는 고양이 단위(S = 무대 px), u = 벽을 따라 먼 쪽 0 ~ 가까운 쪽 1, y = 바닥에서의 높이
 */
const lerp = (a, b, t) => a + (b - a) * t;
const /** 네코가 지나는 줄 */ MID = 0.53, U0 = 0.2, U1 = 0.86, /** 윗모서리 둥글기 */ ARCH = 22, FRAME = 14;
/** 구멍의 높이: 맨머리 네코가 고개를 숙이고 귀를 접고 지나는 만큼 */
export const DOOR_HIGH = 120;

/** 벽 끝에서 문짝이 매달린 데까지(S) */
const HINGE = lerp(47, 3, MID);
/** 그쪽 끝에 선 문. at 을 주면 벽이 아니라 그 자리에 홀로 선다(마당). x = 문짝이 매달린 가로 자리(무대 px), out = 문 너머 쪽(1 오른쪽·-1 왼쪽), size = 문짝(cat-door 의 셈, 고양이 단위) */
export function doorAt(side, { W, S, floorY, at }, high = DOOR_HIGH, grow = 1) {
  const out = side === "right" ? 1 : -1, edge = at != null ? at + out * HINGE * S : out > 0 ? W : 0;
  const P = (u, y) => [edge - out * lerp(47, 3, u) * S, lerp(floorY - 9 * S, floorY + 4 * S, u) - y * lerp(0.95, 1.03, u) * S * Math.max(0.001, grow)];
  const [x, top] = P(MID, high), H = (floorY - top) / S;
  return { P, S, out, x, top, high, grow, floorY, size: { H, L: H - 3, t: 1 } };
}
/** 둥근 문 모양(u0~u1, 높이 h) */
function arch({ P }, u0, u1, h) {
  const m = (u0 + u1) / 2, q = (u1 - u0) / 2, pts = [P(u0, 0)];
  for (let i = 0; i <= 14; i++) { const t = Math.PI * (1 - i / 14); pts.push(P(m + Math.cos(t) * q, h - ARCH + Math.sin(t) * ARCH)); }
  pts.push(P(u1, 0)); return pts;
}
const trace = (g, pts) => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
/** 문 앞은 다, 문 너머는 구멍 안만 보인다. 앞쪽 네모도 문처럼 좌우를 뒤집어 돈다 — 도는 쪽이 다르면 겹친 데가 비어 버린다 */
function through(g, d) {
  const x = d.x - d.out * 4000 * d.S, y = 4000 * d.S;
  g.beginPath(); trace(g, [[x, d.floorY - y], [d.x, d.floorY - y], [d.x, d.floorY + y], [x, d.floorY + y]]); trace(g, arch(d, U0, U1, d.high)); g.clip();
}
/** 경첩에서 늘어져 a 만큼 밀린 문짝 위의 점(양수 = 오른쪽으로) */
const hung = (d, a) => { const s = Math.sin(a), c = Math.cos(a); return ([x, y]) => [x + s * (y - d.top), d.top + c * (y - d.top)]; };
/** 문짝의 모양. half 면 네코 앞에 오는 가까운 반쪽만 */
const leaf = (d, a, half) => { const all = arch(d, U0 + 0.01, U1 - 0.01, d.high - 2); return (half ? [d.P(MID, 0), ...all.slice(8)] : all).map(hung(d, a)); };

/**
 * 문을 지나는 몸이 보이는 데. 문은 네코 뒤에 통째로 그려 두고(두 겹으로 나누면 이음매에 금이 비친다) 문에 가려질 몸을 여기서 오려 낸다:
 * 문 너머는 구멍 안만, 문짝의 가까운 반쪽은 네코 앞에 있고, 털과 수염은 미는 문짝(a, 미는 쪽 dir) 밖으로 못 나간다
 */
export function doorClip(g, d, a, dir) {
  const { S } = d, r = 4000 * S, s = Math.sin(a), c = Math.cos(a), L = d.size.L * S, at = (l, n) => [d.x + s * l + dir * c * n, d.top + c * l - dir * s * n];
  through(g, d);
  for (const hide of [leaf(d, a, true), [at(0, 0), at(L, 0), at(L, 40 * S), at(0, 40 * S)]]) { g.beginPath(); g.rect(d.x - r, d.floorY - r, 2 * r, 2 * r); trace(g, hide); g.clip("evenodd"); }
}
/** 문을 그린다. o = { a: 문짝의 각, dark: 어두운 방, ptc: 포인트 색 계열 } */
export function drawDoor(g, d, { a, dark, ptc }) {
  const { S } = d, outer = arch(d, 0, 1, d.high + FRAME), hole = arch(d, U0, U1, d.high);
  g.save();
  g.beginPath(); trace(g, hole); g.fillStyle = dark ? "rgba(40,34,46,.72)" : "rgba(92,72,70,.55)"; g.fill();
  g.beginPath(); trace(g, outer.map(([x, y]) => [x + d.out * 4 * S, y + 0.6 * S])); trace(g, hole); g.fillStyle = dark ? "#9d9186" : "#d9ccba"; g.fill("evenodd"); // 벽의 두께
  const c = g.createLinearGradient(0, d.P(0.5, d.high + FRAME)[1], 0, d.floorY); c.addColorStop(0, dark ? "#e2dcd6" : "#fffdf9"); c.addColorStop(1, dark ? "#c9bfb4" : "#efe5d8");
  g.beginPath(); trace(g, outer); trace(g, hole); g.fillStyle = c; g.fill("evenodd");
  g.beginPath(); trace(g, hole); g.lineWidth = 0.8; g.strokeStyle = "rgba(120,96,70,.35)"; g.stroke();
  // 문짝: 문 너머로 밀리면 구멍으로만 보인다
  through(g, d);
  const paint = g.createLinearGradient(0, d.top, 0, d.top + d.high * S); paint.addColorStop(0, ptc(0.42)); paint.addColorStop(1, ptc(0.12));
  g.beginPath(); trace(g, leaf(d, a)); g.fillStyle = paint; g.fill(); g.lineWidth = 1.4 * S; g.strokeStyle = ptc(-0.08); g.stroke();
  g.fillStyle = ptc(0.78); const hang = hung(d, a);
  for (const [u, y, r] of [[0.53, 50, 8], [0.36, 63, 3.6], [0.47, 69, 3.8], [0.6, 69, 3.8], [0.71, 63, 3.6]]) { const [x, yy] = hang(d.P(u, y)); g.beginPath(); g.ellipse(x, yy, r * 0.55 * S, r * S * Math.max(0.12, Math.cos(a)), 0, 0, 7); g.fill(); }
  g.restore();
}
/** 문과 문짝이 닿는 둘레(도트로 줄일 때) */
export const doorReach = (d) => (add) => add(d.x, d.floorY - (d.high / 2) * d.S, (d.high + 8) * d.S);
