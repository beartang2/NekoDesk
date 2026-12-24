/**
 * Claude 모델 목록·가격·주소 표기. 다른 모듈을 import 하지 않는다(settingsStore 와 순환을 피한다).
 *
 * 프로필 쪽에선 Claude 를 "주소가 claude:// 로 시작하는 외부 프로필"로 다룬다. 그러면
 * settingsStore.llmUrl 하나로 지금 어디에 묻는지가 다 표현돼서, llmUrl 을 구독하던 곳
 * (컨텍스트 게이지, 모델 정보 폴링)이 프로필을 바꿀 때 손대지 않아도 같이 따라온다.
 */

export const CLAUDE_URL_PREFIX = "claude://";

export interface ClaudePrice {
  /** 100만 토큰당 USD. */
  input: number;
  output: number;
  /**
   * 프롬프트가 이 토큰 수를 넘는 요청은 그 요청 전체가 long* 가격이다(Haiku 5.5 만 해당).
   * 없으면 길이 구간이 없다.
   */
  longThreshold?: number;
  longInput?: number;
  longOutput?: number;
  /** 캐시 읽기 값이 입력값의 몇 배인가. 없으면 0.1배(Haiku 5.5). Sonnet·Opus 5.5·5.6 은 0.05배, Fable 5.2 는 0.025배다(2026-12 가격표) */
  cacheRead?: number;
  /** 가격표에 없는 모델이라 같은 계열의 가장 비싼 값으로 어림했다(Models API 는 가격을 안 준다) */
  estimated?: true;
}

/** 생각 깊이(Messages output_config.effort). 낮을수록 짧게 생각하고 싸다 */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface ClaudeModel {
  id: string;
  label: string;
  hint: string;
  price: ClaudePrice;
  /** 네코에게 알려주는 컨텍스트 길이(토큰)의 기본값. 아래 CLAUDE_MODELS 위 주석 참고. */
  contextCap: number;
  /** 설정에서 고를 수 있는 컨텍스트 길이. */
  contextOptions: readonly number[];
  /** 응답 한 번에 받을 수 있는 max_tokens 의 천장. 넘기면 요청 전체가 400 이다. */
  maxOutput: number;
  /** effort 를 안 보냈을 때 모델이 쓰는 생각 깊이(API 문서 기준) — 입력창의 생각 깊이 점이 처음에 이걸 가리킨다 */
  effort: Effort;
  /** 이 모델이 받는 생각 깊이. 없으면 다섯 다 받는다 */
  efforts?: readonly Effort[];
}

/**
 * 앱이 미리 아는 모델. 설정의 목록은 Models API 에서 받은 것이고(agent/claudeCatalog → setDiscoveredModels), 여기 값은 API 가
 * 안 주는 것(가격·한 줄 소개·기본 컨텍스트·기본 생각 깊이)과, 목록을 아직 못 받았을 때의 목록으로 쓴다. 새 모델은 여기 없어도 고를 수 있다.
 *
 * 2026-12 공식 가격표(platform.claude.com/docs/en/about-claude/pricing) 기준.
 *
 * contextCap — 모델 자체는 1M 까지 받지만 그대로 알려주면 에이전트가 대화·툴 결과를 그만큼
 * 채운다(agent-context). 프롬프트 캐시로 앞쪽(시스템·툴·지난 대화)은 0.1배에 읽혀서, 창을 키워도
 * 값이 창 크기만큼 오르진 않는다 — 새로 붙는 부분만 제값이다. 설정에서 contextOptions 중에 고른다.
 * Haiku 만 다르다: 프롬프트가 10만 토큰을 넘는 순간 그 요청이 통째로 5배 가격이 된다. 네코의
 * 토큰 추정이 크게 빗나가도(token-estimate 는 실제의 0.6~2배) 그 선 아래에 머물게 1M 바로 밑은 80K 다.
 * 1M 은 그 선을 알고 넘는 선택이라 설정에서 5배라고 따로 알린다.
 */
export const CLAUDE_MODELS: readonly ClaudeModel[] = [
  {
    id: "claude-haiku-5-5",
    label: "Haiku 5.5",
    hint: "제일 싸고 빠름",
    price: { input: 0.1, output: 0.5, longThreshold: 100_000, longInput: 0.5, longOutput: 2.5 },
    contextCap: 64_000,
    contextOptions: [32_000, 64_000, 80_000, 1_000_000],
    maxOutput: 128_000,
    effort: "medium",
  },
  {
    id: "claude-sonnet-5-6",
    label: "Sonnet 5.6",
    hint: "균형",
    price: { input: 2, output: 10, cacheRead: 0.05 },
    contextCap: 64_000,
    contextOptions: [32_000, 64_000, 128_000, 400_000, 1_000_000],
    maxOutput: 128_000,
    effort: "medium",
  },
  {
    id: "claude-opus-5-6",
    label: "Opus 5.6",
    hint: "똑똑함 · 비쌈 (데이터 30일 보관이 필요한 모델)",
    price: { input: 4, output: 20, cacheRead: 0.05 },
    contextCap: 32_000,
    contextOptions: [32_000, 64_000, 128_000, 400_000, 1_000_000],
    maxOutput: 128_000,
    effort: "medium",
  },
  {
    id: "claude-fable-5-2",
    label: "Fable 5.2",
    hint: "가장 똑똑함 · 가장 비쌈 (데이터 30일 보관이 필요한 모델)",
    price: { input: 8, output: 40, cacheRead: 0.025 },
    contextCap: 32_000,
    contextOptions: [32_000, 64_000, 128_000, 400_000, 1_000_000],
    maxOutput: 128_000,
    effort: "high",
  },
  {
    id: "claude-sonnet-5-5",
    label: "Sonnet 5.5",
    hint: "이전 Sonnet",
    price: { input: 2, output: 10, cacheRead: 0.05 },
    contextCap: 64_000,
    contextOptions: [32_000, 64_000, 128_000, 400_000, 1_000_000],
    maxOutput: 128_000,
    effort: "high",
  },
  {
    id: "claude-opus-5-5",
    label: "Opus 5.5",
    hint: "이전 Opus",
    price: { input: 4, output: 20, cacheRead: 0.05 },
    contextCap: 32_000,
    contextOptions: [32_000, 64_000, 128_000, 400_000, 1_000_000],
    maxOutput: 128_000,
    effort: "medium",
  },
];

export const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS[0].id;

/** 위 목록엔 없지만 API 가 아직 내주는 이전 모델의 가격(2026-12 가격표) */
const OLDER_PRICES: Record<string, ClaudePrice> = {
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.025 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-mythos-5-2": { input: 8, output: 40, cacheRead: 0.025 },
  "claude-mythos-5-1": { input: 10, output: 50, cacheRead: 0.025 },
  "claude-mythos-5": { input: 10, output: 50 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
};

/** Models API(GET /v1/models)에서 받아 둔 모델 하나. 앱이 쓰는 칸만 남긴다 */
export interface DiscoveredModel {
  id: string;
  name: string;
  /** 계열(opus·sonnet…). API 가 모르면 null */
  line: string | null;
  createdAt: string;
  maxInput: number | null;
  maxOutput: number | null;
  efforts: Effort[];
}

const DISCOVERED_KEY = "nekodesk_claude_models";
const CONTEXT_STEPS = [32_000, 64_000, 128_000, 400_000, 1_000_000] as const;
/** id 가 그 계열의 것인가. 가격 표는 id 로만 적혀 있어서, 표 안에서만 이름으로 가른다 */
const inLine = (id: string, line: string | null) => !!line && id.startsWith(`claude-${line}-`);

/** 값을 모르는 모델: 같은 계열에서 가장 비싼 값(계열도 모르면 전체에서). 싸게 잡으면 예산 상한이 늦게 걸린다 */
function guessPrice(line: string | null): ClaudePrice {
  const all = [...CLAUDE_MODELS.map((m) => [m.id, m.price] as const), ...Object.entries(OLDER_PRICES)];
  const same = all.filter(([id]) => inLine(id, line));
  const { input, output } = (same.length ? same : all).map(([, p]) => p).reduce((a, b) => (b.output > a.output ? b : a));
  return { input, output, estimated: true };
}

function describe(d: DiscoveredModel): ClaudeModel {
  const known = CLAUDE_MODELS.find((m) => m.id === d.id);
  const max = d.maxInput ?? 200_000;
  const steps = (known?.contextOptions ?? CONTEXT_STEPS).filter((n) => n <= max);
  const kin = CLAUDE_MODELS.find((m) => inLine(m.id, d.line));
  const old = OLDER_PRICES[d.id];
  return {
    id: d.id,
    label: known?.label ?? d.name.replace(/^Claude\s+/, ""),
    hint: known?.hint ?? (old ? "이전 모델" : "새 모델"),
    price: known?.price ?? old ?? guessPrice(d.line),
    contextCap: known?.contextCap ?? 32_000,
    contextOptions: steps.length ? steps : [32_000],
    maxOutput: d.maxOutput ?? known?.maxOutput ?? 64_000,
    effort: known?.effort ?? (old ? "high" : kin?.effort ?? "medium"),
    efforts: d.efforts,
  };
}

function readDiscovered(): DiscoveredModel[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISCOVERED_KEY) ?? "null") as unknown;
    return Array.isArray(v) ? (v as DiscoveredModel[]).filter((m) => typeof m?.id === "string" && typeof m.name === "string" && Array.isArray(m.efforts)) : [];
  } catch {
    return [];
  }
}

let available: readonly ClaudeModel[] | null = null;
const listeners = new Set<() => void>();

/** 설정에서 고를 수 있는 모델: API 에서 받아 둔 목록, 아직 못 받았으면 앱이 아는 목록 */
export function availableModels(): readonly ClaudeModel[] {
  if (!available) {
    const got = readDiscovered();
    available = got.length ? got.map(describe) : CLAUDE_MODELS;
  }
  return available;
}

/** API 에서 받은 목록으로 바꾸고 이 기기에 적어 둔다(다음에 켤 때 받기 전에도 쓴다) */
export function setDiscoveredModels(list: DiscoveredModel[]): void {
  if (!list.length) return;
  try { localStorage.setItem(DISCOVERED_KEY, JSON.stringify(list)); } catch { /* 이번 실행에만 */ }
  available = list.map(describe);
  listeners.forEach((f) => f());
}

export function onModelsChanged(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** 내장 웹 검색 1회 값. 토큰값과 따로 붙는다($10 / 1,000회, platform.claude.com 웹 검색 툴 문서). */
export const WEB_SEARCH_USD = 0.01;

/**
 * 내장 웹 검색을 돌리는 모델. 메인 대화 모델과 상관없이 가장 싼 Haiku 로 고정한다.
 * 검색 결과는 통째로 입력 토큰이 돼 한 번에 수만 토큰이 되기도 한다 — Opus 로 돌리면 검색
 * 한 번에 수십 센트다. 찾아 읽고 정리하는 일이라 Haiku 로 충분하고, 판단은 메인 모델이 한다.
 */
export const WEB_SEARCH_MODEL = "claude-haiku-5-5";


export function isClaudeUrl(url: string | null | undefined): boolean {
  return !!url && url.startsWith(CLAUDE_URL_PREFIX);
}

export function claudeUrl(model: string): string {
  return `${CLAUDE_URL_PREFIX}${model}`;
}

/** claude://claude-haiku-5-5 → claude-haiku-5-5. Claude 주소가 아니면 null. */
export function claudeModelOf(url: string | null | undefined): string | null {
  if (!isClaudeUrl(url)) return null;
  const id = url!.slice(CLAUDE_URL_PREFIX.length).trim();
  return id || DEFAULT_CLAUDE_MODEL;
}

export function findClaudeModel(id: string): ClaudeModel | undefined {
  return availableModels().find((m) => m.id === id) ?? CLAUDE_MODELS.find((m) => m.id === id);
}

/**
 * 그 모델로 네코에게 알려줄 컨텍스트 길이. `chosen` 은 설정에서 고른 값 — 그 모델의 선택지에 없으면
 * 기본값을 쓴다. 모르는 모델은 가장 작은 기본 창으로 친다(비싸게 잡는다).
 */
export function claudeContextCap(id: string, chosen?: number): number {
  const m = findClaudeModel(id);
  if (!m) return Math.min(...CLAUDE_MODELS.map((x) => x.contextCap));
  return chosen !== undefined && m.contextOptions.includes(chosen) ? chosen : m.contextCap;
}

/** 창을 가득 채운 요청 한 번의 입력값(캐시 없이 전부 제값일 때, USD). 설정의 값 안내용. */
export function fullRequestUsd(id: string, context: number): number {
  const p = findClaudeModel(id)?.price;
  if (!p) return 0;
  const rate = p.longThreshold !== undefined && context > p.longThreshold ? p.longInput ?? p.input : p.input;
  return (context * rate) / 1_000_000;
}

/**
 * 이 주소로 보낼 수 있는 max_tokens 의 천장. 로컬 서버는 정해진 천장이 없어 null.
 * 모르는 Claude 모델은 가장 낮은 천장으로 친다.
 */
export function maxOutputTokensFor(url: string | null | undefined): number | null {
  const id = claudeModelOf(url);
  if (!id) return null;
  return findClaudeModel(id)?.maxOutput ?? Math.min(...CLAUDE_MODELS.map((m) => m.maxOutput));
}

export function claudeLabel(id: string): string {
  return `Claude ${findClaudeModel(id)?.label ?? id}`;
}

/**
 * 요청 한 건의 비용(USD). 목록에 없는 모델은 가장 비싼 값으로 친다 — 모르는 걸 싸게
 * 잡으면 예산 상한이 늦게 걸린다.
 */
export function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const p = findClaudeModel(model)?.price ?? guessPrice(null);
  const long = p.longThreshold !== undefined && promptTokens > p.longThreshold;
  const inRate = long ? p.longInput ?? p.input : p.input;
  const outRate = long ? p.longOutput ?? p.output : p.output;
  return (promptTokens * inRate + completionTokens * outRate) / 1_000_000;
}
