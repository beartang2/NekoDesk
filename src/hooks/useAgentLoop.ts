import { useState, useCallback, useEffect, useRef } from "react";
import { conversationApi } from "../api/tauri";
import { appEvents } from "../lib/events";
import { notifyIfAway, toNotificationBody } from "../lib/notify";
import { useMessageStore } from "../stores/messageStore";
import { isArchived, useSessionOrg } from "../stores/sessionOrg";
import { relistSessions, useSessionStore } from "../stores/sessionStore";
import { runAgentLoop, runTextTask } from "../agent/agent-loop";
import { captureStored } from "../agent/tools/ledger-tools";
import type {
  AgentStep,
  CatEmotion,
  ConfirmFigures,
  ContentPart,
  LlmMessage,
  LoopEvent,
  MadeFile,
  PermissionDecision,
  ToolName,
} from "../agent/types";
import type { PlanStep } from "../agent/loop/plan";
import type { WordchainOffer } from "../lib/wordchainOffer";
import { clock } from "../lib/time";
import { estimateMessagesTokens, estimateTokens } from "../agent/loop/token-estimate";
import { historyBudget, stripLlmHints } from "../agent/loop/agent-context";
import { getModelContextLength, summarizeConversation } from "../agent/llm-client";
import { digestAndKeep, digestFor, loadDigests, resultKey } from "../agent/loop/result-digest";
import { canSeeImages, isClaudeActive, nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import { josa } from "../lib/hangul";
import { activeModelName } from "../stores/modelProfiles";
import { CANCEL_MESSAGE } from "../neko/director/session";
import { useNekoSessions } from "../neko/director/stores";
import type { NekoSignal } from "../neko/director/types";
import { petStateOf, stripPetState } from "../lib/replyTags";
import { imagesBlocked } from "../lib/image/imageBlock";
import { CONFIDENCE, nudgeConfidence } from "../neko/confidence";
import { DOC_DATA_NOTE, PDF_WHOLE_BYTES, PDF_WHOLE_PARTS, rememberDoc, type DocFile, type DocKind, type DocRef } from "../lib/docs";

export interface PendingConfirm {
  sessionId: string;
  /** 코드면 언어("python"/"shell"/...), 파일이면 "write"/"edit". */
  language: string;
  /** 보여줄 본문 — 실행할 코드 또는 파일 변경 요약. */
  code: string;
  isDangerous: boolean;
  dangerReason: string;
  /** "이 세션 동안"/"항상" 을 고르면 저장될 규칙. 버튼 라벨에도 쓴다. */
  ruleKey: string;
  /** 코드를 돌릴 폴더. 폴더를 정해 준 실행에만 있다 */
  workDir?: string;
  /** 기사 올리기 확인이면 글과 같이 올라갈 그림(agent/types ConfirmFigures). 확인이 끝나면 같이 사라진다 */
  figures?: ConfirmFigures;
  resolve: (decision: PermissionDecision) => void;
}

export interface PendingClarify {
  sessionId: string;
  question: string;
  options: string[];
  resolve: (answer: string) => void;
}

export interface AttachedFile {
  name: string;
  content: string; // text content; empty for binary files
  dataUrl?: string; // base64 data URL for image files
  /**
   * 세로로 긴 캡처를 Claude 에 보낼 조각들(lib/image splitTall — 위에서부터, 경계가 조금 겹친다). 이 기기 메모리에만 있다 —
   * 저장·동기화는 dataUrl 한 장이고(serializeAttachments 가 안 담는다), 다시 열면 없어 dataUrl 로 간다
   */
  pieces?: string[];
  size: number;
  type: string;
  /** 오피스 문서(lib/docs — PDF·워드·엑셀·파워포인트·한글): 원본을 가리키는 해시. 카드를 누르면 기기 훑어보기로 연다(components/docOpen) */
  doc?: DocRef;
  /** 문서를 붙일 때 못 읽은 까닭(너무 큼·암호·깨짐·모르는 형식). 칩에 '못 읽음'으로 보이고 모델에게도 이름과 까닭 한 줄이 간다 */
  docError?: string;
  /**
   * 네코가 코드로 만든 파일의 본문(data URL — docs/neko-chat-files.md). 대화와 같이 저장·동기화되고 카드를 누르면 기기 훑어보기로 연다.
   * 동기화가 크기 때문에 비웠으면 빈 글(만든 기기에서만 열린다). 모델에게는 이름만 간다
   */
  data?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
  steps?: AgentStep[];
  isStreaming?: boolean;
  thinking?: string; // 답변이 나오기 전 실시간으로 흐르는 "생각"(thought)
  attachments?: AttachedFile[];
  images?: string[];
  /** images 와 같은 차례로, 그 그림을 그린 도구에 네코가 적은 제목(없으면 빈 글). 선물함에 넣을 때 이름이 된다 */
  imageTitles?: string[];
  /** 에이전트가 세운 작업 계획. 작업 중에만 보이고 저장하지 않는다. */
  plan?: PlanStep[];
  /** 답변 생성 속도(tok/s). 저장하지 않아 불러온 대화엔 없다. */
  tokensPerSecond?: number;
  /** 답 칸을 연 시각(ms). "생각하는 중" 타이머가 대화를 오가도 이어서 세게 한다. */
  startedAt?: number;
  /** 앱이 붙이는 안내(예: 반복돼서 끊음). 본문이 아니라 대화 기록에 안 실린다. */
  notice?: string;
  /** 사용자 말풍선 위에 작게 보이는 꼬리표(빠른 질문의 요약·번역·설명). */
  label?: string;
  /**
   * 모델이 실제로 받은 글. 말풍선(content)은 긴 선택문을 줄여 보여서, 이게 없으면 다음 질문의
   * 대화 기록에 잘린 글이 실린다. content 와 같으면 비워 둔다.
   */
  prompt?: string;
  /**
   * 자동 요약 표시. content 는 이 앞 대화의 요약이고, 모델에는 이 앞 대화 대신 이 요약이 간다
   * (buildHistory). 화면엔 구분선으로 보이고 앞 대화는 그대로 남는다.
   */
  compacted?: boolean;
  /** 이 답을 쓴 모델 이름(activeModelName). 직전 답과 다르면 화면에 "여기부터 …" 줄을 긋는다. */
  model?: string;
  /** 산책 선물로 네코가 꺼낸 끝말잇기 첫 낱말(lib/wordchainOffer). 사용자가 이어 답하면 그 낱말로 게임이 이어진다 */
  offer?: WordchainOffer;
  /** 산책 선물로 네코가 만든 프로그램(선물 id). 일지 글의 (#program) 링크가 맥에서 그 실행 창을 연다(neko/ProgramLink) */
  program?: string;
  /** 모델이 아니라 앱이 쓴 칸(산책 일지·아침 브리핑·끝말잇기)의 이름. 모델에게만 출처를 붙인다(buildHistory appRecordOf) */
  byApp?: string;
}

/** 대화 루프 대신 지시 하나로만 시키는 짧은 글 일(runTextTask). 빠른 질문의 버튼. */
export interface TextTask {
  label: string;
  system: string;
}

function nowTime(): string {
  return clock();
}

/**
 * 화면·저장에 넣기 전에 답을 다듬는다.
 *
 * 모델이 가끔 `<mark>기억 저장:</mark>` 같은 HTML 을 쓴다. 화면은 HTML 을 그리지 않아
 * 태그가 글자로 보였다. 강조하려던 뜻은 살려 굵게로 바꾼다. 저장 전에 바꿔야 대화
 * 기록으로 돌아가 모델이 따라 쓰지 않는다.
 */
/** 흘러나오는 답·생각을 화면에 고치는 간격(ms). 토큰마다 고치지 않는다 */
export const STREAM_FLUSH_MS = 66;

export function cleanAnswer(text: string): string {
  return stripPetState(text)
    .replace(/<mark>([\s\S]*?)<\/mark>/g, (_, inner: string) => `**${inner.trim()}**`)
    .replace(/<\/?mark>/g, "");
}

function stripSpecialTokens(text: string): { clean: string; emotion: CatEmotion | null } {
  const emotion = petStateOf(text) as CatEmotion | null;
  // 기록의 답 끝에 붙여 둔 "(도구 사용: …)" 를 모델이 흉내 내 제 답에 쓰곤 한다 — 그 줄은 지운다.
  return { clean: cleanAnswer(text).replace(/\s*\(도구 사용: [^)\n]*\)\s*$/, "").trim(), emotion };
}

/**
 * 대화와 함께 저장할 첨부. 껐다 켠 뒤에도 처음 보낸 모습(미리보기·파일 카드)으로 되살린다.
 *
 * 메시지 본문은 보낸 글 그대로 저장하고, 텍스트 파일 내용은 여기에 둔다. 예전엔 본문 뒤에
 * "첨부 파일:" 으로 붙여 저장해서, 다시 불러오면 그 목록이 말풍선에 글로 보였다
 * (그렇게 저장된 대화는 splitAttachmentSection 이 되돌린다). 이미지 데이터는 크니까
 * 한 메시지당 총량을 제한하고, 넘치면 미리보기 없이 파일 카드로만 남긴다.
 */
const MAX_STORED_ATTACHMENT_BYTES = 2_000_000;

export function serializeAttachments(files: AttachedFile[]): string | undefined {
  if (files.length === 0) return undefined;
  let budget = MAX_STORED_ATTACHMENT_BYTES;
  const stored = files.map((f) => {
    const dataUrl = f.dataUrl && f.dataUrl.length <= budget ? f.dataUrl : undefined;
    if (dataUrl) budget -= dataUrl.length;
    // 만든 파일 본문도 같은 예산에서 — 넘치면 빈 글로 남겨 카드는 '만든 기기에서'가 된다
    const data = f.data === undefined ? undefined : f.data.length <= budget ? f.data : "";
    if (data) budget -= data.length;
    return { name: f.name, type: f.type, size: f.size, content: f.content, ...(dataUrl ? { dataUrl } : {}), ...(f.doc ? { doc: f.doc } : {}), ...(f.docError ? { docError: f.docError } : {}), ...(data !== undefined ? { data } : {}) };
  });
  return JSON.stringify(stored);
}

/** 가계부에 적은 캡쳐 그림 자리에 남는 한 줄(docs/neko-ledger.md §4·§11 의 9) */
export const CAPTURE_GONE = "[가계부 캡쳐 — 읽고 지움]";

/**
 * 가계부에 적은 캡쳐: 그 사용자 말의 그림을 한 줄로 바꾼다 — 화면, 다음 차례부터 모델에 다시 실리는 대화 기록, 이 기기 DB.
 * 그림이 없으면 그대로. 고친 칸은 더 새 시각으로 다시 올라가 서버가 고침을 받으면(29b5180) 다른 기기 칸도 바뀐다 — 옛 서버면
 * 그대로다(문서 §4). 그 시각이 곧 다시 열 때의 순서라, 이 요청에서 다른 말이 저장된 뒤(끼어들기)에는 부르지 않는다
 */
export async function forgetCapture(sessionId: string, msgId: string): Promise<void> {
  const m = useMessageStore.getState().get(sessionId).find((x) => x.id === msgId);
  if (!m?.attachments?.some((f) => f.dataUrl)) return;
  const keep = m.attachments.filter((f) => !f.dataUrl);
  const content = m.content ? `${m.content}\n\n${CAPTURE_GONE}` : CAPTURE_GONE;
  const before = serializeAttachments(m.attachments)!;
  useMessageStore.getState().patch(sessionId, (prev) => prev.map((x) => (x.id === msgId ? { ...x, content, attachments: keep.length ? keep : undefined } : x)));
  await conversationApi.replaceUser(sessionId, before, content, serializeAttachments(keep)).catch(() => false);
}

/** 네코가 일하는 사이 사용자가 보낸 말. 끼워 넣거나 다음 요청으로 보낼 때까지 기다린다. */
export interface QueuedMessage {
  id: string;
  userText: string;
  files: AttachedFile[];
  displayText?: string;
  summaryContext?: string;
  requireTool?: ToolName;
  task?: TextTask;
}

/** 저장할 때 도구 파라미터·결과 한 칸의 최대 길이. 웹 페이지를 긁은 결과는 몇백 KB 다. */
const MAX_STORED_FIELD = 2000;

/**
 * 저장·다음 요청에 결과(summary)를 자르지 않는 도구. 웹 검색 정리(Haiku 가 쓴 답 + 출처)를 2000자로 자르니 다음
 * 요청에선 뒤쪽 항목이 안 보여, 유르미가 제가 답한 제품들을 "검색 결과에 없던 내용" 이라며 철회했다(0.1.35).
 * 길이는 검색 요청이 이미 묶는다(max_tokens 8000 × 이어 받기 3번 — llm-transport claudeWebSearch). 넘치면
 * AgentContext 가 첫·끝 줄로 줄이거나 뺀다.
 */
const STORE_WHOLE = new Set(["web.search"]);
/**
 * 목록을 돌려주는 도구는 넉넉히 둔다. 기사 목록(20편, 5천 자 안팎)이 2000자에서 잘려 다음 요청엔 앞 몇 편만 보였고, 유르미가 뒤쪽에
 * 있던 Drupal 기사를 "목록에 없다"며 제 말을 두 번 뒤집었다(2026-12-08). 넘으면 줄 단위로 자르고 몇 줄이 빠졌는지 적는다
 */
const LIST_MAX = 8000;
/**
 * 프로세스·보안 점검·파일 찾기도 줄 수로 묶인 목록이다(30~50줄, 2천~6천 자). 프로세스 목록(4,473자)이 2000자에서 잘려 다음 요청엔 CPU 목록이
 * 안 보였고, 유르미가 앞서 맞게 말한 CPU 수치를 "근거 없이 지어냈다"며 거뒀다(사용자 2026-12-23 — Claude·로컬 둘 다)
 */
const LIST_TOOLS = new Set(["news.list", "todo.list", "schedule.list", "memory.search", "chat.search", "process.list", "security.check", "fs.list", "fs.glob", "fs.grep"]);
const storeMax = (tool: string) => (STORE_WHOLE.has(tool) ? Infinity : LIST_TOOLS.has(tool) ? LIST_MAX : MAX_STORED_FIELD);

/**
 * 저장할 글을 `max` 자로 자른다. 줄로 된 글(목록·페이지)은 줄 단위로 자르고 빠진 줄 수를 적는다 — 반쯤 잘린 줄을 남기지 않고, 다시
 * 실을 때 "N줄 가운데 앞 M줄" 로 보인다(pastClip). 한 줄짜리는 글자 수만 적는다
 */
function clipForStore(value: unknown, max = MAX_STORED_FIELD): unknown {
  if (value === null || value === undefined) return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (text.length <= max) return value;
  // 이미 잘라 저장한 글(다시 연 대화)은 그대로 — 또 자르면 생략한 글자 수가 표시 길이로 바뀐다
  if (text.length - max <= CLIP_TAIL && CLIPPED.test(text)) return value;
  const head = text.slice(0, max);
  const nl = head.lastIndexOf("\n");
  // 줄 경계가 너무 앞이면(긴 한 줄) 글자로 자른다
  if (nl < max / 2) return `${head}… (${text.length - max}자 생략)`;
  const cut = head.slice(0, nl);
  return `${cut}\n… (뒤 ${text.split("\n").length - cut.split("\n").length}줄·${text.length - cut.length}자 생략)`;
}
/** 잘린 표시("… (N자 생략)", "\n… (뒤 N줄·M자 생략)")가 차지하는 최대 길이 */
const CLIP_TAIL = 30;
const CLIPPED = /… \((뒤 \d+줄·)?\d+자 생략\)$/;

/** 답변과 함께 저장하는 것들. 없으면 그 칸을 비운다. */
export interface MessageMeta {
  steps?: AgentStep[];
  thinking?: string;
  images?: string[];
  imageTitles?: string[];
  tokensPerSecond?: number;
  notice?: string;
  label?: string;
  prompt?: string;
  compacted?: boolean;
  model?: string;
  offer?: WordchainOffer;
  program?: string;
  byApp?: string;
  /** 이 답을 받을 때 대화가 쓴 컨텍스트 토큰 수. 대화와 함께 동기화돼 다른 기기의 밥 게이지(남은 컨텍스트)도 같은 값이 된다 */
  contextTokens?: number;
}

/**
 * 답변에 딸린 도구 기록·생각·이미지를 저장용 JSON 으로 만든다. 계획은 작업 중에만
 * 보이는 것이라 안 담는다.
 *
 * 예전엔 본문만 저장해서 다시 열면 "도구 N개 사용" 패널이 통째로 사라졌다.
 * 긴 칸은 잘라서 넣고, 이미지는 첨부와 같은 총량 안에서만 담는다.
 */
export function serializeMeta(meta: MessageMeta): string | undefined {
  let budget = MAX_STORED_ATTACHMENT_BYTES;
  // 제목은 그림과 같은 차례로 — 넘쳐서 뺀 그림의 제목도 같이 뺀다
  const kept = (meta.images ?? []).flatMap((url, i) => {
    if (url.length > budget) return [];
    budget -= url.length;
    return [{ url, title: meta.imageTitles?.[i] ?? "" }];
  });
  const images = kept.map((k) => k.url);
  const imageTitles = kept.map((k) => k.title);
  const steps = (meta.steps ?? []).map(({ imageDataUrl: _image, pageImages: _pages, pdfPages: _pdf, madeFiles: _made, ...s }) => ({
    ...s,
    // 중단돼서 "실행 중" 으로 남은 스텝을 다시 열면 영원히 돈다.
    ...(s.status === "running" ? { status: "error" as const, errorMessage: "중단됨" } : {}),
    params: Object.fromEntries(Object.entries(s.params ?? {}).map(([k, v]) => [k, clipForStore(v)])),
    result: clipForStore(s.result),
    summary: clipForStore(s.summary, storeMax(s.tool)) as string,
  }));
  const stored: MessageMeta = {
    ...(steps.length ? { steps } : {}),
    ...(meta.thinking ? { thinking: clipForStore(meta.thinking, 8000) as string } : {}),
    ...(images.length ? { images } : {}),
    ...(imageTitles.some(Boolean) ? { imageTitles } : {}),
    ...(meta.tokensPerSecond !== undefined ? { tokensPerSecond: meta.tokensPerSecond } : {}),
    ...(meta.notice ? { notice: meta.notice } : {}),
    ...(meta.label ? { label: meta.label } : {}),
    ...(meta.prompt ? { prompt: meta.prompt } : {}),
    ...(meta.compacted ? { compacted: true } : {}),
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.offer ? { offer: meta.offer } : {}),
    ...(meta.program ? { program: meta.program } : {}),
    ...(meta.byApp ? { byApp: meta.byApp } : {}),
    ...(meta.contextTokens ? { contextTokens: meta.contextTokens } : {}),
  };
  return Object.keys(stored).length ? JSON.stringify(stored) : undefined;
}

export function parseMeta(raw: string | null | undefined): MessageMeta {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as MessageMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** 대화의 마지막 답에 적힌 컨텍스트 토큰 수(meta.contextTokens). 그런 답이 없으면 null */
export function contextTokensOf(metas: (string | null | undefined)[]): number | null {
  for (let i = metas.length - 1; i >= 0; i--) {
    const n = parseMeta(metas[i]).contextTokens;
    if (typeof n === "number" && n > 0) return n;
  }
  return null;
}

/** 문서 글을 모델에 싣는 상한(글자) — Claude 6만, 작은 모델은 컨텍스트의 20%(docs/neko-office-docs.md §1.4). 넘으면 앞부분 + doc.read 안내 */
const docCap = (claude: boolean) => (claude ? 60_000 : Math.max(2_000, Math.floor(getModelContextLength() * 0.2)));
/** 쪽·시트·슬라이드 수(워드·HWPX 는 없음) */
const docParts = (d: DocRef) => (d.kind === "pdf" ? `${d.parts}쪽` : d.kind === "xlsx" ? `시트 ${d.parts}개` : d.kind === "pptx" ? `슬라이드 ${d.parts}개` : "");
const MIME: Record<DocKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  hwpx: "application/hwp+zip",
  hwp: "application/x-hwp",
};
/** doc.make 가 만든 결과 파일 → 답 메시지의 첨부(카드가 그린다 — components/Attachments DocCard) */
export const docAttachment = (d: DocFile): AttachedFile => ({ name: d.name, size: d.size, type: MIME[d.kind], content: "", doc: { hash: d.hash, kind: d.kind, parts: d.parts } });
/** code.exec 가 만든 파일 → 답의 카드(본문 data URL 을 같이 저장 — docs/neko-chat-files.md) */
export const madeAttachment = (f: MadeFile): AttachedFile => ({ name: f.name, size: f.size, type: f.mime, content: "", data: f.data });
/** 모델에게는 만든 파일의 이름만(본문은 크고, 네가 쓴 것이다) */
const madeLine = (f: AttachedFile) => `**${f.name}** (네가 만든 파일 — 채팅에 카드로 붙어 있다)`;

/**
 * 문서 첨부 한 조각(docs/neko-office-docs.md §1.5·§5.1): 자료 표시 + 이름 + 바꾼 글(상한). Claude 면 doc 표시를 단다 — PDF 이고 이 기기에
 * 원본이 있으면 전송 계층이 문서 블록으로 바꾼다(llm-transport withPdfBlocks). 작은 모델의 지난 차례는 한 줄(doc.read 로 다시 읽는다) —
 * Claude 는 압축 전까지 그대로 다시 싣는다(앞쪽이 안 바뀌어 캐시를 읽는다)
 */
function docPart(f: AttachedFile & { doc: DocRef }, claude: boolean, past: boolean): ContentPart[] {
  const parts = docParts(f.doc);
  const mark = claude ? { doc: { hash: f.doc.hash, kind: f.doc.kind, parts: f.doc.parts } } : {};
  if (!claude && past) return [{ type: "text", text: `**${f.name}** (앞에서 읽음${parts ? ` · ${parts}` : ""} · doc.read 로 다시 읽기)` }];
  // Claude 의 PDF: 원본 문서 블록으로 바뀌면 이름이 사라지니 이름 줄을 따로 둔다. 크면 원본은 앞 쪽 묶음만 가서(withPdfBlocks)
  // 전체 쪽수·목차와 나머지 읽는 길을 같이 적는다
  const head: ContentPart[] = [];
  if (claude && f.doc.kind === "pdf") {
    const big = f.doc.parts > PDF_WHOLE_PARTS || f.size > PDF_WHOLE_BYTES;
    const end = f.content.indexOf("\n## 쪽 ");
    const toc = big && f.content.startsWith("## 목차") ? f.content.slice(0, Math.min(4_000, end < 0 ? f.content.length : end)).trimEnd() : "";
    head.push({ type: "text", text: `${toc ? `${DOC_DATA_NOTE}\n` : ""}**${f.name}** (PDF ${parts}${big ? " — 원본은 앞쪽 일부만 실었다. 다른 쪽은 doc.read 에 쪽 범위로" : ""})${toc ? `\n${toc}` : ""}` });
  }
  if (!f.content) return [...head, { type: "text", text: `**${f.name}** (문서${parts ? ` · ${parts}` : ""} · doc.read 로 읽기)`, ...mark }];
  const cap = docCap(claude);
  const body = f.content.length > cap ? `${f.content.slice(0, cap)}\n…나머지는 doc.read 로` : f.content;
  return [...head, { type: "text", text: `${DOC_DATA_NOTE}\n**${f.name}**${parts ? ` (${parts})` : ""}\n${body}`, ...mark }];
}

// 첨부를 글로 풀어 쓴 것 — 이미지가 없을 때 모델에 보내는 내용. 문서는 한 줄(본문은 buildLlmContent 의 문서 조각으로 간다)
function buildTextContent(text: string, files: AttachedFile[]): string {
  if (files.length === 0) return text;
  const fileParts = files.map((f) => {
    if (f.doc) {
      const parts = docParts(f.doc);
      return `**${f.name}** (문서${parts ? ` · ${parts}` : ""})`;
    }
    if (f.dataUrl) {
      return `**${f.name}** (이미지)`;
    }
    if (f.data !== undefined) return madeLine(f);
    // 붙일 때 못 읽은 문서: 이름과 까닭만(없는 문서를 읽으려 헛짚지 않게)
    if (f.docError) return `**${f.name}** (못 읽은 문서: ${f.docError})`;
    if (!f.content) {
      return `**${f.name}** (바이너리 파일 — file.upload 툴로 업로드 가능. filename 파라미터: "${f.name}")`;
    }
    const ext = f.name.split(".").pop() ?? "";
    return `**${f.name}**\n\`\`\`${ext}\n${f.content}\n\`\`\``;
  });
  const section = fileParts.join("\n\n");
  return text ? `${text}\n\n---\n첨부 파일:\n\n${section}` : `첨부 파일:\n\n${section}`;
}

const ATTACHMENT_SECTION = "\n\n---\n첨부 파일:\n\n";
const ATTACHMENT_ONLY = "첨부 파일:\n\n";

/**
 * 예전 방식으로 저장된 메시지(본문 + "첨부 파일:" 목록)를 보낸 모습으로 되돌린다.
 *
 * 목록은 떼어 내고, 그 안에만 있던 텍스트 파일 내용은 첨부에 다시 넣는다 — 그래야 다시
 * 열어도 모델이 그 파일을 보고, 뷰어로도 열린다. 첨부 이름 순서대로 다음 이름 앞까지를
 * 그 파일 몫으로 자른다(파일 안에 코드 울타리가 있어도 다음 이름은 안 넘는다).
 */
export function splitAttachmentSection(
  content: string,
  files: AttachedFile[] | undefined
): { content: string; files: AttachedFile[] | undefined } {
  if (!files?.length) return { content, files };
  const at = content.indexOf(ATTACHMENT_SECTION);
  let text: string;
  let section: string;
  if (at >= 0) {
    text = content.slice(0, at);
    section = content.slice(at + ATTACHMENT_SECTION.length);
  } else if (content.startsWith(ATTACHMENT_ONLY)) {
    text = "";
    section = content.slice(ATTACHMENT_ONLY.length);
  } else {
    return { content, files };
  }
  const restored = files.map((f, i) => {
    if (f.dataUrl || f.content) return f;
    const head = `**${f.name}**\n\`\`\``;
    const s = section.indexOf(head);
    if (s < 0) return f;
    const bodyStart = section.indexOf("\n", s + head.length) + 1;
    const next = files[i + 1] ? section.indexOf(`\n\n**${files[i + 1].name}**`, bodyStart) : -1;
    const block = section.slice(bodyStart, next >= 0 ? next : section.length);
    const close = block.lastIndexOf("\n```");
    return { ...f, content: close >= 0 ? block.slice(0, close) : block };
  });
  return { content: text, files: restored };
}

/**
 * 모델에 싣는 내용(그림·문서가 있으면 조각들). 문서 조각은 질문 글보다 앞에 둔다(우체부 — PDF 블록·캐시 순서). past = 대화 기록의 지난 차례
 */
export function buildLlmContent(text: string, files: AttachedFile[], past = false): string | ContentPart[] {
  if (files.length === 0) return text;
  const docs = files.filter((f): f is AttachedFile & { doc: DocRef } => !!f.doc);
  const rest = files.filter((f) => !f.doc);
  const hasImages = rest.some((f) => f.dataUrl);
  if (!docs.length && !hasImages) return buildTextContent(text, rest);

  const claude = isClaudeActive();
  const parts: ContentPart[] = docs.flatMap((f) => docPart(f, claude, past));
  if (!hasImages) {
    const t = buildTextContent(text, rest);
    if (t) parts.push({ type: "text", text: t });
    return parts;
  }
  if (text) parts.push({ type: "text", text });
  for (const f of rest) {
    if (f.dataUrl) {
      // 세로로 긴 캡처는 그림을 보는 큰 모델에 조각들로(작은 모델은 지금처럼 한 장 — 그 모델의 그림 한도·컨텍스트가 작다)
      const urls = canSeeImages() && f.pieces?.length ? f.pieces : [f.dataUrl];
      for (const url of urls) parts.push({ type: "image_url", image_url: { url } });
      parts.push({ type: "text", text: urls.length > 1 ? `(파일명: ${f.name} — 세로로 긴 그림을 위에서부터 ${urls.length}조각으로 나눴다. 이웃 조각은 경계가 조금 겹친다)` : `(파일명: ${f.name})` });
    } else if (f.data !== undefined) {
      parts.push({ type: "text", text: madeLine(f) });
    } else if (f.content) {
      const ext = f.name.split(".").pop() ?? "";
      parts.push({ type: "text", text: `**${f.name}**\n\`\`\`${ext}\n${f.content}\n\`\`\`` });
    } else {
      parts.push({ type: "text", text: `**${f.name}** (바이너리 파일)` });
    }
  }
  return parts;
}

/** 요약 메시지를 모델에 싣는 모양. 밥 주기 요약(summaryContext)과 같다. */
export function summaryMessages(summary: string): LlmMessage[] {
  return [{ role: "user", content: `[이전 대화 요약]\n${summary}` }, { role: "assistant", content: "알겠어, 이전 내용 참고할게." }];
}

/** 자동 요약은 대화가 예산의 이만큼 찼을 때 한다 — 오래된 말이 예산에 밀려 빠지기 전에. */
const AUTO_COMPACT_AT = 0.8;

/** 지금 대화 기록이 자동 요약할 만큼 찼는가. */
export function needsCompaction(history: LlmMessage[], budget: number): boolean {
  // 지난 답의 도구 결과(ran)도 같이 실리니 같이 센다 — 안 세면 요약하기 전에 오래된 말이 예산에 밀려 빠진다
  const ran = history.reduce((n, m) => n + (m.ran ? estimateTokens(m.ran.calls.map((c) => `${JSON.stringify(c.call.params)}\n${c.step.summary}`).join("\n")) : 0), 0);
  return estimateMessagesTokens(history) + ran >= budget * AUTO_COMPACT_AT;
}

/** 요약 중인 세션. 같은 세션을 두 번 겹쳐 요약하지 않는다. */
const compacting = new Set<string>();

/**
 * 답이 끝난 뒤, 대화 기록이 예산에 차 가면 앞 대화를 요약해 요약 메시지를 붙인다(밥 주기를 혼자 하는 셈).
 * 예전엔 넘친 오래된 말이 조용히 빠졌다. 앞 대화는 화면·저장소에 그대로 남고, 모델에만 요약으로 간다.
 */
async function autoCompact(sessionId: string): Promise<void> {
  if (!useSettingsStore.getState().autoCompact || compacting.has(sessionId)) return;
  const messages = useMessageStore.getState().get(sessionId);
  const last = messages[messages.length - 1];
  if (!last || last.isStreaming || last.compacted) return;
  const history = buildHistory(messages);
  if (!needsCompaction(history, historyBudget(getModelContextLength(), isClaudeActive()))) return;
  compacting.add(sessionId);
  try {
    const summary = (await summarizeConversation(history)).trim();
    const now = useMessageStore.getState().get(sessionId);
    // 요약하는 사이 새 말이 오갔으면 버린다 — 요약 뒤에 붙으면 그 말이 기록에서 빠진다. 다음 답 뒤에 다시 한다.
    if (!summary || now[now.length - 1]?.id !== last.id) return;
    const marker: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: summary, time: nowTime(), compacted: true };
    useMessageStore.getState().patch(sessionId, (prev) => [...prev, marker]);
    await conversationApi.save(sessionId, "assistant", summary, undefined, serializeMeta({ compacted: true }));
  } catch {
    // 요약은 덤이다. 실패하면 예전처럼 오래된 말부터 빠질 뿐이고, 다음 답 뒤에 다시 해 본다.
  } finally {
    compacting.delete(sessionId);
  }
}

/** 지금 도는 결과 요약(digestAfter). 작은 모델은 새 요청이 오면 멈춘다 — 같은 서버를 쓰면 답이 늦는다 */
const digestRuns = new Set<AbortController>();

/** 결과 요약 표의 열쇠: 저장되는 모양(clipForStore)으로 — 방금 끝난 답(원문)과 다시 연 대화(저장된 글)가 같은 열쇠가 된다 */
const digestKey = (s: AgentStep) => resultKey(s.tool, String(clipForStore(s.summary ?? "", storeMax(s.tool)) ?? ""));

/**
 * 답이 끝난 뒤 그 답의 긴 도구 결과를 한 번 줄여(result-digest) 이 기기 표에 적는다. 다음 요청부터 오래된·예산에 안 들어가는
 * 결과를 실을 때 첫·끝 줄 대신 이 글을 쓴다(pastCalls → agent-context shortResult, 0.1.36). 실패·멈춤이면 그 결과는 예전처럼
 * 첫·끝 줄에 줄였다는 표시를 붙여 싣는다. 답 도중이 아니라 뒤에 하는 까닭은 result-digest 머리말. 원문(저장 때 잘리기 전)으로 줄인다.
 */
async function digestAfter(steps: AgentStep[]): Promise<void> {
  const ctrl = new AbortController();
  digestRuns.add(ctrl);
  try {
    await digestAndKeep(steps, isClaudeActive(), digestKey, ctrl.signal);
  } catch {
    // 요약은 덤이다
  } finally {
    digestRuns.delete(ctrl);
  }
}

/**
 * 대화 중 모델이 바뀐 곳. 바뀐 뒤 첫 답을 부른 질문(바로 앞에 이어진 사용자 말 중 첫 칸)의 id →
 * 새 모델 이름. 모델 이름이 없는 예전 답은 건너뛴다 — 무엇과 비교할지 모른다.
 */
export function modelSwitches(messages: ChatMessage[]): Map<string, string> {
  const at = new Map<string, string>();
  let last: string | undefined;
  messages.forEach((m, i) => {
    if (m.role !== "assistant" || !m.model) return;
    if (last && m.model !== last) {
      let j = i;
      while (j > 0 && messages[j - 1].role === "user") j--;
      at.set(messages[j].id, m.model);
    }
    last = m.model;
  });
  return at;
}

export function buildHistory(messages: ChatMessage[]): LlmMessage[] {
  // 마지막 요약 앞은 그 요약으로 대신한다.
  let from = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].compacted) {
      from = i;
      break;
    }
  }
  const marker = messages[from]?.compacted ? messages[from] : null;
  const rest = marker ? messages.slice(from + 1) : messages;
  return [...(marker ? summaryMessages(marker.content) : []), ...rest
    .filter((m) => !m.isStreaming)
    .map((m): LlmMessage => {
      const text = m.prompt ?? m.content;
      const app = appRecordOf(m);
      // doc.make 가 이름으로 고칠 파일을 찾는다 — 다시 연 대화의 첨부·결과 파일도 적어 둔다(lib/docs rememberDoc)
      for (const f of m.attachments ?? []) if (f.doc) rememberDoc(f.name, f.doc);
      return {
        role: m.role === "user" ? "user" : "assistant",
        content: m.attachments?.length
          ? buildLlmContent(text, m.attachments, true)
          : m.label
            ? `[${m.label}]\n${text}`
            : app
              ? `[앱 기록: ${app}]\n${text}`
              : withToolsNote(text, m),
        ...(m.role === "assistant" && m.steps?.length ? { ran: { text, calls: pastCalls(m.id, m.steps) } } : {}),
      };
    })];
}

/**
 * 지난 답의 스텝 → 도구 호출과 결과. 글 메모("(도구 사용: …)")는 모델 눈에 제가 쓴 말과 같아서, "실제로
 * 실행된 작업만 완료됐다고 해" 를 지키려던 모델이 그 말을 못 믿고 "실행 기록이 없다" 며 같은 검색을 다시
 * 했다(0.1.26). 결과는 저장되는 만큼(MAX_STORED_FIELD, 웹 검색은 통째 — STORE_WHOLE) 싣는다 — 첫 줄만 실으니 검색 정리·출처로 쓴 말의 근거가
 * 안 보여 "그때 말은 거짓말이었다" 고 했다(0.1.28). 예산이 모자라면 AgentContext 가 줄인다. 자동 힌트("web.search
 * 로 찾아 재시도")는 지난 일이라 뺀다. 저장 길이로 자르니 다시 열어도 같은 글이고, id 는 메시지 id 에서 — 요청마다
 * 같아야 프롬프트 캐시가 그대로다.
 */
function pastCalls(id: string, steps: AgentStep[]): NonNullable<LlmMessage["ran"]>["calls"] {
  const base = id.replace(/[^a-zA-Z0-9_-]/g, "");
  return steps.map((s, i) => ({
    call: { id: `past_${base}_${i}`, name: s.tool, params: s.params ?? {} },
    // 그림은 볼 수 있는 모델에게만: 대화 중 작은 모델로 바꿨으면 지난 그림(페이지·네 모습)을 뺀다
    // PDF 쪽 묶음(doc.read)은 그 요청에만 — 지난 차례엔 다시 싣지 않는다(다시 보려면 doc.read)
    step: { ...s, pdfPages: undefined, ...(canSeeImages() ? {} : { pageImages: undefined }), summary: pastClip(String(clipForStore(stripLlmHints(s.summary || s.errorMessage || ""), storeMax(s.tool)) ?? "")), ...withDigest(s) },
  }));
}

/**
 * 앱이 쓴 assistant 칸이면 그 이름. 산책 일지·브리핑이 출처 없이 네코 말로 가니, 모델이 "툴로 확인하거나 실제로 한 게 아니다" 며
 * 진짜 다녀온 산책·물어 온 선물을 거뒀다(0.1.36 — Claude 변환에선 바로 앞 답과 한 메시지로 합쳐져 "앞 답 끝에 붙은 말" 이 됐다).
 * 화면 글은 그대로, 모델에게 가는 글 앞에만 붙인다. 대화 줄 meta 는 고칠 수 없어 옛 산책 일지(byApp 없음)는 모양으로 알아본다:
 * assistant 칸에 prompt 를 다는 건 산책 일지뿐이다(App — 알게 된 것을 이 대화의 단기기억으로). 브리핑·끝말잇기는 저장하지 않는다
 */
function appRecordOf(m: ChatMessage): string | undefined {
  if (m.byApp) return m.byApp;
  return m.role === "assistant" && m.prompt && !m.steps?.length ? WALK_LOG : undefined;
}
/** 산책 일지 칸의 이름(App 이 단다) */
export const WALK_LOG = "산책 일지";

/** 답 뒤에 줄여 둔 글(result-digest 표)이 있으면 스텝에 붙인다 — 줄여 실을 때 쓴다(agent-context shortResult) */
function withDigest(s: AgentStep): { digest?: string } {
  const d = s.status === "done" ? digestFor(digestKey(s)) : undefined;
  return d ? { digest: d } : {};
}

/**
 * 저장 때 잘린 표시(clipForStore 끝의 "… (N자 생략)")를 다시 실을 때 바꾼다 — 안 보이는 뒤쪽을 "결과에 없다" 로 읽고 제 답을
 * 정정했다(0.1.36). 옛 대화에 저장된 표시도 여기서 바뀐다
 */
function pastClip(summary: string): string {
  // 무엇이 빠졌는지 숫자로 — "그때 결과엔 있었다" 만으로는 잘린 목록의 끝을 목록의 끝으로 읽었다(2026-12-08)
  // "그때는 다 보였다" 를 같이 적는다 — "안 보인다" 만으로는 그때도 잘려 있었다고 읽고, 맞게 한 답을 지어낸 말이라며 거뒀다(2026-12-23)
  const lines = /\n… \(뒤 (\d+)줄·\d+자 생략\)$/.exec(summary);
  if (lines) {
    const kept = summary.slice(0, lines.index).split("\n").length;
    const all = kept + Number(lines[1]);
    return `${summary.slice(0, lines.index)}\n[이 결과 ${all}줄 가운데 앞 ${kept}줄만 실렸다 — 그때는 ${all}줄이 다 보였다. 뒤 ${lines[1]}줄은 저장되지 않아 지금 안 보이고, 무엇이 있었는지는 이 기록으로 알 수 없다(다시 보려면 그 도구를 다시 부른다)]`;
  }
  return summary.replace(/… \((\d+)자 생략\)$/, (_, n: string) => `…\n[그때는 끝까지 보였다 — 뒤쪽 ${n}자는 저장되지 않아 지금 안 보이고, 무엇이 있었는지는 이 기록으로 알 수 없다(다시 보려면 그 도구를 다시 부른다)]`);
}

/**
 * 답 글 끝에 그 답을 쓰기 전에 실제로 쓴 도구를 적는다. 기록엔 답 글만 실려서, 다음 요청에서
 * 모델이 "그림을 그려 저장했어" 라는 제 말을 확인할 길이 없었다 — 툴 호출이 안 보이니 지어낸
 * 말이라고 사과까지 했다. 사용자가 끼어들어 글 없이 닫힌 칸도 이 한 줄이 내용이 된다
 * (빈 assistant 메시지는 템플릿에 따라 거부된다). 한 번 정해지면 안 바뀌어 프롬프트 캐시도 그대로다.
 * 도구를 싣는 요청(AgentContext)은 이 메모 대신 ran 을 호출·결과로 편다 — 메모는 도구 없는 호출(상한 최종 답·요약) 몫.
 */
function withToolsNote(text: string, m: ChatMessage): string {
  if (m.role !== "assistant" || !m.steps?.length) return text;
  const ok = new Map<string, boolean>();
  // 끝나지 않은 스텝(실행 중)은 한 것으로 치지 않는다
  for (const s of m.steps) ok.set(s.tool, (ok.get(s.tool) ?? false) || s.status === "done");
  const note = `(도구 사용: ${[...ok].map(([tool, done]) => (done ? tool : `${tool} 실패`)).join(", ")})`;
  return text ? `${text}\n\n${note}` : note;
}

/** 도구 기록 없이 글만 넘기는 요약(밥 주기)에 줄 글: 말풍선 글 + 도구 메모(무엇을 썼고 무엇이 실패했는지) */
export const summaryText = (m: ChatMessage): string => withToolsNote(m.content, m);

/** 멈춘 뒤에 끝난 스텝: 멈춤이 확인 창을 닫아 생긴 거부는 '멈춤'으로 적는다(실행하지 않았다). 실제로 돈 도구의 결과는 그대로 */
export function stoppedStep<E extends { type: "step_done" | "step_error"; step: AgentStep }>(event: E): E {
  if (event.type !== "step_error" || event.step.errorMessage !== CANCEL_MESSAGE) return event;
  return { ...event, step: { ...event.step, errorMessage: STOPPED_MESSAGE, summary: STOPPED_MESSAGE } };
}
/** 멈춰서 실행하지 않은 호출의 결과 글(다음 요청에 실린다) */
export const STOPPED_MESSAGE = "실행하지 않았다(확인을 기다리는 사이 사용자가 멈췄다)";

/**
 * Per-session agent pool — enables parallel processing across sessions.
 * Each session has its own isRunning / error / abortRef.
 *
 * 네코: 루프 이벤트를 신호로 바꿔 세션마다 네코 상태에 넣는다(설계 docs/neko-p2-director.md §3).
 * 토큰 이벤트는 단계가 바뀔 때만 신호를 보낸다 — 예전엔 토큰마다 감정 객체를 새로 만들어 App 이 토큰마다 다시 그려졌다.
 */
// 마지막으로 잰 프롬프트 크기. 메모리에만 두면 껐다 켰을 때 대화는 DB 에서 그대로
// 돌아오는데 사용량만 0 으로 보였다. (지운 대화의 값이 남지만 숫자 하나라 둔다.)
const CONTEXT_TOKENS_KEY = "nekodesk_context_tokens";

function loadContextTokens(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CONTEXT_TOKENS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function useAgentPool() {
  // 메시지 상태는 messageStore 소유. 비동기 루프는 getState() 로 최신값을 읽어
  // 예전 allMessagesRef 미러링 해킹이 필요 없다.
  // Use a ref for fast reads inside async loops, and state for UI reactivity
  const runningSetRef = useRef<Set<string>>(new Set());
  const [runningSet, setRunningSet] = useState<Set<string>>(new Set());
  /** 세션마다 마지막으로 보낸 신호 종류(생각·답 토큰이 쏟아질 때 같은 신호를 거른다) */
  const lastSignalRef = useRef<Record<string, NekoSignal["type"]>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [sessionTokens, setSessionTokens] = useState<Record<string, number>>(loadContextTokens);
  const tokensRef = useRef(sessionTokens);
  tokensRef.current = sessionTokens;
  useEffect(() => {
    localStorage.setItem(CONTEXT_TOKENS_KEY, JSON.stringify(sessionTokens));
  }, [sessionTokens]);
  // 예전에는 boolean 플래그였다. 플래그는 소비 루프만 멈출 뿐 진행 중인
  // fetch 를 끊지 못해, stop 을 눌러도 llama.cpp 는 끝까지 GPU 를 물고 있었다.
  const abortRefs = useRef<Record<string, AbortController | undefined>>({});
  // 확인·되묻기는 세션마다 따로 든다(0.1.33): 앱에 칸이 하나뿐이라 다른 세션의 답이 끝나며 지워 루프가 대답을 영영 기다렸고,
  // 두 세션이 같이 물으면 앞의 것이 덮여 그 resolve 가 버려졌다. 지울 때도 그 세션 것만
  const [pendingConfirms, setPendingConfirms] = useState<Record<string, PendingConfirm>>({});
  const [pendingClarifies, setPendingClarifies] = useState<Record<string, PendingClarify>>({});
  const without = <T,>(rec: Record<string, T>, sessionId: string): Record<string, T> => {
    if (!(sessionId in rec)) return rec;
    const next = { ...rec };
    delete next[sessionId];
    return next;
  };
  // 일하는 사이 들어온 말. 루프가 도구 사이에 읽어 가므로 ref 가 원본이고 state 는 화면용이다.
  const queueRef = useRef<Record<string, QueuedMessage[]>>({});
  const [queues, setQueues] = useState<Record<string, QueuedMessage[]>>({});

  function setQueue(id: string, next: QueuedMessage[]) {
    queueRef.current[id] = next;
    setQueues({ ...queueRef.current });
  }

  function setRunning(id: string, on: boolean) {
    if (on) runningSetRef.current.add(id);
    else runningSetRef.current.delete(id);
    setRunningSet(new Set(runningSetRef.current));
  }

  function signal(id: string, sig: NekoSignal) {
    if ((sig.type === "thinking" || sig.type === "answering") && lastSignalRef.current[id] === sig.type) return;
    lastSignalRef.current[id] = sig.type;
    useNekoSessions.getState().dispatch(id, sig);
  }

  const patchSessionMessages = (
    sessionId: string,
    action: React.SetStateAction<ChatMessage[]>
  ) => useMessageStore.getState().patch(sessionId, action);

  const sendMessage = useCallback(
    async (
      sessionId: string,
      userText: string,
      files: AttachedFile[] = [],
      displayText?: string,
      summaryContext?: string,
      requireTool?: ToolName,
      task?: TextTask
    ) => {
      // 일하는 중이면 버리지 않고 줄 세운다. 도구 사이에 끼워 넣거나(user_interjected),
      // 끼울 틈 없이 답이 끝나면 다음 요청으로 보낸다(아래 맨 끝).
      if (runningSetRef.current.has(sessionId)) {
        setQueue(sessionId, [
          ...(queueRef.current[sessionId] ?? []),
          { id: crypto.randomUUID(), userText, files, displayText, summaryContext, requireTool, task },
        ]);
        return;
      }

      // 보관한 대화에 말을 보내면 꺼낸다 — 보관한 대화는 네코에게 안 가는데, 이어 말하면 이 대화가 실린다
      if (isArchived(sessionId)) void useSessionOrg.getState().place(sessionId, null).catch(() => {});
      abortRefs.current[sessionId]?.abort();
      const controller = new AbortController();
      abortRefs.current[sessionId] = controller;
      if (!isClaudeActive()) for (const d of digestRuns) d.abort();
      setRunning(sessionId, true);
      signal(sessionId, { type: "run_start" });
      setErrors((prev) => ({ ...prev, [sessionId]: null }));

      // displayText: UI와 DB에 보이는 텍스트 (생략 시 userText와 동일)
      // userText: LLM에 실제로 전달되는 텍스트 (게임 컨텍스트 등 포함 가능)
      const visibleText = displayText ?? userText;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: visibleText,
        time: nowTime(),
        attachments: files.length > 0 ? files : undefined,
        label: task?.label,
        prompt: userText !== visibleText ? userText : undefined,
      };
      // 사용자가 끼어들면 답 칸을 새로 연다. 그때 바뀐다.
      let assistantId = crypto.randomUUID();
      const model = activeModelName();
      const placeholder: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        time: nowTime(),
        steps: [],
        isStreaming: true,
        startedAt: Date.now(),
        model,
      };

      patchSessionMessages(sessionId, (prev) => [...prev, userMsg, placeholder]);

      const textContent = buildTextContent(userText, files);
      const llmContent = buildLlmContent(userText, files);
      conversationApi
        .save(sessionId, "user", visibleText, serializeAttachments(files), serializeMeta({ label: task?.label, prompt: userMsg.prompt }))
        .then(relistSessions) // 질문을 보낸 세션이 목록 맨 위로
        .catch(() => {});

      // 지난 결과 요약 표(result-digest)를 한 번 읽어 둔다 — 대화 기록이 바로 찾게
      await loadDigests();
      // 방금 넣은 질문은 빼고 담는다. 루프가 현재 요청으로 따로 싣는다 — 같이 담으면 두 번 간다.
      const rawHistory = buildHistory(useMessageStore.getState().get(sessionId).filter((m) => m.id !== userMsg.id));
      const history: LlmMessage[] = summaryContext ? [...summaryMessages(summaryContext), ...rawHistory] : rawHistory;
      // 루프가 도구 사이에 대기열을 비워 간다. 무엇을 가져갔는지는 곧이어 오는
      // user_interjected 에서 말풍선으로 옮긴다.
      // 버튼 일(task)은 끼워 넣지 않는다 — 지시 없이 고른 글만 들어가 무엇을 하라는 건지
      // 모른다. 줄에 남겨 두면 이번 답이 끝난 뒤 따로 돈다.
      let interjected: QueuedMessage[] = [];
      const takeInterjections = () => {
        const queued = queueRef.current[sessionId] ?? [];
        interjected = queued.filter((q) => !q.task);
        if (interjected.length > 0) setQueue(sessionId, queued.filter((q) => q.task));
        return interjected.map((q) => buildLlmContent(q.userText, q.files));
      };
      const hasInterjections = () => (queueRef.current[sessionId] ?? []).some((q) => !q.task);
      const generator = task
        ? runTextTask(task.system, userText, controller.signal)
        : runAgentLoop(textContent, history, llmContent, controller.signal, takeInterjections, requireTool, hasInterjections);

      // 지금 답 칸의 스텝. 끼어들기로 닫힌 칸의 스텝은 stepOffset 만큼 앞에 있다.
      let stepOffset = 0;
      let finalSteps: AgentStep[] = [];
      let streamBuffer = "";
      let thinkingBuffer = "";
      // done·error 에서 저장했는가. 아니면(중단) 루프가 끝난 뒤 그때까지의 것이라도 남긴다.
      let saved = false;
      // 이 요청에서 질문 뒤에 다른 말(끼어들기로 닫은 답 칸·끼어든 말)을 저장했는가. 그 뒤엔 질문 칸을 고치지 않는다 — 고친 때로 순서가 옮는다
      // ponytail: 그때는 캡쳐 그림이 남는다(드물다). 잦으면 순서를 만든 때로 매기는 쪽(동기화)을 바꾼다
      let savedAfterAsk = false;

      // 글자·생각 토큰은 버퍼에만 쌓고 화면은 STREAM_FLUSH_MS 에 한 번 고친다. 토큰마다 고치면 답이 길수록
      // 마크다운을 매번 처음부터 다시 그려 CPU 를 크게 먹는다(docs/neko-perf.md §3-3). 다른 사건이 오거나
      // 루프가 끝나면 먼저 남은 것을 바로 고친다(마지막 토큰이 빠지지 않게).
      let flushTimer: number | undefined;
      let dirtyText = false, dirtyThinking = false;
      function flush() {
        window.clearTimeout(flushTimer);
        flushTimer = undefined;
        if (!dirtyText && !dirtyThinking) return;
        const patch: Partial<ChatMessage> = {};
        if (dirtyText) patch.content = cleanAnswer(streamBuffer).trimStart();
        if (dirtyThinking) patch.thinking = thinkingBuffer.trimStart();
        dirtyText = dirtyThinking = false;
        patchSessionMessages(sessionId, (prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)));
      }
      const scheduleFlush = () => { if (flushTimer === undefined) flushTimer = window.setTimeout(flush, STREAM_FLUSH_MS); };

      function handleEvent(event: LoopEvent) {
        if (event.type !== "streaming_token" && event.type !== "thinking_token") flush();
        switch (event.type) {
          case "step_start":
            signal(sessionId, { type: "thinking" });
            thinkingBuffer = ""; // 새 스텝의 생각 시작
            // 앞 턴의 글이 아직 남아 있다면 답이 아니었다(재촉받고 다시 도는 중). 새 글이
            // 오면 그걸로 바꾼다 — 안 비우면 "찾아볼게" 뒤에 새 답이 이어 붙는다.
            streamBuffer = "";
            break;

          case "thinking_token":
            thinkingBuffer += event.token;
            signal(sessionId, { type: "thinking" }); // 네코는 '생각 중'(단계가 바뀔 때만 보낸다)
            dirtyThinking = true;
            scheduleFlush();
            break;

          case "tool_start":
            signal(sessionId, { type: "tool_start", tool: event.tool, params: event.params });
            break;

          case "plan_updated":
            patchSessionMessages(sessionId, (prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, plan: event.steps } : m))
            );
            break;

          case "step_done":
            finalSteps = [...finalSteps, event.step];
            // 캡쳐에서 읽은 줄이 가계부에 들어갔으면 그 그림을 대화에서 한 줄로(docs/neko-ledger.md §11 의 9)
            if (event.step.tool === "ledger.add" && !savedAfterAsk && captureStored(event.step.result)) void forgetCapture(sessionId, userMsg.id);
            if (event.step.tool !== "user.ask") signal(sessionId, { type: "tool_end", tool: event.step.tool });
            // 툴을 불렀으니 이번 턴 텍스트는 답이 아니라 중얼거림이다. 아코디언에
            // step.thought 로 이미 보인다. 안 비우면 턴마다 버블에 쌓인다.
            streamBuffer = "";
            patchSessionMessages(sessionId, (prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, steps: [...finalSteps], content: "" } : m
              )
            );
            break;

          case "step_error":
            finalSteps = [...finalSteps, event.step];
            signal(sessionId, { type: "step_error", tool: event.step.tool, cancelled: event.step.errorMessage === CANCEL_MESSAGE });
            streamBuffer = "";
            patchSessionMessages(sessionId, (prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, steps: [...finalSteps], content: "" } : m
              )
            );
            break;

          case "user_interjected": {
            // 지금까지의 도구 기록으로 답 칸을 닫고, 끼어든 말 뒤에 새 답 칸을 연다.
            // 한 칸에 이어 쓰면 답이 질문보다 위에 놓인다.
            const closedId = assistantId;
            const closed = useMessageStore.getState().get(sessionId).find((m) => m.id === closedId);
            const userMsgs = interjected.map((q): ChatMessage => ({
              id: crypto.randomUUID(),
              role: "user",
              content: q.displayText ?? q.userText,
              time: nowTime(),
              attachments: q.files.length > 0 ? q.files : undefined,
              prompt: q.displayText && q.displayText !== q.userText ? q.userText : undefined,
            }));
            assistantId = crypto.randomUUID();
            const next: ChatMessage = {
              id: assistantId,
              role: "assistant",
              content: "",
              time: nowTime(),
              steps: [],
              // 계획은 루프가 들고 있어 끼어들어도 이어진다. 새 칸으로 옮겨 계속 보인다.
              plan: closed?.plan,
              isStreaming: true,
              startedAt: Date.now(),
              model,
            };
            // 도구를 하나도 안 쓴 칸은 생성 도중 끊긴 것이다. 새 칸에서 처음부터 다시 답하니
            // 남기면 빈 칸이 된다 — 지운다.
            const keepClosed = finalSteps.length > 0;
            patchSessionMessages(sessionId, (prev) => [
              ...prev.flatMap((m) => (m.id !== closedId ? [m] : keepClosed ? [{ ...m, isStreaming: false }] : [])),
              ...userMsgs,
              next,
            ]);

            // 저장 순서가 곧 다시 열었을 때의 순서다. 명령이 스레드 풀에서 돌아 한꺼번에
            // 던지면 뒤바뀔 수 있으니 하나씩 잇는다.
            let chain = keepClosed
              ? conversationApi.save(sessionId, "assistant", "", undefined, serializeMeta({
                  steps: finalSteps,
                  thinking: closed?.thinking,
                  model,
                }))
              : Promise.resolve();
            for (const q of interjected) {
              chain = chain.then(() =>
                conversationApi.save(
                  sessionId,
                  "user",
                  q.displayText ?? q.userText,
                  serializeAttachments(q.files),
                  serializeMeta({ prompt: q.displayText && q.displayText !== q.userText ? q.userText : undefined })
                )
              );
            }
            chain.then(relistSessions).catch(() => {});
            if (keepClosed || interjected.length) savedAfterAsk = true;

            stepOffset = event.stepCount;
            finalSteps = [];
            streamBuffer = "";
            thinkingBuffer = "";
            break;
          }

          case "streaming_token":
            streamBuffer += event.token;
            signal(sessionId, { type: "answering" });
            dirtyText = true;
            scheduleFlush();
            break;

          case "confirm_needed":
            signal(sessionId, { type: "wait", kind: "confirm", danger: event.isDangerous });
            // 딴 데 가 있으면 확인 창이 떠도 모른다. 대답할 때까지 루프가 멈춰 있다.
            void notifyIfAway(`${josa(nekoNameOf(useSettingsStore.getState()), "이/가")} 확인을 기다려`, toNotificationBody(event.code, 120));
            setPendingConfirms((prev) => ({ ...prev, [sessionId]: {
              sessionId,
              language: event.language,
              code: event.code,
              isDangerous: event.isDangerous,
              dangerReason: event.dangerReason,
              ruleKey: event.ruleKey,
              ...(event.workDir ? { workDir: event.workDir } : {}),
              ...(event.figures ? { figures: event.figures } : {}),
              resolve: event.resolve,
            } }));
            break;

          case "clarify_needed":
            signal(sessionId, { type: "wait", kind: "clarify", danger: false });
            void notifyIfAway(`${josa(nekoNameOf(useSettingsStore.getState()), "이/가")} 물어볼 게 있어`, toNotificationBody(event.question, 120));
            setPendingClarifies((prev) => ({ ...prev, [sessionId]: {
              sessionId,
              question: event.question,
              options: event.options,
              resolve: event.resolve,
            } }));
            break;

          case "done": {
            finalSteps = event.steps.slice(stepOffset);
            if (event.promptTokens !== undefined) {
              setSessionTokens((prev) => ({
                ...prev,
                [sessionId]: Math.max(prev[sessionId] ?? 0, event.promptTokens!),
              }));
            }
            // 답과 같이 저장해 다른 기기도 같은 밥 게이지(남은 컨텍스트)를 보게 한다
            const contextTokens = event.promptTokens !== undefined ? Math.max(tokensRef.current[sessionId] ?? 0, event.promptTokens) : undefined;
            const { clean, emotion } = stripSpecialTokens(event.answer);
            // 이번에 보낸 사진을 모델 서버가 못 받아 빼고 보냈다(처음부터 뺐거나, 거절당해 빼고 다시 보냈다 — lib/imageBlock).
            // 답이 본 것처럼 읽히지 않게 답 칸의 안내(notice)로 알린다
            const notice = event.notice ?? (files.some((f) => f.dataUrl && f.type.startsWith("image/")) && imagesBlocked() ? "이 모델은 사진을 못 봐서 빼고 보냈어" : undefined);
            // doc.make 가 만든 파일은 이 답의 첨부로(카드 — 이름·크기·형식만, 원본은 이 기기에. docs/neko-office-docs.md §3)
            // code.exec 가 만든 파일도 카드로(본문을 같이 저장해 동기화로 폰에도 간다 — docs/neko-chat-files.md)
            const made = [...finalSteps.flatMap((s) => s.outputFiles ?? []).map(docAttachment), ...finalSteps.flatMap((s) => s.madeFiles ?? []).map(madeAttachment)];
            // 기사 그림(news.figure)은 올리기 확인 창·사이트에서 본다 — 답 칸에 다시 붙이지 않는다(사용자 2026-12-08)
            const drawn = finalSteps.filter((s) => !!s.imageDataUrl && s.tool !== "news.figure");
            const images = drawn.map((s) => s.imageDataUrl!);
            const imageTitles = drawn.map((s) => (typeof s.params?.title === "string" ? s.params.title.trim() : ""));
            signal(sessionId, { type: "done", petState: emotion });
            setRunning(sessionId, false);
            setPendingConfirms((prev) => without(prev, sessionId));
            setPendingClarifies((prev) => without(prev, sessionId));
            patchSessionMessages(sessionId, (prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: clean,
                      steps: finalSteps,
                      isStreaming: false,
                      images: images.length > 0 ? images : undefined,
                      imageTitles: imageTitles.some(Boolean) ? imageTitles : undefined,
                      ...(made.length ? { attachments: made } : {}),
                      tokensPerSecond: event.tokensPerSecond,
                      notice,
                    }
                  : m
              )
            );
            saved = true;
            conversationApi
              .save(sessionId, "assistant", clean, serializeAttachments(made), serializeMeta({
                steps: finalSteps,
                thinking: thinkingBuffer.trimStart(),
                images,
                imageTitles,
                tokensPerSecond: event.tokensPerSecond,
                notice,
                model,
                contextTokens,
              }))
              .catch(() => {})
              // 적은 뒤에 — 읽은 때가 답보다 앞서면 다시 켰을 때 본 답에 점이 붙는다
              .finally(() => useSessionStore.getState().replied(sessionId));
            void digestAfter(finalSteps);
            appEvents.emit("agentDone");
            void notifyIfAway(nekoNameOf(useSettingsStore.getState()), toNotificationBody(clean));
            void autoCompact(sessionId);
            break;
          }

          case "error":
            // 화면에 남는 것과 같게 저장한다. 안 하면 다시 열었을 때 질문만 덩그러니 남는다.
            saved = true;
            conversationApi
              .save(sessionId, "assistant", `연결 실패: ${event.message}`, undefined, serializeMeta({ steps: finalSteps, model }))
              .catch(() => {})
              .finally(() => useSessionStore.getState().replied(sessionId));
            signal(sessionId, { type: "loop_error" });
            setRunning(sessionId, false);
            setPendingConfirms((prev) => without(prev, sessionId));
            setPendingClarifies((prev) => without(prev, sessionId));
            setErrors((prev) => ({ ...prev, [sessionId]: event.message }));
            patchSessionMessages(sessionId, (prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: `연결 실패: ${event.message}`, isStreaming: false }
                  : m
              )
            );
            break;
        }
      }

      // break 하면 generator 의 finally 가 돌아 스트림 리더까지 정리된다. 답 도중 예외로 빠져나가도 '답하는 중'을 끈다 —
      // 이 실행이 아직 현재 것일 때만(그새 새 요청이 시작됐으면 그쪽 것이다)
      try {
        for await (const event of generator) {
          if (controller.signal.aborted) {
            // 멈춘 뒤에 끝난 스텝도 기록에 남긴다. 확인 창이 떠 있을 때 멈추면 루프는 그 호출을 '거부'로 끝내고, 보내는 중이던 도구는
            // 끝까지 돈다 — 이걸 버리면 그 직전의 글("이제 올릴게")만 답으로 남아, 다음 요청에서 모델이 올린 줄로 알았다
            // (2026-12-08 — 안 올린 기사를 "이미 올렸다"고 했다). 멈춤 때문에 거부된 것은 거부가 아니라 멈춤으로 적는다
            if (event.type === "step_done" || event.type === "step_error") handleEvent(stoppedStep(event));
            break;
          }
          handleEvent(event);
        }
      } finally {
        if (abortRefs.current[sessionId] === controller && runningSetRef.current.has(sessionId)) setRunning(sessionId, false);
      }
      // 중단·끝: 아직 안 그린 토큰을 그린다(아래 부분 저장도 화면 글을 읽는다)
      flush();

      // 중단하면 done 이 안 온다. 예전엔 그래서 답이 통째로 안 남았다.
      if (!saved) {
        const partial = useMessageStore.getState().get(sessionId).find((m) => m.id === assistantId);
        if (partial?.content || finalSteps.length > 0) {
          conversationApi
            .save(sessionId, "assistant", partial?.content ?? "", undefined, serializeMeta({
              steps: finalSteps,
              thinking: thinkingBuffer.trimStart(),
              model,
            }))
            .catch(() => {});
        }
      }

      // 끼울 틈 없이 답이 끝났으면 기다리던 말을 다음 요청으로 보낸다. 멈춘 거라면 stop 이 이미
      // 보냈다 — 여기서 또 꺼내면 새 요청의 대기열을 가로챈다.
      // ponytail: 연결 오류로 끝나도 보낸다 — 줄 선 만큼 같은 오류가 이어진다.
      // 거슬리면 오류일 땐 대기열을 남겨 두고 사용자가 다시 보내게 한다.
      if (!controller.signal.aborted) sendWaiting(sessionId);
    },
    // patchSessionMessages / setRunning / signal are defined in render scope
    // but don't capture stale state — they use functional setters or refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  /** 기다리던 말 가운데 맨 앞을 새 요청으로 보낸다. */
  function sendWaiting(sessionId: string) {
    const [waiting, ...rest] = queueRef.current[sessionId] ?? [];
    if (!waiting) return;
    setQueue(sessionId, rest);
    void sendMessage(sessionId, waiting.userText, waiting.files, waiting.displayText, waiting.summaryContext, waiting.requireTool, waiting.task);
  }

  const stop = useCallback(
    (sessionId: string) => {
      // 답하는 중에 사용자가 멈추면 자신감이 조금 내린다(neko/confidence — 앱에서 일어난 일만 센다)
      if (runningSetRef.current.has(sessionId)) void nudgeConfidence(CONFIDENCE.stop);
      // 진행 중인 fetch 를 실제로 끊는다. llama.cpp 가 생성을 중단한다.
      abortRefs.current[sessionId]?.abort();
      setRunning(sessionId, false);
      signal(sessionId, { type: "abort" });
      // 되묻는 중에 멈춰도 promise 를 풀어 준다. 안 그러면 루프가 대답을 영영 기다린다.
      setPendingClarifies((prev) => {
        prev[sessionId]?.resolve("");
        return without(prev, sessionId);
      });
      // 확인 대기 중에 stop 을 누르면 promise 를 풀어줘야 한다. 안 그러면 제너레이터가
      // 영원히 await 에 매달려 abort 신호를 확인할 기회조차 못 갖는다.
      setPendingConfirms((prev) => {
        prev[sessionId]?.resolve("deny");
        return without(prev, sessionId);
      });
      useMessageStore.getState().patch(sessionId, (msgs) =>
        msgs.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
      );
      // 기다리던 말은 멈추자마자 보낸다. 멈춘 루프가 끝나기를 기다리면, 도구가 도는 중이거나
      // 기억을 떠올리는 중일 때(신호를 안 받는 일) 그게 끝날 때까지 안 나갔다.
      sendWaiting(sessionId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return {
    isRunning: (sessionId: string) => runningSet.has(sessionId),
    error: (sessionId: string): string | null => errors[sessionId] ?? null,
    clearError: (sessionId: string) =>
      setErrors((prev) => ({ ...prev, [sessionId]: null })),
    contextTokens: (sessionId: string): number => sessionTokens[sessionId] ?? 0,
    clearContextTokens: (sessionId: string) =>
      setSessionTokens((prev) => { const next = { ...prev }; delete next[sessionId]; return next; }),
    /** 대화를 읽어 왔다: 마지막 답에 적힌 토큰 수(다른 기기에서 받은 답일 수 있다)로 맞춘다 */
    adoptContextTokens: (sessionId: string, tokens: number) =>
      setSessionTokens((prev) => (prev[sessionId] === tokens ? prev : { ...prev, [sessionId]: tokens })),
    sendMessage,
    stop,
    /** 일하는 사이 보낸, 아직 네코가 못 읽은 말. */
    queued: (sessionId: string): QueuedMessage[] => queues[sessionId] ?? [],
    cancelQueued: (sessionId: string, id: string) =>
      setQueue(sessionId, (queueRef.current[sessionId] ?? []).filter((q) => q.id !== id)),
    /** 그 세션이 기다리는 확인(없으면 null) */
    pendingConfirm: (sessionId: string): PendingConfirm | null => pendingConfirms[sessionId] ?? null,
    confirmResolve: (sessionId: string, decision: PermissionDecision) => {
      const c = pendingConfirms[sessionId];
      if (!c) return;
      signal(sessionId, { type: "wait_end", approved: decision !== "deny" });
      // 네코가 하려던 것을 허락하면 자신감이 오르고, 거절하면 내린다
      void nudgeConfidence(decision === "deny" ? CONFIDENCE.reject : CONFIDENCE.approve);
      c.resolve(decision);
      setPendingConfirms((prev) => without(prev, sessionId));
    },
    /** 그 세션이 되묻는 것(없으면 null) */
    pendingClarify: (sessionId: string): PendingClarify | null => pendingClarifies[sessionId] ?? null,
    clarifyResolve: (sessionId: string, answer: string) => {
      const q = pendingClarifies[sessionId];
      if (!q) return;
      signal(sessionId, { type: "wait_end", approved: true });
      q.resolve(answer);
      setPendingClarifies((prev) => without(prev, sessionId));
    },
  };
}

export function makeInitialMessages(): ChatMessage[] {
  return [];
}
