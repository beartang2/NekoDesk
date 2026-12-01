// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import appSource from "../App.tsx?raw";

// Tauri 처럼: 듣기는 바로 붙고, 끊는 함수는 IPC 가 돌아와야(flush) 손에 들어온다
const h = vi.hoisted(() => ({
  handlers: new Set<(e: { payload: unknown }) => void>(),
  pending: [] as (() => void)[],
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_event: string, cb: (e: { payload: unknown }) => void) => {
    h.handlers.add(cb);
    return new Promise((resolve) => h.pending.push(() => resolve(() => h.handlers.delete(cb))));
  },
}));

import { useTauriEvent } from "./useTauriEvent";

const emit = (payload: unknown) => { for (const cb of [...h.handlers]) cb({ payload }); };
const flush = async () => { for (const f of h.pending.splice(0)) f(); await Promise.resolve(); };

/** App 처럼: 렌더마다 새 pool 이 오고, 질문 하나에 대화 하나를 연다 */
function Host({ made, n }: { made: string[]; n: number }) {
  const pool = { open: (q: string) => made.push(`${q}#${n}`) };
  useTauriEvent<string>("quick-ask", ({ payload }) => pool.open(payload));
  return null;
}

afterEach(async () => { cleanup(); await flush(); h.handlers.clear(); });

describe("빠른 질문 리스너는 한 번만 붙는다(사용자: 한 번 보냈는데 ⚡ 대화 3개)", () => {
  it("여러 번 다시 그려진 뒤에도 이벤트 하나에 대화 하나, 그것도 최신 pool 로", () => {
    const made: string[] = [];
    const { rerender } = render(<Host made={made} n={0} />);
    for (let n = 1; n <= 5; n++) rerender(<Host made={made} n={n} />); // 답 쓰는 중·네코 움직임으로 자주 그린다
    emit("질문");
    expect(made).toEqual(["질문#5"]);
  });

  it("떼면 끊는 IPC 가 돌아오기 전에 온 이벤트도 받지 않는다", () => {
    const made: string[] = [];
    const { unmount } = render(<Host made={made} n={0} />);
    unmount();
    emit("질문");
    expect(made).toEqual([]);
  });

  it("App 의 빠른 질문은 이 훅으로 듣는다(렌더마다 바뀌는 deps 로 다시 붙이지 않는다)", () => {
    expect(appSource).toContain("useTauriEvent<QuickAskPayload>(QUICK_ASK_EVENT,");
    expect(appSource).not.toContain("listen<QuickAskPayload>(QUICK_ASK_EVENT");
  });
});
