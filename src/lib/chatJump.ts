import { create } from "zustand";

/**
 * 대화 검색(components/SessionSearch)에서 고른 곳으로 가기: 그 세션의 몇 번째 메시지. 세션 목록이 적고, 대화 목록(App 의 ChatMessages)이
 * 그 세션이 열리고 메시지가 불린 뒤 읽어 그 메시지까지 그리고 굴린 다음 비운다. 화면 상태일 뿐이라 저장하지 않는다
 */
export const useChatJump = create<{ to: { sessionId: string; index: number } | null }>(() => ({ to: null }));

export const jumpToMessage = (sessionId: string, index: number): void => useChatJump.setState({ to: { sessionId, index } });

/**
 * 대화 목록이 지금 할 일. 목록은 긴 대화의 최근 것만 그린다(`start` 번째부터).
 * - "wait": 이 세션의 것이 아니거나, 그 메시지가 아직 안 불렸다(세션을 연 뒤 메시지가 늦게 온다)
 * - { grow }: 그 메시지가 안 그려진 앞쪽에 있다 — 거기부터 그린다(다시 그려진 뒤 이어서)
 * - { at }: 그려진 것 가운데 몇 번째 줄인가 — 그 줄로 굴린다
 */
export function planJump(
  to: { sessionId: string; index: number } | null,
  list: { sessionId: string | undefined; length: number; start: number },
): "wait" | { grow: number } | { at: number } {
  if (!to || to.sessionId !== list.sessionId || to.index < 0 || to.index >= list.length) return "wait";
  return to.index < list.start ? { grow: to.index } : { at: to.index - list.start };
}
