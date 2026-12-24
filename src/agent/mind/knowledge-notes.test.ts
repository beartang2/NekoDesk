// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 지식 노트(docs/neko-knowledge.md §2·§3·§5·§9). DB·Claude 는 가짜 */
const h = vi.hoisted(() => ({ db: new Map<string, string>(), claude: true, ops: null as unknown, asked: [] as string[] }));
vi.mock("../../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.db.get(k) ?? null, set: async (k: string, v: string) => void h.db.set(k, v) },
  knowledgeApi: {
    list: async () => [...h.db.keys()].filter((k) => k.startsWith("know:")).map((k) => h.db.get(k)!),
    remove: async (k: string) => void h.db.delete(k),
  },
  walkLogApi: { list: async () => [], remove: async () => {} },
}));
vi.mock("../llm/llm-transport", () => ({ claudeJson: async (_m: string, _s: string, text: string) => { h.asked.push(text); if (h.ops instanceof Error) throw h.ops; return h.ops; } }));
vi.mock("../../stores/settingsStore", async (orig) => ({ ...(await orig<typeof import("../../stores/settingsStore")>()), isClaudeActive: () => h.claude, isBigModel: () => h.claude }));
vi.mock("../../stores/claudeBudget", () => ({ budgetBlockReason: () => null, autoBlockReason: () => null }));

import { applyOps, findNote, growNote, KNOW_MAX, knowText, listKnowledge, opsInput, parseNote, saveNote, type KnowNote } from "./knowledge-notes";

const NOW = new Date("2026-12-06T09:00:00Z");
const note = (over: Partial<KnowNote> = {}): KnowNote => ({ id: "n1", topic: "그림자", lines: ["그림자는 빛이 막혀 생긴다"], sources: [], walks: [], past: [], created: "2026-12-01T00:00:00Z", updated: "2026-12-01T00:00:00Z", ...over });
const none = () => false;

beforeEach(() => { h.db.clear(); h.claude = true; h.ops = null; h.asked = []; });

describe("고치기(§5) — 더하거나 고칠 뿐, 지우는 길은 없다", () => {
  it("fix 는 옛 글을 past 로 남기고 바꾸고, add 는 같은·거의 같은 줄을 거른다", () => {
    const n = applyOps(note({ lines: ["태양은 점이다", "그림자는 빛이 막혀 생긴다"] }), {
      fix: [{ n: 1, text: "태양은 보름달만 한 원반이다", why: "점이 아니다" }, { n: 9, text: "없는 줄", why: "" }],
      add: ["그림자는 빛이 막혀 생긴다.", "가장자리가 흐린 건 반그림자 때문"],
    }, NOW);
    expect(n.lines).toEqual(["태양은 보름달만 한 원반이다", "그림자는 빛이 막혀 생긴다", "가장자리가 흐린 건 반그림자 때문"]);
    expect(n.past).toEqual([{ at: NOW.toISOString(), before: "태양은 점이다", after: "태양은 보름달만 한 원반이다", why: "점이 아니다" }]);
    expect(n.updated).toBe(NOW.toISOString());
  });

  it("8줄을 넘으면 가장 오래된 줄을 past 로 밀어낸다", () => {
    const n = applyOps(note({ lines: Array.from({ length: 8 }, (_, i) => `사실 ${i + 1}번 줄입니다`) }), { add: ["새로 안 아홉째 사실"], fix: [] }, NOW);
    expect(n.lines).toHaveLength(8);
    expect(n.lines[7]).toBe("새로 안 아홉째 사실");
    expect(n.past).toEqual([{ at: NOW.toISOString(), before: "사실 1번 줄입니다", why: "밀림" }]);
  });

  it("고칠 때 주는 글: 지금 줄(번호)·고친 기록·새로 알아본 것·원칙 — 예시 없이", () => {
    const text = opsInput(note({ past: [{ at: "x", before: "옛 줄", after: "새 줄", why: "틀림" }] }), ["반그림자"], "그림자");
    expect(text).toContain("## 지금 노트(번호)\n1. 그림자는 빛이 막혀 생긴다");
    expect(text).toContain("- 옛 줄 → 새 줄 (틀림)");
    expect(text).toContain("## 새로 알아본 것\n- 반그림자");
    expect(text).not.toMatch(/예:|예시/);
  });
});

describe("주제 찾기·저장", () => {
  it("같은 주제는 이름이 같거나 거의 같은 장", () => {
    const ns = [note(), note({ id: "n2", topic: "별빛이 깜빡이는 까닭" })];
    expect(findNote(ns, " 그림자 ")?.id).toBe("n1");
    expect(findNote(ns, "별빛이 깜빡이는 이유")?.id).toBe("n2");
    expect(findNote(ns, "해파리")).toBeNull();
  });

  it("이상한 값·http 아닌 출처는 버린다. 상한을 넘으면 오래 안 고친 장부터 지운다", async () => {
    expect(parseNote("{")).toBeNull();
    expect(parseNote(JSON.stringify({ id: "x" }))).toBeNull();
    expect(parseNote(JSON.stringify({ ...note(), sources: [{ title: "", url: "javascript:x" }, { title: "", url: "https://a.org/" }] }))!.sources).toEqual([{ title: "a.org", url: "https://a.org/" }]);
    for (let i = 0; i < KNOW_MAX; i++) h.db.set(`know:o${i}`, JSON.stringify(note({ id: `o${i}`, topic: `주제${i}`, updated: `2026-11-${String(10 + (i % 18)).padStart(2, "0")}T00:00:${String(i % 60).padStart(2, "0")}Z` })));
    await saveNote(note({ id: "new", topic: "새 주제", updated: NOW.toISOString() }));
    const all = await listKnowledge();
    expect(all).toHaveLength(KNOW_MAX);
    expect(all[0].id).toBe("new");
  });
});

describe("노트 자라기", () => {
  it("Claude: Haiku 의 add·fix 를 적용하고 출처·산책·푼 궁금증을 단다. 같은 주제는 그 장을 고친다", async () => {
    h.ops = { topic: "그림자의 가장자리", field: "빛", add: ["가장자리가 흐린 건 반그림자 때문"], fix: [] };
    const a = await growNote({ topic: "그림자 가장자리", learned: ["가장자리가 흐린 건 반그림자 때문"], sources: [{ url: "https://sky.example/a" }], walk: "1733", asked: "그림자는 왜 흐릴까", leaks: none }, undefined, NOW);
    expect(a).toMatchObject({ topic: "그림자의 가장자리", field: "빛", lines: ["가장자리가 흐린 건 반그림자 때문"], walks: ["1733"], asked: "그림자는 왜 흐릴까", sources: [{ title: "sky.example", url: "https://sky.example/a" }] });
    h.ops = { topic: "", field: "", add: ["태양은 보름달만 한 원반이다"], fix: [{ n: 1, text: "가장자리가 흐린 건 태양이 원반이라 생기는 반그림자 때문", why: "까닭을 더 정확히" }] };
    const b = await growNote({ topic: "그림자의 가장자리", learned: ["태양은 원반이다"], leaks: none }, undefined, new Date("2026-12-07T00:00:00Z"));
    expect(b!.id).toBe(a!.id);
    expect(b!.lines).toEqual(["가장자리가 흐린 건 태양이 원반이라 생기는 반그림자 때문", "태양은 보름달만 한 원반이다"]);
    expect(b!.past[0].before).toBe("가장자리가 흐린 건 반그림자 때문");
    expect(await listKnowledge()).toHaveLength(1);
  });

  it("작은 모델·Haiku 실패면 모델 없이 add 만. 사용자 사실이 섞인 줄·주제는 버린다", async () => {
    h.claude = false;
    const leaks = (t: string) => t.includes("김하린");
    const n = await growNote({ topic: "새 둥지", learned: ["새 둥지는 비를 피한다", "김하린이 본 둥지"], leaks }, undefined, NOW);
    expect(n!.lines).toEqual(["새 둥지는 비를 피한다"]);
    expect(h.asked).toHaveLength(0);
    expect(await growNote({ topic: "김하린의 새", learned: ["무엇"], leaks }, undefined, NOW)).toBeNull();
    h.claude = true;
    h.ops = new Error("검토 요청이 거절됐다.");
    const m = await growNote({ topic: "새 둥지", learned: ["둥지는 나뭇가지로 짓는다"], leaks }, undefined, NOW);
    expect(m!.lines).toEqual(["새 둥지는 비를 피한다", "둥지는 나뭇가지로 짓는다"]);
  });

  it("같은 말뿐이면 안 자란다(null)", async () => {
    h.claude = false;
    await growNote({ topic: "그림자", learned: ["그림자는 빛이 막혀 생긴다"], leaks: none }, undefined, NOW);
    expect(await growNote({ topic: "그림자", learned: ["그림자는 빛이 막혀 생긴다."], leaks: none }, undefined, NOW)).toBeNull();
  });
});

describe("읽기 도구 neko.know 의 글", () => {
  it("주제로 찾으면 그 장(줄·출처·산책 링크), 없으면 목록", () => {
    const ns = [note({ sources: [{ title: "글", url: "https://a.org/" }], walks: ["1733"] }), note({ id: "n2", topic: "해파리", lines: ["해파리는 뇌가 없다"] })];
    expect(knowText(ns)).toBe("- 그림자(2026-12-01, 1줄)\n- 해파리(2026-12-01, 1줄)");
    expect(knowText(ns, "그림자")).toBe("그림자(고친 날 2026-12-01)\n- 그림자는 빛이 막혀 생긴다\n출처:\n- 글 https://a.org/\n산책 기록: #walk:1733");
    expect(knowText(ns, "뇌")).toContain("해파리는 뇌가 없다");
    expect(knowText(ns, "우주")).toContain('"우주" 노트는 없어');
    expect(knowText([])).toBe("지식 노트가 아직 없어.");
  });
});
