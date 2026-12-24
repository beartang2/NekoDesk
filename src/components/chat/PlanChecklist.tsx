import { AnimatePresence, motion } from "motion/react";
import type { PlanStep } from "../../agent/loop/plan";
import { EASE } from "../ui";
import "./PlanChecklist.css";

/**
 * 에이전트가 세운 작업 계획. 사용자용 할 일 목록이 아니라 "지금 이 요청을 어떻게
 * 끝낼 것인가" 이므로 채팅 메시지 안에 붙는다.
 *
 * 작업 중에만 보인다. 끝나면 접히며 사라진다 — 끝난 일의 체크리스트는 답 위에서
 * 자리만 차지한다.
 */
export function PlanChecklist({ steps, open }: { steps: PlanStep[]; open: boolean }) {
  const done = steps.filter((s) => s.status === "done").length;

  return (
    <AnimatePresence initial={false}>
      {open && steps.length > 0 && (
        <motion.div
          // 바깥 여백까지 같이 접히게 높이를 이 껍데기에서 줄인다.
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={EASE}
          style={{ overflow: "hidden" }}
        >
          <div className="plan-checklist">
            <div className="plan-checklist__header">
              계획 {done}/{steps.length}
            </div>
            <ol className="plan-checklist__list">
              {steps.map((step, i) => (
                <li
                  key={`${i}-${step.text}`}
                  className={`plan-checklist__item ${
                    step.status === "done" ? "plan-checklist__item--done" : ""
                  }`}
                >
                  {/* reactbits 의 SpringCheck: 네모가 차오르며 살짝 부풀고, 체크가 그려지고,
                      한 박자 늦게 줄이 그어진다. 끝난 단계가 "방금 끝났다" 로 읽힌다. */}
                  <span className="plan-check" aria-hidden="true">
                    <span className="plan-check__ring" />
                    <span className="plan-check__fill" />
                    <svg className="plan-check__tick" viewBox="0 0 24 24">
                      <path d="M6 12.5 10.5 17 18 7.5" pathLength={1} />
                    </svg>
                  </span>
                  {/* 줄은 안쪽 인라인 글자에 배경으로 긋는다 — 여러 줄이면 줄마다 그어진다(CSS) */}
                  <span className="plan-checklist__text">
                    <span className="plan-checklist__line">{step.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
