import { memoryApi } from "../api/tauri";
import { drawGift } from "../agent/walk/gift-draw";
import { clashWith, madeTitles, rememberMade } from "../agent/walk/made-titles";
import { leaksFact, loadMind, mindMaterial, recentInterests, think } from "../agent/mind/neko-mind";
import type { Memory } from "../agent/types";
import { appEvents } from "../lib/events";
import { useNekoGifts } from "./gifts";
import { useNekoStore } from "./nekoStore";
import { todayLine } from "./specialDays";
import { BOX_ID, boxIdOf, getSeason, hopGift, isOpening, setOpenStage, xmasHome, xmasU } from "./xmasDay";

/**
 * 크리스마스 24일 상자(사용자 결정 2026-12-17): 누르면 네코가 선물을 골라 선물함에 넣는다(openXmasBox — xmasDay 의 xmasTap 이 부른다).
 * 선물은 네코(모델)가 고른다 — 코드 목록·가중치 없음. 재료는 그림 그리기(neko-drawing)와 같고 오늘 날짜 한 줄을 더한다
 */

/** 네코가 고른 선물: 이름과 건네며 할 말. 못 골랐으면 null */
async function pick(): Promise<{ title: string; say: string } | null> {
  const all = await memoryApi.list().catch((): Memory[] => []);
  const [mind, interests] = await Promise.all([loadMind(), recentInterests(all).catch((): string[] => [])]);
  const material = [...mindMaterial(mind, all, { facts: false, interests }), todayLine()].filter(Boolean);
  const t = await think(
    "상자에 넣어 사용자에게 줄 선물 하나(짧은 이름). 도형 몇 개로 그릴 수 있는 물건으로. say 엔 선물을 건네며 할 말",
    material,
    undefined,
    undefined,
    { say: { type: "string", description: "선물을 건네며 사용자에게 하는 한두 문장. 네 말투로" } },
  );
  const title = t?.pick.slice(0, 30) ?? "";
  // 그림 그리기와 같은 겹 막기(docs/neko-mind.md §4): 사용자 사실을 담은 이름·예전에 만든 것과 같은 이름은 버린다(상자는 닫힌 채 남는다)
  if (!t || !title || leaksFact(title, all) || clashWith(title, await madeTitles())) return null;
  const say = t.extra?.say;
  return { title, say: typeof say === "string" ? say.trim().slice(0, 200) : "" };
}

/**
 * 24일 상자를 열었다: 선물을 고르고 그리는 동안(모델 서너 번) 뚜껑이 열린 모습, 다 되면 선물함에 넣고 그 자리에 놓는다(상자는 그 선물이 있으면
 * 사라진다). 못 고르거나 못 그리면 아무것도 넣지 않고 상자가 닫힌 채 남는다(다시 누르면 다시). 이미 여는 중이거나 열렸으면 아무것도 안 한다
 */
export async function openXmasBox(): Promise<boolean> {
  const s = getSeason(), id = boxIdOf(s);
  if (!s.box || isOpening() || useNekoGifts.getState().gifts.some((g) => g.id === id)) return false;
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  setOpenStage(1); // 예비: 리본이 풀린다
  try {
    await wait(280);
    setOpenStage(2); // 뚜껑이 똑바로 솟는다 — 네코가 깜짝 놀란다
    void import("./nekoAct").then((m) => m.actController()?.react("startle")).catch(() => {});
    await wait(180);
    setOpenStage(3); // 뚜껑이 비스듬히 떨어져 열린다 — 선물을 고르는 동안
    const p = await pick();
    if (!p) return false;
    const drawn = await drawGift(p.title, p.say);
    if (!drawn) return false;
    const gifts = useNekoGifts.getState();
    if (gifts.gifts.some((g) => g.id === id)) return false; // 다른 기기가 먼저 열었다
    const at = useNekoStore.getState().stage.placement;
    const home = at === "screen" ? xmasHome(BOX_ID) : undefined; // 마당: 상자를 옮겨 놓았으면 그 모니터에서 선물이 나온다(모니터가 빠져 있으면 선물처럼 주 모니터에 보인다)
    hopGift(id); // 선물은 상자에서 위로 튀어 올랐다 떨어지며 나온다(엔진 hop)
    gifts.add({ id, title: p.title, body: p.say, shape: drawn.shape, play: drawn.play, size: drawn.size, placed: { surface: "floor", u: xmasU(BOX_ID, at, home ? { id: home, main: "" } : undefined), at, ...(home ? { screen: home } : {}) } }); // 한 번에 넣는다(놓는 자리가 따로 늦지 않게)
    void rememberMade(p.title);
    if (p.say) appEvents.emit("nekoSays", p.say);
    return true;
  } catch {
    return false;
  } finally {
    setOpenStage(0);
  }
}
