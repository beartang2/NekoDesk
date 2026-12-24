import guide from "../knowledge/program.md?raw";
import { settingsApi } from "../../api/tauri";
import { IS_PHONE } from "../../lib/platform";
import { parseProgram, PROG_HTML_MAX, PROGRAM_LIMIT, PROGRAM_MAX, progHtmlKey, programGifts, useNekoGifts } from "../../neko/gifts";
import { useMessageStore } from "../../stores/messageStore";
import { useSessionStore } from "../../stores/sessionStore";

/**
 * 도구 program.add(docs/neko-chat-files.md §2, 사용자 결정 2026-12-09): 채팅에서 만든 것이 돌려 볼 수 있는 프로그램이면 네코가 골라 선물함
 * '실험' 탭에 넣는다. 넣을지는 모델이 정한다 — 빈도·비중·강제 없음. 산책 실험(docs/neko-program-gift.md)과 같은 모양(GiftProgram)·같은
 * 실행 상자·같은 확인 단계(lib/progBox checkProgram)를 쓴다. 확인에서 오류가 나면 보고를 돌려줘 모델이 고쳐 다시 부른다(고치기 호출을 따로
 * 두지 않는다 — 대화의 모델이 곧 고치는 이). 상자 실험은 맥에서만(상자 코드는 맥에서만 불러온다 — §11 의 11).
 * 이번 대화에서 만든 HTML 파일(file — 파일 카드의 것)은 맥·폰 둘 다 HTML 실험으로 넣는다(사용자 결정 2026-12-10): 본문은 맞추는 설정
 * `proghtml:<선물 id>`(600KB 까지), 실험 탭에서 격리 보기로 연다(lib/expView).
 */

/** 쓰는 법: program.md 의 코드 모양·app 설명. 산책 만들기 원칙(공부 노트)·고치기 원칙은 뺀다 */
export const PROGRAM_HOW = guide.slice(guide.indexOf("## 코드 모양"), guide.indexOf("## 고치기 원칙")).trim();

export interface ProgramAddResult { added: boolean; title?: string; how?: string }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** data URL(base64)의 글 본문. 못 풀면 null */
function dataText(data: string): string | null {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(data);
  if (!m) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0))); } catch { return null; }
}

/** HTML 파일인가(이름이나 data URL 종류) */
const isHtml = (name: string, data: string) => /\.html?$/i.test(name) || /^data:text\/html[;,]/.test(data);

/**
 * 이 도구를 부른 대화에서 네코가 만든 그 이름의 HTML 파일 본문. 최근 것부터 — 이번 답의 단계(madeFiles)와 지난 답의 파일 카드(첨부의
 * data). 답을 쓰는 중인 대화가 하나면 그것, 아니면 열린 대화(image.frame 과 같은 길)
 */
function madeHtml(name: string): { html: string | null; found: boolean } {
  const all = useMessageStore.getState().messages;
  const running = Object.keys(all).filter((id) => all[id]?.some((m) => m.isStreaming));
  const sid = running.length === 1 ? running[0] : useSessionStore.getState().activeId;
  for (const m of [...(all[sid] ?? [])].reverse()) {
    const files = [...(m.steps ?? []).flatMap((s) => s.madeFiles ?? []).reverse(), ...(m.attachments ?? []).filter((a) => a.data !== undefined)];
    const f = files.find((x) => x.name === name && isHtml(x.name, x.data ?? ""));
    if (f) return { html: f.data ? dataText(f.data) : null, found: true };
  }
  return { html: null, found: false };
}

async function addHtml(title: string, p: Record<string, unknown>, file: string): Promise<ProgramAddResult> {
  const { html, found } = madeHtml(file);
  if (!found) throw new Error(`이번 대화에서 만든 HTML 파일 중 '${file}' 이 없어. 파일 카드의 이름 그대로 줘.`);
  if (html === null) throw new Error("그 파일의 본문이 이 기기에 없어(동기화에서 빠졌다) — 만든 기기에서 넣어야 해.");
  if (new TextEncoder().encode(html).length > PROG_HTML_MAX) throw new Error(`HTML 이 너무 커(${PROG_HTML_MAX / 1000}KB 넘음) — 실험 탭엔 못 넣어.`);
  const program = parseProgram({ html: true, topic: title, about: str(p["about"]), how: str(p["how"]), study: "", sources: [], made: new Date().toISOString() });
  if (!program) throw new Error("프로그램 칸 검사에 걸렸어.");
  const id = crypto.randomUUID();
  await settingsApi.set(progHtmlKey(id), html); // 본문 먼저 — 칸만 먼저 가 열리지 않는 일이 없게
  useNekoGifts.getState().add({ id, title, body: program.about, shape: undefined, program });
  return { added: true, title };
}

export async function programAdd(p: Record<string, unknown>): Promise<ProgramAddResult> {
  const code = typeof p["code"] === "string" ? p["code"] : "";
  const file = str(p["file"]);
  if (!code.trim() && !file) {
    if (IS_PHONE) throw new Error("이번 대화에서 만든 HTML 파일의 이름을 file 로 줘.");
    return { added: false, how: PROGRAM_HOW };
  }
  const title = str(p["title"]).slice(0, PROGRAM_LIMIT.topic);
  if (!title) throw new Error("title 이 비었어.");
  if (programGifts(useNekoGifts.getState().gifts).length >= PROGRAM_MAX) {
    throw new Error(`실험 탭이 꽉 찼어(${PROGRAM_MAX}개). 사용자가 몇 개 치워야 넣을 수 있어.`);
  }
  if (file) return addHtml(title, p, file);
  if (IS_PHONE) throw new Error("폰엔 실험 상자가 없어 — 만든 HTML 파일은 file 로 넣어.");
  const { checkProgram, checkReport } = await import("../../lib/sandbox/progBox");
  const check = await checkProgram(code);
  if (!check.ok) throw new Error(`실행 상자에서 돌려 보다 오류가 났어 — 고쳐서 다시 불러.\n${checkReport(check, code)}`);
  const program = parseProgram({ code, gl: check.gl, topic: title, about: str(p["about"]), how: str(p["how"]), study: "", sources: [], made: new Date().toISOString() });
  if (!program) throw new Error("프로그램 칸 검사에 걸렸어.");
  useNekoGifts.getState().add({ title, body: program.about, shape: undefined, program });
  return { added: true, title };
}

export function summarizeProgramAdd(r: unknown): string {
  const x = r as ProgramAddResult;
  if (x.added) return `실험 탭에 넣었다: ${x.title}`;
  return `실험 상자의 쓰는 법 — 이 꼴로 code 를 써서 다시 불러:\n${x.how ?? ""}`;
}
