// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NekoAppearance, NekoStage, RideNow } from "../../engine/neko-engine";
import { catMeshes, catPose } from "../../voxel/voxel-cat";
import { place, type Draw, type GpuMesh, type VoxelView } from "../../voxel/voxel-gl";
import type { MeshData } from "../../voxel/voxel-mesh";
import { project } from "../../voxel/voxel-pick";
import { rayAt } from "../../voxel/voxel-place";
import { camOf, roomOf, viewIn } from "../../voxel/voxel-room";
import type { Frame } from "./frame";
import { Rides, type Mount } from "./rides";

const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 }, W = 228, H = 200;
const fly = (key: string, more: Partial<RideNow> = {}): RideNow => ({ key, home: false, open: 1, closing: false, gone: false, lit: false, ...more }), cat = (f: RideNow | null, more = {}) => ({ x: 100, turn: 1, mode: f ? "fall" : "idle", fly: f, magic: null, ...more }) as unknown as NekoStage["cat"];
const strings = (at: [number, number], over = {}) => [{ line: [[0, 0], [0, 20], [0, 40]] as [number, number][], r: 14, wob: 1, pop: false, col: "rgb(246, 184, 200)", at, ...over }];

/** 방 가운데에 뜬 네코 한 마리와 탈것. step 은 1/30초씩 n 장을 그리고 마지막 장의 그림을 돌려준다 */
function setup(calm = false) {
  const live = new Set<GpuMesh>(), view = { upload: (data: MeshData) => { const m = { data } as unknown as GpuMesh; live.add(m); return m; }, free: (m: GpuMesh) => { if (!live.delete(m)) throw new Error("없는 것을 지웠다"); } } as unknown as VoxelView;
  const room = roomOf("sidebar", { W, H, floorY: H - 6, S: 0.6 }), cam = camOf(room, "front", W / H), eye = viewIn(cam, W / H), m = catMeshes(LOOK), root = place(0, 40, 60, Math.PI / 2), rides = new Rides(view); let ms = 0;
  const mount = (body = m.body): Mount => ({ M: catPose({ t: 0, still: true, air: 1 }, m, root), root, body, foot: m.legs[8], coat: [226, 152, 74], gold: [255, 212, 82], shine: [255, 243, 190], tip: null, dir: Math.PI / 2 });
  const step = (c: NekoStage["cat"], n = 1, b = mount()) => { let parts: Draw[] = [], f!: Frame; for (let i = 0; i < n; i++) { ms += 1000 / 30; f = { W, H, ms, dt: 1 / 30, calm, ink: [139, 92, 246], room, cam, view: eye, out: [], sheer: [], moving: false } as unknown as Frame; parts = []; rides.pose(f, c); rides.draw(f, c, b, parts); } return { parts, out: f.out, sheer: f.sheer, moving: f.moving }; };
  return { rides, step, live, mount, body: m.body, look: (p: readonly [number, number, number]) => rides.hit(rayAt(room, eye.m, ...(project(eye.m, W, H, p) as [number, number]))) };
}

describe("몸에 맞춰 타기", () => {
  it("매달리면 다리를 늘어뜨리고, 별에는 앉고 비행기에는 웅크린다. 내리면 다 돌아온다", () => {
    const { rides, step } = setup(); step(cat(fly("chute")), 30); expect(rides.sit + rides.loaf).toBeLessThan(0.01); for (const [, up, k] of rides.legs) { expect(k).toBeGreaterThan(0.95); expect(up).toBeLessThan(-5.5); }
    step(cat(fly("star", { star: { r: 30, seat: 1 } })), 30); expect(rides.sit).toBeGreaterThan(0.95); step(cat(fly("plane", { plane: { len: 100 } })), 30); expect(rides.loaf).toBeGreaterThan(0.95); expect(rides.sit).toBeLessThan(0.05);
    step(cat(null), 60); expect(rides.sit + rides.loaf).toBeLessThan(0.01); expect(rides.legs.every((l) => l[2] === 0)).toBe(true);
  });
  it("지팡이는 카메라 쪽 앞발로 들고, 걸을 때는 내린다", () => {
    const wand = { magic: { aim: 0, hat: true, star: true } }, { rides, step } = setup(); step(cat(null, { ...wand, turn: -1 }), 30); expect(rides.paw).toBe(1); expect(rides.raised).toBeGreaterThan(0.95); step(cat(null, { ...wand, turn: 1 }), 10); expect(rides.paw).toBe(1); // 든 채로는 안 바꿔 쥔다
    step(cat(null, { ...wand, mode: "walk" }), 40); expect(rides.raised).toBeLessThan(0.05);
  });
  it("메는 것은 몸의 틀에 붙어 커졌다가, 접으면 작아져 사라진다", () => {
    const { step } = setup(), size = (d: Draw[]) => Math.hypot(d[1].m[0], d[1].m[1], d[1].m[2]), c = cat(fly("jet", { lit: true })), first = step(c).parts; expect(first).toHaveLength(2); expect(size(first)).toBeLessThan(0.6); expect(size(step(c, 30).parts)).toBeCloseTo(1, 1);
    const off = cat(fly("jet", { closing: true })), mid = step(off, 3).parts; expect(size(mid)).toBeLessThan(0.7); expect(size(mid)).toBeGreaterThan(0.05); expect(step(off, 40).parts).toHaveLength(0);
  });
  it("발밑에 깔고 앉는 것만 꼬리를 안 늘어뜨린다", () => { expect(["chute", "wings", "jet", "balloons", "boots", "magic"].some((k) => Rides.seated(cat(fly(k))))).toBe(false); expect(["star", "bubble", "plane"].every((k) => Rides.seated(cat(fly(k))))).toBe(true); });
});
describe("터지고 떠나는 것", () => {
  it("보이는 풍선을 가리키면 엔진이 아는 그 풍선 자리를 준다. 터진 것과 빈 곳은 아니다", () => {
    const { rides, step, look, mount } = setup(), at: [number, number] = [77, 33]; const { out } = step(cat(fly("balloons", { balloons: strings(at) })), 5), b = out.find((d) => d.cast)!, up: [number, number, number] = [b.m[12], b.m[13] + 6, b.m[14]]; expect(look(up)).toEqual(at); expect(look([-40, 10, 60])).toBeNull();
    step(cat(fly("balloons", { balloons: strings(at, { pop: true }) }))); expect(look(up)).toBeNull(); expect(rides.hit).toBeTypeOf("function"); expect(mount().dir).toBeGreaterThan(0);
  });
  it("터지면 조각이 튀고, 착지하면 남은 풍선이 떠올라 방 위로 사라진다. 끝나면 그리기를 쉰다", () => {
    const { step } = setup(), b = strings([0, 0]), on = cat(fly("balloons", { balloons: b })); step(on, 5); const n = step(on, 40).out.length, popped = step(cat(fly("balloons", { balloons: strings([0, 0], { pop: true }) }))).out.length; expect(popped).toBeGreaterThan(n + 8);
    const next = setup(); next.step(on, 5); const left = next.step(cat(fly("balloons", { balloons: b, gone: true, closing: true }))), y = left.out.find((d) => d.cast)!.m[13]; const later = next.step(cat(null), 20); expect(later.out.find((d) => d.cast)!.m[13]).toBeGreaterThan(y); expect(later.moving).toBe(true); const end = next.step(cat(null), 300); expect(end.out).toHaveLength(0); expect(end.moving).toBe(false);
  });
  it("움직임 줄이기에서는 조각도 연기도 안 뿌린다", () => { const { step } = setup(true), on = cat(fly("jet", { lit: true })); step(on, 60); expect(step(on).out).toHaveLength(2); expect(step(cat(null), 30).out).toHaveLength(0); }); // 불꽃 둘뿐
  it("몸을 새로 지으면(꾸미기·옷) 옛 덩어리를 GPU 에서 다 내린다", () => { const { step, live, mount, body } = setup(), on = cat(fly("chute", { canopy: { at: [0, 60], r: 50, th: 0 } })); step(on, 3); const n = live.size; step(on, 3, mount({ ...body })); expect(live.size).toBe(n); });
});
