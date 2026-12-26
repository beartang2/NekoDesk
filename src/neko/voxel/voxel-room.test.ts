import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { STRIDE } from "./voxel-mesh";
import { camOf, hangBottom, hangY, roomOf, roomShell, toScreen, toStage, viewIn, wallY, xIn, type RoomPlace, type Shot } from "./voxel-room";

const room = (at: RoomPlace, W: number, H: number) => roomOf(at, { W, H, floorY: H - 6, S: stageS(W, H - 6, at) });
const SIZES: [RoomPlace, number, number][] = [["sidebar", 160, 150], ["sidebar", 228, 200], ["sidebar", 360, 320], ["dock", 640, 120], ["dock", 1180, 170], ["dock", 1900, 240]];
const LOOK = { dark: false, pattern: "panel" as const, sky: { light: 1, glow: 0, kind: "clear" }, accent: [139, 92, 246] as [number, number, number] };

describe("복셀 방(무대 크기를 따라간다)", () => {
  it.each(SIZES)("%s %i×%i: 정면은 벽과 바닥이 화면을 꽉 채우고, 모서리에서는 방 폭이 다 들어온다", (at, W, H) => {
    const r = room(at, W, H), v = roomShell(r, LOOK).v, A = W / H;
    const box = (shot: Shot) => { const m = viewIn(camOf(r, shot, A), A).m, o = [Infinity, -Infinity, Infinity, -Infinity]; for (let i = 0; i < v.length; i += STRIDE) { const x = m[0] * v[i] + m[4] * v[i + 1] + m[8] * v[i + 2] + m[12], y = m[1] * v[i] + m[5] * v[i + 1] + m[9] * v[i + 2] + m[13]; o[0] = Math.min(o[0], x); o[1] = Math.max(o[1], x); o[2] = Math.min(o[2], y); o[3] = Math.max(o[3], y); } return o; };
    const f = box("front"); expect(f[0]).toBeLessThanOrEqual(-0.999); expect(f[1]).toBeGreaterThanOrEqual(0.999); expect(f[2]).toBeLessThanOrEqual(-0.999); expect(f[3]).toBeGreaterThanOrEqual(0.999);
    if (at === "sidebar") { const c = box("corner"); expect(c[0]).toBeGreaterThan(-1.01); expect(c[1]).toBeLessThan(1.01); if (W <= 228) expect(c[1] - c[0]).toBeGreaterThan(1.8); else expect(c[0] + c[1]).toBeCloseTo(0, 1); /* 넓은 창에서는 늘리지 않고 가운데에 둔다 */ expect(c[2]).toBeGreaterThan(-1.01); }
  });
  it("넓히면 방도 넓어지고, 물건은 어느 폭에서도 벽 안에 있다", () => {
    expect(room("sidebar", 340, 200).w).toBeGreaterThan(room("sidebar", 228, 200).w * 1.4);
    for (const [at, W, H] of SIZES) { const r = room(at, W, H); for (const px of [-500, 0, W / 2, W, W + 900]) for (const half of [3, 14, 40]) { const x = xIn(r, px, half); expect(Math.abs(x) + half).toBeLessThanOrEqual(Math.max(r.w / 2, half) + 1e-6); } expect(xIn(r, W / 2)).toBeCloseTo(0); }
  });
  it.each(["front", "corner"] as const)("%s: 화면 자리와 무대 자리를 오가면 제자리다", (shot) => {
    for (const [at, W, H] of SIZES) { const r = room(at, W, H), m = viewIn(camOf(r, shot, W / H), W / H).m; for (const z of [0, r.shelf, r.lane]) for (const [x, y] of [[20, 30], [W / 2, H - 6], [W - 9, 80]]) { const [a, b] = toScreen(r, m, x, y, z), [p, q] = toStage(r, m, a, b, z); expect(p).toBeCloseTo(x, 1); expect(q).toBeCloseTo(y, 1); } }
  });
  it("벽에 건 것은 2D 벽의 위아래 비율 그대로 복셀 벽 안에 들어온다", () => { for (const [at, W, H] of SIZES) { const r = room(at, W, H); expect(wallY(r, r.stage.floorY)).toBe(0); expect(wallY(r, 0)).toBeLessThanOrEqual(r.h); expect(wallY(r, 10)).toBeGreaterThan(wallY(r, 60)); } });
});
it("벽에 건 것은 2D 에서 창문 밑이면 복셀에서도 창문을 안 덮고, 놓은 높이가 되돌아 읽어도 같다", () => {
  for (const [at, W, H] of SIZES) {
    const r = room(at, W, H), h = 30 * r.stage.S, tall = h * r.k, seam = r.stage.floorY - 18 * r.stage.S;
    for (const top of [0.35, 0.5, 0.62]) { const bottom = seam * top + h, win = seam * top; if (bottom > seam) continue; const y = hangY(r, bottom, h, tall); expect(y + tall).toBeLessThanOrEqual(Math.max(tall, wallY(r, win)) + 1e-6); if (y > 0) expect(hangBottom(r, y, h, tall)).toBeCloseTo(seam - bottom, 4); }
  }
});
