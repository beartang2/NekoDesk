/**
 * 복셀 방의 고양이 문(사용자 2026-12-26 — 방 ↔ 거실). 언제 여닫을지는 엔진이 정하고(stage.door — engine/cat-door) 여기서는 뒷벽의 빈 데에 문을 내고,
 * 네코를 그리로 지나가게 하고(actor 의 mover.pass), 지나가는 몸에 문짝이 밀리고 귀가 접히게 한다
 */
import { EarFold, type CatDoor, type FlapSize } from "../../engine/cat-door";
import type { Body } from "../../voxel/voxel-body";
import { DOOR_S, HINGE_Z, ROUND, cutsWall, doorBox, doorSpot, flapMesh, flapSize, frameMesh, openingFor, tunnelMesh, windowBlocks, type Opening } from "../../voxel/voxel-door";
import { mul, place, type Draw, type GpuMesh, type VoxelView } from "../../voxel/voxel-gl";
import type { MeshData } from "../../voxel/voxel-mesh";
import { spread } from "../../voxel/voxel-place";
import { bentEars, foldOf, pushOf, type Piece } from "../../voxel/voxel-squeeze";
import type { Frame } from "./frame";
import type { Thing } from "./furnish";

/** 문 앞에 서는 자리와, 꼬리 끝까지 벽 너머로 사라지는 깊이, 들어올 때 꼬리 끝까지 문짝을 벗어나는 자리(그 앞에서 멈추면 꼬리에 걸린 문이 안 닫힌다) */
const FRONT = 32, DEEP = 60, CLEAR = 52;
type Part = Draw & { top?: boolean };

export class Gate {
  private at: { door: CatDoor; x: number; open: Opening; size: FlapSize; stage: string; up: GpuMesh[] } | null = null; /** 문 앞에 다 와서 지나는 중 */ near = false;
  private ears = new EarFold(); private bent: GpuMesh | null = null;
  constructor(private view: VoxelView) {}
  /** 문이 서 있는 동안 */
  get on() { return !!this.at; }
  /** 새 문이면 지나갈 몸(outline)에 맞춰 크기를, 벽의 빈 데에 자리를 정한다. 방 크기가 바뀌면 자리만 다시. dark = 어두운 벽지 */
  begin(f: Frame, dark: boolean, outline: () => Iterable<readonly [number, number]>, things: readonly Thing[]) {
    const door = f.stage.door, stage = `${f.W}|${f.H}`; let a = this.at; if (a && a.door !== door) { a.up.forEach((m) => this.view.free(m)); this.at = a = null; }
    if (!door || a?.stage === stage) return;
    if (!a) { const open = openingFor(outline()), up = [frameMesh(open, dark), flapMesh(open, f.ink), tunnelMesh(open, dark)].map((m) => this.view.upload(m)); this.at = a = { door, x: 0, open, size: flapSize(open), stage, up }; this.near = false; }
    const { hw, h } = doorBox(a.open); a.stage = stage; a.x = doorSpot(f.room, door.side, hw, [...windowBlocks(f.room, h), ...things.flatMap((t) => {
      const e = spread(t.hw, t.hz, t.yaw), hard = t.wall ? t.y < h : t.z - e.z < FRONT + 10; return t.on ? [] : [{ x0: t.x - e.x, x1: t.x + e.x, hard }]; // 벽에 건 것·문 앞을 막은 것은 피하고, 멀찍이 앞에 선 것은 덜 가리는 데로
    })]);
  }
  /** 벽에서 뺄 벽돌(다 솟은 동안만 뚫려 있다) */
  get cut() { const a = this.at; if (!a || a.door.grow < 1) return null; return { key: `${a.x}|${a.open.half}|${a.open.high}`, hit: (x0: number, x1: number, y0: number, y1: number) => cutsWall(a.open, x0 - a.x, x1 - a.x, y0, y1) }; }
  /** 셰이더에 알리는 구멍: 벽 너머의 몸은 이리로만 보인다 */
  hole(f: Frame) { const a = this.at, { yaw, pitch } = f.cam; return a && a.door.grow >= 1 ? { x: a.x, half: a.open.half * DOOR_S, high: a.open.high * DOOR_S, round: ROUND * DOOR_S, eye: [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)] as const } : undefined; }
  /** 문을 지나는 걸음 한 스텝. 나갈 때는 문 앞까지 가서 벽을 보고 섰다가 열리면 들어간다. far = 걸은 거리(문 너머에 세우는 것은 걸음이 아니다), done = 꼬리까지 다 지났다. 이 문을 아직 안 세웠으면 null */
  walk(dt: number, b: Body, door: CatDoor, pace: number): { far: number; done: boolean } | null {
    const a = this.at; if (a?.door !== door) return null; const { x } = a, inward = door.way > 0; if (inward && !this.near) { this.near = true; b.set(x, -DEEP, 0); }
    const from = { x: b.x, z: b.z }, walked = (done: boolean) => ({ far: Math.hypot(b.x - from.x, b.z - from.z), done });
    if (!this.near) { this.near = b.step(dt, { x, z: FRONT }, pace); return walked(false); }
    b.cross(dt, x, door.way, door.open ? pace : 0); return walked(inward ? b.z >= CLEAR : b.z <= -DEEP);
  }
  /** 몸에 밀린 문짝과 그 밑에서 접힌 귀. head = 제 귀 모양의 머리(접혔으면 그 머리로 바꿔 끼운다) */
  press(f: Frame, parts: Part[], head: MeshData) {
    const a = this.at, i = parts.findIndex((p) => p.mesh.data === head); let need = 0;
    if (a) {
      const way = a.door.way, pieces: Piece[] = parts.filter((p) => !p.top).map((p) => ({ d: p.mesh.data, m: p.m, head: p.mesh.data === head })); a.door.flap.step(f.dt, pushOf(pieces, way, a.size), way, f.calm);
      if (i >= 0) need = foldOf({ d: head, m: parts[i].m, head: true }, a.x, way, a.door.flap.a * way, a.open, a.size); for (const p of parts) p.behind = true;
    }
    if (this.bent) this.view.free(this.bent); this.bent = null; const b = f.calm ? need : this.ears.step(f.dt, need); if (i < 0 || Math.abs(b) < 0.02) return;
    this.bent = this.view.upload(bentEars(head, b)); parts[i] = { ...parts[i], mesh: this.bent };
  }
  draw(f: Frame) {
    const a = this.at; if (!a) return; const [frame, flap, tunnel] = a.up, g = a.door.grow, H = a.size.H; f.moving = true;
    f.out.push({ mesh: frame, m: place(a.x, 0, 0, 0, 0, 0, [1, Math.max(0.01, g), 1]), cast: true }, { mesh: flap, m: mul(place(a.x, H * g, HINGE_Z, 0, -a.door.flap.a), place(0, 0, 0, 0, 0, 0, [1, Math.max(0.01, g), 1])), behind: true, cast: true });
    if (g >= 1) f.out.push({ mesh: tunnel, m: place(a.x, 0, 0), behind: true });
  }
}
