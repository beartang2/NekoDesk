import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./NekoFileArch.css";

/**
 * 마당 네코 머리 위 꺼내기 아치(docs/neko-screen-mode.md §7). 입의 최근 것부터 12개까지 아이콘과 이름 알약을
 * 무지개처럼 두 겹 띠로 편다(안쪽 5개, 바깥 7개). 열고 닫기·끌어내기(startDrag)는 호스트(NekoScreen)가 한다 —
 * 이 컴포넌트는 그려지면 머리에서 날아올라 펼치고, 닫으라 하면(closing) 머리 속으로 스르륵 들어간 뒤 onClosed 를 부른다.
 * 열린 동안 매 프레임 머리를 따라간다. 천장·벽에 막히면 통째로 밀지 않고 모양이 바뀐다(사용자 2026-12-09, `archLayout`) — 칸마다
 * 스프링처럼 새 자리로 찾아가 벽에 다가가면 서서히 접히고 멀어지면 펴진다.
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
/** 같은 띠에서 칸 가운데 사이 최소 거리(띠를 따라, px) — 이름 알약 64 + 여유. 지금 아치의 칸 사이(안 71·바깥 80)보다 짧다 */
const GAP = 72;
/** 칸과 머리 원 사이 여유(px) */
const FACE_PAD = 4;
/** 머리보다 아래로 가는 칸에 더 치는 값(bandAngles) */
const BELOW_K = 4;
/** 막혀 칸이 띠에 다 안 들면 그 띠(와 바깥 띠)를 이만큼씩 키운다, 이 번까지 */
const RING_STEP = 39, RING_TRIES = 8;
/** 칸이 새 자리로 찾아가는 스프링(임계 감쇠라 넘치지 않는다 — 창 밖으로 안 나간다). 0.3초쯤에 거의 닿는다 */
const SPRING_W = 14;
/** 펼치는 전환이 다 끝나는 때(NekoFileArch.css 380ms + 칸마다 28ms × 11 + 여유). 그 뒤엔 칸 자리를 스프링만 옮긴다 */
const OPEN_MS = 720;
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

/** 아치 기준점: 머리 가운데에서 머리 반지름 + 여백만큼 위(양끝 칸이 귀·몸에 안 걸리게), 창 안에 다 들게 민 자리. 순수 함수.
 * archLayout 이 띠를 다 키워도 칸이 안 들 때(아주 작은 창)만 쓴다 */
export function archOrigin(head: { x: number; y: number; r: number }, spots: { x: number; y: number }[], view: { w: number; h: number }) {
  let x = head.x, y = head.y - head.r - 12;
  if (!spots.length) return { x, y };
  const x0 = Math.min(...spots.map((p) => p.x)) - HALF_W, x1 = Math.max(...spots.map((p) => p.x)) + HALF_W;
  const y0 = Math.min(...spots.map((p) => p.y)) - TOP, y1 = Math.max(...spots.map((p) => p.y)) + BOTTOM;
  x = Math.min(Math.max(x, EDGE - x0), view.w - EDGE - x1);
  y = Math.min(Math.max(y, EDGE - y0), view.h - EDGE - y1);
  return { x, y };
}

type P = { x: number; y: number };
type View = { w: number; h: number };

/** 칸 하나(가운데 p, 머리 가운데 기준)가 창 안에 들고 얼굴(머리 원)을 안 덮는가 — 칸은 아이콘+알약을 덮는 네모로 본다 */
function fits(p: P, head: Circle, view: View): boolean {
  const ax = head.x + p.x, ay = head.y + p.y;
  if (ax - HALF_W < EDGE || ax + HALF_W > view.w - EDGE || ay - TOP < EDGE || ay + BOTTOM > view.h - EDGE) return false;
  const nx = Math.min(Math.max(0, p.x - HALF_W), p.x + HALF_W), ny = Math.min(Math.max(0, p.y - TOP), p.y + BOTTOM);
  return Math.hypot(nx, ny) > head.r + FACE_PAD;
}

/**
 * 띠 하나의 칸 자리(각, 머리 아래에서 왼쪽·위·오른쪽으로 0~2π — 아래에서 잘라 칸이 몸 밑을 건너가지 않는다). nom = 칸들의 제자리 각(왼쪽부터),
 * d = 칸 사이 최소 각. 칸이 들 수 있는 각(ok)의 이어진 구간들에 칸을 차례 그대로 나눠 담되, 제자리에서 가장 덜 움직이는 나눔으로 — 구간
 * 하나에 담을 땐 구간 안으로 넣고 서로 d 만큼 벌린다(벽 쪽 칸이 밀리며 옆 칸을 민다). 머리보다 아래로 가는 것은 BELOW_K 배로 더 친다 — 벽에선
 * 칸 하나를 몸 밑으로 떨구기보다 부채꼴을 통째로 기울인다(아래는 천장에 막혔을 때만). 다 못 담으면 null. 순수 함수
 */
export function bandAngles(nom: number[], d: number, ok: (u: number) => boolean): number[] | null {
  const STEP = Math.PI / 180, runs: [number, number][] = [];
  for (let k = 0; k < 360; k++) {
    if (k * STEP < d / 2 || k * STEP > 2 * Math.PI - d / 2 || !ok(k * STEP)) continue; // 아래 끊는 자리 양쪽 칸도 d 떨어지게
    const last = runs[runs.length - 1];
    if (last && Math.abs(last[1] - (k - 1) * STEP) < 1e-9) last[1] = k * STEP; else runs.push([k * STEP, k * STEP]);
  }
  const put = (i: number, j: number, [lo, hi]: [number, number], after: number | undefined) => {
    const k = j - i;
    if (after !== undefined) lo = Math.max(lo, after + d); // 앞 구간의 마지막 칸과도 d
    if ((k - 1) * d > hi - lo + 1e-9) return null;
    const at = nom.slice(i, j).map((u, q) => Math.min(Math.max(u, lo + q * d), hi - (k - 1 - q) * d));
    for (let q = 1; q < k; q++) at[q] = Math.max(at[q], at[q - 1] + d);
    for (let q = k - 2; q >= 0; q--) at[q] = Math.min(at[q], at[q + 1] - d);
    const below = (u: number) => Math.max(0, Math.PI / 2 - u, u - (3 * Math.PI) / 2);
    return { at, cost: at.reduce((s, u, q) => s + (u - nom[i + q]) ** 2 + BELOW_K * below(u) ** 2, 0) };
  };
  // best[i]: 앞 칸 i 개를 지금까지 본 구간들에 담은 가장 덜 움직인 자리
  let best: ({ cost: number; at: number[] } | null)[] = [{ cost: 0, at: [] }, ...nom.map(() => null)];
  for (const run of runs) {
    const next = best.slice();
    best.forEach((b, i) => {
      for (let j = i + 1; b && j <= nom.length; j++) {
        const f = put(i, j, run, b.at[b.at.length - 1]);
        if (!f) break; // 더 담으면 더 안 든다
        if (!next[j] || b.cost + f.cost < next[j]!.cost) next[j] = { cost: b.cost + f.cost, at: [...b.at, ...f.at] };
      }
    });
    best = next;
  }
  return best[nom.length]?.at ?? null;
}

/**
 * 칸 자리(머리 가운데 기준, 아이콘 가운데). 가운데에선 archSpots 그대로(머리 위 기준점 둘레 두 띠). 천장·벽·모서리에 막히면 통째로 밀지 않고
 * 막힌 쪽 칸들이 띠를 따라 열린 쪽으로 밀린다(사용자 2026-12-09): 천장이면 위가 비며 양옆으로 퍼지고 → 머리 양옆으로 내려오는 부채꼴 →
 * 천장에 붙으면 머리 아래쪽으로. 벽이면 반대쪽으로 기운 부채꼴, 모서리면 열린 쪽으로만. 띠에 다 안 들면 그 띠를 키운다. 늘 창 안·얼굴
 * 밖이고 같은 띠 칸은 GAP, 두 띠는 78 떨어진다. 그래도 안 들면(아주 작은 창) 예전처럼 통째로 민다. 순수 함수
 */
export function archLayout(head: Circle, n: number, view: View): P[] {
  const m = Math.min(n, ARCH_MAX), counts = [Math.min(m, INNER), m - Math.min(m, INNER)], oy = -head.r - 12;
  const nominal = archSpots(m).map((p) => ({ x: p.x, y: p.y + oy }));
  const ok = (p: P) => fits(p, head, view);
  let radii = [R_IN, R_OUT];
  for (let tries = 0; tries <= RING_TRIES; tries++) {
    const out: P[] = [];
    let bad = -1;
    for (let b = 0, from = 0; b < 2 && bad < 0; from += counts[b], b++) {
      const r = radii[b], own = nominal.slice(from, from + counts[b]);
      if (r === [R_IN, R_OUT][b] && own.every(ok)) { out.push(...own); continue; } // 가운데: 지금 모양 그대로
      const at = (u: number) => ({ x: Math.round(-Math.sin(u) * r) || 0, y: Math.round(Math.cos(u) * r) + oy }); // u: 아래 0 → 왼쪽 π/2 → 위 π(-0 은 0 으로)
      const nom = Array.from({ length: counts[b] }, (_, i) => {
        const t = counts[b] === 1 ? 0.5 : i / (counts[b] - 1);
        return (Math.PI - SPAN) / 2 + t * SPAN + Math.PI / 2;
      });
      const us = bandAngles(nom, GAP / r, (u) => ok(at(u)));
      if (us) out.push(...us.map(at)); else bad = b;
    }
    if (bad < 0) return out;
    radii = radii.map((r, b) => (b < bad ? r : r + RING_STEP));
  }
  const o = archOrigin(head, archSpots(m), view);
  return archSpots(m).map((p) => ({ x: o.x + p.x - head.x, y: o.y + p.y - head.y }));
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
  const shown = items.slice(0, ARCH_MAX), n = shown.length;
  const box = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLDivElement | null)[]>([]);
  const headRef = useRef(getHead);
  headRef.current = getHead; // 부모가 다시 그릴 때마다 새 함수가 와도 따라가기를 다시 시작하지 않게
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;
  // 머리를 따라간다: 매 프레임 상자(기준 = 머리 가운데 — 날아오르고 들어가는 출발·도착점)를 transform 으로 옮기고, 칸 자리(archLayout)는
  // 머리가 움직이거나 창 크기가 바뀔 때 다시 잰다. 칸은 그 자리로 스프링처럼 찾아간다(--x·--y). 첫 그림 전에 한 번 놓는다(useLayoutEffect)
  useLayoutEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0, last = "", prev: number | null = null, goal: P[] = [];
    const cur: { x: number; y: number; vx: number; vy: number; sx: number; sy: number }[] = [];
    const place = (now: number) => {
      const h = headRef.current(), el = box.current;
      if (h && el) {
        const view = { w: window.innerWidth, h: window.innerHeight };
        const key = `${h.x},${h.y},${h.r},${view.w},${view.h}`;
        if (key !== last) {
          last = key;
          el.style.transform = `translate(${h.x}px, ${h.y}px)`;
          goal = archLayout(h, n, view);
        }
        const dt = prev == null ? 0 : Math.min(Math.max((now - prev) / 1000, 0), 1 / 30);
        goal.forEach((g, i) => {
          let c = cur[i];
          if (!c || reduce) c = cur[i] = { x: g.x, y: g.y, vx: 0, vy: 0, sx: NaN, sy: NaN };
          else { // 임계 감쇠 스프링
            const ax = SPRING_W * SPRING_W * (g.x - c.x) - 2 * SPRING_W * c.vx, ay = SPRING_W * SPRING_W * (g.y - c.y) - 2 * SPRING_W * c.vy;
            c.vx += ax * dt; c.vy += ay * dt; c.x += c.vx * dt; c.y += c.vy * dt;
            if (Math.abs(g.x - c.x) < 0.2 && Math.abs(g.y - c.y) < 0.2 && Math.hypot(c.vx, c.vy) < 2) Object.assign(c, { x: g.x, y: g.y, vx: 0, vy: 0 });
          }
          const cell = cells.current[i], x = Math.round(c.x * 2) / 2, y = Math.round(c.y * 2) / 2;
          if (cell && (x !== c.sx || y !== c.sy)) {
            c.sx = x; c.sy = y;
            cell.style.setProperty("--x", `${x}px`);
            cell.style.setProperty("--y", `${y}px`);
          }
        });
      }
      prev = now;
      raf = requestAnimationFrame(place);
    };
    place(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [n]);
  // 그려진 다음 프레임에 펼친다(머리에서 제자리로 날아오르는 전환이 걸리게)
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { const id = requestAnimationFrame(() => setOpen(true)); return () => cancelAnimationFrame(id); }, []);
  // 다 펼친 뒤엔 칸 전환을 끈다(settled) — 스프링이 매 프레임 옮기는 자리가 늦춤 있는 전환에 걸려 멈춰 있지 않게. 닫을 땐 풀고 다시 열면 또 센다
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!open || closing) { setSettled(false); return; }
    const t = setTimeout(() => setSettled(true), OPEN_MS);
    return () => clearTimeout(t);
  }, [open, closing]);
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
      className={`neko-arch${closing ? " neko-arch--closing" : open ? ` neko-arch--open${settled ? " neko-arch--settled" : ""}` : ""}`}
      style={{ "--n": n } as React.CSSProperties}
    >
      {shown.map((it, i) => (
        <div
          key={it.path}
          ref={(el) => { cells.current[i] = el; }}
          data-neko-arch-hit
          className={`neko-arch__item${it.dir ? " neko-arch__item--dir" : ""}`}
          style={{ "--i": i } as React.CSSProperties}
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
