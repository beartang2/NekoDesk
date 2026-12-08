// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTurn, LoopEvent } from "./types";

/**
 * 뉴스 그림(docs/neko-news.md §12.11 의 5·6·10~14, 화면 쪽). 서버·검토 모델·굽기(캔버스)는 전부 가짜다 — 실제 요청이 나가지 않는다.
 * 허용 목록·크기는 src/lib/newsFigure.test.ts, 이름·미리 확인·bad_image 는 src-tauri/src/http/news.rs 의 테스트가 본다.
 */
const POSTED = { id: "2026-12-04-x", url: "https://example.com/news/2026-12-04-x" };
const PNG = (seed: string) => `data:image/png;base64,${btoa(`png-${seed}`)}`;

const h = vi.hoisted(() => ({
  invoked: [] as Array<{ cmd: string; args: Record<string, unknown> }>,
  review: vi.fn(),
  bake: vi.fn(),
  check: (async () => ({ names: {} })) as (args: Record<string, unknown>) => Promise<unknown>,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    h.invoked.push({ cmd, args });
    if (cmd === "web_scrape") return { url: String(args.url), title: "제목", content: `원문 ${String(args.url)} 에 적힌 사실` };
    if (cmd === "news_check") return h.check(args);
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
vi.mock("./llm-transport", async (orig) => ({ ...(await orig<typeof import("./llm-transport")>()), claudeJson: h.review }));
vi.mock("../lib/newsFigure", async (orig) => ({ ...(await orig<typeof import("../lib/newsFigure")>()), bakeFigure: h.bake }));
vi.mock("../lib/image", () => ({ rasterizeForLlm: vi.fn(async (url: string) => url), resizeImageForLlm: vi.fn() }));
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
import { clearSessionRules, forgetAlwaysRule, setAutoApprove } from "./permissions";
import { getAllTools, getTool } from "./tool-registry";
import { articleOf, checkSources, type ReadPages } from "./news";
import { FIGURE_GATE, MAX_BAKES, MAX_BODY_FIGURES, figureScope, newFigures, type NewsFigures } from "./newsFigures";

const A = "https://a.example.com/news/1";
const B = "https://b.example.org/report";
const TEXT = `## 소제목\n본문은 출처에 있는 사실만 담는다. 자세한 건 [원문](${A}) 참고.`;
const THUMB = `<svg viewBox="0 0 1200 630"><rect width="600" height="300" fill="#345"/></svg>`;
const DIAGRAM = `<svg viewBox="0 0 1200 600"><rect x="40" y="40" width="300" height="120"/><text x="60" y="110" font-size="40">그림 속 낱말</text></svg>`;
const article = (extra: Record<string, unknown> = {}) => ({
  title: "기사 제목",
  summary: "요약 문장",
  body: TEXT,
  sources: [A, B].map((url) => ({ title: "출처", url })),
  ...extra,
});

let n = 0;
const turn = (...calls: Array<[string, Record<string, unknown>]>): AgentTurn => ({
  text: "",
  toolCalls: calls.map(([name, params]) => ({ id: `f${n++}`, name, params })),
});
const read = turn(["web.scrape", { url: A }], ["web.scrape", { url: B }]);
const figure = (kind: string, svg: string): [string, Record<string, unknown>] => ["news.figure", { kind, svg }];

async function run(script: AgentTurn[], confirm: "deny" | "allow_once" = "allow_once"): Promise<LoopEvent[]> {
  turns = script;
  const { runAgentLoop } = await import("./agent-loop");
  const events: LoopEvent[] = [];
  for await (const ev of runAgentLoop("기사 써줘", [{ role: "user", content: "대화에만 있는 이야기" }, { role: "assistant", content: "알았어" }])) {
    events.push(ev);
    if (ev.type === "confirm_needed") ev.resolve(confirm);
  }
  return events;
}
const steps = (events: LoopEvent[], tool: string) =>
  events.flatMap((e) => ((e.type === "step_done" || e.type === "step_error") && e.step.tool === tool ? [e.step] : []));
const sent = (cmd: string) => h.invoked.filter((c) => c.cmd === cmd);
const names = () => getAllTools().map((t) => t.name).filter((x) => x.startsWith("news."));

beforeEach(() => {
  h.invoked.length = 0;
  h.review.mockReset();
  h.review.mockResolvedValue({ pass: true, fixes: [] });
  h.bake.mockReset();
  h.bake.mockImplementation(async (svg: string) => PNG(String(svg.length)));
  h.check = async () => ({ names: {} });
  useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5", newsSite: "https://example.com", newsToken: true, nekoName: "보리" });
  setAutoApprove(false);
  clearSessionRules();
  void forgetAlwaysRule("news.publish");
});
afterEach(() => {
  FIGURE_GATE.confirmShowsFigures = true;
});

it("문법 원칙: 요점·핵심 숫자·주의할 점을 드문드문 눈에 띄게 — 쓰지 말라는 말로 읽히지 않게, 본보기·개수 규칙 없이(폰도 같은 문서다)", async () => {
  const { readKnowledge } = await import("./knowledge");
  const doc = readKnowledge("뉴스쓰기")?.content ?? "";
  const rule = doc.slice(doc.indexOf("## 문법")).split("\n")[1];
  for (const must of ["요점", "핵심이 되는 숫자", "주의할 점", "눈에 띄게", "드문드문", "꾸미려고 쓰지 않는다"]) expect(rule).toContain(must);
  expect(rule).not.toMatch(/꼭 필요한|도움이 될 때만|예:|예시|\d/);
});

it("스위치는 켜져 있다(사용자 결정 2026-12-04) — 맥은 썸네일과 본문 그림, 폰은 썸네일만(2026-12-06)", () => {
  expect(FIGURE_GATE.confirmShowsFigures).toBe(true);
  expect(figureScope(false)).toBe("full");
  expect(figureScope(true)).toBe("thumb");
  expect(names().sort()).toEqual(["news.delete", "news.figure", "news.list", "news.publish"]);
});

it("캐시를 고친 꼴(CACHE.on): 검토에 출처를 앞에 따로 넘긴다 — 다시 검토할 때 캐시에서 읽게. 꺼져 있으면 지금까지와 같은 호출이다", async () => {
  const { CACHE } = await import("./claude-messages");
  const shipped = CACHE.on;
  try {
    CACHE.on = false;
    await run([read, turn(figure("thumbnail", THUMB)), turn(["news.publish", article({ thumbnail: 1 })])]);
    const off = h.review.mock.calls[0] as unknown[];
    expect(off).toHaveLength(6);
    expect(String(off[2])).toContain("<source n=\"1\"");
    h.review.mockClear();
    CACHE.on = true;
    await run([read, turn(figure("thumbnail", THUMB)), turn(["news.publish", article({ thumbnail: 1 })])]);
    const on = h.review.mock.calls[0] as unknown[];
    expect(String(on[2])).toMatch(/^<draft>[\s\S]*<\/figure>$/);
    expect(String(on[2])).not.toContain("<source");
    expect(String(on[6])).toMatch(/^<source n="1"[\s\S]*<\/source>$/);
    expect(`${String(on[2])}\n\n${String(on[6])}`).toBe(String(off[2]));
  } finally {
    CACHE.on = shipped;
  }
});

describe("스위치가 꺼져 있을 때", () => {
  beforeEach(() => {
    FIGURE_GATE.confirmShowsFigures = false;
  });

  it("꺼지면 어디서도 안 열린다", () => {
    expect(figureScope(false)).toBe("off");
    expect(figureScope(true)).toBe("off");
  });

  it("news.figure 가 모델에게 안 보이고, news.publish 설명도 지금까지와 같다", () => {
    expect(names().sort()).toEqual(["news.delete", "news.list", "news.publish"]);
    const publish = getAllTools().find((t) => t.name === "news.publish")!;
    expect(Object.keys(publish.params.properties)).not.toContain("thumbnail");
    expect(publish.params.properties["body"].description).toContain("이미지 없이");
  });

  it("모델이 이름을 알고 불러도 굽지 않고, 그림을 가리킨 글은 검토도 서버도 안 간다", async () => {
    const body = `${TEXT}\n\n![그림 설명](#1)`;
    const events = await run([read, turn(figure("body", DIAGRAM)), turn(["news.publish", article({ body, thumbnail: 1 })])]);
    expect(steps(events, "news.figure")[0].summary).toContain("구울 수 없다");
    expect(h.bake).not.toHaveBeenCalled();
    expect(steps(events, "news.publish")[0].summary).toContain("본문에 이미지를 넣지 않는다");
    expect(h.review).not.toHaveBeenCalled();
    expect(sent("news_check")).toHaveLength(0);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("그림 없는 글: 검토·올리기는 지금까지와 같고, 확인 창 앞에서 같은 글로 미리 확인을 거친다(그림 칸 없이)", async () => {
    const order: string[] = [];
    h.check = async () => { order.push("check"); return { names: {} }; };
    turns = [read, turn(["news.publish", article()])];
    const { runAgentLoop } = await import("./agent-loop");
    for await (const ev of runAgentLoop("기사 써줘", [])) {
      if (ev.type === "confirm_needed") { order.push("confirm"); ev.resolve("allow_once"); }
    }
    // 검토는 그림 없이: 그림 칸은 비고, 출처 원문은 따로(캐시 — docs/claude-cache.md §0)
    const call = h.review.mock.calls[0] as unknown[];
    expect(call[5]).toEqual([]);
    expect(String(call[6])).toMatch(/^<source n="1"/);
    expect(order).toEqual(["check", "confirm"]);
    expect(Object.keys(sent("news_check")[0].args)).toEqual(["article"]);
    expect(Object.keys(sent("news_publish")[0].args)).toEqual(["article"]);
    expect(sent("news_check")[0].args["article"]).toEqual(sent("news_publish")[0].args["article"]); // 서명까지 붙은 같은 글
  });

  it("그림 없는 글: 미리 확인에서 서버가 거절하면(한도·주소 겹침·검사) 확인 창이 안 뜨고 까닭이 모델에게 간다", async () => {
    h.check = async () => { throw new Error("하루에 올릴 수 있는 글 수를 다 써서 이 글은 올리지 않았다(429). 다시 시도하지 말고 사용자에게 그렇게 알려."); };
    const events = await run([read, turn(["news.publish", article()])]);
    expect(events.some((e) => e.type === "confirm_needed")).toBe(false);
    expect(steps(events, "news.publish")[0].summary).toContain("429");
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("그림 없는 글: 서버 문제로 미리 확인을 못 했으면(Rust 가 skipped 로 답한다) 막지 않고 확인 창으로 간다", async () => {
    h.check = async () => ({ skipped: true });
    const events = await run([read, turn(["news.publish", article()])]);
    expect(events.some((e) => e.type === "confirm_needed")).toBe(true);
    expect(sent("news_publish")).toHaveLength(1);
  });

  it("스위치를 켜면 폰은 썸네일만 연다", () => {
    FIGURE_GATE.confirmShowsFigures = true;
    expect(figureScope(true)).toBe("thumb");
    expect(figureScope(false)).toBe("full");
  });
});

describe("그림 기능이 열렸을 때", () => {
  beforeEach(() => {
    FIGURE_GATE.confirmShowsFigures = true;
  });

  it("도구가 보이고 설명에는 규격만 있다 — 본보기 그림·주소가 없다", () => {
    expect(names().sort()).toEqual(["news.delete", "news.figure", "news.list", "news.publish"]);
    const publish = getAllTools().find((t) => t.name === "news.publish")!;
    expect(publish.params.properties["thumbnail"].type).toBe("number");
    expect(publish.params.properties["body"].description).toContain("](#번호)");
    const text = JSON.stringify([getTool("news.figure"), publish]);
    expect(text).not.toMatch(/https?:\/\/|예:|예시|<svg|<rect/);
    expect(text).toContain("0 0 1200 630");
  });

  it("내리기 결과: 그림 든 글이 생긴 뒤에는 본문 그림이 사이트에 남는다고 알린다(닫혀 있는 동안은 지금까지의 글 그대로)", () => {
    const said = () => getTool("news.delete")!.summarize({});
    expect(said()).toContain("본문 그림 파일은 사이트에 남아");
    FIGURE_GATE.confirmShowsFigures = false;
    expect(said()).toBe("내렸다. 사이트에서 사라지기까지 1~2분 걸린다.");
  });

  it("지식 문서에 그림 원칙이 있고 본보기가 없다", async () => {
    const { readKnowledge } = await import("./knowledge");
    const doc = readKnowledge("뉴스쓰기")?.content ?? "";
    const part = doc.slice(doc.indexOf("## 그림"), doc.indexOf("## 올린 뒤"));
    for (const must of ["news.figure 도구가 있을 때만", "직접 그린 그림만", "장면이 보이게", "짐작할 수 있게", "가로 72~1128 안", "수치 도표", "읽은 자료에 있는 것만", "옮겨 그리지 않는다", "](#번호)", "썸네일은 글마다", "다시 굽는다"]) expect(part).toContain(must);
    expect(part).not.toMatch(/https?:\/\/|예:|예시|<svg|<rect/);
  });

  it("구운 그림을 번호로 가리킨 글: 검토에 그림 글자·그림 설명·구운 그림이 실리고, 미리 확인을 넘은 뒤 확인 창 → 그림과 함께 올라간다", async () => {
    const body = `${TEXT}\n\n![무엇이 무엇으로 이어지는지 보인다](#2)\n\n끝 문단.`;
    const order: string[] = [];
    h.check = async () => { order.push("check"); return { names: { "2": "/news-images/img-0123456789abcdef-1200x600.png" } }; };
    turns = [];
    const events: LoopEvent[] = [];
    const { runAgentLoop } = await import("./agent-loop");
    turns = [read, turn(figure("thumbnail", THUMB)), turn(figure("body", DIAGRAM)), turn(["news.publish", article({ body, thumbnail: 1 })])];
    for await (const ev of runAgentLoop("기사 써줘", [{ role: "user", content: "대화에만 있는 이야기" }])) {
      events.push(ev);
      if (ev.type === "confirm_needed") { order.push("confirm"); ev.resolve("allow_once"); }
    }

    // 굽기: 번호가 차례대로, 그림은 스텝의 그림 칸에만(결과 글·요약에는 바이트가 없다)
    const baked = steps(events, "news.figure");
    expect(baked.map((s) => (s.result as { n: number }).n)).toEqual([1, 2]);
    for (const s of baked) {
      expect(s.imageDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(JSON.stringify(s.result) + s.summary).not.toContain("base64");
    }
    expect(baked[1].summary).toContain("](#2)");

    // 검토: 그림 항목이 붙은 지시, 그림 덩이, 구운 그림 두 장. 대화 내용은 없다
    const [, system, text, , , images] = h.review.mock.calls[0] as [string, string, string, unknown, unknown, string[]];
    expect(system).toContain("11. 그림이 본문·출처와 어긋나는가");
    expect(system).toContain("수치 도표는 받지 않는다");
    expect(system).toContain("썸네일만 보고 이 글이 무슨 내용인지 짐작할 수 있는가");
    expect(system).not.toMatch(/예:|예시/);
    expect(system.trim().split("\n").pop()).toContain("pass 를 true 로"); // 결과 적는 법이 마지막 줄 그대로
    expect(text).toContain('<figure n="1" kind="썸네일">');
    expect(text).toContain('<figure n="2" kind="본문 그림" caption="무엇이 무엇으로 이어지는지 보인다">\n그림 속 낱말\n</figure>');
    expect(text).not.toContain("대화에만 있는 이야기");
    expect(images).toEqual([baked[0].imageDataUrl, baked[1].imageDataUrl]);

    // 미리 확인이 확인 창보다 먼저, 실제 올리기는 그 뒤. 둘 다 같은 글·같은 그림
    expect(order).toEqual(["check", "confirm"]);
    const checked = sent("news_check")[0].args as { article: { body: string }; figures: { thumbnail: string; images: { n: number; data: string }[] } };
    const published = sent("news_publish")[0].args as typeof checked & { figures: { names: Record<string, string> } };
    expect(checked.figures.thumbnail).toBe(baked[0].imageDataUrl!.split(",")[1]);
    expect(checked.figures.images).toEqual([{ n: 2, data: baked[1].imageDataUrl!.split(",")[1] }]);
    expect(checked.article.body).toContain("](#2)"); // 주소는 Rust 가 넣는다
    expect(published.article).toEqual(checked.article);
    expect(published.figures.images).toEqual(checked.figures.images);
    expect(published.figures.names).toEqual({ "2": "/news-images/img-0123456789abcdef-1200x600.png" });
    expect(steps(events, "news.publish")[0].summary).toContain(POSTED.url);
  });

  it("미리 확인이 막으면 확인 창을 안 띄우고 그 오류가 모델에게 간다. 검토 횟수에는 안 든다(§12.11-10)", async () => {
    h.check = async () => { throw new Error("올리지 않았다(서버 422): slug 가 이미 있다"); };
    const events = await run([read, turn(figure("thumbnail", THUMB)), turn(["news.publish", article({ thumbnail: 1 })])]);
    expect(events.some((e) => e.type === "confirm_needed")).toBe(false);
    expect(steps(events, "news.publish")[0].summary).toContain("slug 가 이미 있다");
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("확인 창에서 거부하면 그림 든 글도 안 올라간다", async () => {
    const events = await run([read, turn(figure("thumbnail", THUMB)), turn(["news.publish", article({ thumbnail: 1 })])], "deny");
    expect(events.some((e) => e.type === "confirm_needed")).toBe(true);
    expect(sent("news_check")).toHaveLength(1);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("검사에 걸린 SVG 는 굽지 않고 걸린 이름을 돌려준다", async () => {
    const events = await run([read, turn(figure("body", `<svg viewBox="0 0 1200 600"><script>x</script><rect onclick="y()" width="1" height="1"/></svg>`))]);
    const s = steps(events, "news.figure")[0];
    expect(s.status).toBe("error");
    expect(s.summary).toContain("쓸 수 없는 요소: script");
    expect(s.summary).toContain("쓸 수 없는 속성: onclick");
    expect(h.bake).not.toHaveBeenCalled();
  });

  it("한 요청에서 굽기는 정해진 횟수까지다", async () => {
    const events = await run([read, ...Array.from({ length: MAX_BAKES + 1 }, () => turn(figure("thumbnail", THUMB)))]);
    const all = steps(events, "news.figure");
    expect(all.filter((s) => s.status === "done")).toHaveLength(MAX_BAKES);
    expect(all[MAX_BAKES].summary).toContain(`${MAX_BAKES}번 구웠다`);
    expect(h.bake).toHaveBeenCalledTimes(MAX_BAKES);
  });

  it("썸네일을 못 구우면 멈추지 않는다 — 더 굽지 않고, 썸네일 없이 글은 올라간다(맥도 폰과 같다)", async () => {
    h.bake.mockResolvedValueOnce(null);
    const events = await run([read, turn(figure("thumbnail", THUMB)), turn(figure("thumbnail", THUMB)), turn(["news.publish", article()])]);
    const tried = steps(events, "news.figure");
    expect(tried.map((s) => s.status)).toEqual(["error", "error"]);
    for (const s of tried) expect(s.summary).toContain("thumbnail 없이 news.publish 로 글을 올린 뒤");
    expect(h.bake).toHaveBeenCalledTimes(1);
    expect(steps(events, "news.publish")[0].status).toBe("done");
    expect(events.some((e) => e.type === "confirm_needed")).toBe(true);
    // 그림 없는 글과 같은 요청으로 간다
    expect(Object.keys(sent("news_check")[0].args)).toEqual(["article"]);
    expect(Object.keys(sent("news_publish")[0].args)).toEqual(["article"]);
  });

  it("본문 그림을 못 구우면 멈춘다 — 본문이 그 그림을 가리키므로 글만 올리지 않는다", async () => {
    h.bake.mockImplementation(async (_svg: string, _w: number, hgt: number) => (hgt === 630 ? PNG("t") : null));
    const events = await run([read, turn(figure("thumbnail", THUMB)), turn(figure("body", DIAGRAM)), turn(figure("body", DIAGRAM)), turn(["news.publish", article({ thumbnail: 1 })])]);
    const tried = steps(events, "news.figure");
    expect(tried.map((s) => s.status)).toEqual(["done", "error", "error"]);
    for (const s of tried.slice(1)) expect(s.summary).toContain("이번 요청에서는 글을 올리지 않는다");
    const publish = steps(events, "news.publish")[0];
    expect(publish.status).toBe("error");
    expect(publish.summary).toContain("굽지 못했다");
    expect(events.some((e) => e.type === "confirm_needed")).toBe(false);
    expect(h.review).not.toHaveBeenCalled();
    expect(sent("news_check")).toHaveLength(0);
    expect(sent("news_publish")).toHaveLength(0);
  });

  it("굽지 못한 까닭이 도구 오류에 남는다(바이트는 없다)", async () => {
    h.bake.mockResolvedValueOnce("캔버스 오류(SecurityError)");
    const events = await run([read, turn(figure("thumbnail", THUMB))]);
    const s = steps(events, "news.figure")[0];
    expect(s.status).toBe("error");
    expect(s.summary).toContain("굽지 못했다");
    expect(s.summary).toContain("까닭: 캔버스 오류(SecurityError)");
  });

  it("너무 큰 그림은 받지 않는다", async () => {
    h.bake.mockResolvedValue(`data:image/png;base64,${"A".repeat(2_100_000)}`);
    const events = await run([read, turn(figure("thumbnail", THUMB))]);
    expect(steps(events, "news.figure")[0].summary).toMatch(/너무 크다\(\d+KB, 상한 1465KB\)/);
  });
});

describe("본문의 그림 자리 검사(§12.5)", () => {
  const pages: ReadPages = new Map([A, B].map((url) => [url.replace(/^https:\/\//, ""), { url, title: "", content: "원문" }]));
  let store: NewsFigures;
  const problems = (body: string, thumbnail: unknown = 1) => checkSources(articleOf(article({ body })), pages, store, thumbnail);
  const fig = (num: number, kind: "thumbnail" | "body") => store.baked.set(num, { n: num, kind, w: 1200, h: 600, png: PNG(String(num)), text: [] });

  beforeEach(() => {
    FIGURE_GATE.confirmShowsFigures = true;
    store = newFigures();
    fig(1, "thumbnail");
    fig(2, "body");
    fig(3, "body");
    fig(4, "body");
  });

  it("구운 본문 그림을 번호로 가리킨 줄은 받는다", () => {
    expect(problems(`${TEXT}\n\n![그림 설명](#2)\n\n다음 문단.\n\n![다른 설명](#3)`)).toEqual([]);
    expect(problems(TEXT)).toEqual([]);
  });

  it.each([
    ["주소가 든 이미지", `${TEXT}\n\n![설명](/news-images/img-0123456789abcdef-1200x600.png)`, "한 줄"],
    ["다른 사이트 그림 주소", `${TEXT}\n\n![설명](https://a.example.com/x.png)`, "한 줄"],
    ["글 줄 안의 그림", `${TEXT}\n\n문장 속 ![설명](#2) 그림.`, "한 줄"],
    ["굽지 않은 번호", `${TEXT}\n\n![설명](#9)`, "번호가 아니다: 9"],
    ["썸네일 번호", `${TEXT}\n\n![설명](#1)`, "번호가 아니다: 1"],
    ["빈 그림 설명", `${TEXT}\n\n![ ](#2)`, "그림 설명을 적는다"],
    ["같은 그림 두 번", `${TEXT}\n\n![설명](#2)\n\n![설명](#2)`, "두 번"],
    ["앞뒤가 빈 줄이 아님", `${TEXT}\n![설명](#2)\n이어지는 줄`, "빈 줄로"],
    ["코드 속의 그림 줄 꼴", `${TEXT}\n\n\`\`\`md\n![설명](#2)\n\`\`\``, "`](#숫자)` 꼴"],
  ])("%s 는 돌려보낸다", (_name, body, hit) => {
    expect(problems(body).join("\n")).toContain(hit);
  });

  it("본문 그림은 정해진 장수까지다", () => {
    const body = `${TEXT}\n\n![하나](#2)\n\n![둘](#3)\n\n![셋](#4)`;
    expect(MAX_BODY_FIGURES).toBe(2);
    expect(problems(body).join("\n")).toContain("2장까지");
  });

  it("썸네일은 늘 붙인다. 번호는 썸네일로 구운 것이어야 한다", () => {
    expect(problems(TEXT, null).join("\n")).toContain("썸네일을 붙인다"); // 모델이 thumbnail 을 안 줬다
    expect(problems(TEXT, 2).join("\n")).toContain("thumbnail 은");
    expect(problems(TEXT, 9).join("\n")).toContain("thumbnail 은");
    store.bakes = MAX_BAKES; // 더 구울 수 없으면 썸네일 없이 받는다
    expect(problems(TEXT, null)).toEqual([]);
    store.bakes = 0;
    store.broken = true; // 썸네일을 못 구웠다 — 썸네일 없이 받는다
    expect(problems(TEXT, null)).toEqual([]);
    store.brokenBody = true; // 본문 그림을 못 구웠다 — 썸네일이 있어도 올리지 않는다
    expect(problems(TEXT, 1).join("\n")).toContain("굽지 못했다");
  });
});
