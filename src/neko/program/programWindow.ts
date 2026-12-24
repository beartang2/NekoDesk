import { invoke } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { settingsApi } from "../../api/tauri";
import { openHtml } from "../../lib/expView";
import { IS_PHONE } from "../../lib/platform";
import { progHtmlKey, useNekoGifts } from "../gifts";

/** 프로그램 실행 창 라벨(lib.rs panel_open, main.tsx) */
export const PROGRAM_WINDOW = "neko-program";
/** 떠 있는 실행 창에 다른 프로그램을 열라고 알린다(선물 id) */
export const PROGRAM_OPEN_EVENT = "program-open";
/** 새로 뜨는 실행 창이 열 선물 id. 창이 듣기 시작하기 전에 보낸 알림은 못 받으니 같은 origin 의 localStorage 에 둔다 */
export const PROGRAM_OPEN_KEY = "nekodesk_program_open";

/**
 * 네코가 만든 프로그램(선물 id)을 맥의 실행 창에서 연다(docs/neko-program-gift.md §8.2). 실험 탭 상세의 실행 버튼과 산책 일지의 링크가
 * 같이 부른다. 아무 창(메인·선물함 창)에서 불러도 된다 — 창은 Rust 가 띄우고, 이미 떠 있으면 앞으로 가져와 이 프로그램으로 바꾼다.
 * 폰은 상자 실험을 실행하지 않는다(사용자 결정). 지워졌거나 프로그램이 아닌 선물이면 아무 일도 안 한다.
 * HTML 실험(채팅에서 만든 것, 사용자 결정 2026-12-10)은 맥·폰 둘 다 격리 보기로(lib/expView) — 본문은 맞추는 설정에서 읽는다. 아직 이
 * 기기에 안 왔으면 그 말 한 줄을 글 보기로
 */
export function openProgram(id: string): void {
  const g = useNekoGifts.getState().gifts.find((x) => x.id === id && x.program);
  if (g?.program?.html) {
    void settingsApi.get(progHtmlKey(id)).then(async (html) => {
      if (html) return openHtml(g.title, html);
      const { openViewer } = await import("../../components/viewer/Viewer");
      openViewer({ name: g.title, text: "이 실험의 본문이 아직 이 기기에 오지 않았습니다. 동기화가 끝나면 다시 열어 주세요." });
    }).catch(() => {});
    return;
  }
  if (IS_PHONE || !g) return;
  localStorage.setItem(PROGRAM_OPEN_KEY, id);
  void invoke("panel_open", { kind: PROGRAM_WINDOW })
    .then(() => emitTo(PROGRAM_WINDOW, PROGRAM_OPEN_EVENT, id))
    .catch(() => {});
}
