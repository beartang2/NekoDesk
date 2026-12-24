// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

const yes = { supported: true }, no = { supported: false };
const model = (id: string, name: string, line: string | null, o: Partial<{ adaptive: boolean; lifecycle: string; xhigh: boolean; created: string; max: number }> = {}) => ({
  type: "model", id, display_name: name, line, lifecycle: o.lifecycle ?? "active", created_at: o.created ?? "2026-12-01T00:00:00Z",
  max_input_tokens: o.max ?? 1_000_000, max_tokens: 128_000, deprecated_at: null, retires_at: null,
  capabilities: { thinking: { supported: true, types: { adaptive: o.adaptive === false ? no : yes } }, effort: { supported: true, low: yes, medium: yes, high: yes, xhigh: o.xhigh === false ? null : yes, max: yes } },
}) as unknown as Anthropic.ModelInfo;

let lib: typeof import("./claude-models"), cat: typeof import("../agent/llm/claudeCatalog");
const load = async () => { vi.resetModules(); lib = await import("./claude-models"); cat = await import("../agent/llm/claudeCatalog"); };
beforeEach(async () => { localStorage.clear(); await load(); });

describe("API 에서 받은 모델 목록", () => {
  it("받기 전엔 앱이 아는 목록, 받으면 그 목록(새것부터)이고 다시 켜도 남는다", async () => {
    expect(lib.availableModels()).toBe(lib.CLAUDE_MODELS);
    lib.setDiscoveredModels(cat.toDiscovered([model("claude-haiku-5-5", "Claude Haiku 5.5", "haiku", { created: "2026-10-01T00:00:00Z" }), model("claude-opus-6", "Claude Opus 6", "opus")]));
    expect(lib.availableModels().map((m) => m.label)).toEqual(["Opus 6", "Haiku 5.5"]);
    await load();
    expect(lib.claudeLabel("claude-opus-6")).toBe("Claude Opus 6");
  });

  it("적응형 생각을 안 받는 옛 모델과 곧 없어질 모델은 뺀다", () => {
    const got = cat.toDiscovered([model("claude-haiku-4-5", "x", "haiku", { adaptive: false }), model("claude-opus-4-5", "x", "opus", { lifecycle: "deprecated" }), model("claude-opus-4-6", "x", "opus", { xhigh: false })]);
    expect(got.map((m) => m.id)).toEqual(["claude-opus-4-6"]);
    expect(got[0].efforts).toEqual(["low", "medium", "high", "max"]);
  });

  it("가격을 모르는 새 모델은 같은 계열의 가장 비싼 값으로 어림하고, 아는 모델은 그대로다", () => {
    lib.setDiscoveredModels(cat.toDiscovered([model("claude-opus-6", "Claude Opus 6", "opus"), model("claude-nova-1", "Claude Nova 1", null), model("claude-opus-5-6", "Claude Opus 5.6", "opus")]));
    expect(lib.findClaudeModel("claude-opus-6")!.price).toEqual({ input: 5, output: 25, estimated: true });
    expect(lib.findClaudeModel("claude-nova-1")!.price).toMatchObject({ input: 10, output: 50, estimated: true });
    expect(lib.findClaudeModel("claude-opus-5-6")!.price).toEqual({ input: 4, output: 20, cacheRead: 0.05 });
  });

  it("컨텍스트 선택지는 모델이 받는 길이까지만", () => {
    lib.setDiscoveredModels(cat.toDiscovered([model("claude-haiku-6", "Claude Haiku 6", "haiku", { max: 200_000 })]));
    expect(lib.findClaudeModel("claude-haiku-6")!.contextOptions).toEqual([32_000, 64_000, 128_000]);
  });

  it("빈 목록을 받으면 있던 목록을 지키고, 저장된 값이 깨졌으면 앱이 아는 목록을 쓴다", async () => {
    lib.setDiscoveredModels([]);
    expect(lib.availableModels()).toBe(lib.CLAUDE_MODELS);
    localStorage.setItem("nekodesk_claude_models", "{깨짐");
    await load();
    expect(lib.availableModels()).toBe(lib.CLAUDE_MODELS);
  });
});

describe("SDK 로 받기", () => {
  it("Rust 중계가 여는 경로 그대로 묻고, 지출 한도 멈춤은 풀지 않는다", async () => {
    const paths: string[] = [];
    vi.doMock("@tauri-apps/api/core", () => ({
      Channel: class { onmessage: (e: unknown) => void = () => {}; },
      invoke: async (cmd: string, a: { path: string; onEvent: { onmessage: (e: unknown) => void } }) => {
        if (cmd !== "claude_proxy") return;
        paths.push(a.path);
        a.onEvent.onmessage({ event: "head", data: { status: 200, headers: [["content-type", "application/json"]] } });
        a.onEvent.onmessage({ event: "chunk", data: { text: JSON.stringify({ data: [model("claude-sonnet-6", "Claude Sonnet 6", "sonnet")], has_more: false, first_id: null, last_id: null }) } });
        a.onEvent.onmessage({ event: "end" });
      },
    }));
    await load();
    const budget = await import("../stores/claudeBudget");
    budget.noteSpendLimit("enforced_spend_limit_reached");
    await cat.refreshClaudeModels();
    expect(paths).toEqual(["/v1/models?limit=1000"]);
    expect(lib.availableModels().map((m) => m.id)).toEqual(["claude-sonnet-6"]);
    expect(budget.spendPauseUntil()).not.toBeNull();
    vi.doUnmock("@tauri-apps/api/core");
  });
});
