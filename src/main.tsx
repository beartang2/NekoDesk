import React from "react";
import { useNekoStore } from "./neko/nekoStore";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { QuickAsk } from "./components/windows/QuickAsk";
import { CaptureOverlay } from "./components/windows/CaptureOverlay";
import { ViewerWindow } from "./components/viewer/Viewer";
import { GlowAlert } from "./components/windows/GlowAlert";
import { NekoScreen } from "./neko/screen/NekoScreen";
import { NekoDecorScreen } from "./neko/screen/NekoDecorScreen";
import { NekoPanelWindow, type NekoPanelKind } from "./neko/NekoPanelWindow";
import { ProgramRunner } from "./neko/program/ProgramRunner";
import { LEDGER_WINDOW, LedgerWindow } from "./components/Ledger";
import { PROGRAM_WINDOW } from "./neko/program/programWindow";
import { ExpWindow } from "./neko/ExpWindow";
import { EXP_WINDOW } from "./lib/expView";
import { startNekoWindowSync } from "./neko/windowSync";
import { startStirSync } from "./neko/stirSync";
import "./App.css";
import { loadHome } from "./lib/home";
import { pruneOldSessions } from "./stores/sessionStore";
import { useSettingsStore } from "./stores/settingsStore";
import { startMemoryTidy } from "./neko/memoryTidy";
import { startDayClose } from "./neko/diary/dayClose";
import { startXmas } from "./neko/xmasClock";
import { startAmbient } from "./neko/ambient";
import { startSync } from "./lib/sync";
import { bootStep } from "./lib/bootSplash";
import { IS_PHONE } from "./lib/platform";
import { PHONE_K, setStageK } from "./neko/engine/stage-scale";
import { startPhone } from "./lib/phone";
import { invoke } from "@tauri-apps/api/core";
import { emojiKey } from "./lib/emojiKey";


// 같은 번들을 여러 창이 쓴다. ⌃⇧N 창("quick")은 입력만 받고, 캡처 막("capture-N")은
// 고르기만 하고, 뷰어("viewer")는 그림·파일만 보여 주고, 빛 창("glow")은 일정 알림 때 테두리만
// 빛내고, 화면 창("neko-screen")은 모니터 화면 자리의 네코만 그리고, 꾸미기·선물함 창("neko-customize"·
// "neko-gifts")은 설정에서 따로 띄운 그것만, 나머지는 메인 창이 한다.
const label = getCurrentWindow().label;
const isQuick = label === "quick";
const isCapture = label.startsWith("capture-");
const isViewer = label === "viewer";
const isGlow = label === "glow";
const isNekoScreen = label === "neko-screen";
// 마당 선물 창·액자 창(모니터마다, neko_screen.rs). 액자 창은 벽에 건 것만 그리고 앱 창 아래 층이다
const isNekoDecor = label.startsWith("neko-decor-") || label.startsWith("neko-wall-");
// 설정에서 따로 띄우는 창(네코 꾸미기·선물함, panel_open)
const panel = label === "neko-customize" || label === "neko-gifts" ? (label as NekoPanelKind) : null;
// 네코가 만든 프로그램 실행 창(맥, panel_open "neko-program")
const isProgram = label === PROGRAM_WINDOW;
// 네코가 만든 HTML 실험 보기 창(맥, panel_open "neko-exp" — lib/expView)
const isExp = label === EXP_WINDOW;
// 가계부 창(맥, panel_open "neko-ledger")
const isLedger = label === LEDGER_WINDOW;
// 폰: 세로 한 줄 배치·키보드·터치(lib/phone.ts)
// 폰은 고양이·창문·선물을 70% 로(거실이 넓어 보이게, 사용자). 엔진·그림을 만들기 전에
if (IS_PHONE) setStageK(PHONE_K);
if (IS_PHONE) startPhone();
if (isQuick) document.documentElement.classList.add("quick-window");
// 빛 창·화면 네코 창도 캡처 막처럼 바탕이 투명해야 한다.
if (isCapture || isGlow || isNekoScreen || isNekoDecor) document.documentElement.classList.add("capture-window");
if (isViewer) document.documentElement.classList.add("viewer-window");

const isMain = !isQuick && !isCapture && !isViewer && !isGlow && !isNekoScreen && !isNekoDecor && !panel && !isProgram && !isLedger;
// 건드린 물건을 창끼리 알린다(마당은 고양이 창과 선물 창이 따로다)
if (isMain || isNekoScreen || isNekoDecor) startStirSync();
// 오래된 대화 지우기(설정). 메인 창만, 켤 때 한 번
if (isMain) {
  bootStep("스크립트 시작");
  void pruneOldSessions(useSettingsStore.getState().sessionRetention).catch(() => {});
  // 세션 목록·같이 쓰는 설정을 DB 에서 읽고, 다른 기기에서 온 것을 받는다(설정 › 동기화)
  startSync();
  // 꾸미기·선물함 창과 네코 외형·자리·선물을 맞춘다
  startNekoWindowSync();
  // 쉴 때 기억 정리(설정 › 네코가 기억하는 것). 낮잠 잘 때 하루 한 번
  startMemoryTidy();
  // 네코 일기(설정 › 일기). 정한 시각에 하루 한 번
  startDayClose();
  // 크리스마스 꾸밈(12/20~25 산타 모자·트리, 24일 상자). 켤 때 한 번, 그 뒤엔 일기 시계가 매분 맞춘다
  startXmas();
  // 다른 앱 따라 하기(늘 켜짐)
  startAmbient();
  // 창이 비활성이거나 안 보이면 html[data-idle] — 오로라 CSS 애니메이션(App.css)과 날씨 창문(WeatherWindow)을 멈춘다
  const idle = () => document.documentElement.toggleAttribute("data-idle", document.hidden || !document.hasFocus());
  for (const ev of ["focus", "blur"]) window.addEventListener(ev, idle);
  document.addEventListener("visibilitychange", idle);
  idle();
}

// Tab 은 입력창 사이만 오간다. 버튼까지 돌면 포커스가 어디 있는지 안 보여 헤맨다.
// 모달이 떠 있으면 그 안에서만 돈다.
const TEXT_FIELDS =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="hidden"], [type="file"], [type="color"])';
window.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    const scopes = document.querySelectorAll(".menu-modal, .settings-modal, [role='dialog']");
    const scope = scopes[scopes.length - 1] ?? document;
    const fields = [...scope.querySelectorAll<HTMLInputElement>(TEXT_FIELDS)].filter(
      (el) => !el.disabled && el.getClientRects().length > 0,
    );
    if (!fields.length) return;
    const i = fields.indexOf(document.activeElement as HTMLInputElement);
    const step = e.shiftKey ? -1 : 1;
    const next = i < 0 ? (e.shiftKey ? fields.length - 1 : 0) : (i + step + fields.length) % fields.length;
    fields[next].focus();
  },
  true,
);
// ⌘E: macOS 이모지 창(lib/emojiKey). 폰은 키보드에 이모지가 있다
if (!IS_PHONE) {
  window.addEventListener("keydown", (e) => emojiKey(e, TEXT_FIELDS, () => void invoke("emoji_picker").catch(() => {})));
}

// 홈 경로를 화면·Claude 에서 ~ 로 가리려고 켤 때 한 번 가져온다(lib/home). 받은 뒤에 그린다 —
// 말풍선은 메모라 한 번 그린 뒤 다시 안 그리므로, 먼저 그리면 가리기 전 경로가 그대로 남는다.
// 메인 창은 네코 외형도 먼저 읽는다 — 부팅 화면의 네코가 기본 외형으로 먼저 나오지 않게(읽기는 몇 ms, 실패해도 그린다)
const before = [loadHome(), ...(isMain ? [useNekoStore.getState().load()] : [])];
const waitFrom = performance.now();
void Promise.allSettled(before).finally(() => {
  if (isMain) bootStep(`그리기 시작(집 경로·외형 기다림 ${Math.round(performance.now() - waitFrom)}ms)`);
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        {isCapture ? <CaptureOverlay /> : isQuick ? <QuickAsk /> : isViewer ? <ViewerWindow /> : isGlow ? <GlowAlert /> : isNekoScreen ? <NekoScreen /> : isNekoDecor ? <NekoDecorScreen /> : panel ? <NekoPanelWindow kind={panel} /> : isProgram ? <ProgramRunner /> : isExp ? <ExpWindow /> : isLedger ? <LedgerWindow /> : <App />}
      </ErrorBoundary>
    </React.StrictMode>
  );
});
