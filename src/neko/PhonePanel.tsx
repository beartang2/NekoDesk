import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { NekoCustomize } from "./NekoCustomizeModal";
import { NekoGiftPanel } from "./NekoGiftBox";
import { usePhonePanel } from "./panel";
import { NekoAboutPage, NekoSettingsPage } from "../components/SettingsModal";
import { WalkLogPage } from "./WalkLogPage";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import "./PhonePanel.css";

const TITLE = { "neko-customize": "네코 꾸미기", "neko-gifts": "선물함" } as const;

/**
 * 폰: 네코 꾸미기·선물함을 설정 위에 한 장으로 띄운다. 맥에서 따로 뜨는 창(NekoPanelWindow)과 같은 내용이고,
 * 창 틀이 하던 제목·닫기를 여기서 그린다. 같은 화면이라 네코·선물 스토어를 그대로 같이 쓴다.
 * "{이름}에 대해"(머릿속·기억·생각, docs/neko-about-page.md)도 이 한 장으로 — 맥에선 설정 창 안의 하위 페이지다.
 */
export function PhonePanel() {
  const kind = usePhonePanel((s) => s.kind);
  const close = usePhonePanel((s) => s.close);
  const name = useSettingsStore(nekoNameOf);
  if (!kind) return null;
  const title = kind === "neko-about" ? `${name}에 대해` : kind === "neko-walks" ? "산책 기록" : kind === "neko-settings" ? `${name} 설정` : TITLE[kind];
  return createPortal(
    <div className="phone-panel" role="dialog" aria-label={title}>
      <header className="phone-panel__header">
        <h2 className="phone-panel__title">{title}</h2>
        <button type="button" className="phone-panel__close" onClick={close} aria-label="닫기"><X size={18} /></button>
      </header>
      <div className="phone-panel__body">
        {kind === "neko-about" ? <div className="settings-modal__body phone-panel__page"><NekoAboutPage /></div>
          : kind === "neko-walks" ? <div className="settings-modal__body phone-panel__page"><WalkLogPage /></div>
          : kind === "neko-settings" ? <div className="settings-modal__body phone-panel__page"><NekoSettingsPage /></div>
          : kind === "neko-customize" ? <NekoCustomize onClose={close} /> : <NekoGiftPanel />}
      </div>
    </div>,
    document.body,
  );
}
