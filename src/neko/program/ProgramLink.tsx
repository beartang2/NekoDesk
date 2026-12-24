import { createContext, useContext } from "react";
import { IS_PHONE } from "../../lib/platform";
import { openProgram } from "./programWindow";

/** 산책 일지 글에서 실행 창을 여는 링크 주소. agent/walk.ts 가 프로그램 선물 줄 아래 '(실험 탭에 넣어 뒀어)' 에 건다 */
export const PROGRAM_HREF = "#program";
/** 지금 그리는 메시지의 프로그램 선물 id(메시지 meta.program). 글에는 id 를 싣지 않는다 */
export const ProgramLinkId = createContext<string | undefined>(undefined);

/**
 * 일지 글의 (#program) 링크. 맥이고 그 메시지에 프로그램 id 가 있으면 누를 때 실행 창을 연다(지워졌으면 아무 일도 안 한다).
 * 폰(실행이 없다, 사용자 결정)이거나 id 가 없는 메시지(모델이 흉내 낸 글 등)면 링크 없이 글자로만.
 */
export function ProgramLink({ children }: { children?: React.ReactNode }) {
  const id = useContext(ProgramLinkId);
  if (!id || IS_PHONE) return <>{children}</>;
  return <a href={PROGRAM_HREF} onClick={(e) => { e.preventDefault(); openProgram(id); }}>{children}</a>;
}
