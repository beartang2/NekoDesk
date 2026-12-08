import { settingsApi } from "../api/tauri";
import { appEvents } from "../lib/events";

/**
 * 네코의 자신감(0~100, 내부 값 — 게이지 띠·설정·'{이름}에 대해'·툴팁 어디에도 안 보인다. 모델에 재료로 주는 건 된다).
 * docs/neko-gifts.md §0.
 *
 * - 앱에서 일어난 일만 센다(사용자의 말을 해석하지 않는다). 오름: 선물을 무대에 놓거나 네코가 갖고 놂, 네코가 하려던 것(승인 창)을
 *   사용자가 허락함. 내림: 선물을 지움, 사용자가 거절함, 답하는 중에 사용자가 멈춤.
 * - 가만히 두면 이틀마다 50 과의 거리가 반이 된다(읽을 때 계산 — 따로 쓰지 않는다).
 * - 맞추는 설정 키 neko_confidence(마이그레이션 19, 맥·폰 같이). 옛 버전은 모르는 키라 버린다.
 * - 쓰는 곳: 혼자 놀기 고르기(nekoConfidence()). 산책 선물은 무게 없이 네코가 고른다(2026-12-08, 사용자: 제한만 하고 나머지는 유르미가).
 */

export const CONFIDENCE_KEY = "neko_confidence";
/** 50 과의 거리가 반이 되는 때 */
const HALF_MS = 2 * 86_400_000;
export const CONFIDENCE = { giftUp: 3, giftDown: -4, approve: 2, reject: -3, stop: -2 } as const;

interface Stored { v: number; at: number }
const clamp = (v: number) => Math.min(100, Math.max(0, v));

export function parseConfidence(raw: string | null): Stored | null {
  try {
    const p = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
    return p && Number.isFinite(p.v) && Number.isFinite(p.at) ? { v: clamp(p.v!), at: p.at! } : null;
  } catch {
    return null;
  }
}

/** 적어 둔 값이 now 에 얼마인가(50 쪽으로 돌아간 만큼) */
export const decayed = (s: Stored, now: number): number => 50 + (s.v - 50) * 0.5 ** (Math.max(0, now - s.at) / HALF_MS);

let cache: Stored | null = null;
let started = false;
async function reload(): Promise<void> {
  const s = parseConfidence(await settingsApi.get(CONFIDENCE_KEY).catch(() => null));
  if (s) cache = s;
}
/** 처음 읽을 때 한 번 불러오고, 다른 기기 값이 오면(sync-changed) 다시 읽는다 */
function start(): void {
  if (started) return;
  started = true;
  void reload().catch(() => {});
  appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) void reload().catch(() => {}); });
}

/** 지금 자신감(0~100). 아직 못 읽었으면 50 */
export function nekoConfidence(now = Date.now()): number {
  start();
  return cache ? decayed(cache, now) : 50;
}

let chain: Promise<unknown> = Promise.resolve();
/** 앱에서 일어난 일 하나만큼 올리거나 내린다(지금 저장된 값 — 다른 기기 것 포함 — 위에) */
export function nudgeConfidence(delta: number, now = Date.now()): Promise<void> {
  start();
  const run = chain.then(async () => {
    const cur = parseConfidence(await settingsApi.get(CONFIDENCE_KEY).catch(() => null)) ?? cache;
    cache = { v: clamp((cur ? decayed(cur, now) : 50) + delta), at: now };
    await settingsApi.set(CONFIDENCE_KEY, JSON.stringify(cache));
  });
  chain = run.catch(() => {});
  return run.catch(() => {});
}

/** 시험 전용 */
export function __resetConfidence(): void { cache = null; started = false; chain = Promise.resolve(); }

/**
 * 선물·가구에 일어난 일(사용자가 무대에 처음 놓음·네코가 갖고 놂 +1, 지움 −1) → 자신감. 앱에서 일어난 일만 센다(이 기기의 동작 —
 * 다른 기기에서 받은 변경은 거기서 이미 셌다). 예전엔 산책 선물 종류·크기의 선호(neko_gift_bias)에도 셌다 — 그 키는 이제 안 읽는다
 */
export function giftFeedback(delta: 1 | -1): void {
  void nudgeConfidence(delta > 0 ? CONFIDENCE.giftUp : CONFIDENCE.giftDown);
}
