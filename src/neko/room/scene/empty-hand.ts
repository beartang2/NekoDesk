/** 네코가 없는 복셀 방의 손: 엔진이 없으니 물건을 들고 던지는 시간과 저장을 여기서 맡는다(셈은 toss 가 같이 쓴다) */
import { spotOf } from "../../engine/decor-draw";
import { useNekoGifts } from "../../gifts";
import { isXmasId } from "../../xmasDay";
import type { Frame } from "./frame";
import type { Furnishing } from "./furnish";
import type { Toss } from "./toss";

const STEP = 1 / 120;

export class EmptyHand {
  private going = new Map<string, { x: number; bottom: number; vx: number; vy: number }>(); private held: string | null = null; private owed = 0;
  constructor(private toss: Toss, private furnish: Furnishing, private frame: () => Frame | null, private ask: () => void) {}
  /** 들 수 있는 것인가: 액자, 벽에 건 것, 크리스마스 꾸밈은 아니다 */
  can(id: string | null): boolean { const t = this.furnish.find(id); return !!t && t.type === "gift" && !t.wall && !isXmasId(t.id) && !useNekoGifts.getState().gifts.find((g) => g.id === id)?.frame; }
  down(id: string, px: number, py: number): boolean { if (!this.can(id) || !this.toss.grab(id, px, py)) return false; this.going.delete(id); this.held = id; this.ask(); return true; }
  move(px: number, py: number) { this.toss.hand(px, py); this.ask(); }
  up() { const id = this.held, v = this.toss.drop(); this.held = null; if (id && v) this.going.set(id, v); this.ask(); }
  /** 날고 구르는 것의 시간. 다 서면 그 자리를 저장한다 */
  tick(dt: number) {
    if (!this.going.size) { this.owed = 0; return; } this.owed += dt;
    for (; this.owed >= STEP; this.owed -= STEP) for (const [id, m] of this.going) {
      const s = this.toss.step(id, STEP, m), st = this.frame()?.stage; if (s?.at !== "rest" || !st) continue; this.going.delete(id);
      const { u } = spotOf(m.x, st.floorY, st.gifts.find((q) => q.id === id)?.h ?? 0, { W: st.W, floorY: st.floorY, S: st.S }); useNekoGifts.getState().place(id, s.top ? { surface: "furniture", u, ...s.top } : { surface: "floor", u, z: s.z });
    }
  }
  /** 방이 닫힌다: 날던 것은 갈 데까지 간 자리에 저장한다 */
  destroy() { if (this.held) this.up(); for (let i = 0; i < 20 && this.going.size; i++) this.tick(1); }
}
