import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Brain } from "lucide-react";
import { EFFORTS, claudeModelOf, findClaudeModel } from "../lib/claude-models";
import { useEffort } from "../lib/effort";
import { useSettingsStore } from "../stores/settingsStore";
import "./EffortPicker.css";

/**
 * 입력창의 생각 깊이(Claude effort, 사용자 결정 2026-12-09): 아이콘 하나, 누르면 점 다섯(low → max). 지금 단계까지 점이 찬다.
 * 글자는 툴팁뿐. Claude 프로필일 때만 보이고, 안 골랐으면 그 모델의 기본값 점이 켜져 있다(그때는 요청에 안 싣는다 — lib/effort).
 * 입력창은 위 가장자리를 흐리게 가려(mask) 그 위로 띄운 칸이 잘린다 — 칸은 body 에 띄운다.
 */
export function EffortPicker() {
  const model = claudeModelOf(useSettingsStore((s) => s.llmUrl));
  const chosen = useEffort((s) => s.effort);
  const pick = useEffort((s) => s.pick);
  const [at, setAt] = useState<{ right: number; bottom: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [at]);

  if (!model) return null;
  const now = chosen ?? findClaudeModel(model)?.effort ?? "high";
  const level = EFFORTS.indexOf(now);
  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    setAt(at || !r ? null : { right: Math.max(8, window.innerWidth - r.right), bottom: window.innerHeight - r.top + 6 });
  };

  return (
    <>
      <button ref={button} className="composer__auto" onClick={toggle} aria-expanded={!!at} aria-label="생각 깊이" title={`생각 깊이 · ${now}`}>
        <Brain size={14} strokeWidth={2.25} />
      </button>
      {at && createPortal(
        <div ref={pop} className="effort" role="radiogroup" aria-label="생각 깊이" style={at}>
          {EFFORTS.map((e, i) => (
            <button
              key={e}
              role="radio"
              aria-checked={e === now}
              aria-label={e}
              title={e}
              className={`effort__dot${i <= level ? " effort__dot--on" : ""}`}
              onClick={() => pick(e)}
            />
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
