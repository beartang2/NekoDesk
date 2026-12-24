// @vitest-environment jsdom

import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, within, cleanup, waitFor } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

// 머릿속 영역·생각 정리 기록은 집사 쪽 계산(agent/neko-brain) — 화면 시험은 정해 둔 값으로
const brainMock = vi.hoisted(() => ({ brain: { regions: [] } as { at?: string; regions: unknown[] }, days: [] as unknown[] }));
vi.mock("../../agent/mind/neko-brain", () => ({ loadBrain: async () => brainMock.brain, loadThinkLog: async () => brainMock.days }));
// 실루엣은 엔진이 그린다(jsdom 엔 캔버스가 없다) — 못 그린 것으로 두면 칸들은 그림 가운데에 놓인다
vi.mock("../../neko/look/NekoPortrait", async (orig) => ({ ...(await orig<object>()), nekoShape: async () => { throw new Error("캔버스 없음"); } }));
const openWalk = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../../neko/walk/walkLogOpen", async (orig) => ({ ...(await orig<object>()), openWalkLog: openWalk }));

import { MemoriesSection, MindNotesSection, NekoAboutPage } from "./SettingsModal";
import { useSettingsStore } from "../../stores/settingsStore";
import { BRAIN_VIEW, brainCells, brainFrame } from "../../neko/settings/NekoBrain";

const memories = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, kind: "fact", content: `기억 ${i + 1} — 아주 긴 내용`, created_at: "2026-11-20", use_count: 0 }));
const heart = { v: 1, traits: [
  { id: "t1", kind: "like", text: "창가에서 햇볕 쬐며 꼬리를 천천히 흔드는 오후, 아주 긴 좋아함 줄", since: "2026-11-20", at: "2026-11-22", n: 3 },
  { id: "t2", kind: "secret", text: "몰래 숨겨 둔 비밀", since: "2026-11-21", at: "2026-11-21", n: 1 },
] };
const mind = { v: 1, notes: [
  ...Array.from({ length: 7 }, (_, i) => ({ at: `2026-11-${10 + i}T09:00:00Z`, kind: "wonder", text: `궁금 ${i + 1}`, why: "까닭" })),
  { at: "2026-11-18T09:00:00Z", kind: "want", text: "하고 싶은 것 하나" }, { at: "2026-11-19T09:00:00Z", kind: "dream", text: "꿈 하나" },
], topics: [] };
/** 지식 노트(docs/neko-knowledge.md): 7장, 최근 고친 것이 위 */
const WALK = String(Date.UTC(2026, 11, 5, 9));
const know = Array.from({ length: 7 }, (_, i) => ({
  id: `k${i + 1}`, topic: `주제 ${i + 1}`, lines: [`알게 된 것 ${i + 1}`], sources: [{ title: "출처 글", url: "https://example.org/a" }],
  walks: i === 6 ? [WALK] : [], past: [], created: `2026-11-${10 + i}T09:00:00Z`, updated: `2026-11-${10 + i}T09:00:00Z`,
}));

afterEach(cleanup);
beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args?: { key?: string }) => {
    if (cmd === "memory_list") return memories;
    if (cmd === "settings_get") return args?.key === "neko_mind" ? JSON.stringify(mind) : args?.key === "neko_heart" ? JSON.stringify(heart) : null;
    if (cmd === "knowledge_list") return know.map((k) => JSON.stringify(k));
    return null;
  });
  openWalk.mockClear();
  useSettingsStore.setState({ nekoName: "나비" });
  brainMock.brain = { regions: [] };
  brainMock.days = [];
});
/** 그 제목의 칸(section) */
const sectionOf = (title: string) => screen.getByRole("heading", { name: title }).closest("section") as HTMLElement;

const expanded = (name: RegExp) => screen.getByRole("button", { name }).getAttribute("aria-expanded");

it("기억: 제목에 고양이 이름(조사는 받침대로), 펼친 줄은 하나(다른 줄을 펴면 접힌다), 쪽을 넘기면 접힌다(돌아와도)", async () => {
  render(<MemoriesSection />);
  expect(screen.getByRole("heading", { name: "나비의 기억" })).toBeTruthy();
  expect(screen.queryByText("쉴 때 정리하기")).toBeNull(); // 스위치는 없앴다(늘 켬, docs/neko-about-page.md §4)
  await screen.findByText("기억 1 — 아주 긴 내용");
  fireEvent.click(screen.getByRole("button", { name: /기억 1 —/ }));
  expect(expanded(/기억 1 —/)).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /기억 2 —/ }));
  expect(expanded(/기억 1 —/)).toBe("false");
  expect(expanded(/기억 2 —/)).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "다음 5개" }));
  fireEvent.click(screen.getByRole("button", { name: /기억 6 —/ }));
  expect(expanded(/기억 6 —/)).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "이전 5개" }));
  expect(expanded(/기억 1 —/)).toBe("false");
  expect(expanded(/기억 2 —/)).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "다음 5개" }));
  expect(expanded(/기억 6 —/)).toBe("false");
});

it("머릿속 아래: 궁금한 것(최근 5개)과 지식 노트(5장씩, 눌러서 알게 된 줄·출처·산책 날짜) — 하고 싶은 것·꿈은 안 보인다", async () => {
  render(<NekoAboutPage />);
  const brain = sectionOf("나비의 머릿속");
  await within(brain).findByText("궁금 7");
  expect(within(brain).getByText("궁금한 것")).toBeTruthy();
  expect(within(brain).getByText("궁금 3")).toBeTruthy();
  expect(within(brain).queryByText("궁금 2")).toBeNull(); // 최근 다섯만
  expect(within(brain).queryByText("하고 싶은 것 하나")).toBeNull();
  expect(within(brain).queryByText("꿈 하나")).toBeNull();
  expect(within(brain).queryByText("최근 노트")).toBeNull();
  // 지식 노트: 최근 고친 것이 위, 5장씩
  const row = await within(brain).findByRole("button", { name: /주제 7/ });
  expect(within(brain).getByText("지식 노트")).toBeTruthy();
  expect(within(brain).getByText("1–5 / 7")).toBeTruthy();
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(within(brain).queryByText("알게 된 것 7")).toBeNull();
  fireEvent.click(row);
  expect(expanded(/주제 7/)).toBe("true");
  expect(within(brain).getByText("알게 된 것 7")).toBeTruthy();
  fireEvent.click(within(brain).getByText("출처 글"));
  expect(invoke).toHaveBeenCalledWith("open_external_url", { url: "https://example.org/a" });
  fireEvent.click(within(brain).getByRole("button", { name: "12월 5일" })); // 이 노트를 자라게 한 산책 — 산책 기록이 열린다
  expect(openWalk).toHaveBeenCalledWith(WALK);
  // 다른 노트를 펴면 앞의 것은 접힌다(한 목록에서 하나)
  fireEvent.click(within(brain).getByRole("button", { name: /주제 6/ }));
  expect(expanded(/주제 7/)).toBe("false");
  // 접힌 노트는 높이째 닫힌 뒤(FOLD_MS) 빠진다
  await waitFor(() => expect(within(brain).queryByText("알게 된 것 7")).toBeNull());
  expect(within(brain).getByText("알게 된 것 6")).toBeTruthy();
  fireEvent.click(within(brain).getByRole("button", { name: "다음 5개" }));
  fireEvent.click(within(brain).getByRole("button", { name: "이전 5개" }));
  expect(expanded(/주제 6/)).toBe("false");
});

it("머릿속 그림: 영역을 누르면 그 영역 칸(이름·한 줄·탐구 주제)이 열리고 노트가 그 영역 것으로 바뀐다. 다시 누르면 전체로", async () => {
  const note = (i: number) => mind.notes[i];
  brainMock.brain = { at: "2026-11-28T00:00:00Z", regions: [
    { id: "space", name: "우주", weight: 0.6, kind: "grouped", line: "별은 왜 깜빡일까 계속 생각해", topics: [{ topic: "별의 색", times: 3, last: "2026-11-27" }], notes: [note(6), note(2)], knowledge: [know[3]] },
    { id: "sea", name: "바다", weight: 0.3, kind: "field", topics: [{ topic: "해파리", times: 1, last: "2026-11-20" }], notes: [], knowledge: [] },
    { id: "other", name: "그 밖", weight: 0.1, kind: "other", topics: [], notes: [], knowledge: [] },
  ] };
  const { container } = render(<NekoAboutPage />);
  const brain = () => sectionOf("나비의 머릿속");
  // 그림(캔버스)의 칸을 누르거나 아래 칩(버튼)을 누른다
  const chip = await screen.findByRole("button", { name: "우주" });
  const cv = container.querySelector("canvas.neko-brain") as HTMLCanvasElement;
  cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: BRAIN_VIEW.w, height: BRAIN_VIEW.h }) as DOMRect;
  const [space] = brainCells([0.6, 0.3, 0.1], brainFrame(null).head);
  const spot = { x: space!.base.reduce((a, p) => a + p[0], 0) / space!.base.length, y: space!.base.reduce((a, p) => a + p[1], 0) / space!.base.length };
  expect(within(brain()).queryByText("별의 색")).toBeNull();
  fireEvent.click(cv, { clientX: spot.x, clientY: spot.y });
  expect(within(brain()).getByText("별은 왜 깜빡일까 계속 생각해")).toBeTruthy();
  expect(within(brain()).getByText("별의 색")).toBeTruthy();
  expect(within(brain()).getByText("3번 · 11. 27.")).toBeTruthy();
  expect(within(brain()).queryByText("궁금 6")).toBeNull(); // 그 영역의 궁금한 것 둘만
  expect(within(brain()).getByText("궁금 7")).toBeTruthy();
  expect(within(brain()).getByText("궁금 3")).toBeTruthy();
  expect(within(brain()).getByRole("button", { name: /주제 4/ })).toBeTruthy(); // 그 영역의 지식 노트만
  expect(within(brain()).queryByRole("button", { name: /주제 7/ })).toBeNull();
  expect(chip.getAttribute("aria-pressed")).toBe("true");
  // 칩으로 다른 영역, 같은 것을 다시 누르면 전체
  fireEvent.click(within(brain()).getByRole("button", { name: "바다" }));
  expect(within(brain()).getByText("해파리")).toBeTruthy();
  expect(within(brain()).queryByText("궁금한 것")).toBeNull(); // 그 영역에 없으면 목록도 없다
  expect(within(brain()).queryByText("지식 노트")).toBeNull();
  fireEvent.click(within(brain()).getByRole("button", { name: "바다" }));
  await waitFor(() => expect(within(brain()).queryByText("해파리")).toBeNull()); // 영역 칸은 접힌 뒤 빠진다
  expect(within(brain()).getByText("궁금한 것")).toBeTruthy();
  expect(await within(brain()).findByText("지식 노트")).toBeTruthy();
});

it("주제가 없으면 빈 뇌만 — 영역·칩·안내 글 없이", async () => {
  invoke.mockImplementation(async (cmd: string, args?: { key?: string }) => (cmd === "settings_get" && args?.key === "neko_mind" ? JSON.stringify({ v: 1, notes: [], topics: [] }) : cmd === "memory_list" ? [] : null));
  const { container } = render(<NekoAboutPage />);
  await screen.findByRole("heading", { name: "나비의 머릿속" });
  const brain = sectionOf("나비의 머릿속");
  expect(container.querySelector("canvas.neko-brain")).toBeTruthy();
  expect(brain.querySelector(".brain-chips")).toBeNull();
  expect(brain.textContent).toBe("나비의 머릿속");
});

it("페이지 순서: 머릿속 → 기억 → 생각 → 생각 정리(접힌 칸, 하루 한 칸에 기억·생각·머릿속) → 맨 아래 기억 상한(설명 한 줄)", async () => {
  brainMock.days = [
    { day: "2026-11-28", merges: [{ from: ["고등어를 좋아함", "생선 중 고등어"], to: "고등어를 가장 좋아함" }], drops: ["내일 회의 3시"], add: ["비 오는 날 창가가 좋다"], revise: [], drop: [], keep: 2, remember: [],
      brain: { at: "2026-11-28T03:00:00Z", regions: ["우주", "바다"], added: ["바다"], removed: ["버섯"] } },
    { day: "2026-11-27", merges: [], drops: [], add: [], revise: [{ from: "낮잠은 소파", to: "낮잠은 창가" }], drop: ["옛 생각"], keep: 0, remember: ["간식 서랍은 둘째 칸"] },
  ];
  const { container } = render(<NekoAboutPage />);
  const log = await screen.findByText("생각 정리 2번");
  expect([...container.querySelectorAll("section")].map((s) => s.querySelector("h3")?.textContent ?? s.querySelector("summary")?.textContent))
    .toEqual(["나비의 머릿속", "나비의 기억", "나비의 생각", "생각 정리 2번", undefined]);
  const cap = [...container.querySelectorAll("section")].pop() as HTMLElement;
  expect(within(cap).getByLabelText("기억 상한")).toBeTruthy();
  expect(cap.querySelectorAll("p")).toHaveLength(1);
  expect(sectionOf("나비의 기억").textContent).not.toContain("기억 상한"); // 기억 칸에서 옮겼다
  const box = log.closest("details") as HTMLDetailsElement;
  expect(box.open).toBe(false);
  const [d1, d2] = [...box.querySelectorAll<HTMLElement>(".memory-tidy-log__day")];
  expect(within(d1).getByText("11월 28일")).toBeTruthy();
  expect([...d1.querySelectorAll(".think-log__part")].map((e) => e.textContent)).toEqual(["기억", "생각", "머릿속"]);
  expect(within(d1).getByText("→ 고등어를 가장 좋아함")).toBeTruthy();
  expect(within(d1).getByText("+ 비 오는 날 창가가 좋다")).toBeTruthy();
  expect(within(d1).getByText("다시 확인 2개")).toBeTruthy();
  expect(within(d1).getByText("우주 · 바다")).toBeTruthy();
  expect(within(d1).getByText("− 버섯")).toBeTruthy();
  expect([...d2.querySelectorAll(".think-log__part")].map((e) => e.textContent)).toEqual(["생각"]);
  expect(within(d2).getByText("기억으로: 간식 서랍은 둘째 칸")).toBeTruthy();
});

it("비밀은 접힌 칸, 펼치면 5개씩 넘겨 본다", async () => {
  const many = { v: 2, traits: Array.from({ length: 7 }, (_, i) => ({ id: `s${i + 1}`, kind: "secret", text: `비밀 ${i + 1}`, since: "2026-11-20", at: "2026-11-22", n: 1, told: "2026-11-23" })) }; // 털어놓은 비밀(안 털어놓은 것은 상한이 있다)
  invoke.mockImplementation(async (cmd: string, args?: { key?: string }) =>
    cmd === "settings_get" ? (args?.key === "neko_heart2" ? JSON.stringify(many) : args?.key === "neko_mind" ? JSON.stringify({ v: 1, notes: [], topics: [] }) : null) : null);
  render(<MindNotesSection />);
  const box = (await screen.findByText(/^비밀 7개/)).closest("details") as HTMLDetailsElement;
  expect(box.open).toBe(false);
  expect(within(box).getByText("1–5 / 7")).toBeTruthy();
  expect(within(box).queryByText("비밀 6")).toBeNull();
  fireEvent.click(within(box).getByRole("button", { name: "다음 5개" }));
  expect(within(box).getByText("비밀 6")).toBeTruthy();
});

it("생각(옛 속마음): 줄을 누르면 펼친다(사용자: 좋아함 목록을 눌러도 안 펼쳐진다). 옛 갈래는 새 갈래로 보이고, 비밀은 접힌 칸 안에 있다", async () => {
  const { container } = render(<MindNotesSection />);
  expect(screen.getByRole("heading", { name: "나비의 생각" })).toBeTruthy();
  const row = await screen.findByRole("button", { name: /창가에서 햇볕/ });
  expect(within(row.closest(".rule-row") as HTMLElement).getByText("관심사")).toBeTruthy(); // 옛 좋아함 → 관심사
  expect(row.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(row);
  expect(expanded(/창가에서 햇볕/)).toBe("true");
  expect(row.closest(".rule-row")?.classList.contains("memory-row--open")).toBe(true);
  fireEvent.click(row);
  expect(expanded(/창가에서 햇볕/)).toBe("false");
  const secret = container.querySelector("details.memory-tidy-log") as HTMLDetailsElement;
  expect(secret.open).toBe(false);
  expect(within(secret).getByText("몰래 숨겨 둔 비밀")).toBeTruthy(); // 접힌 칸 안(펼쳐야 보인다)
});

it("속마음도 5개씩 넘겨 본다(사용자: 속마음 목록 페이징이 빠졌다). 펼친 줄은 쪽을 넘기면 접힌다", async () => {
  const many = { v: 2, traits: Array.from({ length: 7 }, (_, i) => ({ id: `h${i + 1}`, kind: "interest", text: `속마음 ${i + 1}`, since: "2026-11-20", at: "2026-11-22", n: 7 - i })) };
  invoke.mockImplementation(async (cmd: string, args?: { key?: string }) =>
    cmd === "settings_get" ? (args?.key === "neko_heart2" ? JSON.stringify(many) : args?.key === "neko_mind" ? JSON.stringify({ v: 1, notes: [], topics: [] }) : null) : null);
  render(<MindNotesSection />);
  const first = await screen.findByRole("button", { name: /속마음 1$/ });
  expect(screen.getByText("1–5 / 7")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /속마음 6$/ })).toBeNull();
  fireEvent.click(first);
  expect(expanded(/속마음 1$/)).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "다음 5개" }));
  expect(screen.getByRole("button", { name: /속마음 7$/ })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("button", { name: /속마음 1$/ })).toBeNull()); // 넘긴 쪽의 줄은 옅어지며 빠진다
  fireEvent.click(screen.getByRole("button", { name: "이전 5개" }));
  expect(expanded(/속마음 1$/)).toBe("false");
});
