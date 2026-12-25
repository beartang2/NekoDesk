import type { GiftShape } from "../../neko/engine/gift-shape";
import { useNekoFurniture } from "../../neko/furniture/furniture";
import { PLACE_NAME, useNekoGifts } from "../../neko/gifts";
import { josa } from "../../lib/hangul";
import { noteMoment } from "../../neko/selfState";
import { useNekoApp } from "../../neko/director/stores";
import type { PropKind } from "../../neko/voxel/voxel-prop";
import { madeOf, printOf, useVoxelMade } from "../../neko/voxel/voxelMade";
import { autoBlockReason } from "../../stores/claudeBudget";
import { isBigModel, isClaudeActive, nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { fetchCompletionMessage } from "../llm-client";
import type { OpenAiToolSchema } from "../types";
import { drawVoxel } from "../walk/voxel-draw";

/**
 * 쉬는 동안 2D 로 그렸던 선물·물어온 가구를 블록으로 다시 만든다(사용자 2026-12-25 "최대 제한만 하고 자유롭게"). 코드가 정하는 것은 하루 최대치 하나다 —
 * 무엇을 몇 개나 만들지, 오늘은 안 할지는 네코가 고른다. 사용자가 돌아오면 만들던 것까지만 한다. 원래 그림은 그대로 둔다(neko/voxel/voxelMade)
 */
export const VOXEL_DAY_MAX = 5;
/** 이만큼 못 만들면 그 그림은 그만 해 본다 */
const TRIES = 2;
/** 한 번에 보여 주는 목록(놓여 있는 것부터) */
const LIST_MAX = 40;

export interface Todo { id: string; title: string; body: string; shape: GiftShape; kind: PropKind; where: string }
/** 아직 블록으로 안 만든 것. 액자·그림 선물(그림 그대로가 맞다)·입을 것(옷은 따로 입힌다)·프로그램은 뺀다 */
export function voxelTodos(): Todo[] {
  const { made, failed } = useVoxelMade.getState(), left = (id: string, s: GiftShape) => !madeOf(made, id, s) && (failed[`${id}:${printOf(s)}`] ?? 0) < TRIES;
  const gifts = useNekoGifts.getState().gifts.filter((g) => !g.frame && !g.wear && !g.program && !g.shape.img && left(g.id, g.shape))
    .map((g): Todo => ({ id: g.id, title: g.title, body: g.body, shape: g.shape, kind: "gift", where: g.placed ? PLACE_NAME[g.placed.at] : "선물함" }));
  const furn = useNekoFurniture.getState().items.flatMap((f): Todo[] => (f.kind === "free" && f.shape && left(f.id, f.shape) ? [{ id: f.id, title: f.title ?? "가구", body: f.body ?? "", shape: f.shape, kind: "furniture", where: f.place ? PLACE_NAME[f.place.at] : "선물함" }] : []));
  return [...furn, ...gifts].sort((a, b) => Number(a.where === "선물함") - Number(b.where === "선물함"));
}

const PICK: OpenAiToolSchema = { type: "function", function: { name: "voxel_pick", description: "오늘 블록으로 다시 만들 것을 고른다", parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, description: "만들고 싶은 순서대로 id. 오늘은 안 만들고 싶으면 빈 목록" } }, required: ["ids"] } } };
async function choose(todo: Todo[], left: number, signal?: AbortSignal): Promise<Todo[] | null> {
  const shown = todo.slice(0, LIST_MAX), name = nekoNameOf(useSettingsStore.getState());
  const turn = await fetchCompletionMessage([
    { role: "system", content: `너는 ${name}, 사용자와 사는 고양이야. 네 방은 블록으로 지어져 있고, 예전에 네가 주워 온 물건은 아직 평면 그림이야. voxel_pick 툴로 답해.` },
    { role: "user", content: `쉬는 동안 물건을 블록으로 다시 만들 수 있어. 무엇을 만들지, 몇 개를 만들지, 오늘은 그냥 쉴지 네 마음대로 정해. 오늘 만들 수 있는 것은 ${left}개까지야.\n\n${shown.map((t) => `- ${t.title}${t.body ? ` — ${t.body.replace(/\s+/g, " ").slice(0, 60)}` : ""} (${t.kind === "furniture" ? "가구, " : ""}${t.where}) | id=${t.id}`).join("\n")}` },
  ], { tools: [PICK], max_tokens: 1000 }, undefined, signal).catch(() => null);
  const call = turn?.toolCalls.find((c) => c.name === "voxel_pick"); if (!call) return null; // 답을 못 들었다: 다음에 쉴 때 다시
  const ids = Array.isArray(call.params["ids"]) ? [...new Set(call.params["ids"].map(String))] : [];
  return ids.flatMap((id) => shown.find((t) => t.id === id) ?? []).slice(0, left);
}

const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/** 쉴 때 한 번(neko/memoryTidy). 만든 수를 돌려준다 */
export async function redoInBlocks(signal?: AbortSignal, now = new Date()): Promise<number> {
  await Promise.all([useVoxelMade.getState().load(), useNekoGifts.getState().load(), useNekoFurniture.getState().load()]);
  const store = useVoxelMade.getState; if (!store().loaded) return 0;
  await store().prune(new Set([...useNekoGifts.getState().gifts.map((g) => g.id), ...useNekoFurniture.getState().items.map((f) => f.id)]));
  const day = ymd(now), t = store().today, left = VOXEL_DAY_MAX - (t.day === day ? t.n : 0), todo = voxelTodos();
  if (left <= 0 || (t.day === day && t.rest) || !todo.length) return 0;
  const since = useNekoApp.getState().lastActiveAt, off = () => signal?.aborted || useNekoApp.getState().lastActiveAt !== since || !isBigModel() || (isClaudeActive() && !!autoBlockReason());
  const picks = await choose(todo, left, signal); if (!picks) return 0;
  if (!picks.length) { await store().stop(day); return 0; }
  let made = 0;
  for (const p of picks) {
    if (off()) break;
    await store().count(day);
    const out = await drawVoxel(p.title, p.body, { was: p.shape, kind: p.kind, signal }).catch(() => null);
    if (signal?.aborted) break;
    await store().keep(p.id, printOf(p.shape), out?.shape ?? null);
    if (out) { made++; noteMoment(`쉬면서 ${josa(p.title, "을/를")} 블록으로 다시 만들었다`); }
  }
  return made;
}
