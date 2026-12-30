import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IS_PHONE } from "../../lib/platform";

/**
 * 가구 탭의 '놓기'를 진짜 복셀 방에서(사용자 2026-12-30 — 작은 2D 그림에서 칸을 고르던 것). 선물함은 따로 뜬 창이라 어느 방이 복셀로 보이는지 모른다:
 * 누를 때 메인 창에 묻고(roomsShown), 놓은 뒤 그 방을 '물건 옮기기'로 켜 달라고 한다(arrangeIn). 안 보이는 방과 2D 방은 전처럼 칸을 고른다
 */
export type RoomAt = "sidebar" | "dock";
const MAIN = "main", GIFTS = "neko-gifts", ASK = "neko-rooms-ask", SHOWN = "neko-rooms-shown", ARRANGE = "neko-room-arrange";
/** 메인 창이 이만큼(ms) 답이 없으면 보이는 방이 없는 것으로 친다 */
const WAIT = 300;

/* ----- 메인 창 ----- */
interface OpenRoom { shown(): boolean; arrange(): void }
const open = new Map<RoomAt, OpenRoom>();
/** 복셀 방이 떠 있는 동안 적어 둔다. 돌려준 함수로 지운다 */
export function openRoom(at: RoomAt, room: OpenRoom): () => void {
  open.set(at, room);
  return () => { if (open.get(at) === room) open.delete(at); };
}
/** 선물함이 묻고 부탁하는 것에 답한다(App 이 한 번). uncover = 방을 가린 것(설정)을 치운다 */
export function serveRooms(uncover: () => void): () => void {
  if (IS_PHONE) return () => {};
  const offs = [
    listen(ASK, async () => {
      const w = getCurrentWindow(), up = (await w.isVisible()) && !(await w.isMinimized());
      await emitTo(GIFTS, SHOWN, up ? [...open].filter(([, r]) => r.shown()).map(([at]) => at) : []);
    }),
    listen<RoomAt>(ARRANGE, ({ payload }) => { const room = open.get(payload); if (room) { uncover(); room.arrange(); } }),
  ];
  offs.forEach((o) => o.catch(() => {}));
  return () => offs.forEach((o) => void o.then((off) => off(), () => {}));
}

/* ----- 선물함 창 ----- */
/** 지금 화면에 보이는 복셀 방들 */
export async function roomsShown(): Promise<RoomAt[]> {
  if (IS_PHONE) return [];
  let off = () => {}, timer = 0;
  try {
    return await new Promise<RoomAt[]>((ok, no) => {
      timer = window.setTimeout(() => ok([]), WAIT);
      listen<RoomAt[]>(SHOWN, ({ payload }) => ok(payload)).then((f) => { off = f; return emitTo(MAIN, ASK); }).catch(no);
    });
  } catch { return []; } finally { clearTimeout(timer); off(); }
}
/** 그 방을 '물건 옮기기'로 켜고 선물함은 비켜 준다 */
export async function arrangeIn(at: RoomAt): Promise<void> {
  await emitTo(MAIN, ARRANGE, at);
  await getCurrentWindow().close();
}
