// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 세로로 긴 캡처: Claude 에는 조각 여러 장, 작은 모델·저장·화면은 한 장. 가계부 캡처 길(그림 한 줄로 바꾸기)도 조각째로. 서버는 안 부른다 */
const h = vi.hoisted(() => ({ replace: vi.fn(async (..._a: unknown[]) => true) }));
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<object>()), conversationApi: { save: async () => {}, replaceUser: h.replace } }));

import { buildHistory, buildLlmContent, CAPTURE_GONE, forgetCapture, serializeAttachments, type AttachedFile, type ChatMessage } from "./useAgentLoop";
import { useMessageStore } from "../stores/messageStore";
import { useSettingsStore } from "../stores/settingsStore";
import type { ContentPart } from "../agent/types";

const CLAUDE = "claude://claude-sonnet-5-5", LOCAL = "http://127.0.0.1:8803";
const long: AttachedFile = {
  name: "내역.png", size: 9, type: "image/png", content: "",
  dataUrl: "data:image/jpeg;base64,ONE", pieces: ["data:image/jpeg;base64,P1", "data:image/jpeg;base64,P2", "data:image/jpeg;base64,P3"],
};
const photo: AttachedFile = { name: "고양이.jpg", size: 9, type: "image/jpeg", content: "", dataUrl: "data:image/jpeg;base64,CAT" };
const urls = (c: string | ContentPart[]) => (typeof c === "string" ? [] : c.flatMap((p) => (p.type === "image_url" ? [p.image_url.url] : [])));
const texts = (c: string | ContentPart[]) => (typeof c === "string" ? [c] : c.flatMap((p) => (p.type === "text" ? [p.text] : [])));

beforeEach(() => {
  useSettingsStore.setState({ llmUrl: CLAUDE });
  useMessageStore.setState({ messages: {} });
  h.replace.mockClear();
});

describe("Claude 에 싣기", () => {
  it("긴 캡처는 조각들을 순서대로, 몇 조각인지와 겹친다는 것을 이름 줄에. 보통 그림은 그대로 한 장", () => {
    const c = buildLlmContent("적어 줘", [long, photo]);
    expect(urls(c)).toEqual([...long.pieces!, photo.dataUrl]);
    expect(texts(c)).toEqual(["적어 줘", "(파일명: 내역.png — 세로로 긴 그림을 위에서부터 3조각으로 나눴다. 이웃 조각은 경계가 조금 겹친다)", "(파일명: 고양이.jpg)"]);
  });

  it("지난 차례로 다시 실을 때도 같은 조각(캐시가 안 깨진다)", () => {
    const msgs: ChatMessage[] = [
      { id: "u", role: "user", content: "적어 줘", time: "", attachments: [long] },
      { id: "a", role: "assistant", content: "적었어", time: "" },
    ];
    const hist = buildHistory(msgs);
    expect(urls(hist[0].content as ContentPart[])).toEqual(long.pieces);
  });

  it("작은 모델은 지금처럼 한 장(dataUrl)", () => {
    useSettingsStore.setState({ llmUrl: LOCAL });
    const c = buildLlmContent("적어 줘", [long]);
    expect(urls(c)).toEqual([long.dataUrl]);
    expect(texts(c)).toContain("(파일명: 내역.png)");
  });

  it("저장·동기화는 한 장 — 조각은 담지 않는다(다시 열면 dataUrl 로 간다)", () => {
    const saved = JSON.parse(serializeAttachments([long])!);
    expect(saved[0]).not.toHaveProperty("pieces");
    expect(saved[0].dataUrl).toBe(long.dataUrl);
    expect(urls(buildLlmContent("다시", saved))).toEqual([long.dataUrl]);
  });
});

describe("가계부 캡처(docs/neko-ledger.md §4)", () => {
  it("적은 뒤 그림을 한 줄로 바꾸면 조각도 같이 빠져 다음 차례에 안 실린다", async () => {
    useMessageStore.getState().patch("s", [
      { id: "u", role: "user", content: "적어 줘", time: "", attachments: [long] },
      { id: "a", role: "assistant", content: "적었어", time: "" },
    ]);
    await forgetCapture("s", "u");
    const m = useMessageStore.getState().get("s")[0];
    expect(m).toMatchObject({ content: `적어 줘\n\n${CAPTURE_GONE}`, attachments: undefined });
    expect(h.replace).toHaveBeenCalledWith("s", serializeAttachments([long]), `적어 줘\n\n${CAPTURE_GONE}`, undefined);
    expect(urls(buildHistory(useMessageStore.getState().get("s"))[0].content as string | ContentPart[])).toEqual([]);
  });
});
