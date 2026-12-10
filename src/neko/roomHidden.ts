import { drawerShown, onDrawerShown } from "../lib/useShown";
import { useNekoStore } from "./nekoStore";
import type { NekoController } from "./engine/neko-engine";

/** 안 보이는 동안 시간을 흘리는 간격(ms). 엔진 advance 는 한 번에 0.5초까지 흘린다 — 1초에 두 번만 깬다 */
export const HIDDEN_TICK_MS = 500;

/**
 * 폰: 네코가 방(사이드바 — 대화 목록 장 안)에 있는데 장이 닫혀 안 보이면 엔진은 그리지 않는다(폰 발열 측정 2026-12-10 — 안 보이는
 * 캔버스를 1초 20장씩 그리고 있었다). 그동안도 네코의 시간은 흐른다: 느린 타이머로 엔진 advance 를 불러 활동이 끝나고 기분·상태가
 * 바뀐다(맥에서 주인이 다른 데스크탑에 가 고양이 창이 안 보일 때와 같은 길 — NekoScreen 의 ownerTimer). 장을 열거나 끌기 시작하면,
 * 네코가 거실로 옮기면 곧바로 지금 모습을 그린다(엔진 setShown). 맥은 장이 없어 늘 보인다(lib/useShown drawerShown). 끄는 함수를 돌려준다
 */
export function watchRoomHidden(ctrl: Pick<NekoController, "setShown" | "advance">): () => void {
  let hidden = false, timer: ReturnType<typeof setInterval> | undefined;
  const check = () => {
    const hide = useNekoStore.getState().stage.placement === "sidebar" && !drawerShown();
    if (hide === hidden) return;
    hidden = hide;
    ctrl.setShown(!hide);
    clearInterval(timer);
    timer = hide ? setInterval(() => ctrl.advance(HIDDEN_TICK_MS / 1000), HIDDEN_TICK_MS) : undefined;
  };
  const offDrawer = onDrawerShown(check);
  const offStore = useNekoStore.subscribe((s, prev) => { if (s.stage.placement !== prev.stage.placement) check(); });
  check();
  return () => { offDrawer(); offStore(); clearInterval(timer); if (hidden) ctrl.setShown(true); };
}
