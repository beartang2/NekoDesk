import { useEffect, useState } from "react";
import { create } from "zustand";
import { appEvents } from "../../lib/events";
import { IS_PHONE } from "../../lib/platform";
import { openPhonePanel } from "../panel";
import { listWalkLog } from "./walkLog";

/**
 * 산책 기록 페이지(docs/neko-menu.md §5)를 여는 길과 '새 기록' 표시. 페이지는 네코 묶음의 하위 페이지다(맥: 설정 장 안, 폰: 한 장).
 * 여는 곳 셋이 같은 함수를 쓴다: 네코 자리의 지도 버튼, 명령 팔레트, 대화 글의 `#walk:<id>` 링크.
 */

/** 이 기기에서 마지막으로 본 산책의 출발 시각. 기기마다 따로다 — 맥에서 봤어도 폰에서는 새 기록이다 */
const SEEN_KEY = "nekodesk_walklog_seen";
const readSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };

export const useWalkLogPage = create<{
  /** 페이지를 열어 달라는 부탁(id 가 있으면 그 산책, 없으면 가장 최근). 페이지가 읽고 비운다 */
  ask: { id?: string } | null;
  seen: number;
}>(() => ({ ask: null, seen: readSeen() }));

/**
 * 산책 기록을 연다. id 를 주면 그 산책으로, 안 주면 가장 최근 산책으로. 그 id 의 기록이 없으면(상한에 밀려 지워졌으면) 아무 일도 안 한다.
 * 맥은 App 이 이 부탁을 보고 설정 장을 네코 묶음으로 열고(SettingsModal 이 하위 페이지로 들어간다), 폰은 한 장을 띄운다
 */
export async function openWalkLog(id?: string): Promise<void> {
  if (id !== undefined && !(await listWalkLog()).some((r) => r.id === id)) return;
  useWalkLogPage.setState({ ask: { id } });
  if (IS_PHONE) openPhonePanel("neko-walks");
}

/** 대화 글의 산책 기록 링크(`#walk:<id>`) — 도구 walk.log 의 결과에 실려 온다 */
export const WALK_HREF = "#walk:";

/** 페이지를 열었다: 가장 최근 산책까지 본 것으로 적는다 */
export function markWalkSeen(start: number): void {
  if (start <= useWalkLogPage.getState().seen) return;
  try { localStorage.setItem(SEEN_KEY, String(start)); } catch { /* 못 적으면 점이 한 번 더 보인다 */ }
  useWalkLogPage.setState({ seen: start });
}

/**
 * 아직 안 본 산책 기록이 있나(지도 버튼의 점). 가장 최근 기록의 출발 시각을 본 것과 견준다 — 다른 기기에서 동기화로 온 기록도 같은 길이다.
 * `bump` 가 바뀌면(산책이 끝났다 등) 다시 본다
 */
export function useWalkUnread(bump: unknown): boolean {
  const seen = useWalkLogPage((s) => s.seen);
  const [newest, setNewest] = useState(0);
  useEffect(() => {
    let on = true;
    const look = () => void listWalkLog().then((l) => { if (on) setNewest(l[0]?.start ?? 0); }).catch(() => {});
    look();
    const off = appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) look(); });
    return () => { on = false; off(); };
  }, [bump]);
  return newest > seen;
}
