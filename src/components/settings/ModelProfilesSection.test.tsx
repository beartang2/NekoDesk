// @vitest-environment jsdom

import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const platform = vi.hoisted(() => ({ phone: false }));
vi.mock("../../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return platform.phone; } }));

import { ModelProfilesSection } from "./SettingsModal";
import { useSettingsStore } from "../../stores/settingsStore";

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  platform.phone = false;
  invoke.mockReset();
  invoke.mockResolvedValue([]);
  // 어떤 서버도 안 떠 있는 상태
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
});

/** 목록에서 한 번 누르면 그 프로필로 연결된다 — 이 기능의 전부. */
it("프로필 행을 누르면 활성 주소가 바뀌고 관리형이면 서버를 띄운다", async () => {
  localStorage.setItem("nekodesk_model_profiles", JSON.stringify({
    activeId: "ext",
    profiles: [
      { id: "ext", name: "외부", url: "http://192.168.0.10:8080", config: null },
      { id: "loc", name: "로컬 큐원", url: "", config: { model: "qwen3-8b.gguf", port: 8803, host: "127.0.0.1" } },
    ],
  }));

  render(<ModelProfilesSection />);
  fireEvent.click(screen.getByText("로컬 큐원"));

  await waitFor(() => expect(useSettingsStore.getState().llmUrl).toBe("http://127.0.0.1:8803"));
  expect(invoke).toHaveBeenCalledWith("llama_start", expect.anything());
});

const saved = () => JSON.parse(localStorage.getItem("nekodesk_model_profiles")!) as { profiles: { id: string; allowPlainHttp?: boolean }[] };

function editExternal(url: string) {
  localStorage.setItem("nekodesk_model_profiles", JSON.stringify({
    activeId: "ext", profiles: [{ id: "ext", name: "외부", url, config: null }],
  }));
  render(<ModelProfilesSection />);
  fireEvent.click(screen.getAllByRole("button", { name: "편집" })[0]);
}

it("평문 http 주소일 때만 '암호화 없이 보내기' 스위치가 보이고, 켜면 그 프로필에 저장된다", async () => {
  editExternal("http://192.168.0.10:8080");
  expect(screen.getByText(/이 주소로는 연결하지 않아/)).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: "암호화 없이 보내기" }));
  expect(saved().profiles[0].allowPlainHttp).toBe(true);
  expect(screen.getByText("대화가 암호화 없이 네트워크를 지나간다.")).toBeTruthy();
  expect(screen.queryByText(/이 주소로는 연결하지 않아/)).toBeNull();

  fireEvent.change(screen.getByPlaceholderText("https://my-server.example.com"), { target: { value: "https://192.168.0.10:8080" } });
  // 접히는 움직임이 끝나야 빠진다
  await waitFor(() => expect(screen.queryByRole("switch", { name: "암호화 없이 보내기" })).toBeNull());
});

it("폰에는 스위치가 없고, 켜 둔 값이 있어도 막는다는 안내 그대로다", () => {
  platform.phone = true;
  localStorage.setItem("nekodesk_model_profiles", JSON.stringify({
    activeId: "ext", profiles: [{ id: "ext", name: "외부", url: "http://192.168.0.10:8080", config: null, allowPlainHttp: true }],
  }));
  render(<ModelProfilesSection />);
  fireEvent.click(screen.getAllByRole("button", { name: "편집" })[0]);
  expect(screen.queryByRole("switch", { name: "암호화 없이 보내기" })).toBeNull();
  expect(screen.getByText(/이 주소로는 연결하지 않아/)).toBeTruthy();
});
