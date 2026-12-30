import { emitTo } from "@tauri-apps/api/event";
import type { MonitorRect } from "../engine/carry";

/** 다른 모니터: 그 모니터 선물 창과, 이 창에서 잰 자리 */
export interface Other { id: string; decor: string; rect: MonitorRect }
interface Placed { rect: [number, number, number, number]; layout: { ground: number } }
/** 모니터 o 의 자리를 own 모니터 왼쪽 위 기준으로 */
export const rectFrom = (own: Placed, o: Placed): MonitorRect =>
  [o.rect[0] - own.rect[0], o.rect[1] - own.rect[1], o.rect[2], o.rect[3], o.rect[1] - own.rect[1] + o.layout.ground];

/** 받는 창에 가는 것: 들려 있는 모습(T), 또는 끝(stay = 여기에 놓았다 — 메인 창이 놓인 물건을 보낼 때까지 그대로 둔다). n 이 작은 것은 늦게 닿은 옛 소식 */
export type CarryMsg<T> = ({ n: number } & T) | { n: number; stay: boolean };
/**
 * 끄는 동안 다른 모니터 선물 창에 '지금 여기 들려 있다'를 알린다. 모니터마다 창이 따로라, 끄는 창은 제 모니터 몫만 그리고 걸친 쪽은 그 창이 그린다.
 * 안 보이게 된 창에는 바로 끝을 알린다
 */
export function carryOut<T extends object>(event: string) {
  let n = 0;
  const seen = new Map<string, string>();
  const tell = (decor: string, what: T | { stay: boolean }) => { n = Math.max(n + 1, Date.now()); void emitTo(decor, event, { ...what, n }).catch(() => {}); };
  return {
    show(on: Other[], look: (o: Other) => T) {
      for (const [id, decor] of seen) if (!on.some((o) => o.id === id)) { seen.delete(id); tell(decor, { stay: false }); }
      for (const o of on) { seen.set(o.id, o.decor); tell(o.decor, look(o)); }
    },
    end(stay?: string) { for (const [id, decor] of seen) tell(decor, { stay: id === stay }); seen.clear(); },
  };
}
