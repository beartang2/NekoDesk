// @vitest-environment jsdom
// 도구 표가 settingsStore(→ localStorage)를 불러온다
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 그림을 못 받는 것으로 아는 바깥 서버엔 사진을 처음부터 빼고 보낸다(lib/imageBlock). 서버는 가짜 — 모델을 부르지 않는다 */
const srv = vi.hoisted(() => ({ refuse: "", vision: undefined as boolean | undefined, sent: [] as string[] }));
vi.mock("./llm-transport", () => ({
  llmFetch: async (path: string, init?: RequestInit) => {
    if (path === "/v1/models") return new Response(JSON.stringify({ data: [{ id: "m" }] }));
    if (path === "/props") return new Response(JSON.stringify({ n_ctx: 4096, ...(srv.vision === undefined ? {} : { modalities: { vision: srv.vision } }) }));
    const body = String(init?.body ?? "");
    srv.sent.push(body);
    if (srv.refuse && body.includes("image_url")) return new Response(srv.refuse, { status: 500 });
    const answer = JSON.stringify({ thought: "", tool: "none", params: {}, finalAnswer: "봤어" });
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  },
  claudeCompact: async () => null,
}));

import { agentStep, fetchLoadedModel } from "../llm-client";
import { imagesBlocked, noteImagesRefused } from "../../lib/image/imageBlock";
import { useSettingsStore } from "../../stores/settingsStore";

const OUT = "https://llm.example.com/v1", HERE = "http://127.0.0.1:8803";
const photo = [{ role: "user" as const, content: [{ type: "text" as const, text: "이거 봐" }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,AAAA" } }] }];
const lastUser = (body: string) => {
  const msgs = (JSON.parse(body) as { messages: { role: string; content: unknown }[] }).messages;
  return msgs[msgs.length - 1].content;
};

beforeEach(() => {
  localStorage.clear();
  Object.assign(srv, { refuse: "", vision: undefined, sent: [] });
  useSettingsStore.setState({ llmUrl: OUT });
});

describe("그림을 못 받는 서버엔 사진을 처음부터 빼고 보낸다", () => {
  it("처음 보는 바깥 서버: 한 번 보내 보고 그림 때문에 거절당하면 빼고 다시 — 그 뒤로는 처음부터 빼고, 못 봤다는 한 줄을 붙인다", async () => {
    srv.refuse = "image input is not supported - hint: you may need to provide the mmproj";
    expect((await agentStep(photo)).finalAnswer).toBe("봤어");
    expect(srv.sent.map((b) => b.includes("image_url"))).toEqual([true, false]);
    expect(imagesBlocked(OUT)).toBe(true);

    srv.sent = [];
    await agentStep(photo);
    expect(srv.sent).toHaveLength(1);
    expect(srv.sent[0]).not.toContain("image_url");
    expect(lastUser(srv.sent[0])).toContain("[이미지를 첨부했지만 현재 모델이 이미지를 지원하지 않아요.]");
    expect(photo[0].content).toHaveLength(2); // 넘겨준 대화 기록은 그대로
  });

  it("그림 얘기가 아닌 실패(일시 500)는 기억하지 않는다. 이 기기 안의 모델도 기록하지 않는다", async () => {
    srv.refuse = "internal server error";
    await agentStep(photo);
    expect(imagesBlocked(OUT)).toBe(false);

    useSettingsStore.setState({ llmUrl: HERE });
    srv.refuse = "image input is not supported";
    await agentStep(photo);
    expect(imagesBlocked(HERE)).toBe(false);
  });

  it("서버가 그림을 못 본다고 알려 주면(llama.cpp /props modalities) 첫 사진부터 안 보낸다 — 바깥 서버만", async () => {
    srv.vision = false;
    await fetchLoadedModel();
    await agentStep(photo);
    expect(srv.sent).toHaveLength(1);
    expect(srv.sent[0]).not.toContain("image_url");

    srv.vision = true;
    await fetchLoadedModel();
    expect(imagesBlocked(OUT)).toBe(false);

    useSettingsStore.setState({ llmUrl: HERE });
    srv.vision = false;
    await fetchLoadedModel();
    expect(imagesBlocked(HERE)).toBe(false);
  });

  it("Claude 는 늘 그림을 본다. 주소가 바뀌면 새 서버로 본다", () => {
    noteImagesRefused("claude://claude-sonnet-5-5");
    expect(imagesBlocked("claude://claude-sonnet-5-5")).toBe(false);
    noteImagesRefused(`${OUT}/`);
    expect(imagesBlocked(OUT)).toBe(true);
    expect(imagesBlocked("https://other.example.com/v1")).toBe(false);
  });
});
