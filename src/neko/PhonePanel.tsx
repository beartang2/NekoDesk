import { useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, X } from "lucide-react";
import { NekoCustomize } from "./look/NekoCustomizeModal";
import { NekoGiftPanel } from "./NekoGiftBox";
import { usePhonePanel } from "./panel";
import { closeSheet } from "../lib/phone";
import { NekoAboutPage, NekoSettingsPage } from "../components/settings/SettingsModal";
import { WalkLogPage } from "./walk/WalkLogPage";
import { DiaryPage, useDiaryPage } from "./diary/DiaryPage";
import { LedgerPage } from "../components/Ledger";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import { useLeaving } from "../components/Fold";
import "./PhonePanel.css";

const TITLE = { "neko-customize": "네코 꾸미기", "neko-gifts": "선물함", "neko-ledger": "가계부" } as const;

/** 닫을 때 밀려 나가는 모습(phone-panel-out 220ms)이 끝난 뒤에 뺀다 */
const PANEL_OUT_MS = 240;

/**
 * 장 머리의 '뒤로': 장 안에 뜬 창(선물 설명 카드 GiftInfo, 놓을 자리 고르기·버리기·지우기 확인 같은 대화 상자, 펼친 고르기 칸)이
 * 있으면 그것부터 닫고 — 다 Esc 로 닫힌다 — 없으면 연 곳으로 돌아간다(usePhonePanel back: 앞 장, 없으면 장을 닫아 메뉴 쪽)
 */
export function phoneBack(): void {
  if (document.querySelector(".phone-panel .gift-info:not(.ui-leaving), .update-overlay, [data-radix-popper-content-wrapper]")) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return;
  }
  usePhonePanel.getState().back();
}

/** 장 머리의 닫기(X): 어디서 연 장이든 장과 그 아래 메뉴까지 다 닫는다(사용자 2026-12-08: X 는 메뉴 끄기) */
export function phoneCloseAll(): void {
  usePhonePanel.getState().close();
  closeSheet();
}

/**
 * 폰: 네코 꾸미기·선물함을 설정 위에 한 장으로 띄운다. 맥에서 따로 뜨는 창(NekoPanelWindow)과 같은 내용이고,
 * 창 틀이 하던 제목·닫기를 여기서 그린다. 같은 화면이라 네코·선물 스토어를 그대로 같이 쓴다.
 * "{이름}에 대해"(머릿속·기억·생각, docs/neko-about-page.md)도 이 한 장으로 — 맥에선 설정 창 안의 하위 페이지다.
 * 가계부(docs/neko-ledger.md §9)도 맥 창과 같은 본문(LedgerPage)을 이 한 장에 띄운다.
 */
export function PhonePanel() {
  // 닫으면 밀려 나가는 동안(PANEL_OUT_MS) 마지막 장을 붙든다. 손짓으로 닫을 땐 이미 화면 밖이라(lib/phone) 그대로 빠진다
  const [kind, leaving] = useLeaving(usePhonePanel((s) => s.kind), PANEL_OUT_MS);
  // 열린 채 다른 장으로 바뀌면(장 안에서 연 장·뒤로) 본문이 떠오르며 들어온다. 처음 열 땐 장이 통째로 밀려 들어온다
  const seen = useRef<{ kind: typeof kind; swapped: boolean }>({ kind: null, swapped: false });
  if (seen.current.kind !== kind) seen.current = { kind, swapped: seen.current.kind !== null && kind !== null };
  const name = useSettingsStore(nekoNameOf);
  // 머리의 '뒤로'(모든 장 — 사용자: 선물함만 없다 → 다른 장도 맞춰 줘): 일기를 읽는 중이면 날짜 목록으로, 그 밖엔 연 곳으로(phoneBack)
  const reading = useDiaryPage((s) => s.day) !== null && kind === "neko-diary";
  const back = reading ? () => useDiaryPage.setState({ day: null }) : phoneBack;
  if (!kind) return null;
  const title = kind === "neko-about" ? `${name}에 대해` : kind === "neko-diary" ? `${name} 일기` : kind === "neko-walks" ? "산책 기록" : kind === "neko-settings" ? `${name} 설정` : TITLE[kind];
  return createPortal(
    <div className={`phone-panel${leaving ? " phone-panel--out" : ""}`} role="dialog" aria-label={title}>
      <header className="phone-panel__header">
        <button type="button" className="phone-panel__back" onClick={back} aria-label="뒤로"><ChevronLeft size={18} /></button>
        <h2 className="phone-panel__title">{title}</h2>
        <button type="button" className="phone-panel__close" onClick={phoneCloseAll} aria-label="닫기"><X size={18} /></button>
      </header>
      <div key={kind} className={`phone-panel__body${seen.current.swapped ? " ui-swap__in" : ""}`}>
        {kind === "neko-about" ? <div className="settings-modal__body phone-panel__page"><NekoAboutPage /></div>
          : kind === "neko-diary" ? <div className="settings-modal__body phone-panel__page"><DiaryPage /></div>
          : kind === "neko-walks" ? <div className="settings-modal__body phone-panel__page"><WalkLogPage /></div>
          : kind === "neko-settings" ? <div className="settings-modal__body phone-panel__page"><NekoSettingsPage /></div>
          : kind === "neko-ledger" ? <LedgerPage />
          : kind === "neko-customize" ? <NekoCustomize onClose={usePhonePanel.getState().back} /> : <NekoGiftPanel />}
      </div>
    </div>,
    document.body,
  );
}
