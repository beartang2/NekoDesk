import { svgDataUrl } from "../chat/svgBlocks";

/**
 * 뉴스 그림(docs/neko-news.md §12): 모델이 적은 제한된 SVG 를 검사하고, 앱이 정한 크기·글꼴·바탕으로 맞춰 PNG 로 굽는다.
 *
 * 모델이 쓴 것은 돌리지 않는다. 세 겹으로 막는다(§12.4):
 * 1. 허용 목록 — 읽기만 하는 문서(DOMParser)로 읽어 요소·속성을 하나씩 본다. 목록 밖이 하나라도 있으면 굽지 않는다
 *    (막는 목록이 아니라 받는 목록이라, 빠뜨린 것은 닫힌 쪽으로 간다).
 * 2. `<img>` 의 data: 주소로만 그린다 — 그림으로 불러온 SVG 는 스크립트가 돌지 않고 바깥 것을 불러오지 않는다. 앱 화면(DOM)에 붙이지 않는다.
 * 3. 나가는 것은 구운 픽셀(PNG)뿐이다.
 */
export type FigureKind = "thumbnail" | "body";

export const FIGURE = {
  /** 좌표계 가로이자 썸네일의 가로 픽셀 */
  width: 1200,
  /**
   * 본문 그림을 굽는 가로 픽셀. 좌표계(1200)와 글자 하한은 그대로 두고 굽는 크기만 키운다 — 사이트 본문 폭이 936px 까지라
   * 고해상도(2배) 화면에서 1200 은 1.56배로 늘어나 흐리다(사이트 답 2026-12-04: 1600 이면 선명하다). 썸네일은 사이트 권장 1200×630 그대로
   */
  bodyBake: 1600,
  /** 썸네일 세로(사이트 권장 1200×630 — 서버는 자르거나 줄이지 않는다) */
  thumbHeight: 630,
  bodyMin: 400,
  bodyMax: 1500,
  /** 좌표계(가로 1200) 기준 최소 글자 크기. 본문 그림 36 은 폰 본문 폭(358px)에서 11px 쯤이다. 썸네일은 목록(168×100, 폰 96×58)에서 어차피 안 읽혀 그림이 내용을 알려야 한다 */
  minFont: { thumbnail: 64, body: 36 },
  svgMax: 60_000,
  elements: 1500,
  depth: 16,
  attrMax: 20_000,
  /** 사이트 상한: 한 장 1.5MB */
  pngMax: 1_500_000,
  /** 밝은 불투명 바탕 고정(사용자 결정 2026-12-04) — 비트맵은 사이트 테마를 못 따라가고, 투명이면 어두운 바탕에서 글자가 사라진다 */
  background: "#ffffff",
  /** 그림으로 불러온 SVG 는 바깥 글꼴을 못 불러 시스템 글꼴만 쓰인다. 모델은 글꼴을 못 정한다 */
  font: "-apple-system, 'Apple SD Gothic Neo', sans-serif",
  loadMs: 3_000,
} as const;

const SVG_NS = "http://www.w3.org/2000/svg";

const ELEMENTS = new Set([
  "svg", "g", "defs", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan",
  "linearGradient", "radialGradient", "stop", "marker",
]);
/** 구운 그림에 안 보이는 글 — 거절하지 않고 뗀다 */
const DROPPED = new Set(["title", "desc"]);
const ATTRS = new Set([
  "id", "viewBox", "transform", "d", "points",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "dx", "dy", "fx", "fy",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity",
  "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "textLength", "lengthAdjust",
  "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
  "markerWidth", "markerHeight", "refX", "refY", "orient", "marker-start", "marker-mid", "marker-end",
]);
/** 뜻 없는 선언이라 거절하지 않고 뗀다(모델이 습관처럼 붙인다) */
const IGNORED_ATTR = /^(xmlns(:.*)?|version)$/;

export type FigureCheck =
  | { ok: true; svg: string; w: number; h: number; text: string[] }
  | { ok: false; problems: string[] };

const numbers = (v: string) => v.trim().split(/[\s,]+/).map(Number);

/**
 * 모델이 적은 SVG 를 검사한다. 넘으면 앱이 맞춘 SVG(크기·글꼴·바탕)와 굽는 픽셀 크기(w·h), 그림에 든 글자를 준다 — 글자는 검토에 싣는다(§12.6).
 * 못 넘으면 걸린 요소·속성 이름을 고칠 곳으로 준다. 모델 호출이 없는 검사다.
 */
export function checkFigure(source: string, kind: FigureKind): FigureCheck {
  const fail = (...problems: string[]): FigureCheck => ({ ok: false, problems });
  if (source.length > FIGURE.svgMax) return fail(`SVG 가 ${source.length}자다. ${FIGURE.svgMax}자 안으로 줄인다`);
  if (/<!(DOCTYPE|ENTITY)/i.test(source)) return fail("DOCTYPE·엔티티 선언을 뺀다");
  const fixed = /^\s*(?:<\?xml[^>]*\?>\s*)?<svg[^>]*\sxmlns=/i.test(source) ? source : source.replace(/<svg/i, `<svg xmlns="${SVG_NS}"`);
  const doc = new DOMParser().parseFromString(fixed, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName("parsererror").length || root.localName !== "svg" || root.namespaceURI !== SVG_NS) {
    return fail("SVG 로 읽히지 않는다. <svg> 하나로 시작하고 태그를 모두 닫는다");
  }

  const height = kind === "thumbnail" ? FIGURE.thumbHeight : 0;
  const box = numbers(root.getAttribute("viewBox") ?? "");
  const h = box[3];
  const boxOk = box.length === 4 && box[0] === 0 && box[1] === 0 && box[2] === FIGURE.width &&
    (kind === "thumbnail" ? h === height : Number.isFinite(h) && h >= FIGURE.bodyMin && h <= FIGURE.bodyMax);
  if (!boxOk) {
    return fail(kind === "thumbnail"
      ? `썸네일의 viewBox 는 "0 0 ${FIGURE.width} ${FIGURE.thumbHeight}" 이어야 한다`
      : `본문 그림의 viewBox 는 "0 0 ${FIGURE.width} 세로", 세로는 ${FIGURE.bodyMin}~${FIGURE.bodyMax} 이어야 한다`);
  }

  const problems = new Set<string>();
  const minFont = FIGURE.minFont[kind];
  let count = 0;
  const walk = (el: Element, depth: number, moved: boolean) => {
    if (++count > FIGURE.elements) { problems.add(`요소가 ${FIGURE.elements}개를 넘는다. 그림을 단순하게 한다`); return; }
    if (depth > FIGURE.depth) { problems.add(`요소를 ${FIGURE.depth}겹 넘게 겹쳐 넣지 않는다`); return; }
    for (const a of [...el.attributes]) {
      if (IGNORED_ATTR.test(a.name)) { if (el !== root || a.name !== "xmlns") el.removeAttributeNode(a); continue; }
      if (a.namespaceURI || !ATTRS.has(a.name)) { problems.add(`쓸 수 없는 속성: ${a.name}`); continue; }
      if (a.value.length > FIGURE.attrMax) problems.add(`속성 ${a.name} 의 값이 너무 길다`);
      // 바깥을 가리킬 수 있는 것은 url(...) 뿐이다 — 같은 그림 안의 것만
      if (/url\(/i.test(a.value) && a.value.replace(/url\(\s*#[\w-]+\s*\)/g, "").match(/url\(/i)) problems.add(`${a.name} 의 url(...) 은 같은 그림 안의 url(#이름) 만 된다`);
      if (a.name === "font-size") {
        const m = /^(\d+(?:\.\d+)?)(px)?$/.exec(a.value.trim());
        if (!m) problems.add("font-size 는 숫자로 적는다");
        else if (Number(m[1]) < minFont) problems.add(`글자 크기가 ${m[1]} 이다. ${minFont} 이상으로 한다(작게 보이는 자리에서도 읽히게)`);
      }
    }
    const here = moved || el.hasAttribute("transform");
    // 옮기지(transform) 않은 글자의 자리만 본다 — 넘침·겹침은 구운 그림을 보고 고친다
    if (!here && (el.localName === "text" || el.localName === "tspan")) {
      const out = (name: string, max: number) => numbers(el.getAttribute(name) ?? "").some((n) => Number.isFinite(n) && (n < 0 || n > max));
      if ((el.hasAttribute("x") && out("x", FIGURE.width)) || (el.hasAttribute("y") && out("y", h))) problems.add("글자가 그림 밖에 있다");
    }
    for (const node of [...el.childNodes]) {
      if (node.nodeType === 1) {
        const child = node as Element;
        if (child.namespaceURI === SVG_NS && DROPPED.has(child.localName)) el.removeChild(child);
        else if (child.namespaceURI !== SVG_NS || !ELEMENTS.has(child.localName) || child.localName === "svg") problems.add(`쓸 수 없는 요소: ${child.nodeName}`);
        else walk(child, depth + 1, here);
      } else if (node.nodeType !== 3) {
        el.removeChild(node); // 주석·처리 지시문·CDATA
      }
    }
  };
  walk(root, 1, false);
  if (problems.size) return { ok: false, problems: [...problems].slice(0, 12) };

  const text = [...root.getElementsByTagName("text")]
    .filter((t) => t.parentElement?.closest("text") == null)
    .map((t) => (t.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // 크기·글꼴·바탕은 앱이 정한다. 굽는 픽셀 크기는 좌표계와 따로다(본문 그림은 더 크게 굽는다)
  const w = kind === "thumbnail" ? FIGURE.width : FIGURE.bodyBake;
  const px = Math.round((h * w) / FIGURE.width);
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(px));
  root.setAttribute("viewBox", `0 0 ${FIGURE.width} ${h}`);
  root.setAttribute("font-family", FIGURE.font);
  if (!root.hasAttribute("font-size")) root.setAttribute("font-size", String(minFont));
  const bg = doc.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", String(FIGURE.width));
  bg.setAttribute("height", String(h));
  bg.setAttribute("fill", FIGURE.background);
  root.insertBefore(bg, root.firstChild);
  return { ok: true, svg: new XMLSerializer().serializeToString(root), w, h: px, text };
}

/** PNG data 주소가 담은 바이트 수 */
export function pngBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

/**
 * checkFigure 를 넘은 SVG 를 PNG data 주소로 굽는다(lib/image.ts 의 rasterizeForLlm 과 같은 길: data: → <img> → 캔버스).
 * 못 구우면 PNG data 주소가 아닌 짧은 까닭 글을 준다(호출한 쪽이 머리 글자로 가른다 — 까닭은 도구 오류에 실려 사용자가 본다).
 * 깨진 SVG 는 onerror 없이 안 끝나기도 해서 기다리는 시간에 끝을 둔다.
 */
export function bakeFigure(svg: string, w: number, h: number): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(`${FIGURE.loadMs / 1000}초 안에 그림이 안 불러와졌다`), FIGURE.loadMs);
    const done = (v: string | null) => { clearTimeout(timer); resolve(v); };
    img.onerror = () => done("그림 불러오기 실패");
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      try {
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = FIGURE.background;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const url = canvas.toDataURL("image/png");
        done(url.startsWith("data:image/png;base64,") ? url : "캔버스가 PNG 로 뽑아 주지 않았다");
      } catch (e) {
        done(`캔버스 오류(${e instanceof Error ? e.name : "알 수 없음"})`);
      }
    };
    img.src = svgDataUrl(svg);
  });
}
