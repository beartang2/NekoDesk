import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { IS_PHONE } from "../lib/platform";
import type { NekoPanelKind } from "./NekoPanelWindow";

/** 폰 한 장의 종류: 맥에서 따로 뜨는 창 둘 + 네코 묶음의 쪽들("{이름}에 대해"·"{이름} 일기"·산책 기록·"{이름} 설정" — 맥은 설정 장 안 하위 페이지) */
export type PhonePanelKind = NekoPanelKind | "neko-about" | "neko-diary" | "neko-walks" | "neko-settings";
/** 폰: 지금 화면 위에 띄운 네코 창(꾸미기·선물함·{이름}에 대해). 폰엔 창이 하나라 따로 띄울 수 없다 */
export const usePhonePanel = create<{ kind: PhonePanelKind | null; close: () => void }>((set) => ({
  kind: null,
  close: () => set({ kind: null }),
}));

/** 폰: 한 장을 띄운다 */
export function openPhonePanel(kind: PhonePanelKind): void {
  // 키보드가 떠 있으면 내린다(lib/phone.ts 를 부르면 서로 불러 돌아서, 같은 일을 여기서 한다)
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.blur();
  usePhonePanel.setState({ kind });
}

/** 네코 꾸미기·선물함을 연다. 맥은 따로 뜨는 창(panel_open), 폰은 같은 화면 위의 한 장(PhonePanel) */
export function openNekoPanel(kind: NekoPanelKind): void {
  if (IS_PHONE) openPhonePanel(kind);
  else void invoke("panel_open", { kind }).catch(() => {});
}
