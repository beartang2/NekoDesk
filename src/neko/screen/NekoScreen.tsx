import { type RefObject, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { mouthApi, type ShelfItem } from "../../api/tauri";
import { yardComing, type YardMorph } from "../morph";
import { CatMenu } from "../room/CatMenu";
import { BURST_MS } from "../voxel/voxel-burst";
import { CAST_MS } from "../voxel/voxel-wizard";
import { playYardMorph } from "./yardMorph";
import { carryOut, rectFrom, type Other } from "./carryOut";
import { createNeko, type NekoController, type NekoEvents, type NekoMood, type NekoPose } from "../engine/neko-engine";
import { reaches } from "../engine/carry";
import { isGrabPress } from "../engine/press";
import type { SnapBackdrop } from "../engine/backdrop-grid";
import { useTrackpadPet } from "../../hooks/useTrackpadPet";
import { useNekoStore } from "../nekoStore";
import type { NekoCmd, NekoEvt } from "../remoteNeko";
import { useKeepInside } from "../keepInside";
import { faceHold, NekoFileArch, type NekoArchItem } from "./NekoFileArch";
import { NekoSays, saysMs } from "../room/NekoSays";
import { useLeaving } from "../../components/Fold";
import "./NekoScreen.css";

/**
 * 화면 창(neko-screen) — 주 모니터 전체를 덮는 투명 창에서 네코가 산다(docs/neko-screen-mode.md).
 *
 * - 엔진은 앱에서 여기 하나만 돈다. 메인 창 감독이 `neko-cmd` 로 부리고, 엔진 이벤트는 `neko-evt` 로 돌려준다.
 * - 클릭은 평소 뒤로 지나간다. Rust 가 커서를 보내 주면(`neko-screen-cursor`) 여기서 hit 로 고양이
 *   위인지 보고 `neko_screen_catch` 로 알린다. 클릭 통과를 켜고 끄는 건 Rust 만 한다.
 * - 쓰다듬기(문지르기)도 그 커서로 센다 — 키 창이 아닌 창이라 웹뷰가 mousemove 를 못 받을 수 있다.
 * - 여러 모니터: 커서가 다른 모니터에 한동안 있으면(`neko-screen-away`) 그쪽으로 걸어 나간다. 혼자 걷다가도 맞닿은 옆 모니터로
 *   건너간다(엔진 chooseWander — 주인이 다른 데스크탑이면 안 건넌다). 끝을 넘으면 Rust 가 창을 그 모니터로 옮기고(`neko-screen-moved`,
 *   잡고 끌 때도) 여기서 세계를 옮긴다.
 * - 마당 선물은 모니터마다 선물 창(NekoDecorScreen)이 그린다. 여기 엔진은 갖고 노느라 잡은 것만 그리고 `decorHeld` 로 알린다.
 * - 파일 물려주기(§7): 입은 앱 보관함과 따로다 — 네코에게 놓은 것만, 최근 3개를 문다. 파일을 끌면(Rust `neko-screen-file-drag`) 커서 쪽으로 오고,
 *   몸·입에 놓으면 Rust 가 놓기 이벤트의 경로로 입에 넣는다. 커서가 얼굴 안에 가만히(ARCH_HOLD_MS) 있으면 머리 위 아치
 *   (NekoFileArch)를 펴고 — 문지르기(쓰다듬기)로는 안 편다 —, 아치는 머리를 따라다니다 닫을 땐 머리 속으로 든다.
 *   거기서 끌어내 놓으면 꺼낸다(끌기는 Rust 가 연다).
 */

interface Layout { w: number; h: number; ground: number }
type Side = "left" | "right";
type Monitors = Parameters<NekoController["setMonitors"]>[0];
interface Moved { layout: Layout; shift: [number, number]; monitors: Monitors }
/** 모니터 목록(neko-screens)에서 여기서 쓰는 것: 전역 자리·바닥과 고양이가 있는 모니터 */
interface Screens { screens: { id: string; rect: [number, number, number, number]; layout: Layout; decor: string }[]; cat: string | null }
type Perches = Parameters<NekoController["setPerches"]>[0];
/** 개발 빌드 캣타워 표시(설정 › 개발자, 기본 꺼짐): 창마다 자리·앱·층·발판이 없는 까닭과 그때 발판(초록)·벽(파랑)·아래쪽 면(주황)(Rust neko-screen-perch-debug) */
interface PerchDebug { win: number; owner: string; layer: number; rect: [number, number, number, number]; why: string | null }
interface PerchDebugFrame { wins: PerchDebug[]; perches: Perches }

/** 잡고 끄는 동안은 설정과 상관없이 60. 졸 때는 설정의 절반 */
const HELD_FPS = 60;
/** 졸거나 식빵·누워 자는 동안(가만히 있다). 설정 fps 보다 낮을 때만 */
const REST_FPS = 15;
/** 쉬는 중이라도 이만큼은 설정 fps 로(창에서 떨어짐·쓰다듬기·활동 바뀜) */
const WAKE_MS = 2000;
/** 커서가 이 화면에 없고 잡혀 있지 않으면 이 간격으로만 본다(커서는 Rust 가 고양이 근처일 때만 보낸다) */
const IDLE_CHECK_MS = 200;
/** 놓은 뒤 떨어지는 동안은 부드럽게 */
const FALL_MS = 1500;
/** 고양이 위에 있는 동안 이 간격으로 Rust 에 다시 알린다(Rust 는 0.25초 안에 소식이 없으면 클릭을 흘린다) */
const CATCH_EVERY_MS = 100;
/** 커서가 가만있어도 고양이가 그 밑으로 걸어오거나 떠난다 — 이 간격으로 hit 를 다시 본다 */
const CHECK_EVERY_MS = 33;
/** 잡혀 있는 동안 목덜미를 알리는 간격(다른 모니터로 건너는 때를 Rust 가 이걸로 정한다) */
const HELD_EVERY_MS = 16;
/** 화면 창이 스스로 다루는 것. 메인 창 명령으로는 부르지 않는다 */
const LOCAL_ONLY: ReadonlySet<string> = new Set([
  "pause", "resume", "resize", "destroy", "setMaxFps", "setScale", "setGround", "on", "shiftWorld", "setMonitors", "setEdges", "walkOut", "setPerches",
  "setOwner", "call", "arrive", "seekFailed", "advance", "setBackdrop",
]);
/** 안 그리는 동안(주인이 다른 데스크탑·가려짐 — 그리기가 멈춘다) 시간을 흘려 달라고 엔진을 부르는 간격. 그리는 중엔 엔진이 그냥 돌아간다.
 *  안 보이는 창의 타이머는 1초 넘게 늦춰져도 엔진이 벽시계로 지난 만큼을 따라잡는다 */
const UNSEEN_TICK_MS = 100;
/** 네코 뒤 화면 밝기를 읽는 간격(Rust, 화면 녹화 권한이 있을 때만) */
const BACKDROP_MS = 1500;
/** 사진 뒤 화면 색을 기다리는 가장 긴 시간(ms) — 넘으면 옅은 포인트 색 그대로 찍는다 */
const SNAP_BG_MS = 500;
/** 고양이 자리를 Rust 에 다시 알리는 움직임(px). 캣타워 '창 근처' 판단용이라 거칠어도 된다 */
const CAT_AT_STEP = 60;
const CLOSED = { left: false, right: false } as const;
/** 다른 모니터로 걸어 나가라고 다시 이르는 간격(하던 활동이 끝나 한가해졌을 때 이어 가게) */
const WALK_OUT_EVERY_MS = 1000;
const FORWARD: (keyof NekoEvents)[] = ["snowman", "pet", "nyang", "annoyed", "sulkPet", "grab", "drop", "activity", "side", "label", "error", "decorMove", "decorTap", "decorPlayed", "decorHeld", "play", "wandBite", "exit", "put", "fly", "devFlyResult", "moment"];
/** 엔진이 파일 물려주기(§7)에 더하는 것(집사). 엔진이 아직 없으면 건너뛴다 */
interface FileDragApi {
  fileDrag(at: [number, number] | null): void;
  readonly mouth: { x: number; y: number; r: number };
  readonly head: { x: number; y: number; r: number };
}
type Circle = { x: number; y: number; r: number };
const inCircle = (c: Circle | undefined, x: number, y: number, k = 1) => !!c && Math.hypot(x - c.x, y - c.y) <= c.r * k;
/** 입에 무는 파일 id 머리(선물은 decor:) */
const FILE = "file:";
/** 입에 무는 수(입의 최근 것부터)와 아치에 펴는 수 */
const CARRY_MAX = 3;
const ARCH_MAX = 12;
/** 커서가 얼굴 안에 가만히(faceHold — FACE_K·STILL_PX) 이만큼 있으면 아치를 편다(실제로 뜨기까지 여기에 폴러·확인 간격
 *  ≤ 0.07초가 더해진다, docs/neko-screen-mode.md §7). 아치·머리에서 이만큼 떠나 있으면 접는다 */
const ARCH_HOLD_MS = 600;
const ARCH_LEAVE_MS = 800;
/** 편 뒤엔 머리 원의 이 배수 안이면 머문 것으로 본다 — 고양이가 돌아서거나 움찔해 머리가 조금 움직였다고 접지 않게 */
const ARCH_STAY = 1.5;
/** 마당 선물 '정리' 버튼이 저절로 닫히는 때 */
const MENU_MS = 6000;

const toMain = (e: NekoEvt) => void emitTo("main", "neko-evt", e).catch(() => {});

export function NekoScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<NekoController | null>(null);
  // 우클릭 메뉴 버튼 하나. 마당 선물이면 그 오른쪽 위에 '정리'(NekoSlot 과 같다, 누르면 메인 창이 선물함으로 치운다),
  // 고양이면 누른 자리에 메뉴(갈 곳·픽셀 모드·숨기기 — room/CatMenu. 숨기면 이 앱이 맨 앞으로 오면 다시 보인다). 다른 데 누르거나 몇 초 뒤 닫힌다
  const [menu, setMenu] = useState<{ id?: string; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLElement>(null), pixelOn = !!ctrlRef.current?.getAppearance().pixel; // 이 창의 저장값은 메인 창을 안 따라온다 — 엔진이 지금 그리는 대로 보인다
  useKeepInside(menuRef, menu); // 화면 가장자리에서 열어도 창 안에 다 보이게
  // 개발 빌드 캣타워 표시(켰을 때만): 발판(초록)·벽(파랑)·창마다 빠진 까닭을 화면에 그린다
  const [debug, setDebug] = useState<{ wins: PerchDebug[]; p: Perches } | null>(null);
  const debugOn = useRef(false);
  // 엔진이 본 창마다 창 탐험 가능 여부(지금 고양이 자리 기준, 0.5초마다)
  const [towerWhy, setTowerWhy] = useState<Map<number, { why: string; ok: boolean }>>(new Map());
  // 머리 위 꺼내기 아치(열고 닫기·끌어내기는 아래 효과가 한다)
  // closing: 머리 속으로 들어가는 중(끝나면 NekoFileArch 가 onClosed 로 알려 치운다)
  const [arch, setArch] = useState<{ items: NekoArchItem[]; closing?: boolean } | null>(null);
  // 첫마디 말풍선(메인 창 remoteNeko 가 보낸다): 머리 위를 따라다니고 모니터 밖으로 안 나간다, 글 길이만큼(saysMs)
  const [says, setSays] = useState<string | null>(null);
  // 말풍선·'정리' 팝업은 사라질 때 잠깐 붙들어 옅어지며 나간다(6초 뒤 저절로 닫힐 때도)
  const [shownSays, saysLeaving] = useLeaving(says);
  const [shownMenu, menuLeaving] = useLeaving(menu);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const un = listen<string>("neko-screen-says", (e) => {
      if (typeof e.payload !== "string") return;
      setSays(e.payload);
      clearTimeout(t);
      t = setTimeout(() => setSays(null), saysMs(e.payload));
    });
    return () => { clearTimeout(t); void un.then((f) => f()).catch(() => {}); };
  }, []);
  const dragOutRef = useRef<(item: NekoArchItem) => void>(() => {});
  useEffect(() => {
    if (!menu) return;
    const t = setTimeout(() => setMenu(null), MENU_MS);
    return () => clearTimeout(t);
  }, [menu]);
  const { onBodyMove, onBodyLeave, setHeld, setPressed } = useTrackpadPet((at) => {
    // 너무 오래 만져 짜증 나면(react 가 false) 놀이 게이지는 오르지 않는다. 문지르는 자리(Rust 커서)로 머리·몸 반응을 가른다
    if (ctrlRef.current?.react("pet", at)) toMain({ ev: "pet" });
  });
  const petRef = useRef({ onBodyMove, onBodyLeave, setHeld, setPressed });
  petRef.current = { onBodyMove, onBodyLeave, setHeld, setPressed };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // 세계 모드(설계 §2): 세계는 창 전체 = 주 모니터. 캔버스는 고양이 둘레만 덮고 엔진이 매 프레임 옮긴다.
    // 좌표는 Rust 커서·포인터·hit 모두 창 좌표 그대로다
    const ctrl = createNeko(canvas, {
      transparent: true,
      world: true,
      scale: useNekoStore.getState().stage.screenScale,
      appearance: useNekoStore.getState().appearance,
    });
    ctrlRef.current = ctrl;
    const eng = ctrl as NekoController & Partial<FileDragApi>;

    let mood: NekoMood = "idle";
    let pose: NekoPose = "stand";
    let held = false;
    let fallTimer: ReturnType<typeof setTimeout> | undefined;
    let maxFps: number = useNekoStore.getState().stage.screenFps; // 곧 메인 창 설정값이 온다(neko-screen-fps)
    // 잡힌 동안 60, 졸거나 식빵·누워 자는 동안 15(CPU, docs/neko-perf.md §3 #4). 쉬는 중이라도 창에서 떨어지거나 쓰다듬거나
    // 활동이 바뀌면 WAKE_MS 동안은 설정 fps 로 — 움직임이 뚝뚝 끊기지 않게
    let wakeUntil = 0;
    let wakeTimer: ReturnType<typeof setTimeout> | undefined;
    // 감독이 준 기분·자세만 보면 그 자세인 채 스스로 걸 때(찾아와 들어오기·걸어 나가기·떨어지기) 15fps 로 끊겼다 — 움직이는 동안(busy)은 쉬지 않는다
    let busy = false;
    const fps = () => {
      const resting = (mood === "sleepy" || pose === "loaf" || pose === "lie") && performance.now() >= wakeUntil && !busy;
      ctrl.setMaxFps(held ? HELD_FPS : resting ? Math.min(maxFps, REST_FPS) : maxFps);
    };
    const wake = () => {
      wakeUntil = performance.now() + WAKE_MS;
      clearTimeout(wakeTimer);
      wakeTimer = setTimeout(fps, WAKE_MS);
      fps();
    };
    fps();

    // 커서 → 고양이 위인지
    let cursor: [number, number] | null = null;
    let over: "cat" | "other" | null = null;
    let sentAt = 0;
    let active = true;
    // 고양이·갖고 노느라 잡은 마당 선물(엔진이 그린다 — 나머지는 선물 창 몫)·메뉴 버튼 위면 클릭을 받는다
    const overMenu = (x: number, y: number) => {
      const r = menuRef.current?.getBoundingClientRect();
      return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    // 고양이 위인지도 같이 알린다 — 잡고 다른 모니터로 끌 때 창이 따라가는 건 고양이뿐이다(선물은 이 화면 끝에서 멈춘다)
    // 파일을 끄는 중(Rust): 받는 자리는 고양이 몸이나 입 원. 그동안 쓰다듬기는 안 센다(over 가 "cat" 이 아니다)
    let fileDrag: [number, number] | null = null;
    let pressed = false;
    // 아치: 칸(data-neko-arch-hit) 위도 클릭 받는 자리
    let archOn = false;
    let hold: Parameters<typeof faceHold>[0] = null;
    let awaySince = 0;
    const overArch = (x: number, y: number) =>
      archOn && Array.from(document.querySelectorAll("[data-neko-arch-hit]")).some((el) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
    const closeArch = () => {
      hold = null;
      awaySince = 0;
      if (!archOn) return;
      archOn = false;
      setArch((a) => (a && !a.closing ? { ...a, closing: true } : a)); // 머리 속으로 들어간 뒤 치운다(onArchClosed)
    };
    // 커서가 얼굴 안에 가만히 ARCH_HOLD_MS 있으면 펴고(누르는·끄는 중·입이 비면 안 편다), 아치·머리에서 ARCH_LEAVE_MS 떠나 있으면 접는다
    const archStep = (now: number, x: number, y: number) => {
      const can = !!cursor && active && !fileDrag && !pressed;
      if (archOn) {
        if ((can && inCircle(eng.head, x, y, ARCH_STAY)) || overArch(x, y)) awaySince = 0;
        else if (!awaySince) awaySince = now;
        else if (now - awaySince > ARCH_LEAVE_MS) closeArch();
        return;
      }
      const r = can && mouth.length ? faceHold(hold, now, x, y, eng.head, ARCH_HOLD_MS) : { hold: null, open: false };
      hold = r.hold;
      if (r.open) void openArch();
    };
    const check = () => {
      const now = performance.now();
      const [x, y] = cursor ?? [0, 0];
      archStep(now, x, y);
      const o = !active || !cursor ? null
        : fileDrag ? (ctrl.hit(x, y) || inCircle(eng.mouth, x, y) ? "other" : null)
        : ctrl.hit(x, y) ? "cat" : ctrl.hitDecor(x, y) !== null || overMenu(x, y) || overArch(x, y) ? "other" : null;
      if (o === over && !(o && now - sentAt > CATCH_EVERY_MS)) return;
      if (o === "cat" && over !== "cat") wake(); // 쓰다듬기 시작
      over = o;
      sentAt = now;
      void invoke("neko_screen_catch", { on: o !== null, cat: o === "cat" }).catch(() => {});
    };
    // 커서가 있는 다른 모니터 쪽. 한가하면(잡혀 있지 않고 활동이 없으면) 그쪽 끝 너머로 걸어간다
    let away: Side | null = null;
    let outAt = 0;
    const followAway = () => {
      const now = performance.now();
      if (!away || held || ctrl.activity !== null || now - outAt < WALK_OUT_EVERY_MS) return;
      outAt = now;
      ctrl.walkOut(away);
    };
    // 잡힌 목덜미 자리를 Rust 에 알린다(바뀔 때만, 놓으면 null). 끌어 건너갈 때 창은 커서가 아니라 고양이가 다른 모니터에
    // 들어갈 때 옮긴다 — 빠르게 끌면 고양이가 커서보다 한참 뒤라, 커서 기준이면 고양이가 옛 화면에서 사라져 튀었다
    let heldSent: string | null = null;
    const reportHeld = () => {
      const h = ctrl.held, key = h ? `${Math.round(h[0])},${Math.round(h[1])}` : null;
      if (key === heldSent) return;
      heldSent = key;
      void invoke("neko_screen_held", { at: h, late: ctrl.lateMoves }).catch(() => {});
    };
    let monitorsKey = "";
    let monitors: Other[] = []; // setMonitors 에 준 것과 같은 차례(고양이 모니터도 든다)
    const setMonitors = (s: Screens | null) => {
      const own = s?.screens.find((o) => o.id === s.cat), key = JSON.stringify(s?.screens.map((o) => [o.rect, o.layout.ground]));
      if (!s || !own || key === monitorsKey) return;
      monitorsKey = key;
      monitors = s.screens.map((o) => ({ id: o.id, decor: o.decor, rect: rectFrom(own, o) }));
      ctrl.setMonitors(monitors.map((o) => o.rect));
    };
    // 캣타워(neko_perch.rs): 고양이 자리(크게 움직였을 때만)와 올라탄 창 번호를 Rust 에 — 근처면 창을 자주 읽고, 올라탄 창은 따라 읽어 움직이면 같이 태운다
    let catSent: [number, number] | null = null;
    let perchSent: number | null = null;
    let droppedSeen = 0;
    const reportCat = () => {
      const r = ctrl.region, at: [number, number] = [r.x + r.w / 2, r.y + r.h * 0.7];
      const win = ctrl.perch ? Number(ctrl.perch.split(":")[0]) : null, perch = Number.isFinite(win) ? win : null;
      const moved = !catSent || Math.hypot(at[0] - catSent[0], at[1] - catSent[1]) > CAT_AT_STEP;
      if (!moved && perch === perchSent) return;
      if (perch !== perchSent) wake(); // 창에 올라타거나 떨어짐
      // 엔진이 떨어뜨려 창에서 내려왔으면 그 까닭을 같이(Rust 가 로그에) — 제 발로 내려오거나 잡혔으면 없다
      const d = ctrl.dropped, why = perch === null && perchSent !== null && d.n !== droppedSeen ? d.why : null;
      droppedSeen = d.n;
      if (moved) catSent = at;
      perchSent = perch;
      void invoke("neko_screen_cat", { at: moved ? at : null, perch, why }).catch(() => {});
    };
    // 창 탐험(tower)을 할 만한가를 메인 창(감독이 혼자 놀 거리를 고를 때)에 — 바뀔 때만
    let towerSent: boolean | null = null;
    const reportTower = () => {
      const ok = ctrl.towerOk;
      if (ok === towerSent) return;
      towerSent = ok;
      void emitTo("main", "neko-screen-tower", ok).catch(() => {});
    };
    // 커서가 이 화면(고양이 근처)에 있거나 잡혀 있으면 30Hz, 아니면 IDLE_CHECK_MS 로만
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (ctrl.busy !== busy) { busy = ctrl.busy; fps(); }
      reportHeld(); reportCat(); reportTower();
      if (cursor) check(); else { followAway(); closeArch(); }
      timer = setTimeout(tick, held ? HELD_EVERY_MS : cursor ? CHECK_EVERY_MS : IDLE_CHECK_MS);
    };
    timer = setTimeout(tick, CHECK_EVERY_MS);
    const whyTimer = import.meta.env.DEV
      ? setInterval(() => { if (debugOn.current) setTowerWhy(new Map(ctrl.towerWhy().map((w) => [w.win, w] as const))); }, 500)
      : undefined;
    // 입(§7): 최근 CARRY_MAX 개를 macOS 아이콘으로 문다. 아이콘은 경로·크기마다 한 번만 만든다
    let mouth: ShelfItem[] = [];
    const urls = new Map<string, Promise<string | null>>();
    const bitmaps = new Map<string, Promise<ImageBitmap | null>>();
    const keyOf = (it: ShelfItem) => `${it.path}|${it.size}`;
    const urlOf = (it: ShelfItem) => {
      const k = keyOf(it);
      if (!urls.has(k)) urls.set(k, mouthApi.icon(it.path).catch(() => null));
      return urls.get(k)!;
    };
    const bitmapOf = (it: ShelfItem) => {
      const k = keyOf(it);
      if (!bitmaps.has(k)) bitmaps.set(k, urlOf(it).then((u) => (u ? fetch(u).then((r) => r.blob()).then(createImageBitmap) : null)).catch(() => null));
      return bitmaps.get(k)!;
    };
    let syncSeq = 0;
    const syncCarry = async () => {
      const seq = ++syncSeq;
      const list = await mouthApi.list().catch(() => null);
      if (!list || seq !== syncSeq) return;
      mouth = list;
      if (!list.length) closeArch();
      list.slice(0, ARCH_MAX).forEach(urlOf); // 아치 아이콘을 미리 — 처음 펼 때 아이콘 만드느라 늦지 않게
      const top = list.slice(0, CARRY_MAX);
      const imgs = await Promise.all(top.map(bitmapOf));
      if (seq !== syncSeq) return;
      // 오래된 것부터 넣어야 가장 최근 것이 맨 위에 그려진다. 순서가 바뀌었으면 파일만 다 빼고 다시 문다(선물 decor: 은 그대로)
      const want = top.map((it, i) => ({ id: FILE + it.name, image: imgs[i] })).filter((w) => w.image).reverse();
      const have = ctrl.carried().filter((c) => c.id.startsWith(FILE)).map((c) => c.id);
      if (have.join("\n") === want.map((w) => w.id).join("\n")) return;
      have.forEach((id) => ctrl.drop(id));
      if (want.length) ctrl.carry(want.map((w) => ({ id: w.id, kind: "image" as const, image: w.image! })));
    };
    void syncCarry();
    const openArch = async () => {
      const head = eng.head;
      if (!head) return;
      const items = (await Promise.all(mouth.slice(0, ARCH_MAX).map(async (it) => ({ name: it.name, path: it.path, dir: it.dir, icon: (await urlOf(it)) ?? "" }))))
        .filter((it) => it.icon);
      if (!items.length || fileDrag) return;
      archOn = true;
      awaySince = 0;
      setArch({ items });
    };
    // 아치에서 끌어내기: Rust 가 입 안 이름으로 끌기를 열고, 끄는 동안 클릭을 흘리고(아래 Finder 에 놓이게), 놓았으면 꺼낸다.
    // 실패는 Rust 가 로그에 남긴다
    dragOutRef.current = (item) => {
      closeArch();
      void invoke("neko_screen_drag_out", { name: item.name }).catch(() => {});
    };
    // 끝을 넘었다 — 커서가 아직 그쪽이면 Rust 가 창을 옮긴다(neko-screen-moved). 그새 돌아왔으면 걸어 들어온다
    const offMenu = ctrl.on("decorMenu", setMenu);
    // 고양이 우클릭: 마당에선 엔진이 선물만 메뉴를 띄우고(기본 메뉴를 막음) 고양이엔 안 띄운다
    const onContext = (e: MouseEvent) => {
      if (e.defaultPrevented || !ctrl.hit(e.clientX, e.clientY)) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener("contextmenu", onContext);
    // 누른 채 움직이는 동안은 쓰다듬기가 아니다(선물을 끌어 고양이 위를 비빔). 고양이 잡기는 grab·drop 이 따로 막는다
    const onPress = (e: PointerEvent) => { if (!isGrabPress(e)) return; pressed = true; petRef.current.setPressed(true); };
    const onRelease = () => { pressed = false; petRef.current.setPressed(false); };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    // 데스크탑(Spaces): 고양이 창은 한 데스크탑에만 있다. 주인이 넘겨 떠나면(false) 고양이는 그 자리에서 제 할 일을 하다 상태대로
    // 알아채고 두리번 뒤 찾으러 온다(seek → Rust 가 창을 지금 데스크탑으로 → arrive). 안 보이는 동안(다른 데스크탑·가려짐)은 타이머로
    // 시간을 흘린다 — 그리는 동안엔 엔진이 아무것도 안 한다
    const unseenTimer = setInterval(() => ctrl.advance(UNSEEN_TICK_MS / 1000), UNSEEN_TICK_MS);
    // 네코 뒤 화면 밝기(0~1, 못 읽으면 null) → 엔진이 그 뒤에 맞춰 색을 바꾼다(setBackdrop). 마당이 안 보이면(잠금·숨김·
    // 다른 데스크탑) 안 읽는다. Rust 도 같은 걸 거른다
    let ownerHere = true;
    let reading = false;
    const setBackdrop = (v: number | null) => (ctrl as NekoController & { setBackdrop?(b: number | null): void }).setBackdrop?.(v);
    const backdropTimer = setInterval(() => {
      if (reading || !active || !ownerHere || document.hidden) return;
      reading = true;
      const { x, y, r } = ctrl.head;
      void invoke<number | null>("neko_screen_backdrop", { at: [x - 2 * r, y - 1.5 * r, 4 * r, 4 * r] })
        .then(setBackdrop, () => setBackdrop(null))
        .finally(() => { reading = false; });
    }, BACKDROP_MS);
    const offSeek = ctrl.on("seek", () => {
      // left·right: 옮겼다 — 그쪽 끝에서 들어온다(떠날 때 본 미끄럼), moved: 옮겼다 — 쪽은 모른다(가까운 끝)
      void invoke<"left" | "right" | "moved" | "here" | "away">("neko_screen_follow")
        .then((r) => {
          if (r === "away") { ctrl.seekFailed(); return; }
          ctrl.setOwner(true);
          ownerHere = true;
          if (r === "here") return; // 그새 주인이 돌아왔다: 그 자리에 그대로
          ctrl.arrive(r === "moved" ? undefined : r);
          wake();
          requestAnimationFrame(() => requestAnimationFrame(() => void invoke("neko_screen_reveal").catch(() => {}))); // 새 자리 그림이 올라온 뒤에
        })
        .catch(() => ctrl.seekFailed());
    });
    const offEdge = ctrl.on("edge", (side) => {
      void invoke<boolean>("neko_screen_cross", { side, fly: ctrl.flyCross === side }) // 날아 돌아가는 중이면 커서와 상관없이 그쪽 모니터로
        .then((moved) => { if (!moved) { outAt = 0; ctrl.setEdges(CLOSED); } })
        .catch(() => ctrl.setEdges(CLOSED));
    });

    // 네코가 갖고 놀던 물건을 끌어 모니터 끝에 걸치거나 넘긴다: 걸친 몫은 그 모니터 선물 창이 그리고, 거기서 놓으면 그 모니터로 옮긴다
    const carry = carryOut<{ item: NonNullable<NekoEvents["decorCarry"]>["item"]; x: number; bottom: number; ring: number }>("neko-decor-carry");
    const offCarry = ctrl.on("decorCarry", (c) => {
      if (!c) { carry.end(); return; }
      const { item, x, bottom, ring } = c;
      carry.show(monitors.filter(({ rect }) => (rect[0] !== 0 || rect[1] !== 0) && reaches(rect, x, bottom, c.w, c.h)), ({ rect }) => ({ item, x: x - rect[0], bottom: bottom - rect[1], ring }));
    });
    const offPutOn = ctrl.on("decorPutOn", ({ id, on, x, y }) => {
      const to = monitors[on];
      if (!to) return;
      void emitTo("main", "neko-screen-put-on", { id, screen: to.id, x, y }).catch(() => {});
      carry.end(to.id);
    });

    const offEngine = FORWARD.map((ev) =>
      ctrl.on(ev, (payload: unknown) => {
        // 잡고 흔드는 건 쓰다듬기가 아니다: 잡힌 동안과 떨어지는 동안(held)은 결을 세지 않는다
        if (ev === "grab") { held = true; petRef.current.setHeld(true); clearTimeout(fallTimer); fps(); }
        if (ev === "drop") fallTimer = setTimeout(() => { held = false; petRef.current.setHeld(false); fps(); }, FALL_MS);
        if (ev === "error") {
          // 엔진이 멈췄다: 클릭을 막은 채 굳지 않게 숨는다
          void invoke("neko_screen_catch", { on: false }).catch(() => {});
          void getCurrentWindow().hide().catch(() => {});
        }
        toMain({ ev, payload: ev === "error" ? String(payload) : payload });
      }),
    );

    // 사진첩(사용자 결정 2026-12-17): 사진 뒤에 깔 화면 색은 찍는 순간 한 번만 읽는다(상시 읽기 아님 — Rust 가 8×5 칸 평균 색만 돌려주고 그림은
    // 안 남긴다). 권한 없음·안 보임·시간 초과·오류면 null — 엔진이 옅은 포인트 색을 깐다. 사진은 늘 찍힌다
    const snapWithBackdrop = async (tag: string) => {
      const at = ctrl.snapRect();
      let bg: SnapBackdrop | null = null;
      if (at) {
        bg = await Promise.race([
          invoke<SnapBackdrop | null>("neko_screen_backdrop_colors", { at: [at.x, at.y, at.w, at.h] }).catch(() => null),
          new Promise<null>((done) => setTimeout(() => done(null), SNAP_BG_MS)),
        ]);
      }
      ctrl.snap(tag, bg);
    };

    // 이 창 앞으로 온 것만 듣는다. 그냥 listen 은 대상이 Any 라 다른 창(다른 모니터 선물 창) 앞 이벤트까지 받는다
    const me = getCurrentWindow();
    // 변신(neko/morph): 메인 창이 '준비됐다'의 답으로 모일지(in) 문으로 나올지(door) 바로 보일지(none) 알린다. 창이 이미 떠
    // 있으면 보이기 전에 arm 이 와서 가려 둔다(다 모인 네코가 번쩍하지 않게)
    const show = (on: boolean) => { canvas.style.opacity = on ? "1" : "0"; };
    let late: ReturnType<typeof setTimeout> | undefined;
    if (yardComing()) { show(false); late = setTimeout(() => show(true), 3000); }
    const offs = [
      me.listen<YardMorph>("neko-screen-morph", ({ payload }) => {
        clearTimeout(late);
        if (payload === "arm") { show(false); late = setTimeout(() => show(true), 3000); return; }
        if (payload === "none") { show(true); return; }
        // 문 너머에 선 것을 그린 뒤에 보인다: 캔버스에는 아직 옛 그림(문 없이 서 있는 네코)이 있다
        if (payload === "door") { ctrl.enterFrom("left"); late = setTimeout(() => show(true), 300); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(late); show(true); })); return; }
        if (payload === "in") ctrl.comeBack();
        // 나갈 때는 여기서도 먼저 마법을 건다: 마법 놀이(고깔모자·별 지팡이)로 앉아 휘두른 다음 흩어진다
        if (payload === "out") ctrl.act("magic");
        void new Promise((ok) => setTimeout(ok, payload === "out" ? CAST_MS : 0)).then(() => playYardMorph(canvas, () => ctrl.region, payload, BURST_MS)).then(() => { if (payload !== "out") return; clearTimeout(late); late = setTimeout(() => show(true), 3000); /* 창은 숨겨질 뿐이라, 다음에 아무 말 없이 다시 떠도 네코가 보이게 */ ctrl.act(null); void emitTo("main", "neko-screen-morphed").catch(() => {}); });
      }),
      me.listen<NekoCmd>("neko-cmd", ({ payload: { m, args } }) => {
        const fn = (ctrl as unknown as Record<string, unknown>)[m];
        if (LOCAL_ONLY.has(m) || typeof fn !== "function") return;
        if (m === "snap") { void snapWithBackdrop(String(args[0])); return; } // 사진: 찍는 순간 한 번 뒤 화면 색을 읽어 같이 넘긴다
        (fn as (...a: unknown[]) => unknown).apply(ctrl, args);
        if (m === "setMood") { mood = args[0] as NekoMood; fps(); }
        if (m === "setPose") { pose = args[0] as NekoPose; fps(); }
        if (m === "act") wake();
      }),
      me.listen<[number, number] | null>("neko-screen-cursor", ({ payload }) => {
        const prev = cursor;
        cursor = payload;
        check();
        // 고양이 몸 위일 때만(마당 선물 위는 아니다). 누른 채(선물 끌기)면 hook 이 거른다
        if (over === "cat" && prev && payload) petRef.current.onBodyMove(payload[0] - prev[0], payload[1] - prev[1], payload);
        else petRef.current.onBodyLeave();
      }),
      // 파일을 끄는 중이면 커서 자리(창 좌표), 끝나면 null — 고양이가 커서 쪽으로 오고 입 가까이면 입을 벌린다
      me.listen<[number, number] | null>("neko-screen-file-drag", ({ payload }) => {
        fileDrag = payload;
        eng.fileDrag?.(payload);
        if (payload) { closeArch(); wake(); }
        check();
      }),
      // 몸·입에 놓았다(받는 자리에서만 클릭을 받으니 거기서만 온다). 넣기는 Rust 가 놓기 이벤트의 경로로 한다(웹뷰는 경로를
      // 넘기지 않는다) — 입은 mouth-changed 로 맞춰지고, 2GB 넘는 등 못 넣으면 neko-screen-drop-refused 로 고개를 돌린다
      getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type !== "drop") return;
        fileDrag = null;
        eng.fileDrag?.(null);
      }),
      // 못 넣었다(디스크·2GB 넘음 — 까닭은 Rust 가 로그에): 끄기를 끝내고 토라진다(sulk). 놓기 이벤트보다 먼저 올 수 있다
      me.listen<string>("neko-screen-drop-refused", () => {
        fileDrag = null;
        eng.fileDrag?.(null);
        ctrl.react("sulk");
      }),
      listen("mouth-changed", () => void syncCarry()),
      me.listen<boolean>("neko-screen-active", ({ payload }) => {
        active = payload;
        if (active) ctrl.resume();
        else { ctrl.pause(); cursor = null; check(); }
      }),
      me.listen<Layout>("neko-screen-layout", ({ payload }) => ctrl.setGround(payload.ground)),
      // 데스크탑(Spaces)을 넘겼다(Rust 가 NSWorkspace 알림으로): 주인이 고양이 데스크탑에 있나
      me.listen<boolean>("neko-screen-space", ({ payload }) => { ownerHere = payload; ctrl.setOwner(payload); }),
      // 빠른 질문으로 네코를 불렀다: 다른 데스크탑에 남아 있으면 들린다
      me.listen("neko-screen-call", () => ctrl.call()),
      me.listen<Side | null>("neko-screen-away", ({ payload }) => {
        away = payload;
        if (!away && outAt) { outAt = 0; ctrl.setEdges(CLOSED); }
      }),
      // 창이 다른 모니터로 옮겨졌다(숨긴 채). 세계를 옮기면 엔진이 바로 한 번 그린다 — 다음 프레임에 보인다
      me.listen<Moved>("neko-screen-moved", ({ payload: { layout, shift, monitors } }) => {
        // 새 바닥은 shiftWorld 에 같이 — setGround 를 따로 부르면 dy 에 든 바닥 차이만큼 세계를 한 번 더 옮겨 움찔·튀었다
        ctrl.shiftWorld(shift[0], shift[1], layout.ground);
        ctrl.setMonitors(monitors);
        ctrl.setEdges(CLOSED);
        away = null;
        outAt = 0;
        cursor = null;
        // 보이기 전에 알린 목덜미는 Rust 가 버린다 — 손이 멈춰 있어도 보인 뒤 한 번 더 알리게
        // 두 프레임 뒤에 보인다(첫 화면과 같이): 한 프레임 뒤면 새 자리를 그린 화면이 아직 안 올라와, 옮긴 창에 옛 그림(옛 모니터 끝에 있던 고양이)이
        // 반대쪽 끝에 한 번 비쳤다(사용자 2026-12-16 — 창 넘어갈 때 반대쪽에서 네코가 튄다)
        requestAnimationFrame(() => requestAnimationFrame(() => void invoke("neko_screen_reveal").then(() => { heldSent = null; }).catch(() => {})));
      }),
      // 모니터를 꽂거나 뺐다. 창을 옮길 땐 neko-screen-moved 가 준 목록을 쓴다 — 이 알림은 조금 늦게 와 옛 모니터 기준일 수 있다
      me.listen<Screens>("neko-screens", ({ payload }) => setMonitors(payload)),
      // 캣타워 발판·벽(Rust, 바뀔 때만. partial 이면 그 창 것만)
      me.listen<Perches>("neko-screen-perches", ({ payload }) => {
        ctrl.setPerches(payload);
        if (import.meta.env.DEV && debugOn.current) setDebug((d) => {
          if (!d) return d;
          const keep = <T extends { win: number }>(a: T[], b: T[]) => (payload.partial === undefined ? b : [...a.filter((o) => o.win !== payload.partial), ...b]);
          return { wins: d.wins, p: { tops: keep(d.p.tops, payload.tops), walls: keep(d.p.walls, payload.walls) } };
        });
      }),
      ...(import.meta.env.DEV
        ? [me.listen<PerchDebugFrame | null>("neko-screen-perch-debug", ({ payload }) => {
          debugOn.current = !!payload;
          setDebug(payload ? { wins: payload.wins, p: payload.perches } : null);
          if (!payload) setTowerWhy(new Map());
        })]
        : []),
      me.listen<number>("neko-screen-scale", ({ payload }) => ctrl.setScale(payload)),
      me.listen<number>("neko-screen-fps", ({ payload }) => { maxFps = payload; fps(); }),
      me.listen("neko-screen-ping", () => { towerSent = null; void emitTo("main", "neko-screen-ready").catch(() => {}); }),
      me.listen("neko-screen-press-out", () => { setMenu(null); closeArch(); }), // 다른 데를 눌렀다
      // 주변 살피기(neko.look, 메인 창): 고양이 자리·화면 크기·올라앉은 창 번호만 돌려준다(창 이름·내용은 안 다룬다)
      me.listen("neko-look-ask", () => {
        const r = ctrl.region, win = ctrl.perch ? Number(ctrl.perch.split(":")[0]) : null;
        void emitTo("main", "neko-look", { cat: [r.x + r.w / 2, r.y + r.h * 0.7], w: innerWidth, h: innerHeight, perch: Number.isFinite(win) ? win : null }).catch(() => {});
      }),
    ];
    void invoke<Screens | null>("neko_screen_screens").then(setMonitors).catch(() => {});
    void invoke<Layout | null>("neko_screen_layout").then((l) => { if (l) ctrl.setGround(l.ground); }).catch(() => {});
    void invoke<Perches | null>("neko_screen_perches").then((p) => { if (p) ctrl.setPerches(p); }).catch(() => {});
    // 준비됐다 — 메인 창이 대리를 세우고 감독이 계획을 처음부터 보낸다
    void Promise.all(offs).then(() => emitTo("main", "neko-screen-ready")).catch(() => {});
    // 첫 화면을 그렸다 — 투명도 0 으로 만든 창을 보인다(그리기 전 한 프레임이 모니터를 덮지 않게, 안 부르면 Rust 가 조금 뒤 보인다)
    requestAnimationFrame(() => requestAnimationFrame(() => void invoke("neko_screen_reveal").catch(() => {})));

    return () => {
      clearTimeout(timer);
      clearTimeout(late);
      clearTimeout(wakeTimer);
      clearInterval(whyTimer);
      clearTimeout(fallTimer);
      clearInterval(unseenTimer);
      clearInterval(backdropTimer);
      offSeek();
      offEdge();
      offMenu();
      window.removeEventListener("contextmenu", onContext);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
      offEngine.forEach((off) => off());
      offCarry(); offPutOn(); carry.end();
      offs.forEach((p) => void p.then((off) => off()).catch(() => {}));
      ctrl.destroy();
      ctrlRef.current = null;
    };
  }, []);

  return (
    <>
      {import.meta.env.DEV && debug && (
        <svg className="neko-screen__perch-debug" aria-hidden="true">
          {debug.wins.map((w) => (
            <g key={w.win}>
              <rect x={w.rect[0]} y={w.rect[1]} width={w.rect[2]} height={w.rect[3]} fill="none" stroke={w.why ? "#e5484d" : "#8b8d98"} strokeDasharray="6 4" />
              <text x={w.rect[0] + 4} y={w.rect[1] + 14} fill={w.why ? "#e5484d" : "#8b8d98"} fontSize="11">{`${w.owner} #${w.win} L${w.layer}${w.why ? ` — ${w.why}` : ""}`}</text>
              {towerWhy.get(w.win) && (
                <text x={w.rect[0] + 4} y={w.rect[1] + 28} fill={towerWhy.get(w.win)!.ok ? "#30a46c" : "#f76b15"} fontSize="11">{`탐험: ${towerWhy.get(w.win)!.why}`}</text>
              )}
            </g>
          ))}
          {debug.p.tops.map((t) => <line key={t.id} x1={t.x0} x2={t.x1} y1={t.y} y2={t.y} stroke="#30a46c" strokeWidth="3" />)}
          {debug.p.walls.map((w) => <line key={w.id} x1={w.x} x2={w.x} y1={w.y0} y2={w.y1} stroke="#0090ff" strokeWidth="3" />)}
          {debug.p.bottoms?.map((b) => <line key={b.id} x1={b.x0} x2={b.x1} y1={b.y} y2={b.y} stroke="#f76b15" strokeWidth="3" />)}
        </svg>
      )}
      <canvas ref={canvasRef} className="neko-screen__canvas" tabIndex={-1} aria-hidden="true" />
      {arch && (
        <NekoFileArch
          items={arch.items}
          getHead={() => ctrlRef.current?.head}
          closing={!!arch.closing}
          onClosed={() => setArch((a) => (a?.closing ? null : a))}
          onDragOut={(item) => dragOutRef.current(item)}
        />
      )}
      {shownSays && <NekoSays text={shownSays} leaving={saysLeaving} mode="stage" fixed head={() => ctrlRef.current?.head} />}
      {shownMenu && !shownMenu.id && (
        <CatMenu ref={menuRef as RefObject<HTMLDivElement | null>} at="screen" pixel={pixelOn} leaving={menuLeaving} fixed x={shownMenu.x} y={shownMenu.y}
          onPick={(p) => { setMenu(null); void emitTo("main", "neko-cat-menu", p).catch(() => {}); }}
          onHide={() => { setMenu(null); void invoke("neko_screen_hide").catch(() => {}); }} />
      )}
      {shownMenu?.id && (
        <button
          ref={menuRef as RefObject<HTMLButtonElement | null>}
          type="button"
          className={`neko-screen__tidy${menuLeaving ? " ui-leaving" : ""}`}
          style={{ left: shownMenu.x + 2, top: Math.max(2, shownMenu.y - 4) }}
          onClick={() => {
            void emitTo("main", "neko-screen-put", shownMenu.id).catch(() => {});
            setMenu(null);
          }}
        >
          정리
        </button>
      )}
    </>
  );
}
