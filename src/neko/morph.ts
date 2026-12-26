import { emitTo, listen } from "@tauri-apps/api/event";
import { useNekoApp } from "./director/stores";
import { doorTrip } from "./doorTrip";
import { useNekoStore, type NekoPlacement } from "./nekoStore";
import { gatherSoon, roomBurst, voxelRoomOn } from "./room/voxelRoomOn";
import { BURST_MS } from "./voxel/voxel-burst";
import { CAST_MS } from "./voxel/voxel-wizard";

/**
 * 네코 자리 옮기기(설정·심부름)와 그 사이의 변신(사용자 2026-12-24). 복셀 방·거실을 켰을 때만: 마당으로 갈 때 방의 네코가 마법사로 변신해 제 몸에 마법을 걸고(사용자 2026-12-25) 블록으로 흩어지고 마당에
 * 블록이 모여 2D 나 픽셀 네코(픽셀 모드 설정 그대로)가 된다. 돌아올 때는 반대. 방과 마당은 다른 창이라 반씩 나눠 한다. 방 ↔ 거실은 고양이 문으로 다닌다(doorTrip).
 * 한쪽 창이 답이 없으면(가려짐·막 뜨는 중) 기다리다 그냥 옮긴다 — 변신 때문에 네코가 갇히지 않게
 */
export type YardMorph = "arm" | "in" | "out" | "none";
const YARD = "neko-screen", LATE = CAST_MS + BURST_MS + 700;
const tell = (what: YardMorph) => emitTo(YARD, "neko-screen-morph", what).catch(() => {});
let busy = false, arrive = false, going: { to: NekoPlacement; end: Promise<void> } | null = null;
/** 마당 창이 이번에 처음 만들어지는 길이면 arm 을 받을 창이 아직 없다: 두 창이 같이 보는 곳에 적어 둔다 */
const COMING = "neko_morph_coming";
export const yardComing = (): boolean => { try { return Date.now() - Number(localStorage.getItem(COMING)) < 4000; } catch { return false; } };
const isRoom = (p: NekoPlacement): p is "sidebar" | "dock" => p !== "screen";
/** 이 길은 moveNeko 가 옮기는 모습까지 맡는다(변신·고양이 문). 아니면 바로 옮긴다 */
export const showsMove = (from: NekoPlacement, to: NekoPlacement): boolean => canMorph(from, to) || (from !== to && isRoom(from) && isRoom(to));
export const canMorph = (from: NekoPlacement, to: NekoPlacement): boolean => voxelRoomOn() && (from === "screen") !== (to === "screen") && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** 마당 창이 준비됐다(remoteNeko): 변신해 왔으면 모이게 한다. 복셀을 안 쓰면 아무 말도 안 한다 — 마당은 전처럼 바로 보인다 */
export function yardReady(): void { if (arrive || voxelRoomOn()) void tell(arrive ? "in" : "none"); arrive = false; }

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p.then(() => {}), new Promise<void>((ok) => setTimeout(ok, ms))]);
async function yardOut(): Promise<void> {
  // 마당에서 휘두르는 동안 감독도 같은 활동을 고른 것으로 둔다 — 안 그러면 감독이 제 계획으로 되돌려 휘두르다 만다
  const app = useNekoApp.getState(), was = app.chosen; app.choose("magic", LATE); const mine = useNekoApp.getState().chosen;
  let off: () => void = () => {}; const done = new Promise<void>((ok) => { void listen("neko-screen-morphed", () => ok()).then((f) => { off = f; void tell("out"); }, () => ok()); });
  await within(done, LATE); off(); if (useNekoApp.getState().chosen === mine) useNekoApp.setState({ chosen: was });
}
/** 네코 우클릭 메뉴에서 고른 것(room/CatMenu). 마당 창에서 골라도 메인 창이 한다(remoteNeko) */
export function pickCatMenu(p: { go?: NekoPlacement; pixel?: boolean }): void {
  if (p.go) void moveNeko(p.go);
  if (typeof p.pixel === "boolean") useNekoStore.getState().setAppearance({ pixel: p.pixel });
}
export async function moveNeko(to: NekoPlacement, share = true): Promise<void> {
  const from = useNekoStore.getState().stage.placement, go = () => useNekoStore.getState().setPlacement(to, share);
  // 변신하는 사이 또 골랐다: 같은 곳이면 하던 대로, 다른 곳이면 마친 뒤에 간다(순간이동하지 않게)
  if (busy && going) { if (going.to === to) return going.end; await going.end; return moveNeko(to, share); }
  if (to === from) return;
  if (busy || !showsMove(from, to)) { arrive = false; go(); return; }
  busy = true; let ended = () => {}; going = { to, end: new Promise<void>((ok) => { ended = ok; }) };
  try {
    if (isRoom(from) && isRoom(to)) { arrive = false; await doorTrip(to, go, () => useNekoStore.getState().stage.placement === from); return; }
    if (to === "screen") await within(roomBurst()?.("out") ?? Promise.resolve(), LATE); else await yardOut();
    if (useNekoStore.getState().stage.placement !== from) return; // 그사이 다른 데로 옮겨졌다
    if (to === "screen") { arrive = true; try { localStorage.setItem(COMING, String(Date.now())); } catch { /* 처음 한 번 번쩍일 뿐이다 */ } await tell("arm"); } else { arrive = false; gatherSoon(); }
    go();
  } finally { busy = false; going = null; ended(); }
}
