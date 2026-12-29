import { emotionPlan } from "../emotionMap";
import { resultLook } from "./session";
import { ONE_SHOT } from "./toolActivity";
import { baseOf, MIX, mixable } from "../engine/activity-mix";
import type { NekoActivity } from "../engine/neko-engine";
import type { DirectorInput, NekoLayer, NekoPlan } from "./types";

/**
 * 계획 만들기(설계 docs/neko-p2-director.md §5). 순수 함수: 지금 상황과 시각으로 보여 줄 계획 하나와,
 * 시간만 지나도 계획이 바뀌는 다음 시각(recheckAt)을 돌려준다. 위층이 이긴다.
 */

/** 도구가 끝나고 '생각'으로 가도 이만큼은 그 도구의 활동을 이어 간다(앉았다 섰다 하지 않게) */
export const THINK_GRACE_MS = 2000;
/** 생각이 이만큼 이어지면 골똘히 활동을 시작한다 */
export const THINK_DELAY_MS = 500;
/** 놀아주기: 털실·나비를 이만큼 논 뒤 게임이 이어받는다 */
export const PLAY_MS = 6000;
/** 밥을 다 먹고 행복한 여운(세수) */
export const FED_MS = 3500;
/** 결과 반응 전 여운(스케줄러와 같은 값) */
export const RESULT_LINGER_MS = 600;
/** 무활동: 졸림(식빵) → 누워 자기 */
export const SLEEPY_MS = 5 * 60_000;
export const DEEP_SLEEP_MS = 6 * 60_000;
/** 졸기 시작해 이만큼 뒤에 눕는다(자리를 비웠을 때도 낮잠도) */
export const LIE_AFTER_MS = DEEP_SLEEP_MS - SLEEPY_MS;
/** 배고픔이 이보다 낮으면 빈 그릇 앞에서 기다린다 — 사용자가 봐야 하는 신호라 그동안은 낮잠을 안 고른다(감독) */
export const HUNGRY = 30;
/**
 * 졸기 시작한(시작할) 때: 자리를 비운 지 SLEEPY_MS 와 낮잠(director/rhythm)을 고른 때 중 이른 쪽. 낮잠 자는 사이 사용자가 자리를
 * 비워도 누운 고양이가 식빵으로 되돌아가지 않는다. 숨은 게이지 틱도 이걸로 졸기·자기를 가른다
 */
export const dozeAt = (o: Pick<DirectorInput, "lastActiveAt" | "outside" | "nap">): number =>
  Math.min(Math.max(o.lastActiveAt, o.outside.at) + SLEEPY_MS, o.nap?.since ?? Infinity);
/**
 * 채팅에 글을 다 쓴 뒤(답·산책 일지·첫마디) 바로 손을 떼지 않는다(사용자: 끝나자마자 꺼지면 어색하다). WRITE_TYPE_MS 는 조금
 * 더 치고, 그 뒤 WRITE_FINISH_MS 까지는 자세 그대로 손만 쉬며 화면을 본다(엔진 setRest). 결과 표정은 그 뒤에 — 스케줄러가 쓴다
 */
export const WRITE_TYPE_MS = 1200;
export const WRITE_FINISH_MS = 3000;

/** 돌아다니며 하는 활동(선언의 stance 가 move: 털실·나비·선물·벽 타기) */
const ROAMING: ReadonlySet<string> = new Set(Object.entries(MIX).filter(([, d]) => d.stance === "move").map(([k]) => k));

function plan(layer: NekoLayer, p: Partial<NekoPlan> = {}): NekoPlan {
  return {
    layer, mood: "idle", pose: "stand", activity: null, oneShot: false, repeat: false, dwell: false,
    instance: layer, tailHold: null, wander: false, side: null, ...p,
  };
}

export interface DeriveOut {
  plan: NekoPlan;
  recheckAt: number | null;
}

/** 뽀모도로 쉬는 시간의 기지개와 놀자고 하기(ms) */
export const BREAK_STRETCH_MS = 4000, BREAK_INVITE_MS = 8000;

export function deriveNeko(input: DirectorInput, now: number): DeriveOut {
  let recheckAt: number | null = null;
  const at = (t: number) => { if (t > now && (recheckAt === null || t < recheckAt)) recheckAt = t; };
  // 음악이 나오면 마지막에 곁들인다: 주 활동(없으면 기본 상태) 위에 얹을 수 있을 때만(누워 자기·세수 등은 안 된다)
  const music = input.outside.music && !input.hidden;
  const withSide = (p: NekoPlan): NekoPlan =>
    music && mixable(p.activity ?? baseOf(p.pose), "music").ok ? { ...p, side: "music" } : p;
  const out = (p: NekoPlan): DeriveOut => ({ plan: withSide(p), recheckAt });
  const s = input.session;

  // 0) 마당 고양이를 숨겼다: 아무것도 안 한다(다시 보이면 그때 상황대로)
  if (input.hidden) return out(plan("hidden", { pose: "sit" }));

  // 1) 기다림: 확인·질문을 기다리는 동안은 무엇보다 먼저(밥 먹다가도)
  if (s.phase === "waiting") {
    return out(plan("waiting", { mood: "curious", pose: "sit", activity: "wait", tailHold: "question", instance: `waiting:${s.since}` }));
  }

  // 2) 밥 먹기(대화 요약 중): 끝날 때까지 냠냠(그릇이 비면 다시 채워진다)
  if (input.feeding) {
    return out(plan("meal", { activity: "meal", instance: `meal:${input.feeding.since}` }));
  }

  // 3) 에이전트
  if (s.phase === "tool" && s.tool) {
    const c = s.tool;
    // 한 번짜리(발도장)는 도구가 더 오래 걸리면 되풀이, 이어지는 활동(타이핑 등)은 최소 머무름
    return out(plan("tool", { activity: c.activity, oneShot: c.oneShot, repeat: c.oneShot, dwell: !c.oneShot, instance: `tool:${c.name}:${s.since}` }));
  }
  if (s.phase === "thinking") {
    const lt = s.lastTool;
    if (lt && now < lt.endedAt + THINK_GRACE_MS) {
      at(lt.endedAt + THINK_GRACE_MS);
      const c = lt.cue;
      return out(plan("tool", { activity: c.activity, oneShot: c.oneShot, repeat: false, dwell: !c.oneShot, instance: `tool:${c.name}:${lt.startedAt}` }));
    }
    // 골똘히는 생각이 조금 이어질 때만(곧바로 도구가 오면 앉았다 일어나기만 하고 지나가게)
    const settled = now >= s.since + THINK_DELAY_MS;
    if (!settled) at(s.since + THINK_DELAY_MS);
    return out(plan("think", { mood: "curious", pose: "sit", activity: settled ? "think" : null, instance: `think:${s.since}` }));
  }
  if (s.phase === "answering") {
    return out(plan("answer", { activity: "typing", dwell: true, instance: "answer" }));
  }
  if (s.phase === "result" && s.result) {
    const look = resultLook(s.result.kind, s.result.petState);
    // 답을 쓰다 끝났으면 타이핑 마무리(WRITE_FINISH_MS) 뒤부터 센다 — 결과 자세가 마무리에 가려 안 보이지 않게
    const end = s.result.at + (s.result.typed ? WRITE_FINISH_MS : 0) + RESULT_LINGER_MS + look.holdMs;
    if (look.holdMs > 0 && now < end) {
      at(end);
      return out(plan("result", { mood: look.mood, pose: look.pose, instance: `result:${s.result.at}` }));
    }
  }

  // 3-1) 네코가 채팅에 글을 남기는 중(산책 일지·브리핑·첫마디, stores nekoWrites): 답 쓰기와 같은 타이핑, 끝나면 같은 마무리
  if (input.writing) return out(plan("answer", { activity: "typing", dwell: true, instance: "answer" }));

  // 3-2) 네코가 직접 고른 활동(neko.act, 사용자: 네코가 자기 행동을 고르게): 일(답 쓰기·결과 표정)을 마친 뒤 그 활동을, until 이 지나면
  // 원래 흐름으로. 혼자 놀기와 같은 길(산책 허용은 돌아다니는 놀이만, 한 번짜리는 한 번)
  if (input.chosen && now < input.chosen.until) {
    at(input.chosen.until);
    const k = input.chosen.kind;
    // null = 심부름 중(neko/nekoErrand): 활동·산책 없이 — 걸어 나가기·들어오기를 심부름이 직접 시킨다
    if (!k) return out(plan("chosen", { activity: null, instance: `chosen:${input.chosen.since}`, wander: false }));
    return out(plan("chosen", { activity: k, instance: `chosen:${input.chosen.since}`, wander: ROAMING.has(k), oneShot: ONE_SHOT.has(k) }));
  }

  // 밥을 다 먹은 여운
  if (input.fedAt !== null && now < input.fedAt + FED_MS) {
    at(input.fedAt + FED_MS);
    return out(plan("fed", { mood: "happy", activity: "groom", instance: `fed:${input.fedAt}` })); // 다 먹고 세수
  }

  // 4) 놀아주기: 털실·나비(게임보다 위 — 게임이 바로 덮지 않게). 삐진 동안은 바로 응하지 않는다(풀릴 때까지 감독이 센다)
  if (input.playCue && !input.sulk && now < input.playCue.at + PLAY_MS) {
    at(input.playCue.at + PLAY_MS);
    return out(plan("play", { activity: input.playCue.kind, instance: `play:${input.playCue.at}`, wander: true }));
  }

  // 4-1) 뽀모도로(사용자 2026-12-17): 집중하는 동안은 곁에서 조용히 읽거나 타이핑(집중마다 번갈아) — 졸거나 배고파 하거나 혼자 놀지 않는다.
  // 네코에게 말 걸기(답·기다림·네코가 고른 활동·놀아주기)는 위 층이라 평소처럼. 타이머 끝 알림의 반응(게임 감정)은 그대로 나고 계획만 이쪽
  const pomo = input.pomodoro;
  if (pomo?.phase === "focus") return out(plan("focus", { pose: "sit", activity: pomo.n % 2 ? "typing" : "reading", dwell: true, instance: `focus:${pomo.since}` }));
  // 쉴 차례: 기지개를 켜고, 앉아 올려다보며 놀자고(꼬리 물음표). 그 뒤엔 평소대로
  if (pomo?.phase === "break") {
    const stretched = pomo.since + BREAK_STRETCH_MS, invited = stretched + BREAK_INVITE_MS;
    if (now < stretched) { at(stretched); return out(plan("break", { activity: "stretch", oneShot: true, instance: `break:${pomo.since}` })); }
    if (now < invited) { at(invited); return out(plan("break", { mood: "happy", pose: "sit", activity: "gaze", tailHold: "question", instance: `invite:${pomo.since}` })); }
  }

  // 5) 게임(호환): 게임 훅이 준 감정을 표 5.1 로
  if (input.game && now < input.game.until) {
    at(input.game.until);
    const e = emotionPlan(input.game.emotion);
    return out(plan("game", { mood: e.mood, pose: e.pose, activity: e.act, instance: `game:${input.game.emotion}` }));
  }

  // 6) 졸림: 사용자가 한동안 앱도 안 쓰고 다른 앱에서 키도 안 치면(배고프거나 심심해도 결국은 잔다). 사용자 타이핑은 따라 치지
  // 않는다(0.1.28, 사용자: 네코 타이핑은 네코가 채팅에 글을 남길 때만) — 키를 치는 동안 안 조는 것만 남았다
  // 낮잠(input.nap)이면 사용자가 앞에 있어도 같은 순서로 잔다
  const out_ = input.outside;
  const doze = dozeAt(input), lie = doze + LIE_AFTER_MS;
  if (now >= lie) return out(plan("sleep", { mood: "sleepy", pose: "lie" }));
  if (now >= doze) {
    at(lie);
    return out(plan("sleep", { mood: "sleepy", pose: "loaf" }));
  }
  at(doze);

  // 7) 배고픔(표 5.4): 배고픔 낮음은 힘없음(눈은 뜸) — 졸림과 나눈다
  const { hunger } = input.needs;
  if (hunger < 10) return out(plan("weak", { pose: "loaf" }));
  if (hunger < HUNGRY) return out(plan("hungry", { pose: "sit", activity: "hungry" })); // 빈 그릇 앞에서 기다리기

  // 7-1) 삐짐: 구석에서 벽 보고 엎드리거나 들어갈 가구 안에(director/alone). 놀이가 낮다고 바로 엎드리지 않는다 — 낮으면 자주 혼자
  // 놀며 조금 채우고(감독 syncBox), 그래도 혼자 논 시간이 길어지면 삐진다
  if (input.sulk) {
    const k = input.sulk.where;
    return out(plan("sulk", { activity: k, instance: `sulk:${input.sulk.since}`, wander: ROAMING.has(k) }));
  }

  // 8) 신남: 혼자 논다(상자에 쏙·털실·나비 중 하나)
  if (input.box) {
    const k = input.box.kind ?? "box";
    // 돌아다니는 놀이(털실·나비·선물)만 산책을 켠다. 한 번짜리(간식·기지개·벽 타기)는 한 번 하고 그친다
    return out(plan("box", { activity: k, instance: `box:${input.box.since}`, wander: ROAMING.has(k), oneShot: ONE_SHOT.has(k) }));
  }

  // 8-1) 다른 앱 따라 하기: 맨 앞 앱에 맞춘 활동(그림 앱이면 그리기, 브라우저면 창밖…). 음악은 곁들임(withSide)
  if (out_.activity) {
    const k = out_.activity;
    return out(plan("ambient", { activity: k, dwell: true, wander: ROAMING.has(k), instance: `ambient:${k}` }));
  }

  // 9) 기본: 서서 산책
  return out(plan("base", { wander: true }));
}
