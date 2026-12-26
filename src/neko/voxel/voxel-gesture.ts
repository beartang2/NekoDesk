/**
 * 활동 몸짓을 입체로(사용자 2026-12-26 — "활동들도 복셀에서는 3차원으로"): 엔진이 정한 앞발 자리·고개·몸 기울기(stage.cat.acting, 무대 px)를 catPose 가 받는 세계 크기로 옮긴다.
 * 몸이 향한 쪽이 엔진의 앞이다 — 네코 앞 d px 는 몸 앞 d·k 이고, 소품도 같은 셈으로 놓인다. 세수처럼 얼굴에 대는 발은 얼굴의 그 점을 따라간다.
 * 벽 타기는 뒷벽에 배를 대고 몸을 세운다. 값은 여기서 섞어, 활동이 갑자기 끝나도 발과 고개가 튀지 않는다
 */
import type { ActPaw, Acting } from "../engine/act-pose";
import type { Floor } from "./voxel-body";
import type { CatPose, Paw } from "./voxel-cat";

type V3 = [number, number, number];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), smooth = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
/** 발바닥에서 발의 가운데까지 · 화면 뒤쪽 발을 그림에서 올려 그린 만큼(S) */
const SOLE = 1.1, FAR_UP = 2;
/** 벽에 붙은 몸의 가운데는 서 있을 때보다 이만큼 앞(머리 쪽)이 발밑이다 · 벽에서 뜬 거리 · 벽을 볼 때의 고개 */
const HANG_UP = 17.5, WALL_GAP = 1, WALL_NOD = 1.1;
/** 벽을 짚는 네 발의 자리(앞 왼·앞 오·뒤 왼·뒤 오): 발밑에서 [옆, 위(머리 쪽)] */
const GRIP = [[-7.6, 9], [7.6, 9], [-6.4, -9.5], [6.4, -9.5]];
/** 벽을 타려고 서는 자리(다닐 수 있는 뒤 끝에서) · 그 자리 양옆에 비어 있어야 할 폭 */
export const WALL_STAND = 10, WALL_GIRTH = 10;

/** 얼굴의 점(가운데에서 [앞, 아래], S)을 머리 틀의 겉면 자리로. 볼은 옆, 코와 입은 가운데, 턱 끝보다 아래면 턱 밑이다. 위아래는 짧은 앞발이 닿는 눈 밑까지로 줄인다. side = 그 앞발의 쪽 */
export function facePoint([f, d]: readonly [number, number], side: number): V3 {
  const under = smooth((d - 22) / 8), out = (1 - clamp((f - 3) / 17, 0, 1)) * (1 - smooth((d - 6) / 12)); return [side * (1 + 5 * out), 16.4 - 0.185 * d - 0.6 * under, 17.4 - 4.4 * under];
}
/** 벽에서 가구에 안 가린 가장 가까운 자리 */
export function wallSpot(x: number, floor: Floor): number {
  const deep = floor.back + WALL_STAND + 6, blocks = floor.solids.filter((s) => s.z - s.hz < deep).map((s) => [s.x - s.hw - WALL_GIRTH, s.x + s.hw + WALL_GIRTH]), free = (v: number) => Math.abs(v) <= floor.half + 0.01 && blocks.every(([a, b]) => v <= a + 0.01 || v >= b - 0.01); if (free(x)) return x;
  return blocks.flat().filter(free).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0] ?? x;
}

/** 이번 장의 몸 */
export interface Shape { /** 세계/px */ k: number; /** 엔진의 S(px) */ S: number; /** 엔진이 보는 쪽 */ turn: number; sit: number; /** 다리 길이 차이 */ lift: number; /** 양 발 사이의 반 */ stance: number; /** 고개를 끄덕이는 대신 옆으로 갸웃한다 */ roll: boolean }
interface Hand { at: V3; k: number; head: boolean }

export class Gesture {
  private hands: [Hand, Hand] = [0, 1].map(() => ({ at: [0, SOLE, 8] as V3, k: 0, head: false })) as [Hand, Hand]; private near = 0;
  private v = { tip: 0, drop: 0, forth: 0, ahead: 0, up: 0, nod: 0, roll: 0, busy: 0 }; private feet = [0, 0, 0, 0]; private high: number | null = null;
  /** 벽에 붙은 정도 0~1 */ climb = 0;

  step(dt: number, a: Acting | null, s: Shape) {
    const e = (rate: number) => 1 - Math.exp(-dt * rate), { v } = this, side = (i: number) => (i ? 1 : -1); if (this.hands.every((h) => h.k < 0.05) && this.climb < 0.01) this.near = s.turn < 0 ? 1 : 0; // 화면 쪽 앞발. 드는 동안에는 바꾸지 않는다
    [0, 1].forEach((i) => {
      const h = this.hands[i], p: ActPaw | null | undefined = i === this.near ? a?.near : a?.far; h.k += ((p?.w ?? 0) - h.k) * e(p ? 26 : 10); if (h.k < 0.004) h.k = 0; if (!p) return;
      const to: V3 = p.face ? facePoint(p.face, side(i)) : [side(i) * s.stance * 0.75, Math.max(SOLE, (p.at[1] - (i === this.near ? 0 : FAR_UP * s.S)) * s.k), p.at[0] * s.k], jump = h.k < 0.12 || h.head !== !!p.face; h.head = !!p.face; h.at = h.at.map((q, n) => q + (to[n] - q) * (jump ? 1 : e(26))) as V3;
    });
    const washing = Math.max(...this.hands.map((h) => (h.head ? h.k : 0))), tip = a && !a.wall ? a.tilt : 0, nod = a && !a.wall && !s.roll ? a.nod : 0, floor = 3.4 + s.lift - 10.8 * Math.abs(Math.sin(tip)); // 몸통이 바닥을 안 뚫을 만큼만 낮춘다
    const drop = a ? Math.min(a.drop * s.k * (1 - s.sit), floor) : 0, dip = nod + 0.24 * washing, reach = washing > 0.01 ? 0.45 : 1, chin = 12 + s.lift - 0.6 * Math.cos(dip) - 11 * Math.sin(dip) - Math.max(0, drop) - 9 * Math.max(0, Math.sin(tip)) - 2.4;
    const want = { tip, drop, forth: a ? clamp(a.lean * s.k, -4, 4.5) : 0, ahead: a && !a.wall ? clamp(a.head[0] * s.k * reach, -3, 7.5) : 0, up: a && !a.wall ? Math.max(a.head[1] * s.k * reach, -Math.max(0, chin)) : 0, nod: dip, roll: a && s.roll ? a.nod : 0, busy: a && !a.wall ? 1 : 0 };
    for (const q of Object.keys(want) as (keyof typeof want)[]) { v[q] += (want[q] - v[q]) * e(a ? 18 : 9); if (Math.abs(v[q]) < 1e-3 && !want[q]) v[q] = 0; }
    const w = a?.wall; if (w) { this.climb = Math.max(w.k, this.climb - dt * 4); this.high = w.up * s.k; const N = this.near, to = [w.feet[N ? 1 : 3], w.feet[N ? 3 : 1], w.feet[N ? 0 : 2], w.feet[N ? 2 : 0]]; this.feet = this.feet.map((q, i) => q + (clamp(to[i] * s.k, -4, 6) - q) * e(24)); }
    else { this.climb += (0 - this.climb) * e(9); this.high = null; if (this.climb < 0.004) this.climb = 0; }
  }
  /** catPose 에 얹을 것. pitch = 시선이 정한 고개: 소품을 볼 때는 고개를 덜 숙이고 눈으로 본다(얼굴이 가려지지 않게) */
  pose(pitch: number): Pick<CatPose, "paws" | "sway" | "bow" | "roll" | "pitch"> {
    const { v, climb } = this, moved = v.tip || v.drop || v.forth, grip = (i: number): Paw => ({ at: [GRIP[i][0], SOLE, GRIP[i][1] + this.feet[i]], k: climb, head: false }); return { paws: climb ? GRIP.map((_, i) => grip(i)) : this.hands.map((h): Paw | null => (h.k ? h : null)), ...(moved ? { sway: { tip: v.tip, drop: v.drop, forth: v.forth } } : {}), bow: [v.ahead, v.up], roll: v.roll, pitch: pitch * (1 - climb) * (1 - 0.55 * v.busy) - v.nod - WALL_NOD * climb };
  }
  /** 몸이 선 각(0 바닥 ~ 90도 벽) */
  get rear(): number { return (this.climb * Math.PI) / 2; }
  /** 발밑의 높이: 붙어 있는 동안은 벽에서, 떨어지면 엔진의 높이로 이어진다 */
  raise(lift: number): number { return (this.high ?? lift) + HANG_UP * this.climb; }
  /** 발밑의 앞뒤 자리: 몸이 서는 만큼 벽에 다가간다(얼굴이 벽을 안 뚫는다) */
  depth(z: number): number { return this.climb ? WALL_GAP + (z - WALL_GAP) * Math.cos(this.rear) : z; }
}
