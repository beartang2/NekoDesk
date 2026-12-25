import { useEffect, useMemo } from "react";
import { useNekoGifts } from "../gifts";
import { putOn, takeOff, useWorn, wearItems } from "./wear";
import { WEAR_LABEL, WEAR_SLOTS, isWearSlot, type WearSlot } from "./wearSlots";
import { WearThumb } from "./WearThumb";

/**
 * 옷장(꾸미기의 한 단계, docs/neko-wear-look.md): 네코가 산책에서 물어 온 입을 것을 자리(머리·목·윗옷·아랫옷·꼬리)마다 모아 보여 준다.
 * 전신 옷·치마 달린 옷은 윗옷 줄에 있고 입으면 아랫옷 자리까지 차지한다(규칙은 neko/wear.ts). 자리마다 하나 —
 * 누르면 입히고(그 자리의 다른 것은 벗는다), 입은 것을 다시 누르면 벗긴다. 따로 '벗기기' 단추는 두지 않는다(눌린 칸이 곧 입은 것).
 * 입을 것이 없는 자리는 줄을 안 그린다. 입히기·벗기기는 neko/wear.ts 의 동작 — 미리보기와 앱의 네코가 같이 바뀐다
 */
export function Wardrobe() {
  const gifts = useNekoGifts((s) => s.gifts);
  const items = useMemo(() => wearItems(gifts), [gifts]);
  const worn = useWorn();
  useEffect(() => { void useNekoGifts.getState().load(); }, []);
  const of = (slot: WearSlot) => items.filter((g) => g.wear!.slot === slot);
  if (!items.some((g) => isWearSlot(g.wear!.slot))) return <p className="neko-cz__panel-desc">아직 입을 것이 없습니다.</p>;
  return (
    <div className="neko-cz__pickers">
      {WEAR_SLOTS.filter((slot) => of(slot).length > 0).map((slot) => (
        <fieldset key={slot} className="neko-cz__field">
          <legend>{WEAR_LABEL[slot]}</legend>
          <div className="neko-cz__chips" role="group" aria-label={`${WEAR_LABEL[slot]}에 입을 것`}>
            {of(slot).map((g) => {
              const on = worn[slot]?.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  className="neko-cz__chip neko-cz__chip--tile neko-cz__chip--wear"
                  title={g.body || g.title}
                  onClick={() => (on ? takeOff(slot) : putOn(g.id))}
                >
                  <WearThumb slot={slot} shape={g.shape} cut={(g.wear as { cut?: unknown }).cut} size={44} />
                  <span>{g.title}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
