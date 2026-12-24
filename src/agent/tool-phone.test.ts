// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 폰의 code.exec: Python 만, 격리된 곳(lib/pyBox)에서. 승인은 맥과 같은 길이고 그리는 법(skill.read)도 같이 있다 */
const h = vi.hoisted(() => ({ run: vi.fn(), invoke: vi.fn(async () => null) }));
vi.mock("../lib/platform", () => ({ IS_PHONE: true, IS_MAC: false }));
vi.mock("../lib/sandbox/pyBox", () => ({ runPython: h.run }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { getAllTools, getTool } from "./tool-registry";
import { buildSkillIndex, readKnowledge } from "./knowledge";
import { isClaudeActive, useSettingsStore } from "../stores/settingsStore";
import { claudeUrl } from "../lib/claude-models";

beforeEach(() => { h.run.mockReset(); h.invoke.mockClear(); });

describe("폰의 뉴스 그림(맥과 같다 — 사용자 결정 2026-12-11)", () => {
  const THUMB = `<svg viewBox="0 0 1200 630"><rect width="600" height="300" fill="#345"/><text x="100" y="300" font-size="80">한글</text></svg>`;
  const DIAGRAM = `<svg viewBox="0 0 1200 600"><rect x="40" y="40" width="300" height="120"/><text x="60" y="110" font-size="40">그림 속 낱말</text></svg>`;
  const PNG = "data:image/png;base64,AAAA";
  const TEXT = "## 소제목\n본문 글.";
  const A = "https://a.example.com/1";
  const B = "https://b.example.org/2";
  const pages = new Map([A, B].map((url) => [url.replace(/^https:\/\//, ""), { url, title: "", content: "원문" }]));
  const draft = (body = TEXT) => ({ title: "기사 제목", summary: "요약 문장", body, sources: [A, B].map((url) => ({ title: "출처", url })) });
  const WITH_FIGURE = `${TEXT}\n\n![그림 설명](#2)\n\n마무리 글.`;

  it("도구가 맥과 같다 — news.figure 는 썸네일·본문 그림, news.publish 는 thumbnail 인자와 본문 그림 줄 설명", async () => {
    const { figureScope } = await import("./tools/newsFigures");
    expect(figureScope()).toBe("full");
    const before = useSettingsStore.getState();
    useSettingsStore.setState({ llmUrl: claudeUrl("claude-test"), newsSite: "https://example.com", newsToken: true });
    const tools = getAllTools();
    expect(tools.map((t) => t.name).filter((x) => x.startsWith("news.")).sort()).toEqual(["news.delete", "news.figure", "news.list", "news.publish"]);
    const figure = tools.find((t) => t.name === "news.figure")!;
    expect(figure).toEqual(getTool("news.figure"));
    expect((figure.params.properties["kind"] as { enum?: string[] }).enum).toEqual(["thumbnail", "body"]);
    const publish = tools.find((t) => t.name === "news.publish")!;
    expect(publish.params.properties["thumbnail"].type).toBe("number");
    expect(publish.params.properties["body"].description).toContain("![그림 설명](#번호)");
    useSettingsStore.setState({ llmUrl: before.llmUrl, newsSite: before.newsSite, newsToken: before.newsToken });
  });

  it("썸네일과 본문 그림을 굽고, 본문의 그림 줄을 받아 둘 다 올리기로 넘긴다", async () => {
    const { drawFigure, newFigures, pickFigures, payloadOf } = await import("./tools/newsFigures");
    const { checkSources, articleOf } = await import("./tools/news");
    const store = newFigures();
    expect(await drawFigure({ kind: "thumbnail", svg: THUMB, __figures: store }, async () => PNG)).toMatchObject({ n: 1, kind: "thumbnail", width: 1200, height: 630 });
    expect(await drawFigure({ kind: "body", svg: DIAGRAM, __figures: store }, async () => PNG)).toMatchObject({ n: 2, kind: "body" });
    expect(checkSources(articleOf(draft(WITH_FIGURE)), pages, store, 1)).toEqual([]);
    expect(payloadOf(pickFigures(WITH_FIGURE, 1, store))).toEqual({ thumbnail: "AAAA", images: [{ n: 2, data: "AAAA" }] });
    // 썸네일을 안 줬으면 붙이라고 돌려보낸다
    expect(checkSources(articleOf(draft()), pages, store, undefined).join("\n")).toContain("썸네일을 붙인다");
  });

  it("썸네일을 못 구우면 멈추지 않는다 — 더 굽지 않고, 썸네일 없이 글은 올라간다", async () => {
    const { drawFigure, newFigures, pickFigures, payloadOf } = await import("./tools/newsFigures");
    const { checkSources, articleOf } = await import("./tools/news");
    const store = newFigures();
    const failed = drawFigure({ kind: "thumbnail", svg: THUMB, __figures: store }, async () => "캔버스 오류(SecurityError)");
    await expect(failed).rejects.toThrow("thumbnail 없이 news.publish 로 글을 올린 뒤");
    await expect(failed).rejects.toThrow("까닭: 캔버스 오류(SecurityError)");
    let called = 0;
    await expect(drawFigure({ kind: "thumbnail", svg: THUMB, __figures: store }, async () => { called++; return PNG; })).rejects.toThrow("다시 굽지 말고");
    expect(called).toBe(0);
    expect(checkSources(articleOf(draft()), pages, store, undefined)).toEqual([]);
    expect(payloadOf(pickFigures(TEXT, undefined, store))).toBeUndefined(); // 그림 없는 글로 올라간다
  });

  it("본문 그림을 못 구우면 멈춘다 — 더 굽지 않고, 글도 받지 않는다", async () => {
    const { drawFigure, newFigures } = await import("./tools/newsFigures");
    const { checkSources, articleOf } = await import("./tools/news");
    const store = newFigures();
    await drawFigure({ kind: "thumbnail", svg: THUMB, __figures: store }, async () => PNG);
    await expect(drawFigure({ kind: "body", svg: DIAGRAM, __figures: store }, async () => "캔버스 오류")).rejects.toThrow("글을 올리지 않는다");
    await expect(drawFigure({ kind: "thumbnail", svg: THUMB, __figures: store }, async () => PNG)).rejects.toThrow("글을 올리지 않는다");
    expect(checkSources(articleOf(draft()), pages, store, 1).join("\n")).toContain("글을 올리지 않는다");
  });
});

describe("폰의 코드 실행", () => {
  it("스키마는 Python 만(셸·AppleScript·작업 폴더 없음), 그리는 법 읽기 도구가 같이 있다", () => {
    const names = getAllTools().map((t) => t.name);
    expect(names).toContain("code.exec");
    expect(names).toContain("skill.read");
    const tool = getTool("code.exec");
    const props = tool.params.properties as Record<string, { enum?: string[] }>;
    expect(props.language.enum).toEqual(["python"]);
    expect(Object.keys(props).sort()).toEqual(["code", "language", "title"]); // title: 그린 그림의 제목(맥과 같다)
    expect(tool.description).not.toMatch(/Shell|AppleScript|nekodesk/);
    // 그리는 법 목록엔 AppleScript 가 없다. 그림 문서는 맥과 같은 것
    expect(buildSkillIndex()).toBe("- 그림그리기: SVG 로 그림·아이콘·캐릭터 그리기");
    expect(readKnowledge("그림그리기")?.content).toContain("SVG");
    // 큰 모델용 본문(폰은 늘 Claude): 맥과 같은 그림 도구를 쓰고, 폰에 없는 fs.read 는 가리키지 않는다
    useSettingsStore.setState({ llmUrl: claudeUrl("claude-test") });
    expect(isClaudeActive()).toBe(true);
    const pro = readKnowledge("그림그리기")!.content;
    expect(pro).toContain("from neko_draw import *");
    expect(pro).not.toContain("fs.read");
  });

  it("승인 없이는 안 돌고, Python 이 아니면 거절하고, Python 은 격리된 실행기로 간다(백엔드 code_exec 를 부르지 않는다)", async () => {
    const tool = getTool("code.exec");
    await expect(tool.execute({ code: "print(1)", language: "python" })).rejects.toThrow("승인");
    expect(await tool.execute({ code: "ls", language: "shell", __approved: true })).toMatchObject({ exit_code: 1, stderr: expect.stringContaining("Python 만") });
    expect(await tool.execute({ code: "tell app", language: "applescript", __approved: true })).toMatchObject({ exit_code: 1 });
    expect(h.run).not.toHaveBeenCalled();
    h.run.mockResolvedValue({ stdout: "저장: cat.svg", stderr: "", exit_code: 0, truncated: false, image_data_url: "data:image/svg+xml;base64,AAAA" });
    const r = await tool.execute({ code: "from neko_draw import *", language: "python", __approved: true });
    expect(h.run).toHaveBeenCalledWith("from neko_draw import *");
    expect(r).toMatchObject({ exit_code: 0, image_data_url: "data:image/svg+xml;base64,AAAA" });
    expect(tool.summarize(r)).toContain("저장: cat.svg");
    expect(h.invoke.mock.calls.some((c) => (c as unknown[])[0] === "code_exec")).toBe(false);
  });
});
