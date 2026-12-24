// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTurn, LoopEvent } from "./types";

/**
 * 기사 올리기 확인에 그림이 실리는가(docs/neko-news.md §12.7, §12.11 의 4단계). 서버·검토 모델·굽기는 전부 가짜다(틀은 newsFigures.test.ts 와 같다).
 * 그림 기능 스위치(FIGURE_GATE.confirmShowsFigures)는 켜져 있다(2026-12-04). 꺼진 곳(폰)의 길은 시험 안에서 꺼서 본다
 */
const PNG = (seed: string) => `data:image/png;base64,${btoa(`png-${seed}`)}`;

const h = vi.hoisted(() => ({ invoked: [] as Array<{ cmd: string; args: Record<string, unknown> }>, review: vi.fn(), bake: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    h.invoked.push({ cmd, args });
    if (cmd === "web_scrape") return { url: String(args.url), title: "제목", content: `원문 ${String(args.url)} 에 적힌 사실` };
    if (cmd === "news_check") return { names: { "2": "/news-images/img-0123456789abcdef-1200x600.png" } };
    if (cmd === "news_publish") return { id: "2026-12-04-x", url: "https://example.com/news/2026-12-04-x" };
    if (cmd === "secret_has") return true;
    return {};
  }),
}));
vi.mock("../api/tauri", () => ({
  execHistoryApi: { save: vi.fn(async () => {}) },
  conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  secretsApi: { has: vi.fn(async () => true), set: vi.fn(), devGet: vi.fn() },
  newsApi: { site: vi.fn(async () => "https://example.com"), setSite: vi.fn() },
  fsApi: { check: vi.fn() },
}));
vi.mock("./llm/llm-transport", async (orig) => ({ ...(await orig<typeof import("./llm/llm-transport")>()), claudeJson: h.review }));
vi.mock("../lib/image/newsFigure", async (orig) => ({ ...(await orig<typeof import("../lib/image/newsFigure")>()), bakeFigure: h.bake }));
vi.mock("../lib/image/image", () => ({ rasterizeForLlm: vi.fn(async (url: string) => url), resizeImageForLlm: vi.fn() }));
vi.mock("../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("./file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));

let turns: AgentTurn[] = [];
vi.mock("./llm-client", () => ({
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "",
  agentTurnStream: async function* () {
    yield { type: "turn" as const, turn: turns.shift() ?? { text: "끝", toolCalls: [] } };
  },
  chatStream: async function* () {
    yield { content: "", done: true };
  },
}));

import { useSettingsStore } from "../stores/settingsStore";
import { clearSessionRules, forgetAlwaysRule, setAutoApprove } from "./loop/permissions";
import { FIGURE_GATE } from "./tools/newsFigures";

const A = "https://a.example.com/news/1";
const B = "https://b.example.org/report";
const TEXT = `## 소제목\n본문은 출처에 있는 사실만 담는다. 자세한 건 [원문](${A}) 참고.`;
const THUMB = `<svg viewBox="0 0 1200 630"><rect width="600" height="300" fill="#345"/></svg>`;
const DIAGRAM = `<svg viewBox="0 0 1200 600"><rect x="40" y="40" width="300" height="120"/><text x="60" y="110" font-size="40">그림 속 낱말</text></svg>`;
const article = (extra: Record<string, unknown> = {}) => ({ title: "기사 제목", summary: "요약 문장", body: TEXT, sources: [A, B].map((url) => ({ title: "출처", url })), primary: A, ...extra });

let n = 0;
const turn = (...calls: Array<[string, Record<string, unknown>]>): AgentTurn => ({ text: "", toolCalls: calls.map(([name, params]) => ({ id: `c${n++}`, name, params })) });
const read = turn(["web.scrape", { url: A }], ["web.scrape", { url: B }]);

type Confirm = Extract<LoopEvent, { type: "confirm_needed" }>;
async function run(script: AgentTurn[]): Promise<{ events: LoopEvent[]; asked: Confirm[] }> {
  turns = script;
  const { runAgentLoop } = await import("./agent-loop");
  const events: LoopEvent[] = [], asked: Confirm[] = [];
  for await (const ev of runAgentLoop("기사 써줘", [{ role: "user", content: "앞 이야기" }])) {
    events.push(ev);
    if (ev.type === "confirm_needed") { asked.push(ev); ev.resolve("allow_once"); }
  }
  return { events, asked };
}

// 루프 모듈은 처음 불러올 때 오래 걸린다 — 시험 시간에 넣지 않는다(첫 시험이 시간 초과되면 그 루프가 남아 다음 시험의 차례를 먹는다)
beforeAll(async () => { await import("./agent-loop"); }, 60_000);
beforeEach(() => {
  h.invoked.length = 0;
  h.review.mockReset();
  h.review.mockResolvedValue({ pass: true, fixes: [] });
  h.bake.mockReset();
  h.bake.mockImplementation(async (svg: string) => PNG(String(svg.length)));
  useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5", newsSite: "https://example.com", newsToken: true, nekoName: "보리" });
  setAutoApprove(false);
  clearSessionRules();
  void forgetAlwaysRule("news.publish");
});
afterEach(() => {
  FIGURE_GATE.confirmShowsFigures = true;
});

describe("기사 올리기 확인과 그림", () => {
  it("스위치가 꺼진 곳(폰): 그림 없는 글의 확인은 지금과 같다(그림 칸이 없다)", async () => {
    FIGURE_GATE.confirmShowsFigures = false; // 폰·스위치 꺼진 곳의 길: 글만
    const { asked } = await run([read, turn(["news.publish", article()])]);
    expect(asked).toHaveLength(1);
    expect(asked[0].language).toBe("기사 올리기");
    expect("figures" in asked[0]).toBe(false);
    expect(asked[0].code).toContain("기사 제목");
  });

  it("스위치를 켜면: 확인에 올라갈 썸네일과 본문 그림이 실린다(번호와 바이트만, 주소 없음). 글에는 그림 줄이 그대로 있어 화면이 그 자리에 그린다", async () => {
    FIGURE_GATE.confirmShowsFigures = true;
    const body = `${TEXT}\n\n![무엇이 무엇으로 이어지는지 보인다](#2)\n\n끝 문단.`;
    const { events, asked } = await run([
      read,
      turn(["news.figure", { kind: "thumbnail", svg: THUMB }]),
      turn(["news.figure", { kind: "body", svg: DIAGRAM }]),
      turn(["news.publish", article({ body, thumbnail: 1 })]),
    ]);
    expect(asked).toHaveLength(1);
    // 구운 그림(스텝의 그림 칸)에서 머리를 뗀 바이트가 그대로 실린다
    const baked = events.flatMap((e) => (e.type === "step_done" && e.step.tool === "news.figure" ? [e.step.imageDataUrl!.split(",")[1]] : []));
    expect(baked).toHaveLength(2);
    const [thumb, diagram] = baked;
    expect(asked[0].figures).toEqual({ thumbnail: thumb, images: [{ n: 2, data: diagram }] });
    expect(asked[0].code).toContain("![무엇이 무엇으로 이어지는지 보인다](#2)");
    // 확인 글·올리기 스텝(결과·요약·오류)에는 그림 바이트가 없다
    expect(asked[0].code).not.toContain(thumb);
    const published = events.flatMap((e) => ((e.type === "step_done" || e.type === "step_error") && e.step.tool === "news.publish" ? [e.step] : []));
    expect(published).toHaveLength(1);
    const kept = JSON.stringify([published[0].result, published[0].summary, published[0].errorMessage ?? "", published[0].params ?? null]);
    expect(kept).not.toContain(thumb);
    expect(kept).not.toContain(diagram);
    // 확인한 그림이 올라간 그림이다
    const sent = h.invoked.find((c) => c.cmd === "news_publish")!.args as { figures: { thumbnail: string; images: unknown[] } };
    expect(sent.figures.thumbnail).toBe(thumb);
    expect(sent.figures.images).toEqual(asked[0].figures!.images);
  });
});
