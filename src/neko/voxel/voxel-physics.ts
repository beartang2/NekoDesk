/**
 * 블록 세상의 물리(사용자 2026-12-24: 네코·가구·물건에 어느 정도). 가구와 벽은 안 움직이는 블록 칸, 물건과 네코는 축에 나란한 상자로 떨어지고
 * 튀고 밀린다. 꼬리는 마디를 이은 줄이라 몸을 따라 흔들리고 벽·소파를 뚫지 않고 휜다. 셈만 한다 — 같은 입력이면 늘 같은 결과다.
 */
import type { Mat4 } from "./voxel-gl";
import { Grid } from "./voxel-grid";

export type V3 = [number, number, number];
export interface Body {
  /** 바닥 가운데 */
  p: V3; v: V3;
  /** 반폭 x·z, 키 */
  hx: number; hz: number; h: number;
  mass: number;
  /** 튀는 정도 0~1 */
  bounce: number;
  /** 구르는 것(공·사과)은 덜 멈춘다 */
  round?: boolean;
  /** 돌아간 자세(구르기·던질 때 돌기) */
  turn: Mat4;
  ground: boolean;
  /** 다른 것에 안 밀리고 안 떨어진다(앉아 있는 네코·뛰는 중) */
  pinned?: boolean;
  /** 오래 가만있어 셈을 쉬는 중 */
  rest: number;
}
export const GRAVITY = 260;
const REST = 0.5, SKIN = 1e-3;

export const bodyOf = (p: V3, size: { hx: number; hz: number; h: number }, o: Partial<Body> = {}): Body => ({ p: [...p], v: [0, 0, 0], mass: 1, bounce: 0.35, ground: false, rest: 0, turn: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), ...size, ...o });

/** 축 (x,0,z) 둘레로 a 만큼 더 돌린다 */
function roll(m: Mat4, x: number, z: number, a: number): Mat4 {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c, R = [t * x * x + c, s * z, t * x * z, -s * z, c, s * x, t * x * z, -s * x, t * z * z + c], o = new Float32Array(m);
  for (let q = 0; q < 3; q++) for (let r = 0; r < 3; r++) o[q * 4 + r] = R[r] * m[q * 4] + R[3 + r] * m[q * 4 + 1] + R[6 + r] * m[q * 4 + 2];
  return o;
}

export class VoxelWorld {
  private solid = new Set<number>();
  readonly bodies: Body[] = [];
  /** cell = 세상 칸의 한 변. 바닥 y = 0 은 늘 막혀 있다 */
  constructor(readonly cell: number) {}
  /** 안 움직이는 것(가구·벽)의 블록을 세상에 새긴다. m = 놓인 자리 */
  addStatic(g: Grid, m: Mat4) {
    const n = Math.max(1, Math.round(g.s / this.cell)), u = g.s / n;
    for (const key of g.cells.keys()) { const [i, j, k] = Grid.at(key); for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) { const x = i * g.s + (a + 0.5) * u, y = j * g.s + (b + 0.5) * u, z = k * g.s + (c + 0.5) * u; this.solid.add(this.key(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])); } }
  }
  private key(x: number, y: number, z: number) { return Grid.key(Math.floor(x / this.cell), Math.floor(y / this.cell), Math.floor(z / this.cell)); }
  solidAt(x: number, y: number, z: number) { return y < 0 || this.solid.has(this.key(x, y, z)); }
  /** 상자가 막힌 칸에 닿나 */
  hits(p: V3, hx: number, h: number, hz: number) {
    if (p[1] < -SKIN) return true;
    const c = this.cell, e = SKIN * 2;
    for (let i = Math.floor((p[0] - hx + e) / c); i <= Math.floor((p[0] + hx - e) / c); i++) for (let j = Math.floor((p[1] + e) / c); j <= Math.floor((p[1] + h - e) / c); j++) for (let k = Math.floor((p[2] - hz + e) / c); k <= Math.floor((p[2] + hz - e) / c); k++) if (this.solid.has(Grid.key(i, j, k))) return true;
    return false;
  }
  /** (x, z) 에서 y 아래로 처음 막히는 높이(그림자 자리·디딜 데) */
  groundBelow(x: number, y: number, z: number) { for (let j = Math.floor((y + SKIN) / this.cell) - 1; j >= 0; j--) if (this.solid.has(Grid.key(Math.floor(x / this.cell), j, Math.floor(z / this.cell)))) return (j + 1) * this.cell; return 0; }

  step(dt: number) { const n = Math.max(1, Math.ceil(dt / (1 / 120))); for (let i = 0; i < n; i++) this.sub(dt / n); }
  private sub(dt: number) {
    for (const b of this.bodies) {
      if (b.pinned) continue;
      if (b.rest > REST && Math.hypot(...b.v) < 1) { b.v = [0, 0, 0]; if (b.ground) continue; }
      // 무언가의 속에 놓였다(겹쳐 놓음): 뚫고 떨어지지 않게 위로 빼낸다
      if (this.hits(b.p, b.hx, b.h, b.hz)) { b.p[1] = Math.max(0, b.p[1] + 60 * dt); b.v = [0, 0, 0]; b.rest = 0; continue; }
      b.v[1] -= GRAVITY * dt; b.ground = false;
      for (const a of [1, 0, 2] as const) this.move(b, a, b.v[a] * dt);
      if (b.ground) { const f = Math.exp(-(b.round ? 1.1 : 7) * dt); b.v[0] *= f; b.v[2] *= f; }
      const sp = Math.hypot(b.v[0], b.v[2]);
      if (sp > 1.5 && (b.round || !b.ground)) b.turn = roll(b.turn, b.v[2] / sp, -b.v[0] / sp, ((b.round ? sp : sp * 0.35) * dt) / Math.max(1, b.h / 2));
      // 안 구르는 것은 닿으면 바로 선다
      else if (b.ground && !b.round) b.turn = settle(b.turn, dt);
      b.rest = sp < 1.5 && b.ground ? b.rest + dt : 0;
    }
    for (let i = 0; i < this.bodies.length; i++) for (let j = i + 1; j < this.bodies.length; j++) this.part(this.bodies[i], this.bodies[j]);
  }
  /** 한 축씩 움직인다. 막히면 닿는 데까지만 가고 튄다. 한 번에 한 칸보다 멀리 안 간다(얇은 벽을 건너뛰지 않게) */
  private move(b: Body, a: 0 | 1 | 2, d: number) {
    const max = this.cell * 0.9;
    while (Math.abs(d) > 1e-9) {
      const s = Math.max(-max, Math.min(max, d)); d -= s; const from = b.p[a]; b.p[a] = from + s;
      if (!this.hits(b.p, b.hx, b.h, b.hz)) continue;
      let lo = 0, hi = 1; for (let q = 0; q < 7; q++) { const m = (lo + hi) / 2; b.p[a] = from + s * m; if (this.hits(b.p, b.hx, b.h, b.hz)) hi = m; else lo = m; }
      b.p[a] = from + s * lo;
      if (a === 1 && s < 0) b.ground = true;
      b.v[a] = Math.abs(b.v[a]) > 24 ? -b.v[a] * b.bounce : 0;
      return;
    }
  }
  /** 겹친 두 상자를 가장 얕은 쪽으로 떼고 속도를 나눈다 */
  private part(a: Body, b: Body) {
    if (a.pinned && b.pinned) return;
    const o: V3 = [a.hx + b.hx - Math.abs(a.p[0] - b.p[0]), Math.min(a.p[1] + a.h, b.p[1] + b.h) - Math.max(a.p[1], b.p[1]), a.hz + b.hz - Math.abs(a.p[2] - b.p[2])];
    if (o[0] <= 0 || o[1] <= 0 || o[2] <= 0) return;
    const wa = a.pinned ? 0 : 1 / a.mass, wb = b.pinned ? 0 : 1 / b.mass, ax = o[1] < Math.min(o[0], o[2]) * 0.8 ? 1 : o[0] < o[2] ? 0 : 2;
    const ca = ax === 1 ? a.p[1] + a.h / 2 : a.p[ax], cb = ax === 1 ? b.p[1] + b.h / 2 : b.p[ax], dir = ca >= cb ? 1 : -1, all = wa + wb, push = (q: Body, by: number) => { const was = q.p[ax]; q.p[ax] += by; if (this.hits(q.p, q.hx, q.h, q.hz)) q.p[ax] = was; q.rest = 0; };
    // 위에 얹힌 것은 위로만 올린다(아래 것을 바닥으로 밀지 않는다)
    if (ax === 1) { const top = dir > 0 ? a : b, low = dir > 0 ? b : a; if (top.pinned) return; push(top, o[1]); if (top.v[1] < low.v[1]) top.v[1] = low.v[1]; top.ground = true; const f = 0.12; top.v[0] += (low.v[0] - top.v[0]) * f; top.v[2] += (low.v[2] - top.v[2]) * f; if (Math.hypot(top.v[0], top.v[2]) < 1.5) top.rest = REST / 2; return; }
    push(a, (dir * o[ax] * wa) / all); push(b, (-dir * o[ax] * wb) / all);
    const rel = (a.v[ax] - b.v[ax]) * dir; if (rel >= 0) return;
    const j = (-(1 + Math.min(a.bounce, b.bounce)) * rel) / all; a.v[ax] += dir * j * wa; b.v[ax] -= dir * j * wb;
  }
}
/** 돌아간 것을 가장 가까운 바로 선 자세로 조금씩(물건은 옆으로 누운 채 두지 않는다) */
function settle(m: Mat4, dt: number): Mat4 {
  const x = m[4], y = m[5], z = m[6], tilt = Math.acos(Math.max(-1, Math.min(1, y))); if (tilt < 0.004) return m;
  const l = Math.hypot(x, z) || 1; return roll(m, -z / l, x / l, l < 1e-4 ? tilt : Math.min(tilt, dt * 9));
}

/** 방향 d 를 ref 에서 max(라디안) 안으로 끌어온다 */
function within(d: V3, ref: V3, max: number): V3 {
  const c = d[0] * ref[0] + d[1] * ref[1] + d[2] * ref[2]; if (c >= Math.cos(max)) return d;
  let q: V3 = [d[0] - ref[0] * c, d[1] - ref[1] * c, d[2] - ref[2] * c], l = Math.hypot(...q); if (l < 1e-5) { q = Math.abs(ref[1]) < 0.9 ? [-ref[2], 0, ref[0]] : [1, 0, 0]; l = Math.hypot(...q); }
  return [0, 1, 2].map((a) => ref[a] * Math.cos(max) + (q[a] / l) * Math.sin(max)) as V3;
}
/** 관절 하나가 쉬는 모양보다 더 꺾일 수 있는 각, 쉬는 방향에서 벗어날 수 있는 각(뿌리 → 끝에서 넓어진다). 제한이 없으면 꼬리가 빙글빙글 감긴다 */
const BEND = 0.3, SWAY = 0.35, SWAY_TIP = 0.55;
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * 꼬리. 마디마다 '방향'이 가고 싶은 방향(rest)을 용수철로 따라간다 — 끝일수록 늦게 따라와 낭창하다. 몸이 움직이면 반대로 조금 눕는다. 점을 줄로
 * 당기는 방식은 관절 제한에 부딪힐 때마다 튕겨 덜덜 떨었다(사용자 2026-12-24). 자리는 방향에서 차례로 쌓으니 길이가 늘 같고, 벽과 바닥에서 휜다
 */
export class Chain {
  readonly p: V3[]; private d: V3[] = []; private v: V3[] = [];
  /** r = 마디 굵기(벽에서 이만큼 떨어진다) */
  constructor(rest: readonly V3[], readonly r: readonly number[]) { this.p = rest.map((q) => [...q]); this.reset(rest); }
  /** 멀리 옮겨졌을 때(방을 바꿈) 그 자리로 바로 */
  reset(rest: readonly V3[]) { rest.forEach((q, i) => { this.p[i] = [...q]; }); this.d = rest.slice(1).map((q, i) => unit([q[0] - rest[i][0], q[1] - rest[i][1], q[2] - rest[i][2]])); this.v = this.d.map(() => [0, 0, 0]); }
  step(dt: number, rest: readonly V3[], world?: VoxelWorld) {
    const root = this.p[0], go: V3 = [rest[0][0] - root[0], rest[0][1] - root[1], rest[0][2] - root[2]]; if (Math.hypot(...go) > 40) { this.reset(rest); return; }
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, m = this.d.length, drag = dt > 0 ? 0.006 / dt : 0, from: V3 = [...root], R = this.d.map((_, i): V3 => [rest[i + 1][0] - rest[i][0], rest[i + 1][1] - rest[i][1], rest[i + 1][2] - rest[i][2]]), len = R.map((q) => Math.hypot(...q)), want = R.map(unit);
    for (let s = 1; s <= n; s++) {
      for (let a = 0; a < 3; a++) root[a] = from[a] + go[a] * (s / n);
      for (let i = 0; i < m; i++) {
        const t = i / Math.max(1, m - 1), k = 260 - 170 * t, c = 2 * 0.62 * Math.sqrt(k), to = unit([0, 1, 2].map((a) => want[i][a] - go[a] * drag * (0.4 + t)) as V3), d = this.d[i], v = this.v[i];
        for (let a = 0; a < 3; a++) { v[a] += (k * (to[a] - d[a]) - c * v[a]) * h; }
        const next = unit([d[0] + v[0] * h, d[1] + v[1] * h, d[2] + v[2] * h]);
        let q = within(next, want[i], SWAY + SWAY_TIP * t);
        if (i) q = within(q, this.d[i - 1], Math.acos(Math.max(-1, Math.min(1, want[i][0] * want[i - 1][0] + want[i][1] * want[i - 1][1] + want[i][2] * want[i - 1][2]))) + BEND);
        if (q !== next) for (let a = 0; a < 3; a++) v[a] = (q[a] - d[a]) / h * 0.2; // 제한에 닿으면 튕기지 않고 멎는다
        const at = this.p[i], b = this.p[i + 1], lay = () => { for (let a = 0; a < 3; a++) b[a] = at[a] + q[a] * len[i]; };
        lay();
        if (world || b[1] < this.r[i + 1]) {
          const was: V3 = [...b]; if (world) free(b, this.r[i + 1], world); else b[1] = this.r[i + 1];
          if (Math.hypot(b[0] - was[0], b[1] - was[1], b[2] - was[2]) > 1e-6) { q = unit([b[0] - at[0], b[1] - at[1], b[2] - at[2]]); this.v[i] = [0, 0, 0]; }
        }
        this.d[i] = q;
      }
    }
  }
}
/** 점을 막힌 칸 밖으로(여섯 쪽으로 r 만큼 떨어지게) */
function free(p: V3, r: number, w: VoxelWorld) {
  const c = w.cell;
  if (w.solidAt(p[0], p[1], p[2])) { // 속에 들었다: 가장 가까운 빈 쪽으로
    for (let d = c; d < 30; d += c) for (const [a, s] of [[1, 1], [2, 1], [0, 1], [0, -1], [2, -1]] as const) { const q: V3 = [...p]; q[a] += s * d; if (!w.solidAt(q[0], q[1], q[2])) { p[a] = q[a]; return; } }
    return;
  }
  for (let a = 0; a < 3; a++) for (const s of [1, -1]) for (let t = Math.min(c / 2, r); t <= r + 1e-6; t = t < r && t + c > r ? r : t + c) { const q: V3 = [...p]; q[a] += s * t; if (!w.solidAt(q[0], q[1], q[2])) { if (t >= r) break; continue; } const edge = a === 1 && q[1] < 0 ? 0 : s > 0 ? Math.floor(q[a] / c) * c : (Math.floor(q[a] / c) + 1) * c, to = edge - s * r; if (s > 0 ? to < p[a] : to > p[a]) p[a] = to; break; }
}
