import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ phone: false, calls: [] as unknown[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string, args: unknown) => { h.calls.push([cmd, args]); } }));
vi.mock("./platform", () => ({ get IS_PHONE() { return h.phone; } }));

import { bootStep, BOOT_GIVE_UP_MS, waitBootGrown, type BootDeps } from "./bootSplash";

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

/** 밖에서 끝내는 약속 */
function gate<T = void>() {
  let open!: (v: T) => void, fail!: (e: unknown) => void;
  const p = new Promise<T>((res, rej) => { open = res; fail = rej; });
  return { p, open, fail };
}

/** 창 보임을 바꿔 가며 visibilitychange 를 보낼 수 있는 document */
const doc = Object.assign(new EventTarget(), { hidden: false });
function setHidden(hidden: boolean) {
  doc.hidden = hidden;
  doc.dispatchEvent(new Event("visibilitychange"));
}

function setup(over: Partial<BootDeps> = {}) {
  const steps: string[] = [];
  let grown: (() => void) | undefined;
  const stop = vi.fn();
  const deps: BootDeps = {
    onGrown: async (cb) => { grown = cb; return stop; },
    grown: async () => false,
    step: (s) => steps.push(s),
    ...over,
  };
  let ended: string | undefined;
  void waitBootGrown(deps).then((why) => { ended = why; });
  return { steps, stop, fireGrown: () => grown?.(), ended: () => ended };
}

describe("부팅 화면 걷기", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("document", doc); doc.hidden = false; });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("창이 다 커졌다는 소식 전에는 걷지 않는다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS - 1);
    expect(t.ended()).toBeUndefined();
    expect(t.steps).toEqual([]);
  });

  it("Rust 가 창을 키우고 알리면 걷는다 — 화면의 타이머를 안 기다린다, 한 번만", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(0);
    t.fireGrown();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.ended()).toBe("창 다 커짐");
    t.fireGrown();
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS);
    expect(t.steps).toEqual(["창 다 커짐 알림 받음", "부팅 화면 걷음: 창 다 커짐", "창 다 커짐 알림 받음"]);
    expect(t.stop).toHaveBeenCalledOnce();
  });

  it("듣기 전에 이미 다 커졌으면(알림이 지나감) 듣기 시작한 뒤 물어보고 바로 걷는다", async () => {
    const listening = gate<() => void>();
    const grown = vi.fn(async () => true);
    const t = setup({ onGrown: () => listening.p, grown });
    await vi.advanceTimersByTimeAsync(0);
    // 듣기가 걸리기 전에 물으면, 묻고 듣기 사이에 온 알림을 놓친다
    expect(grown).not.toHaveBeenCalled();
    listening.open(t.stop);
    await vi.advanceTimersByTimeAsync(0);
    expect(grown).toHaveBeenCalledOnce();
    expect(t.ended()).toBe("창 다 커짐");
    expect(t.steps).toEqual(["이미 다 커져 있었다", "부팅 화면 걷음: 창 다 커짐"]);
    expect(t.stop).toHaveBeenCalledOnce();
  });

  it("창이 없으면(브라우저로 vite 만) 기다리지 않는다 — 오류는 단계로 남긴다", async () => {
    const a = setup({ grown: () => Promise.reject(new Error("no window")) });
    const b = setup({ onGrown: () => Promise.reject(new Error("못 들음")) });
    await vi.advanceTimersByTimeAsync(0);
    expect(a.ended()).toBe("창 없음");
    expect(a.steps[0]).toBe("물어보기 오류: Error: no window");
    expect(b.ended()).toBe("창 없음");
    expect(b.steps[0]).toBe("알림 듣기 오류: Error: 못 들음");
  });

  it("기다리는 동안 창이 가려지고 다시 보이는 것을 남기고, 걷은 뒤엔 안 듣는다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(0);
    setHidden(true);
    setHidden(false);
    t.fireGrown();
    await vi.advanceTimersByTimeAsync(0);
    setHidden(true);
    expect(t.steps).toEqual(["창이 가려졌다", "창이 다시 보인다", "창 다 커짐 알림 받음", "부팅 화면 걷음: 창 다 커짐"]);
  });

  it("아무 소식이 없으면 끝없이 기다리지 않는다 — 그 뒤에 걸린 듣기는 바로 끈다", async () => {
    const listening = gate<() => void>();
    const grown = vi.fn(async () => true);
    const t = setup({ onGrown: () => listening.p, grown });
    await vi.advanceTimersByTimeAsync(BOOT_GIVE_UP_MS);
    expect(t.ended()).toBe("너무 오래 걸림");
    listening.open(t.stop);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.stop).toHaveBeenCalledOnce();
    expect(grown).not.toHaveBeenCalled();
  });
});
