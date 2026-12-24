// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ set: vi.fn(async () => {}), get: vi.fn(async (_key: string) => null as string | null) }));
vi.mock("../api/tauri", () => ({ settingsApi: db }));
import { DEFAULT_APPEARANCE, DOCK_H, SCREEN_SCALE, SIDEBAR_H, migrateVariant, normalizeAppearance, normalizeStage } from "./nekoStore";

describe("nekoStore 정리 함수", () => {
  it("알 수 없는 값은 기본값으로, 무늬는 중복 없이", () => {
    const a = normalizeAppearance({ coat: "rainbow", patterns: ["tabby", "tabby", "stars"], eye: "red", soft: 9 });
    expect(a.coat).toBe("cream");
    expect(a.patterns).toEqual(["tabby"]);
    expect(a.eye).toBe("yellow");
    expect(a.soft).toBe(1);
  });

  it("직접 고른 털 색은 #rrggbb 만 받는다", () => {
    expect(normalizeAppearance({ coat: "custom", color: "#A1B2C3" })).toMatchObject({ coat: "custom", color: "#a1b2c3" });
    expect(normalizeAppearance({ coat: "custom", color: "red" }).color).toBe("#c8a27a");
  });

  it("눈 색(사용자 2026-12-18): 기본 넷 + 직접 고른 색. eyeColor 는 #rrggbb 만, 처음·옛 외형(eyeColor 없음)·모르는 값은 노랑", () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ eye: "yellow", eyeColor: "#f2cd3a" });
    for (const k of ["yellow", "white", "green", "blue"]) expect(normalizeAppearance({ eye: k }).eye).toBe(k);
    expect(normalizeAppearance({ eye: "custom", eyeColor: "#A1B2C3" })).toMatchObject({ eye: "custom", eyeColor: "#a1b2c3" });
    expect(normalizeAppearance({ eye: "custom", eyeColor: "red" })).toMatchObject({ eye: "custom", eyeColor: "#f2cd3a" }); // 망가진 색은 기본(노랑)
    expect(normalizeAppearance({ coat: "cheese", eye: "green" })).toMatchObject({ eye: "green", eyeColor: "#f2cd3a" }); // 옛 외형: 마이그레이션 없이 읽힌다
    expect(normalizeAppearance({ eye: "rainbow" }).eye).toBe("yellow");
    expect(normalizeAppearance({ eye: "blue", eyeColor: "#336699" })).toMatchObject({ eye: "blue", eyeColor: "#336699" }); // 기본 넷일 때도 고른 색은 남는다(다시 직접 고르기를 누르면 이어서)
  });

  it("코 색(사용자 2026-12-24): 처음·옛 외형·모르는 값은 분홍, 직접 고른 색은 #rrggbb 만", () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ nose: "pink", noseColor: "#ec849e" });
    for (const k of ["fur", "pink", "dark"]) expect(normalizeAppearance({ nose: k }).nose).toBe(k);
    expect(normalizeAppearance({ coat: "cheese" }).nose).toBe("pink"); expect(normalizeAppearance({ nose: "rainbow" }).nose).toBe("pink");
    expect(normalizeAppearance({ nose: "custom", noseColor: "#A1B2C3" })).toMatchObject({ nose: "custom", noseColor: "#a1b2c3" });
    expect(normalizeAppearance({ nose: "custom", noseColor: "red" }).noseColor).toBe("#ec849e");
  });

  it("삼색 추가 색: 처음·옛 외형·모르는 값은 자동, 고른 털·직접 고른 색(#rrggbb 만)은 그대로", () => {
    expect(DEFAULT_APPEARANCE.alt).toBe("auto");
    expect(normalizeAppearance({ coat: "cheese", patterns: ["calico"] }).alt).toBe("auto");
    expect(normalizeAppearance({ alt: "rainbow" }).alt).toBe("auto");
    expect(normalizeAppearance({ alt: "gray" }).alt).toBe("gray");
    expect(normalizeAppearance({ alt: "custom", altColor: "#3366CC" })).toMatchObject({ alt: "custom", altColor: "#3366cc" });
    expect(normalizeAppearance({ alt: "custom", altColor: "blue" }).altColor).toBe("#c8a27a");
  });

  it("예전 스프라이트 색을 옮긴다", () => {
    expect(migrateVariant("orange")).toEqual({ coat: "cheese", patterns: [] });
    expect(migrateVariant("brown")).toEqual({ coat: "cheese", patterns: ["tabby"] });
    expect(migrateVariant("white")).toEqual({ coat: "white", patterns: [] });
    expect(migrateVariant("tuxedo")).toEqual({ coat: "black", patterns: ["white"], eye: "yellow" });
    expect(migrateVariant(null)).toBeNull();
  });

  it("자리 높이는 범위 안으로", () => {
    expect(normalizeStage({ placement: "dock", sidebarH: 9999, dockH: 10 })).toMatchObject({ placement: "dock", sidebarH: SIDEBAR_H.max, dockH: DOCK_H.min });
    expect(normalizeStage(null)).toEqual({
      placement: "sidebar", sidebarH: SIDEBAR_H.def, dockH: DOCK_H.def, screenScale: SCREEN_SCALE.def, screenOnTop: true, screenFps: 30,
    });
    expect(normalizeStage({ screenFps: 30 }).screenFps).toBe(30);
    expect(normalizeStage({ screenFps: 144 }).screenFps).toBe(30);
    expect(normalizeStage({ screenFps: 60 }).screenFps).toBe(60); // 직접 고른 60 은 그대로
  });

  it("모니터 화면 자리: 크기는 범위 안으로, '항상 위'는 꺼야만 꺼진다", () => {
    expect(normalizeStage({ placement: "screen", screenScale: 9, screenOnTop: false })).toMatchObject({
      placement: "screen", screenScale: SCREEN_SCALE.max, screenOnTop: false,
    });
    expect(normalizeStage({ placement: "wall", screenScale: 0.777, screenOnTop: "no" })).toMatchObject({
      placement: "sidebar", screenScale: 0.78, screenOnTop: true,
    });
  });
});

describe("외형을 DB 로 옮기기(동기화)", () => {
  it("정한 적 없는 기본 외형은 DB 에 적지 않는다 — 새로 짝 맞춘 기기가 다른 기기의 외형을 덮지 않게", async () => {
    vi.useFakeTimers();
    const { useNekoStore } = await import("./nekoStore");
    localStorage.clear();
    db.set.mockClear();
    await useNekoStore.getState().load();
    vi.advanceTimersByTime(1000);
    expect(db.set).not.toHaveBeenCalled();
    // 이 기기에서 정해 둔 외형이 있으면 옮긴다
    localStorage.setItem("neko_appearance", JSON.stringify({ coat: "black" }));
    await useNekoStore.getState().load();
    vi.advanceTimersByTime(1000);
    expect(db.set).toHaveBeenCalledWith("neko_appearance", expect.any(String));
    // DB 에 있는 외형(다른 기기에서 꾸민 것)은 localStorage 에도 둔다 — 다음에 켤 때 부팅 화면부터 그 외형이게. DB 에 다시 적지는 않는다
    localStorage.clear();
    db.set.mockClear();
    db.get.mockImplementation(async (key: string) => (key === "neko_appearance" ? JSON.stringify({ coat: "black" }) : null));
    await useNekoStore.getState().load();
    vi.advanceTimersByTime(1000);
    expect(JSON.parse(localStorage.getItem("neko_appearance") ?? "{}").coat).toBe("black");
    expect(useNekoStore.getState().appearance.coat).toBe("black");
    expect(db.set).not.toHaveBeenCalled();
    db.get.mockImplementation(async () => null);
    vi.useRealTimers();
  });
});
