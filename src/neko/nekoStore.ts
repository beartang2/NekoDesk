import { create } from "zustand";
import { IS_PHONE } from "../lib/platform";
import { settingsApi } from "../api/tauri";
import type { NekoAppearance, NekoPattern } from "./engine/neko-engine";

/**
 * 네코 외형·자리 스토어. 예전 catStore(스프라이트 variantId 하나)를 대신한다.
 *
 * - 외형: 털 색·무늬(+씨앗)·눈·털 길이·귀·꼬리·체형·다리·말랑함, 픽셀 모드(도트로 그리기)와 그 도트 크기
 * - 자리: 사이드바 패널(기본) / 채팅 바 아래 띠 / 모니터 화면(docs/neko-screen-mode.md), 각 자리의 높이·크기
 *
 * 저장은 RPG 처럼 Tauri settings DB(`neko_appearance`, `neko_stage`). 브라우저 개발 모드처럼
 * invoke 가 없으면 localStorage 만 쓴다. 첫 화면이 깜빡이지 않게 localStorage 를 먼저 읽고,
 * DB 값이 오면 덮는다. 예전 `nekodesk_cat_variant` 는 처음 한 번 옮겨 온다(설계 §8).
 */

export type NekoPlacement = "sidebar" | "dock" | "screen";
export interface NekoStageSettings {
  placement: NekoPlacement;
  /** 사이드바 패널 무대 높이(px) */
  sidebarH: number;
  /** 채팅 바 아래 띠 높이(px) */
  dockH: number;
  /** 모니터 화면 자리의 고양이 크기(엔진 배율 S). 0.8 이면 몸길이 약 80pt */
  screenScale: number;
  /** 모니터 화면 자리: 모든 창 위에 둔다(끄면 모든 창 아래, 바탕화면 아이콘 위) */
  screenOnTop: boolean;
  /** 모니터 화면 자리의 최대 프레임. 30 은 배터리를 아끼고 60 은 앱 안 네코처럼 부드럽다 */
  screenFps: 30 | 60;
}

export const SIDEBAR_H = { min: 150, max: 320, def: 200 } as const;
export const DOCK_H = { min: 120, max: 240, def: 170 } as const;
export const SCREEN_SCALE = { min: 0.55, max: 1.4, def: 0.8 } as const;

export const DEFAULT_APPEARANCE: NekoAppearance = {
  coat: "cream",
  color: "#c8a27a",
  alt: "auto",
  altColor: "#c8a27a",
  patterns: [],
  seed: 7,
  eye: "yellow",
  eyeColor: "#f2cd3a",
  nose: "pink",
  noseColor: "#ec849e",
  fur: "short",
  ear: "pointy",
  tail: "long",
  build: "normal",
  legs: "normal",
  soft: 0.6,
  pixel: false,
  pixelSize: "normal",
};

const APPEARANCE_KEY = "neko_appearance";
const STAGE_KEY = "neko_stage";
const LEGACY_VARIANT_KEY = "nekodesk_cat_variant";

/** 예전 스프라이트 색 → v26 외형. 브라운은 치즈 + 줄무늬(브라운 태비), 화이트는 '하양' 털 색. */
export function migrateVariant(id: string | null): Partial<NekoAppearance> | null {
  const map: Record<string, Partial<NekoAppearance>> = {
    // 마지막 스프라이트 털색들
    cheese: { coat: "cheese", patterns: ["tabby", "white"] },
    tabby: { coat: "gray", patterns: ["tabby", "white"] },
    tuxedo: { coat: "black", patterns: ["white"], eye: "yellow" },
    calico: { coat: "cheese", patterns: ["calico"] },
    siamese: { coat: "cream", patterns: ["point"], eye: "blue" },
    russianblue: { coat: "gray", eye: "green" },
    // 그 전 스프라이트 색
    cream: { coat: "cream" },
    orange: { coat: "cheese" },
    gray: { coat: "gray" },
    white: { coat: "white" },
    brown: { coat: "cheese", patterns: ["tabby"] },
  };
  const m = id ? map[id] : undefined;
  return m ? { patterns: [], ...m } : null;
}


const clampH = (v: number, r: { min: number; max: number }) => Math.round(Math.min(r.max, Math.max(r.min, v)));

/** 저장된 값을 믿지 않고 모양을 맞춘다(알 수 없는 값은 기본값). */
export function normalizeAppearance(raw: unknown): NekoAppearance {
  const a = (raw && typeof raw === "object" ? raw : {}) as Partial<NekoAppearance>;
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  const d = DEFAULT_APPEARANCE;
  const hex = (v: unknown, def: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
  return {
    coat: pick(a.coat, ["black", "cheese", "gray", "cream", "white", "custom"] as const, d.coat),
    color: hex(a.color, d.color),
    // 삼색의 다른 한 색: 모르는 값·옛 외형은 자동(지금 규칙)
    alt: pick(a.alt, ["auto", "black", "cheese", "gray", "cream", "white", "custom"] as const, "auto"),
    altColor: hex(a.altColor, d.color),
    patterns: Array.isArray(a.patterns)
      ? [...new Set(a.patterns.filter((p): p is NekoPattern => ["white", "calico", "tabby", "point"].includes(p as string)))]
      : [],
    seed: Number.isFinite(a.seed) ? (a.seed as number) >>> 0 : d.seed,
    // 눈: 기본 넷 또는 직접 고른 색(털 색 custom 과 같은 구조 — eyeColor 는 #rrggbb 검증, 아니면 기본). 모르는 값은 노랑
    eye: pick(a.eye, ["yellow", "white", "green", "blue", "custom"] as const, d.eye),
    eyeColor: hex(a.eyeColor, d.eyeColor!),
    // 코 색: 복셀 네코만 그린다. 꾸미기 창에는 복셀이 앱에 들어올 때 고르는 칸을 둔다(2D 네코에는 코가 없어 눌러도 안 바뀐다)
    nose: pick(a.nose, ["fur", "pink", "dark", "custom"] as const, "pink"),
    noseColor: hex(a.noseColor, d.noseColor!),
    fur: pick(a.fur, ["short", "medium", "long"] as const, d.fur),
    ear: pick(a.ear, ["pointy", "round", "fold"] as const, d.ear),
    tail: pick(a.tail, ["long", "fluffy", "bob"] as const, d.tail),
    build: pick(a.build, ["slim", "normal", "chubby"] as const, d.build),
    legs: pick(a.legs, ["short", "normal", "long"] as const, d.legs),
    soft: Number.isFinite(a.soft) ? Math.min(1, Math.max(0, a.soft as number)) : d.soft,
    // 픽셀 모드(docs/neko-pixel-mode.md): 외형과 같이 저장돼 맥·폰이 같이 쓰고, 마당 창·꾸미기 미리보기까지 따로 잇지 않아도 따라온다
    pixel: a.pixel === true,
    pixelSize: pick(a.pixelSize, ["small", "normal", "large"] as const, "normal"),
  };
}

export function normalizeStage(raw: unknown): NekoStageSettings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<NekoStageSettings>;
  return {
    // 폰: 방(대화 목록 안)·거실(대화 창 위 띠) 둘. 마당(모니터 화면)은 없고, 처음엔 거실이다
    placement: IS_PHONE
      ? (s.placement === "sidebar" ? "sidebar" : "dock")
      : s.placement === "dock" || s.placement === "screen" ? s.placement : "sidebar",
    sidebarH: clampH(Number.isFinite(s.sidebarH) ? (s.sidebarH as number) : SIDEBAR_H.def, SIDEBAR_H),
    dockH: clampH(Number.isFinite(s.dockH) ? (s.dockH as number) : IS_PHONE ? DOCK_H.min : DOCK_H.def, DOCK_H),
    screenScale: clampScale(Number.isFinite(s.screenScale) ? (s.screenScale as number) : SCREEN_SCALE.def),
    screenOnTop: s.screenOnTop !== false,
    // 기본 30(CPU, docs/neko-perf.md §3 #4). 60 을 저장해 둔 사용자는 그대로(직접 고른 값)
    screenFps: s.screenFps === 60 ? 60 : 30,
  };
}

/** 픽셀 모드의 도트 크기 이름(끄면 null). 선물·가구를 그리는 쪽이 네코와 같은 도트 크기를 쓰려고 읽는다 */
export const pixelOf = (a: NekoAppearance): "small" | "normal" | "large" | null => (a.pixel ? a.pixelSize ?? "normal" : null);

const clampScale = (v: number) => Math.round(Math.min(SCREEN_SCALE.max, Math.max(SCREEN_SCALE.min, v)) * 100) / 100;

function readLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

// 색 고르기 창을 끌 때처럼 값이 연달아 바뀌면 마지막 값만 0.25초 뒤에 한 번 저장한다
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function save(key: string, value: unknown) {
  const prev = saveTimers.get(key);
  if (prev) clearTimeout(prev);
  saveTimers.set(key, setTimeout(() => {
    saveTimers.delete(key);
    const raw = JSON.stringify(value);
    try { localStorage.setItem(key, raw); } catch { /* 저장 공간 없음 등 — 무시 */ }
    settingsApi.set(key, raw).catch(() => {}); // 브라우저 개발 모드엔 Tauri 가 없다
  }, 250));
}

function initialAppearance(): NekoAppearance {
  const local = readLocal<NekoAppearance>(APPEARANCE_KEY);
  if (local) return normalizeAppearance(local);
  let legacy: string | null = null;
  try { legacy = localStorage.getItem(LEGACY_VARIANT_KEY); } catch { /* 무시 */ }
  return normalizeAppearance({ ...DEFAULT_APPEARANCE, ...(migrateVariant(legacy) ?? {}) });
}

/** 이 기기에서 외형을 정한 적이 있나(지금 형식이든 예전 스프라이트 이름이든) */
function hasLocalAppearance(): boolean {
  try {
    return localStorage.getItem(APPEARANCE_KEY) !== null || localStorage.getItem(LEGACY_VARIANT_KEY) !== null;
  } catch {
    return false;
  }
}

/** 이 기기에서 자리를 골랐다(설정·심부름). 맞추기(neko/place)가 듣는다 */
type PlaceChosen = (to: NekoPlacement, from: NekoPlacement) => void;
const placeChosen = new Set<PlaceChosen>();
export function onPlacementChosen(f: PlaceChosen): () => void {
  placeChosen.add(f);
  return () => { placeChosen.delete(f); };
}

/** 이 기기에 저장해 둔 자리(정한 적 없으면 null). 폰 가로 화면이 잠깐 거실로 옮긴 것은 저장하지 않아 여기엔 안 보인다 */
export function savedPlacement(): NekoPlacement | null {
  const s = readLocal<NekoStageSettings>(STAGE_KEY);
  return s ? normalizeStage(s).placement : null;
}

interface NekoStore {
  appearance: NekoAppearance;
  stage: NekoStageSettings;
  /** 폰: 네코가 맥 화면(마당)에 나가 있다 — 자리엔 네코 대신 메모(neko/place). 맥은 늘 false */
  inYard: boolean;
  setAppearance: (patch: Partial<NekoAppearance>) => void;
  /** 무늬를 새로 뽑는다(씨앗만 바뀜) */
  reroll: () => void;
  /** share=false: 다른 기기 자리를 따라 옮길 때(neko/place) — 다시 적지 않는다 */
  setPlacement: (p: NekoPlacement, share?: boolean) => void;
  /** 높이를 바꾼다. persist=false 면 끌고 있는 중(손을 뗄 때 저장) */
  setStageHeight: (which: NekoPlacement, h: number, persist?: boolean) => void;
  /** 모니터 화면 자리 설정(크기·항상 위) */
  setScreen: (patch: Partial<Pick<NekoStageSettings, "screenScale" | "screenOnTop" | "screenFps">>) => void;
  /** DB 값으로 덮기(앱 시작 때 한 번) */
  load: () => Promise<void>;
}

export const useNekoStore = create<NekoStore>((set, get) => ({
  appearance: initialAppearance(),
  stage: normalizeStage(readLocal(STAGE_KEY)),
  inYard: false,
  setAppearance: (patch) => {
    const appearance = normalizeAppearance({ ...get().appearance, ...patch });
    set({ appearance });
    save(APPEARANCE_KEY, appearance);
  },
  reroll: () => get().setAppearance({ seed: (Math.random() * 4294967296) >>> 0 }),
  setPlacement: (placement, share = true) => {
    const from = get().stage.placement;
    const stage = { ...get().stage, placement };
    set({ stage });
    save(STAGE_KEY, stage);
    if (share) placeChosen.forEach((f) => f(placement, from));
  },
  setStageHeight: (which, h, persist = true) => {
    const cur = get().stage;
    const stage = which === "sidebar" ? { ...cur, sidebarH: clampH(h, SIDEBAR_H) } : { ...cur, dockH: clampH(h, DOCK_H) };
    set({ stage });
    if (persist) save(STAGE_KEY, stage);
  },
  setScreen: (patch) => {
    const stage = normalizeStage({ ...get().stage, ...patch });
    set({ stage });
    save(STAGE_KEY, stage);
  },
  load: async () => {
    const [a, s] = await Promise.all([
      settingsApi.get(APPEARANCE_KEY).catch(() => null),
      settingsApi.get(STAGE_KEY).catch(() => null),
    ]);
    try {
      if (a) {
        set({ appearance: normalizeAppearance(JSON.parse(a)) });
        // 다음에 켤 때 첫 그림(부팅 화면의 네코)부터 이 외형이게 localStorage 에도 둔다. 다른 기기에서 꾸민 외형은 DB 로만
        // 와서, 폰은 켤 때마다 부팅 화면에 기본 외형이 먼저 나왔다
        try { localStorage.setItem(APPEARANCE_KEY, a); } catch { /* 저장 공간 없음 등 — 무시 */ }
      }
      // 처음: 이 기기에서 정해 둔 외형(localStorage)만 DB 로 옮긴다. 정한 적 없는 기본값은 안 옮긴다 — 동기화는 나중에 쓴 쪽이
      // 이겨서, 새로 짝 맞춘 기기가 방금 적은 기본 외형으로 다른 기기에서 꾸민 외형을 덮었다(같이 쓰는 다른 설정은 hydrateSyncedSettings 가 같은 규칙)
      else if (hasLocalAppearance()) save(APPEARANCE_KEY, get().appearance);
      // 막 바꿔 아직 안 적은 자리(0.25초)가 있으면 DB 의 옛 값으로 되돌리지 않는다 — 다른 기기 자리를 따라 옮긴 바로 뒤 동기화 알림이 load 를 부르면 옛 자리로 돌아갈 수 있다
      if (s && !saveTimers.has(STAGE_KEY)) set({ stage: normalizeStage(JSON.parse(s)) });
    } catch {
      /* 깨진 값 — 지금 값을 유지 */
    }
  },
}));

/**
 * 저장된 외형을 다시 읽는다. 빠른 질문 창처럼 따로 뜬 창이 열릴 때 부른다 — 외형은 메인 창이 바꾸고,
 * 같은 localStorage 를 쓰지만 이 창의 스토어는 처음 뜰 때 한 번만 읽었다.
 */
export function reloadAppearance(): void {
  const local = readLocal<NekoAppearance>(APPEARANCE_KEY);
  if (local) useNekoStore.setState({ appearance: normalizeAppearance(local) });
}
