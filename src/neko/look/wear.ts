import { useMemo } from "react";
import { useNekoGifts, type NekoGift } from "../gifts";
import { WEAR_CUT_SLOTS } from "./wearSlots";

/**
 * 입을 것(docs/neko-wear.md, 사용자 결정 2026-12-11): 산책에서 물어 온 옷·소품. 자료는 선물함과 같다 — 입을 것 하나 = 선물 하나
 * (`wear: { slot, cut?, wornAt? }`, 모양은 그 자리 좌표계)라 선물 하나씩 저장·동기화된다(맥·폰).
 * 자리마다 하나. 옷 본이 두 자리를 차지하면(전신·치마 달린 옷·특별한 옷 — 윗옷과 아랫옷, WEAR_CUT_SLOTS) 그 둘을 다 차지한다:
 * 그런 옷을 입으면 윗옷·아랫옷을 벗기고, 윗옷이나 아랫옷을 입으면 그 옷을 벗긴다(값도 맞춘다).
 * 두 기기가 따로 입혀 동기화로 어긋나도 늦게 입은 것부터 차례로, 자리가 빈 것만 입은 것으로 친다(wornBySlot).
 * 네코가 가져와 바로 입거나(산책 보고의 wear_now) 사용자가 옷장에서 입히고 벗긴다 — 둘 다 여기 동작을 부른다.
 */

/** 입을 것만, 최신순 */
export const wearItems = (gifts: NekoGift[]): NekoGift[] =>
  gifts.filter((g) => g.wear).sort((a, b) => b.at.localeCompare(a.at));

/** 그 입을 것이 차지하는 자리(본이 있으면 본이 차지하는 자리, 아니면 놓인 자리 하나) */
export const slotsOf = (g: NekoGift): readonly string[] => (g.wear?.cut ? WEAR_CUT_SLOTS[g.wear.cut] : g.wear ? [g.wear.slot] : []);

/**
 * 자리마다 입은 것. 입은 때가 늦은 것부터 차례로 보며, 차지하는 자리가 다 비어 있을 때만 입은 것으로 친다 — 두 자리를 차지하는 옷이면
 * 두 자리에 같은 것이 들어간다. 안 입은 자리는 없다
 */
export function wornBySlot(gifts: NekoGift[]): Record<string, NekoGift> {
  const out: Record<string, NekoGift> = {};
  const worn = gifts.filter((g) => g.wear?.wornAt).sort((a, b) => b.wear!.wornAt! - a.wear!.wornAt!);
  for (const g of worn) {
    const slots = slotsOf(g);
    if (slots.some((k) => out[k])) continue;
    for (const k of slots) out[k] = g;
  }
  return out;
}

/** 입힌다 — 차지하는 자리를 같이 차지하던 것은 벗긴다(자리마다 하나). 입을 것이 아니면 아무것도 안 한다 */
export function putOn(id: string, now = Date.now()): void {
  const s = useNekoGifts.getState(), g = s.gifts.find((x) => x.id === id && x.wear);
  if (!g) return;
  const mine = slotsOf(g);
  for (const o of s.gifts) if (o.id !== id && o.wear?.wornAt && slotsOf(o).some((k) => mine.includes(k))) s.setWorn(o.id, null);
  s.setWorn(id, now);
}

/** 그 자리를 벗긴다 — 그 자리를 차지하던 것(두 자리 옷이면 둘 다에서 벗는다) */
export function takeOff(slot: string): void {
  const s = useNekoGifts.getState();
  for (const o of s.gifts) if (o.wear?.wornAt && slotsOf(o).includes(slot)) s.setWorn(o.id, null);
}

/** 화면용: 자리마다 입은 것(바뀔 때만 새 값) */
export function useWorn(): Record<string, NekoGift> {
  const gifts = useNekoGifts((s) => s.gifts);
  return useMemo(() => wornBySlot(gifts), [gifts]);
}
