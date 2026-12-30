import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Move } from "lucide-react";
import { useSettingsStore } from "../../stores/settingsStore";
import { FAKE_WEATHER, useDevTools } from "../devTools";
import type { GiftShape } from "../engine/gift-shape";
import { pointIn } from "../engine/local-box";
import { isGrabPress } from "../engine/press";
import type { NekoController } from "../engine/neko-engine";
import { useAccent } from "../furniture/furnitureHost";
import { useWorn } from "../look/wear";
import type { Wear } from "../look/wearSlots";
import { useNekoStore } from "../nekoStore";
import { createVoxelView } from "../voxel/voxel-gl";
import type { RoomPlace, Shot } from "../voxel/voxel-room";
import { clothOf } from "../voxel/voxel-wear";
import { useSkyLight } from "../weather/Wallpaper";
import { weatherKind } from "../weather/weatherWindowDraw";
import { useWeatherNow } from "../weather/weatherNow";
import { onSeason, xmasWear } from "../xmasDay";
import { rgbOf } from "./scene/frame";
import { RoomScene, type SceneLook } from "./scene/scene";
import { openRoom } from "./openRooms";
import { voxelFailed } from "./voxelRoomOn";

const SHOT_KEY = "neko_room_shot";
type Corner = Exclude<Shot, "decor">;
const readShot = (): Corner => { try { return localStorage.getItem(SHOT_KEY) === "corner" ? "corner" : "front"; } catch { return "front"; } };
const isDark = () => !document.documentElement.classList.contains("light");

/** 방의 모습: 네코의 꾸미기와 옷, 벽지·창밖·포인트 색 */
function useSceneLook(shot: Shot): SceneLook & { dim: number } {
  const cat = useNekoStore((s) => s.appearance), worn = useWorn(), accent = useAccent(), sky = useSkyLight(), weather = useWeatherNow(), fake = useDevTools((s) => s.fakeWeather), pattern = useSettingsStore((s) => s.nekoWallpaper), [dark, setDark] = useState(isDark), [season, setSeason] = useState(0);
  useEffect(() => { const o = new MutationObserver(() => setDark(isDark())); o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); return () => o.disconnect(); }, []);
  useEffect(() => onSeason(() => setSeason((n) => n + 1)), []);
  const wear = useMemo(() => (["bottom", "top"] as const).flatMap((s) => { const g = worn[s], c = g?.wear?.slot === s ? clothOf(g.shape, g.wear.cut, s) : null; return c ? [c] : []; }), [worn]);
  // 머리·목·꼬리에 단 것. 크리스마스 모자도 2D 와 같이(xmasDay)
  const gear = useMemo(() => {
    const w = xmasWear({ head: worn.head?.shape ?? null, neck: worn.neck?.shape ?? null, tail: worn.tail?.shape ?? null } as Wear), bare = (q: Wear[keyof Wear]): GiftShape | null => (q && "shape" in q ? q.shape : q) ?? null; return { head: bare(w.head), neck: bare(w.neck), tail: bare(w.tail) };
  }, [worn, season]);
  const kind = fake ? FAKE_WEATHER[fake].kind : weather ? weatherKind(weather.code) : null, light = Math.round(sky.light * 8) / 8, glow = Math.round(sky.glow * 8) / 8;
  const room = useMemo(() => ({ dark, pattern, accent: rgbOf(accent), sky: kind ? { kind, light, glow } : null }), [dark, pattern, accent, kind, light, glow]);
  return { cat, wear, gear, accent, room, shot, dim: sky.light };
}

/**
 * 방·거실의 복셀 화면(개발자 칸 스위치 뒤, 맥). 그리는 일은 RoomScene 이 하고 여기는 화면의 버튼과 꾸미기 모드만 맡는다. 평소의 누르기는 위에 있는 투명한
 * 2D 무대가 받는다. 방은 정면·모서리 구도를 카메라 버튼으로 오가고, 거실은 정면 하나다(사용자 2026-12-24)
 */
export default function VoxelRoom({ at, ctrl, onMenu }: { at: RoomPlace; ctrl: NekoController | null; /** 꾸미기 모드에서 우클릭: 치우기 메뉴 */ onMenu?: (m: { id: string; x: number; y: number; furniture?: boolean }) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), scene = useRef<RoomScene | null>(null), [corner, setCorner] = useState<Corner>(() => (at === "sidebar" ? readShot() : "front")), [decor, setDecor] = useState(false);
  const { dim, ...look } = useSceneLook(decor ? "decor" : corner), now = useRef(look); now.current = look; const { cat, wear, gear, accent, room, shot } = look;
  useEffect(() => { scene.current?.ask(); }, [cat, wear, gear, accent, room, shot]);
  useEffect(() => { const cv = ref.current, view = cv && createVoxelView(cv); if (!cv || !view) { voxelFailed(); return; } const s = (scene.current = new RoomScene(cv, view, at, ctrl, () => now.current)); return () => { scene.current = null; s.destroy(); }; }, [at, ctrl]);
  useEffect(() => openRoom(at, { shown: () => !!ref.current?.clientWidth, arrange: () => setDecor(true) }), [at]);
  const flip = () => { const n: Corner = corner === "front" ? "corner" : "front"; setCorner(n); try { localStorage.setItem(SHOT_KEY, n); } catch { /* 못 적으면 이번만 */ } };
  const leave = useCallback(() => { scene.current?.arranger.cancel(); setDecor(false); }, []);
  useEffect(() => { if (!decor) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") leave(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [decor, leave]);
  const flipLabel = corner === "front" ? "모서리에서 보기" : "정면에서 보기", decorLabel = decor ? "꾸미기 끝내기" : "물건 옮기기";
  return (
    <>
      <canvas ref={ref} className="neko-slot__voxel" aria-hidden="true" style={{ filter: dim < 1 ? `brightness(${(0.74 + 0.26 * dim).toFixed(3)})` : undefined }} />
      {decor && <ArrangeLayer arranger={() => scene.current?.arranger ?? null} onMenu={onMenu} />}
      <div className="neko-slot__tools">
        {at === "sidebar" && !decor && <button type="button" onClick={flip} title={flipLabel} aria-label={flipLabel}><Camera size={13} strokeWidth={2} /></button>}
        <button type="button" onClick={() => (decor ? leave() : setDecor(true))} title={decorLabel} aria-label={decorLabel} aria-pressed={decor}>{decor ? <Check size={14} strokeWidth={2.4} /> : <Move size={13} strokeWidth={2} />}</button>
      </div>
    </>
  );
}

/** 꾸미기 모드의 손: 끌면 옮기고, 톡 누르면 45도 돌린다. 우클릭은 치우기 */
function ArrangeLayer({ arranger, onMenu }: { arranger: () => RoomScene["arranger"] | null; onMenu?: (m: { id: string; x: number; y: number; furniture?: boolean }) => void }) {
  const [hold, setHold] = useState(false), [over, setOver] = useState(false);
  const up = (e: React.PointerEvent) => { setHold(false); const a = arranger(); if (e.type === "pointercancel") a?.cancel(); else void a?.up(); };
  return (
    <div
      className={`neko-slot__arrange${hold ? " is-holding" : over ? " is-over" : ""}`}
      onPointerDown={(e) => { if (!isGrabPress(e)) return; const [x, y] = pointIn(e, e.currentTarget); if (!arranger()?.down(x, y)) return; e.currentTarget.setPointerCapture(e.pointerId); setHold(true); }}
      onPointerMove={(e) => { const [x, y] = pointIn(e, e.currentTarget), a = arranger(); if (a?.busy) a.move(x, y); else setOver(!!a?.at(x, y)); }}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => { e.preventDefault(); const [x, y] = pointIn(e, e.currentTarget), t = arranger()?.at(x, y); if (t) onMenu?.({ id: t.id, x, y, ...(t.type === "furniture" ? { furniture: true } : {}) }); }}
    />
  );
}
