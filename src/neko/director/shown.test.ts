// @vitest-environment jsdom
// derive 가 도구 표(→ settingsStore 가 localStorage 를 읽는다)를 불러온다
import { describe, expect, it } from "vitest";
import { IDLE_SESSION } from "./session";
import { lingering, shownSession, working } from "./shown";
import type { NekoSessionState } from "./types";

/** 고양이가 보여 줄 세션: 보고 있는 세션이 아니라 일하는 중인 세션을 따른다(사용자: 다른 세션으로 넘어와도 행동 그대로 이어서) */
const st = (over: Partial<NekoSessionState>): NekoSessionState => ({ ...IDLE_SESSION, ...over });
const run = (startedAt: number) => ({ startedAt, tools: 0, wrote: false, errors: 0, lastFailed: false, cancelled: false });
const thinking = (at: number) => st({ phase: "thinking", since: at, run: run(at) });
const typing = (at: number) => st({ phase: "answering", since: at + 500, run: run(at) });
const done = (at: number, typed = false) => st({ phase: "result", since: at, result: { kind: "wrote", petState: "happy", at, typed } });

describe("보여 줄 세션", () => {
  it("아무도 일하지 않으면 보고 있는 세션(모르는 세션이어도)", () => {
    expect(shownSession("a", {}, 0)).toBe("a");
    expect(shownSession("a", { a: st({}), b: st({}) }, 0)).toBe("a");
  });

  it("답하는 대화에서 다른 대화로 넘어와도, 뒤에서 일하는 그 대화를 계속 보여 준다", () => {
    const sessions = { a: typing(1000), b: st({}) };
    expect(shownSession("a", sessions, 2000)).toBe("a");
    expect(shownSession("b", sessions, 2000, "a")).toBe("a"); // b 로 넘어왔다 — 그대로 a
  });

  it("보고 있는 세션이 일하는 중이면 그쪽이 먼저다(다른 세션이 더 최근에 시작했어도)", () => {
    expect(shownSession("a", { a: thinking(1000), b: typing(5000) }, 6000, "b")).toBe("a");
  });

  it("보고 있는 세션은 쉬고 여럿이 뒤에서 일하면 가장 최근에 시작한 것", () => {
    const sessions = { a: st({}), b: thinking(1000), c: typing(3000), d: st({ phase: "waiting", since: 2500, run: run(2000) }) };
    expect(shownSession("a", sessions, 4000)).toBe("c");
  });

  it("뒤에서 보여 주던 세션이 끝나면 결과 표정이 끝날 때까지 그대로, 그 뒤엔 보고 있는 세션으로", () => {
    const sessions = { a: st({}), b: done(10_000, true) };
    expect(lingering(sessions.b, 12_000)).toBe(true);
    expect(shownSession("a", sessions, 12_000, "b")).toBe("b");
    expect(shownSession("a", sessions, 12_000)).toBe("a"); // 보여 주던 세션이 아니었으면 끌려가지 않는다
    expect(shownSession("a", sessions, 60_000, "b")).toBe("a"); // 결과 표정이 끝났다
  });

  it("보고 있는 세션이 방금 끝났으면 그 결과가 먼저다 — 다른 세션의 일에 가려지지 않는다", () => {
    const sessions = { a: done(10_000), b: thinking(9000) };
    expect(shownSession("a", sessions, 10_500)).toBe("a");
    expect(shownSession("a", sessions, 60_000)).toBe("b"); // 결과 표정이 끝나면 뒤에서 일하는 쪽
  });

  it("일하는 중 = 쉬는 중·끝남이 아닌 단계(확인 기다림도 일하는 중)", () => {
    expect(working(st({}))).toBe(false);
    expect(working(done(0))).toBe(false);
    for (const phase of ["thinking", "tool", "answering", "waiting"] as const) expect(working(st({ phase }))).toBe(true);
  });
});
