import { settingsApi, syncApi } from "../api/tauri";
import { appEvents } from "../lib/events";
import { roParticle } from "../lib/hangul";
import { IS_PHONE } from "../lib/platform";
import { isStandby } from "../lib/standby";
import { PLACE_NAME } from "./gifts";
import { actController } from "./nekoAct";
import { errandNow, startErrand, type Errand } from "./nekoErrand";
import { onPlacementChosen, savedPlacement, useNekoStore, type NekoPlacement } from "./nekoStore";

/**
 * 네코 자리(방·거실·마당)를 맥·폰이 맞춘다(사용자 결정 2026-12-11). 한쪽에서 옮기면 다른 쪽도 옮기고, 나중에 옮긴 쪽이 이긴다.
 *
 * 동기화 설정 neko_place 하나에 { place, back, at, device } 를 덮어쓴다. back = 마당에 가기 전 자리(방·거실). 높이·크기·마당 설정은
 * 지금처럼 이 기기에만(neko_stage). 적는 때는 이 기기에서 자리를 고를 때뿐이다(설정·심부름 — nekoStore.setPlacement). 다른 기기 자리를
 * 따라 옮길 때와 폰 가로 화면이 잠깐 거실로 옮길 때는 안 적는다. 옛 버전은 모르는 키라 버린다.
 *
 * 다른 기기 값이 오면 심부름처럼 걸어 나가 그 자리로 옮긴다(neko/nekoErrand, 켤 때는 걷지 않고 바로).
 * 폰엔 마당이 없다: 맥이 마당이면 폰의 네코는 걸어 나가고, 폰의 지금 자리엔 네코 대신 메모가 남는다(nekoStore.inYard, NekoSlot).
 * 메모를 누르면(callBack) 마당 가기 전 자리로 부른다 — 맥도 그 자리로 온다. 맥이 꺼져 있거나 오래 안 써도 부를 때까지 메모 그대로.
 */
export const PLACE_KEY = "neko_place";
type Room = "sidebar" | "dock";
export interface SharedPlace { place: NekoPlacement; back?: Room; at: number; device: string }

const PLACES = new Set<string>(["sidebar", "dock", "screen"]);
const isRoom = (p: unknown): p is Room => p === "sidebar" || p === "dock";

export function parsePlace(raw: string | null): SharedPlace | null {
  try {
    const p = raw ? (JSON.parse(raw) as Partial<SharedPlace>) : null;
    if (!p || !PLACES.has(p.place as string) || !Number.isFinite(p.at) || typeof p.device !== "string") return null;
    return { place: p.place!, ...(isRoom(p.back) ? { back: p.back } : {}), at: p.at!, device: p.device };
  } catch {
    return null;
  }
}

let shared: SharedPlace | null = null;
let me = "";
/** 시험이 줄여 쓴다: 하던 심부름이 끝나길 기다렸다 다시 볼 때까지 */
export const PLACE_T = { retry: 3000 };

function write(place: NekoPlacement, back: Room | undefined): void {
  const v: SharedPlace = { place, ...(back ? { back } : {}), at: Date.now(), device: me };
  shared = v;
  void settingsApi.set(PLACE_KEY, JSON.stringify(v)).catch(() => {});
}

/** 이 기기에서 자리를 골랐다 */
function chosen(to: NekoPlacement, from: NekoPlacement): void {
  write(to, isRoom(to) ? to : isRoom(from) ? from : shared?.back);
}

const setYard = (inYard: boolean) => { if (useNekoStore.getState().inYard !== inYard) useNekoStore.setState({ inYard }); };
const randomSide = () => (Math.random() < 0.5 ? "left" : "right");
/** 폰: 마당에서 돌아온다 — 자리가 다시 붙은 뒤 한쪽 끝에서 걸어 들어온다 */
function comeIn(to: Room, share: boolean): void {
  setYard(false);
  useNekoStore.getState().setPlacement(to, share);
  setTimeout(() => actController()?.enterFrom(randomSide()), 400);
}
/** 무대가 있으면 심부름으로(걸어서), 없으면 null */
const errand = (walk: boolean, job: Errand, label: string): Promise<void> | null =>
  walk && actController() && !isStandby() ? startErrand(job, actController, label) : null;

/** 다른 기기가 적은 자리를 따른다(이미 그 자리면 아무것도 안 한다). walk=false(켤 때)면 걷지 않고 바로 */
function follow(walk: boolean): void {
  if (!shared) return;
  if (errandNow()) { setTimeout(() => follow(walk), PLACE_T.retry); return; } // 하던 심부름을 마치고
  const to = shared.place, store = useNekoStore.getState();
  if (IS_PHONE) {
    if (to === "screen") {
      if (!store.inYard) void (errand(walk, { kind: "leave" }, "마당으로 나가기") ?? Promise.resolve()).then(() => { if (shared?.place === "screen") setYard(true); });
      return;
    }
    if (store.inYard) { comeIn(to, false); return; }
  }
  // 폰 가로 화면 동안은 거실로 나와 있을 뿐이라 저장된 자리와 견준다(세로로 돌리면 그 자리로 — lib/phone watchStandby)
  if ((isStandby() ? savedPlacement() : store.stage.placement) === to) return;
  if (!errand(walk, { kind: "go", to, share: false }, `${PLACE_NAME[to]}${roParticle(PLACE_NAME[to])} 가기`)) store.setPlacement(to, false);
}

async function read(walk: boolean, first = false): Promise<void> {
  let raw: string | null;
  try { raw = await settingsApi.get(PLACE_KEY); } catch { return; }
  const v = parsePlace(raw);
  // 이 기기가 막 적은 것보다 옛 값(적기 전에 읽힌 DB)은 안 따른다
  if (v) { if (!shared || v.at >= shared.at) { shared = v; follow(walk); } return; }
  // 처음(업데이트 뒤): 아무도 안 적었으면 이 기기에서 정해 둔 자리를 적는다. 정한 적 없는 기본값은 안 적는다 — 다른 기기 자리를 덮지 않게
  const mine = first && !shared ? savedPlacement() : null;
  if (mine) write(mine, isRoom(mine) ? mine : undefined);
}

/** 폰 메모를 눌렀다: 마당 가기 전 자리로 부른다(그 값이 없으면 메모가 있던 자리). 맥도 그 자리로 온다 */
export function callBack(): void {
  const back = shared?.back ?? savedPlacement();
  comeIn(isRoom(back) ? back : "dock", true);
}

/** 메인 창에서 한 번(App) */
export function watchPlace(): () => void {
  const offChosen = onPlacementChosen(chosen);
  void syncApi.status().then((s) => { me = s.device ?? ""; }, () => {}).then(() => read(false, true));
  const off = appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) void read(true); });
  return () => { offChosen(); off(); };
}

/** 시험용 */
export function resetPlace(device = "", value: SharedPlace | null = null): void { me = device; shared = value; }
