import Anthropic from "@anthropic-ai/sdk";
import type { Stream } from "@anthropic-ai/sdk/core/streaming";
import { invoke } from "@tauri-apps/api/core";
import { abortError, claudeClient } from "./claude-sdk";
import { EFFORTS, WEB_SEARCH_MODEL, WEB_SEARCH_USD, claudeModelOf, findClaudeModel } from "../../lib/claude-models";
import { CACHE, createMessagesStreamAdapter, toMessagesRequest, type CacheMode, type MessagesUsage } from "./claude-messages";
import { chatShape, noteCache } from "./cacheStats";
import { docApi } from "../../api/tauri";
import { DOC_DATA_NOTE, PDF_CHUNK_PAGES, PDF_REQUEST_BYTES, PDF_REQUEST_PAGES, PDF_WHOLE_PARTS } from "../../lib/docs";
import { redactSecrets } from "./outbound-guard";
import { maskHome } from "../../lib/home";
import type { LlmMessage, NativeSearchResult } from "../types";
import { budgetBlockReason, isSpendLimit, spendLimitMessage, useClaudeBudget } from "../../stores/claudeBudget";
import { claudeContextFor, useSettingsStore } from "../../stores/settingsStore";
import { savedEffort } from "../../lib/effort";
import { plainHttpAllowed } from "../../stores/modelProfiles";

/**
 * LLM 요청이 나가는 단 하나의 문.
 *
 * 로컬·외부 프로필이면 지금까지처럼 그 주소로 `fetch` 한다. Claude 프로필(`claude://모델`)이면
 * OpenAI 모양 요청을 Messages API 모양으로 바꿔(claude-messages) 공식 SDK 로 보낸다(claude-sdk —
 * 키는 Rust 중계가 붙인다). 받은 이벤트는 다시 OpenAI 모양으로 바꿔 표준 `Response` 로 돌려준다
 * — llm-client 의 파싱은 어느 쪽이든 같다.
 */

/** 키체인 항목 이름. src-tauri/src/claude.rs 의 KEY_NAME 과 같아야 한다. */
export const CLAUDE_KEY = "anthropic_api_key";

type Json = Record<string, unknown>;

type WireCall = { function?: { name?: unknown } };

/** Claude 가 받는 툴 이름. */
const CLAUDE_TOOL_NAME = /^[a-zA-Z0-9_-]{1,128}$/;

function callsOf(holder: unknown): WireCall[] {
  const calls = (holder as { tool_calls?: unknown } | null | undefined)?.tool_calls;
  return Array.isArray(calls) ? (calls as WireCall[]) : [];
}

/**
 * 네코의 툴 이름(todo.add, fs.read)엔 점이 있는데 Claude 는 `[a-zA-Z0-9_-]` 만 받아서
 * 요청 전체가 400 이 된다. 보낼 땐 바꾼 이름으로 보내고 돌아온 tool_calls 는 원래 이름으로
 * 되돌린다. 규칙(점→_)으로 되돌리지 않고 표를 쓰는 건, 바꾼 이름이 원래 있던 다른 툴
 * 이름(MCP 의 fs_read 같은)과 겹칠 수 있어서다. 본문만 보고 정하므로 같은 본문이면 언제나
 * 같은 표가 나온다. 반환: 원래 이름 → 보낼 이름(바꿀 게 있는 것만).
 */
export function claudeToolNames(body: Json): Map<string, string> {
  const names = new Set<string>();
  const add = (n: unknown) => { if (typeof n === "string") names.add(n); };
  for (const t of Array.isArray(body.tools) ? body.tools : []) add((t as WireCall)?.function?.name);
  for (const m of Array.isArray(body.messages) ? body.messages : []) {
    for (const c of callsOf(m)) add(c.function?.name);
    if ((m as Json)?.role === "tool") add((m as Json).name);
  }
  const taken = new Set([...names].filter((n) => CLAUDE_TOOL_NAME.test(n)));
  const map = new Map<string, string>();
  for (const n of names) {
    if (taken.has(n)) continue;
    const base = n.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120) || "tool";
    let enc = base;
    for (let i = 2; taken.has(enc); i++) enc = `${base}_${i}`;
    taken.add(enc);
    map.set(n, enc);
  }
  return map;
}

/** Claude 의 오류 응답을 사용자가 할 일이 보이는 말로 바꾼다. 원문은 뒤에 남긴다(디버깅용). */
export function explainClaudeError(status: number, raw: string): string {
  const head =
    status === 401 || status === 403
      ? "Claude API 키가 맞지 않아. 메뉴 → 시스템 → 모델 프로필에서 다시 넣어줘."
      : status === 429 && isSpendLimit(raw)
      ? spendLimitMessage(raw)
      : /credit balance is too low/i.test(raw)
      ? "Claude API 크레딧이 바닥났어. 다음 결제일에 크레딧이 다시 들어오면 쓸 수 있어. Console 에서 auto-reload 를 안 켰다면 요금은 안 나가."
      : status === 429
      ? "Claude 요청이 너무 잦아서 잠깐 막혔어. 조금 있다가 다시 해줘."
      : status >= 500
      ? "Claude 서버가 지금 바빠. 잠시 후 다시 해줘."
      : "";
  const detail = raw.trim().slice(0, 400);
  return head ? `${head}\n(${detail})` : detail;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

async function hasClaudeKey(): Promise<boolean> {
  try {
    return await invoke<boolean>("secret_has", { key: CLAUDE_KEY });
  } catch {
    return false;
  }
}

/** Rust 중계로 chat/completions 를 보내고, 그 응답을 표준 Response 로 돌려준다. */
/**
 * 나가기 전에 비밀을 가리고 홈 경로를 ~ 로 바꾼다(outbound-guard, lib/home). Claude 가 돌려준 블록 원본이 있는 턴은 손대지
 * 않는다 — 한 글자라도 바뀌면 생각 블록 서명이 깨진다. 거기 있는 건 Claude 가 이미 본 것이다.
 */
function redactMessage(m: Json): Json {
  if (m.anthropic_content) return m;
  const clean = (t: string) => redactSecrets(maskHome(t));
  if (typeof m.content === "string") return { ...m, content: clean(m.content) };
  if (!Array.isArray(m.content)) return m;
  return {
    ...m,
    content: (m.content as Json[]).map((p) => (p?.type === "text" && typeof p.text === "string" ? { ...p, text: clean(p.text) } : p)),
  };
}

/** 생각 블록이 앞쪽 기록과 안 맞을 때 400 대신 그 블록만 버리는 설정(`thinking.block_binding`)의 beta. */
const CHAT_BETA = "thinking-binding-controls-2026-08-01";

/** SDK 오류의 본문(있으면 API 가 준 JSON, 없으면 메시지). explainClaudeError 가 읽는다. */
function errorText(e: InstanceType<typeof Anthropic.APIError>): string {
  return e.error ? JSON.stringify(e.error) : e.message;
}

/**
 * 캐시 측정에 쓰는 호출 종류(agent/cacheStats). 채팅은 앞 요청과의 사이까지 본다. 이름을 안 받은 한 번짜리 호출은 도구 이름으로
 * 가른다 — 산책 일지·생각하기·그리기 같은 호출은 저마다 도구 하나로 답을 받는다(이름은 코드에 적힌 것이지 내용이 아니다)
 */
function kindOf(kind: string | undefined, body: Json): string {
  if (kind === "chat") return `chat.${chatShape(body)}`;
  if (kind) return kind;
  const tools = (Array.isArray(body.tools) ? body.tools : []) as { name?: unknown }[];
  return tools.length === 1 ? `tool:${String(tools[0].name)}` : tools.length ? "tools" : "plain";
}

/**
 * 호출 종류 → 캐시 표시(docs/claude-cache.md §5.4). 채팅만 system 지점의 수명이 길다. 한 번짜리 호출도 표시는 단다 —
 * Console 의 캐시 읽기 비율은 표시 없는 입력만큼 깎인다. 스위치(CACHE.on)가 꺼져 있으면 모든 호출이 예전 표시(system 5분 + 자동)다
 */
const cacheModeOf = (kind: string | undefined): CacheMode => (CACHE.on && kind === "chat" ? "chat" : "loop");

/** 따로 가는 호출(웹 검색·검토·줄이기)에 다는 표시: 맨 위 자동 지점 하나. 스위치가 꺼져 있으면 예전처럼 없다(요청 본문이 0.1.49 와 같다) */
const autoCache = (): { cache_control?: { type: "ephemeral" } } => (CACHE.on ? { cache_control: { type: "ephemeral" } } : {});

/** SDK 응답의 usage → 측정에 쓰는 네 칸. 따로 가는 한 번짜리 요청(문서 만들기 등)도 이것으로 noteCache 에 적는다 */
export function usageOf(u: { input_tokens?: number | null; output_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null }): MessagesUsage {
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0, ...(hour ? { cacheWrite1h: hour } : {}) };
}

/** 원본 그대로 보내는 PDF 의 쪽수 상한(docs/neko-office-docs.md §1.4). 넘으면 앞 쪽 묶음을 보낸다 */
export const PDF_MAX_PARTS = PDF_WHOLE_PARTS;

/** 원본 PDF 를 읽는 두 길: 통째로(20MB 까지)와 쪽 묶음(실제 범위를 함께 준다) */
export interface PdfLoad {
  whole: (hash: string) => Promise<string>;
  pages: (hash: string, from: number, to: number) => Promise<{ from: number; to: number; data?: string }>;
}

type Got = { data: string; from: number; to: number; whole: boolean };

/**
 * PDF 첨부를 문서 블록으로 보낼 채비(docs/neko-office-docs.md §1.3·§1.4): `doc` 표시가 달린 글 조각 가운데 PDF 이고 이 기기에 원본이 있는
 * 것에 원본을 실어 둔다 — claude-messages 가 그 조각을 [자료 표시 글, 문서 블록]으로 바꾼다.
 * - `pages` 가 있으면 그 쪽 묶음(doc.read 가 고른 것). 없으면 통째로 — 쪽수가 상한을 넘거나 통째로 못 읽으면(20MB 넘음) 앞 쪽 묶음.
 * - 한 요청의 PDF 합(쪽·바이트)이 상한을 넘으면 최근 것부터 싣고 넘치는 앞쪽 것은 뽑은 글로 간다(요청 32MB·쪽수 한도).
 * - 원본이 없으면(다른 기기에서 온 대화, 정리된 파일) 그 조각의 글 그대로. 같은 것은 한 요청에서 한 번만 읽는다.
 * 대화 기록의 같은 조각도 같은 블록이 되므로 다음 요청이 캐시에서 읽는다(원본이 사라지면 그 자리부터 한 번 다시 쓴다).
 */
export async function withPdfBlocks(messages: Json[], load: PdfLoad, note: string): Promise<Json[]> {
  type Doc = { hash: string; parts: number; pages?: [number, number] };
  const slots: { at: string; doc: Doc }[] = [];
  messages.forEach((m, mi) => {
    if (!Array.isArray(m.content)) return;
    (m.content as Json[]).forEach((p, pi) => {
      const doc = p?.type === "text" ? (p.doc as { hash?: unknown; kind?: unknown; parts?: unknown; pages?: unknown } | undefined) : undefined;
      if (!doc || doc.kind !== "pdf" || typeof doc.hash !== "string") return;
      const pages = Array.isArray(doc.pages) && doc.pages.length === 2 ? (doc.pages.map(Number) as [number, number]) : undefined;
      slots.push({ at: `${mi}:${pi}`, doc: { hash: doc.hash, parts: Number(doc.parts) || 0, ...(pages ? { pages } : {}) } });
    });
  });
  if (!slots.length) return messages;

  const loaded = new Map<string, Promise<Got | null>>();
  const chunk = (hash: string, from: number, to: number): Promise<Got | null> =>
    load.pages(hash, from, to).then((r) => (r?.data ? { data: r.data, from: r.from, to: r.to, whole: false } : null)).catch(() => null);
  const read = ({ hash, parts, pages }: Doc): Promise<Got | null> => {
    const key = pages ? `${hash}:${pages[0]}-${pages[1]}` : hash;
    if (!loaded.has(key)) {
      const first = () => chunk(hash, 1, Math.max(1, Math.min(parts || PDF_CHUNK_PAGES, PDF_CHUNK_PAGES)));
      loaded.set(key, pages ? chunk(hash, pages[0], pages[1])
        : parts > PDF_WHOLE_PARTS ? first()
        : load.whole(hash).then((d) => (d ? { data: d, from: 1, to: parts, whole: true } : null), () => null).then((g) => g ?? first()));
    }
    return loaded.get(key)!;
  };

  // 최근 것부터 예산을 쓴다
  let pagesLeft = PDF_REQUEST_PAGES, bytesLeft = PDF_REQUEST_BYTES;
  const filled = new Map<string, { data: string; note: string }>();
  for (const s of [...slots].reverse()) {
    const got = await read(s.doc);
    if (!got) continue;
    const pages = got.to - got.from + 1, bytes = Math.ceil((got.data.length * 3) / 4);
    if (pages > pagesLeft || bytes > bytesLeft) continue;
    pagesLeft -= pages;
    bytesLeft -= bytes;
    filled.set(s.at, { data: got.data, note: got.whole ? note : `${note}\n(${s.doc.parts ? `${s.doc.parts}쪽 가운데 ` : ""}${got.from}–${got.to}쪽)` });
  }
  if (!filled.size) return messages;
  return messages.map((m, mi) => {
    if (!Array.isArray(m.content) || !(m.content as Json[]).some((_, pi) => filled.has(`${mi}:${pi}`))) return m;
    return { ...m, content: (m.content as Json[]).map((p, pi) => (filled.has(`${mi}:${pi}`) ? { ...p, pdf: filled.get(`${mi}:${pi}`) } : p)) };
  });
}

const PDF_LOAD: PdfLoad = { whole: (hash) => docApi.base64(hash), pages: (hash, from, to) => docApi.pdfPages(hash, from, to, true) };

/** 이만큼 아무 사건도 안 오면 끊긴 것으로 본다 */
const CLAUDE_IDLE_MS = 120_000;

async function claudeChat(model: string, init: RequestInit, kind?: string): Promise<Response> {
  const blocked = budgetBlockReason();
  if (blocked) throw new Error(blocked);

  const raw = JSON.parse(String(init.body ?? "{}")) as Json;
  if (Array.isArray(raw.messages)) raw.messages = (raw.messages as Json[]).map(redactMessage);
  // PDF 첨부는 이 기기에 원본이 있으면 문서 블록으로 보낸다(표시가 없는 요청은 아무것도 안 읽고 그대로 지난다)
  if (Array.isArray(raw.messages)) raw.messages = await withPdfBlocks(raw.messages as Json[], PDF_LOAD, DOC_DATA_NOTE);
  const names = claudeToolNames(raw);
  const body = toMessagesRequest(raw, model, names, cacheModeOf(kind));
  // 생각 깊이는 대화에만, 고른 적이 있을 때만(lib/effort). 안 고르면 안 실어 모델 기본값이다
  // 그 모델이 안 받는 단계면 역시 안 싣는다(400 이 난다)
  const effort = kind === "chat" ? savedEffort() : null;
  if (effort && (findClaudeModel(model)?.efforts ?? EFFORTS).includes(effort)) body.output_config = { ...(body.output_config as Json | undefined), effort };
  const label = kindOf(kind, body);
  // Anthropic 쪽은 늘 스트림으로 받는다. 부른 쪽이 스트림을 안 원하면 끝에 JSON 한 덩이로 모아 준다.
  const stream = raw.stream === true;
  // 요청을 보내는 때부터 시계를 잡는다(생성 속도 — 사건이 몰려오면 이때부터 잰다)
  const adapter = createMessagesStreamAdapter(new Map([...names].map(([orig, enc]) => [enc, orig])), { sentAt: performance.now() });
  // 생각이 길면 답까지 몇 분이 걸린다. 그동안 살아 있다는 사건이 1초쯤마다 오므로, 전체 시간 대신 아무것도 안 오는 시간으로 끊긴 연결을 가른다
  const idle = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => idle.abort(new Error("Claude 응답이 끊겼어. 다시 보내 줘.")), CLAUDE_IDLE_MS);
  };
  const signal = init.signal ? AbortSignal.any([init.signal, idle.signal]) : idle.signal;
  alive();

  // 본문은 우리가 만든 Messages 모양 그대로다(block_binding 처럼 SDK 타입에 아직 없는 칸도 있다).
  const params = { ...body, stream: true, betas: [CHAT_BETA] } as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming;
  let events: Stream<Anthropic.Beta.Messages.BetaRawMessageStreamEvent>;
  try {
    events = await claudeClient().beta.messages.create(params, { signal });
  } catch (e) {
    clearTimeout(idleTimer);
    if (signal.aborted) throw abortError(signal);
    // HTTP 오류는 지금까지처럼 상태코드가 붙은 응답으로 돌려준다 — llm-client 가 그걸 읽어 안내한다.
    if (e instanceof Anthropic.APIError && e.status) return new Response(explainClaudeError(e.status, errorText(e)), { status: e.status });
    throw e;
  }

  const encoder = new TextEncoder();
  let recorded = false;
  const record = () => {
    if (recorded) return;
    recorded = true;
    recordUsage(model, adapter.usage);
    noteCache(label, model, adapter.usage);
  };
  const out = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        for await (const ev of events) {
          alive();
          const chunk = adapter.event(ev);
          if (stream && chunk) ctrl.enqueue(encoder.encode(chunk));
        }
        // SDK 스트림은 멈추면 오류 없이 그냥 끝난다. 읽는 쪽은 멈춘 걸 알아야 한다.
        if (signal.aborted) throw abortError(signal);
        record();
        if (import.meta.env.DEV && adapter.transformations.length) {
          // 생각 블록이 버려졌다 — 앞쪽 기록이 바뀌었다는 뜻이다(agent-context 의 appendOnly).
          console.warn("[claude] input_transformations", adapter.transformations);
        }
        if (adapter.error) throw new Error(adapter.error);
        if (!stream) ctrl.enqueue(encoder.encode(JSON.stringify(adapter.completion())));
        ctrl.close();
      } catch (e) {
        // 멈췄거나 중간에 끊겨도 받은 만큼은 청구된다. 장부부터 적는다.
        record();
        ctrl.error(signal.aborted ? abortError(signal) : e);
      } finally {
        clearTimeout(idleTimer);
      }
    },
    // 소비자가 중간에 그만 읽으면(멈춤 버튼, generator return) 서버 쪽 생성도 끊는다.
    cancel() {
      events.controller.abort();
    },
  });
  return new Response(out, { status: 200, headers: { "Content-Type": stream ? "text/event-stream" : "application/json" } });
}

/**
 * 쓴 만큼 장부에 적는다. 캐시 쓰기는 입력값의 1.25배(1시간 수명은 2배), 캐시 읽기는 모델마다 0.1배 또는 0.05배
 * (claude-models 의 cacheRead)라 그 차이를 더하고 뺀다. 모르는 모델은 보정하지 않는다(가장 비싼 값으로 치는 estimateCostUsd 그대로).
 * 그 차이의 부호를 뒤집은 것이 캐시로 아낀 금액이라, 읽은 토큰 수와 함께 장부에 넘긴다(설정의 사용량 줄).
 */
export function recordUsage(model: string, u: MessagesUsage, extraUsd = 0): void {
  const prompt = u.input + u.cacheWrite + u.cacheRead;
  if (prompt === 0 && u.output === 0 && extraUsd === 0) return;
  const p = findClaudeModel(model)?.price;
  const long = p?.longThreshold !== undefined && prompt > p.longThreshold;
  const rate = p ? (long ? p.longInput ?? p.input : p.input) / 1_000_000 : 0;
  const hour = Math.min(u.cacheWrite1h ?? 0, u.cacheWrite);
  const cacheUsd = rate * ((u.cacheWrite - hour) * 0.25 + hour - u.cacheRead * (1 - (p?.cacheRead ?? 0.1)));
  useClaudeBudget.getState().record(model, prompt, u.output, extraUsd + cacheUsd, { read: u.cacheRead, savedUsd: -cacheUsd });
}

/**
 * Claude 에는 llama-server 의 상태 확인 엔드포인트가 없다. 네코가 기대하는 답을 여기서 만든다.
 * 키가 없으면 "안 떠 있는 서버"처럼 답해서, 설정의 연결 표시와 시작 시 경고가 그대로 동작한다.
 */
async function claudeLocal(model: string, path: string): Promise<Response> {
  switch (path) {
    case "/v1/models":
      return (await hasClaudeKey())
        ? jsonResponse({ object: "list", data: [{ id: model, object: "model" }] })
        : jsonResponse({ error: "Claude API 키가 없어." }, 503);
    case "/health":
      return (await hasClaudeKey()) ? jsonResponse({ status: "ok" }) : jsonResponse({ status: "no key" }, 503);
    case "/props":
      return jsonResponse({ n_ctx: claudeContextFor(model) });
    default:
      return jsonResponse({ error: `Claude 프로필에선 ${path} 를 쓸 수 없어.` }, 404);
  }
}

/**
 * 대화가 평문으로 네트워크를 지나는 주소인가. http 는 이 맥 안(loopback, SSH 터널 포함)과
 * Tailscale(WireGuard 로 이미 암호화된다)만 괜찮다 — 같은 와이파이의 누구나 대화를 읽는다.
 */
export function isPlainHttp(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "http:") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || /^127\./.test(host) || host.endsWith(".ts.net")) return false;
  const m = /^100\.(\d+)\./.exec(host);
  return !(m && +m[1] >= 64 && +m[1] <= 127); // 100.64.0.0/10 — Tailscale 주소
}

export const PLAIN_HTTP_HINT =
  "http 로는 대화가 암호화 없이 네트워크를 지나간다. https 주소를 쓰거나, " +
  "`ssh -L 8080:localhost:8080 서버` 로 터널을 열고 http://localhost:8080 에 붙어."; // Tailscale 은 안내에서 뺐다(사용자 2026-12-14) — 통과는 그대로

/**
 * `${base}${path}` 로 보내는 fetch 와 같다. base 를 안 주면 활성 프로필 주소다.
 * Claude 주소면 위의 중계로 돌린다. 평문 http 로 맥 밖에 보내는 건 막는다 — 그 주소의 외부 프로필이 스위치를 켰으면(맥만) 보낸다.
 * `kind` 는 캐시 측정에 쓰는 호출 종류 이름이다(Claude 길에서만 읽는다 — 요청에는 안 실린다).
 */
export async function llmFetch(path: string, init: RequestInit = {}, base?: string, kind?: string): Promise<Response> {
  const url = base ?? useSettingsStore.getState().llmUrl;
  const model = claudeModelOf(url);
  if (!model && isPlainHttp(url) && !plainHttpAllowed(url)) throw new Error(`이 주소로는 보내지 않았어. ${PLAIN_HTTP_HINT}`);
  if (!model) return fetch(`${url}${path}`, init);
  if (path === "/v1/chat/completions") return claudeChat(model, init, kind);
  return claudeLocal(model, path);
}

/** 서버 요약(on-demand compaction)의 beta. */
const COMPACT_BETA = "compact-2026-09-04";

/**
 * Anthropic 의 서버 요약으로 대화를 요약한다(밥 주기·자동 요약). 요약하는 프롬프트도 Anthropic 것이다.
 *
 * 돌아온 `compaction` 블록은 글만 꺼내 쓴다 — 네코는 요청마다 대화 기록을 글로 다시 짜므로, 블록을
 * 서명째 맨 앞에 붙여 다니는 대신 요약 글을 "이전 대화 요약" 메시지로 싣는다(로컬 모델로 바꿔도 같은
 * 요약이 쓰인다). 요약이 안 나오면(거절·잘림·도구 호출) null — 부르는 쪽이 다른 길로 요약한다.
 * 비밀·홈 경로는 다른 요청처럼 가리고 보낸다. 쓴 만큼 장부에 적는다.
 */
export async function claudeCompact(model: string, messages: LlmMessage[]): Promise<string | null> {
  const blocked = budgetBlockReason();
  if (blocked) throw new Error(blocked);
  const raw = { messages: (messages as unknown as Json[]).map(redactMessage) };
  const converted = toMessagesRequest(raw, model).messages;
  const res = await claudeClient().beta.messages.create({
    model,
    // 요약 앞의 생각까지 이 안에서 쓴다. 5.6 은 요약이 길어서 모자라면 오류 없이 비거나 잘린다(문서 권장 16,000 이상)
    max_tokens: 16_000,
    betas: [COMPACT_BETA],
    messages: converted,
    compaction: { type: "summarize" },
  } as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming);
  // 요약 호출의 사용량은 usage.iterations 의 compaction 칸에 온다(맨 위 칸은 0).
  const iterations = (((res.usage as unknown as Json).iterations ?? []) as Json[]);
  const sum = (k: string) => iterations.reduce((n, it) => n + Number(it[k] ?? 0), 0);
  const hour = iterations.reduce((n, it) => n + Number(((it.cache_creation ?? {}) as Json).ephemeral_1h_input_tokens ?? 0), 0);
  const used = usageOf({ input_tokens: sum("input_tokens"), output_tokens: sum("output_tokens"), cache_creation_input_tokens: sum("cache_creation_input_tokens"), cache_read_input_tokens: sum("cache_read_input_tokens"), cache_creation: { ephemeral_1h_input_tokens: hour } });
  recordUsage(model, used);
  noteCache("compact", model, used);
  if ((res.stop_reason as string) !== "compaction") return null;
  const block = (res.content as unknown as Json[]).find((b) => b.type === "compaction");
  const text = typeof block?.content === "string" ? block.content.trim() : "";
  return text || null;
}

/**
 * 대화와 따로 가는 짧은 하위 요청 하나(웹 검색 정리와 같은 작은 모델): 글 하나를 시킨 대로 줄인다(지난 도구 결과 요약 —
 * result-digest). 비밀·홈 경로는 다른 요청처럼 가리고 보낸다. 쓴 만큼 장부에 적는다.
 */
export async function claudeBrief(system: string, text: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
  const blocked = budgetBlockReason();
  if (blocked) throw new Error(blocked);
  const model = WEB_SEARCH_MODEL;
  const content = redactMessage({ role: "user", content: text }).content as string;
  // 글마다 달라 다시 읽힐 일은 없다. 표시는 Console 비율용이다 — 작은 모델이라 쓰기 값(1.25배)이 한 주에 몇 센트다
  const res = await claudeClient().messages.create({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content }], ...autoCache() }, { signal });
  recordUsage(model, usageOf(res.usage));
  noteCache("digest", model, usageOf(res.usage));
  return res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
}

/**
 * 대화와 따로 가는 하위 요청 하나를 정해진 JSON 모양(structured outputs)으로 받는다 — 뉴스를 올리기 전 검토(agent/news).
 * 대화 기록은 싣지 않는다: 부르는 쪽이 준 글 하나만 간다. 비밀·홈 경로는 다른 요청처럼 가리고, 쓴 만큼 장부에 적는다.
 * `images`(data 주소)는 글 뒤에 그림으로 붙는다 — 뉴스 그림을 구운 모습 그대로 검토하게(docs/neko-news.md §12.6).
 * `head`: 글 앞에 따로 두는, 다시 부를 때도 안 바뀌는 재료(뉴스 검토의 출처 원문). 그 끝에 캐시 지점을 찍어, 같은 재료로 다시 부르면
 * 그 부분을 캐시에서 읽는다(docs/claude-cache.md — 검토는 한 글에 다섯 번까지 부른다). 스위치(CACHE.on)가 켜져 있을 때만 넘긴다.
 */
export async function claudeJson(model: string, system: string, text: string, schema: Record<string, unknown>, signal?: AbortSignal, images: string[] = [], head = ""): Promise<unknown> {
  const blocked = budgetBlockReason();
  if (blocked) throw new Error(blocked);
  const said = redactMessage({ role: "user", content: text }).content as string;
  const pictures = images.flatMap((url) => {
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(url);
    return m ? [{ type: "image" as const, source: { type: "base64" as const, media_type: m[1] as "image/png", data: m[2] } }] : [];
  });
  const kept = head ? [{ type: "text" as const, text: redactMessage({ role: "user", content: head }).content as string, cache_control: { type: "ephemeral" as const } }] : [];
  const content = kept.length || pictures.length ? [...kept, { type: "text" as const, text: said }, ...pictures] : said;
  const res = await claudeClient().messages.create(
    { model, max_tokens: 16000, system, messages: [{ role: "user", content }], output_config: { format: { type: "json_schema", schema } }, ...autoCache() },
    { signal },
  );
  recordUsage(model, usageOf(res.usage));
  noteCache("review", model, usageOf(res.usage));
  if (res.stop_reason === "refusal") throw new Error("검토 요청이 거절됐다.");
  // 5.6 부터: 끝내 스키마에 못 맞추면 200 에 이 까닭으로 끝난다. 받은 글은 잘린 JSON 이라 읽지 않는다
  if ((res.stop_reason as string) === "schema_enforcement_failed") throw new Error("답이 정해진 꼴에 맞지 않았다. 다시 부르면 될 수 있다.");
  const out = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return JSON.parse(out);
  } catch {
    throw new Error(`검토 결과를 읽지 못했다(${res.stop_reason}).`);
  }
}

/** 요청 하나에서 검색할 수 있는 횟수. 결과가 전부 입력 토큰이 되니 넉넉히 주지 않는다. */
const MAX_SEARCHES = 3;
/** 긴 검색은 pause_turn 으로 멈췄다 이어진다. 이만큼만 이어 보낸다. */
const MAX_CONTINUATIONS = 3;
const MAX_SOURCES = 10;

function searchSystem(today: string): string {
  return (
    `You are a web research helper for another assistant. Today is ${today}. ` +
    "Search the web for the user's query and report only facts found in the results, " +
    "each with its source title, URL and date when known. Prefer recent and primary sources. " +
    "If nothing relevant is found, say so plainly. Do not add facts from memory. " +
    "Answer in the language of the query."
  );
}

/** 응답 하나를 읽어 결과에 보탠다. 반환: 이어 보내야 하는가(pause_turn). */
export function absorbSearch(res: Json, out: NativeSearchResult): boolean {
  for (const block of (Array.isArray(res.content) ? res.content : []) as Json[]) {
    if (block.type === "text" && typeof block.text === "string") out.answer += block.text;
    if (block.type !== "web_search_tool_result") continue;
    if (!Array.isArray(block.content)) {
      // 실패는 200 안에 오류 객체로 온다(max_uses_exceeded·too_many_requests 등).
      out.errors.push(String((block.content as Json | undefined)?.error_code ?? "unknown"));
      continue;
    }
    for (const r of block.content as Json[]) {
      const url = String(r.url ?? "");
      if (!url || out.sources.some((s) => s.url === url) || out.sources.length >= MAX_SOURCES) continue;
      out.sources.push({ title: String(r.title ?? ""), url, page_age: typeof r.page_age === "string" ? r.page_age : null });
    }
  }
  const u = (res.usage ?? {}) as Json;
  out.input_tokens += Number(u.input_tokens ?? 0);
  out.output_tokens += Number(u.output_tokens ?? 0);
  out.searches += Number(((u.server_tool_use ?? {}) as Json).web_search_requests ?? 0);
  return res.stop_reason === "pause_turn";
}

/**
 * Claude 의 내장 웹 검색. 지금 프로필이 Claude 일 때만 부른다(web.search 툴).
 *
 * 대화와 따로 가는 한 번짜리 요청이다 — 검색어 하나짜리라 대화 기록과 엮인 생각 블록 검사에
 * 걸릴 일이 없다. 쓴 만큼 예산 장부에 적는다. 첫 요청부터 실패하면 던진다: 부르는 쪽이 기존
 * 검색으로 되돌아간다. 그 뒤의 실패는 errors 에 담아 쓴 만큼과 함께 돌려준다.
 */
export async function claudeWebSearch(query: string, today: string): Promise<NativeSearchResult> {
  if (!claudeModelOf(useSettingsStore.getState().llmUrl)) throw new Error("Claude 프로필이 아니야.");
  const model = WEB_SEARCH_MODEL;
  const blocked = budgetBlockReason();
  if (blocked) throw new Error(blocked);
  const q = query.trim().slice(0, 500);
  if (!q) throw new Error("검색어가 비어 있어.");

  const out: NativeSearchResult = { answer: "", sources: [], searches: 0, input_tokens: 0, output_tokens: 0, errors: [] };
  // 캐시로 쓰고 읽은 몫(out 의 input_tokens 는 캐시 안 된 입력만이다)
  const cached = { write: 0, read: 0 };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: q }];
  for (let i = 0; i < MAX_CONTINUATIONS; i++) {
    let res: Anthropic.Message;
    try {
      res = await claudeClient().messages.create({
        model,
        max_tokens: 8000,
        system: searchSystem(today.slice(0, 60)),
        messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES }],
        // 검색은 요청 하나 안에서 서버가 여러 번 찾고 읽는다. 요청이 캐시를 쓰면 서버가 검색 결과 뒤에 지점을 넣어, 다음 걸음과
        // 이어 보내는 요청(pause_turn)이 앞서 읽은 결과를 캐시에서 읽는다. 표시가 없으면 걸음마다 결과를 제값으로 다시 읽는다
        ...autoCache(),
      });
    } catch (e) {
      const status = e instanceof Anthropic.APIError && e.status ? e.status : 0;
      const msg = `Claude 웹 검색 실패(${status || "연결"}): ${e instanceof Error ? e.message : String(e)}`;
      // HTTP 오류 응답은 청구되지 않는다. 앞서 받은 게 있으면 그것만 돌려준다.
      if (out.input_tokens === 0) throw new Error(msg);
      out.errors.push(msg);
      break;
    }
    cached.write += res.usage.cache_creation_input_tokens ?? 0;
    cached.read += res.usage.cache_read_input_tokens ?? 0;
    if (!absorbSearch(res as unknown as Json, out)) break;
    // 멈춘 턴은 받은 그대로 돌려보내야 이어진다(검색 결과의 암호화 본문 포함).
    messages.push({ role: "assistant", content: res.content });
  }
  // 실패로 끝났어도 쓴 건 쓴 것이다. 장부부터 적는다.
  const used: MessagesUsage = { input: out.input_tokens, cacheWrite: cached.write, cacheRead: cached.read, output: out.output_tokens };
  recordUsage(model, used, out.searches * WEB_SEARCH_USD);
  noteCache("search", model, used);
  if (out.sources.length === 0 && out.errors.length > 0) throw new Error(`Claude 웹 검색 실패: ${out.errors.join(", ")}`);
  return out;
}
