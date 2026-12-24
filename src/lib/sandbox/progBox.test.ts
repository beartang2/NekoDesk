// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다(vitest 는 node 에서 돈다)
import vm from "node:vm";
import frameJs from "../../../public/progframe.js?raw";
import {
  CODE_MAX, FRAME_CSP, PRELUDE_LINES, checkInputs, checkReport, clipText, fitSize, frameHtml, isBlank, modelLine, parseControls, startProgram, toStop, workerSource,
  type Control, type ProgramRun, type Stop,
} from "./progBox";
import { WORKER_BLOCKED } from "./workerLock";
import { WORKER_SOURCE as PY_WORKER } from "./pyBox";

/**
 * 프로그램 상자(lib/progBox). 워커·OffscreenCanvas 는 jsdom 에 없어, 워커 머리(prelude)는 node:vm 의 가짜 워커 전역에서 돌려 보고
 * 앱 쪽 검사는 순수 함수로 본다. 실제 틀·워커는 맥 빌드에서 점검기(lib/progProbe)로 본다
 */

const INIT = { w: 360, h: 240, dpr: 1, pw: 360, ph: 240, theme: { dark: true, fg: "#eee", bg: "#111", accent: "#f80" } };

/** 가짜 워커 전역에서 워커 글을 돌린다. 타이머는 손으로 돌린다 */
function fakeWorker(code: string) {
  const posted: Record<string, unknown>[] = [];
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const timers: (() => void)[] = [];
  const draws: string[] = [];
  class FakeCanvas {
    width: number; height: number;
    constructor(w: number, h: number) { this.width = w; this.height = h; }
    addEventListener() {}
    getContext(kind: string) {
      if (kind !== "2d") return null;
      return {
        setTransform: (...a: number[]) => draws.push(`setTransform ${a.join(",")}`),
        fillRect: (...a: number[]) => draws.push(`fillRect ${a.join(",")}`),
      };
    }
    transferToImageBitmap() { return { bitmap: true }; }
  }
  const g: Record<string, unknown> = {
    postMessage: (m: Record<string, unknown>) => posted.push(m),
    setTimeout: (f: () => void) => { timers.push(f); return timers.length; },
    addEventListener: (t: string, f: (e: unknown) => void) => { (listeners[t] ??= []).push(f); },
    performance: { now: () => 0 },
    OffscreenCanvas: FakeCanvas,
    createImageBitmap: async () => ({ copied: true }),
    navigator: { storage: { getDirectory() {} } },
    fetch: () => "net", indexedDB: {}, caches: {}, WebSocket: function () {}, importScripts: () => {},
  };
  g.self = g;
  const ctx = vm.createContext(g);
  const fire = (t: string, e: Record<string, unknown>) => { for (const f of listeners[t] ?? []) f({ preventDefault() {}, ...e }); };
  // 워커처럼: 잡히지 않은 예외는 전역 error 로
  const guard = (f: () => void) => { try { f(); } catch (e) { fire("error", { message: String(e), lineno: 0, error: e }); } };
  guard(() => vm.runInContext(code, ctx));
  const send = (data: unknown) => guard(() => { for (const f of listeners.message ?? []) f({ data }); });
  const flush = () => { const fs = timers.splice(0); for (const f of fs) guard(f); };
  return { posted, send, flush, fire, draws, eval: (s: string) => vm.runInContext(s, ctx) };
}

describe("워커 머리(prelude)", () => {
  it("모델 코드 전에 네트워크·저장소 전역을 지우고 되살릴 수 없게 고정한다(pyBox 와 같은 목록)", () => {
    const w = fakeWorker(workerSource("var seen = [typeof fetch, typeof indexedDB, typeof caches, typeof WebSocket, typeof importScripts, typeof navigator.storage];", INIT));
    expect(w.eval("seen")).toEqual(Array(6).fill("undefined"));
    w.eval("try { self.fetch = () => 1; } catch (e) {}");
    expect(w.eval("typeof fetch")).toBe("undefined");
    for (const k of WORKER_BLOCKED) expect(PY_WORKER).toContain(`"${k}"`);
  });

  it("app: 크기·테마, 2D 는 배율을 걸어 주고 맨 위 코드가 끝나면 ready, 그림은 베껴 보낸다", async () => {
    const w = fakeWorker(workerSource("const g = app.canvas2d(); g.fillRect(0, 0, app.size.w, app.size.h); var t = app.theme.accent;", { ...INIT, dpr: 2, pw: 720, ph: 480 }));
    expect(w.posted.map((m) => m.type)).toEqual(["boot"]);
    expect(w.draws).toEqual(["setTransform 2,0,0,2,0,0", "fillRect 0,0,360,240"]);
    expect(w.eval("t")).toBe("#f80");
    w.flush();
    await Promise.resolve();
    expect(w.posted.map((m) => m.type)).toEqual(["boot", "ready", "frame"]);
    expect(w.posted[2].bitmap).toEqual({ copied: true });
  });

  it("입력·조작 칸·글·크기 바뀜을 모델 함수로 나르고, 다시 그린 뒤엔 앱의 ack 를 기다린다", async () => {
    const w = fakeWorker(workerSource([
      "const g = app.canvas2d(); var got = [];",
      "app.onPointer((e) => got.push(e.type + e.x));",
      "app.onControl((id, v) => got.push(id + '=' + v));",
      "app.onResize((s) => got.push('size' + s.w));",
      "app.controls([{ id: 'n', kind: 'slider', label: '수', min: 0, max: 9, step: 1, value: 3 }]);",
      "app.print('안녕');",
    ].join("\n"), INIT));
    expect(w.posted.find((m) => m.type === "controls")?.list).toEqual([{ id: "n", kind: "slider", label: "수", min: 0, max: 9, step: 1, value: 3 }]);
    expect(w.posted.find((m) => m.type === "text")?.text).toBe("안녕");
    w.flush();
    await Promise.resolve();
    const frames = () => w.posted.filter((m) => m.type === "frame").length;
    expect(frames()).toBe(1);
    w.send({ type: "pointer", kind: "down", x: 5, y: 6 });
    w.send({ type: "control", id: "n", value: 7 });
    w.send({ type: "resize", w: 300, h: 300, dpr: 1, pw: 300, ph: 300 });
    expect(w.eval("got")).toEqual(["down5", "n=7", "size300"]);
    w.flush();
    await Promise.resolve();
    expect(frames()).toBe(1); // ack 전엔 안 보낸다
    w.send({ type: "ack" });
    w.flush();
    await Promise.resolve();
    expect(frames()).toBe(2);
  });

  it("ping 에 pong(움직이는 프로그램인지·프레임 수·걸린 시간), 안 보이면 프레임을 안 부른다", () => {
    const w = fakeWorker(workerSource("app.canvas2d(); var n = 0; app.frame(() => n++);", INIT));
    w.flush(); // ready + 첫 tick
    w.flush();
    expect(w.eval("n")).toBe(2);
    w.send({ type: "visible", on: false });
    w.flush();
    expect(w.eval("n")).toBe(2);
    w.send({ type: "ping", n: 4 });
    expect(w.posted[w.posted.length - 1]).toEqual({ type: "pong", n: 4, anim: true, frames: 2, busy: 0, kind: "2d" });
  });

  it("오류: 잡히지 않은 예외·거부는 줄·스택과 함께 한 번만 멈춤으로, 그 뒤엔 아무것도 안 한다. WebGL 이 없으면 nogl 하나만", () => {
    const w = fakeWorker(workerSource("app.canvas2d(); var n = 0; app.frame(() => n++);", INIT));
    w.fire("error", { message: "TypeError: nope", lineno: PRELUDE_LINES + 1, error: { stack: "f@blob:x:9:1" } });
    w.fire("unhandledrejection", { reason: new Error("late") });
    expect(w.posted.filter((m) => m.type === "stop")).toEqual([{ type: "stop", kind: "error", message: "TypeError: nope", lineno: PRELUDE_LINES + 1, stack: "f@blob:x:9:1" }]);
    w.flush();
    w.send({ type: "ping", n: 1 });
    expect(w.eval("n")).toBe(0);
    expect(w.posted.map((m) => m.type)).toEqual(["boot", "stop"]);
    const r = fakeWorker(workerSource("", INIT));
    r.fire("unhandledrejection", { reason: "no" });
    expect(r.posted[r.posted.length - 1]).toMatchObject({ type: "stop", kind: "error", message: "처리 안 된 Promise 거부: no" });
    const v = fakeWorker(workerSource("app.webgl();", INIT));
    expect(v.posted.filter((m) => m.type === "stop")).toEqual([{ type: "stop", kind: "nogl", message: "WebGL2 를 만들 수 없다" }]);
  });

  it("워커 글: 머리 뒤 다음 줄부터 모델 코드, INIT 는 한 줄(줄 수가 늘 같다), 문법이 맞다", () => {
    const src = workerSource("a\nb", { ...INIT, theme: { ...INIT.theme, fg: "줄\n바꿈" } });
    const lines = src.split("\n");
    expect(lines.length).toBe(PRELUDE_LINES + 2);
    expect(lines[PRELUDE_LINES]).toBe("a");
    expect(() => new Function(workerSource("", INIT))).not.toThrow();
    expect(() => new Function(frameJs)).not.toThrow();
  });
});

describe("앱 쪽 검사", () => {
  it("틀: 네트워크 없음·워커는 blob 만·스크립트는 앱 주소의 파일(인라인 없음), 틀 스크립트는 top 하고만 주고받는다", () => {
    expect(FRAME_CSP).toBe("default-src 'none'; script-src 'self'; worker-src blob:; connect-src 'none'");
    expect(frameHtml("tauri://localhost")).toContain('<script src="tauri://localhost/progframe.js"></script>');
    expect(frameHtml("tauri://localhost")).not.toMatch(/<script>/);
    expect(frameJs).toContain("e.source !== top");
    expect(frameJs).not.toMatch(/eval|Function\(|innerHTML/);
  });

  it("크기: 배율 2 까지, 긴 변 1280px 까지", () => {
    expect(fitSize(360, 240, 3)).toEqual({ w: 360, h: 240, dpr: 2, pw: 720, ph: 480 });
    expect(fitSize(1000, 500, 2)).toEqual({ w: 1000, h: 500, dpr: 1.28, pw: 1280, ph: 640 });
    expect(fitSize(Number.NaN, -5, Number.NaN)).toEqual({ w: 360, h: 1, dpr: 1, pw: 360, ph: 1 });
  });

  it("조작 칸: 8개까지, 아는 종류만, 같은 id 는 처음 것만, 값은 범위로", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, kind: "button", label: "눌러" }));
    expect(parseControls(many)).toHaveLength(8);
    expect(parseControls([
      { id: "s", kind: "slider", label: "속도", min: 0, max: 10, step: -1, value: 99 },
      { id: "s", kind: "toggle", label: "겹침", value: true },
      { id: "x", kind: "slider", label: "거꾸로", min: 5, max: 1 },
      { id: "o", kind: "select", label: "모양", options: ["원", "원", "", 3, "네모"], value: "세모" },
      { id: "z", kind: "select", label: "빈", options: [] },
      { id: "t", kind: "text", label: "글", value: "가".repeat(300) },
      { id: "h", kind: "html", label: "<b>" },
      { kind: "button", label: "id 없음" },
      "button",
    ])).toEqual([
      { id: "s", kind: "slider", label: "속도", min: 0, max: 10, step: 0.1, value: 10 },
      { id: "o", kind: "select", label: "모양", options: ["원", "네모"], value: "원" },
      { id: "t", kind: "text", label: "글", value: "가".repeat(200) },
    ] satisfies Control[]);
    expect(parseControls("x")).toEqual([]);
    expect(clipText("가".repeat(3000))).toHaveLength(2000);
    expect(clipText({})).toBe("");
  });

  it("줄 번호: 스택에서 머리 밖의 첫 자리, 없으면 lineno, 머리 안이면 없음", () => {
    const L = PRELUDE_LINES;
    const stack = [`compileShader@blob:tauri://localhost/ab-12:40:20`, `draw@blob:tauri://localhost/ab-12:${L + 7}:3`, `global code@blob:tauri://localhost/ab-12:${L + 2}:1`].join("\n");
    expect(modelLine(stack, 40)).toBe(7);
    expect(modelLine("", L + 3)).toBe(3);
    expect(modelLine("", 5)).toBeUndefined();
    expect(modelLine(`    at f (blob:http://localhost:1420/x:${L + 9}:5)`, 0)).toBe(9);
    expect(toStop({ type: "stop", kind: "error", message: "TypeError: x", lineno: L + 4, stack: "" })).toEqual({ kind: "error", message: "TypeError: x", line: 4 });
    expect(toStop({ type: "werr", message: "SyntaxError: Unexpected token", lineno: L + 1 })).toEqual({ kind: "error", message: "SyntaxError: Unexpected token", line: 1 });
    expect(toStop({ kind: "gpu", message: "x".repeat(400) })).toEqual({ kind: "gpu", message: "x".repeat(300) });
    expect(toStop({ kind: "closed" }).kind).toBe("error");
  });

  it("빈 화면: 줄인 그림이 한 색이면", () => {
    expect(isBlank([10, 10, 10, 255, 12, 9, 10, 255])).toBe(true);
    expect(isBlank([10, 10, 10, 255, 90, 10, 10, 255])).toBe(false);
  });

  it("흉내 입력: 세 자리 누르기·끌기·떼기, 조작 칸마다 한 번, 크기 바꾸기 한 번", () => {
    const calls: string[] = [];
    const run = {
      pointer: (e: { type: string; x: number; y: number }) => calls.push(`${e.type} ${e.x},${e.y}`),
      control: (id: string, v: unknown) => calls.push(`${id}=${v}`),
      resize: (w: number, h: number) => calls.push(`resize ${w}x${h}`),
    } as unknown as ProgramRun;
    const steps = checkInputs([
      { id: "b", kind: "button", label: "다시" },
      { id: "s", kind: "slider", label: "", min: 1, max: 5, step: 1, value: 2 },
      { id: "t", kind: "toggle", label: "켬", value: false },
      { id: "o", kind: "select", label: "모양", options: ["원", "네모"], value: "원" },
      { id: "x", kind: "text", label: "글", value: "" },
    ]);
    for (const s of steps) s.act(run);
    expect(steps.map((s) => s.label)).toContain("조작 칸 's' 끝에서 끝");
    expect(calls).toEqual([
      "down 90,72", "move 105,80", "move 120,87", "up 120,87",
      "down 180,120", "move 195,128", "move 210,135", "up 210,135",
      "down 270,168", "move 285,176", "move 300,183", "up 300,183",
      "b=true", "s=1", "s=5", "t=true", "o=네모", "x=가나 ab 12", "resize 300x300",
    ]);
  });

  it("오류 보고: 종류·메시지·줄과 앞뒤 3줄·어디서", () => {
    const code = Array.from({ length: 12 }, (_, i) => `line${i + 1}`).join("\n");
    expect(checkReport({ ok: false, kind: "error", message: "TypeError: x", line: 10, during: "누르기(90,72)" }, code)).toBe([
      "종류: 예외", "메시지: TypeError: x", "줄: 10",
      "  7 | line7", "  8 | line8", "  9 | line9", ">10 | line10", " 11 | line11", " 12 | line12",
      "어디서: 누르기(90,72)",
    ].join("\n"));
    expect(checkReport({ ok: false, kind: "big", message: `${CODE_MAX + 1}자` }, "")).toBe(`종류: 너무 큼\n메시지: ${CODE_MAX + 1}자`);
  });
});

describe("실행 창: 느리면 배율을 낮춘다(§4.5)", () => {
  it("움직이는 프로그램이 2초 평균 초당 10장 아래면 2 → 1 → ½, 그래도 느리면 heavy. 빠르거나 안 보일 땐 그대로, 창 크기를 바꿔도 낮춘 단계는 이어 간다", () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const run = startProgram("", { w: 400, h: 300, dpr: 2, theme: INIT.theme });
    const frame = document.querySelector("iframe")!;
    const sent: Record<string, unknown>[] = [];
    (frame.contentWindow as unknown as { postMessage: (m: Record<string, unknown>) => void }).postMessage = (m) => sent.push(m);
    const stops: Stop[] = [];
    run.onStop((s) => stops.push(s));
    const pong = (t: number, frames: number, anim = true) => {
      now = t;
      window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, data: { type: "pong", n: 0, anim, frames, busy: 0, kind: "gl" } }));
    };
    const scales = () => sent.filter((m) => m.type === "resize").map((m) => m.dpr);
    pong(0, 0); pong(2_000, 60); // 초당 30장
    pong(3_000, 60, false); pong(6_000, 61, false); // 안 움직이면 안 잰다
    expect(scales()).toEqual([]);
    pong(7_000, 61); pong(9_000, 71); // 초당 5장 → 배율 1
    expect(scales()).toEqual([1]);
    pong(9_500, 71);
    run.visible(false); pong(12_000, 71); run.visible(true); // 가린 동안은 안 센다
    pong(13_000, 71); pong(15_000, 81); // 다시 재서 초당 5장 → ½
    expect(scales()).toEqual([1, 0.5]);
    run.resize(500, 300, 2);
    expect(sent[sent.length - 1]).toMatchObject({ type: "resize", w: 500, h: 300, dpr: 0.5, pw: 250, ph: 150 });
    pong(16_000, 81); pong(18_000, 91);
    expect(stops).toEqual([{ kind: "heavy", message: "초당 5.0장 — 가장 낮은 배율에서도 느리다" }]);
    expect(document.querySelector("iframe")).toBeNull();
    vi.restoreAllMocks();
  });
});
