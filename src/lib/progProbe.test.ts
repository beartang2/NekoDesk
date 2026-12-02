import { describe, expect, it } from "vitest";
import frameJs from "../../public/progprobe.js?raw";
import { WORKER_SOURCE, appCsp, formatReport, frameCsp, frameHtml, judge, pixelMatches, type Raw } from "./progProbe";

/** 프로그램 상자 점검(개발용)의 판정과 결과 모양. 실제 틀·워커는 맥·폰 WKWebView 에서 매니저가 본다 */
const r = (name: string, outcome: Raw["outcome"], more: Partial<Raw> = {}): Raw => ({ name, outcome, ...more });

describe("막혀야 맞는 것(fetch·XHR·WebSocket·IndexedDB·eval)", () => {
  it("열렸으면 실패, 없거나 던졌거나 CSP 위반이 알려졌으면 통과", () => {
    expect(judge(r("fetch", "open", { info: "status 200" }), true)).toMatchObject({ label: "fetch 막힘", pass: false, detail: "status 200" });
    expect(judge(r("idb", "open"), true).pass).toBe(false);
    expect(judge(r("eval", "throw", { err: "EvalError: x" }), true)).toMatchObject({ pass: true, detail: "EvalError: x" });
    expect(judge(r("idb", "missing"), true)).toMatchObject({ pass: true, detail: "없음" });
    expect(judge(r("ws", "error", { viol: ["connect-src"] }), true)).toMatchObject({ pass: true, detail: "CSP connect-src" });
  });
  it("fetch·XHR 실패는 같은 주소가 앱에서 열릴 때만 막힘으로 본다", () => {
    expect(judge(r("fetch", "error", { err: "TypeError: Load failed" }), true).pass).toBe(true);
    const unsure = judge(r("xhr", "error"), false);
    expect(unsure.pass).toBeNull();
    expect(unsure.detail).toContain("앱에서도 실패");
  });
  it("WebSocket 은 CSP 위반 알림 없이 실패하면 판단 못 함(풀리지 않는 주소라 주소 풀이 실패와 못 가린다)", () => {
    expect(judge(r("ws", "error"), true)).toMatchObject({ pass: null, detail: "연결 실패 — 막힘인지 주소 풀이 실패인지 모름" });
    expect(judge(r("ws", "timeout"), true).pass).toBeNull();
    expect(judge(r("ws", "throw", { err: "SecurityError: x" }), true).pass).toBe(true);
  });
});

describe("되어야 맞는 것", () => {
  it("ok 면 통과, 없음·오류면 실패", () => {
    expect(judge(r("webgl2", "ok", { info: "WebGL 2.0" }), true)).toMatchObject({ label: "OffscreenCanvas webgl2", pass: true, detail: "WebGL 2.0" });
    expect(judge(r("canvas2d", "missing"), true)).toMatchObject({ pass: false, detail: "없음" });
    expect(judge(r("shader", "bad", { info: "틀린 셰이더가 통과" }), true)).toMatchObject({ label: "셰이더 오류 잡기", pass: false });
  });
  it("그림 한 점: 바라던 색에 가깝고 불투명해야", () => {
    expect(pixelMatches([250, 3, 0, 255], [255, 0, 0])).toBe(true);
    expect(pixelMatches([0, 255, 0, 255], [255, 0, 0])).toBe(false);
    expect(pixelMatches([255, 0, 0, 0], [255, 0, 0])).toBe(false);
  });
});

describe("상자와 결과 모양", () => {
  it("틀: 네트워크 없음·워커는 blob 만·스크립트는 앱 주소의 파일(인라인 없음)", () => {
    const o = "tauri://localhost";
    expect(frameCsp(o)).toBe("default-src 'none'; script-src 'self' tauri://localhost; worker-src blob:; connect-src 'none'");
    expect(frameHtml(o)).toContain(`<script src="${o}/progprobe.js"></script>`);
    expect(frameHtml(o)).not.toMatch(/<script>/);
  });
  it("흉내용 앱 CSP 는 tauri.conf.json 그대로(인라인·틀 막힘 포함)", () => {
    const csp = appCsp();
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("worker-src blob:");
  });
  it("워커 소스와 틀 스크립트는 문법이 맞다(돌리지 않고 읽기만)", () => {
    expect(() => new Function(WORKER_SOURCE)).not.toThrow();
    expect(() => new Function(frameJs)).not.toThrow();
    expect(frameJs).toContain("e.source !== top");
  });
  it("결과는 환경 한 줄 + 틀마다 ✓·✗·? 줄", () => {
    const text = formatReport({
      env: "폰 · AppleWebKit/605.1.15 · 앱 CSP 켜짐",
      variants: [
        { name: "sandbox 틀(설계안)", lines: [{ id: "frame", label: "틀 스크립트", pass: true }, { id: "ws", label: "WebSocket 막힘", pass: null, detail: "모름" }] },
        { name: "sandbox 없는 틀(폰 파이썬 방식)", lines: [{ id: "idb", label: "IndexedDB 막힘", pass: false, detail: "열림" }] },
      ],
    });
    expect(text.split("\n")).toEqual([
      "폰 · AppleWebKit/605.1.15 · 앱 CSP 켜짐",
      "[sandbox 틀(설계안)]",
      "✓ 틀 스크립트",
      "? WebSocket 막힘 — 모름",
      "[sandbox 없는 틀(폰 파이썬 방식)]",
      "✗ IndexedDB 막힘 — 열림",
    ]);
  });
});
