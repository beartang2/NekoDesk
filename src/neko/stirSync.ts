import { emit, listen } from "@tauri-apps/api/event";
import { onStir, stir } from "./engine/stir";

/** 건드린 것을 창끼리 알린다: 마당에서는 고양이 창과 선물 창이 따로라, 네코가 친 바람개비를 선물 창이 돌린다. 창마다 한 번 */
let on = false;
export function startStirSync(): void {
  if (on) return;
  on = true;
  const me = Math.random().toString(36).slice(2);
  onStir((id, { kick, far }) => { if (!far) void emit("neko-stir", { id, kick, me }).catch(() => {}); });
  void listen<{ id: string; kick: boolean; me: string }>("neko-stir", ({ payload: p }) => { if (p.me !== me) stir(p.id, { kick: p.kick, far: true }); }).catch(() => {});
}
