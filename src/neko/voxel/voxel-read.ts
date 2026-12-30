/**
 * 옆에서 본 그림 한 장을 입체로 읽는 법. 그림에서만 뜻이 있는 것(둥근 것의 테두리, 얇게 보이는 받침의 윗변)을 가려내 선물(voxel-flat)과
 * 가구(voxel-form)가 똑같이 쌓게 한다. 안 그러면 달 무드등이 테 두른 동전처럼 납작해 보인다(사용자 2026-12-30)
 */
import type { GiftPart } from "../engine/gift-shape";
import type { Flat } from "./voxel-form";
import { family } from "./voxel-grid";

interface Drawn { p: GiftPart; f: Flat }
/** 노랑과 금색은 한 빛깔로 본다 */
const tone = (c: string) => family(c).replace("yellow", "gold");
const size = ({ f }: Drawn) => ({ w: f.x1 - f.x0, h: f.y1 - f.y0, x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2 });

const isDisc = (p: GiftPart) => p.t === "circle" || p.t === "ellipse";
/** 몸통 동그라미 안에 가운데가 같은 큰 동그라미를 같은 빛깔로 덧그렸으면 바깥 것은 테두리일 뿐이다. 겉면이 되는 안쪽 것들을 돌려준다(맨 나중 것이 겉색) */
export function skinsOf<T extends Drawn>(all: T[], body: T): T[] {
  if (!isDisc(body.p)) return []; const b = size(body);
  return all.slice(all.indexOf(body) + 1).filter((o) => { const q = size(o); return isDisc(o.p) && !o.p.mv && o.p.a === undefined && tone(o.p.c) === tone(body.p.c) && Math.hypot(q.x - b.x, q.y - b.y) < b.w * 0.08 && q.w >= b.w * 0.7 && q.w <= b.w && q.h <= b.h; });
}
/** 몸통 밑에 가운데를 맞춰 받친 넓적한 것인가. 옆에서는 얇아 보여도 앞뒤로는 폭만큼 있다 */
export function isBase(o: Drawn, body: Drawn): boolean {
  if (o === body || o.p.mv || o.p.t === "line" || o.p.t === "dot") return false; const q = size(o), b = size(body), h = o.p.t === "rrect" && !o.p.rot ? o.p.h : q.h;
  return q.w > h * 1.2 && Math.abs(q.x - b.x) < b.w * 0.15 && q.y > b.y + b.h * 0.3;
}
/** 받침 위에 선 둥근 것(무드등·지구본·수정구슬). 동전처럼 동그라미뿐인 것은 납작할 수도 있다 */
export const isOrb = (all: Drawn[], body: Drawn) => isDisc(body.p) && all.some((o) => isBase(o, body));
/** 스스로 빛나는 겉면의 같은 빛깔 얼룩(달의 구덩이)은 혹이 아니라 무늬다 */
export const isGlowMark = (p: GiftPart, glow?: string) => !!glow && tone(p.c) === tone(glow);
