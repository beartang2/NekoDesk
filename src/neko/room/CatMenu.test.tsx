// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/event", () => ({ emitTo: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("../../api/tauri", () => ({ settingsApi: { get: async () => null, set: async () => {} }, syncApi: { status: async () => ({}) }, giftsApi: { patch: async () => {}, put: async () => {}, remove: async () => {} } }));
import { pickCatMenu } from "../morph";
import { useNekoStore } from "../nekoStore";
import { CatMenu } from "./CatMenu";

afterEach(cleanup);
const show = (o: Partial<Parameters<typeof CatMenu>[0]> = {}) => { const onPick = vi.fn(); render(<CatMenu ref={createRef()} at="sidebar" pixel={false} leaving={false} x={1} y={2} onPick={onPick} {...o} />); return onPick; };
it("지금 있는 곳과 픽셀 모드에 표시가 되고, 누르면 그것을 고른다. 숨기기는 마당에서만", () => {
  const pick = show({ pixel: true }); expect(screen.getByRole("menuitemradio", { name: "방" }).getAttribute("aria-checked")).toBe("true"); expect(screen.getByRole("menuitemradio", { name: "마당" }).getAttribute("aria-checked")).toBe("false"); expect(screen.queryByText("숨기기")).toBeNull();
  fireEvent.click(screen.getByText("마당")); fireEvent.click(screen.getByText("픽셀 모드")); expect(pick.mock.calls).toEqual([[{ go: "screen" }], [{ pixel: false }]]);
  cleanup(); const hide = vi.fn(); show({ at: "screen", onHide: hide }); fireEvent.click(screen.getByText("숨기기")); expect(hide).toHaveBeenCalled();
});
it("고른 대로 바로 바뀐다", async () => {
  useNekoStore.getState().setPlacement("sidebar", false); pickCatMenu({ pixel: true }); expect(useNekoStore.getState().appearance.pixel).toBe(true); pickCatMenu({ pixel: false }); expect(useNekoStore.getState().appearance.pixel).toBe(false);
  pickCatMenu({ go: "dock" }); await Promise.resolve(); expect(useNekoStore.getState().stage.placement).toBe("dock");
});
