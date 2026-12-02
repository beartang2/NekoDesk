import { describe, expect, it } from "vitest";
import { BLOCK_PROGRAM, HEAVY_SHADER_PROGRAM, MEMORY_PROGRAM, blockLines, formatReport, glProgram, pixelMatches } from "./progProbe";
import { WORKER_BLOCKED } from "./workerLock";

/** 프로그램 상자 점검(개발용, 맥). 실제 틀·워커는 매니저가 맥 빌드에서 본다 — 여기선 판정·결과 모양·점검 프로그램 문법 */

describe("막힘 판정", () => {
  const allGone = Object.fromEntries([...WORKER_BLOCKED, "storage"].map((k) => [k, "gone"]));
  it("머리가 지운 전역이 다 없고 프로토타입에도 없으면 통과, 하나라도 있으면 실패", () => {
    const ok = blockLines({ ...allGone, proto: "gone", eval: "blocked", import: "blocked", viol: "script-src" });
    expect(ok.every((l) => l.pass === true)).toBe(true);
    const bad = blockLines({ ...allGone, indexedDB: "open", proto: "open:indexedDB", idbOpen: "open", eval: "blocked", import: "blocked", viol: "" });
    expect(bad.filter((l) => l.pass === false).map((l) => l.id)).toEqual(["indexedDB", "proto", "idbOpen"]);
  });
  it("바깥 스크립트: 열리면 실패, CSP 위반 알림 없이 실패하면 판단 못 함", () => {
    const at = (r: Record<string, string>) => blockLines({ ...allGone, ...r }).find((l) => l.id === "import")!;
    expect(at({ import: "open" }).pass).toBe(false);
    expect(at({ import: "blocked", viol: "" }).pass).toBeNull();
    expect(at({ import: "blocked", viol: "script-src-elem" }).pass).toBe(true);
    expect(blockLines({}).find((l) => l.id === "fetch")).toMatchObject({ pass: false, detail: "결과 없음" });
  });
  it("그림 한 점: 바라던 색에 가깝고 불투명해야", () => {
    expect(pixelMatches([250, 3, 0, 255], [255, 0, 0])).toBe(true);
    expect(pixelMatches([0, 255, 0, 255], [255, 0, 0])).toBe(false);
    expect(pixelMatches([255, 0, 0, 0], [255, 0, 0])).toBe(false);
  });
});

describe("점검 프로그램과 결과 모양", () => {
  it("점검 프로그램은 문법이 맞다(돌리지 않고 읽기만) — 모델 프로그램처럼 app 만 쓴다", () => {
    for (const code of [BLOCK_PROGRAM, glProgram(false), glProgram(true), HEAVY_SHADER_PROGRAM, MEMORY_PROGRAM]) {
      expect(() => new Function(code)).not.toThrow();
      expect(code).toContain("app.");
    }
  });
  it("결과는 환경 한 줄 + 묶음마다 ✓·✗·? 줄", () => {
    const text = formatReport({
      env: "맥 · AppleWebKit/605.1.15 · 앱 CSP 켜짐",
      variants: [{ name: "상자", lines: [{ id: "box", label: "상자", pass: true }, { id: "import", label: "바깥 스크립트", pass: null, detail: "모름" }, { id: "indexedDB", label: "indexedDB 지움", pass: false, detail: "open" }] }],
    });
    expect(text.split("\n")).toEqual(["맥 · AppleWebKit/605.1.15 · 앱 CSP 켜짐", "[상자]", "✓ 상자", "? 바깥 스크립트 — 모름", "✗ indexedDB 지움 — open"]);
  });
});
