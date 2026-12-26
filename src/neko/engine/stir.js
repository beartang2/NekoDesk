// @ts-nocheck
import { motionNow } from "./gift-shape.js";
/**
 * 움직이는 물건(도형의 mv, 혼자 달리는 shape.run)은 평소에 가만히 있다. 네코가 건드리거나 사용자가 건드렸을 때만 움직이기 시작한다(사용자 2026-12-26).
 *
 * 건드리면(stir) 제 박자로 LOOP 초를 돌고, 끝에서 천천히 느려져 선다. LOOP 12초는 돌기 4초·흔들기 3초·통통 2초가 다 처음 자세로 돌아오는 때라
 * 기운 채·뜬 채로 멈추지 않는다. 움직이는 중에 또 건드리면 이어서 더 돈다. 벽시계로 재서 창이 달라도(고양이 창·선물 창) 같은 자세다
 */
export const LOOP = 12;
/** 느려지기 시작하는 곳(끝에서 이만큼 앞). 여기부터는 두 배 걸린다 */
const TAIL = 3;
const live = new Map(); // id → { s 시작(ms), n 몇 번 돌까 }
const subs = new Set();
/** 입에 문 것의 id 머리(gift:·decor:)를 뗀다 — 놓여 있든 물고 있든 같은 물건이다 */
const idOf = (id) => String(id).replace(/^(gift|decor):/, "");
/** 시작한 뒤 e 초의 움직임 시각(0 ~ LOOP·n). 다 돌았으면 null */
export function tauAt(e, n) {
  const end = LOOP * n, slow = end - TAIL;
  if (e <= slow) return Math.max(0, e);
  const u = e - slow;
  return u >= 2 * TAIL ? null : slow + u - (u * u) / (4 * TAIL);
}
/**
 * 건드렸다. kick: 톡 쳤다(혼자 달리는 물건이 달린다 — 듣는 쪽이 한다). far: 다른 창이 알려 준 것(되돌려 보내지 않는다)
 */
export function stir(id, { kick = false, far = false, now = Date.now() } = {}) {
  const k = idOf(id), a = live.get(k), t = a ? tauAt((now - a.s) / 1000, a.n) : null;
  live.set(k, t == null ? { s: now, n: 1 } : { s: now - t * 1000, n: Math.max(1, Math.ceil((t + LOOP - TAIL) / LOOP)) });
  for (const f of [...subs]) f(k, { kick, far });
}
/** 이 물건의 움직임 시각. 가만히 있거나 움직임 줄이기면 null = 멈춘 그림 */
export function motionOf(id, now = Date.now()) {
  if (id == null) return null;
  const k = idOf(id), a = live.get(k);
  if (!a) return null;
  const t = tauAt((now - a.s) / 1000, a.n);
  if (t == null) { live.delete(k); return null; }
  return motionNow() == null ? null : t;
}
/** 건드릴 때마다 듣는다. 끄는 함수를 돌려준다 */
export function onStir(f) { subs.add(f); return () => { subs.delete(f); }; }
/** 시험용: 다 멈춘다 */
export const stillAll = () => live.clear();
