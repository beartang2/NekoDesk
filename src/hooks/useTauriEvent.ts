import { useEffect, useRef } from "react";
import { listen, type EventCallback } from "@tauri-apps/api/event";

/**
 * Tauri 이벤트를 한 번만 듣고, 올 때마다 그때의 handler 를 부른다.
 *
 * handler 가 기대는 값(예: 렌더마다 새로 오는 useAgentPool())을 deps 에 넣으면 렌더마다 끊고 다시 붙는다.
 * listen·unlisten 은 비동기라 끊는 중인 리스너가 겹쳐 남아, 이벤트 하나가 그 수만큼 처리됐다
 * (사용자: 빠른 질문 한 번에 ⚡ 대화가 3개). 끊은 리스너는 unlisten 이 돌기 전에도 바로 아무 일도 안 한다.
 */
export function useTauriEvent<T>(event: string, handler: EventCallback<T>): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    let on = true;
    const un = listen<T>(event, (e) => { if (on) latest.current(e); });
    return () => { on = false; void un.then((f) => f()); };
  }, [event]);
}
