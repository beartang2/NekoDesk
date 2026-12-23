// @vitest-environment jsdom

import { describe, it, expect, vi } from "vitest";

vi.mock("../api/tauri", () => ({
  conversationApi: { save: vi.fn(), load: vi.fn(), delete: vi.fn() },
}));
vi.mock("../agent/agent-loop", () => ({ runAgentLoop: vi.fn() }));
vi.mock("../lib/notify", () => ({ notifyIfAway: vi.fn(), toNotificationBody: (s: string) => s }));

import { buildHistory, cleanAnswer, modelSwitches, needsCompaction, parseMeta, serializeAttachments, serializeMeta, splitAttachmentSection } from "./useAgentLoop";
import type { AgentStep } from "../agent/types";
import type { AttachedFile } from "./useAgentLoop";

const image = (name: string, bytes: number): AttachedFile => ({
  name,
  content: "",
  dataUrl: "data:image/png;base64," + "A".repeat(bytes),
  size: bytes,
  type: "image/png",
});

describe("serializeAttachments", () => {
  it("첨부가 없으면 저장할 것도 없다", () => {
    expect(serializeAttachments([])).toBeUndefined();
  });

  it("이미지 데이터를 함께 저장한다 — 껐다 켜도 미리보기가 남게", () => {
    const parsed = JSON.parse(serializeAttachments([image("cat.png", 10)])!);
    expect(parsed[0]).toMatchObject({ name: "cat.png", type: "image/png" });
    expect(parsed[0].dataUrl).toContain("data:image/png");
  });

  it("텍스트 파일 내용은 첨부에 저장한다 — 메시지 본문은 보낸 글 그대로다", () => {
    const file: AttachedFile = { name: "a.ts", content: "const x = 1;", size: 12, type: "text/plain" };
    const parsed = JSON.parse(serializeAttachments([file])!);
    expect(parsed[0].content).toBe("const x = 1;");
    expect(parsed[0].name).toBe("a.ts");
  });

  it("너무 큰 이미지는 미리보기 없이 카드로만 남긴다", () => {
    const parsed = JSON.parse(serializeAttachments([image("huge.png", 3_000_000), image("small.png", 10)])!);
    expect(parsed[0].dataUrl).toBeUndefined();
    expect(parsed[0].name).toBe("huge.png");
    expect(parsed[1].dataUrl).toBeTruthy();
  });

  it("여러 장이 합쳐서 한도를 넘으면 앞의 것부터 담는다", () => {
    const parsed = JSON.parse(serializeAttachments([image("a.png", 1_500_000), image("b.png", 1_500_000)])!);
    expect(parsed[0].dataUrl).toBeTruthy();
    expect(parsed[1].dataUrl).toBeUndefined();
  });
});

describe("serializeMeta", () => {
  const step = (over: Partial<AgentStep> = {}): AgentStep => ({
    id: 1,
    thought: "찾아볼게",
    tool: "web.search",
    params: { query: "aula f87" },
    result: [{ title: "AULA", url: "https://x", snippet: "드라이버" }],
    summary: "- AULA (https://x): 드라이버",
    status: "done",
    ...over,
  });

  it("남길 게 없으면 저장하지 않는다", () => {
    expect(serializeMeta({ steps: [] })).toBeUndefined();
  });

  it("도구 기록이 다시 열어도 그대로 돌아온다", () => {
    const back = parseMeta(serializeMeta({ steps: [step()], tokensPerSecond: 24.5 }));
    expect(back.steps?.[0]).toMatchObject({ tool: "web.search", params: { query: "aula f87" }, status: "done" });
    expect(back.tokensPerSecond).toBe(24.5);
  });

  it("긴 결과는 잘라서 넣는다 — 긁은 웹 페이지를 통째로 담지 않는다", () => {
    const back = parseMeta(serializeMeta({ steps: [step({ result: "가".repeat(50_000) })] }));
    expect(String(back.steps?.[0].result).length).toBeLessThan(2100);
  });

  it("중단돼 실행 중으로 남은 스텝은 멈춘 것으로 저장한다 — 다시 열면 영원히 돈다", () => {
    const back = parseMeta(serializeMeta({ steps: [step({ status: "running" })] }));
    expect(back.steps?.[0]).toMatchObject({ status: "error", errorMessage: "중단됨" });
  });

  it("그림 제목은 그림과 같은 차례로 저장한다 — 너무 커서 뺀 그림의 제목도 같이 빠진다. 제목이 하나도 없으면 칸이 없다", () => {
    const small = "data:image/png;base64,AAAA", big = `data:image/png;base64,${"A".repeat(2_000_001)}`;
    const back = parseMeta(serializeMeta({ images: [big, small], imageTitles: ["큰 그림", "작은 그림"] }));
    expect(back.images).toEqual([small]);
    expect(back.imageTitles).toEqual(["작은 그림"]);
    expect(parseMeta(serializeMeta({ images: [small], imageTitles: [""] })).imageTitles).toBeUndefined();
  });

  it("깨진 JSON 은 빈 값으로 읽는다", () => {
    expect(parseMeta("{broken")).toEqual({});
    expect(parseMeta(null)).toEqual({});
  });
});

describe("cleanAnswer", () => {
  it("모델이 쓴 <mark> 는 굵게로 바꾸고, 짝 없는 태그는 지운다", () => {
    // 화면은 HTML 을 안 그려서 태그가 글자로 보였다.
    expect(cleanAnswer("<mark>기억 저장: </mark>\n- 이름: 다희")).toBe("**기억 저장:**\n- 이름: 다희");
    expect(cleanAnswer("강조 <mark>끝 없음")).toBe("강조 끝 없음");
  });

  it("끊김 안내는 본문이 아니라 메타에 저장돼 다시 열어도 보인다", () => {
    expect(serializeMeta({ notice: "같은 말이 반복돼서 끊었어" })).toContain("notice");
    expect(parseMeta(serializeMeta({ notice: "x" })).notice).toBe("x");
  });
});

describe("splitAttachmentSection", () => {
  const img: AttachedFile = { name: "화면 캡처.jpg", content: "", size: 10, type: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA" };
  const ts: AttachedFile = { name: "a.ts", content: "", size: 30, type: "text/plain" };
  const md: AttachedFile = { name: "b.md", content: "", size: 30, type: "text/markdown" };

  it("예전 저장분의 첨부 목록을 떼어 낸다", () => {
    const saved = "무슨 내용이 써있는거야?\n\n---\n첨부 파일:\n\n**화면 캡처.jpg** (이미지)";
    expect(splitAttachmentSection(saved, [img])).toEqual({ content: "무슨 내용이 써있는거야?", files: [img] });
  });

  it("목록에만 있던 텍스트 파일 내용을 첨부로 되돌린다 — 안의 코드 울타리도 그대로", () => {
    const saved =
      "봐줘\n\n---\n첨부 파일:\n\n**a.ts**\n```ts\nconst a = 1;\n```\n\n**b.md**\n```md\n# 제목\n```js\nx()\n```\n끝\n```";
    const { content, files } = splitAttachmentSection(saved, [ts, md]);
    expect(content).toBe("봐줘");
    expect(files![0].content).toBe("const a = 1;");
    expect(files![1].content).toBe("# 제목\n```js\nx()\n```\n끝");
  });

  it("글 없이 첨부만 보낸 것도", () => {
    expect(splitAttachmentSection("첨부 파일:\n\n**화면 캡처.jpg** (이미지)", [img]).content).toBe("");
  });

  it("새 방식 저장분과 첨부 없는 메시지는 그대로", () => {
    expect(splitAttachmentSection("그냥 글", [img])).toEqual({ content: "그냥 글", files: [img] });
    expect(splitAttachmentSection("---\n첨부 파일:\n\n가짜", undefined).content).toBe("---\n첨부 파일:\n\n가짜");
  });
});

describe("buildHistory", () => {
  it("마지막 자동 요약 앞 대화는 그 요약으로 대신 싣는다 — 저장했다 다시 열어도", () => {
    const msg = (id: string, role: "user" | "assistant", content: string) => ({ id, role, content, time: "" });
    const marker = { ...msg("s", "assistant", "고양이 그림 얘기를 했다"), ...parseMeta(serializeMeta({ compacted: true })) };
    const out = buildHistory([msg("1", "user", "옛날 말"), msg("2", "assistant", "옛날 답"), marker, msg("3", "user", "새 말"), msg("4", "assistant", "새 답")]);
    expect(out.map((m) => m.content)).toEqual(["[이전 대화 요약]\n고양이 그림 얘기를 했다", "알겠어, 이전 내용 참고할게.", "새 말", "새 답"]);
    expect(out[0].role).toBe("user");
  });

  it("자동 요약은 기록이 예산의 80% 를 넘을 때만 한다", () => {
    const history = [{ role: "user" as const, content: "가".repeat(400) }];
    expect(needsCompaction(history, 100_000)).toBe(false);
    expect(needsCompaction(history, 10)).toBe(true);
    // 지난 답의 도구 결과도 같이 실리니 같이 센다
    const ran = { text: "", calls: [{ call: { id: "p", name: "web.search", params: {} }, step: { summary: "가".repeat(4000) } as AgentStep }] };
    expect(needsCompaction([{ role: "assistant", content: "짧은 답", ran }], 1000)).toBe(true);
    expect(needsCompaction([{ role: "assistant", content: "짧은 답" }], 1000)).toBe(false);
  });

  it("말풍선이 줄인 글 대신 모델이 받은 글을 싣는다 — 다시 열어도", () => {
    const full = "a".repeat(800);
    const prompt = parseMeta(serializeMeta({ label: "번역", prompt: full })).prompt;
    const [m] = buildHistory([{ id: "1", role: "user", content: "a…", time: "", label: "번역", prompt }]);
    expect(m.content).toBe(`[번역]\n${full}`);
  });

  it("답 글 뒤에 실제로 쓴 도구를 적는다 — 다음 요청에서 제가 한 일을 부정하지 않게", () => {
    const step = (tool: string, status: AgentStep["status"]) => ({ tool, status }) as AgentStep;
    const [m] = buildHistory([{
      id: "1", role: "assistant", content: "곰을 그렸어", time: "",
      steps: [step("skill.read", "done"), step("code.exec", "error"), step("code.exec", "done"), step("web.search", "error")],
    }]);
    expect(m.content).toBe("곰을 그렸어\n\n(도구 사용: skill.read, code.exec, web.search 실패)");
    expect(buildHistory([{ id: "2", role: "assistant", content: "", time: "", steps: [step("todo.list", "done")] }])[0].content)
      .toBe("(도구 사용: todo.list)");
  });

  it("도구를 쓴 답엔 실제 호출과 결과를 저장 길이만큼 단다 — 자동 힌트는 빼고, id 는 요청마다 같게", () => {
    const steps = [
      { id: 1, thought: "", tool: "web.search", params: { query: "Java4Shell" }, result: [], summary: "검색 결과 3개\n1. …", status: "done" },
      { id: 2, thought: "", tool: "code.exec", params: {}, result: null, summary: "오류: 없음\n\n[자동 힌트] web.search로 이 오류의 해결책을 찾아 재시도하세요.", status: "error", errorMessage: "없음" },
      { id: 3, thought: "", tool: "web.scrape", params: {}, result: null, summary: "", status: "error", errorMessage: "중단됨" },
    ] as AgentStep[];
    const msgs = [{ id: "u", role: "user" as const, content: "찾아 줘", time: "" }, { id: "a-1", role: "assistant" as const, content: "이런 거야", time: "", steps }];
    const [u, a] = buildHistory(msgs);
    expect(u.ran).toBeUndefined();
    expect(a.content).toBe("이런 거야\n\n(도구 사용: web.search, code.exec 실패, web.scrape 실패)");
    expect(a.ran?.text).toBe("이런 거야");
    expect(a.ran?.calls.map((c) => [c.call.id, c.call.name, c.step.summary])).toEqual([
      ["past_a-1_0", "web.search", "검색 결과 3개\n1. …"],
      ["past_a-1_1", "code.exec", "오류: 없음"],
      ["past_a-1_2", "web.scrape", "중단됨"],
    ]);
    expect(a.ran?.calls[0].call.params).toEqual({ query: "Java4Shell" });
    // 첫 줄만 실으니 검색 정리·출처로 쓴 말의 근거가 안 보여 "거짓말이었다" 고 했다(0.1.28) — 저장되는 2000자까지.
    // 웹 검색 정리는 통째로(0.1.35 — 2000자에서 잘린 뒤쪽 항목을 "검색 결과에 없던 내용" 이라며 철회했다)
    const longSummary = `정리 ${"가".repeat(3000)}\n\n출처:\n- 제목 (https://a.example)`;
    const long = buildHistory([{ ...msgs[1], steps: [{ ...steps[0], summary: longSummary }, { ...steps[2], status: "done", summary: longSummary }] }])[0].ran!;
    expect(long.calls[0].step.summary).toBe(longSummary);
    expect(long.calls[1].step.summary.startsWith(`정리 ${"가".repeat(1990)}`)).toBe(true);
    // 잘린 표시는 "뒤쪽은 저장되지 않아 안 보일 뿐 그때 결과엔 있었다" 로(0.1.36). 옛 대화에 저장된 "… (N자 생략)" 도 같이 바뀐다
    expect(long.calls[1].step.summary).toMatch(/…\n\[그때는 끝까지 보였다 — 뒤쪽 \d+자는 저장되지 않아 지금 안 보이고, 무엇이 있었는지는 이 기록으로 알 수 없다\(다시 보려면 그 도구를 다시 부른다\)\]$/);
    const old = buildHistory([{ ...msgs[1], steps: [{ ...steps[2], status: "done", summary: "앞쪽 글… (1234자 생략)" }] }])[0].ran!;
    expect(old.calls[0].step.summary).toBe("앞쪽 글…\n[그때는 끝까지 보였다 — 뒤쪽 1234자는 저장되지 않아 지금 안 보이고, 무엇이 있었는지는 이 기록으로 알 수 없다(다시 보려면 그 도구를 다시 부른다)]");
    expect(buildHistory(msgs)[1].ran).toEqual(a.ran);
  });
  it("모델이 바뀐 답 앞의 질문에 새 모델 이름을 단다 — 이름 없는 예전 답은 비교하지 않는다", () => {
    const u = (id: string) => ({ id, role: "user" as const, content: "", time: "" });
    const a = (id: string, model?: string) => ({ id, role: "assistant" as const, content: "", time: "", model });
    const at = modelSwitches([
      a("old"), u("q1"), a("r1", "Haiku"), u("q2"), u("q2b"), a("r2", "Sonnet"), u("q3"), a("r3", "Sonnet"),
    ]);
    expect([...at]).toEqual([["q2", "Sonnet"]]);
    expect(parseMeta(serializeMeta({ model: "Sonnet" })).model).toBe("Sonnet");
    // 산책 선물 끝말잇기 첫 낱말도 메시지와 같이 저장·동기화된다(다른 기기에서 답해도 이어지게)
    expect(parseMeta(serializeMeta({ offer: { game: "wordchain", word: "사과", at: 5 } })).offer).toEqual({ game: "wordchain", word: "사과", at: 5 });
  });
});
