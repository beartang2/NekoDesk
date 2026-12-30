// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { useNekoApp } from "./director/stores";
import { useNekoStore } from "./nekoStore";
import { useNekoGifts, type GiftPlacement } from "./gifts";
import { validateShape } from "./engine/gift-shape";
import { createRemoteNeko, dispatchEvt, getRemoteNeko, link, type NekoCmd } from "./remoteNeko";
import { petDo, petGauge, petView, resetPetGauge } from "../lib/petGauge";

const tauri = vi.hoisted(() => ({
  handlers: new Map<string, (e: { payload: unknown }) => void>(),
  sent: [] as [string, string, unknown][],
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (ev: string, fn: (e: { payload: unknown }) => void) => { tauri.handlers.set(ev, fn); return () => {}; },
  emitTo: async (to: string, ev: string, payload?: unknown) => { tauri.sent.push([to, ev, payload]); },
}));

describe("remoteNeko(대리 컨트롤러)", () => {
  it("부른 것을 그대로 화면 창에 넘기고, 값이 필요한 것만 여기서 답한다", () => {
    const sent: NekoCmd[] = [];
    const neko = createRemoteNeko((c) => sent.push(c));
    neko.setMood("sleepy");
    neko.tail("up", 2);
    neko.setFeeling("lonely"); // 기분(neko/feeling)도 화면 창 엔진이 따라 그린다
    expect(sent).toEqual([{ m: "setMood", args: ["sleepy"] }, { m: "tail", args: ["up", 2] }, { m: "setFeeling", args: ["lonely"] }]);
    // 스케줄러는 act() 직후 activity 를 동기로 읽는다
    neko.act("typing");
    expect(neko.activity).toBe("typing");
    expect(neko.react("pet")).toBe(true);
    expect(neko.drop()).toEqual([]);
    expect(neko.hit(1, 2)).toBe(false);
    // 화면 창 엔진이 활동을 끝내면(한 번짜리 끝·잡힘) 바로잡는다 — 그래야 스케줄러가 다시 시킬 수 있다
    dispatchEvt({ ev: "activity", payload: null });
    expect(neko.activity).toBeNull();
    // await 해도 thenable 로 오인되지 않는다
    expect((neko as unknown as { then?: unknown }).then).toBeUndefined();
  });

  it("화면 창 엔진의 devFly 답(devFlyResult)이 대리의 on(...) 구독자에게 온다 — 마당은 반환값이 다른 창이라 안 닿는다", () => {
    const neko = createRemoteNeko(() => {});
    const got: unknown[] = [];
    const off = neko.on("devFlyResult", (r) => got.push(r));
    dispatchEvt({ ev: "devFlyResult", payload: { ride: "swing", why: "up", block: "걸 창 없음" } });
    expect(got).toEqual([{ ride: "swing", why: "up", block: "걸 창 없음" }]);
    off();
  });

  it("바탕 밝기(setBackdrop)는 안 넘긴다 — 마당은 화면 창이 화면 밝기를 읽는다(방 벽 값이 덮으면 안 된다)", () => {
    const sent: NekoCmd[] = [];
    const neko = createRemoteNeko((c) => sent.push(c));
    neko.setBackdrop(0.9);
    neko.setAura(0.5);
    expect(sent).toEqual([{ m: "setAura", args: [0.5] }]);
  });

  it("값 읽기는 값으로 답한다(명령 함수가 아니다) — 마당엔 가구가 없다(사용자: 마당에선 혼자 물건 툭툭 치기를 전혀 안 한다)", () => {
    const sent: NekoCmd[] = [];
    const neko = createRemoteNeko((c) => sent.push(c));
    // 감독의 혼자 놀기 고르기가 이렇게 읽는다: 함수가 오면 furn.find 에서 멈춰 혼자 놀기가 통째로 안 돌았다
    const furn = (neko as { furniture?: { kind: string }[] }).furniture ?? [];
    expect(Array.isArray(furn)).toBe(true);
    expect(furn.find((f) => f.kind === "lamp")).toBeUndefined();
    for (const k of ["head", "mouth", "perch", "held", "away", "region", "cat", "W", "S", "frames", "headphones"]) expect((neko as unknown as Record<string, unknown>)[k]).toBeUndefined();
    expect(sent).toEqual([]); // 읽기만으로 화면 창에 아무것도 안 간다
    neko.chaseDecor("g", 120); // 메서드는 그대로 넘긴다
    expect(sent).toEqual([{ m: "chaseDecor", args: ["g", 120] }]);
  });

  it("화면 창 이벤트를 구독자에게 넘기고, 만지면 '앱을 쓰는 중'으로 친다", () => {
    const neko = createRemoteNeko(() => {});
    const got: unknown[] = [];
    const off = neko.on("activity", (a) => got.push(a));
    useNekoApp.setState({ lastActiveAt: 0 });
    dispatchEvt({ ev: "activity", payload: "box" });
    expect(got).toEqual(["box"]);
    expect(useNekoApp.getState().lastActiveAt).toBe(0); // 활동 바뀜은 만진 게 아니다
    dispatchEvt({ ev: "pet" });
    expect(useNekoApp.getState().lastActiveAt).toBeGreaterThan(0);
    off();
    dispatchEvt({ ev: "activity", payload: null });
    expect(got).toEqual(["box"]);
  });

  it("낚싯대를 문 사건(wandBite) 하나에 놀이 +5 가 한 번 — 흔드는 동안의 play(wand)는 게이지를 안 올린다", () => {
    resetPetGauge({ supported: true, pet: { play: 40, at: Date.now(), feeds: 0, day: "" }, queue: [] });
    const neko = createRemoteNeko(() => {});
    const off = neko.on("wandBite", () => void petDo("reward", 5)); // 감독(useNekoDirector)이 App 의 reward(5) 를 이렇게 건다
    dispatchEvt({ ev: "play", payload: { kind: "wand" } });
    expect(petGauge().queue).toEqual([]);
    dispatchEvt({ ev: "wandBite" });
    expect(petGauge().queue.map(({ kind, n }) => ({ kind, n }))).toEqual([{ kind: "reward", n: 5 }]);
    expect(Math.round(petView(Date.now())!.play)).toBe(45);
    off();
    resetPetGauge();
  });

  it("곁들임: mix 는 보내면서 바꿔 두고, 화면 창의 side 이벤트로 바로잡는다", () => {
    const sent: NekoCmd[] = [];
    const r = createRemoteNeko((c) => sent.push(c));
    expect(r.side).toBeNull();
    expect(r.mix("music")).toBe(true);
    expect(r.side).toBe("music");
    expect(sent[sent.length - 1]).toEqual({ m: "mix", args: ["music"] });
    dispatchEvt({ ev: "side", payload: null }); // 화면 창이 거절함(누워 자는 중)
    expect(r.side).toBeNull();
  });

  it("다른 자리에 갔다 화면으로 돌아오면 준비 신호를 다시 받아 대리를 세우고 외형을 넘긴다", () => {
    const ready = () => tauri.handlers.get("neko-screen-ready")?.({ payload: undefined });
    const sentNow = () => tauri.sent.splice(0).map(([, ev, p]) => (ev === "neko-cmd" ? (p as NekoCmd).m : ev));
    useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "screen" } }));
    link();
    expect(sentNow()).toEqual(["neko-screen-ping"]);
    ready();
    expect(getRemoteNeko()).not.toBeNull();
    expect(sentNow()).toEqual(["setAppearance", "neko-screen-scale", "neko-screen-fps", "setDecor", "setWear", "setAway", "comeBack"]); // 산책 중이면 팻말

    useNekoStore.getState().setPlacement("sidebar");
    expect(getRemoteNeko()).toBeNull();
    useNekoStore.getState().setPlacement("screen");
    expect(sentNow()).toEqual(["neko-screen-ping"]); // 숨겨 둔 화면 창에 다시 달라고 한다
    ready();
    expect(getRemoteNeko()).not.toBeNull();
    expect(sentNow()).toEqual(["setAppearance", "neko-screen-scale", "neko-screen-fps", "setDecor", "setWear", "setAway", "comeBack"]);

    useNekoStore.getState().setAppearance({ soft: 0.3 });
    expect(tauri.sent[tauri.sent.length - 1]?.[2]).toMatchObject({ m: "setAppearance", args: [expect.objectContaining({ soft: 0.3 })] });
  });

  it("입은 것: 방·거실 엔진을 한 번도 안 만들었어도(앱을 마당 자리로 켬 — 사용자: 맥 네코는 스카프가 아예 안 보인다) 마당 엔진이 서면 받고, 입히고 벗길 때도 받는다", () => {
    const worn = () => tauri.sent.splice(0).filter(([, ev, p]) => ev === "neko-cmd" && (p as NekoCmd).m === "setWear").map(([, , p]) => (p as NekoCmd).args[0]);
    const shape = validateShape({ v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 6, c: "red" }] })!;
    const scarf = { id: "scarf", at: "", title: "스카프", body: "", shape, wear: { slot: "neck", wornAt: 1 } };
    useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "screen" } }));
    useNekoGifts.setState({ gifts: [scarf], loaded: true });
    link();
    tauri.sent.length = 0;
    tauri.handlers.get("neko-screen-ready")?.({ payload: undefined });
    expect(worn()).toEqual([{ head: null, neck: shape, top: null, bottom: null, tail: null }]);
    // 입은 것이 그대로면(다른 선물만 바뀜) 다시 안 보낸다
    useNekoGifts.setState({ gifts: [scarf, { id: "x", at: "", title: "x", body: "", shape }] });
    expect(worn()).toEqual([]);
    useNekoGifts.setState({ gifts: [{ ...scarf, wear: { slot: "neck" } }] });
    expect(worn()).toEqual([{ head: null, neck: null, top: null, bottom: null, tail: null }]);
    // 화면 창이 새로 떴다(새 엔진은 아무것도 안 입었다): 같은 값이어도 다시
    tauri.handlers.get("neko-screen-ready")?.({ payload: undefined });
    expect(worn()).toHaveLength(1);
    useNekoGifts.setState({ gifts: [] });
  });

  it("선물 창: 모니터마다 제 선물, 고양이 모니터는 엔진이 갖고 노느라 잡은 것만 뺀다. 고양이가 건너가면 잡은 목록을 비운다", () => {
    const at = (u: number, screen: string): GiftPlacement => ({ surface: "floor", u, at: "screen", screen });
    const gift = (id: string, placed: GiftPlacement) => ({ id, at: "", title: id, body: "", shape: validateShape(null), placed });
    useNekoGifts.setState({ gifts: [gift("a", at(0.1, "A")), gift("b", at(0.2, "A")), gift("c", at(0.3, "B"))] });
    const scr = (cat: string) => ({ main: "A", cat, screens: ["A", "B"].map((id, i) => ({ id, rect: [i * 800, 0, 800, 600], layout: { w: 800, h: 600, ground: 560 }, decor: `neko-decor-${id}` })) });
    const items = () => Object.fromEntries(tauri.sent.splice(0).filter(([, ev]) => ev === "neko-decor-items")
      .map(([to, , p]) => [to, (p as { items: { id: string }[] }).items.map((d) => d.id)]));
    tauri.sent.splice(0);
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    expect(items()).toEqual({ "neko-decor-A": ["a", "b"], "neko-decor-B": ["c"] });
    dispatchEvt({ ev: "decorHeld", payload: ["b"] });
    expect(items()).toEqual({ "neko-decor-A": ["a"] }); // 잡은 것만 바뀌면 고양이 모니터 창에만
    tauri.handlers.get("neko-screens")?.({ payload: scr("B") });
    expect(items()).toEqual({ "neko-decor-A": ["a", "b"], "neko-decor-B": ["c"] });
    // 선물 창에서 끌어 옮김은 그 모니터 자리로 적는다
    tauri.handlers.get("neko-decor-move")?.({ payload: { id: "a", screen: "B", surface: "floor", u: 0.5 } });
    expect(useNekoGifts.getState().gifts.find((g) => g.id === "a")?.placed).toMatchObject({ at: "screen", screen: "B", u: 0.5 });
    expect(items()).toEqual({ "neko-decor-A": ["b"], "neko-decor-B": ["a", "c"] });
    // 감독이 혼자 놀 거리를 고를 때 읽는 값: 함수가 아니라 엔진에 넘긴 선물 수, 화면 창이 알린 창 탐험 가능
    const r = createRemoteNeko(() => {});
    expect(r.decorCount).toBe(2);
    expect(r.towerOk).toBe(false);
    tauri.handlers.get("neko-screen-tower")?.({ payload: true });
    expect(r.towerOk).toBe(true);
  });

  it("액자 창: 벽에 건 것(액자)은 모니터마다 액자 창(앱 창 아래 층)으로, 나머지는 선물 창으로(사용자: 액자는 다른 창 뒤로)", () => {
    const gift = (id: string, placed: GiftPlacement, frame = false) => ({ id, at: "", title: id, body: "", shape: validateShape(null), placed, ...(frame ? { frame: true as const } : {}) });
    useNekoGifts.setState({ gifts: [gift("ball", { surface: "floor", u: 0.1, at: "screen", screen: "A" }), gift("pic", { surface: "wall", u: 0.4, v: 0.13, at: "screen", screen: "A" }, true)] });
    const scr = { main: "A", cat: "A", screens: [{ id: "A", rect: [0, 0, 800, 600], layout: { w: 800, h: 600, ground: 560 }, decor: "neko-decor-A", wall: "neko-wall-A" }] };
    tauri.sent.splice(0);
    tauri.handlers.get("neko-screens")?.({ payload: scr });
    const got = Object.fromEntries(tauri.sent.filter(([, ev]) => ev === "neko-decor-items").map(([to, , p]) => [to, (p as { items: { id: string }[] }).items.map((d) => d.id)]));
    expect(got).toEqual({ "neko-decor-A": ["ball"], "neko-wall-A": ["pic"] });
  });

  it("선물함에서 마당에 새로 놓으면(모니터 모름) 고양이가 있는 모니터로 적는다. 이미 마당에 있던 건 그대로", () => {
    const gift = (id: string, placed?: GiftPlacement) => ({ id, at: "", title: id, body: "", shape: validateShape(null), ...(placed ? { placed } : {}) });
    const scr = { main: "A", cat: "B", screens: ["A", "B"].map((id, i) => ({ id, rect: [i * 800, 0, 800, 600], layout: { w: 800, h: 600, ground: 560 }, decor: `neko-decor-${id}` })) };
    tauri.handlers.get("neko-screens")?.({ payload: scr });
    // 막 불러온 것(예전에 놓아 모니터가 없음)은 건드리지 않는다
    useNekoGifts.setState({ gifts: [gift("old", { surface: "floor", u: 0.2, at: "screen" }), gift("new")] });
    expect(useNekoGifts.getState().gifts[0].placed?.screen).toBeUndefined();
    tauri.sent.splice(0);
    useNekoGifts.getState().place("new", "auto", "screen"); // 선물함 창이 부르는 꼴(모니터 없음)
    useNekoGifts.getState().place("old", { surface: "floor", u: 0.6 }); // 마당 안에서 옮김
    const by = (id: string) => useNekoGifts.getState().gifts.find((g) => g.id === id)?.placed;
    expect(by("new")).toMatchObject({ at: "screen", screen: "B" });
    expect(by("old")).toMatchObject({ at: "screen", u: 0.6 });
    expect(by("old")?.screen).toBeUndefined();
    const last = tauri.sent.filter(([to, ev]) => to === "neko-decor-B" && ev === "neko-decor-items").pop();
    expect((last?.[2] as { items: { id: string }[] }).items.map((d) => d.id)).toContain("new");
  });
});
