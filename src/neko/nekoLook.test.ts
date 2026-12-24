import { beforeEach, describe, expect, it, vi } from "vitest";

/** 주변 살피기(neko.look, 0.1.33): 방·거실은 가구(조명 켜짐)·선물 수·창밖, 마당은 창 수·대략 위치·크기. 한 줄이 실패해도 나머지 */
const h = vi.hoisted(() => {
  const kv = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) } as Storage;
  return { weather: null as unknown, perches: null as unknown, perchFail: false, reply: null as unknown, asked: 0, phone: false, settings: new Map<string, string>() };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a?: { key: string; value: string }) => {
    // 맞추는 설정(꾸미기 자료·맥이 본 마당)은 가짜 DB 로
    if (cmd === "settings_get") return h.settings.get(a!.key) ?? null;
    if (cmd === "settings_set") return void h.settings.set(a!.key, a!.value);
    if (cmd !== "neko_screen_perches") return null;
    if (h.perchFail) throw new Error("없는 명령");
    return h.perches;
  },
}));
vi.mock("../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return h.phone; } }));
vi.mock("@tauri-apps/api/event", () => {
  const subs = new Map<string, ((e: { payload: unknown }) => void)[]>();
  return {
    listen: async (ev: string, fn: (e: { payload: unknown }) => void) => { subs.set(ev, [...(subs.get(ev) ?? []), fn]); return () => subs.set(ev, (subs.get(ev) ?? []).filter((f) => f !== fn)); },
    emitTo: async (_to: string, ev: string) => {
      if (ev !== "neko-look-ask") return;
      h.asked++;
      if (h.reply) setTimeout(() => (subs.get("neko-look") ?? []).forEach((f) => f({ payload: h.reply })), 0);
    },
    emit: async () => {},
  };
});
vi.mock("./weather/weatherNow", () => ({ weatherOnce: async () => h.weather, weatherNowSnapshot: () => h.weather }));

import { ago, lookAroundText, windowBoxes, windowLine1, YARD_KEY } from "./nekoLook";
import { FURNITURE_KEY } from "./furniture/furniture";
import { useNekoStore } from "./nekoStore";
import { setGone } from "./presence";
import { useNekoFurniture } from "./furniture/furniture";
import { useNekoGifts } from "./gifts";

const at = (p: "sidebar" | "dock" | "screen") => useNekoStore.setState({ stage: { ...useNekoStore.getState().stage, placement: p } });
beforeEach(() => {
  setGone(false);
  Object.assign(h, { weather: null, perches: null, perchFail: false, reply: null, asked: 0, phone: false });
  h.settings.clear();
  useNekoFurniture.setState({ loaded: true });
  useNekoGifts.setState({ loaded: true, gifts: [
    { id: "g1", title: "솔방울", body: "", at: "", shape: { v: 1, parts: [] }, placed: { at: "dock", surface: "floor", u: 0.3 } },
    { id: "g2", title: "액자", body: "", at: "", shape: { v: 1, parts: [] }, placed: { at: "screen", surface: "floor", u: 0.6 } },
  ] as never });
});

describe("방·거실", () => {
  it("놓인 가구(조명은 켜짐·꺼짐, 이름이 앞·id 는 줄 끝)·선물 수·창밖. 날씨를 모르면 커튼이 닫혀 있다는 사실", async () => {
    at("dock");
    useNekoFurniture.setState({ items: [
      { id: "base:lamp", kind: "lamp", place: { at: "dock", slot: 0 }, lamp: true },
      { id: "base:sofa", kind: "sofa", place: { at: "dock", slot: 1 } },
      { id: "walk:a", kind: "free", title: "낡은 사다리", place: { at: "dock", slot: 2 } },
      { id: "base:wheel", kind: "wheel", place: { at: "sidebar", slot: 0 } },
    ] as never });
    const t = await lookAroundText();
    expect(t).toContain("있는 곳: 거실");
    expect(t).toContain("- 조명 — 켜짐 | id=base:lamp");
    expect(t).toContain("- 소파 | id=base:sofa");
    expect(t).toContain("- '낡은 사다리'(물어온 가구) | id=walk:a");
    expect(t).not.toContain("캣휠"); // 다른 장소 가구
    expect(t).toContain("놓인 선물: 1개");
    expect(t).toContain("창밖: 커튼이 닫혀 있다");
    h.weather = { label: "맑음", temp: 4.4, is_day: false, sunrise: null, sunset: null };
    expect(await lookAroundText()).toContain("창밖: 밤, 맑음 4°");
  });
});

describe("마당", () => {
  const P = { tops: [{ win: 1, x0: 100, x1: 1100, y: 200 }, { win: 2, x0: 1500, x1: 1700, y: 400 }], walls: [{ win: 1, x: 100, y0: 200, y1: 800 }, { win: 3, x: 50, y0: 900, y1: 950 }] };
  it("보이는 창 수와 네코 기준 대략 위치·크기(창 이름·내용 없음), 올라앉은 창 표시", async () => {
    at("screen");
    h.perches = P;
    h.reply = { cat: [1200, 1000], w: 2000, h: 1100, perch: 2 };
    const t = await lookAroundText();
    expect(t).toContain("있는 곳: 마당");
    expect(t).toContain("보이는 창: 3개");
    expect(t).toContain("- 큰 창: 네코 왼쪽 위");
    expect(t).toContain("- 작은 창: 네코 오른쪽 위(지금 올라앉은 창)");
    expect(t).toContain("놓인 선물: 1개");
    expect(t).not.toMatch(/가구|창밖/);
  });
  it("한 줄이 실패해도(명령 없음) 나머지를 돌려주고, 고양이 자리를 모르면 화면 기준으로", async () => {
    at("screen");
    h.perchFail = true;
    const t = await lookAroundText();
    expect(t).toBe("있는 곳: 마당\n보이는 창: 알 수 없음\n놓인 선물: 1개");
    const [b] = windowBoxes(P);
    expect(windowLine1(b, { w: 2000, h: 1100 }, null, null)).toBe("- 큰 창: 화면 왼쪽 위");
    expect(windowBoxes({ tops: [{ win: 1, x0: NaN, x1: 1, y: 1 }], walls: [] } as never)).toEqual([]);
  });
});

describe("있는 곳이 아니어도(place)", () => {
  it("다른 장소를 보면 '본 곳'과 지금 있는 곳을 같이, 그 장소의 가구·선물만", async () => {
    at("sidebar");
    useNekoFurniture.setState({ items: [
      { id: "base:lamp", kind: "lamp", place: { at: "dock", slot: 0 }, lamp: false },
      { id: "base:wheel", kind: "wheel", place: { at: "sidebar", slot: 0 } },
    ] as never });
    const t = await lookAroundText("living");
    expect(t).toContain("본 곳: 거실(지금 있는 곳: 방)");
    expect(t).toContain("- 조명 — 꺼짐 | id=base:lamp");
    expect(t).not.toContain("캣휠");
    expect(t).toContain("놓인 선물: 1개");
    // 모르는 값·물려받은 이름은 지금 있는 곳
    expect(await lookAroundText("toString")).toContain("있는 곳: 방");
    expect(await lookAroundText("room")).toContain("있는 곳: 방");
  });

  it("산책 나가 있으면 자리 설정이 지금 있는 곳이 아니다 — 있는 곳이 아니라 본 곳, 지금 있는 곳은 산책(어느 기기가 걸어도)", async () => {
    for (const p of ["sidebar", "dock", "screen"] as const) {
      at(p);
      setGone(true);
      for (const arg of [undefined, "room", "living", "yard"]) {
        const first = (await lookAroundText(arg)).split("\n")[0];
        expect(first, `${p}/${arg}`).toMatch(/^본 곳: (방|거실|마당)\(지금 있는 곳: 산책 나가 있어서 방·거실·마당 어디에도 없음\)$/);
      }
      setGone(false);
      expect((await lookAroundText()).split("\n")[0]).toBe(`있는 곳: ${{ sidebar: "방", dock: "거실", screen: "마당" }[p]}`); // 산책이 아니면 그대로
    }
  });

  it("방을 한 번도 안 연 기기(폰): 꾸미기 자료를 먼저 읽어 가구·조명이 보인다. 받은 날씨가 없으면 한 번 받아 창밖", async () => {
    h.phone = true;
    at("sidebar");
    useNekoFurniture.setState({ items: [], loaded: false });
    h.settings.set(FURNITURE_KEY, JSON.stringify({ items: [{ id: "base:lamp", kind: "lamp", place: { at: "sidebar", slot: 0 }, lamp: true }] }));
    h.weather = { label: "흐림", temp: 10, is_day: true, sunrise: null, sunset: null };
    const t = await lookAroundText();
    expect(t).toContain("- 조명 — 켜짐 | id=base:lamp");
    expect(t).toContain("창밖: 낮, 흐림 10°");
  });
});

describe("마당 — 맥이 본 것을 폰이", () => {
  const P = { tops: [{ win: 1, x0: 100, x1: 1100, y: 200 }], walls: [] };
  it("맥이 마당을 보면 그 글과 본 때를 맞추는 설정에 적고, 폰은 그것과 본 때를 답한다", async () => {
    at("screen");
    h.perches = P;
    h.reply = { cat: [1200, 1000], w: 2000, h: 1100, perch: null };
    const mac = await lookAroundText();
    const seen = JSON.parse(h.settings.get(YARD_KEY)!);
    expect(mac).toContain(seen.text);
    expect(seen.text).toContain("보이는 창: 1개");
    h.phone = true;
    at("sidebar");
    h.perches = null; // 폰에는 화면 창이 없다
    h.settings.set(YARD_KEY, JSON.stringify({ ...seen, at: Date.now() - 3 * 3_600_000 }));
    const phone = await lookAroundText("yard");
    expect(phone).toContain("본 곳: 마당(지금 있는 곳: 방)");
    expect(phone).toContain("보이는 창: 1개");
    expect(phone).toContain("맥이 본 때: 3시간 전");
    expect(phone).toContain("놓인 선물: 1개"); // 마당 선물은 맞추는 자료라 폰도 안다
  });

  it("맥이 본 적이 없으면 폰은 모른다고 한다. 맥이 창을 못 읽었으면 적지 않는다", async () => {
    h.phone = true;
    at("dock");
    expect(await lookAroundText("yard")).toContain("보이는 창: 알 수 없음(마당은 맥 화면이라");
    h.phone = false;
    h.perchFail = true;
    await lookAroundText("yard");
    expect(h.settings.has(YARD_KEY)).toBe(false);
  });

  it("본 때 글", () => {
    const now = 10 * 86_400_000;
    expect([0, 5, 90, 60 * 30, 60 * 72].map((m) => ago(now - m * 60_000, now))).toEqual(["방금", "5분 전", "2시간 전", "30시간 전", "3일 전"]);
  });
});
