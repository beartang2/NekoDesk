import { useEffect, useState } from "react";
import { Segmented, SwitchRow } from "../components/ui";
import { IS_PHONE } from "../lib/platform";
import { useDevTools } from "./devTools";
import { useNekoController } from "./nekoHost";
import type { NekoPixel } from "./engine/neko-engine";

const DOT_OPTIONS = [{ value: "0", label: "작게" }, { value: "1", label: "보통" }, { value: "2", label: "크게" }] as const;
const OUTLINE_OPTIONS = [{ value: "off", label: "끔" }, { value: "in", label: "안쪽" }, { value: "mid", label: "중간" }, { value: "out", label: "바깥" }] as const;
const START: NekoPixel = { dot: 1, outline: "mid" };

/**
 * 개발자 칸의 도트 렌더 스위치(사용자 결정 2026-12-17 — 손으로 그린 도트 대신 렌더 방식만 바꿔 본다). 엔진이 그린 고양이·소품을
 * 화면에 내기 직전에 도트 아트처럼 바꾼다(neko/engine/pixel-render). 맥만 — 폰엔 칸이 없다. 기본 꺼짐, 앱을 다시 켜면 꺼진다.
 * 켜는 일은 nekoHost 가 방·거실 엔진과 마당 창 엔진에 같이 넘긴다
 */
export function NekoDevPixel() {
  const p = useDevTools((s) => s.pixel);
  const ctrl = useNekoController();
  const [cost, setCost] = useState<string | null>(null);
  // 켜진 동안 엔진이 120프레임마다 재는 프레임당 비용(마당은 다른 창이라 알림으로 온다)
  useEffect(() => ctrl?.on?.("pixelCost", (c) => setCost(`프레임당 그리기 ${c.draw.toFixed(2)}ms + 도트 변환 ${c.pass.toFixed(2)}ms · ${c.w}×${c.h}칸 · 층 합계 ${c.layers.toFixed(2)}ms`)), [ctrl]);
  useEffect(() => { if (!p) setCost(null); }, [p]);
  if (IS_PHONE) return null;

  const set = (patch: Partial<NekoPixel>) => useDevTools.setState({ pixel: { ...(p ?? START), ...patch } });
  return (
    <>
      <SwitchRow label="도트 렌더" checked={!!p} onChange={(on) => useDevTools.setState({ pixel: on ? START : null })} />
      <p className="settings-section__desc">고양이·소품·벽 선물·창문·가구를 도트 아트처럼 바꿔 봅니다. 앱을 다시 켜면 꺼집니다.</p>
      {p && (
        <>
          <div className="ui-switch-row">
            <span>도트 크기</span>
            <Segmented value={String(p.dot) as "0" | "1" | "2"} onChange={(v) => set({ dot: Number(v) as 0 | 1 | 2 })} options={[...DOT_OPTIONS]} />
          </div>
          <div className="ui-switch-row">
            <span>윤곽선</span>
            <Segmented value={p.outline === false || p.outline === "off" ? "off" : p.outline === true || p.outline === "out" ? "out" : p.outline === "in" ? "in" : "mid"} onChange={(outline) => set({ outline })} options={[...OUTLINE_OPTIONS]} />
          </div>
          <SwitchRow label="색 보존 톤" checked={!!p.keep} onChange={(keep) => set({ keep })} />
          <SwitchRow label="선명" checked={!!p.sharp} onChange={(sharp) => set({ sharp })} />
          {cost && <p className="settings-section__desc">{cost}</p>}
        </>
      )}
    </>
  );
}
