/**
 * 복셀 네코의 걸음과 보는 쪽(사용자 2026-12-26 — 네코가 입체가 되었으니 움직임도 입체로). 어디로 갈지는 2D 엔진이 가로로만 정한다. 여기서 앞뒤를 더한다:
 *  - 걸어가는 동안 앞뒤 자리도 같이 가서 비스듬한 곧은 길이 되고, 발은 간 거리만큼만 움직인다(미끄러지지 않는다)
 *  - 몸은 가는 쪽을 보고, 서면 카메라 쪽으로 반쯤 돌아선다. 보는 것이 옆에 있으면 고개를, 더 돌아가면 몸을 돌린다
 * 셈만 한다(room/VoxelRoom 이 매 프레임 쓴다)
 */
const TAU = Math.PI * 2;
export const wrap = (a: number) => { const b = ((a % TAU) + TAU) % TAU; return b > Math.PI ? b - TAU : b; };
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate), clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** 고개를 돌릴 수 있는 끝(라디안). 넘치는 몫은 몸이 돈다 */
export const NECK_TURN = 1.05, NECK_NOD = 0.5;
/** 몸을 돌리는 가장 빠른 속도(라디안/초) */
const SPIN = 7;

export interface Drive {
  /** 지금 가로 자리와 가려는 가로 자리(안 걸으면 null) */ x: number; to: number | null;
  /** 가려는 앞뒤 자리 */ lane: number;
  /** 걷는 빠르기(세계/초) */ pace: number;
  /** 발로 가는 게 아니라 옮겨지는 중(들림·뜀·가구 위): 이 빠르기로 따라간다 */ slide: number | null;
  /** 서서 걸을 수 있나. 앉거나 누웠으면 앞뒤로 안 간다 */ free: boolean;
  /** 제자리에서 달린다(캣휠): 발만 움직인다. 이번에 간 몫 */ mill: number;
  /** 카메라가 보는 쪽 */ cam: number;
  /** 서 있을 때의 옆돌기: 왼쪽 -1 ~ 오른쪽 1 */ turn: number;
  /** 몸이 향해야 할 쪽을 꼭 정할 때(창밖 구경) */ face: number | null;
  /** 보는 것의 방위각과 올려본 각(세계). 없으면 null */ gaze: { yaw: number; pitch: number } | null;
  /** 가던 쪽으로 보는 옆돌기 크기(제자리/공중) */ side: number;
  /** 걸음 한 바퀴에 가는 거리 */ stride: number;
}
export class Stroll {
  x = NaN; z = 0; dir = 0; walk = 0; gait = 0; /** 고개 */ yaw = 0; pitch = 0; /** 고개로 못 채운 나머지: 눈동자가 보는 쪽 */ eye: [number, number] = [0, 0]; /** 앞뒤로 더 갈 데가 남았나 */ busy = false;
  private twist = 0; private heading = 0;
  step(dt: number, d: Drive): void {
    if (Number.isNaN(this.x)) { this.x = d.x; this.z = d.lane; this.dir = d.cam + d.turn * d.side; this.heading = this.dir; this.busy = false; return; }
    if (!(dt > 0)) return;
    const dx0 = d.x - this.x, dx = Math.abs(dx0) < Math.max(12, d.pace * 3 * dt) ? dx0 : 0, want = d.lane - this.z, most = Math.max(d.pace * dt, Math.abs(dx)) * 1.25; this.x = d.x; let dz = 0;
    if (d.slide !== null) dz = want * ease(dt, d.slide);
    else if (d.free) {
      const left = d.to === null ? 0 : Math.abs(d.to - d.x);
      // 가로로 가는 중이면 남은 길에 맞춰 나눠 간다. 다 왔으면 남은 앞뒤만 제 걸음으로
      dz = Math.abs(dx) > 1e-3 && left > 2 ? clamp(want * Math.min(1, Math.abs(dx) / (left + Math.abs(dx))), -most, most) : clamp(want * ease(dt, 6), -most, most);
    }
    this.z += dz; this.busy = d.free && d.slide === null && Math.abs(d.lane - this.z) > 1;
    const walks = d.slide === null, far = walks ? Math.hypot(dx, dz) : 0, fast = far / dt, going = walks && (fast > d.pace * 0.12 || d.mill > 0);
    if (fast > d.pace * 0.12) this.heading = Math.atan2(dx, dz);
    // 몸이 향할 쪽. 옆으로 똑바로 갈 때는 얼굴이 조금 보이게 카메라 쪽으로 살짝 돌려 둔다
    let aim: number;
    if (d.face !== null) aim = d.face;
    else if (d.mill > 0) aim = d.cam + d.turn * 1.4;
    else if (going) { const a = wrap(this.heading - d.cam); aim = d.cam + (Math.abs(a) > 1.2 && Math.abs(a) < 1.95 ? Math.sign(a) * (Math.abs(a) - 0.16) : a); }
    else {
      aim = d.cam + d.turn * d.side; const g = d.gaze && d.free ? wrap(d.gaze.yaw - aim) : 0, over = Math.abs(g) - NECK_TURN * 0.85;
      this.twist += ((over > 0 ? Math.sign(g) * over : 0) - this.twist) * ease(dt, 4); aim += this.twist;
    }
    if (going || d.face !== null) this.twist *= 1 - ease(dt, 6);
    // 얼굴이 보이는 쪽(카메라 앞)으로 돌아 방향을 바꾼다. 뒤로 도는 편이 훨씬 가까울 때만 뒤로
    const a = wrap(this.dir - d.cam), b = wrap(aim - d.cam); let turn = b - a; if (Math.abs(turn) > Math.PI * 1.2) turn -= Math.sign(turn) * TAU;
    const spun = clamp(turn * ease(dt, 9), -SPIN * dt, SPIN * dt); this.dir = d.cam + a + spun;
    // 제자리에서 몸을 돌릴 때도 발을 뗀다
    const pivot = walks && d.free && Math.abs(spun) / dt > 0.9; this.walk += ((going ? 1 : pivot ? 0.5 : 0) - this.walk) * ease(dt, 9);
    this.gait += ((far + d.mill + (pivot ? Math.abs(spun) * 7 : 0)) * TAU) / d.stride;
    // 고개와 눈. 걸을 때는 가는 쪽을 조금 더 본다
    const k = going ? 0.55 : 1, gy = d.gaze ? wrap(d.gaze.yaw - this.dir) * k : 0, gp = d.gaze ? d.gaze.pitch * k : 0, yaw = clamp(gy, -NECK_TURN, NECK_TURN), nod = clamp(gp, -NECK_NOD, NECK_NOD);
    this.yaw += (yaw * 0.85 - this.yaw) * ease(dt, 8); this.pitch += (nod * 0.8 - this.pitch) * ease(dt, 8);
    const ex = gy - this.yaw, ey = gp - this.pitch; this.eye = [Math.abs(ex) > (this.eye[0] ? 0.1 : 0.17) ? Math.sign(ex) : 0, Math.abs(ey) > (this.eye[1] ? 0.1 : 0.17) ? -Math.sign(ey) : 0]; // 눈은 아래가 양수
  }
}
/** 머리(at)에서 본 것(to)까지의 방위각과 올려본 각 */
export function gazeTo(at: readonly number[], to: readonly number[]): { yaw: number; pitch: number } { const [x, y, z] = [to[0] - at[0], to[1] - at[1], to[2] - at[2]]; return { yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)) }; }
