// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 채팅에서 만든 프로그램을 실험 탭에(docs/neko-chat-files.md §2). 실행 상자(progBox)는 흉내, 모델 호출 없음 */
const h = vi.hoisted(() => ({ check: { ok: true, gl: false } as unknown, checked: 0 }));
vi.mock("../lib/progBox", () => ({
  checkProgram: async () => { h.checked++; return h.check; },
  checkReport: () => "줄 3 에서 멈춤",
}));

import { PROGRAM_HOW, programAdd, summarizeProgramAdd } from "./program-add";
import { getAllTools, getTool, onThisDevice } from "./tool-registry";
import { PROGRAM_MAX, programGifts, useNekoGifts } from "../neko/gifts";
import { useSettingsStore } from "../stores/settingsStore";

const CODE = "app.print('보여')";
const programs = () => programGifts(useNekoGifts.getState().gifts);

beforeEach(() => {
  h.check = { ok: true, gl: false };
  h.checked = 0;
  useNekoGifts.setState({ gifts: [], loaded: true } as never);
});

describe("실험 넣기 도구", () => {
  it("code 없이 부르면 쓰는 법(코드 모양·app 설명)만 — 산책의 공부 노트 원칙·고치기 원칙은 빠진다", async () => {
    const r = await programAdd({ title: "이름" });
    expect(r).toEqual({ added: false, how: PROGRAM_HOW });
    expect(PROGRAM_HOW).toContain("app.frame(fn)");
    expect(PROGRAM_HOW).not.toMatch(/공부 노트|노트에 있는|고치기 원칙/);
    expect(summarizeProgramAdd(r)).toContain("이 꼴로 code 를 써서 다시 불러");
    expect(h.checked).toBe(0);
  });

  it("상자 확인을 통과하면 산책 실험과 같은 꼴로 실험 탭에 넣는다", async () => {
    h.check = { ok: true, gl: true };
    const r = await programAdd({ title: " 이름 ", about: "무엇", how: "누른다", code: CODE });
    expect(r).toEqual({ added: true, title: "이름" });
    expect(summarizeProgramAdd(r)).toBe("실험 탭에 넣었다: 이름");
    const [g] = programs();
    expect(g).toMatchObject({ title: "이름", body: "무엇", program: { v: 1, code: CODE, gl: true, topic: "이름", about: "무엇", how: "누른다", study: "", sources: [] } });
    expect(Date.parse(g.program!.made)).not.toBeNaN();
  });

  it("확인에서 오류면 넣지 않고 보고를 돌려준다(모델이 고쳐 다시 부른다)", async () => {
    h.check = { ok: false, kind: "hang", message: "응답 없음" };
    await expect(programAdd({ title: "이름", code: CODE })).rejects.toThrow(/고쳐서 다시 불러\.\n줄 3 에서 멈춤/);
    expect(programs()).toHaveLength(0);
  });

  it("실험 탭이 꽉 찼으면(상한) 상자를 돌리지도 않고 알린다. 이름이 비면 오류", async () => {
    const full = Array.from({ length: PROGRAM_MAX }, (_, i) => ({ id: `p${i}`, at: new Date(2026, 0, 1, 0, i).toISOString(), title: `p${i}`, body: "", shape: { v: 1, parts: [] }, program: { v: 1, code: "x", gl: false, topic: "", about: "", how: "", study: "", sources: [], made: "" } }));
    useNekoGifts.setState({ gifts: full } as never);
    await expect(programAdd({ title: "이름", code: CODE })).rejects.toThrow(`꽉 찼어(${PROGRAM_MAX}개)`);
    expect(h.checked).toBe(0);
    await expect(programAdd({ title: " ", code: CODE })).rejects.toThrow("title");
  });

  it("맥·Claude 에서만 보이고(폰은 실험을 보기만), 설명에 예시가 없다", () => {
    useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5" });
    expect(getAllTools().map((t) => t.name)).toContain("program.add");
    expect(onThisDevice("program.add", true)).toBe(false);
    useSettingsStore.setState({ llmUrl: "http://127.0.0.1:8803" });
    expect(getAllTools().map((t) => t.name)).not.toContain("program.add");
    const t = getTool("program.add");
    expect(t.description + JSON.stringify(t.params)).not.toMatch(/예:|예시|예\)/);
  });
});
