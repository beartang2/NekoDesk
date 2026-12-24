import { toWireToolCalls } from "../llm/tool-calls";
import { estimateMessagesTokens, estimateTokens } from "./token-estimate";
import { CACHE } from "../llm/claude-messages";
import type { AgentStep, ContentPart, LlmMessage, ToolCall } from "../types";
import { DOC_DATA_NOTE } from "../../lib/docs";

/**
 * 컨텍스트 중 대화·툴 결과에 쓸 비율.
 *
 * 나머지는 시스템 프롬프트(툴 스키마 포함, native 기준 4천 토큰 근처)와 모델이
 * 생성할 여유분이다. 추정치 자체가 실제 토큰의 0.6~2.0배로 흔들리므로
 * (token-estimate 참고) 여유를 넉넉히 둔다 — 여기서 아끼면 오버플로가 난다.
 */
const BUDGET_RATIO = 0.35;

/**
 * Claude 는 더 쓴다. 넘쳐도 모델의 실제 창(1M)이 훨씬 커서 오류가 나지 않고, 정한 창은
 * 요금을 위한 선이다. 시스템 프롬프트·툴은 캐시로 0.1배에 읽힌다.
 */
const CLAUDE_BUDGET_RATIO = 0.5;

/** 대화·툴 결과에 쓸 토큰 예산. 자동 요약도 이 선을 보고 정한다(useAgentLoop). */
export function historyBudget(contextLength: number, claude: boolean): number {
  return Math.max(512, Math.floor(contextLength * (claude ? CLAUDE_BUDGET_RATIO : BUDGET_RATIO)));
}

/** 이만큼의 최근 턴은 요약하지 않고 전문을 싣는다. */
const VERBATIM_TURNS = 3;


/**
 * 오래돼도 줄이지 않는 툴 결과. 스킬 문서는 이번 요청 내내 참고하는 문법·규칙이라
 * 첫 줄·끝 줄만 남기면 쓸모가 없다 — 실제로 세 턴 뒤 잘린 문서를 본 모델이 "본문이
 * 잘렸다" 며 skill.read 를 다섯 번 다시 불렀다.
 */
const KEEP_WHOLE = new Set(["skill.read"]);

function resultText(call: ToolCall, step: AgentStep, verbatim: boolean): string {
  return `[${call.name} 결과]\n${verbatim || KEEP_WHOLE.has(call.name) ? step.summary : shortResult(step)}`;
}

/**
 * 줄여 싣는 지난 결과의 표시. 첫·끝 줄만 남기고 표시가 없으니 모델이 안 보이는 가운데를 "결과에 없었다" 로 읽고 제 답을
 * 거두거나 해명했다(0.1.36 — 저장 때 잘린 표시 pastClip 과 같은 취지). 글이 고정이라 요청마다 같다(프롬프트 캐시)
 */
const DIGEST_MARK = "[결과를 줄인 글 — 여기 없는 세부도 그때 결과에는 있었다]";
const CUT_MARK = "[결과 일부만 보인다 — 안 보이는 부분도 그때 결과에는 있었다]";
/** 첫·끝 줄만 남긴 목록: 몇 줄 가운데 둘만 보이는지 숫자로(잘린 목록에서 "없다" 를 단정하지 않게 — 2026-12-08) */
const cutLines = (n: number) => `[결과 ${n}줄 가운데 첫·끝 줄만 보인다 — 가운데 ${n - 2}줄에 무엇이 있었는지는 이 기록으로 알 수 없다]`;

/** 오래된·예산에 안 들어가는 결과: 답이 끝난 뒤 한 번 만들어 둔 요약(step.digest, result-digest)이 있으면 그것, 없으면 첫·끝 줄 */
export function shortResult(step: AgentStep): string {
  if (step.digest) return `${DIGEST_MARK}\n${step.digest}`;
  const short = condense(step.summary);
  if (short === step.summary) return short;
  const n = step.summary.split("\n").filter((l) => l.trim()).length;
  return `${short}\n${n > 2 ? cutLines(n) : CUT_MARK}`;
}

/** LLM 전용 힌트 문단을 제거하고 '오류 요약:' 줄만 남긴다. 대화 기록에 지난 도구 결과를 실을 때 쓴다(useAgentLoop pastCalls). 힌트는 agent-loop 가 붙인다 — 지난 일의 "검색해 재시도" 는 지금 할 일이 아니다. */
export function stripLlmHints(summary: string): string {
  const markers = ["\n\n[자동 힌트]", "\n\n[AppleScript 오류 힌트]"];
  for (const marker of markers) {
    const idx = summary.indexOf(marker);
    if (idx !== -1) {
      const before = summary.slice(0, idx);
      const after = summary.slice(idx);
      const errLine = after.match(/\n오류 요약: .+/);
      return errLine ? before + errLine[0] : before;
    }
  }
  return summary;
}

/**
 * 네코 안에서만 쓰는 도구(제 상태 보기). 루프는 실행만 하고 이벤트를 안 낸다 — 채팅 도구 표시·네코 도구 동작이 없다.
 * 끝 스텝(저장·대화 기록)엔 남긴다 — 빼니 다음 요청에선 그 결과로 쓴 답이 도구 없이 지어낸 말로 보여 매번 해명·정정했다
 * (0.1.36). 화면 도구 목록(AgentStepAccordion)에서만 거른다
 */
export const INTERNAL_TOOLS: ReadonlySet<string> = new Set(["neko.self", "neko.act", "neko.look"]);

/** 요약해도 예산을 넘으면 오래된 것부터 이 표시로 접는다. */
const ELIDED = "[이전 단계 생략됨]";

function elidedNotice(count: number): LlmMessage {
  return { role: "user", content: `${ELIDED} (${count}개 턴, 컨텍스트 한도)` };
}

/** 실행이 끝난 툴 호출 하나 — 모델이 요청한 호출과 그 결과 스텝의 짝. */
export interface ExecutedCall {
  call: ToolCall;
  step: AgentStep;
}

/** 한 턴: 모델이 낸 텍스트 + 그 턴에서 실행된 툴 호출들. */
export interface ContextTurn {
  text: string;
  calls: ExecutedCall[];
  /** 이 턴의 도구가 도는 사이 사용자가 덧붙인 말. 도구 결과 뒤에 user 메시지로 실린다. */
  followUps?: (string | ContentPart[])[];
  /** 루프가 이 턴의 마지막 툴 결과 끝에 붙이는 알림(남은 계획). 한 번 붙으면 안 바뀐다. */
  note?: string;
  /** Claude 응답의 블록 원본(생각 블록 포함). 있으면 assistant 메시지로 그대로 돌려보낸다. */
  raw?: unknown[];
}

/** 내용 맨 앞에 글을 붙인다. 이미지가 섞인 내용이면 맨 앞에 글 조각을 하나 더한다. */
export function prefixContent(content: string | ContentPart[], prefix: string): string | ContentPart[] {
  return typeof content === "string" ? prefix + content : [{ type: "text", text: prefix }, ...content];
}

/**
 * Claude 채팅의 이번 질문(docs/claude-cache.md §5.1·§5.2): 질문 조각들 뒤에 요청마다 바뀌는 재료(시각·기억·지식)를 따로 한 조각으로
 * 붙이고, 질문의 마지막 조각에 캐시 지점을 표시한다. 질문 조각은 다음 질문에서 대화 기록으로 다시 실릴 때와 글자가 같아야 한다 —
 * 재료를 질문 앞에 한 글로 붙이면(prefixContent) 다음 질문에서 재료가 빠지며 그 글자가 바뀌어, 지난 대화 전체를 캐시에서 못 읽는다.
 * 재료의 글은 그대로다(앞뒤 빈 줄만 맞춘다). 자리만 질문 뒤로 옮긴다.
 */
export function questionWithContext(question: string | ContentPart[], context: string): ContentPart[] {
  const parts: ContentPart[] = typeof question === "string" ? [{ type: "text", text: question }] : [...question];
  if (parts.length) parts[parts.length - 1] = { ...parts[parts.length - 1], cachePoint: true };
  const after = context.trim();
  return after ? [...parts, { type: "text", text: `\n\n${after}` }] : parts;
}

/**
 * 루프가 모델에게 다시 보여줄 대화 상태.
 *
 * 예전에는 대화를 최근 6개로 자르고 툴 결과를 3000자에서 잘랐다. 두 숫자 모두
 * 모델의 실제 컨텍스트 크기와 무관해서, 작은 모델에선 넘치고 큰 모델에선 멀쩡한
 * 정보를 버렸다. 지금은 `n_ctx` 에서 예산을 뽑아 그 안에서 최신 것부터 채운다.
 */
export class AgentContext {
  private readonly userContent: string | ContentPart[];
  private readonly chatHistory: LlmMessage[];
  private readonly turns: ContextTurn[] = [];
  private readonly native: boolean;
  private readonly budget: number;
  private readonly appendOnly: boolean;
  /** appendOnly 일 때 처음 정한 대화 이력. 요청 내내 같은 것을 싣는다. */
  private fixedHistory?: LlmMessage[];
  private readonly wholeResults: boolean;
  /** wholeResults 일 때 줄여 싣기로 한 턴. 늘기만 한다 — 한 번 줄인 결과는 요청이 끝날 때까지 같은 글이다. */
  private readonly shortened = new Set<number>();
  /** wholeResults 일 때 첫 호출에 실은 대화 이력의 크기. */
  private firstHistoryCost?: number;

  constructor(
    chatHistory: LlmMessage[],
    userContent: string | ContentPart[],
    native: boolean,
    contextLength: number,
    /**
     * Claude 모드. 이전에 보낸 메시지를 한 글자도 바꾸지 않고 뒤에 덧붙이기만 한다 —
     * 줄이지도 접지도 않고, 대화 이력은 처음 정한 만큼만 싣는다. Claude 의 생각 블록과
     * 프롬프트 캐시는 앞쪽이 바뀌면 깨진다. 예산은 그 이력을 고를 때만 쓴다.
     * 끄면(로컬 모델) 오래된 툴 결과를 줄이고(wholeResults 면 넘칠 때만), 넘치면 오래된 턴부터 접는다.
     */
    appendOnly = false,
    /**
     * 큰 로컬 모델. 이번 요청의 툴 결과를 예산 안에서는 전문으로 싣는다 — 세 턴 만에 줄이면 창이 남아도는데도
     * 처음 본 결과를 "잘려서 안 보인다" 고 하고, 앞쪽이 바뀌어 서버가 호출마다 턴 전체를 다시 읽는다(실측 2026-12-23).
     */
    wholeResults = false
  ) {
    this.userContent = userContent;
    this.chatHistory = chatHistory;
    this.native = native;
    this.budget = historyBudget(contextLength, appendOnly);
    this.appendOnly = appendOnly;
    this.wholeResults = wholeResults;
  }

  addTurn(turn: ContextTurn): void {
    this.turns.push(turn);
  }

  /** 작업 중에 사용자가 덧붙인 말을 방금 끝난 턴 뒤에 싣는다. */
  addFollowUp(content: string | ContentPart[]): void {
    const last = this.turns[this.turns.length - 1];
    if (!last) return;
    (last.followUps ??= []).push(content);
  }

  /** 최종 이벤트(저장·대화 기록)용 평평한 스텝 목록. 실행 순서를 보존한다. 안에서만 쓰는 도구(INTERNAL_TOOLS)도 담는다 — 화면이 거른다 */
  get steps(): AgentStep[] {
    return this.turns.flatMap((t) => t.calls.map((c) => c.step));
  }

  /**
   * 다음 LLM 호출에 보낼 메시지.
   *
   * 채우는 순서가 곧 우선순위다: 이번 요청(사용자 메시지)과 최근 툴 결과가 먼저고,
   * 오래된 대화 이력이 가장 먼저 밀린다. 진행 중인 작업의 근거를 잃는 것보다
   * 지난 잡담을 잃는 편이 낫다.
   */
  toMessages(): LlmMessage[] {
    const current: LlmMessage = { role: "user", content: this.userContent };
    const followUpsOf = (turn: ContextTurn): LlmMessage[] =>
      (turn.followUps ?? []).map((content): LlmMessage => ({ role: "user", content }));

    if (this.appendOnly) {
      this.fixedHistory ??= this.anchoredHistory(current);
      const turns = this.turns.flatMap((turn): LlmMessage[] =>
        turn.calls.length > 0
          ? [...this.turnMessages(turn, true), ...followUpsOf(turn)]
          : [...(turn.followUps?.length && turn.text ? [{ role: "assistant" as const, content: turn.text }] : []), ...followUpsOf(turn)]
      );
      return [...this.fixedHistory, current, ...turns];
    }

    // 생략 안내를 붙일 수도 있으니 그 자리를 미리 뺀다. 나중에 더하면 예산을 넘는다.
    // 실제 문구로 재서 어림수를 쓰다 1토큰씩 새는 것을 막는다(턴 수는 자릿수만큼만 는다).
    const noticeReserve = estimateMessagesTokens([elidedNotice(this.turns.length)]);
    let remaining = this.budget - estimateMessagesTokens([current]) - noticeReserve;
    // 덧붙인 말은 이번 요청의 일부다. 턴이 예산에 밀려 접혀도 이것만은 남긴다.
    remaining -= estimateMessagesTokens(this.turns.flatMap(followUpsOf));

    const recent = (i: number) => this.turns.length - 1 - i < VERBATIM_TURNS;
    const blockOf = (i: number) =>
      this.turnMessages(this.turns[i], this.wholeResults ? !this.shortened.has(i) : recent(i));

    if (this.wholeResults) {
      // 첫 호출에 실은 대화 이력까지 함께 안 들어갈 때만 줄인다 — 턴만 재면 결과가 쌓일 때마다 이력이 앞에서 밀려
      // 요청 전체를 다시 읽는다. 최근 턴 말고는 한꺼번에 줄인다: 하나씩 줄이면 그 뒤로 호출마다 앞쪽이 바뀐다.
      this.firstHistoryCost ??= estimateMessagesTokens(this.fitHistory(remaining));
      const cost = this.turns.reduce((sum, t, i) => sum + (t.calls.length ? estimateMessagesTokens(blockOf(i)) : 0), 0);
      if (cost > remaining - this.firstHistoryCost) this.turns.forEach((_, i) => { if (!recent(i)) this.shortened.add(i); });
    }

    // 0) 스킬 문서를 읽은 턴은 먼저 자리를 잡는다. 오래된 것부터 접으면 처음에 읽은 스킬이
    // 가장 먼저 사라지고, 모델은 "생략됨" 만 보고 같은 스킬을 또 읽는다(실제로 13번).
    const pinned = new Map<number, LlmMessage[]>();
    for (let i = this.turns.length - 1; i >= 0; i--) {
      if (!this.turns[i].calls.some((c) => KEEP_WHOLE.has(c.call.name))) continue;
      const block = blockOf(i);
      const cost = estimateMessagesTokens(block);
      if (cost > remaining) continue;
      remaining -= cost;
      pinned.set(i, block);
    }

    // 1) 턴 메시지 — 최근 것부터, 오래된 것은 요약본으로.
    const turnBlocks: LlmMessage[][] = [];
    let elidedTurns = 0;
    for (let i = this.turns.length - 1; i >= 0; i--) {
      const turn = this.turns[i];
      if (turn.calls.length === 0) {
        // 툴 없이 끝내려던 턴. 루프가 "아직 할 게 남았어" 를 붙였을 때만 남는다 —
        // 모델이 한 말과 그 재촉을 같이 보여줘야 같은 답을 되풀이하지 않는다.
        if (turn.followUps?.length) {
          const said: LlmMessage[] = turn.text ? [{ role: "assistant", content: turn.text }] : [];
          turnBlocks.unshift([...said, ...followUpsOf(turn)]);
        }
        continue;
      }
      const kept = pinned.get(i);
      if (kept) {
        turnBlocks.unshift([...kept, ...followUpsOf(turn)]);
        continue;
      }
      const block = blockOf(i);
      const cost = estimateMessagesTokens(block);
      if (cost > remaining) {
        elidedTurns++;
        turnBlocks.unshift(followUpsOf(turn));
        continue;
      }
      remaining -= cost;
      turnBlocks.unshift([...block, ...followUpsOf(turn)]);
    }

    // 2) 남은 예산으로 대화 이력을 최근부터 채운다.
    const history = this.fitHistory(remaining);

    const notice: LlmMessage[] = elidedTurns > 0 ? [elidedNotice(elidedTurns)] : [];

    return [...history, current, ...notice, ...turnBlocks.flat()];
  }

  /** 대화 이력을 최근 것부터 예산 안에서 고른다. 도구를 쓴 지난 답은 호출·결과·답 글을 한 덩이로 넣거나 뺀다 — 짝이 갈리면 템플릿·API 가 거부한다. */
  /**
   * Claude(appendOnly)의 대화 기록 창. 창의 시작을 대화가 자라도 움직이지 않는 자리에 둔다(docs/claude-cache.md §5.1).
   * 최신부터 예산만큼 채우면(fitHistory) 예산을 넘긴 뒤로는 질문마다 시작이 밀려 첫 메시지부터 글자가 달라지고, 지난 대화를
   * 캐시에서 하나도 못 읽는다. 여기서는 시작 후보를 "처음부터 센 누적 토큰이 예산의 절반을 한 번씩 더 넘는 사용자 말"로 둔다 —
   * 뒤에 말이 덧붙어도 후보 자리는 안 바뀐다. 남은 것이 예산에 들어가는 첫 후보에서 시작하고, 다시 넘칠 때에만 다음 후보로
   * 한 번에 옮긴다(그 질문에서만 한 번 다시 쓴다). 넘치는지는 대화 기록만으로 본다(이번 질문 크기에 따라 시작이 오가지 않게).
   * 자동 요약이 켜져 있으면 예산의 80%에서 요약이 먼저 돌아 여기까지 잘 안 온다. 예산 안이면 전부 싣고, 맞는 후보가 없으면
   * (말 하나가 예산보다 크다) 예전처럼 최신부터 채운다.
   */
  private anchoredHistory(current: LlmMessage): LlmMessage[] {
    // 스위치가 꺼져 있으면 예전 그대로(최신부터 예산만큼 — 0.1.49 와 같은 요청)
    if (!CACHE.on) return this.fitHistory(this.budget - estimateMessagesTokens([current]));
    const n = this.chatHistory.length;
    const blocks: LlmMessage[][] = new Array(n);
    let answerAfter = false;
    for (let i = n - 1; i >= 0; i--) {
      blocks[i] = this.pastMessages(this.chatHistory[i], answerAfter, true);
      answerAfter ||= this.chatHistory[i].role === "assistant";
    }
    const costs = blocks.map((b) => estimateMessagesTokens(b));
    const total = costs.reduce((a, b) => a + b, 0);
    if (total + estimateMessagesTokens([current]) <= this.budget) return blocks.flat();
    const stride = Math.max(1, Math.floor(this.budget / 2));
    let before = 0;
    let next = stride;
    for (let i = 0; i < n; i++) {
      if (before >= next && this.chatHistory[i].role === "user") {
        if (total - before <= this.budget) return blocks.slice(i).flat();
        next = (Math.floor(before / stride) + 1) * stride;
      }
      before += costs[i];
    }
    return this.fitHistory(this.budget - estimateMessagesTokens([current]));
  }

  private fitHistory(budget: number): LlmMessage[] {
    const history: LlmMessage[] = [];
    let remaining = budget;
    let answerAfter = false;
    for (let i = this.chatHistory.length - 1; i >= 0; i--) {
      // 지난 도구 결과는 저장된 만큼 싣고, 안 들어가면 첫·끝 줄로 줄여 다시 본다(이번 요청의 오래된 턴과 같은 줄임)
      let block = this.pastMessages(this.chatHistory[i], answerAfter, true);
      let cost = estimateMessagesTokens(block);
      if (cost > remaining && this.chatHistory[i].ran) {
        block = this.pastMessages(this.chatHistory[i], answerAfter, false);
        cost = estimateMessagesTokens(block);
      }
      if (cost > remaining) break;
      remaining -= cost;
      history.unshift(...block);
      answerAfter ||= this.chatHistory[i].role === "assistant";
    }
    return history;
  }

  /**
   * 대화 기록 한 칸. 도구를 쓴 지난 답(ran)은 이번 요청의 도구 턴과 같은 모양(호출 + 결과) 뒤에 답 글 —
   * 답 글 끝의 메모만으론 모델이 제 말로 읽어 실행 기록이 없다며 다시 했다. 글 없이 닫힌 칸(끼어들기·멈춤)
   * 뒤에 답이 없으면 도구 결과가 이번 질문에 바로 붙어 하다 만 도구 턴이 되니(생각 블록 없는 tool_use 로
   * Claude 가 거부) 그땐 메모 글 그대로 싣는다.
   */
  private pastMessages(m: LlmMessage, answerAfter: boolean, whole: boolean): LlmMessage[] {
    const { ran, ...msg } = m;
    if (!ran || (!ran.text && !answerAfter)) return [msg];
    const calls = whole ? ran.calls : ran.calls.map((c) => ({ ...c, step: { ...c.step, summary: shortResult(c.step) } }));
    return [
      ...this.turnMessages({ text: "", calls }, true),
      ...(ran.text ? [{ role: "assistant" as const, content: ran.text }] : []),
    ];
  }

  private turnMessages(turn: ContextTurn, verbatim: boolean): LlmMessage[] {
    return this.native
      ? nativeTurnMessages(turn, verbatim)
      : jsonTurnMessages(turn, verbatim);
  }

  /**
   * 최대 반복에 도달했을 때 마지막 답변 생성에 넘길 요약.
   * 여기서도 예산 안에서 최신 결과를 우선한다.
   */
  buildToolContext(): string {
    const parts: string[] = [];
    let remaining = this.budget;
    for (const step of this.steps.filter((s) => s.status === "done").reverse()) {
      const text = `[${step.tool}]\n${step.summary}`;
      const cost = estimateTokens(text);
      if (cost > remaining) break;
      remaining -= cost;
      parts.unshift(text);
    }
    return parts.join("\n\n");
  }
}

/**
 * 오래된 턴의 툴 결과를 줄인다.
 *
 * 첫 줄과 마지막 줄만 남긴다 — 무엇을 했는지(첫 줄)와 어떻게 끝났는지(마지막 줄,
 * 보통 exit_code 나 오류)가 이후 판단에 실제로 쓰이는 부분이다.
 */
function condense(summary: string, max = 200): string {
  if (summary.length <= max) return summary;
  const lines = summary.split("\n").filter((l) => l.trim());
  if (lines.length <= 2) return `${summary.slice(0, max)}…`;
  return `${lines[0]}\n…\n${lines[lines.length - 1]}`.slice(0, max + 20);
}

/**
 * native 모드: assistant 메시지 하나에 tool_calls 배열, 그 뒤에 호출당 tool 메시지
 * 하나. 순서와 tool_call_id 가 어긋나면 채팅 템플릿이 짝을 못 맞춘다.
 */
function nativeTurnMessages(turn: ContextTurn, verbatim: boolean): LlmMessage[] {
  return withNote(turn, [
    {
      role: "assistant",
      content: turn.text,
      tool_calls: toWireToolCalls(turn.calls.map((c) => c.call)),
      ...(turn.raw ? { anthropic_content: turn.raw } : {}),
    },
    ...turn.calls.map(
      ({ call, step }): LlmMessage => ({
        role: "tool",
        tool_call_id: call.id,
        // 페이지 이미지는 그 툴 결과 안에 — 사용자의 말(user 메시지)로 올리지 않는다.
        content: step.pageImages?.length
          ? [
              { type: "text", text: resultText(call, step, verbatim) },
              ...step.pageImages.map((url): ContentPart => ({ type: "image_url", image_url: { url } })),
            ]
          // 큰 PDF 의 쪽 묶음(doc.read, Claude): 원본 쪽은 전송 계층이 문서 블록으로 바꾼다(withPdfBlocks — 못 실으면 뽑은 글 그대로)
          : step.pdfPages
            ? [
                { type: "text", text: resultText(call, step, verbatim) },
                { type: "text", text: `${DOC_DATA_NOTE}\n${step.pdfPages.text}`, doc: { hash: step.pdfPages.hash, kind: "pdf", parts: step.pdfPages.parts, pages: [step.pdfPages.from, step.pdfPages.to] } },
              ]
            : resultText(call, step, verbatim),
      })
    ),
  ]);
}

/** 턴의 알림을 마지막 툴 결과 끝에 붙인다. */
function withNote(turn: ContextTurn, messages: LlmMessage[]): LlmMessage[] {
  const last = messages[messages.length - 1];
  if (!turn.note || last?.role !== "tool") return messages;
  const content: LlmMessage["content"] = typeof last.content === "string"
    ? `${last.content}\n\n${turn.note}`
    : [...last.content, { type: "text", text: turn.note }];
  return [...messages.slice(0, -1), { ...last, content }];
}

/** json 폴백 모드: 예전 형식 그대로 — assistant 가 JSON 한 덩이, tool 이 결과. */
function jsonTurnMessages(turn: ContextTurn, verbatim: boolean): LlmMessage[] {
  return withNote(turn, turn.calls.flatMap(({ call, step }): LlmMessage[] => [
    {
      role: "assistant",
      content: JSON.stringify({ thought: turn.text, tool: call.name, params: call.params }),
    },
    {
      role: "tool",
      content: resultText(call, step, verbatim),
    },
  ]));
}
