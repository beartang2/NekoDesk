// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/** 네코가 제 일기를 본다(도구 neko.diary — 읽기만). 일기는 맞추는 설정이라 맥·폰 같은 길(diary_list 가짜) */
const h = vi.hoisted(() => ({ raw: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => (cmd === "diary_list" ? h.raw : null) }));

import { diaryText, diaryTitle, type DiaryPage } from "./nekoDiary";
import { getTool } from "../../agent/tool-registry";

const page = (day: string, extra: Partial<DiaryPage> = {}): DiaryPage => ({ day, title: "", text: "## 비 오는 날\n창가에서 오래 있었다.", at: `${day}T22:00:00`, ...extra });

describe("일기 보기", () => {
  it("날짜 없이: 최근부터 날짜·제목(제목이 없으면 본문 첫 글 줄, 표시 없이)", () => {
    const t = diaryText([page("2026-12-08", { title: "산책" }), page("2026-12-07")]);
    expect(t).toBe("일기 2쪽:\n- 2026-12-08 · 산책\n- 2026-12-07 · 비 오는 날");
    expect(diaryText([])).toBe("아직 쓴 일기가 없다");
    const many = Array.from({ length: 35 }, (_, i) => page(`2026-11-${String(30 - (i % 30)).padStart(2, "0")}`));
    expect(diaryText(many).split("\n")).toHaveLength(31);
    expect(diaryText(many)).toContain("일기 35쪽(최근 30쪽만):");
  });

  it("날짜를 주면 그날 글 전부와 낙서 수(날씨는 뺀다). 없는 날이면 최근 쪽 날짜", () => {
    const p = page("2026-12-08", { title: "산책", doodles: [{ v: 1, parts: [] }, { v: 1, parts: [] }] as never, weather: { code: 61, light: 0.2, glow: 0 } });
    expect(diaryText([p], " 2026-12-08 ")).toBe("2026-12-08 · 산책\n## 비 오는 날\n창가에서 오래 있었다.\n(낙서 2개)");
    expect(diaryText([p], "2026-01-01")).toBe("2026-01-01 일기는 없다. 최근 쪽: 2026-12-08");
    expect(diaryTitle(page("d", { title: "", text: "\n\n**첫** 줄" }))).toBe("첫 줄");
  });

  it("도구: 저장된 쪽(망가진 것은 버림)을 읽어 같은 글로", async () => {
    h.raw = [JSON.stringify(page("2026-12-07")), "{망가짐", JSON.stringify(page("2026-12-08", { title: "산책" }))];
    const tool = getTool("neko.diary");
    expect(tool.readOnly).toBe(true);
    expect(tool.summarize(await tool.execute({}))).toBe("일기 2쪽:\n- 2026-12-08 · 산책\n- 2026-12-07 · 비 오는 날");
    expect(tool.summarize(await tool.execute({ day: "2026-12-07" }))).toContain("창가에서 오래 있었다.");
    expect(JSON.stringify(tool)).not.toMatch(/예[:)]|예를 들/);
  });
});
