import { invoke } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { IS_PHONE } from "./platform";

/**
 * 네코가 만든 HTML 실험을 앱 안에서 격리해 띄운다(docs/neko-chat-files.md §2.3, 사용자 결정 2026-12-10 — 맥·폰 같은 방식).
 * 본문을 Rust 에 맡기고(exp_stage) 받은 표의 주소 `nekoexp://localhost/<표>` 를 sandbox 틀(ExpFrame)로 띄운다 — 앱과 다른 출처, 그 문서만의
 * CSP(스크립트는 돌고 바깥 연결·폼·팝업·이동·Tauri 통로는 없다, src-tauri/src/exp_view.rs).
 * 맥은 따로 뜨는 창(neko-exp)에 — 틀 속 무한 반복이 메인 창을 멈추지 않게. 폰은 창이 하나라 앱 안의 장(PhoneViewer)에.
 */

/** 주소 체계(Rust exp_view::SCHEME, 앱 CSP 의 frame-src 와 같다) */
export const EXP_SCHEME = "nekoexp";
/** 틀의 sandbox: 스크립트만 — 같은 출처(allow-same-origin)·팝업·폼·위 창 이동은 없다 */
export const EXP_SANDBOX = "allow-scripts";
/** 맥의 HTML 실험 보기 창 라벨(lib.rs panel_open, main.tsx) */
export const EXP_WINDOW = "neko-exp";
/** 떠 있는 보기 창에 다른 실험을 열라고 알린다({ token, name }) */
export const EXP_OPEN_EVENT = "exp-open";
/** 새로 뜨는 보기 창이 열 것. 창이 듣기 전에 보낸 알림은 못 받으니 같은 출처 localStorage 에 둔다(programWindow 와 같은 길) */
export const EXP_OPEN_KEY = "nekodesk_exp_open";

export interface ExpOpen { token: string; name: string }

export const expUrl = (token: string): string => `${EXP_SCHEME}://localhost/${encodeURIComponent(token)}`;

/** 받은 값 → 열 것(망가졌으면 null) */
export function parseExpOpen(v: unknown): ExpOpen | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return typeof o.token === "string" && o.token && typeof o.name === "string" ? { token: o.token, name: o.name } : null;
}

/** HTML 본문을 격리 보기로 연다. 폰은 장(PhoneViewer), 맥은 보기 창 */
export async function openHtml(name: string, html: string): Promise<void> {
  const token = await invoke<string>("exp_stage", { html });
  if (IS_PHONE) {
    (await import("../components/viewer/PhoneViewer")).showPhoneViewer({ name, exp: token });
    return;
  }
  const open: ExpOpen = { token, name };
  localStorage.setItem(EXP_OPEN_KEY, JSON.stringify(open));
  await invoke("panel_open", { kind: EXP_WINDOW });
  await emitTo(EXP_WINDOW, EXP_OPEN_EVENT, open).catch(() => {});
}
