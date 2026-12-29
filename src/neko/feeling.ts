import type { NekoFeeling } from "./engine/neko-engine";
import { useDevTools } from "./devTools";

/**
 * 네코의 기분(사용자: 내부 게이지에 따라 감정이 생기고 표현이 풍부해지게, docs/neko-activity-mix.md §2.11).
 *
 * - 새 게이지가 아니다. 있는 것(밥·놀이, 숨은 기운·애정, 자신감, 혼자 논 시간·삐짐, 방금 같이 논 때)으로 그때그때 계산한다.
 *   사용자의 말은 보지 않는다. 지금 기분은 숨은 게이지 기록에 같이 적어 맥·폰이 같고, 다시 켜도 이어진다(director/mood §2.13).
 * - 고르는 층(생각 중·대기·결과·배고픔·졸림)은 그대로다. 기분은 같은 행동을 어떤 몸짓으로 하는지만 바꾼다(엔진 setFeeling).
 * - 천천히 바뀐다: 문턱은 들어갈 때와 머물 때가 달라(머물 때가 느슨) 언저리에서 오락가락하지 않고, 한 기분이 HOLD_MS 이어진
 *   뒤에만 다른 기분으로 간다. 삐짐(있는 삐짐 상태 그대로)과 방금 같이 논 들뜸은 사용자가 한 일이라 바로 바뀐다.
 * - 화면 어디에도 안 보인다. 네코 제 상태 보기(neko.self)에 재료 한 줄로만 간다. 개발자 칸의 '기분 강제'만 예외.
 */

const MIN = 60_000;
/** 한 기분이 이만큼 이어진 뒤에만 다른 기분으로(삐짐·들뜸은 바로) */
export const HOLD_MS = 3 * MIN;

export interface FeelingIn {
  /** 보이는 게이지(0~100, 낮을수록 배고픔·심심함) */
  hunger: number;
  play: number;
  /** 숨은 게이지(0~100) */
  energy: number;
  affection: number;
  /** 자신감(0~100, neko/confidence) */
  confidence: number;
  /** 혼자 논 시간(director/alone) */
  aloneMs: number;
  /** 삐진 중(director/alone — 구석·가구 안) */
  sulk: boolean;
  /** 마지막으로 같이 논 뒤(놀아주기 버튼·낚싯대·던진 장난감). 없으면 Infinity */
  playedAgoMs: number;
}
export interface Feeling { f: NekoFeeling; since: number }

/** [들어갈 때, 머물 때] — 머물 때가 느슨하다 */
const T = {
  excitedMs: [3 * MIN, 5 * MIN],
  excitedEnergy: [40, 30],
  lonelyAlone: [30 * MIN, 20 * MIN],
  lonelyLow: [25, 35],
  timid: [30, 38],
  contentHunger: [60, 50],
  contentPlay: [55, 45],
  contentAffection: [60, 50],
} as const;

/** 앞일수록 먼저(어느 것도 아니면 calm) */
export const FEELING_ORDER = ["sulky", "excited", "lonely", "timid", "content"] as const satisfies readonly NekoFeeling[];

function holds(f: (typeof FEELING_ORDER)[number], x: FeelingIn, stay: boolean): boolean {
  const t = (p: readonly [number, number]) => p[stay ? 1 : 0];
  switch (f) {
    case "sulky": return x.sulk;
    case "excited": return x.playedAgoMs < t(T.excitedMs) && x.energy >= t(T.excitedEnergy);
    case "lonely": return x.aloneMs >= t(T.lonelyAlone) || x.play < t(T.lonelyLow) || x.affection < t(T.lonelyLow);
    case "timid": return x.confidence < t(T.timid);
    case "content": return x.hunger >= t(T.contentHunger) && x.play >= t(T.contentPlay) && x.affection >= t(T.contentAffection);
  }
}

/** 지금 게이지로 보면 어떤 기분인가(cur 는 지금 기분 — 그 기분은 머물 문턱으로 본다) */
export const feelingTarget = (x: FeelingIn, cur?: NekoFeeling): NekoFeeling =>
  FEELING_ORDER.find((f) => holds(f, x, f === cur)) ?? "calm";

/** 다음 기분(순수 함수). 처음이면 바로, 그다음은 HOLD_MS 이어진 뒤에만 — 삐짐에 들고 날 때와 들뜸은 바로 */
export function nextFeeling(prev: Feeling | null, x: FeelingIn, now: number): Feeling {
  const f = feelingTarget(x, prev?.f);
  if (!prev) return { f, since: now };
  if (f === prev.f) return prev;
  const quick = f === "sulky" || prev.f === "sulky" || f === "excited";
  return quick || now - prev.since >= HOLD_MS ? { f, since: now } : prev;
}

// ── 지금 기분(저장·맞추기는 director/needsStore 의 mood) ──

let cur: Feeling | null = null;

/** 감독이 게이지가 바뀔 때마다 부른다. 개발자 강제가 켜져 있으면 그 기분 */
export function stepFeeling(x: FeelingIn, now = Date.now()): NekoFeeling {
  cur = nextFeeling(cur, x, now);
  return nekoFeeling();
}

/** 저장된 기분이나 앞 기기의 기분에서 이어 간다 */
export function resumeFeeling(f: Feeling): NekoFeeling {
  cur = f;
  return nekoFeeling();
}
/** 지금 기분과 그 기분이 된 때(개발자 강제는 빼고 — 다른 기기에 옮기지 않는다) */
export const feelingNow = (): Feeling | null => cur;

/** 지금 기분(neko.self 재료·엔진). 아직 계산 전이면 calm */
export const nekoFeeling = (): NekoFeeling => useDevTools.getState().forceFeeling ?? cur?.f ?? "calm";

/** neko.self 에 싣는 말(뜻만) */
export const FEELING_TEXT: Record<NekoFeeling, string> = {
  calm: "평소", content: "편안", excited: "들뜸", lonely: "외로움·심심함", sulky: "삐짐", timid: "소심함",
};

/** 시험 전용 */
export function __resetFeeling(): void { cur = null; }
