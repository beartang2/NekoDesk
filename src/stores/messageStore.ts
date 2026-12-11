import { create } from "zustand";
import type { Dispatch, SetStateAction } from "react";
import type { ChatMessage } from "../hooks/useAgentLoop";

/**
 * 세션별 채팅 메시지 스토어.
 *
 * 예전엔 App.tsx 가 allMessages 를 useState 로 들고, 비동기 에이전트 루프가
 * 최신 값을 읽으려고 allMessagesRef 미러링 해킹을 썼다(useAgentPool 파라미터로
 * ref + setter 전달). zustand 는 useMessageStore.getState() 로 항상 최신을 주므로
 * ref 해킹이 사라진다. App 은 messages 를 구독해 렌더, 에이전트 루프는 getState 로 읽고 쓴다.
 */

type MessagesMap = Record<string, ChatMessage[]>;

interface MessageStore {
  messages: MessagesMap;
  /** 세션 메시지 읽기 (없으면 빈 배열). 비동기 루프에서 최신값 read. */
  get: (sessionId: string) => ChatMessage[];
  /** 한 세션 메시지 갱신. 값 또는 (prev) => next. (기존 patchSessionMessages 대체) */
  patch: (sessionId: string, action: SetStateAction<ChatMessage[]>) => void;
  /** 전체 맵 갱신. 값 또는 (prev) => next. (기존 setAllMessages 대체) */
  setAll: Dispatch<SetStateAction<MessagesMap>>;
  /**
   * 메모리에서 뺀다(폰 메모리 경고 — App): keep 과 답을 쓰는 중인 대화는 남기고 나머지 대화의 메시지를 지운다. 뺀 대화 id 를 돌려준다.
   * 원본은 DB 라 다시 열면 읽는다
   */
  shed: (keep: string) => string[];
}

export const useMessageStore = create<MessageStore>((set, storeGet) => ({
  messages: {},
  get: (sessionId) => storeGet().messages[sessionId] ?? [],
  patch: (sessionId, action) =>
    set((state) => {
      const current = state.messages[sessionId] ?? [];
      const next = typeof action === "function" ? action(current) : action;
      return { messages: { ...state.messages, [sessionId]: next } };
    }),
  setAll: (updater) =>
    set((state) => ({
      messages: typeof updater === "function" ? updater(state.messages) : updater,
    })),
  shed: (keep) => {
    const all = storeGet().messages;
    const gone = Object.keys(all).filter((id) => id !== keep && !all[id].some((m) => m.isStreaming));
    if (gone.length) set({ messages: Object.fromEntries(Object.entries(all).filter(([id]) => !gone.includes(id))) });
    return gone;
  },
}));
