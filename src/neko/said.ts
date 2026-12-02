import { nowInZone } from "../lib/time";

/**
 * 방금 말풍선으로 먼저 건넨 첫마디(agent/neko-mind takeGreeting). 첫마디는 채팅 기록·모델 입력에 안 들어가서, 사용자가 되물어도 네코가
 * 제가 한 말을 몰랐다(사용자). 요청 머리말(llm-client buildAgentContextPrefix)에 재료 한 줄로 SAID_MS 동안 싣는다.
 *
 * SAID_MS = 30분: 돌아온 사용자가 첫마디에 답하거나 되묻는 건 대개 돌아온 직후다. 한 번 답하면 그 답(네코의 말)이 대화 기록에 남아 이어지고,
 * 더 오래 실으면 지난 얘기를 요청마다 다시 꺼내 대화가 그쪽으로 끌린다. 다음 첫마디가 뜨면 바뀐다. 이 기기에만, 저장 안 함(앱을 다시 켜면 없다).
 */
export const SAID_MS = 30 * 60_000;

let said: { text: string; at: number } | null = null;

export function noteSaid(text: string, now = Date.now()): void {
  said = text ? { text, at: now } : null;
}

/** 머리말에 실을 한 줄(SAID_MS 가 지났거나 없으면 "") */
export function saidLine(now = Date.now()): string {
  return said && now - said.at < SAID_MS ? `[네가 먼저 건넨 말 ${nowInZone(new Date(said.at)).time}] ${said.text}` : "";
}
