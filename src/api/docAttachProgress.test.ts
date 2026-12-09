import { describe, expect, it, vi } from "vitest";

/** 붙이는 칩의 진행 막대: docApi.attach 가 x-job 을 달아 보내고 그 일의 doc-attach-progress 만 듣고, 끝나면 그만 듣는다 */
const h = vi.hoisted(() => ({
  heard: null as null | ((e: { payload: { job: string; done: number; total: number } }) => void),
  unlisten: vi.fn(),
  headers: {} as Record<string, string>,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, cb: typeof h.heard) => { h.heard = cb; return h.unlisten; }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (_cmd: string, _body: unknown, opt: { headers: Record<string, string> }) => {
    h.headers = opt.headers;
    h.heard!({ payload: { job: "남의 일", done: 1, total: 2 } });
    h.heard!({ payload: { job: opt.headers["x-job"], done: 30, total: 120 } });
    return { ref: { hash: "a", kind: "pdf", parts: 120 }, text: "", truncated: false, warnings: [] };
  }),
}));

import { docApi } from "./tauri";

describe("docApi.attach 진행", () => {
  it("제 일의 쪽 진행만 0–1 로 알리고 끝나면 그만 듣는다", async () => {
    const seen: number[] = [];
    await docApi.attach(new File(["%PDF"], "큰.pdf"), (p) => seen.push(p));
    expect(h.headers["x-job"]).toBeTruthy();
    expect(seen).toEqual([0.25]);
    expect(h.unlisten).toHaveBeenCalledTimes(1);
  });

  it("진행을 안 받으면 x-job 도 듣기도 없다", async () => {
    h.unlisten.mockClear();
    h.heard = () => {};
    await docApi.attach(new File(["%PDF"], "작은.pdf"));
    expect(h.headers["x-job"]).toBeUndefined();
    expect(h.unlisten).not.toHaveBeenCalled();
  });
});
