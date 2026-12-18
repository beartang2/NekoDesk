import { useEffect, useState } from "react";
import { SwitchRow } from "../components/ui";
import { IS_PHONE } from "../lib/platform";
import { useDevTools } from "./devTools";
import { useNekoController } from "./nekoHost";

/**
 * 개발자 칸의 도트 렌더 스위치(사용자 결정 2026-12-17 — 손으로 그린 도트 대신 렌더 방식만 바꿔 본다). 엔진이 그린 고양이·소품을
 * 화면에 내기 직전에 도트 아트처럼 바꾼다(neko/engine/pixel-render). 맥만 — 폰엔 칸이 없다. 기본 꺼짐, 앱을 다시 켜면 꺼진다.
 * 설정은 켜기/끄기 하나뿐이다(사용자 결정 2026-12-18 — 크기·윤곽선·색 보존 톤·선명을 지웠다: 한 칸 3px, 윤곽선은 늘).
 * 켜는 일은 nekoHost 가 방·거실 엔진과 마당 창 엔진에 같이 넘긴다
 */
export function NekoDevPixel() {
  const on = useDevTools((s) => s.pixel);
  const ctrl = useNekoController();
  const [cost, setCost] = useState<string | null>(null);
  // 켜진 동안 엔진이 120프레임마다 재는 프레임당 비용(마당은 다른 창이라 알림으로 온다)
  useEffect(() => ctrl?.on?.("pixelCost", (c) => setCost(`프레임당 그리기 ${c.draw.toFixed(2)}ms + 도트 변환 ${c.pass.toFixed(2)}ms · ${c.w}×${c.h}칸 · 층 합계 ${c.layers.toFixed(2)}ms`)), [ctrl]);
  useEffect(() => { if (!on) setCost(null); }, [on]);
  if (IS_PHONE) return null;

  return (
    <>
      <SwitchRow label="도트 렌더" checked={on} onChange={(pixel) => useDevTools.setState({ pixel })} />
      <p className="settings-section__desc">고양이·소품·벽 선물·창문·가구를 도트 아트처럼 바꿔 봅니다. 앱을 다시 켜면 꺼집니다.</p>
      {on && cost && <p className="settings-section__desc">{cost}</p>}
    </>
  );
}
