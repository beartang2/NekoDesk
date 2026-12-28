/**
 * Tauri IPC 경계.
 *
 * 컴포넌트가 `invoke<Todo[]>("todo_list")` 처럼 문자열 커맨드명 + 손으로 맞춘
 * 인자/제네릭을 직접 쓰던 것을 대체한다. 커맨드명·인자 형태·반환 타입을
 * 여기 한 곳에서만 안다 → 백엔드 시그니처가 바뀌면 여기만 고치면 되고,
 * 오타난 커맨드명이나 잘못된 인자 키는 컴파일 타임에 잡힌다.
 *
 * (이 슬라이스에서는 todos 만 옮겼다. 나머지 도메인도 같은 패턴으로 추가한다.)
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { rememberDoc, type DocFile, type DocRef } from "../lib/docs";
import type {
  Todo,
  ScheduleEvent,
  ConversationMessage,
  ExecHistoryItem,
  FsDecision,
  FsEditResult,
  FsEntry,
  FsWriteResult,
  FsGrepHit,
  FsReadResult,
  Memory,
  ProcessSnapshot,
  SecurityReport,
  Skill,
} from "../agent/types";

export const todosApi = {
  /** 열린 할 일 (마감 임박순). */
  list: () => invoke<Todo[]>("todo_list"),

  /** 완료된 할 일 (최근 완료순). */
  listDone: () => invoke<Todo[]>("todo_list_done"),

  /** 추가하고 생성된 항목을 반환. group: 묶음 이름(없으면 묶음 없음) */
  add: (content: string, dueAt: string | null = null, group: string | null = null) =>
    invoke<Todo>("todo_add", { content, dueAt, group }),

  /** 묶음 붙이기(group 이 null·빈 글이면 빼기). 있는 할 일 수 */
  setGroup: (ids: number[], group: string | null) => invoke<number>("todo_set_group", { ids, group }),

  /** 완료 처리. 실제로 바뀐 항목이 있으면 true. */
  complete: (id: number) => invoke<boolean>("todo_complete", { id }),

  /** 내용·마감 고치기(안 준 것은 그대로, clearDue 면 마감을 지운다). 실제로 바뀐 항목이 있으면 true. */
  update: (id: number, p: { content?: string; dueAt?: string; clearDue?: boolean }) =>
    invoke<boolean>("todo_update", { id, content: p.content ?? null, dueAt: p.dueAt ?? null, clearDue: p.clearDue ?? false }),

  /** 지우기(열린 것·완료한 것). 지운 개수. 다른 기기에서도 지워진다. */
  delete: (ids: number[]) => invoke<number>("todo_delete", { ids }),

  /** 완료 되돌리기. 완료한 것이 아니면 false. */
  reopen: (id: number) => invoke<boolean>("todo_reopen", { id }),
};

export type ScheduleRange = "today" | "week" | "all";

export const scheduleApi = {
  list: (range: ScheduleRange = "all") =>
    invoke<ScheduleEvent[]>("schedule_list", { range }),
  add: (title: string, startAt: string, endAt: string | null = null) =>
    invoke<ScheduleEvent>("schedule_add", { title, startAt, endAt }),
  /** 삭제된 개수를 반환. */
  delete: (ids: number[]) => invoke<number>("schedule_delete", { ids }),
};

/**
 * 파일 접근. 경로 정책은 전부 Rust(`files::guard`)가 판정한다 — 프런트엔드는
 * 확인 창을 띄울지 결정하려고 `check` 를 먼저 물어볼 뿐이고, 실제 강제는 백엔드에
 * 있다. `approved` 는 "사용자에게 실제로 확인을 받았다" 는 뜻이다.
 */
export const fsApi = {
  read: (path: string, offset?: number, limit?: number) =>
    invoke<FsReadResult>("fs_read", { path, offset, limit }),
  write: (path: string, content: string, approved: boolean) =>
    invoke<FsWriteResult>("fs_write", { path, content, approved }),
  edit: (
    path: string,
    oldString: string,
    newString: string,
    replaceAll: boolean,
    approved: boolean
  ) =>
    invoke<FsEditResult>("fs_edit", { path, oldString, newString, replaceAll, approved }),
  list: (path: string) => invoke<FsEntry[]>("fs_list", { path }),
  glob: (pattern: string, base?: string) =>
    invoke<string[]>("fs_glob", { pattern, base }),
  grep: (pattern: string, base?: string, glob?: string, maxResults?: number) =>
    invoke<FsGrepHit[]>("fs_grep", { pattern, base, glob, maxResults }),
  /** 건드리기 전에 정책만 물어본다. */
  check: (path: string, write: boolean) =>
    invoke<FsDecision>("fs_check", { path, write }),
};

/**
 * stdio MCP 서버. HTTP(SSE) 서버는 프런트엔드가 직접 붙지만, stdio 는 로컬
 * 프로세스를 띄워야 해서 백엔드를 거친다.
 */
export const mcpApi = {
  /** 처음 보는 명령이면 맥이 창을 띄워 묻고, 답할 때까지 기다린다. refused = 거절해서 안 띄웠다 */
  start: (id: string, command: string) =>
    invoke<{ server_name: string | null; refused: boolean }>("mcp_stdio_start", { id, command }),
  rpc: (id: string, method: string, params: unknown) =>
    invoke<unknown>("mcp_stdio_rpc", { id, method, params }),
  stop: (id: string) => invoke<void>("mcp_stdio_stop", { id }),
  isRunning: (id: string) => invoke<boolean>("mcp_stdio_is_running", { id }),
};

/**
 * 세션을 넘어 남는 기억. 검색어 분해(한국어 조사 처리 포함)는 백엔드가 한다 —
 * 규칙을 양쪽이 나눠 가지면 어긋난다.
 */
export const memoryApi = {
  save: (content: string, kind?: string) =>
    invoke<Memory>("memory_save", { content, kind }),
  /**
   * 자유 문장으로 검색. 떠올린 기억은 사용 횟수가 올라가고 마지막으로 쓴 때가 지금이 된다(잊는 순서가 뒤로 밀린다).
   * forgotten: 잊은 기억도 찾는다 — 기억 검색 도구만(찾아 쓰면 되살아난다). 자동 떠올리기엔 안 나온다
   */
  search: (query: string, limit?: number, forgotten?: boolean) =>
    invoke<Memory[]>("memory_search", { query, limit, forgotten }),
  /** 보이는(안 잊은) 기억 전부 */
  list: () => invoke<Memory[]>("memory_list"),
  /** 생각하기·산책 등의 재료로 꺼내 쓴 기억에 표시한다(마지막으로 쓴 때) */
  touch: (ids: number[]) => invoke<void>("memory_touch", { ids }),
  /** 쉴 때 잊기: 잊은 지 30일 지난 것을 지우고, 보이는 기억이 cap 을 넘으면 오래 안 쓴 것부터 하루 5개까지 잊는다 */
  forget: (cap: number) => invoke<{ forgot: number; purged: number; visible: number }>("memory_forget", { cap }),
  /** 새 기억이 대신하게 된 예전 기억 하나를 잊는다 — 지우지 않는다(30일 뒤 쉴 때 잊기가 지운다) */
  forgetOne: (id: number) => invoke<boolean>("memory_forget_one", { id }),
  delete: (id: number) => invoke<boolean>("memory_delete", { id }),
};

/** 열린 포트·무거운 프로세스. 읽기만 한다. */
export const processApi = {
  list: (port?: number) => invoke<ProcessSnapshot>("process_list", { port }),
};

/** 읽기 전용 보안 점검. 새 자동 실행 항목은 한 번 알리면 다음엔 안 실린다. */
export const securityApi = {
  /** `remember` 는 사용자가 직접 보는 브리핑만 켠다 — 새 자동 실행 항목을 "알렸다" 로 친다. */
  check: (remember = false) => invoke<SecurityReport>("security_check", { remember }),
};

/** 사용자가 `~/.nekodesk/skills/*.md` 에 넣어둔 지식. */
/** AirDrop 선택 시트를 연다. 받는 사람 선택은 사용자 몫이다. */
export const airdropApi = {
  send: (paths: string[]) => invoke<number>("airdrop_send", { paths }),
};

export const skillsApi = {
  load: () => invoke<Skill[]>("skills_load"),
};

/** 네코 산책 지도에 쓰는 실제 장소. */
export interface MapPlace {
  name: string;
  /** MKPointOfInterestCategory 원문(예: "MKPOICategoryPark"). */
  category: string;
  lat: number;
  lon: number;
}

/** 지도 한 장. 이미지 가운데가 요청한 (lat, lon), 북쪽이 위. */
export interface MapSnapshot {
  /** PNG data URL. */
  dataUrl: string;
  /** 요청한 width 기준 CSS 픽셀 1칸이 몇 미터인지. 위경도 → 픽셀 환산에 쓴다. */
  metersPerPx: number;
}

/** "역삼동 (37.5000,127.0364)" 꼴 문자열의 괄호 속 좌표. 없으면 null. */
export function coordsIn(text: string): { lat: number; lon: number } | null {
  const m = text.match(/\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)/);
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
}

/**
 * 네코 산책 지도. macOS MapKit(키·개발자 계정 불필요)을 Rust 에서 부른다 — 지도 그림·장소·경로
 * 요청은 Apple 서버로 간다.
 */
export const mapApi = {
  /** 날씨용 현재 위치 명령을 그대로 쓴다. 결과 문자열 "현재 위치 (37.5000,127.0364)" 의 괄호를 읽는다. */
  here: async (): Promise<{ lat: number; lon: number }> => {
    const text = await invoke<string>("location_current");
    const at = coordsIn(text);
    if (!at) throw new Error(`위치를 읽지 못했어: ${text}`);
    return at;
  },
  /** 날씨 칸의 위치(동네 이름이나 "현재 위치 (lat,lon)")가 가리키는 자리. 위치 권한이 없을 때 대신 쓴다. */
  weatherSpot: (location: string) =>
    invoke<{ lat: number; lon: number }>("weather_now", { location }).then(({ lat, lon }) => ({ lat, lon })),
  /** 가로 spanM 미터를 width×height CSS 픽셀에 담은 지도. dark 면 어두운 지도. */
  snapshot: (p: { lat: number; lon: number; spanM: number; width: number; height: number; dark: boolean }) =>
    invoke<MapSnapshot>("map_snapshot", p),
  /** 반경 radiusM 안의 공원·카페·도서관 같은 장소. */
  places: (p: { lat: number; lon: number; radiusM: number }) => invoke<MapPlace[]>("map_places", p),
  /** 두 점 사이 걷기 경로. [lat, lon] 점들(출발·도착 포함). 길을 못 찾으면 에러. */
  walkRoute: (p: { from: [number, number]; to: [number, number] }) =>
    invoke<[number, number][]>("map_walk_route", p),
};

export const settingsApi = {
  /** 없으면 null. API 키는 여기로 못 읽고 못 쓴다 — secretsApi. */
  get: (key: string) => invoke<string | null>("settings_get", { key }),
  set: (key: string, value: string) => invoke<void>("settings_set", { key, value }),
};

/** 산책 기록(맞추는 설정 키 walk:<id>, docs/neko-walk-log.md §2). 그 접두만 읽고 지운다 — 쓰기는 settingsApi.set */
export const walkLogApi = {
  /** 기록 값(JSON 글)들, 키 차례 */
  list: () => invoke<string[]>("walk_log_list"),
  remove: (key: string) => invoke<void>("walk_log_remove", { key }),
};

/** 지식 노트(맞추는 설정 키 know:<id>, docs/neko-knowledge.md §3). 그 접두만 읽고 지운다 — 쓰기는 settingsApi.set */
export const knowledgeApi = {
  list: () => invoke<string[]>("knowledge_list"),
  remove: (key: string) => invoke<void>("knowledge_remove", { key }),
};

/** 코드 실행이 만든 파일 카드: 본문(data URL)을 원래 이름으로 풀어 기기 훑어보기로 연다(docs/neko-chat-files.md) */
export const madeApi = { preview: (name: string, data: string) => invoke<void>("made_preview", { name, data }) };

/** 네코 일기 쪽(`diary:YYYY-MM-DD` 값들 — neko/nekoDiary) */
export const diaryApi = { list: () => invoke<string[]>("diary_list") };

/** API 키(macOS 키체인). 화면엔 값을 돌려주지 않는다 — 저장했는지만 안다. */
export const secretsApi = {
  /** 빈 값이면 지운다. */
  set: (key: string, value: string) => invoke<void>("secret_set", { key, value }),
  has: (key: string) => invoke<boolean>("secret_has", { key }),
  /** dev 빌드의 복사 버튼용. 빌드한 앱에선 거절된다. */
  devGet: (key: string) => invoke<string | null>("secret_dev_get", { key }),
};

/** 뉴스 사이트 주소(docs/neko-news.md §5). 토큰과 같은 키체인 묶음에 있고, 주소를 바꾸면 토큰이 지워진다 */
export const newsApi = {
  site: () => invoke<string>("news_site_get"),
  /** 맞춘 주소(끝 / 뗀 https)를 돌려준다. https·공개 주소가 아니면 거절된다 */
  setSite: (site: string) => invoke<string>("news_site_set", { site }),
};

/** 예전 버전이 localStorage 에 적어 둔 Brave 키를 키체인으로 옮기고 지운다. */
export async function migrateLegacySecrets() {
  const LEGACY = "nekodesk_brave_search_key";
  let legacy: string | null = null;
  try {
    legacy = localStorage.getItem(LEGACY);
  } catch {
    return;
  }
  if (legacy === null) return;
  if (legacy.trim() && !(await secretsApi.has("brave_search_key"))) {
    await secretsApi.set("brave_search_key", legacy);
  }
  localStorage.removeItem(LEGACY);
}

/** 임시 보관함·마당 네코 입에 둔 파일·폴더. path 는 끌어낼 때(startDrag) 쓴다. 최근 것부터 온다 */
export interface ShelfItem {
  name: string;
  path: string;
  /** 폴더면 안의 파일을 다 더한 바이트 */
  size: number;
  dir: boolean;
}

/** 임시 보관함(앱 패널) — 직접 넣은 것만. 끌어내도 남고 지우기로만 지운다. 마당 네코 입과 따로다(docs/neko-screen-mode.md §7) */
export const shelfApi = {
  list: () => invoke<ShelfItem[]>("shelf_list"),
  /** 바이트는 JSON 이 아니라 그대로 보낸다. 헤더엔 ASCII 만 실려 이름은 인코딩한다. */
  add: async (file: File) =>
    invoke<ShelfItem>("shelf_add", new Uint8Array(await file.arrayBuffer()), {
      headers: { "x-name": encodeURIComponent(file.name) },
    }),
  remove: (name: string) => invoke<void>("shelf_remove", { name }),
  /** 놓은 것 중 마당 네코 입에서 끌어 온 것을 Rust 가 입에서 바로 옮긴다(폴더도). 파일은 크기, 폴더는 null. 옮긴 이름들 */
  fromMouth: (items: { name: string; size: number | null }[]) => invoke<string[]>("shelf_from_mouth", { items }),
};

/** 마당 네코 입(§7) — 네코에게 놓은 것만 문다. 넣기(놓기)·꺼내기(아치)는 Rust 가 하고 바뀌면 mouth-changed */
export const mouthApi = {
  list: () => invoke<ShelfItem[]>("mouth_list"),
  /** 입 안 파일·폴더의 macOS 아이콘(64px PNG data URL) */
  icon: (path: string) => invoke<string>("file_icon", { path }),
};

let attachJob = 0;

/** 오피스 문서 첨부(docs/neko-office-docs.md, Rust office/). 원본은 이 기기 앱 데이터에만 있다 — 다른 기기에서 온 대화면 has 가 false */
export const docApi = {
  /**
   * 원본을 보관하고 마크다운 글로 바꾼다. 나눔 머리: PDF "## 쪽 n", 엑셀 "## 시트: 이름", 파워포인트 "## 슬라이드 n"(노트는 "노트:").
   * 못 읽으면(암호·깨짐·큼) 사용자에게 보일 한 줄로 실패한다. 글이 없는 스캔 PDF 는 text 가 비고 warnings 에 까닭이 온다
   */
  /** onProgress 를 주면 PDF 쪽을 읽는 동안 0–1 로 불린다(입력창 칩의 진행 막대 — Rust 가 1% 마다 이벤트) */
  attach: async (file: File, onProgress?: (done: number) => void) => {
    const job = String(++attachJob);
    const off = onProgress
      ? await listen<{ job: string; done: number; total: number }>("doc-attach-progress", ({ payload: p }) => {
          if (p.job === job) onProgress(p.done / p.total);
        })
      : undefined;
    try {
      const got = await invoke<{ ref: DocRef; text: string; truncated: boolean; warnings: string[] }>("doc_attach", new Uint8Array(await file.arrayBuffer()), {
        headers: { "x-name": encodeURIComponent(file.name), ...(off ? { "x-job": job } : {}) },
      });
      rememberDoc(file.name, got.ref); // doc.make 가 이름으로 찾는다
      return got;
    } finally {
      off?.();
    }
  },
  /** 저장해 둔 전체 글(doc.read). 이 기기에 없으면 실패 */
  text: (hash: string) => invoke<string>("doc_text", { hash }),
  has: (hash: string) => invoke<boolean>("doc_has", { hash }),
  /** 기기 훑어보기로 연다(맥 qlmanage 창, 폰 QLPreviewController — 공유·저장은 그 창 단추). 한글(HWPX)·원본 없음은 실패 */
  preview: (hash: string, name: string) => invoke<void>("doc_preview", { hash, name }),
  /** Claude 문서 블록용 원본 base64(최근 몇 개는 메모리에). 20MB 넘거나 없으면 실패 — 쪽 묶음(pdfPages)이나 글로 보낸다 */
  base64: (hash: string) => invoke<string>("doc_base64", { hash }),
  /**
   * 큰 PDF 의 from–to 쪽을 떼어 낸 새 PDF(기기 PDFKit). 묶음이 8MB 를 넘으면 뒤쪽을 줄여 맞추고 실제 범위를 준다. data 를 원할 때만 base64 가 온다
   * (범위만 보는 doc.read 는 안 받고, 전송 계층이 실을 때 받는다 — 만든 것은 Rust 가 메모리에 둔다). 범위가 문서 밖이거나 한 쪽도 크면 실패
   */
  pdfPages: (hash: string, from: number, to: number, data = false) =>
    invoke<{ from: number; to: number; data?: string }>("doc_pdf_pages", { hash, from, to, data }),
  /**
   * PDF 의 from–to 쪽 글(기기 PDFKit, "## 쪽 n" 꼴). 폰은 큰 PDF 를 붙일 때 앞쪽만 글로 읽어 두어(Rust attach_pages) doc.read 가
   * 나머지 쪽을 이것으로 읽는다. 한 번에 20쪽까지 — 실제로 읽은 범위와 전체 쪽 수를 준다. 원본이 없거나 범위가 문서 밖이면 실패
   */
  pdfText: (hash: string, from: number, to: number) =>
    invoke<{ count: number; from: number; to: number; text: string }>("doc_pdf_text", { hash, from, to }),
  /** 맥: 원본 경로(카드 끌어내기) */
  path: (hash: string) => invoke<string>("doc_path", { hash }),
  /** 맥: ~/Downloads 에 복사하고 경로를 돌려준다 */
  saveDownload: (hash: string, name: string) => invoke<string>("doc_save_download", { hash, name }),
};

/** Claude Files API(doc.make 만 쓴다 — agent/doc-make.ts). 키는 Rust 가 붙인다. 올린 것·만든 것은 지울 목록에 적혀, 못 지우면 다음에 지운다 */
export const claudeFilesApi = {
  /** 원본(asText 면 바꾼 글 .md)을 올리고 file_id(1시간 만료) */
  upload: (hash: string, name: string, asText: boolean) => invoke<string>("claude_file_upload", { hash, name, asText }),
  remember: (id: string) => invoke<void>("claude_file_remember", { id }),
  /** 만든 파일을 이 기기 보관함에 받는다(글도 바꿔 둔다) */
  download: (id: string) => invoke<DocFile>("claude_file_download", { id }),
  remove: (id: string) => invoke<void>("claude_file_delete", { id }),
  cleanup: () => invoke<number>("claude_files_cleanup"),
};

export const conversationApi = {
  load: (sessionId: string) =>
    invoke<ConversationMessage[]>("conversation_load", { sessionId }),
  /**
   * `attachments` 는 AttachedFile 배열의 JSON. 껐다 켜도 미리보기가 남게 한다.
   * `meta` 는 답변의 도구 기록·계획 등(serializeMeta). 다시 열어도 패널이 남게 한다.
   */
  save: (sessionId: string, role: string, content: string, attachments?: string, meta?: string) =>
    invoke<void>("conversation_save", { sessionId, role, content, attachments, meta }),
  /** 사용자 말 한 칸(첨부가 before 와 같은 마지막 칸)의 글·첨부를 바꾼다 — 가계부 캡쳐를 적은 뒤 그림을 한 줄로. 바꿨으면 true */
  replaceUser: (sessionId: string, before: string, content: string, attachments?: string) =>
    invoke<boolean>("conversation_replace_user", { sessionId, before, content, attachments }),
  delete: (sessionId: string) => invoke<void>("conversation_delete", { sessionId }),
  /** from 이상 to 미만(DB 꼴 UTC)의 사용자 말·네코 답 글만, 세션 가리지 않고 시각순 최근 max 개(앱 기록 칸은 빠진다 — 하루 마무리) */
  between: (from: string, to: string, max: number) =>
    invoke<{ role: string; content: string; created_at: string }[]>("conversation_between", { from, to, max }),
  /** 마지막으로 쓴 지 days 일 지난 세션의 대화를 지운다(keep 은 빼고). 지운 세션 id */
  prune: (days: number, keep: string[]) => invoke<string[]>("conversation_prune", { days, keep }),
  /** 세션을 가리지 않고 낱말로 찾는다: 맞은 곳 둘레의 조각과, 그 세션에서 몇 번째 메시지인지(agent/chatSearch) */
  /** archived: 보관한 대화도(사용자 검색 칸만 — 네코의 도구는 안 받는다) */
  search: (query: string, limit?: number, archived?: boolean) =>
    invoke<{ session_id: string; index: number; role: string; created_at: string; snippet: string; archived?: boolean }[]>("conversation_search", { query, limit, ...(archived ? { archived } : {}) }),
};

/** 세션 목록(대화 탭)과 수동 요약. 예전엔 localStorage 에만 있어 다른 기기로 못 갔다(docs/neko-sync.md §2.6) */
/** unread: 마지막으로 연 뒤 온 답이 있다(session_list 만 채운다) */
export interface SessionRow { id: string; title: string; created_at: number; summary: string | null; unread?: boolean; /** 마지막 메시지 시각(ms, 없으면 만든 때) */ last_at?: number }
export const sessionApi = {
  list: () => invoke<SessionRow[]>("session_list"),
  /** 없으면 만들고 있으면 제목만 바꾼다 */
  put: (id: string, title: string, createdAt: number) => invoke<void>("session_put", { id, title, createdAt }),
  /** 처음 한 번 localStorage 목록을 옮긴다. 이미 있는 세션은 그대로 */
  import: (sessions: SessionRow[]) => invoke<void>("session_import", { sessions }),
  /** at(ms)까지 읽었다 — 이 기기에만 남는다 */
  read: (id: string, at = Date.now()) => invoke<void>("session_read", { id, at }),
  /** 사용자가 지운 세션(메시지까지) */
  delete: (id: string) => invoke<void>("session_delete", { id }),
  /** 수동 요약: 요약을 적고 그 세션 메시지를 지운다 */
  compact: (id: string, summary: string) => invoke<void>("session_compact", { id, summary }),
};

/**
 * 선물함은 선물 하나씩 바꾼다 — 백엔드가 DB 안에서 지금 배열에 합친다. 배열을 통째로 저장하면 동기화가 막 넣은
 * 선물을 화면이 못 본 채 덮어, 그 선물이 다른 기기에서도 지워졌다.
 */
export const giftsApi = {
  /** 새 선물(같은 id 면 바꾼다) */
  add: (gift: object) => invoke<void>("gift_add", { gift }),
  /** 있는 선물의 칸만 바꾼다. null 이면 그 칸을 뺀다. 없으면(다른 기기에서 지움) 아무것도 안 하고 false */
  patch: (id: string, patch: object) => invoke<boolean>("gift_patch", { id, patch }),
  remove: (ids: string[]) => invoke<void>("gift_remove", { ids }),
};

/** 기기 간 동기화(설정 › 동기화). 열쇠·토큰은 백엔드 키체인에만 있다 */
export interface SyncStatus {
  enabled: boolean;
  registered: boolean;
  url: string | null;
  device: string | null;
  last_sync: number | null;
  last_error: string | null;
}
/** 백엔드가 다 맞춘 뒤 보내는 이벤트. 바뀐 종류와 메시지가 바뀐 세션 */
export const SYNC_CHANGED = "sync-changed";
export interface SyncChanged { colls: string[]; sessions: string[]; first: boolean }
/** 놀이 게이지 기준: 서버가 잰 값(play)과 그때(at, ms), 그날(UTC day) 밥 준 횟수 */
export interface PetBase { play: number; at: number; feeds: number; day: string }
/** 놀이 게이지 행동. n = reward 가 더하는 값(0–20). at 은 정수 ms */
export interface PetAct { kind: "play" | "pet" | "reward" | "feed"; at: number; id: string; n?: number }
/** 서버와 다시 맞춘 결과. heavy: 옛 서버라 전부 다시 올리고 받는 중(개수는 모른다) */
export interface SyncReconcile { fetched: number; pushed: number; deleted: number; heavy: boolean }
export const syncApi = {
  status: () => invoke<SyncStatus>("sync_status"),
  enable: (on: boolean) => invoke<void>("sync_enable", { on }),
  now: () => invoke<void>("sync_now"),
  /** 서버에 있는 기록 목록과 이 기기 사본을 견줘 빠진 것을 받고 올리고 지운다(하루 한 번 저절로도 한다) */
  reconcile: () => invoke<SyncReconcile>("sync_reconcile"),
  /** 첫 기기: 배포 때 정한 SETUP_TOKEN 으로 등록 */
  setup: (url: string, setupToken: string) => invoke<void>("sync_setup", { url, setupToken }),
  /** 다른 기기에 붙여넣을 짝 문자열(10분) */
  /** `withClaude`: Claude API 키도 싣는다(받는 기기가 자기 키체인에 넣는다 — 폰에서 긴 키를 안 쳐도 되게). */
  pairMake: (withClaude = false) => invoke<string>("sync_pair_make", { withClaude }),
  pairJoin: (pairing: string) => invoke<void>("sync_pair_join", { pairing }),
  /** 맥: 짝 문자열을 QR(SVG 글)로 — 네코 얼굴 안에(ear = 네코 외형의 귀). 폰 카메라로 찍으면 앱이 열린다 */
  pairQr: (pairing: string, ear?: string) => invoke<string>("sync_pair_qr", { pairing, ear }),
  /** 기기들이 나눠 쓰는 놀이 게이지 기준(서버가 계산한다). supported 가 false 면 옛 서버·동기화 꺼짐 — 예전 방식(기기마다) */
  petShared: () => invoke<{ supported: boolean; pet: PetBase | null }>("pet_shared"),
  /** 행동을 서버에 보내고 새 기준을 받는다. init = 서버에 기준이 없을 때 이 기기 값. 못 보내면 오류(모아 두었다 다시 보낸다) */
  petAct: (acts: PetAct[], init: { play: number; at: number } | null) => invoke<PetBase | null>("pet_act", { acts, init }),
  /** 기기들이 같이 보는 마지막 산책(동기화를 안 쓰면 null) */
  walkShared: () => invoke<{ start: number; end: number; mine: boolean } | null>("walk_shared"),
  /** 나가기 전에 선점한다. ok 가 false 면 다른 기기가 먼저 나갔다. 동기화를 안 쓰거나 서버에 못 닿으면 ok */
  // 시각은 정수 ms 로 보낸다: 경로의 끝 시각은 소수가 섞여 있고(머무는 시간이 난수), 소수를 보내면 백엔드가 인자를 못 읽어
  // 선점이 통째로 실패했다 — 그러면 혼자 나가서 다른 기기는 산책을 몰랐다
  walkClaim: (start: number, end: number) => invoke<{ ok: boolean; walk: { start: number; end: number; mine: boolean } | null }>("walk_claim", { start: Math.round(start), end: Math.round(end) }),
  /** 나간 기기가 끝 시각을 고친다(서둘러 돌아옴·도착) */
  walkEnd: (start: number, end: number) => invoke<void>("walk_end", { start: Math.round(start), end: Math.round(end) }),
  /** 앱 안에서 찍은 QR 주소 → 짝 문자열과 서버(호스트·포트). 연결 주소가 아니면 null */
  pairCheck: (link: string) => invoke<[pairing: string, host: string] | null>("sync_pair_check", { link }),
  /** 폰: 카메라로 찍어 온 짝 문자열과 그 서버(백엔드가 해석한 호스트·포트). 한 번 가져가면 비워진다 */
  pairLinked: () => invoke<[pairing: string, host: string] | null>("sync_pair_linked"),
  devices: () => invoke<{ devices: SyncDevice[]; me: string }>("sync_devices"),
  revoke: (id: string) => invoke<void>("sync_revoke", { id }),
  /** 다른 기기를 다 끊고 서버를 비운 뒤 새 열쇠로 이 맥 것을 다시 올린다 */
  rekey: () => invoke<void>("sync_rekey"),
};
export interface SyncDevice { id: string; name: string; created_at: number; last_seen: number | null; revoked: number }

export const execHistoryApi = {
  list: () => invoke<ExecHistoryItem[]>("exec_history_list"),
  save: (
    language: string,
    code: string,
    stdout: string,
    stderr: string,
    exitCode: number,
  ) => invoke<void>("exec_history_save", { language, code, stdout, stderr, exitCode }),
  clear: () => invoke<void>("exec_history_clear"),
};
