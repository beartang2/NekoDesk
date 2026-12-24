// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 폰 파이썬 상자의 내려놓기(사용자 결정 2026-12-10 — 쉬는 상자가 WebContent 에 150MB 넘게 남는다, docs/neko-perf.md §5.5):
 * 폰 앱이 뒤로 가면 쉬던 상자(숨은 틀)를 바로 없앤다. 돌고 있으면 두고, 다시 쓰면 새로 띄운다. 맥은 아무 일 없다.
 * 틀 속 워커는 jsdom 에서 안 도니 틀 창의 postMessage 를 갈아 끼워 pyframe.js 처럼 답한다
 */
const h = vi.hoisted(() => ({ phone: true }));
vi.mock("../platform", () => ({ get IS_PHONE() { return h.phone; } }));

type Box = typeof import("./pyBox");
let box: Box;
let hidden = false;
let hold = false;
const held: (() => void)[] = [];
const sent: Record<string, unknown>[] = [];
const frames = () => [...document.querySelectorAll("iframe")];
const tick = () => new Promise((r) => setTimeout(r, 0));

/** 틀이 pyframe.js 처럼 답한다: 준비 → ready, 실행 → done(남길 파일 하나) */
function answer(frame: HTMLIFrameElement) {
  const win = frame.contentWindow!;
  const reply = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data, source: win }));
  win.postMessage = ((m: Record<string, unknown>) => {
    sent.push(m);
    if (m.type === "init") queueMicrotask(() => reply({ type: "ready" }));
    if (m.type === "run") {
      const done = () => reply({ type: "done", id: m.id, exit_code: 0, stdout: "ok", stderr: "", keep: { "cat.svg": "<svg/>" } });
      if (hold) held.push(done); else queueMicrotask(done);
    }
  }) as Window["postMessage"];
  reply({ type: "frame-ready" });
}

/** 실행을 걸고, 새 틀이 뜨면 답하게 한다 */
async function run(code = "print(1)") {
  const had = new Set(frames());
  const p = box.runPython(code);
  await tick();
  const fresh = frames().filter((f) => !had.has(f));
  if (fresh.length) answer(fresh[0]);
  return p;
}

function goBack(on: boolean) {
  hidden = on;
  document.dispatchEvent(new Event("visibilitychange"));
}

async function load(phone: boolean) {
  h.phone = phone;
  vi.resetModules();
  box = await import("./pyBox");
}

beforeEach(async () => {
  hidden = false; hold = false; held.length = 0; sent.length = 0;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) })));
  await load(true);
});

afterEach(() => {
  box.resetPyBox();
  vi.unstubAllGlobals();
});

describe("폰: 앱이 뒤로 가면 쉬던 파이썬 상자를 내려놓는다", () => {
  it("쉬던 상자는 틀째 없애고, 다시 쓰면 새로 띄워 남긴 파일을 되살린다", async () => {
    expect((await run()).stdout).toBe("ok");
    const first = frames()[0];
    expect(frames()).toHaveLength(1);
    goBack(true);
    await vi.waitFor(() => expect(frames()).toHaveLength(0));
    // 앞으로 와도 미리 띄우지 않는다
    goBack(false);
    await tick();
    expect(frames()).toHaveLength(0);
    // 다시 쓰면 새 틀, 지난 실행이 남긴 파일을 건넨다
    expect((await run()).stdout).toBe("ok");
    expect(frames()).toHaveLength(1);
    expect(frames()[0]).not.toBe(first);
    const inits = sent.filter((m) => m.type === "init");
    expect(inits).toHaveLength(2);
    expect(inits[1].keep).toEqual({ "cat.svg": "<svg/>" });
  });

  it("돌고 있거나 차례를 기다리는 실행이 있으면 내려놓지 않는다 — 다 끝난 뒤 뒤로 가면 내려놓는다", async () => {
    await run();
    hold = true;
    const a = box.runPython("1"), b = box.runPython("2");
    await tick();
    goBack(true);
    await tick();
    expect(frames()).toHaveLength(1);
    held.shift()!();
    expect((await a).exit_code).toBe(0);
    goBack(true); // 아직 b 가 남았다
    await tick();
    expect(frames()).toHaveLength(1);
    await vi.waitFor(() => expect(held).toHaveLength(1));
    held.shift()!();
    expect((await b).exit_code).toBe(0);
    expect(frames()).toHaveLength(1); // 끝난 뒤엔 2분 타이머대로 — 그 자리에서 내려놓지 않는다
    goBack(false);
    goBack(true);
    await vi.waitFor(() => expect(frames()).toHaveLength(0));
  });

  it("맥은 아무 일 없다(뒤로 가도 상자 그대로)", async () => {
    box.resetPyBox();
    await load(false);
    await run();
    goBack(true);
    await tick();
    expect(frames()).toHaveLength(1);
  });
});
