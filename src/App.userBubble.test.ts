import { describe, expect, it } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/**
 * 사용자 말풍선은 글자 그대로(사용자 2026-12-10: "2*3*3, 2*3*3*2니까" 의 별 사이가 기울임이 됐다).
 * App 은 통째로 띄우기 무거워 소스(말 목록 components/ChatMessages.tsx)에서 본다: 사용자 말은 마크다운 그리기를 안 거치고, 줄바꿈은 CSS 가 살린다
 */
describe("사용자 말풍선", () => {
  const app = readFileSync("src/components/chat/ChatMessages.tsx", "utf8") as string;
  const css = readFileSync("src/App.css", "utf8") as string;
  const at = app.indexOf('m.content && (m.role === "user" ? (');
  const user = app.slice(at, app.indexOf(") : (", at));
  const neko = app.slice(app.indexOf(") : (", at), app.indexOf("</ProgramLinkId.Provider>", at));

  it("사용자 말은 마크다운으로 읽지 않는다 — 글자 그대로 한 칸에", () => {
    expect(at).toBeGreaterThan(0);
    expect(user).toContain('<p ref={rawRef} className="message__raw">{maskHome(expanded && m.prompt ? m.prompt : m.content)}</p>');
    expect(user).not.toMatch(/MessageMarkdown|ReactMarkdown|MdBlock|dangerouslySetInnerHTML/);
  });

  it("네코 답은 전처럼 마크다운으로 그린다", () => {
    expect(neko).toContain("<MessageMarkdown text={maskHome(stripPetState(stripThink(m.content)))}");
  });

  it("줄바꿈·띄어쓰기를 살리고, 긴 글자열은 말풍선 안에서 끊는다(가로로 안 넘친다)", () => {
    expect(css).toMatch(/\.message__bubble \.message__raw \{ white-space: pre-wrap; overflow-wrap: anywhere; \}/);
  });
});
