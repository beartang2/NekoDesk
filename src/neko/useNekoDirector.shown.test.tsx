// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

/**
 * 감독이 '보여 줄 세션'(director/shown)을 따르는가: 답하는 대화에서 다른 대화로 넘어와도 하던 행동이 안 끊기고, 뒤에서 도는 세션의
 * 반응·결과가 이어진다(사용자: 다른 세션 넘어온다 해도 행동 그대로 이어서 보이게). 엔진·스케줄러는 가짜다 — 무엇을 물었는지만 본다
 */
const h = vi.hoisted(() => ({
  plan: null as null | ((now: number) => { layer?: string; plan?: { layer: string; instance?: string } }),
  sch: { update: vi.fn(), react: vi.fn(), resetSession: vi.fn(), dispose: vi.fn(), log: () => [], layer: null },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("./director/scheduler", async (orig) => ({
  ...(await orig<typeof import("./director/scheduler")>()),
  createScheduler: (_ctrl: unknown, _clock: unknown, getPlan: (now: number) => never) => { h.plan = getPlan; return h.sch; },
}));
// 엔진 조종기: 무엇을 불러도 받아 주는 가짜(on 은 떼는 함수를 돌려준다)
const ctrl = new Proxy({ activity: null, on: () => () => {} } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => {}) });
vi.mock("./nekoHost", () => ({ useNekoController: () => ctrl }));
vi.mock("../agent/walk/neko-drawing", () => ({ maybeDraw: vi.fn(async () => {}) }));
vi.mock("../agent/mind/neko-mind", () => ({ currentLean: () => null, loadMind: async () => ({ notes: [] }), noteActivity: vi.fn() }));

import { useNekoDirector } from "./useNekoDirector";
import { useNekoSessions } from "./director/stores";

function Host({ activeId }: { activeId: string }) {
  useNekoDirector({ activeId, isDark: true, needs: { hunger: 80, play: 80 }, onPet: () => {}, onWandBite: () => {} });
  return null;
}
const send = (id: string, type: string) => useNekoSessions.getState().dispatch(id, { type } as never);
/** 지금 계획이 어느 층인가(think·answer·idle …) */
const layer = () => { const out = h.plan!(performance.now()) as { plan?: { layer: string } }; return out.plan?.layer ?? null; };

beforeEach(() => {
  localStorage.clear();
  useNekoSessions.setState({ sessions: {} });
  for (const f of [h.sch.update, h.sch.react, h.sch.resetSession]) f.mockClear();
});
afterEach(cleanup);

describe("다른 대화로 넘어와도 행동이 이어진다", () => {
  it("답하는 대화 a 에서 쉬는 대화 b 로 넘어오면: 세션 전환으로 끊지 않고 a 의 일(답 쓰기)을 계속 계획한다", () => {
    const view = render(<Host activeId="a" />);
    send("a", "run_start"); send("a", "thinking"); send("a", "answering");
    expect(layer()).toBe("answer");
    view.rerender(<Host activeId="b" />);
    expect(h.sch.resetSession).not.toHaveBeenCalled();
    expect(layer()).toBe("answer"); // 보고 있는 b 는 쉬는 중이지만 a 를 보여 준다
  });

  it("뒤에서 도는 a 의 신호가 반응으로 이어지고, 끝나면 결과 반응까지 간다(예전엔 '인사' 하나뿐이었다)", () => {
    const view = render(<Host activeId="a" />);
    send("a", "run_start"); send("a", "answering");
    view.rerender(<Host activeId="b" />);
    h.sch.react.mockClear();
    send("a", "done");
    const kinds = h.sch.react.mock.calls.flatMap((c) => (c[0] as { kind?: string }[]).map((r) => r.kind));
    expect(kinds).not.toContain("greet"); // 보여 주던 세션의 끝이다 — '다른 세션이 끝났다' 인사가 아니라 그 세션의 끝 반응
  });

  it("쉬는 대화를 보는 중에 다른 대화가 일을 시작하면 그 일을 보여 준다", () => {
    render(<Host activeId="b" />);
    send("a", "run_start"); send("a", "thinking");
    expect(layer()).toBe("think");
    expect(h.sch.resetSession).not.toHaveBeenCalled();
  });

  it("보여 줄 세션이 바뀌는 전환(둘 다 쉬는 중·일하는 대화로 넘어감)은 지금처럼 바로 새 세션의 계획으로", () => {
    const view = render(<Host activeId="a" />);
    view.rerender(<Host activeId="b" />);
    expect(h.sch.resetSession).toHaveBeenCalledTimes(1);
    send("c", "run_start"); send("c", "answering");
    send("a", "run_start"); send("a", "thinking"); // 뒤에서 둘이 일한다 — 더 최근에 시작한 a 를 보여 주는 중
    expect(layer()).toBe("think");
    h.sch.resetSession.mockClear();
    view.rerender(<Host activeId="c" />); // 일하는 c 로 넘어갔다: 보고 있는 쪽이 먼저
    expect(h.sch.resetSession).toHaveBeenCalledTimes(1);
    expect(layer()).toBe("answer");
  });
});
