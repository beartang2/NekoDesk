import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSessionStore, type Session } from "../../stores/sessionStore";
import { ARCHIVE_FOLD, useSessionOrg, type Folder, type Org, type Place } from "../../stores/sessionOrg";
import { useRevealChildren, useScrollEdges } from "../../hooks/useScrollReveal";
import { SessionMark } from "./SessionMark";
import { FoldChevron, reducedMotion } from "../ui";
import { FOLD_MS, Swap, useLeaving } from "../Fold";
import "./SessionList.css";

/**
 * 대화 목록(사이드바 — 폰에서는 왼쪽 장). 위에서부터 고정 → 폴더 → 날짜 묶음(오늘·어제·이번 주·이전) → 보관함(접혀 있다).
 * 정리 상태는 stores/sessionOrg(맥·폰이 맞춘다). 줄마다 버튼은 ⋯ 하나 — 고정·이름 바꾸기·폴더로·보관·삭제가 그 안에 있다.
 * 끌어 놓기(사용자 2026-12-10): 폴더끼리, 폴더 안 대화끼리 차례를 바꾸고, 대화를 다른 폴더의 놓은 자리·머리줄(고정·폴더·날짜·보관함)로
 * 옮긴다. 놓일 자리는 가는 줄로 보이고, 접힌 폴더 위에 잠깐 머물면 펼쳐진다. 맥은 마우스로 끌고, 폰은 길게 눌러야 끌린다
 * (그 전에 움직이면 스크롤·서랍 밀기다 — 끄는 동안은 스크롤을 막는다).
 * 목록 줄과 머리줄을 한 줄로 늘어놓는다(useRevealChildren 이 목록의 바로 아래 자식만 본다).
 * 접는 묶음(폴더·보관함)은 하나만 펼친다(사용자 결정 2026-12-11) — 하나를 펴면 다른 것은 접힌다. 고정·날짜 묶음은 접기가 없다.
 */

/** 폰: 이만큼 누르고 있어야 끌린다. 그 전에 손가락이 TOUCH_SLOP 넘게 움직이면 스크롤이다 */
const HOLD_MS = 450;
const TOUCH_SLOP = 8;
/** 맥: 누른 채 이만큼 움직이면 끌기 */
const MOUSE_SLOP = 4;
/** 접힌 폴더 위에 이만큼 머물면 펼친다 */
const EXPAND_MS = 600;
/** 목록 위·아래 가장자리 이 안에서 끌면 그쪽으로 굴린다 */
const EDGE = 28;

/** 펼치고 접는 묶음의 줄: 높이째 열리고 닫힌다(--dur-sheet, --ease-standard). 움직임 줄이기면 그냥 둔다 */
function foldRow(el: HTMLElement, dir: "in" | "out") {
  if (!el.animate || reducedMotion()) return;
  const cs = getComputedStyle(el);
  const full = { height: `${el.offsetHeight}px`, opacity: 1, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom };
  const none = { height: "0px", opacity: 0, marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px" };
  el.animate(dir === "out" ? [full, none] : [none, full], { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: dir === "out" ? "forwards" : "none" });
}

export type DayGroup = "오늘" | "어제" | "이번 주" | "이전";
const DAY_GROUPS: DayGroup[] = ["오늘", "어제", "이번 주", "이전"];

/** 마지막으로 쓴 때 → 날짜 묶음. 주는 월요일부터 */
export function dayGroup(at: number, now = new Date()): DayGroup {
  const back = (d: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - d).getTime();
  if (at >= back(0)) return "오늘";
  if (at >= back(1)) return "어제";
  return at >= back((now.getDay() + 6) % 7) ? "이번 주" : "이전";
}

type Row =
  | { kind: "head"; key: string; label: string; drop: Place; fold?: string; count: number; folder?: Folder }
  | { kind: "item"; s: Session; section: string; drop: Place; nested?: boolean };

const rowKey = (r: Row) => (r.kind === "head" ? r.key : `i:${r.s.id}`);
const folderOf = (r: Row) => (r.kind === "head" ? r.folder?.id : r.drop && typeof r.drop === "object" ? r.drop.folder : undefined);

/** 끄는 것: 대화 또는 폴더 */
type Drag = { kind: "session" | "folder"; id: string; key: string };
/** 놓을 곳: 폴더 차례 / 폴더 안 자리 / 자리만(머리줄·날짜 묶음 — 그 칸 머리줄이 밝아진다) */
type Aim =
  | { kind: "folder"; before: string | null; mark: Mark }
  | { kind: "at"; folder: string; before: string | null; shown: string[]; mark: Mark }
  | { kind: "place"; place: Place; over: string; expand?: string };
type Mark = { key: string; edge: "before" | "after" };

/** 펼친 하나 빼고 다 접혀 있다: 접힌 묶음 목록 */
const foldedOf = (org: Org, open: string | null) => [...org.folders.map((f) => f.id), ARCHIVE_FOLD].filter((k) => k !== open);

/** 줄 i 위 높이 y 에서 놓으면 어디로 가나. rect 는 줄 key → 화면 자리 */
function aimAt(what: Drag, rows: Row[], i: number, y: number, rect: (key: string) => DOMRect, folded: string[]): Aim {
  const r = rows[i];
  const fid = folderOf(r);
  const shownIn = (f: string) => rows.flatMap((x) => (x.kind === "item" && x.nested && folderOf(x) === f ? [x.s.id] : []));
  if (what.kind === "folder") {
    const heads = rows.filter((x) => x.kind === "head" && x.folder);
    const order = heads.map((x) => folderOf(x)!);
    const lastRow = (f: string) => {
      let j = rows.findIndex((x) => x.kind === "head" && x.folder?.id === f);
      while (rows[j + 1] && rows[j + 1].kind === "item" && folderOf(rows[j + 1]) === f) j++;
      return rowKey(rows[j]);
    };
    let before: string | null;
    if (fid) {
      // 폴더 칸(머리줄 + 펼친 대화)의 위 절반이면 그 폴더 앞, 아래 절반이면 다음 폴더 앞
      const mid = (rect(`f:${fid}`).top + rect(lastRow(fid)).bottom) / 2;
      before = y < mid ? fid : (order[order.indexOf(fid) + 1] ?? null);
    } else {
      before = i < rows.indexOf(heads[0]) ? order[0] : null; // 폴더들 위(고정)면 맨 앞, 아래(날짜·보관함)면 맨 뒤
    }
    return { kind: "folder", before, mark: before ? { key: `f:${before}`, edge: "before" } : { key: lastRow(order[order.length - 1]), edge: "after" } };
  }
  if (r.kind === "head" && fid) {
    if (folded.includes(fid)) return { kind: "place", place: { folder: fid }, over: r.key, expand: fid };
    const shown = shownIn(fid);
    return { kind: "at", folder: fid, before: shown[0] ?? null, shown, mark: { key: r.key, edge: "after" } };
  }
  if (r.kind === "item" && r.nested && fid) {
    const shown = shownIn(fid);
    const box = rect(rowKey(r));
    const upper = y < box.top + box.height / 2;
    return { kind: "at", folder: fid, before: upper ? r.s.id : (shown[shown.indexOf(r.s.id) + 1] ?? null), shown, mark: { key: rowKey(r), edge: upper ? "before" : "after" } };
  }
  return { kind: "place", place: r.drop, over: r.kind === "head" ? r.key : r.section };
}

/** 세션 목록(활동 순) + 정리 → 그릴 줄. 한 세션은 한 자리에만: 보관 > 고정 > 폴더 > 날짜 묶음.
 *  폴더 안은 손으로 차례를 정했으면 그 차례, 아니면 활동 순 */
export function listRows(sessions: Session[], org: Org, folded: string[], dragging: boolean, now = new Date()): Row[] {
  const archived = new Set(org.archived);
  const pins = new Set(org.pins.filter((id) => !archived.has(id)));
  const inFolder = new Map<string, string>();
  for (const f of org.folders) for (const id of f.items) if (!archived.has(id) && !pins.has(id) && !inFolder.has(id)) inFolder.set(id, f.id);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const inside = (f: Folder) =>
    (f.ordered ? [...new Set(f.items)].map((id) => byId.get(id)) : sessions).filter((s): s is Session => !!s && inFolder.get(s.id) === f.id);
  const rows: Row[] = [];
  const section = (key: string, label: string, drop: Place, list: Session[], opts: { fold?: string; folder?: Folder; always?: boolean } = {}) => {
    if (!list.length && !opts.always) return;
    rows.push({ kind: "head", key, label, drop, fold: opts.fold, count: list.length, folder: opts.folder });
    if (opts.fold && folded.includes(opts.fold)) return;
    for (const s of list) rows.push({ kind: "item", s, section: key, drop, nested: !!opts.folder });
  };
  section("pin", "고정", "pin", sessions.filter((s) => pins.has(s.id)), { always: dragging });
  for (const f of org.folders) section(`f:${f.id}`, f.name, { folder: f.id }, inside(f), { fold: f.id, folder: f, always: true });
  const loose = sessions.filter((s) => !archived.has(s.id) && !pins.has(s.id) && !inFolder.has(s.id));
  for (const g of DAY_GROUPS) section(`d:${g}`, g, null, loose.filter((s) => dayGroup(s.lastAt ?? s.createdAt ?? 0, now) === g));
  section("archive", "보관함", "archive", sessions.filter((s) => archived.has(s.id)), { fold: ARCHIVE_FOLD, always: dragging });
  return rows;
}

/** 이름 칸: Enter·칸 밖을 누르면 그 이름으로, Esc 면 그대로. 한글 조합 중의 Enter 는 넘긴다 */
function Rename({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    const name = v?.trim();
    onDone(name && name !== value ? name : null);
  };
  return (
    <input
      className="session-item__rename"
      defaultValue={value}
      aria-label="이름"
      maxLength={80}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** ⋯ 를 누르면 뜨는 작은 메뉴. 화면 밖으로 나가지 않게 버튼 아래(모자라면 위)에 놓는다. 밖을 누르거나 Esc 면 닫힌다 */
function Menu({ anchor, onClose, children, leaving }: { anchor: HTMLElement; onClose: () => void; children: ReactNode; leaving?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const left = Math.max(8, Math.min(a.right - w, window.innerWidth - w - 8));
    const top = a.bottom + h + 8 <= window.innerHeight ? a.bottom + 2 : Math.max(8, a.top - h - 2);
    setPos({ left, top });
  }, [anchor, children]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className={`session-menu${leaving ? " session-menu--out" : ""}`} role="menu" style={pos ?? { visibility: "hidden", left: 0, top: 0 }}>
      {children}
    </div>,
    document.body,
  );
}

const Item = ({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) => (
  <button type="button" role="menuitem" className={`session-menu__item${danger ? " session-menu__item--danger" : ""}`} onClick={onClick}>
    {children}
  </button>
);

export function SessionList({ onDelete, isRunning }: {
  onDelete: (id: string) => void;
  /** 답이 흐르는 중인 세션(목록 진행 표시) */
  isRunning: (id: string) => boolean;
}) {
  const sessions = useSessionStore((s) => s.sessions);
  const activeId = useSessionStore((s) => s.activeId);
  const onSelect = useSessionStore((s) => s.setActiveId);
  const org = useSessionOrg((s) => s.org);
  const open = useSessionOrg((s) => s.open);
  const folded = foldedOf(org, open);
  // 접는 묶음의 줄은 다 접힐 때까지(FOLD_MS) 남겨 높이째 닫고, 펴는 묶음의 줄은 높이째 연다(foldRow).
  // 남긴 줄(data-fold="out")은 끌기·누르기를 안 받는다 — 끌기는 남긴 줄을 뺀 rows 를 본다
  const [was, setWas] = useState(open);
  const [moving, setMoving] = useState<{ closing: string | null; opening: string | null }>({ closing: null, opening: null });
  if (was !== open) {
    setWas(open);
    setMoving({ closing: was, opening: open });
  }
  useEffect(() => {
    if (!moving.closing && !moving.opening) return;
    const t = setTimeout(() => setMoving({ closing: null, opening: null }), FOLD_MS);
    return () => clearTimeout(t);
  }, [moving]);
  const sectionOf = (fold: string) => (fold === ARCHIVE_FOLD ? "archive" : `f:${fold}`);
  const { place, placeAt, moveFolder, newFolder, renameFolder, removeFolder, fold } = useSessionOrg.getState();
  // 목록 가장자리 페이드 + 화면에 들어온 줄만 올라오기(reactbits AnimatedList)
  const listRef = useRef<HTMLDivElement>(null);
  useScrollEdges(listRef);
  useRevealChildren(listRef);

  const [menu, setMenu] = useState<{ anchor: HTMLElement; row: Row; sub?: boolean } | null>(null);
  /** 이름을 고치는 중인 줄: 세션 id 또는 `f:폴더 id` */
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  const close = () => setMenu(null);
  const [shownMenu, menuOut] = useLeaving(menu);

  const rename = (s: Session, name: string | null) => {
    setEditing(null);
    if (name) useSessionStore.getState().setSessions((prev) => prev.map((x) => (x.id === s.id ? { ...x, title: name } : x)));
  };
  const toNewFolder = async (id?: string) => {
    close();
    const f = await newFolder("새 폴더", id).catch(() => null);
    if (f) { fold(f); setEditing(`f:${f}`); } // 새 폴더는 펼쳐 넣은 대화가 보이게
  };
  const shown = listRows(sessions, org, folded.filter((k) => k !== moving.closing), drag?.kind === "session");
  const leavingIn = moving.closing ? sectionOf(moving.closing) : null;
  const enteringIn = moving.opening ? sectionOf(moving.opening) : null;
  const leaving = (r: Row) => r.kind === "item" && r.section === leavingIn;
  const rows = shown.filter((r) => !leaving(r));
  useLayoutEffect(() => {
    // 묶음을 접거나 펼 때 한 번: 그때 남은 줄은 닫고 새로 든 줄은 연다
    for (const el of listRef.current?.querySelectorAll<HTMLElement>("[data-fold]") ?? []) foldRow(el, el.dataset.fold as "in" | "out");
  }, [moving]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  /** 줄을 누르면: 맥은 누른 채 움직이면, 폰은 길게 누르면 끌기. 끄는 동안 손가락·마우스 밑 줄로 놓을 곳을 정하고, 떼면 옮긴다 */
  const press = (e: ReactPointerEvent, what: Drag) => {
    if (e.button !== 0 || (e.target as Element).closest("input, .session-item__more")) return;
    const touch = e.pointerType === "touch";
    const at = { x: e.clientX, y: e.clientY };
    let on = false, held: Aim | null = null, raf = 0, expand: { id: string; timer: number } | null = null;
    const list = listRef.current;
    const aimHere = () => {
      const el = document.elementFromPoint?.(at.x, at.y)?.closest<HTMLElement>("[data-row]");
      const rows = rowsRef.current;
      const i = el && list?.contains(el) ? rows.findIndex((r) => rowKey(r) === el.dataset.row) : -1;
      const els = new Map([...(list?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].map((x) => [x.dataset.row, x]));
      held = i < 0 ? null : aimAt(what, rows, i, at.y, (k) => els.get(k)!.getBoundingClientRect(), foldedOf(useSessionOrg.getState().org, useSessionOrg.getState().open));
      setAim(held);
      const open = held?.kind === "place" ? held.expand : undefined;
      if (expand?.id !== open) {
        if (expand) clearTimeout(expand.timer);
        expand = open ? { id: open, timer: window.setTimeout(() => { if (useSessionOrg.getState().open !== open) fold(open); }, EXPAND_MS) } : null;
      }
    };
    const scroll = () => { // 가장자리에서는 손을 멈춰도 굴러간다
      const box = list?.getBoundingClientRect();
      const dy = !box ? 0 : at.y < box.top + EDGE ? -6 : at.y > box.bottom - EDGE ? 6 : 0;
      if (dy && list) { list.scrollTop += dy; aimHere(); }
      raf = requestAnimationFrame(scroll);
    };
    const begin = () => {
      on = true;
      close();
      setDrag(what);
      aimHere();
      raf = requestAnimationFrame(scroll);
    };
    const hold = touch ? window.setTimeout(begin, HOLD_MS) : 0;
    const move = (x: number, y: number) => {
      at.x = x;
      at.y = y;
      if (!on) {
        if (Math.hypot(x - e.clientX, y - e.clientY) <= (touch ? TOUCH_SLOP : MOUSE_SLOP)) return;
        if (touch) return stop(); // 길게 누르기 전에 움직였다: 스크롤·밀기다
        begin();
      }
      aimHere();
    };
    // 손가락은 touch 이벤트로 따라간다 — 끄는 동안 막으면(preventDefault) 목록도 화면도 안 움직인다
    const onTouch = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (t) move(t.clientX, t.clientY);
      if (on && ev.cancelable) ev.preventDefault();
    };
    const onPointer = (ev: PointerEvent) => move(ev.clientX, ev.clientY);
    const scrolled = () => { if (!on) stop(); }; // 길게 누르는 사이 목록이 굴렀으면 스크롤이다
    const up = () => {
      const t = held;
      if (on) {
        // 끌기를 마친 손을 뗄 때 오는 누르기(click)는 줄을 열거나 폴더를 접지 않는다
        const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      }
      const done = on;
      stop();
      if (!done || !t) return;
      if (t.kind === "folder") void moveFolder(what.id, t.before).catch(() => {});
      else if (t.kind === "at") void placeAt(what.id, t.folder, t.before, t.shown).catch(() => {});
      else void place(what.id, t.place).catch(() => {});
    };
    const listen: [string, EventListener][] = touch
      ? [["touchmove", onTouch as EventListener], ["touchend", up], ["touchcancel", stop]]
      : [["pointermove", onPointer as EventListener], ["pointerup", up], ["pointercancel", stop]];
    function stop() {
      clearTimeout(hold);
      if (expand) clearTimeout(expand.timer);
      cancelAnimationFrame(raf);
      for (const [type, fn] of listen) window.removeEventListener(type, fn);
      list?.removeEventListener("scroll", scrolled);
      if (on) { setDrag(null); setAim(null); }
    }
    for (const [type, fn] of listen) window.addEventListener(type, fn, { passive: false });
    list?.addEventListener("scroll", scrolled);
  };
  /** 줄마다: 끌기 시작, 놓일 자리 줄(data-mark), 들린 줄(data-lifted) */
  const dragProps = (key: string, what?: Drag) => ({
    "data-row": key,
    "data-mark": aim && aim.kind !== "place" && aim.mark.key === key ? aim.mark.edge : undefined,
    "data-lifted": drag?.key === key ? "" : undefined,
    onPointerDown: what && editing === null ? (e: ReactPointerEvent) => press(e, what) : undefined,
  });

  const sessionMenu = (s: Session, where: Place, sub?: boolean) => {
    const folder = where && typeof where === "object" ? where.folder : null;
    if (sub) {
      return (
        <>
          {org.folders.filter((f) => f.id !== folder).map((f) => (
            <Item key={f.id} onClick={() => { close(); void place(s.id, { folder: f.id }).catch(() => {}); }}><span className="session-menu__name">{f.name}</span></Item>
          ))}
          <Item onClick={() => void toNewFolder(s.id)}>새 폴더</Item>
          {folder && <Item onClick={() => { close(); void place(s.id, null).catch(() => {}); }}>폴더에서 빼기</Item>}
        </>
      );
    }
    return (
      <>
        <Item onClick={() => { close(); void place(s.id, where === "pin" ? null : "pin").catch(() => {}); }}>{where === "pin" ? "고정 풀기" : "고정"}</Item>
        <Item onClick={() => { close(); setEditing(s.id); }}>이름 바꾸기</Item>
        <Item onClick={() => setMenu((m) => (m ? { ...m, sub: true } : m))}>폴더로 ›</Item>
        <Item onClick={() => { close(); void place(s.id, where === "archive" ? null : "archive").catch(() => {}); }}>{where === "archive" ? "꺼내기" : "보관"}</Item>
        <Item danger onClick={() => { close(); onDelete(s.id); }}>삭제</Item>
      </>
    );
  };

  /** 폴더 메뉴: 이름 바꾸기, 지우기(안의 대화는 날짜 묶음으로 돌아간다 — 대화는 안 지운다) */
  const folderMenu = (f?: Folder) => f && (
    <>
      <Item onClick={() => { close(); setEditing(`f:${f.id}`); }}>이름 바꾸기</Item>
      <Item onClick={() => { close(); void removeFolder(f.id).catch(() => {}); }}>폴더 지우기</Item>
    </>
  );

  return (
    <div className="sidebar__list" ref={listRef} onScroll={close}>
      {shown.map((row) => {
        if (row.kind === "head") {
          const f = row.folder;
          const isFolded = !!row.fold && folded.includes(row.fold);
          return (
            <div key={row.key} className="session-group" data-over={aim?.kind === "place" && aim.over === row.key ? "" : undefined} {...dragProps(row.key, f && { kind: "folder", id: f.id, key: row.key })}>
              {editing === `f:${f?.id}` && f ? (
                <Rename value={f.name} onDone={(name) => { setEditing(null); if (name) void renameFolder(f.id, name).catch(() => {}); }} />
              ) : row.fold ? (
                <button type="button" className="session-group__label session-group__fold" aria-expanded={!isFolded} onClick={() => fold(row.fold!)}>
                  <FoldChevron open={!isFolded} className="session-group__chevron" />
                  <span className="session-group__name">{row.label}</span>
                  {row.count > 0 && <span className={`session-group__count${isFolded ? "" : " session-group__count--hide"}`} aria-hidden={!isFolded || undefined}>{row.count}</span>}
                </button>
              ) : (
                <span className="session-group__label"><span className="session-group__name">{row.label}</span></span>
              )}
              {f && editing !== `f:${f.id}` && (
                <button type="button" className="session-item__more" aria-label="폴더 메뉴" title="폴더 메뉴" onClick={(e) => { const anchor = e.currentTarget; setMenu((m) => (m?.anchor === anchor ? null : { anchor, row })); }}>⋯</button>
              )}
            </div>
          );
        }
        const s = row.s;
        const out = leaving(row);
        return (
          <div
            key={s.id}
            className={`session-item ${s.id === activeId ? "session-item--active" : ""} ${s.unread ? "session-item--unread" : ""} ${row.nested ? "session-item--nested" : ""}`}
            onClick={() => onSelect(s.id)}
            {...(out ? { "data-fold": "out" } : dragProps(rowKey(row), { kind: "session", id: s.id, key: rowKey(row) }))}
            {...(!out && row.section === enteringIn ? { "data-fold": "in" } : {})}
          >
            {editing === s.id ? <Rename value={s.title} onDone={(name) => rename(s, name)} /> : <span className="session-item__title">{s.title}</span>}
            {/* 답하는 중이면 열린 대화에도 띄운다 — 어디서 답하는지 목록에서 바로 보이게 */}
            <SessionMark running={isRunning(s.id)} unread={!!s.unread} />
            <span className="session-item__date">{s.date}</span>
            <button
              type="button"
              className="session-item__more"
              aria-label="대화 메뉴"
              title="대화 메뉴"
              onClick={(e) => {
                e.stopPropagation();
                const anchor = e.currentTarget;
                setMenu((m) => (m?.anchor === anchor ? null : { anchor, row }));
              }}
            >
              ⋯
            </button>
          </div>
        );
      })}
      {/* 메뉴는 살짝 커지며 뜨고 닫힐 땐 옅어진다. '폴더로 ›' 하위 메뉴로 바뀌면 새 줄들이 옅게 들어온다 */}
      {shownMenu && (
        <Menu anchor={shownMenu.anchor} onClose={close} leaving={menuOut}>
          <Swap id={shownMenu.sub ? "sub" : "main"}>
            {shownMenu.row.kind === "item" ? sessionMenu(shownMenu.row.s, shownMenu.row.drop, shownMenu.sub) : folderMenu(shownMenu.row.folder)}
          </Swap>
        </Menu>
      )}
    </div>
  );
}
