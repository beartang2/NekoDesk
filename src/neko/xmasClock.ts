import { nowInZone } from "../lib/time";
import { arrivalOn, devSeason, seasonOf, setArrival, setSeason, type SeasonDev } from "./xmasDay";

/** 크리스마스 꾸밈을 지금 날짜(앱 시간대)에 맞춘다 — 켤 때 한 번, 그 뒤엔 일기 시계(dayClose)가 매분 부른다. 가벼운 파일(개발자 칸도 쓴다) */
let dev: SeasonDev | null = null;
const today = () => nowInZone().date;
/** 지금 날짜(개발자 칸이 정했으면 그것)에 맞춘다 */
export function refreshXmas(): void {
  setSeason(dev ? devSeason(dev, Number(today().slice(0, 4))) : seasonOf(today()));
  if (arrivalOn()) void import("./xmasPlay").then((m) => m.driveArrival()).catch(() => {}); // 새로 생긴 물건이 있으면 네코가 물어 온다(없으면 아무것도 안 한다)
}
/** 개발자 칸: 날짜와 상관없이 보기(null 이면 날짜대로) */
export function setXmasDev(next: SeasonDev | null): void {
  dev = next;
  refreshXmas();
}
export const getXmasDev = () => dev;
/** 메인 창에서 한 번(main.tsx): 생기는 연출을 켜고 지금 날짜에 맞춘다 */
export function startXmas(): void {
  setArrival(true);
  refreshXmas();
}
