import { useEffect, useState, useSyncExternalStore } from "react";

/** 화면 그림을 다시 그려야 할 때(엔진이 iOS 가 그림을 버린 것을 알아챘다, neko/nekoHost) 창에 보내는 이벤트 */
export const REPAINT = "neko-repaint";

/**
 * 화면이 다시 보일 때마다·다시 그려야 할 때(REPAINT) 올라가는 수(늦게 비워지는 때를 위해 조금 뒤 한 번 더). 오래 뒤에 있다 오면(폰) iOS 가 캔버스 내용을
 * 버릴 수 있어(GPU 프로세스 정리 등), 바뀔 때만 그리는 캔버스는 이 값을 다시 그릴 조건에 넣는다. 고양이 엔진은 따로 한다(revive)
 */
export function useShown(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let t = 0;
    const on = () => {
      if (document.hidden) return;
      setN((k) => k + 1);
      clearTimeout(t);
      t = window.setTimeout(() => setN((k) => k + 1), 1500);
    };
    document.addEventListener("visibilitychange", on);
    window.addEventListener(REPAINT, on);
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener(REPAINT, on); clearTimeout(t); };
  }, []);
  return n;
}

/**
 * 대화 목록 장 안의 것(폰의 방 — 사이드바)이 지금 화면에 보이나. 폰(html.phone)에서는 장이 열려 있거나(html[data-drawer]) 끄는 중
 * (html.drag-drawer)일 때만 보인다. 맥은 늘 보인다
 */
export const drawerShown = (root: HTMLElement = document.documentElement): boolean =>
  !root.classList.contains("phone") || root.hasAttribute("data-drawer") || root.classList.contains("drag-drawer");
/** drawerShown 이 바뀔 때 알린다. 끄는 함수를 돌려준다 */
export function onDrawerShown(f: () => void): () => void {
  const mo = new MutationObserver(f);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-drawer", "class"] });
  return () => mo.disconnect();
}
/**
 * drawerShown 을 따라가는 값. 장이 닫혀 안 보이는 동안 계속 그리는 것(움직이는 선물·가구, 날씨 창문)을 멈추는 데 쓴다 —
 * 닫힌 장 속에서도 1초 20장씩 그리고 있었다(폰 발열 측정 2026-12-10)
 */
export const useDrawerShown = (): boolean => useSyncExternalStore(onDrawerShown, drawerShown, () => true);
