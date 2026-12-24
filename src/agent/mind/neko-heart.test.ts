import { beforeEach, describe, expect, it, vi } from "vitest";

/** 네코의 속마음(docs/neko-heart.md §2): 읽기·옛 키 옮겨 오기·상한·재료 글·비밀 숨김·굳힌 노트 빼기 */
const h = vi.hoisted(() => ({ kv: new Map<string, string>() }));
vi.mock("../../api/tauri", () => ({ settingsApi: { get: async (k: string) => h.kv.get(k) ?? null, set: async (k: string, v: string) => void h.kv.set(k, v) } }));

import { clipLine, heartLines, LINE_ASK, LINE_MAX, loadHeart, markTold, parseHeart, removeTrait, SECRETS_MAX, TRAITS_MAX, unfolded, untoldSecrets, type Trait } from "./neko-heart";

const t = (id: string, kind: string, text: string, n = 1, extra: Partial<Trait> = {}) => ({ id, kind, text, since: "2026-11-20", at: "2026-11-22", n, ...extra });
beforeEach(() => h.kv.clear());

describe("속마음 읽기", () => {
  it("모르는 갈래(옛 갈래 포함)·빈 글·겹친 번호·날짜 없는 줄은 버리고, 털어놓은 날은 비밀에만", () => {
    const got = parseHeart(JSON.stringify({ v: 2, traits: [
      t("a", "interest", "햇볕"), t("a", "interest", "겹친 번호"), t("b", "like", "옛 갈래"), t("c", "temper", "  "),
      { id: "d", kind: "value", text: "날짜 없음" }, t("e", "temper", "버릇", 2, { told: "2026-11-23" }), t("f", "secret", "비밀", 1, { told: "2026-11-23" }),
    ], folded: "2026-11-22T10:00:00Z", day: "2026-11-22" }));
    expect(got.traits.map((x) => x.id)).toEqual(["a", "e", "f"]);
    expect(got.traits.find((x) => x.id === "e")?.told).toBeUndefined();
    expect(got.traits.find((x) => x.id === "f")?.told).toBe("2026-11-23");
    expect(got).toMatchObject({ folded: "2026-11-22T10:00:00Z", day: "2026-11-22" });
    expect(got.review).toBeUndefined();
    expect(parseHeart("엉망")).toEqual({ v: 2, traits: [] });
  });
  it("새 키가 없으면 옛 키(0.1.30–0.1.31)를 옮겨 온다 — 갈래를 바꾸고 훑기 표시를 붙이고, 굳힌 날은 안 가져온다. 새 키가 있으면 옛 키는 안 본다", async () => {
    h.kv.set("neko_heart", JSON.stringify({ traits: [t("a", "like", "햇볕"), t("b", "dislike", "청소기"), t("c", "habit", "기지개"), t("d", "fear", "천둥"), t("e", "rule", "밥은 천천히"), t("f", "secret", "비밀")], folded: "2026-11-22T10:00:00Z", day: "2026-11-23" }));
    const got = await loadHeart();
    expect(got.traits.map((x) => x.kind)).toEqual(["interest", "value", "temper", "temper", "value", "secret"]);
    expect(got).toMatchObject({ review: true, folded: "2026-11-22T10:00:00Z" });
    expect(got.day).toBeUndefined();
    h.kv.set("neko_heart2", JSON.stringify({ traits: [t("z", "identity", "새 줄")] }));
    expect((await loadHeart()).traits.map((x) => x.id)).toEqual(["z"]);
    h.kv.clear();
    expect(await loadHeart()).toEqual({ v: 2, traits: [] });
  });
  it("상한: 성격 40개(사건 수 적은 것부터 뺀다), 안 털어놓은 비밀 5개", () => {
    const many = Array.from({ length: 45 }, (_, i) => t(`x${i}`, "interest", `관심 ${i}`, i + 1));
    expect(parseHeart(JSON.stringify({ traits: many })).traits).toHaveLength(TRAITS_MAX);
    expect(parseHeart(JSON.stringify({ traits: many })).traits.some((x) => x.id === "x0")).toBe(false);
    const secrets = Array.from({ length: 8 }, (_, i) => t(`s${i}`, "secret", `비밀 ${i}`));
    expect(untoldSecrets(parseHeart(JSON.stringify({ traits: secrets })))).toHaveLength(SECRETS_MAX);
  });
});

describe("재료 글", () => {
  const heart = parseHeart(JSON.stringify({ traits: [t("a", "interest", "창가 햇볕", 3), t("s", "secret", "밤마다 몰래 하는 것"), t("k", "secret", "털어놓은 것", 1, { told: "2026-11-23" })] }));
  it("자기 마음(all)엔 안 털어놓은 비밀도 보이고, 사용자가 보는 글(told)엔 털어놓은 것까지만", () => {
    expect(heartLines(heart, { secrets: "all" })).toContain("밤마다 몰래 하는 것");
    const told = heartLines(heart, { secrets: "told" });
    expect(told).not.toContain("밤마다 몰래 하는 것");
    expect(told).toContain("털어놓은 것");
    expect(told.split("\n")[0]).toContain("창가 햇볕"); // 사건 수 많은 순
    expect(heartLines(heart, { secrets: "all", ids: true })).toContain("- a [관심사]");
  });
  it("굳힌 노트(folded 앞)는 뺀다", () => {
    const notes = [{ at: "2026-11-21T00:00:00Z" }, { at: "2026-11-22T10:00:00Z" }, { at: "2026-11-23T00:00:00Z" }];
    expect(unfolded(notes, { v: 2, traits: [], folded: "2026-11-22T10:00:00Z" })).toEqual([{ at: "2026-11-23T00:00:00Z" }]);
    expect(unfolded(notes, { v: 2, traits: [] })).toHaveLength(3);
  });
});

describe("바꾸기", () => {
  it("털어놓으면 그 비밀에만 날이 붙고, 지우면 빠진다(저장된 값 위에)", async () => {
    h.kv.set("neko_heart2", JSON.stringify({ traits: [t("s", "secret", "비밀"), t("a", "interest", "햇볕")] }));
    await markTold("s", "2026-11-23");
    await markTold("a", "2026-11-23");
    let got = await loadHeart();
    expect(got.traits.map((x) => x.told)).toEqual(["2026-11-23", undefined]);
    got = await removeTrait("a");
    expect(got.traits.map((x) => x.id)).toEqual(["s"]);
    expect(JSON.parse(h.kv.get("neko_heart2")!).traits).toHaveLength(1);
  });
});

/** 한 줄 길이(0.1.36 — 60자에서 문장 가운데가 잘려 설정에서 펼쳐도 잘린 글이 보였다) */
describe("한 줄 다듬기(clipLine)", () => {
  const len = (s: string) => [...s].length;
  it("상한 안이면 그대로(공백만 한 칸으로), 상한은 알려 주는 길이보다 넉넉하다", () => {
    expect(clipLine("  창가   햇볕이 좋다 ")).toBe("창가 햇볕이 좋다");
    expect(clipLine(42)).toBe("");
    expect(LINE_MAX).toBeGreaterThan(LINE_ASK);
    const fits = `${"가".repeat(LINE_ASK)} 조금 넘친 끝`;
    expect(clipLine(fits)).toBe(fits);
  });

  it("넘치면 상한 안의 마지막 문장 끝에서 끊는다(… 없이)", () => {
    const a = `${"가".repeat(50)}. ${"나".repeat(40)}다! ${"다".repeat(60)} 라`;
    expect(clipLine(a)).toBe(`${"가".repeat(50)}. ${"나".repeat(40)}다!`);
  });

  it("문장 끝이 없으면 마지막 띄어쓰기에서 끊고 … — 낱말 가운데서 안 끊는다", () => {
    const words = Array.from({ length: 40 }, (_, i) => `낱말${i}`).join(" ");
    const out = clipLine(words);
    expect(out.endsWith("…")).toBe(true);
    expect(len(out)).toBeLessThanOrEqual(LINE_MAX);
    expect(words.startsWith(`${out.slice(0, -1)} `)).toBe(true);
  });

  it("띄어쓰기 없는 긴 글은 그냥 자르되 이모지를 반으로 가르지 않는다", () => {
    const out = clipLine("😺".repeat(LINE_MAX + 5));
    expect(len(out)).toBe(LINE_MAX);
    expect(out).toBe(`${"😺".repeat(LINE_MAX - 1)}…`);
  });

  it("속마음 줄은 예전 60자보다 긴 글을 그대로 읽는다", () => {
    const text = `${"가".repeat(70)} 끝`;
    const h = parseHeart(JSON.stringify({ traits: [{ id: "a", kind: "interest", text, since: "2026-11-20" }] }));
    expect(h.traits[0].text).toBe(text);
  });
});
