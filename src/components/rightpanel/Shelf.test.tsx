// @vitest-environment jsdom

import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
const startDrag = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag }));
const handlers = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async (ev: string, f: () => void) => { handlers.set(ev, f); return () => handlers.delete(ev); }) }));

import { Shelf } from "./RightPanel";

let items = ["a.txt", "b.png", "c.pdf", "d.zip"].map((name) => ({ name, path: `/shelf/${name}`, size: 10, dir: false }));

afterEach(cleanup);
beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) => (cmd === "shelf_list" ? items : null));
  startDrag.mockClear();
});

const opt = (n: string) => screen.getByRole("option", { name: new RegExp(n.replace(".", "\\.")) });
const sel = () => screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.querySelector(".shelf__name")?.textContent);

it("⌘·⇧ 로 여러 개 고르고, 고른 것을 끌면 한 번에 넘긴다. Esc 로 푼다", async () => {
  render(<Shelf />);
  await screen.findByText("a.txt");
  fireEvent.click(opt("b.png"));
  fireEvent.click(opt("d.zip"), { shiftKey: true });
  expect(sel()).toEqual(["b.png", "c.pdf", "d.zip"]);
  fireEvent.click(opt("c.pdf"), { metaKey: true });
  expect(sel()).toEqual(["b.png", "d.zip"]);
  fireEvent.dragStart(opt("d.zip"));
  expect(startDrag).toHaveBeenLastCalledWith(expect.objectContaining({ item: ["/shelf/b.png", "/shelf/d.zip"] }));
  // 안 고른 것을 끌면 그것만(그것을 고른다)
  fireEvent.dragStart(opt("a.txt"));
  expect(startDrag).toHaveBeenLastCalledWith(expect.objectContaining({ item: ["/shelf/a.txt"] }));
  expect(sel()).toEqual(["a.txt"]);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(sel()).toEqual([]);
});

it("다른 데서 보관함을 바꾸면(shelf-changed) 다시 읽고, 폴더는 폴더 아이콘", async () => {
  const { container } = render(<Shelf />);
  await screen.findByText("a.txt");
  items = [...items, { name: "사진들", path: "/shelf/사진들", size: 0, dir: true }];
  handlers.get("shelf-changed")?.();
  await screen.findByText("사진들");
  expect(container.querySelectorAll(".lucide-folder")).toHaveLength(1);
});

it("끌어내도 보관함에서 안 지운다 — 지우기를 눌러야 지운다", async () => {
  render(<Shelf />);
  await screen.findByText("a.txt");
  fireEvent.dragStart(opt("a.txt"));
  expect(startDrag).toHaveBeenCalledTimes(1);
  expect(invoke.mock.calls.map(([c]) => c)).not.toContain("shelf_remove");
  fireEvent.click(opt("a.txt").querySelector(".shelf__remove")!);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("shelf_remove", { name: "a.txt" }));
});

it("놓은 것: 마당 네코 입에서 끌어 온 것(폴더도)은 Rust 가 입에서 옮기고, 나머지 파일만 바이트로 넣는다. 입 밖 폴더는 뺀다", async () => {
  const { container } = render(<Shelf />);
  await screen.findByText("a.txt");
  invoke.mockImplementation(async (cmd: string) => (cmd === "shelf_list" ? items : cmd === "shelf_from_mouth" ? ["입.pdf", "입폴더"] : null));
  const entry = (name: string, size: number, dir = false) => ({ kind: "file", getAsFile: () => new File([new Uint8Array(size)], name), webkitGetAsEntry: () => ({ isDirectory: dir }) });
  fireEvent.drop(container.querySelector("[data-shelf]")!, {
    dataTransfer: { types: ["Files"], items: [entry("입.pdf", 3), entry("입폴더", 0, true), entry("새.txt", 2), entry("밖폴더", 0, true)] },
  });
  await waitFor(() => expect(invoke.mock.calls.filter(([c]) => c === "shelf_list").length).toBeGreaterThan(1)); // 다 넣고 다시 읽음
  expect(invoke).toHaveBeenCalledWith("shelf_from_mouth", {
    items: [{ name: "입.pdf", size: 3 }, { name: "입폴더", size: null }, { name: "새.txt", size: 2 }, { name: "밖폴더", size: null }],
  });
  const adds = invoke.mock.calls.filter(([c]) => c === "shelf_add");
  expect(adds.map(([, body, opts]) => [(body as Uint8Array).length, opts])).toEqual([[2, { headers: { "x-name": encodeURIComponent("새.txt") } }]]);
});
