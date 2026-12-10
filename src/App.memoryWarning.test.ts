import { describe, expect, it } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/**
 * 폰 메모리 경고 때 다른 대화의 메시지를 메모리에서 뺀다(사용자 결정 2026-12-10, docs/neko-perf.md §5.5). 빼는 규칙은 messageStore.shed 의 시험이 본다.
 * App 은 통째로 띄우기 무거워 소스에서 본다: 경고에 shed(지금 대화) 를 부르고, 뺀 대화는 '읽음' 표시를 지워 다시 열면 DB 에서 읽게 한다
 * (다른 기기에서 바뀐 대화를 버릴 때와 같은 길 — 원본은 DB)
 */
describe("폰 메모리 경고", () => {
  const app = readFileSync("src/App.tsx", "utf8") as string;
  const at = app.indexOf('listen("memory-warning"');
  const body = app.slice(at, app.indexOf("});", at));

  it("지금 보는 대화를 남기고 빼며, 뺀 대화는 다시 열 때 DB 에서 읽는다", () => {
    expect(at).toBeGreaterThan(0);
    expect(body).toContain("useMessageStore.getState().shed(useSessionStore.getState().activeId)");
    expect(body).toContain("loadedSessionsRef.current.delete(id)");
    // 다시 열기: '읽음'이 아닌 대화는 DB(conversationApi.load)에서 읽는다
    const load = app.slice(app.indexOf("async function loadSessionMessages"), app.indexOf("// ── 일정 알림"));
    expect(load).toMatch(/if \(loadedSessionsRef\.current\.has\(sessionId\)\) return;[\s\S]*conversationApi\.load\(sessionId\)/);
  });
});
