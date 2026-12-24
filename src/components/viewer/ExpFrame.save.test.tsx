// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

/** HTML 실험의 저장 버튼(docs/neko-chat-files.md §2.5): 앱 쪽 확인과 틀에 심는 다리. 이름·형식·본문 검사는 Rust exp_save 시험 */
const h = vi.hoisted(() => ({ invoke: vi.fn(async (_c: string, _a?: unknown): Promise<unknown> => "/d/a.svg"), phone: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("../../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return h.phone; } }));

import bridge from "../../../src-tauri/src/exp_save.js?raw";
import { ExpFrame } from "./ExpFrame";

const active = { isActive: true };
let now = 0;
beforeEach(() => {
  h.invoke.mockClear(); h.phone = false; active.isActive = true; now = 10_000;
  Object.defineProperty(navigator, "userActivation", { value: active, configurable: true });
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
const good = () => ({ kind: "neko-exp-save", name: "a.svg", mime: "image/svg+xml", size: 2, bytes: bytes("hi") });
const frameWindow = () => document.querySelector("iframe")!.contentWindow;
/** 실험을 띄운 뒤에 틀 안을 누른 셈 */
function open(ui: React.ReactElement) { active.isActive = false; render(ui); active.isActive = true; }
async function post(data: unknown, source: Window | null = frameWindow()) {
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, source }));
    await new Promise((r) => setTimeout(r, 30));
  });
}

describe("앱 쪽 확인", () => {
  it("맥: 누른 저장은 다운로드 폴더로, 자리를 알린다", async () => {
    open(<ExpFrame token="t" name="빛.html" />);
    await post(good());
    expect(h.invoke).toHaveBeenCalledWith("exp_save", { name: "a.svg", mime: "image/svg+xml", data: "aGk=" });
    expect(screen.getByRole("status").textContent).toContain("다운로드 폴더에 저장됨");
    screen.getByText("Finder에서 보기").click();
    expect(h.invoke).toHaveBeenLastCalledWith("reveal_in_finder", { path: "/d/a.svg" });
  });

  it("폰: 공유 창", async () => {
    h.phone = true;
    open(<ExpFrame token="t" name="빛" />);
    await post(good());
    expect(h.invoke.mock.calls.map((c) => c[0])).toEqual(["exp_share"]);
  });

  it("다른 창에서 온 것은 버린다", async () => {
    open(<><ExpFrame token="t" name="빛" /><iframe title="딴 틀" /></>);
    await post(good(), window);
    await post(good(), document.querySelectorAll("iframe")[1].contentWindow);
    await post(good(), null);
    expect(h.invoke).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("누르지 않은 저장은 틀이 뭐라고 하든 막고 알린다", async () => {
    open(<ExpFrame token="t" name="빛" />);
    active.isActive = false;
    await post({ ...good(), isActive: true, clicked: true });
    expect(h.invoke).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("누르지 않은 저장");
  });

  it("앱 쪽을 누른 것(실험 열기·앱 버튼)으로는 저장하지 못한다", async () => {
    render(<ExpFrame token="t" name="빛" />); // 방금 눌러 열었다(폰은 같은 문서)
    await post(good());
    expect(h.invoke).not.toHaveBeenCalled();
    now += 5600;
    window.dispatchEvent(new Event("pointerup"));
    await post(good());
    expect(h.invoke).not.toHaveBeenCalled();
    now += 5600;
    await post(good());
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });

  it("연달아 오면 하나만, 한 번 누른 것이 풀린 뒤에 다시 된다", async () => {
    open(<ExpFrame token="t" name="빛" />);
    await act(async () => { for (let i = 0; i < 5; i++) window.dispatchEvent(new MessageEvent("message", { data: good(), source: frameWindow() })); });
    await post(good());
    now += 5000;
    await post(good());
    expect(h.invoke).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("5초 뒤");
    expect(screen.getByText("Finder에서 보기")).toBeTruthy(); // 저장된 자리는 남는다
    now += 600;
    await post(good());
    expect(h.invoke).toHaveBeenCalledTimes(2);
  });

  it("너무 큰 것·본문 없는 것은 안 보내고, Rust 가 거절하면 까닭을 알린다", async () => {
    open(<ExpFrame token="t" name="빛" />);
    await post({ ...good(), size: 21 * 1024 * 1024, bytes: undefined });
    expect(screen.getByRole("status").textContent).toContain("20MB");
    await post({ ...good(), size: 1, bytes: new ArrayBuffer(20 * 1024 * 1024 + 1) }); // 크기를 속여도
    await post({ ...good(), bytes: "hi" });
    expect(h.invoke).not.toHaveBeenCalled();
    h.invoke.mockRejectedValueOnce("저장할 수 없는 형식입니다.");
    await post({ ...good(), name: "a.html" });
    expect(screen.getByRole("status").textContent).toBe("저장하지 못했습니다: 저장할 수 없는 형식입니다.");
  });

  it("이름을 안 적으면 실험 이름으로", async () => {
    open(<ExpFrame token="t" name="빛 1.2.html" />);
    await post({ ...good(), name: "" });
    expect(h.invoke).toHaveBeenCalledWith("exp_save", expect.objectContaining({ name: "빛 1-2" }));
  });
});

describe("틀에 심는 다리(exp_save.js)", () => {
  it("화면에 안 붙인 blob: 저장, 붙인 data: 저장을 앱에 보낸다. 페이지가 막은 것은 두고, 곧바로 주소를 거둬도 된다", async () => {
    // jsdom 에 없는 것: createObjectURL, Blob.arrayBuffer
    let n = 0;
    Object.assign(URL, { createObjectURL: () => `blob:null/${++n}`, revokeObjectURL: () => {} });
    Blob.prototype.arrayBuffer ??= function (this: Blob) { return new Response(this).arrayBuffer(); };
    const sent: { name: string; mime: string; size: number }[] = [];
    vi.spyOn(window, "postMessage").mockImplementation(((m: (typeof sent)[number]) => { sent.push(m); }) as never);
    new Function(bridge)();
    const link = (name: string, href: string) => Object.assign(document.createElement("a"), { download: name, href });

    const url = URL.createObjectURL(new Blob(["abc"], { type: "text/csv" }));
    link("a.csv", url).click();
    URL.revokeObjectURL(url);
    const put = document.body.appendChild(link("b.txt", "data:text/plain,%EA%B0%80"));
    put.click();
    link("c.txt", "data:text/plain;base64,aGk=").dispatchEvent(new MouseEvent("click"));
    const stopped = link("d.txt", "data:,x");
    stopped.addEventListener("click", (e) => e.preventDefault());
    stopped.click();
    link("e.txt", "https://example.com/e.txt").click(); // 바깥 것은 본문 없이 — 앱이 못 저장했다고 알린다
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    expect(sent.map((m) => [m.name, m.mime, m.size]).sort()).toEqual([["a.csv", "text/csv", 3], ["b.txt", "text/plain", 3], ["c.txt", "text/plain", 2], ["e.txt", "", 0]]);
    put.remove();
  });
});
