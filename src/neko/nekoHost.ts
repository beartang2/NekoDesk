import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { REPAINT } from "../lib/useShown";
import { createNeko, type NekoController } from "./engine/neko-engine";
import { useNekoStore } from "./nekoStore";
import { getRemoteNeko, onRemoteNeko } from "./remoteNeko";
import { decorItems, useNekoGifts } from "./gifts";
import { nekoWeather, onWeatherNow, weatherNowSnapshot } from "./weather/weatherNow";
import { yardWeather } from "./weather/snowman";
import { setHolding } from "./holding";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import { stageS } from "./engine/stage-scale";
import { startFurnitureHost } from "./furniture/furnitureHost";
import { startWearHost } from "./look/wearHost";
import { isXmasId, onSeason, xmasBringing, xmasTap } from "./xmasDay";
import { useNekoApp } from "./director/stores";
import { IS_PHONE } from "../lib/platform";
import { watchRoomHidden } from "./roomHidden";
import { FAKE_WEATHER, useDevTools } from "./devTools";
import { roomScene } from "./roomScene";
import { onVoxelRoom } from "./room/voxelRoomOn";

/**
 * 엔진의 프레임 상한. 폰은 늘 20 — 평소도, 졸거나 누워 있을 때도(폰 발열 측정 2026-12-10: 가만히 둔 채팅 화면이 5분 안에 뜨거워졌다.
 * 사용자 결정: 폰 20, 졸 때 15 는 너무 낮다). 잡거나 끌거나 창을 탈 때의 60 은 엔진이 그대로 올린다. 맥은 엔진 기본(평소 30, 졸 때 15)
 */
export const nekoFps = (phone: boolean): { maxFps?: number; sleepFps?: number } => (phone ? { maxFps: 20, sleepFps: 20 } : {});

/**
 * 네코는 앱에 하나다: 캔버스 하나 + 엔진 하나를 모듈에 두고, 자리(NekoSlot)가 바뀌면 캔버스만 옮긴다.
 * 그래서 사이드바 ↔ 채팅 바 아래로 옮겨도 하던 활동·자세·꼬리가 그대로 이어진다.
 */

let canvas: HTMLCanvasElement | null = null;
let ctrl: NekoController | null = null;
const subs = new Set<() => void>();

export function nekoCanvas(): HTMLCanvasElement {
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "neko-canvas";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    const label = (s = useSettingsStore.getState()) =>
      `고양이 ${nekoNameOf(s)}. 누르면 쓰다듬고, 빠르게 두 번 누르면 뛰어올라요. 누른 채로 끌면 목덜미를 잡아 들어 올려요.`;
    canvas.setAttribute("aria-label", label());
    useSettingsStore.subscribe((s) => canvas?.setAttribute("aria-label", label(s)));
  }
  return canvas;
}

let wallCanvas: HTMLCanvasElement | null = null;
/** 벽에 건 선물만 그리는 층(엔진 setWallCanvas). 자리(NekoSlot)가 정지 가구 층 밑에 붙인다 — 액자가 가구 위에 걸려 보이지 않게(사용자) */
export function nekoWallCanvas(): HTMLCanvasElement {
  if (!wallCanvas) {
    wallCanvas = document.createElement("canvas");
    wallCanvas.className = "neko-canvas neko-canvas--wall";
    wallCanvas.setAttribute("aria-hidden", "true");
  }
  return wallCanvas;
}

/** 캔버스가 문서에 붙은 뒤(크기가 생긴 뒤) 처음 부를 때 엔진을 만든다. */
export function ensureNeko(): NekoController {
  if (!ctrl) {
    // 폰은 날지 않는다(사용자 2026-12-15 — 날 만한 공간이 안 나오고 무겁기만 하다. 맥에서 난 기억만 본다 — neko/selfState). 날씨 놀이 입자도 줄인다(lite)
    ctrl = createNeko(nekoCanvas(), { appearance: useNekoStore.getState().appearance, ...nekoFps(IS_PHONE), fly: !IS_PHONE, lite: IS_PHONE });
    ctrl.setWallCanvas(nekoWallCanvas());
    ctrl.setSnapScene((r) => roomScene(nekoCanvas(), r)); // 방·거실 사진 배경: 벽·바닥·창문·벽 선물·가구를 같은 자리로(roomScene)
    ctrl.setToys(true); // 낚싯대 바구니(같이 놀기)
    // 폰: 방에 있는 네코가 닫힌 대화 목록 장 속이면 그리지 않고 시간만 흘린다(roomHidden)
    if (IS_PHONE) watchRoomHidden(ctrl);
    // iOS 가 화면 그림(GPU)을 버렸다: 다른 층도 다시 그리게 알린다(lib/useShown, 폰은 lib/phone 이 크기를 살짝 흔든다)
    ctrl.on("repaint", () => window.dispatchEvent(new Event(REPAINT)));
    // iOS 메모리 경고(lib.rs ios_memory_warning): 20초 확인을 기다리지 않고 바로 다시 그린다
    void listen("memory-warning", () => ctrl?.repaint()).catch(() => {});
    // 가구: 놓인 것을 엔진에 넘기고, 조명 켜짐·활동 중 잡은 가구를 받는다(furnitureHost)
    startFurnitureHost(ctrl);
    // 입을 것: 입은 것을 엔진에(방·거실·마당 같이 — wearHost)
    startWearHost(ctrl);
    // 무대 배율은 stage-scale 한 곳: 방은 82%(맥·폰 같이), 폰 거실은 70%, 맥 거실은 기본 높이부터 멈춘다. 무대 크기·장소가 바뀔 때마다 넘긴다
    {
      const cv = nekoCanvas();
      const fit = () => { if (cv.clientWidth && cv.clientHeight) ctrl?.setScale(stageS(cv.clientWidth, cv.clientHeight - 6, useNekoStore.getState().stage.placement)); };
      new ResizeObserver(fit).observe(cv);
      useNekoStore.subscribe((s, prev) => { if (s.stage.placement !== prev.stage.placement) fit(); });
      onVoxelRoom(fit); // 복셀 방은 네코를 조금 작게(다닐 자리)
      window.addEventListener("focus", fit); // 다른 크기의 모니터로 옮겼다(복셀은 모니터가 기준이다)
    }
    // 외형은 스토어를 따른다(설정에서 바꾸면 바로)
    useNekoStore.subscribe((s, prev) => {
      if (s.appearance !== prev.appearance) ctrl?.setAppearance(s.appearance);
    });
    // 선물함에서 지금 장소(방·거실)에 놓은 물건(docs/neko-gifts.md). 마당은 화면 창 엔진이 그린다(remoteNeko)
    const decor = () => { const at = useNekoStore.getState().stage.placement, gifts = useNekoGifts.getState().gifts; ctrl?.setDecor([...decorItems(gifts, at), ...xmasBringing(gifts, at)]); }; // 뒤엣것: 아직 안 놓인 크리스마스 물건(네코가 물고 들어온다)
    useNekoStore.subscribe((s, prev) => { if (s.stage.placement !== prev.stage.placement) decor(); });
    // 무대에서 끌어 옮기면 선물함에 적는다(우클릭 '정리'는 자리 쪽 버튼이 한다 — NekoSlot)
    ctrl.on("decorMove", ({ id, ...spot }) => useNekoGifts.getState().place(id, spot, undefined, undefined, true)); // 엔진이 알린 벽 자리 = 걸기 링이 다 찬 것
    ctrl.on("decorPlayed", ({ id, at }) => { useNekoGifts.getState().played(id, at); if (isXmasId(id)) void import("./xmasPlay").then((m) => m.onXmasPlayed(id)); });
    ctrl.on("hold", setHolding); // 잡은 동안 폰 가장자리 손짓을 막는다
    // 무대에서 같이 놀기(던진 장난감·낚싯대): 감독 놀아주기로 넘긴다 — 놀 수 있으면 감독이 chase·wand 를 시킨다
    ctrl.on("play", ({ kind }) => useNekoApp.getState().play(kind));
    useNekoGifts.subscribe((s, prev) => { if (s.gifts !== prev.gifts) decor(); });
    onSeason(decor); // 크리스마스 트리·상자
    ctrl.on("decorTap", ({ id }) => xmasTap(id)); // 상자를 눌렀다
    void useNekoGifts.getState().load().then(decor);
    // 방·거실 벽의 날씨 창문: '창밖 구경'이 그 아래로 간다. 날씨가 없으면 커튼이 닫혀 있다(WeatherWindow)
    const roomWin = () => { const p = useNekoStore.getState().stage.placement; ctrl?.setRoomWindow(p === "screen" ? null : p, !!weatherNowSnapshot()); };
    useNekoStore.subscribe((s, prev) => { if (s.stage.placement !== prev.stage.placement) roomWin(); });
    onWeatherNow(roomWin);
    roomWin();
    pushWeather();
    pushMusicOut();
    pushPixel();
    subs.forEach((fn) => fn());
  }
  return ctrl;
}

/**
 * 날씨 놀이(사용자 2026-12-15): 지금 날씨를 방·거실 엔진과 마당(화면 창 엔진의 대리 — neko-cmd 로 넘어간다)에 같이 넘긴다.
 * 폰도 이 엔진 하나다. 날씨가 바뀌거나 마당 엔진이 새로 서면(onRemoteNeko) 다시 넘긴다
 */
function pushWeather() {
  const fake = useDevTools.getState().fakeWeather; // 개발자 칸의 날씨 흉내(개발 빌드만 — 끄면 실제 날씨)
  const w = fake ? FAKE_WEATHER[fake] : nekoWeather(weatherNowSnapshot());
  ctrl?.setWeather(w);
  getRemoteNeko()?.setWeather(yardWeather(w)); // 마당만: 12/20~25 눈사람
}
onWeatherNow(pushWeather);
onRemoteNeko(pushWeather);
useDevTools.subscribe((s, p) => { if (s.fakeWeather !== p.fakeWeather) pushWeather(); });

/**
 * 헤드폰을 쓰고 있어야 하나(사용자 지시 2026-12-17): 맥 = 이어폰이 연결된 동안 노래가 안 나와도 계속, 폰 = 다른 앱이 실제로 음악·영상을 틀 때만(2026-11-20 — 그대로).
 * 노래 시작·끝은 이 값에 안 든다: 맥은 까딱임만 켜고 끄고 헤드폰은 그대로다
 */
export function wantsHeadphones(o: { musicOut?: string; music?: boolean }, phone: boolean): boolean {
  return o.musicOut === "earbuds" && (!phone || o.music === true);
}

/** 음악이 나오는 곳(사용자 2026-12-16 — 이어폰이면 고개 까딱, 스피커면 몸 흔들기)과 헤드폰 착용(2026-12-17): 방·거실 엔진과 마당 대리에 같이 */
function pushMusicOut() {
  const o = useNekoApp.getState().outside, out = o.musicOut ?? "speaker", hp = wantsHeadphones(o, IS_PHONE);
  ctrl?.setMusicOut(out);
  ctrl?.setHeadphones(hp);
  getRemoteNeko()?.setMusicOut(out);
  getRemoteNeko()?.setHeadphones(hp);
}
const musicKey = (o: { musicOut?: string; music?: boolean }) => `${o.musicOut ?? "speaker"}|${wantsHeadphones(o, IS_PHONE)}`;
useNekoApp.subscribe((s, p) => { if (musicKey(s.outside) !== musicKey(p.outside)) pushMusicOut(); });
onRemoteNeko(pushMusicOut);

/**
 * 도트 렌더(개발자 칸 스위치 — 맥만): 방·거실 엔진과 마당 대리에 같이 넘긴다. 마당 엔진이 새로 서면(onRemoteNeko) 다시.
 * 꺼짐인 채 한 번도 안 켰으면 아무것도 보내지 않는다 — 꺼진 길은 예전 그대로다
 */
let pixelSent = false;
function pushPixel() {
  if (IS_PHONE) return;
  const on = useDevTools.getState().pixel;
  if (!on && !pixelSent) return;
  pixelSent = on;
  ctrl?.setPixel(on);
  getRemoteNeko()?.setPixel(on);
}
useDevTools.subscribe((s, p) => { if (s.pixel !== p.pixel) pushPixel(); });
onRemoteNeko(pushPixel);

// 모니터 화면 자리면 엔진은 화면 창에 있다(remoteNeko). 여기 엔진은 쉰다 — 다른 자리로 돌아오면 NekoSlot 이 resume
useNekoStore.subscribe((s) => { if (s.stage.placement === "screen") ctrl?.pause(); });

/** 엔진이 만들어지면 다시 그린다(그 전엔 null). 모니터 화면 자리면 화면 창 엔진의 대리(준비 전엔 null). */
export function useNekoController(): NekoController | null {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      const off = onRemoteNeko(fn);
      return () => { subs.delete(fn); off(); };
    },
    () => (useNekoStore.getState().stage.placement === "screen" ? getRemoteNeko() : ctrl),
  );
}
