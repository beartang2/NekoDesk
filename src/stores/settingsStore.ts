import { create } from "zustand";
import { newsApi, secretsApi, settingsApi } from "../api/tauri";
import { claudeContextCap, isClaudeUrl, maxOutputTokensFor } from "../lib/claude-models";
import { serverSeesImages } from "../lib/image/imageBlock";

/**
 * LLM 관련 설정 스토어 (llm_url / gen_params / system_prompt / user_profile).
 *
 * 예전엔 llm-client 가 hot path 에서 localStorage 를 직접 읽고(getLlmUrl,
 * loadGenParams, profile, systemPrompt) SettingsModal 이 각자 useState + localStorage
 * 로 써서 흩어져 있었다. 단일 스토어로 모은다.
 *
 * localStorage 키/포맷은 기존 그대로 → 마이그레이션 0. 순환참조를 피하려 기본값을
 * 여기서 자체 정의한다(llm-client 를 import 하지 않음). system_prompt/user_profile 은
 * 미설정 시 null 로 두고, 읽는 쪽(llm-client)이 자기 기본값을 적용한다.
 */

export const DEFAULT_LLM_URL = "http://127.0.0.1:8803";

export interface GenParams {
  max_tokens_agent: number;
  max_tokens_chat: number;
}
export const DEFAULT_GEN_PARAMS: GenParams = {
  max_tokens_agent: 2048,
  max_tokens_chat: 512,
};

/**
 * 툴 호출 방식.
 *  - native: 서버의 `tools` 파라미터 (한 턴에 여러 툴, 파싱은 서버가 담당)
 *  - json:   GBNF grammar 로 JSON 한 덩이를 강제하는 예전 방식 (턴당 툴 1개)
 *  - auto:   native 로 시도하고, 서버가 거부하면 이 세션 동안 json 으로 강등
 *
 * `--jinja` 없이 뜬 llama-server 나 툴 템플릿이 없는 모델은 `tools` 를 거부한다.
 * auto 가 기본이라 사용자가 서버 옵션을 몰라도 동작한다.
 */
export type ToolMode = "auto" | "native" | "json";
export const DEFAULT_TOOL_MODE: ToolMode = "auto";

/** 그림 그리기 서비스. 키는 비밀이라 여기 말고 DB settings 에 둔다(백엔드가 읽는다). */
export type ImageProvider = "off" | "cloudflare" | "google";
export interface ImageGenSettings {
  provider: ImageProvider;
  cfModel: string;
  googleModel: string;
}
export const DEFAULT_IMAGE_GEN: ImageGenSettings = {
  provider: "off",
  cfModel: "@cf/black-forest-labs/flux-1-schnell",
  googleModel: "gemini-3.1-flash-image",
};

const K = {
  llmUrl: "nekodesk_llm_url",
  genParams: "nekodesk_gen_params",
  systemPrompt: "nekodesk_system_prompt",
  nekoName: "nekodesk_neko_name",
  userProfile: "nekodesk_user_profile",
  toolMode: "nekodesk_tool_mode",
  imageGen: "nekodesk_image_gen",
  weatherLocation: "nekodesk_weather_location",
  claudeContext: "nekodesk_claude_context",
  autoCompact: "nekodesk_auto_compact",
  sessionRetention: "nekodesk_session_retention",
  memoryCap: "nekodesk_memory_cap",
  nekoWallpaper: "nekodesk_neko_wallpaper",
} as const;

/**
 * 다른 기기와 같이 쓰는 설정(docs/neko-sync.md §2.2). localStorage 는 켤 때 바로 쓰는 캐시로 두고, 바꿀 때 settings DB
 * 에도 적는다 — 동기화는 DB 를 본다. 켤 때·다른 기기에서 바뀌었을 때 hydrateSyncedSettings 가 DB 값으로 덮는다.
 * 사용자가 쓴 글(PRIVATE: 성격 글·사용자 프로필)은 localStorage 에 두지 않고 DB(암호화)에만 둔다 — localStorage 는 암호화되지
 * 않은 웹뷰 파일이다(docs/neko-data-security.md §2.2). 창이 뜰 때 DB 에서 읽고(loadPrivate), 옛 버전이 남긴 값은 DB 로 옮긴 뒤 지운다.
 * DB 키 목록은 Rust db::SYNCED_SETTINGS 와 같아야 한다. 빈 글은 없음(null)이다.
 */
const SYNCED = {
  nekoName: "neko_name",
  systemPrompt: "neko_persona",
  userProfile: "user_profile",
  sessionRetention: "session_retention",
  // 0.1.30(사용자: 벽지가 맥이랑 다르다) — 벽지·기억 상한도 맥·폰 같이(마이그레이션 15). 같이 맞추던 "쉴 때 정리하기"(memory_tidy)는
  // 스위치를 없애 더 읽지도 쓰지도 않는다(늘 켬, docs/neko-about-page.md §4) — DB 키는 옛 버전끼리 계속 맞춘다(Rust SYNCED_SETTINGS 그대로)
  nekoWallpaper: "neko_wallpaper",
  memoryCap: "memory_cap",
  // 0.1.33(사용자: 같은 세션인데 폰 64k·맥 128k 라 밥 게이지가 다르다) — Claude 모델별 컨텍스트 크기(마이그레이션 17). 로컬 모델의
  // 컨텍스트(서버가 알려 주는 값)는 기기 환경이라 안 맞춘다
  claudeContext: "claude_context",
} as const;
type SyncedField = keyof typeof SYNCED;
const PRIVATE = ["systemPrompt", "userProfile"] as const;
const isPrivate = (f: SyncedField): f is (typeof PRIVATE)[number] => (PRIVATE as readonly string[]).includes(f);
const mirror = (field: SyncedField, value: string | null) => void settingsApi.set(SYNCED[field], value ?? "").catch(() => {});

/** 오래된 대화를 지우는 기준(일). 0 이면 끔 */
export type SessionRetention = 0 | 30 | 90;
/** 방·거실 벽지(neko/Wallpaper.tsx). 맥·폰 같이(SYNCED, 0.1.30) */
export type NekoWallpaper = "plain" | "panel" | "twotone" | "wainscot";
const WALLPAPERS: readonly NekoWallpaper[] = ["plain", "panel", "twotone", "wainscot"];
/** 벽지: 없어진 '아치'(0.1.24 에 몰딩 판넬로 바꿈, 사용자)는 몰딩 판넬로 읽고 그 값으로 다시 적는다 */
function loadWallpaper(): NekoWallpaper {
  const raw = localStorage.getItem(K.nekoWallpaper);
  if (raw === "arch") { try { localStorage.setItem(K.nekoWallpaper, "wainscot"); } catch { /* 못 적어도 이번엔 몰딩 판넬 */ } return "wainscot"; }
  return wallpaperOf(raw);
}
/** 받은 값(다른 기기·옛 값) → 벽지. 모르면 무늬 없음, 없어진 아치는 몰딩 판넬 */
const wallpaperOf = (raw: string | null): NekoWallpaper => (raw === "arch" ? "wainscot" : WALLPAPERS.find((v) => v === raw) ?? "plain");
const toRetention = (raw: string | null): SessionRetention => (raw === "0" ? 0 : raw === "90" ? 90 : 30);
function loadSessionRetention(): SessionRetention {
  return toRetention(localStorage.getItem(K.sessionRetention));
}

/** 글 → 모델별 컨텍스트 크기. 망가진 값·숫자 아닌 칸은 버린다(다른 기기에서 온 글도 이걸 거친다) */
function contextMapOf(raw: string | null): Record<string, number> {
  try {
    const p = JSON.parse(raw ?? "{}") as unknown;
    if (!p || typeof p !== "object" || Array.isArray(p)) return {};
    return Object.fromEntries(Object.entries(p).filter(([, n]) => Number.isInteger(n) && (n as number) > 0)) as Record<string, number>;
  } catch {
    return {};
  }
}
const loadClaudeContext = () => contextMapOf(localStorage.getItem(K.claudeContext));

function loadToolMode(): ToolMode {
  const raw = localStorage.getItem(K.toolMode);
  return raw === "native" || raw === "json" || raw === "auto" ? raw : DEFAULT_TOOL_MODE;
}

function loadImageGen(): ImageGenSettings {
  try {
    const raw = localStorage.getItem(K.imageGen);
    return raw ? { ...DEFAULT_IMAGE_GEN, ...JSON.parse(raw) } : { ...DEFAULT_IMAGE_GEN };
  } catch {
    return { ...DEFAULT_IMAGE_GEN };
  }
}

/**
 * 지금 주소가 받는 천장 안으로 맞춘다. 설정의 최대 응답 토큰은 프로필마다 따로가 아니라
 * 하나라서, 로컬에서 131072 로 쓰다가 Claude(128K)로 바꾸면 그대로 400 이 난다. 프로필을
 * 바꿀 때와 값을 고칠 때 둘 다 여기를 지나므로 천장을 넘는 값은 아예 저장되지 않는다.
 */
export function fitGenParams(p: GenParams, url: string): GenParams {
  const cap = maxOutputTokensFor(url);
  if (cap === null || (p.max_tokens_agent <= cap && p.max_tokens_chat <= cap)) return p;
  return { max_tokens_agent: Math.min(p.max_tokens_agent, cap), max_tokens_chat: Math.min(p.max_tokens_chat, cap) };
}

function loadGen(): GenParams {
  try {
    const raw = localStorage.getItem(K.genParams);
    return raw ? { ...DEFAULT_GEN_PARAMS, ...JSON.parse(raw) } : { ...DEFAULT_GEN_PARAMS };
  } catch {
    return { ...DEFAULT_GEN_PARAMS };
  }
}

interface SettingsStore {
  llmUrl: string;
  genParams: GenParams;
  systemPrompt: string | null; // null = 읽는 쪽 기본값 사용
  /** 사용자가 지어 준 이름. 입력창 그대로라 비어 있을 수 있다 — 쓸 땐 nekoNameOf. */
  nekoName: string;
  userProfile: string | null;
  toolMode: ToolMode;
  imageGen: ImageGenSettings;
  /** 고양이 옆에 띄울 날씨의 지역. 빈 문자열이면 숨긴다. */
  weatherLocation: string;
  /** Claude 모델별로 고른 컨텍스트 길이(모델 id → 토큰). 없으면 모델 기본값. */
  claudeContext: Record<string, number>;
  /** 대화가 예산에 차 가면 앞 대화를 혼자 요약한다(useAgentLoop.autoCompact). */
  autoCompact: boolean;
  /** 마지막으로 쓴 지 이만큼(일) 지난 대화를 켤 때 지운다(sessionStore.pruneOldSessions). 0 이면 끔 */
  sessionRetention: SessionRetention;
  /** 보이는 기억 상한(기억 잊기, 0.1.29). 넘으면 쉴 때 오래 안 쓴 것부터 하루 5개씩 잊는다(neko/memoryTidy.ts → db::memories::forget) */
  memoryCap: number;
  nekoWallpaper: NekoWallpaper;
  /** 뉴스를 올릴 사용자 사이트 주소(docs/neko-news.md §5). 토큰과 같은 키체인 묶음에서 읽는다(refreshNews). 영속화하지 않는다 */
  newsSite: string;
  /** 뉴스 토큰을 키체인에 넣어 뒀는가(값은 화면에 안 온다 — refreshNews). 영속화하지 않는다 */
  newsToken: boolean;
  /** auto 모드에서 서버가 `tools` 를 거부해 json 으로 내려앉았다. 영속화하지 않는다. */
  nativeToolsDegraded: boolean;
  /** 지금 서버가 알려 준 모델 파라미터 수(llm-client fetchLoadedModel). 안 알려 주면 null. 영속화하지 않는다 */
  modelParams: number | null;
  setLlmUrl: (url: string) => void;
  setGenParams: (p: GenParams) => void;
  /** null 이면 삭제(기본값으로 복귀). */
  setSystemPrompt: (v: string | null) => void;
  setNekoName: (v: string) => void;
  setUserProfile: (v: string | null) => void;
  setToolMode: (m: ToolMode) => void;
  setImageGen: (p: ImageGenSettings) => void;
  setWeatherLocation: (v: string) => void;
  setClaudeContext: (model: string, tokens: number) => void;
  setAutoCompact: (on: boolean) => void;
  setSessionRetention: (days: SessionRetention) => void;
  setMemoryCap: (n: number) => void;
  setNekoWallpaper: (v: NekoWallpaper) => void;
  setNativeToolsDegraded: (v: boolean) => void;
}

const initialUrl = localStorage.getItem(K.llmUrl) ?? DEFAULT_LLM_URL;

/** 기억 상한 기본값과 범위(사용자가 바꾼다 — 설정의 기억 칸) */
export const MEMORY_CAP = { default: 300, min: 50, max: 2000 } as const;
export function memoryCapOf(raw: string | null): number {
  const n = Math.round(Number(raw));
  return raw !== null && Number.isFinite(n) && n > 0 ? Math.min(MEMORY_CAP.max, Math.max(MEMORY_CAP.min, n)) : MEMORY_CAP.default;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  llmUrl: initialUrl,
  genParams: fitGenParams(loadGen(), initialUrl),
  systemPrompt: null,
  nekoName: localStorage.getItem(K.nekoName) ?? "",
  userProfile: null,
  toolMode: loadToolMode(),
  imageGen: loadImageGen(),
  weatherLocation: localStorage.getItem(K.weatherLocation) ?? "Seoul",
  nekoWallpaper: loadWallpaper(),
  claudeContext: loadClaudeContext(),
  autoCompact: localStorage.getItem(K.autoCompact) !== "off",
  sessionRetention: loadSessionRetention(),
  memoryCap: memoryCapOf(localStorage.getItem(K.memoryCap)),
  newsSite: "",
  newsToken: false,
  nativeToolsDegraded: false,
  modelParams: null,

  setLlmUrl: (url) => {
    localStorage.setItem(K.llmUrl, url);
    const genParams = fitGenParams(get().genParams, url);
    if (genParams !== get().genParams) localStorage.setItem(K.genParams, JSON.stringify(genParams));
    // 다른 서버면 알려 줄 때까지 작은 모델로 본다
    set({ llmUrl: url, genParams, ...(url === get().llmUrl ? {} : { modelParams: null }) });
  },
  setGenParams: (p) => {
    const genParams = fitGenParams(p, get().llmUrl);
    localStorage.setItem(K.genParams, JSON.stringify(genParams));
    set({ genParams });
  },
  setSystemPrompt: (v) => {
    set({ systemPrompt: v });
    mirror("systemPrompt", v);
  },
  setNekoName: (v) => {
    localStorage.setItem(K.nekoName, v);
    set({ nekoName: v });
    mirror("nekoName", v);
  },
  setUserProfile: (v) => {
    set({ userProfile: v });
    mirror("userProfile", v);
  },
  setToolMode: (m) => {
    localStorage.setItem(K.toolMode, m);
    // 사용자가 직접 모드를 고르면 이전 강등 기록은 무효 — 새 설정으로 다시 시도한다.
    set({ toolMode: m, nativeToolsDegraded: false });
  },
  setImageGen: (p) => {
    localStorage.setItem(K.imageGen, JSON.stringify(p));
    set({ imageGen: p });
  },
  setWeatherLocation: (v) => {
    localStorage.setItem(K.weatherLocation, v);
    set({ weatherLocation: v });
  },
  setNekoWallpaper: (v) => {
    localStorage.setItem(K.nekoWallpaper, v);
    set({ nekoWallpaper: v });
    mirror("nekoWallpaper", v);
  },
  setClaudeContext: (model, tokens) => {
    const claudeContext = { ...get().claudeContext, [model]: tokens };
    localStorage.setItem(K.claudeContext, JSON.stringify(claudeContext));
    set({ claudeContext });
    mirror("claudeContext", JSON.stringify(claudeContext));
  },
  setAutoCompact: (on) => {
    localStorage.setItem(K.autoCompact, on ? "on" : "off");
    set({ autoCompact: on });
  },
  setSessionRetention: (days) => {
    localStorage.setItem(K.sessionRetention, String(days));
    set({ sessionRetention: days });
    mirror("sessionRetention", String(days));
  },
  setMemoryCap: (n) => {
    const v = memoryCapOf(String(n));
    localStorage.setItem(K.memoryCap, String(v));
    set({ memoryCap: v });
    mirror("memoryCap", String(v));
  },
  setNativeToolsDegraded: (v) => set({ nativeToolsDegraded: v }),
}));

/** 뉴스 사이트 주소와 토큰이 있는지 다시 읽는다(켤 때, 설정에서 바꿀 때) */
export const refreshNews = (): Promise<void> =>
  Promise.all([newsApi.site(), secretsApi.has("news_token")]).then(
    ([newsSite, newsToken]) => useSettingsStore.setState({ newsSite, newsToken }),
    () => {},
  );

/** 벽지·기억 상한: 받은 글 → 이 기기 localStorage 글(알 수 없는 값은 기본으로) */
const SYNCED_LOCAL = {
  nekoWallpaper: (v: string) => wallpaperOf(v),
  memoryCap: (v: string) => String(memoryCapOf(v)),
} as const;
/** localStorage 글 → 스토어 값 */
function fromLocal(field: keyof typeof SYNCED_LOCAL, raw: string | null): Partial<SettingsStore> {
  if (field === "nekoWallpaper") return { nekoWallpaper: wallpaperOf(raw) };
  return { memoryCap: memoryCapOf(raw) };
}

/**
 * 다른 창(맥 선물함 등)은 스토어를 따로 가진다. 메인 창이 벽지·기억 상한을 바꾸거나 다른 기기 값을 받으면 localStorage 가
 * 바뀌니(같은 앱이라 창끼리 같이 쓴다) 그 알림(storage)으로 다시 읽는다. 알림이 안 오는 웹뷰면 그 창을 다시 열 때 맞는다
 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    for (const field of Object.keys(SYNCED_LOCAL) as (keyof typeof SYNCED_LOCAL)[]) {
      if (e.key === K[field]) useSettingsStore.setState(fromLocal(field, e.newValue));
    }
    if (e.key === K.claudeContext) useSettingsStore.setState({ claudeContext: contextMapOf(e.newValue) });
  });
}

/**
 * 같이 쓰는 설정을 DB 값으로 덮는다(DB 에 다시 적지 않는다). DB 에 없으면(처음) 사용자가 정해 둔 localStorage 값을
 * 옮긴다 — 정한 적 없는 기본값은 안 옮겨서, 새로 짝 맞춘 기기가 다른 기기의 값을 기본값으로 덮지 않는다.
 */
export async function hydrateSyncedSettings(): Promise<void> {
  for (const field of Object.keys(SYNCED) as SyncedField[]) {
    const v = await settingsApi.get(SYNCED[field]).catch(() => undefined);
    if (v === undefined) continue;
    const local = localStorage.getItem(K[field]);
    if (isPrivate(field)) {
      // 옛 버전이 localStorage 에 둔 글: DB 가 비었으면 DB 로 옮기고(적힌 뒤에만) 지운다
      if (v === null && local !== null && !(await settingsApi.set(SYNCED[field], local).then(() => true, () => false))) continue;
      localStorage.removeItem(K[field]);
      useSettingsStore.setState({ [field]: (v ?? local) || null });
      continue;
    }
    if (v === null) {
      if (local !== null) mirror(field, local);
      continue;
    }
    if (field === "sessionRetention") {
      localStorage.setItem(K[field], String(toRetention(v)));
      useSettingsStore.setState({ sessionRetention: toRetention(v) });
    } else if (field === "nekoWallpaper" || field === "memoryCap") {
      // 받은 값은 이 앱이 아는 값으로 맞춰 둔다(다른 기기의 새 벽지·범위 밖 상한 — 그래도 DB 에 다시 적지는 않는다)
      const local = SYNCED_LOCAL[field](v);
      localStorage.setItem(K[field], local);
      useSettingsStore.setState(fromLocal(field, local));
    } else if (field === "claudeContext") {
      // 모델 하나씩 합친다: 같은 모델은 받은 값이 이기고(나중에 쓴 기기), 이 기기에만 있는 모델 값은 남겨 다시 올린다 — 처음 옮길 때
      // 맥은 sonnet·폰은 opus 만 골라 뒀어도 서로 지우지 않게. 받자마자 스토어가 바뀌어 밥 게이지 분모(App)·기록 예산·자동 요약
      // 기준(getModelContextLength)이 새 크기를 쓴다.
      // ponytail: 값 전체에 시각이 하나라, 두 기기가 동기화 사이에 서로 다른 모델을 바꾸면 늦게 쓴 쪽의 옛 값이 다른 모델을 되돌릴 수
      // 있다. 실제로 보이면 모델마다 고친 시각을 싣는다
      const got = contextMapOf(v), merged = { ...loadClaudeContext(), ...got };
      localStorage.setItem(K[field], JSON.stringify(merged));
      useSettingsStore.setState({ claudeContext: merged });
      if (Object.keys(merged).length > Object.keys(got).length) mirror(field, JSON.stringify(merged));
    } else if (field === "nekoName") {
      localStorage.setItem(K[field], v);
      useSettingsStore.setState({ nekoName: v });
    } else {
      if (v) localStorage.setItem(K[field], v);
      else localStorage.removeItem(K[field]);
      useSettingsStore.setState({ [field]: v || null });
    }
  }
}

/** 창이 뜰 때 성격 글·사용자 프로필을 DB 에서 읽는다(메인 창은 hydrateSyncedSettings 도 부른다 — 다른 창도 같은 값을 쓰게) */
async function loadPrivate(): Promise<void> {
  for (const field of PRIVATE) {
    const v = await Promise.resolve().then(() => settingsApi.get(SYNCED[field])).catch(() => null);
    if (v) useSettingsStore.setState({ [field]: v });
  }
}
if (typeof window !== "undefined") void loadPrivate();

export const DEFAULT_NEKO_NAME = "네코";

/** 화면·프롬프트에 쓸 이름. 비었거나 공백뿐이면 "네코". 컴포넌트는 useSettingsStore(nekoNameOf). */
export const nekoNameOf = (s: { nekoName: string }) => s.nekoName.trim() || DEFAULT_NEKO_NAME;

/** 다른 창(빠른 질문)은 스토어를 따로 가진다. 창이 뜰 때 메인 창이 바꾼 이름을 다시 읽는다. */
export const reloadNekoName = () => useSettingsStore.setState({ nekoName: localStorage.getItem(K.nekoName) ?? "" });

/** 그 Claude 모델로 쓸 컨텍스트 길이(설정에서 고른 값, 없으면 기본값). */
export function claudeContextFor(model: string): number {
  return claudeContextCap(model, useSettingsStore.getState().claudeContext[model]);
}

/** 지금 Claude 프로필로 묻고 있는가. Anthropic 에만 있는 것(전송·캐시·예산·내장 검색·문서 만들기)과 기기 밖 개인정보를 가를 때 본다. */
export function isClaudeActive(): boolean {
  return isClaudeUrl(useSettingsStore.getState().llmUrl);
}

/** 이만큼부터 큰 모델(파라미터 수). 4B 는 작고 27B·35B 는 크다 */
export const BIG_MODEL_PARAMS = 20e9;

/**
 * 스스로 판단하게 둘 큰 모델인가(사용자 결정 2026-12-23): Claude 이거나, 서버가 알려 준 파라미터 수가 기준 이상.
 * 네코가 혼자 하는 일·말의 겉모양 가르기·검색 결과 자르기를 가를 때 본다(행동 규칙·루프 안전장치·기억 정리는 Claude 만). 이름으로 짐작하지 않는다 — 서버가 안 알려 주면 작은 모델이다.
 */
export function isBigModel(): boolean {
  return isClaudeActive() || (useSettingsStore.getState().modelParams ?? 0) >= BIG_MODEL_PARAMS;
}

/** 도구가 가져온 그림을 보여 줄 모델인가: Claude 이거나, 그림을 본다고 서버가 알려 준 큰 모델 */
export function canSeeImages(): boolean {
  return isClaudeActive() || (isBigModel() && serverSeesImages(useSettingsStore.getState().llmUrl));
}

/**
 * 뉴스 도구 셋을 모델에게 보일 것인가: Claude 프로필이고 토큰·사이트 주소가 둘 다 있을 때만(docs/neko-news.md §5).
 * 안 쓰는 사용자의 도구 목록·참고 지식 목록이 늘지 않는다.
 */
export function isNewsReady(): boolean {
  return newsReadyOf(useSettingsStore.getState());
}

/** isNewsReady 의 판정. 컴포넌트는 useSettingsStore(newsReadyOf) — 빈 대화 화면의 뉴스 버블 */
export const newsReadyOf = (s: Pick<SettingsStore, "llmUrl" | "newsToken" | "newsSite">): boolean =>
  isClaudeUrl(s.llmUrl) && s.newsToken && s.newsSite.trim() !== "";

/** 이번 호출에 native tool calling 을 쓸 것인가. */
export function shouldUseNativeTools(): boolean {
  const { toolMode, nativeToolsDegraded, llmUrl } = useSettingsStore.getState();
  // json 모드는 llama.cpp 의 GBNF grammar 로 출력을 묶는 방식이라 Claude 에선 성립하지 않는다.
  // Claude 는 툴 호출을 기본으로 지원하므로 설정과 무관하게 native 로 간다.
  if (isClaudeUrl(llmUrl)) return true;
  if (toolMode === "json") return false;
  if (toolMode === "native") return true;
  return !nativeToolsDegraded;
}
