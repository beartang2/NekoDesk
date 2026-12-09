import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { IS_PHONE } from "../lib/platform";
import type { NekoPanelKind } from "./NekoPanelWindow";

/**
 * 폰 한 장의 종류: 맥에서 따로 뜨는 창 셋(꾸미기·선물함·가계부) + 네코 묶음의 쪽들("{이름}에 대해"·"{이름} 일기"·산책 기록·
 * "{이름} 설정" — 맥은 설정 장 안 하위 페이지)
 */
export type PhonePanelKind = NekoPanelKind | "neko-ledger" | "neko-about" | "neko-diary" | "neko-walks" | "neko-settings";
/**
 * 폰: 지금 화면 위에 띄운 네코 창(꾸미기·선물함·{이름}에 대해). 폰엔 창이 하나라 따로 띄울 수 없다.
 * 장 안에서 다른 장을 열면({이름} 설정 → 꾸미기, 산책 기록 → 선물함, {이름}에 대해 → 산책 기록) 앞 장을 stack 에 쌓아,
 * 머리의 '뒤로'(back)가 연 곳으로 돌아간다. 메뉴 쪽에서 연 장은 stack 이 비어 뒤로가 장만 닫는다(메뉴로 돌아간다).
 * close 는 장을 다 닫고 stack 을 비운다(메뉴는 그대로 — 왼쪽 끝 밀기). 머리의 닫기(X)는 메뉴까지 닫는다(PhonePanel phoneCloseAll)
 */
export const usePhonePanel = create<{ kind: PhonePanelKind | null; stack: PhonePanelKind[]; close: () => void; back: () => void }>((set, get) => ({
  kind: null,
  stack: [],
  close: () => set({ kind: null, stack: [] }),
  back: () => {
    const s = get().stack;
    set(s.length ? { kind: s[s.length - 1], stack: s.slice(0, -1) } : { kind: null, stack: [] });
  },
}));
/** 쌓는 장 수 상한(장끼리 오가며 끝없이 쌓이지 않게) */
const STACK_MAX = 5;

/** 폰: 한 장을 띄운다 */
export function openPhonePanel(kind: PhonePanelKind): void {
  // 키보드가 떠 있으면 내린다(lib/phone.ts 를 부르면 서로 불러 돌아서, 같은 일을 여기서 한다)
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.blur();
  const { kind: cur, stack } = usePhonePanel.getState();
  if (cur === kind) return;
  // 이미 쌓인 장으로 가면 그 위는 버린다(되돌아간 것). 장 위에서 열면 앞 장을 쌓는다. 장 밖(메뉴 등)에서 열면 새로 시작
  const at = stack.indexOf(kind);
  usePhonePanel.setState({ kind, stack: at >= 0 ? stack.slice(0, at) : cur ? [...stack, cur].slice(-STACK_MAX) : [] });
}

/** 네코 꾸미기·선물함을 연다. 맥은 따로 뜨는 창(panel_open), 폰은 같은 화면 위의 한 장(PhonePanel) */
export function openNekoPanel(kind: NekoPanelKind): void {
  if (IS_PHONE) openPhonePanel(kind);
  else void invoke("panel_open", { kind }).catch(() => {});
}
