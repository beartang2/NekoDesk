import { useEffect, useRef } from "react";
import { IS_PHONE } from "../lib/platform";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import type { NekoActivity, NekoController, NekoDecorSpot, NekoEvents } from "./engine/neko-engine";
import { useNekoApp } from "./director/stores";
import { pixelOf, useNekoStore } from "./nekoStore";
import { pickCatMenu, yardReady } from "./morph";
import { setYardNeko } from "./doorTrip";
import type { CatMenuPick } from "./room/CatMenu";
import { decorItems, dropSpot, useNekoGifts, yardGeom, type NekoGift, type ScreenPick } from "./gifts";
import { listenGiftDrop } from "./giftDrop";
import { wearOf, type WearCtrl } from "./look/wearHost";
import { appEvents } from "../lib/events";
import { accentHex, onAccent } from "./furniture/furnitureHost";
import { isXmasId, onSeason, xmasBringing, xmasTap, xmasWear } from "./xmasDay";
import { breakSnowman, buildSnowman, meltSnowman, moveSnowman, noteCatScreen, onSnowman, yardSnowman } from "./weather/snowman";
import { spotOf } from "./engine/decor-draw";
import { rectFrom, type Other } from "./screen/carryOut";
import { onWeatherNow } from "./weather/weatherNow";
import type { SnowView } from "./engine/snowman";
import type { SnowProps } from "./engine/weather-play";
import { visibleAccent } from "./engine/tone";

/**
 * 메인 창 쪽 '모니터 화면' 자리 연결(docs/neko-screen-mode.md §4).
 *
 * 화면 자리면 엔진은 화면 창(neko-screen)에만 있다. 감독은 메인 창에 그대로 두고, 컨트롤러 자리에
 * 대리(remoteNeko)를 넣는다: 메서드를 부르면 `neko-cmd` 로 넘기고, 화면 창 엔진의 이벤트는
 * `neko-evt` 로 돌려받는다. 감독의 입력(세션·앱 상황·배고픔)을 화면 창으로 다 옮기는 것보다 작다.
 */

export const SCREEN_LABEL = "neko-screen";
export interface NekoCmd { m: string; args: unknown[] }
export interface NekoEvt { ev: keyof NekoEvents; payload?: unknown }

/** 화면 고양이를 만진 것도 '앱을 쓰는 중'(5분 졸음 시계를 다시 건다). 다른 앱 입력은 세지 않는다 */
const TOUCH: ReadonlySet<string> = new Set(["pet", "nyang", "annoyed", "grab"]);

type Send = (cmd: NekoCmd) => void;
const sendToScreen: Send = (cmd) => void emitTo(SCREEN_LABEL, "neko-cmd", cmd).catch(() => {});

const listeners = new Map<string, Set<(p: unknown) => void>>();
function addListener(ev: string, fn: (p: unknown) => void): () => void {
  let s = listeners.get(ev);
  if (!s) listeners.set(ev, (s = new Set()));
  s.add(fn);
  return () => s.delete(fn);
}
let remote: NekoController | null = null;
const subs = new Set<() => void>();
const notify = () => subs.forEach((fn) => fn());

export const getRemoteNeko = (): NekoController | null => remote;
/** 고양이가 있는 마당 모니터(neko.act 가 선물을 마당에 내려놓을 때). 모르면 없음 = 주 모니터 */
export const catScreen = (): string | undefined => screens?.cat ?? undefined;
export function onRemoteNeko(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** 화면 창에서 온 엔진 이벤트를 대리의 on(...) 구독자에게 */
export function dispatchEvt({ ev, payload }: NekoEvt): void {
  if (TOUCH.has(ev)) useNekoApp.getState().markActive();
  listeners.get(ev)?.forEach((fn) => fn(payload));
}

/** 엔진의 값 읽기(neko-engine.d.ts readonly). 대리는 모르므로 undefined — 명령 보내는 함수로 답하면 값처럼 쓰다 깨진다 */
const READ_ONLY: ReadonlySet<string> = new Set(["away", "region", "stage", "held", "perch", "flyCross", "dreaming", "mouth", "head", "cat", "S", "W", "H", "floorY", "basket", "wandToy", "wandLine", "frames", "activities", "leftovers", "devFlyBlock", "headphones"]);

/**
 * 대리 컨트롤러. 따로 다루는 것 말고는 무엇을 부르든 그대로 화면 창에 넘긴다(엔진에 메서드가 늘어도
 * 여기를 안 고쳐도 되게). 값을 돌려줘야 하는 것만 여기서 답한다.
 */
export function createRemoteNeko(send: Send = sendToScreen): NekoController {
  // 스케줄러가 act() 직후 동기로 읽는다. 먼저 바꿔 두고 화면 창의 activity 이벤트로 바로잡는다 —
  // 안 바로잡으면 엔진이 끝낸 한 번짜리(발도장·간식)를 아직 하는 줄 알아 다시 시키지 못한다
  let activity: NekoActivity | null = null;
  addListener("activity", (a) => { activity = (a as NekoActivity | null) ?? null; });
  // 곁들임(docs/neko-activity-mix.md §1.12)도 같다: 보내면서 바꿔 두고, 화면 창이 거절하거나 끝내면 side 이벤트로 바로잡는다.
  // 화면 창이 새로 준비되면 감독이 새 스케줄러로 처음부터 다시 보내므로 따로 다시 보낼 것은 없다
  let side: NekoActivity | null = null;
  addListener("side", (a) => { side = (a as NekoActivity | null) ?? null; });
  // 감독이 혼자 놀 거리를 고를 때 읽는 값. 대리가 함수를 돌려주면 늘 참으로 읽혀 선물이 없어도 선물 놀이를 골랐다
  // — 선물 수는 엔진에 넘긴 마당 선물(pushDecor)로, 창 탐험 가능은 화면 창이 알린 값(neko-screen-tower)으로 답한다
  const own: Record<string, unknown> = {
    on: addListener,
    // 선물 창 그림자 색도 맞추게 적어 둔다
    setTheme: (t: { dark: boolean }) => { dark = !!t?.dark; send({ m: "setTheme", args: [t] }); pushDecor(); },
    act: (a: NekoActivity | null) => { activity = a ?? null; send({ m: "act", args: [a] }); },
    mix: (a: NekoActivity | null) => { side = a ?? null; send({ m: "mix", args: [a] }); return true; },
    // 반환값을 쓰는 곳은 NekoSlot 문지르기뿐이다. 화면 자리에선 화면 창이 직접 문지른다
    react: (k: string) => { send({ m: "react", args: [k] }); return true; },
    hit: () => false,
    // 마당 바탕 밝기는 화면 창이 화면을 읽어 직접 넣는다(NekoScreen) — 방 벽 값이 덮으면 안 돼 안 넘긴다
    setBackdrop: () => {},
    hitCarry: () => null,
    carryRect: () => null,
    carried: () => [],
    drop: (id?: string) => { send({ m: "drop", args: [id] }); return []; },
    getAppearance: () => useNekoStore.getState().appearance,
    reroll: () => useNekoStore.getState().appearance.seed,
  };
  return new Proxy({} as NekoController, {
    get(_, key) {
      if (key === "activity") return activity;
      if (key === "side") return side;
      if (key === "carrying") return false;
      if (key === "decorCount") return engineDecor;
      if (key === "towerOk") return towerOk;
      // 마당엔 가구가 없다. 함수로 답하면 감독의 혼자 놀기 고르기가 furniture.find 에서 멈춰, 마당에선 혼자 놀기(선물 툭툭 포함)가 아예 안 돌았다
      if (key === "furniture") return [];
      if (typeof key !== "string" || key === "then" || READ_ONLY.has(key)) return undefined; // 값은 화면 창 엔진에만 있다 — 명령으로 보내지 않는다
      return own[key] ?? ((...args: unknown[]) => send({ m: key, args }));
    },
  });
}

// ── 모니터별 마당 선물(docs/neko-screen-mode.md §8-1) ──────────────────────────────
// 모니터마다(고양이가 있는 모니터도) 선물 창이 그 모니터의 선물을 그리고 직접 받는다(끌기·'정리'). 엔진은 고양이
// 모니터 선물을 다 알지만(놀 거리 고르기) 갖고 노는 동안 잡은 것(decorHeld)만 그린다 — 그건 선물 창에서 뺀다.

interface ScreenInfo { id: string; rect: [number, number, number, number]; layout: { w: number; h: number; ground: number }; decor: string; wall?: string }
interface Screens { screens: ScreenInfo[]; main: string; cat: string | null }
/** Rust 가 알린 모니터 목록(neko-screens). 모르면 null — 그땐 모니터를 가리지 않는다(예전처럼) */
let screens: Screens | null = null;
let dark = false;
/** 엔진(고양이 모니터)에 넘긴 선물 수·창 탐험을 할 만한가(화면 창 엔진 towerOk). 대리 컨트롤러가 답한다 */
let engineDecor = 0;
let towerOk = false;
/** 엔진이 갖고 노느라 잡은 선물(고양이 모니터). 엔진이 새로 뜨거나 고양이가 건너가면 비운다 */
let held = new Set<string>();
const pickFor = (id: string): ScreenPick | undefined =>
  screens ? { id, main: screens.main, known: screens.screens.map((s) => s.id) } : undefined;

/**
 * 엔진엔 고양이 모니터 선물을, 선물 창엔 저마다 자기 모니터 선물을 넘긴다(고양이 모니터는 잡은 것 빼고). 선물 창은
 * 받을 때만 다시 그린다. heldOnly: 잡은 것만 바뀌었다 — 고양이 모니터 선물 창에만
 */
function pushDecor(heldOnly = false): void {
  const gifts = useNekoGifts.getState().gifts;
  if (!heldOnly) {
    const pick = screens ? pickFor(screens.cat ?? screens.main) : undefined, items = decorItems(gifts, "screen", pick);
    engineDecor = items.length;
    remote?.setDecor([...items, ...xmasBringing(gifts, "screen", pick)]); // 뒤엣것: 아직 안 놓인 크리스마스 물건(네코가 물고 들어온다)
  }
  if (!screens) return;
  const scale = useNekoStore.getState().stage.screenScale;
  for (const s of screens.screens) {
    if (heldOnly && s.id !== screens.cat) continue;
    const all = decorItems(gifts, "screen", pickFor(s.id));
    const items = s.id === screens.cat ? all.filter((d) => !held.has(d.id)) : all;
    const others: Other[] = screens.screens.filter((o) => o !== s).map((o) => ({ id: o.id, decor: o.decor, rect: rectFrom(s, o) })); // 끌어서 넘어갈 수 있는 모니터들
    const frame = { others, W: s.layout.w, H: s.layout.h, floorY: s.layout.ground, scale, dark, screen: s.id, accent: accentHex(), pixel: pixelOf(useNekoStore.getState().appearance) }; // accent: 크리스마스 꾸밈의 포인트 색 · pixel: 픽셀 모드 도트 크기
    // 벽에 건 것(액자)은 액자 창(앱 창 아래 층 — 사용자: 액자는 다른 창 뒤로), 나머지는 선물 창. 옛 Rust(액자 창 없음)면 다 선물 창
    const wall = s.wall ? items.filter((d) => d.surface === "wall") : [];
    void emitTo(s.decor, "neko-decor-items", { ...frame, items: s.wall ? items.filter((d) => d.surface !== "wall") : items }).catch(() => {});
    if (s.wall) void emitTo(s.wall, "neko-decor-items", { ...frame, items: wall }).catch(() => {});
  }
  if (!heldOnly) pushSnow();
}

/** 마당에 남은 눈사람(neko/snowman): 그 모니터 선물 창에만 보내고 다른 선물 창엔 null */
function pushSnow(): void {
  if (!screens) return;
  noteCatScreen(screens.cat ?? screens.main);
  const v = yardSnowman(), scale = useNekoStore.getState().stage.screenScale, raw = accentHex();
  const pixel = pixelOf(useNekoStore.getState().appearance); // 픽셀 모드 도트 크기(끄면 null) — 완성돼 남은 눈사람도 만드는 동안(엔진)과 같은 도트로
  // 포인트 색이 그대로면 엔진이 쌓을 때 쓴 색(바탕에 맞춘 것)으로 — 넘겨받을 때 안 튀게. 바꿨으면 새 색으로
  const accent = v?.acc && v.base === raw ? v.acc : /^#[0-9a-f]{6}$/i.test(raw) ? visibleAccent(raw, dark ? 0.15 : 0.93, !dark) : raw; // 새 색: 엔진이 바탕을 모를 때와 같이 앱 바탕에서 묻히지 않게(모자·목도리)
  for (const s of screens.screens) {
    const view: SnowView | null = v?.screen === s.id
      ? { id: v.id, u: v.u, levels: v.levels, m: v.m, rot: v.rot, props: v.props, melting: (v.temp ?? 0) > 0, hold: snowHold, W: s.layout.w, H: s.layout.h, floorY: s.layout.ground, scale, accent, dark, pixel } : null;
    void emitTo(s.decor, "neko-snowman", view).catch(() => {});
  }
  // 네코가 이 모니터에 있으면 가끔 눈사람 쪽을 흘끗(엔진이 한가할 때 눈동자만). 바뀔 때만·새 엔진엔 다시
  const u = v && v.screen === (screens.cat ?? screens.main) ? v.u : null;
  if (remote && (snowTold?.r !== remote || snowTold.u !== u)) { snowTold = { r: remote, u }; remote.setSnowman(u); }
}
let snowTold: { r: NekoController; u: number | null } | null = null;
/** 방금 쌓은 눈사람을 고양이 창(엔진)이 아직 그리는 동안 — 선물 창은 살랑·반짝을 시작하지 않는다. 엔진이 활동을 끝내면(또는 25초 뒤) 걷는다 */
let snowHold = false, snowHoldT: ReturnType<typeof setTimeout> | undefined;
function releaseSnow(): void {
  if (!snowHold) return;
  snowHold = false;
  clearTimeout(snowHoldT);
  pushSnow();
}

/** 마당 엔진에 입은 것을(docs/neko-wear.md §5). 같은 값이면 다시 안 보낸다 — 새로 선 엔진(fresh)은 아무것도 안 입었으니 보낸다 */
let wornKey = "";
function pushWear(fresh = false): void {
  const w = xmasWear(wearOf(useNekoGifts.getState().gifts)), key = JSON.stringify(w);
  if (!remote || (!fresh && key === wornKey)) return;
  wornKey = key;
  (remote as WearCtrl).setWear?.(w);
}

/**
 * 마당 한 모니터의 공중(x, y = 물건 가운데)에 놓은 액자 아닌 선물: 바닥 자리로 저장하고(place), 그 모니터 선물 창이
 * 거기서부터 떨어지는 모습을 보이게 알린다(neko-decor-fall — 선물 창이 받은 바닥 자리까지 fallStep). 액자·바닥 근처면 그대로 놓기만
 */
export function placeInYard(id: string, screen: string, x: number, y: number, w: number, ground: number): void {
  if (isXmasId(id)) { // 크리스마스 트리·상자: 선물함에 없다 — 놓인 모니터와 바닥 위 가로 자리만 적고(옮겨 가고), 그 모니터 선물 창이 놓은 높이부터 떨어지는 모습을 보인다
    const to = screens?.screens.find((o) => o.id === screen)?.decor;
    if (to) void emitTo(to, "neko-decor-fall", { id, x, y }).catch(() => {}); // 물건보다 먼저 — 바닥에 한 번 비쳤다 떨어지지 않게
    useNekoGifts.getState().place(id, { surface: "floor", u: spotOf(x, ground, 0, yardGeom(w, ground)).u }, "screen", screen);
    return;
  }
  const g = useNekoGifts.getState().gifts.find((o) => o.id === id);
  if (!g) return;
  const spot = dropSpot(g, "screen", x, y, yardGeom(w, ground));
  const label = screens?.screens.find((o) => o.id === screen)?.decor;
  if (label && spot.surface === "wall" && !g.frame) void emitTo(label, "neko-decor-fall", { id, x, y }).catch(() => {});
  useNekoGifts.getState().place(id, spot, "screen", screen);
}

/** 화면 창·선물 창에서 끌던 선물을 다른 모니터 위에서 놓았다: 그 모니터 자리(x, y 는 그 모니터 왼쪽 위 기준)로 옮긴다 */
function putOn({ id, screen, x, y, gx, gy }: { id: string; screen: string; x: number; y: number; gx?: number; gy?: number }): void {
  const s = screens?.screens.find((o) => o.id === screen);
  if (!s) return;
  const snow = yardSnowman();
  if (snow && snow.id === id) { putSnowOn(snow.id, screen, s, x - (gx ?? 0), y - (gy ?? 0)); return; }
  placeInYard(id, screen, x, y, s.layout.w, s.layout.ground);
}
/**
 * 끌던 눈사람을 다른 모니터 위에서 놓았다: 그 모니터로 옮기고(저장), 그 모니터 선물 창이 놓은 높이부터 내려앉게 알린다.
 * x, y = 그 모니터에서 몸 바닥 가운데가 있던 자리(커서에서 잡은 점을 뺀 것) — 먼저 알려야 눈사람이 오기 전에 자리를 안다
 */
function putSnowOn(id: string, screen: string, s: ScreenInfo, baseX: number, baseY: number): void {
  const S = yardGeom(s.layout.w, s.layout.ground).S, m = Math.min(s.layout.w / 2, 70 * S), x = Math.min(s.layout.w - m, Math.max(m, baseX));
  void emitTo(s.decor, "neko-snowman-drop", { id, x, lift: Math.max(0, s.layout.ground - baseY) }).catch(() => {});
  moveSnowman(id, x / s.layout.w, screen);
}

let linked = false;
/** 화면 창에 준비 신호를 다시 달라고 한다. 창이 아직 없으면 아무도 안 받는다 — 그땐 창이 뜨며 스스로 보낸다 */
const ping = () => void emitTo(SCREEN_LABEL, "neko-screen-ping").catch(() => {});

/** 메인 창에서 한 번. 화면 창이 준비되면 대리를 세우고, 자리를 떠나면 내린다 */
export function link(): void {
  if (linked) return;
  linked = true;
  const isScreen = () => useNekoStore.getState().stage.placement === "screen";
  void listen<NekoEvt>("neko-evt", (e) => { if (remote) dispatchEvt(e.payload); }).catch(() => {});
  void listen("neko-screen-ready", () => {
    if (!isScreen()) return;
    remote = createRemoteNeko();
    setYardNeko({ c: remote, seen: () => !useNekoApp.getState().screenHidden });
    held = new Set(); // 새 엔진은 아무것도 안 잡았다(바뀔 때만 알린다)
    remote.setAppearance(useNekoStore.getState().appearance);
    const { screenScale, screenFps } = useNekoStore.getState().stage;
    void emitTo(SCREEN_LABEL, "neko-screen-scale", screenScale).catch(() => {});
    void emitTo(SCREEN_LABEL, "neko-screen-fps", screenFps).catch(() => {});
    pushDecor(); // 마당에 놓인 선물(이 모니터 것)
    pushWear(true); // 입은 것
    remote.setAway(awayNow, { music: awayMusic }); // 산책 중이면 팻말(음악을 듣다 나갔으면 음표)
    if (useNekoApp.getState().chosen?.kind !== null) remote.comeBack(); // 전에 걸어 나간 채면 화면 안으로(심부름 중이면 심부름이 걸어 들어오게 한다)
    yardReady(); // 변신해 왔으면 블록이 모이고, 걸어왔으면 문으로 나온다
    notify(); // useNekoController 가 대리를 주고, 감독이 새 스케줄러로 계획을 처음부터 다시 그린다
  }).catch(() => {});
  // 마당 선물: 바뀌면 다시 넘기고, 화면 창에서 끌어 옮기거나 갖고 놀거나 '정리'를 누르면 선물함에 적는다
  void useNekoGifts.getState().load();
  useNekoGifts.subscribe((s, p) => {
    if (s.gifts === p.gifts) return;
    pushWear();
    // 선물함 '놓기·걸기·여기로'는 모니터를 모른다(다른 창): 마당에 새로 놓인 것은 고양이가 있는 모니터로 — 주 모니터로
    // 가면 고양이가 다른 모니터에 있을 때 사용자가 못 본다. 이미 마당에 있던 것(예전에 놓아 모니터가 없는 것)·막 불러온 것은 그대로
    const cat = screens?.cat;
    const moved = (g: NekoGift) => { const was = p.gifts.find((o) => o.id === g.id); return !!was && was.placed?.at !== "screen"; };
    const fresh = cat ? s.gifts.filter((g) => g.placed?.at === "screen" && !g.placed.screen && moved(g)) : [];
    if (fresh.length) { for (const g of fresh) useNekoGifts.getState().place(g.id, "auto", "screen", cat!); return; } // 다시 불려 그때 넘긴다
    pushDecor();
  });
  // 모니터 목록·고양이가 건너감·선물 창이 새로 뜸: 다시 나눈다
  void listen<Screens>("neko-screens", (e) => {
    if (e.payload.cat !== screens?.cat) held = new Set();
    screens = e.payload;
    pushDecor();
  }).catch(() => {});
  void invoke<Screens | null>("neko_screen_screens").then((s) => { if (s && !screens) { screens = s; pushDecor(); } }).catch(() => {});
  void listen("neko-decor-ready", () => pushDecor()).catch(() => {});
  // 마당에 남는 눈사람: 다 쌓으면 남기고, 누르면 치우고, 기온 따라 녹인다(1분마다·날씨를 새로 받으면)
  addListener("snowman", (p) => {
    const before = yardSnowman();
    snowHold = true; // 이 눈사람이 처음 선물 창에 갈 때부터 hold
    buildSnowman(screens?.cat ?? screens?.main, { ...(p as { u: number; levels: number; rot?: number[]; accent?: string; props?: SnowProps }), base: accentHex() });
    if (yardSnowman() === before) snowHold = false;
    else { clearTimeout(snowHoldT); snowHoldT = setTimeout(releaseSnow, 25_000); }
  });
  addListener("activity", (k) => { if (k !== "snowman") releaseSnow(); });
  void listen<{ id: string }>("neko-snowman-broke", (e) => breakSnowman(e.payload.id)).catch(() => {});
  void listen<{ id: string; u: number; screen?: string }>("neko-snowman-move", (e) => moveSnowman(e.payload.id, e.payload.u, e.payload.screen)).catch(() => {}); // 끌어서 같은 모니터 안에서 옮겼다
  onSnowman(pushSnow);
  setInterval(() => meltSnowman(), 60_000);
  onWeatherNow(() => meltSnowman());
  void listen<{ id: string; screen: string; x: number; y: number }>("neko-screen-put-on", (e) => putOn(e.payload)).catch(() => {});
  // 선물 창에서 끌어 옮김(그 모니터 안)
  void listen<{ id: string; screen: string } & NekoDecorSpot>("neko-decor-move", (e) => {
    const { id, screen, ...spot } = e.payload;
    useNekoGifts.getState().place(id, spot, "screen", screen, true); // 선물 창이 알린 벽 자리 = 걸기 링이 다 찬 것
  }).catch(() => {});
  addListener("decorHeld", (p) => { held = new Set(p as string[]); pushDecor(true); });
  // 엔진 안에서 끌어 옮김(갖고 노느라 잡은 것) = 고양이가 있는 모니터 안. 그 모니터로 적는다(빠진 모니터 것을 주 모니터에서 옮기면 주 모니터 것이 된다)
  addListener("decorMove", (p) => { const { id, ...spot } = p as { id: string } & NekoDecorSpot; useNekoGifts.getState().place(id, spot, undefined, screens?.cat ?? undefined, true); });
  addListener("decorPlayed", (p) => { const { id, at } = p as { id: string; at: number }; useNekoGifts.getState().played(id, at); if (isXmasId(id)) void import("./xmasPlay").then((m) => m.onXmasPlayed(id)); });
  addListener("decorTap", (p) => xmasTap((p as { id: string }).id)); // 엔진이 갖고 노는 상자를 눌렀다(화면 창이 이 사건을 넘겨 줄 때)
  // 마당에서 사용자가 던졌다(엔진이 잡은 것 — 엔진이 가까울 때만 알린다): 감독 놀아주기로(방·거실은 nekoHost 가 같은 일)
  addListener("play", (p) => useNekoApp.getState().play((p as { kind: "chase" | "wand" }).kind));
  // 선물 창에서 던진 것이 굴러가다 섰다(그 모니터 바닥 자리는 neko-decor-move 로 먼저 왔다): 고양이가 그 모니터에 있고, 던진 자리나
  // 선 자리가 가까우면 쫓는다(from = 손을 놓은 x — 마당은 넓어 세게 던지면 고양이 곁에서 던져도 멀리 굴러가 섰다)
  // self: 혼자 달린 것(shape.run) — 고양이가 볼 때만 쫓는다(엔진이 가린다)
  void listen<{ id: string; screen: string; from?: number; self?: boolean }>("neko-decor-thrown", (e) => {
    if (remote && !awayNow && screens?.cat === e.payload.screen) remote.chaseDecor(e.payload.id, e.payload.from, e.payload.self === true);
  }).catch(() => {});
  void listen<CatMenuPick>("neko-cat-menu", (e) => pickCatMenu(e.payload)).catch(() => {}); // 마당에서 네코 우클릭
  void listen<string>("neko-screen-put", (e) => useNekoGifts.getState().place(e.payload, null)).catch(() => {});
  void listen<string>("neko-decor-tap", (e) => xmasTap(e.payload)).catch(() => {}); // 선물 창에서 눌렀다(크리스마스 상자)
  onSeason(() => { pushWear(); pushDecor(); }); // 크리스마스 모자·트리·상자(때가 바뀌거나 상자를 여는 중)
  onAccent(() => pushDecor()); // 포인트 색이 바뀌면 트리·상자·모자 색도
  void listen<boolean>("neko-screen-tower", (e) => { towerOk = e.payload === true; }).catch(() => {});
  // 고양이 메뉴 '숨기기'·다시 보임(Rust). 감독은 숨긴 동안 아무 활동도 안 시킨다
  void listen<boolean>("neko-screen-hidden", (e) => useNekoApp.getState().setScreenHidden(e.payload)).catch(() => {});
  useNekoStore.subscribe((s, p) => {
    if (s.appearance !== p.appearance) remote?.setAppearance(s.appearance);
    if (s.stage.screenScale !== p.stage.screenScale || pixelOf(s.appearance) !== pixelOf(p.appearance)) pushDecor(); // 픽셀 모드: 마당 선물도 같은 도트로

    if (s.stage.placement !== p.stage.placement) {
      if (s.stage.placement !== "screen") { remote = null; setYardNeko(null); }
      // 다른 자리에 갔다 돌아왔다: 화면 창은 숨겨 둔 채 살아 있어서 준비 신호를 다시 보내지 않는다.
      // 다시 달라고 해야 대리가 서고 외형·감독 명령이 넘어간다
      else if (!remote) ping();
      notify();
    }
  });
  // 첫마디 말풍선(NekoSays): 네코가 마당에 있으면 화면 창이 머리 위에 띄운다(모니터 안). 산책 중(팻말)엔 안 띄운다
  appEvents.on("nekoSays", (text) => { if (isScreen() && remote && !awayNow) void emitTo(SCREEN_LABEL, "neko-screen-says", text).catch(() => {}); });
  // 메인 창이 다시 떴는데 화면 창은 살아 있을 때(개발 중 새로 고침): 준비 신호를 다시 받는다
  ping();
}

// 아이폰의 userAgent 에도 "like Mac OS X" 가 있어 폰은 따로 뺀다
const IS_MAC = !IS_PHONE && typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
/** 지금 산책 중인가. 화면 창이 새로 준비되면(다른 자리에서 돌아옴 등) 그때도 팻말 상태를 맞춰 준다 */
let awayNow = false;
let awayMusic = false;

/** App 에서: 자리·산책·'항상 위'·크기에 맞춰 화면 창을 띄우거나 숨긴다 */
export function useNekoScreen(away: boolean, music = false): void {
  const placement = useNekoStore((s) => s.stage.placement);
  const onTop = useNekoStore((s) => s.stage.screenOnTop);
  const scale = useNekoStore((s) => s.stage.screenScale);
  const fps = useNekoStore((s) => s.stage.screenFps);
  // 산책 중에도 화면 창은 둔다: 고양이 대신 마당에 팻말이 선다(엔진 setAway). 팻말은 누를 수 없어 클릭은 지나간다
  const on = IS_MAC && placement === "screen";
  const shown = useRef(false);
  useEffect(() => { awayNow = away; awayMusic = music; getRemoteNeko()?.setAway(away, { music }); }, [away, music]);

  // 선물함에서 끌어 놓기(giftDrop)도 맥 메인 창에서 한 번 — 마당·방·거실 어디로든
  useEffect(() => { if (IS_MAC) { link(); listenGiftDrop(); } }, []);
  useEffect(() => {
    if (!on && !shown.current) return; // 한 번도 안 띄웠으면 창을 만들지 않는다
    shown.current = true;
    invoke("neko_screen_show", { on, onTop }).catch(console.warn);
  }, [on, onTop]);
  useEffect(() => {
    if (on) void emitTo(SCREEN_LABEL, "neko-screen-scale", scale).catch(() => {});
  }, [on, scale]);
  useEffect(() => {
    if (on) void emitTo(SCREEN_LABEL, "neko-screen-fps", fps).catch(() => {});
  }, [on, fps]);
}
