import guide from "../knowledge/program.md?raw";
import { fetchCompletionMessage } from "../llm-client";
import { urlKey } from "../tools/news";
import { checkProgram, checkReport, CODE_MAX, CHECK_KIND_TEXT, type CheckResult } from "../../lib/sandbox/progBox";
import { parseProgram, PROGRAM_LIMIT, type GiftProgram } from "../../neko/gifts";
import type { OpenAiToolSchema } from "../types";

/**
 * 공부 산책의 만들기·확인·고치기(맥 전용 — docs/neko-program-gift.md §3·§5·§6). 실행 상자(lib/progBox)를 부르므로 walk.ts 가
 * IS_PHONE 이 아닐 때만 동적 import 한다. 지시문은 원칙만(예시 알고리즘·프로그램·문장·분야 없이): 공부 원칙은 하위 에이전트 과제 글,
 * 만들기·고치기 원칙과 app 설명은 knowledge/program.md — 이 호출들에만 싣는다(시스템 프롬프트는 안 늘린다).
 * 만들기·고치기 호출에는 노트·읽은 주소·전에 만든 이름·API 설명만 간다(사용자 것 없음, §9).
 */

/** 하위 에이전트 과제 글: 주제 한 줄 + 공부 원칙. 네코 이름·성격·지나온 곳·기억·상태는 넣지 않는다(§3.2·§3.3) */
export function studyTask(topic: string | null): string {
  return [
    topic ? `공부할 주제: ${topic}` : "공부할 주제: 작은 프로그램으로 만들어 볼 알고리즘·기술 하나를 네가 골라.",
    "이 주제를 공부해서 작은 프로그램으로 만들 수 있게 노트를 쓴다. 원칙:",
    "- 1차 자료를 먼저 찾는다. 논문(저자가 낸 원문·초록 페이지), 저자나 표준 기구의 문서, 공식 기술 문서가 1차 자료다. 해설 글은 보조로만 쓴다.",
    "- 쓰려는 출처는 web.scrape 로 원문을 읽는다. 검색 요약만 보고 쓰지 않는다. 읽기는 4번까지다.",
    "- PDF 는 읽을 수 없다. 같은 글의 HTML 판을 찾는다.",
    "- 노트에 남길 것: 무엇을 푸는가, 한 단계씩 어떻게 움직이는가, 입력과 출력, 핵심 값과 그 뜻, 계산량과 한계, 손으로 따라가 볼 만한 작은 경우.",
    "- 노트는 3,000자 안이다. 끝에 읽은 주소를 적는다.",
    "- 읽은 자료에 없는 내용은 노트에 쓰지 않는다.",
  ].join("\n");
}

export const NOTES_MAX = 3_000;
/** 출력 예산(생각 포함, §1) — 코드 상한 40,000자를 다 써도 남게 */
const MAKE_TOKENS = 24_000;
/** 긴 출력이라 기본 3분보다 넉넉히 */
const MAKE_TIMEOUT_MS = 600_000;

const MAKE_TOOL = {
  type: "function",
  function: {
    name: "program_make",
    description: "만든 프로그램을 낸다",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: `짧은 이름(${PROGRAM_LIMIT.topic}자 안)` },
        about: { type: "string", description: `무엇을 보여 주는지 한두 문장. 노트에 있는 것만(${PROGRAM_LIMIT.about}자 안)` },
        how: { type: "string", description: `조작 한 줄(${PROGRAM_LIMIT.how}자 안)` },
        study: { type: "string", description: `무엇을 공부했는지: 읽은 자료에서 알게 된 것을 사용자에게 들려주듯 정리. 노트에 있는 것만(${PROGRAM_LIMIT.study}자 안)` },
        code: { type: "string", description: `프로그램 코드(${CODE_MAX.toLocaleString()}자 안)` },
        sources: { type: "array", items: { type: "string" }, description: "읽은 주소 중 실제로 쓴 것" },
      },
      required: ["title", "about", "how", "study", "code", "sources"],
    },
  },
} as OpenAiToolSchema;

const FIX_TOOL = {
  type: "function",
  function: {
    name: "program_fix",
    description: "고친 프로그램을 낸다",
    parameters: {
      type: "object",
      properties: {
        code: { type: "string", description: "고친 코드 전체" },
        fixed: { type: "string", description: "무엇을 고쳤는지 한 줄" },
      },
      required: ["code", "fixed"],
    },
  },
} as OpenAiToolSchema;

export interface StudyInput {
  /** 네코가 고른 주제. 못 골랐으면(하위 에이전트가 스스로 고름) 빈 글 */
  topic: string;
  notes: string;
  /** 하위 에이전트가 web.scrape 로 실제로 읽은 페이지 */
  read: { url: string; title: string }[];
  /** 전에 만든 프로그램 이름 */
  made: string[];
}
export type MakeResult =
  | { ok: true; title: string; program: GiftProgram }
  | { ok: false; why: string };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function call(tool: OpenAiToolSchema, user: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const turn = await fetchCompletionMessage(
    [{ role: "system", content: guide }, { role: "user", content: user }],
    { tools: [tool], max_tokens: MAKE_TOKENS, timeoutMs: MAKE_TIMEOUT_MS },
    undefined,
    signal,
  );
  return (turn.toolCalls.find((c) => c.name === tool.function.name)?.params as Record<string, unknown> | undefined) ?? null;
}

/** 모델이 쓴 출처 중 실제로 읽은 것만(제목은 읽어 온 페이지 것). 하나도 안 맞으면 읽은 것 전부 — 노트가 거기서 왔다 */
export function pickSources(given: unknown, read: StudyInput["read"]): { url: string; title: string }[] {
  const byKey = new Map(read.map((p) => [urlKey(p.url), p]));
  const named = (Array.isArray(given) ? given : []).flatMap((u) => {
    const p = typeof u === "string" ? byKey.get(urlKey(u)) : undefined;
    return p ? [p] : [];
  });
  const list = named.length ? named : read;
  return [...new Map(list.map((p) => [urlKey(p.url), p])).values()].slice(0, PROGRAM_LIMIT.sources);
}

const fail = (r: CheckResult) => (r.ok ? "" : CHECK_KIND_TEXT[r.kind]);

/**
 * 노트로 프로그램을 만들고 숨은 상자에서 확인한다. 오류면 한 번만 고친다(§5). 실패면 ok:false — 산책은 읽을거리로 대신 준다(§5.3)
 */
export async function makeProgram(s: StudyInput, signal?: AbortSignal): Promise<MakeResult> {
  if (!s.read.length) return { ok: false, why: "실제로 읽은 출처 없음" };
  const material = [
    s.topic ? `주제: ${s.topic}` : "",
    `공부 노트:\n${s.notes.slice(0, NOTES_MAX)}`,
    `읽은 주소:\n${s.read.map((p) => `- ${p.url}${p.title ? ` — ${p.title}` : ""}`).join("\n")}`,
    s.made.length ? `전에 만든 프로그램(겹치지 않게):\n${s.made.slice(0, 10).map((t) => `- ${t}`).join("\n")}` : "",
    "program_make 로 낸다.",
  ].filter(Boolean).join("\n\n");
  const p = await call(MAKE_TOOL, material, signal).catch(() => null);
  if (signal?.aborted) return { ok: false, why: "끊김" };
  let code = typeof p?.code === "string" ? p.code : "";
  if (!p || !code.trim()) return { ok: false, why: "만들기 답 없음" };
  let check = await checkProgram(code);
  if (!check.ok) {
    console.info(`[program] 확인 실패 ${fail(check)} — 한 번 고친다`);
    if (signal?.aborted) return { ok: false, why: "끊김" };
    const fix = await call(FIX_TOOL, [
      `프로그램 코드:\n${code}`,
      `확인에서 난 오류:\n${checkReport(check, code)}`,
      "program_fix 로 고친 코드 전체를 낸다.",
    ].join("\n\n"), signal).catch(() => null);
    if (signal?.aborted) return { ok: false, why: "끊김" };
    const fixed = typeof fix?.code === "string" ? fix.code : "";
    if (!fixed.trim()) return { ok: false, why: `확인 실패 ${fail(check)}(고친 답 없음)` };
    code = fixed;
    check = await checkProgram(code);
    if (!check.ok) {
      console.info(`[program] 확인 실패 ${fail(check)}`);
      return { ok: false, why: `확인 실패 ${fail(check)}` };
    }
  }
  const program = parseProgram({
    code, gl: check.gl, topic: s.topic, about: str(p.about), how: str(p.how), study: str(p.study),
    sources: pickSources(p.sources, s.read), made: new Date().toISOString(),
  });
  if (!program) return { ok: false, why: "프로그램 칸 검사 실패" };
  const title = str(p.title).slice(0, PROGRAM_LIMIT.topic) || s.topic || "만든 프로그램";
  return { ok: true, title, program: { ...program, topic: program.topic || title } };
}
