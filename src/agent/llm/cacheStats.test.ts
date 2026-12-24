// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { cacheReport, chatShape, noteCache, resetChatShapes } from "./cacheStats";

/** Claude 캐시 측정(docs/claude-cache.md §2): 저장하는 것은 숫자뿐이고, 채팅 요청이 앞 요청의 접두인지를 블록 단위로 가른다 */

const KEY = "nekodesk_cache_stats";
const at = (day: number, h = 12) => new Date(2026, 11, day, h);
const u = (input: number, cacheWrite: number, cacheRead: number, output: number) => ({ input, cacheWrite, cacheRead, output });

beforeEach(() => {
  localStorage.clear();
  resetChatShapes();
});

describe("noteCache", () => {
  it("날짜·종류·모델별로 횟수와 네 칸을 더한다", () => {
    noteCache("chat.first.ap.5m", "claude-sonnet-5-5", u(10, 200, 9000, 50), at(5));
    noteCache("chat.first.ap.5m", "claude-sonnet-5-5", u(5, 100, 1000, 20), at(5, 23));
    noteCache("tool:walk_report", "claude-sonnet-5-5", u(3000, 0, 0, 400), at(5));
    noteCache("chat.first.ap.5m", "claude-sonnet-5-5", u(1, 1, 1, 1), at(6));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      "2026-12-05": { "chat.first.ap.5m|claude-sonnet-5-5": [2, 15, 300, 10000, 70, 2], "tool:walk_report|claude-sonnet-5-5": [1, 3000, 0, 0, 400, 0] },
      "2026-12-06": { "chat.first.ap.5m|claude-sonnet-5-5": [1, 1, 1, 1, 1, 1] },
    });
  });

  it("쓴 것이 없는 응답은 안 적고, 오래된 날은 지운다", () => {
    noteCache("plain", "m", u(0, 0, 0, 0), at(1));
    expect(localStorage.getItem(KEY)).toBeNull();
    for (let d = 1; d <= 25; d++) noteCache("plain", "m", u(1, 0, 0, 1), new Date(2026, 10, d));
    const days = Object.keys(JSON.parse(localStorage.getItem(KEY)!));
    expect(days).toHaveLength(21);
    expect(days.sort()[0]).toBe("2026-11-05");
  });

  it("저장된 것이 깨져 있어도 던지지 않는다 — 측정이 요청을 막으면 안 된다", () => {
    localStorage.setItem(KEY, "깨진 글");
    expect(() => noteCache("plain", "m", u(1, 0, 0, 1), at(5))).not.toThrow();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ "2026-12-05": { "plain|m": [1, 1, 0, 0, 1, 0] } });
    // 마지막 칸(캐시를 읽은 요청 수)이 없는 옛 줄에도 이어서 더한다
    localStorage.setItem(KEY, JSON.stringify({ "2026-12-05": { "plain|m": [3, 9, 0, 0, 3] } }));
    noteCache("plain", "m", u(1, 0, 5, 1), at(5));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ "2026-12-05": { "plain|m": [4, 10, 0, 5, 4, 1] } });
    expect(cacheReport(1, at(5))).toContain("plain\tm\t4\t10\t0\t5\t4\t33%\t25%\t33%");
  });
});

describe("chatShape", () => {
  const text = (t: string) => ({ type: "text", text: t });
  const user = (...t: string[]) => ({ role: "user", content: t.map(text) });
  const bot = (t: string, call?: string) => ({ role: "assistant", content: [text(t), ...(call ? [{ type: "tool_use", id: call, name: "time_now", input: {} }] : [])] });
  const result = (id: string, t: string) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: t }] });
  const body = (messages: unknown[], over: Record<string, unknown> = {}) => ({ model: "claude-sonnet-5-5", system: [text("규칙")], tools: [{ name: "time_now" }], messages, ...over });
  const T0 = Date.UTC(2026, 11, 5, 3);
  const min = 60_000;

  it("도구 고리는 앞 요청에 덧붙이기만 한다 — loop.ap", () => {
    const q1 = [user("[지금] 12시\n\n안녕")];
    expect(chatShape(body(q1), T0)).toBe("first.cold.-");
    const q1b = [...q1, bot("볼게", "t1"), result("t1", "12:00")];
    expect(chatShape(body(q1b), T0 + min)).toBe("loop.ap.5m");
  });

  it("다음 질문이 앞 요청을 그대로 품으면 first.ap, 지난 질문의 글자가 바뀌면 first.head·first.mid", () => {
    const q1 = [user("[지금] 12시\n\n안녕")];
    chatShape(body(q1), T0);
    // 앞 요청 + 답 + 새 질문: 캐시가 살아 있으면 전부 읽힌다
    expect(chatShape(body([...q1, bot("안녕!"), user("[지금] 12시 10분\n\n뭐 해?")]), T0 + 10 * min)).toBe("first.ap.1h");
    // 지난 질문을 접두 없이 다시 실었다 — 첫 메시지부터 갈린다
    expect(chatShape(body([user("안녕"), bot("안녕!"), user("뭐 해?"), bot("놀아"), user("[지금] 14시\n\n그래")]), T0 + 120 * min)).toBe("first.head.1h+");
    // 첫 메시지는 같고 가운데(지난 답)가 바뀌었다
    resetChatShapes();
    chatShape(body([...q1, bot("안녕!"), user("둘째")]), T0);
    expect(chatShape(body([...q1, bot("안녕 (줄임)"), user("둘째"), bot("응"), user("셋째")]), T0 + min)).toBe("first.mid.5m");
  });

  it("같은 메시지에 블록이 덧붙는 것(도구 결과 뒤에 끼어든 말)도 덧붙이기다", () => {
    const q = [user("질문"), bot("볼게", "t1"), result("t1", "결과")];
    chatShape(body(q), T0);
    const more = [user("질문"), bot("볼게", "t1"), { role: "user", content: [...result("t1", "결과").content, text("끼어든 말")] }];
    expect(chatShape(body(more), T0 + min)).toBe("loop.ap.5m");
  });

  it("새 대화, system·도구 목록이 바뀐 요청을 가른다", () => {
    chatShape(body([user("하나")]), T0);
    expect(chatShape(body([user("다른 대화")]), T0 + min)).toBe("first.new.5m");
    expect(chatShape(body([user("하나")], { system: [text("바뀐 규칙")] }), T0 + 2 * min)).toBe("first.sys.5m");
    expect(chatShape(body([user("하나")], { tools: [{ name: "time_now" }, { name: "mcp_x" }] }), T0 + 3 * min)).toBe("first.tools.5m");
    expect(chatShape(body([user("하나")], { model: "claude-opus-5-5" }), T0 + 4 * min)).toBe("first.tools.5m");
  });

  it("대화 둘을 오가도 제 앞 요청과 견준다", () => {
    const a = [user("가 대화")];
    const b = [user("나 대화")];
    chatShape(body(a), T0);
    chatShape(body(b), T0 + min);
    expect(chatShape(body([...a, bot("응"), user("가 둘째")]), T0 + 8 * min)).toBe("first.ap.1h");
    expect(chatShape(body([...b, bot("응"), user("나 둘째")]), T0 + 9 * min)).toBe("first.ap.1h");
  });
});

describe("cacheReport", () => {
  it("최근 며칠의 표: 큰 것부터, 합계와 채팅 합계, 날짜별 읽기 비율 — 숫자와 이름뿐이다. 끝 칸은 Console 과 같은 식(읽기 ÷ (읽기 + 캐시 안 됨), 쓰기는 분모 밖)", () => {
    noteCache("chat.first.head.1h", "claude-sonnet-5-5", u(100, 9000, 900, 300), at(4));
    noteCache("chat.loop.ap.5m", "claude-sonnet-5-5", u(50, 500, 9450, 100), at(5));
    noteCache("tool:walk_report", "claude-sonnet-5-5", u(2000, 0, 0, 200), at(5));
    noteCache("plain", "claude-haiku-5-5", u(10, 0, 0, 5), new Date(2026, 10, 20)); // 범위 밖
    const lines = cacheReport(7, at(5)).split("\n");
    expect(lines[0]).toBe("NekoDesk Claude 캐시 (2026-11-29 ~ 2026-12-05, 이 기기)");
    expect(lines.slice(2, 5)).toEqual([
      "chat.first.head.1h\tclaude-sonnet-5-5\t1\t100\t9000\t900\t300\t9%\t100%\t90%",
      "chat.loop.ap.5m\tclaude-sonnet-5-5\t1\t50\t500\t9450\t100\t95%\t100%\t99%",
      "tool:walk_report\tclaude-sonnet-5-5\t1\t2000\t0\t0\t200\t0%\t0%\t0%",
    ]);
    expect(lines[5]).toBe("합계\t\t3\t2150\t9500\t10350\t600\t47%\t67%\t83%");
    expect(lines[6]).toBe("채팅 합계\t\t2\t150\t9500\t10350\t400\t52%\t100%\t99%");
    expect(lines[7]).toBe("날짜별 읽기 비율(횟수): 12-04 9%(1), 12-05 79%(2)");
  });

  it("적힌 것이 없어도 표 머리는 나온다", () => {
    expect(cacheReport(7, at(5))).toContain("날짜별 읽기 비율(횟수): 없음");
  });
});
