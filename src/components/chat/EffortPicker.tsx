import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Brain } from "lucide-react";
import { EFFORTS, claudeModelOf, findClaudeModel } from "../../lib/claude-models";
import { useEffort } from "../../lib/effort";
import { useSettingsStore } from "../../stores/settingsStore";
import { useLeaving } from "../Fold";
import "./EffortPicker.css";

/**
 * 입력창의 생각 깊이(Claude effort, 사용자 결정 2026-12-09): 아이콘 하나, 누르면 점 다섯(low → max). 지금 단계까지 점이 찬다.
 * 점 밑에 작은 단계 이름(지금 단계는 진하게). 아이콘 옆엔 글자 없음(좁은 폰에서 입력창이 안 줄게). Claude 프로필일 때만 보이고, 안 골랐으면 그 모델의 기본값 점이 켜져 있다(그때는 요청에 안 싣는다 — lib/effort).
 * 입력창은 위 가장자리를 흐리게 가려(mask) 그 위로 띄운 칸이 잘린다 — 칸은 body 에 띄운다.
 */
export function EffortPicker() {
  const model = claudeModelOf(useSettingsStore((s) => s.llmUrl));
  const chosen = useEffort((s) => s.effort);
  const pick = useEffort((s) => s.pick);
  const [at, setAt] = useState<{ right: number; bottom: number; fit?: true } | null>(null);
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

  // 칸은 아이콘 오른쪽 끝에 맞춰 뜬다. 이름이 붙어 넓어진 칸이 좁은 폰(320)에서 왼쪽으로 넘치면 화면 안으로 당긴다
  useLayoutEffect(() => {
    const left = pop.current?.getBoundingClientRect().left;
    if (!at || at.fit || left === undefined || left >= 8) return;
    setAt({ ...at, right: Math.max(8, at.right - (8 - left)), fit: true });
  }, [at]);

  // 닫혀도 잠깐(옅어지는 동안) 마지막 자리에 그려 둔다
  const [shownAt, leaving] = useLeaving(at);
  if (!model) return null;
  const info = findClaudeModel(model);
  const levels = info?.efforts ?? EFFORTS; // 모델이 받는 단계만
  if (!levels.length) return null;
  const now = chosen && levels.includes(chosen) ? chosen : info?.effort ?? "high";
  const level = levels.indexOf(now);
  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    setAt(at || !r ? null : { right: Math.max(8, window.innerWidth - r.right), bottom: window.innerHeight - r.top + 6 });
  };

  return (
    <>
      <button ref={button} className="composer__auto" onClick={toggle} aria-expanded={!!at} aria-label="생각 깊이" title={`생각 깊이 · ${now}`}>
        <Brain size={14} strokeWidth={2.25} />
      </button>
      {shownAt && createPortal(
        <div ref={pop} className={`effort${leaving ? " effort--out" : ""}`} role="radiogroup" aria-label="생각 깊이" style={{ right: shownAt.right, bottom: shownAt.bottom }}>
          {levels.map((e, i) => (
            <button
              key={e}
              role="radio"
              aria-checked={e === now}
              className={`effort__dot${i <= level ? " effort__dot--on" : ""}`}
              onClick={() => pick(e)}
            >
              {e}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
