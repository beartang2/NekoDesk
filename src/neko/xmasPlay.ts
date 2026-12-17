import { actController, CHOSEN_MS } from "./nekoAct";
import { useNekoApp } from "./director/stores";
import { useNekoGifts } from "./gifts";
import { BOX_ID, HAT_ID, TREE_ID, TREE_STEPS, clearMade, markMade, pendingIds, setTreeK } from "./xmasDay";

/**
 * 크리스마스 물건이 생기는 연출(사용자 지시 2026-12-17): 네코가 물고 들어와 내려놓고(엔진 aim bring — 선물 물기·놓기 그대로), 트리는 곧이어 장식을 하나씩 단다
 * (네코가 곁에서 톡톡 — 선물 놀이 bat). 이 기기에서 그해 처음 보일 때 한 번. 엔진이 못 시작하면(고양이가 없다·산책 중·바쁘다) 얼마 뒤 그냥 보이게 한다 —
 * 연출을 기다리다 물건이 안 보이는 일이 없게. 순서: 트리 → 상자(24일). 때·목록은 xmasDay 가 안다(이 파일은 네코를 시키기만)
 */
const POLL_MS = 1500, GIVE_UP_MS = 90_000, DONE_MS = 45_000, STEP_MS = 450;
let driving = false, waiting: string | null = null;

function finish(id: string): void {
  waiting = null; driving = false;
  if (id === HAT_ID) { markMade(id); setTimeout(driveArrival, 1500); return; } // 모자가 툭 얹힌 뒤(엔진이 입은 것이 바뀐 걸 알아챈다) 다음 차례
  if (id === TREE_ID) { setTreeK(0); markMade(id); decorate(); } else { markMade(id); driveArrival(); }
}
/** 트리: 맨 트리가 놓인 뒤 네코가 곁에서 톡톡 치는 동안 장식이 하나씩 달리고 마지막에 별이 켜진다 */
function decorate(): void {
  const c = actController();
  if (c) { c.aim({ gift: TREE_ID, play: "bat" }); useNekoApp.getState().choose("giftplay", CHOSEN_MS); }
  let k = 0;
  const t = setInterval(() => {
    setTreeK(++k);
    if (k >= TREE_STEPS) { clearInterval(t); setTreeK(Infinity); driveArrival(); }
  }, STEP_MS);
}

/** 안 만들어진 물건이 있으면 하나씩 시킨다(이미 하는 중이면 아무것도 안 한다) */
export function driveArrival(): void {
  if (driving) return;
  const id = pendingIds(useNekoGifts.getState().gifts)[0];
  if (!id) return;
  driving = true;
  const t0 = Date.now();
  const tick = () => {
    if (pendingIds(useNekoGifts.getState().gifts)[0] !== id) { driving = false; driveArrival(); return; } // 다른 길로 만들어졌다·때가 지났다
    const c = actController();
    if (c && !(c as { away?: boolean }).away) {
      if (id === HAT_ID) { setTimeout(() => finish(id), 700); return; } // 모자는 네코를 시키지 않는다 — 엔진이 입은 것이 바뀌면 툭 얹는다
      c.aim({ gift: id, play: "carry", bring: id === BOX_ID ? "pocket" : true }); // 상자는 주머니에서 꺼낸다, 트리는 물어 온다
      useNekoApp.getState().choose("giftplay", CHOSEN_MS);
      waiting = id;
      setTimeout(() => { if (waiting === id) finish(id); }, DONE_MS); // 놓았다는 알림(decorPlayed)이 안 오면 그냥 보이게
      return;
    }
    if (Date.now() - t0 > GIVE_UP_MS) { finish(id); return; }
    setTimeout(tick, POLL_MS);
  };
  tick();
}
/** 엔진이 그 물건을 내려놓았다(decorPlayed) */
export function onXmasPlayed(id: string): void {
  if (waiting === id) finish(id);
}
/** 개발자 칸: 생기는 연출을 처음부터 다시 */
export function replayArrival(): void {
  waiting = null; driving = false;
  clearMade();
  driveArrival();
}
