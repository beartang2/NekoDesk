/**
 * 앞에서 본 2D 선물 그림 → 깔끔하게 쌓을 입체 도형(voxel-neat 가 쌓는다). 블록으로 다시 만들기 전의 옛 선물도 새 선물과 같은 느낌이게 한다
 * (사용자 2026-12-26). 안 보이는 두께는 이름으로 짐작하고(voxel-form formOf), 얹어 그린 눈·무늬는 겉에 칠한다
 */
import type { GiftPart, GiftShape } from "../engine/gift-shape";
import { fillOf, flat, formOf, type About, type Flat } from "./voxel-form";
import type { NeatPart } from "./voxel-neat";
import { isBase, isGlowMark, isOrb, skinsOf } from "./voxel-read";
import type { VoxelBase } from "./voxel-shape";
import { family } from "./voxel-grid";

export function neatFlat(shape: GiftShape, s: number, about: About = {}): { parts: NeatPart[]; glow?: GiftShape["glow"] } {
  const all = shape.parts.map((p) => { const f = flat(p, 0.1), at = { x: (f.x0 + f.x1) / 2, y: -(f.y0 + f.y1) / 2, w: f.x1 - f.x0, h: f.y1 - f.y0 }; if (p.t === "rrect" && !p.rot) { at.w = p.w; at.h = p.h; } if (p.t === "ellipse" && Math.abs(p.rot) < 0.2) { at.w = p.rx * 2; at.h = p.ry * 2; } return { p, f, ...at }; });
  type One = (typeof all)[number]; const big = (o: One) => o.w * o.h, fixed = all.filter((o) => !o.p.mv), body = (fixed.filter((o) => !o.f.thin).length ? fixed.filter((o) => !o.f.thin) : all).reduce((a, b) => (big(b) > big(a) ? b : a));
  const form = formOf(about, isOrb(fixed, body)), skins = form === "ring" || form === "flat" ? [] : skinsOf(fixed, body), skin = skins[skins.length - 1] ?? body;
  const out: NeatPart[] = [], cx = body.x, inside = (o: One, b: One) => { let on = 0, n = 0; for (let u = 0; u < 6; u++) for (let v = 0; v < 6; v++) { const x = o.x + ((u + 0.5) / 6 - 0.5) * o.w, y = -o.y + ((v + 0.5) / 6 - 0.5) * o.h; if (!o.f.in(x, y)) continue; n++; if (b.f.in(x, y)) on++; } return n ? on / n : +b.f.in(o.x, -o.y); };
  const mask = (f: Flat) => (x: number, y: number) => f.in(x + cx, -y), upright = (p: GiftPart) => !("rot" in p) || Math.abs(p.rot) < 0.2;
  const base = (o: One): VoxelBase => ({ x: o.x - cx, y: o.y, z: 0, c: o.p.c, ...(o.p.a !== undefined ? { a: o.p.a } : {}), ...(o.p.m ? { m: o.p.m } : {}), ...(o.p.mv ? { mv: o.p.mv, ...(o.p.ax !== undefined ? { ax: o.p.ax - cx } : {}), ...(o.p.ay !== undefined ? { ay: -o.p.ay } : {}) } : {}) });
  // 몸통의 앞뒤 두께: 둥근 것·그릇은 폭만큼, 납작한 것은 한 블록, 모르는 것은 동그라미면 공, 아니면 얇은 쪽의 0.7배
  const deep = form === "flat" ? s : form === "vessel" || form === "round" ? body.w : form === "ring" ? Math.max(s, body.w * 0.3) : Math.min(body.w, body.h) * (body.p.t === "circle" ? 1 : body.f.round ? 0.9 : 0.7);
  const eyes = fixed.filter((o) => o !== body && (o.p.t === "dot" || o.p.t === "circle") && o.p.r <= 2.6 && family(o.p.c) === "black"), facing = eyes.some((a) => eyes.some((b) => a !== b && Math.abs(a.y - b.y) < 2 && Math.abs(a.x - b.x) > 2));
  /** 고리·손잡이의 구멍: 바깥 동그라미와 가운데가 같은 안쪽 동그라미 */
  const holeOf = (o: One) => (o.p.t === "circle" && (form === "ring" || (form === "vessel" && o !== body)) ? all.find((q) => q.p.t === "circle" && all.indexOf(q) > all.indexOf(o) && Math.hypot(q.x - o.x, q.y - o.y) < 1.2 && q.w < o.w - 2) : undefined), holes = new Set(all.map(holeOf).filter(Boolean));
  // 몸통과 같은 색의 작은 밝은 점은 윤기다: 혹처럼 붙이지 않고 재질로 입힌다
  const gleam = new Set(fixed.filter((o) => o !== body && o.p.c === `${family(body.p.c)}.light` && body.p.c !== o.p.c && big(o) < big(body) * 0.12 && inside(o, body) > 0.8));
  let done = false; // 몸통을 놓았나
  for (const o of all) {
    const { p, f } = o, b = base(o); if (holes.has(o) || gleam.has(o) || skins.includes(o)) continue;
    const hole = holeOf(o); if (hole) { out.push({ ...b, t: "tube", r: o.w / 2, len: o === body ? deep : s, axis: "z", hole: hole.w / 2 }); done ||= o === body; continue; }
    if (o === body) {
      done = true; const at = { ...b, c: skin.p.c, ...(gleam.size && !b.m ? { m: "shiny" as const } : {}) };
      if (form === "vessel") { out.push({ ...at, t: "tube", r: o.w / 2, len: o.h, axis: "y" }, { ...at, t: "tube", y: o.y + s, r: Math.max(s / 2, o.w / 2 - s), len: o.h, axis: "y", cut: true }); const fill = fillOf(about); if (fill) out.push({ x: b.x, z: 0, y: o.y - o.h / 2 + s + (o.h * 0.6 - s) / 2, c: fill, t: "tube", r: Math.max(s / 2, o.w / 2 - s), len: Math.max(s, o.h * 0.6 - s), axis: "y" }); }
      else if ((p.t === "circle" || p.t === "ellipse") && upright(p)) out.push(form === "flat" || form === "ring" ? { ...at, t: "tube", r: o.w / 2, len: deep, axis: "z" } : { ...at, t: "ball", rx: o.w / 2, ry: o.h / 2, rz: deep / 2 });
      else if (p.t === "rrect" && upright(p)) out.push(form === "round" ? { ...at, t: "tube", r: o.w / 2, len: o.h, axis: "y" } : { ...at, t: "box", w: o.w, h: o.h, d: deep, rad: p.rad });
      else out.push({ ...at, t: "slab", w: o.w, h: o.h, d: deep, in: mask(f), ...(form === "round" ? { spin: true as const } : {}) });
      continue;
    }
    if (done && inside(o, body) > 0.6) {
      if (p.mv) { out.push({ ...b, z: deep / 2 + s / 2, t: "slab", w: Math.max(o.w, s), h: Math.max(o.h, s), d: s * 0.99, in: mask(f) }); continue; }
      const band = o.w > body.w * 0.8 || o.h > body.h * 0.8, both = !facing && (form === "round" || form === "auto" || eyes.includes(o));
      out.push({ ...b, t: "paint", w: o.w, h: o.h, in: mask(f), on: band ? "all" : both ? "both" : "front", ...(!band && !f.thin && form !== "flat" && !isGlowMark(p, shape.glow) && Math.min(o.w, o.h) > s * 1.5 ? { bump: true as const } : {}) }); continue;
    }
    if (p.t === "line") { const q = p.pts; for (let i = 1; i < q.length; i++) out.push({ ...b, t: "bar", x: q[i - 1][0] - cx, y: Math.max(0, -q[i - 1][1]), x2: q[i][0] - cx, y2: Math.max(0, -q[i][1]), z2: 0, r: p.w / 2 }); if (q.length > 1) continue; }
    const under = form !== "flat" && form !== "ring" && isBase(o, body), d = form === "flat" ? s : Math.min(deep, under ? o.w : Math.max(s, Math.min(o.w, o.h) * 0.6));
    if (under && body.f.round) { out.push(p.t === "rrect" && upright(p) ? { ...b, t: "tube", r: o.w / 2, len: o.h, axis: "y" } : { ...b, t: "slab", w: o.w, h: o.h, d, in: mask(f), spin: true }); continue; }
    if (p.t !== "poly" && upright(p) && p.t !== "line") out.push(p.t === "rrect" ? { ...b, t: "box", w: o.w, h: o.h, d, rad: p.rad } : { ...b, t: "ball", rx: o.w / 2, ry: o.h / 2, rz: d / 2 });
    else out.push({ ...b, t: "slab", w: Math.max(o.w, 0.2), h: Math.max(o.h, 0.2), d, in: mask(f) });
  }
  return { parts: out, ...(shape.glow ? { glow: shape.glow } : {}) };
}
