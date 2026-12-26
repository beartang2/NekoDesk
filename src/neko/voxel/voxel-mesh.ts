/** 블록 칸 → 그릴 면. 드러난 면만 모으고, 구석의 그늘(AO)을 꼭짓점에 구워 넣는다 — 그림자 지도 없이도 블록이 도드라져 폰 GPU 가 덜 든다 */
import type { Cell, Grid } from "./voxel-grid";

/** 꼭짓점 하나 = 자리 3 · 면 방향 3 · 색 4(0~1, 비침) · 그늘 1(2 = 스스로 빛남, HAIR = 그늘 없이 밝고 그림자를 안 드리운다) */
export const STRIDE = 11;
/** 블록보다 가는 것(수염): 화면에서 1px 이 안 돼, 그림자를 드리우면 바닥에서 점으로 부서져 움직일 때마다 깜빡인다(사용자 2026-12-26) */
export const HAIR = 1.3;
export interface MeshData { v: Float32Array; i: Uint32Array; /** 비치는 면이 있나(뒤에 그린다) */ sheer: boolean; /** 색 대신 이 그림을 입힌다(색 칸의 앞 둘이 그림의 가로·세로 자리). 그늘은 안 진다 */ pic?: HTMLCanvasElement }

const DIRS: readonly [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** 면마다 네 꼭짓점(0/1)과 그 면 안의 두 방향 */
const FACES = DIRS.map((d) => {
  const a = d.findIndex((v) => v !== 0), u = (a + 1) % 3, w = (a + 2) % 3, up = d[a] > 0;
  return { d, u, w, q: ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([s, t]) => { const v = [0, 0, 0]; v[a] = up ? 1 : 0; v[u] = up ? s : t; v[w] = up ? t : s; return v; }) };
});
const AO = [0.7, 0.82, 0.92, 1];
/** 칸마다 아주 조금 다른 밝기: 넓은 면이 플라스틱 판처럼 안 보이게 */
const grain = (i: number, j: number, k: number) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return 1 + (v - Math.floor(v) - 0.5) * 0.035; };

/** 여러 덩이를 하나로 합쳐 담는 그릇 */
export class MeshBuilder {
  private v: number[] = []; private i: number[] = []; private sheer = false;
  /** 그림 한 장을 네모에 붙인다(왼쪽 아래부터 시계 반대 방향, 앞이 +z) */
  picture(pts: readonly (readonly number[])[], pic: HTMLCanvasElement): MeshData { [[0, 1], [1, 1], [1, 0], [0, 0]].forEach(([u, v], q) => this.v.push(pts[q][0], pts[q][1], pts[q][2], 0, 0, 1, u, v, 0, 1, 2)); this.i.push(0, 1, 2, 0, 2, 3); return { ...this.done(), pic }; }
  quad(pts: readonly (readonly number[])[], n: readonly number[], c: readonly number[], a: number | readonly number[] = 1, lit: number | readonly number[] = 1) {
    const at = this.v.length / STRIDE, A = typeof a === "number" ? [a, a, a, a] : a, L = typeof lit === "number" ? [lit, lit, lit, lit] : lit;
    pts.forEach((p, q) => this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0] / 255, c[1] / 255, c[2] / 255, A[q], L[q]));
    // 그늘이 어긋난 대각선으로 접히지 않게 밝은 쪽으로 가른다
    if (L[0] + L[2] >= L[1] + L[3]) this.i.push(at, at + 1, at + 2, at, at + 2, at + 3); else this.i.push(at + 1, at + 2, at + 3, at + 1, at + 3, at);
    if (A.some((v) => v < 1)) this.sheer = true;
    return this;
  }
  /** plain = 칸마다 다른 밝기를 안 섞는다(깔끔한 한 색 — 물건) */
  grid(g: Grid, off: readonly [number, number, number] = [0, 0, 0], plain = false) {
    const s = g.s, ctor = g.constructor as typeof Grid, hard = (i: number, j: number, k: number) => { const c = g.get(i, j, k); return !!c && c.a === 1; };
    for (const [key, cell] of g.cells) {
      const [i, j, k] = ctor.at(key), m = plain ? 1 : grain(i, j, k), c = cell.c.map((v) => Math.min(255, v * m));
      for (const f of FACES) {
        const n: Cell | undefined = g.get(i + f.d[0], j + f.d[1], k + f.d[2]);
        if (n && (n.a === 1 || cell.a < 1)) continue;
        const ao = cell.e ? 2 : f.q.map((q) => { const A = [f.d[0], f.d[1], f.d[2]], B = [...A], C = [...A], su = q[f.u] ? 1 : -1, sw = q[f.w] ? 1 : -1; A[f.u] += su; B[f.w] += sw; C[f.u] += su; C[f.w] += sw; const a = hard(i + A[0], j + A[1], k + A[2]), b = hard(i + B[0], j + B[1], k + B[2]); return AO[a && b ? 0 : 3 - +a - +b - +hard(i + C[0], j + C[1], k + C[2])]; });
        this.quad(f.q.map((q) => [(i + q[0]) * s + off[0], (j + q[1]) * s + off[1], (k + q[2]) * s + off[2]]), f.d, c, cell.a, ao);
      }
    }
    return this;
  }
  /** 두 점을 잇는 가는 막대(수염처럼 블록보다 가는 것) */
  rod(a: readonly number[], b: readonly number[], w: number, c: readonly number[]) {
    const h = w / 2, up = [0, h, 0], z = [0, 0, h], P = (p: readonly number[], u: number, v: number) => [p[0] + up[0] * u, p[1] + up[1] * u, p[2] + z[2] * v];
    ([[[1, 1], [1, -1], [0, 1, 0]], [[-1, -1], [-1, 1], [0, -1, 0]], [[-1, 1], [1, 1], [0, 0, 1]], [[1, -1], [-1, -1], [0, 0, -1]]] as const).forEach(([p, q, n]) => this.quad([P(a, p[0], p[1]), P(b, p[0], p[1]), P(b, q[0], q[1]), P(a, q[0], q[1])], n, c, 1, HAIR));
    return this;
  }
  /** 가운데가 진하고 가장자리로 사라지는 원(바닥 그림자·빛무리) */
  disc(c: readonly number[], a: number, seg = 28) {
    for (let q = 0; q < seg; q++) { const at = this.v.length / STRIDE, A = (q / seg) * Math.PI * 2, B = ((q + 1) / seg) * Math.PI * 2; for (const [x, y, al] of [[0, 0, a], [Math.cos(A), Math.sin(A), 0], [Math.cos(B), Math.sin(B), 0]]) this.v.push(x, y, 0, 0, 0, 1, c[0] / 255, c[1] / 255, c[2] / 255, al, 2); this.i.push(at, at + 1, at + 2); }
    this.sheer = true; return this;
  }
  done(): MeshData { return { v: new Float32Array(this.v), i: new Uint32Array(this.i), sheer: this.sheer }; }
}
/** 덩어리 여럿을 하나로 */
export function joined(list: readonly MeshData[]): MeshData {
  const v = new Float32Array(list.reduce((n, m) => n + m.v.length, 0)), i = new Uint32Array(list.reduce((n, m) => n + m.i.length, 0)); let a = 0, b = 0;
  for (const m of list) { v.set(m.v, a); m.i.forEach((q, n) => { i[b + n] = q + a / STRIDE; }); a += m.v.length; b += m.i.length; }
  return { v, i, sheer: list.some((m) => m.sheer) };
}
export const meshOf = (g: Grid, plain = false): MeshData => new MeshBuilder().grid(g, undefined, plain).done();
