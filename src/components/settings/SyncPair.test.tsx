// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";

/** 설정 › 동기화의 기기 연결 코드: 네코 얼굴 QR 가운데 발바닥이 10분 타이머(발가락 넷 → 발바닥), 다 되면 코드·QR 을 지우고 '다시 만들기'만 */
const QR = `<svg viewBox="0 0 10 10"><path d="M0 0" fill="#fff"/><g>${[0, 1, 2, 3, 4].map((i) => `<path d="M1 1" style="opacity:var(--paw${i},1)"/>`).join("")}</g></svg>`;
const invoke = vi.hoisted(() => vi.fn(async (cmd: string) => {
  if (cmd === "sync_status") return { enabled: true, registered: true, url: "https://sync.example.com", device: "d", last_sync: null, last_error: null };
  if (cmd === "sync_pair_make") return "nekosync1:abc";
  if (cmd === "sync_pair_qr") return QR;
  if (cmd === "secret_has") return false;
  return null;
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(), emitTo: vi.fn(async () => {}) }));
vi.mock("../../neko/settings/NekoDevSection", () => ({ NekoDevSection: () => null }));
vi.mock("../../lib/platform", () => ({ IS_PHONE: false }));

import { SyncSection, pawFade } from "./SettingsModal";
import { useNekoStore } from "../../neko/nekoStore";

const MIN = 60_000;
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const tick = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); });
const paw = () => [0, 1, 2, 3, 4].map((i) => (document.querySelector(".sync-qr") as HTMLElement | null)?.style.getPropertyValue(`--paw${i}`));

beforeEach(() => vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] }));
afterEach(() => { cleanup(); vi.useRealTimers(); MotionGlobalConfig.skipAnimations = false; });

describe("발바닥 타이머", () => {
  it("2분마다 한 조각: 발가락 넷을 차례로, 마지막 2분에 발바닥이 흐려진다", () => {
    expect(pawFade(10 * MIN)).toEqual([1, 1, 1, 1, 1]);
    expect(pawFade(9 * MIN)).toEqual([0.5, 1, 1, 1, 1]);
    expect(pawFade(6 * MIN)).toEqual([0, 0, 1, 1, 1]);
    expect(pawFade(1 * MIN)).toEqual([0, 0, 0, 0, 0.5]);
    expect(pawFade(0)).toEqual([0, 0, 0, 0, 0]);
    expect(pawFade(-5)).toEqual([0, 0, 0, 0, 0]);
    expect(pawFade(11 * MIN)).toEqual([1, 1, 1, 1, 1]);
  });

  it("만든 때부터 세고, 10분이 지나면 코드 칸·QR 을 지우고 버튼은 '다시 만들기'. QR 얼굴은 네코 귀를 따른다", async () => {
    useNekoStore.setState({ appearance: { ...useNekoStore.getState().appearance, ear: "round" } });
    render(<SyncSection />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "연결 코드 만들기" }));
    await flush();
    expect(screen.getByDisplayValue("nekosync1:abc")).toBeTruthy();
    expect(screen.getByRole("img", { name: "기기 연결 QR" }).innerHTML).toContain("--paw4");
    expect(invoke).toHaveBeenCalledWith("sync_pair_qr", { pairing: "nekosync1:abc", ear: "round" });
    expect(paw()).toEqual(["1", "1", "1", "1", "1"]);
    await tick(5 * MIN);
    expect(paw()).toEqual(["0", "0", "0.5", "1", "1"]);
    // 코드 칸·QR 은 높이째 접힌 뒤 빠진다(Collapse — motion 이 그린다, 가짜 시계로는 안 넘어가 이 시험에선 움직임을 건너뛴다)
    MotionGlobalConfig.skipAnimations = true;
    await tick(5 * MIN);
    await vi.waitFor(() => expect(screen.queryByDisplayValue("nekosync1:abc")).toBeNull());
    MotionGlobalConfig.skipAnimations = false;
    expect(screen.queryByRole("img", { name: "기기 연결 QR" })).toBeNull();
    expect(screen.queryByRole("button", { name: "복사" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    await flush();
    expect(paw()).toEqual(["1", "1", "1", "1", "1"]);
    expect(screen.getByRole("button", { name: "연결 코드 만들기" })).toBeTruthy();
  });
});
