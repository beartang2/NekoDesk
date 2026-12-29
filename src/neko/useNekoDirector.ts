import { useEffect, useRef } from "react";
import type { NekoActivity, NekoFeeling } from "./engine/neko-engine";
import { ONE_SHOT } from "./director/toolActivity";
import { useDevTools } from "./devTools";
import { maybeDraw } from "../agent/walk/neko-drawing";
import { currentLean, loadMind, noteActivity } from "../agent/mind/neko-mind";
import { bigState, followState, leaderStateAt, leaderUsedAt, onPresence, perfOf } from "./presence";
import { appEvents } from "../lib/events";
import { deriveNeko, dozeAt, HUNGRY, LIE_AFTER_MS, SLEEPY_MS } from "./director/derive";
import { CHASE_BELOW, fillsOf, habitStep, pickByNeeds } from "./director/needs";
import { NAP_QUIET_MS, napChance, napMs, rhythmAt } from "./director/rhythm";
import { hourInZone } from "../lib/time";
import { nekoConfidence } from "./confidence";
import { feelingNow, resumeFeeling, stepFeeling } from "./feeling";
import { aloneStep, makeUp, shouldSulk, soloGain, soloWait, sulkWhere } from "./director/alone";
import { settling, useNekoNeeds } from "./director/needsStore";
import { following } from "./lead";
import { createScheduler, realClock, type Scheduler } from "./director/scheduler";
import { onNekoSignal, useNekoApp, useNekoSessions } from "./director/stores";
import { shownSession } from "./director/shown";
import { noteFly, noteLabel } from "./selfState";
import { setActController } from "./nekoAct";
import type { DirectorInput } from "./director/types";
import { emotionPlan } from "./emotionMap";
import { useNekoController } from "./nekoHost";
import { useAccent } from "./furniture/furnitureHost";
import { coatColors } from "./engine/coat-colors";
import { auraStrength, wallLuminance } from "./look/nekoRim";
import { toGray } from "./engine/tone.js";
import { useNekoStore } from "./nekoStore";
import { nekoWeather, weatherNowSnapshot } from "./weather/weatherNow";
import { walkWish } from "../lib/walk/walk";
import { skyAt } from "./weather/weatherWindowDraw";
import { playWeather } from "./weather/snowman";
import { watchMoments } from "./nekoPhotos";

/**
 * 감독을 앱에 연결한다(설계 docs/neko-p2-director.md). 예전 useNekoBridge 와 App 의 displayEmotion·상자·졸림 타이머를 대신한다.
 *
 * - 입력: 보여 줄 세션의 네코 상태(useNekoSessions) + 앱 상황(useNekoApp) + 배고픔·놀이 + 상자.
 *   보여 줄 세션은 보고 있는 세션이 아니라 '일하는 중인 세션'을 따른다(director/shown) — 다른 대화로 넘어가도 뒤에서 도는 답의 행동이 이어진다
 * - 스토어는 selector 훅 대신 subscribe 로만 본다(신호가 와도 App 이 다시 그려지지 않게)
 * - 계획은 deriveNeko, 적용은 스케줄러
 */

/**
 * 혼자 놀기: 쉬는 중이면 45초~2분 뒤(놀이 게이지가 낮을수록 짧게 — director/alone soloWait) 혼자 논다. 한 번 고르면 2~4분(한 번짜리는
 * 20초) 이어 하거나 3번 쓰다듬으면 그만 — 금방금방 바꾸면 산만해 보인다. 고르는 그때 네코가 깨어 있으면(낮잠 — 졸 때 — 가 아니면) 산책을
 * 고를 수도 있다(lib/walk walkWish — 낮·쿨타임·오늘 남은 횟수와 확률은 App 이 잰다). 산책을 고르면 혼자 놀기는 안 고른다. 그보다 먼저,
 * 졸린 때면 사용자가 앞에 있어도 낮잠을 고를 수 있다(director/rhythm — 시간대와 기운). 무엇을 할지는 숨은 게이지 점수에 비례한 확률로
 * (director/needs.ts, docs/neko-activity-mix.md 2부 — 놀이가 낮을수록 뛰노는 놀이). 뛰노는 놀이면 놀이 게이지가 조금 오른다(50 까지,
 * 혼자 논 시간이 길수록 적게, §2.9). 삐진 동안은 혼자 놀지 않는다. 방금 한 것은 안 고르고, 놓아 둔 선물이 있으면 선물 놀이도 고른다.
 */
const BOX_AFTER_MS = [45_000, 120_000] as const;
/** 이 기기에서 요즘 고른 혼자 놀기 셈(자신감 기울기 재료, needs habitStep). 화면엔 안 보인다 */
const HABIT_KEY = "neko_solo_habit";
const loadHabit = (): Record<string, number> => {
  try { const v = JSON.parse(localStorage.getItem(HABIT_KEY) ?? "{}"); return v && typeof v === "object" ? v as Record<string, number> : {}; } catch { return {}; }
};
const BOX_STAY_MS = [120_000, 240_000] as const;
const BOX_STAY_ONE_SHOT_MS = 20_000;
const BOX_EXIT_PETS = 3;
/** 숨은 게이지 갱신 간격 */
const NEEDS_TICK_MS = 60_000;
/** 키 입력·클릭·스크롤을 '앱을 쓰는 중'으로 세는 간격 */
const ACTIVE_THROTTLE_MS = 3000;
/** 사용자가 마지막으로 이 앱을 쓰거나 다른 앱에서 글을 친 때(졸림 시계가 보는 것) */
const seenAt = (a: { lastActiveAt: number; outside: { at: number } }) => Math.max(a.lastActiveAt, a.outside.at);

export function useNekoDirector({ activeId, isDark, needs, onPet, onWandBite }: {
  activeId: string;
  isDark: boolean;
  needs: { hunger: number; play: number };
  onPet: () => void;
  /** 네코가 낚싯대 장난감을 물었다(한 번 물 때 한 번) */
  onWandBite: () => void;
}) {
  const ctrl = useNekoController();
  const onPetRef = useRef(onPet);
  onPetRef.current = onPet;
  const onWandBiteRef = useRef(onWandBite);
  onWandBiteRef.current = onWandBite;
  const activeRef = useRef(activeId);
  /** 지금 보여 주는 세션(director/shown). 보고 있는 세션이 쉬는 중이면 뒤에서 일하는 세션이다 */
  const shownRef = useRef(activeId);
  const shownFnRef = useRef<() => string>(() => activeId);
  const needsRef = useRef(needs);
  needsRef.current = needs;
  const schRef = useRef<Scheduler | null>(null);
  const syncBoxRef = useRef<() => void>(() => {});

  // 포인트 색(설정 › 포인트 색상)도: 날개·제트팩·낙하산이 그 색을 따른다(마당 엔진엔 remoteNeko 가 그대로 넘긴다)
  const accent = useAccent();
  useEffect(() => { ctrl?.setTheme({ dark: isDark, accent }); }, [ctrl, isDark, accent]);
  // 아우라: 털이 벽과 비슷해 경계가 묻히는 만큼만 둘레에 아주 옅은 포인트 색 빛(사용자 2026-12-15). 잘 보이는 털이면 0 — filter 를 안 건다(폰 발열).
  // 테마 class·벽 칠이 바뀐 뒤 재게 한 프레임 미룬다. 마당 엔진은 늘 아주 옅게라 이 값을 무시한다
  // 바탕 밝기(setBackdrop): 방·거실·폰은 네코 뒤가 벽이다. 마당 대리(remoteNeko)는 안 넘긴다 — 마당은 화면 창이 화면 밝기를 읽는다
  const appearance = useNekoStore((s) => s.appearance);
  useEffect(() => {
    if (!ctrl) return;
    const id = requestAnimationFrame(() => {
      const wall = wallLuminance();
      ctrl.setAura(auraStrength(coatColors(appearance), wall));
      ctrl.setBackdrop(toGray(wall));
    });
    return () => cancelAnimationFrame(id);
  }, [ctrl, isDark, accent, appearance]);

  // 기운(숨은 게이지)도 엔진에: 선물 놀이가 지치면 곁에서 냄새 맡기·기대기로(10 단위로만 다시 넘긴다)
  const energy = useNekoNeeds((s) => Math.round(s.needs.energy / 10) * 10);
  useEffect(() => { ctrl?.setNeeds({ energy }); }, [ctrl, energy]);

  useEffect(() => {
    ctrl?.setNeeds({ hunger: needs.hunger, play: needs.play });
    syncBoxRef.current();
    schRef.current?.update();
  }, [ctrl, needs.hunger, needs.play]);

  useEffect(() => {
    if (!ctrl) return;
    let box: DirectorInput["box"] = null;
    let lastSolo: NekoActivity | null = null;
    let olderSolo: NekoActivity | null = null; // 그 앞의 혼자 놀기: 같은 걸 연달아(사이에 하나 끼고) 안 하게
    let boxPetBase = 0;
    let boxTimer: ReturnType<typeof setTimeout> | null = null;
    let boxExitTimer: ReturnType<typeof setTimeout> | null = null;
    let followMeal: { epoch: number; since: number } | null = null; // 다른 기기를 따라 먹는 밥(neko/presence)
    // 혼자 논 시간·삐짐·기분(director/mood)은 맥·폰이 같이 쓴다. 화면에는 안 보인다 — 행동으로만
    const mood = () => useNekoNeeds.getState().mood, setMood = useNekoNeeds.getState().setMood;
    /** 이 엔진이 삐진 채로 있다(mood.sulk 를 syncSulk 가 옮긴다). 어디서 삐질지는 이 기기가 고른다 */
    let sulk: { since: number; where: NekoActivity } | null = null;
    ctrl.setSulk(false); // 다른 자리에서 화해하고 돌아왔는데 여기 엔진만 삐진 채로 남지 않게
    let approach: ReturnType<typeof setTimeout> | null = null;
    let habit = loadHabit();
    // 엔진에 넘긴 기분(neko/feeling)은 바뀔 때만 다시 넘긴다
    let feeling: NekoFeeling | null = null;
    // 낮잠(director/rhythm): 마지막으로 같이 있던 때부터 NAP_QUIET_MS 는 안 잔다. 막 켰을 때도 같이 있던 것으로 친다
    let withYouAt = performance.now();
    let napTimer: ReturnType<typeof setTimeout> | null = null;

    // 보여 줄 세션을 다시 고른다(계획을 낼 때마다 — 결과 표정이 끝난 뒤 보고 있는 세션으로 돌아오는 것도 여기서)
    /** 방금 스토어가 바뀌며 보여 줄 세션에서 물러난 세션(스토어 구독이 신호 구독보다 먼저 불린다) */
    let justLeft: string | null = null;
    const showing = (): string => (shownRef.current = shownSession(activeRef.current, useNekoSessions.getState().sessions, performance.now(), shownRef.current));
    shownFnRef.current = showing;
    const input = (): DirectorInput => {
      const app = useNekoApp.getState();
      // 다른 기기가 더 최근에 쓰였으면 그 기기의 큰 상태를 따른다(neko/presence). 자면 그 기기가 마지막으로 쓰인 때부터 똑같이
      // 졸다 깊이 자고, 깨어 있으면 졸지 않고, 밥 먹으면 밥을 먹는다. 계획만 바꾸니 하던 활동이 끝나고 자세가 바뀌는 길 그대로다.
      // 그 기기를 쓰는 중에 자는 낮잠이면 마지막으로 쓴 때가 아니라 자기 시작한 때(상태를 적은 때)부터 센다
      const follow = followState(), lead = leaderUsedAt(), since = leaderStateAt();
      const lastActiveAt = follow === "sleep" && lead !== null ? Math.min(perfOf(lead), since !== null ? perfOf(since) - SLEEPY_MS : Infinity)
        : follow === "awake" || follow === "eat" ? performance.now() : app.lastActiveAt;
      // 밥 계획의 instance 가 since 를 담아, 같은 기록이면 같은 값이어야 다시 시작하지 않는다
      if (follow === "eat" && since !== null && followMeal?.epoch !== since) followMeal = { epoch: since, since: perfOf(since) };
      const feeding = follow === "eat" && followMeal ? (app.feeding ?? { since: followMeal.since }) : app.feeding;
      return {
        session: useNekoSessions.getState().get(showing()),
        feeding, fedAt: app.fedAt, playCue: app.playCue, game: app.game,
        needs: needsRef.current, lastActiveAt, outside: app.outside, box, hidden: app.screenHidden, writing: app.writing > 0, chosen: app.chosen, pomodoro: app.pomodoro, nap: app.nap,
        sulk: sulk && { since: sulk.since, where: sulk.where },
      };
    };
    const sch = createScheduler(ctrl, realClock, (now) => deriveNeko(input(), now));
    setActController(ctrl); // 네코가 직접 고르는 행동(neko.act)이 지금 무대의 가구·선물·갈 창을 본다
    schRef.current = sch;

    const leaveBox = () => {
      if (boxExitTimer) { clearTimeout(boxExitTimer); boxExitTimer = null; }
      if (box) { box = null; sch.update(); }
    };
    /** 할 게 없다: 답·밥·게임·글쓰기·네코가 고른 활동(neko.act·심부름)·놀아주기가 없다 */
    const resting = () => {
      const app = useNekoApp.getState();
      const s = useNekoSessions.getState().get(showing());
      const now = performance.now();
      return (s.phase === "idle" || s.phase === "result") && !app.feeding && !app.game && !app.writing && !(app.chosen && now < app.chosen.until)
        && !(app.playCue && now < app.playCue.at + 6000) && app.pomodoro?.phase !== "focus"; // 뽀모도로 집중 중: 혼자 놀기·산책 없이
    };
    /** 낮잠을 자도 되는 때인가: 이 기기가 앞이고, 집에 있고, 아직 안 졸고, 배고파 기다리는 중이 아니고, 방금까지 같이 있지 않았다 */
    const mayNap = () => followState() === null && bigState() !== "walk" && !useNekoApp.getState().screenHidden
      && performance.now() < dozeAt(input()) && needsRef.current.hunger >= HUNGRY && performance.now() - withYouAt >= NAP_QUIET_MS;
    const startNap = () => {
      const done = () => {
        // 그사이 사용자가 자리를 비웠으면 돌아올 때까지 그대로 잔다(누운 고양이가 식빵으로 되돌아가지 않게)
        if (performance.now() - seenAt(useNekoApp.getState()) >= SLEEPY_MS) { napTimer = setTimeout(done, NEEDS_TICK_MS); return; }
        withYou(); // 다 자고 저절로 깼다: 바로 또 자지 않게
      };
      napTimer = setTimeout(done, napMs());
      useNekoApp.getState().setNap(true);
    };
    const wakeNap = () => {
      if (napTimer) { clearTimeout(napTimer); napTimer = null; }
      useNekoApp.getState().setNap(false);
    };
    /** 사용자가 고양이를 만졌다(쓰다듬기·들기·곁의 장난감 집기) 또는 돌아왔다: 자고 있었으면 깨고, 한동안 낮잠을 안 고른다 */
    const withYou = () => { withYouAt = performance.now(); wakeNap(); };
    /** 산책을 물어보는 중(그사이 혼자 놀기 타이머를 또 걸지 않게) */
    let asking = false;
    let wasBusy = false;
    const syncBox = () => {
      const app = useNekoApp.getState();
      const busy = !resting();
      if (busy || wasBusy) withYouAt = performance.now(); // 답·밥·게임을 막 마쳤으면 그때부터 센다
      wasBusy = busy;
      // 네코가 직접 고른 활동(neko.act)을 하는 동안은 혼자 놀기를 새로 안 고른다
      if (busy || sulk) {
        if (boxTimer) { clearTimeout(boxTimer); boxTimer = null; }
        wakeNap(); // 할 일이 생기면 깬다
        leaveBox();
        return;
      }
      if (app.nap) return; // 자는 동안은 놀 거리를 안 고른다(깨면 다시 잰다)
      if (box && app.pets - boxPetBase >= BOX_EXIT_PETS) { leaveBox(); return; }
      if (!box && !boxTimer && !asking) {
        const [lo, hi] = soloWait(needsRef.current.play, BOX_AFTER_MS);
        const wait = lo + Math.random() * (hi - lo);
        boxTimer = setTimeout(async () => {
          boxTimer = null;
          if (mayNap() && Math.random() < napChance(hourInZone(), useNekoNeeds.getState().needs.energy)) { startNap(); return; }
          // 깨어 있으면(졸지 않으면 — 다른 기기를 따라 자는 중도 아니면) 산책을 고를 수도 있다. 고르면 혼자 놀기 대신 나간다
          const inp = input();
          if (walkWish.ask && performance.now() - Math.max(inp.lastActiveAt, inp.outside.at) < SLEEPY_MS) {
            asking = true;
            const go = await walkWish.ask().catch(() => false);
            asking = false;
            if (go || !resting() || sulk) { syncBox(); return; } // 나가거나, 묻는 사이 할 일이 생겼다
          }
          // 놓아 둔 선물이 있으면 그걸 갖고 노는 것도 고른다(docs/neko-gifts.md §5)
          // 창 탐험은 화면 모드에서 갈 창이 있을 때만(엔진 towerOk — 대리는 화면 창이 알린 값)
          const c = ctrl as { decorCount?: number; towerOk?: boolean };
          const lean = currentLean(); // 네코가 정한 요즘 기울기(하루 안 것만, docs/neko-mind.md §6.3)
          // 놓인 가구(docs/neko-furniture.md §3): 그 가구가 있을 때만 그 놀이. 조명은 밖이 어두운데 꺼져 있거나 밝은데 켜져 있을 때만
          const furn = (ctrl as { furniture?: { kind: string; on: boolean; uses?: string[] }[] }).furniture ?? [];
          const lamp = furn.find((f) => f.kind === "lamp"), w = weatherNowSnapshot();
          const dark = w ? skyAt(Date.now() / 1000, w.sunrise, w.sunset, w.is_day).light < 0.6 : false;
          const kind = pickByNeeds(useNekoNeeds.getState().needs, {
            last: lastSolo, recent: olderSolo ? [olderSolo] : [], hasGifts: !!c.decorCount, towerOk: c.towerOk === true, play: needsRef.current.play,
            like: lean?.like, tired: lean?.tired, furniture: furn.map((f) => f.kind), lampWant: !!lamp && dark !== lamp.on,
            furnitureUses: furn.flatMap((f) => f.uses ?? []), // 자유 가구 쓰임새(엔진이 그 자리에서 켠 것)
            lively: rhythmAt(hourInZone()).lively, // 새벽·해질녘엔 뛰노는 놀이, 한낮·밤엔 쉬는 놀이 쪽으로(§2.12)
            confidence: nekoConfidence(), done: habit, // 자신감: 높으면 덜 해 본 놀이, 낮으면 늘 하던 놀이(§2.10)
            weather: playWeather(nekoWeather(w)), // 날씨 놀이는 그 날씨일 때만(모르면 없다)
          });
          habit = habitStep(habit, kind);
          try { localStorage.setItem(HABIT_KEY, JSON.stringify(habit)); } catch { /* 이번 실행 동안만 */ }
          olderSolo = lastSolo; lastSolo = kind;
          box = { since: performance.now(), kind };
          // 뛰노는 놀이(기운을 쓰는 것)면 놀이 게이지가 조금 오른다 — 50 까지, 혼자 논 시간이 길수록 적게(useCatRpg 가 보상으로 넣는다)
          const gain = (fillsOf(kind)?.energy ?? 0) < 0 ? soloGain(needsRef.current.play, mood().alone) : 0;
          if (gain > 0) appEvents.emit("nekoSoloPlay", gain);
          // 그리기면 정말 그린다(하루 두 장, 큰 모델일 때만). 다 그려 액자를 선물함에 넣으면 꼬리 세우기
          if (kind === "draw") void maybeDraw().then((title) => { if (title) sch.react([{ type: "react", kind: "proud" }]); });
          boxPetBase = useNekoApp.getState().pets;
          const stay = ONE_SHOT.has(kind) ? BOX_STAY_ONE_SHOT_MS : BOX_STAY_MS[0] + Math.random() * (BOX_STAY_MS[1] - BOX_STAY_MS[0]);
          boxExitTimer = setTimeout(leaveBox, stay);
          sch.update();
        }, wait);
      }
    };
    syncBoxRef.current = syncBox;

    // ── 삐짐(director/alone, docs/neko-activity-mix.md §2.9) ──
    const furnNow = () => (ctrl as { furniture?: { kind: string; uses?: string[] }[] }).furniture ?? [];
    /** 혼자 논 시간이 길고 놀이가 낮으면 삐진다. 다른 기기가 앞이면 그 기기가 정하고, 막 다시 열었으면 그사이 것을 받은 뒤에 본다 */
    const checkSulk = () => {
      const app = useNekoApp.getState();
      if (mood().sulk || following() || settling() || app.nap || app.pomodoro?.phase === "focus" || !shouldSulk(mood().alone, needsRef.current.play)) return;
      setMood({ sulk: { since: Date.now(), tries: 0 } });
      syncSulk();
    };
    /**
     * 삐짐을 이 엔진에 옮긴다(여기서 삐졌다·풀렸다, 다른 기기에서 그랬다, 삐진 채 껐다 켰다). 삐지면 구석이나 들어갈 가구로(어디로
     * 갈지는 그때그때), 커서도 안 따라오고 혼자 놀지 않는다. 감독의 계획만 바꾸니 하던 활동이 끝나고 걸어간다
     */
    const syncSulk = () => {
      if (!!mood().sulk === !!sulk) return;
      const furn = furnNow();
      sulk = sulk ? null : { since: performance.now(), where: sulkWhere({ box: furn.some((f) => f.kind === "box"), inside: furn.some((f) => f.uses?.includes("inside")) }) };
      ctrl.setSulk(!!sulk);
      syncChase();
      syncFeeling();
      syncBox();
      sch.update();
    };
    /**
     * 같이 놀았다(놀아주기 버튼·쓰다듬기·낚싯대·던진 장난감): 혼자 논 시간을 0 으로. 삐진 동안이면 처음 두 번은 고개만 돌리고
     * (쓰다듬기는 엔진이 이미 짜증 얼굴), 합쳐 MAKE_UP_TRIES(3) 번이면 풀려 나와 다가온다
     */
    const together = (pet: boolean) => {
      const now = Date.now(), was = mood().sulk, played = pet ? mood().played : now;
      const m = was && makeUp(was.tries);
      if (was && m && !m.done) {
        setMood({ played, sulk: { ...was, tries: m.tries } });
        if (!pet) ctrl.react("sulk");
        return;
      }
      setMood({ played, together: now, alone: 0, sulk: null });
      if (!was) return;
      syncSulk();
      sch.react([{ type: "react", kind: "greet" }]);
      // 구석·가구에서 나와 커서 쪽으로 잠깐 다가온다(그 뒤엔 애정 규칙대로)
      if (approach) clearTimeout(approach);
      chase = null; ctrl.setChase(true);
      approach = setTimeout(() => { approach = null; syncChase(); }, 8000);
    };

    const offs = [
      // 어느 세션이 바뀌어도 본다 — 뒤에서 도는 세션이 보여 줄 세션일 수 있다(신호가 올 때만 바뀌는 스토어라 잦지 않다)
      useNekoSessions.subscribe((s, p) => {
        if (s.sessions === p.sessions) return;
        const before = shownRef.current;
        syncBox();
        sch.update();
        // 이 바뀜으로 보여 줄 세션에서 물러난 세션(막 끝났다): 바로 뒤에 오는 그 신호의 끝 반응은 재생한다(아래 onNekoSignal)
        justLeft = shownRef.current !== before ? before : null;
      }),
      useNekoApp.subscribe((s, p) => {
        // 쓰다듬었다, 또는 자리를 비웠다 돌아왔다(앱이나 다른 앱에서 다시 쓴다). 그냥 쓰는 중인 건 깨우지 않는다
        if (s.pets > p.pets || seenAt(s) - seenAt(p) >= SLEEPY_MS) withYou();
        if (p.feeding && !s.feeding) sch.react([{ type: "react", kind: "cheer", gate: "result" }]); // 다 먹었다
        if (s.fedAt !== null && s.fedAt !== p.fedAt) useNekoNeeds.getState().fed(); // 먹고 나면 조금 꼬질
        if (s.pets > p.pets) { useNekoNeeds.getState().petted(); together(true); } // 탭·문지르기 모두 App handlePet → notePet
        if (s.playCue && s.playCue !== p.playCue) together(false); // 놀아주기 버튼·낚싯대·던진 장난감(nekoHost play)
        if (s.game && s.game !== p.game) { // 같은 감정이 다시 와도(연달아 맞힘, 산책에서 돌아옴) 반응한다
          const r = emotionPlan(s.game.emotion).react;
          if (r) sch.react([{ type: "react", kind: r }]);
        }
        syncBox();
        sch.update();
        syncFeeling();
      }),
      onNekoSignal((id, reactions, signal) => {
        if (signal.type === "run_start") useNekoNeeds.getState().messaged(); // 사용자가 보냈다 → 애정
        // 보여 주는 세션의 신호면 그 반응을(뒤에서 도는 세션이어도 — 끝나면 결과 반응까지 지금처럼). 방금까지 보여 주던 세션이 이 신호로
        // 끝나 보여 줄 세션이 바뀌어도 그 끝 반응은 재생한다
        const left = justLeft;
        justLeft = null;
        if (id === showing() || id === left) {
          if (reactions.length) sch.react(reactions);
          return;
        }
        // 보여 주지 않던 다른 세션이 끝남(여럿이 같이 돌 때): 지금 쉬는 중이면 귀 쫑긋 + 꼬리 세우기로 알린다
        if (signal.type === "done") {
          const a = useNekoSessions.getState().get(shownRef.current).phase;
          if (a === "idle" || a === "result") sch.react([{ type: "react", kind: "greet" }]);
        }
      }),
      // 탭으로 쓰다듬기·'냥' → 놀이 게이지(App 의 handlePet)
      ctrl.on("pet", () => onPetRef.current()),
      // 삐진 동안 쓰다듬었다(탭·문지르기 — 엔진이 고개만 돌렸다): 풀릴 때까지 센다
      ctrl.on("sulkPet", () => { together(true); syncFeeling(); }),
      ctrl.on("nyang", () => onPetRef.current()),
      ctrl.on("grab", withYou), // 집어 들었다(마당 고양이도)
      ctrl.on("hold", (on) => { if (on) withYou(); }), // 고양이나 곁의 장난감·선물을 눌렀다: 자는 고양이는 던져도 못 본다
      // 낚싯대 장난감을 물었다 → 놀이 게이지(App 의 reward). 마당 엔진이어도 화면 창이 넘겨 준다(NekoScreen FORWARD)
      ctrl.on("wandBite", () => onWandBiteRef.current()),
      // 새 대화·파일 첨부: 꼬리 물음표
      appEvents.on("nekoHint", (h) => sch.react([{ type: "tail", sign: "question", sec: h.kind === "attach" ? 1.8 : 2.5 }])),
    ];

    // 키 입력·클릭·스크롤도 '앱을 쓰는 중'(5분 뒤 잠들고, 돌아오면 깬다)
    let lastMark = 0;
    const onActive = () => {
      const now = performance.now();
      if (now - lastMark < ACTIVE_THROTTLE_MS) return;
      lastMark = now;
      useNekoApp.getState().markActive();
    };
    const winEvents = ["keydown", "pointerdown", "wheel"] as const;
    winEvents.forEach((e) => window.addEventListener(e, onActive, { passive: true, capture: true }));
    // 앱을 다시 열었다(폰은 볼 때마다 연다): 열자마자 잠들지 않게
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      withYouAt = performance.now();
      useNekoNeeds.getState().settle(); // 닫혀 있던 사이 다른 기기가 바꾼 것을 먼저 받는다
    };
    document.addEventListener("visibilitychange", onShow);

    // 개발 빌드 '개발자' 칸: 지금 층·적용 기록(콘솔 훅 대신)
    if (import.meta.env.DEV) useDevTools.setState({ director: { layer: () => sch.layer, log: () => sch.log() }, nap: () => { if (!useNekoApp.getState().nap) { leaveBox(); startNap(); } } });

    syncBox();
    sch.update();
    // ── 숨은 게이지(docs/neko-activity-mix.md §2.6·§2.7) ──
    void useNekoNeeds.getState().load();
    // 한 번짜리(간식·기지개·벽 타기)는 끝날 때 채움을 한 번에. 이어지는 활동은 1분 틱이 나눠 넣는다
    let shown: NekoActivity | null = ctrl.activity;
    offs.push(ctrl.on("activity", (a) => {
      if (shown && shown !== a && ONE_SHOT.has(shown)) useNekoNeeds.getState().oneShotDone(shown);
      if (a && a !== shown) noteActivity(a); // 기울기 재료: 최근 이틀 한 혼자 놀기 셈
      shown = a;
    }));
    // 최근 행동 기록(네코 제 상태 보기·첫마디 재료, neko/selfState). 화면 자리면 화면 창 엔진이 neko-evt 로 넘긴다
    offs.push(ctrl.on("label", (l) => noteLabel(l)));
    // 날기는 몇 초라 label 로는 안 남는다 — 날 때마다 한 줄(같은 상황이 이어지면 그 줄에 센다). 마당에서 난 것도 같은 길로 온다
    offs.push(ctrl.on("fly", (f) => noteFly(f.ride, f.why)));
    // 사진첩: 혼자 놀기·날기 순간을 찍어 둔다(남길지는 네코가 쉴 때 고른다 — neko/nekoPhotos)
    offs.push(watchMoments(ctrl));
    // 다른 기기의 큰 상태가 바뀌면 다시 계획한다
    let wasFollowing = followState() !== null;
    offs.push(onPresence(() => {
      const now = followState() !== null;
      if (now) wakeNap(); // 앞 기기의 상태를 따른다
      else if (wasFollowing) withYouAt = performance.now(); // 막 이 기기로 옮겨 왔다
      wasFollowing = now;
      syncBox(); sch.update();
    }));
    // 기울기는 맥·폰이 같이(neko_mind): 처음 한 번, 다른 기기에서 바뀌면 다시 읽는다
    void loadMind().catch(() => {});
    offs.push(appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) void loadMind().catch(() => {}); }));
    const needsTimer = setInterval(() => {
      const app = useNekoApp.getState();
      const asleepFor = performance.now() - dozeAt(app);
      const how = asleepFor >= LIE_AFTER_MS ? "sleeping" : asleepFor >= 0 ? "dozing" : "awake";
      const doing = [ctrl.activity, ctrl.side].filter((k) => k && !ONE_SHOT.has(k));
      useNekoNeeds.getState().tick(NEEDS_TICK_MS, how, doing);
      // 혼자 논 시간: 깨어 있는 동안만, 틱 사이 틈(앱이 멈췄다·맥이 잤다)은 틱 하나로만
      const t = performance.now(), alone = aloneStep(mood().alone, t - lastTick, NEEDS_TICK_MS, how === "awake" && app.pomodoro?.phase !== "focus"); // 집중 곁은 혼자가 아니다
      if (alone !== mood().alone) setMood({ alone });
      lastTick = t;
      checkSulk();
      syncFeeling();
    }, NEEDS_TICK_MS);
    let lastTick = performance.now();
    // 커서 따라오기는 애정이 낮을 때만(사용자 확정). 삐진 동안은 안 따라온다
    let chase: boolean | null = null;
    const syncChase = () => {
      if (approach) return; // 풀려서 다가오는 중
      const on = !sulk && useNekoNeeds.getState().needs.affection < CHASE_BELOW;
      if (on !== chase) { chase = on; ctrl.setChase(on); }
    };
    /**
     * 기분(neko/feeling, docs/neko-activity-mix.md §2.11): 있는 게이지로 계산해 바뀔 때만 엔진에(대리 엔진이면 화면 창으로 그대로 간다).
     * 고르는 층은 그대로 — 같은 행동의 몸짓만 바뀐다. 새 엔진(자리 바꿈·화면 창 다시 뜸)이면 처음부터 다시 넘긴다.
     * 다른 기기가 앞이면 그 기기의 기분 그대로다(밥은 열린 대화마다 달라 여기서 재면 달라진다)
     */
    function syncFeeling() {
      const n = useNekoNeeds.getState().needs, m = mood();
      let f = m.feel && resumeFeeling(m.feel);
      if (!f || !following()) {
        f = stepFeeling({
          hunger: needsRef.current.hunger, play: needsRef.current.play, energy: n.energy, affection: n.affection,
          confidence: nekoConfidence(), aloneMs: m.alone, sulk: !!m.sulk, playedAgoMs: Date.now() - m.played,
        });
        if (feelingNow() !== m.feel) setMood({ feel: feelingNow() });
      }
      if (f !== feeling) { feeling = f; ctrl!.setFeeling(f); }
    }
    syncChase();
    syncSulk(); // 삐진 채 자리만 바꿨다
    syncFeeling();
    offs.push(useNekoNeeds.subscribe(syncChase), useNekoNeeds.subscribe(syncSulk), useNekoNeeds.subscribe(syncFeeling));
    // 개발자 칸 '기분 강제'(기본 꺼짐)
    offs.push(useDevTools.subscribe((s, p) => { if (s.forceFeeling !== p.forceFeeling) syncFeeling(); }));

    return () => {
      offs.forEach((f) => f());
      clearInterval(needsTimer);
      winEvents.forEach((e) => window.removeEventListener(e, onActive, { capture: true }));
      document.removeEventListener("visibilitychange", onShow);
      wakeNap();
      if (boxTimer) clearTimeout(boxTimer);
      if (boxExitTimer) clearTimeout(boxExitTimer);
      if (approach) clearTimeout(approach);
      syncBoxRef.current = () => {};
      sch.dispose();
      schRef.current = null;
      setActController(null);
      if (import.meta.env.DEV) useDevTools.setState({ director: null, nap: null });
    };
  }, [ctrl]);

  // 세션 전환: 보여 줄 세션이 바뀌면 머무름·쌓인 반응을 버리고 바로 새 세션의 계획. 그대로면(뒤에서 일하는 세션을 계속 보여 준다 —
  // 답하는 대화에서 다른 대화로 넘어온 경우) 하던 행동을 끊지 않는다
  useEffect(() => {
    if (activeRef.current === activeId) return;
    const before = shownRef.current;
    activeRef.current = activeId;
    const after = shownFnRef.current();
    syncBoxRef.current();
    if (after !== before) schRef.current?.resetSession();
    else schRef.current?.update();
  }, [activeId]);
}
