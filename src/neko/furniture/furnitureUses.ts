import { DEFAULT_SHAPE, validateShape, type GiftPart, type GiftShape } from "../engine/gift-shape";
import { FURNITURE_ART } from "../engine/furniture-art";
import type { FurnitureKind } from "./furniture";

/**
 * 자유 가구의 쓰임새 검사·보정(docs/neko-furniture-free.md §6). 모델이 그린 모양(고양이 키 CAT_U 칸 축척)과 고른 쓰임새를 받아,
 * 그림 윤곽(0.5칸 격자로 칠해졌나 판정)에 맞춰 자리를 고치거나 버린다. 캔버스 없이 도는 순수 함수라 같은 입력이면 언제나 같은
 * 값이 나온다 — 저장 전과 읽을 때(옛 값·다른 기기 값) 같은 길을 거친다. 칸: 가운데 x 0, 바닥 y 0, 위가 음수(선물 모양과 같다).
 *
 * 움직이는 도형(mv — 돌기·흔들기·통통, 선물과 같은 칸)이 있는 가구: 고양이가 몸을 싣는 자리는 안 움직이는 도형에만 둔다.
 * 올라앉는 면(perch)과 긁는 옆면(scratch)은 움직이는 도형을 뺀 윤곽에서 찾고(움직이는 것이 위를 덮으면 지붕으로는 본다),
 * 숨는 입구의 앞 겹(inside front)에서 움직이는 도형은 뺀다. 매달린 것 치기(bat)는 그대로 — 흔들리는 도형과 잘 맞는다.
 */

/** 고양이 키 = 12칸. 선물 모양 칸(가로 ±16, 높이 32)에 높이 2배·폭 2.7배까지 든다 */
export const CAT_U = 12;
const STEP = 0.5;
const HALF = 16, TOP = 32;
/** 가구 높이(고양이 키 0.4~2배) */
const MIN_H = 0.4 * CAT_U, MAX_H = 2 * CAT_U;

export type FurnUse =
  /** 올라앉는 면: 높이 y(음수)·가로 x0–x1. soft = 푹신해 꾹꾹이·잘 자리 */
  | { u: "perch"; y: number; x0: number; x1: number; soft?: true }
  /** 들어가 숨기: 입구 x0–x1, 테두리 높이 rim(음수), 고양이 앞에 다시 그릴 도형 번호 */
  | { u: "inside"; x0: number; x1: number; rim: number; front: number[] }
  /** 발톱 긁기: 옆면(왼·오른쪽), 긁는 x, 옆면이 이어진 꼭대기 top(음수) */
  | { u: "scratch"; side: "left" | "right"; x: number; top: number }
  /** 매달린 것 치기: 그 점 */
  | { u: "bat"; x: number; y: number };
export const USE_KINDS = ["perch", "inside", "scratch", "bat"] as const;
const MAX_USES = 4;

// ── 칠해졌나(도형마다) ─────────────────────────────────────────────────────────

function segDist(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

export function partHit(p: GiftPart, x: number, y: number): boolean {
  switch (p.t) {
    case "circle": case "dot": return (x - p.x) ** 2 + (y - p.y) ** 2 <= p.r ** 2;
    case "ellipse": {
      const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y;
      const lx = dx * c + dy * s, ly = -dx * s + dy * c;
      return (lx / p.rx) ** 2 + (ly / p.ry) ** 2 <= 1;
    }
    case "rrect": {
      const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y;
      const lx = Math.abs(dx * c + dy * s), ly = Math.abs(-dx * s + dy * c), hw = p.w / 2, hh = p.h / 2;
      if (lx > hw || ly > hh) return false;
      const r = Math.min(p.rad, hw, hh);
      return lx <= hw - r || ly <= hh - r || Math.hypot(lx - (hw - r), ly - (hh - r)) <= r;
    }
    case "poly": {
      let inside = false;
      for (let i = 0, j = p.pts.length - 1; i < p.pts.length; j = i++) {
        const [xi, yi] = p.pts[i], [xj, yj] = p.pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }
    case "line":
      for (let i = 1; i < p.pts.length; i++) if (segDist(x, y, p.pts[i - 1] as [number, number], p.pts[i] as [number, number]) <= p.w / 2) return true;
      return false;
  }
}

/** 0.5칸 격자로 칠해진 곳. 열(x)·행(y) 번호는 col(x)·row(y) */
interface Grid { on: (x: number, y: number) => boolean; xs: number[]; ys: number[] }
const COLS = Array.from({ length: (2 * HALF) / STEP + 1 }, (_, i) => -HALF + i * STEP);
const ROWS = Array.from({ length: TOP / STEP + 1 }, (_, i) => -TOP + i * STEP); // 위(−32)부터 바닥(0)까지
const key = (x: number, y: number) => `${Math.round(x / STEP)},${Math.round(y / STEP)}`;

function grid(parts: GiftPart[]): Grid {
  const set = new Set<string>();
  for (const x of COLS) for (const y of ROWS) if (parts.some((p) => partHit(p, x, y))) set.add(key(x, y));
  return { on: (x, y) => set.has(key(x, y)), xs: COLS, ys: ROWS };
}
/** 열마다 맨 위 칠해진 y(없으면 null) */
const topOf = (g: Grid, x: number): number | null => g.ys.find((y) => g.on(x, y)) ?? null;

// ── 모양 옮기기·줄이기 ─────────────────────────────────────────────────────────

const r2 = (v: number) => Math.round(v * 100) / 100;
function moveParts(parts: GiftPart[], k: number, dy: number): GiftPart[] {
  const P = (q: number[]): [number, number] => [r2(q[0] * k), r2(q[1] * k + dy)];
  // 움직임의 축(ax·ay)도 같이 옮긴다
  const axis = <T extends GiftPart>(p: T, q: T): T => (p.ax === undefined || p.ay === undefined ? q : { ...q, ax: r2(p.ax * k), ay: r2(p.ay * k + dy) });
  return parts.map((p): GiftPart => axis(p, scaled(p)));
  function scaled(p: GiftPart): GiftPart {
    switch (p.t) {
      case "circle": case "dot": return { ...p, x: r2(p.x * k), y: r2(p.y * k + dy), r: r2(p.r * k) };
      case "ellipse": return { ...p, x: r2(p.x * k), y: r2(p.y * k + dy), rx: r2(p.rx * k), ry: r2(p.ry * k) };
      case "rrect": return { ...p, x: r2(p.x * k), y: r2(p.y * k + dy), w: r2(p.w * k), h: r2(p.h * k), rad: r2(p.rad * k) };
      case "poly": return { ...p, pts: p.pts.map(P), round: r2(p.round * k) };
      case "line": return { ...p, pts: p.pts.map(P), w: r2(p.w * k) };
    }
  }
}
/**
 * 그린 가구를 통째로 k 배(바닥 가운데 기준) — 고치기 단계가 크기만 바꿀 때 쓴다(furniture-draw). 쓰임새 좌표(모델이 낸 그대로)도 같이 옮긴다.
 * 판(가로 ±16)을 넘지 않는 만큼만 키운다. 모양은 도형 수·색·순서 그대로다. 검사는 checkFurniture 가 이어서 한다
 */
export function scaleFurniture(shape: GiftShape, uses: unknown, k0: number): { shape: GiftShape; uses: unknown; k: number } {
  const g = grid(shape.parts), reach = Math.max(1, ...g.xs.filter((x) => g.ys.some((y) => g.on(x, y))).map(Math.abs));
  const k = r2(Math.min(Math.max(Number.isFinite(k0) ? k0 : 1, 0.4), 2.5, HALF / reach));
  if (k === 1) return { shape, uses, k };
  const n = (v: unknown) => (num(v) === null ? v : r2((v as number) * k));
  const use = (u: unknown) => { const r = u as Record<string, unknown>; return u && typeof u === "object" ? { ...r, x0: n(r.x0), x1: n(r.x1), x: n(r.x), y: n(r.y), rim: n(r.rim) } : u; };
  return { k, shape: { ...shape, parts: moveParts(shape.parts, k, 0) }, uses: Array.isArray(uses) ? uses.map(use) : uses };
}
/** 안 움직이는 도형만 */
const still = (parts: GiftPart[]) => parts.filter((p) => !p.mv);

// ── 쓰임새마다 ─────────────────────────────────────────────────────────────────

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 윗선에서 평평한 구간(이웃 열 차이 FLAT 이하, 폭 SEAT 이상): [x0, x1, 윗선 가운데값] */
const FLAT = 0.05 * CAT_U, SEAT = 0.45 * CAT_U;
function flatRuns(g: Grid): { x0: number; x1: number; y: number }[] {
  const runs: { x0: number; x1: number; y: number }[] = [];
  let cur: { xs: number[]; tops: number[] } | null = null;
  const close = () => {
    if (cur && cur.xs[cur.xs.length - 1] - cur.xs[0] >= SEAT) runs.push({ x0: cur.xs[0], x1: cur.xs[cur.xs.length - 1], y: median(cur.tops) });
    cur = null;
  };
  for (const x of g.xs) {
    const t = topOf(g, x);
    if (t === null || t > -0.1 * CAT_U) { close(); continue; } // 바닥에 붙은 데는 면이 아니다
    if (cur && Math.abs(t - cur.tops[cur.tops.length - 1]) <= FLAT) { cur.xs.push(x); cur.tops.push(t); }
    else { close(); cur = { xs: [x], tops: [t] }; }
  }
  close();
  return runs;
}
/** 면 위 앉은 고양이 키(0.75) 안에 칠해진 데가 가운데 60% 의 절반 넘게 덮으면 지붕 아래다 */
function roofed(g: Grid, r: { x0: number; x1: number; y: number }): boolean {
  const m = (r.x1 - r.x0) * 0.2, xs = g.xs.filter((x) => x >= r.x0 + m && x <= r.x1 - m);
  const covered = xs.filter((x) => g.ys.some((y) => y < r.y - STEP && y >= r.y - 0.75 * CAT_U && g.on(x, y)));
  return covered.length > xs.length / 2;
}
const PERCH_MAX = 1.6 * CAT_U;
const perchOk = (g: Grid, r: { x0: number; x1: number; y: number }) => -r.y <= PERCH_MAX && !roofed(g, r);

/*
 * 안쪽 자리(사용자: 앞에서 그린 의자의 좌판처럼 등받이가 위를 덮는 자리). 윤곽 맨 윗선(flatRuns)이 아니라 도형 하나의 윗변이다.
 * 위에 다른 도형이 있어도 된다(뒤에 있는 것 — 등받이·뒤판, 고양이·물건은 가구 앞에 그린다). 대신
 * - 묻힌 선은 아니다: 다른 한 도형이 그 윗변 바로 위와 0.15 고양이 아래를 함께 덮으면(서랍 앞판처럼 몸통 안의 선) 자리가 아니다.
 * - 지붕(머리 위 공간)은 바깥 면(roofed)과 같은 키로 본다: 그 윗변에 닿지 않고 떠 있는 도형의 아랫변이 앉은 고양이 키(0.75) 안에 있고
 *   가운데의 절반 넘게 덮으면 지붕 아래 칸이다. 윗변까지 내려와 닿는 도형(등받이·뒤판)은 지붕이 아니라 뒤다.
 *   다만 면이 그 키 안의 위쪽 것들 전부보다 양옆으로 OVERHANG 이상 나와 있으면 앞으로 나온 자리다 — 떠 있는 것도 뒤(등받이 가로대)로
 *   본다(사용자의 나무 의자: 좌판이 등받이보다 넓다). 옆판 안에 든 선반은 안 나와 있어 그대로 지붕 아래 칸이다.
 * - 높이는 바깥 면과 같다(바닥에 붙지 않고 1.6 고양이까지 — flatRuns·PERCH_MAX). 방 높이(perchFits)는 그릴 때 본다.
 */
type Run = { x0: number; x1: number; y: number };
type PartGrids = { gs: Grid[]; bottoms: (number | null)[]; moving: boolean[]; sheer: boolean[] };
function partGrids(parts: GiftPart[]): PartGrids {
  const gs = parts.map((p) => grid([p]));
  return { gs, moving: parts.map((p) => !!p.mv), sheer: parts.map((p) => p.a !== undefined && p.a < 1), bottoms: gs.map((g) => { const ys = g.ys.filter((y) => g.xs.some((x) => g.on(x, y))); return ys.length ? ys[ys.length - 1] : null; }) };
}
/** 도형마다 윗변(그 도형 윗선에서 평평한 구간, 폭 SEAT 이상, 바닥에 붙지 않음). part = 도형 번호. 움직이는 도형의 윗변은 자리가 아니다 */
const partTops = (pg: PartGrids): (Run & { part: number })[] => pg.gs.flatMap((g, part) => (pg.moving[part] ? [] : flatRuns(g).map((r) => ({ ...r, part }))));
/** 면 가운데 60% 의 열들(roofed 와 같은 폭) */
const midCols = (r: Run) => { const m = (r.x1 - r.x0) * 0.2; return COLS.filter((x) => x >= r.x0 + m && x <= r.x1 - m); };
/**
 * 양옆으로 나와야 하는 만큼: 1칸(격자 두 칸, 고양이 키 1/12). 격자가 0.5칸이라 한 칸 차이는 반올림으로도 생긴다 — 두 칸부터가 그린 사람이
 * 일부러 낸 턱이다. 이보다 크게 잡으면 등받이가 좌판보다 조금만 좁은 의자를 놓친다
 */
const OVERHANG = 1;
/** 앞으로 나온 자리인가: 면 위 앉은 고양이 키(0.75) 안에 칠해진 다른 도형들의 좌우 끝보다 면이 양쪽 다 OVERHANG 이상 넓다 */
function juts(pg: PartGrids, r: Run & { part: number }): boolean {
  const rows = ROWS.filter((y) => y <= r.y - STEP && y >= r.y - 0.75 * CAT_U);
  const over = COLS.filter((x) => pg.gs.some((g, j) => j !== r.part && rows.some((y) => g.on(x, y))));
  return over.length > 0 && over[0] - r.x0 >= OVERHANG && r.x1 - over[over.length - 1] >= OVERHANG;
}
function innerOk(pg: PartGrids, r: Run & { part: number }): boolean {
  if (-r.y > PERCH_MAX) return false;
  const xs = midCols(r), up = r.y - STEP, down = r.y + 0.15 * CAT_U;
  const buried = xs.filter((x) => pg.gs.some((g, j) => j !== r.part && g.on(x, up) && g.on(x, down))).length;
  if (buried > xs.length / 2) return false;
  // 움직이는 도형이 그 면에 얹혀 있으면(바로 위를 절반 넘게 덮는다) 자리가 아니다 — 닿아 있어도 등받이(뒤)로 보지 않는다
  if (xs.filter((x) => pg.gs.some((g, j) => pg.moving[j] && g.on(x, up))).length > xs.length / 2) return false;
  const lid = (j: number) => { const b = pg.bottoms[j]; return j !== r.part && b !== null && b < r.y - 0.15 * CAT_U && b >= r.y - 0.75 * CAT_U; };
  const lidded = xs.filter((x) => pg.gs.some((g, j) => lid(j) && g.on(x, pg.bottoms[j]!))).length;
  return lidded <= xs.length / 2 || juts(pg, r);
}
/** 짚은 면(y, x0–x1)과 가장 많이 겹치는 면: 높이 0.2 고양이 안, 겹침이 둘 중 짧은 쪽의 절반 이상 */
function closest<R extends Run>(runs: R[], y: number, x0: number, x1: number): R | null {
  let best: R | null = null, bestOv = 0;
  for (const r of runs) {
    const ov = Math.min(x1, r.x1) - Math.max(x0, r.x0);
    if (ov <= 0 || Math.abs(r.y - y) > 0.2 * CAT_U) continue;
    if (ov < 0.5 * Math.min(x1 - x0 || ov, r.x1 - r.x0)) continue;
    if (ov > bestOv) { best = r; bestOv = ov; }
  }
  return best;
}
const perchUse = (r: Run, soft?: boolean): FurnUse => ({ u: "perch", y: r.y, x0: r.x0 + 0.5, x1: r.x1 - 0.5, ...(soft ? { soft: true as const } : {}) });

/** g = 온 윤곽(지붕을 본다), gs = 안 움직이는 도형의 윤곽(면을 찾는다) */
function perch(g: Grid, gs: Grid, pg: () => PartGrids, raw: Record<string, unknown>): FurnUse | null {
  const y = num(raw.y), a = num(raw.x0), b = num(raw.x1);
  if (y === null || a === null || b === null) return null;
  const x0 = Math.min(a, b), x1 = Math.max(a, b), soft = raw.soft === true;
  // 윤곽 맨 윗선의 면(지금처럼)부터, 아니면 안쪽 자리(도형 윗변)
  const outer = closest(flatRuns(gs), y, x0, x1);
  if (outer && perchOk(g, outer)) return perchUse(outer, soft);
  const p = pg(), inner = closest(partTops(p).filter((r) => innerOk(p, r)), y, x0, x1);
  return inner ? perchUse(inner, soft) : null;
}

/**
 * 올라앉을 자리가 하나도 없는 자유 가구(0.1.36 전에 그려 안쪽 자리가 버려진 것 등)에 코드가 자리를 붙인다 — 읽을 때마다 같은 모양이면
 * 같은 값(맥·폰 같게). 안쪽 자리 기준에 맞는 도형 윗변 중 가장 낮은 것과 가장 높은 것(높이가 0.25 고양이 넘게 다르면 둘 — 캣타워처럼
 * 아래를 밟고 위로, 같은 높이면 넓은 것). 저장 값은 따로 고쳐 쓰지 않는다(furniture.ts 가 읽을 때 붙인다)
 */
export function seatIfNone<T extends { shape: GiftShape; uses: FurnUse[] }>(c: T | null): T | null {
  if (!c || c.uses.some((u) => u.u === "perch") || c.uses.length >= MAX_USES) return c;
  const pg = partGrids(c.shape.parts);
  // 비치는 도형(a)의 윗변에는 코드가 자리를 붙이지 않는다: 유리판인지 빛·김인지 코드는 못 가린다 — 빛 위에 앉은 고양이는 깨져 보이고,
  // 유리판을 놓치면 자리 하나가 덜 생길 뿐이다. 그린 모델이 직접 짚은 자리(checkFurniture)는 비치는 도형이어도 받는다(무엇을 그렸는지 안다)
  const runs = partTops(pg).filter((r) => !pg.sheer[r.part] && innerOk(pg, r))
    .sort((a, b) => b.y - a.y || b.x1 - b.x0 - (a.x1 - a.x0) || a.x0 - b.x0); // 낮은 것부터, 같은 높이면 넓은 것
  if (!runs.length) return c;
  const low = runs[0], high = runs.filter((r) => r.y === runs[runs.length - 1].y).sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0) || a.x0 - b.x0)[0];
  const seats = [low, ...(low.y - high.y >= 0.25 * CAT_U ? [high] : [])].slice(0, MAX_USES - c.uses.length);
  return { ...c, uses: [...c.uses, ...seats.map((r) => perchUse(r))] };
}

function inside(parts: GiftPart[], raw: Record<string, unknown>): FurnUse | null {
  const a = num(raw.x0), b = num(raw.x1), rim0 = num(raw.rim);
  // 앞 겹: 있는 도형 번호만, 움직이는 도형은 뺀다(고양이 앞에서 돌거나 흔들리면 이상하다)
  const front = Array.isArray(raw.front) ? [...new Set(raw.front.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < parts.length && !parts[i].mv))].sort((x, y) => x - y) : [];
  if (a === null || b === null || rim0 === null || !front.length) return null;
  const fg = grid(front.map((i) => parts[i]));
  const x0 = Math.min(a, b), x1 = Math.max(a, b);
  // 테두리: 입구 안 앞 겹 윗선의 가운데값
  const tops = fg.xs.filter((x) => x >= x0 && x <= x1).map((x) => topOf(fg, x)).filter((t): t is number => t !== null);
  if (!tops.length) return null;
  const rim = median(tops);
  // 입구 폭: 테두리 바로 아래 줄의 앞 겹 좌우 끝(모델이 적은 입구와 겹치는 덩어리)
  const row = rim + 0.1 * CAT_U, on = fg.xs.filter((x) => fg.on(x, Math.round(row / STEP) * STEP));
  const left = on.filter((x) => x <= (x0 + x1) / 2), right = on.filter((x) => x >= (x0 + x1) / 2);
  if (!left.length || !right.length) return null;
  const ox0 = Math.max(Math.min(...left), x0 - 0.2 * CAT_U), ox1 = Math.min(Math.max(...right), x1 + 0.2 * CAT_U);
  if (ox1 - ox0 < 0.6 * CAT_U || -rim < 0.2 * CAT_U || -rim > 0.9 * CAT_U) return null;
  // 앞 겹이 입구 아래 칸(ox0–ox1, rim–바닥)을 60% 이상 덮어야 고양이가 '안에' 보인다
  let n = 0, hit = 0;
  for (const x of fg.xs) if (x >= ox0 && x <= ox1) for (const y of fg.ys) if (y >= rim && y <= 0) { n++; if (fg.on(x, y)) hit++; }
  if (!n || hit / n < 0.6) return null;
  return { u: "inside", x0: ox0, x1: ox1, rim, front };
}

function scratch(g: Grid, raw: Record<string, unknown>): FurnUse | null {
  const side = raw.side === "left" || raw.side === "right" ? raw.side : null;
  if (!side) return null;
  // 바닥부터 위로: 줄마다 그 옆 끝 x. 줄이 비거나 옆선이 크게 꺾이면(0.25 고양이 넘게) 거기까지
  const edges: { y: number; x: number }[] = [];
  for (const y of [...g.ys].reverse()) {
    if (y > -STEP / 2) continue;
    const on = g.xs.filter((x) => g.on(x, y));
    if (!on.length) break;
    const x = side === "left" ? Math.min(...on) : Math.max(...on);
    if (edges.length && Math.abs(x - edges[edges.length - 1].x) > 0.25 * CAT_U) break;
    edges.push({ y, x });
    if (-y >= 0.9 * CAT_U) break;
  }
  if (!edges.length || -edges[edges.length - 1].y < 0.4 * CAT_U || edges[0].y < -0.1 * CAT_U) return null;
  return { u: "scratch", side, x: median(edges.map((e) => e.x)), top: edges[edges.length - 1].y };
}

function bat(g: Grid, raw: Record<string, unknown>): FurnUse | null {
  const x = num(raw.x), y = num(raw.y);
  if (x === null || y === null) return null;
  // 2칸(고양이 0.15) 안의 가장 가까운 칠해진 점
  let best: [number, number] | null = null, bd = Infinity;
  const R = 0.15 * CAT_U;
  for (const gx of g.xs) if (Math.abs(gx - x) <= R) for (const gy of g.ys) if (Math.abs(gy - y) <= R && g.on(gx, gy)) {
    const d = Math.hypot(gx - x, gy - y);
    if (d < bd) { bd = d; best = [gx, gy]; }
  }
  if (!best || -best[1] < 0.5 * CAT_U || -best[1] > 1.3 * CAT_U) return null;
  // 그 아래 설 자리: 바닥에서 그 점까지 칠해진 데가 40% 이하
  const below = g.ys.filter((yy) => yy > best![1] + STEP && yy <= 0);
  if (below.filter((yy) => g.on(best![0], yy)).length > below.length * 0.4) return null;
  return { u: "bat", x: best[0], y: best[1] };
}

// ── 한데 ───────────────────────────────────────────────────────────────────────

/**
 * 모델이 낸 모양·쓰임새 → 검사를 거친 가구. 가구가 아니면(너무 낮음) null — 부르는 쪽이 선물로 돌린다.
 * 바닥에서 뜬 모양은 바닥까지 내리고, 높이 MAX_H 를 넘으면 통째로 줄인다(쓰임새 좌표도 같이 — 줄인 뒤 다시 본다).
 */
export function checkFurniture(rawShape: unknown, rawUses: unknown): { shape: GiftShape; uses: FurnUse[] } | null {
  const v0 = validateShape(rawShape);
  if (v0 === DEFAULT_SHAPE) return null; // 쓸 만한 도형이 없었다
  const { run: _noRun, ...v } = v0; // 혼자 달리기는 물건만 — 가구는 칸에 붙어 있다
  const g0 = grid(v.parts);
  const filled = g0.ys.filter((y) => g0.xs.some((x) => g0.on(x, y)));
  if (!filled.length) return null;
  const top = Math.min(...filled), bottom = Math.max(...filled);
  const h = bottom - top;
  if (h < MIN_H) return null;
  const k = h > MAX_H ? MAX_H / h : 1, dy = -bottom * k; // 바닥까지 내리고(맨 아래 = 0), 높으면 줄인다
  const shape: GiftShape = k === 1 && !dy ? v : { ...v, parts: moveParts(v.parts, k, dy) };
  const g = k === 1 && !dy ? g0 : grid(shape.parts);
  const gs = shape.parts.some((p) => p.mv) ? grid(still(shape.parts)) : g; // 고양이가 몸을 싣는 자리는 안 움직이는 도형에만
  const T = (n: unknown) => (num(n) === null ? n : r2((n as number) * k + dy)), X = (n: unknown) => (num(n) === null ? n : r2((n as number) * k));
  const uses: FurnUse[] = [];
  let pg: PartGrids | null = null;
  const parts = () => (pg ??= partGrids(shape.parts)); // 도형마다 격자는 안쪽 자리를 볼 때만
  for (const raw of Array.isArray(rawUses) ? rawUses : []) {
    if (uses.length >= MAX_USES || !raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>, moved = { ...r, x0: X(r.x0), x1: X(r.x1), x: X(r.x), y: T(r.y), rim: T(r.rim) };
    let u: FurnUse | null = null;
    if (r.u === "perch") u = perch(g, gs, parts, moved);
    else if (r.u === "inside" && !uses.some((o) => o.u === "inside")) u = inside(shape.parts, moved);
    else if (r.u === "scratch" && !uses.some((o) => o.u === "scratch" && o.side === r.side)) u = scratch(gs, moved);
    else if (r.u === "bat" && !uses.some((o) => o.u === "bat")) u = bat(g, moved);
    // 올라앉는 면은 높이가 다른 것만 여럿(같은 면을 두 번 짚었으면 하나)
    if (u?.u === "perch" && uses.some((o) => o.u === "perch" && Math.abs(o.y - (u as { y: number }).y) < 0.25 * CAT_U)) u = null;
    if (u) uses.push(u);
  }
  return { shape, uses };
}

/**
 * 이미 물어온 가구(0.1.27 까지, 다섯 kind 중 하나 + 32칸에 꽉 찬 그림): 그 kind 의 기준 키(폭으로 정하는 kind 는 폭)로 고양이 키
 * CAT_U 축척에 옮기고, 윗선에서 평평한 면 중 가장 넓은 것(올라앉을 수 있는 높이·지붕 없음) 하나를 올라앉기로 붙인다(사용자 결정 A —
 * 쓰임새를 적은 모델이 없어 코드가 면만 만든다). 전용 동작(캣휠 달리기·조명·상자)은 안 붙인다
 */
export function oldFurnitureAsFree(shape: GiftShape, kind: FurnitureKind): { shape: GiftShape; uses: FurnUse[] } | null {
  const v = validateShape(shape), art = FURNITURE_ART[kind];
  const g0 = grid(v.parts);
  const cols = g0.xs.filter((x) => g0.ys.some((y) => g0.on(x, y))), rows = g0.ys.filter((y) => g0.xs.some((x) => g0.on(x, y)));
  if (!cols.length || !rows.length) return null;
  const span = art.by === "w" ? cols[cols.length - 1] - cols[0] : rows[rows.length - 1] - rows[0];
  const k0 = (art.size * CAT_U) / Math.max(span, 1), bottom = rows[rows.length - 1];
  // 줄였을 때 판(가로 ±16·높이 32)을 넘으면 더 줄인다
  const wide = Math.max(Math.abs(cols[0]), Math.abs(cols[cols.length - 1])) * k0, tall = (bottom - rows[0]) * k0;
  const k = k0 * Math.min(1, HALF / Math.max(wide, 0.01), MAX_H / Math.max(tall, 0.01));
  const parts = moveParts(v.parts, k, -bottom * k), out: GiftShape = { ...v, parts };
  const g = grid(parts);
  const runs = flatRuns(g).filter((r) => perchOk(g, r)).sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0) || b.y - a.y);
  const r = runs[0];
  return { shape: out, uses: r ? [{ u: "perch", y: r.y, x0: r.x0 + 0.5, x1: r.x1 - 0.5 }] : [] };
}
