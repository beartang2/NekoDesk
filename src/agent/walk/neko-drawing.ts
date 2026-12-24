import { memoryApi, settingsApi } from "../../api/tauri";
import { drawGift } from "./gift-draw";
import type { Memory } from "../types";
import { leaksFact, loadMind, mindMaterial, recentInterests, think } from "../mind/neko-mind";
import { clashWith, madeTitles, rememberMade } from "./made-titles";
import { shapeBounds, validateShape, type GiftPart, type GiftShape } from "../../neko/engine/gift-shape";
import { useNekoGifts } from "../../neko/gifts";
import { autoBlockReason } from "../../stores/claudeBudget";
import { isBigModel, isClaudeActive } from "../../stores/settingsStore";

/**
 * 네코의 그림: 혼자 놀다 그리기(draw)를 고르면 그리고 싶은 걸 스스로 골라 정말 그리고, 액자에 넣어 선물함에
 * 둔다. 선물함에서 '걸기'를 누르면 지금 장소 벽에 걸린다(gifts.ts 의 frame).
 *
 * 그리기는 산책 선물과 같은 길(gift-draw.ts)을 쓴다. 고르기 한 번 + 그리기·고치기 두 번 = 모델 세 번. 고른 것이 예전 것과
 * 겹치면(made-titles) 고르기를 한 번 더 — 또 겹치면 그날은 안 그린다(그리기 두 번은 안 쓴다).
 * 혼자 놀기에서 그리기가 골라져도 정말 그릴지는 네코가 정한다: 고르기에서 '지금은 안 그림'(now false)을 고르면 안 그린다 — 모델
 * 호출을 늘리지 않고 같은 고르기 안에서(사용자 2026-12-08: 제한만 하고 나머지는 유르미가).
 * 큰 모델일 때만(isBigModel), Claude 면 예산이 남았을 때만, 맥·폰 합쳐 하루 2장까지(DAY_CAP — 상한이지 할당이 아니다).
 */

/**
 * 이 기기가 하루에 그려 보는 횟수(고르기에서 안 그리기로 했거나 실패해도 센다 — 모델 비용을 막는 선). 장 수 상한은 DAY_CAP.
 * 네코가 몇 번 '지금은 안 그림'을 골라도 그날 그릴 기회가 남게 장 수보다 넉넉히
 */
const PER_DAY = 4;
/** 맥·폰 합쳐 하루 그림 상한(선물함의 그날 액자로 센다). 0.1.35 엔 날짜로 1~2장을 정했다 — 이제 상한 2만 두고 그릴지는 네코가 */
export const DAY_CAP = 2;
const DAY_KEY = "neko_drawing_day";

// ── 액자 ──────────────────────────────────────────────────────────────────────
// 칸은 32×32, 가운데 x = 0, 바닥 y = 0(위가 음수). 액자 바닥이 칸 바닥이다
const FRAME = { w: 26, h: 22 };
const MAT = { w: 22, h: 18 };
/** 그림이 들어갈 안쪽(매트 안 여백 2) */
const INNER = { w: 18, h: 14 };
/** 그림 도형 수 상한(액자 둘 + 그림 22 = 엔진 상한 24) */
const MAX_DRAWN = 22;

/** 그림을 액자에 넣는다: 나무 액자 + 흰 매트 위에 그림을 줄여 가운데로 */
export function framed(drawing: GiftShape): GiftShape {
  const b = shapeBounds(drawing);
  const k = Math.min(INNER.w / b.w, INNER.h / b.h);
  const cx = (b.x0 + b.x1) / 2, cy = -b.h / 2, CY = -FRAME.h / 2;
  const X = (x: number) => (x - cx) * k, Y = (y: number) => (y - cy) * k + CY;
  const pts = (ps: [number, number][]) => ps.map(([x, y]) => [X(x), Y(y)] as [number, number]);
  const fit = (p: GiftPart): GiftPart => {
    switch (p.t) {
      case "circle": return { ...p, x: X(p.x), y: Y(p.y), r: p.r * k };
      case "dot": return { ...p, x: X(p.x), y: Y(p.y), r: p.r * k };
      case "ellipse": return { ...p, x: X(p.x), y: Y(p.y), rx: p.rx * k, ry: p.ry * k };
      case "rrect": return { ...p, x: X(p.x), y: Y(p.y), w: p.w * k, h: p.h * k, rad: p.rad * k };
      case "poly": return { ...p, pts: pts(p.pts), round: p.round * k };
      case "line": return { ...p, pts: pts(p.pts), w: p.w * k };
    }
  };
  return validateShape({
    v: 1,
    parts: [
      { t: "rrect", x: 0, y: CY, w: FRAME.w, h: FRAME.h, rad: 1.2, rot: 0, c: "brown" },
      { t: "rrect", x: 0, y: CY, w: MAT.w, h: MAT.h, rad: 0.4, rot: 0, c: "white" },
      ...drawing.parts.slice(0, MAX_DRAWN).map(fit),
    ],
  });
}

// ── 그리기 ────────────────────────────────────────────────────────────────────

const today = () => new Date().toDateString();

/** 그날 그린 액자 수. 선물함은 동기화되니 다른 기기가 그린 것도 센다(사용자가 치운 건 안 센다) */
export function framedOn(gifts: { at: string; frame?: true }[], day: string): number {
  return gifts.filter((g) => g.frame && new Date(g.at).toDateString() === day).length;
}

async function drawnToday(): Promise<number> {
  const raw = (await settingsApi.get(DAY_KEY).catch(() => null)) ?? "";
  const [day, n] = raw.split("|");
  return day === today() ? Number(n) || 0 : 0;
}

let busy = false;

/**
 * 그릴 수 있으면 하나 그려 선물함에 넣고 그 이름을 돌려준다. 못 그렸거나 그릴 때가 아니면 null.
 * 감독이 혼자 놀기로 '그리기'를 골랐을 때 부른다(useNekoDirector).
 */
export async function maybeDraw(): Promise<string | null> {
  if (busy || !isBigModel() || (isClaudeActive() && autoBlockReason())) return null;
  const count = await drawnToday();
  // ponytail: 두 기기가 선물함이 동기화되기 전에 함께 그리면 상한을 한 장 넘을 수 있다 — 드물어서 막지 않는다
  if (count >= PER_DAY || framedOn(useNekoGifts.getState().gifts, today()) >= DAY_CAP) return null;
  busy = true;
  try {
    await settingsApi.set(DAY_KEY, `${today()}|${count + 1}`).catch(() => {});
    const topic = await pickTopic();
    if (!topic) return null;
    const drawn = await drawGift(topic.title, topic.note);
    if (!drawn) return null;
    useNekoGifts.getState().add({ title: topic.title, body: topic.note, shape: framed(drawn.shape), size: "small", frame: true });
    void rememberMade(topic.title);
    return topic.title;
  } catch {
    return null;
  } finally {
    busy = false;
  }
}

/**
 * 그릴 것 고르기: 산책 주제와 같은 생각하기(neko-mind think)·같은 재료(노트·알아본 주제·산책 기억·사용자 취향·요즘 관심)에
 * 최근에 그린 것을 더 준다 — 무엇을 그릴지는 네코가 정한다(사용자: 그릴 거리를 좁히지 말고 산책 주제와 같게). 그리는 방식(도형 몇
 * 개, 액자)만 알려 준다. 취향만 보는 건 산책과 같다(보안 검토, docs/neko-mind.md §4): 고른 것이 노트에 남고 노트는 웹을 도는 산책
 * 주제의 재료다. 고른 것이 예전에 그린·가져온 것과 같거나 거의 같으면(made-titles — 선물함 전체 + 치운 것 기록) 겹친 이름을 재료로
 * 붙여 한 번 더 고르게 하고, 또 겹치면 안 그린다. '최근에 그린 것'은 10장 그대로 — 늘리면 본보기가 늘고, 겹침은 코드가 막는다
 */
async function pickTopic(): Promise<{ title: string; note: string } | null> {
  const all = await memoryApi.list().catch((): Memory[] => []);
  const [mind, interests, made] = await Promise.all([loadMind(), recentInterests(all).catch((): string[] => []), madeTitles()]);
  const before = useNekoGifts.getState().gifts.filter((g) => g.frame).slice(-10).map((g) => `- ${g.title}(${g.at.slice(5, 10).replace("-", "/")})`);
  const material = [...mindMaterial(mind, all, { facts: false, interests }), before.length ? `## 최근에 그린 것\n${before.join("\n")}` : ""].filter(Boolean);
  const pick = (more: string[] = []) => think(
    "그림으로 그릴 것 하나(짧은 이름). 도형 몇 개로 그리고, 다 그리면 액자에 넣어 사용자에게 준다. say 엔 그림을 건네며 할 말. " +
      "지금은 그리고 싶지 않으면 now 를 false 로",
    [...material, ...more],
    undefined,
    undefined,
    {
      now: { type: "boolean", description: "지금 그리고 싶으면 true, 지금은 그릴 마음이 없으면 false" },
      say: { type: "string", description: "그림을 건네며 사용자에게 하는 한두 문장. 네 말투로" },
    },
  );
  /** 네코가 지금은 안 그리기로 했다(칸이 없으면 그린다 — 고른 게 있으니까) */
  const declined = (x: typeof t) => x?.extra?.now === false;
  let t = await pick();
  if (declined(t)) return null;
  const first = t?.pick.slice(0, 30) ?? "";
  const clash = first ? clashWith(first, made) : null;
  if (clash) t = await pick([`## 방금 고른 것\n${first} — 이미 있는 '${clash}'와 같은 거라 못 그려`]);
  if (declined(t)) return null;
  const title = t?.pick.slice(0, 30) ?? "";
  if (!t || !title || leaksFact(title, all) || clashWith(title, made)) return null;
  const say = t.extra?.say;
  return { title, note: typeof say === "string" ? say.trim().slice(0, 200) : "" };
}
