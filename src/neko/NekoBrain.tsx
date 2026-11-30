import { useEffect, useMemo, useRef, useState } from "react";
import type { NekoAppearance } from "./engine/neko-engine";
import { nekoShape, type NekoShape } from "./NekoPortrait";
import { coatSwatch } from "./summarize";
import "./NekoBrain.css";

/**
 * 네코의 머릿속 그림(docs/neko-about-page.md §2·§3.4): 지금 네코의 옆모습 실루엣, 그 머리 안에 동그라미 다발.
 *
 * - 실루엣은 엔진이 그린 진짜 네코(nekoShape — 외형별로 한 번 그리고 캐시, 엔진을 띄워 두지 않는다)의 모양만 따서
 *   털색 계열 한 색으로 칠한다(silhouetteColor). 귀·꼬리·몸집이 그대로고 외형을 바꾸면 같이 바뀐다.
 * - 영역마다 동그라미 하나, 넓이가 비중(weight)을 따른다. 큰 것부터 가운데에 붙여 가며 살짝 겹치게 뭉친다(bubbleLayout).
 *   같은 비중 목록이면 늘 같은 그림이다. 다발은 머리 원(nekoShape 가 잰 — 실루엣 밖으로 안 나가는 원) 안에 맞춰 줄인다.
 * - 같은 id 는 늘 같은 색(regionColor — id 글자로 색상을 정한다). "그 밖"은 회색.
 * - 동그라미를 누르면 그 영역을 고른다(다시 누르면 푼다). 고른 것은 조금 커지고 테가 굵어진다.
 *   작은 동그라미·키보드는 그림 아래 칩(버튼)으로 고른다(SettingsModal BrainSection).
 * - 영역이 없으면 빈 머리(글 없이).
 */
export interface BrainRegionView { id: string; name: string; weight: number; kind?: string }

export const BRAIN_VIEW = { w: 300, h: 250 };
/** 그림 가장자리 여백, 머리 원 안에서 다발이 쓰는 몫(흰 테가 머리 밖으로 안 나가게), 이웃 동그라미가 겹치는 정도(1 = 맞닿음) */
const PAD = 8, FILL = 0.92, OVERLAP = 0.86;

export interface Bubble { x: number; y: number; r: number }

/**
 * 비중 목록 → 동그라미(가운데 0,0 · 반지름 1 인 원 안에 꼭 맞게). 넓이가 비중에 비례한다. 순서는 받은 그대로, 비중 0 은 null.
 * 큰 것부터: 첫째는 가운데, 다음부터는 이미 놓인 둘에 살짝 겹쳐 닿는 자리 가운데 다발 한가운데에 가장 가까운 곳
 */
export function bubbleLayout(weights: number[]): (Bubble | null)[] {
  const out: (Bubble | null)[] = weights.map(() => null);
  const list = weights.map((w, i) => [Math.sqrt(Math.max(0, w) || 0), i] as const).filter(([r]) => r > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const put: Bubble[] = [];
  for (const [r] of list) {
    if (!put.length) { put.push({ x: 0, y: 0, r }); continue; }
    if (put.length === 1) { const d = (put[0].r + r) * OVERLAP; put.push({ x: d * Math.cos(-0.5), y: d * Math.sin(-0.5), r }); continue; }
    let best: Bubble | null = null, bestD = Infinity;
    for (let i = 0; i < put.length; i++) for (let j = i + 1; j < put.length; j++) {
      // a·b 에서 각각 da·db 떨어진 두 점(두 원의 만나는 점)
      const a = put[i], b = put[j], da = (a.r + r) * OVERLAP, db = (b.r + r) * OVERLAP, d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > da + db || d < Math.abs(da - db) || !d) continue;
      const t = (da * da - db * db + d * d) / (2 * d), h = Math.sqrt(Math.max(0, da * da - t * t)), ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
      for (const s of [1, -1]) {
        const x = a.x + ux * t - uy * h * s, y = a.y + uy * t + ux * h * s, far = Math.hypot(x, y);
        if (far < bestD - 1e-9 && put.every((p) => Math.hypot(p.x - x, p.y - y) >= (p.r + r) * OVERLAP - 1e-6)) { best = { x, y, r }; bestD = far; }
      }
    }
    // 닿을 자리가 없을 일은 없지만(바깥쪽은 늘 빈다) 그래도 그리게: 오른쪽 끝에
    put.push(best ?? { x: Math.max(...put.map((p) => p.x + p.r)) + r * OVERLAP, y: 0, r });
  }
  // 다발을 감싸는 원: 가장 먼 동그라미 쪽으로 조금씩 가운데를 옮긴다(점점 작게)
  let cx = 0, cy = 0;
  const reach = (p: Bubble) => Math.hypot(p.x - cx, p.y - cy) + p.r;
  for (let n = 0; n < 200 && put.length > 1; n++) {
    const far = put.reduce((a, p) => (reach(p) > reach(a) ? p : a));
    cx += (far.x - cx) / (n + 2); cy += (far.y - cy) / (n + 2);
  }
  const R = Math.max(...put.map(reach), 1e-9);
  list.forEach(([, i], n) => { out[i] = { x: (put[n].x - cx) / R, y: (put[n].y - cy) / R, r: put[n].r / R }; });
  return out;
}

export interface BrainFrame { k: number; ox: number; oy: number; head: Bubble }
/** 실루엣을 그림(BRAIN_VIEW) 안에 맞춘 자리와 그 안의 머리 원. 실루엣이 아직 없으면(그리는 중·못 그림) 그림 가운데에 머리 원만 */
export function brainFrame(shape: Pick<NekoShape, "w" | "h" | "head"> | null): BrainFrame {
  if (!shape) return { k: 0, ox: 0, oy: 0, head: { x: BRAIN_VIEW.w / 2, y: BRAIN_VIEW.h / 2, r: BRAIN_VIEW.h * 0.3 } };
  const k = Math.min((BRAIN_VIEW.w - PAD * 2) / shape.w, (BRAIN_VIEW.h - PAD * 2) / shape.h);
  const ox = (BRAIN_VIEW.w - shape.w * k) / 2, oy = (BRAIN_VIEW.h - shape.h * k) / 2;
  return { k, ox, oy, head: { x: ox + shape.head.x * k, y: oy + shape.head.y * k, r: shape.head.r * k } };
}
/** 영역마다 그림 좌표의 동그라미(머리 원 안) */
export function brainBubbles(weights: number[], head: Bubble): (Bubble | null)[] {
  const R = head.r * FILL;
  return bubbleLayout(weights).map((b) => b && { x: head.x + b.x * R, y: head.y + b.y * R, r: b.r * R });
}
/** 그 점(그림 좌표)의 동그라미 번호. 겹친 곳은 위에 그린 것(작은 것). 없으면 −1 */
export function bubbleAt(bubbles: (Bubble | null)[], x: number, y: number): number {
  let hit = -1;
  bubbles.forEach((b, i) => { if (b && Math.hypot(b.x - x, b.y - y) <= b.r && (hit < 0 || b.r < bubbles[hit]!.r)) hit = i; });
  return hit;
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
 * 밝은 바탕에선 0.24~0.78(흰 털이 바탕에 묻히지 않게), 어두운 바탕에선 0.46~0.8(검은 털이 묻히지 않게) — 위 끝은 파스텔 동그라미가 보일 만큼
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

/** 그림 한 장. scale = 그림 좌표 1 이 캔버스 px 몇인지, px = 화면 1px 이 캔버스 px 몇인지(선 굵기를 화면 기준으로) */
function paint(g: CanvasRenderingContext2D, o: {
  scale: number; px: number; frame: BrainFrame; img: HTMLImageElement | null; shape: NekoShape | null; fur: string;
  shown: { r: BrainRegionView; b: Bubble }[]; picked: string | null;
}) {
  const { scale, px, frame } = o, lw = (n: number) => (n * px) / scale;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  // 실루엣: 모양(알파) 위에만 한 색을 칠한다
  if (o.img && o.shape) {
    g.imageSmoothingQuality = "high";
    g.drawImage(o.img, frame.ox, frame.oy, o.shape.w * frame.k, o.shape.h * frame.k);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = o.fur; g.fillRect(0, 0, BRAIN_VIEW.w, BRAIN_VIEW.h);
    g.globalCompositeOperation = "source-over";
  }
  // 동그라미: 큰 것부터, 저마다 흰 테를 두르고(겹친 자리가 구름처럼 갈린다) 색을 채운다
  const circle = (b: Bubble, r: number) => { g.beginPath(); g.arc(b.x, b.y, Math.max(0, r), 0, Math.PI * 2); };
  for (const { r, b } of [...o.shown].sort((p, q) => q.b.r - p.b.r)) {
    const on = o.picked === r.id, rr = b.r * (on ? 1.06 : 1);
    if (on) { circle(b, rr + lw(4)); g.fillStyle = "#2b2230"; g.fill(); } // 고른 것: 흰 테를 굵게, 그 밖에 어두운 선(밝은 실루엣에서도 보이게)
    circle(b, rr + lw(on ? 2.8 : 1.6)); g.fillStyle = "#fff"; g.fill();
    circle(b, rr); g.fillStyle = regionColor(r); g.fill();
    // 위쪽에 옅은 빛(비눗방울처럼)
    circle({ x: b.x - rr * 0.3, y: b.y - rr * 0.34, r: 0 }, rr * 0.2); g.fillStyle = "rgba(255,255,255,0.55)"; g.fill();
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
  const bubbles = useMemo(() => brainBubbles(regions.map((r) => r.weight), frame.head), [key, frame]);
  const fur = coatSwatch(appearance);
  const names = regions.map((r) => `${r.id}\n${r.kind ?? ""}`).join("\n");

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const w = cv.clientWidth, dpr = Math.min(window.devicePixelRatio || 1, 3);
      const g = w > 0 ? cv.getContext("2d") : null;
      if (!g) return; // 아직 자리가 없거나(숨김) 캔버스를 못 쓰는 곳
      const bw = Math.round(w * dpr), bh = Math.round(((w * BRAIN_VIEW.h) / BRAIN_VIEW.w) * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      paint(g, {
        scale: bw / BRAIN_VIEW.w, px: dpr, frame, img, shape, fur: silhouetteColor(fur, isDark(getComputedStyle(cv).color)),
        shown: regions.map((r, i) => ({ r, b: bubbles[i] })).filter((x): x is { r: BrainRegionView; b: Bubble } => !!x.b),
        picked,
      });
    };
    draw();
    // 폭이 바뀌거나 테마가 바뀌면(실루엣 밝기가 바탕을 따른다) 다시 그린다
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    ro?.observe(cv);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => { ro?.disconnect(); mo.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names·bubbles 가 regions 를 대신한다
  }, [bubbles, names, picked, fur, frame, img]);

  /** 누른 점의 영역 */
  const regionAt = (e: { clientX: number; clientY: number }) => {
    const b = ref.current?.getBoundingClientRect();
    if (!b?.width) return null;
    const i = bubbleAt(bubbles, ((e.clientX - b.left) / b.width) * BRAIN_VIEW.w, ((e.clientY - b.top) / b.height) * BRAIN_VIEW.h);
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
