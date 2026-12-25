import { getTool, isStaticTool } from "../../agent/tool-registry";
import type { ToolName } from "../../agent/types";
import type { NekoActivity } from "../engine/neko-engine";
import type { ToolCue } from "./types";

/**
 * 도구 → 활동(설계 docs/neko-p2-director.md §4). 도구가 하는 일을 고양이가 '흉내' 낸다.
 * P3 에서 달력 보기·지우기·상자 뒤지기·골똘히를 더했다.
 */

/** 엔진이 스스로 끝내는 활동 */
// 창 탐험(tower)도 엔진이 스스로 끝낸다(몇 번 옮기고 창 위에서, 갈 곳이 없으면 바로) — 끝나면 같은 일에서 다시 시키지 않는다
// 선물 갖고 놀기도 물건 둘과 놀면 엔진이 끝낸다 — 감독이 다른 혼자 놀기와 번갈아 고른다(예전엔 2–4분 내내 선물만)
// 눈사람도 다 쌓고 바라본 뒤 엔진이 끝낸다
export const ONE_SHOT: ReadonlySet<NekoActivity> = new Set(["stamp", "snack", "stretch", "climb", "erase", "tower", "giftplay", "lamp", "snowman"]);

/** 결과 판정에서 '무언가를 바꾼' 도구. registry 의 changes 표시로 본다(MCP 는 모르니 아니라고 본다) */
export function writesSomething(name: string): boolean {
  return isStaticTool(name) && getTool(name).changes === true;
}

/** 빠진 도구는 타입 검사가 잡는다(user.ask 는 기다림이라, neko.self 는 안에서만 쓰여 네코 동작이 없어 뺀다) */
const TABLE: Record<Exclude<ToolName, "user.ask" | "neko.self" | "neko.act" | "neko.look">, NekoActivity> = {
  "todo.list": "reading",
  "todo.list_done": "reading",
  "todo.add": "typing",
  "todo.complete": "stamp",
  "todo.edit": "typing", // 고쳐 쓴다
  "todo.delete": "erase",
  "todo.reopen": "erase", // 완료 표시를 지운다
  "schedule.list": "calendar",
  "schedule.add": "stamp",
  "schedule.edit": "calendar",
  "schedule.delete": "erase",
  "ledger.add": "stamp", // 장부에 꾹
  "ledger.read": "reading",
  "ledger.edit": "typing",
  "ledger.delete": "erase",
  "ledger.category": "box", // 칸을 나눈다
  "ledger.recurring": "calendar", // 매달 그날
  "ledger.asset": "stamp",
  "code.exec": "typing",
  "doc.make": "typing",
  "program.add": "box", // 선물함에 넣는다
  "web.search": "window",
  "web.scrape": "reading",
  "weather.get": "window",
  "time.now": "calendar", // 날짜·시각 확인: 달력 보기
  "music.control": "music",
  "device.level": "think",
  "game.start": "draw", // 끝말잇기는 아래에서 골똘히로
  "game.judge": "think", // 끝말잇기 판정
  "file.upload": "dig",
  "image.generate": "draw",
  "image.trace": "draw",
  "fs.read": "reading",
  "fs.write": "typing",
  "fs.edit": "typing",
  "fs.list": "dig",
  "fs.glob": "dig",
  "fs.grep": "dig",
  "skill.read": "reading",
  "plan.set": "typing",
  "plan.complete": "stamp", // 할 일 완료처럼 칸에 꾹
  "memory.save": "knead",
  "memory.search": "think", // 떠올리기
  "memory.forget": "erase",
  "chat.search": "think", // 지난 대화 떠올리기
  "security.check": "window",
  "process.list": "reading",
  "agent.delegate": "window", // 조사를 맡겼다: 바깥을 살핀다
  "airdrop.send": "box",
  "news.list": "reading",
  "news.publish": "typing", // 기사 쓰기
  "news.delete": "erase",
  "news.figure": "draw",
  "neko.persona": "typing", // 제 프로필을 고쳐 쓴다
  "gift.frame": "box", // 액자에 넣어 선물함에
  "walk.log": "reading", // 지난 산책 기록을 읽는다
  "neko.know": "think", // 제 지식 노트를 떠올린다
  "neko.diary": "reading", // 제 일기를 읽는다
  "doc.read": "reading", // 붙은 문서를 읽는다
};

const MUSIC_APP = /\b(Music|Spotify|iTunes)\b/;

/** AppleScript 로 음악 앱을 다루는 코드인가 */
export function isMusicScript(params: Record<string, unknown> | undefined): boolean {
  const code = typeof params?.code === "string" ? params.code : "";
  const lang = typeof params?.language === "string" ? params.language.toLowerCase() : "";
  const apple = lang === "applescript" || lang === "osascript" || /\bosascript\b|tell application/i.test(code);
  return apple && MUSIC_APP.test(code);
}

/** 도구 이름(+필요하면 인자)으로 활동을 고른다. MCP·모르는 도구는 타이핑 */
export function toolCue(name: string, params?: Record<string, unknown>): ToolCue {
  let activity: NekoActivity = TABLE[name as keyof typeof TABLE] ?? "typing";
  if (name === "code.exec" && isMusicScript(params)) activity = "music";
  if (name === "game.start" && params?.type === "wordchain") activity = "think";
  return { name, activity, oneShot: ONE_SHOT.has(activity), writes: writesSomething(name) };
}

/** 표에 직접 적힌 도구(테스트: 등록된 도구가 모두 들어 있는지) */
export const MAPPED_TOOLS: readonly string[] = Object.keys(TABLE);
