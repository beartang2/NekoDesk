import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./NekoFileArch.css";

/**
 * 마당 네코 머리 위 꺼내기 아치(docs/neko-screen-mode.md §7). 보관함의 최근 것부터 12개까지 아이콘과 이름 알약을
 * 무지개처럼 두 겹 띠로 편다(안쪽 5개, 바깥 7개). 열고 닫기·끌어내기(startDrag)는 호스트(NekoScreen)가 한다 —
 * 이 컴포넌트는 그려지면 머리에서 날아올라 펼치고, 닫으라 하면(closing) 머리 속으로 스르륵 들어간 뒤 onClosed 를 부른다.
 * 열린 동안 매 프레임 머리를 따라가고, 화면 가장자리에서도 창 안에 다 보이게 아치 전체를 안쪽으로 민다.
 * 칸마다 `data-neko-arch-hit`: 호스트가 그 안을 클릭 받는 자리로 본다(자리는 그려진 상자로 재서 움직이는 아치에서도 맞다).
 * 움직임은 transform·opacity 만(투명 창이라 합성만)
 */
export interface NekoArchItem { name: string; path: string; dir: boolean; icon: string }

/** 펼칠 최대 개수 */
export const ARCH_MAX = 12;
/** 안쪽 띠 개수(나머지 최대 7개는 바깥 띠). 이름 알약(64px)이 같은 띠에서 안 겹치는 간격 */
const INNER = 5;
/** 띠 반지름(px), 펼치는 각(머리 위 반원에서 양끝을 조금 남긴다) */
const R_IN = 118, R_OUT = 196, SPAN = (140 * Math.PI) / 180;
/** 칸(아이콘+알약)의 반폭·위·아래(px, NekoFileArch.css 와 같다) — 창 안에 두기 계산용. 창 가장자리 여백 */
const HALF_W = 32, TOP = 24, BOTTOM = 46, EDGE = 8;
/** 누르고 이만큼 움직이면 끌어내기 */
const DRAG_PX = 4;
/** 닫히는 효과가 다 끝나는 때(NekoFileArch.css 의 닫힘 전환 260ms + 칸마다 20ms × 11 + 여유) */
const CLOSE_MS = 520;
/** 아치를 여는 얼굴: 머리 원의 이 배수 안(머리 둘레·귀는 빼고) */
export const FACE_K = 0.7;
/** 세는 동안 커서가 처음 댄 자리에서 이만큼(px) 안이면 가만히 있는 것 — 문지르기(쓰다듬기)로는 안 열린다 */
export const STILL_PX = 6;

type Circle = { x: number; y: number; r: number };
type Hold = { t: number; x: number; y: number };

/**
 * 얼굴에 가만히 댄 커서 세기(사용자 2026-12-08: 쓰다듬으면 열리던 것을 얼굴 안에 가만히 있을 때만). 처음 댄 때·자리(hold)를
 * 고쳐 돌려주고, holdMs 를 채웠으면 open. 얼굴 밖이면 세기를 버리고, 얼굴 안에서 움직였으면 그 자리부터 다시 센다. 순수 함수
 */
export function faceHold(hold: Hold | null, now: number, x: number, y: number, head: Circle | undefined, holdMs: number): { hold: Hold | null; open: boolean } {
  const onFace = !!head && Math.hypot(x - head.x, y - head.y) <= head.r * FACE_K;
  if (!onFace) return { hold: null, open: false };
  if (!hold || Math.hypot(x - hold.x, y - hold.y) > STILL_PX) return { hold: { t: now, x, y }, open: false };
  return now - hold.t >= holdMs ? { hold: null, open: true } : { hold, open: false };
}

/** 아치 자리: 기준점(0,0) 위 각 칸 가운데(아이콘 가운데)의 (x, y). 안쪽 띠 먼저 왼쪽에서 오른쪽, 넘치면 바깥 띠. 순수 함수 */
export function archSpots(n: number): { x: number; y: number }[] {
  const m = Math.min(n, ARCH_MAX), inner = Math.min(m, INNER), outer = m - inner;
  const band = (count: number, r: number) =>
    Array.from({ length: count }, (_, i) => {
      const t = count === 1 ? 0.5 : i / (count - 1), a = Math.PI + (Math.PI - SPAN) / 2 + t * SPAN; // 왼쪽 위 → 오른쪽 위
      return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r) };
    });
  return [...band(inner, R_IN), ...band(outer, R_OUT)];
}

/** 아치 기준점: 머리 가운데에서 머리 반지름 + 여백만큼 위(양끝 칸이 귀·몸에 안 걸리게), 창 안에 다 들게 민 자리. 순수 함수 */
export function archOrigin(head: { x: number; y: number; r: number }, spots: { x: number; y: number }[], view: { w: number; h: number }) {
  let x = head.x, y = head.y - head.r - 12;
  if (!spots.length) return { x, y };
  const x0 = Math.min(...spots.map((p) => p.x)) - HALF_W, x1 = Math.max(...spots.map((p) => p.x)) + HALF_W;
  const y0 = Math.min(...spots.map((p) => p.y)) - TOP, y1 = Math.max(...spots.map((p) => p.y)) + BOTTOM;
  x = Math.min(Math.max(x, EDGE - x0), view.w - EDGE - x1);
  y = Math.min(Math.max(y, EDGE - y0), view.h - EDGE - y1);
  return { x, y };
}

/** 글자 폭: 한글·한자·전각은 2, 나머지 1 */
const cw = (ch: string) => (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠]/.test(ch) ? 2 : 1);
const width = (s: string) => [...s].reduce((a, ch) => a + cw(ch), 0);
/** 이름이 길면 줄인다(확장자는 남긴다). max = 폭(영문 1, 한글 2) — 알약(64px)에 들어가게 */
export function shortName(name: string, max = 11): string {
  if (width(name) <= max) return name;
  const dot = name.lastIndexOf("."), ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : "";
  let head = "", room = max - width(ext) - 1;
  for (const ch of name.slice(0, name.length - ext.length)) { if (cw(ch) > room) break; head += ch; room -= cw(ch); }
  return `${head.trimEnd()}…${ext}`;
}

export function NekoFileArch({ items, getHead, closing = false, onClosed, onDragOut }: {
  items: NekoArchItem[];
  /** 지금 머리(엔진). 매 프레임 읽는다 */
  getHead: () => Circle | null | undefined;
  /** 닫는 중: 머리 속으로 들어가고 끝나면 onClosed */
  closing?: boolean;
  onClosed: () => void;
  onDragOut: (item: NekoArchItem) => void;
}) {
  const shown = items.slice(0, ARCH_MAX), n = shown.length, spots = archSpots(n);
  const box = useRef<HTMLDivElement>(null);
  const headRef = useRef(getHead);
  headRef.current = getHead; // 부모가 다시 그릴 때마다 새 함수가 와도 따라가기를 다시 시작하지 않게
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;
  // 머리를 따라간다: 매 프레임 기준점(창 안에 둔 자리)은 상자의 transform 으로, 머리까지의 차이(날아오르고 들어가는 출발·도착점)는
  // 변수(--fx·--fy)로. 첫 그림 전에 한 번 놓는다(useLayoutEffect)
  useLayoutEffect(() => {
    const sp = archSpots(n);
    let raf = 0, last = "";
    const place = () => {
      const h = headRef.current(), el = box.current;
      if (h && el) {
        const o = archOrigin(h, sp, { w: window.innerWidth, h: window.innerHeight });
        const key = `${o.x},${o.y},${h.x},${h.y}`;
        if (key !== last) {
          last = key;
          el.style.transform = `translate(${o.x}px, ${o.y}px)`;
          el.style.setProperty("--fx", `${h.x - o.x}px`);
          el.style.setProperty("--fy", `${h.y - o.y}px`);
        }
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [n]);
  // 그려진 다음 프레임에 펼친다(머리에서 제자리로 날아오르는 전환이 걸리게)
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { const id = requestAnimationFrame(() => setOpen(true)); return () => cancelAnimationFrame(id); }, []);
  // 닫기: 머리 속으로 들어가는 전환이 끝나면 알린다. 그새 다시 열면(closing 이 풀리면) 그대로 다시 펼친다
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => closedRef.current(), CLOSE_MS);
    return () => clearTimeout(t);
  }, [closing]);
  const press = useRef<{ item: NekoArchItem; x: number; y: number } | null>(null);
  useEffect(() => () => { press.current = null; }, []);
  useEffect(() => { if (closing) press.current = null; }, [closing]);
  return (
    <div
      ref={box}
      className={`neko-arch${closing ? " neko-arch--closing" : open ? " neko-arch--open" : ""}`}
      style={{ "--n": n } as React.CSSProperties}
    >
      {shown.map((it, i) => (
        <div
          key={it.path}
          data-neko-arch-hit
          className={`neko-arch__item${it.dir ? " neko-arch__item--dir" : ""}`}
          style={{ "--x": `${spots[i].x}px`, "--y": `${spots[i].y}px`, "--i": i } as React.CSSProperties}
          title={it.name}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            press.current = { item: it, x: e.clientX, y: e.clientY };
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 포인터 */ }
          }}
          onPointerMove={(e) => {
            const p = press.current;
            if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) <= DRAG_PX) return;
            press.current = null;
            onDragOut(p.item);
          }}
          onPointerUp={() => { press.current = null; }}
          onPointerCancel={() => { press.current = null; }}
        >
          <img className="neko-arch__icon" src={it.icon} alt="" draggable={false} />
          <span className="neko-arch__name">{shortName(it.name)}</span>
        </div>
      ))}
    </div>
  );
}
