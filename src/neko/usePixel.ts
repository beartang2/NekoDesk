import { useEffect, useMemo, useState } from "react";
import { useDevTools } from "./devTools";
import { dotSize } from "./engine/pixel-render";
import type { NekoPixel } from "./engine/neko-engine";

/** 엔진 밖 층이 보는 도트 렌더 상태: 설정(p)과 지금 화면 배율에서의 도트 한 칸(css px) */
export interface PixelState { p: NekoPixel; dot: number }

/**
 * 개발자 칸의 도트 렌더 스위치(devTools.pixel)를 엔진 밖 층(창문·가구·선물 정지 그림)이 따라 읽는다. 꺼져 있으면 null — 층은 옛 길 그대로다.
 * 화면 배율이 바뀌면(레티나 ↔ 1배 모니터로 옮김) 도트 한 칸도 다시 정한다(엔진도 같이 듣는다)
 */
export function usePixel(): PixelState | null {
  const p = useDevTools((s) => s.pixel);
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);
  useEffect(() => {
    if (!p || !window.matchMedia) return;
    let mq: MediaQueryList | null = null;
    const on = () => { setDpr(window.devicePixelRatio || 1); watch(); };
    const watch = () => { mq?.removeEventListener("change", on); mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`); mq.addEventListener("change", on); };
    watch();
    return () => mq?.removeEventListener("change", on);
  }, [p]);
  return useMemo(() => (p ? { p, dot: dotSize(p.dot, dpr) } : null), [p, dpr]);
}
