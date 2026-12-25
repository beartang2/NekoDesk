import type { Ref } from "react";
import { Check } from "lucide-react";
import { PLACE_NAME } from "../gifts";
import type { NekoPlacement } from "../nekoStore";
import "./CatMenu.css";

export type CatMenuPick = { go: NekoPlacement } | { pixel: boolean };
/**
 * 네코 우클릭 메뉴(사용자 2026-12-25): 갈 곳과 픽셀 모드. 채팅으로 시키는 것과 같은 일을 바로 한다(모델을 안 부른다). 마당에서는 '숨기기'도 있다.
 * 자리(left·top)와 닫기는 띄운 쪽(NekoSlot·NekoScreen)이 맡는다
 */
export function CatMenu({ ref, at, pixel, leaving, fixed, x, y, onPick, onHide }: { ref: Ref<HTMLDivElement>; at: NekoPlacement; pixel: boolean; leaving: boolean; fixed?: boolean; x: number; y: number; onPick: (p: CatMenuPick) => void; onHide?: () => void }) {
  const row = (label: string, on: boolean, go: () => void, role: "menuitemradio" | "menuitemcheckbox" | "menuitem") => (
    <button key={label} type="button" role={role} aria-checked={role === "menuitem" ? undefined : on} className="neko-cat-menu__row" onClick={go}><span className="neko-cat-menu__check">{on && <Check size={11} strokeWidth={2.5} />}</span>{label}</button>
  );
  return (
    <div ref={ref} role="menu" className={`neko-cat-menu${fixed ? " neko-cat-menu--fixed" : ""}${leaving ? " ui-leaving" : ""}`} style={{ left: x, top: y }} onContextMenu={(e) => e.preventDefault()}>
      {(["sidebar", "dock", "screen"] as const).map((p) => row(PLACE_NAME[p], p === at, () => onPick({ go: p }), "menuitemradio"))}
      <hr />
      {row("픽셀 모드", pixel, () => onPick({ pixel: !pixel }), "menuitemcheckbox")}
      {onHide && row("숨기기", false, onHide, "menuitem")}
    </div>
  );
}
