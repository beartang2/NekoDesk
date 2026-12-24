// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("../../api/tauri", () => ({
  settingsApi: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => void store.set(k, v) },
  giftsApi: { add: async () => {}, patch: async () => true, remove: async () => {} },
}));

import { clashWith, madeTitles, rememberMade, sameKind } from "./made-titles";
import { useNekoGifts } from "../../neko/gifts";

beforeEach(() => {
  store.clear();
  useNekoGifts.setState({ gifts: [], loaded: true });
});

describe("같은 것인지(이름 꼴만 — 낱말 목록 없이)", () => {
  it("같은 이름, 꾸밈말만 다른 것, 붙여 쓴 같은 끝말은 같다", () => {
    expect(sameKind("도넛", "도넛")).toBe(true);
    expect(sameKind("초코 도넛", "딸기 도넛")).toBe(true);
    expect(sameKind("딸기도넛", "초코 도넛")).toBe(true);
    expect(sameKind("빨간 낙엽", "낙엽")).toBe(true);
    expect(sameKind("붕어빵", "잉어빵")).toBe(true);
    expect(sameKind("Donut", "donut!")).toBe(true);
  });

  it("다른 것은 다르다 — 낱말이 다른 같은 갈래(낙엽·단풍잎)는 못 잡는다(한계)", () => {
    expect(sameKind("도넛", "도토리")).toBe(false);
    expect(sameKind("도넛 모양 쿠키", "도넛")).toBe(false);
    expect(sameKind("사과", "모과")).toBe(false);
    expect(sameKind("낙엽", "단풍잎")).toBe(false);
    expect(sameKind("ball", "doll")).toBe(false);
    expect(sameKind("", "도넛")).toBe(false);
  });

  it("견줄 이름 = 선물함 전체 + 치운 것까지 남긴 기록(최근 100개, 같은 이름은 한 번)", async () => {
    useNekoGifts.setState({ gifts: [{ id: "a", at: "", title: "솔방울", body: "", shape: { v: 1, parts: [] } }], loaded: true });
    await rememberMade("붕어빵");
    await rememberMade("붕어빵");
    expect(await madeTitles()).toEqual(["솔방울", "붕어빵"]);
    expect(clashWith("팥 붕어빵", await madeTitles())).toBe("붕어빵");
    expect(clashWith("머그컵", await madeTitles())).toBeNull();
    for (let i = 0; i < 120; i++) await rememberMade(`물건${i}`);
    const kept = JSON.parse(store.get("neko_made_titles")!);
    expect(kept).toHaveLength(100);
    expect(kept.at(-1)).toBe("물건119");
  });
});
