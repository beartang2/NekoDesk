/** '답하는 중' 표시: 점 세 개가 차례로 통통 튄다(입력 중). 글자 없이 새 답 점과 같은 자리·색. 대화 목록 줄과 폰 서랍 버튼 */
export function TypingDots({ small = false }: { small?: boolean }) {
  return (
    <span className={`typing-dots${small ? " typing-dots--small" : ""}`} role="img" aria-label="답하는 중" title="답하는 중">
      <span />
      <span />
      <span />
    </span>
  );
}

/** 대화 줄 끝 표시: 답하는 중이면 점 셋(열린 대화도), 아니면 안 본 새 답 점 */
export function SessionMark({ running, unread }: { running: boolean; unread: boolean }) {
  if (running) return <TypingDots />;
  return unread ? <span className="session-item__unread" role="img" aria-label="새 답" title="새 답" /> : null;
}

/** 폰 서랍 버튼에 점을 붙이나: 열린 대화 말고 다른 대화가 답하는 중일 때만(열린 대화는 채팅 화면에 이미 보인다) */
export const runningElsewhere = (ids: string[], activeId: string, isRunning: (id: string) => boolean): boolean =>
  ids.some((id) => id !== activeId && isRunning(id));
