import { useMemo } from "react";
import { useNekoGifts, type NekoGift } from "./gifts";

/**
 * 입을 것(docs/neko-wear.md, 사용자 결정 2026-12-11): 산책에서 물어 온 옷·소품. 자료는 선물함과 같다 — 입을 것 하나 = 선물 하나
 * (`wear: { slot, wornAt? }`, 모양은 그 자리 좌표계)라 선물 하나씩 저장·동기화된다(맥·폰). 입은 것은 자리마다 하나: wornAt 이 가장 늦은
 * 것만 입은 것으로 친다 — 두 기기가 따로 입혀도 하나로 모인다. 입히면 같은 자리의 다른 것은 벗긴다(값도 맞춘다).
 * 네코가 가져와 바로 입거나(산책 보고의 wear_now) 사용자가 옷장에서 입히고 벗긴다 — 둘 다 여기 동작을 부른다.
 */

/** 입을 것만, 최신순 */
export const wearItems = (gifts: NekoGift[]): NekoGift[] =>
  gifts.filter((g) => g.wear).sort((a, b) => b.at.localeCompare(a.at));

/** 자리마다 입은 것(wornAt 이 가장 늦은 하나). 안 입은 자리는 없다 */
export function wornBySlot(gifts: NekoGift[]): Record<string, NekoGift> {
  const out: Record<string, NekoGift> = {};
  for (const g of gifts) {
    const t = g.wear?.wornAt;
    if (!t) continue;
    const was = out[g.wear!.slot];
    if (!was || t > (was.wear!.wornAt ?? 0)) out[g.wear!.slot] = g;
  }
  return out;
}

/** 입힌다 — 그 자리의 다른 것은 벗긴다(자리마다 하나). 입을 것이 아니면 아무것도 안 한다 */
export function putOn(id: string, now = Date.now()): void {
  const s = useNekoGifts.getState(), g = s.gifts.find((x) => x.id === id && x.wear);
  if (!g) return;
  for (const o of s.gifts) if (o.id !== id && o.wear?.slot === g.wear!.slot && o.wear.wornAt) s.setWorn(o.id, null);
  s.setWorn(id, now);
}

/** 그 자리를 벗긴다 */
export function takeOff(slot: string): void {
  const s = useNekoGifts.getState();
  for (const o of s.gifts) if (o.wear?.slot === slot && o.wear.wornAt) s.setWorn(o.id, null);
}

/** 화면용: 자리마다 입은 것(바뀔 때만 새 값) */
export function useWorn(): Record<string, NekoGift> {
  const gifts = useNekoGifts((s) => s.gifts);
  return useMemo(() => wornBySlot(gifts), [gifts]);
}
