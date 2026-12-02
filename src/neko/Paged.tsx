import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "../components/ui";

/**
 * 선물함의 쪽 넘기기(사용자: 선물함도 페이징 넣어줘). 선물 탭이 쓰고, 격자로 쌓이는 다른 탭(실험)도 그대로 쓴다:
 * `useGridCols` 로 격자 열 수를 재고, `usePaged(목록, 열 수 × PAGE_ROWS)` 로 한 쪽을 잘라, `<Pager>` 를 격자 밑에 둔다.
 */

/**
 * 한 쪽의 줄 수. 한 쪽 = 격자 열 수 × 3줄 — 기본 창(600×640)에서 스크롤 없이 한눈에 들어오는 줄 수이고, 열 수의 배수라 마지막 쪽 말고는
 * 줄이 꽉 찬다. 맥 기본 창은 5열 15개, 폰은 3열 9개
 */
export const PAGE_ROWS = 3;

/** 격자(ul)의 열 수: CSS(repeat(auto-fill, minmax(min, 1fr)), 틈 gap)와 같은 식으로 폭에서 센다. 재기 전엔 0 */
export function useGridCols(min = 96, gap = 8) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [cols, setCols] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const fit = () => setCols(Math.max(1, Math.floor((el.clientWidth + gap) / (min + gap))));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, min, gap]);
  return [setEl, cols] as const;
}

/**
 * 목록을 size 개씩 쪽으로. 자리는 쪽 번호가 아니라 '그 쪽 첫 항목이 몇 번째인가'로 들고 있어서, 창 폭이 바뀌어 한 쪽 개수가 달라져도
 * 보던 데가 그대로다.
 * - 목록이 늘면(새 선물) 첫 쪽으로 간다 — 새것은 맨 앞(최신순)이라 거기서 보인다.
 * - 줄어서 지금 쪽이 비면 마지막 쪽으로 당긴다(그릴 때 자른다).
 * - 쪽은 저장하지 않는다(창을 여는 동안만, 탭을 오가도 남는다): 다시 열 땐 그사이 새 선물이 왔을 수 있어 최신이 있는 첫 쪽이 맞고,
 *   목록이 바뀌면 옛 쪽 번호는 다른 물건을 가리킨다. 탭(nekodesk_giftbox_tab)은 어디를 보던 사람인지라 기억하지만 쪽은 아니다
 */
export function usePaged<T>(items: T[], size: number) {
  const [start, setStart] = useState(0);
  const count = useRef(items.length);
  if (items.length > count.current) { count.current = items.length; if (start !== 0) setStart(0); } // 늘었다: 첫 쪽으로
  count.current = items.length;
  const n = Math.max(1, Math.floor(size)), last = Math.max(0, Math.ceil(items.length / n) - 1);
  const page = Math.min(Math.floor(start / n), last);
  return { page, last, shown: items.slice(page * n, page * n + n), setPage: (p: number) => setStart(Math.max(0, Math.min(last, p)) * n) };
}

/** 이전·다음과 쪽 위치(지금 / 전체)만. 쪽이 하나뿐이면 아무것도 안 그린다 */
export function Pager({ page, last, setPage }: { page: number; last: number; setPage: (p: number) => void }) {
  if (last < 1) return null;
  return (
    <div className="pager">
      <IconButton label="이전 쪽" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></IconButton>
      <span className="pager__at" aria-live="polite">{page + 1} / {last + 1}</span>
      <IconButton label="다음 쪽" disabled={page === last} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></IconButton>
    </div>
  );
}
