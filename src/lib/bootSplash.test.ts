import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ phone: false, calls: [] as unknown[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string, args: unknown) => { h.calls.push([cmd, args]); } }));
vi.mock("./platform", () => ({ get IS_PHONE() { return h.phone; } }));

import { bootStep, BOOT_GIVE_UP_MS, FONTS_WAIT_MS, waitBootGrown, type BootDeps } from "./bootSplash";

describe("부팅 단계 로그", () => {
  it("맥은 단계와 창이 가려졌는지를 Rust 로그로 보내고, 폰은 안 보낸다", () => {
    h.calls = [];
    vi.stubGlobal("document", { hidden: true });
    bootStep("스크립트 시작");
    vi.stubGlobal("document", { hidden: false });
    bootStep("그리기 시작");
    h.phone = true;
    bootStep("폰");
    h.phone = false;
    vi.unstubAllGlobals();
    expect(h.calls.map((c) => (c as [string, { step: string }])[1].step)).toEqual(["스크립트 시작(창 가려짐)", "그리기 시작"]);
    expect((h.calls[0] as [string])[0]).toBe("boot_step");
  });
});

/** 안 끝나는 약속과, 밖에서 끝내는 약속 */
const never = new Promise<never>(() => {});
function gate<T = void>() {
  let open!: (v: T) => void, fail!: (e: unknown) => void;
  const p = new Promise<T>((res, rej) => { open = res; fail = rej; });
  return { p, open, fail };
}

function setup(over: Partial<BootDeps> = {}) {
  const steps: string[] = [];
  let grown: (() => void) | undefined;
  const stop = vi.fn();
  const deps: BootDeps = {
    fontsReady: Promise.resolve(),
    grow: () => never,
    onGrown: async (cb) => { grown = cb; return stop; },
    step: (s) => steps.push(s),
    ...over,
  };
  let ended: string | undefined;
  void waitBootGrown(deps).then((why) => { ended = why; });
  return { steps, stop, fireGrown: () => grown?.(), ended: () => ended };
}

describe("부팅 화면 걷기", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("창이 다 커졌다는 소식 전에는 걷지 않는다 — 예전의 4초가 지나도", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS - 1);
    expect(t.ended()).toBeUndefined();
    expect(t.steps).toEqual(["fonts.ready", "invoke 시작"]);
  });

  it("window_boot_done 이 돌아오면 걷는다", async () => {
    const g = gate();
    const t = setup({ grow: () => g.p });
    await vi.advanceTimersByTimeAsync(600);
    expect(t.ended()).toBeUndefined();
    g.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.ended()).toBe("창 다 커짐");
    expect(t.steps).toEqual(["fonts.ready", "invoke 시작", "invoke 끝", "부팅 화면 걷음: 창 다 커짐"]);
    expect(t.stop).toHaveBeenCalledOnce();
  });

  it("호출이 안 돌아와도 Rust 가 대신 키우고 알리면 걷는다 — 한 번만", async () => {
    const g = gate();
    const t = setup({ grow: () => g.p });
    await vi.advanceTimersByTimeAsync(8000);
    expect(t.ended()).toBeUndefined();
    t.fireGrown();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.ended()).toBe("창 다 커짐");
    // 늦게 돌아온 호출은 로그에만 남는다
    g.open();
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS);
    expect(t.steps.filter((s) => s.startsWith("부팅 화면 걷음"))).toEqual(["부팅 화면 걷음: 창 다 커짐"]);
    expect(t.steps).toContain("invoke 끝");
  });

  it("글꼴 준비가 안 끝나도 창 키우기를 부른다", async () => {
    const grow = vi.fn(() => never);
    const t = setup({ fontsReady: never, grow });
    await vi.advanceTimersByTimeAsync(FONTS_WAIT_MS - 1);
    expect(grow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(grow).toHaveBeenCalledOnce();
    expect(t.steps[0]).toBe("fonts.ready 가 늦어 기다리지 않음");
  });

  it("오류는 삼키지 않고 단계로 남긴 뒤 걷는다", async () => {
    const t = setup({ grow: () => Promise.reject(new Error("메인 스레드가 답하지 않아")), onGrown: () => Promise.reject(new Error("못 들음")) });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.ended()).toBe("창 키우기 오류");
    expect(t.steps).toContain("invoke 오류: Error: 메인 스레드가 답하지 않아");
    expect(t.steps).toContain("알림 듣기 오류: Error: 못 들음");
  });

  it("아무 소식이 없으면 끝없이 기다리지 않는다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS);
    expect(t.ended()).toBe("너무 오래 걸림");
  });
});
