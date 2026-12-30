/**
 * 이미 있는 2D 그림(GiftShape) → 블록. 옆에서 본 그림 한 장이라, 그 물건이 무엇인지(이름·설명)로 안 보이는 쪽을 정한다(사용자 2026-12-24: 앞뒤로
 * 같은 모양을 찍어내지 말고 — 머그컵은 위에서 보면 구멍이 있고, 사과는 둥글고, 눈은 뒤에 없다).
 * 여기는 모델 없이 되는 어림이다. 제대로 된 입체는 모델이 설명을 읽고 입체 형식으로 새로 그린다(agent/walk/voxel-draw).
 */
import { rgbFor, type GiftPart, type GiftShape, type GiftColor } from "../engine/gift-shape";
import { Grid, family, type Cell, type Chunk } from "./voxel-grid";
import { isBase, isGlowMark, isOrb, skinsOf } from "./voxel-read";

/** vessel 위가 뚫린 그릇, round 돌려 깎은 것, ring 가운데가 뚫린 고리, flat 얇은 판, auto 그림을 보고 */
export type Form = "vessel" | "round" | "ring" | "flat" | "auto";
export interface About { title?: string; body?: string }

// 위에서부터 먼저 맞는 것. "컵케이크"·"공책"처럼 다른 낱말을 품은 이름이 있어 순서가 뜻이 있다
const WORDS: [Form, RegExp][] = [
  ["auto", /공책|책|노트|상자|박스|가방|무드등|수면등|조명|등불|랜턴|book|box|lantern/i],
  ["round", /컵케이크|머핀|cupcake|muffin/i],
  ["ring", /도넛|도너츠|반지|팔찌|목걸이|화환|리스|타이어|고리|훌라후프|donut|doughnut|(^|\s)ring|wreath/i],
  ["vessel", /컵|머그|찻잔|잔$|잔\s|그릇|사발|대접|접시|화분|바구니|양동이|냄비|꽃병|항아리|어항|둥지|mug|cup|bowl|basket|bucket|vase|(^|\s)pot/i],
  ["flat", /카드|편지|엽서|사진|책갈피|종이|우표|지도|포스터|스티커|나뭇잎|낙엽|단풍|잎|깃털|열쇠|깃발|동전|쿠키|card|letter|photo|leaf|feather|key|coin|cookie/i],
  ["round", /사과|귤|오렌지|복숭아|토마토|호박|수박|체리|딸기|감$|레몬|포도|공$|공\s|구슬|방울|알$|달걀|버섯|병$|병\s|유리병|전구|양초|촛불|종$|팽이|도토리|밤$|지구본|풍선|아이스크림|당근|램프|눈덩이|털실|실뭉치|apple|orange|ball|bead|egg|mushroom|bottle|bulb|candle|acorn|globe|balloon|lamp/i],
];
/** 이름으로 먼저, 이름으로 모르면 설명으로. orb = 받침 위에 선 둥근 것(voxel-read isOrb) — 설명에 스친 낱말("종이처럼 은은한")로 납작하게 누르거나 속을 파지 않는다 */
export function formOf(about: About = {}, orb = false): Form {
  for (const text of [about.title, about.body]) if (text) for (const [f, re] of WORDS) if (re.test(text.trim()) && !(orb && text === about.body && (f === "flat" || f === "vessel"))) return f;
  return "auto";
}
/** 그릇에 담긴 것의 색. 설명에 없으면 비어 있다 */
const FILLS: [RegExp, Parameters<typeof rgbFor>[0]][] = [[/커피|코코아|초코|coffee|cocoa/i, "brown.dark"], [/우유|라떼|크림|milk|cream/i, "white"], [/흙|화분|soil/i, "brown.dark"], [/차가?\s|홍차|녹차|수프|국물|tea|soup/i, "orange"], [/물(이|을|고기)|어항|water/i, "blue.light"]];

/** 담긴 것의 색(이름·설명에 적혀 있으면) */
export const fillOf = (about: About) => FILLS.find(([re]) => re.test(`${about.title ?? ""} ${about.body ?? ""}`))?.[1] as GiftColor | undefined;

export type Flat = { x0: number; x1: number; y0: number; y1: number; round: boolean; thin: boolean; in: (x: number, y: number) => boolean; /** 그 자리의 앞뒤 반두께(칸). 없으면 가장자리에서 잰다 */ dep?: (x: number, y: number) => number };
const spline = (P: [number, number][]) => { const o: [number, number][] = [], n = P.length; for (let i = 0; i < n; i++) { const [a, b, c, d] = [-1, 0, 1, 2].map((q) => P[(i + q + n) % n]); for (let u = 0; u < 1; u += 0.2) o.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u ** 3)) as [number, number]); } return o; };
export function flat(p: GiftPart, s: number): Flat {
  if (p.t === "circle" || p.t === "dot" || p.t === "ellipse") {
    const rx = Math.max(p.t === "ellipse" ? p.rx : p.r, s * 0.55), ry = Math.max(p.t === "ellipse" ? p.ry : p.r, s * 0.55), a = p.t === "ellipse" ? p.rot : 0, R = Math.max(rx, ry), c = Math.cos(a), n = Math.sin(a);
    const q = (x: number, y: number) => { const u = x - p.x, v = y - p.y; return ((u * c + v * n) / rx) ** 2 + ((v * c - u * n) / ry) ** 2; };
    return { x0: p.x - R, x1: p.x + R, y0: p.y - R, y1: p.y + R, round: true, thin: p.t === "dot", in: (x, y) => q(x, y) <= 1, dep: (x, y) => Math.min(rx, ry) * Math.max(0, 1 - q(x, y) ** 1.2) ** (1 / 2.4) };
  }
  if (p.t === "rrect") {
    const w = Math.max(p.w, s) / 2, h = Math.max(p.h, s) / 2, r = Math.min(p.rad, w, h), R = Math.hypot(w, h), c = Math.cos(p.rot), n = Math.sin(p.rot);
    return { x0: p.x - R, x1: p.x + R, y0: p.y - R, y1: p.y + R, round: r >= Math.min(w, h) * 0.9, thin: false, in: (x, y) => { const u = x - p.x, v = y - p.y; return Math.hypot(Math.max(0, Math.abs(u * c + v * n) - w + r), Math.max(0, Math.abs(v * c - u * n) - h + r)) <= r + 1e-6; } };
  }
  const pts = p.t === "poly" && p.curve ? spline(p.pts) : p.pts, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), pad = p.t === "line" ? Math.max(p.w / 2, s * 0.55) : 0;
  const box = { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
  if (p.t === "line") return { ...box, round: true, thin: true, dep: () => pad, in: (x, y) => pts.some((b, i) => { if (!i) return false; const a = pts[i - 1], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) <= pad; }) };
  return { ...box, round: p.curve === true, thin: false, in: (x, y) => { let on = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; } };
}

type Mask = { p: GiftPart; f: Flat; at: [number, number][]; on: Set<string>; w: number; h: number; cell: Cell };
const id = (i: number, j: number) => `${i},${j}`;
/** 가장자리에서 몇 칸 안쪽인가. n = 가장 깊은 곳 */
function depths(m: Mask) {
  const deep = new Map<string, number>(); let edge = m.at, n = 0;
  while (edge.length) { n++; const left: [number, number][] = [], now: string[] = []; for (const [i, j] of edge) (([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([a, b]) => { const q = id(i + a, j + b); return !m.on.has(q) || deep.has(q); }) ? now.push(id(i, j)) : left.push([i, j])); if (!now.length) { left.forEach(([i, j]) => deep.set(id(i, j), n)); break; } now.forEach((q) => deep.set(q, n)); edge = left; }
  return { deep, n };
}

/** 2D 그림 → 블록 덩어리들. about 이 있으면 그 물건답게. 액자 안의 그림(img)은 안 바꾼다(그림은 평면 그대로 건다) */
export function gridOfFlat(shape: GiftShape, s: number, about: About = {}): Chunk[] {
  const g = new Grid(s), still: Chunk = { grid: g, axis: [0, 0, 0] }, out = [still];
  const masks = shape.parts.map((p, q): Mask => {
    const f = flat(p, s), at: [number, number][] = [], on = new Set<string>();
    for (let i = Math.floor(f.x0 / s); i < Math.ceil(f.x1 / s); i++) for (let j = Math.max(0, Math.floor(-f.y1 / s)); j < Math.ceil(-f.y0 / s); j++) if (f.in((i + 0.5) * s, -(j + 0.5) * s)) { at.push([i, j]); on.add(id(i, j)); }
    if (!at.length) { const i = Math.floor((f.x0 + f.x1) / 2 / s), j = Math.max(0, Math.floor(-(f.y0 + f.y1) / 2 / s)); at.push([i, j]); on.add(id(i, j)); }
    return { p, f, at, on, w: f.x1 - f.x0, h: f.y1 - f.y0, cell: { c: rgbFor(p.c), a: p.a ?? (p.m === "glass" ? 0.55 : 1), e: !!shape.glow && family(p.c) === family(shape.glow), q, ...(p.m ? { m: p.m } : {}) } };
  });
  const fixed = masks.filter((m) => !m.p.mv), body = fixed.filter((m) => !m.f.thin).reduce<Mask | null>((a, b) => (!a || b.at.length > a.at.length ? b : a), null);
  const form = formOf(about, !!body && isOrb(fixed, body)), skins = body && form !== "ring" && form !== "flat" ? skinsOf(fixed, body) : []; if (skins.length) body!.cell = { ...skins[skins.length - 1].cell, q: body!.cell.q };
  // 얼굴: 나란한 두 눈이 있으면 앞을 보는 그림(눈·입은 앞에만), 눈이 하나면 옆모습(양옆에 하나씩)
  const eyes = fixed.filter((m) => m !== body && (m.p.t === "dot" || m.p.t === "circle") && m.p.r <= 2.6 && family(m.p.c) === "black" && m.p.a === undefined) as (Mask & { p: { x: number; y: number; r: number } })[];
  const facing = eyes.some((a) => eyes.some((b) => a !== b && Math.abs(a.p.y - b.p.y) < 2 && Math.abs(a.p.x - b.p.x) > a.p.r)), solids = new Set<string>();
  const front = (i: number, j: number, dir: 1 | -1) => { for (let k = 24 * dir; k !== -25 * dir; k -= dir) if (g.get(i, j, k)) return k; return null; };
  // 덧그린 것이 그 자리 실루엣을 가로(또는 세로)로 다 덮으면 둘레를 감는 띠다
  const wraps = (m: Mask) => {
    for (const axis of [0, 1] as const) {
      const rows = new Map<number, number>(), all = new Map<number, number>(); m.at.forEach((q) => rows.set(q[1 - axis], (rows.get(q[1 - axis]) ?? 0) + 1));
      solids.forEach((q) => { const v = +q.split(",")[1 - axis]; if (rows.has(v)) all.set(v, (all.get(v) ?? 0) + 1); });
      if ([...rows].filter(([v, n]) => n >= (all.get(v) ?? Infinity) * 0.8).length >= rows.size * 0.7) return true;
    }
    return false;
  };
  for (const m of masks) {
    if (skins.includes(m)) continue;
    const { p, f, at, cell } = m, { deep, n } = depths(m), moving = !!p.mv, laid = !moving && m !== body && at.filter(([i, j]) => solids.has(id(i, j))).length / at.length > 0.6;
    // 고리·손잡이의 구멍: 앞서 놓은 동그라미와 가운데가 같은 작은 동그라미가 몸통 밖(또는 고리 물건)에 있으면 뚫는다
    if (laid && p.t === "circle") {
      const outer = fixed.slice(0, fixed.indexOf(m)).reverse().find((o) => o.p.t === "circle" && Math.hypot(o.p.x - p.x, o.p.y - p.y) < 1.2 && o.p.r > p.r + 1);
      if (outer && (form === "ring" || (form === "vessel" && outer !== body))) { for (const [i, j] of at) { for (let k = -24; k < 24; k++) g.set(i, j, k, null); solids.delete(id(i, j)); } continue; }
    }
    if (laid) {
      const wrap = wraps(m), both = !facing && (form === "round" || form === "auto" || form === "flat" || eyes.includes(m as (typeof eyes)[number])), bump = !f.thin && n > 1 && !wrap && form !== "flat" && !isGlowMark(p, shape.glow);
      for (const [i, j] of at) {
        if (wrap) { for (let k = -24; k < 24; k++) if (g.get(i, j, k)) g.set(i, j, k, cell); continue; }
        for (const dir of both ? ([1, -1] as const) : ([1] as const)) { const k = front(i, j, dir); if (k === null) { if (dir > 0) g.set(i, j, 0, cell); continue; } g.set(i, j, k, cell); if (bump) g.set(i, j, k + dir, cell); }
      }
      at.forEach(([i, j]) => solids.add(id(i, j)));
      continue;
    }
    let to = still;
    if (moving) { const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2; to = { grid: new Grid(s), mv: p.mv, axis: [p.ax ?? cx, -(p.ay ?? (p.mv === "swing" ? f.y0 : cy)), 0] }; out.push(to); }
    const base = !!body && form !== "flat" && form !== "ring" && isBase(m, body);
    if (base && body.f.round) { spinBody(g, m, null); at.forEach(([i, j]) => solids.add(id(i, j))); continue; }
    if (m === body && (form === "vessel" || form === "round")) { spinBody(g, m, form === "vessel" ? about : null); at.forEach(([i, j]) => solids.add(id(i, j))); continue; }
    // 각진 것: 폭의 0.4배쯤 되는 두께(얇은 판이 아니라 덩어리로), 모서리는 한 칸 깎는다
    const plate = form === "flat" ? 1 : Math.max(1, Math.round((base ? Math.min(m.w * 0.5, Math.min(body.w, body.h) * 0.4) : Math.min(m.w, m.h) * 0.4) / s)), slim = form === "ring" || (form === "vessel" && m !== body) ? Math.max(1, Math.round(n * 0.6)) : 99;
    for (const [i, j] of at) {
      const d = deep.get(id(i, j))!, full = f.dep ? Math.round(f.dep((i + 0.5) * s, -(j + 0.5) * s) / s) : f.round ? Math.round(Math.sqrt(Math.max(0, n * n - (n - d) ** 2))) : base ? plate : Math.min(plate, d + (plate > 2 ? 1 : 0));
      const h = Math.max(1, form === "flat" ? 1 : Math.min(slim, full));
      for (let k = -h; k < h; k++) to.grid.set(i, j, k, cell);
      if (!moving) solids.add(id(i, j));
    }
  }
  return out;
}

/** 몸통을 세로축으로 돌려 깎는다: 줄마다 그림의 폭이 지름이 된다. vessel 이면 위에서 파낸다 */
function spinBody(g: Grid, m: Mask, vessel: About | null) {
  const rows = new Map<number, [number, number]>(); for (const [i, j] of m.at) { const r = rows.get(j); if (r) { r[0] = Math.min(r[0], i); r[1] = Math.max(r[1], i + 1); } else rows.set(j, [i, i + 1]); }
  const js = [...rows.keys()].sort((a, b) => a - b), lo = js[0], hi = js[js.length - 1], mid = js.reduce((n, j) => n + (rows.get(j)![0] + rows.get(j)![1]) / 2, 0) / js.length, axis = Math.round(mid * 2) / 2;
  const fill = vessel ? fillOf(vessel) : undefined, inner: Cell = { ...m.cell, c: m.cell.c.map((v, q) => v * [0.8, 0.77, 0.82][q]) as [number, number, number] };
  for (const j of js) {
    const [a, b] = rows.get(j)!, r = (b - a) / 2, hollow = vessel && j > lo && r > 1.6 ? r - 1.15 : 0, brim = lo + Math.floor((hi - lo) * 0.72);
    for (let i = a; i < b; i++) for (let k = Math.floor(-r); k < Math.ceil(r); k++) {
      const q = Math.hypot(i + 0.5 - axis, k + 0.5); if (q > r + 0.12) continue;
      if (q < hollow) { if (fill && j <= brim) g.set(i, j, k, { c: rgbFor(fill), a: 1, e: false }); continue; }
      const skin = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => Math.hypot(i + 0.5 + u - axis, k + 0.5 + v) > r + 0.12); // 겉에 드러난 칸은 겉색 그대로
      g.set(i, j, k, hollow && !skin && j < hi ? inner : m.cell);
    }
  }
}
