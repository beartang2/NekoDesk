import { create } from "zustand";
import { EFFORTS, type Effort } from "./claude-models";

/**
 * 대화의 생각 깊이(Claude effort, 사용자 결정 2026-12-09). 입력창에서 고르고 이 기기에만 기억한다(맞추지 않는다).
 * 한 번도 안 골랐으면 null — 요청에 effort 를 안 실어 모델 기본값(ClaudeModel.effort)으로 둔다.
 * 대화 요청(kind "chat")에만 싣는다(llm-transport) — 뒤에서 도는 호출(뉴스 검토·지식 정리·일기·웹 검색·문서 만들기)은 그대로다.
 *
 * ponytail: 대화 도중 바꾸면 메시지 캐시가 한 번 새로 깔린다(API 규칙). 캐시를 지키는 대화 중 effort 메시지(beta
 * mid-conversation-output-config)는 바꾼 자리를 대화 기록에 남겨 매 요청 같은 자리에 다시 넣어야 해서 아직 안 쓴다
 */
const KEY = "nekodesk_effort";

/** 지금 고른 값(저장소를 그때 읽는다 — 빠른 질문 창처럼 따로 뜬 창도 같은 값을 본다) */
export function savedEffort(): Effort | null {
  try {
    const v = localStorage.getItem(KEY);
    return EFFORTS.includes(v as Effort) ? (v as Effort) : null;
  } catch {
    return null;
  }
}

export const useEffort = create<{ effort: Effort | null; pick: (e: Effort) => void }>((set) => ({
  effort: savedEffort(),
  pick: (effort) => {
    try { localStorage.setItem(KEY, effort); } catch { /* 저장소를 못 쓰면 이번 실행에만 */ }
    set({ effort });
  },
}));
