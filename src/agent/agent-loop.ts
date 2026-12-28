import { forgetGate } from "./mind/memory-drop";
import { agentContextPrefix, agentTurnStream, chatStream, DEFAULT_CHAT_SYSTEM_PROMPT, getModelContextLength, textTaskStream, type GenMeasure, type UsageCallback } from "./llm-client";
import { personaPreview, planPersonaEdit } from "./mind/neko-persona";
import { appleGate } from "../lib/apple/appleCal";
import { remGate } from "../lib/apple/appleReminders";
import { LEDGER_GATED, ledgerDenied, ledgerGate } from "./tools/ledger-tools";
import { FailureTracker } from "./loop/failure-tracker";
import { Plan } from "./loop/plan";
import { runSubagent } from "./loop/subagent";
import { getTool, isParallelSafe, isStaticTool, searchFoundNothing } from "./tool-registry";
import {
  addWriteRoot,
  execRuleKey,
  isAllowed,
  isAutoApprove,
  parentDir,
  remember,
  writeRuleKey,
  mcpRuleKey,
} from "./loop/permissions";
import { fsApi, memoryApi } from "../api/tauri";
import { isMcpTool, executeMcpTool, getMcpTool } from "./tools/mcp-registry";
import { articlePreview, deletePreview, pagesRead, vetNews, type Article, type NewsReviews } from "./tools/news";
import { newFigures } from "./tools/newsFigures";
import { AgentContext, INTERNAL_TOOLS, prefixContent, questionWithContext, type ExecutedCall } from "./loop/agent-context";
import { CACHE } from "./llm/claude-messages";
import { findDangerReason, findExternalSendReason, isSafeReadOnly } from "./loop/danger-patterns";
import { outboundConcern } from "./llm/outbound-guard";
import { docMakePreview } from "./tools/doc-make";
import { uploadGate } from "./tools/file-upload";
import type { DocFile } from "../lib/docs";
import { canSeeImages, isBigModel, isClaudeActive, shouldUseNativeTools, useSettingsStore } from "../stores/settingsStore";
import { rasterizeForLlm } from "../lib/image/image";
import type {
  AgentStep,
  AgentTurn,
  CodeExecResult,
  ConfirmFigures,
  ContentPart,
  LlmMessage,
  LlmStreamChunk,
  LoopEvent,
  PermissionDecision,
  ToolCall,
  ToolName,
} from "./types";

/**
 * 루프 상한.
 *
 * 예전엔 반복 10회 하나뿐이라 다단계 작업이 중간에 잘렸다. 반복 수만으로는
 * "빠른 조회 40번" 과 "30초짜리 실행 10번" 을 구분할 수 없어, 시간과 호출 수도
 * 함께 본다. 셋 중 먼저 걸리는 것이 이긴다.
 */
const LIMITS = {
  iterations: 100,
  wallClockMs: 10 * 60_000,
  toolCalls: 100,
};

/**
 * Claude 프로필의 상한. Claude Code(Agent SDK)의 루프는 모델이 툴 없이 답할 때까지 돌고,
 * 턴 수·시간 상한이 기본으로 없다 — 끝없이 돌면 사용자가 멈춘다. 여기선 턴 100 만 둔다.
 * 돈은 claudeBudget 의 월 예산이 따로 막는다. 로컬은 그런 선이 없어 큰 모델이어도 LIMITS 를 쓴다(사용자 결정 2026-12-23).
 */
const CLAUDE_LIMITS = {
  iterations: 100,
  wallClockMs: Infinity,
  toolCalls: Infinity,
};

/** 사용자가 stop 을 눌렀다. 스스로 멈춘 것이니 에러 말풍선을 띄우지 않는다. */
function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** LLM 서버가 응답하지 않아 타임아웃됐다. 이건 알려줘야 한다. */
function isTimeout(err: unknown): boolean {
  return err instanceof DOMException && err.name === "TimeoutError";
}

const ERROR_SEARCH_HINT = `\n\n[자동 힌트] web.search로 이 오류의 해결책을 찾아 재시도하세요. 검색 쿼리에서 파일 경로·사용자명·API키 등 개인정보를 반드시 제거하고, 오류 메시지 핵심만 사용하세요.`;

// 예전엔 "시스템 프롬프트의 참고 지식 섹션을 확인하고, web.search 는 그걸로 안 될 때만" 이었다.
// 그 섹션은 skill.read 로 바뀌며 사라졌고, 스킬을 읽고도 실패한 모델은 검색 없이 추측으로
// 고쳐 보다가 포기했다. 이제 스킬 → 검색 순서를 분명히 한다(그 뒤는 failure-tracker 가 조인다).
const APPLESCRIPT_ERROR_HINT = `\n\n[AppleScript 오류 힌트]
1. osascript -e '...' 래퍼를 썼다면 빼고 순수 AppleScript 코드만 써서 재시도해. (올바른 예: set volume output volume 30)
2. 관련 스킬을 아직 안 읽었으면 skill.read 로 문법부터 확인해. 이미 읽었다면 추측으로 고치지 말고, 개인정보를 뺀 오류 핵심으로 web.search 해서 맞는 문법을 찾아.`;

/** 개인정보(홈 경로·사용자명·자격증명)를 지운다. 오류 메시지를 모델·검색에 넘기기 전. */
function sanitize(text: string): string {
  return text
    .replace(/\/Users\/[^/\s]+/g, "/Users/<user>")
    .replace(/\/home\/[^/\s]+/g, "/home/<user>")
    .replace(/[A-Za-z]:\\Users\\[^\\]+/g, "C:\\Users\\<user>")
    .replace(/(?:Bearer|token|key|secret|password)[=:\s]+\S+/gi, "<redacted>");
}

/**
 * code.exec 결과에서 오류를 감지하고, 있으면 LLM에게 힌트를 주입한다.
 * AppleScript 오류는 스킬 → 검색 힌트, 그 외는 web.search 힌트.
 */
function injectErrorSearchHint(
  summary: string,
  result: CodeExecResult,
  language?: string
): string {
  // 큰 모델은 오류를 보고 스스로 고친다. 힌트를 붙이면 판단을 좁힌다(claude-rules 와 같은 이유).
  if (!result.exit_code || isBigModel()) return summary;
  const rawErr = (result.stderr ?? result.stdout ?? "").trim().slice(0, 400);
  const hint = language === "applescript" ? APPLESCRIPT_ERROR_HINT : ERROR_SEARCH_HINT;
  return `${summary}${hint}\n오류 요약: ${sanitize(rawErr) || `exit_code=${result.exit_code}`}`;
}

/** 연결한 서비스의 결과: 큰 모델은 웹 페이지(web.scrape)만큼, 작은 모델은 짧게. 잘랐으면 잘렸다고 알린다 — 모르면 그게 전부인 줄 안다 */
function clipMcp(text: string): string {
  const max = isBigModel() ? 20_000 : 500;
  return text.length > max ? `${text.slice(0, max)}\n[길어서 앞부분만 읽었다 — 전체 ${text.length}자]` : text;
}

/**
 * Summarize MCP tool results for LLM context.
 * Surfaces status/error fields first so the LLM can detect failures
 * even when the full JSON is long.
 */
export function summarizeMcpResult(text: string): string {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const lines: string[] = [];
    if ("status" in parsed) lines.push(`status: ${parsed["status"]}`);
    if ("error" in parsed && parsed["error"]) lines.push(`error: ${String(parsed["error"])}`);
    const header = lines.join("\n");
    const body = clipMcp(text);
    return header ? `${header}\n\n${body}` : body;
  } catch {
    return clipMcp(text);
  }
}

// 위험 패턴 목록은 danger-patterns.ts 로 분리(테스트 대상). findDangerReason 사용.

/**
 * 성공한 웹 조회를 똑같이 또 부르면 실행하지 않는다. 작은 모델은 결과를 보고도
 * "다른 방법을 찾아볼게" 하며 같은 검색을 되풀이해 답을 끝내 못 낸다. 실패 사다리는
 * 에러만 세므로 이 루프를 못 잡는다.
 * 웹과 스킬 문서만 대상이다 — 할 일·파일 목록 같은 조회는 중간에 바뀌어 다시 볼 이유가 있다.
 * 스킬은 요청 안에서 안 바뀌는데 Claude 가 Music 스킬을 29번 다시 읽었다(2026-10-30).
 */
const DEDUPE_TOOLS = new Set(["web.search", "web.scrape", "skill.read"]);
const REPEAT_NOTE =
  "이미 똑같이 조회했어 — 결과는 앞에 있어. 같은 걸 다시 부르지 말고, 지금까지 찾은 정보로 답해.";
/** 반복이 이만큼 쌓이면 모델에게 더 맡기지 않고 모은 결과로 답을 만든다. */
const MAX_REPEATS = 2;

function callKey(call: ToolCall): string {
  return `${call.name}|${JSON.stringify(call.params).toLowerCase().replace(/\s+/g, " ")}`;
}

/** Claude 에게 보일 남은 계획. 계획을 건드리지 않은 턴의 마지막 툴 결과에 한 번 붙는다. */
function planNote(plan: Plan): string | undefined {
  return plan.remaining > 0 ? `[계획]\n${plan.render()}` : undefined;
}

/**
 * 작업 중에 끼어든 말임을 모델에게 알린다. 그냥 user 메시지로만 넣으면 작은 모델은
 * 하던 일을 잊고 이 말에만 답한다. 시스템 프롬프트는 토큰 상한에 붙어 있어 여기에 싣는다.
 */
const INTERJECTION_NOTE =
  "[작업 중에 사용자가 덧붙인 말이야. 하던 일에 반영해. 별개의 요청이면 하던 일을 마친 뒤 함께 답해.]";

function asInterjection(content: string | ContentPart[]): string | ContentPart[] {
  return typeof content === "string"
    ? `${INTERJECTION_NOTE}\n${content}`
    : [{ type: "text", text: INTERJECTION_NOTE }, ...content];
}

function contentText(content: string | ContentPart[]): string {
  if (typeof content === "string") return content;
  return content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
}

function newStep(id: number, call: ToolCall, thought: string): AgentStep {
  return {
    id,
    thought,
    tool: call.name,
    params: call.params,
    result: null,
    summary: "",
    status: "running",
  };
}

/**
 * 툴 하나를 실행하고 결과를 스텝에 채운다. **던지지 않는다** — 실패도 스텝의
 * error 상태로 표현해야 여러 호출을 병렬로 돌릴 때 하나의 실패가 나머지를
 * 날려버리지 않는다.
 */
async function runCall(
  call: ToolCall,
  step: AgentStep,
  approved = false,
  /** 루프만 아는 것(news.publish 의 검증을 넘은 글). 모델이 채우는 params 가 아니다 */
  extra?: Record<string, unknown>,
): Promise<AgentStep> {
  try {
    // 쓰기 계열은 registry 의 execute 가 아니라 여기서 실행한다. `approved` 는
    // 모델이 정하는 파라미터가 아니라 루프가 사용자 확인을 받고 붙이는 값이라,
    // 모델이 채우는 params 를 통과시킬 수 없다.
    if (call.name === "fs.write") {
      const path = call.params["path"] as string;
      const result = await fsApi.write(path, (call.params["content"] as string) ?? "", approved);
      step.result = result;
      // 되읽은 내용을 함께 돌려준다. 백엔드가 이미 바이트 단위로 대조했지만,
      // 모델이 결과를 눈으로 봐야 "썼다" 를 근거 있게 말한다.
      step.summary = `저장됨: ${result.path} (${result.lines}줄, ${result.bytes}B)\n\n실제 저장된 내용:\n${result.preview}`;
      step.status = "done";
      return step;
    }
    if (call.name === "fs.edit") {
      const path = call.params["path"] as string;
      const result = await fsApi.edit(
        path,
        (call.params["old_string"] as string) ?? "",
        (call.params["new_string"] as string) ?? "",
        (call.params["replace_all"] as boolean) ?? false,
        approved
      );
      step.result = result;
      step.summary = `${path}: ${result.replaced}군데 수정됨\n\n수정 후 실제 내용:\n${result.preview}`;
      step.status = "done";
      return step;
    }

    if (isMcpTool(call.name)) {
      if (!approved) throw new Error("승인 절차를 거치지 않은 MCP 호출이야.");
      const text = await executeMcpTool(call.name, call.params);
      step.result = text;
      step.summary = summarizeMcpResult(text);
      step.status = "done";
      return step;
    }

    if (!isStaticTool(call.name)) {
      throw new Error(`없는 툴이야: ${call.name}`);
    }

    const entry = getTool(call.name as ToolName);
    // 승인 여부는 모델이 채우는 params 가 아니라 루프가 붙인다. 백엔드는 이 표시가
    // 없으면 code.exec 를 거부한다 — 게이트를 빠뜨린 경로가 조용히 실행되지 않도록.
    // news.delete·news.publish 도 같은 표시를 받는다 — 승인 없이 불리면 보내지 않는다.
    // 이 도구들은 루프가 붙이는 칸(__ 로 시작)을 모델이 채워 보내도 버린다.
    // news.figure 는 묻지 않지만 이번 요청의 그림 묶음(__figures)을 루프에게서 받는다 — 같은 길로 붙인다.
    // schedule.edit·schedule.delete 는 애플 캘린더 일정을 고치거나 지울 때 확인받은 표시를 받는다(appleGate)
    // 가계부의 적기·지우기·분류·고정 항목도 확인 절차를 거친 표시를 받는다(ledgerGate)
    const gated = call.name === "code.exec" || call.name === "file.upload" || call.name === "news.delete" || call.name === "news.publish" || call.name === "neko.persona" || call.name === "news.figure" || call.name === "schedule.edit" || call.name === "schedule.delete" || call.name === "todo.edit" || call.name === "todo.delete" || call.name === "doc.make" || call.name === "memory.forget" || LEDGER_GATED.has(call.name);
    const params = gated
      ? { ...Object.fromEntries(Object.entries(call.params).filter(([k]) => !k.startsWith("__"))), ...extra, __approved: approved }
      : call.params;
    const result = await entry.execute(params);
    step.result = result;
    step.summary = entry.summarize(result);
    step.status = "done";

    // 이미지는 step 에 담고 summary 에선 뺀다 (base64 를 LLM 컨텍스트에 넣지 않는다).
    // 결과 패널에도 base64 를 통째로 펼치지 않는다.
    const image = (result as { image_data_url?: string | null } | null)?.image_data_url;
    if (image) {
      step.imageDataUrl = image;
      step.result = { ...(result as object), image_data_url: "[이미지]" };
      step.summary += "\n[이미지 생성됨]";
    }
    const pages = (result as { page_images?: string[] } | null)?.page_images;
    if (pages?.length) {
      step.pageImages = pages;
      step.result = { ...(step.result as object), page_images: `[이미지 ${pages.length}장]` };
    }
    // doc.read 가 고른 큰 PDF 의 쪽 묶음(Claude): 다음 호출에 원본 쪽을 문서 블록으로 싣는다(agent-context). 결과 패널엔 범위만
    const pdf = (result as { pdf_pages?: AgentStep["pdfPages"] } | null)?.pdf_pages;
    if (pdf) {
      step.pdfPages = pdf;
      step.result = { ...(step.result as object), pdf_pages: `[PDF ${pdf.from}–${pdf.to}쪽]` };
    }

    // 만든 문서 파일은 step 에 담는다 — 답 메시지의 첨부 카드가 된다(해시는 모델에 안 보인다)
    const made = (result as { files?: DocFile[] } | null)?.files;
    if (call.name === "doc.make" && made?.length) step.outputFiles = made;

    // 코드 실행이 만든 파일은 step 에 담는다 — 답 메시지의 카드가 된다. 본문은 모델 맥락·결과 패널에 싣지 않고 이름만(docs/neko-chat-files.md)
    const madeFiles = call.name === "code.exec" ? (result as CodeExecResult).files : undefined;
    if (madeFiles?.length) {
      const cards = madeFiles.filter((f) => f.data), big = madeFiles.filter((f) => !f.data);
      if (cards.length) step.madeFiles = cards;
      step.result = { ...(step.result as object), files: madeFiles.map((f) => f.name) };
      if (cards.length) step.summary += `\n만든 파일(답 밑에 카드로 붙는다): ${cards.map((f) => f.name).join(", ")}`;
      if (big.length) step.summary += `\n카드로 못 붙인 큰 파일(1MB 넘음): ${big.map((f) => (f.path || f.name)).join(", ")}`;
    }

    if (call.name === "code.exec") {
      const exec = result as CodeExecResult;
      step.summary = injectErrorSearchHint(
        step.summary,
        exec,
        call.params["language"] as string | undefined
      );
      if (exec.exit_code) step.status = "error";
    }
    return step;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    step.errorMessage = errMsg;
    step.status = "error";
    step.summary = `오류: ${sanitize(errMsg)}${isBigModel() ? "" : ERROR_SEARCH_HINT}`;
    return step;
  }
}

/**
 * 실행 전에 사용자 확인이 필요한 호출의 정보. null 이면 그냥 실행해도 되는 호출이다.
 */
interface Gate {
  /** 확인 창에 표시할 종류 — 코드면 언어, 파일이면 "write"/"edit". */
  language: string;
  /** 확인 창에 보여줄 본문. */
  preview: string;
  isDangerous: boolean;
  dangerReason: string;
  /** "세션 동안"/"항상" 을 고르면 저장될 규칙 키. */
  ruleKey: string;
  /** 파일 쓰기라면 승인 루트로 등록할 디렉토리. */
  writeDir?: string;
  /** 코드를 돌릴 폴더. 정해 준 때만 확인 창에 보인다. */
  workDir?: string;
  /** 오토모드여도 묻는다("세션 동안"·"항상" 으로 허용한 것은 안 묻는다) */
  asksInAuto?: boolean;
}

/** 하드 차단된 경로면 던진다 — 확인 창을 띄우는 것 자체가 잘못이다. */
async function buildGate(call: ToolCall, extra?: Record<string, unknown>): Promise<Gate | null> {
  // MCP 도구는 남의 프로그램이라 무엇을 하는지 앱이 모른다. 처음 쓸 때 묻고, 도구마다 "항상" 을 고를 수 있다(사용자 결정
  // 2026-12-28). 서버가 스스로 붙인 '읽기 전용' 표시는 믿지 않는다
  const mcp = getMcpTool(call.name);
  if (mcp) {
    return {
      language: "MCP 도구",
      preview: `${mcp.serverName} › ${call.name}\n\n${clip(JSON.stringify(call.params, null, 2), 2000)}`,
      isDangerous: false,
      dangerReason: "",
      ruleKey: mcpRuleKey(mcp.serverName, call.name, mcp.where),
      asksInAuto: true,
    };
  }

  if (call.name === "code.exec") {
    const code = (call.params["code"] as string) ?? "";
    const language = (call.params["language"] as string) ?? "python";
    const workDir = (call.params["work_dir"] as string | undefined)?.trim();
    const dangerReason = findDangerReason(code);
    const isDangerous = dangerReason !== undefined;
    if (!isDangerous && isSafeReadOnly(code, language)) return null;
    return {
      language,
      preview: code,
      isDangerous,
      dangerReason: dangerReason ?? "",
      ruleKey: execRuleKey(code, language, workDir),
      ...(workDir ? { workDir } : {}),
    };
  }

  if (call.name === "file.upload") return uploadGate(call.params);

  // 올린 글 내리기는 늘 묻는다(docs/neko-news.md §8): 위험 표시라 저장된 규칙·오토모드로 건너뛰지 않고 "항상" 버튼도 없다
  if (call.name === "news.delete") {
    const id = String(call.params["id"] ?? "");
    return {
      language: "글 내리기",
      preview: await deletePreview(id),
      isDangerous: true,
      dangerReason: "사이트에 올린 글을 내린다",
      ruleKey: `news.delete:${id}`,
    };
  }

  // 기사 올리기: 검증을 넘은 글(extra — 루프가 먼저 vetNews)만 여기 온다. 늘 묻는다(위험 표시 — 저장 규칙·오토모드로 안 건너뛴다).
  // 시험 모드가 없어 이 창이 공개 전 마지막 안전장치다
  if (call.name === "news.publish") {
    return {
      language: "기사 올리기",
      preview: articlePreview(extra?.["__article"] as Article, call.params["primary"]),
      isDangerous: true,
      dangerReason: "사이트에 공개한다",
      ruleKey: "news.publish",
    };
  }

  // 네코 프로필 고치기(agent/neko-persona): 늘 묻는다(위험 표시 — 저장 규칙·오토모드로 안 건너뛴다). 안 되는 고치기(지우기·통째로·
  // 비슷한 줄 덧붙이기·길이 넘침)는 여기서 던져 묻지도 않는다
  if (call.name === "neko.persona") {
    const e = planPersonaEdit(useSettingsStore.getState().systemPrompt, DEFAULT_CHAT_SYSTEM_PROMPT, call.params);
    return {
      language: "프로필 고치기",
      preview: personaPreview(e),
      isDangerous: true,
      dangerReason: "늘 들어가는 네코 프로필을 바꾼다",
      ruleKey: `neko.persona:${e.after}`,
    };
  }

  // 부탁받아 기억 지우기: 늘 묻는다(되살릴 수 없다). 찾아 본 적 없는 id 는 던져 묻지도 않는다
  if (call.name === "memory.forget") return forgetGate(call.params);

  // 문서 만들기·고치기(docs/neko-office-docs.md §5.3): 파일이 Claude 서버로 간다 — 묻는다(위험 표시는 아니라 '항상'·오토모드 규칙을 따른다)
  if (call.name === "doc.make") {
    return { language: "문서 만들기", preview: docMakePreview(call.params), isDangerous: false, dangerReason: "", ruleKey: "doc.make" };
  }

  // 애플 캘린더 일정 고치기·지우기(docs/neko-apple-calendar.md §4.2): 늘 묻는다(위험 표시 — '항상' 없음). 본 적 없는 id·초대받은 일정·
  // 읽기 전용 캘린더는 여기서 던져 묻지도 않는다
  if (call.name === "schedule.edit" || call.name === "schedule.delete") return appleGate(call.name, call.params);
  // 미리 알림(음수 id) 고치기·지우기도 같다(remGate). 자체 할 일만이면 null — 지금처럼 묻지 않는다
  if (call.name === "todo.edit" || call.name === "todo.delete") return remGate(call.name, call.params);
  // 가계부(docs/neko-ledger.md §3.2): 여러 건 적기·지우기·분류 제안·고정 넣기/끊기/다시/지우기는 늘 묻는다(위험 표시 — '항상' 없음).
  // 한 건 적기·다 겹친 적기·전에 거절한 제안뿐이면 null(묻지 않고 결과로 알린다). 없는 id 는 던져 묻지도 않는다
  if (LEDGER_GATED.has(call.name)) return ledgerGate(call.name, { ...call.params, ...extra });

  if (call.name !== "fs.write" && call.name !== "fs.edit") return null;

  const path = (call.params["path"] as string) ?? "";
  if (!path) throw new Error("path 파라미터가 없어");

  // 백엔드가 정책의 주인이다. 여기서 물어보는 건 확인 창을 띄울지 정하기 위해서다.
  const decision = await fsApi.check(path, true);
  if (decision.kind === "deny") throw new Error(decision.reason);
  if (decision.kind === "allow") return null; // 이미 승인된 쓰기 루트 안

  const kind = call.name === "fs.write" ? "write" : "edit";
  return {
    language: kind,
    preview: previewOf(call, decision.path),
    isDangerous: false,
    dangerReason: "",
    ruleKey: writeRuleKey(decision.path),
    writeDir: parentDir(decision.path),
  };
}

/** 확인 창에 보여줄 파일 변경 요약. 통째로 붙이면 긴 파일에서 창이 터진다. */
function previewOf(call: ToolCall, path: string): string {
  if (call.name === "fs.edit") {
    return [
      path,
      "",
      `- ${clip((call.params["old_string"] as string) ?? "")}`,
      `+ ${clip((call.params["new_string"] as string) ?? "")}`,
    ].join("\n");
  }
  return [path, "", clip((call.params["content"] as string) ?? "")].join("\n");
}

function clip(text: string, max = 600): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max}자 더)` : text;
}

/**
 * 이번 요청과 관련된 기억을 떠올려 한 덩이 문자열로 만든다.
 *
 * 검색어 분해(한국어 조사 처리 포함)와 랭킹은 백엔드가 한다. 실패해도 조용히
 * 빈 문자열을 돌려준다 — 기억이 없다고 대화를 못 할 이유는 없다.
 */
async function recallMemories(userInput: string): Promise<string> {
  try {
    const found = await memoryApi.search(userInput);
    return found.map((m) => `- [${m.kind}] ${m.content}`).join("\n");
  } catch {
    return "";
  }
}

/** 최종 답변으로 쓸 텍스트. 모델이 아무 말도 안 했으면 알려준다. */
/**
 * 답이 같은 조각을 끝없이 되풀이하는 중인가. 맞으면 되풀이가 시작된 자리까지의 길이.
 *
 * 작은 모델은 낮은 온도에서 한 구절에 갇힌다("多少钱多少钱…"). 서버는 max_tokens 까지
 * 멈추지 않아서 2048 토큰을 다 쓰는 동안(4B 에서 약 2분) 사용자가 끼어들 수도 없었다.
 *
 * 두 가지 모양이 있다.
 *  - 짧은 조각: 1~30자가 8번 넘게 이어져 80자를 넘는다("多少钱多少钱…").
 *  - 긴 문단: 생각이 같은 문단(수백 자)을 통째로 되풀이한다. 마지막 60자가 꼬리
 *    3000자 안에 4번 넘게 나오면 맴도는 것으로 본다.
 *
 * ponytail: 코드 속 `0, 0, 0, …` 같은 긴 배열이나 똑같은 줄 네 개도 걸릴 수 있다 —
 * 그런 답이 실제로 잘리면 기준을 올린다.
 */
export function degenerateAt(text: string): number | null {
  const tail = text.slice(-600);
  const m = /(.{1,30}?)\1{7,}$/s.exec(tail);
  if (m && m[0].length >= 80) return text.length - tail.length + m.index + m[1].length;

  if (text.length < 240) return null;
  const probe = text.slice(-60);
  const hits: number[] = [];
  for (let i = text.indexOf(probe, Math.max(0, text.length - 3000)); i !== -1; i = text.indexOf(probe, i + probe.length)) {
    hits.push(i);
  }
  // 첫 번째 바퀴까지만 남긴다.
  return hits.length >= 4 ? hits[0] + probe.length : null;
}

/**
 * 계획이 남아 있으면 마지막 툴 결과 뒤에 계획을 다시 붙인다.
 *
 * 모델은 plan.set 만 부르고 plan.complete 는 잊는다 — 몇 턴 지나면 계획이 컨텍스트
 * 뒤로 밀려서다. 그러면 화면의 체크리스트가 0/N 에 멈춘다. 매 턴 맨 끝에서 다시
 * 읽게 한다. user 메시지가 아니라 툴 결과에 붙인다 — user 로 넣으면 새 지시로 읽는다.
 */
function withPlan(messages: LlmMessage[], plan: Plan): LlmMessage[] {
  const last = messages[messages.length - 1];
  if (plan.remaining === 0 || last?.role !== "tool" || typeof last.content !== "string") return messages;
  // 이번 턴에 계획을 건드렸으면 그 결과가 이미 계획 전체다.
  for (let i = messages.length - 1; messages[i]?.role === "tool"; i--) {
    if (String(messages[i].content).startsWith("[plan.")) return messages;
  }
  return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n[계획]\n${plan.render()}` }];
}

/** 개인정보·사적인 앱 내용이 Claude 로 나가기 전에 묻는다. 거부하면 그 결과만 바꿔 보낸다. */
async function* guardOutbound(call: ToolCall, step: AgentStep): AsyncGenerator<LoopEvent, void> {
  const concern = outboundConcern(call.name, call.params, step.summary);
  if (!concern || isAllowed(concern.ruleKey)) return;
  let resolve!: (decision: PermissionDecision) => void;
  const decision = new Promise<PermissionDecision>((res) => { resolve = res; });
  yield {
    type: "confirm_needed",
    language: "Claude 로 보내기",
    code: concern.preview,
    isDangerous: false,
    dangerReason: "",
    ruleKey: concern.ruleKey,
    resolve,
  };
  const d = await decision;
  if (d === "deny") step.summary = concern.withheld;
  else await remember(concern.ruleKey, d);
}

/**
 * 이번 턴에 툴이 만든 그림을 모델에게 보여 줄 메시지. 없으면 null.
 *
 * 그림은 step 에만 담고 컨텍스트엔 "[이미지 생성됨]" 한 줄만 남겼다 — 모델은 자기가 그린 걸
 * 끝내 못 보고, 좌표만 상상해 도형을 쌓았다. 그려서 보고 고치는(렌더 → 확인 → 수정) 쪽이
 * 결과가 훨씬 낫다. 볼 수 있는 Claude 에게만 싣는다: user 메시지로 들어가는데, 작은 로컬
 * 모델은 user 메시지를 새 지시로 읽어 엉뚱한 일을 벌였다(지어낸 넛지 사건).
 * SVG 는 Claude 가 못 받아 PNG 로 굽는다. 못 구우면 그 그림은 건너뛴다.
 */
async function imagesToReview(executed: ExecutedCall[]): Promise<ContentPart[] | null> {
  const parts: ContentPart[] = [];
  for (const { step } of executed) {
    const png = step.imageDataUrl ? await rasterizeForLlm(step.imageDataUrl) : null;
    if (png) parts.push({ type: "image_url", image_url: { url: png } });
  }
  return parts.length ? [{ type: "text", text: "[방금 툴이 만든 이미지 — 사용자 화면에도 이렇게 보여]" }, ...parts] : null;
}

/**
 * web.scrape 가 받은 페이지 이미지를 모델이 받는 PNG 로 굽는다. 이 이미지는 남의 페이지에서 온
 * 것이라 user 메시지(사용자의 말)가 아니라 그 툴 결과(tool_result) 안에 실린다(agent-context).
 * 볼 수 없는 경로(canSeeImages 가 아니거나 json 모드)면 버린다.
 */
async function preparePageImages(executed: ExecutedCall[], canSee: boolean, sent: () => LlmMessage[]): Promise<void> {
  for (const { step } of executed) {
    if (!step.pageImages?.length) continue;
    const pngs = canSee ? await Promise.all(step.pageImages.map((url) => rasterizeForLlm(url))) : [];
    step.pageImages = pngs.filter((p): p is string => !!p);
    if (!step.pageImages.length) delete step.pageImages;
    if (step.tool !== "neko.self") continue;
    // 네 모습 그림(neko.self portrait): 못 실으면 글로 쓴 모습으로. 이 대화에 이미 실려 있으면 다시 싣지 않는다 — 외형이 바뀌었으면 다른 그림이라 싣는다
    if (!step.pageImages) step.summary = (step.result as { look?: string }).look ?? step.summary;
    else if (step.pageImages.every((url) => hasImage(sent(), url))) {
      delete step.pageImages;
      step.summary += "\n[같은 그림이 앞에 있다]";
    }
  }
}
const hasImage = (messages: LlmMessage[], url: string): boolean =>
  messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url" && p.image_url.url === url));

/** 붙일 접두(지식·기억)가 없으면 질문 그대로 — 날짜·시각은 이제 접두에 없다(time.now) */
const withPrefix = (q: string | ContentPart[], pre: string) => (pre ? prefixContent(q, pre) : q);

function finalAnswerOf(text: string): string {
  const trimmed = text.trim();
  if (trimmed) return trimmed;
  return "처리 중 문제가 생겼어. 다시 시도해줘.";
}

export async function* runAgentLoop(
  userInput: string,
  chatHistory: LlmMessage[],
  userContent?: string | ContentPart[],
  signal?: AbortSignal,
  /**
   * 일하는 사이 사용자가 보낸 말을 꺼내 온다(꺼내면 대기열에서 빠진다). 도구 실행이
   * 끝날 때마다 물어서, 있으면 다음 모델 호출에 싣는다. 답변이 흘러나오는 중에는
   * 끼울 자리가 없다 — 그건 부르는 쪽이 다음 요청으로 보낸다.
   */
  takeInterjections?: () => (string | ContentPart[])[],
  /**
   * 이 요청이 끝나기 전에 반드시 불려야 하는 툴. 부르지 않고 답하려 하면 한 번 더
   * 시킨다. 결과를 툴 인자로 받아야 하는 요청(끝말잇기 판정)에 쓴다 — 문장 속
   * 표시로 받으면 작은 모델이 "내가 졌어" 만 쓰고 표시를 빼먹었다.
   */
  requireTool?: ToolName,
  /**
   * 사용자가 보낸 말이 대기 중인가(꺼내지 않고 보기만 한다). 생각·답이 흘러나오는
   * 중에 대기 말이 생기면 그 생성을 버리고, 새 말을 실어 다시 생성한다. 도구 사이에는
   * takeInterjections 로 끼울 자리가 있지만, 생성 도중에는 끝날 때까지 기다려야 했다.
   */
  hasInterjections?: () => boolean
): AsyncGenerator<LoopEvent> {
  // 모드는 루프 시작 시 한 번 고정한다. 중간에 강등되면 이미 쌓인 컨텍스트의
  // 메시지 형식과 어긋나므로, 강등은 다음 사용자 메시지부터 반영된다.
  const native = shouldUseNativeTools();
  // Claude 는 Claude Code 처럼 돈다: 툴 오류는 그대로 돌려주고, 실패 사다리(힌트·잠금·중단)와
  // 반복 끊기 없이 모델이 끝낼 때까지 간다. 이 장치들은 로컬 모델용이다 — 큰 로컬 모델에도 둔다(사용자 결정 2026-12-23).
  const big = isBigModel();
  const claude = isClaudeActive(); // 캐시에 맞춘 메시지 모양·기기 밖 개인정보 확인은 Claude 만
  const limits = claude ? CLAUDE_LIMITS : LIMITS;
  // 관련 기억은 요청 시작 때 한 번만 떠올린다. 사용자 입력은 요청 안에서 안 바뀌므로
  // 턴마다 다시 검색할 이유가 없다(턴당 IPC 왕복 하나를 아낀다).
  // 기억이 없거나 조회에 실패해도 요청은 계속돼야 한다 — 부가 기능이지 전제가 아니다.
  const memories = await recallMemories(userInput);
  const question = userContent ?? userInput;
  const context = new AgentContext(
    chatHistory,
    // 큰 모델은 시각·기억을 여기서 한 번 붙여 요청 내내 같은 글을 보낸다(agentContextPrefix). Claude 의 자리는 질문 뒤 — 질문 조각이 다음
    // 질문의 대화 기록과 글자가 같아야 캐시가 이어진다(claude-messages 의 CACHE.questionMark, 끄면 예전처럼 질문 앞)
    !big ? question
      : claude && CACHE.on && CACHE.questionMark ? questionWithContext(question, agentContextPrefix(userInput, memories))
      : withPrefix(question, agentContextPrefix(userInput, memories)),
    native,
    getModelContextLength(),
    claude,
    big && !claude
  );
  const failures = new FailureTracker();
  const plan = new Plan();
  // 이번 턴에 사용자가 거부한 규칙 키와 그 스텝. 거부는 모델에 돌려줘 다른 길을
  // 찾게 하되(Claude Code 방식), 같은 걸 또 들고 오면 그때는 끝낸다.
  const deniedThisTurn = new Set<string>();
  // 가계부 분류 제안 창은 한 차례(사용자 말 한 번)에 한 번(docs/neko-ledger.md §5.1) — 여러 제안은 한 호출에 묶는다
  let ledgerCategoryAsked = false;
  // 이번 요청에 그림이 붙었다 — 가계부 적기는 캡쳐로 보고 한 건이라도 묻는다(docs/neko-ledger.md §4).
  // ponytail: 일하는 사이 끼어든 말의 그림은 안 본다 — 캡쳐를 끼어들어 보내는 일이 잦으면 그것도 센다
  const withImage = Array.isArray(userContent) && userContent.some((p) => p.type === "image_url");
  const deniedSteps = new Set<AgentStep>();
  const seenCalls = new Set<string>();
  // news.publish 가 이번 요청에서 검토를 통과하지 못한 횟수(MAX_FAILED_REVIEWS 번이면 더 받지 않는다 — agent/news)
  const newsReviews: NewsReviews = { failed: 0 };
  // 이번 요청에서 news.figure 로 구운 그림(agent/newsFigures). news.publish 가 번호로 가리킨다
  const newsFigures = newFigures();
  let repeats = 0;
  let requiredCalled = false;
  let nudges = 0;
  // 끼어든 말의 글자 부분. 상한에 걸려 마지막 답을 따로 만들 때 질문에 붙인다.
  const interjectedTexts: string[] = [];

  const startedAt = Date.now();
  let stepId = 0;
  let toolCallCount = 0;
  let latestPromptTokens: number | undefined;
  // 답변 아래 표시할 생성 속도. 서버가 주면(llama.cpp) 마지막 호출(최종 답변을 만든 호출) 값,
  // 안 주면(Claude) 호출마다 잰 토큰·생성 시간을 더해 나눈다 — 도구 실행 시간은 안 든다.
  let serverTps: number | undefined;
  const gen = { tokens: 0, ms: 0 };
  const trackUsage: UsageCallback = (pts, tps, measured) => {
    latestPromptTokens = pts;
    if (tps) serverTps = tps;
    if (measured) { gen.tokens += measured.tokens; gen.ms += measured.ms; }
  };
  const tpsNow = () => serverTps ?? measuredTps(gen);

  for (let i = 0; i < limits.iterations; i++) {
    if (Date.now() - startedAt > limits.wallClockMs || toolCallCount >= limits.toolCalls) break;
    yield { type: "step_start", iteration: i + 1 };

    // ── LLM: decide next action ─────────────────────────────────────────────
    // 답변 텍스트는 턴이 확정되기 전에 토큰 단위로 흘러나온다.
    let turn: AgentTurn | undefined;
    let streamedAnswer = "";
    // 생성 도중 끊은 이유. for-await 를 빠져나가면 스트림의 finally 가 연결을 닫아
    // llama.cpp 도 생성을 멈춘다.
    let cut: "interjected" | "repetition" | "thinking-loop" | null = null;
    let streamedThinking = "";
    try {
      for await (const ev of agentTurnStream(claude ? context.toMessages() : withPlan(context.toMessages(), plan), userInput, i, big ? null : memories, trackUsage, signal)) {
        if (ev.type === "thinking") {
          streamedThinking += ev.text;
          yield { type: "thinking_token", token: ev.text };
        } else if (ev.type === "delta") {
          streamedAnswer += ev.text;
          yield { type: "streaming_token", token: ev.text };
        } else {
          turn = ev.turn;
        }
        if (turn) continue;
        if (takeInterjections && hasInterjections?.()) { cut = "interjected"; break; }
        if (ev.type === "delta" && degenerateAt(streamedAnswer) !== null) { cut = "repetition"; break; }
        // 생각이 맴돌면 답은 끝내 안 나온다. max_tokens 까지 기다릴 이유가 없다.
        if (ev.type === "thinking" && degenerateAt(streamedThinking) !== null) { cut = "thinking-loop"; break; }
      }
    } catch (err) {
      if (isAbort(err)) return;
      if (isTimeout(err)) {
        yield { type: "error", message: isClaudeActive() ? "Claude 의 답이 너무 늦어서 멈췄어. 잠시 뒤에 다시 보내줘." : "LLM 서버가 응답하지 않아. llama.cpp 가 켜져 있는지 확인해줘." };
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      yield { type: "error", message: `LLM 연결 실패: ${errMsg}` };
      return;
    }
    if (cut === "interjected") {
      // 하던 생각·답은 버리고 원래 질문과 새 말을 같이 보고 다시 생성한다. 예전엔 끊고
      // 끝내서 처음 질문은 답을 못 받고 새 말만 다음 요청으로 갔다. 버린 조각은 싣지
      // 않는다 — 실으면 모델이 처음 질문엔 이미 답한 줄 안다.
      const interjections = takeInterjections!();
      context.addTurn({ text: "", calls: [], followUps: interjections.map(asInterjection) });
      for (const content of interjections) interjectedTexts.push(contentText(content));
      yield { type: "user_interjected", stepCount: context.steps.length };
      continue;
    }
    if (cut) {
      // 끊은 사실은 답에 섞지 않고 notice 로 따로 보낸다. 예전엔 "(…끊었어)" 를 답 끝에
      // 붙였더니 대화 기록으로 모델에게 돌아가, 모델이 모든 답을 "(검색했어)" 같은 괄호
      // 한 줄로 시작하게 됐다 — 도구를 안 불렀는데도.
      const at = cut === "repetition" ? degenerateAt(streamedAnswer) : null;
      const answer = (at === null ? streamedAnswer : streamedAnswer.slice(0, at)).trim();
      const notice = cut === "repetition" ? "같은 말이 반복돼서 끊었어" : "생각이 같은 자리를 맴돌아서 끊었어. 다시 물어봐줘";
      yield { type: "done", answer, notice, steps: context.steps, promptTokens: latestPromptTokens, tokensPerSecond: tpsNow() };
      return;
    }
    if (!turn) {
      yield { type: "error", message: "LLM 응답을 해석하지 못했어. 다시 시도해줘." };
      return;
    }

    // ── Terminal condition: 툴 호출이 없으면 이번 턴의 텍스트가 최종 답변 ──────
    // ponytail: 재촉은 두 번까지. 그래도 안 부르면 그냥 끝낸다 — 무한히 붙잡는 것보다
    // 판정 없이 게임이 이어지는 쪽이 낫다.
    if (turn.toolCalls.length === 0 && requireTool && !requiredCalled && nudges < 2) {
      nudges++;
      context.addTurn({
        text: turn.text,
        calls: [],
        followUps: [`아직 ${requireTool} 를 안 불렀어. 말로만 하면 반영이 안 돼. 지금 ${requireTool} 를 불러서 결과를 정해.`],
      });
      continue;
    }
    if (turn.toolCalls.length === 0) {
      const answer = finalAnswerOf(turn.text);
      // 스트리밍이 답의 앞부분만 흘렸다면 나머지만 이어붙인다.
      // 복구 파서가 전혀 다른 답을 냈다면 `done` 이벤트가 내용을 덮어써 자기교정한다.
      if (answer.startsWith(streamedAnswer) && answer.length > streamedAnswer.length) {
        yield { type: "streaming_token", token: answer.slice(streamedAnswer.length) };
      }
      const notice = turn.cut && !claude ? "길이 한도에 닿아 여기서 잘렸어" : undefined;
      yield { type: "done", answer, ...(notice ? { notice } : {}), steps: context.steps, promptTokens: latestPromptTokens, tokensPerSecond: tpsNow() };
      return;
    }

    if (turn.toolCalls.some((c) => c.name === requireTool)) requiredCalled = true;

    // ── Execute tool calls ───────────────────────────────────────────────────
    const lockedSteps: ExecutedCall[] = [];
    // 반복 조회는 실패 사다리 밖에 둔다. 성공으로 세면 잠긴 툴이 풀려버린다.
    const repeated: ExecutedCall[] = [];
    // 반복 실패로 잠긴 툴은 실행하지 않는다. 조용히 무시하면 모델은 아무 일도
    // 안 일어난 줄 알고 또 부르므로, 잠갔다는 사실을 결과로 돌려준다.
    // 길이 한도에서 잘린 턴의 마지막 호출은 인자가 덜 왔다(깨진 인자는 {} 로 풀린다) — 실행도 확인 창도 없이 잘렸다고 돌려준다
    const cutCall = turn.cut && !claude ? turn.toolCalls[turn.toolCalls.length - 1] : null;
    const calls = turn.toolCalls.filter((c) => {
      if (c === cutCall) {
        const step = newStep(++stepId, c, turn!.text);
        step.status = "error";
        step.summary = "오류: 응답이 길이 한도에서 잘려 이 호출의 인자가 다 오지 않았어. 실행하지 않았어.";
        lockedSteps.push({ call: c, step });
        return false;
      }
      if (seenCalls.has(callKey(c))) {
        const step = newStep(++stepId, c, turn!.text);
        step.status = "done";
        step.summary = REPEAT_NOTE;
        repeated.push({ call: c, step });
        repeats++;
        return false;
      }
      if (!failures.isLocked(c.name)) return true;
      const step = newStep(++stepId, c, turn!.text);
      step.status = "error";
      step.summary = `${c.name} 은 이번 요청에서 반복 실패해 잠겼어. 다른 방법을 써.`;
      lockedSteps.push({ call: c, step });
      return false;
    });
    const steps = calls.map((c) => newStep(++stepId, c, turn!.text));
    const executed: ExecutedCall[] = [...lockedSteps];
    toolCallCount += calls.length;
    for (const locked of lockedSteps) if (!INTERNAL_TOOLS.has(locked.call.name)) yield { type: "step_error", step: locked.step };
    for (const r of repeated) if (!INTERNAL_TOOLS.has(r.call.name)) yield { type: "step_done", step: r.step };

    // 네코 안에서만 쓰는 도구(제 상태 보기)는 먼저 조용히 — 이벤트를 안 내 채팅 도구 표시·네코 도구 동작이 없다(끝 스텝엔 남아 대화 기록에 실린다)
    const innerIdx = calls.map((_, idx) => idx).filter((idx) => INTERNAL_TOOLS.has(calls[idx].name));
    for (const idx of innerIdx) executed.push({ call: calls[idx], step: await runCall(calls[idx], steps[idx]) });

    // 부작용 없는 조회는 동시에 돌린다. 나머지는 원래 순서대로 하나씩 —
    // 확인 다이얼로그·사용자 질문이 끼어들고, 앞 호출의 부작용에 의존할 수 있다.
    // 잇달아 온 조회끼리만 묶는다: "완료하고 목록 보여줘"의 목록이 완료보다 먼저 읽히면 옛 목록이 나온다
    const outerIdx = calls.map((_, idx) => idx).filter((idx) => !innerIdx.includes(idx));

    for (let at = 0; at < outerIdx.length; at++) {
      const idx = outerIdx[at];
      let end = at;
      while (end < outerIdx.length && isParallelSafe(calls[outerIdx[end]].name)) end++;
      if (end - at > 1) {
        const together = outerIdx.slice(at, end);
        for (const i of together) yield { type: "tool_start", tool: calls[i].name, params: calls[i].params };
        await Promise.all(together.map((i) => runCall(calls[i], steps[i])));
        for (const i of together) {
          executed.push({ call: calls[i], step: steps[i] });
          yield steps[i].status === "error"
            ? { type: "step_error", step: steps[i] }
            : { type: "step_done", step: steps[i] };
        }
        at = end - 1;
        continue;
      }
      const call = calls[idx];
      const step = steps[idx];

      // ── agent.delegate: 조사를 하위 에이전트에게 ───────────────────────────
      // 하위 루프는 조회 툴만 쓴다(subagent.ts). 확인이 필요한 툴이 없으니
      // 여기서 이벤트를 UI 로 올릴 일도 없다.
      if (call.name === "agent.delegate") {
        const task = (call.params["task"] as string) ?? "";
        if (!task.trim()) {
          step.status = "error";
          step.summary = "오류: 조사할 내용(task)이 비어 있어";
        } else {
          yield { type: "tool_start", tool: call.name, params: call.params };
          try {
            step.summary = await runSubagent(task, signal);
            step.result = step.summary;
            step.status = "done";
          } catch (err) {
            if (isAbort(err)) throw err;
            // 던지면 채팅 답이 까닭 없이 멈춘다(사용자에게 아무 말도 안 남는다) — 못 했다고 모델에 돌려준다
            step.status = "error";
            step.errorMessage = err instanceof Error ? err.message : String(err);
            step.summary = `오류: 조사를 못 끝냈어 — ${step.errorMessage}`;
          }
        }
        executed.push({ call, step });
        yield step.status === "error"
          ? { type: "step_error", step }
          : { type: "step_done", step };
        continue;
      }

      // ── plan.*: 에이전트 자신의 작업 계획 ──────────────────────────────────
      // 루프가 상태를 들고 있다. 세션이 병렬로 도는 앱이라 모듈 전역에 두면
      // 두 대화의 계획이 서로를 덮어쓴다.
      if (call.name === "plan.set" || call.name === "plan.complete") {
        yield { type: "tool_start", tool: call.name, params: call.params };
        try {
          if (call.name === "plan.set") {
            plan.set((call.params["steps"] as string[]) ?? []);
          } else {
            plan.complete(Number(call.params["index"]));
          }
          step.result = plan.snapshot();
          // 매번 계획 전체를 되돌려준다 — 모델이 다음 턴에 자기 계획을 다시 읽는다.
          step.summary = plan.render();
          step.status = "done";
          yield { type: "plan_updated", steps: plan.snapshot() };
        } catch (err) {
          step.status = "error";
          step.errorMessage = err instanceof Error ? err.message : String(err);
          step.summary = `오류: ${step.errorMessage}`;
        }
        executed.push({ call, step });
        yield step.status === "error"
          ? { type: "step_error", step }
          : { type: "step_done", step };
        continue;
      }

      // ── user.ask: 선택지로 사용자에게 질문 ────────────────────────────────
      if (call.name === "user.ask") {
        const question = (call.params["question"] as string) ?? "";
        const options = (call.params["options"] as string[]) ?? [];

        let resolveAnswer!: (answer: string) => void;
        const answerPromise = new Promise<string>((res) => { resolveAnswer = res; });
        yield { type: "clarify_needed", question, options, resolve: resolveAnswer };
        const answer = await answerPromise;

        step.result = answer;
        step.summary = `사용자 답변: ${answer}`;
        step.status = "done";
        executed.push({ call, step });
        yield { type: "step_done", step };
        continue;
      }

      // ── 승인 게이트 ──────────────────────────────────────────────────────
      // code.exec 는 임의 코드를 사용자 권한으로 돌리고, fs.write/fs.edit 은 파일을
      // 바꾼다. 신뢰 경계를 모델의 판단에 맡길 수 없다(web.scrape 로 읽은 페이지가
      // 모델을 조종할 수 있다). 기본은 확인이고, 안전하다고 알려진 좁은 경우와
      // 사용자가 이미 승인해둔 규칙만 건너뛴다.
      let gate: Gate | null;
      let extra: Record<string, unknown> | undefined;
      try {
        // news.publish: 검사·검토를 먼저(못 넘으면 던져 오류 스텝 — 묻지도 보내지도 않는다). 읽은 페이지는 앞 턴들 + 이번 턴에
        // 먼저 끝난 것. 넘은 글을 게이트·실행에 넘긴다
        if (call.name === "news.publish") {
          const pages = pagesRead([...context.steps, ...executed.map((e) => e.step)]);
          extra = { __article: await vetNews(call.params, pages, newsReviews, newsFigures) };
          // 검증을 넘은 글이 가리킨 그림만(없으면 칸 자체가 없다 — 그림 없는 글은 지금까지와 똑같이 간다)
          if (newsFigures.vetted) extra["__figures"] = newsFigures.vetted;
        }
        if (call.name === "news.figure") extra = { __figures: newsFigures };
        if (call.name === "ledger.add" && withImage) extra = { __capture: true };
        if (call.name === "ledger.category" && ledgerCategoryAsked) throw new Error("이번 차례에 분류는 이미 물었어. 더 할 제안은 다음 차례에 묶어서 해.");
        gate = await buildGate(call, extra);
      } catch (err) {
        // 하드 차단된 경로 등 — 판정 단계에서 이미 거부됐다.
        step.status = "error";
        step.errorMessage = err instanceof Error ? err.message : String(err);
        step.summary = `오류: ${step.errorMessage}`;
        executed.push({ call, step });
        yield { type: "step_error", step };
        continue;
      }

      // `approved` 의 뜻은 "사용자가 눌렀다" 가 아니라 **"승인 절차를 거쳤다"** 다.
      // 게이트가 확인이 필요 없다고 판단한 경우(부작용 없는 조회)도 거친 것이다.
      // 이 표시가 없는 호출은 게이트를 아예 안 지난 경로라는 뜻이라 백엔드가 막는다.
      let approved = gate === null;
      if (gate) {
        // 위험 패턴에 걸린 코드는 저장된 규칙이 있어도 매번 묻는다. 규칙을 만든
        // 주체가 사용자가 아니라 프롬프트 인젝션일 수 있다.
        // 오토모드도 같은 선을 넘지 않는다. 위험 패턴과 밖으로 내보내는 코드는 여전히 묻는다.
        const autoOk =
          isAutoApprove() &&
          !gate.asksInAuto &&
          !(call.name === "code.exec" && findExternalSendReason(gate.preview));
        if (!gate.isDangerous && (isAllowed(gate.ruleKey) || autoOk)) {
          approved = true;
        } else {
          // 방금 거부한 것을 또 들고 왔다 — "다른 방법" 이 아니다. 다시 묻지 않고 끝낸다.
          if (deniedThisTurn.has(gate.ruleKey)) {
            context.addTurn({ text: turn.text, calls: executed });
            const cancelMsg = "실행을 취소했어.";
            yield { type: "streaming_token", token: cancelMsg };
            yield { type: "done", answer: cancelMsg, steps: context.steps, promptTokens: latestPromptTokens, tokensPerSecond: tpsNow() };
            return;
          }
          let resolveConfirm!: (decision: PermissionDecision) => void;
          const decisionPromise = new Promise<PermissionDecision>((res) => { resolveConfirm = res; });
          // 기사 올리기: 올라갈 그림을 확인 창이 글과 같이 보인다(§12.7). 미리 확인이 정한 이름(주소)은 화면에 안 넘긴다
          const shown = call.name === "news.publish" ? (extra?.["__figures"] as ConfirmFigures | undefined) : undefined;
          if (call.name === "ledger.category") ledgerCategoryAsked = true;
          yield {
            type: "confirm_needed",
            language: gate.language,
            code: gate.preview,
            isDangerous: gate.isDangerous,
            dangerReason: gate.dangerReason,
            ruleKey: gate.ruleKey,
            ...(gate.workDir ? { workDir: gate.workDir } : {}),
            ...(shown ? { figures: { thumbnail: shown.thumbnail, images: shown.images } } : {}),
            resolve: resolveConfirm,
          };
          const decision = await decisionPromise;

          if (decision === "deny") {
            // 예전엔 여기서 턴을 통째로 끝냈다. Claude Code 는 거부를 툴 결과로
            // 돌려준다 — "사용자가 거절했다. 같은 걸 그대로 다시 하지 말고 조정해라".
            // 그래야 모델이 다른 방법을 쓰거나, 왜 필요한지 설명하고 멈출 수 있다.
            deniedThisTurn.add(gate.ruleKey);
            deniedSteps.add(step);
            // 가계부 분류 제안·고정 넣기를 거절했다 — 다시 묻지 않게 남긴다
            if (LEDGER_GATED.has(call.name)) await ledgerDenied(call.name, call.params).catch(() => {});
            step.status = "error";
            step.errorMessage = "사용자가 실행을 거부했습니다";
            step.summary =
              "사용자가 이 실행을 거부했어. 같은 명령을 다시 시도하지 마. 다른 방법이 있으면 그걸 쓰고, 없으면 무엇이 왜 필요했는지 한 문장으로 말하고 멈춰.";
            executed.push({ call, step });
            yield { type: "step_error", step };
            continue;
          }

          approved = true;
          await remember(gate.ruleKey, decision);
          // "항상" 을 고른 쓰기는 백엔드의 승인 루트에도 넣는다. 그래야 다음부터
          // approved 플래그 없이도 통과한다.
          if (decision === "allow_always" && gate.writeDir) {
            await addWriteRoot(gate.writeDir);
          }
        }
      }

      yield { type: "tool_start", tool: call.name, params: call.params };
      await runCall(call, step, approved, extra);
      executed.push({ call, step });
      yield step.status === "error"
        ? { type: "step_error", step }
        : { type: "step_done", step };
    }

    // ── 실패 사다리 ──────────────────────────────────────────────────────────
    // 같은 실패가 쌓이면 힌트 → 툴 잠금 → 중단 순으로 조인다. 힌트는 스텝 요약에
    // 붙어 컨텍스트로 들어가므로, 모델이 다음 턴에 "이미 뭘 시도했는지" 를 본다.
    let shouldStop = false;
    for (const { call, step } of executed) {
      if (step.status !== "error") {
        failures.recordSuccess(step.tool);
        if (DEDUPE_TOOLS.has(call.name)) {
          seenCalls.add(callKey(call));
          // 0건인 검색은 찾아본 게 아니다 — 사다리가 "찾아봤는데도 실패" 로 넘어가 버린다.
          const empty = call.name === "web.search" && searchFoundNothing(step.result);
          // 스킬을 읽은 건 찾아본 게 아니다 — 스킬대로 했는데 실패하면 그때 검색해야 한다.
          if (!empty && call.name !== "skill.read") failures.recordSearch();
        }
        continue;
      }
      // 거부는 실패가 아니다. 사다리에 올리면 "검색해서 해결책을 찾아라" 같은
      // 엉뚱한 힌트가 붙는다.
      if (claude || deniedSteps.has(step)) continue;
      const advice = failures.record(step);
      if (advice.hint) step.summary += advice.hint;
      if (advice.stop) shouldStop = true;
    }

    // Claude 로 넘기기 전 마지막 확인. 비밀은 전송 계층이 알아서 가리고, 여기선 사용자가
    // 정할 것(개인정보, 메일·메시지 내용)만 묻는다.
    // 오류 결과도 거친다 — stderr 에 읽은 내용이 섞여 나온다. 루프가 직접 쓴 문장(거부·잠금)만 뺀다.
    if (claude) {
      for (const { call, step } of executed) {
        if (!deniedSteps.has(step) && !lockedSteps.some((l) => l.step === step)) yield* guardOutbound(call, step);
      }
    }

    // native 모드는 tool_call 마다 결과 메시지가 짝으로 있어야 하므로 반복분도 싣는다.
    const see = native && canSeeImages();
    const review = see ? await imagesToReview(executed) : null;
    await preparePageImages(executed, see, () => context.toMessages());
    context.addTurn({
      text: turn.text,
      calls: [...executed, ...repeated],
      raw: turn.raw,
      followUps: review ? [review] : undefined,
      // Claude 는 남은 계획을 이 턴에 한 번 붙여 두고 다시 안 건드린다(withPlan 은 매 턴 붙였다 뗀다).
      note: claude && !executed.some(({ call }) => call.name.startsWith("plan.")) ? planNote(plan) : undefined,
    });

    if (shouldStop) {
      const msg = `같은 오류가 반복돼서 멈췄어. 지금까지 시도한 것:\n\n${failures.summary()}`;
      yield { type: "streaming_token", token: msg };
      yield { type: "done", answer: msg, steps: context.steps, promptTokens: latestPromptTokens, tokensPerSecond: tpsNow() };
      return;
    }
    // Claude 에겐 "이미 읽었어" 만 알리고 맡긴다.
    if (!claude && repeats >= MAX_REPEATS) break;

    // ── 끼어든 말 ────────────────────────────────────────────────────────────
    // 도구 결과 바로 뒤가 유일하게 안전한 자리다. native 모드는 tool_call 과 결과가
    // 붙어 있어야 해서 그 사이에는 못 넣는다.
    const interjections = takeInterjections?.() ?? [];
    if (interjections.length > 0) {
      for (const content of interjections) {
        context.addFollowUp(asInterjection(content));
        interjectedTexts.push(contentText(content));
      }
      yield { type: "user_interjected", stepCount: context.steps.length };
    }
  }

  // ── 상한 도달 또는 반복 조회: 모은 결과로 최종 답변을 만든다 ────────────────
  const toolContext = context.buildToolContext();
  const finalMessages: LlmMessage[] = [
    ...chatHistory.slice(-6),
    { role: "user", content: [userInput, ...interjectedTexts].join("\n\n") },
  ];

  let finalAnswer = "";
  try {
    for await (const chunk of chatStream(finalMessages, toolContext, trackUsage, signal)) {
      if (chunk.content) {
        finalAnswer += chunk.content;
        yield { type: "streaming_token", token: chunk.content };
      }
      if (chunk.done) break;
    }
  } catch (err) {
    if (isAbort(err)) return;
    console.warn("[agent] 마지막 답을 못 만들었다:", err);
  }
  // 생각만 하다 끝났거나 못 만들었다: 빈 말풍선을 두지 않는다
  if (!finalAnswer.trim()) {
    finalAnswer = "여러 번 찾아봤는데 답을 정리하지 못했어. 조금 더 좁혀서 다시 물어봐 줘.";
    yield { type: "streaming_token", token: finalAnswer };
  }

  yield { type: "done", answer: finalAnswer, steps: context.steps, promptTokens: latestPromptTokens, tokensPerSecond: tpsNow() };
}

/** 잰 생성량(여러 호출이면 합)을 tok/s 로. 토큰이나 시간이 없으면 없음 */
export const measuredTps = (m: GenMeasure): number | undefined =>
  m.tokens > 0 && m.ms > 0 ? m.tokens / (m.ms / 1000) : undefined;

/** 도구 없이 한 번에 답하는 스트림을 그대로 흘리고, 끝나면 done 을 낸다. */
async function* streamAnswer(
  start: (onUsage: UsageCallback) => AsyncGenerator<LlmStreamChunk>
): AsyncGenerator<LoopEvent> {
  let promptTokens: number | undefined;
  let tokensPerSecond: number | undefined;
  let answer = "";
  try {
    for await (const chunk of start((pts, tps, measured) => { promptTokens = pts; tokensPerSecond = tps ?? (measured && measuredTps(measured)); })) {
      if (chunk.content) {
        answer += chunk.content;
        yield { type: "streaming_token", token: chunk.content };
      }
      if (chunk.done) break;
    }
  } catch (err) {
    if (isAbort(err)) return;
    const msg = err instanceof Error ? err.message : "LLM 연결 실패";
    yield { type: "error", message: msg };
    return;
  }

  yield { type: "done", answer, steps: [], promptTokens, tokensPerSecond };
}

/** 할 일이 뻔한 짧은 글 일(번역·요약·설명). 도구 없이 그 일만 시킨다(textTaskStream). */
export function runTextTask(system: string, text: string, signal?: AbortSignal): AsyncGenerator<LoopEvent> {
  return streamAnswer((onUsage) => textTaskStream(system, text, onUsage, signal));
}
