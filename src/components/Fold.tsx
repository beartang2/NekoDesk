import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./Fold.css";

/**
 * 움직임이 빠진 자리에 붙이는 작은 조각들(사용자 2026-12-14 — 툭 튀는 펼치기·접기, 들어올 때만 움직이고 나갈 땐 바로 사라지는 것).
 * 다 CSS 로 움직인다(App.css 의 --dur-*·--ease-*) — '움직임 줄이기'는 App.css 전역 규칙이 끈다. 여기서는 내용을 언제 빼는지만 정한다.
 */

/** 접는 모습(grid-template-rows, --dur-sheet 280ms)이 끝난 뒤에 내용을 뺀다 */
export const FOLD_MS = 320;
/** 나가는 모습(--dur-micro 120ms)이 끝난 뒤에 뺀다 */
export const LEAVE_MS = 140;

/** on 이 꺼져도 ms 동안은 참: 닫히는 모습을 그릴 동안 내용을 붙든다. 켜질 땐 바로 */
export function useLinger(on: boolean, ms = FOLD_MS): boolean {
  const [kept, setKept] = useState(on);
  if (on && !kept) setKept(true);
  useEffect(() => {
    if (on) return;
    const t = setTimeout(() => setKept(false), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on || kept;
}

/**
 * 사라지는 것을 잠깐 붙든다: 값이 없어져도 ms 동안 마지막 값을 돌려주고 leaving 을 켠다(그동안 나가는 모습을 그린다).
 * [그릴 값(없으면 null), 나가는 중인가]
 */
export function useLeaving<T>(value: T | null | undefined | false, ms = LEAVE_MS): [T | null, boolean] {
  const [kept, setKept] = useState<T | null>(value || null);
  if (value && value !== kept) setKept(value);
  const gone = !value;
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setKept(null), ms);
    return () => clearTimeout(t);
  }, [gone, ms]);
  return [value || kept, gone && kept !== null];
}

/**
 * 높이째 접고 편다(grid 0fr ↔ 1fr). 내용은 펼칠 때 넣고, 접을 때는 다 접힌 뒤 뺀다 — 접힌 내용은 DOM 에 없다(폰 메모리).
 * 처음부터 펼쳐진 것은 움직임 없이 그려진다
 */
export function Fold({ open, className = "", children }: { open: boolean; className?: string; children: ReactNode }) {
  const shown = useLinger(open);
  return (
    <div className={`ui-fold ${open ? "ui-fold--open" : ""} ${className}`}>
      <div className="ui-fold__inner">{shown && children}</div>
    </div>
  );
}

/**
 * 안의 내용이 바뀌는 자리(탭·목록↔상세): id 가 바뀌면 새 내용이 살짝 떠오르며 옅게 들어온다(바뀌는 것은 바로 — 기다리게 하지 않는다).
 * 처음 그릴 땐 움직임이 없다. grow 면 높이도 따라 움직인다(높이가 스스로 정해지는 자리에서만 — 남는 자리를 채우거나 안에서
 * 스크롤하는 자리엔 쓰지 않는다)
 */
export function Swap({ id, grow = false, className = "", children }: { id: string; grow?: boolean; className?: string; children: ReactNode }) {
  const first = useRef(id);
  const [fresh, setFresh] = useState(false);
  if (!fresh && first.current !== id) setFresh(true);

  // 높이: 안쪽 크기를 재서 바깥 높이로 준다(CSS 가 그 사이를 잇는다). 움직이는 동안만 넘치는 것을 가린다
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number>();
  const [moving, setMoving] = useState(false);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!grow || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setH((was) => { const now = el.offsetHeight; if (was !== undefined && was !== now) setMoving(true); return now; }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [grow, id]);
  useEffect(() => {
    if (!moving) return;
    const t = setTimeout(() => setMoving(false), FOLD_MS);
    return () => clearTimeout(t);
  }, [moving, h]);

  return (
    <div className={`ui-swap ${moving ? "ui-swap--moving" : ""} ${className}`} style={h === undefined ? undefined : { height: h }}>
      <div ref={inner} key={id} className={fresh ? "ui-swap__in" : undefined}>{children}</div>
    </div>
  );
}
