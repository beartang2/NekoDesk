/**
 * 사진첩 후보(사용자 설계 2026-12-17): 엔진이 찍어 둔 순간들. 메모리에만 둔다(저장·동기화 안 함) — 네코가 쉴 때 생각하며(restThink)
 * 남길지·몇 장·뒷면에 무엇을 쓸지 고르고, 보인 것은 지운다. 남긴 것만 선물함에 폴라로이드로(neko/nekoPhotos).
 * 아무것도 불러오지 않는다(neko-mind 가 바로 읽는다 — 고리가 생기지 않게)
 */
export interface Moment {
  id: string;
  /** 찍은 때(epoch ms) */
  at: number;
  /** 무엇을 하던 순간인지(혼자 놀기·탈것 이름). 남기면 선물 제목 */
  what: string;
  /** 장소(방·거실·마당) */
  where: string;
  /** 엔진 그림만 자른 작은 PNG(data URL) */
  png: string;
}

/** 메모리에 두는 만큼(그림 하나 수십 KB). 같은 것(what)은 새로 찍은 것으로 바꾼다 — 고를 거리가 여러 가지로 남게 */
const HOLD = 8;
let list: Moment[] = [];
let seq = 0;

export const moments = (): readonly Moment[] => list;
export function addMoment(m: Omit<Moment, "id">): void {
  list = [...list.filter((x) => x.what !== m.what), { ...m, id: `m${++seq}` }].slice(-HOLD);
}
/** 네코에게 보인 것을 뺀다(남겼든 아니든) */
export function dropMoments(ids: readonly string[]): void {
  list = list.filter((x) => !ids.includes(x.id));
}
