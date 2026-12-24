// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildHistory, parseMeta, serializeMeta, type ChatMessage } from "./useAgentLoop";
import { AgentContext } from "../agent/loop/agent-context";
import { summarizeList } from "../agent/tools/news";
import type { AgentStep } from "../agent/types";

/**
 * 지난 목록 결과가 다음 요청에서 어떻게 보이나(2026-12-08): 기사 목록(20편)을 2000자로 잘라 저장해 다음 요청엔 앞 몇 편만 보였고,
 * 유르미가 뒤쪽에 있던 Drupal 기사를 "목록에 없다"며 제 말을 뒤집었다(두 번 — 한 번은 지어냈다고 거짓 자백까지).
 */
const item = (i: number) => ({
  id: `2026-12-${String(20 - i).padStart(2, "0")}-post-${i}`,
  date: `2026-12-${String(20 - i).padStart(2, "0")}`,
  title: i === 17 ? "Drupal 코어 Fail2Install 취약점" : `보안 소식 ${i}`,
  author: "유르미",
  tags: ["보안", "취약점"],
  summary: `요약 ${"가".repeat(120)}`,
  url: `https://example.com/news/post-${i}`,
});
const step = (summary: string): AgentStep => ({ id: 1, thought: "", tool: "news.list", params: {}, result: null, summary, status: "done" });
/** 저장했다 다시 연 답 → 다음 요청에 실리는 그 결과 글 */
const pastResult = (s: AgentStep) => {
  const meta = parseMeta(serializeMeta({ steps: [s] }));
  const msgs: ChatMessage[] = [
    { id: "u1", role: "user", content: "최신 보안 이슈?", time: "" },
    { id: "a1", role: "assistant", content: "Drupal 은 이미 올렸으니…", time: "", steps: meta.steps },
  ];
  const sent = new AgentContext(buildHistory(msgs), "다음 질문", true, 64_000, true).toMessages();
  return String(sent.find((m) => m.role === "tool")?.content ?? "");
};

describe("지난 목록 결과", () => {
  it("기사 목록 20편은 다음 요청에도 끝까지 실린다 — 뒤쪽 기사(Drupal)가 보인다", () => {
    const list = summarizeList(Array.from({ length: 20 }, (_, i) => item(i)));
    expect(list.length).toBeGreaterThan(2000); // 예전엔 여기서 잘렸다
    const seen = pastResult(step(list));
    expect(seen).toContain("Drupal 코어 Fail2Install 취약점");
    expect(seen).toContain("보안 소식 19");
    expect(seen).not.toContain("생략");
  });

  it("프로세스 목록(4천 자 남짓)도 끝까지 실린다 — 뒤쪽 CPU·메모리 목록이 보인다(2026-12-23)", () => {
    const ports = Array.from({ length: 30 }, (_, i) => `- :${3000 + i} node (PID ${4000 + i}) 이 맥에서만 — /usr/local/bin/node /Users/me/work/project-${i}/server.js`).join("\n");
    const procs = Array.from({ length: 10 }, (_, i) => `- proc${i} (PID ${100 + i}, me) CPU ${90 - i}% · 메모리 ${400 - i}MB`).join("\n");
    const list = `열린 포트:\n${ports}\n\nCPU 많이 쓰는 순:\n${procs}\n\n메모리 많이 쓰는 순:\n${procs}`;
    expect(list.length).toBeGreaterThan(2000);
    const seen = pastResult({ ...step(list), tool: "process.list" });
    expect(seen).toContain("메모리 많이 쓰는 순:\n- proc0 (PID 100, me) CPU 90%");
    expect(seen).not.toContain("생략");
    expect(seen).not.toContain("안 보이고");
  });

  it("넘치면 줄 단위로 자르고, 몇 줄 가운데 몇 줄만 실렸는지와 '알 수 없다' 를 적는다 — 반쯤 잘린 줄이 없다", () => {
    const lines = Array.from({ length: 80 }, (_, i) => `- 항목 ${i} ${"나".repeat(150)}`).join("\n");
    const seen = pastResult(step(lines));
    const body = seen.split("\n").filter((l) => l.startsWith("- 항목"));
    expect(body.every((l) => l.length === `- 항목 ${l.split(" ")[2]} `.length + 150)).toBe(true);
    expect(seen).toMatch(new RegExp(`\\[이 결과 80줄 가운데 앞 ${body.length}줄만 실렸다 — 그때는 80줄이 다 보였다\\. 뒤 ${80 - body.length}줄은 저장되지 않아 지금 안 보이고, 무엇이 있었는지는 이 기록으로 알 수 없다`));
    // 다시 열어 다시 저장해도 같은 글(표시가 두 번 붙거나 숫자가 바뀌지 않는다 — 캐시)
    const again = parseMeta(serializeMeta({ steps: parseMeta(serializeMeta({ steps: [step(lines)] })).steps }));
    expect(again.steps?.[0].summary).toBe(parseMeta(serializeMeta({ steps: [step(lines)] })).steps?.[0].summary);
  });
});
