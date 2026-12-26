/**
 * 뽀잉뽀잉(사용자 2026-12-26): 블록은 그대로인데 몸 전체가 말랑하게 늘었다 줄었다 한다. 용수철 하나가 몸을, 하나가 눈을 맡는다.
 *  - 뛰어오르거나 떨어지는 동안 빠를수록 길쭉해지고, 땅에 닿으면 닿은 빠르기만큼 눌렸다가 몇 번 출렁이고 선다
 *  - 사람이 들어 올리면 늘어나고, 톡 건드리면 살짝 튄다. 걸을 때는 발걸음마다 아주 조금
 *  - 표정이 바뀌면 눈만 깜빡 접혔다 펴진다. 눈을 감고 뜨는 것은 표정이 바뀐 게 아니다(사용자 2026-12-26 — 깜빡일 때마다 몸이 튀었다)
 *  - 부피가 그대로로 보이게 눌린 만큼 옆으로 퍼진다. 값은 끊기지 않고 늘 이어진다
 */
import { place, mul, type Mat4 } from "./voxel-gl";

/** 1초에 두 번 반쯤 출렁이고 0.6초쯤이면 잦아든다 */
const STIFF = 300, DAMP = 9;
/** 눌림(+)·늘어남(−)의 끝. 이보다 더 하면 얼굴이 뭉개진다 */
const LOW = -0.16, HIGH = 0.24;
/** 눈꺼풀이 정하는 표정: 깜빡임에도 지나간다 */
const LIDS = new Set(["sleep", "sleepy"]);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export interface Feel { /** 발 높이(세계) */ y: number; air: boolean; held: boolean; /** 걷는 정도 0~1 과 걸음 위상 */ walk: number; gait: number; /** 표정 이름 — 바뀌면 눈이 접혔다 펴진다 */ mood: string }
export class Bounce {
  private s = 0; private v = 0; private e = 1; private ev = 0; private y = NaN; private vy = 0; private was: Feel | null = null;
  /** 톡 건드렸다 */
  poke(k = 1) { this.v += 2.6 * k; }
  step(dt: number, f: Feel) {
    const p = this.was; this.was = { ...f }; if (!p || !(dt > 0)) { this.y = f.y; return; }
    // 한 번에 크게 옮겨진 것(자리를 바꿔 놓음)은 빠르기로 안 친다
    const raw = (f.y - this.y) / dt; this.y = f.y; const vy = Math.abs(raw) < 400 ? raw : 0, fell = Math.max(0, -this.vy); this.vy += (vy - this.vy) * Math.min(1, dt * 30);
    if (p.air && !f.air) this.v += clamp(1.4 + fell * 0.026, 1.4, 6); // 착지
    if (!p.held && f.held) this.v -= 3; else if (!p.air && f.air) this.v -= 1.2; // 들어 올림·박차고 오름
    if (p.mood !== f.mood && !LIDS.has(p.mood) && !LIDS.has(f.mood)) this.ev -= 9;
    const goal = f.held ? -0.05 : f.air ? -clamp(Math.abs(this.vy) * 0.0022, 0, 0.11) : 0.014 * f.walk * Math.sin(f.gait * 2);
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120); this.v += ((goal - this.s) * STIFF - this.v * DAMP) * h; this.s += this.v * h;
      if (this.s > HIGH) { this.s = HIGH; this.v = Math.min(0, this.v); } else if (this.s < LOW) { this.s = LOW; this.v = Math.max(0, this.v); }
      this.ev += ((1 - this.e) * 420 - this.ev * 17) * h; this.e = clamp(this.e + this.ev * h, 0.3, 1.18);
    }
  }
  /** 키·폭의 배율 */
  get tall() { return 1 - this.s; }
  get wide() { return 1 + this.s * 0.6; }
  /** 눈의 키(1 = 그대로) */
  get eye() { return this.e; }
  /** 아직 출렁이나 */
  get alive() { return Math.abs(this.s) > 0.002 || Math.abs(this.v) > 0.02 || Math.abs(this.e - 1) > 0.01; }
  /** 발밑(x, y, z)을 붙잡고 늘이는 틀. 몸·꼬리·입은 것·든 것 모두에 똑같이 곱한다 */
  frame(x: number, y: number, z: number): Mat4 { return mul(place(x, y, z, 0, 0, 0, [this.wide, this.tall, this.wide]), place(-x, -y, -z)); }
}
