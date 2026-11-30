import { useEffect, useMemo, useRef, useState } from "react";
import type { NekoAppearance } from "./engine/neko-engine";
import { nekoShape, type NekoShape } from "./NekoPortrait";
import { coatSwatch } from "./summarize";
import "./NekoBrain.css";

/**
 * 네코의 머릿속 그림(docs/neko-about-page.md §2·§3.4): 지금 네코의 옆모습 실루엣, 그 머리 안에 꽉 들어찬 젤리 조각들.
 *
 * - 실루엣은 엔진이 그린 진짜 네코(nekoShape — 외형별로 한 번 그리고 캐시, 엔진을 띄워 두지 않는다)의 모양만 따서
 *   털색 계열 한 색으로 칠한다(silhouetteColor). 귀·꼬리·몸집이 그대로고 외형을 바꾸면 같이 바뀐다.
 * - 머리 원(nekoShape 가 잰 — 실루엣 밖으로 안 나가는 원) 안을 영역 수만큼 칸으로 나눈다(jellyLayout): 칸끼리 겹치지 않고
 *   맞대며, 넓이가 비중(weight)을 따른다. 같은 비중 목록이면 늘 같은 그림이다(사용자: 동그라미 말고 슬라임처럼, 영역끼리 안 겹치게).
 * - 칸은 조금 줄여 틈을 두고, 모서리를 크게 둥글리고 변을 살짝 부풀려 그린다(jellyPath). 위쪽에 옅은 빛. 변의 부풂이 천천히
 *   출렁인다 — 움직임 줄이기(prefers-reduced-motion)면 멈추고, 화면이 안 보이면 rAF 가 쉰다.
 * - 같은 id 는 늘 같은 색(regionColor — id 글자로 색상을 정한다). "그 밖"은 회색.
 * - 칸을 누르면 그 영역을 고른다(다시 누르면 푼다). 고른 것은 조금 커지고 테가 생긴다.
 *   작은 칸·키보드는 그림 아래 칩(버튼)으로 고른다(SettingsModal BrainSection).
 * - 영역이 없으면 빈 머리(글 없이).
 */
export interface BrainRegionView { id: string; name: string; weight: number; kind?: string }

export const BRAIN_VIEW = { w: 300, h: 250 };
/** 그림 가장자리 여백, 머리 원 안에서 칸들이 쓰는 몫, 칸 사이 틈, 변이 부푸는 높이(그림 좌표) */
const PAD = 8, FILL = 0.97, GAP = 1.5, BULGE = 1.5;

export type Pt = [number, number];
/** 볼록 다각형에서 n·p ≥ t 인 쪽만 남긴다 */
function clip(poly: Pt[], n: Pt, t: number): Pt[] {
  const side = (p: Pt) => p[0] * n[0] + p[1] * n[1] - t;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if (sa >= 0 !== sb >= 0) { const k = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
  }
  return out;
}
/** 다각형의 넓이(부호 있음)와 무게중심 */
function measure(poly: Pt[]): { area: number; cx: number; cy: number } {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = a[0] * b[1] - b[0] * a[1];
    A += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c;
  }
  return Math.abs(A) < 1e-12 ? { area: 0, cx: poly[0]?.[0] ?? 0, cy: poly[0]?.[1] ?? 0 } : { area: A / 2, cx: cx / (3 * A), cy: cy / (3 * A) };
}
/** 반지름 1 인 원(64각형) */
const DISK: Pt[] = Array.from({ length: 64 }, (_, i) => [Math.cos((i / 64) * Math.PI * 2), Math.sin((i / 64) * Math.PI * 2)]);
const DISK_AREA = measure(DISK).area;

/**
 * 비중 목록 → 칸(반지름 1 인 원을 나눈 볼록 다각형). 칸끼리 겹치지 않고 맞대며 넓이가 비중에 비례한다. 순서는 받은 그대로, 비중 0 은 null.
 * 무게 달린 보로노이(power diagram)를 되풀이한다: 씨앗을 제 칸 무게중심으로 옮기고, 칸이 몫보다 작으면 무게를 올린다.
 * 씨앗은 큰 것부터 가운데에서 바깥으로 도는 나선 위(정해진 자리 — 같은 비중이면 같은 그림)
 */
export function jellyLayout(weights: number[]): (Pt[] | null)[] {
  const out: (Pt[] | null)[] = weights.map(() => null);
  const list = weights.map((w, i) => [Math.max(0, w) || 0, i] as const).filter(([w]) => w > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const n = list.length, total = list.reduce((a, [w]) => a + w, 0);
  if (!n) return out;
  const at: Pt[] = list.map((_, k) => { const r = 0.7 * Math.sqrt(k / n), a = k * 2.399963; return [r * Math.cos(a), r * Math.sin(a)]; });
  const pow = list.map(() => 0);
  let cells: Pt[][] = [];
  const cut = () => at.map((p, i) => at.reduce((poly, q, j) => {
    // p 쪽: |x−p|²−pow_i ≤ |x−q|²−pow_j
    if (j === i || !poly.length) return poly;
    return clip(poly, [p[0] - q[0], p[1] - q[1]], (p[0] * p[0] + p[1] * p[1] - q[0] * q[0] - q[1] * q[1] - pow[i] + pow[j]) / 2);
  }, DISK));
  for (let it = 0; it < 160; it++) {
    cells = cut();
    cells.forEach((c, i) => {
      const m = measure(c);
      if (m.area > 0) at[i] = [m.cx, m.cy];
      pow[i] += ((list[i][0] / total) * DISK_AREA - m.area) * 0.35;
    });
  }
  cells = cut();
  list.forEach(([, i], k) => { out[i] = cells[k].length >= 3 ? cells[k] : null; });
  return out;
}

export interface BrainFrame { k: number; ox: number; oy: number; head: { x: number; y: number; r: number } }
/** 실루엣을 그림(BRAIN_VIEW) 안에 맞춘 자리와 그 안의 머리 원. 실루엣이 아직 없으면(그리는 중·못 그림) 그림 가운데에 머리 원만 */
export function brainFrame(shape: Pick<NekoShape, "w" | "h" | "head"> | null): BrainFrame {
  if (!shape) return { k: 0, ox: 0, oy: 0, head: { x: BRAIN_VIEW.w / 2, y: BRAIN_VIEW.h / 2, r: BRAIN_VIEW.h * 0.3 } };
  const k = Math.min((BRAIN_VIEW.w - PAD * 2) / shape.w, (BRAIN_VIEW.h - PAD * 2) / shape.h);
  const ox = (BRAIN_VIEW.w - shape.w * k) / 2, oy = (BRAIN_VIEW.h - shape.h * k) / 2;
  return { k, ox, oy, head: { x: ox + shape.head.x * k, y: oy + shape.head.y * k, r: shape.head.r * k } };
}
/** 영역마다 그림 좌표의 칸(머리 원 안) */
export function brainCells(weights: number[], head: BrainFrame["head"]): (Pt[] | null)[] {
  const R = head.r * FILL;
  return jellyLayout(weights).map((c) => c && c.map(([x, y]): Pt => [head.x + x * R, head.y + y * R]));
}
const inside = (poly: Pt[], x: number, y: number) => {
  const s = Math.sign(measure(poly).area);
  return poly.every((a, i) => { const b = poly[(i + 1) % poly.length]; return s * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) >= 0; });
};
/** 그 점(그림 좌표)의 칸 번호. 없으면 −1 */
export function cellAt(cells: (Pt[] | null)[], x: number, y: number): number {
  return cells.findIndex((c) => !!c && inside(c, x, y));
}

/**
 * 칸 하나의 젤리 윤곽: 안으로 d 만큼 줄이고(틈), 모서리를 크게 둥글리고, 변 가운데를 밖으로 살짝 부풀린다.
 * swell(변 번호) = 그 변이 부푸는 몫 0..1(출렁임). 부풂은 줄인 만큼을 넘지 않아 이웃 칸과 겹치지 않는다
 */
function jellyPath(g: CanvasRenderingContext2D, cell: Pt[], d: number, swell: (e: number) => number) {
  const s = Math.sign(measure(cell).area) || 1;
  // 변마다 안쪽 법선으로 d 만큼 민 선으로 자른다(작은 칸에서 변이 사라져도 된다). 다 사라지면 줄이지 않는다
  let poly = cell.reduce((p, a, i) => {
    const b = cell[(i + 1) % cell.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-s * (b[1] - a[1])) / len, ny = (s * (b[0] - a[0])) / len;
    return clip(p, [nx, ny], nx * a[0] + ny * a[1] + d);
  }, cell);
  if (poly.length < 3) poly = cell;
  const n = poly.length, corner = 0.4 * Math.sqrt(Math.abs(measure(poly).area));
  const edge = (e: number) => {
    const a = poly[e], b = poly[(e + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9, ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, c = Math.min(corner, len / 2);
    const rise = Math.min(BULGE, (len - 2 * c) * 0.12) * swell(e) * 2; // 조절점은 솟는 높이의 두 배
    return { a: [a[0] + ux * c, a[1] + uy * c], b: [b[0] - ux * c, b[1] - uy * c], mid: [(a[0] + b[0]) / 2 + s * uy * rise, (a[1] + b[1]) / 2 - s * ux * rise], v: b };
  };
  g.beginPath();
  const first = edge(0);
  g.moveTo(first.a[0], first.a[1]);
  for (let e = 0; e < n; e++) {
    const { b, mid, v } = edge(e), next = edge((e + 1) % n);
    g.quadraticCurveTo(mid[0], mid[1], b[0], b[1]);
    g.quadraticCurveTo(v[0], v[1], next.a[0], next.a[1]);
  }
  g.closePath();
}

/** oklch → #rrggbb(캔버스·옛 웹뷰도 같은 색으로 칠하게) */
function oklch(L: number, C: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return "#" + lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, "0")).join("");
}
/** #rrggbb → [L, C, h°] */
function toOklch(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}
/**
 * 실루엣 색: 털색의 색상은 그대로, 진하기는 누르고(0.09 까지 — 쨍한 맞춤 색도 차분하게), 밝기는 바탕과 구분되는 범위로 당긴다.
 * 밝은 바탕에선 0.24~0.78(흰 털이 바탕에 묻히지 않게), 어두운 바탕에선 0.46~0.8(검은 털이 묻히지 않게) — 위 끝은 파스텔 칸이 보일 만큼
 */
export function silhouetteColor(fur: string, dark: boolean): string {
  const [L, C, h] = toOklch(/^#[0-9a-f]{6}$/i.test(fur) ? fur : "#161418");
  return oklch(Math.min(dark ? 0.8 : 0.78, Math.max(dark ? 0.46 : 0.24, L)), Math.min(C, 0.09), h);
}
/** 영역 색: id 글자로 색상을 정한다(같은 id 는 늘 같은 색). 실루엣 위에서 보이는 파스텔. "그 밖"은 회색 */
export function regionColor(r: { id: string; kind?: string }): string {
  if (r.kind === "other") return oklch(0.84, 0.01, 285);
  let h = 2166136261;
  for (let i = 0; i < r.id.length; i++) h = Math.imul(h ^ r.id.charCodeAt(i), 16777619);
  // 색상만으론 여섯 영역 중 둘이 비슷해지기 쉽다 — 밝기 셋·진하기 둘도 id 로 정해 겹쳐 보일 일을 줄인다
  const u = h >>> 0;
  return oklch([0.8, 0.85, 0.9][(u >>> 9) % 3], [0.07, 0.1][(u >>> 12) % 2], u % 360);
}

/** 그림 한 장. scale = 그림 좌표 1 이 캔버스 px 몇인지, px = 화면 1px 이 캔버스 px 몇인지(선 굵기를 화면 기준으로), t = 출렁임 시각(초) */
function paint(g: CanvasRenderingContext2D, o: {
  scale: number; px: number; sil: HTMLCanvasElement | null; t: number;
  shown: { r: BrainRegionView; c: Pt[]; i: number }[]; picked: string | null;
}) {
  const { scale, px } = o, lw = (n: number) => (n * px) / scale;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  if (o.sil) g.drawImage(o.sil, 0, 0);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.lineJoin = "round";
  // 고른 칸은 맨 나중에(조금 커져 이웃 위로 올라온다)
  for (const { r, c, i } of [...o.shown].sort((p, q) => +(p.r.id === o.picked) - +(q.r.id === o.picked))) {
    const on = o.picked === r.id, m = measure(c), ys = c.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    g.save();
    if (on) { g.translate(m.cx, m.cy); g.scale(1.05, 1.05); g.translate(-m.cx, -m.cy); }
    jellyPath(g, c, GAP / 2 + BULGE, (e) => 0.6 + 0.4 * Math.sin(o.t * 1.1 + i * 2.1 + e * 1.7));
    if (on) { g.strokeStyle = "#2b2230"; g.lineWidth = lw(5.5); g.stroke(); g.strokeStyle = "#fff"; g.lineWidth = lw(3); g.stroke(); }
    g.fillStyle = regionColor(r); g.fill();
    // 반질한 느낌: 위쪽에 옅은 빛, 아래쪽에 옅은 그늘
    const shine = g.createLinearGradient(0, y0, 0, y1);
    shine.addColorStop(0, "rgba(255,255,255,0.6)"); shine.addColorStop(0.5, "rgba(255,255,255,0)");
    shine.addColorStop(0.65, "rgba(43,34,48,0)"); shine.addColorStop(1, "rgba(43,34,48,0.14)");
    g.fillStyle = shine; g.fill();
    g.restore();
  }
}

/** 바탕이 어두운가: 글자 색이 밝으면 어두운 테마다. 색 글자(oklch(...) 로도 온다)는 캔버스에 찍어 읽는다 */
function isDark(color: string): boolean {
  const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!g) return false;
  g.fillStyle = color; g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  return 0.299 * r + 0.587 * gr + 0.114 * b > 140;
}

export function NekoBrain({ regions, picked, onPick, appearance }: {
  regions: BrainRegionView[];
  picked: string | null;
  /** 영역을 눌렀다(고른 것을 다시 누르면 null) */
  onPick: (id: string | null) => void;
  appearance: NekoAppearance;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = JSON.stringify(appearance);
  const [got, setGot] = useState<{ look: string; shape: NekoShape; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    let alive = true;
    nekoShape(appearance).then((shape) => {
      const img = new Image();
      // 그림이 풀리면 실루엣까지, 그 전(과 그림을 못 푸는 곳)엔 자리만 맞춘다
      img.onload = () => alive && setGot({ look, shape, img });
      img.src = shape.url;
      if (alive) setGot({ look, shape, img });
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- look 이 appearance 를 대신한다
  }, [look]);
  const shape = got?.look === look ? got.shape : null, img = shape && got!.img.complete && got!.img.naturalWidth ? got!.img : null;

  const key = regions.map((r) => r.weight).join(","), at = shape ? `${shape.w},${shape.h},${shape.head.x},${shape.head.y},${shape.head.r}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 비중·실루엣이 같으면 같은 그림
  const frame = useMemo(() => brainFrame(shape), [at]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cells = useMemo(() => brainCells(regions.map((r) => r.weight), frame.head), [key, frame]);
  const fur = coatSwatch(appearance);
  const names = regions.map((r) => `${r.id}\n${r.kind ?? ""}`).join("\n");

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const shown = regions.map((r, i) => ({ r, c: cells[i], i })).filter((x): x is { r: BrainRegionView; c: Pt[]; i: number } => !!x.c);
    // 실루엣은 크기·색이 바뀔 때만 다시 칠한다(출렁일 때마다 큰 그림을 줄이지 않게)
    let sil: HTMLCanvasElement | null = null, silKey = "";
    const draw = (t = 0) => {
      const w = cv.clientWidth, dpr = Math.min(window.devicePixelRatio || 1, 3);
      const g = w > 0 ? cv.getContext("2d") : null;
      if (!g) return false; // 아직 자리가 없거나(숨김) 캔버스를 못 쓰는 곳
      const bw = Math.round(w * dpr), bh = Math.round(((w * BRAIN_VIEW.h) / BRAIN_VIEW.w) * dpr), scale = bw / BRAIN_VIEW.w;
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      const color = img && shape ? silhouetteColor(fur, isDark(getComputedStyle(cv).color)) : "";
      if (silKey !== `${bw},${color}`) {
        silKey = `${bw},${color}`;
        sil = color ? document.createElement("canvas") : null;
        const sg = sil?.getContext("2d");
        if (sil && sg && img && shape) {
          // 모양(알파) 위에만 한 색을 칠한다
          sil.width = bw; sil.height = bh;
          sg.imageSmoothingQuality = "high";
          sg.drawImage(img, frame.ox * scale, frame.oy * scale, shape.w * frame.k * scale, shape.h * frame.k * scale);
          sg.globalCompositeOperation = "source-in";
          sg.fillStyle = color; sg.fillRect(0, 0, bw, bh);
        }
      }
      paint(g, { scale, px: dpr, sil, t, shown, picked });
      return true;
    };
    const redraw = () => { draw(); };
    // 출렁임: 1초에 20장쯤. 움직임 줄이기면 멈춘 그림 — 화면이 안 보이면 rAF 가 돌지 않는다
    let raf = 0, last = 0;
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (now - last >= 50) { last = now; draw(now / 1000); } };
    if (draw() && shown.length && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) raf = requestAnimationFrame(tick);
    // 폭이 바뀌거나 테마가 바뀌면(실루엣 밝기가 바탕을 따른다) 다시 그린다
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(redraw);
    ro?.observe(cv);
    const mo = new MutationObserver(redraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); mo.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names·cells 가 regions 를 대신한다
  }, [cells, names, picked, fur, frame, img]);

  /** 누른 점의 영역 */
  const regionAt = (e: { clientX: number; clientY: number }) => {
    const b = ref.current?.getBoundingClientRect();
    if (!b?.width) return null;
    const i = cellAt(cells, ((e.clientX - b.left) / b.width) * BRAIN_VIEW.w, ((e.clientY - b.top) / b.height) * BRAIN_VIEW.h);
    return i >= 0 ? regions[i] : null;
  };
  return (
    <canvas
      ref={ref}
      className="neko-brain"
      role="img"
      aria-label="머릿속"
      onClick={(e) => { const r = regionAt(e); if (r) onPick(picked === r.id ? null : r.id); }}
      onPointerMove={(e) => { e.currentTarget.style.cursor = regionAt(e) ? "pointer" : ""; }}
    />
  );
}
