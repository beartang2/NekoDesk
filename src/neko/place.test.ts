// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 네코 자리 맞추기(사용자 결정 2026-12-11): 방·거실은 나중에 옮긴 쪽을 따르고, 맥이 마당이면 폰엔 네코 대신 메모 — 누르면 부른다.
 * 두 기기는 같은 설정 저장소(h.kv)를 번갈아 쓰는 것으로 흉내 낸다(실어 나르기·암호문은 Rust sync 시험).
 */
const h = vi.hoisted(() => ({ phone: false, device: "mac", kv: new Map<string, string>(), writes: [] as string[] }));
vi.mock("../api/tauri", () => ({
  settingsApi: {
    get: async (k: string) => h.kv.get(k) ?? null,
    set: async (k: string, v: string) => { if (k === "neko_place") h.writes.push(v); h.kv.set(k, v); },
  },
  syncApi: { status: async () => ({ device: h.device }) },
}));
vi.mock("../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return h.phone; } }));

import { callBack, parsePlace, PLACE_T, resetPlace, watchPlace, type SharedPlace } from "./place";
import { normalizeStage, useNekoStore, type NekoPlacement } from "./nekoStore";
import { setActController } from "./nekoAct";
import { ERRAND_T } from "./nekoErrand";
import { watchStandby } from "../lib/phone";
import { appEvents } from "../lib/events";
import type { NekoController } from "./engine/neko-engine";

const flush = () => new Promise((r) => setTimeout(r, 0));
const stored = () => JSON.parse(h.kv.get("neko_place")!) as SharedPlace;
const place = () => useNekoStore.getState().stage.placement;
const inYard = () => useNekoStore.getState().inYard;
const synced = async () => { appEvents.emit("syncChanged", { colls: ["setting"] }); await flush(); await flush(); };

let stop = () => {};
/** 그 기기에서 앱을 켠다: 그 기기의 자리(saved 면 이 기기에 저장해 둔 자리)로 시작해 맞추기를 건다 */
async function open(device: "mac" | "phone", at: NekoPlacement, o: { saved?: boolean } = {}) {
  stop();
  h.device = device;
  h.phone = device === "phone";
  resetPlace();
  localStorage.clear();
  const stage = { ...normalizeStage({}), placement: at };
  if (o.saved) localStorage.setItem("neko_stage", JSON.stringify(stage));
  useNekoStore.setState({ stage, inYard: false });
  stop = watchPlace();
  await flush(); await flush();
}
/** 다른 기기가 적은 값(동기화로 받음) */
const fromOther = (v: Partial<SharedPlace>) => h.kv.set("neko_place", JSON.stringify({ at: Date.now(), device: h.device === "mac" ? "phone" : "mac", ...v }));

beforeEach(() => { h.kv.clear(); h.writes = []; setActController(null); });
// 걸어 들어오기(callBack 0.4초 뒤 enterFrom)가 다음 시험의 엔진에 닿지 않게 기다린다
afterEach(async () => { stop(); stop = () => {}; await new Promise((r) => setTimeout(r, 420)); PLACE_T.retry = 3000; });

describe("방·거실: 나중에 옮긴 쪽을 따른다", () => {
  it("맥에서 방으로 옮기면 폰도 방, 폰에서 거실로 옮기면 맥도 거실 — 따라 옮긴 쪽은 다시 적지 않는다", async () => {
    await open("mac", "dock");
    useNekoStore.getState().setPlacement("sidebar");
    expect(stored()).toMatchObject({ place: "sidebar", back: "sidebar", device: "mac" });
    await open("phone", "dock");
    expect(place()).toBe("sidebar");
    // 따라 옮긴 바로 뒤(저장 0.25초 전) 동기화 알림이 DB 의 옛 자리를 다시 읽어도 되돌아가지 않는다
    h.kv.set("neko_stage", JSON.stringify({ ...normalizeStage({}), placement: "dock" }));
    await useNekoStore.getState().load();
    expect(place()).toBe("sidebar");
    useNekoStore.getState().setPlacement("dock");
    expect(stored()).toMatchObject({ place: "dock", device: "phone" });
    await open("mac", "sidebar");
    expect(place()).toBe("dock");
    expect(h.writes).toHaveLength(2);
  });

  it("켜 둔 채 받으면: 더 나중 값만 따르고, 이 기기가 그 뒤에 옮긴 것보다 옛 값은 안 따른다", async () => {
    await open("mac", "sidebar");
    fromOther({ place: "dock", at: Date.now() + 1000 });
    await synced();
    expect(place()).toBe("dock");
    useNekoStore.getState().setPlacement("sidebar"); // 맥이 다시 옮김(지금 시각)
    fromOther({ place: "dock", at: Date.now() - 60_000 }); // 그보다 먼저 폰이 적은 값이 늦게 도착
    await synced();
    expect(place()).toBe("sidebar");
    fromOther({ place: "dock", at: Date.now() + 2000 });
    await synced();
    expect(place()).toBe("dock");
  });

  it("켜 둔 맥은 심부름처럼 걸어 나가(leave) 그 자리로 옮기고 반대쪽에서 걸어 들어온다(enterFrom)", async () => {
    Object.assign(ERRAND_T, { poll: 1, settle: 0, step: 1, sameEngine: 1, out: 200, rest: 0 });
    const calls: string[] = [];
    const ev: Record<string, ((p: unknown) => void)[]> = {};
    setActController({
      on: (k: string, f: (p: unknown) => void) => { (ev[k] ??= []).push(f); return () => { ev[k] = ev[k].filter((x) => x !== f); }; },
      leave: (side: string) => { calls.push("leave"); setTimeout(() => (ev.exit ?? []).slice().forEach((f) => f(side)), 0); },
      enterFrom: () => calls.push("enterFrom"),
    } as unknown as NekoController);
    await open("mac", "screen");
    fromOther({ place: "sidebar", back: "sidebar" });
    await synced();
    expect(place()).toBe("screen"); // 아직 걸어 나가는 중
    await new Promise((r) => setTimeout(r, 50));
    expect([place(), calls]).toEqual(["sidebar", ["leave", "enterFrom"]]);
    expect(h.writes).toHaveLength(0);
  });
});

describe("마당: 폰엔 메모", () => {
  it("맥이 마당으로 가면 폰은 네코가 없고 제 마지막 자리에 메모, 누르면 마당 가기 전 자리로 오고 맥도 그 자리로", async () => {
    await open("mac", "sidebar");
    useNekoStore.getState().setPlacement("screen");
    expect(stored()).toMatchObject({ place: "screen", back: "sidebar" });
    await open("phone", "dock");
    expect([inYard(), place()]).toEqual([true, "dock"]); // 메모는 폰이 있던 거실에
    expect(h.writes).toHaveLength(1);
    callBack();
    expect([inYard(), place()]).toEqual([false, "sidebar"]);
    expect(stored()).toMatchObject({ place: "sidebar", device: "phone" });
    await open("mac", "screen");
    expect(place()).toBe("sidebar");
  });

  it("맥이 꺼져 있거나 오래 안 써도 메모 그대로 — 부를 때까지. 맥을 다시 켜도 마당", async () => {
    await open("phone", "dock");
    fromOther({ place: "screen", back: "dock", at: Date.now() - 30 * 86_400_000 });
    await synced();
    expect(inYard()).toBe(true);
    await open("phone", "dock"); // 폰을 다시 켜도
    expect(inYard()).toBe(true);
    await open("mac", "screen");
    expect(place()).toBe("screen");
    expect(h.writes).toHaveLength(0);
  });

  it("켜 둔 폰은 걸어 나간 뒤 메모가 남고, 맥이 스스로 돌아오면 메모가 없어지며 그 자리로 걸어 들어온다", async () => {
    Object.assign(ERRAND_T, { poll: 1, settle: 0, step: 1, sameEngine: 1, out: 200, rest: 0 });
    const calls: string[] = [];
    const ev: Record<string, ((p: unknown) => void)[]> = {};
    setActController({
      on: (k: string, f: (p: unknown) => void) => { (ev[k] ??= []).push(f); return () => { ev[k] = ev[k].filter((x) => x !== f); }; },
      leave: (side: string) => { calls.push("leave"); setTimeout(() => (ev.exit ?? []).slice().forEach((f) => f(side)), 0); },
      enterFrom: () => calls.push("enterFrom"),
    } as unknown as NekoController);
    await open("phone", "dock");
    fromOther({ place: "screen", back: "dock" });
    await synced();
    expect(inYard()).toBe(false); // 아직 걸어 나가는 중
    await new Promise((r) => setTimeout(r, 50));
    expect([inYard(), calls]).toEqual([true, ["leave"]]);
    fromOther({ place: "sidebar", back: "sidebar", at: Date.now() + 1000 });
    await synced();
    expect([inYard(), place()]).toEqual([false, "sidebar"]);
    await new Promise((r) => setTimeout(r, 450));
    expect(calls).toEqual(["leave", "enterFrom"]);
    expect(h.writes).toHaveLength(0);
  });

  it("걸어 나가는 동안 맥이 돌아오면 메모를 남기지 않고, 걷기가 끝난 뒤 그 자리로 간다", async () => {
    Object.assign(ERRAND_T, { poll: 1, settle: 0, step: 1, sameEngine: 1, out: 2000, rest: 0 });
    PLACE_T.retry = 20;
    const ev: Record<string, ((p: unknown) => void)[]> = {};
    const exit = () => (ev.exit ?? []).slice().forEach((f) => f("left"));
    let auto = false;
    setActController({
      on: (k: string, f: (p: unknown) => void) => { (ev[k] ??= []).push(f); return () => { ev[k] = ev[k].filter((x) => x !== f); }; },
      leave: () => { if (auto) setTimeout(exit, 0); },
      enterFrom: () => {},
    } as unknown as NekoController);
    await open("phone", "dock");
    fromOther({ place: "screen", back: "sidebar" });
    await synced();
    fromOther({ place: "sidebar", back: "sidebar", at: Date.now() + 1000 }); // 아직 걸어 나가는 중에
    await synced();
    exit(); // 다 나갔다
    auto = true;
    await flush(); await flush();
    expect(inYard()).toBe(false);
    await new Promise((r) => setTimeout(r, 100));
    expect([inYard(), place()]).toEqual([false, "sidebar"]);
  });
});

describe("폰 가로 화면", () => {
  const mq = { matches: false, onChange: () => {} };
  const turn = (landscape: boolean) => { mq.matches = landscape; mq.onChange(); };
  beforeEach(() => {
    mq.matches = false;
    window.matchMedia = ((q: string) => ({ media: q, get matches() { return mq.matches; }, addEventListener: (_: string, f: () => void) => { mq.onChange = f; }, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => turn(false));

  it("잠깐 거실로 나오는 것은 안 적고, 그동안 맥이 옮긴 자리는 세로로 돌리면 간다. 마당이면 메모가 거실에", async () => {
    await open("phone", "sidebar", { saved: true });
    expect(stored()).toMatchObject({ place: "sidebar" }); // 처음이라 정해 둔 방을 적었다
    h.writes = [];
    watchStandby(document.documentElement);
    turn(true);
    expect(place()).toBe("dock");
    await flush();
    expect(h.writes).toHaveLength(0);
    fromOther({ place: "dock", back: "dock" }); // 가로 동안 맥이 거실로
    await synced();
    await new Promise((r) => setTimeout(r, 300)); // 자리 저장(0.25초)
    turn(false);
    expect(place()).toBe("dock");
    turn(true);
    fromOther({ place: "screen", back: "sidebar", at: Date.now() + 500 });
    await synced();
    expect([inYard(), place()]).toEqual([true, "dock"]);
    fromOther({ place: "sidebar", back: "sidebar", at: Date.now() + 1000 });
    await synced();
    expect([inYard(), place()]).toEqual([false, "dock"]);
    await new Promise((r) => setTimeout(r, 300));
    turn(false);
    expect(place()).toBe("sidebar");
    expect(h.writes).toHaveLength(0);
  });
});

describe("처음(업데이트 뒤)", () => {
  it("아무도 안 적었으면 이 기기에서 정해 둔 자리만 적는다 — 정한 적 없는 기본값은 안 적고, 다른 기기 값을 덮지 않는다", async () => {
    await open("phone", "dock");
    expect(h.writes).toHaveLength(0);
    await open("mac", "screen", { saved: true });
    expect(stored()).toMatchObject({ place: "screen", device: "mac" });
    expect(stored().back).toBeUndefined();
    h.writes = [];
    await open("phone", "sidebar", { saved: true }); // 폰도 정해 둔 자리가 있지만 맥 값이 먼저 있다
    expect(h.writes).toHaveLength(0);
    expect(inYard()).toBe(true);
    callBack(); // 마당 가기 전 자리를 모르면 메모가 있던 자리로
    expect([inYard(), place()]).toEqual([false, "sidebar"]);
  });

  it("망가진 값·모르는 자리는 버린다", () => {
    expect(parsePlace('{"place":"roof","at":1,"device":"x"}')).toBeNull();
    expect(parsePlace("{망가짐")).toBeNull();
    expect(parsePlace('{"place":"dock","back":"screen","at":1,"device":"x"}')).toEqual({ place: "dock", at: 1, device: "x" });
  });
});
