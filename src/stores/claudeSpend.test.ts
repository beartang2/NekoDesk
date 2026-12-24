// @vitest-environment jsdom
import { it, expect, describe, beforeEach } from "vitest";
import {
  AUTO_SHARE, autoBlockReason, budgetBlockReason, clearSpendPause, isSpendLimit, nextMonthUtc, noteSpendLimit,
  resumeAtOf, spendLimitMessage, spendPauseUntil, useClaudeBudget,
} from "./claudeBudget";
import { watchedFetch } from "../agent/llm/claude-sdk";

// 월 지출 한도 오류 본문. 실제 문구는 공식 문서에 없다 — error.details.error_code 만 확실하다(429 rate_limit_error)
const body = (message: string) => JSON.stringify({
  type: "error",
  error: { type: "rate_limit_error", message, details: { error_code: "enforced_spend_limit_reached" } },
});
const NOW = Date.UTC(2026, 11, 22, 3, 0); // 12-22 03:00 UTC

function spend(spentUsd: number, budgetUsd = 100): void {
  useClaudeBudget.getState().setSettings({ budgetUsd, resetDay: 1 });
  useClaudeBudget.setState({ usage: { ...useClaudeBudget.getState().usage, spentUsd } });
}

beforeEach(() => {
  localStorage.clear();
  spend(0);
});

describe("월 지출 한도 오류 알아보기", () => {
  it("error_code 나 한도 문구가 있으면 월 한도다", () => {
    expect(isSpendLimit(body("You have reached your specified API usage limits."))).toBe(true);
    expect(isSpendLimit("You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.")).toBe(true);
  });
  it("분당 한도(일시적인 429)는 아니다", () => {
    expect(isSpendLimit(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "Number of request tokens has exceeded your per-minute rate limit" } }))).toBe(false);
  });
});

describe("다시 쓸 수 있는 때 읽기", () => {
  it("ISO 꼴(Z)", () => {
    expect(resumeAtOf("regain access on 2027-01-01T00:00:00Z", NOW)).toBe(Date.UTC(2027, 0, 1));
  });
  it("날짜 at 시각 UTC", () => {
    expect(resumeAtOf("regain access on 2027-01-01 at 09:30 UTC.", NOW)).toBe(Date.UTC(2027, 0, 1, 9, 30));
  });
  it("시간대가 붙은 꼴", () => {
    expect(resumeAtOf("on 2027-01-01T09:00:00+09:00", NOW)).toBe(Date.UTC(2027, 0, 1));
  });
  it("영어 달 이름 꼴", () => {
    expect(resumeAtOf("You will regain access on January 1, 2027 at 12:00 AM UTC.", NOW)).toBe(Date.UTC(2027, 0, 1));
    expect(resumeAtOf("on December 31st, 2026 at 3:15 PM", NOW)).toBe(Date.UTC(2026, 11, 31, 15, 15));
  });
  it("날짜가 없으면 null", () => {
    expect(resumeAtOf(body("You have reached your specified API usage limits."), NOW)).toBeNull();
  });
  it("너무 먼 날짜(잘못 읽음)는 믿지 않는다", () => {
    expect(resumeAtOf("on 2030-01-01", NOW)).toBeNull();
  });
});

describe("멈춤 적기·풀기", () => {
  it("읽은 날짜까지 멈추고, 앱을 다시 켜도(저장소) 남는다", () => {
    noteSpendLimit("regain access on 2027-01-01 at 00:00 UTC", NOW);
    expect(spendPauseUntil(NOW)).toBe(Date.UTC(2027, 0, 1));
    expect(localStorage.getItem("nekodesk_claude_spend_pause")).toBe(String(Date.UTC(2027, 0, 1)));
  });
  it("날짜를 못 읽으면 다음 달 1일 0시 UTC 까지 — 영영 막히지 않는다", () => {
    expect(noteSpendLimit(body("limit reached"), NOW)).toBe(Date.UTC(2027, 0, 1));
    expect(nextMonthUtc(Date.UTC(2026, 11, 31, 23, 59))).toBe(Date.UTC(2027, 0, 1));
    expect(spendPauseUntil(Date.UTC(2027, 0, 1))).toBeNull();
  });
  it("지난 값·이상한 값은 없는 것으로 본다", () => {
    localStorage.setItem("nekodesk_claude_spend_pause", String(NOW - 1));
    expect(spendPauseUntil(NOW)).toBeNull();
    localStorage.setItem("nekodesk_claude_spend_pause", String(NOW + 400 * 86_400_000));
    expect(spendPauseUntil(NOW)).toBeNull();
    localStorage.setItem("nekodesk_claude_spend_pause", "abc");
    expect(spendPauseUntil(NOW)).toBeNull();
  });
  it("호출이 되면 푼다", () => {
    noteSpendLimit(body("x"), NOW);
    clearSpendPause();
    expect(spendPauseUntil(NOW)).toBeNull();
  });
});

describe("전송 자리(watchedFetch)", () => {
  const send = (res: Response) => () => Promise.resolve(res);
  it("월 한도 429: 멈춤을 적고 SDK 가 되풀이하지 않게 한다", async () => {
    const res = await watchedFetch("https://x/v1/messages", {}, send(new Response(body("limit"), { status: 429 })));
    expect(res.status).toBe(429);
    expect(res.headers.get("x-should-retry")).toBe("false");
    expect(await res.text()).toContain("enforced_spend_limit_reached");
    expect(spendPauseUntil()).not.toBeNull();
  });
  it("분당 한도 429 는 건드리지 않는다(SDK 가 다시 해 본다)", async () => {
    const res = await watchedFetch("https://x/v1/messages", {}, send(new Response('{"error":{"type":"rate_limit_error"}}', { status: 429 })));
    expect(res.headers.get("x-should-retry")).toBeNull();
    expect(spendPauseUntil()).toBeNull();
  });
  it("성공한 응답이 오면 멈춤을 바로 푼다", async () => {
    noteSpendLimit(body("x"));
    await watchedFetch("https://x/v1/messages", {}, send(new Response("{}", { status: 200 })));
    expect(spendPauseUntil()).toBeNull();
  });
  it("다른 오류(500)는 멈춤을 바꾸지 않는다", async () => {
    noteSpendLimit(body("x"));
    await watchedFetch("https://x/v1/messages", {}, send(new Response("{}", { status: 500 })));
    expect(spendPauseUntil()).not.toBeNull();
  });
});

describe("안내 말", () => {
  it("날짜를 읽었으면 그때를, 한도를 올리면 바로 된다는 것을 알린다", () => {
    const m = spendLimitMessage("regain access on 2027-01-01 at 00:00 UTC", NOW);
    expect(m).toMatch(/월 지출 한도/);
    expect(m).toMatch(/1월 1일/);
    expect(m).toMatch(/Limits 에서 한도를 올리면 바로/);
  });
  it("날짜를 못 읽어도 어림한 때로 안내한다", () => {
    expect(spendLimitMessage(body("limit"), NOW)).toMatch(/한도가 새로 시작하는 1월 1일.*쯤 다시 풀려/);
  });
});

describe("자동 호출 쉬기 — 예산 85%", () => {
  it(`${AUTO_SHARE * 100}% 아래면 쉬지 않는다`, () => {
    spend(84.99);
    expect(autoBlockReason()).toBeNull();
    expect(budgetBlockReason()).toBeNull();
  });
  it("85% 부터 자동만 쉬고, 사용자가 시킨 일은 100% 까지 간다", () => {
    spend(85);
    expect(autoBlockReason()).toMatch(/85%/);
    expect(budgetBlockReason()).toBeNull();
    spend(99.99);
    expect(budgetBlockReason()).toBeNull();
  });
  it("100% 면 둘 다 막힌다", () => {
    spend(100);
    expect(autoBlockReason()).not.toBeNull();
    expect(budgetBlockReason()).not.toBeNull();
  });
  it("예산 0 은 제한 없음", () => {
    spend(1000, 0);
    expect(autoBlockReason()).toBeNull();
    expect(budgetBlockReason()).toBeNull();
  });
  it("월 한도 멈춤 중엔 예산이 남아도 자동은 쉬고, 사용자 말은 막지 않는다", () => {
    noteSpendLimit(body("limit"));
    expect(autoBlockReason()).toMatch(/월 지출 한도/);
    expect(budgetBlockReason()).toBeNull();
  });
});
