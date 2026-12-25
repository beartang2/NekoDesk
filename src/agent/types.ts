// ── LLM ──────────────────────────────────────────────────────────────────────

export type ContentPart =
  | { type: "text"; text: string; cachePoint?: true; doc?: { hash: string; kind: string; parts: number; pages?: [number, number] } }
  | { type: "image_url"; image_url: { url: string }; cachePoint?: true };
// cachePoint: Claude 채팅에서 이 조각 끝에 캐시 지점을 찍는다(agent-context questionWithContext, claude-messages). 다른 길에서는 안 붙는다
// doc: 이 글 조각이 첨부 문서를 바꾼 글이라는 표시(docs/neko-office-docs.md). Claude 프로필에서만 단다 — PDF 이고 이 기기에 원본이 있으면
//   전송 계층이 글 대신 문서 블록으로 보낸다(llm-transport withPdfBlocks). 그 밖에는 text 그대로 간다. pages 가 있으면 그 쪽 묶음만(doc.read)

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[];
  /** native tool calling: assistant 가 요청한 툴 호출들 (OpenAI 형식 그대로 전송). */
  tool_calls?: WireToolCall[];
  /** native tool calling: 이 tool 메시지가 어느 호출의 결과인지. */
  tool_call_id?: string;
  /** Claude 가 이 assistant 턴에 돌려준 블록 원본(생각 블록 포함). 있으면 그대로 다시 보낸다. */
  anthropic_content?: unknown[];
  /**
   * 대화 기록의 지난 답이 그 답을 쓰기 전에 실제로 부른 도구(저장된 스텝)와 답 글. AgentContext 가
   * 이번 요청의 도구 턴과 같은 모양(호출 + 결과) 뒤에 답 글로 편다. content 엔 답 글 끝에 "(도구 사용: …)"
   * 메모를 붙인 것이 있어 도구 없는 호출(상한 최종 답·요약)이 쓴다. 서버로는 안 보낸다(buildRequestBody).
   */
  ran?: { text: string; calls: { call: ToolCall; step: AgentStep }[] };
}

/** 서버로 오가는 OpenAI 형식의 툴 호출. arguments 는 JSON 문자열이다. */
export interface WireToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface LlmParams {
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  /** llama.cpp GBNF grammar. 에이전트 JSON 출력을 강제해 파싱 실패를 뿌리에서 막는다. */
  grammar?: string;
  /** native tool calling 용 툴 스키마. 있으면 tool_choice:"auto" 로 함께 보낸다. */
  tools?: OpenAiToolSchema[];
  /** false 면 생각 없이 바로 답한다. 번역·요약처럼 할 일이 뻔한 짧은 일에. */
  thinking?: false;
  /** 이 요청의 시간 상한(ms, 요청 몸엔 안 실린다). 없으면 기본(3분) — 출력이 아주 긴 호출(프로그램 만들기)만 늘린다 */
  timeoutMs?: number;
  /** 캐시 측정에 쓰는 호출 종류 이름(요청 몸엔 안 실린다 — agent/cacheStats). 없으면 도구 이름으로 가른다 */
  kind?: string;
}

/** 스트림 델타에 실려 오는 툴 호출 조각. arguments 는 여러 청크에 걸쳐 온다. */
export interface RawToolCallDelta {
  index: number;
  id?: string;
  name?: string;
  argumentsFragment?: string;
}

export interface LlmStreamChunk {
  content: string;
  done: boolean;
  /** 모델의 사고 과정(llama.cpp `reasoning_content`). 답변 본문이 아니다. */
  reasoning?: string;
  toolCalls?: RawToolCallDelta[];
  finishReason?: string | null;
  /** Claude 응답의 블록 원본. 스트림 끝에 한 번 온다. */
  raw?: unknown[];
}

// ── Tools ─────────────────────────────────────────────────────────────────────

export type ToolName =
  | "todo.list"
  | "todo.list_done"
  | "todo.add"
  | "todo.complete"
  | "todo.edit"
  | "todo.delete"
  | "todo.reopen"
  | "schedule.list"
  | "schedule.add"
  | "schedule.edit"
  | "schedule.delete"
  /** 가계부(docs/neko-ledger.md §3, agent/ledger-tools) */
  | "ledger.add"
  | "ledger.read"
  | "ledger.edit"
  | "ledger.delete"
  | "ledger.category"
  | "ledger.recurring"
  | "ledger.asset"
  | "code.exec"
  /** 문서 만들기·고치기 — Claude 서버 실행 칸(agent/doc-make, Claude 프로필만) */
  | "doc.make"
  /** 채팅에서 만든 프로그램을 선물함 '실험' 탭에(agent/program-add — 큰 모델만. HTML 파일은 맥·폰, 상자 JS 는 맥) */
  | "program.add"
  | "web.search"
  | "web.scrape"
  | "file.upload"
  | "weather.get"
  | "image.generate"
  | "image.trace"
  | "game.start"
  | "game.judge"
  | "fs.read"
  | "fs.write"
  | "fs.edit"
  | "fs.list"
  | "fs.glob"
  | "fs.grep"
  | "skill.read"
  /** 네코 안에서만 쓰는 도구: 제 상태 보기(neko/selfState). 화면·네코 동작엔 안 나온다(agent-context INTERNAL_TOOLS) */
  | "neko.self"
  | "neko.look"
  /** 네코가 자기 행동을 직접 고른다(neko/nekoAct). neko.self 처럼 안에서만 쓰인다 */
  | "neko.act"
  /** 지금 날짜·요일·시각과 시간대(0.1.32). 2026-12-02 부터 요청 머리말에도 지금 시각이 한 줄 붙는다(llm-client buildAgentContextPrefix) */
  | "time.now"
  /** 사용자 사이트 글 섹션(docs/neko-news.md). Claude 프로필 + 토큰·사이트 주소가 있을 때만 모델에게 보인다 */
  | "news.list"
  | "news.publish"
  | "news.delete"
  /** 기사에 붙일 그림을 굽는다(§12). 썸네일과 본문 그림, 맥·폰 같음(agent/newsFigures 의 figureScope) */
  | "news.figure"
  /** 네 프로필(설정의 네코 프로필 — 늘 들어가는 글)을 한 줄 더하거나 고친다. 늘 사용자 확인(agent/neko-persona) */
  | "neko.persona"
  /** 대화의 그림(사용자 사진·네코 그림)을 액자에 넣어 선물함에(neko/pictureGift framePicture) */
  | "gift.frame"
  /** 지난 산책 기록 읽기(neko/walkLog — docs/neko-walk-log.md §5) */
  | "walk.log"
  /** 네 지식 노트 읽기(agent/knowledge-notes — docs/neko-knowledge.md §9) */
  | "neko.know"
  /** 네코가 제 일기를 본다(neko/nekoDiary diaryText — 읽기만) */
  | "neko.diary"
  /** 대화에 붙은 문서의 글에서 범위(쪽·시트·슬라이드·문단)만 읽기(agent/doc-read — docs/neko-office-docs.md §1.5) */
  | "doc.read"
  /** 루프가 직접 처리하는 가상 툴 (execute 없음). */
  | "user.ask"
  | "plan.set"
  | "plan.complete"
  | "memory.save"
  | "memory.search"
  | "memory.forget"
  /** 지난 대화(다른 세션 포함)에서 낱말로 찾는다 — 조각 몇 개만 온다(agent/chatSearch) */
  | "chat.search"
  | "security.check"
  | "process.list"
  | "agent.delegate"
  | "airdrop.send"
  /** 폰만: 음악 앱 다루기(맥은 code.exec 의 AppleScript) */
  | "music.control"
  /** 폰만: 화면 밝기·소리 크기(맥은 code.exec 의 AppleScript) */
  | "device.level";

/**
 * 툴 파라미터는 JSON Schema 로 기술한다. 이 스키마 하나가 두 곳에 쓰인다:
 * native tool calling 의 `tools` 배열, 그리고 json 폴백 모드의 프롬프트 텍스트.
 * (예전엔 프롬프트 문자열에 손으로 중복 기재해 registry 와 어긋날 수 있었다.)
 */
export interface JsonSchemaProp {
  type: "string" | "number" | "boolean" | "array" | "object";
  description?: string;
  enum?: readonly string[];
  items?: { type: string; properties?: Record<string, JsonSchemaProp>; items?: { type: string } };
  /** 연결한 서비스(MCP)의 겹친 인자. 앱의 도구는 안 쓴다 */
  properties?: Record<string, JsonSchemaProp>;
  required?: string[];
}

export interface JsonSchema {
  type: "object";
  properties: Record<string, JsonSchemaProp>;
  required?: string[];
}

export interface OpenAiToolSchema {
  type: "function";
  function: { name: string; description: string; parameters: JsonSchema };
}

/** 모델이 요청한 툴 호출 하나 (arguments 파싱 완료). */
export interface ToolCall {
  id: string;
  name: string;
  params: Record<string, unknown>;
}

/**
 * 에이전트 한 턴의 결과. 툴 호출이 비어 있으면 `text` 가 최종 답변이다
 * (예전 `tool: "none"` 관례를 대체한다).
 */
export interface AgentTurn {
  text: string;
  toolCalls: ToolCall[];
  /** Claude 응답의 블록 원본. 다음 요청에 이 턴을 그대로 돌려보낼 때 쓴다. */
  raw?: unknown[];
  /** 응답이 길이 한도(max_tokens)에서 잘렸다. 툴 호출이 있으면 마지막 것의 인자가 덜 왔다. */
  cut?: boolean;
}

// ── DB records ────────────────────────────────────────────────────────────────

export interface Todo {
  id: number;
  content: string;
  status: "open" | "done";
  priority: number | null;
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
  /** 묶음 이름(네코가 붙인다, docs/neko-todo.md). 없으면 묶음 없음 */
  group_name?: string | null;
}

export interface ScheduleEvent {
  id: number;
  title: string;
  start_at: string;
  end_at: string | null;
  notes: string | null;
  all_day: boolean;
  created_at: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

/** Claude 의 내장 웹 검색(claudeWebSearch)이 돌려주는 것. 검색 결과를 읽은 모델이 쓴 정리 + 출처. */
export interface NativeSearchResult {
  answer: string;
  sources: { title: string; url: string; page_age: string | null }[];
  searches: number;
  input_tokens: number;
  output_tokens: number;
  /** 검색 오류 코드들. 출처가 하나도 없고 이게 있으면 실패로 본다. */
  errors: string[];
}

export interface ScrapResult {
  url: string;
  title: string;
  content: string;
  /** 페이지 대표 이미지 주소(최대 3개). */
  images?: string[];
  /** 본문 속 링크(다른 사이트·첨부 문서 먼저, 최대 15개) — 원문으로 따라갈 때. */
  links?: { text: string; url: string }[];
  /** images: true 로 불렀을 때 받아 온 이미지(data URL). 모델에게만 보이고 저장하지 않는다. */
  page_images?: string[];
}

export interface CodeExecResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  truncated: boolean;
  image_data_url?: string;
  /** 이번 실행이 새로 만든 그림 아닌 파일(맥 exec::collect_made_files, 폰 lib/pyBox) — 답 밑 카드가 된다(docs/neko-chat-files.md) */
  files?: MadeFile[];
}

/** 코드 실행이 만든 파일 하나. data 는 data URL — 상한을 넘으면 빈 글(카드 없이 이름·경로만 모델에게) */
export interface MadeFile { name: string; mime: string; size: number; data: string; path: string }

export interface FsReadResult {
  /** `   12→내용` 형태로 줄번호가 붙은 본문. */
  content: string;
  total_lines: number;
  truncated: boolean;
}

/**
 * 쓰기·수정 결과. `preview` 는 파일을 되읽어 만든 증거다 — 모델이 "저장됨" 이라는
 * 자기 주장 대신 실제로 남은 내용을 보고 완료를 판단한다.
 */
export interface FsWriteResult {
  path: string;
  bytes: number;
  lines: number;
  preview: string;
}

export interface FsEditResult {
  replaced: number;
  preview: string;
}

export interface FsGrepHit {
  path: string;
  line_no: number;
  text: string;
}

export interface FsEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
}

/** 실제로 건드리기 전에 백엔드에 물어본 접근 판정. */
export type FsDecision =
  | { kind: "allow"; path: string }
  | { kind: "confirm"; path: string }
  | { kind: "deny"; path: string; reason: string };

export interface ExecHistoryItem {
  id: number;
  language: string;
  code: string;
  stdout: string;
  stderr: string;
  exit_code: number;
  executed_at: string;
}

/** 사용자가 직접 쓴 지식 파일 하나. 내장 knowledge 와 같은 자리에 합류한다. */
export interface Skill {
  name: string;
  /** 한 줄 요약. 프롬프트의 스킬 목록에 이름과 함께 실린다. */
  description: string;
  keywords: string[];
  content: string;
}

/** 열린 포트와 무거운 프로세스(procs.rs). */
export interface ProcessSnapshot {
  listeners: { port: number; pid: number; name: string; command: string; public: boolean }[];
  by_cpu: ProcInfo[];
  by_memory: ProcInfo[];
}

export interface ProcInfo {
  pid: number;
  name: string;
  user: string;
  cpu: number;
  mem_mb: number;
}

/** 읽기 전용 보안 점검 결과(security.rs). */
export interface SecurityReport {
  checks: { ok: boolean; summary: string; advice: string }[];
  autostart: string[];
  /** 지난 점검 뒤에 새로 생긴 자동 실행 항목. 한 번만 실린다. */
  new_autostart: string[];
}

/** 세션을 넘어 남는 기억 한 조각. */
export interface Memory {
  id: number;
  kind: string;
  content: string;
  created_at: string;
  use_count: number;
}

export interface ConversationMessage {
  id: number;
  session_id: string;
  role: string;
  content: string;
  created_at: string;
  /** 첨부 파일 JSON. 저장할 때 붙인 게 없으면 null. */
  attachments?: string | null;
  /** 답변에 딸린 도구 기록·계획 등 JSON(serializeMeta). 없으면 null. */
  meta?: string | null;
}

import type { PlanStep } from "./loop/plan";
import type { DocFile } from "../lib/docs";

// ── Permissions ───────────────────────────────────────────────────────────────

/**
 * 확인 창에서 사용자가 고른 것.
 * (규칙 저장·판정은 permissions.ts 가 한다. 타입만 여기 둬 순환 import 를 피한다.)
 */
export type PermissionDecision = "allow_once" | "allow_session" | "allow_always" | "deny";

// ── Agent step ────────────────────────────────────────────────────────────────

export type StepStatus = "running" | "done" | "error";

export interface AgentStep {
  id: number;
  thought: string;
  tool: string; // ToolName | MCP tool name | "none"
  params: Record<string, unknown>;
  /** Raw result from tool execution (for UI display) */
  result: unknown;
  /** Compressed summary for LLM context */
  summary: string;
  status: StepStatus;
  errorMessage?: string;
  imageDataUrl?: string;
  /** doc.make 가 만든 파일(이 기기 보관함) — 답 메시지의 첨부 카드가 된다(useAgentLoop) */
  outputFiles?: DocFile[];
  /** code.exec 가 만든 파일(본문 포함). 답 메시지의 카드가 된다 — 결과(result)에는 이름만 남긴다 */
  madeFiles?: MadeFile[];
  /** web.scrape 가 받아 온 페이지 이미지 — 다음 호출에 모델에게만 보인다(화면·저장 X). */
  pageImages?: string[];
  /** doc.read 가 고른 큰 PDF 의 쪽 묶음(Claude) — 다음 호출에 원본 쪽을 문서 블록으로 싣는다(agent-context). text 는 못 실을 때 갈 뽑은 글(화면·저장 X) */
  pdfPages?: { hash: string; parts: number; from: number; to: number; text: string };
  /** 긴 결과를 답이 끝난 뒤 한 번 줄인 글(agent/result-digest — 이 기기 표). 대화 기록을 짤 때 붙고(pastCalls), 오래된·예산에 안 들어가는 결과를 실을 때 원문 대신 쓴다 */
  digest?: string;
}

/** Emitted during the loop so React can show live progress */
/**
 * 확인 창에 글과 같이 보일 그림(docs/neko-news.md §12.7): 올라갈 썸네일과, 본문이 번호로 가리킨 그림. PNG base64 다.
 * 확인을 기다리는 동안 화면 상태로만 든다 — 스텝·로그·오류 글에는 싣지 않는다
 */
export interface ConfirmFigures {
  thumbnail: string | null;
  images: { n: number; data: string }[];
}

export type LoopEvent =
  | { type: "step_start"; iteration: number }
  /** 도구를 실행하기 바로 앞(확인을 받은 뒤). 네코가 도구를 쓰는 '동안' 그 도구의 활동을 보인다 */
  | { type: "tool_start"; tool: string; params: Record<string, unknown> }
  | { type: "step_done"; step: AgentStep }
  | { type: "step_error"; step: AgentStep }
  | { type: "thinking_token"; token: string }
  | { type: "streaming_token"; token: string }
  | { type: "plan_updated"; steps: PlanStep[] }
  /** 작업 중에 사용자가 덧붙인 말을 컨텍스트에 넣었다. `stepCount` 는 그때까지의 스텝 수. */
  | { type: "user_interjected"; stepCount: number }
  | {
      type: "done";
      answer: string;
      steps: AgentStep[];
      promptTokens?: number;
      tokensPerSecond?: number;
      /** 앱이 사용자에게 알리는 말(예: 반복돼서 끊음). 답이 아니라 모델에게 다시 안 들어간다. */
      notice?: string;
    }
  | { type: "error"; message: string }
  | {
      type: "confirm_needed";
      /** 코드 실행이면 언어("python"/"shell"/...), 파일이면 "write"/"edit". */
      language: string;
      /** 사용자에게 보여줄 본문 — 실행할 코드, 또는 쓸 파일과 내용 미리보기. */
      code: string;
      isDangerous: boolean;
      dangerReason: string;
      /**
       * "이 세션 동안" / "항상" 을 고르면 저장될 규칙 키.
       * 위험 패턴에 걸린 건 규칙이 있어도 매번 물으므로 isDangerous 와 무관하다.
       */
      ruleKey: string;
      /** 코드를 돌릴 폴더. 폴더를 정해 준 실행에만 있다 */
      workDir?: string;
      /** 기사 올리기(news.publish)의 확인이면, 글과 같이 올라갈 그림. 그림이 없는 글·다른 확인에는 칸이 없다 */
      figures?: ConfirmFigures;
      resolve: (decision: PermissionDecision) => void;
    }
  | { type: "clarify_needed"; question: string; options: string[]; resolve: (answer: string) => void };

// ── Cat state ─────────────────────────────────────────────────────────────────

export type CatEmotion =
  | "idle"
  | "curious"
  | "working"
  | "happy"
  | "proud"
  | "sleepy"
  | "sad"
  | "error"
  | "cozy";

// ── Agent step parsed from LLM ────────────────────────────────────────────────

export interface ParsedAgentStep {
  thought: string;
  tool: string; // ToolName | MCP tool name | "none"
  params: Record<string, unknown>;
  finalAnswer?: string;
  needsConfirm?: boolean;
  isDangerous?: boolean;
  dangerReason?: string;
}
