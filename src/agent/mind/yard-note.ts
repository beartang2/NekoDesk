import { fetchCompletionMessage } from "../llm-client";
import { nekoPersona } from "./neko-persona";
import type { OpenAiToolSchema } from "../types";
import { josa } from "../../lib/hangul";
import { FEELING_TEXT, nekoFeeling } from "../../neko/feeling";
import { NOTE_MAX, PAPERS, parseNote, type YardNote } from "../../neko/place";
import { lastDoing } from "../../neko/selfState";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";

export const YARD_NOTE_WAIT_MS = 8_000;

/**
 * 마당에 나가며 남기는 메모를 네코가 쓴다(사용자 결정 2026-12-14) — 짧은 호출 한 번, 생각 없이. 글 한 줄과 종이를 같이 고른다.
 * 재료는 나가기 직전의 기분과 하던 일뿐이다. 예시 문장은 없다. 종이는 네코가 고른다(코드 무게·횟수 제한 없음).
 * 답이 없다·툴로 안 답했다·글이 비었다면 null(부르는 쪽이 기본 메모 — neko/place NOTE_DEFAULT). 실패는 던진다(부르는 쪽이 잡는다)
 */
export async function writeYardNote(): Promise<YardNote | null> {
  const name = josa(nekoNameOf(useSettingsStore.getState()), "이야/야");
  const me = nekoPersona(), doing = lastDoing();
  const tool = {
    type: "function",
    function: {
      name: "yard_note",
      description: "마당에 나가며 집에 남기는 쪽지",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: `쪽지에 적을 한 줄(${NOTE_MAX}자 안)` },
          paper: { type: "string", enum: [...PAPERS], description: "쪽지 종이: postit 포스트잇, lined 줄 공책에서 찢은 종이, letter 편지지" },
        },
        required: ["text", "paper"],
      },
    },
  } as OpenAiToolSchema;
  const turn = await fetchCompletionMessage(
    [
      { role: "system", content: [`너는 고양이 ${name}. 지금 마당에 나가면서 사용자에게 쪽지 한 장을 남긴다. yard_note 툴로 답해.`, me && `네 성격과 말투:\n${me}`].filter(Boolean).join("\n\n") },
      { role: "user", content: [`기분: ${FEELING_TEXT[nekoFeeling()]}`, doing && `하던 일: ${doing}`].filter(Boolean).join("\n") },
    ],
    { tools: [tool], max_tokens: 200, thinking: false, timeoutMs: YARD_NOTE_WAIT_MS, kind: "yard-note" }
  );
  return parseNote(turn.toolCalls.find((c) => c.name === "yard_note")?.params);
}
