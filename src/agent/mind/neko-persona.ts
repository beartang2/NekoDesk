import { DEFAULT_CHAT_SYSTEM_PROMPT } from "../llm-client";
import { useSettingsStore } from "../../stores/settingsStore";

/**
 * 네코 프로필 스스로 고치기(도구 neko.persona, 설정 › 네코 프로필). 사용자가 "앞으로 말랑하게…"처럼 말투·행동을 계속 바꿔 달라고 했는데 기억(memory.save)
 * 으로만 남겨 다른 대화에선 평소대로 돌아갔다 — 기억은 질문과 비슷할 때만 떠오른다. 늘 들어가는 건 설정의 네코 프로필
 * (settingsStore systemPrompt, 맞추는 키 neko_persona — 맥·폰 같이, 설정에 그대로 보이고 사용자가 다시 고친다)이다.
 *
 * - 한 번에 한 줄: 더하거나(line), 있는 한 줄을 고친다(replace + line). 줄을 지우거나 통째로 새로 쓰지 못한다.
 * - 비슷한 줄(글자 두 개씩 겹침 SIMILAR 이상)이 이미 있으면 더하지 않고 그 줄을 고치라고 돌려보낸다.
 * - 길이 상한 PERSONA_MAX(늘 들어가는 글이라 쌓이면 프롬프트가 커진다). 이미 그보다 긴 사용자 글은 더 길어지지만 않으면 고칠 수 있다.
 * - 기본 프로필을 그대로 쓰는 중(null 이거나 기본 글과 같음)이면 기본 글을 복사하지 않고 새 줄만 적는다. 에이전트 프롬프트는 기본 글을
 *   싣지 않고 고친 글만 '사용자 지정 컨텍스트'로 싣는다(llm-client buildAgentSystemPrompt) — 복사하면 기본 규칙 묶음이 그대로 늘
 *   들어가는 글로 붙어 프롬프트가 커지고, 앱 업데이트로 기본 글이 바뀌어도 안 따라간다.
 * - 저장 전에 승인 창(늘 묻는다 — 위험 표시라 저장 규칙·오토모드로 안 건너뛴다, agent-loop buildGate). 거절하면 아무것도 안 바뀐다.
 */

export const PERSONA_LINE_MAX = 120;
export const PERSONA_MAX = 1500;
/** 이만큼 겹치면 비슷한 줄 */
export const SIMILAR = 0.6;

export interface PersonaEdit {
  /** 저장할 프로필 전체 */
  next: string;
  /** 고친 줄(더하기면 null) */
  before: string | null;
  after: string;
}

function pairs(s: string): Set<string> {
  const t = s.replace(/\s+/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
/** 두 줄이 얼마나 겹치나(0~1, 글자 두 개씩) */
export function similarity(a: string, b: string): number {
  const A = pairs(a), B = pairs(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return (2 * n) / (A.size + B.size);
}

/** 고친 결과를 계산한다(순수 함수). 안 되면 까닭을 던진다 — 모델이 도구 오류로 받는다 */
export function planPersonaEdit(current: string | null, defaultText: string, p: { line?: unknown; replace?: unknown }): PersonaEdit {
  const cur = current?.trim() ?? "";
  const base = cur === defaultText.trim() ? "" : cur;
  const line = typeof p.line === "string" ? p.line.trim() : "";
  if (!line) throw new Error("line 이 비어 있어 — 프로필 줄은 지울 수 없어");
  if (/[\r\n]/.test(line) || line.length > PERSONA_LINE_MAX) throw new Error(`line 은 한 줄(${PERSONA_LINE_MAX}자 안)로만`);
  const rows = base ? base.split("\n") : [];
  const replace = typeof p.replace === "string" ? p.replace.trim() : "";
  let next: string[];
  let before: string | null = null;
  if (replace) {
    const at = rows.flatMap((r, i) => (r.trim() === replace ? [i] : []));
    if (at.length !== 1) throw new Error("replace 는 프로필에 있는 한 줄을 그대로 적어야 해");
    before = rows[at[0]].trim();
    if (before === line) throw new Error("바뀌는 게 없어");
    next = rows.map((r, i) => (i === at[0] ? line : r));
  } else {
    const near = rows.find((r) => similarity(r, line) >= SIMILAR);
    if (near) throw new Error(`비슷한 줄이 이미 있어: "${near.trim()}" — 더하지 말고 replace 로 그 줄을 고쳐`);
    next = [...rows, line];
  }
  const text = next.join("\n").trim();
  if (text.length > Math.max(PERSONA_MAX, base.length)) throw new Error(`프로필이 ${PERSONA_MAX}자를 넘어 더 못 붙여 — 비슷한 줄을 replace 로 고쳐`);
  return { next: text, before, after: line };
}

/** 승인 창에 보일 바뀌는 부분 */
export const personaPreview = (e: PersonaEdit): string =>
  ["설정의 네코 프로필", e.before ? `- ${e.before}` : "", `+ ${e.after}`].filter(Boolean).join("\n");

/**
 * 혼자 하는 호출(산책·생각하기·주제 묶기·속마음 굳히기)에 넣을 네코 프로필. 기본 글은 말투 규칙 묶음이라 성격으로 치지 않아 빈 글.
 * 기본 글을 고쳐 쓴 프로필엔 감정 태그 줄이 그대로 남아 산책 일지 끝에 태그가 붙었다 — 그 줄은 뺀다(감정은 채팅 답만 읽는다)
 */
export function nekoPersona(): string {
  const p = useSettingsStore.getState().systemPrompt?.trim() ?? "";
  if (!p || p === DEFAULT_CHAT_SYSTEM_PROMPT.trim()) return "";
  return p.split("\n").filter((l) => !/PET_STATE/i.test(l)).join("\n").trim();
}
