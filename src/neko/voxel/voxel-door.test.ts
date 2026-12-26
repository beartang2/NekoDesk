import { describe, expect, it } from "vitest";
import { EarFold, Flap } from "../engine/cat-door";
import type { NekoAppearance } from "../engine/neko-engine";
import { CAT_H, catMeshes, catPose, tailMatrices, tailRest, type CatPose } from "./voxel-cat";
import { FRAME_OUT, HINGE_Z, WALL_IN, doorBox, doorSpot, flapSize, openingFor, topAt, windowBlocks } from "./voxel-door";
import { crownOf, phonesOf } from "./voxel-gear";
import { mul, place } from "./voxel-gl";
import { STRIDE } from "./voxel-mesh";
import { roomOf } from "./voxel-room";
import { Chain } from "./voxel-physics";
import { bentEars, foldOf, outline, pushOf, type Piece } from "./voxel-squeeze";

const LOOK = { coat: "cheese", patterns: ["tabby"], eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal" } as unknown as NekoAppearance;
const LOOKS: [string, Partial<NekoAppearance>][] = [["보통", {}], ["접힌 귀", { ear: "fold" }], ["둥근 귀", { ear: "round" }], ["긴 다리", { legs: "long" }], ["짧은 다리·짧은 꼬리", { legs: "short", tail: "bob" }], ["통통·긴 털·복슬 꼬리", { build: "chubby", fur: "long", tail: "fluffy" }], ["날씬·긴 다리·복슬 꼬리", { build: "slim", legs: "long", tail: "fluffy" }]];
/** 문을 끝까지 지나며 장마다 문짝·틀을 넘은 꼭짓점의 깊이와, 귀가 가장 많이 접힌 정도를 잰다 */
function passage(look: NekoAppearance, way: 1 | -1, phones = false) {
  const n = catMeshes(look), flap = new Flap(), fold = new EarFold(), dt = 1 / 30, dir = way > 0 ? 0 : Math.PI, on = phones ? phonesOf([90, 120, 200], crownOf(n.head)) : null; let gait = 0, chain: Chain | null = null, over = 0, most = 0, wide = 0;
  const bodyAt = (z: number, t: number): { pieces: Piece[]; head: Piece } => {
    const pose: CatPose = { t, walk: 1, gait, pitch: -0.12 }, M = catPose(pose, n, place(0, 0, z, dir)), rest = tailRest(pose, M.hip, n.tail.length, { up: 0, down: 1, shake: 0, wag: 0 });
    if (!chain) chain = new Chain(rest, [0, ...n.tailR.map((w) => w * 0.9)]); else chain.step(dt, rest); const T = tailMatrices(chain.p, M.hip), head = { d: n.head, m: M.head, head: true };
    return { head, pieces: [head, { d: n.body, m: M.body }, ...n.tail.map((d, i) => ({ d, m: T[i] })), ...n.legs.map((d, i) => ({ d, m: M.legs[i] })), ...(on ? [{ d: on, m: mul(M.head, place(0, 0, 0)) }] : [])] };
  };
  const o = openingFor(outline(bodyAt(way > 0 ? -60 : 34, 0).pieces, 0)), f = flapSize(o);
  for (let i = 0; i < 100; i++) {
    const z = way > 0 ? -60 + i : 34 - i; gait += 0.5; const { pieces, head } = bodyAt(z, i * dt); flap.step(dt, pushOf(pieces, way, f), way); const b = fold.step(dt, foldOf(head, 0, way, flap.a * way, o, f)); most = Math.max(most, b);
    for (const p of pieces) {
      const { v } = p.head ? bentEars(p.d, b) : p.d, m = p.m;
      for (let q = 0; q < v.length; q += STRIDE) {
        const x = m[0] * v[q] + m[4] * v[q + 1] + m[8] * v[q + 2] + m[12], y = m[1] * v[q] + m[5] * v[q + 1] + m[9] * v[q + 2] + m[13], w = m[2] * v[q] + m[6] * v[q + 1] + m[10] * v[q + 2] + m[14];
        if (w > -WALL_IN && w < FRAME_OUT) { over = Math.max(over, y - topAt(o, x)); wide = Math.max(wide, Math.abs(x)); }
        const d = (w - HINGE_Z) * way, r = Math.hypot(d, f.H - y); if (d > 0 && r < f.L) over = Math.max(over, r * Math.sin(Math.atan2(d, f.H - y) + Math.asin(Math.min(1, f.t / r)) - flap.a * way)); // 문짝 면보다 넘어간 깊이
      }
    }
  }
  return { over, most, o, wide, swing: flap.a };
}
describe("고양이 문: 몸이 틀과 문짝을 안 뚫고, 귀만 접힌다", () => {
  for (const [name, a] of LOOKS) for (const way of [-1, 1] as const) it(`${name} — ${way < 0 ? "나갈 때" : "들어올 때"}`, () => { const r = passage({ ...LOOK, ...a } as NekoAppearance, way); expect(r.over).toBeLessThan(0.35); expect(r.o.high * 2.2).toBeLessThan(CAT_H * 1.45); });
  it("뾰족한 귀는 지나는 동안 눈에 띄게 접히고, 헤드폰을 쓰면 문이 그만큼 높아진다", () => { const bare = passage(LOOK, -1), worn = passage(LOOK, -1, true); expect(bare.most).toBeGreaterThan(0.4); expect(worn.over).toBeLessThan(0.35); expect(worn.o.high).toBeGreaterThanOrEqual(bare.o.high); });
});

describe("문을 낼 자리", () => {
  const box = doorBox(openingFor([[10, 32], [-10, 32]]));
  it.each([["sidebar", 228, 200], ["dock", 800, 170], ["dock", 1400, 170]] as const)("%s %i×%i: 벽 안에서 창문을 비켜, 그쪽 끝 가까이에", (at, W, H) => {
    const r = roomOf(at, { W, H, S: 0.35, floorY: H - 6 } as never), wins = windowBlocks(r, box.h);
    for (const side of ["left", "right"] as const) { const x = doorSpot(r, side, box.hw, wins); expect(Math.abs(x) + box.hw).toBeLessThan(r.w / 2); expect(wins.every((b) => x + box.hw <= b.x0 || x - box.hw >= b.x1)).toBe(true); expect(side === "left" ? x < 0 : x > 0).toBe(true); }
  });
  it("그쪽 끝을 막은 가구는 비키고, 멀찍이 앞에 선 것은 덜 가리는 데로 비킨다", () => {
    const r = roomOf("dock", { W: 800, H: 170, S: 0.35, floorY: 163 } as never), end = r.w / 2;
    for (const hard of [true, false]) { const x = doorSpot(r, "right", box.hw, [{ x0: end - 60, x1: end, hard }]); expect(x + box.hw).toBeLessThanOrEqual(end - 60); expect(x + box.hw).toBeGreaterThan(end - 60 - 12); }
  });
});
