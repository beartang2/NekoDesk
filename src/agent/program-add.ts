import guide from "./knowledge/program.md?raw";
import { parseProgram, PROGRAM_LIMIT, PROGRAM_MAX, programGifts, useNekoGifts } from "../neko/gifts";

/**
 * 도구 program.add(docs/neko-chat-files.md §2, 사용자 결정 2026-12-09): 채팅에서 만든 것이 돌려 볼 수 있는 프로그램이면 네코가 골라 선물함
 * '실험' 탭에 넣는다. 넣을지는 모델이 정한다 — 빈도·비중·강제 없음. 산책 실험(docs/neko-program-gift.md)과 같은 모양(GiftProgram)·같은
 * 실행 상자·같은 확인 단계(lib/progBox checkProgram)를 쓴다. 확인에서 오류가 나면 보고를 돌려줘 모델이 고쳐 다시 부른다(고치기 호출을 따로
 * 두지 않는다 — 대화의 모델이 곧 고치는 이). 맥에서만(상자 코드는 맥에서만 불러온다 — §11 의 11), 폰은 실험 탭에서 보기만.
 */

/** 쓰는 법: program.md 의 코드 모양·app 설명. 산책 만들기 원칙(공부 노트)·고치기 원칙은 뺀다 */
export const PROGRAM_HOW = guide.slice(guide.indexOf("## 코드 모양"), guide.indexOf("## 고치기 원칙")).trim();

export interface ProgramAddResult { added: boolean; title?: string; how?: string }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function programAdd(p: Record<string, unknown>): Promise<ProgramAddResult> {
  const code = typeof p["code"] === "string" ? p["code"] : "";
  if (!code.trim()) return { added: false, how: PROGRAM_HOW };
  const title = str(p["title"]).slice(0, PROGRAM_LIMIT.topic);
  if (!title) throw new Error("title 이 비었어.");
  if (programGifts(useNekoGifts.getState().gifts).length >= PROGRAM_MAX) {
    throw new Error(`실험 탭이 꽉 찼어(${PROGRAM_MAX}개). 사용자가 몇 개 치워야 넣을 수 있어.`);
  }
  const { checkProgram, checkReport } = await import("../lib/progBox");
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
