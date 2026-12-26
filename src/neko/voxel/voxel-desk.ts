/**
 * 제자리에서 하는 활동의 소품을 입체로(사용자 2026-12-26 — "활동들도 복셀에서는 3차원으로"): 밥그릇·노트북·신문·달력·이젤·담요·상자. 2D 옆모습을 부풀리던 것을 버리고
 * 엔진이 적어 준 상태(NekoController.solidProps)로 짓는다. 바닥 가운데가 0, +z 가 네코에게서 멀어지는 쪽이다. 세워 두는 판(달력·신문·이젤)은 +z 가 앞면이다.
 * 색은 포인트 색에서(종이·나무·사료는 제 색). 놓는 자리와 움직임은 room/scene/props
 */
import { CAT_H } from "./voxel-cat";
import { Grid, type Cell } from "./voxel-grid";
import { meshOf, type MeshData } from "./voxel-mesh";
import { tint, type RGB } from "./voxel-ride";

type V3 = [number, number, number];
/** 2D 의 1·S 가 세계의 얼마 */
export const U = CAT_H / 100;
/** 노트북·신문·캔버스는 2D 에서도 이만큼 크게 그린다 */
const P = 1.3 * U;
const cell = (c: RGB, e = false): Cell => ({ c, a: 1, e });
export const WOOD: RGB = [195, 144, 95], PAPER: RGB = [251, 250, 246], INKY: RGB = [90, 85, 96], PALE: RGB = [201, 196, 207];

// ── 밥그릇 ──
export const BOWL = { r: 21 * U, h: 12.5 * U };
/** 속이 빈 둥근 그릇: 밑이 좁고 테두리가 밝다 */
export function bowlMesh(ink: RGB): MeshData {
  const s = 0.8, { r, h } = BOWL;
  return meshOf(new Grid(s).fill([-r, r, 0, h, -r, r], (x, y, z) => { const R = r * (0.66 + 0.34 * Math.sqrt(y / h)), q = Math.hypot(x, z); return q > R || (y > s * 1.5 && q < R - 1.4) ? null : cell(y > h - s ? tint(ink, 0.62) : y < s ? tint(ink, 0.1) : tint(ink, 0.35)); }), true);
}
/** 사료가 쌓인 자리: 밑에 넷, 위에 셋. 먹으면 위에서부터 준다 */
export const KIBBLES: V3[] = [[-2.3, 2.5, -0.9], [0.9, 2.5, -2.4], [2.3, 2.5, 0.9], [-0.9, 2.5, 2.4], [-1.2, 4.1, 0.5], [1.3, 4.1, 0.7], [0, 4.2, -1.2]];
export const kibbleMesh = (): MeshData => meshOf(new Grid(0.6).fill([-1.8, 1.8, -1.2, 1.2, -1.8, 1.8], (x, y, z) => (Math.hypot(x / 1.8, y / 1.2, z / 1.8) <= 1 ? cell(y > 0.5 ? [212, 150, 92] : [194, 131, 74]) : null)));

// ── 노트북 ──
export const LAPTOP = { w: 33 * P, d: 24 * P, base: 1.1, lid: 23 * P, hinge: 8 * P };
/** 밑판: 바닥에 납작하게 네코 쪽으로 누웠고 자판이 줄지어 있다 */
export function laptopBase(ink: RGB): MeshData {
  const { w, d, base, hinge } = LAPTOP, s = 0.55, body = tint(ink, 0.55), key = tint(ink, 0.86), g = new Grid(s);
  return meshOf(g.fill([-w / 2, w / 2, 0, base, hinge - d, hinge], (x, y, z, i, _j, k) => cell(y > base - s && Math.abs(x) < w / 2 - 0.9 && z > hinge - d + 2 && z < hinge - 1.2 && ((i % 3) + 3) % 3 !== 2 && ((k % 3) + 3) % 3 !== 2 ? key : body)), true);
}
/** 뚜껑: 아래 모서리(경첩)가 0. 네코를 보는 쪽(-z)이 화면이고 등에는 작은 발바닥이 있다 */
export function laptopLid(ink: RGB): MeshData {
  const { w, lid } = LAPTOP, s = 0.55, rim = tint(ink, -0.5), mark = tint(ink, 0.2);
  return meshOf(new Grid(s).fill([-w / 2, w / 2, 0, lid, 0, 2 * s], (x, y, z) => {
    if (z < s) return cell(Math.abs(x) < w / 2 - 0.8 && y > 1.2 && y < lid - 0.7 ? [31, 38, 51] : rim);
    const toe = [[-1.7, 1], [-0.6, 1.9], [0.6, 1.9], [1.7, 1]].some(([a, b]) => Math.hypot(x - a, y - lid / 2 - b) < 0.55); return cell(toe || Math.hypot(x / 1.4, (y - lid / 2 + 0.6) / 1.1) < 1 ? mark : rim);
  }), true);
}
/** 화면의 글줄 하나: 뚜껑 틀에서 왼쪽 끝(네코가 볼 때)·높이·길이 */
export function codeLine(i: number, ln: { w: number; ind: number }): { x: number; y: number; len: number } { const { w, lid } = LAPTOP, room = w - 12 * P; return { x: w / 2 - (4 + ln.ind * 3) * P, y: lid - (4.9 + i * 2.8) * P, len: ln.w * room }; }
export const CODE: RGB[] = [[127, 209, 168], [247, 199, 107], [138, 180, 255], [244, 154, 193]];

// ── 신문 ──
export const NEWS = { w: 21 * P, h: 30 * P, y: 4 * P };
/** 한 면(가운데 접힌 데가 x = 0, 옆으로 뻗는다). 앞뒤로 다 찍혀 있어 넘겨도 된다 */
export function newsPage(n: number): MeshData {
  const { w, h } = NEWS, s = 0.55, photo: RGB = ([[159, 208, 240], [245, 196, 160], [191, 227, 176]] as RGB[])[n % 3];
  return meshOf(new Grid(s).fill([0, w, 0, h, 0, s], (x, y) => {
    const u = x / w, t = (h - y) / P; if (u < 0.08 || u > 0.93) return cell(u < 0.08 ? [226, 221, 209] : [247, 244, 236]);
    if (t > 3 && t < 6) return cell(INKY); if (n % 2 === 0 && t > 9 && t < 18 && u < 0.52) return cell(photo); return cell(t > 8.6 && t < 27.5 && Math.floor((h - y) / s) % 3 === 0 ? PALE : [247, 244, 236]);
  }), true);
}
/** 받침대: 가는 기둥과 둥근 발 */
export const standMesh = (high: number): MeshData => meshOf(new Grid(0.7).fill([-3.6, 3.6, 0, high, -2.8, 2.8], (x, y, z) => (y < 1 ? Math.hypot(x / 3.6, z / 2.8) < 1 : Math.hypot(x, z) < 0.8) ? cell(WOOD) : null), true);

// ── 달력 ──
/** 칸 하나 0.42, 25×25: 머리 다섯 줄, 다섯 요일 × 네 주(각 5칸) */
const DAY = 0.42;
export const CALENDAR = { w: 25 * DAY, h: 25 * DAY, y: 2 * U, deep: 2 * DAY };
export function calendarMesh(ink: RGB): MeshData {
  const g = new Grid(DAY), head = tint(ink, 0.25), ring = tint(ink, -0.45), rule: RGB = [230, 225, 234], y0 = Math.round(CALENDAR.y / DAY);
  for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) {
    if ((i === 0 || i === 24) && (j === 0 || j === 24)) continue; const c = j > 19 ? (j === 22 && (i === 5 || i === 19) ? ring : head) : i % 5 === 4 && i < 24 ? rule : j % 5 === 0 && j ? rule : i % 5 === 1 && j % 5 === 3 ? [217, 211, 223] as RGB : PAPER;
    for (let k = -2; k < 0; k++) g.set(i - 12, j + y0, k, cell(k === -1 ? c : j > 19 ? head : [238, 234, 226]));
  }
  return meshOf(g, true);
}
/** 달력 칸의 가운데(앞면 위). side = 네코가 선 쪽: 0 번 줄이 네코 쪽이다 */
export const dayAt = (col: number, row: number, side: number): V3 => [(col - 2) * 5 * DAY * side + 0.5 * DAY, CALENDAR.y + (17.5 - row * 5) * DAY, 0];
export const pawMark = (): MeshData => { const g = new Grid(0.3); ["#.#.#", "#.#.#", ".....", ".###.", "#####", ".###."].forEach((r, j) => [...r].forEach((v, i) => { if (v === "#") g.set(i - 2, 2 - j, 0, cell([242, 150, 172])); })); return meshOf(g, true); };

// ── 이젤 ──
/** 캔버스 판(테두리는 옅은 포인트 색). 가운데가 0, 앞면이 z = 0 이고 그 앞에 그림을 붙인다 */
export function canvasMesh(w: number, h: number, ink: RGB): MeshData {
  const s = 0.6, rim = tint(ink, 0.72), W = w / 2 + 0.6, H = h / 2 + 0.6;
  return meshOf(new Grid(s).fill([-W, W, -H, H, -2 * s, 0], (x, y, z) => cell(z < -s || Math.abs(x) > W - 1 || Math.abs(y) > H - 1 ? rim : [255, 253, 247])), true);
}

// ── 담요 ──
/** 앞발 둘이 누르는 자리(제 틀): 왼발·오른발 */
export const KNEAD: V3[] = [[-2.9, 0, 1.8], [2.9, 0, -0.6]];
/** 누빈 담요. 눌린 데(dents)는 한 겹 꺼진다 */
export function blanketMesh(ink: RGB, dents: readonly boolean[]): MeshData {
  const s = 0.74, main = tint(ink, 0.7), line = tint(ink, 0.86), hem = tint(ink, 0.45);
  return meshOf(new Grid(s).fill([-8.2, 8.2, 0, 3 * s, -8.5, 9], (x, y, z, i, j, k) => {
    const a = Math.abs(x) / 8.2, b = Math.abs(z - 0.25) / 8.75, e = (a ** 6 + b ** 6) ** (1 / 6); if (e > 1 || (e > 0.9 && j === 2)) return null;
    if (j === 2 && dents.some((d, q) => d && Math.hypot(x - KNEAD[q][0], z - KNEAD[q][2]) < 2.5)) return null; return cell(e > 0.9 ? hem : ((i % 5) + 5) % 5 === 0 || ((k % 5) + 5) % 5 === 0 ? line : main);
  }));
}

// ── 상자 ──
/** 위가 열린 종이 상자: w = 옆 폭(x), d = 앞뒤(z), h = 높이 */
export function cartonMesh(w: number, h: number, d: number, ink: RGB): MeshData {
  const s = 0.95, out = tint(ink, 0.42), low = tint(ink, 0.3), inn = tint(ink, -0.05), rim = tint(ink, 0.66), tape = tint(ink, 0.75);
  return meshOf(new Grid(s).fill([-w / 2, w / 2, 0, h, -d / 2, d / 2], (x, y, z) => {
    const a = w / 2 - Math.abs(x), b = d / 2 - Math.abs(z), e = Math.min(a, b); if (e > s * 1.05 && y > s) return null; if (e > s * 1.05) return cell(inn);
    return cell(y > h - s ? rim : y < h * 0.42 && Math.abs(a < b ? z : x) < 1.5 ? tape : y < s ? low : out);
  }));
}
/** 날개 하나: 접히는 모서리가 0, 위로 L 만큼. 폭은 테두리보다 조금 좁다 */
export const FLAP = 14 * U;
export const flapPlate = (w: number, ink: RGB): MeshData => meshOf(new Grid(0.8).fill([-w / 2 + 0.5, w / 2 - 0.5, 0, FLAP, -0.4, 0.4], (_x, y) => cell(y > FLAP - 1 ? tint(ink, 0.62) : tint(ink, 0.5))), true);
