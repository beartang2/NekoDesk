// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 지식 노트가 자라는 길(docs/neko-knowledge.md §4·§6·§8). DB·Claude·하위 에이전트는 가짜 */
const h = vi.hoisted(() => ({
  db: new Map<string, string>(),
  mind: { v: 1, notes: [] as { at: string; kind: string; text: string }[], topics: [] },
  claude: true, follow: null as unknown, json: [] as unknown[], sub: vi.fn(async (..._a: unknown[]) => "조사: 새 둥지는 비를 피한다 https://birds.example/n"),
  walks: [] as string[],
}));
vi.mock("../../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.db.get(k) ?? null, set: async (k: string, v: string) => void h.db.set(k, v) },
  memoryApi: { list: async () => [{ id: 1, kind: "fact", content: "사용자 동생 이름은 김하린", created_at: "", use_count: 0 }] },
  knowledgeApi: { list: async () => [...h.db.keys()].filter((k) => k.startsWith("know:")).map((k) => h.db.get(k)!), remove: async (k: string) => void h.db.delete(k) },
  walkLogApi: { list: async () => h.walks, remove: async () => {} },
}));
vi.mock("../llm/llm-transport", () => ({ claudeJson: async () => h.json.shift() ?? null }));
vi.mock("../loop/subagent", () => ({ runSubagent: h.sub }));
vi.mock("../../neko/presence", () => ({ followState: () => h.follow }));
vi.mock("../../stores/settingsStore", async (orig) => ({ ...(await orig<typeof import("../../stores/settingsStore")>()), isClaudeActive: () => h.claude, isBigModel: () => h.claude }));
vi.mock("../../stores/claudeBudget", () => ({ budgetBlockReason: () => null, autoBlockReason: () => null }));
vi.mock("./neko-mind", () => ({
  leaksFact: (t: string) => t.includes("김하린"),
  loadMind: async () => h.mind,
  updateMind: async (fn: (m: typeof h.mind) => typeof h.mind) => { h.mind = fn(h.mind); return h.mind; },
}));

import { growFromWalk, pickWonder, RESEARCH_OVER, researchWonder, seedFromWalks } from "./knowledge-grow";
import { listKnowledge } from "./knowledge-notes";

const NOW = new Date("2026-12-06T09:00:00Z");
const wonder = (i: number, text = `궁금 ${i}`) => ({ at: `2026-11-${String(10 + i).padStart(2, "0")}T00:00:00Z`, kind: "wonder", text });

beforeEach(() => {
  h.db.clear();
  h.mind = { v: 1, notes: [], topics: [] };
  h.claude = true; h.follow = null; h.json = []; h.walks = [];
  h.sub.mockClear();
});

describe("산책 → 노트", () => {
  it("알게 된 것으로 그 주제의 노트를 만들고, 산책이 풀려던 궁금한 것을 목록에서 뺀다", async () => {
    h.mind.notes = [wonder(1, "새는 비를 어디서 피할까"), wonder(2)];
    h.json = [{ topic: "", field: "", add: ["새 둥지는 비를 피한다"], fix: [] }];
    const rec = { id: "1733", learned: ["새 둥지는 비를 피한다"], sources: [{ title: "b", url: "https://b.org/" }] } as never;
    const n = await growFromWalk(rec, { topic: "비 오는 날 새들의 쉼터", field: "새", ask: "새는 비를 어디서 피할까" });
    expect(n).toMatchObject({ topic: "비 오는 날 새들의 쉼터", field: "새", walks: ["1733"], asked: "새는 비를 어디서 피할까" });
    expect(h.mind.notes.map((x) => x.text)).toEqual(["궁금 2"]);
    expect(await growFromWalk({ id: "x", learned: [], sources: [] } as never, { topic: "t" })).toBeNull(); // 알게 된 게 없으면
  });
});

describe("낮잠 조사(§6) — 궁금한 것이 다섯 개를 넘을 때만, 하루 한 번까지", () => {
  it("고르기: 다섯 개 이하면 안 하고, 넘으면 가장 오래된 것 — 이레 안에 조사해 본 것은 건너뛴다", () => {
    const ws = Array.from({ length: RESEARCH_OVER }, (_, i) => wonder(i + 1));
    expect(pickWonder(ws, {}, NOW.getTime())).toBeNull();
    ws.push(wonder(9));
    expect(pickWonder(ws, {}, NOW.getTime())).toBe("궁금 1");
    expect(pickWonder(ws, { "궁금 1": NOW.getTime() - 86_400_000 }, NOW.getTime())).toBe("궁금 2");
    expect(pickWonder(ws, { "궁금 1": NOW.getTime() - 8 * 86_400_000 }, NOW.getTime())).toBe("궁금 1");
  });

  it("조사해 노트를 만들고 그 궁금한 것을 뺀다. 하위 에이전트엔 궁금한 것 한 줄과 웹 검색만 — 같은 날 두 번은 안 한다", async () => {
    h.mind.notes = [...Array.from({ length: 6 }, (_, i) => wonder(i + 1)), wonder(7, "김하린은 뭘 좋아할까")];
    h.json = [{ learned: ["새 둥지는 비를 피한다"] }, { topic: "새 둥지", field: "새", add: ["새 둥지는 비를 피한다"], fix: [] }];
    const n = await researchWonder(undefined, NOW);
    expect(n).toMatchObject({ topic: "새 둥지", asked: "궁금 1", sources: [{ url: "https://birds.example/n" }] });
    const [task, , tools] = h.sub.mock.calls[0] as [string, unknown, string[]];
    expect(task).toContain("궁금한 것: 궁금 1");
    expect(task).not.toMatch(/김하린|기억|성격/);
    expect(tools).toEqual(["web.search"]);
    expect(h.mind.notes.some((x) => x.text === "궁금 1")).toBe(false);
    h.sub.mockClear();
    expect(await researchWonder(undefined, new Date("2026-12-06T20:00:00Z"))).toBeNull();
    expect(h.sub).not.toHaveBeenCalled();
  });

  it("작은 모델·다른 기기가 앞·다섯 개 이하면 안 한다. 못 찾으면 궁금한 것은 그대로", async () => {
    h.mind.notes = Array.from({ length: 6 }, (_, i) => wonder(i + 1));
    h.claude = false;
    expect(await researchWonder(undefined, NOW)).toBeNull();
    h.claude = true; h.follow = "awake";
    expect(await researchWonder(undefined, NOW)).toBeNull();
    h.follow = null;
    h.json = [{ learned: [] }];
    expect(await researchWonder(undefined, NOW)).toBeNull();
    expect(h.mind.notes).toHaveLength(6);
    expect(h.sub).toHaveBeenCalledTimes(1);
    expect(h.db.get("neko_research_tried")).toContain("궁금 1");
    // 답을 못 받으면(null) 이레 표시가 없다 — 그날은 다시 안 하고 다음 날 같은 것을 고른다
    h.db.clear();
    expect(await researchWonder(undefined, NOW)).toBeNull();
    expect(h.db.has("neko_research_tried")).toBe(false);
    expect(await researchWonder(undefined, NOW)).toBeNull();
    expect(h.sub).toHaveBeenCalledTimes(2);
    h.db.clear();
    h.mind.notes = h.mind.notes.slice(0, RESEARCH_OVER);
    expect(await researchWonder(undefined, NOW)).toBeNull();
  });
});

describe("첫 노트(§8) — 쌓인 산책 기록으로 한 번", () => {
  it("노트가 없으면 Haiku 한 번으로 주제별로 묶어 적고, 이미 있으면 안 한다", async () => {
    h.walks = [
      JSON.stringify({ id: "1", start: 1, end: 2, path: [], places: [], learned: ["반그림자 때문"], sources: [{ title: "s", url: "https://s.org/" }], note: "", gift: null }),
      JSON.stringify({ id: "2", start: 3, end: 4, path: [], places: [], learned: [], sources: [], note: "", gift: null }),
    ];
    h.json = [{ notes: [{ topic: "그림자", field: "빛", lines: ["반그림자 때문", "김하린 얘기"], walks: ["1", "없는 번호"] }, { topic: "김하린의 하루", field: "", lines: ["x"], walks: [] }] }];
    expect(await seedFromWalks(undefined, NOW)).toBe(1);
    const [n] = await listKnowledge();
    expect(n).toMatchObject({ topic: "그림자", field: "빛", lines: ["반그림자 때문"], walks: ["1"], sources: [{ url: "https://s.org/" }] });
    expect(await seedFromWalks(undefined, NOW)).toBe(0);
  });
});
