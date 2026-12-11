// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 입은 것이 바뀌면 엔진(방·거실)과 마당 엔진(원격 대리)에 통째로 넘긴다(docs/neko-wear.md §5) */
const h = vi.hoisted(() => ({ remote: null as { setWear: ReturnType<typeof vi.fn> } | null, onRemote: [] as (() => void)[] }));
vi.mock("./remoteNeko", () => ({ getRemoteNeko: () => h.remote, onRemoteNeko: (fn: () => void) => { h.onRemote.push(fn); return () => {}; } }));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async () => null, set: async () => {} },
  giftsApi: { add: async () => {}, patch: async () => true, remove: async () => {} },
}));

import type { NekoController } from "./engine/neko-engine";
import { useNekoGifts, type NekoGift } from "./gifts";
import { putOn, takeOff } from "./wear";
import { startWearHost, wearOf } from "./wearHost";

const shape = (c: string) => ({ v: 1 as const, parts: [{ t: "circle" as const, x: 0, y: -8, r: 6, c: c as never }] });
const item = (id: string, slot: string, c = "red"): NekoGift => ({ id, at: "", title: id, body: "", shape: shape(c), wear: { slot } });

beforeEach(() => { h.remote = null; h.onRemote = []; useNekoGifts.setState({ gifts: [], loaded: true }); });

describe("엔진 잇기", () => {
  it("모든 자리를 적는다 — 입은 자리는 그 도형, 나머지는 null", () => {
    expect(wearOf([{ ...item("a", "neck"), wear: { slot: "neck", wornAt: 1 } }, item("b", "head")])).toEqual({ head: null, neck: shape("red"), top: null, bottom: null, tail: null });
  });

  it("윗옷·아랫옷은 { shape, cut } — 두 자리를 차지하는 옷은 윗옷 키 하나로, 아랫옷은 null. 본이 없으면 cut 없이", () => {
    const dress: NekoGift = { ...item("d", "top", "pink"), wear: { slot: "top", cut: "dress", wornAt: 5 } };
    expect(wearOf([dress])).toEqual({ head: null, neck: null, top: { shape: shape("pink"), cut: "dress" }, bottom: null, tail: null });
    const jacket: NekoGift = { ...item("j", "top"), wear: { slot: "top", cut: "jacket", wornAt: 1 } };
    const pants: NekoGift = { ...item("p", "bottom", "blue"), wear: { slot: "bottom", wornAt: 2 } };
    expect(wearOf([jacket, pants])).toEqual({ head: null, neck: null, top: { shape: shape("red"), cut: "jacket" }, bottom: { shape: shape("blue") }, tail: null });
  });

  it("입히고 벗기면 방·거실 엔진과 마당 엔진에 보내고, 같은 값이면 다시 안 보낸다. 마당 엔진이 새로 서면 그때도", async () => {
    const ctrl = { setWear: vi.fn() };
    h.remote = { setWear: vi.fn() };
    useNekoGifts.setState({ gifts: [item("h", "head", "blue"), item("n", "neck")], loaded: true });
    startWearHost(ctrl as unknown as NekoController);
    await vi.waitFor(() => expect(ctrl.setWear).toHaveBeenCalledTimes(1)); // 불러온 뒤 한 번
    expect(ctrl.setWear).toHaveBeenLastCalledWith({ head: null, neck: null, top: null, bottom: null, tail: null });
    putOn("h");
    expect(ctrl.setWear).toHaveBeenLastCalledWith({ head: shape("blue"), neck: null, top: null, bottom: null, tail: null });
    expect(h.remote.setWear).toHaveBeenLastCalledWith({ head: shape("blue"), neck: null, top: null, bottom: null, tail: null });
    const n = ctrl.setWear.mock.calls.length;
    useNekoGifts.setState({ gifts: [...useNekoGifts.getState().gifts] }); // 입은 것은 그대로
    expect(ctrl.setWear).toHaveBeenCalledTimes(n);
    takeOff("head");
    expect(ctrl.setWear).toHaveBeenLastCalledWith({ head: null, neck: null, top: null, bottom: null, tail: null });
    // 마당 엔진이 새로 준비됨
    putOn("n");
    const fresh = { setWear: vi.fn() };
    h.remote = fresh;
    h.onRemote.forEach((f) => f());
    expect(fresh.setWear).toHaveBeenCalledWith({ head: null, neck: shape("red"), top: null, bottom: null, tail: null });
  });

  it("옛 엔진(setWear 없음)이면 건너뛴다", async () => {
    startWearHost({} as NekoController);
    putOn("없음");
    await new Promise((r) => setTimeout(r, 0));
  });
});
