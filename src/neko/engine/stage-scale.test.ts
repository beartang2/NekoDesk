import { describe, it, expect, afterEach, vi } from "vitest";
import { BASE_H, PHONE_K, ROOM_K, SCREEN_K, VOXEL_K, setStageK, setVoxelK, stageS } from "./stage-scale.js";
import { DOCK_H, SIDEBAR_H } from "../nekoStore";
import { roomWindows } from "./room-window.js";
import { capPx, decorDims, decorK } from "./decor-draw.js";
import { validateShape } from "./gift-shape.js";

const shape = validateShape({ v: 1, parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] });
afterEach(() => { setStageK(1); setVoxelK(false); vi.unstubAllGlobals(); });

describe("폰 크기 배율(거실이 넓어 보이게, 사용자 70%)", () => {
  it("맥은 엔진 높이 모드 식 그대로, 폰은 그 70%(0.35 아래로는 안 줄인다)", () => {
    expect(stageS(1100, 164)).toBeCloseTo(164 / 240, 6);
    expect(stageS(812, 369)).toBe(1.4);
    setStageK(PHONE_K);
    expect(stageS(812, 369)).toBeCloseTo(0.98, 6); // 폰 가로
    expect(stageS(375, 114)).toBe(0.35); // 폰 세로 거실(0.475 × 0.7 = 0.33 → 0.35)
  });

  it("창문도 같은 비율로(가운데·위 자리는 그대로)", () => {
    const mac = roomWindows("dock", 1100, 170);
    setStageK(PHONE_K);
    const phone = roomWindows("dock", 1100, 170);
    expect(phone[0].h / mac[0].h).toBeCloseTo(0.7, 1);
    expect(phone[0].x + phone[0].w / 2).toBeCloseTo(mac[0].x + mac[0].w / 2, -1);
    expect(phone[0].y).toBe(mac[0].y);
  });
});

describe("방은 맥·폰 같은 배율 0.82(고양이 키 = 방 높이의 33%, 사용자 0.1.33)", () => {
  const both = <T,>(f: () => T): [T, T] => { setStageK(1); const mac = f(); setStageK(PHONE_K); const phone = f(); setStageK(1); return [mac, phone]; };
  it("기본 방(높이 200)의 고양이 키는 맥(폭 228)·폰(폭 322) 모두 66px, 거실은 기기 배율 그대로", () => {
    expect(ROOM_K).toBe(0.82);
    const [mac, phone] = both(() => [stageS(228, 194, "sidebar"), stageS(322, 194, "sidebar")]);
    expect(mac).toEqual(phone);
    expect(mac[0]).toBeCloseTo((194 / 240) * 0.82, 6);
    expect(mac[1]).toBe(mac[0]);
    expect(Math.round(100 * mac[0])).toBe(66);
    expect((100 * mac[0]) / 200).toBeCloseTo(0.33, 2);
    expect(both(() => stageS(1100, 164, "dock"))).toEqual([164 / 240, (164 / 240) * 0.7]);
  });

  it("방 창문도 두 기기가 같고 고양이와 같이 82%", () => {
    const [mac, phone] = both(() => roomWindows("sidebar", 322, 200)[0]);
    expect(phone).toEqual(mac);
    const seam = 194 - 18 * stageS(322, 194, "sidebar");
    expect(mac.h).toBe(Math.round(seam * 0.46 * 0.82));
  });

  it("방 상한은 고양이 키의 1.92배(방 높이의 80% 보다 낮다), 두 기기가 같다", () => {
    const [mac, phone] = both(() => ({ floorY: 194, S: stageS(322, 194, "sidebar") }));
    expect(phone).toEqual(mac);
    expect(capPx("sidebar", mac)).toBeCloseTo(1.92 * 100 * mac.S, 6);
    expect(capPx("sidebar", mac)).toBeLessThan(0.8 * 194);
    expect(decorDims(shape, decorK(shape, "large", 3, "sidebar", mac).k, mac.S).h / (100 * mac.S)).toBeCloseTo(1.92, 6);
  });
});

describe("맥 방·거실의 크기는 창과 띠를 바꿔도 그대로다(사용자 2026-12-26)", () => {
  it("기본 높이로 잰 크기 하나를 쓴다: 창·사이드바·거실 띠를 줄이거나 키워도 네코·창문·물건이 안 바뀌고 자리만 따라간다", () => {
    expect(BASE_H).toEqual({ sidebar: SIDEBAR_H.def, dock: DOCK_H.def });
    const sizes = (at: "sidebar" | "dock", W: number, H: number) => { const S = stageS(W, H - 6, at), g = { W, floorY: H - 6, S }; return [S, roomWindows(at, W, H)[0].h, roomWindows(at, W, H)[0].w, decorDims(shape, decorK(shape, "medium", 1, at, g).k, S).h]; };
    const room = sizes("sidebar", 228, SIDEBAR_H.def), dock = sizes("dock", 1100, DOCK_H.def);
    for (const [W, H] of [[200, SIDEBAR_H.min], [340, SIDEBAR_H.def], [420, SIDEBAR_H.max]]) expect(sizes("sidebar", W, H)).toEqual(room);
    for (const [W, H] of [[720, DOCK_H.min], [1700, DOCK_H.def], [1100, DOCK_H.max]]) expect(sizes("dock", W, H)).toEqual(dock);
    expect(roomWindows("dock", 1100, 240)[0].y).toBe(Math.round(240 * 0.12)); // 자리는 실제 높이 비율
  });
  it("네코가 안 들어갈 만큼 작은 무대에서만 줄인다. 폰은 전처럼 실제 높이로 잰다", () => {
    expect(stageS(120, 194, "sidebar")).toBeLessThan(stageS(228, 194, "sidebar")); expect(stageS(1100, 70, "dock")).toBeLessThan(stageS(1100, 164, "dock"));
    setStageK(PHONE_K); expect(stageS(812, 369, "dock")).toBeCloseTo(0.98, 6); expect(stageS(1100, 234, "dock")).toBeGreaterThan(stageS(1100, 164, "dock"));
  });
});

describe("복셀 방·거실의 크기(모니터가 기준, 사용자 2026-12-25)", () => {
  it("켜면 네코와 물건이 조금 작아져 자리가 넓고, 마당은 그대로다", () => {
    const was = [stageS(228, 194, "sidebar"), stageS(1180, 164, "dock"), stageS(1180, 900, "screen")]; setVoxelK(true);
    expect(stageS(228, 194, "sidebar")).toBeCloseTo(was[0] * VOXEL_K.sidebar, 6); expect(stageS(1180, 164, "dock")).toBeCloseTo(was[1] * VOXEL_K.dock, 6); expect(stageS(1180, 900, "screen")).toBe(was[2]);
  });
  it("크기는 모니터에서만 나온다: 창·사이드바·거실 띠를 줄이거나 키워도 네코·물건·창문이 그대로이고 자리만 비율로 옮겨진다", () => {
    vi.stubGlobal("screen", { height: 1112 }); setVoxelK(true); const top = (1112 * SCREEN_K) / 100, g = (W: number, H: number) => ({ W, floorY: H - 6, S: stageS(W, H - 6, "sidebar") });
    for (const [W, H] of [[180, 150], [228, 200], [500, 320], [900, 700]]) { expect(stageS(W, H - 6, "sidebar")).toBe(top); expect(stageS(W, H - 6, "dock")).toBe(top); expect(decorDims(shape, decorK(shape, "small", 1, "sidebar", g(W, H)).k, top).h).toBeCloseTo(decorDims(shape, decorK(shape, "small", 1, "sidebar", g(228, 200)).k, top).h, 6); }
    const a = roomWindows("sidebar", 228, 200)[0], c = roomWindows("sidebar", 500, 320)[0]; expect([c.w, c.h]).toEqual([a.w, a.h]); expect((c.x + c.w / 2) / 500).toBeCloseTo((a.x + a.w / 2) / 228, 1);
    vi.stubGlobal("screen", { height: 1440 }); expect(stageS(228, 194, "sidebar")).toBeGreaterThan(top * 1.2);
  });
});
