// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 가계부에 적은 캡쳐를 대화에서 한 줄로(docs/neko-ledger.md §4·§11 의 9). DB 는 가짜 */
const h = vi.hoisted(() => ({ replace: vi.fn(async (..._a: unknown[]) => true) }));
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<object>()), conversationApi: { save: async () => {}, replaceUser: h.replace } }));

import { CAPTURE_GONE, forgetCapture, serializeAttachments, type AttachedFile, type ChatMessage } from "./useAgentLoop";
import { useMessageStore } from "../stores/messageStore";

const pic: AttachedFile = { name: "내역.png", size: 9, type: "image/png", content: "", dataUrl: "data:image/png;base64,AAAA" };
const txt: AttachedFile = { name: "메모.txt", size: 3, type: "text/plain", content: "글" };
const user = (over: Partial<ChatMessage> = {}): ChatMessage => ({ id: "u", role: "user", content: "적어 줘", time: "", attachments: [pic, txt], ...over });

beforeEach(() => {
  h.replace.mockClear();
  useMessageStore.setState({ messages: {} });
});

describe("캡쳐 지우기", () => {
  it("그림만 한 줄로 바꾸고 다른 첨부는 둔다 — 화면·DB(저장 때와 같은 첨부 글로 그 칸을 찾는다)", async () => {
    useMessageStore.getState().patch("s", [user(), { id: "a", role: "assistant", content: "적었어", time: "" }]);
    await forgetCapture("s", "u");
    const m = useMessageStore.getState().get("s")[0];
    expect(m.content).toBe(`적어 줘\n\n${CAPTURE_GONE}`);
    expect(m.attachments).toEqual([txt]);
    expect(h.replace).toHaveBeenCalledWith("s", serializeAttachments([pic, txt]), `적어 줘\n\n${CAPTURE_GONE}`, serializeAttachments([txt]));
  });

  it("그림뿐이면 첨부가 없어지고 글은 그 한 줄. 그림이 없으면 아무것도 안 한다", async () => {
    useMessageStore.getState().patch("s", [user({ content: "", attachments: [pic] }), user({ id: "v", attachments: [txt] })]);
    await forgetCapture("s", "u");
    expect(useMessageStore.getState().get("s")[0]).toMatchObject({ content: CAPTURE_GONE, attachments: undefined });
    expect(h.replace).toHaveBeenLastCalledWith("s", serializeAttachments([pic]), CAPTURE_GONE, undefined);
    h.replace.mockClear();
    await forgetCapture("s", "v");
    await forgetCapture("s", "없음");
    expect(h.replace).not.toHaveBeenCalled();
  });
});
