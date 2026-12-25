import { memoryApi, settingsApi } from "../api/tauri";
import { tidyMemories } from "../agent/mind/memory-tidy";
import { foldHeart } from "../agent/mind/heart-fold";
import { groupBrain } from "../agent/mind/neko-brain";
import { researchWonder, seedFromWalks } from "../agent/mind/knowledge-grow";
import { appEvents } from "../lib/events";
import { walkEnd, type Walk } from "../lib/walk/walk";
import { autoBlockReason } from "../stores/claudeBudget";
import { isBigModel, isClaudeActive, useSettingsStore } from "../stores/settingsStore";
import { SLEEPY_MS } from "./director/derive";
import { useNekoApp } from "./director/stores";
import { voxelRoomOn } from "./room/voxelRoomOn";

/**
 * 쉴 때 생각 정리의 때(docs/neko-about-page.md §4). 네코가 졸기 시작하고(SLEEPY_MS) 조금 더 지나면 차례로 돈다:
 * 기억 정리(agent/memory-tidy.ts) → 속마음 굳히기(agent/heart-fold.ts) → 머릿속 묶기(agent/neko-brain.ts). 하나가 실패해도
 * 나머지는 돌고, 저마다 하루 한 번이다. 기억 정리는 Claude 만, 묶기는 큰 모델이고(Claude 면 예산이 남았고) 밥 먹는 중·산책 중(보고를 기다리는 중
 * 포함)이 아닐 때만(굳히기는 제 조건 — foldBlock). 켜고 끄는 설정은 없다(사용자 결정, 0.1.36). 기억 정리 동안 네코는 밥을 먹는다 —
 * 깨우지 않고(앱을 쓰는 중으로 치지 않는다). App.tsx 밖에 둔다 — 산책 출발 조건과 따로 고칠 수 있게.
 */

/** 졸기 시작하고 이만큼 더 지나서. 잠깐 자리를 비운 것엔 돌지 않게 */
const AFTER_DOZE_MS = 60_000;
/** 첫 묶기: 켜고 이만큼 뒤(다른 기기가 묶은 값을 먼저 받게) */
const FIRST_BRAIN_MS = 90_000;
/** 마지막으로 정리한 날(로컬 날짜) */
const DAY_KEY = "neko_memory_tidy_day";
/** App.tsx 의 WALK_KEY 와 같다 */
const WALK_KEY = "neko_walk";

const today = () => new Date().toDateString();

/** 모델을 부르는 쉴 때 일(기억 정리·묶기)을 해도 되는가. 안 되면 그 이유 */
export async function restBlock(): Promise<string | null> {
  if (!isBigModel()) return "큰 모델이 아님";
  if (isClaudeActive() && autoBlockReason()) return "예산을 쉬는 중";
  if (useNekoApp.getState().feeding) return "밥 먹는 중";
  const raw = await settingsApi.get(WALK_KEY).catch(() => null);
  const w = raw ? (JSON.parse(raw) as Walk) : null;
  if (w?.path?.length && !w.done) return Date.now() < walkEnd(w) ? "산책 중" : "산책 보고를 기다리는 중";
  return null;
}

/** 지금 기억 정리를 해도 되는가. 안 되면 그 이유. 예전 "쉴 때 정리하기" 꺼 둠 값(memory_tidy)은 보지 않는다 */
export async function tidyBlock(): Promise<string | null> {
  if (!isClaudeActive()) return "Claude 프로필이 아님"; // 기억을 합치고 원본을 지우는 일이라 로컬 큰 모델엔 안 연다(사용자 결정 2026-12-23)
  if ((await settingsApi.get(DAY_KEY).catch(() => null)) === today()) return "오늘 이미 함";
  return restBlock();
}

let running = false;
/** 생각 정리 한 번(졸 때 startMemoryTidy 가 부른다) */
export async function tidyNow(): Promise<void> {
  // 기억 잊기(0.1.29): 졸 때마다 — 모델을 안 부르니 프로필·예산과 상관없다. 잊은 지 30일 지난 것을 지우고, 보이는 기억이 상한을
  // 넘으면 오래 안 쓴 것부터 하루 5개까지 잊는다(db::memories::forget). 기억 화면은 sync-changed 처럼 다시 읽는다
  void memoryApi.forget(useSettingsStore.getState().memoryCap).then((o) => {
    if (o.forgot || o.purged) appEvents.emit("syncChanged", { colls: ["memory"] });
  }).catch(() => {});
  if (running) return;
  running = true;
  try {
    if (!(await tidyBlock().catch(() => "확인 실패"))) {
      // 실패해도 오늘은 다시 안 한다(같은 실패로 매번 비용을 쓰지 않게)
      await settingsApi.set(DAY_KEY, today()).catch(() => {});
      useNekoApp.getState().setFeeding(true, false);
      // 정리는 실패하면 다음 날 다시. 기억은 그대로다
      await tidyMemories().catch(() => null).finally(() => useNekoApp.getState().setFeeding(false));
    }
    // 속마음 굳히기(docs/neko-heart.md §3): 하루 한 번(맥·폰 같이 센다), 다른 기기가 앞이면 그쪽이. 막는 까닭은 foldHeart 안에서 본다
    if (await foldHeart().catch(() => null)) appEvents.emit("syncChanged", { colls: ["setting"] });
    // 머릿속 묶기: 하루 한 번(맥·폰 같이 센다), 다른 기기가 앞이면 그쪽이
    if (!(await restBlock().catch(() => "확인 실패")) && (await groupBrain().catch(() => null))) appEvents.emit("syncChanged", { colls: ["setting"] });
    // 낮잠 조사(docs/neko-knowledge.md §6): 못 푼 궁금한 것이 다섯 개를 넘게 쌓였을 때만, 하루 한 번까지, 이 기기가 앞일 때
    if (!(await restBlock().catch(() => "확인 실패")) && (await researchWonder().catch(() => null))) appEvents.emit("syncChanged", { colls: ["setting"] });
    // 블록으로 다시 만들기(agent/mind/voxel-redo): 복셀 방을 켠 맥에서만, 아직 쉬는 중이면. 무엇을 몇 개나 할지는 네코가 정한다(하루 최대치만)
    if (voxelRoomOn() && performance.now() - useNekoApp.getState().lastActiveAt > SLEEPY_MS && !(await restBlock().catch(() => "확인 실패"))) await import("../agent/mind/voxel-redo").then((m) => m.redoInBlocks()).catch(() => 0);
  } finally {
    running = false;
  }
}

/**
 * 아직 한 번도 안 묶었으면(업데이트 뒤) 쉴 때를 기다리지 않고 묶는다 — 폰은 켜 둔 채 졸 일이 드물고, 갈래 그림은 잘게 쪼개진다.
 * 막는 조건(큰 모델·예산·밥·산책)은 쉴 때와 같고, 기기마다 하루 한 번만 해 본다(groupBrain). 한 번 묶이면 다시 안 한다
 */
export async function firstBrain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    if (!(await restBlock().catch(() => "확인 실패")) && (await groupBrain(undefined, { first: true }).catch(() => null))) appEvents.emit("syncChanged", { colls: ["setting"] });
  } finally {
    running = false;
  }
}

let started = false;
/** 메인 창에서 한 번. 앱을 쓸 때마다(lastActiveAt) 졸 시각을 다시 잡는다 */
export function startMemoryTidy(): void {
  if (started) return;
  started = true;
  let t: ReturnType<typeof setTimeout> | undefined;
  const arm = (at: number) => {
    clearTimeout(t);
    t = setTimeout(() => void tidyNow(), at + SLEEPY_MS + AFTER_DOZE_MS - performance.now());
  };
  arm(useNekoApp.getState().lastActiveAt);
  setTimeout(() => void firstBrain(), FIRST_BRAIN_MS);
  // 첫 지식 노트: 노트가 한 장도 없으면 쌓인 산책 기록으로(docs/neko-knowledge.md §8) — 다른 기기가 만든 노트를 먼저 받게 묶기 뒤에
  setTimeout(() => void restBlock().then((b) => (b ? 0 : seedFromWalks())).then((n) => { if (n) appEvents.emit("syncChanged", { colls: ["setting"] }); }).catch(() => {}), FIRST_BRAIN_MS + 30_000);
  useNekoApp.subscribe((s, p) => { if (s.lastActiveAt !== p.lastActiveAt) arm(s.lastActiveAt); });
}
