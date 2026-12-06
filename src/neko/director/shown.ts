import { RESULT_LINGER_MS, WRITE_FINISH_MS } from "./derive";
import { resultLook } from "./session";
import type { NekoSessionState } from "./types";

/**
 * 고양이가 지금 보여 줄 세션(사용자: 한 세션에서 네코가 백그라운드로 답변 생각하고 타이핑하는 동안 다른 세션으로 넘어오면 행동이 안 보인다 —
 * 다른 세션으로 넘어와도 행동 그대로 이어서 보이게). 고양이는 한 마리라 세션 하나의 일만 보여 준다. 예전엔 늘 보고 있는 세션이었다.
 *
 * 차례:
 * 1. 보고 있는 세션이 일하는 중(생각·도구·답 쓰기·확인 기다림)이면 그것.
 * 2. 보고 있는 세션이 방금 끝나 결과 표정이 남아 있으면 그것(보고 있는 대화의 결과가 다른 대화의 일에 가려지지 않게).
 * 3. 다른 세션 가운데 일하는 중인 것 — 여럿이면 가장 최근에 시작한 것.
 * 4. 방금까지 보여 주던 다른 세션이 막 끝났으면 그 결과 표정이 끝날 때까지 그대로(답이 끝나면 지금처럼 결과 반응).
 * 5. 그 밖엔 보고 있는 세션(쉬는 중).
 */
export function shownSession(activeId: string, sessions: Record<string, NekoSessionState>, now: number, prev?: string): string {
  const active = sessions[activeId];
  if (active && (working(active) || lingering(active, now))) return activeId;
  let best: string | null = null, at = -Infinity;
  for (const id in sessions) {
    const s = sessions[id];
    if (id === activeId || !working(s)) continue;
    const started = s.run?.startedAt ?? s.since;
    if (started > at) { best = id; at = started; }
  }
  if (best) return best;
  if (prev && prev !== activeId && sessions[prev] && lingering(sessions[prev], now)) return prev;
  return activeId;
}

/** 일하는 중: 쉬는 중(idle)·끝남(result)이 아닌 단계 */
export const working = (s: NekoSessionState): boolean => s.phase !== "idle" && s.phase !== "result";

/** 결과 표정이 아직 남아 있나(derive 의 결과 구간과 같은 식) */
export function lingering(s: NekoSessionState, now: number): boolean {
  if (s.phase !== "result" || !s.result) return false;
  const hold = resultLook(s.result.kind, s.result.petState).holdMs;
  return hold > 0 && now < s.result.at + (s.result.typed ? WRITE_FINISH_MS : 0) + RESULT_LINGER_MS + hold;
}
