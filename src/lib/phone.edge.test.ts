// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 폰의 왼쪽 끝 밀기로 장을 닫은 뒤(뒤로 가기) 바로 메뉴에서 장을 다시 골라도 꼬이지 않는다(사용자 2026-12-26) */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("../api/tauri", () => ({ settingsApi: { get: async () => null, set: async () => {} } }));

import { bindPanels, watchEdgeDrags } from "./phone";
import { openPhonePanel, usePhonePanel } from "../neko/panel";

const touch = (type: string, x: number, at: number, target: Element = document.body) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: 300 }] });
  Object.defineProperty(e, "timeStamp", { value: at });
  target.dispatchEvent(e);
};
/** 왼쪽 끝에서 오른쪽으로 끝까지 민다 */
const swipeAway = () => { touch("touchstart", 5, 0); touch("touchmove", 60, 16); touch("touchmove", 900, 200); touch("touchend", 900, 216); };

let panel: HTMLElement;
watchEdgeDrags(document.documentElement);
bindPanels(() => ({ sheetOpen: true, setSheet() {} }));
beforeEach(() => {
  document.body.innerHTML = '<div class="phone-panel"></div>';
  panel = document.querySelector<HTMLElement>(".phone-panel")!;
  usePhonePanel.setState({ kind: null, stack: [] });
});

describe("왼쪽 끝 밀기로 장 닫기", () => {
  it("손을 떼는 순간 닫힘이 적힌다(다 밀려 나갈 때까지 미루지 않는다)", () => {
    openPhonePanel("neko-settings");
    swipeAway();
    expect(usePhonePanel.getState()).toMatchObject({ kind: null, stack: [] });
  });

  it("닫고 바로 같은 장·다른 장을 골라도 열리고, 연 곳은 메뉴다(앞 장이 쌓이지 않는다). 나가던 자리는 남지 않는다", () => {
    for (const next of ["neko-settings", "neko-gifts"] as const) {
      usePhonePanel.setState({ kind: null, stack: [] });
      openPhonePanel("neko-settings");
      swipeAway();
      expect(panel.style.transform).not.toBe(""); // 손을 뗀 자리(나가는 애니메이션의 시작점)
      openPhonePanel(next);
      expect(usePhonePanel.getState()).toMatchObject({ kind: next, stack: [] });
      expect(panel.style.transform).toBe("");
      expect(panel.style.transition).toBe("");
    }
  });

  it("조금만 밀다 놓으면 닫지 않고 제자리로 돌아온다", () => {
    openPhonePanel("neko-settings");
    touch("touchstart", 5, 0); touch("touchmove", 60, 400); touch("touchmove", 61, 800); touch("touchend", 61, 1200);
    expect(usePhonePanel.getState().kind).toBe("neko-settings");
    expect(panel.style.transform).toBe("");
  });
});
