/**
 * 물건을 깔끔하게 추상화해 쌓는다(사용자 2026-12-26 — "무슨 물건인지는 알아보겠는데 귀엽고 지저분하지 않은"). 블록이 커서(한 변 약 3칸) 도형을 곧이곧대로
 * 채우면 벽이 뚫리고 손잡이가 뭉개진다. 그래서 채우는 대신 도형마다 블록 몇 개 짜리인지 정해 놓고 놓는다:
 *  - 가운데 것은 몸통과 짝·홀이 같아 좌우가 똑같다. 마주 보는 짝은 떨어져 있던 만큼 틈이 남는다
 *  - 겉면은 넓고 평평하고, 둥근 것은 모서리만 한 단 깎는다. 세 쪽이 다 큰 공만 더 깎는다
 *  - 파내도 벽이 있던 쪽엔 벽이 한 칸 남고, 뚫려 있던 쪽은 끝까지 뚫린다. 고리는 구멍이 보일 만큼 크다
 *  - 겉에 붙인 작은 것은 몸통에 파묻히거나 떨어져 뜨지 않는다
 */
import { rgbFor } from "../engine/gift-shape";
import { Grid, family, type Cell, type Chunk } from "./voxel-grid";
import type { VoxelBase, VoxelPart, VoxelShape } from "./voxel-shape";

type V3 = [number, number, number];
/** 2D 그림의 윤곽을 세운 것(voxel-flat). in = 그 자리가 윤곽 안인가. spin = 세로축으로 돌려 깎는다 */
export type Slab = VoxelBase & { t: "slab"; w: number; h: number; d: number; in: (x: number, y: number) => boolean; spin?: true };
/** 몸통 겉에 칠한 것(눈·무늬). all = 둘레를 감는 띠, bump = 한 칸 도드라진다 */
export type Paint = VoxelBase & { t: "paint"; w: number; h: number; in: (x: number, y: number) => boolean; on: "front" | "both" | "all"; bump?: true };
export type NeatPart = VoxelPart | Slab | Paint;
/** 블록 자리 [시작, 끝) 셋 */
interface Span { lo: V3; hi: V3 }
/** 도형의 진짜 테두리(칸) */
function extent(p: NeatPart): Span {
  if (p.t === "bar") return { lo: [Math.min(p.x, p.x2) - p.r, Math.min(p.y, p.y2) - p.r, Math.min(p.z, p.z2) - p.r], hi: [Math.max(p.x, p.x2) + p.r, Math.max(p.y, p.y2) + p.r, Math.max(p.z, p.z2) + p.r] };
  const h: V3 = p.t === "box" || p.t === "slab" ? [p.w / 2, p.h / 2, p.d / 2] : p.t === "paint" ? [p.w / 2, p.h / 2, 0.1] : p.t === "ball" ? [p.rx, p.ry, p.rz] : p.t === "cone" ? [Math.max(p.r, p.r2), p.h / 2, Math.max(p.r, p.r2)] : (["x", "y", "z"].map((a) => (a === p.axis ? p.len / 2 : p.r)) as V3);
  return { lo: [p.x - h[0], p.y - h[1], p.z - h[2]], hi: [p.x + h[0], p.y + h[1], p.z + h[2]] };
}
const NEAR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const, id = Grid.key;
const volume = (e: Span) => [0, 1, 2].reduce((n, a) => n * Math.max(0.1, e.hi[a] - e.lo[a]), 1);

/** 형식대로 적은 모양 → 블록 덩어리들(gridOf 와 같은 꼴). s = 블록 한 변 */
export function neatOf(shape: { parts: NeatPart[]; glow?: VoxelShape["glow"] }, s: number): Chunk[] {
  const parts = shape.parts, box = parts.map(extent), solid = parts.map((_, i) => i).filter((i) => !parts[i].cut && parts[i].t !== "paint"); if (!solid.length) return [];
  // 몸통: 가운데 놓인 것 가운데 가장 큰 것. 좌우·앞뒤의 짝·홀을 이것이 정한다
  const mids = solid.filter((i) => !parts[i].mv && !parts[i].mirror && Math.abs(box[i].lo[0] + box[i].hi[0]) < s), main = (mids.length ? mids : solid).reduce((a, b) => (volume(box[b]) > volume(box[a]) ? b : a)), count = (w: number) => Math.max(1, Math.round(w / s));
  const odd: V3 = [0, 1, 2].map((a) => (a === 1 ? 0 : count(box[main].hi[a] - box[main].lo[a]) % 2)) as V3, off = odd.map((o) => o / 2);
  // 파낸 것이 뚫고 지나가는 도형(고리·손잡이)은 벽·구멍·벽, 적어도 세 칸
  const least: V3[] = parts.map(() => [1, 1, 1]), host = parts.map((p, i) => { if (!p.cut) return -1; const m = [0, 1, 2].map((a) => (box[i].lo[a] + box[i].hi[a]) / 2); return solid.filter((q) => q < i && !!parts[q].mirror === !!p.mirror && m.every((v, a) => v > box[q].lo[a] - 0.5 * s && v < box[q].hi[a] + 0.5 * s)).reduce((a, b) => (a < 0 || volume(box[b]) < volume(box[a]) ? b : a), -1); });
  const walled = (i: number, a: number): [boolean, boolean] => [box[i].lo[a] > box[host[i]].lo[a] + 0.2, box[i].hi[a] < box[host[i]].hi[a] - 0.2];
  parts.forEach((p, i) => { if (host[i] >= 0) for (let a = 0; a < 3; a++) { const [u, v] = walled(i, a); if (u && v) least[host[i]][a] = 3; } if (p.t === "tube" && p.hole) for (let a = 0; a < 3; a++) if ("xyz"[a] !== p.axis) least[i][a] = 3; });
  /** 한 축의 블록 자리. 오른쪽(+)에서 재고 왼쪽은 뒤집는다 — 반올림 때문에 짝이 어긋나지 않게 */
  const place = (lo: number, hi: number, a: number, min: number): [number, number] => {
    if (a === 1) { const y0 = Math.max(0, Math.round(lo / s)); return hi - lo < s && min < 2 ? [Math.max(0, Math.floor((lo + hi) / 2 / s)), Math.max(0, Math.floor((lo + hi) / 2 / s)) + 1] : [y0, Math.max(y0 + min, Math.round(hi / s))]; }
    const c = (lo + hi) / 2; if (c < -1e-6) { const [u, v] = place(-hi, -lo, a, min); return [odd[a] - v, odd[a] - u]; }
    if (c < 0.3 * s) { const w = (hi - lo) / s; let n = Math.max(min, Math.round(w)); if (n % 2 !== odd[a]) n = w > n || n <= min ? n + 1 : n - 1; return [(odd[a] - n) / 2, (odd[a] + n) / 2]; }
    if (hi - lo < s && min < 2) { const u = Math.floor(c / s + off[a]); return [u, u + 1]; }
    const u = Math.round(lo / s + off[a]); return [u, Math.max(u + min, Math.round(hi / s + off[a]))];
  };
  const spans = parts.map((p, i): Span => {
    const e = box[i], q = [0, 1, 2].map((a) => place(e.lo[a], e.hi[a], a, least[i][a])), r: Span = { lo: q.map((v) => v[0]) as V3, hi: q.map((v) => v[1]) as V3 };
    // 떨어져 있던 짝은 붙지 않는다
    if (p.mirror && Math.abs(p.x) > 0.01) { const right = p.x > 0, gap = right ? e.lo[0] : -e.hi[0], at = right ? r.lo[0] : odd[0] - r.hi[0]; if (gap > 0.25 && at < 1) { const d = right ? 1 - at : at - 1; r.lo[0] += d; r.hi[0] += d; } }
    return r;
  });
  // 고리·손잡이가 몸통에 걸쳐 있으면 구멍이 보일 만큼(두 칸) 밖으로
  parts.forEach((p, i) => {
    if (p.cut || i === main || !least[i].some((v) => v === 3)) return; const m = spans[main], r = spans[i];
    for (const a of [0, 2]) { if (least[i][a] !== 3) continue; const right = r.hi[a] - m.hi[a], left = m.lo[a] - r.lo[a], out = Math.max(right, left); if (out < 1 || out >= 2) continue; const d = right >= left ? 1 : -1; r.lo[a] += d; r.hi[a] += d; parts.forEach((_, q) => { if (host[q] === i) { spans[q].lo[a] += d; spans[q].hi[a] += d; } }); }
  });
  parts.forEach((p, i) => {
    if (host[i] < 0) return; const r = spans[i], h = spans[host[i]];
    for (let a = 0; a < 3; a++) { const [u, v] = walled(i, a); r.lo[a] = u ? Math.max(r.lo[a], h.lo[a] + 1) : Math.min(r.lo[a], h.lo[a]); r.hi[a] = v ? Math.min(r.hi[a], h.hi[a] - 1) : Math.max(r.hi[a], h.hi[a]); if (r.hi[a] <= r.lo[a] && h.hi[a] - h.lo[a] >= 3) { r.lo[a] = Math.min(Math.max(r.lo[a], h.lo[a] + 1), h.hi[a] - 2); r.hi[a] = r.lo[a] + 1; } }
  });
  // 파낸 자리에 담은 것은 벽을 안 뚫는다
  parts.forEach((p, i) => { if (p.cut || p.t === "paint") return; for (let q = 0; q < i; q++) if (parts[q].cut && host[q] >= 0 && [0, 2].every((a) => box[i].lo[a] > box[q].lo[a] - 0.5 && box[i].hi[a] < box[q].hi[a] + 0.5) && box[i].lo[1] > box[q].lo[1] - 0.5) for (const a of [0, 1, 2]) { spans[i].lo[a] = Math.max(spans[i].lo[a], spans[q].lo[a]); if (a !== 1) spans[i].hi[a] = Math.min(spans[i].hi[a], spans[q].hi[a]); spans[i].hi[a] = Math.max(spans[i].hi[a], spans[i].lo[a] + 1); } });

  /** 도형 하나가 차지하는 블록들 */
  const cellsOf = (p: NeatPart, { lo, hi }: Span): V3[] => {
    const out: V3[] = [], n = lo.map((v, a) => hi[a] - v), each = (f: (i: number, j: number, k: number) => boolean) => { for (let i = lo[0]; i < hi[0]; i++) for (let j = lo[1]; j < hi[1]; j++) for (let k = lo[2]; k < hi[2]; k++) if (f(i, j, k)) out.push([i, j, k]); };
    const edge = (v: number, a: number, r: number) => Math.max(0, r - Math.min(v - lo[a], hi[a] - 1 - v)), step = (m: number) => (m < 5 ? 0 : m < 12 ? 1 : 2);
    /** 모서리를 계단으로 r 단 깎는다. 얇은 쪽(두 칸 아래)은 안 깎는다 */
    const soft = (r: number, axes: readonly number[]) => { const A = axes.filter((a) => n[a] > 2); return (i: number, j: number, k: number) => !r || A.reduce((t, a) => t + edge([i, j, k][a], a, r), 0) <= r; };
    if (p.t === "slab" || p.t === "paint") {
      // 윤곽은 칸 하나에 열여섯 점을 찍어 절반 가까이 차면 채운다. 제 테두리에 맞춰 늘여 재므로 좌우가 어긋나지 않는다
      const on = (i: number, j: number) => { let hit = 0; for (let u = 0; u < 4; u++) for (let v = 0; v < 4; v++) if (p.in(p.x + ((i + (u + 0.5) / 4 - lo[0]) / n[0] - 0.5) * p.w, p.y + ((j + (v + 0.5) / 4 - lo[1]) / n[1] - 0.5) * p.h)) hit++; return hit >= 7; };
      for (let j = lo[1]; j < hi[1]; j++) { const row: number[] = []; for (let i = lo[0]; i < hi[0]; i++) if (on(i, j)) row.push(i); if (!row.length) continue; const a = row[0], b = row[row.length - 1] + 1, m = b - a, r = step(m); if (p.t === "slab" && p.spin) { const z0 = Math.round((lo[2] + hi[2] - m) / 2); for (let i = a; i < b; i++) for (let k = 0; k < m; k++) if (Math.max(0, r - Math.min(i - a, b - 1 - i)) + Math.max(0, r - Math.min(k, m - 1 - k)) <= r) out.push([i, j, z0 + k]); } else for (const i of row) for (let k = lo[2]; k < hi[2]; k++) out.push([i, j, k]); }
      if (!out.length) out.push([Math.floor((lo[0] + hi[0]) / 2), Math.floor((lo[1] + hi[1]) / 2), lo[2]]);
    } else if (p.t === "box") { const wide = [...n].sort((a, b) => b - a)[1]; each(soft((p.rad ?? 0) > s * 0.4 ? step(wide) : 0, [0, 1, 2])); }
    else if (p.t === "ball") { const wide = [...n].sort((a, b) => b - a)[1]; each(soft(Math.min(...n) >= 7 ? Math.max(2, Math.round(Math.min(...n) / 4)) : step(wide), [0, 1, 2])); } // 세 쪽이 다 큰 공은 한 단 더(안 그러면 정면에서 통으로 보인다)
    else if (p.t === "tube") {
      const ax = "xyz".indexOf(p.axis), cross = [0, 1, 2].filter((a) => a !== ax), round = soft(step(Math.min(n[cross[0]], n[cross[1]])), cross), hole = p.hole ? cross.map((a) => Math.max(1, Math.round((n[a] * p.hole!) / p.r) - ((Math.round((n[a] * p.hole!) / p.r) - n[a]) % 2 ? 1 : 0))) : null;
      each((i, j, k) => { if (!round(i, j, k)) return false; if (!hole) return true; const at = [i, j, k]; return !cross.every((a, q) => { const wall = Math.max(1, Math.floor((n[a] - hole[q]) / 2)); return at[a] >= lo[a] + wall && at[a] < hi[a] - wall; }); });
    } else if (p.t === "cone") {
      const big = Math.max(p.r, p.r2), N = Math.min(n[0], n[2]);
      for (let j = lo[1]; j < hi[1]; j++) { const t = (j + 0.5 - lo[1]) / n[1]; let m = Math.max(1, Math.round((N * (p.r + (p.r2 - p.r) * t)) / big)); if ((N - m) % 2) m = m > 1 ? m - 1 : m + 1; const cut = (N - Math.min(N, m)) / 2, r = step(m); for (let i = lo[0] + cut; i < hi[0] - cut; i++) for (let k = lo[2] + cut; k < hi[2] - cut; k++) if (Math.max(0, r - Math.min(i - lo[0] - cut, hi[0] - cut - 1 - i)) + Math.max(0, r - Math.min(k - lo[2] - cut, hi[2] - cut - 1 - k)) <= r) out.push([i, j, k]); }
    } else {
      // 막대: 굵기만큼의 도막을 면이 맞닿게 한 칸씩 옮겨 간다(모서리만 닿아 끊겨 보이지 않게)
      const w = Math.max(1, Math.round((p.r * 2) / s)), on = new Set<number>(), end = (q: V3): V3 => [0, 1, 2].map((a) => { const t = (a === 0 && p.t === "bar" ? q[0] : q[a]) / s + off[a] - w / 2; return a === 1 ? Math.max(0, Math.round(t)) : Math.round(t + (t < 0 ? 1e-6 : -1e-6)); }) as V3, A = end([p.x, p.y, p.z]), B = end([p.x2, p.y2, p.z2]).map((v, q) => { const d = [p.x2 - p.x, p.y2 - p.y, p.z2 - p.z].map(Math.abs); return d[q] < s * 0.9 && d[q] < Math.max(...d) ? A[q] : v; }), at = [...A] as V3, D = B.map((v, a) => v - A[a]);
      for (let guard = 0; guard < 99; guard++) {
        for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) for (let k = 0; k < w; k++) { const q = id(at[0] + i, at[1] + j, at[2] + k); if (!on.has(q)) { on.add(q); out.push([at[0] + i, at[1] + j, at[2] + k]); } }
        let go = -1, worst = Infinity; D.forEach((d, a) => { if (!d || at[a] === B[a]) return; const t = (Math.abs(at[a] - A[a]) + 0.5) / Math.abs(d); if (t < worst) { worst = t; go = a; } }); if (go < 0) break; at[go] += Math.sign(D[go]);
      }
    }
    return out;
  };

  const still = new Grid(s), out: Chunk[] = [{ grid: still, axis: [0, 0, 0] }], put = parts.map((p, i) => cellsOf(p, spans[i])), spread = (c: V3[], p: NeatPart): V3[] => (p.mirror ? [...c, ...c.map(([i, j, k]): V3 => [odd[0] - 1 - i, j, k])] : c);
  const taken = parts.map((p, i) => new Set(p.cut || p.t === "paint" ? [] : spread(put[i], p).map((c) => id(...c)))), M = spans[main];
  parts.forEach((p, i) => {
    let c = put[i]; if (!c.length) return;
    const cell: Cell = { c: rgbFor(p.c), a: p.a ?? 1, e: !!shape.glow && family(p.c) === family(shape.glow), q: i, ...(p.m ? { m: p.m } : {}) };
    if (p.t === "paint") {
      const face = (x: number, y: number, dir: 1 | -1) => { for (let k = 24 * dir; k !== -25 * dir; k -= dir) if (still.get(x, y, k)) return k; return null; };
      for (const [x, y] of spread(c, p)) { if (p.on === "all") { for (let k = -24; k < 24; k++) if (still.get(x, y, k)) still.set(x, y, k, cell); continue; } for (const dir of p.on === "both" ? ([1, -1] as const) : ([1] as const)) { const k = face(x, y, dir); if (k !== null) still.set(x, y, p.bump ? k + dir : k, cell); } }
      return;
    }
    if (!p.cut && i !== main && volume(box[i]) < volume(box[main]) * 0.5) {
      // 작은 것: 파묻혔으면 나올 때까지, 떠 있으면 닿을 때까지 몸통에서 먼 쪽·가까운 쪽으로 옮긴다
      const others = new Set<number>(); taken.forEach((t, q) => { if (q !== i) t.forEach((k) => others.add(k)); });
      const r = spans[i], far = [0, 1, 2].map((a) => ((r.lo[a] + r.hi[a]) / 2 - (M.lo[a] + M.hi[a]) / 2) / Math.max(1, (M.hi[a] - M.lo[a]) / 2)), out = [0, 1, 2].map((q) => Math.max(box[i].hi[q] - box[main].hi[q], box[main].lo[q] - box[i].lo[q])), most = out.indexOf(Math.max(...out)), pokes = out[most] > s * 0.25, a = pokes ? most : far.reduce((b, v, q) => (Math.abs(v) > Math.abs(far[b]) ? q : b), 0), dir = far[a] < 0 ? -1 : 1, beyond = (l: V3[]) => !pokes || l.some((q) => (dir > 0 ? q[a] >= M.hi[a] : q[a] < M.lo[a])), shift = (d: number) => c.map((q): V3 => { const v = [...q] as V3; v[a] += d * dir; return v; });
      const shows = (l: V3[]) => l.some((q) => NEAR.some(([x, y, z]) => { const n = still.get(q[0] + x, q[1] + y, q[2] + z); return (!n || n.a < 1 || n.m === "glass") && (x || y || z) && !(n && n.m !== "glass" && n.a === 1); }) && NEAR.some((d) => d[a] === dir && !still.get(q[0] + d[0], q[1] + d[1], q[2] + d[2])));
      const touches = (l: V3[]) => !others.size || l.some((q) => others.has(id(...q)) || NEAR.some(([x, y, z]) => others.has(id(q[0] + x, q[1] + y, q[2] + z)))), sheer = [...still.cells.values()].some((n) => n.a < 1 || n.m === "glass");
      const best = [0, 1, 2, 3].map(shift).find((l) => (sheer || shows(l)) && beyond(l) && touches(l)) ?? [-1, -2].map(shift).find((l) => l.every((q) => q[1] >= 0) && touches(l) && shows(l)); if (best) { c = best; taken[i] = new Set(spread(c, p).map((q) => id(...q))); }
    }
    if (!p.mv || p.cut) { for (const q of spread(c, p)) still.set(...q, p.cut ? null : cell); return; }
    for (const flip of p.mirror ? [false, true] : [false]) {
      const g = new Grid(s), l = flip ? c.map(([x, y, z]): V3 => [odd[0] - 1 - x, y, z]) : c, lo = [0, 1, 2].map((a) => Math.min(...l.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...l.map((q) => q[a])) + 1), mid = lo.map((v, a) => ((v + hi[a]) / 2) * s), e = box[i], was = e.lo.map((v, a) => (v + e.hi[a]) / 2);
      l.forEach((q) => g.set(...q, cell));
      // 축: 적어 온 자리가 도형 가운데쯤이면 블록 가운데로(안 그러면 돌 때 비틀거린다)
      const ax = [p.ax, p.ay, p.az].map((v, a) => { if (v === undefined) return a === 1 && p.mv === "swing" ? hi[1] * s : mid[a]; if (Math.abs(v - was[a]) < s * 0.6) return mid[a]; return (flip && a === 0 ? -v : v) + off[a] * s; }) as V3;
      out.push({ grid: g, mv: p.mv, axis: ax });
    }
  });
  return tidy(out);
}

/** 넓은 겉면에 홀로 솟은 같은 색 한 칸은 턴다 */
function tidy(chunks: Chunk[]): Chunk[] {
  for (const { grid: g } of chunks) for (const [key, c] of [...g.cells]) {
    const [i, j, k] = Grid.at(key), n = NEAR.filter(([x, y, z]) => g.get(i + x, j + y, k + z)); if (n.length !== 1) continue;
    const [x, y, z] = n[0], base = g.get(i + x, j + y, k + z)!; if (base.c.some((v, a) => v !== c.c[a]) || base.q !== c.q) continue;
    if (NEAR.filter(([a, b, d]) => g.get(i + x + a, j + y + b, k + z + d)).length === 6) g.cells.delete(key);
  }
  return chunks;
}
