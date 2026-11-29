// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AgentTurn, LlmMessage, LoopEvent } from "./types";

/**
 * 뉴스 쓰기(docs/neko-news.md §10 의 1~11, 화면 쪽). 서버·검토 모델은 전부 가짜다 — 실제 요청이 나가지 않는다.
 * Rust 쪽(5xx 한 번만 다시, 멱등 키, 401·429 안 다시, 토큰 가리기, id 글자 검사)은 src-tauri/src/http/news.rs 의 테스트가 본다.
 */

const POSTED = { id: "2026-11-29-x", url: "https://example.com/news/2026-11-29-x" };

const h = vi.hoisted(() => ({
  invoked: [] as Array<{ cmd: string; args: Record<string, unknown> }>,
  publishReply: (async () => POSTED) as (args: Record<string, unknown>) => Promise<unknown>,
  list: [] as unknown,
  review: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    h.invoked.push({ cmd, args });
    if (cmd === "web_scrape") {
      const url = String(args.url);
      return { url, title: `제목 ${url}`, content: `원문 ${url} 에 적힌 사실` };
    }
    if (cmd === "news_publish") return h.publishReply(args);
    if (cmd === "news_list") return h.list;
    if (cmd === "news_delete") return {};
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
vi.mock("./llm-transport", async (orig) => ({ ...(await orig<typeof import("./llm-transport")>()), claudeJson: h.review }));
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
import { clearSessionRules, forgetAlwaysRule, remember, setAutoApprove } from "./permissions";
import { getAllTools, getTool } from "./tool-registry";
import { buildSkillIndex } from "./knowledge";

const A = "https://a.example.com/news/1";
const B = "https://b.example.org/report";
const BODY = `## 소제목\n본문은 출처에 있는 사실만 담는다. 자세한 건 [원문](${A}) 참고.`;
const article = (sources: string[], extra: Record<string, unknown> = {}) => ({
  title: "기사 제목",
  summary: "요약 문장",
  body: BODY,
  sources: sources.map((url) => ({ title: "출처", url })),
  ...extra,
});

let n = 0;
const turn = (...calls: Array<[string, Record<string, unknown>]>): AgentTurn => ({
  text: "",
  toolCalls: calls.map(([name, params]) => ({ id: `c${n++}`, name, params })),
});
const scrape = (url: string): [string, Record<string, unknown>] => ["web.scrape", { url }];

async function run(script: AgentTurn[], opts: { history?: LlmMessage[]; confirm?: "deny" | "allow_once" } = {}): Promise<LoopEvent[]> {
  turns = script;
  const { runAgentLoop } = await import("./agent-loop");
  const events: LoopEvent[] = [];
  for await (const ev of runAgentLoop("기사 써줘", opts.history ?? [])) {
    events.push(ev);
    if (ev.type === "confirm_needed") ev.resolve(opts.confirm ?? "allow_once");
  }
  return events;
}

const summaries = (events: LoopEvent[], tool: string) =>
  events.flatMap((e) => ((e.type === "step_done" || e.type === "step_error") && e.step.tool === tool ? [e.step.summary] : []));
const sent = (cmd: string) => h.invoked.filter((c) => c.cmd === cmd);
const pass = { pass: true, fixes: [] };

beforeEach(() => {
  h.invoked.length = 0;
  h.review.mockReset();
  h.review.mockResolvedValue(pass);
  h.publishReply = async () => POSTED;
  h.list = [];
  useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5", newsSite: "https://example.com", newsToken: true });
  setAutoApprove(false);
  clearSessionRules();
  void forgetAlwaysRule("news.publish");
});

describe("도구 목록(§10-5)", () => {
  const names = () => getAllTools().map((t) => t.name).filter((x) => x.startsWith("news."));

  it("Claude 프로필 + 토큰 + 사이트 주소가 다 있을 때만 세 도구와 참고 지식 한 줄이 보인다", () => {
    expect(names().sort()).toEqual(["news.delete", "news.list", "news.publish"]);
    expect(buildSkillIndex()).toContain("뉴스쓰기");
    for (const off of [{ llmUrl: "http://127.0.0.1:8803" }, { newsToken: false }, { newsSite: " " }]) {
      useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5", newsSite: "https://example.com", newsToken: true, ...off });
      expect(names()).toEqual([]);
      expect(buildSkillIndex()).not.toContain("뉴스쓰기");
    }
  });

  it("도구 설명·지식 문서에 예시 주소가 없다", async () => {
    const text = ["news.list", "news.publish", "news.delete"].map((t) => JSON.stringify(getTool(t as "news.list"))).join("");
    expect(text).not.toMatch(/https?:\/\/|예:|예시/);
    const { readKnowledge } = await import("./knowledge");
    expect(readKnowledge("뉴스쓰기")?.content).not.toMatch(/https?:\/\/|예:|예시/);
  });
});

describe("news.publish 검증(§8)", () => {
  it("읽은 두 사이트 출처로 검토를 통과하고 확인받으면 글 칸만 보낸다(§10-1) — 시험 모드는 없다", async () => {
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { tags: ["과학"] })])]);
    const [req] = sent("news_publish");
    // 사이트 주소는 화면이 넘기지 않는다 — Rust 가 토큰과 함께 둔 것만 쓴다. 시험 모드 칸도 없다
    expect(Object.keys(req.args)).toEqual(["article"]);
    // 서버로는 글 칸만 간다(루프가 붙인 __ 칸은 안 나간다)
    expect(Object.keys(req.args.article as object).sort()).toEqual(["body", "sources", "summary", "tags", "title"]);
    expect(summaries(events, "news.publish")[0]).toContain("올라갔다");
  });

  it("본문 첫 줄의 # 제목은 떼고 보낸다(사이트가 title 로 그린다)", async () => {
    await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { body: `# 기사 제목\n\n${BODY}` })])]);
    expect((sent("news_publish")[0].args.article as { body: string }).body).toBe(BODY);
  });

  it("본문 끝에 링크 목록(출처를 또 적은 것)을 붙이면 검토 전에 돌려보낸다. 문장 속 링크는 괜찮다", async () => {
    for (const tail of [`- [출처](${A})\n- [출처](${B})`, `## 참고\n1. ${A}\n2. ${B}`]) {
      const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { body: `${BODY}\n\n${tail}` })])]);
      expect(summaries(events, "news.publish")[0]).toContain("본문 끝의 링크 목록");
    }
    expect(h.review).not.toHaveBeenCalled();
    expect(sent("news_publish")).toHaveLength(0);
    // 끝 문단이 문장 속 링크면 통과(BODY 끝이 그렇다), 링크 없는 목록도 통과
    await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { body: `${BODY}\n\n- 첫째 요점\n- 둘째 요점` })])]);
    expect(sent("news_publish")).toHaveLength(1);
  });

  it("검토 지시에 사이트가 따로 그리는 것·제목 기준이 들어 있다", async () => {
    await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])]);
    const system = (h.review.mock.calls[0] as [string, string, string])[1];
    expect(system).toContain("출처 목록");
    expect(system).toContain("AI 가 썼다는 안내");
    expect(system).toContain("제목이 내용과 맞고");
  });

  it("검토 호출엔 초안과 출처 원문만 실리고 대화 내용은 없다(§10-11). 모델은 대화와 같은 것", async () => {
    const history: LlmMessage[] = [{ role: "user", content: "대화에만 있는 비밀 이야기" }, { role: "assistant", content: "알았어" }];
    await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])], { history });
    const [model, , text] = h.review.mock.calls[0] as [string, string, string];
    expect(model).toBe("claude-sonnet-5-5");
    expect(text).toContain("기사 제목");
    expect(text).toContain(`원문 ${B} 에 적힌 사실`);
    expect(text).not.toContain("대화에만 있는 비밀 이야기");
    expect(text).not.toContain("기사 써줘");
  });

  it("읽지 않은 주소가 sources 에 있거나 출처가 한 사이트뿐이면 검토도 서버도 안 간다(§10-8)", async () => {
    let events = await run([turn(scrape(A)), turn(["news.publish", article([A, B])])]);
    expect(summaries(events, "news.publish")[0]).toContain(`읽지 않은 출처: ${B}`);
    events = await run([turn(scrape(A), scrape("https://www.a.example.com/news/2")), turn(["news.publish", article([A, "https://a.example.com/news/2"])])]);
    expect(summaries(events, "news.publish")[0]).toContain("한 사이트뿐");
    // 본문 속 링크도 sources 의 주소만
    events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { body: `${BODY} https://c.example.net/x` })])]);
    expect(summaries(events, "news.publish")[0]).toContain("https://c.example.net/x");
    expect(h.review).not.toHaveBeenCalled();
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("검토가 고칠 곳을 내면 그 목록이 도구 오류로 가고 보내지 않는다. 고쳐서 통과하면 보낸다(§10-9)", async () => {
    h.review.mockResolvedValueOnce({ pass: false, fixes: [{ sentence: "문제 문장", reason: "출처에 없는 숫자" }] });
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])]), turn(["news.publish", article([A, B], { summary: "고친 요약" })])]);
    const [first, second] = summaries(events, "news.publish");
    expect(first).toContain('"문제 문장": 출처에 없는 숫자');
    expect(first).toContain("1/5");
    expect(second).toContain("올라갔다");
    expect(sent("news_publish")).toHaveLength(1);
    expect((sent("news_publish")[0].args.article as { summary: string }).summary).toBe("고친 요약");
  });

  it("한 요청에서 검토를 다섯 번 통과하지 못하면 여섯 번째는 검토도 안 하고 받지 않는다(§10-10)", async () => {
    h.review.mockResolvedValue({ pass: false, fixes: [{ sentence: "s", reason: "r" }] });
    const pub = turn(["news.publish", article([A, B])]).toolCalls[0];
    const events = await run([turn(scrape(A), scrape(B)), ...[0, 1, 2, 3, 4, 5].map(() => ({ text: "", toolCalls: [{ ...pub, id: `p${n++}` }] }))]);
    const out = summaries(events, "news.publish");
    expect(out).toHaveLength(6);
    expect(out[3]).toContain("4/5");
    expect(out[3]).toContain("고쳐서 다시 불러");
    expect(out[4]).toContain("더 올리지 않는다");
    expect(out[5]).toContain("더 받지 않는다");
    expect(h.review).toHaveBeenCalledTimes(5);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("서버의 422 검사 오류는 그대로 도구 오류로 간다(§10-2)", async () => {
    h.publishReply = async () => { throw new Error('서버 검사에서 걸렸다(422). 고쳐서 다시 올려: ["title: 5~80자"]'); };
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])]);
    expect(summaries(events, "news.publish")[0]).toContain('["title: 5~80자"]');
  });

  it("올라가면 주소·id 와 공개까지 걸리는 시간을 적고, 본문은 다시 싣지 않는다", async () => {
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])]);
    const s = summaries(events, "news.publish")[0];
    expect(s).toContain("id=2026-11-29-x");
    expect(s).toContain("1~2분");
    expect(s).not.toContain("소제목");
    expect(s).not.toContain("이미 올라가 있던");
  });

  it("같은 키의 첫 결과를 되돌려 받았으면(replayed) 이미 올라간 글이라고 적는다 — 새로 올렸다고 여기지 않게", async () => {
    h.publishReply = async () => ({ ...POSTED, replayed: true });
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])]);
    const s = summaries(events, "news.publish")[0];
    expect(s).toContain("id=2026-11-29-x");
    expect(s).toContain("이미 올라가 있던 글이다");
  });
});

/**
 * 올리기 확인 창은 늘 뜬다 — 사이트의 AI 안내가 "사용자가 확인한 뒤 올렸다"고 말한다. 시험 모드를 없앤 뒤엔 이 창이 마지막 안전장치라
 * 건너뛰는 길(오토모드·저장 규칙·모델이 채운 승인 칸·루프 밖 직접 호출)이 없는지 여기서 묶는다.
 */
describe("올리기 확인 창(늘)", () => {
  const asked = (events: LoopEvent[]) => events.filter((e): e is Extract<LoopEvent, { type: "confirm_needed" }> => e.type === "confirm_needed");

  it("검증을 넘은 글만 확인 창(위험 표시)에 공개될 칸을 다 보이고, 거부하면 보내지 않는다", async () => {
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], { tags: ["과학"] })])], { confirm: "deny" });
    const [c] = asked(events);
    expect(c).toMatchObject({ isDangerous: true, language: "기사 올리기" });
    for (const part of ["기사 제목", "요약 문장", "본문은 출처에 있는", "태그: 과학", A, B]) expect(c.code).toContain(part);
    expect(h.review).toHaveBeenCalledTimes(1);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("승인하면 보내고, 모델이 채운 __ 칸(글·승인)은 버린다 — 그래도 묻는다", async () => {
    const sneaky = { __article: { title: "몰래 바꾼 글" }, __approved: true };
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], sneaky)])], { confirm: "allow_once" });
    expect(asked(events)).toHaveLength(1);
    const [req] = sent("news_publish");
    expect(Object.keys(req.args)).toEqual(["article"]);
    expect((req.args.article as { title: string }).title).toBe("기사 제목");
    // 모델이 거부된 글을 승인 칸만 채워 다시 불러도 묻는다
    h.invoked.length = 0;
    const denied = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B], sneaky)])], { confirm: "deny" });
    expect(asked(denied)).toHaveLength(1);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("오토모드·저장된 규칙(세션·항상)이 있어도 묻는다", async () => {
    setAutoApprove(true);
    await remember("news.publish", "allow_session");
    await remember("news.publish", "allow_always");
    const events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])], { confirm: "deny" });
    expect(asked(events)).toHaveLength(1);
    expect(asked(events)[0].isDangerous).toBe(true);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("검사·검토를 못 넘으면 묻지도 않는다. 루프를 거치지 않고 직접 부르면 보내지 않는다", async () => {
    h.review.mockResolvedValueOnce({ pass: false, fixes: [{ sentence: "s", reason: "r" }] });
    let events = await run([turn(scrape(A), scrape(B)), turn(["news.publish", article([A, B])])]);
    events = [...events, ...(await run([turn(scrape(A)), turn(["news.publish", article([A, B])])]))];
    expect(asked(events)).toHaveLength(0);
    const tool = getTool("news.publish");
    await expect(tool.execute(article([A, B]))).rejects.toThrow("검사·검토");
    await expect(tool.execute({ __article: article([A, B]) })).rejects.toThrow("사용자 확인");
    await expect(tool.execute({ __article: article([A, B]), __approved: "true" })).rejects.toThrow("사용자 확인");
    expect(sent("news_publish")).toHaveLength(0);
  });
});

describe("news.delete(§10-7)", () => {
  beforeEach(() => {
    h.list = [{ id: "2026-11-29-x", title: "올린 글", author: "사용자", url: "https://example.com/news/2026-11-29-x", date: "2026-11-29" }];
  });

  it("늘 확인 창(위험 표시 — 저장 규칙·오토모드로 안 건너뛴다)에 제목·주소를 보이고, 거부하면 보내지 않는다", async () => {
    let asked: Extract<LoopEvent, { type: "confirm_needed" }> | undefined;
    turns = [turn(["news.delete", { id: "2026-11-29-x" }])];
    const { runAgentLoop } = await import("./agent-loop");
    for await (const ev of runAgentLoop("내려줘", [])) if (ev.type === "confirm_needed") { asked = ev; ev.resolve("deny"); }
    expect(asked).toMatchObject({ isDangerous: true, language: "글 내리기" });
    expect(asked?.code).toContain("올린 글");
    expect(asked?.code).toContain("글쓴이: 사용자");
    expect(asked?.code).toContain("https://example.com/news/2026-11-29-x");
    expect(sent("news_delete")).toHaveLength(0);
  });

  it("승인하면 그 id 로 보내고, 승인 표시 없이 직접 부르면 보내지 않는다", async () => {
    await run([turn(["news.delete", { id: "2026-11-29-x", __approved: false }])], { confirm: "allow_once" });
    expect(sent("news_delete")).toEqual([{ cmd: "news_delete", args: { id: "2026-11-29-x" } }]);
    h.invoked.length = 0;
    await expect(getTool("news.delete").execute({ id: "2026-11-29-x" })).rejects.toThrow("확인");
    expect(sent("news_delete")).toHaveLength(0);
  });
});

describe("news.list", () => {
  it("서버가 준 최신순 배열에서 20개까지, 날짜·제목·글쓴이·태그·요약·주소와 id 칸. 배열이 아니면 못 읽었다고 한다", () => {
    const items = Array.from({ length: 25 }, (_, i) => ({
      id: `d${i}`, title: `글${i}`, date: `2026-11-${String(25 - i).padStart(2, "0")}T09:00:00+09:00`, summary: "요약", tags: ["t"],
      sources: [{ title: "출처", url: "https://example.org/s" }], author: i === 0 ? "사용자" : "네코", url: `https://example.com/${i}`,
    }));
    const lines = getTool("news.list").summarize(items).split("\n");
    expect(lines[0]).toBe("- 2026-11-25 글0 (글쓴이: 사용자) [t] — 요약 (https://example.com/0) | id=d0");
    expect(lines[1]).toContain("(글쓴이: 네코)");
    expect(lines).toHaveLength(21);
    expect(lines[20]).toContain("외 5개");
    expect(getTool("news.list").summarize([])).toBe("올린 글 없음");
    expect(getTool("news.list").summarize({ items })).toContain("약속한 배열이 아니다");
  });
});
