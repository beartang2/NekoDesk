import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTrackpadPet } from "../../hooks/useTrackpadPet";
import { ensureNeko, nekoCanvas, nekoWallCanvas, useNekoController } from "../nekoHost";
import { useNekoStore, type NekoPlacement } from "../nekoStore";
import { NekoAway } from "../walk/NekoAway";
import { RoomGifts } from "./NekoRoom";
import { WeatherWindow } from "../weather/WeatherWindow";
import { DockWall } from "../weather/Wallpaper";
import { FurnitureLayer } from "../furniture/FurnitureLayer";
import { useNekoFurniture } from "../furniture/furniture";
import type { FurnitureCtrl } from "../furniture/furnitureHost";
import type { NekoTouch } from "../engine/neko-engine";
import { Map as MapIcon } from "lucide-react";
import { WalkMap } from "../../components/WalkMap";
import { openWalkLog, useWalkUnread } from "../walk/walkLogOpen";
import type { Walk } from "../../lib/walk/walk";
import { useNekoGifts } from "../gifts";
import { useKeepInside } from "../keepInside";
import { appEvents } from "../../lib/events";
import { IS_PHONE } from "../../lib/platform";
import { useStandby } from "../../lib/standby";
import { NekoSays, saysMs } from "./NekoSays";
import { useLeaving } from "../../components/Fold";
import { callBack, NOTE_DEFAULT, useYardNote } from "../place";
import { josa } from "../../lib/hangul";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { useVoxelRoom, voxelMap } from "./voxelRoomOn";
import { pointIn } from "../engine/local-box";
import { CatMenu } from "./CatMenu";
import { pickCatMenu } from "../morph";
import "./NekoSlot.css";

/** 복셀 화면(개발자 칸 스위치): 켤 때만 불러온다 */
const VoxelRoom = lazy(() => import("./VoxelRoom"));

/**
 * 네코가 들어가는 자리. 앱엔 사이드바 패널 자리와 채팅 바 아래 자리 두 개가 있고,
 * 설정의 '채팅 바 아래로 내리기'에 맞는 자리 하나에만 캔버스가 붙는다(캔버스·엔진은 nekoHost 에 하나).
 * 위쪽 가장자리를 끌어서 높이를 바꾼다(고양이 크기가 높이를 따라간다).
 * 산책 중(away)엔 자리(높이)는 그대로 두고 고양이 대신 산책 나간 장면(NekoAway)을 그린다. 엔진은 멈춘다.
 */
/** 편지 끝의 "{이름}가" — 받침 있는 이름은 "콩이가" */
const nameGa = (name: string) => { const s = josa(name, "이/가"); return s.endsWith("가") ? s : `${s}가`; };

export function NekoSlot({ placement, onRubPet, away = false, walk = null, isDark = false }: {
  placement: NekoPlacement;
  onRubPet: () => void;
  away?: boolean;
  /** 산책 기록(App). 산책 중엔 지도를, 다녀온 뒤엔 지난 산책 지도 버튼을 띄운다 */
  walk?: Walk | null;
  isDark?: boolean;
}) {
  const active = useNekoStore((s) => s.stage.placement === placement);
  // 폰: 네코가 맥 화면(마당)에 나가 있다 — 이 자리엔 네코 대신 메모(neko/place). 산책 중이면 산책 그림이 먼저
  const inYard = useNekoStore((s) => s.inYard) && !away;
  const note = useYardNote((s) => s.note) ?? NOTE_DEFAULT;
  const nekoName = useSettingsStore(nekoNameOf);
  const height = useNekoStore((s) => (placement === "sidebar" ? s.stage.sidebarH : s.stage.dockH));
  const setStageHeight = useNekoStore((s) => s.setStageHeight);
  const stageRef = useRef<HTMLDivElement | null>(null), wallRef = useRef<HTMLDivElement | null>(null);
  const ctrl = useNekoController();
  const voxel = useVoxelRoom();
  /** 엔진이 아는 자리(2D 무대) → 복셀 화면에서 보이는 자리 */
  const seen = <T extends { x: number; y: number; id?: string }>(p: T): T => { const m = voxelMap(placement); if (!m) return p; const [x, y] = (p.id ? m.corner(p.id) : m.pointer()) ?? m.toScreen(p.x, p.y); return { ...p, x, y }; };
  // 아직 안 본 산책 기록이 있으면 지도 버튼에 점(산책이 끝날 때 다시 본다)
  const walkUnread = useWalkUnread(walk?.done);

  // 이 자리가 고른 자리면 캔버스를 데려온다
  useLayoutEffect(() => {
    const host = stageRef.current, wallHost = wallRef.current;
    if (!active || away || inYard || !host) return;
    const cv = nekoCanvas(), wall = nekoWallCanvas();
    host.appendChild(cv);
    wallHost?.appendChild(wall); // 벽 선물 층: 정지 가구 층 밑(엔진 setWallCanvas)
    const c = ensureNeko();
    c.resume(); // 산책에서 돌아옴
    c.resize();
    return () => {
      if (cv.parentNode === host) host.removeChild(cv);
      if (wall.parentNode === wallHost) wallHost?.removeChild(wall);
    };
  }, [active, away, inYard]);
  // 산책 중·마당에 나가 있는 동안엔 그릴 자리가 없다
  useLayoutEffect(() => { if (active && (away || inYard)) ctrl?.pause(); }, [ctrl, active, away, inYard]);

  // 놓아 둔 선물을 우클릭하거나 꾹 누르면(터치) 그 오른쪽 위에 '정리' 버튼. 누르면 선물함으로, 다른 데를 누르거나 Esc 면 닫는다.
  // 자리 가장자리에서 열어도 버튼이 자리 안에 다 보이게 당긴다
  // 가구(furniture)도 같은 자리에 '치우기' 하나(docs/neko-furniture.md §10) — 가구 탭에 남고 다시 놓을 수 있다
  const [decorMenu, setDecorMenu] = useState<{ id: string; x: number; y: number; furniture?: boolean } | null>(null);
  const tidyRef = useRef<HTMLButtonElement>(null);
  // 닫힐 땐(다른 데 누름·Esc·누른 뒤) 잠깐 붙들어 옅어지며 나간다
  const [shownMenu, menuLeaving] = useLeaving(decorMenu);
  useKeepInside(tidyRef, shownMenu);
  useEffect(() => (ctrl && active ? ctrl.on("decorMenu", (m) => setDecorMenu(seen(m))) : undefined), [ctrl, active]);
  useEffect(() => {
    const fc = ctrl as FurnitureCtrl | null;
    return fc?.setFurniture && active ? fc.on("furnitureMenu", (m) => setDecorMenu({ ...seen(m), furniture: true })) : undefined;
  }, [ctrl, active]);
  // 네코 우클릭: 갈 곳·픽셀 모드(CatMenu)
  const [catMenu, setCatMenu] = useState<{ x: number; y: number } | null>(null), catRef = useRef<HTMLDivElement>(null), [shownCat, catLeaving] = useLeaving(catMenu), pixelOn = useNekoStore((s) => !!s.appearance?.pixel);
  useKeepInside(catRef, shownCat, 8); // 커지며 뜨는 동안 재니 넉넉히
  useEffect(() => (ctrl && active ? ctrl.on("catMenu", (m) => { setDecorMenu(null); setCatMenu(seen(m)); }) : undefined), [ctrl, active]);
  useEffect(() => {
    if (!catMenu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element)?.closest?.(".neko-cat-menu")) setCatMenu(null); }, t = setTimeout(() => setCatMenu(null), 6000);
    window.addEventListener("pointerdown", close, true); window.addEventListener("keydown", close);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", close); };
  }, [catMenu]);
  const furnitureMenu = useCallback((m: { id: string; x: number; y: number }) => setDecorMenu({ ...m, furniture: true }), []);
  const furniturePlace = placement === "sidebar" || placement === "dock" ? placement : null;
  useEffect(() => {
    if (!decorMenu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element)?.closest?.(".neko-slot__tidy")) setDecorMenu(null);
    };
    const t = setTimeout(() => setDecorMenu(null), 6000); // 그냥 두면 저절로 닫힌다
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", close); };
  }, [decorMenu]);

  // 쓰다듬기: 고양이 몸 위에서 왔다 갔다 문지를 때만(useTrackpadPet). 탭은 엔진이 따로 쓰다듬기로 친다.
  const rub = useCallback((at?: NekoTouch) => {
    // 너무 오래 만져 짜증 나면(react 가 false) 놀이 게이지는 오르지 않는다. 문지르는 자리로 머리·몸 반응을 가른다
    if (ctrl && !ctrl.react("pet", at)) return;
    onRubPet();
  }, [ctrl, onRubPet]);
  const { onBodyMove, onBodyLeave, setHeld } = useTrackpadPet(rub);
  // 잡고 흔드는 건 쓰다듬기가 아니다
  useEffect(() => {
    if (!ctrl || !active) return;
    const offs = [ctrl.on("grab", () => setHeld(true)), ctrl.on("drop", () => setHeld(false))];
    return () => offs.forEach((off) => off());
  }, [ctrl, active, setHeld]);
  const onMove = useCallback((e: React.MouseEvent) => {
    if (!ctrl) return;
    if (e.buttons) { onBodyLeave(); return; } // 누른 채 움직이면 잡기·선물 끌기(엔진) — 쓰다듬기 아님, 놓으면 결을 처음부터
    const [px, py] = pointIn(e, e.currentTarget as HTMLElement), m = voxelMap(placement), [x, y] = m?.toStage(px, py) ?? [px, py];
    if (m ? m.picker.cat(px, py) : ctrl.hit(x, y)) onBodyMove(e.movementX, e.movementY, [x, y]);
    else onBodyLeave();
  }, [ctrl, onBodyMove, onBodyLeave, placement]);

  // 높이 손잡이: 위쪽 가장자리를 끌면 그만큼 키가 바뀐다(손을 뗄 때 저장)
  const onHandleDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY, startH = height;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setStageHeight(placement, startH + (startY - ev.clientY), false);
    const up = (ev: PointerEvent) => {
      setStageHeight(placement, startH + (startY - ev.clientY), true);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }, [height, placement, setStageHeight]);

  // 네코가 먼저 건네는 한마디(agent/neko-mind): 이 자리에 네코가 있을 때 글 길이만큼(saysMs). 맥·폰 가로는 머리 위를 따라다니고(무대 안),
  // 폰 세로는 채팅 화면 위쪽 가운데(네코 띠가 좁다, 사용자) — NekoSays
  const [says, setSays] = useState<string | null>(null);
  const standby = useStandby();
  useEffect(() => {
    if (!active || away || inYard) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = appEvents.on("nekoSays", (text) => {
      setSays(text);
      clearTimeout(t);
      t = setTimeout(() => setSays(null), saysMs(text));
    });
    return () => { off(); clearTimeout(t); setSays(null); };
  }, [active, away, inYard]);
  // 사라질 땐 잠깐 붙들어 옅어지며 나간다(들어올 때만 움직였다)
  const [shownSays, saysLeaving] = useLeaving(says);
  const chat = IS_PHONE && !standby && shownSays ? document.querySelector<HTMLElement>(".main") : null;

  // 사이드바 방은 네코가 거실·마당에 가 있어도 같은 높이로 남는다(빈 방: 배경·방에 놓인 선물만). 거실 자리는 그때 없앤다
  if (!active && placement !== "sidebar") return null;
  return (
    <div className={`neko-slot neko-slot--${placement}${voxel ? " neko-slot--voxel" : ""}`} style={{ height }}>
      <div
        className="neko-slot__handle"
        onPointerDown={onHandleDown}
        role="separator"
        aria-orientation="horizontal"
        aria-label="끌어서 고양이 자리 높이 조절"
        title="끌어서 높이 조절"
      />
      {/* 산책 중: 채팅 바 아래(가로로 김)는 '산책 중' 그림과 지도를 나란히, 사이드바 방(좁음)은 지도만.
          지도를 못 받으면 방에선 '산책 중' 그림을 방 바닥에 내려놓는다(NekoAway room) */}
      {!active || (inYard && placement === "sidebar") ? (
        <>
          {voxel && furniturePlace && <Suspense fallback={null}><VoxelRoom at={furniturePlace} ctrl={null} onMenu={setDecorMenu} /></Suspense>}
          {/* 빈 방: 벽 선물 → 가구 → 바닥 선물. 가구는 꾹 누르기·우클릭으로 치운다 */}
          <RoomGifts isDark={isDark} onMenu={setDecorMenu}>
            <FurnitureLayer place="sidebar" still onMenu={furnitureMenu} />
          </RoomGifts>
        </>
      ) : away ? (
        placement === "dock" ? (
          <div className="neko-slot__walk">
            <div className="neko-slot__away"><NekoAway music={!!walk?.music} /></div>
            <WalkMap className="neko-slot__map" walk={walk} isDark={isDark} />
          </div>
        ) : (
          <WalkMap className="neko-slot__map neko-slot__map--fill" walk={walk} isDark={isDark} fallback={<NekoAway room music={!!walk?.music} />} />
        )
      ) : (
        <>
          {/* 거실: 벽 대신 띠 바탕에 가로로 긴 날씨 창문(고양이 뒤) */}
          {placement === "dock" && !voxel && <><DockWall /><WeatherWindow place="dock" /></>}
          {/* 벽에 건 선물(액자 등): 가구 밑(사용자: 가구 위에 액자가 걸리지 않게). 엔진이 그린다(nekoWallCanvas) */}
          <div ref={wallRef} className="neko-slot__wall" aria-hidden="true" />
          {/* 놓인 가구의 정지 그림(고양이 무대 밑). 활동 중엔 엔진이 직접 그린 것을 뺀다 */}
          {furniturePlace && !voxel && <FurnitureLayer place={furniturePlace} still={inYard} />}
          {/* 복셀: 벽부터 네코까지 이 화면 하나가 그린다. 누르기는 위의 투명한 무대가 받는다 */}
          {furniturePlace && voxel && (inYard || ctrl) && <Suspense fallback={null}><VoxelRoom at={furniturePlace} ctrl={inYard ? null : ctrl} onMenu={setDecorMenu} /></Suspense>}
          {!inYard && (
            <div
              ref={stageRef}
              className="neko-slot__stage"
              onMouseMove={onMove}
              onMouseLeave={onBodyLeave}
            />
          )}
        </>
      )}
      {active && inYard && (
        // 종이·글은 맥의 네코가 나가며 골랐다(neko/place note). 바뀌면 key 로 새 종이가 다시 붙는다
        <button key={`${note.paper}:${note.text}`} type="button" className={`neko-slot__memo neko-slot__memo--${note.paper}`} onClick={callBack} title="네코 다시 부르기" aria-label="네코 다시 부르기">
          <span className="neko-slot__memo-paper">
            <span className="neko-slot__memo-text">{note.text}</span>
            {note.paper !== "lined" && <span className="neko-slot__memo-sign">{note.paper === "letter" ? nameGa(nekoName) : `— ${nekoName}`}</span>}
          </span>
        </button>
      )}
      {shownSays && (chat ? createPortal(<NekoSays text={shownSays} leaving={saysLeaving} mode="top" />, chat) : <NekoSays text={shownSays} leaving={saysLeaving} mode="stage" head={() => voxelMap(placement)?.head() ?? ctrl?.head} />)}
      {active && !away && walk && (
        <button type="button" className={`neko-slot__map-btn${walkUnread ? " neko-slot__map-btn--new" : ""}`} onClick={() => void openWalkLog()} title="산책 기록" aria-label={walkUnread ? "산책 기록(새 기록)" : "산책 기록"}>
          <MapIcon size={13} strokeWidth={2} />
        </button>
      )}
      {shownCat && active && !away && <CatMenu ref={catRef} at={placement} pixel={pixelOn} leaving={catLeaving} x={shownCat.x} y={shownCat.y} onPick={(p) => { setCatMenu(null); pickCatMenu(p); }} />}
      {shownMenu && (!active || !away) && ( /* 빈 방: 정지 그림(RoomGifts)이 알린다 */
        <button
          ref={tidyRef}
          type="button"
          className={`neko-slot__tidy${menuLeaving ? " ui-leaving" : ""}`}
          style={{ left: shownMenu.x + 2, top: Math.max(2, shownMenu.y - 4) }}
          title={shownMenu.furniture ? "가구 탭으로 치우기" : "선물함으로 치우기"}
          onClick={() => {
            if (shownMenu.furniture) void useNekoFurniture.getState().unplace(shownMenu.id);
            else useNekoGifts.getState().place(shownMenu.id, null);
            setDecorMenu(null);
          }}
        >
          {shownMenu.furniture ? "치우기" : "정리"}
        </button>
      )}
    </div>
  );
}
