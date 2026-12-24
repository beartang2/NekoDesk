// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
// @ts-expect-error — 시험에서만 node:fs 로 원본 글을 읽는다(@types/node 없음)
import { readFileSync } from "node:fs";

/** 모의 상자의 실행 하나: 상자가 부를 함수를 붙잡아 두고, 창이 부른 것을 적는다 */
function fakeRun(code: string) {
  const on: Record<string, (v: unknown) => void> = {};
  return {
    code,
    on,
    onFrame: (fn: (v: unknown) => void) => { on.frame = fn; },
    onControls: (fn: (v: unknown) => void) => { on.controls = fn; },
    onText: (fn: (v: unknown) => void) => { on.text = fn; },
    onStop: (fn: (v: unknown) => void) => { on.stop = fn; },
    pointer: vi.fn(), key: vi.fn(), control: vi.fn(), resize: vi.fn(), visible: vi.fn(),
    stop: vi.fn(function (this: { on: Record<string, (v: unknown) => void> }) { this.on.stop?.({ kind: "closed" }); }),
  };
}
type Run = ReturnType<typeof fakeRun>;

const h = vi.hoisted(() => ({
  runs: [] as Run[],
  starts: [] as { code: string; o: { w: number; h: number; dpr: number; theme: Record<string, unknown> } }[],
  events: new Map<string, (e: { payload: unknown }) => void>(),
  invoke: vi.fn(async (_cmd: string, _args?: unknown) => null as unknown),
  emitTo: vi.fn(async (_to: string, _ev: string, _p: unknown) => {}),
  close: vi.fn(async () => {}),
  setTitle: vi.fn(async (_t: string) => {}),
  transfer: vi.fn((_b: unknown) => {}),
  ro: [] as (() => void)[],
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (ev: string, cb: (e: { payload: unknown }) => void) => { h.events.set(ev, cb); return () => h.events.delete(ev); },
  emit: async () => {},
  emitTo: h.emitTo,
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "neko-program", close: h.close, setTitle: h.setTitle }) }));
vi.mock("../../lib/window-theme", () => ({ syncWindowTheme: () => {}, followWindowTheme: () => () => {} }));
vi.mock("../windowSync", () => ({ startNekoWindowSync: () => {} }));
vi.mock("../../lib/sandbox/progBox", () => ({
  startProgram: (code: string, o: (typeof h.starts)[number]["o"]) => {
    h.starts.push({ code, o });
    const r = fakeRun(code);
    h.runs.push(r);
    return r;
  },
}));

import { ProgramRunner } from "./ProgramRunner";
import { openProgram, PROGRAM_OPEN_EVENT, PROGRAM_OPEN_KEY } from "./programWindow";
import { ProgramLink, ProgramLinkId } from "./ProgramLink";
import { useNekoGifts, type NekoGift } from "../gifts";
import { parseMeta, serializeMeta } from "../../hooks/useAgentLoop";

const prog = (id: string, code: string, extra: Partial<NekoGift> = {}): NekoGift => ({
  id, at: "2026-12-02T00:00:00.000Z", title: `이름 ${id}`, body: "", shape: null as unknown as NekoGift["shape"],
  program: { v: 1, code, gl: false, topic: "주제", about: "무엇인지", how: "누르면 바뀐다", study: "", sources: [{ url: "https://example.com/a", title: "읽은 글" }], made: "2026-12-02T00:00:00.000Z" },
  ...extra,
});
const plain: NekoGift = { id: "toy", at: "2026-12-01T00:00:00.000Z", title: "공", body: "", shape: null as unknown as NekoGift["shape"] };

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const last = () => h.runs[h.runs.length - 1];
/** 상자를 동적으로 불러오니(폰 번들에 안 들게) 첫 불러오기는 바쁠 때 한 틱보다 늦다 — n 번째 실행이 뜰 때까지 */
const started = (n: number) => act(() => vi.waitFor(() => expect(h.starts).toHaveLength(n)));

async function open(id = "p1") {
  localStorage.setItem(PROGRAM_OPEN_KEY, id);
  const view = render(<ProgramRunner />);
  await started(1);
  return view;
}

beforeEach(() => {
  useNekoGifts.setState({ gifts: [prog("p1", "code-1"), prog("p2", "code-2"), plain], loaded: true });
  // jsdom 엔 크기·ResizeObserver·bitmaprenderer 가 없다
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 300 });
  vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { h.ro.push(cb); } observe() {} disconnect() {} });
  HTMLCanvasElement.prototype.getContext = ((kind: string) => (kind === "bitmaprenderer" ? { transferFromImageBitmap: h.transfer } : null)) as never;
});
afterEach(() => {
  cleanup();
  h.runs.length = 0;
  h.starts.length = 0;
  h.events.clear();
  h.ro.length = 0;
  localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("openProgram — 실험 탭 실행 버튼·일지 링크가 같이 부른다", () => {
  it("프로그램 선물이면 id 를 두고 실행 창을 띄운 뒤 떠 있던 창에도 알린다", async () => {
    openProgram("p1");
    await settle();
    expect(localStorage.getItem(PROGRAM_OPEN_KEY)).toBe("p1");
    expect(h.invoke).toHaveBeenCalledWith("panel_open", { kind: "neko-program" });
    expect(h.emitTo).toHaveBeenCalledWith("neko-program", PROGRAM_OPEN_EVENT, "p1");
  });

  it("지워졌거나 프로그램이 아닌 선물이면 아무 일도 안 한다", async () => {
    openProgram("없음");
    openProgram("toy");
    await settle();
    expect(h.invoke).not.toHaveBeenCalled();
    expect(localStorage.getItem(PROGRAM_OPEN_KEY)).toBeNull();
  });

  it("폰에선 아무 일도 안 한다(실행 없음, 사용자 결정)", async () => {
    vi.resetModules();
    vi.doMock("../../lib/platform", () => ({ IS_PHONE: true }));
    const gifts = await import("../gifts");
    gifts.useNekoGifts.setState({ gifts: [prog("p1", "code-1")], loaded: true });
    const { openProgram: phoneOpen } = await import("./programWindow");
    phoneOpen("p1");
    await settle();
    expect(h.invoke).not.toHaveBeenCalled();
    vi.doUnmock("../../lib/platform");
  });
});

describe("실행 창(맥) — 상자를 띄우고 그림·조작·글·멈춤을 보인다", () => {
  it("연 선물의 코드를 창 크기·테마와 함께 상자에 넘기고, 창 제목을 프로그램 이름으로", async () => {
    await open();
    expect(h.starts).toHaveLength(1);
    expect(h.starts[0].code).toBe("code-1");
    expect(h.starts[0].o).toMatchObject({ w: 400, h: 300, dpr: 1 });
    expect(Object.keys(h.starts[0].o.theme).sort()).toEqual(["accent", "bg", "dark", "fg"]);
    expect(h.setTitle).toHaveBeenCalledWith("이름 p1");
  });

  it("받은 그림을 캔버스 크기에 맞춰 옮긴다", async () => {
    const { container } = await open();
    const bitmap = { width: 800, height: 600, close: vi.fn() };
    act(() => last().on.frame(bitmap));
    const c = container.querySelector("canvas")!;
    expect([c.width, c.height]).toEqual([800, 600]);
    expect(h.transfer).toHaveBeenCalledWith(bitmap);
  });

  it("조작 칸을 그리고 바꾼 값을 프로그램에 넘긴다", async () => {
    const { getByText, container } = await open();
    act(() => last().on.controls([
      { id: "go", kind: "button", label: "섞기" },
      { id: "n", kind: "slider", label: "개수", min: 1, max: 10, step: 1, value: 3 },
      { id: "t", kind: "toggle", label: "격자", value: false },
      { id: "s", kind: "select", label: "모양", options: ["원", "네모"], value: "원" },
      { id: "w", kind: "text", label: "글", value: "" },
    ]));
    fireEvent.click(getByText("섞기"));
    fireEvent.change(container.querySelector('input[type="range"]')!, { target: { value: "7" } });
    fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    fireEvent.change(container.querySelector("select")!, { target: { value: "네모" } });
    fireEvent.change(container.querySelector('input[type="text"]')!, { target: { value: "안녕" } });
    expect(last().control.mock.calls).toEqual([["go", true], ["n", 7], ["t", true], ["s", "네모"], ["w", "안녕"]]);
    expect((container.querySelector('input[type="range"]') as HTMLInputElement).value).toBe("7");
  });

  it("프로그램이 쓴 글은 글자로만 보인다(HTML 로 안 그린다)", async () => {
    const { container } = await open();
    act(() => last().on.text("<b>굵게</b>"));
    const box = container.querySelector(".prog__text")!;
    expect(box.textContent).toBe("<b>굵게</b>");
    expect(box.querySelector("b")).toBeNull();
  });

  it("멈추면 까닭을 보이고, [다시 시작]은 상자를 새로 띄운다", async () => {
    const { getByText, queryByText } = await open();
    act(() => last().on.stop({ kind: "error", message: "x is not defined", line: 12 }));
    expect(getByText("오류가 났어")).toBeTruthy();
    expect(getByText("x is not defined (12줄)")).toBeTruthy();
    const first = last();
    fireEvent.click(getByText("다시 시작"));
    await started(2);
    expect(first.stop).toHaveBeenCalled();
    expect(h.starts).toHaveLength(2);
    expect(queryByText("오류가 났어")).toBeNull();
    act(() => last().on.stop({ kind: "nogl" }));
    expect(getByText("이 기기에선 3D 그리기를 못 써")).toBeTruthy();
    act(() => last().on.stop({ kind: "hang" }));
    expect(getByText("멈췄어")).toBeTruthy();
  });

  it("창이 숨으면 프레임을 멈추고 다시 보이면 잇는다", async () => {
    await open();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(last().visible.mock.calls).toEqual([[false], [true]]);
    hidden.mockRestore();
  });

  it("창 크기가 바뀌면 그리는 크기를 알린다", async () => {
    await open();
    act(() => h.ro.forEach((cb) => cb()));
    expect(last().resize).toHaveBeenCalledWith(400, 300, 1);
  });

  it("떠 있는 창에 다른 프로그램을 열면 앞의 것을 없애고 새것을 띄운다", async () => {
    await open("p1");
    const first = last();
    act(() => h.events.get(PROGRAM_OPEN_EVENT)!({ payload: "p2" }));
    await started(2);
    expect(first.stop).toHaveBeenCalled();
    expect(last().code).toBe("code-2");
    expect(h.setTitle).toHaveBeenLastCalledWith("이름 p2");
  });

  it("키는 프로그램에, 글 칸에 치는 것과 ⌘ 조합은 안 넘기고, Esc 는 창을 닫는다", async () => {
    const { container } = await open();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyUp(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "w", metaKey: true });
    act(() => last().on.controls([{ id: "w", kind: "text", label: "글", value: "" }]));
    fireEvent.keyDown(container.querySelector('input[type="text"]')!, { key: "a" });
    expect(last().key.mock.calls).toEqual([[{ type: "down", key: "ArrowLeft" }], [{ type: "up", key: "ArrowLeft" }]]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(h.close).toHaveBeenCalled();
    expect(last().key).toHaveBeenCalledTimes(2);
  });

  it("캔버스를 누르고 끌면 캔버스 왼쪽 위 기준 자리로 넘긴다", async () => {
    const { container } = await open();
    const c = container.querySelector("canvas")!;
    c.getBoundingClientRect = () => ({ left: 10, top: 20, right: 410, bottom: 320, width: 400, height: 300, x: 10, y: 20, toJSON: () => {} });
    fireEvent.pointerDown(c, { clientX: 15, clientY: 25, pointerId: 1 });
    fireEvent.pointerMove(c, { clientX: 30, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(c, { clientX: 30, clientY: 40, pointerId: 1 });
    expect(last().pointer.mock.calls).toEqual([[{ type: "down", x: 5, y: 5 }], [{ type: "move", x: 20, y: 20 }], [{ type: "up", x: 20, y: 20 }]]);
  });

  it("창을 닫으면(페이지가 내려가면) 상자를 없앤다. 선물이 지워지면 창을 닫는다", async () => {
    const view = await open();
    window.dispatchEvent(new Event("pagehide"));
    expect(last().stop).toHaveBeenCalled();
    act(() => useNekoGifts.setState({ gifts: [plain] }));
    expect(h.close).toHaveBeenCalled();
    view.unmount();
  });

  it("설명·조작법·출처를 보이고 출처는 기본 브라우저로 연다", async () => {
    const { getByText } = await open();
    expect(getByText("무엇인지 누르면 바뀐다")).toBeTruthy();
    fireEvent.click(getByText("읽은 글"));
    expect(h.invoke).toHaveBeenCalledWith("open_external_url", { url: "https://example.com/a" });
  });
});

describe("산책 일지의 열기 링크(맥만)", () => {
  it("메시지에 프로그램 id 가 있으면 링크가 실행 창을 열고, 없으면 글자로만", async () => {
    const { getByText, container, rerender } = render(
      <ProgramLinkId.Provider value="p1"><ProgramLink>실험 탭에 넣어 뒀어</ProgramLink></ProgramLinkId.Provider>,
    );
    fireEvent.click(getByText("실험 탭에 넣어 뒀어"));
    await settle();
    expect(h.invoke).toHaveBeenCalledWith("panel_open", { kind: "neko-program" });
    rerender(<ProgramLinkId.Provider value={undefined}><ProgramLink>실험 탭에 넣어 뒀어</ProgramLink></ProgramLinkId.Provider>);
    expect(container.querySelector("a")).toBeNull();
  });

  it("id 는 메시지 meta 로 저장·복원되고, App 이 일지 메시지에 달아 링크를 그린다", () => {
    expect(parseMeta(serializeMeta({ program: "p1" }))).toMatchObject({ program: "p1" });
    const app = readFileSync("src/App.tsx", "utf8") as string;
    expect(app).toContain("const program = report.program?.id;");
    expect(app).toContain("serializeMeta({ prompt, program, byApp: WALK_LOG })");
    expect(app).toContain('program: typeof meta.program === "string" ? meta.program : undefined,');
    const list = readFileSync("src/components/chat/ChatMessages.tsx", "utf8") as string;
    expect(list).toContain("href === PROGRAM_HREF ? <ProgramLink>{children}</ProgramLink>");
    expect(list).toContain("<ProgramLinkId.Provider value={m.program}>");
  });
});
