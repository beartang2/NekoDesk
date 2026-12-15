// @vitest-environment jsdom
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "vitest";

/**
 * index.html 앞 스크립트(첫 그림 전에 도는 것). 투명 창(마당 고양이·선물·액자·빛·캡처 막)은 처음부터 끝까지 투명해야 한다 —
 * 액자 창(neko-wall-)이 목록에서 빠져 앱 바탕색이 개발 앱에선 몇 초 배경화면을 덮었다(사용자 2026-12-15: 켤 때 배경화면이 검게 보였다 돌아온다).
 * 앱 창은 앱 CSS 가 오기 전에도 모드의 앱 바탕색으로 칠한다(라이트 모드로 켤 때 어둡게 깜빡이지 않게)
 */
const html = readFileSync("index.html", "utf8") as string; // 시험은 저장소 맨 위에서 돈다
const boot = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
const main = readFileSync("src/main.tsx", "utf8") as string;

/** main.tsx 가 capture-window 를 다는 창 이름들(isCapture·isGlow·isNekoScreen·isNekoDecor 의 문자열): startsWith 는 뒤에 붙여 본다 */
function transparentLabels(): string[] {
  const out: string[] = [];
  for (const name of ["isCapture", "isGlow", "isNekoScreen", "isNekoDecor"]) {
    const line = new RegExp(`const ${name} = (.*);`).exec(main)![1];
    for (const m of line.matchAll(/(startsWith|===) ?\(?"([^"]+)"/g)) out.push(m[1] === "startsWith" ? m[2] + "1" : m[2]);
  }
  return out;
}

function run(label: string, pref: string) {
  document.head.innerHTML = ""; document.documentElement.className = "";
  localStorage.setItem("nekodesk_theme", pref);
  Object.assign(window, { __TAURI_INTERNALS__: { metadata: { currentWindow: { label } } }, matchMedia: () => ({ matches: false }) });
  new Function(boot)();
  const bg = [...document.head.querySelectorAll("style")].map((s) => s.textContent ?? "").filter((t) => /background/.test(t));
  return { clear: document.documentElement.classList.contains("capture-window"), bg };
}
afterEach(() => { localStorage.clear(); delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });

describe("index.html 첫 그림 전 스크립트", () => {
  test("main.tsx 가 투명하게 그리는 창은 처음부터 투명하다: 바탕색을 안 붙이고 capture-window 를 단다", () => {
    const labels = transparentLabels();
    expect(labels).toEqual(expect.arrayContaining(["capture-1", "glow", "neko-screen", "neko-decor-1", "neko-wall-1"]));
    for (const label of labels) for (const pref of ["dark", "light", "system"]) {
      const r = run(label, pref);
      expect(r.clear, label).toBe(true);
      expect(r.bg, label).toEqual([]);
    }
  });

  test("앱 창은 앱 CSS 가 오기 전에도 모드의 앱 바탕색", () => {
    expect(run("main", "dark")).toEqual({ clear: false, bg: ["html{background:#0e0e12}"] });
    expect(run("main", "light")).toEqual({ clear: false, bg: ["html{background:#f3f1ed}"] });
    expect(run("quick", "system").bg).toEqual(["html{background:#f3f1ed}"]); // 시스템 + 라이트 맥
  });
});
