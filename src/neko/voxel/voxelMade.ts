import { create } from "zustand";
import { settingsApi } from "../../api/tauri";
import type { GiftShape } from "../engine/gift-shape";
import { DEFAULT_VOXEL, validateVoxel, type VoxelShape } from "./voxel-shape";

/**
 * 네코가 블록으로 다시 만든 것(사용자 2026-12-25). 원래 선물·가구는 건드리지 않고 이 맥의 설정에 따로 둔다 — 마당·폰·선물함은 2D 그대로고, 복셀을 끄거나
 * 이 값이 없어져도 처음 그림이 남는다. 물건의 2D 그림이 바뀌면(from 이 다르면) 옛 블록 모양은 안 쓴다. 맞추는 설정이 아니다(폰은 복셀이 없다)
 */
const KEY = "neko_voxel_made";
export interface Made { shape: VoxelShape; /** 보고 만든 2D 그림의 지문 */ from: number }
/** 하루 셈: day 날짜, n 그려 본 수(실패도 — 모델을 불렀다), rest 오늘은 더 안 만들기로 했다 */
export interface MadeDay { day: string; n: number; rest: boolean }
interface MadeStore {
  made: Record<string, Made>; today: MadeDay; /** 두 번 못 만든 것: 지문 → 실패 수 */ failed: Record<string, number>; loaded: boolean;
  load(): Promise<void>;
  /** 하나를 그려 보기 전에(부르기 전에 세어 둔다 — 실패해도 비용은 들었다) */ count(day: string): Promise<void>;
  /** 오늘은 그만 */ stop(day: string): Promise<void>;
  /** 결과. shape 가 null 이면 못 만들었다 */ keep(id: string, from: number, shape: VoxelShape | null): Promise<void>;
  /** 이제 없는 물건의 것을 버린다 */ prune(alive: ReadonlySet<string>): Promise<void>;
}
/** 2D 그림의 지문 */
export function printOf(s: GiftShape): number { const t = JSON.stringify(s.parts); let h = 7; for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0; return h; }
const NO_DAY: MadeDay = { day: "", n: 0, rest: false };

function read(raw: string | null): Pick<MadeStore, "made" | "today" | "failed"> {
  let p: Record<string, unknown> = {}; try { p = (raw ? JSON.parse(raw) : {}) ?? {}; } catch { /* 깨진 값: 처음부터 */ }
  const made: Record<string, Made> = {}, obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  for (const [id, v] of Object.entries(obj(p.made))) { const m = obj(v), shape = validateVoxel(m.shape); if (shape !== DEFAULT_VOXEL && typeof m.from === "number") made[id] = { shape, from: m.from }; }
  const t = obj(p.today), today = typeof t.day === "string" ? { day: t.day, n: Number(t.n) || 0, rest: t.rest === true } : NO_DAY;
  return { made, today, failed: Object.fromEntries(Object.entries(obj(p.failed)).filter((e): e is [string, number] => typeof e[1] === "number")) };
}

export const useVoxelMade = create<MadeStore>((set, get) => {
  const save = async () => { const { made, today, failed } = get(); await settingsApi.set(KEY, JSON.stringify({ v: 1, made, today, failed })).catch(() => {}); };
  const dayOf = (day: string): MadeDay => (get().today.day === day ? get().today : { ...NO_DAY, day });
  return {
    made: {}, today: NO_DAY, failed: {}, loaded: false,
    async load() { if (get().loaded) return; const raw = await settingsApi.get(KEY).catch(() => undefined); if (raw === undefined || get().loaded) return; set({ ...read(raw), loaded: true }); },
    async count(day) { const t = dayOf(day); set({ today: { ...t, n: t.n + 1 } }); await save(); },
    async stop(day) { set({ today: { ...dayOf(day), rest: true } }); await save(); },
    async keep(id, from, shape) { const k = `${id}:${from}`; set((s) => (shape ? { made: { ...s.made, [id]: { shape, from } } } : { failed: { ...s.failed, [k]: (s.failed[k] ?? 0) + 1 } })); await save(); },
    async prune(alive) {
      const { made, failed } = get(), m = Object.entries(made).filter(([id]) => alive.has(id)), f = Object.entries(failed).filter(([k]) => alive.has(k.slice(0, k.lastIndexOf(":"))));
      if (m.length === Object.keys(made).length && f.length === Object.keys(failed).length) return;
      set({ made: Object.fromEntries(m), failed: Object.fromEntries(f) }); await save();
    },
  };
});
/** 이 물건에 쓸 블록 모양. 없거나 2D 그림이 그 뒤로 바뀌었으면 null */
export const madeOf = (made: Record<string, Made>, id: string, shape: GiftShape): VoxelShape | null => { const m = made[id]; return m && m.from === printOf(shape) ? m.shape : null; };
