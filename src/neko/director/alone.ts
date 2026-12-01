import type { NekoActivity } from "../engine/neko-engine";

/**
 * 혼자 놀아 채우기와 삐짐(사용자: 놀이 게이지가 많이 줄면 혼자 놀며 조금 채우고, 혼자 논 시간이 길어지면 구석에서 삐진다 —
 * docs/neko-activity-mix.md §2.9). 순수 함수와 이 기기에만 두는 셈(localStorage, 동기화 안 함).
 * 이 값들은 화면 어디에도 안 보인다(게이지 띠는 밥·놀이만) — 삐짐은 네코의 행동(구석·숨기·고개 돌리기)으로만 보인다.
 *
 * 혼자 논 시간 = 사용자가 마지막으로 같이 논 뒤(놀아주기 버튼·쓰다듬기·낚싯대·던진 장난감)부터, 앱이 켜져 네코가 깨어 있는
 * 동안만 센 시간. 꺼져 있던 시간·자던 시간은 안 센다.
 */

/** 혼자서는 놀이 게이지를 여기까지만 채운다. 그 위는 사용자가 놀아 줘야 찬다 */
export const SOLO_CAP = 50;
/** 혼자 한 번 뛰놀면 오르는 양(혼자 논 시간이 0일 때). 길어질수록 줄어 삐질 때쯤 0 */
export const SOLO_GAIN = 6;
/** 혼자 논 시간이 이만큼 넘으면 삐진다 */
export const SULK_AFTER_MS = 60 * 60_000;
/** 삐진 뒤 놀아 주기·쓰다듬기를 합쳐 이만큼 받으면 풀린다(그 전엔 고개만 돌린다) */
export const MAKE_UP_TRIES = 3;
/** 들어갈 가구(상자·자유 가구 inside)가 있으면 구석 대신 그 안으로 갈 확률 */
export const SULK_INSIDE_P = 0.4;

/** 혼자 한 번 뛰놀 때 오르는 놀이 게이지: 혼자 논 시간이 길수록 적게, 합해 SOLO_CAP 을 안 넘게(소수 한 자리) */
export function soloGain(play: number, aloneMs: number): number {
  const k = Math.max(0, 1 - Math.max(0, aloneMs) / SULK_AFTER_MS);
  return Math.round(Math.max(0, Math.min(SOLO_GAIN * k, SOLO_CAP - play)) * 10) / 10;
}

/** 혼자 놀기까지 기다림(ms 범위): 놀이 40 위는 base 그대로, 낮을수록 짧게(0 이면 40%) — 심심할수록 자주 논다 */
export function soloWait(play: number, base: readonly [number, number]): [number, number] {
  const k = 0.4 + 0.6 * Math.min(1, Math.max(0, play) / 40);
  return [base[0] * k, base[1] * k];
}

/** 삐질 때: 혼자 논 시간이 SULK_AFTER_MS 를 넘었고, 혼자 놀아선 더 못 채울 만큼 놀이가 낮다(SOLO_CAP 아래) */
export const shouldSulk = (aloneMs: number, play: number): boolean => aloneMs >= SULK_AFTER_MS && play < SOLO_CAP;

/**
 * 틱 하나만큼 더 센다(깨어 있을 때만). 틱 사이가 크게 벌어졌으면(앱이 멈췄다·맥이 잤다) 그 틈은 틱 하나로만 센다 —
 * 앱이 꺼져 있던 시간은 안 센다
 */
export function aloneStep(aloneMs: number, gapMs: number, tickMs: number, awake: boolean): number {
  return awake ? aloneMs + Math.min(Math.max(0, gapMs), tickMs) : aloneMs;
}

/** 삐진 동안 같이 놀자고 한 번 더(쓰다듬기·놀아주기·낚싯대·던진 장난감): 합쳐 MAKE_UP_TRIES 번이면 풀린다 */
export function makeUp(tries: number): { tries: number; done: boolean } {
  const t = tries + 1;
  return { tries: t, done: t >= MAKE_UP_TRIES };
}

/** 삐질 자리: 들어갈 가구가 있으면 가끔(SULK_INSIDE_P) 그 안, 아니면 구석(엔진 sulk 가 끝·거리를 그때그때 고른다) */
export function sulkWhere(o: { box: boolean; inside: boolean }, r = Math.random()): NekoActivity {
  const inside: NekoActivity[] = [...(o.box ? ["box" as const] : []), ...(o.inside ? ["fhide" as const] : [])];
  if (inside.length && r < SULK_INSIDE_P) return inside[Math.min(inside.length - 1, Math.floor((r / SULK_INSIDE_P) * inside.length))];
  return "sulk";
}

// ── 이 기기에만 두는 셈 ──

const KEY = "neko_alone_ms";

export function loadAlone(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export function saveAlone(ms: number): void {
  try { localStorage.setItem(KEY, String(Math.round(ms))); } catch { /* 저장 못 해도 이번 실행 동안은 센다 */ }
}
