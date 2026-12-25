import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { maskHome } from "../../lib/home";
import { stripPetState } from "../../lib/replyTags";
import {
  Activity,
  BookOpen,
  Brain,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Clock,
  CloudSun,
  FileSearch,
  FileText,
  FolderOpen,
  Gamepad2,
  Globe,
  ImagePlus,
  ListChecks,
  MessageCircleQuestion,
  PencilLine,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Upload,
  Users,
  Wrench,
  X,
  type LucideIcon, FlaskConical, Music, Newspaper, SlidersHorizontal, Wallet } from "lucide-react";
import type { AgentStep, ToolName } from "../../agent/types";
import { INTERNAL_TOOLS } from "../../agent/loop/agent-context";
import { openLedger } from "../Ledger";
import "./AgentStepAccordion.css";

// ── Tool presentation ─────────────────────────────────────────────────────────

interface ToolMeta {
  label: string;
  icon: LucideIcon;
}

/**
 * 툴 이름(`fs.read`)은 모델을 위한 식별자다. 사람에게는 무엇을 했는지로 보여준다.
 * 내장 툴은 빠짐없이 적는다 — ToolName 에 툴을 더하고 여기를 빠뜨리면 tsc 가 잡는다.
 * 표에 없는 툴(MCP)은 이름 그대로 나온다.
 */
const TOOL_META: Record<Exclude<ToolName, "neko.self" | "neko.act" | "neko.look">, ToolMeta> = { // neko.self 는 화면에 안 나온다(agent-context INTERNAL_TOOLS)
  "todo.list": { label: "할 일 확인", icon: ListChecks },
  "todo.list_done": { label: "끝낸 일 확인", icon: ListChecks },
  "todo.add": { label: "할 일 추가", icon: ListChecks },
  "todo.complete": { label: "할 일 완료", icon: ListChecks },
  "todo.edit": { label: "할 일 고치기", icon: ListChecks },
  "todo.delete": { label: "할 일 삭제", icon: ListChecks },
  "todo.reopen": { label: "할 일 되돌리기", icon: ListChecks },
  "schedule.list": { label: "일정 확인", icon: CalendarDays },
  "schedule.add": { label: "일정 추가", icon: CalendarDays },
  "schedule.edit": { label: "일정 고치기", icon: CalendarDays },
  "schedule.delete": { label: "일정 삭제", icon: CalendarDays },
  "ledger.add": { label: "가계부 적기", icon: Wallet },
  "ledger.read": { label: "가계부 보기", icon: Wallet },
  "ledger.edit": { label: "가계부 고치기", icon: Wallet },
  "ledger.delete": { label: "가계부 지우기", icon: Wallet },
  "ledger.category": { label: "가계부 분류", icon: Wallet },
  "ledger.recurring": { label: "고정 지출·수입", icon: Wallet },
  "ledger.asset": { label: "가계부 자산", icon: Wallet },
  "code.exec": { label: "코드 실행", icon: Terminal },
  "doc.make": { label: "문서 만들기", icon: FileText },
  "program.add": { label: "실험에 넣기", icon: FlaskConical },
  "web.search": { label: "웹 검색", icon: Search },
  "web.scrape": { label: "페이지 읽기", icon: Globe },
  "weather.get": { label: "날씨 확인", icon: CloudSun },
  "time.now": { label: "시각 확인", icon: Clock },
  "music.control": { label: "음악", icon: Music },
  "device.level": { label: "밝기·소리", icon: SlidersHorizontal },
  "image.generate": { label: "그림 그리기", icon: ImagePlus },
  "image.trace": { label: "윤곽 따기", icon: ScanLine },
  "skill.read": { label: "방법 찾아보기", icon: BookOpen },
  "game.start": { label: "게임 시작", icon: Gamepad2 },
  "game.judge": { label: "판정", icon: Gamepad2 },
  "file.upload": { label: "파일 업로드", icon: Upload },
  "fs.read": { label: "파일 읽기", icon: FileText },
  "fs.write": { label: "파일 쓰기", icon: PencilLine },
  "fs.edit": { label: "파일 수정", icon: PencilLine },
  "fs.list": { label: "폴더 보기", icon: FolderOpen },
  "fs.glob": { label: "파일 찾기", icon: FileSearch },
  "fs.grep": { label: "내용 검색", icon: FileSearch },
  "memory.save": { label: "기억하기", icon: Brain },
  "memory.search": { label: "기억 떠올리기", icon: Brain },
  "memory.forget": { label: "기억 지우기", icon: Brain },
  "chat.search": { label: "지난 대화 찾기", icon: Brain },
  "security.check": { label: "보안 점검", icon: ShieldCheck },
  "process.list": { label: "프로세스 보기", icon: Activity },
  "airdrop.send": { label: "AirDrop 보내기", icon: Send },
  "news.list": { label: "올린 기사 보기", icon: Newspaper },
  "news.publish": { label: "기사 올리기", icon: Newspaper },
  "news.delete": { label: "기사 내리기", icon: Newspaper },
  "news.figure": { label: "기사 그림 그리기", icon: ImagePlus },
  "neko.persona": { label: "프로필 고치기", icon: PencilLine },
  "gift.frame": { label: "액자에 넣기", icon: ImagePlus },
  "walk.log": { label: "산책 기록 보기", icon: BookOpen },
  "neko.know": { label: "지식 노트 보기", icon: BookOpen },
  "neko.diary": { label: "일기 보기", icon: BookOpen },
  "doc.read": { label: "문서 읽기", icon: FileText },
  "agent.delegate": { label: "조사 맡기기", icon: Users },
  "user.ask": { label: "물어보기", icon: MessageCircleQuestion },
  "plan.set": { label: "계획 세우기", icon: ClipboardList },
  "plan.complete": { label: "단계 완료", icon: CheckCheck },
};

/** 행 옆에 붙일 한 줄 요약 — 파라미터 중 사람이 알아볼 만한 첫 번째. */
const SUMMARY_KEYS = ["query", "path", "pattern", "url", "title", "content", "location", "task", "question", "language"];

function summarizeParams(step: AgentStep): string {
  const params = step.params ?? {};
  if (step.tool === "code.exec") {
    const lang = typeof params.language === "string" ? params.language : "";
    const firstLine = typeof params.code === "string" ? params.code.trim().split("\n")[0] : "";
    return [lang, firstLine].filter(Boolean).join(" · ");
  }
  for (const key of SUMMARY_KEYS) {
    const v = params[key];
    if (typeof v === "string" && v.trim()) return v.trim().split("\n")[0];
  }
  return "";
}

function formatValue(value: unknown): string {
  return maskHome(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

// ── 상태 표시 ─────────────────────────────────────────────────────────────────
// reactbits 의 CallChip 에서 가져온 방식: 상태가 바뀌면 글리프가 위로 굴러 나가고
// 다음 글리프가 흐릿하게 올라온다. 평소엔 지금 글리프 하나만 그린다 — 예전엔 셋을 늘 겹쳐 두어 끝난 줄마다 숨은 회전(무한
// 애니메이션)·흐림 글리프가 남아 폰 메모리를 먹었다(docs/neko-perf.md §5.5). 바뀌는 순간에만 나가는 것을 ROLL_MS 동안 같이 둔다.

type Glyph = "spin" | "check" | "cross";

const ROLL_MS = 260;

function glyphOf(status: AgentStep["status"]): Glyph {
  return status === "done" ? "check" : status === "error" ? "cross" : "spin";
}

const GLYPH: Record<Glyph, { cls: string; body: () => React.ReactNode }> = {
  spin: { cls: "step-glyph", body: () => <span className="step-spinner" /> },
  check: { cls: "step-glyph step-glyph--done", body: () => <Check size={13} strokeWidth={2.5} /> },
  cross: { cls: "step-glyph step-glyph--error", body: () => <X size={13} strokeWidth={2.5} /> },
};

function StatusMark({ status }: { status: AgentStep["status"] }) {
  const cur = glyphOf(status);
  // 직전 글리프(굴러 나가는 중). 처음 그릴 땐 없다 — 지난 대화의 끝난 줄은 굴리지 않는다
  const roll = useRef<{ cur: Glyph; prev: Glyph | null }>({ cur, prev: null });
  if (cur !== roll.current.cur) roll.current = { cur, prev: roll.current.cur };
  const prev = roll.current.prev;
  const [, settle] = useState(0);
  useEffect(() => {
    if (!prev) return;
    const t = setTimeout(() => { roll.current.prev = null; settle((n) => n + 1); }, ROLL_MS);
    return () => clearTimeout(t);
  }, [cur, prev]);

  const label = status === "running" ? "실행 중" : status === "done" ? "완료" : "실패";
  const glyph = (g: Glyph, state: "in" | "out") => (
    <span key={g} className={GLYPH[g].cls} data-state={state} data-roll={(state === "in" && prev) || undefined}>
      {GLYPH[g].body()}
    </span>
  );

  return (
    <span className="step-slot" role="img" aria-label={label}>
      {prev && glyph(prev, "out")}
      {glyph(cur, "in")}
    </span>
  );
}

/**
 * 툴마다 대략 이만큼 걸린다고 보고 진행 막대를 민다.
 *
 * 진짜 진행률을 알 방법은 없다(툴은 끝났는지만 알려준다). 그래서 CallChip 처럼
 * 90% 에서 멈춰 서서 기다리다가, 끝나면 100% 로 채우고 사라진다.
 */
const EXPECTED_MS: Record<string, number> = {
  "web.search": 4000,
  "web.scrape": 6000,
  "code.exec": 3000,
  "agent.delegate": 10000,
  "fs.grep": 2500,
  "fs.glob": 2000,
};
const DEFAULT_EXPECTED_MS = 1500;
/** 끝날 때까지 밀어붙일 최대치. 100% 로 두면 "끝났는데 안 끝났다" 로 보인다. */
const HOLD_AT = 0.9;
const SHAKE = [0, -1, 1, -0.66, 0.66, -0.33, 0];

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** 이 행이 실행 중이던 시간. 지난 대화를 불러온 행처럼 처음부터 끝나 있으면 null. */
function useElapsed(status: AgentStep["status"]): number | null {
  const startRef = useRef<number | null>(status === "running" ? performance.now() : null);
  const [elapsed, setElapsed] = useState<number | null>(null);

  useEffect(() => {
    if (status === "running") {
      startRef.current ??= performance.now();
      return;
    }
    if (startRef.current !== null) {
      setElapsed(performance.now() - startRef.current);
      startRef.current = null;
    }
  }, [status]);

  return elapsed;
}

function formatElapsed(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

// ── Single step ───────────────────────────────────────────────────────────────

interface StepProps {
  step: AgentStep;
  isOpen: boolean;
  onToggle: () => void;
  /** 같은 턴에서 툴을 여러 개 부르면 스텝마다 같은 생각이 붙는다. 그 묶음의 첫 스텝만 보여준다. */
  showThought: boolean;
}

/** 접는 모습(.step-body 의 grid-template-rows, --dur-sheet 280ms)이 끝난 뒤에 몸통을 뺀다 */
const CLOSE_MS = 320;

function AgentStepItem({ step, isOpen, onToggle, showThought }: StepProps) {
  const rowRef = useRef<HTMLButtonElement>(null);
  // 펼친 몸통(파라미터·결과 전문)은 펼칠 때만 DOM 에 둔다. 펼친 프레임에 넣고 그대로 펼치고, 접을 때는 다 접힌 뒤 뺀다
  const [bodyShown, setBodyShown] = useState(isOpen);
  useEffect(() => {
    if (isOpen) return setBodyShown(true);
    const t = setTimeout(() => setBodyShown(false), CLOSE_MS);
    return () => clearTimeout(t);
  }, [isOpen]);
  const fillRef = useRef<HTMLSpanElement>(null);
  const elapsed = useElapsed(step.status);

  // 진행 막대. 실행 중에는 예상 시간에 걸쳐 90% 까지 밀고, 끝나면 채운 뒤 걷힌다.
  // 실패하면 그 자리에 멈춘다 — 어디까지 갔는지가 곧 정보다.
  useLayoutEffect(() => {
    const fill = fillRef.current;
    if (!fill) return;
    if (step.status === "running") {
      fill.style.transition = "none";
      fill.style.transform = "scaleX(0)";
      void fill.getBoundingClientRect();
      fill.style.transition = "";
      fill.style.transform = `scaleX(${HOLD_AT})`;
      return;
    }
    if (step.status === "done") {
      fill.style.transform = "scaleX(1)";
      return;
    }
    // 실패: 지금 그려진 자리에 그대로 멈춘다.
    const live = new DOMMatrix(getComputedStyle(fill).transform).a;
    fill.style.transition = "none";
    fill.style.transform = `scaleX(${Math.min(1, Math.max(0, live))})`;
  }, [step.status]);

  // 실패는 한 번 흔들어 알린다. composite: "add" 라 다른 변형과 겹쳐도 안 싸운다.
  useEffect(() => {
    if (step.status !== "error" || !rowRef.current || prefersReducedMotion()) return;
    const anim = rowRef.current.animate(
      SHAKE.map((k) => ({ transform: `translateX(${k * 4}px)`, easing: "cubic-bezier(0.77, 0, 0.175, 1)" })),
      { duration: 420, composite: "add" }
    );
    return () => anim.cancel();
  }, [step.status]);

  // MCP 툴은 표에 없다 — 문자열로 찾아 없으면 이름 그대로 보인다.
  const meta = (TOOL_META as Partial<Record<string, ToolMeta>>)[step.tool];
  const Icon = meta?.icon ?? Wrench;
  const label = step.tool === "none" ? "최종 답변" : meta?.label ?? step.tool;
  const summary = maskHome(summarizeParams(step));
  // 파라미터가 하나뿐이고 이미 행에 요약으로 보이면 펼쳐도 또 보여줄 필요 없다.
  const allParams = Object.entries(step.params ?? {});
  const paramEntries =
    allParams.length === 1 && formatValue(allParams[0][1]).split("\n")[0].trim() === summary ? [] : allParams;
  // 네코 프로필의 감정 태그 줄을 따라 도구 앞 말에도 태그가 붙을 수 있다 — 감정은 마지막 답만 읽는다
  const thought = stripPetState(step.thought ?? "").trim();

  return (
    <div className={`step-item step-item--${step.status} ${isOpen ? "step-item--open" : ""}`}>
      {/* 최종 답변 스텝의 생각은 바로 아래 말풍선과 같은 말이라 빼둔다. */}
      {showThought && thought && step.tool !== "none" && <p className="step-thought">{maskHome(thought)}</p>}

      <button
        ref={rowRef}
        className="step-row"
        onClick={onToggle}
        aria-expanded={isOpen}
        style={{ "--step-expected": `${EXPECTED_MS[step.tool] ?? DEFAULT_EXPECTED_MS}ms` } as React.CSSProperties}
      >
        <span ref={fillRef} className="step-row__fill" aria-hidden="true" />
        <span className="step-row__icon"><Icon size={12} strokeWidth={2} /></span>
        <span className="step-row__text">
          <span className="step-row__label">{label}</span>
          {summary && <span className="step-row__summary">{summary}</span>}
        </span>
        {elapsed !== null && <span className="step-row__time">{formatElapsed(elapsed)}</span>}
        <StatusMark status={step.status} />
        <ChevronRight className="step-row__chevron" size={13} strokeWidth={2} />
      </button>

      {step.status === "error" && step.errorMessage && (
        <p className="step-row__error">{maskHome(step.errorMessage)}</p>
      )}

      <div className={`step-body ${isOpen ? "step-body--open" : ""}`}>
        <div className="step-body__inner">
          {(isOpen || bodyShown) && (<>
          {paramEntries.length > 0 && (
            <dl className="step-params">
              {paramEntries.map(([key, value]) => (
                <React.Fragment key={key}>
                  <dt>{key}</dt>
                  <dd>{formatValue(value)}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}

          {step.result !== null && step.result !== undefined && (
            <pre className="step-result"><code>{formatValue(step.result)}</code></pre>
          )}

          {/* 가계부 도구가 돈 칸: 가계부를 여는 길(docs/neko-ledger.md §7 — 맥은 창, 폰은 한 장) */}
          {step.status === "done" && step.tool.startsWith("ledger.") && (
            <button type="button" className="step-link" onClick={openLedger}>가계부 열기</button>
          )}
          </>)}
        </div>
      </div>
    </div>
  );
}

// ── Container ─────────────────────────────────────────────────────────────────

interface AgentStepAccordionProps {
  steps: AgentStep[];
  isRunning: boolean;
}

/**
 * 대화 하나에서 펼친 것은 하나(사용자 결정 2026-12-11 — 여러 개 펼쳐도 한 번에 못 본다): 펼친 단계 줄 하나(다른 답에 있어도 접힌다),
 * 펼친 지난 답 목록 하나. 열쇠는 답 목록마다의 useId — 대화를 바꾸면 목록을 새로 그려 새 열쇠라 펼친 것이 없다
 */
const useOpen = create<{ list: string | null; step: { list: string; id: number } | null }>(() => ({ list: null, step: null }));

export function AgentStepAccordion({ steps: all, isRunning }: AgentStepAccordionProps) {
  const key = useId();
  const openStep = useOpen((s) => (s.step?.list === key ? s.step.id : null));
  // 지난 답(그릴 때 답하는 중이 아니던 답)의 기록은 머리줄만 — 눌러야 줄을 그린다(폰 메모리, docs/neko-perf.md §5.5. 맥도 같게 — 사용자 결정 2026-12-11).
  // 지난 답 목록도 하나만 펼친다. 답하는 중에 그린 기록은 끝난 뒤에도 펼친 채(보던 줄이 접히지 않게) — 머리줄을 누르면 접힌다
  const [live, setLive] = useState(isRunning);
  const unfolded = useOpen((s) => s.list === key);
  const expanded = isRunning || live || unfolded;
  // 줄은 펼칠 때 넣고 그대로 펼치며, 접을 때는 다 접힌 뒤(CLOSE_MS) 뺀다 — 접힌 목록은 DOM 에 없다(폰 메모리)
  const [shown, setShown] = useState(expanded);
  useEffect(() => {
    if (expanded) return setShown(true);
    const t = setTimeout(() => setShown(false), CLOSE_MS);
    return () => clearTimeout(t);
  }, [expanded]);
  // 네코 안에서만 쓰는 도구는 저장·대화 기록엔 있어도 화면엔 안 보인다(agent-context INTERNAL_TOOLS)
  const steps = all.filter((s) => !INTERNAL_TOOLS.has(s.tool));

  if (steps.length === 0) return null;

  const failed = steps.filter((s) => s.status === "error").length;
  const title = isRunning ? "도구 사용 중" : `도구 ${steps.length}개 사용`;
  const failedNote = failed > 0 && <span className="step-accordion__failed"> · 실패 {failed}</span>;
  // 펼친 머리줄을 다시 누르면 접는다. 그 목록에서 펼친 줄도 같이 접는다
  const toggle = () => {
    if (!expanded) return useOpen.setState({ list: key });
    setLive(false);
    useOpen.setState((s) => ({ list: s.list === key ? null : s.list, step: s.step?.list === key ? null : s.step }));
  };

  return (
    <div className="step-accordion">
      {/* 답하는 중에도 같은 단추(눌리지 않을 뿐) — 끝나는 순간 머리줄 글자가 움직이지 않게 */}
      <button type="button" className="step-accordion__head step-accordion__head--fold" onClick={toggle} aria-expanded={expanded} disabled={isRunning}>
        <span className="step-accordion__title">{title}{failedNote}</span>
        <ChevronRight className="step-accordion__fold" size={13} strokeWidth={2} />
      </button>

      <div className={`step-accordion__body ${expanded ? "step-accordion__body--open" : ""}`}>
        <div className="step-accordion__list">
        {(expanded || shown) && steps.map((step, i) => (
          <AgentStepItem
            key={step.id}
            step={step}
            isOpen={openStep === step.id}
            onToggle={() => useOpen.setState({ step: openStep === step.id ? null : { list: key, id: step.id } })}
            showThought={i === 0 || steps[i - 1].thought !== step.thought}
          />
        ))}
        </div>
      </div>
    </div>
  );
}
