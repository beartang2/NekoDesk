// 대화 창의 띠: 확인·되묻기·오류·요약(App.tsx 에서 옮김)
import ReactMarkdown from "react-markdown";
import { MD_PLUGINS, MD_SAFE } from "../../lib/chat/markdown";
import { ConfirmPreview } from "./ConfirmPreview";
import { stripThink } from "../../lib/replyTags";
import type { PendingConfirm, PendingClarify } from "../../hooks/useAgentLoop";
import type { PermissionDecision } from "../../agent/types";
import { ChevronDown } from "lucide-react";
import { Fold } from "../Fold";

/** 규칙 키에서 사람이 읽을 부분만 꺼낸다. `code.exec:shell:git status` → `git status`. */
function ruleLabel(ruleKey: string): string {
  const parts = ruleKey.split(":");
  return parts[parts.length - 1] || ruleKey;
}

export function ConfirmBanner({
  confirm,
  onResolve,
}: {
  confirm: PendingConfirm;
  onResolve: (decision: PermissionDecision) => void;
}) {
  // 위험 패턴에 걸린 건 규칙으로 미리 승인해둘 수 없다 — 매번 물어야 하므로
  // "세션 동안"·"항상" 버튼 자체를 감춘다.
  const canRemember = !confirm.isDangerous;
  return (
    <div className={`confirm-banner ${confirm.isDangerous ? "confirm-banner--danger" : ""}`}>
      <div className="confirm-banner__header">
        <span className="confirm-banner__tag">{confirm.language}</span>
        {confirm.isDangerous && (
          <span className="confirm-banner__warn">⚠ {confirm.dangerReason}</span>
        )}
      </div>
      <ConfirmPreview code={confirm.code} figures={confirm.figures} />
      <div className="confirm-banner__actions">
        <button className="confirm-banner__deny" onClick={() => onResolve("deny")}>
          거부
        </button>
        {canRemember && (
          <>
            <button
              className="confirm-banner__remember"
              onClick={() => onResolve("allow_session")}
              title={`이 세션 동안 ${confirm.ruleKey} 를 묻지 않아요`}
            >
              세션 동안
            </button>
            <button
              className="confirm-banner__remember"
              onClick={() => onResolve("allow_always")}
              title={`앞으로 ${confirm.ruleKey} 를 묻지 않아요`}
            >
              항상 ({ruleLabel(confirm.ruleKey)})
            </button>
          </>
        )}
        <button
          className={`confirm-banner__allow ${confirm.isDangerous ? "confirm-banner__allow--danger" : ""}`}
          onClick={() => onResolve("allow_once")}
        >
          한 번만
        </button>
      </div>
    </div>
  );
}

export function ClarifyBanner({ clarify, onAnswer }: { clarify: PendingClarify; onAnswer: (answer: string) => void }) {
  return (
    <div className="clarify-banner">
      <p className="clarify-banner__q">🐱 {clarify.question}</p>
      <div className="clarify-banner__opts">
        {clarify.options.map((opt) => (
          <button key={opt} className="clarify-banner__opt" onClick={() => onAnswer(opt)}>
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="error-banner">
      <span>{message}</span>
      <button className="error-banner__close" onClick={onDismiss}>
        ✕
      </button>
    </div>
  );
}

export function CompactSummaryBar({
  summary,
  expanded,
  onToggle,
}: {
  summary: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={`compact-tab ${expanded ? "compact-tab--open" : ""}`}>
      <button className="compact-tab__btn" onClick={onToggle} title="이전 대화 요약">
        <span className="compact-tab__icon">📦</span>
        <ChevronDown size={9} strokeWidth={2.4} className="compact-tab__chevron" aria-hidden="true" />
      </button>
      <Fold open={expanded} className="compact-tab__fold">
        <div className="compact-tab__panel">
          <div className="compact-tab__panel-inner">
            <ReactMarkdown remarkPlugins={MD_PLUGINS} components={MD_SAFE}>
              {stripThink(summary)}
            </ReactMarkdown>
          </div>
        </div>
      </Fold>
    </div>
  );
}
