// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { draw, drawWear } = vi.hoisted(() => ({ draw: vi.fn(), drawWear: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("../../agent/walk/voxel-draw", () => ({ drawVoxel: draw }));
vi.mock("../../agent/walk/wear-draw", () => ({ drawWear }));
vi.mock("../look/WearThumb", () => ({ WearThumb: ({ cut }: { cut: string }) => <i data-testid="thumb">{cut}</i> }));
vi.mock("../voxel/voxel-wear", () => ({ clothOf: (s: { parts: unknown[] }, cut: string) => ({ cut, n: s.parts.length }) }));
vi.mock("../voxel/VoxelStage", () => ({ VoxelStage: ({ shape, kind, wear }: { shape?: { parts: unknown[] }; kind?: string; wear?: { cut: string; n: number }[] }) => <div data-testid="stage">{wear ? `${wear[0].cut}:${wear[0].n}` : `${kind}:${shape!.parts.length}`}</div> }));
import { NekoDevVoxel } from "./NekoDevVoxel";

const shape = (n: number) => ({ v: 1, parts: Array.from({ length: n }, () => ({ t: "box" })) });
const go = (name: string) => { fireEvent.change(screen.getByLabelText("그려 볼 것"), { target: { value: name } }); fireEvent.click(screen.getByText("그려 보기")); };
beforeEach(() => { draw.mockReset(); drawWear.mockReset(); render(<NekoDevVoxel />); document.querySelector("details")!.setAttribute("open", ""); });
afterEach(cleanup);

it("이름·설명·크기 기준을 넘기고, 고친 뒤와 고치기 전을 견줘 볼 수 있다", async () => {
  draw.mockResolvedValueOnce({ shape: shape(3), first: shape(2) });
  fireEvent.change(screen.getByLabelText("설명"), { target: { value: "등받이가 높은" } }); fireEvent.click(screen.getByText("가구")); go(" 의자 ");
  await waitFor(() => expect(screen.getByTestId("stage").textContent).toBe("furniture:3"));
  expect(draw.mock.calls[0].slice(0, 2)).toEqual(["의자", "등받이가 높은"]); expect(draw.mock.calls[0][2]).toMatchObject({ kind: "furniture" });
  fireEvent.click(screen.getByText("고치기 전 보기")); expect(screen.getByTestId("stage").textContent).toBe("furniture:2");
});
it("못 그리면 까닭을 보여 주고, 이름이 없으면 부르지 않는다", async () => {
  expect((screen.getByText("그려 보기") as HTMLButtonElement).disabled).toBe(true);
  draw.mockImplementationOnce(async (_t, _a, o: { say: (s: string) => void }) => { o.say("모델이 답하지 못했어요: LLM error 401"); return null; });
  go("컵"); await waitFor(() => expect(screen.getByRole("status").textContent).toContain("401")); expect(screen.queryByTestId("stage")).toBeNull();
});
it("그만두면 요청을 끊고 다시 그릴 수 있다", async () => {
  draw.mockImplementationOnce((_t, _a, o: { signal: AbortSignal }) => new Promise((ok) => o.signal.addEventListener("abort", () => ok(null))));
  go("컵"); await waitFor(() => expect(draw).toHaveBeenCalled()); fireEvent.click(screen.getByText("그만두기"));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("중지했습니다")); expect(screen.getByText("그려 보기")).toBeTruthy();
});
it("옷은 산책과 같은 길로 그려 네코에게 입히고, 마당에서 보일 그림을 같이 보여 준다", async () => {
  drawWear.mockResolvedValueOnce({ shape: shape(4), first: shape(4), slot: "top", wearCut: "cape", problems: [], cut: 0 });
  fireEvent.click(screen.getByText("윗옷")); go("망토"); await waitFor(() => expect(screen.getByTestId("stage").textContent).toBe("cape:4"));
  expect(drawWear.mock.calls[0].slice(0, 2)).toEqual(["망토", "top"]); expect(draw).not.toHaveBeenCalled(); expect(screen.getByTestId("thumb").textContent).toBe("cape"); expect(document.body.textContent).toContain("망토 · 망토 · 도형 4개");
  drawWear.mockResolvedValueOnce(null); go("모름"); await waitFor(() => expect(screen.getByRole("status").textContent).toContain("그리지 못했습니다"));
});
