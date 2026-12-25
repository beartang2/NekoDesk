import { beforeEach, describe, expect, it, vi } from "vitest";

/** 오늘이 무슨 날인가(neko/specialDays): 한국 공휴일·대체공휴일·음력·흔히 챙기는 날·생일 */
const h = vi.hoisted(() => {
  const kv = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) } as Storage;
  return { set: new Map<string, string>() };
});
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.set.get(k) ?? null, set: async (k: string, v: string) => void h.set.set(k, v) },
}));

import { __resetSpecialDays, bornLine, dayOf, lunarOf, parseBirthday, saveBirthday, specialDays, todayLine } from "./specialDays";
import { useNekoNeeds } from "./director/needsStore";
import { setTimeZone } from "../lib/time";

beforeEach(() => { h.set.clear(); __resetSpecialDays(); setTimeZone("Asia/Seoul"); });

describe("음력(한국 dangi 달력)", () => {
  it("설날·추석·부처님오신날이 한국 날짜로 — 2027 설날은 중국 춘절(2/6)과 다른 2/7", () => {
    const seol = { 2025: "2025-01-29", 2026: "2026-02-17", 2027: "2027-02-07", 2029: "2029-02-13", 2030: "2030-02-03" };
    for (const d of Object.values(seol)) expect(lunarOf(d), d).toEqual({ m: 1, d: 1 });
    for (const d of ["2025-10-06", "2026-09-25", "2027-09-15", "2028-10-03"]) expect(lunarOf(d), d).toEqual({ m: 8, d: 15 });
    for (const d of ["2025-05-05", "2026-05-24", "2027-05-13"]) expect(lunarOf(d), d).toEqual({ m: 4, d: 8 });
    expect(lunarOf("2020-05-30")).toBeNull(); // 윤4월 8일 — 부처님오신날이 아니다
    expect(specialDays("2020-04-30")).toContain("부처님오신날(공휴일)");
    expect(specialDays("2020-05-30")).not.toContain("부처님오신날(공휴일)");
  });

  it("설날·추석은 앞뒤 하루까지 연휴, 정월대보름도", () => {
    expect(specialDays("2026-02-16")).toEqual(["섣달그믐(설날 연휴)(공휴일)"]);
    expect(specialDays("2026-02-17")).toEqual(["설날(공휴일)"]);
    expect(specialDays("2026-02-18")).toEqual(["설날 연휴(공휴일)"]);
    expect(specialDays("2026-09-24")).toEqual(["추석 연휴(공휴일)"]);
    expect(specialDays("2026-09-26")).toEqual(["추석 연휴(공휴일)"]);
    expect(specialDays("2026-03-03")).toEqual(["정월대보름"]);
  });
});

describe("대체공휴일", () => {
  const subs = (y: number) => {
    const out: string[] = [];
    for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      const s = specialDays(d).find((x) => x.endsWith("대체공휴일"));
      if (s) out.push(`${d.slice(5)} ${s}`);
    }
    return out;
  };
  it("2025: 삼일절(토)·어린이날과 부처님오신날 겹침(한 번만)·추석 연휴의 일요일", () => {
    expect(subs(2025)).toEqual(["03-03 삼일절 대체공휴일", "05-06 어린이날 대체공휴일", "10-08 추석 대체공휴일"]);
  });
  it("2026: 삼일절·부처님오신날(일), 광복절·개천절(토). 추석 연휴의 토요일은 대신하지 않는다", () => {
    expect(subs(2026)).toEqual(["03-02 삼일절 대체공휴일", "05-25 부처님오신날 대체공휴일", "08-17 광복절 대체공휴일", "10-05 개천절 대체공휴일"]);
  });
  it("2027: 설날 연휴의 일요일, 광복절·개천절(일)·한글날·크리스마스(토)", () => {
    expect(subs(2027)).toEqual(["02-09 설날 대체공휴일", "08-16 광복절 대체공휴일", "10-04 개천절 대체공휴일", "10-11 한글날 대체공휴일", "12-27 크리스마스 대체공휴일"]);
  });
  it("2028: 추석 연휴와 개천절이 겹치면 한 번만", () => {
    expect(subs(2028)).toEqual(["10-05 추석 대체공휴일"]);
  });
});

describe("양력 날·생일", () => {
  it("공휴일엔 (공휴일), 흔히 챙기는 날은 이름만", () => {
    expect(specialDays("2026-12-25")).toEqual(["크리스마스(공휴일)"]);
    expect(specialDays("2026-12-24")).toEqual(["크리스마스 이브"]);
    expect(specialDays("2026-11-11")).toEqual(["빼빼로데이"]);
    expect(specialDays("2026-10-31")).toEqual(["할로윈"]);
    expect(specialDays("2026-12-02")).toEqual([]);
  });

  it("네코 생일은 처음 켠 그해는 빼고 해가 바뀐 뒤부터, 2월 29일생은 평년엔 28일. 사용자 생일은 월·일", () => {
    expect(specialDays("2026-12-01", { nekoBorn: "2026-12-01" })).toEqual([]);
    expect(specialDays("2027-12-01", { nekoBorn: "2026-12-01" })).toEqual(["네 생일"]);
    expect(specialDays("2025-02-28", { nekoBorn: "2024-02-29" })).toEqual(["네 생일"]);
    expect(specialDays("2026-12-25", { userBirthday: "12-25" })).toEqual(["크리스마스(공휴일)", "사용자 생일"]);
  });

  it("생일 값은 있는 날짜의 MM-DD 만", () => {
    expect(parseBirthday("03-05")).toBe("03-05");
    expect(parseBirthday("02-29")).toBe("02-29");
    for (const bad of ["02-30", "13-01", "3-5", "", null, 305]) expect(parseBirthday(bad)).toBeNull();
  });
});

describe("재료 한 줄", () => {
  it("제 생일과 Day 수: 태어난 날이 Day 1, 앱 시간대의 자정에 넘어간다. 아직 모르면 빈 줄", () => {
    expect(dayOf("2026-03-30", new Date("2026-03-30T03:00:00Z"))).toBe(1);
    expect(dayOf("2026-03-30", new Date("2026-12-24T14:59:00Z"))).toBe(270); // 서울 24일 23:59
    expect(dayOf("2026-03-30", new Date("2026-12-24T15:00:00Z"))).toBe(271); // 서울 25일 00:00
    expect(dayOf("2027-01-01", new Date("2026-12-24T15:00:00Z"))).toBe(1); expect(dayOf("엉뚱", new Date())).toBe(1);
    useNekoNeeds.setState({ born: "2026-03-30" }); expect(bornLine(new Date("2026-12-24T15:00:00Z"))).toBe("네가 태어난 날: 2026-03-30(월), 오늘은 Day 271");
    useNekoNeeds.setState({ born: null }); expect(bornLine()).toBe("");
  });
  it("앱 시간대의 오늘로, 네코 생일(born)·사용자 생일(맞추는 키)을 함께. 아무 날도 아니면 빈 줄", async () => {
    useNekoNeeds.setState({ born: "2025-12-25" });
    expect(todayLine(new Date("2026-12-24T16:00:00Z"))).toBe("오늘: 크리스마스(공휴일) · 네 생일"); // 서울은 25일 01시
    expect(todayLine(new Date("2026-12-02T03:00:00Z"))).toBe("");
    await saveBirthday("12-02");
    expect(h.set.get("user_birthday")).toBe("12-02");
    expect(todayLine(new Date("2026-12-02T03:00:00Z"))).toBe("오늘: 사용자 생일");
    await saveBirthday("엉뚱한 값"); // 못 찾았으면 있던 값을 안 지운다
    expect(h.set.get("user_birthday")).toBe("12-02");
  });
});
