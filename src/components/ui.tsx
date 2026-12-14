import { useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion, type Transition } from "motion/react";
import { Select as RSelect, Switch as RSwitch, ToggleGroup, Tooltip } from "radix-ui";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { FOLD_MS, Fold, useLeaving } from "./Fold";
import "./ui.css";

/**
 * 설정 화면의 공용 컨트롤. 동작·키보드·접근성은 Radix 에 맡기고 생김새는 앱 토큰을
 * 따른다. 움직임도 App.css 의 --ease-standard / --dur-* 와 같은 값이다 — 작업 UI 라
 * 튕기지 않는다.
 */

const EASE_STANDARD = [0.22, 1, 0.36, 1] as const;

/** --dur-sheet. 접고 펴기·목록 자리 바꿈. */
export const EASE: Transition = { duration: 0.28, ease: EASE_STANDARD };

/** --dur-control. 탭 표시줄·스위치처럼 손에 붙어야 하는 것. */
export const EASE_FAST: Transition = { duration: 0.18, ease: EASE_STANDARD };

/**
 * 목록 행. 들어올 땐 살짝 내려앉고, 빠지면 나머지가 미끄러져 빈자리를 메운다.
 * `<AnimatePresence mode="popLayout">` 안에서 motion 요소에 펼쳐 쓴다.
 */
export const listItem = {
  layout: true,
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96 },
  transition: EASE,
} as const;

// ── Switch ────────────────────────────────────────────────────────────────────

export function Switch({ checked, onChange, label }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}) {
  return (
    <RSwitch.Root className="ui-switch" checked={checked} onCheckedChange={onChange} aria-label={label}>
      <RSwitch.Thumb className="ui-switch__thumb" />
    </RSwitch.Root>
  );
}

/** 이름 + 스위치 한 줄. 스위치를 눌러야 바뀐다(이름을 잘못 눌러 바뀌지 않게). */
export function SwitchRow({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="ui-switch-row">
      <span>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

// ── Select ────────────────────────────────────────────────────────────────────

// Radix 는 빈 문자열을 "선택 지우기" 용으로 예약해 둬서 값으로 못 쓴다. 바깥은 그대로
// "" 를 쓰고 여기서만 바꿔 끼운다.
const NONE = "__none__";

export interface Option<T extends string = string> {
  value: T;
  label: string;
}

export function Select({ value, onChange, options, placeholder }: {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
}) {
  return (
    <RSelect.Root value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <RSelect.Trigger className="ui-select">
        <RSelect.Value placeholder={placeholder} />
        <RSelect.Icon className="ui-select__icon"><ChevronDown size={13} /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content className="ui-select__content" position="popper" sideOffset={4}>
          <RSelect.Viewport className="ui-select__viewport">
            {options.map((o) => (
              <RSelect.Item key={o.value || NONE} value={o.value || NONE} className="ui-select__item">
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator className="ui-select__check"><Check size={12} /></RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

// ── Segmented ─────────────────────────────────────────────────────────────────

/** 선택지가 두세 개면 펼쳐 둔다. 고른 칸 뒤의 판이 미끄러져 옮겨 간다. */
export function Segmented<T extends string>({ value, onChange, options }: {
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
}) {
  const pillId = useId();
  return (
    <ToggleGroup.Root
      type="single"
      className="ui-seg"
      value={value}
      // 이미 고른 칸을 다시 누르면 Radix 는 "" 를 준다. 선택 해제는 없다.
      onValueChange={(v) => v && onChange(v as T)}
    >
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} className="ui-seg__item">
          {o.value === value && <motion.span layoutId={pillId} className="ui-seg__pill" transition={EASE_FAST} />}
          <span className="ui-seg__label">{o.label}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

// ── IconButton ────────────────────────────────────────────────────────────────

/**
 * 아이콘만 있는 버튼. 이름은 툴팁과 aria-label 로 같이 준다.
 * Provider 를 버튼마다 두는 건 섹션을 따로 렌더해도(테스트 등) 깨지지 않게 하려고.
 */
export function IconButton({ label, danger, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  danger?: boolean;
}) {
  return (
    <Tooltip.Provider delayDuration={400}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button type="button" aria-label={label} className={`ui-icon-btn${danger ? " ui-icon-btn--danger" : ""}`} {...rest}>
            {children}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="ui-tooltip" sideOffset={6}>{label}</Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

// ── Collapse ──────────────────────────────────────────────────────────────────

/**
 * 생겼다 사라질 때 높이째 접힌다. 갑자기 끼어들면 아래 내용이 튀어 오른다.
 * 닫히는 동안에도 마지막 내용을 그대로 보여준다(AnimatePresence 가 붙들고 있다).
 * 펴진 뒤엔 overflow 를 풀어 포커스 링이 잘리지 않게 한다.
 */
export function Collapse({ open, children, swap }: {
  open: boolean;
  children: ReactNode;
  /** 열린 채 내용이 통째로 바뀌는 때(고치는 프로필이 바뀜 등): 바뀌면 새 내용이 옅게 들어오고 높이가 이어진다 */
  swap?: string | number | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useHeightTween(ref, swap);
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          ref={ref}
          className="ui-collapse"
          initial={{ height: 0, opacity: 0, overflow: "hidden" }}
          animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
          exit={{ height: 0, opacity: 0, overflow: "hidden" }}
          transition={EASE}
        >
          <div key={swap ?? undefined} className={`ui-collapse__inner${swap === undefined ? "" : " ui-collapse__inner--swap"}`}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** 움직임 줄이기(OS 설정). CSS 는 App.css 전역 규칙이 끄고, JS 로 움직이는 곳은 이것을 본다 */
export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const SHEET = { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

/**
 * <details> 의 summary onClick: 열고 닫을 때 높이째 움직인다(브라우저 기본은 한 번에 열리고 닫힌다).
 * 닫을 때는 다 접힌 뒤 open 을 끈다. 움직일 수 없으면(움직임 줄이기·jsdom) 기본대로 둔다
 */
export function smoothToggle(e: ReactMouseEvent<HTMLElement>) {
  const d = e.currentTarget.parentElement;
  if (!(d instanceof HTMLDetailsElement) || !d.animate || reducedMotion()) return;
  e.preventDefault();
  d.getAnimations().forEach((a) => a.cancel());
  const from = d.offsetHeight;
  if (!d.open) {
    d.open = true;
    d.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${d.offsetHeight}px`, overflow: "hidden" }], SHEET);
    return;
  }
  const cs = getComputedStyle(d);
  const to = e.currentTarget.offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  d.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], SHEET).onfinish = () => { d.open = false; };
}

/** key 가 바뀌어 안의 내용이 바뀌면 높이를 바뀌기 전 높이에서 새 높이로 잇는다(글자는 안 늘인다) */
export function useHeightTween(ref: RefObject<HTMLElement | null>, key: unknown) {
  const last = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const from = last.current;
    if (!el || from === null || !el.animate || reducedMotion()) return;
    const to = el.offsetHeight;
    if (from !== to) el.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], SHEET);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 그릴 때마다 지금 높이를 적어 둔다 — 다음에 key 가 바뀌면 이것이 '바뀌기 전'이다
  useLayoutEffect(() => {
    last.current = ref.current?.offsetHeight ?? null;
  });
}

/** 목록 안 [data-tween] 줄들: key(펼친 줄)가 바뀌면 높이가 바뀐 줄을 바뀌기 전 높이에서 잇는다 — 아래 줄은 그만큼 같이 밀린다 */
export function useRowsTween(ref: RefObject<HTMLElement | null>, key: unknown) {
  const last = useRef(new Map<string, number>());
  const rows = () => [...(ref.current?.querySelectorAll<HTMLElement>("[data-tween]") ?? [])];
  useLayoutEffect(() => {
    if (reducedMotion()) return;
    for (const el of rows()) {
      const from = last.current.get(el.dataset.tween!);
      const to = el.offsetHeight;
      if (from !== undefined && from !== to && el.animate) el.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], SHEET);
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    last.current = new Map(rows().map((el) => [el.dataset.tween!, el.offsetHeight]));
  });
}

/**
 * 있을 때만 그리는 칸(띠·대기 줄·첨부 칩): 생기고 없어질 때 높이째 열리고 닫힌다 — 아래위 것이 툭 밀리지 않는다.
 * 없어지는 동안(FOLD_MS)은 마지막 값을 붙들어 그린다
 */
export function FoldSlot<T>({ value, className, children }: { value: T | null | undefined | false; className?: string; children: (v: T) => ReactNode }) {
  const [shown, leaving] = useLeaving(value, FOLD_MS);
  return <Fold open={!!shown && !leaving} className={className}>{shown ? children(shown) : null}</Fold>;
}

/** 화살표 하나를 돌려 펼침을 보인다(▸/▾ 글자 바꾸기 대신) */
export function FoldChevron({ open, className = "" }: { open: boolean; className?: string }) {
  return <ChevronRight size={11} strokeWidth={2.2} aria-hidden="true" className={`ui-chevron${open ? " ui-chevron--open" : ""}${className ? ` ${className}` : ""}`} />;
}

// ── SavedLabel ────────────────────────────────────────────────────────────────

/** 저장 버튼 글자. 저장되면 체크와 함께 위로 밀려 바뀐다. */
export function SavedLabel({ saved, children = "저장" }: { saved: boolean; children?: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={saved ? "saved" : "idle"}
        className="ui-saved"
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -5 }}
        transition={{ duration: 0.12, ease: EASE_STANDARD }}
      >
        {saved ? <><Check size={12} strokeWidth={2.5} />저장됨</> : children}
      </motion.span>
    </AnimatePresence>
  );
}
