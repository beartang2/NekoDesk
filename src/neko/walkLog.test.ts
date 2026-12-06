// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 산책 기록(docs/neko-walk-log.md): 칸·솎기·출처·저장·상한·도구 글. DB 는 가짜 */
const db = vi.hoisted(() => new Map<string, string>());
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => db.get(k) ?? null, set: async (k: string, v: string) => void db.set(k, v) },
  walkLogApi: {
    list: async () => [...db.keys()].filter((k) => k.startsWith("walk:")).sort().map((k) => db.get(k)!),
    remove: async (k: string) => { if (!k.startsWith("walk:")) throw new Error("산책 기록 키가 아니야"); db.delete(k); },
  },
}));

import { addWalkRecord, BACK_LINE, findUrls, httpSources, listWalkLog, takeWalkOffer, thinPath, WALK_LOG_GATE, WALK_LOG_MAX, walkBubble, walkChat, walkLogText, walkRecord, type WalkRecord } from "./walkLog";
import type { Walk } from "../lib/walk";

const T0 = new Date(2026, 11, 5, 18, 10).getTime();
const walk = (n = 10): Walk => ({
  home: { lat: 37.5, lon: 127 },
  onMap: true,
  places: [{ name: "작은 공원", lat: 37.51, lon: 127.01, category: "Park" } as never],
  path: Array.from({ length: n }, (_, i) => [i, i, T0 + i * 60_000] as [number, number, number]),
  done: true,
});
const rec = (id: number, extra: Partial<WalkRecord> = {}): WalkRecord => ({ ...walkRecord({ ...walk(2), path: [[0, 0, id], [1, 1, id + 1]] }, { note: "", learned: [], sources: [] }, null), ...extra });

beforeEach(() => { db.clear(); localStorage.clear(); });

describe("기록 한 건", () => {
  it("지도 칸은 Walk 그대로(길은 솎는다), 일지·알아온 것·출처·선물이 들어간 곳 — 내부 값·단기기억은 없다", () => {
    const r = walkRecord(walk(400), {
      note: "골목을 걸었어.",
      learned: ["반그림자는 태양 원반 때문"],
      sources: [{ title: "", url: "https://example.org/a" }, { title: "로컬", url: "file:///Users/x/a" }],
      ref: "gift-1",
    }, { kind: "trinket", title: "솔방울", body: "단단해", place: { name: "작은 공원", lat: 1, lon: 2 } as never });
    expect(r).toMatchObject({
      id: String(T0), start: T0, end: T0 + 399 * 60_000, home: { lat: 37.5, lon: 127 }, onMap: true,
      note: "골목을 걸었어.", learned: ["반그림자는 태양 원반 때문"],
      sources: [{ title: "example.org", url: "https://example.org/a" }],
      gift: { kind: "trinket", title: "솔방울", body: "단단해", ref: "gift-1" },
      pin: { name: "작은 공원" },
    });
    expect(r.path).toHaveLength(120);
    expect(r.path[0][2]).toBe(T0);
    expect(r.path[119][2]).toBe(T0 + 399 * 60_000);
    expect(Object.keys(r).sort()).toEqual(["end", "gift", "home", "id", "learned", "note", "onMap", "path", "pin", "places", "sources", "start"]);
  });

  it("짧은 길은 그대로, 출처는 http·https 만·같은 주소 한 번·5개까지, 글 속 주소는 끝 문장부호를 뗀다", () => {
    expect(thinPath(walk(5).path)).toHaveLength(5);
    expect(findUrls("참고: https://a.com/x. 그리고 (https://b.org/y) 또 https://a.com/x")).toEqual([
      { title: "a.com", url: "https://a.com/x" }, { title: "b.org", url: "https://b.org/y" },
    ]);
    expect(httpSources(Array.from({ length: 9 }, (_, i) => ({ url: `https://s${i}.com/` })))).toHaveLength(5);
    expect(httpSources([{ url: "javascript:alert(1)" }, { url: "아무 글" }])).toEqual([]);
  });
});

describe("저장", () => {
  it("한 건씩 walk:<id> 키로, 최신순으로 읽고, 이상한 값은 건너뛴다", async () => {
    await addWalkRecord(rec(1000));
    await addWalkRecord(rec(3000));
    db.set("walk:broken", "{");
    expect((await listWalkLog()).map((r) => r.id)).toEqual(["3000", "1000"]);
    expect(JSON.parse(db.get("walk:1000")!).id).toBe("1000");
  });

  it(`상한(${WALK_LOG_MAX}건)을 넘으면 가장 오래된 것부터 지운다`, async () => {
    for (let i = 1; i <= WALK_LOG_MAX + 2; i++) db.set(`walk:${i * 1000}`, JSON.stringify(rec(i * 1000)));
    await addWalkRecord(rec(999_999));
    const ids = (await listWalkLog()).map((r) => r.id);
    expect(ids).toHaveLength(WALK_LOG_MAX);
    expect(ids).not.toContain("1000");
    expect(ids).not.toContain("3000");
    expect(ids[0]).toBe("999999");
  });
});

describe("도구 walk.log 의 글", () => {
  it("언제·들른 곳·일지·알아온 것·선물과 기록 링크 — 좌표·길은 없다", () => {
    const r = walkRecord(walk(3), { note: "골목을 걸었어.", learned: ["새 둥지는 비를 피한다"], sources: [] }, { kind: "link", title: "새 둥지 글", body: "읽어 봐", url: "https://x.org" });
    const text = walkLogText([r]);
    expect(text).toContain(`· 들른 곳: 작은 공원 · 기록: #walk:${T0}`);
    expect(text).toContain("일지: 골목을 걸었어.");
    expect(text).toContain("알아온 것:\n- 새 둥지는 비를 피한다");
    expect(text).toContain("선물(link): 새 둥지 글 — 읽어 봐");
    expect(text).not.toMatch(/37\.5|127|lat|lon/);
    expect(walkLogText([])).toBe("산책 기록이 아직 없어.");
  });
});

it("대화에서 일지를 빼는 스위치는 꺼져 있다(기록 페이지와 같이 켠다)", () => {
  expect(WALK_LOG_GATE.chatless).toBe(false);
});

describe("대화 대신 말풍선(스위치를 켰을 때 — 사용자 2026-12-06: 대화에 뭐 남기지 말고 말풍선으로)", () => {
  const report = { content: "일지 글\n\n**선물: 솔방울**", prompt: "일지 글\n\n[산책하며 알게 된 것]" };
  it("꺼져 있으면 지금처럼 일지 전부(단기기억까지), 켜면 대화엔 아무것도 안 붙인다", () => {
    expect(walkChat(report, false)).toEqual({ content: report.content, prompt: report.prompt });
    expect(walkChat(report, true)).toBeNull();
    expect(walkChat(report)).toEqual({ content: report.content, prompt: report.prompt }); // 지금은 꺼져 있다
  });
  it("말풍선: 네코의 한 마디(없으면 짧은 기본 말) + 놀이 선물 줄", () => {
    expect(walkBubble({ back: " 바람이 좋았어 " })).toBe("바람이 좋았어");
    expect(walkBubble({ back: "", offer: { word: "사과" } })).toBe(`${BACK_LINE}\n끝말잇기: "사과" — "과"로 시작하는 낱말로 이어 줘`);
  });
  it("끝말잇기 첫 낱말은 가장 최근 기록에서, 시간 안이면 이 기기에서 한 번만 받는다", async () => {
    const now = 5_000_000;
    await addWalkRecord({ ...rec(1000), offer: { game: "wordchain", word: "옛말", at: 1000 } });
    await addWalkRecord({ ...rec(2000), offer: { game: "wordchain", word: "사과", at: now - 1000 } });
    expect(await takeWalkOffer(now, 60_000)).toEqual({ game: "wordchain", word: "사과", at: now - 1000 });
    expect(await takeWalkOffer(now, 60_000)).toBeNull(); // 돌아와서 처음 보낸 말 한 번에만
    await addWalkRecord({ ...rec(3000), offer: { game: "wordchain", word: "나무", at: now - 120_000 } });
    expect(await takeWalkOffer(now, 60_000)).toBeNull(); // 시간이 지났다
    await addWalkRecord(rec(4000));
    expect(await takeWalkOffer(now, 60_000)).toBeNull(); // 마지막 산책엔 놀이 선물이 없다
  });
});
