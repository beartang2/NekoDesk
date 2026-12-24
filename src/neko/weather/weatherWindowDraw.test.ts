import { describe, expect, it } from "vitest";
import { drawWindow, scene, skyAt, weatherKind, type WindowState } from "./weatherWindowDraw";
import { roomWindows } from "../engine/room-window";
import { PHONE_K, setStageK } from "../engine/stage-scale";

describe("날씨 창문", () => {
  it("WMO 코드를 여섯 가지로 나눈다", () => {
    expect([0, 1, 2, 3, 45, 61, 81, 73, 86, 95, -1].map(weatherKind)).toEqual(
      ["clear", "clear", "cloud", "cloud", "fog", "rain", "rain", "snow", "snow", "storm", "cloud"],
    );
  });

  it("하늘은 해 뜨고 지는 때를 따라 밤 → 노을 → 낮 → 노을 → 밤", () => {
    const rise = 25_000, set = 61_000;
    expect(skyAt(rise - 3 * 3600, rise, set, true)).toEqual({ light: 0, glow: 0 });
    const dawn = skyAt(rise, rise, set, true);
    expect(dawn.light).toBeCloseTo(0.5); expect(dawn.glow).toBe(1);
    expect(skyAt(43_000, rise, set, false)).toEqual({ light: 1, glow: 0 });
    expect(skyAt(set + 2 * 3600, rise, set, true).light).toBe(0);
    // 해 뜨고 지는 때를 모르면 낮·밤만
    expect(skyAt(0, null, null, false)).toEqual({ light: 0, glow: 0 });
  });

  it("방은 왼쪽 1/4 에 세로 창, 거실은 가로로 긴 창 둘, 마당은 없다", () => {
    const [room] = roomWindows("sidebar", 280, 200);
    expect(room.h).toBeGreaterThan(room.w);
    expect(Math.abs(room.x + room.w / 2 - 70)).toBeLessThanOrEqual(1);
    expect(room.y + room.h).toBeLessThan(200 - 6 - 18 * 0.8); // 벽 안(바닥 이음매 위)
    // 거실: 가로로 긴 창 둘, 왼쪽 1/4·오른쪽 1/4 가운데
    const dock = roomWindows("dock", 900, 170);
    expect(dock.map((r, i) => Math.abs(r.x + r.w / 2 - [225, 675][i]) <= 1)).toEqual([true, true]);
    expect(dock[0].w).toBeGreaterThan(dock[0].h * 2);
    expect(roomWindows("screen", 900, 170)).toEqual([]);
    // 높은 거실(폰 가로 화면): 창이 거실과 같이 커지고, 여전히 왼쪽·오른쪽 1/4 지점에 벽 안에 있다. 높이 240 까지는 전과 같다
    const tall = roomWindows("dock", 812, 375);
    expect(tall.map((r) => r.x + r.w / 2)).toEqual([203, 609]);
    expect(tall[0].h).toBe(Math.round(375 * 0.3));
    // 폰은 240 → 가로 화면이 같은 30% 로 이어진다(맥 거실은 기본 높이 170 에서 창 크기를 멈춰 240 이 없다 — stage-scale DOCK_GROW_H)
    setStageK(PHONE_K);
    expect(roomWindows("dock", 812, 375)[0].h / 375).toBeCloseTo(roomWindows("dock", 1000, 240)[0].h / 240, 2);
    setStageK(1);
    expect(tall[0].x).toBeGreaterThan(0);
    expect(tall[0].x + tall[0].w).toBeLessThan(tall[1].x);
    expect(tall[1].x + tall[1].w).toBeLessThan(812);
    expect(roomWindows("dock", 1000, 240)[0]).toMatchObject({ h: 68, w: 177 }); // 맥 가장 큰 거실 = 기본 높이 170 의 창
    expect(roomWindows("dock", 1000, 170)[0]).toMatchObject({ h: 68, w: 177 });
    expect(roomWindows("dock", 375, 120)[0]).toMatchObject({ h: 48 });
    expect(roomWindows("sidebar", 0, 0)).toEqual([]);
  });
});

/** 그라데이션 멈춤점을 엿보는 목 문맥 — 하늘(맨 처음 만든 선형 그라데이션)의 멈춤점을 모은다 */
function spy() {
  const grads: { stops: [number, string][] }[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === "createLinearGradient" ? () => { const gr = { stops: [] as [number, string][], addColorStop(o: number, c: string) { gr.stops.push([o, c]); } }; grads.push(gr); return gr; } : k in t ? t[k] : () => ({ addColorStop() {} }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, grads };
}
const st = (o: Partial<WindowState> = {}): WindowState => ({ kind: "clear", prev: null, fade: 1, light: 1, glow: 0, t: 0, open: 1, dark: false, wide: false, ...o });

describe("날씨창 도트 렌더: 그라데이션은 납작한 띠", () => {
  it("도트 격자가 없으면 하늘은 예전 그대로 매끈한 두 멈춤점", () => {
    const { ctx, grads } = spy(); scene(ctx, 100, 120, "clear", 1, 0, 0);
    expect(grads[0].stops.length).toBe(2);
  });
  it("도트 격자가 있으면 하늘은 한 띠 = 한 색(같은 위치에 멈춤점 둘), 띠는 한 칸이 3px 인 세로 118px 유리에서 여섯 줄, 위에서 아래로 색이 단조롭게 바뀐다", () => {
    const { ctx, grads } = spy(); drawWindow(ctx, 160, 140, st(), undefined, { unit: 3, ox: 0, oy: 0 });
    const sky = grads.find((g) => g.stops.length === 12)!; expect(sky).toBeTruthy(); // 6 띠 × 멈춤점 2
    const bands = [0, 2, 4, 6, 8, 10].map((i) => sky.stops[i]);
    sky.stops.forEach((s, i) => { if (i % 2 === 0) expect(s[0]).toBeCloseTo(i / 2 / 6, 6); else expect(s[0]).toBeCloseTo((i + 1) / 2 / 6, 6); }); // [띠 시작, 띠 끝] 짝
    for (let i = 0; i < 12; i += 2) expect(sky.stops[i][1]).toBe(sky.stops[i + 1][1]); // 한 띠는 한 색
    expect(new Set(bands.map((b) => b[1])).size).toBe(6); // 띠마다 다른 색
  });
  it("그리고 나면 격자 상태를 되돌린다 — 일기장의 scene 은 다음에도 매끈하다", () => {
    const a = spy(); drawWindow(a.ctx, 160, 140, st(), undefined, { unit: 3, ox: 0, oy: 0 });
    const b = spy(); scene(b.ctx, 100, 120, "clear", 1, 0, 0);
    expect(b.grads[0].stops.length).toBe(2);
  });
});
