// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 채팅에서 만든 프로그램을 실험 탭에(docs/neko-chat-files.md §2). 실행 상자(progBox)는 흉내, 모델 호출 없음 */
const h = vi.hoisted(() => ({ check: { ok: true, gl: false } as unknown, checked: 0, phone: false, set: vi.fn(async (..._a: unknown[]) => undefined) }));
vi.mock("../../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return h.phone; } }));
vi.mock("../../api/tauri", async (orig) => ({ ...(await orig<object>()), settingsApi: { get: async () => null, set: h.set }, giftsApi: { add: async () => {}, patch: async () => {}, remove: async () => {} } }));
vi.mock("../../lib/sandbox/progBox", () => ({
  checkProgram: async () => { h.checked++; return h.check; },
  checkReport: () => "줄 3 에서 멈춤",
}));

import { PROGRAM_HOW, programAdd, summarizeProgramAdd } from "./program-add";
import { getAllTools, getTool, onThisDevice } from "../tool-registry";
import { PROGRAM_MAX, programGifts, useNekoGifts } from "../../neko/gifts";
import { useSettingsStore } from "../../stores/settingsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useSessionStore } from "../../stores/sessionStore";

const CODE = "app.print('보여')";
const programs = () => programGifts(useNekoGifts.getState().gifts);

beforeEach(() => {
  h.check = { ok: true, gl: false };
  h.checked = 0;
  h.phone = false;
  h.set.mockClear();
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

  it("Claude 에서만 보이고(맥·폰 — 폰은 HTML 파일만), 설명에 예시가 없다", () => {
    useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5" });
    expect(getAllTools().map((t) => t.name)).toContain("program.add");
    expect(onThisDevice("program.add", true)).toBe(true);
    useSettingsStore.setState({ llmUrl: "http://127.0.0.1:8803" });
    expect(getAllTools().map((t) => t.name)).not.toContain("program.add");
    const t = getTool("program.add");
    expect(t.description + JSON.stringify(t.params)).not.toMatch(/예:|예시|예\)/);
  });
});

/** 이번 대화에서 네코가 만든 HTML 파일(파일 카드)을 HTML 실험으로(사용자 결정 2026-12-10) */
describe("HTML 파일을 실험 탭에", () => {
  const b64 = (t: string) => {
    const b = new TextEncoder().encode(t);
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const PAGE = "<h1>빛</h1><script>1</script>";
  function chat(files: { name: string; data: string }[], live = false) {
    useSessionStore.setState({ activeId: "s1" } as never);
    const att = files.map((f) => ({ name: f.name, size: 1, type: "text/html", content: "", data: f.data }));
    useMessageStore.setState({ messages: { s1: [
      { id: "u", role: "user", content: "만들어 줘", time: "" },
      live
        ? { id: "a", role: "assistant", content: "", time: "", isStreaming: true, steps: [{ id: 1, thought: "", tool: "code.exec", params: {}, result: {}, summary: "", status: "done", madeFiles: files.map((f) => ({ ...f, mime: "text/html", size: 1, path: "" })) }] }
        : { id: "a", role: "assistant", content: "만들었어", time: "", attachments: att },
    ] } } as never);
  }

  it.each([false, true])("맥·폰(%s): 본문은 맞추는 설정 proghtml:<id> 에, 칸은 html 실험으로 — 상자는 안 돌린다", async (phone) => {
    h.phone = phone;
    chat([{ name: "light.html", data: `data:text/html;base64,${b64(PAGE)}` }]);
    const r = await programAdd({ title: "빛", about: "빛 실험", how: "누른다", file: "light.html" });
    expect(r).toEqual({ added: true, title: "빛" });
    const [g] = programs();
    expect(g.program).toMatchObject({ html: true, code: "", gl: false, topic: "빛", about: "빛 실험", how: "누른다" });
    expect(h.set).toHaveBeenCalledWith(`proghtml:${g.id}`, PAGE);
    expect(h.checked).toBe(0);
  });

  it("이번 답에서 막 만든 것(단계의 madeFiles)도 찾는다", async () => {
    chat([{ name: "now.html", data: `data:text/html;base64,${b64("<p>지금</p>")}` }], true);
    await programAdd({ title: "지금", file: "now.html" });
    expect(h.set).toHaveBeenCalledWith(expect.stringMatching(/^proghtml:/), "<p>지금</p>");
  });

  it("없는 이름·동기화로 본문이 빠진 것·너무 큰 것은 넣지 않고 까닭을 돌려준다", async () => {
    chat([{ name: "gone.html", data: "" }, { name: "big.html", data: `data:text/html;base64,${b64("가".repeat(210_000))}` }]);
    await expect(programAdd({ title: "x", file: "none.html" })).rejects.toThrow("'none.html' 이 없어");
    await expect(programAdd({ title: "x", file: "gone.html" })).rejects.toThrow("만든 기기에서");
    await expect(programAdd({ title: "x", file: "big.html" })).rejects.toThrow("너무 커(600KB");
    expect(programs()).toHaveLength(0);
    expect(h.set).not.toHaveBeenCalled();
  });

  it("꽉 찼으면 HTML 도 못 넣는다. 폰은 상자 JS(code)를 안 받고 file 을 달라고 한다", async () => {
    const full = Array.from({ length: PROGRAM_MAX }, (_, i) => ({ id: `p${i}`, at: new Date(2026, 0, 1).toISOString(), title: `p${i}`, body: "", shape: { v: 1, parts: [] }, program: { v: 1, code: "", html: true, gl: false, topic: "", about: "", how: "", study: "", sources: [], made: "" } }));
    useNekoGifts.setState({ gifts: full } as never);
    chat([{ name: "a.html", data: `data:text/html;base64,${b64("<p>a</p>")}` }]);
    await expect(programAdd({ title: "a", file: "a.html" })).rejects.toThrow("꽉 찼어");
    useNekoGifts.setState({ gifts: [] } as never);
    h.phone = true;
    await expect(programAdd({ title: "a", code: CODE })).rejects.toThrow("file 로");
    await expect(programAdd({ title: "a" })).rejects.toThrow("file 로");
    expect(h.checked).toBe(0);
  });
});
