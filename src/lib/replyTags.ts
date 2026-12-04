/**
 * 모델 답에 섞여 오는 표시용 태그를 한 곳에서 뗀다. 채팅(useAgentLoop·App), 선물·가구 설명(gifts·furniture), 말풍선(NekoSays),
 * 혼자 하는 호출의 답(agent/llm-client fetchCompletionMessage — 산책 일지·생각·노트)이 같이 쓴다.
 * - 생각 `<think>…</think>`: 닫힌 블록, 아직 안 닫힌 꼬리(흘러나오는 중), 템플릿이 미리 열어 둬 닫는 태그만 온 앞머리
 * - 감정 `[[PET_STATE:happy]]`: 네코 프로필(기본 글 agent/llm-client)이 답 끝에 붙이게 한다 — 감정은 채팅 답만 읽고(useAgentLoop),
 *   화면·저장 글엔 안 보인다. 작은 모델이 꼴을 흐트러뜨려도(소문자, 괄호 하나, 닫는 괄호 잘림, 안에 빈칸) 뗀다
 */

/** 감정 태그 하나(첫 번째)를 잡는다. 1번 묶음 = 감정 이름(대소문자 그대로 — 쓰는 쪽이 소문자로) */
export const PET_STATE_RE = /\[{1,2}\s*PET_STATE\s*:\s*(\w+)\s*\]{0,2}/i;
/** 뗄 때는 이름이 낯선 글자(한글 등)여도. 빈칸에서 멈춰 닫는 괄호가 잘려도 뒤 글을 먹지 않는다 */
const PET_STATE_ALL = /\[{0,2}[ \t]*PET_STATE[ \t]*:[ \t]*[^\]\s]*[ \t]*\]{0,2}/gi;
const PET_STATE_HEAD = "PET_STATE:";

/** 생각 블록을 걷어 낸다. 안 닫힌 꼬리도 지워야 흘러나오는 동안 생각이 답처럼 찍혔다 사라지는 깜빡임이 없다 */
export function stripThink(text: string): string {
  return text
    .replace(/^(?:(?!<think>)[\s\S])*?<\/think>/i, "") // 여는 태그 없이 닫는 태그만(템플릿이 생각을 미리 열어 둔 서버)
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")
    .trim();
}

/**
 * 감정 태그만 지운다(앞뒤 다듬기는 부르는 쪽). 흘러나오는 중 끝에 걸린 태그 앞머리(`[[`, `[[PET_ST`)도 — 다음 조각이 오면
 * 다시 보고 지운다(화면은 늘 쌓인 글 전체로 다시 그린다)
 */
export function stripPetState(text: string): string {
  const out = text.replace(PET_STATE_ALL, "");
  const at = out.lastIndexOf("[[");
  return at >= 0 && PET_STATE_HEAD.startsWith(out.slice(at + 2).trimStart().toUpperCase()) ? out.slice(0, at) : out;
}

/** 감정 태그가 가리킨 감정 이름(소문자). 없으면 null — 맞는 감정인지는 쓰는 쪽이 본다 */
export function petStateOf(text: string): string | null {
  return text.match(PET_STATE_RE)?.[1].toLowerCase() ?? null;
}

/** 사람에게 보일 글: 생각·감정 태그를 떼고 앞뒤 빈칸·줄바꿈을 다듬는다(선물·가구 설명) */
export function cleanShownText(text: string): string {
  return stripPetState(stripThink(text)).replace(/[ \t]+$/gm, "").trim();
}
