// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { FIGURE, checkFigure, pngBytes } from "./newsFigure";

/** 뉴스 그림(docs/neko-news.md §12.11 의 1~4). 굽기(캔버스)는 jsdom 에 없어 여기서 못 본다 — 실기에서 본다 */
const body = (inner: string, attrs = 'viewBox="0 0 1200 600"') => `<svg ${attrs}>${inner}</svg>`;
const problems = (svg: string, kind: "thumbnail" | "body" = "body") => {
  const r = checkFigure(svg, kind);
  return r.ok ? [] : r.problems;
};
const passed = (svg: string, kind: "thumbnail" | "body" = "body") => {
  const r = checkFigure(svg, kind);
  if (!r.ok) throw new Error(r.problems.join(" / "));
  return r;
};

describe("허용 목록(§12.2·§12.4)", () => {
  it("목록 안 요소·속성만 있으면 넘어간다", () => {
    const svg = body(`
      <defs>
        <marker id="tip" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#333"/></marker>
        <linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1200" y2="0"><stop offset="0" stop-color="#eee"/><stop offset="1" stop-color="#ccc" stop-opacity="0.5"/></linearGradient>
      </defs>
      <g transform="translate(40 40)">
        <rect x="0" y="0" width="300" height="120" rx="12" fill="url(#g)" stroke="#333" stroke-width="3"/>
        <circle cx="500" cy="60" r="50" fill="none" stroke="#333" stroke-dasharray="6 4"/>
        <ellipse cx="700" cy="60" rx="80" ry="40" opacity="0.8"/>
        <line x1="300" y1="60" x2="450" y2="60" stroke="#333" marker-end="url(#tip)"/>
        <polyline points="0,200 100,220 200,200" fill="none" stroke="#333" stroke-linecap="round" stroke-linejoin="round"/>
        <polygon points="300,200 340,240 260,240" fill-rule="evenodd"/>
        <text x="150" y="70" font-size="40" font-weight="700" text-anchor="middle" dominant-baseline="middle">가<tspan dx="8" font-style="italic">나</tspan></text>
      </g>`);
    expect(problems(svg)).toEqual([]);
  });

  it.each([
    ["script", `<script>alert(1)</script>`, "script"],
    ["style 요소", `<style>rect{fill:red}</style>`, "style"],
    ["foreignObject", `<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">a</div></foreignObject>`, "foreignObject"],
    ["image", `<image width="10" height="10"/>`, "image"],
    ["use", `<rect id="a" width="1" height="1"/><use/>`, "use"],
    ["a", `<a><rect width="1" height="1"/></a>`, "쓸 수 없는 요소: a"],
    ["animate", `<rect width="1" height="1"><animate/></rect>`, "animate"],
    ["filter", `<filter id="f"><feGaussianBlur/></filter>`, "filter"],
    ["mask", `<mask id="m"/>`, "mask"],
    ["pattern", `<pattern id="p"/>`, "pattern"],
    ["안쪽 svg", `<svg viewBox="0 0 1 1"/>`, "쓸 수 없는 요소: svg"],
    ["다른 이름공간", `<div xmlns="http://www.w3.org/1999/xhtml">a</div>`, "div"],
  ])("%s 가 있으면 굽지 않고 그 이름을 돌려준다", (_name, inner, hit) => {
    expect(problems(body(inner)).join("\n")).toContain(hit);
  });

  it.each([
    ["onclick", `<rect width="1" height="1" onclick="x()"/>`, "onclick"],
    ["onload(뿌리)", "", "onload"],
    ["href", `<rect width="1" height="1" href="#a"/>`, "href"],
    ["xlink:href", `<rect xmlns:xlink="http://www.w3.org/1999/xlink" width="1" height="1" xlink:href="#a"/>`, "xlink:href"],
    ["style 속성", `<rect width="1" height="1" style="fill:red"/>`, "style"],
    ["class", `<rect width="1" height="1" class="a"/>`, "class"],
    ["font-family", `<text x="10" y="50" font-family="Comic Sans MS">가</text>`, "font-family"],
    ["filter 속성", `<rect width="1" height="1" filter="url(#f)"/>`, "filter"],
  ])("%s 속성이 있으면 굽지 않는다", (name, inner, hit) => {
    const svg = name === "onload(뿌리)" ? body("", 'viewBox="0 0 1200 600" onload="x()"') : body(inner);
    expect(problems(svg).join("\n")).toContain(`쓸 수 없는 속성: ${hit}`);
  });

  it("url(...) 은 같은 그림 안의 것만 받는다", () => {
    expect(problems(body(`<rect width="1" height="1" fill="url(#g)"/>`))).toEqual([]);
    for (const v of ["url(//evil.example/a.svg#g)", "url('data:image/svg+xml,x')", "url(#g) url(a.png)"]) {
      expect(problems(body(`<rect width="1" height="1" fill="${v}"/>`)).join("\n")).toContain("url(#이름) 만");
    }
  });

  it("DOCTYPE·엔티티, 깨진 SVG, 너무 긴 SVG 는 받지 않는다", () => {
    expect(problems(`<!DOCTYPE svg [<!ENTITY a "b">]>${body("")}`)).toHaveLength(1);
    expect(problems(`<svg viewBox="0 0 1200 600"><rect></svg>`).join("")).toContain("읽히지 않는다");
    expect(problems("<div>그림 아님</div>").join("")).toContain("읽히지 않는다");
    expect(problems(body(`<path d="${"M0 0 ".repeat(20_000)}"/>`)).join("")).toContain("줄인다");
  });

  it("요소 수·겹침 깊이에 끝이 있다", () => {
    expect(problems(body(`<rect width="1" height="1"/>`.repeat(FIGURE.elements + 1))).join("")).toContain("단순하게");
    expect(problems(body("<g>".repeat(FIGURE.depth + 1) + "</g>".repeat(FIGURE.depth + 1))).join("")).toContain("겹");
  });
});

describe("크기와 글자(§12.2)", () => {
  it("썸네일은 1200×630 좌표계만, 본문 그림은 가로 1200·세로 400~1500 만 받는다", () => {
    expect(problems(`<svg viewBox="0 0 1200 630"/>`, "thumbnail")).toEqual([]);
    for (const box of ["0 0 1200 600", "0 0 600 315", "10 0 1200 630", ""]) {
      expect(problems(`<svg viewBox="${box}"/>`, "thumbnail").join("")).toContain("0 0 1200 630");
    }
    for (const hgt of [FIGURE.bodyMin, 900, FIGURE.bodyMax]) expect(problems(`<svg viewBox="0 0 1200 ${hgt}"/>`)).toEqual([]);
    for (const box of ["0 0 1200 399", "0 0 1200 1501", "0 0 800 600", "0 0 1200"]) {
      expect(problems(`<svg viewBox="${box}"/>`).join("")).toContain("세로");
    }
  });

  it("글자 크기가 하한보다 작으면 거절한다(썸네일이 더 크다)", () => {
    expect(problems(body(`<text x="10" y="50" font-size="36">가</text>`))).toEqual([]);
    expect(problems(body(`<text x="10" y="50" font-size="35.5px">가</text>`)).join("")).toContain("36 이상");
    expect(problems(`<svg viewBox="0 0 1200 630"><text x="10" y="90" font-size="48">가</text></svg>`, "thumbnail").join("")).toContain("64 이상");
    expect(problems(body(`<text x="10" y="50" font-size="2em">가</text>`)).join("")).toContain("숫자로");
  });

  it("글자가 그림 밖 좌표에 있으면 거절한다. 옮긴(transform) 글자는 구운 그림으로 본다", () => {
    expect(problems(body(`<text x="1300" y="50">가</text>`)).join("")).toContain("그림 밖");
    expect(problems(body(`<text x="10" y="-5">가</text>`)).join("")).toContain("그림 밖");
    expect(problems(body(`<text x="10" y="50"><tspan x="10" y="700">가</tspan></text>`)).join("")).toContain("그림 밖");
    expect(problems(body(`<g transform="translate(-200 0)"><text x="1300" y="50">가</text></g>`))).toEqual([]);
  });
});

describe("앱이 맞추는 것(§12.2)", () => {
  it("글꼴·크기·바탕은 앱이 정한다 — 모델 것은 남지 않는다", () => {
    const { svg, w, h } = passed(`<svg viewBox="0 0 1200 600" width="50" height="50" version="1.1" xmlns:xlink="http://www.w3.org/1999/xlink"><text x="10" y="50">가</text></svg>`);
    expect([w, h]).toEqual([FIGURE.bodyBake, 800]); // 좌표계는 1200×600, 굽는 크기만 크다
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    expect(root.getAttribute("width")).toBe("1600");
    expect(root.getAttribute("height")).toBe("800");
    expect(root.getAttribute("viewBox")).toBe("0 0 1200 600");
    expect(root.getAttribute("font-family")).toBe(FIGURE.font);
    expect(root.getAttribute("font-size")).toBe("36"); // 크기를 안 적은 글자도 하한으로
    expect(root.hasAttribute("version")).toBe(false);
    expect(svg).not.toContain("xlink");
    const bg = root.firstElementChild!;
    expect([bg.localName, bg.getAttribute("width"), bg.getAttribute("height"), bg.getAttribute("fill")]).toEqual(["rect", "1200", "600", FIGURE.background]);
  });

  it("썸네일은 1200×630 그대로 굽고, 본문 그림의 세로는 가로와 같은 비율로 커진다", () => {
    const thumb = passed(`<svg viewBox="0 0 1200 630"/>`, "thumbnail");
    expect([thumb.w, thumb.h]).toEqual([1200, 630]);
    expect([FIGURE.bodyMin, 500, FIGURE.bodyMax].map((hgt) => passed(`<svg viewBox="0 0 1200 ${hgt}"/>`).h)).toEqual([533, 667, 2000]);
  });

  it("주석·title·desc 는 떼고 굽는다", () => {
    const { svg } = passed(body(`<!-- 숨은 말 --><title>제목</title><desc>설명</desc><g><title>안쪽</title><rect width="1" height="1"/></g>`));
    for (const gone of ["숨은 말", "제목", "설명", "안쪽", "<title", "<desc"]) expect(svg).not.toContain(gone);
  });
});

describe("그림 글자 뽑기(§12.6)", () => {
  it("text·tspan 글자가 순서대로 나오고 title·desc 는 안 나온다", () => {
    const { text } = passed(body(`
      <title>안 보이는 제목</title>
      <text x="10" y="50">첫째  <tspan>줄</tspan></text>
      <g><desc>안 보이는 설명</desc><text x="10" y="100"> 둘째 </text><text x="10" y="150"> </text></g>`));
    expect(text).toEqual(["첫째 줄", "둘째"]);
  });
});

describe("pngBytes", () => {
  it("data 주소가 담은 바이트 수를 센다", () => {
    for (const n of [0, 1, 2, 3, 4, 1000]) expect(pngBytes(`data:image/png;base64,${btoa("a".repeat(n))}`)).toBe(n);
  });
});
