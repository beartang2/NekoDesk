import { create } from "zustand";
import { settingsApi } from "../api/tauri";
import { useMessageStore } from "./messageStore";

/**
 * 대화 목록 정리(사용자 결정 2026-12-08): 고정·폴더·보관. 같이 쓰는 설정 키 하나(`session_org` — 맥·폰이 암호문으로 맞춘다,
 * 서버 배포 없이)에 세션 id 와 폴더 이름만 둔다. 이름 바꾸기는 세션 제목(sessions 표 — 이미 맞춘다)이라 여기 없다.
 * 세션 하나는 한 자리에만 있다: 고정·폴더 하나·보관·(어디도 아니면) 날짜 묶음. 펼친 묶음(폴더·보관함)은 하나만(사용자 결정 2026-12-11),
 * 이 기기에만(localStorage, id 하나).
 * 폴더 차례는 folders 차례, 폴더 안 차례는 끌어 놓은 적이 있으면 items 차례(ordered) — 둘 다 끌어 놓아 바꾼다(사용자 2026-12-10).
 *
 * 보관한 대화는 다시 꺼내기 전까지 네코에게 안 간다: Rust 가 같은 키를 읽어 대화 찾기 도구·하루 마무리 재료에서 빼고
 * (db::conversations::ARCHIVED), 앱 쪽 길(첨부 그림·문서 찾기, 관심사 제목)은 `isArchived`·`liveMessages` 로 거른다.
 * 보관한 대화에 사용자가 말을 보내면 꺼낸다(useAgentLoop).
 *
 * ponytail: 키 하나를 통째로 나중 쓴 쪽이 이긴다 — 두 기기에서 거의 같은 때 고치면 한쪽 고침이 진다. 잦아지면 항목별 키로 나눈다
 */
export interface Folder {
  id: string;
  name: string;
  items: string[];
  /** 끌어 놓아 차례를 손으로 정한 폴더: items 차례로 보인다. 없으면(옛 자료) 전처럼 최근 쓴 순으로 보인다 */
  ordered?: true;
}
export interface Org {
  pins: string[];
  archived: string[];
  folders: Folder[];
}
/** 세션을 둘 자리. null 이면 어디에도 안 둔다(날짜 묶음) */
export type Place = "pin" | "archive" | { folder: string } | null;

export const ORG_KEY = "session_org";
const OPEN_KEY = "nekodesk_open_group";
/** 옛 꼴: 접은 것 목록(여럿이 펼쳐질 수 있었다). 처음 load 때 펼친 것 중 가장 위의 것 하나로 바꾼다 */
const FOLDED_KEY = "nekodesk_folded";
/** 펼친 묶음에 쓰는 보관함의 이름(폴더 id 와 안 겹친다 — 폴더 id 는 f 로 시작) */
export const ARCHIVE_FOLD = "archive";

const EMPTY: Org = { pins: [], archived: [], folders: [] };
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** 저장된 글 → 정리. 깨졌거나 꼴이 틀린 칸은 빈 것으로 */
export function parseOrg(raw: string | null | undefined): Org {
  try {
    const v = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return EMPTY;
    const folders = (Array.isArray(v.folders) ? v.folders : [])
      .filter((f): f is Folder => !!f && typeof f.id === "string" && typeof f.name === "string")
      .map((f) => ({ id: f.id, name: f.name, items: ids(f.items), ...(f.ordered === true ? { ordered: true as const } : {}) }));
    return { pins: ids(v.pins), archived: ids(v.archived), folders };
  } catch {
    return EMPTY;
  }
}

/** 세션을 모든 자리에서 뺀 꼴 */
const without = (o: Org, id: string): Org => ({
  pins: o.pins.filter((x) => x !== id),
  archived: o.archived.filter((x) => x !== id),
  folders: o.folders.map((f) => ({ ...f, items: f.items.filter((x) => x !== id) })),
});

/** 세션을 그 자리로(앞자리에). 없는 폴더면 어디에도 안 둔다 */
export function placed(o: Org, id: string, where: Place): Org {
  const n = without(o, id);
  if (where === "pin") return { ...n, pins: [id, ...n.pins] };
  if (where === "archive") return { ...n, archived: [id, ...n.archived] };
  if (where) return { ...n, folders: n.folders.map((f) => (f.id === where.folder ? { ...f, items: [id, ...f.items] } : f)) };
  return n;
}

/** 폴더를 다른 폴더 앞으로(before 가 null 이면 맨 뒤로) */
export function folderMoved(o: Org, id: string, before: string | null): Org {
  const f = o.folders.find((x) => x.id === id);
  if (!f || id === before) return o;
  const rest = o.folders.filter((x) => x.id !== id);
  const at = before ? rest.findIndex((x) => x.id === before) : -1;
  rest.splice(at < 0 ? rest.length : at, 0, f);
  return { ...o, folders: rest };
}

/**
 * 세션을 폴더의 놓은 자리(before 앞, null 이면 맨 끝)에. shown 은 지금 그 폴더에 보이는 차례 — 거기에 끼워 넣고,
 * 그 폴더는 손으로 정한 차례가 된다(보이지 않는 것 — 보관·고정된 것 — 은 뒤에 그대로 둔다). 없는 폴더면 어디에도 안 둔다
 */
export function placedAt(o: Org, id: string, folder: string, before: string | null, shown: string[]): Org {
  const n = without(o, id);
  return {
    ...n,
    folders: n.folders.map((f) => {
      if (f.id !== folder) return f;
      const list = shown.filter((x) => x !== id);
      const next = before === id ? (shown[shown.indexOf(id) + 1] ?? null) : before; // 제 앞에 놓으면 제자리
      const at = next ? list.indexOf(next) : -1;
      list.splice(at < 0 ? list.length : at, 0, id);
      return { ...f, items: [...list, ...f.items.filter((x) => !list.includes(x))], ordered: true };
    }),
  };
}

function loadOpen(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null") as unknown;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

function saveOpen(open: string | null): void {
  localStorage.setItem(OPEN_KEY, JSON.stringify(open));
}

/** 옛 접은 것 목록 → 펼친 것 중 가장 위의 것(폴더 차례, 그다음 보관함). 옛 기본은 보관함만 접힘 */
function migrateFolded(org: Org): string | null {
  let folded: string[] = [ARCHIVE_FOLD];
  try {
    const v = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "null") as unknown;
    if (Array.isArray(v)) folded = ids(v);
  } catch { /* 깨졌으면 옛 기본 */ }
  return [...org.folders.map((f) => f.id), ARCHIVE_FOLD].find((k) => !folded.includes(k)) ?? null;
}

interface OrgStore {
  org: Org;
  /** 펼친 묶음 하나: 폴더 id 또는 보관함(ARCHIVE_FOLD). null 이면 다 접혀 있다 */
  open: string | null;
  /** DB 값을 다시 읽는다(켤 때, 다른 기기 값이 왔을 때) */
  load: () => Promise<void>;
  place: (id: string, where: Place) => Promise<void>;
  /** 끌어 놓기: 폴더의 그 자리에(placedAt) */
  placeAt: (id: string, folder: string, before: string | null, shown: string[]) => Promise<void>;
  /** 끌어 놓기: 폴더 차례(folderMoved) */
  moveFolder: (folder: string, before: string | null) => Promise<void>;
  /** 새 폴더(첫 세션을 넣어서 만들 수 있다). 새 폴더 id */
  newFolder: (name: string, first?: string) => Promise<string>;
  renameFolder: (folder: string, name: string) => Promise<void>;
  /** 폴더만 지운다. 안의 대화는 날짜 묶음으로 돌아간다 */
  removeFolder: (folder: string) => Promise<void>;
  /** 그 묶음을 펼친다(다른 것은 접힌다). 펼친 것이면 접는다 */
  fold: (key: string) => void;
}

let chain: Promise<unknown> = Promise.resolve();

export const useSessionOrg = create<OrgStore>((set, get) => {
  /** 지금 DB 값(다른 기기에서 막 온 것 포함) 위에 고쳐 적는다. 고침은 차례로 */
  const edit = (change: (o: Org) => Org): Promise<void> => {
    const run = chain.then(async () => {
      const cur = parseOrg(await settingsApi.get(ORG_KEY).catch(() => null));
      const next = change(cur);
      set({ org: next });
      if (JSON.stringify(next) !== JSON.stringify(cur)) await settingsApi.set(ORG_KEY, JSON.stringify(next)); // 대화를 지울 때 등 바뀐 게 없으면 안 쓴다
    });
    chain = run.catch(() => {});
    return run;
  };
  return {
    org: EMPTY,
    open: loadOpen(),
    load: async () => {
      const raw = await settingsApi.get(ORG_KEY).catch(() => undefined);
      const org = parseOrg(raw);
      set({ org });
      if (raw !== undefined && localStorage.getItem(OPEN_KEY) === null) { // 옛 꼴은 폴더 차례를 알아야 바꾼다
        const open = migrateFolded(org);
        saveOpen(open);
        localStorage.removeItem(FOLDED_KEY);
        set({ open });
      }
    },
    place: (id, where) => edit((o) => placed(o, id, where)),
    placeAt: (id, folder, before, shown) => edit((o) => placedAt(o, id, folder, before, shown)),
    moveFolder: (folder, before) => edit((o) => folderMoved(o, folder, before)),
    newFolder: async (name, first) => {
      const id = `f${crypto.randomUUID().slice(0, 8)}`;
      await edit((o) => {
        const n = { ...o, folders: [...o.folders, { id, name, items: [] }] };
        return first ? placed(n, first, { folder: id }) : n;
      });
      return id;
    },
    renameFolder: (folder, name) => edit((o) => ({ ...o, folders: o.folders.map((f) => (f.id === folder ? { ...f, name } : f)) })),
    removeFolder: (folder) => edit((o) => ({ ...o, folders: o.folders.filter((f) => f.id !== folder) })),
    fold: (key) => {
      const open = get().open === key ? null : key;
      saveOpen(open);
      set({ open });
    },
  };
});

/** 사용자가 보관한 대화인가(네코가 읽는 길에서 뺄 때) */
export const isArchived = (sessionId: string): boolean => useSessionOrg.getState().org.archived.includes(sessionId);

/** 네코가 읽어도 되는 대화들의 메시지(보관한 대화 빼고) */
export const liveMessages = () =>
  Object.entries(useMessageStore.getState().messages).filter(([id]) => !isArchived(id)).flatMap(([, list]) => list);

/** 시험 전용 */
export function __resetOrgChain(): void {
  chain = Promise.resolve();
}
