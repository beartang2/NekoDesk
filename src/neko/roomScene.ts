import { boxOf as localBox } from "./engine/local-box";

/**
 * 방·거실 사진 배경(사용자 2026-12-22: 방에서 찍은 폴라로이드가 옅은 포인트 색 한 가지였다). 엔진 캔버스는 투명하고 벽·바닥·러그(SVG),
 * 날씨 창문(캔버스), 벽 선물(캔버스), 가구(캔버스)는 앱이 그 밑 층에 그린다. 찍는 순간 그 층들을 그린 순서(문서 순서 = 쌓인 순서)대로
 * 한 캔버스에 같은 자리·크기로 옮겨 그려 엔진 snap 에 넘긴다(engine setSnapScene). 화면 캡처·권한 없이 앱이 그린 것만 — SVG 는 이미지로
 * 바꾸지 않고(비동기·스타일 빠짐) 계산된 색으로 도형을 직접 그린다. 엔진 캔버스와 그 위 층(말풍선·메모)은 안 담는다.
 * 못 그리면 null(엔진이 옅은 포인트 색을 깐다)
 */

type Rect = { x: number; y: number; w: number; h: number };
type Paint = string | CanvasGradient | CanvasPattern;

/** 색 글(계산된 fill 등)을 캔버스가 받는가 — 못 받는 값을 넣으면 앞의 값이 그대로 남아 엉뚱한 색이 칠해진다 */
function colorOk(g: CanvasRenderingContext2D, c: string): boolean {
  if (!c || c === "none" || c === "transparent") return false;
  g.fillStyle = "#010203";
  const a = g.fillStyle;
  g.fillStyle = c;
  return g.fillStyle !== a || /^#010203$|^rgb\(1, 2, 3\)$/i.test(c.trim());
}

const num = (el: Element, k: string, d = 0) => { const v = parseFloat(el.getAttribute(k) ?? ""); return Number.isFinite(v) ? v : d; };

/** fill 의 url(#id) 를 그 svg 안에서 찾는다 */
function refOf(svg: SVGSVGElement, v: string): Element | null {
  const m = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(v);
  if (!m) return null;
  const el = svg.ownerDocument.getElementById(m[1]);
  return el && svg.contains(el) ? el : null;
}

/** 도형 하나의 바깥 상자(사용자 단위) */
function boxOf(el: Element): Rect {
  if (el.tagName === "ellipse") { const rx = num(el, "rx"), ry = num(el, "ry"); return { x: num(el, "cx") - rx, y: num(el, "cy") - ry, w: 2 * rx, h: 2 * ry }; }
  return { x: num(el, "x"), y: num(el, "y"), w: num(el, "width"), h: num(el, "height") };
}

function pathOf(g: CanvasRenderingContext2D, el: Element) {
  const b = boxOf(el);
  g.beginPath();
  if (el.tagName === "ellipse") g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
  else { const r = Math.min(num(el, "rx", num(el, "ry")), b.w / 2, b.h / 2); if (r > 0) g.roundRect(b.x, b.y, b.w, b.h, r); else g.rect(b.x, b.y, b.w, b.h); }
}

/** 계산된 칠(단색·선형 그라데이션·무늬)을 캔버스 칠로. 못 하면 null */
function paintOf(g: CanvasRenderingContext2D, svg: SVGSVGElement, el: Element, v: string, depth: number): Paint | null {
  if (!v.startsWith("url(")) return colorOk(g, v) ? v : null;
  const ref = refOf(svg, v);
  if (!ref) return null;
  if (ref.tagName === "linearGradient") { // 기본 단위(objectBoundingBox): 도형 상자 기준 0~1
    const b = boxOf(el), user = ref.getAttribute("gradientUnits") === "userSpaceOnUse";
    const at = (k: string, d: number, o: number, s: number) => (user ? num(ref, k, d) : o + num(ref, k, d) * s);
    const gr = g.createLinearGradient(at("x1", 0, b.x, b.w), at("y1", 0, b.y, b.h), at("x2", 1, b.x, b.w), at("y2", 0, b.y, b.h));
    for (const s of Array.from(ref.querySelectorAll("stop"))) {
      const cs = getComputedStyle(s), c = cs.stopColor;
      if (!colorOk(g, c)) return null;
      const off = parseFloat(s.getAttribute("offset") ?? "0"), op = parseFloat(cs.stopOpacity || "1");
      g.save(); g.globalAlpha = 1; g.fillStyle = c; const solid = g.fillStyle as string; g.restore(); // 정규화된 색(예: rgb·color())
      gr.addColorStop(Math.min(1, Math.max(0, off)), op < 1 ? mixAlpha(solid, op) : solid);
    }
    return gr;
  }
  if (ref.tagName === "pattern" && depth < 1) { // userSpaceOnUse 무늬 한 칸을 작은 캔버스에 그려 깐다(벽지 세로 판넬)
    const w = num(ref, "width"), h = num(ref, "height");
    if (!(w > 0 && h > 0)) return null;
    const q = Math.max(1, (g.getTransform().a || 1)), tile = document.createElement("canvas");
    tile.width = Math.round(w * q); tile.height = Math.round(h * q);
    const tg = tile.getContext("2d");
    if (!tg) return null;
    tg.scale(tile.width / w, tile.height / h);
    drawShapes(tg, svg, ref, depth + 1);
    const p = g.createPattern(tile, "repeat");
    p?.setTransform?.(new DOMMatrix().scale(w / tile.width, h / tile.height));
    return p;
  }
  return null;
}

/** 캔버스가 정규화한 색에 투명도를 곱한다(stop-opacity) — rgb/rgba 만, 그 밖은 그대로 */
function mixAlpha(c: string, a: number): string {
  const m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (!m) return c;
  const p = m[1].split(/\s*,\s*/);
  return `rgba(${p[0]}, ${p[1]}, ${p[2]}, ${(p[3] != null ? parseFloat(p[3]) : 1) * a})`;
}

/** parent 의 직계 도형(rect·ellipse)과 그 안의 그룹을 문서 순서로. defs 안(그라데이션·무늬 정의)은 건너뛴다 */
function drawShapes(g: CanvasRenderingContext2D, svg: SVGSVGElement, parent: Element, depth = 0) {
  for (const el of Array.from(parent.children)) {
    const tag = el.tagName;
    if (tag === "defs") continue;
    if (tag === "g") { drawShapes(g, svg, el, depth); continue; }
    if (tag !== "rect" && tag !== "ellipse") continue;
    const cs = getComputedStyle(el);
    if (unseen(cs)) continue;
    const op = parseFloat(cs.opacity || "1");
    if (!(op > 0)) continue;
    g.save();
    pathOf(g, el);
    const fill = paintOf(g, svg, el, cs.fill, depth);
    if (fill) { g.globalAlpha = op * parseFloat(cs.fillOpacity || "1"); g.fillStyle = fill; g.fill(); }
    const sw = parseFloat(cs.strokeWidth || "0"), stroke = sw > 0 ? paintOf(g, svg, el, cs.stroke, depth) : null;
    if (stroke) { g.globalAlpha = op * parseFloat(cs.strokeOpacity || "1"); g.strokeStyle = stroke; g.lineWidth = sw; g.stroke(); }
    g.restore();
  }
}

/**
 * 방이 통째로 숨어 있나: 폰은 대화 목록 서랍을 닫으면 그 안의 방이 visibility: hidden 이고, 그 값은 모든 층이 물려받는다. 그걸 "안 보이는 층"으로 치면
 * 벽·창문·가구가 다 빠져 포인트 색 한 장이 됐다(사용자 신고 2026-12-26). 그때는 이 값을 안 본다
 */
let curtained = false;
const unseen = (cs: CSSStyleDeclaration) => cs.display === "none" || (!curtained && cs.visibility === "hidden");
/** 보이는 층인가(숨김·크기 없음 빼고) */
function shown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  const cs = getComputedStyle(el);
  return !unseen(cs) && parseFloat(cs.opacity || "1") > 0;
}

/**
 * 엔진 캔버스(cv) 뒤 층들을 무대 자리 r(엔진 캔버스 기준 css px)만큼 잘라 한 캔버스로. 방은 .cat-room(벽 → 네코 자리), 거실은 .neko-slot 안
 */
export function roomScene(cv: HTMLCanvasElement, r: Rect): HTMLCanvasElement | null {
  const root = cv.closest(".cat-room") ?? cv.closest(".neko-slot");
  if (!root || !(r.w > 0 && r.h > 0)) return null;
  curtained = getComputedStyle(root).visibility === "hidden";
  const base = localBox(cv), q = Math.min(window.devicePixelRatio || 1, 2);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(r.w * q)); out.height = Math.max(1, Math.round(r.h * q));
  const g = out.getContext("2d");
  if (!g) return null;
  g.setTransform(q, 0, 0, q, -r.x * q, -r.y * q); // 무대 좌표 → 사진 자리
  let drew = false;
  for (const el of Array.from(root.querySelectorAll("svg, canvas"))) {
    if (el === cv) break; // 엔진 캔버스부터 위는 안 담는다(네코는 엔진이 얹고, 그 위는 말풍선·메모)
    if (el.parentElement?.closest("svg") || !shown(el)) continue;
    const seen = el.getBoundingClientRect(), b = { width: seen.width / base.z, height: seen.height / base.z }, x = (seen.left - base.left) / base.z, y = (seen.top - base.top) / base.z; // 무대의 단위로
    if (x > r.x + r.w || y > r.y + r.h || x + b.width < r.x || y + b.height < r.y) continue; // 사진 자리 밖
    g.save();
    g.globalAlpha = parseFloat(getComputedStyle(el).opacity || "1");
    try {
      if (el instanceof HTMLCanvasElement) { if (el.width && el.height) { g.drawImage(el, x, y, b.width, b.height); drew = true; } }
      else if (el instanceof SVGSVGElement) {
        const vw = num(el, "width") || b.width, vh = num(el, "height") || b.height; // svg 자기 크기(사용자 단위) → 화면 크기
        g.translate(x, y); g.scale(b.width / vw, b.height / vh);
        drawShapes(g, el, el); drew = true;
      }
    } catch { /* 이 층만 빼고 */ }
    g.restore();
  }
  if (!drew) return null;
  try { g.getImageData(0, 0, 1, 1); } catch { return null; } // 오염(다른 곳 그림)이면 PNG 를 못 만든다 — 엔진이 포인트 색으로
  return out;
}
