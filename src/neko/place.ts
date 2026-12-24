import { create } from "zustand";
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
 *
 * 메모의 글과 종이(note, 사용자 결정 2026-12-14): 맥이 이 기기에서 마당으로 정할 때 네코가 쓴다(agent/yard-note, 한 번 부르기).
 * 답은 자리를 적은 뒤에 오므로, 그 나들이(같은 at·device, 아직 마당)가 그대로일 때만 같은 값에 note 를 붙여 다시 적는다.
 * 폰은 보여 주기만 한다(useYardNote). note 가 없으면(옛 맥·모델 실패) NOTE_DEFAULT.
 */
export const PLACE_KEY = "neko_place";
type Room = "sidebar" | "dock";
export const PAPERS = ["postit", "lined", "letter"] as const;
export type Paper = (typeof PAPERS)[number];
export interface YardNote { text: string; paper: Paper }
/** 메모 글 길이 상한(13 mini 의 낮은 거실에서 포스트잇 네 줄) */
export const NOTE_MAX = 36;
export const NOTE_DEFAULT: YardNote = { text: "마당에 나가 있어", paper: "postit" };
export interface SharedPlace { place: NekoPlacement; back?: Room; at: number; device: string; note?: YardNote }

/** 모델 답·다른 기기 값에서 메모를 읽는다: 첫 줄만, 길면 자른다. 글이 없으면 null, 모르는 종이는 포스트잇 */
export function parseNote(v: unknown): YardNote | null {
  const o = (v ?? {}) as { text?: unknown; paper?: unknown };
  const text = typeof o.text === "string" ? o.text.trim().split("\n")[0].trim() : "";
  if (!text || /졸음|졸 때/.test(text)) return null; // 보이는 글은 '낮잠'
  return { text: text.length > NOTE_MAX ? `${text.slice(0, NOTE_MAX - 1)}…` : text, paper: PAPERS.find((p) => p === o.paper) ?? "postit" };
}
/** 폰 메모가 보여 줄 글·종이(없으면 null — NOTE_DEFAULT 로 그린다) */
export const useYardNote = create<{ note: YardNote | null }>(() => ({ note: null }));

const PLACES = new Set<string>(["sidebar", "dock", "screen"]);
const isRoom = (p: unknown): p is Room => p === "sidebar" || p === "dock";

export function parsePlace(raw: string | null): SharedPlace | null {
  try {
    const p = raw ? (JSON.parse(raw) as Partial<SharedPlace>) : null;
    if (!p || !PLACES.has(p.place as string) || !Number.isFinite(p.at) || typeof p.device !== "string") return null;
    const note = p.place === "screen" ? parseNote(p.note) : null;
    return { place: p.place!, ...(isRoom(p.back) ? { back: p.back } : {}), at: p.at!, device: p.device, ...(note ? { note } : {}) };
  } catch {
    return null;
  }
}

let shared: SharedPlace | null = null;
let me = "";
function setShared(v: SharedPlace | null): void {
  shared = v;
  const note = v?.note ?? null, cur = useYardNote.getState().note;
  if (note?.text !== cur?.text || note?.paper !== cur?.paper) useYardNote.setState({ note });
}
/** 시험이 줄여 쓴다: 하던 심부름이 끝나길 기다렸다 다시 볼 때까지 */
export const PLACE_T = { retry: 3000 };

function write(place: NekoPlacement, back: Room | undefined): void {
  const v: SharedPlace = { place, ...(back ? { back } : {}), at: Date.now(), device: me };
  setShared(v);
  void settingsApi.set(PLACE_KEY, JSON.stringify(v)).catch(() => {});
}

/** 이 기기에서 자리를 골랐다 */
function chosen(to: NekoPlacement, from: NekoPlacement): void {
  write(to, isRoom(to) ? to : isRoom(from) ? from : shared?.back);
  if (to === "screen" && !IS_PHONE && shared) void leaveNote(shared);
}

/**
 * 마당에 나가며 메모를 남긴다. 답이 늦게 와도 그 나들이가 그대로일 때만 붙인다 — 그사이 폰에서 다시 부른 것 같은 더 새 이동은 안 덮는다
 * (받아 둔 DB 값도 다시 본다). 아직 못 받은 다른 기기의 이동과 겹치면 나중에 적은 쪽이 이기는 것은 자리 옮기기와 같다
 */
async function leaveNote(trip: SharedPlace): Promise<void> {
  const note = await import("../agent/mind/yard-note").then((m) => m.writeYardNote()).catch(() => null);
  if (!note) return;
  const db = parsePlace(await settingsApi.get(PLACE_KEY).catch(() => null));
  const same = shared?.place === "screen" && shared.at === trip.at && shared.device === trip.device;
  if (!same || (db && db.at > trip.at)) return;
  setShared({ ...trip, note });
  void settingsApi.set(PLACE_KEY, JSON.stringify(shared)).catch(() => {});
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
  if (v) { if (!shared || v.at >= shared.at) { setShared(v); follow(walk); } return; }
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
export function resetPlace(device = "", value: SharedPlace | null = null): void { me = device; setShared(value); }
