// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("../../api/tauri", () => ({ settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) } }));
vi.mock("../viewer/Viewer", () => ({ openViewer: vi.fn() }));

import { ConfirmBanner } from "./ChatBanners";

afterEach(cleanup);

const banner = (workDir?: string) =>
  render(
    <ConfirmBanner
      confirm={{ sessionId: "s", language: "shell", code: "make", isDangerous: false, dangerReason: "", ruleKey: "k", workDir, resolve: () => {} }}
      onResolve={() => {}}
    />,
  ).container.querySelector(".confirm-banner__dir");

describe("확인 창의 작업 폴더", () => {
  it("정해 준 때만 보인다", () => {
    expect(banner("/tmp/neko")?.textContent).toBe("/tmp/neko");
    cleanup();
    expect(banner()).toBeNull();
  });
});
