import { useMemo } from "react";
import type { NekoAppearance } from "./engine/neko-engine";
import { coatSwatch } from "./summarize";
import "./NekoBrain.css";

/**
 * 네코의 머릿속 그림(docs/neko-about-page.md §2·§3.4): 고양이 옆모습 안에 뇌가 보이고, 뇌 안을 영역 비중(weight)대로 나눠 칠한다.
 *
 * - 영역 수는 날마다 바뀐다(0~8). 진짜 뇌 엽 모양에 맞추지 않고, 뇌 안의 점들을 무게 비율대로 둘씩 갈라 간다(brainLayout) —
 *   넓이가 비중을 따르고, 가르는 선이 번갈아 기울어 조각보처럼 보인다. 같은 비중 목록이면 늘 같은 그림이다.
 * - 같은 id 는 늘 같은 색(regionColor — id 글자로 색상을 정한다). "그 밖"은 회색.
 * - 영역은 누를 수 있다(버튼). 고른 영역만 진하게, 나머지는 흐리게. 이름은 조각에 들어갈 때만 그림 안에 쓰고, 그림 아래 칩에 전부 있다.
 * - 주제가 없으면 빈 뇌(글 없이). 옆모습은 네코 털색·눈 색·귀 모양을 따른다.
 */
export interface BrainRegionView { id: string; name: string; weight: number; kind?: string }

export const BRAIN_VIEW = { w: 300, h: 210 };
/** 뇌 = 타원 셋의 합집합: [가운데 x, y, 반지름 x, y, 기울기] — 대뇌, 아래쪽 불룩, 소뇌 */
const LOBES: [number, number, number, number, number][] = [
  [126, 96, 66, 42, -0.1],
  [150, 122, 38, 19, 0.08],
  [72, 126, 22, 16, 0.3],
];
const inLobe = ([cx, cy, rx, ry, rot]: (typeof LOBES)[number], x: number, y: number) => {
  const c = Math.cos(rot), s = Math.sin(rot), dx = x - cx, dy = y - cy;
  return ((dx * c + dy * s) / rx) ** 2 + ((-dx * s + dy * c) / ry) ** 2 <= 1;
};
export const inBrain = (x: number, y: number) => LOBES.some((l) => inLobe(l, x, y));

type Pt = [number, number];
const STEP = 2.5;
/** 뇌 안의 격자 점(넓이를 세는 데 쓴다) */
const POINTS: Pt[] = (() => {
  const out: Pt[] = [];
  for (let x = 40; x <= 200; x += STEP) for (let y = 44; y <= 150; y += STEP) if (inBrain(x, y)) out.push([x, y]);
  return out;
})();

/** 볼록 다각형을 선 n·p = t 로 자른다(keep −1 이면 작은 쪽) */
function clip(poly: Pt[], n: Pt, t: number, keep: 1 | -1): Pt[] {
  const side = (p: Pt) => keep * (p[0] * n[0] + p[1] * n[1] - t);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if (sa >= 0 !== sb >= 0) { const k = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
  }
  return out;
}

export interface BrainPiece { poly: Pt[]; cx: number; cy: number; w: number; h: number; share: number }
/**
 * 비중 목록 → 영역마다 조각(뇌 모양으로 잘라 그릴 볼록 다각형, 가운데, 가로세로, 실제 넓이 몫). 순서는 받은 그대로 돌려준다.
 * 무게가 반에 가깝게 둘로 나누고, 그 점들의 긴 쪽을 가르는 선(번갈아 살짝 기울임)을 무게 비율 자리에 긋고, 다시 나눈다
 */
export function brainLayout(weights: number[]): (BrainPiece | null)[] {
  const out: (BrainPiece | null)[] = weights.map(() => null);
  const idx = weights.map((w, i) => [Math.max(0, w) || 0, i] as const).filter(([w]) => w > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  if (!idx.length) return out;
  const box: Pt[] = [[0, 0], [BRAIN_VIEW.w, 0], [BRAIN_VIEW.w, BRAIN_VIEW.h], [0, BRAIN_VIEW.h]];
  const split = (list: (readonly [number, number])[], poly: Pt[], pts: Pt[], depth: number) => {
    if (list.length === 1 || pts.length < 2) {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = Math.max(1, pts.length);
      const piece = { poly, cx: xs.reduce((a, b) => a + b, 0) / n, cy: ys.reduce((a, b) => a + b, 0) / n,
        w: pts.length ? Math.max(...xs) - Math.min(...xs) : 0, h: pts.length ? Math.max(...ys) - Math.min(...ys) : 0, share: pts.length / POINTS.length };
      // 점이 모자라 더 못 가르면 남은 영역은 같은 조각에(아주 작은 비중 — 그림에선 첫 영역만 보인다)
      out[list[0][1]] = piece;
      return;
    }
    const total = list.reduce((a, [w]) => a + w, 0);
    let k = 1, acc = 0, best = Infinity;
    for (let i = 0, a = 0; i < list.length - 1; i++) { a += list[i][0]; const d = Math.abs(a - total / 2); if (d < best) { best = d; k = i + 1; acc = a; } }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const wide = Math.max(...xs) - Math.min(...xs) >= (Math.max(...ys) - Math.min(...ys)) * 1.1;
    const ang = (wide ? 0 : Math.PI / 2) + (depth % 2 ? -0.24 : 0.24);
    const n: Pt = [Math.cos(ang), Math.sin(ang)];
    const sorted = pts.map((p) => [p[0] * n[0] + p[1] * n[1], p] as const).sort((a, b) => a[0] - b[0]);
    const cut = Math.min(sorted.length - 1, Math.max(1, Math.round((sorted.length * acc) / total)));
    const t = (sorted[cut - 1][0] + sorted[cut][0]) / 2;
    split(list.slice(0, k), clip(poly, n, t, -1), sorted.slice(0, cut).map((s) => s[1]), depth + 1);
    split(list.slice(k), clip(poly, n, t, 1), sorted.slice(cut).map((s) => s[1]), depth + 1);
  };
  split(idx, box, POINTS, 0);
  return out;
}

/** 영역 색: id 글자로 색상을 정한다(같은 id 는 늘 같은 색). "그 밖"은 회색 */
export function regionColor(r: { id: string; kind?: string }): string {
  if (r.kind === "other") return "oklch(0.8 0.012 285)";
  let h = 2166136261;
  for (let i = 0; i < r.id.length; i++) h = Math.imul(h ^ r.id.charCodeAt(i), 16777619);
  // 색상만으론 여섯 영역 중 둘이 비슷해지기 쉽다 — 밝기 셋·진하기 둘도 id 로 정해 겹쳐 보일 일을 줄인다
  const u = h >>> 0;
  return `oklch(${[0.74, 0.8, 0.86][(u >>> 9) % 3]} ${[0.075, 0.115][(u >>> 12) % 2]} ${u % 360})`;
}

const EYE: Record<NekoAppearance["eye"], string> = { yellow: "#e9c13c", white: "#eef0f2", green: "#8fc45a", blue: "#6aa9e0" };
/** 귀(가까운 쪽) 윤곽: 뒤 밑동 (92,40) → … → 앞 밑동 (138,34) */
const EAR: Record<NekoAppearance["ear"], string> = {
  pointy: "L 104 6 L 138 34",
  round: "C 92 20 100 8 112 8 C 124 8 134 20 138 34",
  fold: "L 108 18 C 118 16 128 22 138 34",
};
const FAR_EAR: Record<NekoAppearance["ear"], string> = {
  pointy: "M 122 40 L 146 10 L 170 42 Z",
  round: "M 122 40 C 124 22 134 12 146 12 C 158 12 166 26 170 42 Z",
  fold: "M 124 40 L 146 22 C 156 22 164 30 170 42 Z",
};
const headPath = (ear: NekoAppearance["ear"]) =>
  `M 70 210 C 40 182 34 122 52 84 C 62 62 78 46 92 40 ${EAR[ear]} C 170 34 200 52 214 78 C 226 92 246 104 258 116 ` +
  "C 265 122 262 133 252 135 C 250 147 240 157 226 161 C 206 168 186 172 172 186 L 160 210 Z";
/** 밝은 털이면 어두운 선, 어두운 털이면 밝은 선 */
function inkOn(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16), l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.55 ? "rgba(40, 30, 44, 0.55)" : "rgba(255, 255, 255, 0.5)";
}

export function NekoBrain({ regions, picked, onPick, appearance }: {
  regions: BrainRegionView[];
  picked: string | null;
  /** 영역을 눌렀다(고른 것을 다시 누르면 null) */
  onPick: (id: string | null) => void;
  appearance: Pick<NekoAppearance, "coat" | "color" | "eye" | "ear">;
}) {
  const key = regions.map((r) => r.weight).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 비중이 같으면 같은 그림
  const pieces = useMemo(() => brainLayout(regions.map((r) => r.weight)), [key]);
  const fur = /^#[0-9a-f]{6}$/i.test(coatSwatch(appearance as NekoAppearance)) ? coatSwatch(appearance as NekoAppearance) : "#161418";
  const ink = inkOn(fur);
  const lobes = (extra: React.SVGProps<SVGEllipseElement>) => LOBES.map(([cx, cy, rx, ry, rot], i) => (
    <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} transform={`rotate(${(rot * 180) / Math.PI} ${cx} ${cy})`} {...extra} />
  ));
  const shown = regions.map((r, i) => ({ r, p: pieces[i] })).filter((x): x is { r: BrainRegionView; p: BrainPiece } => !!x.p && x.p.share > 0);
  return (
    <svg className="neko-brain" viewBox={`0 0 ${BRAIN_VIEW.w} ${BRAIN_VIEW.h}`} role="group" aria-label="머릿속">
      <defs><clipPath id="neko-brain-clip">{lobes({})}</clipPath></defs>
      {/* 옆모습(오른쪽을 본다): 먼 귀 → 머리 → 눈·코·수염 */}
      <path d={FAR_EAR[appearance.ear] ?? FAR_EAR.pointy} fill={fur} className="neko-brain__far" />
      <path d={headPath(EAR[appearance.ear] ? appearance.ear : "pointy")} fill={fur} className="neko-brain__head" />
      <ellipse cx="216" cy="100" rx="7" ry="8" fill={EYE[appearance.eye] ?? EYE.yellow} />
      <ellipse cx="218" cy="100" rx="2.6" ry="6" fill="#1b1820" />
      <path d="M 252 122 q 6 3 3 9 q -5 1 -7 -3 z" fill="#d98f96" />
      <path d="M 250 135 q -8 8 -20 6" fill="none" stroke={ink} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M 240 128 l 34 -8 M 240 132 l 36 2 M 239 136 l 32 11" fill="none" stroke={ink} strokeWidth="1" strokeLinecap="round" />
      {/* 뇌: 밝은 테(어떤 털색 위에서도 보이게) → 윤곽선 → 영역 */}
      <g className="neko-brain__halo">{lobes({})}</g>
      <g className="neko-brain__rim">{lobes({})}</g>
      <g clipPath="url(#neko-brain-clip)">
        <rect x="0" y="0" width={BRAIN_VIEW.w} height={BRAIN_VIEW.h} className="neko-brain__empty" />
        {shown.map(({ r, p }) => (
          <polygon
            key={r.id}
            points={p.poly.map((q) => q.join(",")).join(" ")}
            fill={regionColor(r)}
            className={`neko-brain__piece${picked && picked !== r.id ? " neko-brain__piece--dim" : ""}${picked === r.id ? " neko-brain__piece--on" : ""}`}
            role="button" tabIndex={0} aria-label={r.name} aria-pressed={picked === r.id}
            onClick={() => onPick(picked === r.id ? null : r.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(picked === r.id ? null : r.id); } }}
          />
        ))}
        {/* 주름(무늬만 — 누르기는 아래 조각이 받는다) */}
        <path
          className="neko-brain__folds"
          d="M 70 92 q 16 -14 30 0 t 30 0 t 30 0 t 28 0 M 78 112 q 14 -12 28 0 t 28 0 t 28 0 t 26 0 M 96 72 q 14 -12 28 0 t 28 0 t 26 0 M 118 130 q 12 -9 24 0 t 24 0 t 20 0 M 58 126 q 8 -8 16 0 t 14 0"
        />
        {shown.map(({ r, p }) => (p.w >= r.name.length * 11 + 6 && p.h >= 18 ? (
          <text key={r.id} x={p.cx} y={p.cy + 4} textAnchor="middle" className={`neko-brain__name${picked && picked !== r.id ? " neko-brain__name--dim" : ""}`}>{r.name}</text>
        ) : null))}
      </g>
    </svg>
  );
}
