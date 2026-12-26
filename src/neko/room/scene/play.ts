/**
 * 놀잇감의 앞뒤(사용자 2026-12-26 — "활동들도 복셀에서는 3차원으로 즐길 수 있게"). 가로와 높이는 엔진이 정하고 여기서는 방 안쪽 ↔ 앞쪽만 셈한다: 친 방향으로 비스듬히 구르는 공,
 * 방을 가로질러 도망 다니는 쥐, 앞뒤로 팔랑거리는 나비, 벽마다 돌아서 방을 훑는 청소기. 자리는 다 세계 단위
 */
import { standable, wrap, type Floor, type Spot } from "../../voxel/voxel-body";
import { ident, mul, place, type Mat4 } from "../../voxel/voxel-gl";

/** 구를 수 있는 앞뒤의 끝 */
export interface Lane { back: number; front: number }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const laneOf = (f: Floor, r: number): Lane => ({ back: f.back + r, front: f.front + 2 - r });

/** 구르는 공. 고양이가 친 순간의 방향을 재서 그 빗금으로 구르고, 앞뒤 끝과 가구에 부딪히면 튕긴다 */
export class Roller {
  /** 가로로 1 갈 때 앞뒤로 */ slope = 0; turn: Mat4 = ident(); /** 몇 번 채였나 */ kicks = 0; private vx = 0; private x = NaN;
  constructor(public z: number, readonly r: number) {}
  step(dt: number, x: number, vx: number, from: Spot, floor: Floor) {
    const was = this.vx, lane = laneOf(floor, this.r); this.vx = vx;
    if (Math.abs(vx) > Math.abs(was) + 12) { const dx = x - from.x; this.slope = clamp((this.z - from.z) / (Math.abs(dx) < 4 ? 4 * (Math.sign(dx) || 1) : dx), -0.9, 0.9); this.kicks++; }
    else if (was * vx < 0) this.slope = -this.slope; // 옆 벽에 튕겼다: 앞뒤로 가던 쪽은 그대로
    let dz = vx * this.slope * dt; const to = this.z + dz; if (to < lane.back || to > lane.front) { this.slope *= -0.8; dz = clamp(to, lane.back, lane.front) - this.z; }
    const free = standable({ x, z: this.z + dz }, floor); if (Math.abs(free.z - this.z - dz) > 0.5) dz += clamp(free.z - this.z - dz, -40 * dt, 40 * dt); this.z += dz;
    const dx = Number.isNaN(this.x) || Math.abs(x - this.x) > 12 ? 0 : x - this.x, far = Math.hypot(dx, dz); this.x = x; if (far > 1e-4) { const way = Math.atan2(dx, dz); this.turn = mul(mul(place(0, 0, 0, way, far / this.r), place(0, 0, 0, -way)), this.turn); }
  }
  /** 다음에 칠 때 설 앞뒤 자리: 공이 방 가운데 쪽으로 비스듬히 가게 조금 비켜선다 */
  stand(floor: Floor): number { const mid = (floor.back + floor.front) / 2; return this.z + clamp((this.z - mid) * 0.35 + (this.kicks % 2 ? 5 : -5), -9, 9); }
}
/** 태엽 쥐: 고양이에게서 멀어지는 쪽으로 꺾어 가며 달린다 */
export class Scurry {
  yaw = 0; private slope = 0; private want = 0; private left = 0;
  constructor(public z: number) {}
  step(dt: number, x: number, vx: number, cat: Spot, floor: Floor) {
    const lane = laneOf(floor, 3); if ((this.left -= dt) <= 0) { this.left = 0.7 + Math.random() * 0.7; this.want = (this.z >= cat.z ? 1 : -1) * (0.35 + Math.random() * 0.6); }
    if ((this.z <= lane.back + 2 && this.want < 0) || (this.z >= lane.front - 2 && this.want > 0)) this.want = -this.want; this.slope += (this.want - this.slope) * Math.min(1, dt * 5);
    this.z = clamp(this.z + Math.abs(vx) * this.slope * dt, lane.back, lane.front); const free = standable({ x, z: this.z }, floor); this.z += clamp(free.z - this.z, -60 * dt, 60 * dt);
    if (Math.abs(vx) > 2) this.yaw += wrap(Math.atan2(Math.sign(vx), this.slope) - this.yaw) * Math.min(1, dt * 9);
  }
}
/** 나비: 엔진이 새 목적지를 고를 때마다 앞뒤 목적지도 고른다. 고양이 앞으로 놀리러 올 때는 앞뒤도 고양이 앞으로 */
export class Flutter {
  yaw = 0; private vz = 0; private want: number; private goal = NaN;
  constructor(public z: number) { this.want = z; }
  step(dt: number, now: { goal: number; near: boolean; vx: number; hurry: boolean }, cat: Spot, floor: Floor) {
    if (now.goal !== this.goal) { this.goal = now.goal; const lo = floor.back - 2, hi = floor.front; this.want = clamp(now.near ? cat.z + (Math.random() * 2 - 0.8) * 12 : lo + Math.random() * (hi - lo), lo, hi); }
    const top = now.hurry ? 70 : 26, v = clamp((this.want - this.z) * 1.4, -top, top); this.vz += (v - this.vz) * Math.min(1, dt * 2.6); this.z += this.vz * dt;
    if (Math.hypot(now.vx, this.vz) > 1) this.yaw += wrap(Math.atan2(now.vx, this.vz) - this.yaw) * Math.min(1, dt * 6);
  }
}
/** 로봇청소기: 벽에 닿을 때마다 다음 줄을 골라 비스듬히 가로지른다. 돌아서는 동안 제자리에서 몸을 돌리고, 가구가 덜 걸리는 줄을 고른다 */
export class Sweep {
  yaw: number; private slope = 0; private dir: number; private rest = 0;
  constructor(public z: number, dir: number, readonly r: number) { this.dir = dir; this.yaw = (dir * Math.PI) / 2; this.rest = NaN; }
  step(dt: number, x: number, v: { vx: number; dir: number; spin: number }, floor: Floor) {
    const lane = { back: floor.back + this.r - 6, front: Math.max(floor.back + this.r - 6, floor.front - this.r + 8) };
    if (Number.isNaN(this.rest) || v.dir !== this.dir) { this.dir = v.dir; this.rest = 0; this.slope = this.pick(x, v.dir, floor, lane); }
    const to = this.z + Math.abs(v.vx) * this.slope * dt; if (to < lane.back || to > lane.front) this.slope = 0; this.z = clamp(to, Math.min(this.z, lane.back), Math.max(this.z, lane.front));
    this.yaw += wrap(Math.atan2(v.dir, this.slope) - this.yaw) * Math.min(1, dt * 4.5);
  }
  /** 제자리 빙글(엔진의 spin 이 1.4 에서 0 으로 준다): 한 바퀴를 부드럽게 */
  static whirl(spin: number): number { if (!(spin > 0)) return 0; const u = clamp(1 - spin / 1.4, 0, 1); return Math.PI * 2 * u * u * (3 - 2 * u); }
  private pick(x: number, dir: number, floor: Floor, lane: Lane): number {
    const end = dir * floor.half, run = Math.max(20, Math.abs(end - x)); let best = 0, least = Infinity;
    for (let q = 0; q < 7; q++) {
      const z = lane.back + (Math.random() * 0.5 + q) * ((lane.front - lane.back) / 7), slope = clamp((z - this.z) / run, -0.8, 0.8); let cost = 6 * Math.max(0, 0.25 - Math.abs(slope)) + Math.random();
      for (let t = 0.1; t <= 1; t += 0.15) for (const s of floor.solids) { const dx = Math.abs(x + dir * run * t - s.x) - s.hw - this.r, dz = Math.abs(this.z + slope * run * t - s.z) - s.hz - this.r; if (dx < 0 && dz < 0) cost += 3; }
      if (cost < least) { least = cost; best = slope; }
    }
    return best;
  }
}
/** 떠오르는 것이 태어난 자리에서 앞뒤로 퍼지는 빠르기와 자리: 튀는 것은 튄 만큼, 음표·하트는 천천히 */
export class Drift {
  private side: number; constructor(speed: number, private spread: number, private quick: boolean, dice = Math.random() * 2 - 1) { this.side = dice * speed; this.spread *= dice; }
  at(t: number): number { return this.spread + this.side * (this.quick ? (1 - Math.exp(-6 * t)) / 6 : t); }
}
