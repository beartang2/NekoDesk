/** 블록 알갱이: 연기, 별 부스러기, 빠진 깃털, 터진 풍선 조각. 날다가 느려지고 작아지며 사라진다. 움직임 줄이기에서는 부르는 쪽이 안 뿌린다 */
import { place, type GpuMesh } from "../../voxel/voxel-gl";
import type { RGB, V3 } from "../../voxel/voxel-room";
import type { Frame } from "./frame";

export interface Grain { p: V3; /** 처음 빠르기(초마다) */ v: V3; c: RGB; size: number; /** 사는 시간(초) */ life: number; /** 위로 뜨는 힘(음수면 떨어진다) */ lift: number; /** 납작하게 흔들리며 내려온다(깃털) */ flat?: boolean }
/** 한꺼번에 떠 있을 수 있는 수. 넘으면 오래된 것부터 버린다 */
const MOST = 140;

export class Dust {
  private grains: (Grain & { t: number; turn: number })[] = []; private clocks = new Map<string, number>();
  /** cube = 그 색의 단위 블록 */
  constructor(private cube: (c: RGB) => GpuMesh) {}
  get count(): number { return this.grains.length; }
  /** every 초마다 한 번 참. key 마다 따로 센다 */
  due(key: string, dt: number, every: number): boolean { const t = (this.clocks.get(key) ?? 0) + dt, now = t >= every; this.clocks.set(key, now ? 0 : t); return now; }
  add(g: Grain) { this.grains.push({ ...g, t: 0, turn: Math.random() * 6 }); if (this.grains.length > MOST) this.grains.shift(); }
  /** 한 점(반지름 r 의 껍질)에서 사방으로 n 개 */
  burst(p: V3, n: number, colors: readonly RGB[], speed: number, size: number, r = 0) {
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.4, d: V3 = [Math.cos(a) * q, y, Math.sin(a) * q], k = speed * (0.7 + 0.5 * Math.random());
      this.add({ p: p.map((v, j) => v + d[j] * r) as V3, v: d.map((v) => v * k) as V3, c: colors[i % colors.length], size: size * (0.7 + 0.5 * Math.random()), life: 0.4 + 0.35 * Math.random(), lift: -34 });
    }
  }
  draw(f: Frame) {
    const slow = Math.exp(-f.dt * 2.6);
    this.grains = this.grains.filter((g) => {
      g.t += f.dt; const left = 1 - g.t / g.life; if (left <= 0) return false; g.v = [g.v[0] * slow, g.v[1] * slow + g.lift * f.dt, g.v[2] * slow]; g.p = g.p.map((v, i) => v + g.v[i] * f.dt) as V3; if (g.p[1] < 0.5) g.p[1] = 0.5;
      const s = g.size * Math.min(1, left * 2.2), a = g.turn + g.t * 4; f.out.push({ mesh: this.cube(g.c), m: g.flat ? place(...g.p, a, 0.5 * Math.sin(a * 1.7), 0, [s * 0.8, s * 0.25, s * 1.7]) : place(...g.p, a, a * 0.7, 0, s) }); return true;
    });
    if (this.grains.length) f.moving = true;
  }
}
