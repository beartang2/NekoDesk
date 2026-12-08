import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSessionStore, type Session } from "../stores/sessionStore";
import { ARCHIVE_FOLD, useSessionOrg, type Folder, type Org, type Place } from "../stores/sessionOrg";
import { useRevealChildren, useScrollEdges } from "../hooks/useScrollReveal";
import { IS_PHONE } from "../lib/platform";
import { SessionMark } from "./SessionMark";
import "./SessionList.css";

/**
 * 대화 목록(사이드바 — 폰에서는 왼쪽 장). 위에서부터 고정 → 폴더 → 날짜 묶음(오늘·어제·이번 주·이전) → 보관함(접혀 있다).
 * 정리 상태는 stores/sessionOrg(맥·폰이 맞춘다). 줄마다 버튼은 ⋯ 하나 — 고정·이름 바꾸기·폴더로·보관·삭제가 그 안에 있다.
 * 맥에서는 대화를 끌어 머리줄(고정·폴더·날짜·보관함)에 놓아도 옮긴다. 폰은 ⋯ 의 '폴더로'로.
 * 목록 줄과 머리줄을 한 줄로 늘어놓는다(useRevealChildren 이 목록의 바로 아래 자식만 본다).
 */

const DRAG_TYPE = "application/x-neko-session";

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

/** 세션 목록(활동 순) + 정리 → 그릴 줄. 한 세션은 한 자리에만: 보관 > 고정 > 폴더 > 날짜 묶음 */
export function listRows(sessions: Session[], org: Org, folded: string[], dragging: boolean, now = new Date()): Row[] {
  const archived = new Set(org.archived);
  const pins = new Set(org.pins.filter((id) => !archived.has(id)));
  const inFolder = new Map<string, string>();
  for (const f of org.folders) for (const id of f.items) if (!archived.has(id) && !pins.has(id) && !inFolder.has(id)) inFolder.set(id, f.id);
  const rows: Row[] = [];
  const section = (key: string, label: string, drop: Place, list: Session[], opts: { fold?: string; folder?: Folder; always?: boolean } = {}) => {
    if (!list.length && !opts.always) return;
    rows.push({ kind: "head", key, label, drop, fold: opts.fold, count: list.length, folder: opts.folder });
    if (opts.fold && folded.includes(opts.fold)) return;
    for (const s of list) rows.push({ kind: "item", s, section: key, drop, nested: !!opts.folder });
  };
  section("pin", "고정", "pin", sessions.filter((s) => pins.has(s.id)), { always: dragging });
  for (const f of org.folders) section(`f:${f.id}`, f.name, { folder: f.id }, sessions.filter((s) => inFolder.get(s.id) === f.id), { fold: f.id, folder: f, always: true });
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
function Menu({ anchor, onClose, children }: { anchor: HTMLElement; onClose: () => void; children: ReactNode }) {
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
    <div ref={ref} className="session-menu" role="menu" style={pos ?? { visibility: "hidden", left: 0, top: 0 }}>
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
  const folded = useSessionOrg((s) => s.folded);
  const { place, newFolder, renameFolder, removeFolder, fold } = useSessionOrg.getState();
  // 목록 가장자리 페이드 + 화면에 들어온 줄만 올라오기(reactbits AnimatedList)
  const listRef = useRef<HTMLDivElement>(null);
  useScrollEdges(listRef);
  useRevealChildren(listRef);

  const [menu, setMenu] = useState<{ anchor: HTMLElement; row: Row; sub?: boolean } | null>(null);
  /** 이름을 고치는 중인 줄: 세션 id 또는 `f:폴더 id` */
  const [editing, setEditing] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const close = () => setMenu(null);

  const rename = (s: Session, name: string | null) => {
    setEditing(null);
    if (name) useSessionStore.getState().setSessions((prev) => prev.map((x) => (x.id === s.id ? { ...x, title: name } : x)));
  };
  const toNewFolder = async (id?: string) => {
    close();
    const f = await newFolder("새 폴더", id).catch(() => null);
    if (f) setEditing(`f:${f}`);
  };
  const drop = (key: string, where: Place) => (IS_PHONE ? {} : {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(key);
    },
    onDragLeave: () => setOver((k) => (k === key ? null : k)),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(DRAG_TYPE);
      setOver(null);
      setDragging(false);
      if (!id) return;
      e.preventDefault();
      void place(id, where).catch(() => {});
    },
  });

  const rows = listRows(sessions, org, folded, dragging);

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
      {rows.map((row) => {
        if (row.kind === "head") {
          const f = row.folder;
          const isFolded = !!row.fold && folded.includes(row.fold);
          return (
            <div key={row.key} className="session-group" data-over={over === row.key ? "" : undefined} {...drop(row.key, row.drop)}>
              {editing === `f:${f?.id}` && f ? (
                <Rename value={f.name} onDone={(name) => { setEditing(null); if (name) void renameFolder(f.id, name).catch(() => {}); }} />
              ) : row.fold ? (
                <button type="button" className="session-group__label session-group__fold" aria-expanded={!isFolded} onClick={() => fold(row.fold!)}>
                  <span className="session-group__chevron" aria-hidden="true">{isFolded ? "▸" : "▾"}</span>
                  <span className="session-group__name">{row.label}</span>
                  {isFolded && row.count > 0 && <span className="session-group__count">{row.count}</span>}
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
        return (
          <div
            key={s.id}
            className={`session-item ${s.id === activeId ? "session-item--active" : ""} ${s.unread ? "session-item--unread" : ""} ${row.nested ? "session-item--nested" : ""}`}
            onClick={() => onSelect(s.id)}
            draggable={!IS_PHONE && editing !== s.id}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_TYPE, s.id);
              e.dataTransfer.effectAllowed = "move";
              close();
              setTimeout(() => setDragging(true), 0); // 끄는 첫 순간에 목록을 바꾸면 끌기가 끊긴다
            }}
            onDragEnd={() => { setDragging(false); setOver(null); }}
            {...drop(row.section, row.drop)}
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
      {menu && (
        <Menu anchor={menu.anchor} onClose={close}>
          {menu.row.kind === "item" ? sessionMenu(menu.row.s, menu.row.drop, menu.sub) : folderMenu(menu.row.folder)}
        </Menu>
      )}
    </div>
  );
}
