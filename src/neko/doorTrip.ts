import { invoke } from "@tauri-apps/api/core";
import type { NekoController, NekoEvents } from "./engine/neko-engine";

/**
 * 고양이 문으로 자리를 오가는 길(사용자 2026-12-26 방 ↔ 거실, 2026-12-31 마당과 산책도). 문이 솟고 지나가는 것은 엔진이 하고(leave → "exit", enterFrom — engine/doorway) 여기는 차례만 잇는다:
 * 이쪽 문으로 다 나가면 자리를 바꾸고, 저쪽 문으로 들어온다. 사이드바가 거실 왼쪽에 있으니 방의 문은 오른쪽, 거실로 들어오는 문은 왼쪽이다. 마당은 네코 곁에 문이 서고 쪽도 그쪽 엔진이 고른다
 */
type Side = "left" | "right";
type Place = "sidebar" | "dock" | "screen";
/** 한 무대의 네코와 '지금 그 무대가 보이나' */
type Stage = { c: NekoController; seen: () => boolean };
export const DOOR_MS = { /** 이만큼 못 나가면 그냥 옮긴다(네코가 갇히지 않게) */ out: 25_000, again: 1000 };

let room: Stage | null = null, yard: Stage | null = null;
/** 산책 중이라 어느 무대에도 네코가 없다 */
let out = false;
/** 무대가 서기 전에 불러들였다: 서자마자 이쪽 문으로 */
let coming: Side | null = null;
/** 방·거실 엔진(nekoHost) */
export function setRoomNeko(r: Stage | null): void { room = r; if (r && coming) { r.c.enterFrom(coming); coming = null; } }
/** 마당 엔진의 대리(remoteNeko). 자리를 떠나면 null */
export const setYardNeko = (y: Stage | null): void => { yard = y; };

const calm = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** 앱 로그 한 줄: 문을 안 쓴 까닭 */
const say = (from: Place, why: string) => void invoke("walk_log", { line: `고양이 문(${from}): ${why}` }).catch(() => {});
/** 방·거실의 문 가운데 네코에게 가까운 쪽 */
const nearSide = (c: NekoController): Side => (c.stage.cat.x > c.stage.W / 2 ? "right" : "left");

/** 그 일이 일어나거나 ms 가 지날 때까지(지나면 null) */
export function once<K extends keyof NekoEvents>(c: NekoController, ev: K, ms: number): Promise<NekoEvents[K] | null> {
  return new Promise((ok) => { let off: () => void = () => {}; const t = setTimeout(() => { off(); ok(null); }, ms); off = c.on(ev, (p) => { clearTimeout(t); off(); ok(p); }); });
}
/** 불러들일 때마다 하나씩: 나가던 중이었으면 그만 재촉한다 */
let turn = 0;
/** 문으로 나간다. 창 위나 하던 놀이 중이면 마친 뒤에야 나서서 몇 번 이른다. 나간 쪽을 답한다(못 나갔으면 null) */
export async function walkOut(c: NekoController, side: Side, ms: number): Promise<Side | null> {
  const mine = turn, got = once(c, "exit", ms); c.leave(side); const again = setInterval(() => { if (turn === mine) c.leave(side); }, DOOR_MS.again), r = await got; clearInterval(again); return r;
}
/** 지금 자리에서 문으로 나간다. 무대가 없거나 안 보이면(폰의 닫힌 장·숨긴 마당) 기다리지 않는다. 문을 못 쓴 까닭은 앱 로그에 남긴다 — 네코가 순간이동했다는 신고를 가릴 수 있게 */
async function goOut(from: Place, side?: Side): Promise<Side | null> {
  const s = from === "screen" ? yard : room; if (!s?.seen()) { say(from, s ? "안 보여서 바로" : "무대가 없어 바로"); return null; }
  const mine = turn, r = await walkOut(s.c, side ?? (from === "screen" ? "right" : nearSide(s.c)), DOOR_MS.out); if (!r && turn === mine) say(from, "시간 안에 못 나감");
  return r;
}
/** 방·거실의 이쪽 문으로 들어온다. 자리가 화면에 붙기 전에 불러야 옛 자리의 네코가 비치지 않는다 */
function comeIn(side: Side): void { turn++; if (room) room.c.enterFrom(side); else coming = side; }

/** go = 자리를 바꾸기, still = 그사이 다른 데로 안 옮겨졌나, toYard = 마당 창에 문으로 나오라고 이르기(다른 창이라 morph 가 한다). 산책 중이거나 움직임 줄이기면 바로 옮긴다 */
export async function doorTrip(from: Place, to: Place, go: () => void, still: () => boolean, toYard: () => Promise<void>): Promise<void> {
  if (out || calm()) { say(from, out ? "산책 중이라 바로" : "움직임 줄이기라 바로"); go(); return; }
  await goOut(from, to === "dock" && from === "sidebar" ? "right" : undefined); if (!still()) return;
  if (to === "screen") await toYard();
  go(); if (to !== "screen") comeIn(to === "dock" ? "left" : "right");
}

let walkedBy: Side = "right";
/** 산책: 문으로 다 나갈 때까지(walk/useWalkDoor) */
export async function leaveForWalk(from: Place): Promise<void> { if (!calm()) walkedBy = (await goOut(from)) ?? "right"; }
/** 산책에서 돌아왔다: 나간 문으로 들어온다. 마당은 팻말을 거두며 그 자리 문으로 나온다(엔진 setAway). 아직 나가던 중이었으면 되돌아선다 */
export function backFromWalk(at: Place): void {
  if (!out) { turn++; (at === "screen" ? yard : room)?.c.turnBack(); return; }
  out = false; if (at !== "screen") comeIn(walkedBy);
}
/** 다 나갔다 */
export const walkedOff = (): void => { out = true; };
