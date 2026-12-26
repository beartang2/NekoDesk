import type { NekoController, NekoEvents } from "./engine/neko-engine";
import { useNekoApp } from "./director/stores";

/**
 * 방 ↔ 거실을 고양이 문으로 오가는 길(사용자 2026-12-26). 문이 솟고 지나가는 것은 엔진이 하고(leave → "exit", enterFrom — engine/doorway) 여기는 차례만 잇는다:
 * 이쪽 문으로 나가면 자리를 바꾸고, 저쪽 문으로 들어온다. 사이드바가 거실 왼쪽에 있으니 방의 문은 오른쪽, 거실로 들어오는 문은 왼쪽이다
 */
type Side = "left" | "right";
export const DOOR_MS = { /** 이만큼 못 나가면 그냥 옮긴다(네코가 갇히지 않게) */ out: 16_000, again: 1000, /** 자리를 옮긴 무대의 크기가 잡힐 틈 */ settle: 300 };
const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

let room: { c: NekoController; seen: () => boolean } | null = null;
/** 방·거실 엔진과 '지금 그 무대가 보이나'를 알린다(nekoHost) */
export const setRoomNeko = (r: typeof room): void => { room = r; };

/** 그 일이 일어나거나 ms 가 지날 때까지(지나면 null) */
export function once<K extends keyof NekoEvents>(c: NekoController, ev: K, ms: number): Promise<NekoEvents[K] | null> {
  return new Promise((ok) => { let off: () => void = () => {}; const t = setTimeout(() => { off(); ok(null); }, ms); off = c.on(ev, (p) => { clearTimeout(t); off(); ok(p); }); });
}
/** 그쪽으로 나간다(방·거실은 고양이 문, 마당은 모니터 끝). 가구·창 위나 하던 놀이 중이면 마친 뒤에야 나서서 몇 번 이른다 */
export async function walkOut(c: NekoController, side: Side, ms: number): Promise<boolean> {
  const got = once(c, "exit", ms); c.leave(side); const again = setInterval(() => c.leave(side), DOOR_MS.again), r = await got; clearInterval(again); return r !== null;
}
/** go = 자리를 바꾸기, still = 그사이 다른 데로 안 옮겨졌나. 무대가 없거나 움직임 줄이기면 바로 옮긴다. 안 보이는 쪽(폰의 닫힌 장)에서는 걸어 나가기를 기다리지 않는다 */
export async function doorTrip(to: "sidebar" | "dock", go: () => void, still: () => boolean): Promise<void> {
  if (!room || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { go(); return; }
  const { c, seen } = room;
  // 감독이 하던 놀이를 마치게 붙잡아 두고, 다 옮기면 푼다
  const app = useNekoApp.getState(), was = app.chosen; app.choose(null, DOOR_MS.out * 2); const mine = useNekoApp.getState().chosen;
  try {
    const { cat, W } = c.stage; if (seen()) await walkOut(c, to === "dock" || cat.x > W / 2 ? "right" : "left", DOOR_MS.out); if (!still()) return;
    // 옮기자마자 들어오게 하고(새 자리에 먼저 서 보이지 않게), 복셀이 새로 세워지며 문을 놓고 갔으면 한 번 더 이른다
    const side = to === "dock" ? "left" : "right"; go(); c.enterFrom(side); await sleep(DOOR_MS.settle); c.enterFrom(side);
  } finally { if (useNekoApp.getState().chosen === mine) useNekoApp.setState({ chosen: was }); }
}
