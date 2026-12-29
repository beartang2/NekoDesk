import type { Feeling } from "../feeling";

/**
 * 네코의 마음 상태: 혼자 논 시간·삐짐·마지막으로 같이 논 때·기분(docs/neko-activity-mix.md §2.13). 숨은 게이지와 같은 기록
 * (neko_needs, director/needsStore)에 실어 맥·폰이 같이 쓴다 — 맥에서 삐진 네코가 폰에서 멀쩡하지 않게, 앱을 다시 켜도 이어지게.
 *
 * 앞 기기가 적지만, 오래 꺼져 있던 기기가 낡은 값을 나중 시각으로 올릴 수 있다. 그래서 통째로 바꾸지 않고 '같이 논 때'를 기준으로
 * 합친다: 삐짐은 그 뒤에 삐진 것만 살아 있다(화해하면 같이 논 때가 지금이 되니, 화해 전의 삐짐이 늦게 와도 되살아나지 않는다).
 */
export interface Mood {
  /** 혼자 논 시간(ms, director/alone) */
  alone: number;
  /** 마지막으로 같이 있던 때(쓰다듬기·놀아 주기 — 혼자 논 시간을 0 으로 만든 때, 삐졌으면 풀린 때). epoch ms, 모르면 0 */
  together: number;
  /** 마지막으로 놀아 준 때(놀아주기 버튼·낚싯대·던진 장난감). epoch ms, 모르면 0 */
  played: number;
  /** 삐진 중: 삐진 때(epoch ms)와 그 뒤 같이 놀자고 한 횟수. 어디서 삐질지는 기기마다 고른다(가구가 달리 놓일 수 있다) */
  sulk: { since: number; tries: number } | null;
  /** 기분과 그 기분이 된 때(neko/feeling) */
  feel: Feeling | null;
}

export const MOOD_START: Mood = { alone: 0, together: 0, played: 0, sulk: null, feel: null };

const FEELS = new Set<Feeling["f"]>(["calm", "content", "excited", "lonely", "sulky", "timid"]);
/** 혼자 논 시간이 이만큼 넘게 되돌아갔으면(같이 놀았으면) 다른 기기에 바로 알린다 */
const RESET_MS = 5 * 60_000;

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** 저장된 값 → 마음 상태. 옛 버전이 적은 기록엔 없다(null — 이 기기 것을 그대로 둔다) */
export function readMood(v: unknown): Mood | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Partial<Record<keyof Mood, unknown>>;
  const s = m.sulk as Partial<NonNullable<Mood["sulk"]>> | null | undefined, f = m.feel as Partial<Feeling> | null | undefined;
  return {
    alone: num(m.alone), together: num(m.together), played: num(m.played),
    sulk: s && num(s.since) ? { since: num(s.since), tries: num(s.tries) } : null,
    feel: f && FEELS.has(f.f as Feeling["f"]) ? { f: f.f as Feeling["f"], since: num(f.since) } : null,
  };
}

/** 이 기기 것과 받은 것을 합친다. newer = 받은 기록이 이 기기가 아는 기록보다 나중에 잰 것 */
export function mergeMood(mine: Mood, theirs: Mood, newer: boolean): Mood {
  const together = Math.max(mine.together, theirs.together);
  const sulks = [mine.sulk, theirs.sulk].filter((s) => s !== null && s.since > together) as NonNullable<Mood["sulk"]>[];
  // 같이 논 때가 나중인 쪽이 센 시간. 같으면 나중에 잰 쪽
  const alone = theirs.together === mine.together ? (newer ? theirs : mine).alone : (theirs.together > mine.together ? theirs : mine).alone;
  return {
    alone, together, played: Math.max(mine.played, theirs.played),
    // 둘 다 삐져 있으면 먼저 삐진 때, 화해는 더 나아간 쪽
    sulk: sulks.length ? { since: Math.min(...sulks.map((s) => s.since)), tries: Math.max(...sulks.map((s) => s.tries)) } : null,
    feel: (newer ? theirs.feel : null) ?? mine.feel,
  };
}

/** a 만 아는 기기에 b 를 바로 알려야 하나: 삐졌다·한 번 달랬다·풀렸다, 오래 혼자이던 끝에 같이 놀았다 */
export const moodMoved = (a: Mood, b: Mood): boolean =>
  !!a.sulk !== !!b.sulk || (a.sulk?.tries ?? 0) !== (b.sulk?.tries ?? 0) || a.alone - b.alone >= RESET_MS;
