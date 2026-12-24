import { describe, expect, it } from "vitest";
import { jumpToMessage, planJump, useChatJump } from "./chatJump";

/** 대화 검색에서 고른 메시지로 가기 — 대화 목록이 할 일을 고르는 차례 */
describe("찾은 메시지로 가기", () => {
  const to = { sessionId: "a", index: 30 };

  it("그려진 범위 안이면 그 줄로(그려진 것 가운데 몇 번째인지)", () => {
    expect(planJump(to, { sessionId: "a", length: 200, start: 0 })).toEqual({ at: 30 });
    expect(planJump({ sessionId: "a", index: 180 }, { sessionId: "a", length: 200, start: 140 })).toEqual({ at: 40 });
  });

  it("안 그려진 앞쪽이면 거기부터 그리게 한다(긴 대화는 최근 것만 그린다)", () => {
    expect(planJump(to, { sessionId: "a", length: 200, start: 140 })).toEqual({ grow: 30 });
    expect(planJump(to, { sessionId: "a", length: 200, start: 30 })).toEqual({ at: 0 }); // 그린 뒤 이어서
  });

  it("다른 세션의 목록·아직 안 불린 메시지·없는 번호는 기다린다", () => {
    expect(planJump(to, { sessionId: "b", length: 200, start: 0 })).toBe("wait");
    expect(planJump(to, { sessionId: "a", length: 0, start: 0 })).toBe("wait"); // 세션을 막 열었다
    expect(planJump(to, { sessionId: "a", length: 30, start: 0 })).toBe("wait");
    expect(planJump({ sessionId: "a", index: -1 }, { sessionId: "a", length: 30, start: 0 })).toBe("wait");
    expect(planJump(null, { sessionId: "a", length: 30, start: 0 })).toBe("wait");
  });

  it("고른 곳은 하나만 든다(나중 것이 앞의 것을 덮는다)", () => {
    jumpToMessage("a", 3);
    jumpToMessage("b", 9);
    expect(useChatJump.getState().to).toEqual({ sessionId: "b", index: 9 });
    useChatJump.setState({ to: null });
  });
});
