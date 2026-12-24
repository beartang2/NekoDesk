import type { NekoController } from "../engine/neko-engine";
import { useNekoGifts, type NekoGift } from "../gifts";
import { wornBySlot } from "./wear";
import { onSeason, xmasWear } from "../xmasDay";
import { GARMENT_SLOTS, WEAR_SLOTS, type Wear } from "./wearSlots";

/**
 * 입을 것의 호스트 쪽(docs/neko-wear.md §5): 입은 것이 바뀌면 엔진에 통째로 넘긴다(setWear — 자리마다 그 자리 좌표계의 도형, 안 입은
 * 자리는 null). 윗옷·아랫옷 자리는 { shape, cut }(본이 없으면 cut 없이 — 엔진이 그 자리의 기본 본). 두 자리를 차지하는 옷은 놓인 자리
 * (윗옷) 키 하나로만 주고 다른 자리(아랫옷)는 null — 엔진이 본대로 아랫도리까지 덮는다. 여기는 방·거실 엔진(이 창)만. 마당 엔진(화면 창)은
 * remoteNeko 가 준비 신호·선물 변화에 맞춰 같은 값(wearOf)을 넘긴다 — 방·거실 엔진은 그 자리에 처음 갈 때 만들어져서, 여기서 같이 보내면
 * 앱을 마당 자리로 켰을 때 아무도 안 보냈다. 같은 값이면 다시 안 보낸다. 엔진에 API 가 아직 없으면(옛 엔진) 건너뛴다.
 */
export type WearCtrl = NekoController & { setWear?: (wear: Wear | null) => void };

/** 선물 목록 → 엔진에 줄 입은 것(모든 자리를 적는다 — 벗은 자리·다른 자리에 놓인 두 자리 옷도 null 로). 순수 함수 */
export function wearOf(gifts: NekoGift[]): Wear {
  const on = wornBySlot(gifts);
  const garment = (k: string) => (GARMENT_SLOTS as readonly string[]).includes(k);
  return Object.fromEntries(WEAR_SLOTS.map((k) => {
    const g = on[k];
    if (!g || g.wear!.slot !== k) return [k, null];
    return [k, garment(k) ? { shape: g.shape, ...(g.wear!.cut ? { cut: g.wear!.cut } : {}) } : g.shape];
  })) as Wear;
}

/** 엔진을 만든 뒤 한 번(nekoHost) */
export function startWearHost(ctrl: NekoController) {
  let last = "";
  const now = () => xmasWear(wearOf(useNekoGifts.getState().gifts)); // 크리스마스 기간엔 머리에 산타 모자
  const send = (force = false) => {
    const w = now(), key = JSON.stringify(w);
    if (!force && key === last) return;
    last = key;
    (ctrl as WearCtrl).setWear?.(w);
  };
  useNekoGifts.subscribe((s, p) => { if (s.gifts !== p.gifts) send(); });
  onSeason(() => send());
  // 다른 창·다른 기기가 바꾸면 선물 스토어가 다시 읽는다(sync-changed) — 그때도 위 구독이 보낸다
  void useNekoGifts.getState().load().then(() => send(true)).catch(() => {});
}
