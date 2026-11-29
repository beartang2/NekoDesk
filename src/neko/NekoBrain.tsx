import { useEffect, useMemo, useRef } from "react";
import type { NekoAppearance } from "./engine/neko-engine";
import { coatSwatch } from "./summarize";
import "./NekoBrain.css";

/**
 * 네코의 머릿속 그림(docs/neko-about-page.md §2·§3.4): 고양이 옆모습 안에 뇌가 보이고, 뇌 안을 영역 비중(weight)대로 나눠 칠한다.
 *
 * - 캔버스에 아이콘처럼 테두리 선으로 그린다(사용자: SVG 옆모습이 쥐처럼 보였다 — 주둥이가 길고 귀가 작았다). 머리는 원 하나에서 시작해
 *   귀는 크고 뾰족하게 머리 위 뒤쪽에, 주둥이는 원 밖으로 조금만(지름의 0.12), 눈은 앞쪽 가운데 높이, 턱은 짧게. 선 굵기는 그린 크기와
 *   상관없이 화면 2px. 선 색은 글자 색(테마를 따른다), 털색은 머리 안에 옅게, 눈 색은 눈에.
 * - 영역 수는 날마다 바뀐다(0~8). 진짜 뇌 엽 모양에 맞추지 않고, 뇌 안의 점들을 무게 비율대로 둘씩 갈라 간다(brainLayout) —
 *   넓이가 비중을 따르고, 가르는 선이 번갈아 기울어 조각보처럼 보인다. 같은 비중 목록이면 늘 같은 그림이다.
 * - 같은 id 는 늘 같은 색(regionColor — id 글자로 색상을 정한다). "그 밖"은 회색.
 * - 조각을 누르면 그 영역을 고른다(다시 누르면 푼다). 고른 영역만 진하게, 나머지는 흐리게. 이름은 조각에 들어갈 때만 그림 안에 쓴다 —
 *   키보드·작은 조각은 그림 아래 칩(버튼)으로 고른다(SettingsModal BrainSection).
 * - 주제가 없으면 빈 뇌(글 없이).
 */
export interface BrainRegionView { id: string; name: string; weight: number; kind?: string }

export const BRAIN_VIEW = { w: 300, h: 250 };
/** 머리 = 이 원에서 시작한다 */
const SKULL = { x: 135, y: 140, r: 82 };
/** 뇌 = 타원 셋의 합집합: [가운데 x, y, 반지름 x, y, 기울기] — 대뇌, 아래쪽 불룩, 소뇌. 머리 원 안 위·뒤쪽(눈 뒤) */
const LOBES: [number, number, number, number, number][] = [
  [118, 122, 56, 38, -0.1],
  [138, 146, 32, 16, 0.08],
  [82, 148, 18, 13, 0.3],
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
  for (let x = 50; x <= 185; x += STEP) for (let y = 76; y <= 170; y += STEP) if (inBrain(x, y)) out.push([x, y]);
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

/** oklch → #rrggbb(캔버스·옛 웹뷰도 같은 색으로 칠하게) */
function oklch(L: number, C: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return "#" + lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, "0")).join("");
}
/** 영역 색: id 글자로 색상을 정한다(같은 id 는 늘 같은 색). "그 밖"은 회색 */
export function regionColor(r: { id: string; kind?: string }): string {
  if (r.kind === "other") return oklch(0.8, 0.012, 285);
  let h = 2166136261;
  for (let i = 0; i < r.id.length; i++) h = Math.imul(h ^ r.id.charCodeAt(i), 16777619);
  // 색상만으론 여섯 영역 중 둘이 비슷해지기 쉽다 — 밝기 셋·진하기 둘도 id 로 정해 겹쳐 보일 일을 줄인다
  const u = h >>> 0;
  return oklch([0.74, 0.8, 0.86][(u >>> 9) % 3], [0.075, 0.115][(u >>> 12) % 2], u % 360);
}

/** 그 점(그림 좌표)의 조각 번호. 뇌 밖이거나 조각이 없으면 −1 */
export function pieceAt(pieces: (BrainPiece | null)[], x: number, y: number): number {
  if (!inBrain(x, y)) return -1;
  return pieces.findIndex((p) => {
    if (!p || p.share <= 0) return false;
    let sign = 0;
    for (let i = 0; i < p.poly.length; i++) {
      const a = p.poly[i], b = p.poly[(i + 1) % p.poly.length], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      if (Math.abs(c) < 1e-9) continue;
      if (sign && Math.sign(c) !== sign) return false;
      sign = Math.sign(c);
    }
    return true;
  });
}

const EYE: Record<NekoAppearance["eye"], string> = { yellow: "#e9c13c", white: "#eef0f2", green: "#8fc45a", blue: "#6aa9e0" };
const rad = (deg: number) => (deg * Math.PI) / 180;
const onSkull = (deg: number): Pt => [SKULL.x + SKULL.r * Math.cos(rad(deg)), SKULL.y + SKULL.r * Math.sin(rad(deg))];
/** 귀 밑동(머리 원 위): 뒤 232°, 앞 282°(캔버스 각 — 0 = 오른쪽, 시계 방향) */
const EAR_BACK = 232, EAR_FRONT = 282;

/** 머리 윤곽(오른쪽을 본다): 목 뒤 → 뒤통수 → 귀 → 이마 → 코 → 턱 → 목 앞. 닫지 않는다(아래는 열린 선) */
function headPath(g: CanvasRenderingContext2D, ear: NekoAppearance["ear"]) {
  const [fx, fy] = onSkull(EAR_FRONT);
  g.beginPath();
  g.moveTo(60, BRAIN_VIEW.h);
  g.bezierCurveTo(56, 224, 56, 202, 64, 181);            // 목덜미
  g.arc(SKULL.x, SKULL.y, SKULL.r, rad(150), rad(EAR_BACK)); // 뒤통수
  // 귀: 크고 뾰족하게, 머리 위 뒤쪽(둥근 귀는 끝만 둥글게, 접힌 귀는 끝이 앞으로 꺾인다)
  if (ear === "round") { g.lineTo(105, 24); g.quadraticCurveTo(111, 3, 122, 19); g.lineTo(fx, fy); }
  else if (ear === "fold") { g.lineTo(104, 30); g.quadraticCurveTo(118, 22, 132, 38); g.lineTo(fx, fy); }
  else { g.lineTo(112, 6); g.lineTo(fx, fy); }
  g.arc(SKULL.x, SKULL.y, SKULL.r, rad(EAR_FRONT), rad(342)); // 이마
  g.quadraticCurveTo(222, 130, 235, 146);                 // 콧등(살짝 들어간다)
  g.quadraticCurveTo(240, 152, 233, 157);                 // 코끝
  g.quadraticCurveTo(231, 163, 226, 166);                 // 윗입술
  g.quadraticCurveTo(230, 175, 220, 180);                 // 턱(짧게)
  g.bezierCurveTo(204, 188, 190, 197, 178, 207);          // 턱선
  g.quadraticCurveTo(167, 224, 168, BRAIN_VIEW.h);        // 목 앞
}

/** 그림 한 장. scale = 그림 좌표 1 이 캔버스 px 몇인지, px = 화면 1px 이 캔버스 px 몇인지(선 굵기를 화면 기준으로) */
function paint(g: CanvasRenderingContext2D, o: {
  scale: number; px: number; ink: string; fur: string; eye: string; ear: NekoAppearance["ear"];
  shown: { r: BrainRegionView; p: BrainPiece }[]; picked: string | null;
}) {
  const { scale, px, ink } = o, lw = (n: number) => (n * px) / scale;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.lineJoin = "round"; g.lineCap = "round";
  // 털색: 머리 안에 옅게
  headPath(g, o.ear); g.closePath();
  g.globalAlpha = 0.16; g.fillStyle = o.fur; g.fill(); g.globalAlpha = 1;
  // 먼 귀(가까운 귀 뒤로 조금 보인다) → 머리 윤곽
  g.strokeStyle = ink; g.lineWidth = lw(2);
  if (o.ear !== "fold") {
    const [bx, by] = onSkull(300);
    g.beginPath(); g.moveTo(131, 32); g.lineTo(157, 13); g.lineTo(bx, by); g.stroke();
  }
  headPath(g, o.ear); g.stroke();
  // 눈(아몬드 + 세로 눈동자), 코, 입, 수염
  g.beginPath(); g.moveTo(181, 126); g.quadraticCurveTo(193, 114, 205, 131); g.quadraticCurveTo(192, 137, 181, 126); g.closePath();
  g.fillStyle = o.eye; g.fill(); g.lineWidth = lw(1.6); g.stroke();
  g.beginPath(); g.ellipse(195, 127, 2.2, 6, 0.15, 0, Math.PI * 2); g.fillStyle = "#1b1820"; g.fill(); // 눈동자는 테마와 상관없이 어둡게
  g.fillStyle = ink;
  g.beginPath(); g.moveTo(229, 147); g.quadraticCurveTo(240, 151, 233, 157); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(226, 166); g.quadraticCurveTo(219, 172, 211, 168); g.stroke();
  g.lineWidth = lw(1); g.globalAlpha = 0.7;
  g.beginPath(); g.moveTo(222, 159); g.lineTo(262, 150); g.moveTo(222, 162); g.lineTo(266, 163); g.moveTo(221, 165); g.lineTo(260, 176); g.stroke();
  g.globalAlpha = 1;

  // 뇌: 영역 칠(뇌 모양으로 자른다) → 주름 → 이름 → 윤곽선
  const lobes = () => { g.beginPath(); for (const [cx, cy, rx, ry, rot] of LOBES) { g.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot)); g.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); } };
  g.save();
  lobes(); g.clip();
  for (const { r, p } of o.shown) {
    g.beginPath(); p.poly.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath();
    g.globalAlpha = o.picked && o.picked !== r.id ? 0.3 : 1;
    g.fillStyle = regionColor(r); g.fill();
  }
  g.globalAlpha = 1;
  // 조각 사이 선(고른 조각은 굵게)
  for (const { r, p } of o.shown) {
    g.beginPath(); p.poly.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath();
    g.lineWidth = lw(o.picked === r.id ? 3 : 1.2); g.globalAlpha = o.picked === r.id ? 1 : 0.55; g.strokeStyle = ink; g.stroke();
  }
  g.globalAlpha = o.shown.length ? 0.16 : 0.3; g.lineWidth = lw(1.4); g.strokeStyle = o.shown.length ? "#2b2230" : ink;
  g.beginPath();
  for (const [x0, y0, n] of [[66, 118, 5], [72, 138, 5], [86, 98, 4], [108, 156, 3], [68, 150, 2]] as const) {
    g.moveTo(x0, y0);
    for (let i = 0; i < n; i++) { g.quadraticCurveTo(x0 + i * 22 + 5.5, y0 - 9, x0 + i * 22 + 11, y0); g.quadraticCurveTo(x0 + i * 22 + 16.5, y0 + 9, x0 + i * 22 + 22, y0); }
  }
  g.stroke();
  g.globalAlpha = 1;
  g.font = "600 11px system-ui, -apple-system, 'Apple SD Gothic Neo', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (const { r, p } of o.shown) {
    if (p.w < g.measureText(r.name).width + 8 || p.h < 18) continue;
    // 흐린 조각은 바탕이 비쳐(다크에선 어둡다) 글자 색으로, 칠한 조각은 어두운 글씨로
    const dim = !!o.picked && o.picked !== r.id;
    g.globalAlpha = dim ? 0.6 : 1; g.fillStyle = dim ? ink : "#2b2230"; g.fillText(r.name, p.cx, p.cy + 0.5);
  }
  g.restore();
  g.globalAlpha = 1; g.strokeStyle = ink; g.lineWidth = lw(2);
  // 합집합의 바깥 선만: 타원마다 다른 타원 안에 든 구간은 건너뛴다
  for (const [li, lobe] of LOBES.entries()) {
    const [cx, cy, rx, ry, rot] = lobe, N = 180, c = Math.cos(rot), s = Math.sin(rot);
    g.beginPath();
    let pen = false;
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * Math.PI * 2, ex = rx * Math.cos(t), ey = ry * Math.sin(t), x = cx + ex * c - ey * s, y = cy + ex * s + ey * c;
      const hidden = LOBES.some((other, oi) => oi !== li && inLobe(other, x, y));
      if (hidden) pen = false; else if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
    }
    g.stroke();
  }
}

export function NekoBrain({ regions, picked, onPick, appearance }: {
  regions: BrainRegionView[];
  picked: string | null;
  /** 영역을 눌렀다(고른 것을 다시 누르면 null) */
  onPick: (id: string | null) => void;
  appearance: Pick<NekoAppearance, "coat" | "color" | "eye" | "ear">;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = regions.map((r) => r.weight).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 비중이 같으면 같은 그림
  const pieces = useMemo(() => brainLayout(regions.map((r) => r.weight)), [key]);
  const swatch = coatSwatch(appearance as NekoAppearance), fur = /^#[0-9a-f]{6}$/i.test(swatch) ? swatch : "#161418";
  const names = regions.map((r) => `${r.id}\n${r.name}\n${r.kind ?? ""}`).join("\n");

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
        scale: bw / BRAIN_VIEW.w, px: dpr, ink: getComputedStyle(cv).color || "#888", fur, eye: EYE[appearance.eye] ?? EYE.yellow,
        ear: appearance.ear === "round" || appearance.ear === "fold" ? appearance.ear : "pointy",
        shown: regions.map((r, i) => ({ r, p: pieces[i] })).filter((x): x is { r: BrainRegionView; p: BrainPiece } => !!x.p && x.p.share > 0),
        picked,
      });
    };
    draw();
    // 폭이 바뀌거나 테마가 바뀌면(선 색 = 글자 색) 다시 그린다
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    ro?.observe(cv);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => { ro?.disconnect(); mo.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names·key 가 regions 를 대신한다
  }, [pieces, names, picked, fur, appearance.eye, appearance.ear]);

  /** 누른 점의 영역 */
  const regionAt = (e: { clientX: number; clientY: number }) => {
    const b = ref.current?.getBoundingClientRect();
    if (!b?.width) return null;
    const i = pieceAt(pieces, ((e.clientX - b.left) / b.width) * BRAIN_VIEW.w, ((e.clientY - b.top) / b.height) * BRAIN_VIEW.h);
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
