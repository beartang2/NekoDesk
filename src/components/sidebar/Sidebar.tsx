// 옆줄과 처음 뜨는 화면(App.tsx 에서 옮김)
import React, { useEffect, useState, useCallback } from "react";
import { drawer } from "../../lib/phone";
import { IS_PHONE } from "../../lib/platform";
import { useStandby } from "../../lib/standby";
import { invoke } from "@tauri-apps/api/core";
import { GameSpeechBubble } from "./GameSpeechBubble";
import { useLeaving } from "../Fold";
import { Counter } from "./Counter";
import LatticeLoader from "../LatticeLoader";
import { NekoBootCat } from "../../neko/look/NekoPortrait";
import { NekoSlot } from "../../neko/room/NekoSlot";
import { RoomBackdrop } from "../../neko/room/NekoRoom";
import { CatStatusPanel } from "./CatStatusPanel";
import { DrawingPadCard } from "../rightpanel/RightPanel";
import { jumpToMessage } from "../../lib/chat/chatJump";
import { SessionSearch } from "./SessionSearch";
import { SessionList } from "./SessionList";
import { useDrawingGame } from "../../hooks/useDrawingGame";
import { useSessionStore } from "../../stores/sessionStore";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { type Walk } from "../../lib/walk/walk";
import { listen } from "@tauri-apps/api/event";
import { bootStep, waitBootGrown } from "../../lib/bootSplash";

/**
 * 켤 때 잠깐 보이는 부팅 화면. 창은 작게 뜨고(tauri.conf), 네코가 졸다가 기지개를 켠다. 맥은 페이지가 다 뜨면 Rust 가
 * 창을 기본 크기로 부드럽게 키우고, 창이 다 커진 뒤에만 걷힌다(lib/bootSplash) — 그때까지 네코는 깨어 있는 채 움직인다.
 * 폰은 키울 창이 없어 기지개(BOOT_MS) 뒤 걷힌다.
 */
const BOOT_MS = 1400;

export function BootSplash() {
  const nekoName = useSettingsStore(nekoNameOf);
  const [phase, setPhase] = useState<"booting" | "leaving" | "gone">("booting");

  useEffect(() => {
    if (IS_PHONE) return;
    void waitBootGrown({
      onGrown: (cb) => listen("boot-grown", cb),
      grown: () => invoke<boolean>("boot_grown"),
      step: bootStep,
    }).then(() => setPhase("leaving"));
  }, []);

  if (phase === "gone") return null;
  return (
    <div
      className="boot-splash"
      data-leaving={phase === "leaving" ? "" : undefined}
      data-tauri-drag-region
      // 안쪽 로더의 transition 도 여기로 올라온다. 자기 것만 듣는다.
      onTransitionEnd={(e) => { if (e.target === e.currentTarget) setPhase("gone"); }}
    >
      <NekoBootCat size={170} durationMs={BOOT_MS} onDone={IS_PHONE ? () => setPhase("leaving") : undefined} />
      <LatticeLoader label={`${nekoName} 깨우는 중`} status="working" showTimer={false} />
    </div>
  );
}

export function Sidebar({
  onNew,
  onDelete,
  isRunning,
  rpg,
  onResizeStart,
  isResizing,
  contextTokens,
  modelContextLength,
  gameSpeech,
  gameMode,
  away,
  walk,
  isDark,
}: {
  onNew: () => void;
  onDelete: (id: string) => void;
  /** 답이 흐르는 중인 세션(목록 진행 표시) */
  isRunning: (id: string) => boolean;
  away: boolean;
  walk: Walk | null;
  isDark: boolean;
  rpg: {
    dayCount: number;
    hunger: number;
    play: number;
    canFeed: boolean;
    feedCountToday: number;
    isCompacting: boolean;
    onFeed: () => void;
    onPlay: () => void;
    onPet: () => void;
  };
  onResizeStart?: (e: React.MouseEvent) => void;
  isResizing?: boolean;
  contextTokens: number;
  modelContextLength: number | null;
  gameSpeech?: string | null;
  gameMode?: import("../../hooks/useDrawingGame").DrawingGameState & import("../../hooks/useDrawingGame").DrawingGameActions | null;
}) {
  // 게임 말풍선: 사라질 땐 잠깐 붙들어 옅어지며 나간다
  const [shownSpeech, speechLeaving] = useLeaving(gameSpeech);
  const standby = useStandby();
  // 대화 검색에서 고른 곳: 그 대화를 열고 그 메시지로 간다(ChatMessages 가 읽는다 — lib/chatJump). 폰은 대화 목록도 닫는다
  // (보던 대화 안에서 찾았으면 대화가 안 바뀌어 저절로 닫히지 않는다)
  const onFind = useCallback((sessionId: string, index: number) => {
    jumpToMessage(sessionId, index);
    useSessionStore.getState().setActiveId(sessionId);
    if (IS_PHONE) drawer.set(false);
  }, []);
  return (
    <aside className="sidebar">
      <div className="sidebar__sessions">
      <button className="sidebar__new-btn" onClick={onNew}>
        ＋ 새 대화
      </button>

      {/* 대화 검색: 새 대화 버튼 바로 아래(사용자 결정). 칸이 비면 평소 목록, 치면 그 자리에 찾은 곳 */}
      <SessionSearch onPick={onFind}>
        <SessionList onDelete={onDelete} isRunning={isRunning} />
      </SessionSearch>
      </div>

      <DrawingPadCard gameMode={gameMode} />

      {shownSpeech && <GameSpeechBubble text={shownSpeech} leaving={speechLeaving} />}

      <div className="cat-panel">
        {/* 네코 방: 배경(벽·바닥·날씨 창문) 위에 네코 자리. 네코가 다른 자리로 가도 빈 방으로 남는다 */}
        <div className="cat-room">
          <RoomBackdrop />
          {/* 폰 가로 화면 동안 방(고양이는 거실에 나와 있다)은 그리지 않는다(lib/standby) */}
          {!standby && <NekoSlot placement="sidebar" onRubPet={rpg.onPet} away={away} walk={walk} isDark={isDark} />}
        </div>
        {/* 방 아래 얇은 띠: DAY·컨텍스트, 밥·놀이 게이지(누르면 밥 주기·놀아주기) */}
        <CatStatusPanel
          ctx={<><Counter value={contextTokens} /> / {modelContextLength != null ? modelContextLength.toLocaleString() : "--"}</>}
          dayCount={rpg.dayCount}
          hunger={rpg.hunger}
          play={rpg.play}
          canFeed={rpg.canFeed}
          feedCountToday={rpg.feedCountToday}
          isCompacting={rpg.isCompacting}
          onFeed={rpg.onFeed}
          onPlay={rpg.onPlay}
        />
      </div>
      {onResizeStart && (
        <div
          className={`sidebar__resize-handle ${isResizing ? "sidebar__resize-handle--dragging" : ""}`}
          onMouseDown={onResizeStart}
        />
      )}
    </aside>
  );
}
