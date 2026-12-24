import { settingsApi } from "../../api/tauri";
import { useNekoGifts } from "../../neko/gifts";
import { similarity, SIMILAR } from "../mind/neko-persona";

/**
 * 네코가 만든·가져온 것의 이름이 예전 것과 겹치는지(혼자 그린 그림 agent/neko-drawing, 산책의 주운 것·기념품 agent/walk).
 * 같은 것을 자꾸 그리고 가져왔다(사용자 2026-12: 도넛·붕어빵·낙엽) — 고른 뒤 코드가 견주고, 겹치면 한 번 다시 고르게 한다.
 * 견주는 것: 선물함 전체(다른 기기 것·채팅 그림도) + 이 기기가 만든 이름 기록(사용자가 치웠거나 100개가 넘쳐 빠진 것).
 * 낱말 목록으로 가르지 않는다 — 이름 꼴만 본다(우리말 이름은 끝 낱말이 무엇인지를 정한다).
 */

const KEY = "neko_made_titles";
/** 이름 기록에 남기는 수(선물함 상한 100 과 같게) */
const KEEP = 100;

/** 견줄 꼴: 소문자, 글자·숫자만 */
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** 끝 낱말 */
const head = (s: string) => norm(s.trim().split(/\s+/).pop() ?? "");

/** 두 끝 낱말이 같은 말로 끝나는가: 한글 두 자 이상(딸기도넛·초코 도넛, 붕어빵·잉어빵) 또는 다른 글자 네 자 이상 */
function sameEnding(a: string, b: string): boolean {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  const tail = a.slice(a.length - n);
  return n >= (/[가-힣]/.test(tail) ? 2 : 4);
}

/** 같거나 거의 같은 것: 이름이 같다, 끝 낱말이 같은 말로 끝난다, 글자 두 개씩 많이 겹친다 */
export function sameKind(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x === y || sameEnding(head(a), head(b)) || similarity(x, y) >= SIMILAR;
}

async function remembered(): Promise<string[]> {
  try {
    const v = JSON.parse((await settingsApi.get(KEY)) ?? "[]");
    return Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

/** 견줄 이름들: 선물함 전체 + 이름 기록 */
export async function madeTitles(): Promise<string[]> {
  return [...new Set([...useNekoGifts.getState().gifts.map((g) => g.title), ...(await remembered())].filter(Boolean))];
}

/** 고른 이름과 겹치는 예전 이름(없으면 null) */
export const clashWith = (pick: string, made: string[]): string | null => made.find((t) => sameKind(pick, t)) ?? null;

/** 만든·가져온 이름을 기록에 남긴다(최근 KEEP 개) */
export async function rememberMade(title: string): Promise<void> {
  if (!title.trim()) return;
  const list = (await remembered()).filter((t) => t !== title);
  await settingsApi.set(KEY, JSON.stringify([...list, title].slice(-KEEP))).catch(() => {});
}
