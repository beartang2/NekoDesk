/**
 * 고양이 문의 셈(사용자 2026-12-26: 방 ↔ 거실을 고양이 문으로 다닌다 — "귀랑 꼬리가 눌려서 접혀야지. 뚫고 지나가는건 최대한 없어야 함").
 * 2D 와 복셀이 같이 쓴다. 단위는 부르는 쪽 마음대로다(2D 는 고양이 키 100, 복셀은 세계 크기).
 * 문짝은 위쪽 경첩(높이 H)에서 늘어진 판이다(길이 L, 두께의 반 t). 지나는 것은 문짝보다 위에 있을 수 없다: 단단한 것(머리·몸·모자)은 문짝을 밀어 올리고(flapNeed),
 * 무른 것(귀)은 문짝 밑에서 접힌다(flapCeil). d = 문을 지나 들어간 거리(지나는 쪽이 양수), y = 바닥에서의 높이
 */
/** 이 점들이 문짝 밑에 들어가려면 문짝이 적어도 이만큼 들려야 한다(라디안) */
export function flapNeed(points, { H, L, t }) {
  let need = 0;
  for (const [d, y] of points) { const r = Math.hypot(d, H - y); if (d > 0 && r < L + t) need = Math.max(need, Math.atan2(d, H - y) + Math.asin(Math.min(1, t / r))); }
  return Math.min(need, MOST);
}
/** 문짝은 이보다 더 안 들린다 */
const MOST = 1.52;
/** 문짝이 a 만큼 들렸을 때 d 자리의 천장(문짝 밑면). 문짝이 안 닿는 데는 null */
export function flapCeil(d, a, { H, L, t }) { return a <= 0 || d < 0 || d > L * Math.sin(a) + t ? null : H - d / Math.tan(a) - t / Math.sin(a); }

/** 무른 것(귀)을 얼마나 접어야 하나(0~1). fits(b) = b 만큼 접으면 안 닿나. 다 접은 데서부터 펴 본다 — 문짝 끝을 막 벗어난 귀가 문짝을 가로질러 서지 않게 */
export function foldNeed(fits) { let b = 1; while (b > 0.001 && fits(Math.max(0, b - 0.05))) b -= 0.05; return Math.max(0, b); }
/** 눌린 귀의 용수철: 눌리면 바로 접히고, 놓이면 튕겨 선다. b 0 = 선 귀, 1 = 다 눌림, 음수 = 튕겨 앞으로 */
export class EarFold {
  b = 0; v = 0;
  step(dt, need) {
    for (let left = dt; left > 1e-6; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.v += (-this.b * 320 - this.v * 15) * h; this.b += this.v * h; }
    if (this.b < need) { this.b = need; this.v = 0; }
    return this.b;
  }
}

/** 흔들리는 문짝: 지나는 것에 밀리고, 지나가면 흔들리다 멎는다. a = 들린 각(way 쪽이 way 의 부호) */
export class Flap {
  a = 0; v = 0; /** 흔들림이 잦아드는 빠르기. 다 지나가면 문이 닫히며 빨리 멎는다 */ drag = 2.6;
  /** need = 밀어야 하는 각(없으면 0), way = 지나는 쪽(1·-1), calm = 흔들림 줄이기 */
  step(dt, need, way, calm = false) {
    if (calm) { this.a = need * way; this.v = 0; return; }
    for (let left = dt; left > 1e-6; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.v += (-Math.sin(this.a) * 95 - this.v * this.drag) * h; this.a += this.v * h; if (Math.abs(this.a) > MOST) { this.a = Math.sign(this.a) * MOST; this.v = 0; } }
    if (need > 0 && this.a * way < need) { const to = need * way, v = dt > 0 ? (to - this.a) / dt : 0; this.a = to; this.v = Math.max(-6, Math.min(6, v)); }
  }
  /** 거의 멎었다: 문을 치워도 된다 */
  get still() { return Math.abs(this.a) < 0.03 && Math.abs(this.v) < 0.25; }
}

/** 문이 솟고(rise) 네코가 지나가고(open) 문짝이 멎기를 기다렸다가(shut) 가라앉는다(sink). way -1 = 나간다, 1 = 들어온다 */
export const DOOR_T = { rise: 0.55, /** 멎기를 기다리는 끝 */ shut: 4, sink: 0.4 };
export class CatDoor {
  phase = "rise"; t = 0; grow = 0; flap = new Flap();
  constructor(side, way, calm = false) { this.side = side; this.way = way; this.calm = calm; if (calm) { this.grow = 1; this.phase = "open"; } }
  /** 지나가도 된다 */
  get open() { return this.phase === "open"; }
  /** 다 지나갔다(또는 그만둔다) */
  pass() { if (this.phase === "open" || this.phase === "rise") { this.phase = "shut"; this.t = 0; this.flap.drag = 5.5; } }
  /** 흘러간 시간만큼. 다 가라앉아 없어졌으면 true */
  step(dt) {
    this.t += dt; const { rise, shut, sink } = DOOR_T;
    if (this.phase === "rise") { this.grow = 1 - (1 - Math.min(1, this.t / rise)) ** 3; if (this.t >= rise) { this.phase = "open"; this.t = 0; } }
    else if (this.phase === "shut") { if (this.calm || (this.t > 0.25 && this.flap.still) || this.t > shut) { this.phase = "sink"; this.t = 0; } }
    else if (this.phase === "sink") { this.grow = this.calm ? 0 : Math.max(0, 1 - (this.t / sink) ** 2); return this.grow <= 0; }
    return false;
  }
}
