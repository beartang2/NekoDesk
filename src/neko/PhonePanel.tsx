import { createPortal } from "react-dom";
import { ChevronLeft, X } from "lucide-react";
import { NekoCustomize } from "./NekoCustomizeModal";
import { NekoGiftPanel } from "./NekoGiftBox";
import { usePhonePanel } from "./panel";
import { NekoAboutPage, NekoSettingsPage } from "../components/SettingsModal";
import { WalkLogPage } from "./WalkLogPage";
import { DiaryPage, useDiaryPage } from "./DiaryPage";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import "./PhonePanel.css";

const TITLE = { "neko-customize": "네코 꾸미기", "neko-gifts": "선물함" } as const;

/**
 * 선물함의 '뒤로': 장 안에 뜬 창(설명 카드 GiftInfo, 놓을 자리 고르기 PlacePicker, 버리기 확인)이 있으면 그것부터 닫고 — 셋 다 Esc 로
 * 닫힌다 — 없으면 장을 닫아 연 곳(메뉴 쪽)으로 돌아간다
 */
export function giftsBack(close: () => void): void {
  if (document.querySelector(".phone-panel .gift-info, .update-overlay")) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return;
  }
  close();
}

/**
 * 폰: 네코 꾸미기·선물함을 설정 위에 한 장으로 띄운다. 맥에서 따로 뜨는 창(NekoPanelWindow)과 같은 내용이고,
 * 창 틀이 하던 제목·닫기를 여기서 그린다. 같은 화면이라 네코·선물 스토어를 그대로 같이 쓴다.
 * "{이름}에 대해"(머릿속·기억·생각, docs/neko-about-page.md)도 이 한 장으로 — 맥에선 설정 창 안의 하위 페이지다.
 */
export function PhonePanel() {
  const kind = usePhonePanel((s) => s.kind);
  const close = usePhonePanel((s) => s.close);
  const name = useSettingsStore(nekoNameOf);
  // 머리의 '뒤로': 일기를 읽는 중이면 날짜 목록으로. 선물함은 메뉴 쪽으로(사용자: "모바일 선물함도 뒤로가기 버튼 만들어줘. 얘만 없다" —
  // 메뉴 맨 위 줄 가운데 선물함만 이 장으로 떠서 메뉴 쪽의 '메뉴로'가 없었다). 그 밖의 장은 닫기뿐이다
  const reading = useDiaryPage((s) => s.day) !== null && kind === "neko-diary";
  const back = reading ? () => useDiaryPage.setState({ day: null }) : kind === "neko-gifts" ? () => giftsBack(close) : null;
  if (!kind) return null;
  const title = kind === "neko-about" ? `${name}에 대해` : kind === "neko-diary" ? `${name} 일기` : kind === "neko-walks" ? "산책 기록" : kind === "neko-settings" ? `${name} 설정` : TITLE[kind];
  return createPortal(
    <div className="phone-panel" role="dialog" aria-label={title}>
      <header className="phone-panel__header">
        {back && (
          <button type="button" className="phone-panel__back" onClick={back} aria-label="뒤로"><ChevronLeft size={18} /></button>
        )}
        <h2 className="phone-panel__title">{title}</h2>
        <button type="button" className="phone-panel__close" onClick={close} aria-label="닫기"><X size={18} /></button>
      </header>
      <div className="phone-panel__body">
        {kind === "neko-about" ? <div className="settings-modal__body phone-panel__page"><NekoAboutPage /></div>
          : kind === "neko-diary" ? <div className="settings-modal__body phone-panel__page"><DiaryPage /></div>
          : kind === "neko-walks" ? <div className="settings-modal__body phone-panel__page"><WalkLogPage /></div>
          : kind === "neko-settings" ? <div className="settings-modal__body phone-panel__page"><NekoSettingsPage /></div>
          : kind === "neko-customize" ? <NekoCustomize onClose={close} /> : <NekoGiftPanel />}
      </div>
    </div>,
    document.body,
  );
}
