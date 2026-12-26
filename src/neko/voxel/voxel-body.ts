/**
 * 복셀 방의 네코 몸(사용자 2026-12-26 — "진짜 고양이처럼 돌아다녀야 된다", "잡고 던지는 것도 2D 로 동작한다"). 방바닥 위의 자리(x·z)와 몸이 향한 쪽을 갖는다.
 *  - 걷기: 몸이 향한 쪽으로만 나아간다. 옆으로 미끄러지지 않고, 방향은 돌면서 바꾸고, 물건과 가구는 돌아서 간다
 *  - 들기와 던지기: 손을 따라 앞뒤로도 흔들리고, 놓으면 그 빠르기로 앞뒤로 날아가 벽에 부딪힌다. 가로와 높이는 엔진이 같은 용수철·중력으로 옮긴다
 *  - 서 있기: 온 쪽을 그대로 보고 있다. 보는 것이 있으면 고개 → 눈 → 몸 순서로 돌린다
 * 무엇을 할지(어디로 갈지, 앉을지)는 엔진이 정한다. 여기는 셈만 한다(room/scene/actor 가 쓴다)
 */
export interface Spot { x: number; z: number }
/** 비켜 갈 것: 바닥을 차지한 네모(가운데·반폭·반깊이·돌아간 각) */
export interface Solid extends Spot { id?: string; hw: number; hz: number; yaw?: number }
/** 다닐 수 있는 바닥. 가운데가 x = 0, 뒷벽이 z = 0 */
export interface Floor { /** 가운데에서 옆 끝까지 */ half: number; back: number; front: number; solids: readonly Solid[] }

const TAU = Math.PI * 2;
export const wrap = (a: number): number => { const b = ((a % TAU) + TAU) % TAU; return b > Math.PI ? b - TAU : b; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** 몸 둘레의 여유(고양이 반폭 + 수염) */
const GIRTH = 8;
const inside = (s: Solid, p: Spot, pad: number): Spot | null => {
  const c = Math.cos(s.yaw ?? 0), q = Math.sin(s.yaw ?? 0), dx = p.x - s.x, dz = p.z - s.z, x = dx * c - dz * q, z = dx * q + dz * c;
  return Math.abs(x) < s.hw + pad && Math.abs(z) < s.hz + pad ? { x, z } : null;
};
/** 네모의 네 귀퉁이(둘레 pad 밖) */
const corners = (s: Solid, pad: number): Spot[] => {
  const c = Math.cos(s.yaw ?? 0), q = Math.sin(s.yaw ?? 0);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * (s.hw + pad), z = b * (s.hz + pad); return { x: s.x + x * c + z * q, z: s.z - x * q + z * c }; });
};
/** 곧은 길이 네모를 지나는 첫 자리(0~1). 안 지나면 null */
function crossing(a: Spot, b: Spot, s: Solid, pad: number): number | null {
  const c = Math.cos(s.yaw ?? 0), q = Math.sin(s.yaw ?? 0), to = (p: Spot) => { const dx = p.x - s.x, dz = p.z - s.z; return [dx * c - dz * q, dx * q + dz * c]; }, A = to(a), B = to(b), half = [s.hw + pad, s.hz + pad]; let t0 = 0, t1 = 1;
  for (let i = 0; i < 2; i++) {
    const d = B[i] - A[i]; if (Math.abs(d) < 1e-9) { if (Math.abs(A[i]) >= half[i]) return null; continue; }
    const u = (-half[i] - A[i]) / d, v = (half[i] - A[i]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 >= t1) return null;
  }
  return t0;
}
/** 네모 겉까지 남은 거리(속이면 음수) */
const clearance = (s: Solid, p: Spot): number => { const q = inside(s, p, 1e9)!; return Math.max(Math.abs(q.x) - s.hw, Math.abs(q.z) - s.hz); };
/** 지금 향해 갈 자리: 곧장 갈 수 있으면 목적지, 막혔으면 돌아갈 귀퉁이 */
export function wayTo(from: Spot, goal: Spot, floor: Floor): Spot {
  let best: { t: number; s: Solid; pad: number } | null = null;
  // 이미 가까이 붙어 있으면 그만큼만 띄우고 본다(붙은 채로 뚫고 가지 않게). 속에 있으면 그냥 나온다
  for (const s of floor.solids) { const gap = clearance(s, from); if (gap <= 0 || inside(s, goal, 0)) continue; const pad = Math.min(GIRTH, Math.max(0, gap - 0.5)), t = crossing(from, goal, s, pad); if (t !== null && (!best || t < best.t)) best = { t, s, pad }; }
  if (!best) return goal; const { s, pad } = best, far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
  const around = corners(s, GIRTH + 1).filter((p) => Math.abs(p.x) <= floor.half && p.z >= floor.back && p.z <= floor.front);
  // 귀퉁이 하나나 둘을 거쳐 가는 가장 짧은 길. 지금 서 있는 귀퉁이는 뺀다(거기서 맴돌지 않게)
  const rest = (p: Spot) => (crossing(p, goal, s, GIRTH) === null ? far(p, goal) : Math.min(...around.filter((q) => q !== p && crossing(p, q, s, GIRTH) === null).map((q) => far(p, q) + far(q, goal))));
  const next = around.filter((p) => far(from, p) > 1 && crossing(from, p, s, pad) === null).map((p) => ({ p, cost: far(from, p) + rest(p) })).filter((o) => Number.isFinite(o.cost)).sort((a, b) => a.cost - b.cost)[0]; return next?.p ?? goal;
}
/** 자리를 다닐 수 있는 바닥 안으로: 벽 안쪽, 물건 밖 */
export function standable(p: Spot, floor: Floor, but?: string): Spot {
  let { x, z } = { x: clamp(p.x, -floor.half, floor.half), z: clamp(p.z, floor.back, floor.front) };
  for (const s of floor.solids) {
    if (but !== undefined && s.id === but) continue; const q = inside(s, { x, z }, GIRTH); if (!q) continue;
    // 가장 가까운 바깥으로. 벽에 막힌 쪽은 빼고
    const w = s.hw + GIRTH, d = s.hz + GIRTH, c = Math.cos(s.yaw ?? 0), k = Math.sin(s.yaw ?? 0);
    const outs = [[w, q.z], [-w, q.z], [q.x, d], [q.x, -d]].map(([a, b]) => ({ x: s.x + a * c + b * k, z: s.z - a * k + b * c, far: Math.hypot(a - q.x, b - q.z) })).filter((o) => Math.abs(o.x) <= floor.half + 0.01 && o.z >= floor.back - 0.01 && o.z <= floor.front + 0.01).sort((a, b) => a.far - b.far);
    if (outs[0]) ({ x, z } = outs[0]);
  }
  return { x, z };
}

/** 고개를 돌릴 수 있는 끝(라디안). 넘치는 몫은 몸이 돈다 */
export const NECK_TURN = 1.05, NECK_NOD = 0.5;
export interface Gaze { yaw: number; pitch: number }
/** 머리(at)에서 본 것(to)까지의 방위각과 올려본 각 */
export function gazeTo(at: readonly number[], to: readonly number[]): Gaze { const [x, y, z] = [to[0] - at[0], to[1] - at[1], to[2] - at[2]]; return { yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)) }; }

export interface Pose {
  /** 걷는 중(자리는 walk 가 옮겼다)·바닥에 있음·들림·공중·가구 위 */ on: "walk" | "floor" | "hand" | "air" | "seat";
  /** 엔진이 아는 가로 자리(걷는 중에는 안 쓴다) */ x: number;
  /** 들고 있는 손의 앞뒤 자리와 용수철(엔진의 목덜미와 같은 값) */ hand?: { z: number; k: number; d: number };
  /** 올라앉은(뛰어오르는) 자리 */ seat?: Spot;
  /** 몸이 꼭 향해야 할 쪽(소품을 쓰는 활동·창밖 구경). 없으면 온 쪽을 그대로 본다 */ face: number | null;
  /** 카메라가 보는 쪽 */ cam: number;
  gaze: Gaze | null;
  /** 제자리에서 달린 거리(캣휠) */ mill: number;
  /** 걸음 한 바퀴에 가는 거리 */ stride: number;
  /** 탈것을 타고 나는 중: 앞뒤로 튀지 않고 잦아든다. home 이면 잡혔던 앞뒤 자리로 돌아간다 */ glide?: "here" | "home";
}

export class Body {
  x = NaN; z = 0; /** 몸이 향한 쪽(0 = 카메라 정면 쪽 벽 반대) */ dir = 0; gait = 0;
  /** 걷는 정도 0~1(자세 섞기) */ walk = 0;
  /** 고개 */ yaw = 0; pitch = 0; /** 고개로 못 채운 나머지: 눈동자가 보는 쪽(-1·0·1, y 는 아래가 양수) */ eye: [number, number] = [0, 0];
  private speed = 0; private vz = 0; /** 마지막으로 바닥이나 가구에 있던 앞뒤 자리 */ private homeZ = 0; private still = 0; private turning = false; private homing = false; private stride = 12;
  floor: Floor = { half: 60, back: 10, front: 100, solids: [] };

  /** 처음 자리·자리가 통째로 바뀜(창 크기) */
  set(x: number, z: number, dir = this.dir) { this.x = x; this.z = z; this.dir = dir; }
  /**
   * 걷기 한 스텝(엔진의 물리 걸음마다). pace = 걷는 빠르기(세계/초). 다 왔으면 true.
   * 돌면서 나아가되, 옆이나 뒤에 있는 곳으로는 먼저 돌아서고 간다
   */
  step(dt: number, goal: Spot, pace: number): boolean {
    const g = { x: clamp(goal.x, -this.floor.half, this.floor.half), z: clamp(goal.z, this.floor.back, this.floor.front) }, left = Math.hypot(g.x - this.x, g.z - this.z);
    if (left < 1) { this.speed = 0; return true; }
    const at = wayTo(this, g, this.floor), dx = at.x - this.x, dz = at.z - this.z, near = Math.hypot(dx, dz), off = wrap(Math.atan2(dx, dz) - this.dir);
    // 마지막 한 발짝 안에서는 몸을 돌리지 않고 발만 맞춘다(제자리에서 맴돌지 않게)
    const last = at === g && left < 5, spin = clamp(off * 7, -4.2, 4.2);
    if (!last) this.dir += Math.abs(spin * dt) > Math.abs(off) ? off : spin * dt;
    const want = pace * (last ? 0.5 : Math.max(Math.abs(off) > 1.25 ? 0 : 0.25, Math.cos(off)) * clamp(left / 14, 0.45, 1)); this.speed += (want - this.speed) * ease(dt, 7);
    const go = Math.min(this.speed * dt, near), [ux, uz] = last ? [dx / near, dz / near] : [Math.sin(this.dir), Math.cos(this.dir)];
    this.x = clamp(this.x + ux * go, -this.floor.half, this.floor.half); this.z = clamp(this.z + uz * go, this.floor.back, this.floor.front);
    this.gait += ((go + (last ? 0 : Math.abs(spin) * dt * 3 * (1 - this.speed / Math.max(1, pace)))) * TAU) / this.stride; return false;
  }
  /** 뒷벽의 고양이 문을 곧게 지난다(벽 너머까지). 문 쪽(way 1 앞·-1 뒤)으로 다 돌아선 뒤에만 나아가고, pace 0 이면 서서 기다린다 */
  cross(dt: number, x: number, way: 1 | -1, pace: number) {
    const off = wrap((way > 0 ? 0 : Math.PI) - this.dir), turn = clamp(off * 7, -4.2, 4.2) * dt, spun = Math.abs(turn) > Math.abs(off) ? off : turn; this.dir = wrap(this.dir + spun);
    this.speed += ((Math.abs(off) < 0.06 ? pace : 0) - this.speed) * ease(dt, 8); const go = this.speed * dt; this.z += way * go; this.x += (x - this.x) * ease(dt, 8); this.gait += ((go + Math.abs(spun) * 3) * TAU) / this.stride;
  }
  /** 뛰어오른다: 몸이 향한 쪽(덮칠 것이 있으면 그쪽 dir)으로 가로·앞뒤로 나눈 빠르기. 가로 몫을 돌려준다 */
  leap(v: number, dir = this.dir): number { this.vz = Math.cos(dir) * v; return Math.sin(dir) * v; }
  /** 화면 한 장마다: 걷지 않는 동안의 자리, 몸이 향한 쪽, 고개와 눈 */
  frame(dt: number, p: Pose): void {
    this.stride = p.stride; if (Number.isNaN(this.x)) this.set(p.x, p.seat?.z ?? (this.floor.back + this.floor.front) / 2, p.face ?? p.cam + 0.7); if (!(dt > 0)) return;
    const moving = p.on === "walk" && this.speed > 0.4 ? clamp(this.speed / 14, 0.25, 1) : 0; if (p.on !== "walk") { this.speed = 0; this.x = p.x; }
    if (p.on === "hand" && p.hand) this.pull(dt, p.hand);
    else if (p.on === "seat" && p.seat) { this.x = p.seat.x; this.z += (p.seat.z - this.z) * ease(dt, 9); this.vz = 0; }
    else if (p.on === "air") { if (p.glide) this.glide(dt, p.glide === "home"); this.fly(dt); }
    else if (p.on === "floor") { this.z = clamp(this.z + this.vz * dt, this.floor.back, this.floor.front); this.vz *= Math.exp(-dt * 10); }
    if (p.on !== "hand" && p.on !== "air") this.homeZ = this.z;
    this.still = p.on === "floor" ? this.still + dt : 0;
    const spun = p.on === "walk" ? 0 : this.settle(dt, p), pivot = p.on === "floor" && Math.abs(spun) / dt > 0.8;
    this.walk += (Math.max(moving, p.mill > 0 ? 1 : 0, pivot ? 0.5 : 0) - this.walk) * ease(dt, 9); this.gait += ((p.mill + (pivot ? Math.abs(spun) * 7 : 0)) * TAU) / p.stride;
    this.look(dt, p.gaze, p.on === "walk" ? 0.35 : 1);
  }
  /** 손에 들린 동안 앞뒤로 흔들리며 따라온다 */
  private pull(dt: number, h: { z: number; k: number; d: number }) {
    for (let t = Math.min(dt, 0.1); t > 1e-6; t -= 1 / 120) { const q = Math.min(t, 1 / 120); this.vz += ((h.z - this.z) * h.k - this.vz * h.d) * q; this.z += this.vz * q; }
    this.vz = clamp(this.vz, -400, 400);
  }
  /** 던져지거나 뛰는 동안: 앞뒤로 날아가다 뒷벽과 방 앞 끝에 부딪힌다 */
  private fly(dt: number) {
    this.z += this.vz * dt; const lo = this.floor.back - 2, hi = this.floor.front;
    if (this.z < lo) { this.z = lo; this.vz = Math.abs(this.vz) * 0.45; } else if (this.z > hi) { this.z = hi; this.vz = -Math.abs(this.vz) * 0.45; }
  }
  private glide(dt: number, home: boolean) { this.vz += ((home ? (clamp(this.homeZ, this.floor.back, this.floor.front) - this.z) * 1.6 : 0) - this.vz) * ease(dt, 4); }
  /** 서 있는 동안 몸을 돌린다. 돌아간 만큼을 돌려준다 */
  private settle(dt: number, p: Pose): number {
    let aim = this.dir; const back = wrap(this.dir - p.cam), side = p.gaze ? wrap(p.gaze.yaw - this.dir) : 0;
    if (p.face !== null) aim = p.face;
    else {
      // 목이 다 돌아갈 만큼 옆을 보면 몸도 돌린다. 등을 보인 채 오래 서 있으면 슬쩍 이쪽으로 돌아선다
      if (Math.abs(side) > NECK_TURN) this.turning = true; else if (Math.abs(side) < 0.35) this.turning = false;
      if (Math.abs(back) > 2 && this.still > 1.4) this.homing = true; else if (Math.abs(back) < 1.2 || this.still < 1.4) this.homing = false;
      if (this.turning) aim = this.dir + side; else if (this.homing) aim = p.cam + Math.sign(back) * 1.1;
    }
    const a = wrap(aim - this.dir), spun = clamp(a * ease(dt, 7), -5 * dt, 5 * dt); this.dir = wrap(this.dir + spun); return spun;
  }
  private look(dt: number, g: Gaze | null, k: number) {
    const gy = g ? wrap(g.yaw - this.dir) * k : 0, gp = g ? g.pitch * k : 0;
    this.yaw += (clamp(gy, -NECK_TURN, NECK_TURN) * 0.85 - this.yaw) * ease(dt, 7); this.pitch += (clamp(gp, -NECK_NOD, NECK_NOD) * 0.8 - this.pitch) * ease(dt, 7);
    const ex = gy - this.yaw, ey = gp - this.pitch, on = (v: number, was: number) => (Math.abs(v) > (was ? 0.1 : 0.17) ? Math.sign(v) : 0); this.eye = [on(ex, this.eye[0]), -on(ey, this.eye[1]) || 0];
  }
}
