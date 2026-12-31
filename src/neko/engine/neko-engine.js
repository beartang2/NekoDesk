// @ts-nocheck
/* eslint-disable */
/**
 * 말랑 네코 엔진 — docs/neko/maltang-neko-v26.html(아티팩트 v26)의 스크립트를 모듈로 감싼 것.
 *
 * 그리는 코드(뼈대·무늬·꼬리·활동·꼬리 언어)는 시안과 같다. 바꾼 것은 바깥쪽뿐이다:
 *  - IIFE → createNeko(canvas, options) 가 컨트롤러를 돌려준다(전역 window.__neko 없음)
 *  - 시안의 조절 칩·버튼 배선 → 컨트롤러 메서드(setAppearance·setMood·setPose·act·tail·react …)
 *  - 테마는 CSS 변수 대신 options.dark / setTheme, 기본은 투명 배경(패널 위에 바닥선·그림자만)
 *  - 크기는 무대 높이로(scaleMode "height"), DPR 은 2 까지
 *  - 고양이 주변 글자 효과 없음(탁·꾹·깍깍·골골·톡·냠·!·머쓱·z·냥!). 꼬리 '탁'은 먼지 점, 쓰다듬기 하트는 도형
 *  - 탭 = 쓰다듬기, 두 번 탭 = '냥' 점프, 끌기 = 목덜미 잡기. 마우스는 캔버스 안에서만 본다
 *  - 숨김·일시정지 때 멈춤, 프레임 제한(setMaxFps), 엔진 예외는 멈추고 "error" 이벤트
 * 설계: docs/neko-v26-integration.md
 */
import { validateShape, shapeBounds, drawShape, edgeBlur, setShapeAccent, hasMotion, DEFAULT_SHAPE, setShapePixel, setShapeStepped } from "./gift-shape.js";
import { motionOf, stir } from "./stir.js";
import { MIX, mixable, mergePose } from "./activity-mix.js";
import * as DD from "./decor-draw.js";
import * as FA from "./furniture-art.js";
import * as DR from "./dream-art.js";
import { roomWindows, WINDOW_PAD } from "./room-window.js";
import { WEAR_SLOTS, GARMENT_SLOTS, WEAR_TAIL_AT, neckLift, wearBox, wearFrame, wearTexBox } from "./wear-frame.js";
import { composeGarment, cutOf } from "./wear-cut.js";
import { COATS, EYES, INK, WHITE, coatOf, eyeOf, hex2rgb, hueSatOf, mixc, wizardTone } from "./coat-colors.js";
import { HYSTERESIS, isBright, luminance, visibleAccent } from "./tone.js";
import { THROW_BACK_V, RIDES, pickRide, pickLand, shouldOpen, steer, makeRope, stepRope, pushApart, stepSwing, hookPath, stepHang, lob, aimShot, HOOK, canopyRest, stepCanopy, stepWing, makeWing, WING_WIDTH, wingFeathers } from "./fly-rig.js";
import * as WP from "./weather-play.js";
import { SNOW_R, stackYs } from "./snowman.js";
import { paintBackdrop } from "./backdrop-grid.js";
import { boxOf, pointIn } from "./local-box.js";
import { carryTo, otherAt, slipStep } from "./carry.js";
import { isGrabPress } from "./press.js";
import { Doorway } from "./doorway.js";
import { actingOf } from "./act-pose.js";
import { DOOR_HIGH } from "./cat-door-art.js";
import { voxelStage } from "./stage-scale.js";
import { edgeAt, eyeShapeOf, lidDrop, lidRest, tailLen } from "./eye-shape.js";
import { Lean, biteAt, rodTip, setDepth, stepString } from "./wand.js";
import { pixelate, pixelCell, pixelFine, pixelInner, pixelTiny, eyeSliver, PIXEL_DOTS, PIXEL_LOOK } from "./pixelate.js";

export function createNeko(canvas, options = {}) { // ES 모듈이라 이미 strict
  /* ============================================================
     말랑 네코 — 부위별 2D 리그(몸통·머리·귀·다리 4개 IK·꼬리 사슬) 위에
     테두리 없는 한 덩어리 그림 + 몸통 외곽 출렁임(2차 운동)을 얹었다.
     좌표는 CSS px. 캐릭터 로컬 좌표는 오른쪽을 보는 기준이고 S 배율 전 단위.
     ============================================================ */
  let ctx = canvas.getContext("2d"); // 겹을 숨은 캔버스에 그리는 동안만 다른 문맥
  // 픽셀 모드: 숨은 캔버스에 그리는 동안의 배율(PQ)·밀림(PXO, 기기 px)·표시(PIXDRAW). 평소엔 1·0·false 라 아무것도 안 바뀐다
  let PQ = 1, PIXDRAW = false;
  let fineBox = null; // 이번 겹에 그린 이젤의 종이(세계 좌표) — 속을 가장 잔 칸으로 찍을 자리
  const PXO = [0, 0];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const NO_ADD = Object.freeze({});
  /** 곁들임이 더하는 차이(활동 겹치기, docs/neko-activity-mix.md §1.6). 엔진이 값을 다 정한 뒤 더한다 */
  const addOf = (k) => (cat.actP && cat.actP.add && cat.actP.add[k]) || 0;
  // 앱에선 패널 배경 위에 투명하게 그린다(바닥선·그림자만). 시안처럼 무대 배경을 그리려면 transparent: false
  // 화면 모드(docs/neko-screen-mode.md §2·§9): 세계는 창 전체, 캔버스는 고양이 둘레만 덮고 고양이를 따라간다.
  // 앱 안의 네코(사이드바·채팅 바 아래)는 이 옵션 없이 예전 그대로다.
  const WORLD = !!options.world;
  const STILL = !!options.still; // 정지 그림을 찍는 엔진: 떠다니는 음표를 안 띄운다(잘라 낼 때 그림에 섞인다)
  const FLAT_LIDS = !!options.flatLids; // 눈꺼풀 선을 완만하게: 그림을 밖에서 도트로 줄일 때(스프라이트 뽑기) — 픽셀 모드가 그릴 때와 같은 눈
  const WHISKERS = options.whiskers !== false; // 실루엣을 뜨는 엔진(머릿속 그림)은 수염을 뺀다 — 가는 선이 모양에 점점이 낀다
  const FLY = options.fly !== false; // false(폰): 탈것을 안 편다 — 높은 데서 놓으면 그냥 떨어지고 던져도 날기 전 던지기 그대로
  const DESKTOP = WORLD || options.transparent !== false;
  // 크기: "height" 면 무대 높이로(앱 패널), "stage" 면 시안 공식(폭·높이 중 작은 쪽)
  const SCALE_MODE = options.scaleMode || "height";
  const MAX_DPR = options.maxDpr || 2;
  // E2: 크기를 높이에서 정하지 않고 고정(화면 모드의 크기 슬라이더). null 이면 예전처럼 무대 크기로
  let FIXED_S = Number.isFinite(options.scale) ? Math.min(1.4, Math.max(0.35, options.scale)) : null;
  // E3: 바닥(세계 좌표). 화면 모드에선 visibleFrame 바닥(Dock 위). null 이면 무대 아래쪽
  let GROUND_Y = null;
  // 그리는 영역(세계 좌표). 앱 안에선 무대 전체, 화면 모드에선 고양이 둘레 600×440 단위
  const REGION = [600, 440];
  const REGION_FLOOR = 32, REGION_HEAD = 150; // 마당 영역: 아래 끝이 바닥 밑에 남기는 여유(S) · 고양이 위로 항상 남기는 높이(S) — placeRegion
  let RX = 0, RY = 0, RW = 0, RH = 0;
  // 컨트롤러 이벤트: pet · nyang · grab · drop · activity · label · annoyed
  const listeners = new Map();
  const emit = (ev, p) => { const s = listeners.get(ev); if (s) for (const fn of [...s]) { try { fn(p); } catch (err) { console.error(err); } } };

  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const sstep = (a, b, x) => smooth((x - a) / (b - a));
  const rand = (a, b) => a + Math.random() * (b - a);
  const rotv = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  const hash = (i) => { const h = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return h - Math.floor(h); };

  class Spring {
    constructor(x = 0) { this.x = x; this.v = 0; }
    step(t, k, c, dt) { this.v += (-k * (this.x - t) - c * this.v) * dt; this.x += this.v * dt; return this.x; }
    set(x) { this.x = x; this.v = 0; }
  }
  class Spring2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; this.vx = 0; this.vy = 0; }
    step(tx, ty, k, c, dt) {
      this.vx += (-k * (this.x - tx) - c * this.vx) * dt; this.vy += (-k * (this.y - ty) - c * this.vy) * dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
    }
    set(x, y) { this.x = x; this.y = y; this.vx = 0; this.vy = 0; }
  }
  // 목표가 움직이는 속도를 기준으로 감쇠 → 등속으로 따라갈 땐 뒤처지지 않고, 가감속에만 출렁인다
  function follow(sp, tx, ty, ptx, pty, k, d, dt) {
    const tvx = clamp((tx - ptx) / dt, -9000, 9000), tvy = clamp((ty - pty) / dt, -9000, 9000);
    sp.vx += (-k * (sp.x - tx) - d * (sp.vx - tvx)) * dt;
    sp.vy += (-k * (sp.y - ty) - d * (sp.vy - tvy)) * dt;
    sp.x += sp.vx * dt; sp.y += sp.vy * dt;
  }

  /* ---------- 생김새 선택지 ---------- */
  const WHISKER_LIGHT = "#a5a0ad"; // 어두운 얼굴 위의 수염: 검은 털 위에서도, 밝은·어두운 배경에서도 읽히는 조금 밝은 회색
  const WHISKER = "#76727e"; // 수염: 털 색과 상관없이 같은 회색(밝은 털·어두운 털·밝은/어두운 배경 어디서나 보이는 중간 회색)
  // 무늬는 실제 고양이처럼 겹칠 수 있다 (예: 줄무늬 + 흰 반점 = 고등어 턱시도)
  const PATTERNS = { white: "흰 반점", calico: "삼색", tabby: "줄무늬", point: "포인트" };
  const FURS = { short: "단모", medium: "중모", long: "장모" };
  // 귀: 귀 로컬 좌표(오른쪽 귀 기준) 밑변 두 점·끝점, round = 끝을 얼마나 둥글릴지(작을수록 둥글다)
  const EAR_SHAPES = {
    pointy: { name: "뾰족", b1: [10, -24], tip: [28, -46], b2: [31, -9], round: 0.8 },
    round: { name: "짧은 귀", b1: [9, -24], tip: [27, -40], b2: [31, -9], round: 0.45 },
    fold: { name: "접힌 귀", b1: [12, -24], tip: [29, -31], b2: [30, -14], round: 0.5 },
  };
  // 꼬리: 굵기(뿌리→끝), 보이는 마디 비율, 끝을 얼마나 가늘게 모을지(taper)
  const TAIL_SHAPES = {
    long: { name: "길쭉", r0: 5.6, r1: 5.6, show: 1, taper: 0 }, // 끝까지 같은 굵기, 끝은 둥글게
    fluffy: { name: "복슬", r0: 9.2, r1: 6.6, show: 1, taper: 0.3 },
    bob: { name: "짧은 꼬리", r0: 7.6, r1: 7.6, show: 0.3, taper: 0 },
  };
  const MOODS = { idle: "기본", happy: "행복", sleepy: "졸림", curious: "궁금" };
  /**
   * 기분(setFeeling): 행동은 그대로 두고 같은 행동의 몸짓만 바꾼다. 값은 평소(calm)에 얹는 만큼이다.
   *   tail·curl 서거나 걸을 때 꼬리 높이·말림(도, 클수록 위)   sway·quick 꼬리 흔드는 크기·빠르기(배)
   *   ear 귀를 뒤로 젖히는 만큼(음수는 앞으로 쫑긋)   lid 눈꺼풀을 이만큼은 내린다   pupil 눈동자 크기(배)
   *   tilt 고개(양수는 숙임)   low 몸을 낮추는 만큼   walk 걸음 속도(배)
   *   near 마우스를 따라갈 때 출발·멈춤 거리(배 — 작으면 가까이서도 다가오고, 크면 멀찍이 선다)
   *   jump·roam 쉬다가 뛰기·걷기를 고르는 비율(나머지는 그 자리에)   rest 쉬는 길이(배)
   * mood(행복·졸림·궁금)·활동·곁들임이 있으면 그쪽이 먼저다(feelStep 이 평소로 돌려놓는다). 꼬리 신호(react)·짜증이 나온 동안도 몸은 그쪽 것만 보인다(feelShows).
   * 삐짐(sulky)은 평소 몸짓만 — 구석에 가기·숨기·고개 돌리기는 감독의 삐짐(setSulk)이 한다
   */
  const FEELINGS = {
    calm:    { tail: 0,   curl: 0,  sway: 1,    quick: 1,   ear: 0,     lid: 0,    pupil: 1,    tilt: 0,     low: 0,   walk: 1,    near: 1,    jump: 0.2,  roam: 0.7,  rest: 1, cross: 0 },
    content: { tail: 8,   curl: 1,  sway: 0.8,  quick: 0.7, ear: 0.04,  lid: 0.24, pupil: 1,    tilt: 0,     low: 0,   walk: 0.88, near: 1,    jump: 0.08, roam: 0.5,  rest: 1.5, cross: 0 },
    excited: { tail: 52,  curl: -1, sway: 1.5,  quick: 2,   ear: -0.13, lid: 0,    pupil: 1.12, tilt: -0.06, low: 0,   walk: 1.3,  near: 0.85, jump: 0.42, roam: 0.55, rest: 0.55, cross: 0 },
    lonely:  { tail: -30, curl: -2, sway: 0.45, quick: 0.6, ear: 0.17,  lid: 0.2,  pupil: 1,    tilt: 0.11,  low: 1.5, walk: 0.8,  near: 0.65, jump: 0.04, roam: 0.8,  rest: 0.9, cross: 0 },
    sulky:   { tail: -16, curl: 0,  sway: 1.6,  quick: 2.3, ear: 0.3,   lid: 0.34, pupil: 0.92, tilt: -0.07, low: 0,   walk: 0.85, near: 2.2,  jump: 0.02, roam: 0.3,  rest: 1.8, cross: 1 },
    timid:   { tail: -60, curl: -6, sway: 0.15, quick: 1,   ear: 0.36,  lid: 0,    pupil: 1.15, tilt: 0.12,  low: 3.5, walk: 0.75, near: 1.9,  jump: 0.03, roam: 0.35, rest: 1.5, cross: 0 },
  };
  let feeling = "calm";
  /** 지금 몸에 드러난 기분(FEELINGS 값 사이를 천천히 옮겨 간다 — 기분이 바뀌어도 표정·꼬리가 툭 바뀌지 않게) */
  const feel = { ...FEELINGS.calm };
  const POSES = { stand: "서기", sit: "앉기", loaf: "식빵", lie: "누워 자기" };
  // 체형: 몸통 가로(bx)·세로(by) 배율, 다리 굵기(legR), 목 굵기(neck), 다리 뿌리 자리(hipDx 앞뒤 끝 쪽으로·hipDy 배 쪽으로).
  // 다리 뿌리는 몸통 가운데가 아니라 배 선 가까이, 앞다리는 가슴 밑·뒷다리는 엉덩이 쪽에. 몸이 클수록 더 그쪽으로
  const BUILDS = {
    slim: { name: "날씬", bx: 0.93, by: 0.77, legR: 0.84, neck: 0.85, hipDx: 2, hipDy: 4 },
    normal: { name: "보통", bx: 0.97, by: 0.88, legR: 0.92, neck: 0.93, hipDx: 3, hipDy: 6 },
    chubby: { name: "통통", bx: 1, by: 1, legR: 1, neck: 1, hipDx: 5, hipDy: 8 },
  };
  // 다리 길이: 전체 길이(len, 처음 통통 다리 = 1)와 윗마디가 차지하는 몫(뒷다리 hind·앞다리 front).
  // 짧으면 아랫마디가 뭉툭하게 짧고, 길면 아랫마디가 길어 늘씬하다
  const LEG_LENS = {
    short: { name: "짧게", len: 0.85, hind: 0.58, front: 0.44 },
    normal: { name: "보통", len: 1.15, hind: 0.508, front: 0.357 },
    long: { name: "길게", len: 1.42, hind: 0.46, front: 0.32 },
  };
  const FO = 3; // 얼굴을 바라보는 쪽으로 살짝 치우침 (3/4 느낌)

  /* ---------- 무대 ---------- */
  // floorY = 고양이가 선 바닥(창 윗변에 올라앉았으면 그 윗변), BASE_Y = 화면 바닥(마당 선물·화면 끝 벽 타기의 기준)
  let W = 0, H = 0, DPR = 1, S = 1, floorY = 0, BASE_Y = 0, time = 0;
  let GU = 1; // 화면 캔버스 한 CSS px 당 칸(그림 자리를 칸에 맞출 때)
  const theme = {};
  const THEMES = {
    light: { "stage-hi": "#ffffff", "stage-lo": "#ece8e2", floor: "#dfd9d0", accent: "#6a4fd3", fg: "#25222b", rig: "#2f86b8", shadow: "rgba(20, 14, 24, 0.18)" },
    dark: { "stage-hi": "#7a7483", "stage-lo": "#2a2731", floor: "#221f28", accent: "#a78bfa", fg: "#ece9f3", rig: "#72c6ef", shadow: "rgba(0, 0, 0, 0.32)" },
  };
  let themeDark = options.dark !== false;
  let accentCol = null; // 고른 포인트 색(설정 › 포인트 색상 — setTheme accent = --accent-base). 있으면 테마 강조색을 덮어 소품·반짝이·음표가 따른다
  // 네코 뒤 바탕(사용자 2026-12-16): setBackdrop 밝기(0~1, capture.rs 의 화면 흑백 잣대). null 이면 앱 테마의 바탕으로 본다
  let backdrop = null, backBright = false, fade = null, tone = 0; // tone: 아우라 톤 -1 짙게 쪽 · 0 섞지 않음(모름) · +1 밝게 쪽
  let shiftDir = 0; // 바탕에 맞춰 고른 색을 옮긴 방향(-1 짙게·1 밝게·0 안 옮김) — 바탕이 흔들려도 반대쪽이 뚜렷이 낫지 않으면 지킨다(tone.js)
  /* 아우라(사용자 2026-12-15): 고양이 둘레 아주 옅은 포인트 색 빛 — 털이 바탕과 비슷해도 경계가 겨우 갈린다(선 없이, '선택된' 느낌이 안 나게).
     캔버스에 CSS drop-shadow 를 건다: 합성 때 GPU 가 흐린다(캔버스 그림·shadowBlur 는 그대로). 마당은 뒤(배경화면·다른 창)를 모르니 늘 아주 옅게
     (반경 5·0.22 — 나비·풍선·효과에도 같이 둘린다), 방·거실·폰은 호스트가 벽과의 대비로 잰 세기(setAura 0..1 → 반경 5~6·투명도 0~0.36, 0 이면 안 건다) */
  let auraK = 0, auraSet = ""; // auraSet: 엔진이 마지막으로 건 filter — 안 건 filter(호스트 것: 부팅 네코 테두리 nekoRim)는 안 지운다
  function applyAura() {
    const [r, a] = WORLD ? [5, 0.22] : [5 + auraK, 0.36 * auraK];
    let c = hex2rgb(/^#[0-9a-f]{6}$/i.test(theme.accent || "") ? theme.accent : "#e8618c");
    // 바탕을 알면 빛 색은 바탕의 반대 톤(밝은 바탕엔 조금 짙게, 어두운 바탕엔 밝게) — 세기·반경은 그대로
    if (tone) c = mixc(c, tone < 0 ? [40, 30, 50] : [255, 255, 255], tone < 0 ? -tone * 0.25 : tone * 0.4).map(Math.round);
    const f = a >= 0.01 ? `drop-shadow(0 0 ${(r * clamp(S || 1, 0.6, 1.4)).toFixed(1)}px rgba(${c.join(", ")}, ${a.toFixed(3)}))` : "";
    if (f !== auraSet) canvas.style.filter = auraSet = f;
  }
  const toneOf = () => (backdrop == null ? 0 : backBright ? -1 : 1);
  /** 네코 뒤가 어두운 쪽인가(모르면 앱 테마) — 비눗방울 막·물방울·반짝이가 이걸 따른다 */
  const darkBehind = () => (backdrop == null ? themeDark : !backBright);
  function readTheme() { Object.assign(theme, THEMES[themeDark ? "dark" : "light"]); fade = null; tone = toneOf(); if (accentCol) theme.accent = propAccent(); }
  /** 지금 바탕에서 쓸 포인트 색: 고른 색이 바탕과 갈리면 그대로, 아니면 경계가 보일 만큼만 덜 바뀌는 쪽으로 옮긴다(tone.js).
      바탕을 모르면 앱 테마의 바탕 밝기(그때 고른 방향은 짐작이라 안 지킨다) */
  function propAccent() {
    const to = visibleAccent(accentCol, backdrop ?? (themeDark ? 0.15 : 0.93), backdrop == null ? !themeDark : backBright, backdrop == null ? 0 : shiftDir);
    shiftDir = backdrop == null ? 0 : Math.sign(luminance(to) - luminance(accentCol));
    return to;
  }
  /** 네코 뒤 바탕 밝기(0~1, null = 모름). 자잘한 흔들림은 무시하고(HYSTERESIS), 소품 색·아우라 톤은 0.4초에 걸쳐 물든다(움직임 줄이기면 바로) */
  function setBackdrop(v) {
    v = Number.isFinite(v) ? clamp(v, 0, 1) : null;
    // 자잘해도 밝고 어두운 쪽이 바뀌면 받는다(0.45 어두움 → 0.48 은 3% 지만 넘었다)
    if (v === backdrop || (v != null && backdrop != null && Math.abs(v - backdrop) < HYSTERESIS && isBright(v, backBright) === backBright)) return;
    if (v != null) backBright = isBright(v, backdrop == null ? undefined : backBright);
    backdrop = v;
    const to = accentCol ? propAccent() : theme.accent, toTone = toneOf();
    if (to === (fade ? fade.to : theme.accent) && toTone === (fade ? fade.toTone : tone)) return;
    if (reduced.matches) { theme.accent = to; tone = toTone; fade = null; applyAura(); }
    else fade = { from: theme.accent, to, tone, toTone, t: 0 };
  }
  /** 물들이기 — 8단으로 나눠(방울 막처럼 색으로 구운 것이 단마다만 다시 굽게) */
  function fadeStep(dt) {
    const f = fade;
    if (!f) return;
    f.t += dt;
    const k = Math.min(1, Math.ceil((f.t / 0.4) * 8) / 8);
    const hex = k < 1 ? "#" + mixc(hex2rgb(f.from), hex2rgb(f.to), k).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("") : f.to;
    const t = lerp(f.tone, f.toTone, k);
    if (k === 1) fade = null;
    if (hex !== theme.accent || t !== tone) { theme.accent = hex; tone = t; applyAura(); }
  }
  /** 포인트 색 계열: k > 0 은 흰색 쪽(옅게), k < 0 은 먹색 쪽(짙게). 소품의 색 있는 부분이 쓴다 */
  const ptc = (k = 0) => { const c = mixc(hex2rgb(theme.accent), k >= 0 ? [255, 255, 255] : [40, 30, 50], Math.abs(k)); return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`; };

  /* ---------- 리그 정의 ---------- */
  // 다리: hip = 몸통 로컬 관절 위치, ph = 보행 위상 (뒷발 → 같은 쪽 앞발 → 반대 뒷발 → 반대 앞발)
  const LEG_DEFS = [
    { hip: [-22, 13], front: false, far: true, ph: 0.5, a: 15.5, b: 15, r: [8.0, 6.0, 5.0] },
    { hip: [28, 13], front: true, far: true, ph: 0.75, a: 10, b: 18, r: [6.8, 5.6, 5.0] },
    { hip: [-27, 16], front: false, far: false, ph: 0.0, a: 15.5, b: 15, r: [8.6, 6.4, 5.4] },
    { hip: [23, 16], front: true, far: false, ph: 0.25, a: 10, b: 18, r: [7.2, 6.0, 5.4] },
  ];
  const PAW = { rx: 7.0, ry: 4.6 };
  // 서 있을 때 몸 중심이 바닥에서 떨어진 높이: 뒷다리 엉덩이 높이 + 다리를 살짝 굽힌(88%) 길이. 통통 체형이면 47
  const standH = (B = cat.bd) => (16 + B.hipDy) * B.by + 0.88 * (30.5 * cat.ll.len + 4.6);
  const loafH = (B = cat.bd) => 31 * B.by - 2;          // 식빵: 배가 바닥에 닿는 높이
  const lieH = (B = cat.bd) => 31 * B.by * 0.94 - 1.5;  // 누워 자기: 식빵보다 낮게 배를 깔고
  const SIT_TILT = 0.48, SIT_SEAT = 1.3;                 // 앉기: 엉덩이를 내리고 앞을 드는 기울기(라디안) · 엉덩이가 뒷다리 위에 얹히는 높이(뒤꿈치 굵기 배)
  const SCRUFF = [18, -27];  // 목덜미 (몸통 로컬)
  const HEAD_ANCHOR = [34, -31];
  const HEAD_REACH = 50;  // 활동이 머리를 목 기준점에서 끌 수 있는 거리(S). 평소 가장 큰 건 그릇에 고개 묻기 44 — 소품이 멀어져도 목이 안 늘어나게
  const NECK = [26, -17];    // 목: 몸통 쪽 끝 (몸통 로컬)
  /* ---------- 데굴데굴 착지의 공(사용자 2026-12-16) ----------
     네코를 새로 그리지 않고 뼈대를 원 안으로 말아 넣는다: 몸 외곽은 원(bodyLocal), 머리는 작게 가슴께(landFxPose), 다리는 원 안(legSamples),
     꼬리는 둘레를 따라 말고(ballTail) 털 다발·수염·출렁임·눌림은 줄인다. ballK() = 말린 정도 0..1(말기 → 한 바퀴 → 펴기, 착지 데굴데굴일 때만) */
  const BALL_IN = 0.07, BALL_ROLL = 0.45, BALL_OUT = 0.12; // 말기 · 한 바퀴 · 펴기(초)
  const BALL_R = 38; // 통통 체형의 공 반지름(S) — 식빵 몸과 넓이가 비슷하게
  const BALL_EXT = { short: 1, medium: 6, long: 6 }; // 털 다발이 원 밖으로 나오는 만큼(S): 바닥에서 이만큼 더 띄워 구른다
  const BALL_HEAD = 0.76, BALL_HEAD_AT = [6, 8]; // 머리 크기(통통 기준)·몸 가운데에서 가슴 쪽 자리(S) — 귀 끝까지 원 안
  const BALL_TAIL_FROM = (195 * Math.PI) / 180; // 꼬리가 말리기 시작하는 둘레 각(오른쪽을 볼 때: 뒤 조금 위 → 바닥 → 앞 아래)
  function ballK() {
    const L = cat.landFx;
    if (!L || L.kind !== "roll" || !L.go) return 0;
    if (L.rolled == null) return smooth(L.t / BALL_IN);
    return 1 - smooth((L.t - L.rolled) / BALL_OUT);
  }
  const ballR = () => BALL_R * Math.sqrt(cat.bd.bx * cat.bd.by); // 몸통 원 반지름(S)
  const ballFloor = () => (ballR() + BALL_EXT[cat.fur]) * S; // 바닥에 닿는 반지름(px): 구르는 거리·몸 높이
  const headSize = () => lerp(1, (BALL_HEAD * ballR()) / BALL_R, ballK());
  /** 원 안으로: 몸 가운데 쪽으로 k 배 당긴 점(공일 때만 q 만큼) */
  const tuck = (x, y, k, q) => (q > 0 ? [lerp(x, cat.x + (x - cat.x) * k, q), lerp(y, cat.y + (y - cat.y) * k, q)] : [x, y]);
  const TAIL_ROOT = [-37, -10]; // 엉덩이 외곽에서 충분히 안쪽: 뿌리 동그라미가 엉덩이 뒤로 튀어나오지 않게
  const WALK = 74, STRIDE = 44, BETA = 0.62, LIFTH = 7.5;
  const GRAV = 2050, JUMPV = 770, FALL_VMAX = 1500;
  // 꼬리 마디: 20개(예전 10개를 반씩 쪼갬, 길이는 그대로). 굽힘이 마디 두세 개에 몰리지 않고 고르게 퍼져서 유체처럼 휜다.
  // 모양 값(curl·hook 등)은 예전 10마디 기준 '가상 번호'(tailGoal 의 v)로 적어 두어, 마디 수를 바꿔도 같은 모양이 나온다.
  const TAIL_N = 21, TAIL_SEG = 3.7, TAIL_K = (TAIL_N - 1) / 10;
  const WALK_START = 110, WALK_STOP = 50; // 마우스 따라 걷기: 이보다 멀면 출발, 이만큼 앞에서 멈춤
  const EDGE = 100;          // 걸어갈 수 있는 무대 가장자리 여백 (머리·수염까지 안에 들어오게)
  const LABEL = {
    idle: "쉬는 중", walk: "걷는 중", crouch: "점프 준비", air: "점프!", land: "착지",
    grabbed: "목덜미 잡힘", fall: "떨어지는 중", shake: "그루밍", loaf: "식빵 굽는 중",
    sit: "앉아 있는 중", lie: "자는 중", act: "활동 중",
  };
  const GROUND = new Set(["idle", "walk", "crouch", "land", "shake", "loaf", "sit", "lie", "act"]);
  const POSE_MODES = new Set(["loaf", "sit", "lie"]);

  /** 베지어 조각들을 점으로 바꾼다. */
  function sampleBez(start, segs, per) {
    const out = [];
    let p0 = start;
    for (const [c1, c2, p3] of segs) {
      for (let k = 0; k < per; k++) {
        const t = k / per, u = 1 - t;
        out.push([
          u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1],
        ]);
      }
      p0 = p3;
    }
    return out;
  }
  // 몸통 외곽(오른쪽을 보는 기준). 점마다 출렁임 스프링을 단다.
  const BODY_PTS = sampleBez([-45, 2], [
    [[-46, -18], [-33, -29], [-14, -29]],
    [[4, -29], [22, -31], [36, -25]],
    [[47, -20], [50, -2], [44, 14]],
    [[38, 28], [22, 31], [2, 31]],
    [[-18, 31], [-36, 30], [-42, 20]],
    [[-45, 15], [-45, 8], [-45, 2]],
  ], 8);
  // 머리 외곽(머리 로컬). 그리기와 장모 털뭉치에 쓴다.
  const HEAD_SEGS = [
    [[20, -27], [33, -18], [33, -5]],
    [[33, 3], [35, 7], [37, 11]],
    [[33, 13], [31, 17], [27, 20]],
    [[19, 26], [9, 27], [0, 27]],
    [[-9, 27], [-19, 26], [-27, 20]],
    [[-31, 17], [-33, 13], [-37, 11]],
    [[-35, 7], [-33, 3], [-33, -5]],
    [[-33, -18], [-20, -27], [0, -27]],
  ];
  const HEAD_PTS = sampleBez([0, -27], HEAD_SEGS, 5);

  /** 몸 로컬 위치 주변 외곽 점들의 가중치. 그 자리가 외곽과 같이 흔들리게 한다. */
  function jigProbe(lx, ly, sigma = 15) {
    const w = BODY_PTS.map(([x, y]) => Math.exp(-((x - lx) ** 2 + (y - ly) ** 2) / (2 * sigma * sigma)));
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    return w.map((v) => v / sum);
  }

  const cat = {
    x: 0, y: 0, vx: 0, vy: 0, face: 1, turn: new Spring(1),
    ang: new Spring(0), swing: new Spring(0), shakeRot: 0, rot: 0,
    squash: new Spring(1), stretch: new Spring(1), crouch: new Spring(0), loaf: new Spring(0), sit: new Spring(0), lie: new Spring(0),
    head: new Spring2(), headTilt: new Spring(0), headRot: 0, headAy: 0,
    // 머리 쓰다듬기: headPress = 눌림(+ 납작, - 되돌아 길쭉), petLean = 손에 기대는 남은 시간, petAt = 마지막 쓰다듬은 자리
    headPress: new Spring(0), petLean: 0, petAt: null,
    fly: null, flyArm: null, home: null, // 날기: 지금 탄 것 · 높은 데서 떨어지는 중이면 펼 준비(무장) · 잡혔던 자리(던지면 돌아올 곳)
    ears: [new Spring(0), new Spring(0)], whisk: new Spring(0),
    pupil: new Spring2(), pupilSize: new Spring(1), lid: new Spring(0), smile: new Spring(0), lidCross: new Spring(0), eyeWide: new Spring(0), blinkFast: 0,
    mode: "idle", modeT: 0, gait: 0, target: null, speed: 0,
    resume: false, jumpFromWalk: false, afterGrab: false,
    calm: 0, calmK: 1, // 닿은 뒤 멈칫(land → calmLand): 남은 시간 · 눌림 스프링 세기 배율. 그 동안은 되튐 없이(임계 감쇠) 낮았다가 일어난다
    legs: LEG_DEFS.map((d, idx) => ({ ...d, idx, def: d, r: d.r.slice(), probe: jigProbe(d.hip[0], d.hip[1] + 8), foot: new Spring2(), off: 0, lift: 0, off0: 0, lift0: 0, hipW: [0, 0], knee: [0, 0], footW: [0, 0], pt: [0, 0], ptMode: "" })),
    tail: Array.from({ length: TAIL_N }, () => ({ x: 0, y: 0, px: 0, py: 0 })),
    // 꼬리: tailA = 마디 각도·각속도, tailS = 지금 자세(목표로 천천히 따라감), tailFlick = 끝 까딱, tailRoot = 뿌리 속도·가속도
    tailA: Array.from({ length: TAIL_N }, () => ({ a: 0, w: 0 })),
    tailS: { base: 206, curl: 10.5, hook: 6, sway: 7, wrap: 0, thump: 0, thumpPh: 0, quiver: 0, puff: 0, breath: 0, env: 1, phase: 0, flick: 0, w0: 8, zeta: 1, grav: 0, inert: 0.3 },
    tailFlick: { t0: -1, next: 3, dur: 0.5, amp: 0 },
    tailRoot: { init: false },
    jig: BODY_PTS.map(([, y]) => ({ ox: 0, oy: 0, vx: 0, vy: 0, gx: 0, gy: 0, gvx: 0, gvy: 0, w: 0.4 + 0.6 * clamp((y + 15) / 45, 0, 1), init: false })),
    scruff: new Spring2(), ax: 0, headAnc: [0, 0],
    blinkT: 2, blinkP: -1, twitchT: 3, wanderT: 1.6, saccadeT: 1, saccade: [0, 0],
    // 이 시안에서 고르는 값
    coat: COATS.black, eye: EYES.yellow, patterns: new Set(), seed: 1, coatTex: null, fur: "short", earShape: "pointy", tailShape: "long",
    mood: "idle", pose: "stand", soft: 0.6, nyangT: 0,
    build: "normal", bd: { ...BUILDS.normal }, // 고른 체형과, 지금 그 체형으로 바뀌어 가는 중간값
    legLen: "normal", ll: { ...LEG_LENS.normal }, // 다리 길이도 마찬가지
    act: null, side: null, actP: null, pounce: null,
    perch: null, hopDir: 0, pendingAct: null, ride: null, trot: false, seeking: false, // 캣타워: 올라앉은 창 윗변 · 내려가려고 가는 쪽 · 내려가서 시작할 활동 · 창을 타고 가는 중이면 마지막으로 옮겨진 때 · 주인을 찾아 종종걸음으로 들어오는 중
    tailEp: null, tailForce: null, annoy: 0, puffHold: 0, dropH: 0, tidy: null, // 놓인 뒤 그루밍 계획(startTidy) · 꼬리 언어: 사건 신호 · 미리보기 · 짜증 · 꼬리펑 유지 · 떨어진 높이
  };
  const NECK_PROBE = jigProbe(NECK[0], NECK[1]);
  const CORE = [-2, 8], CORE_PROBE = jigProbe(CORE[0], CORE[1]); // 몸통 심 아래쪽 끝(배 가운데)
  const TAIL_PROBE = jigProbe(TAIL_ROOT[0], TAIL_ROOT[1]);
  const mouse = { x: 0, y: 0, t: -99, seen: false };
  const mouseActive = () => mouse.seen && time - mouse.t < 6 && !doorway.busy; // 문을 지날 땐 앞을 본다
  let wanderOn = !reduced.matches;
  let chaseOn = true; // 쉬는 동안 커서 따라오기. 2단계 감독은 애정이 낮을 때만 켠다(docs/neko-activity-mix.md §2.3)
  let showRig = false;

  /* ---------- 좌표 변환 ---------- */
  // 몸통 변형: 목덜미를 축으로 길게 늘어남(stretch) + 바닥을 축으로 눌림(squash)
  function deform(x, y) {
    const q = ballK(), st = lerp(cat.stretch.x, 1, q), sq = lerp(cat.squash.x, 1, q), B = cat.bd; // 공: 눌림·늘어남 없이(둥글게, 바닥에서 안 튄다)
    x *= B.bx; y *= B.by; // 체형: 몸통에 붙은 모든 점(외곽·다리 뿌리·목·꼬리 뿌리·무늬)이 같이 줄고 늘어난다
    const sx = SCRUFF[0] * B.bx, sy = SCRUFF[1] * B.by, fl = 30 * B.by;
    let X = sx + (x - sx) * st, Y = sy + (y - sy) / Math.sqrt(st);
    X = X / Math.sqrt(sq); Y = fl + (Y - fl) * sq;
    return [X, Y];
  }
  function L2W(lx, ly) {
    const [dx, dy] = deform(lx, ly);
    const [rx, ry] = rotv(dx * cat.turn.x * S, dy * S, cat.rot);
    return [cat.x + rx, cat.y + ry];
  }
  function H2W(lx, ly) {
    const p = cat.headPress.x, h = headSize(); // 눌린 만큼 납작하고 넓게(되돌 땐 반대로). 공일 땐 머리도 작게
    const [rx, ry] = rotv(lx * h * cat.turn.x * S * (1 + 0.5 * p), ly * h * S * (1 - p), cat.headRot);
    return [cat.head.x + rx, cat.head.y + ry];
  }
  const hipWorld = (L) => L2W(L.hip[0], L.hip[1]);
  /** 출렁이는 외곽과 같이 움직이는 몸 안쪽 점(다리·꼬리 뿌리, 목). */
  function jigged(lx, ly, probe, k = 1) {
    const p = L2W(lx, ly);
    let ox = 0, oy = 0;
    for (let i = 0; i < probe.length; i++) {
      if (probe[i] < 1e-4) continue;
      ox += cat.jig[i].ox * probe[i]; oy += cat.jig[i].oy * probe[i];
    }
    return [p[0] + ox * k, p[1] + oy * k];
  }
  // 식빵일 땐 몸통 위쪽을 낮추고 옆으로 살짝 늘려 둥근 사각형(식빵) 쪽으로, 누워 잘 땐 더 납작하고 길게
  function bodyLocal(i) {
    const [x, y] = BODY_PTS[i], l = clamp(cat.loaf.x, 0, 1.2), lv = clamp(cat.lie.x, 0, 1);
    const out = [x * (1 + 0.06 * l + 0.08 * lv), y < 0 ? y * (1 - 0.14 * l - 0.2 * lv) : y * (1 - 0.06 * lv)], q = ballK();
    if (q <= 0) return out;
    const th = Math.atan2(y, x), R = ballR(); // 공: 같은 방향의 원 위 점으로(deform 의 체형 배율을 미리 나눠 둥글게)
    return [lerp(out[0], (Math.cos(th) * R) / cat.bd.bx, q), lerp(out[1], (Math.sin(th) * R) / cat.bd.by, q)];
  }

  /* ---------- 2관절 IK ---------- */
  function ik2(hx, hy, fx, fy, a, b, bx, by) {
    let dx = fx - hx, dy = fy - hy, d = Math.hypot(dx, dy) || 1e-6;
    const maxd = a + b - 0.01, mind = Math.abs(a - b) + 0.5;
    if (d > maxd) { fx = hx + (dx / d) * maxd; fy = hy + (dy / d) * maxd; d = maxd; dx = fx - hx; dy = fy - hy; }
    if (d < mind) { fx = hx + (dx / d) * mind; fy = hy + (dy / d) * mind; d = mind; dx = fx - hx; dy = fy - hy; }
    const ux = dx / d, uy = dy / d, along = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - along * along));
    let nx = -uy, ny = ux;
    if (nx * bx + ny * by < 0) { nx = -nx; ny = -ny; }
    return { kx: hx + ux * along + nx * h, ky: hy + uy * along + ny * h, fx, fy };
  }
  function solveLeg(L) {
    L.hipW = jigged(L.hip[0], L.hip[1], L.probe); // 다리 뿌리는 주변 몸통 외곽과 같이 출렁인다
    // 관절이 꺾이는 쪽: 발이 아래 있을 땐 뒤로, 발을 앞·위로 들면 그 방향을 따라 앞-아래로 돌아간다.
    // (월드에 고정된 '뒤쪽'으로 고르면 발이 어깨 높이를 지나는 순간 팔꿈치가 반대편으로 뒤집힌다)
    const ux = L.foot.x - L.hipW[0], uy = L.foot.y - L.hipW[1], ul = Math.hypot(ux, uy) || 1;
    let bx = (-cat.face * uy) / ul, by = (cat.face * ux) / ul;
    const P = cat.actP, ov = P && P.bend && P.bend[L.idx];
    if (ov) { const w = P.bendW == null ? 1 : P.bendW; bx = lerp(bx, ov[0], w); by = lerp(by, ov[1], w); }
    const r = ik2(L.hipW[0], L.hipW[1], L.foot.x, L.foot.y, L.a * S, L.b * S, bx, by);
    L.knee = [r.kx, r.ky]; L.footW = [r.fx, r.fy];
    if (GROUND.has(cat.mode)) { // 접은 무릎이 바닥을 뚫지 않게. 앞다리는 발을 들다 팔꿈치가 바닥에 닿았다 떨어질 때 툭 튀지 않도록 부드럽게
      const lim = floorY - L.r[1] * S, m = 2 * S, y = L.knee[1];
      if (!L.front) L.knee[1] = Math.min(y, lim);
      else if (y > lim - m) L.knee[1] = lim - m * Math.exp(-(y - (lim - m)) / m);
    }
  }

  /* ---------- 표정 ---------- */
  // 몸 상태가 우선, 그다음 '냥', 그다음 고른 기분
  function expression() {
    const c = cat;
    if (c.mode === "grabbed") return c.modeT < 0.45 ? "surprised" : "dangle";
    if (fileAt || gape > 0.05) return gape > 0.05 ? "surprised" : "curious"; // 파일을 끌고 오면 졸다가도 눈을 뜬다(§7)
    if (c.nyangT > 0) return "nyang";
    if (c.petT > 0) return "happy";
    if (flying()) { const F = c.fly; return F.startle > 0 || (F.why === "back" && F.t < 0.5) ? "surprised" : F.why === "up" ? "curious" : "happy"; } // 던져지면 깜짝 → 펴고 안도(웃는 눈), 내려올 땐 느긋
    if (c.landFx && c.actP && c.actP.expr) return c.actP.expr; // 착지 동작의 표정(짠·엉덩방아·히어로)
    if (c.mode === "air" || c.mode === "fall" || c.mode === "shake" || c.mode === "land" || c.mode === "crouch") return "action";
    if (c.mode === "lie") return "sleepy";
    if (c.mode === "act" && c.actP && c.actP.expr) return c.actP.expr;
    return c.mood;
  }

  /* ---------- 상태 전환 ---------- */
  let lastLabel = "";
  function setMode(m) {
    const c = cat;
    // walls 가 막지 않는 자리(jumpTo): 가구·창 윗변으로 뛰면 착지 자리(towerJump), 땅에서 뛰면 뛴 자리 — 좁은 방 끝 칸 가구 위에서
    // 뛰어내려도 벽 여백으로 순간이동하지 않게. 내려앉고 나면 푼다
    if (m === "air" && GROUND.has(c.mode)) c.jumpTo ??= c.x;
    else if (m !== "air" && m !== "fall" && m !== "land") c.jumpTo = c.jumpTop = null;
    c.mode = m; c.modeT = 0;
    if (m !== "land") c.landFx = null; // 착지 동작(날다 내려앉음)은 내려앉음 상태 동안만 — 잡히거나 걷거나 활동하면 바로 끝
    if (m === "grabbed") c.preLand = null;
    if (m === "grabbed" || m === "air" || m === "fall" || m === "crouch") c.calm = 0; // 멈칫은 닿은 뒤에만 — 다시 뛰거나 잡히면 원래 말랑한 스프링으로
    if (m !== "crouch") c.ride = null; // 창 타기는 웅크린 채로만(잡힘·떨어짐·멈춤이면 끝)
    if (m !== "walk" && m !== "idle") c.trot = false; // 종종걸음은 들어와 멈출 때까지(돌아서느라 잠깐 서는 건 이어 간다)
    if (m === "walk" || m === "idle" || POSE_MODES.has(m) || m === "act") for (const L of c.legs) { L.off0 = L.off; L.lift0 = L.lift; }
    if (m === "idle") { c.wanderT = c.linger || rand(1.3, 3.4) * feel.rest; c.linger = 0; }
    refreshLabel();
  }
  /** 상태 글자: 활동 이름(돌아다니는 활동은 걷는 동안에도), 곁들임이 있으면 앞말을 붙인다("음악 들으며 걷는 중") */
  function refreshLabel() {
    const c = cat, m = c.mode;
    let label = LABEL[m];
    if (c.act) { const sp = actOf(c.act.key); if (m === "act" || (sp.roam && (m === "idle" || m === "walk" || m === "crouch"))) label = c.act.label || sp.label; }
    if (m === "crouch" && c.ride != null) label = RIDE_LABEL;
    if (c.seeking) label = SEEK_LABEL;
    if (flying()) label = FLY_LABEL;
    const w = c.side && sideOk(onKey(), c.side.key) && (declFor(c.side.key) || MIX[c.side.key] || {}).with; // 곧 벗을 곁들임은 빼고
    if (w) label = `${w} ${label}`;
    if (label !== lastLabel) { lastLabel = label; emit("label", label); }
  }
  /**
   * 복셀 방의 입체 몸(setMover — room/scene/actor). 있으면 바닥에서 걷고 뛰는 자리는 저쪽이 옮기고(앞뒤까지), 엔진은 가로 자리만 돌려받는다.
   * 어디로 갈지·무엇을 할지는 여기서 정한다. 가구 위에서는 전처럼 엔진이 옮긴다
   */
  let mover = null;
  const byMover = () => (mover && !WORLD && !cat.perch && !cat.treadmill ? mover : null);
  /** 입체 몸이 옮긴 만큼 따라간다. 숫자가 아닌 값은 안 받는다: 한 번 섞이면 자세와 시선까지 번져 네코가 사라진다 */
  function follow(dt, r) { const c = cat; if (!Number.isFinite(r.x + r.far)) return; c.vx = (r.x - c.x) / dt; c.x = r.x; c.gait += r.far / (STRIDE * S); }
  /* ----- 고양이 문(차례는 doorway, 셈은 cat-door, 그림은 cat-door-art). 마당에서는 벽이 없어 네코 곁에 홀로 선다(doorX = 그 자리) ----- */
  let doorX = null;
  const /** 문에서 모니터 끝까지 남길 자리(S) — 다 나간 몸이 끝을 안 넘게 */ DOOR_M = 130, /** 네코에서 이만큼 앞에 솟는다 */ DOOR_AHEAD = 104, /** 들어와 걸어갈 자리 */ DOOR_IN = 330;
  const doorway = new Doorway({
    view: () => ({ W, S, floorY: BASE_Y, at: doorX }), x: () => cat.x, mover: () => byMover(), calm: () => reduced.matches, pace: () => WALK * S * feel.walk,
    plant(side, way) {
      if (!WORLD) return side;
      const fits = (x) => x >= DOOR_M * S && x <= W - DOOR_M * S, sign = side === "left" ? -1 : 1;
      let out = way < 0 ? cat.face : sign; // 나갈 땐 보던 쪽에
      if (!fits(way < 0 ? cat.x + out * DOOR_AHEAD * S : clamp(cat.x, DOOR_M * S, W - DOOR_M * S) - out * (DOOR_IN - DOOR_M) * S)) out = -out;
      doorX = clamp(way < 0 ? cat.x + out * DOOR_AHEAD * S : cat.x, DOOR_M * S, W - DOOR_M * S); return out < 0 ? "left" : "right";
    },
    ready() { // 하던 것을 마쳤나. 가구 위면 먼저 내려온다
      const c = cat; if (!GROUND.has(c.mode) || c.mode === "crouch" || c.mode === "land" || c.mode === "shake" || c.treadmill || (c.act && !c.act.out)) return false;
      if (c.perch) { if (!c.hopDir) { if (c.mode !== "walk") setMode("idle"); hopDown(doorway.wish === "left" ? -1 : 1); } return false; } return !c.hopDir;
    },
    afoot: () => GROUND.has(cat.mode) && cat.mode !== "crouch" && !cat.perch,
    rise() { const c = cat; if (c.mode !== "idle" && c.mode !== "walk") setMode("idle"); return c.sit.x + c.loaf.x + c.lie.x < 0.3; },
    walk(dt, to, pace) { // 엔진의 걸음과 같지만 무대 밖(문 너머)까지 간다
      const c = cat, dx = to - c.x, there = Math.abs(dx) < 2 * S; if (!there) c.face = Math.sign(dx);
      const go = !there && c.turn.x * c.face > 0.75; if (c.mode !== (go ? "walk" : "idle")) setMode(go ? "walk" : "idle");
      c.speed = lerp(c.speed, go ? pace : 0, 1 - Math.exp(-dt * 6)); c.vx = go ? c.face * c.speed * clamp(Math.abs(dx) / (26 * S), 0.3, 1) : 0; c.x += c.vx * dt; c.gait += (Math.abs(c.vx) * dt) / (STRIDE * S); return there;
    },
    moved(dt, r) { if (cat.mode !== "walk") setMode("walk"); follow(dt, r); },
    place: (x, dir) => standAt(x, dir), stand() { cat.x = clamp(cat.x, 70 * S, W - 70 * S); setMode("idle"); }, bare: () => !mover && voxelStage(ROOM_PLACE),
    high() { // 모자를 쓰거나 큰 것을 물었으면 그만큼 높은 문
      const over = Math.max(0, ...hatLine().map((p) => -27 - p[1])), top = carryBox ? (floorY - carryBox.y) / S + 5 : 0; return Math.min(Math.max(DOOR_HIGH + over, top), BASE_Y / S - 24);
    },
    line: () => [...HEAD_PTS, ...hatLine()].map((p) => H2W(p[0], p[1])).concat(bodyWorld(), tailSamples().map(([x, y, r]) => [x, y - r]), carryBox ? [[carryBox.x, carryBox.y], [carryBox.x + carryBox.w, carryBox.y]] : []),
    ears(b) { const q = EAR_SHAPES[cat.earShape]; return [-1, 1].flatMap((side) => { const at = (p) => { const e = earLocal(side, p, earAng(cat.ears[(side + 1) / 2].x), b); return H2W(e[0], e[1]); }; return [at(q.tip), at([lerp(q.b1[0], q.tip[0], 0.6), lerp(q.b1[1], q.tip[1], 0.6)]), at([lerp(q.b2[0], q.tip[0], 0.6), lerp(q.b2[1], q.tip[1], 0.6)])]; }); },
    left() { if (cat.act && cat.act.out) { cat.act.exited = true; endAct(); } if (cat.mode !== "idle") setMode("idle"); if (WORLD) standAt(doorX, cat.face); }, // 마당: 팻말이 서고 다시 들어올 자리는 문이 있던 데. 물고 나가던 선물 놀이(fetch)는 입에 문 채로 끝낸다(호스트가 다음 장소에서 다시 물려 들어온다)
    exit: (side) => emit("exit", side),
    arrive(side) { setMode("idle"); walkTo(WORLD ? cat.x + (side === "left" ? 90 : -90) * S : side === "left" ? W * 0.3 : W * 0.7); }, free: () => startDeferred(),
  });
  /** 머리에 쓴 것의 윤곽 몇 점(머리 로컬): 모자·고깔·헤드폰 띠. 안 썼으면 빈 목록 */
  function hatLine() {
    if (worn.head) { const f = wearFrame("head"), b = shapeBounds(worn.head), at = (x, y) => [f.ox + x * f.u, f.oy + y * f.u], m = (b.x0 + b.x1) / 2; return [at(m, b.top), at(b.x0, b.top * 0.35), at(b.x1, b.top * 0.35)]; }
    if (magic) return [[-9, -64], [-15, -32], [17, -32]];
    return hpShown() ? [[-12, -32], [0, -34], [12, -32]] : [];
  }
  /** 가려는 자리(x)까지 남은 거리: 입체 몸이 있으면 앞뒤까지 잰다 */
  const offBy = (x) => { const m = byMover(); return m ? m.off(cat.x, x) : Math.abs(cat.x - x); };
  /** 맞닿은 끝에 걸쳐 놓였다: 내려앉은 뒤(그루밍·착지 동작 어느 쪽으로 끝나든) 안으로 걸어 들어온다 */
  function walkIn() { if (WORLD && returning && (cat.x < walkLo() || cat.x > walkHi())) walkTo(cat.x); }
  /** heed = 마우스를 보고 가는 걸음(입체 몸은 가리킨 바닥으로 간다) */
  function walkTo(x, heed = false) {
    const c = cat; if (doorway.busy) return; // 문을 지나는 걸음은 문이 정한다
    c.target = clamp(x, walkLo(), walkHi()); c.heed = heed;
    if (c.mode !== "idle" && c.mode !== "walk") return;
    const dir = Math.sign(c.target - c.x) || c.face;
    if (byMover()) { c.face = dir; if (c.mode !== "walk") setMode("walk"); return; } // 돌아서는 것도 몸이 한다
    if (dir !== c.face) { c.face = dir; c.resume = true; setMode("idle"); }
    else if (c.mode !== "walk") setMode("walk");
  }
  function jump() {
    const c = cat; if (doorway.busy) return;
    if (c.mode !== "idle" && c.mode !== "walk" && c.mode !== "loaf" && c.mode !== "sit") return;
    c.jumpFromWalk = c.mode === "walk"; c.resume = false;
    setMode("crouch");
  }
  function launch() {
    const c = cat;
    const prey = c.pounce; // 덮칠 대상({x, y})이 있으면 거기까지의 거리·높이에 맞춰 뛴다
    c.vy = -JUMPV * S * (prey ? (prey.y < floorY - 120 * S ? 1.12 : 0.92) : 1);
    // 무대가 낮으면(앱 패널) 귀 끝이 천장에 닿지 않을 만큼만 뛴다: 서 있을 때 귀 끝은 몸 중심보다 약 80단위 위.
    // 말랑할수록 뛰어오를 때 몸이 더 늘어나므로 그만큼 여유를 더 둔다
    const room = c.y - (84 + 18 * c.soft) * S - 4;
    if (room > 0) c.vy = -Math.min(-c.vy, Math.sqrt(2 * GRAV * S * room));
    c.vx = c.face * (prey ? clamp(Math.abs(prey.x - c.x) * 2.4, 90, 300) : c.jumpFromWalk ? 165 : 80) * S;
    { const m = byMover(); if (m && !prey) c.vx = m.leap(Math.abs(c.vx)); else if (m && prey.z != null) c.vx = m.leap(clamp(m.gap(prey.x, prey.z) * 2.4, 90, 300) * S, prey); } // 몸이 향한 쪽으로, 깊이를 아는 것은 그쪽으로 뛴다
    if (c.perch && !prey) c.vx = c.face * 20 * S; // 창 위에선 제자리에서 폴짝(굴러떨어지지 않게)
    // 캣휠 안(레일 위)에선 머리 끝이 테 안쪽 원에 머무는 만큼만 제자리 폴짝(사용자: 안에서 뛰어 테를 뚫고 위로 나갔다).
    // 나오는 길은 활동이 끝날 때 등의 hopDown 하나다
    const wf = c.perch && furniture.find((f) => f.id === c.perch.fid && f.kind === "wheel");
    if (wf) {
      const wc = FA.wheelCircle(S, wf.slotW), room = c.y - (84 + 18 * c.soft) * S - (BASE_Y + wc.dy - wc.rIn);
      c.vy = -Math.sqrt(2 * GRAV * S * Math.max(0, room)); c.vx = 0;
    }
    c.pounce = null;
    c.squash.v += 4.2;
    c.ears.forEach((e) => (e.v -= 3.5));
    setMode("air");
  }
  function land() {
    const c = cat, imp = c.vy, vx = c.vx;
    c.y = floorY - standH() * S; c.vy = 0; c.climbFall = false; c.flyArm = null;
    c.hardLand = imp / S > 1100; // 높이서 떨어졌으면 웅크린 채 조금 더 버틴다
    c.crouch.x = 0; c.crouch.v = clamp((imp / S) * 0.045, 0, 70);
    c.squash.v -= clamp(imp / (S * 300), 0, 5) * lerp(0.6, 1.5, c.soft);
    c.ears.forEach((e) => (e.v += clamp(imp / (S * 230), 0, 6)));
    c.vx *= 0.45;
    for (const L of c.legs) { // 발은 닿은 자리에 그대로 내려놓는다
      const h = hipWorld(L);
      L.off = clamp((L.foot.x - h[0]) * c.face, -16 * S, 16 * S); L.lift = 0;
    }
    setMode("land");
    for (const L of c.legs) { L.off0 = L.off; L.lift0 = 0; }
    landFxStart(imp, vx); // 날다 내려앉았다: 착지 다섯 가지 중 하나
    if (!c.landFx && !c.afterGrab) calmLand(imp); // 사뿐히·점프·떨어짐: 멈칫만(고개 까딱·털기 없이). 구르기·짠·엉덩방아·히어로와 잡혔다 놓인 뒤 그루밍은 그대로
    const A = c.act, floorPlay = A && c.perch && c.perch.win !== "furniture" && A.key !== "climb" && actOf(A.key).roam && !actOf(A.key).perchOk;
    if (floorPlay && !actOf(A.key).keepOnGrab) startAct(A.key); // 바닥 놀이를 하다 뛰어 창 위에 내렸다: 소품을 거두고 내려가서 다시
    else if (floorPlay && !c.hopDir) hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); // 잡아도 이어 가는 놀이(공·나비…)를 하다 창 위에 놓였다: 내려가서 잇는다
    if (c.afterGrab && c.pendingAct) return; // 그루밍이 끝난 뒤에(idle)
    if (!c.perch && c.pendingAct) { const k = c.pendingAct; c.pendingAct = null; startAct(k); } // 창에서 내려와 하려던 것
    else if (c.perch && c.pendingAct && !c.hopDir) hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); // 아래 발판(캣타워 1층)에 내렸다: 바닥까지 마저
  }
  /* ---------- 닿은 뒤 멈칫(사용자 결정 2026-12-21: 착지 때 고개를 까딱이며 터는 모션을 빼고 멈칫만) ----------
     사뿐히·점프·떨어짐으로 닿으면 놀란 듯 몸을 살짝 낮췄다가 되튐 없이 곧바로 일어난다. 눌림·웅크림·귀 스프링을 임계 감쇠로 풀어(말랑해도 몸이 위아래로
     출렁이거나 귀가 털리지 않게) 몸은 한 번 낮아졌다 돌아오기만 하고, 표정은 눈·귀로만 — 눈동자가 조금 커지고 귀를 살짝 눕혔다 푼다(눈을 찡그리거나
     귀를 터는 일 없이). 세게 닿으면(hardLand) 더 낮고 느리게 일어나 무게가 남는다. 되튐이 가라앉는 동안(CALM)만 이 길이고, 구르기·짠·엉덩방아·히어로와
     잡혔다 놓인 뒤 그루밍은 이 길을 안 탄다(land) */
  const CALM = 0.7, CALM_HARD = 0.95;
  const squashK = () => lerp(330, 165, cat.soft); // 눌림 스프링 세기(말랑할수록 약하다)
  function calmLand(imp) {
    const c = cat, depth = lerp(0.028, 0.16, clamp((imp / S - 100) / 1200, 0, 1)); // 가장 낮을 때 눌린 비율(닿는 세기에 따라)
    c.calm = c.hardLand ? CALM_HARD : CALM; c.calmK = c.hardLand ? 0.6 : 1;
    c.squash.v = -depth * Math.sqrt(squashK() * c.calmK) * Math.E; // 임계 감쇠가 depth 만큼 낮아졌다 돌아오게 하는 처음 속도(바닥 1/ω 에서 v/(ωe))
    c.ears.forEach((e) => (e.v = 0)); // 날아 들어온 귀 속도도 털지 않는다
  }
  /* ---------- 놓인 뒤 머쓱한 그루밍(사용자 결정 2026-12-18: 털기를 빼고 고양이스러운 그루밍) ----------
     잡혔다 놓여 내려앉으면(land → shake 모드, 키 이름은 그대로) 몸을 털지 않는다: 멈칫(발을 붙이고 몸을 낮추고 귀를 눕히고 눈이 커진다) →
     곧바로 어깨·가슴을 두세 번 빠르게 핥는다(머쓱하면 딴청으로 핥는 습성 — 눈을 딴 데로 돌리는 사이 동작은 뺐다, 사용자 지시 2026-12-18;
     glance 는 핥지 않는 화난 외면에만 남는다) → 꼬리 신호(예전과 같다).
     상황은 이미 있는 값으로: 높이서 떨어졌으면(dropH > 150) 멈칫이 길고 몸을 낮춘 채 한 번만 핥고 꼬리를 내린다, 자주 잡혔으면(annoy ≥ 1)
     핥지 않고 귀를 젖힌 채 외면하며 꼬리를 세워 부풀린다, 가볍게(dropH 25 아래) 놓았으면 한 번, 조금 높으면 두 번 핥는다.
     고개는 머리 훅(head)·고개 기울임(tt)으로만 움직인다 — 쓴 헤드폰·모자·목에 건 것은 머리를 그대로 따라간다 */
  const TIDY = {
    fear:  { freeze: 0.5, glance: 0, lick: 0.26, low: 4.6, ear: 0.55, pupil: 1.35 },
    angry: { freeze: 0.25, glance: 0.55, lick: 0, low: 1.4, ear: 0.7, pupil: 1.15 },
    calm:  { freeze: 0.2, glance: 0, lick: 0.27, low: 2.4, ear: 0.5, pupil: 1.3 },
  };
  function startTidy() {
    const c = cat, kind = c.dropH > 150 ? "fear" : c.annoy >= 1 ? "angry" : "calm";
    const T = { ...TIDY[kind], kind, licks: kind === "angry" ? 0 : kind === "fear" ? 1 : c.dropH < 25 ? 1 : c.dropH < 60 ? 2 : 3, ps: 1 };
    T.total = T.freeze + T.glance + T.licks * T.lick + (kind === "angry" ? 0.25 : 0.2);
    c.tidy = T; c.vx = 0; c.speed = 0;
    if (kind !== "calm") startTailEp(kind === "fear" ? "down" : "angry", T.total + 2.6); // 겁·화는 멈칫부터 꼬리로 말하고 끝난 뒤에도 이어 간다
    setMode("shake");
  }
  /** 그루밍 동안의 자세(pose 와 같은 모양 — mainP) */
  function tidyPose() {
    const c = cat, T = c.tidy, u = c.modeT, f = T.freeze, g = f + T.glance, e = g + T.licks * T.lick, calm = T.kind !== "angry", mv = reduced.matches ? 0.35 : 1;
    const lowK = smooth(u / 0.18) * (1 - smooth((u - (T.total - 0.22)) / 0.22)); // 멈칫: 몸이 낮아졌다 끝에서 펴진다
    const rp = Math.min(0.2, T.licks * T.lick / 2.6), bow = T.licks ? smooth((u - g) / rp) * (1 - smooth((u - e + rp) / rp)) : 0; // 어깨·가슴 쪽으로 숙인 정도(한 번만 핥으면 숙였다 바로 든다)
    const nod = T.licks && u >= g && u <= e ? 0.5 - 0.5 * Math.cos(TAU * ((u - g) / T.lick)) : 0; // 핥을 때마다 한 번 더 숙인다
    const away = !T.glance ? 0 : smooth((u - f) / 0.12) * (1 - smooth((u - (calm ? g + 0.04 : T.total - 0.22)) / (calm ? 0.12 : 0.22))); // 딴청: 눈을 딴 데로
    T.ps = lerp(T.pupil, 1, smooth((u - g) / 0.4)); // 놀란 눈이 서서히 돌아온다
    const earK = u < f ? smooth(u / 0.12) : calm ? 1 - 0.65 * smooth((u - f) / 0.25) : 1;
    const eyes = calm ? [c.x + c.face * 110 * S, c.y - 95 * S] : [c.x - c.face * 200 * S, c.y - 20 * S]; // 시치미: 위쪽 허공 / 화나면 홱 외면
    return {
      expr: "idle", ear: 0.05 + (T.ear - 0.05) * earK, lid: Math.min(1, 0.9 * bow + (calm ? 0.12 : 0.22) * away * (1 - bow)),
      dy: T.low * lowK + 1.4 * nod * bow * mv, tilt: 0.06 * lowK + 0.05 * bow, sq: 1 - 0.03 * lowK,
      tt: 0.12 + 0.5 * bow + 0.1 * nod * bow * mv - 0.14 * away,
      head: (anc) => [anc[0] - c.face * 6 * S * bow, anc[1] + (11 + 3.5 * nod * mv) * S * bow - 2 * S * away],
      look: away > 0.05 ? eyes : null,
    };
  }
  function grab() {
    const c = cat;
    const sp = L2W(SCRUFF[0], SCRUFF[1]);
    c.scruff.set(sp[0], sp[1]); c.scruff.vx = c.vx; c.scruff.vy = c.vy;
    c.afterGrab = true; c.resume = false; c.nyangT = 0;
    c.home = { x: c.x, top: c.perch ? c.perch.id : null, fy: floorY }; c.flyArm = null; // 세게 던지면 여기로 날아 돌아온다(fy = 디디던 높이 — 다른 모니터에서도 곧장 그쪽으로)
    c.perch = null; c.hopDir = 0; floorY = BASE_Y; // 잡히면 발판에서 떨어진다(놓으면 아래 발판·바닥에 내린다)
    c.annoy += 1; c.puffHold = 1.1; c.tailEp = null; // 꼬리 언어: 잡히는 순간 꼬리펑, 자꾸 잡으면 짜증이 쌓인다
    if (c.act && !actOf(c.act.key).keepOnGrab) endAct(); // 잡히면 하던 걸 그만(음악·나비·공놀이는 이어 간다)
    if (c.side && !actOf(c.side.key).keepOnGrab) endSide();
    c.pounce = null;
    c.ears.forEach((e) => (e.v += 4)); c.squash.v += 1.5; c.stretch.v += 2.5;
    setMode("grabbed");
  }
  function release() {
    const c = cat;
    c.vx = clamp(c.scruff.vx * 0.85, -1500 * S, 1500 * S);
    c.vy = clamp(c.scruff.vy * 0.85, -1500 * S, 1100 * S);
    c.dropH = (floorY - standH() * S - c.y) / S; // 얼마나 높이서 놓였나
    c.flyArm = { why: Math.hypot(c.vx, c.vy) > THROW_BACK_V * S ? "back" : "down", t: 0 }; // 세게 던졌으면 돌아오고, 높으면 펴고 내려온다
    // 맞닿은 모니터 쪽 끝에 걸쳐 놓았다: 벽·천장이 안쪽으로 당기지 않게(walls). 내린 뒤 걸어 들어온다
    const sides = WORLD && MONITORS && [monitorAt(-1, c.y), monitorAt(W + 1, c.y)];
    if (sides && ((sides[0] && c.x < 92 * S) || (sides[1] && c.x > W - 92 * S))) returning = true;
    releasedHigh = !!(WORLD && monitorAt(c.x, -1) && c.y < 56 * S);
    const under = c.y - (floorY - standH() * S); // 아래 모니터와 맞닿은 끝에 걸쳐 놓여 바닥 밑이다: 순간이동 대신 폴짝 올라선다
    if (WORLD && under > 6 * S && monitorAt(c.x, H + 1)) c.vy = -Math.sqrt(2 * GRAV * S * (under + 10 * S));
    setMode("fall");
  }
  function nyang() {
    const c = cat;
    c.nyangT = 0.9;
    c.annoy += 0.7; // 연타하면 짜증: 좋아서 바르르 → 탁탁 → 세워 부풀리기
    startTailEp(c.annoy >= 2.8 ? "angry" : c.annoy >= 1.6 ? "thump" : "quiver", c.annoy >= 1.6 ? 2.6 : 1.5);
    jump();
  }
  function chooseWander() {
    const c = cat, r = Math.random(), rest = () => { c.wanderT = c.modeT + rand(1.5, 3) * feel.rest; };
    const m = byMover(); if (m) { // 입체 방: 볼일이 있는 곳을 골라 가서 한참 머문다. 괜히 폴짝대지 않는다
      if (r < feel.jump * 0.15) { jump(); return; }
      const to = m.roam(); if (!to) { rest(); return; } c.linger = to.rest * feel.rest; walkTo(to.x); return;
    }
    if (r < feel.jump) { jump(); return; } // 뛰기·걷기·그 자리에 있기의 비율은 기분 따라(평소 0.2·0.7·0.1)
    if (r < feel.jump + feel.roam && W > 320) {
      let tx, n = 0;
      if (c.perch && Math.random() < 0.18) { hopDown(Math.random() < 0.5 ? -1 : 1); return; } // 창 위: 가끔 뛰어내린다
      const [lo, hi] = roamSpan();
      if (hi - lo < 60 * S) { rest(); return; } // 좁은 윗변: 그 자리에
      const L = freeRoam() && besideMon("left"), R = freeRoam() && besideMon("right"); // 맞닿은 옆 모니터까지 고른다(crossGoal)
      const a = L ? lo - L[2] : lo, b = R ? hi + R[2] : hi;
      do { tx = rand(a, b); } while (Math.abs(tx - c.x) < 110 * S && ++n < 12);
      if (tx < lo || tx > hi) { crossOut(tx < lo ? "left" : "right", tx); return; }
      walkTo(tx); return;
    }
    rest();
  }
  /* ----- 잡힌 고양이가 따라갈 자리 -----
     무대 끝에선 몸이 안 잘리게 안쪽(옆 60·위 30·바닥 66 단위)에 묶는다. 여러 모니터면 손의 전역 자리만으로 정한다 — 창이 지금 어느
     모니터에 있든 같은 값이라 창을 옮겨도 목적지가 안 튄다. 옆 모니터와 맞닿은 끝은 묶지 않는다: 묶으면 손이 끝 63px 을 지나는
     동안 목덜미가 거기 멈춰 있다가, 손이 넘는 순간 한꺼번에 따라붙고 건너간 쪽에선 다시 안쪽 63px 로 끌렸다(사용자: 튄다) */
  let MONITORS = null; // [x, y, w, h, 바닥][] — 이 창 왼쪽 위 기준. 창을 옮기면 호스트가 shiftWorld 에 이어 새로 준다
  const monitorAt = (x, y) => MONITORS && MONITORS.find(([mx, my, w, h]) => x >= mx && y >= my && x < mx + w && y < my + h);
  /* ----- 혼자 옆 모니터로(사용자 2026-12-16 — 여러 모니터를 맘대로 돌아다니게) -----
     걷기 목표(chooseWander)를 맞닿은 옆 모니터까지 고른다 — 고르는 방식은 그대로(넓어진 폭에서 고른다, 따로 확률·비중 없음). 끝 너머를
     고르면 그 끝을 열고 걸어 나가(넘으면 "edge" → 호스트가 커서와 상관없이 그 모니터로 창을 옮기고 shiftWorld), 옮긴 뒤 끝이 닫히면
     (setEdges) 그 목표까지 마저 걷는다. 주인이 다른 데스크탑이면(모니터마다 데스크탑이 따로라 엉뚱한 데스크탑으로 간다)·창 위·산책·
     다른 장소로 가는 중엔 이 모니터 안에서만. 가다 다른 일로 목표가 바뀌면 연 끝을 닫는다 */
  let crossGoal = null, crossSide = null; // 건너가 마저 걸을 자리(이 창 기준 — 창을 옮기면 shiftWorld 가 같이 옮긴다)와 연 끝
  const freeRoam = () => WORLD && !!MONITORS && owner.here && !cat.perch && !AWAY && !doorway.away && putId == null;
  /** 그쪽 끝에 맞닿은 모니터([x, y, w, h, 바닥] — 이 창 기준): 가로 2 안·세로로 겹침, 여럿이면 가장 많이 겹치는 것(Rust beside 와 같다) */
  function besideMon(side) {
    const over = ([, my, , h]) => Math.min(H, my + h) - Math.max(0, my);
    let best = null;
    for (const m of MONITORS || []) {
      if (over(m) <= 0 || Math.abs(side === "left" ? m[0] + m[2] : m[0] - W) >= 2) continue;
      if (!best || over(m) > over(best)) best = m;
    }
    return best;
  }
  function crossOut(side, goal) {
    crossGoal = goal; crossSide = side;
    walkOut(side);
  }
  function holdTarget(x, y) {
    const M = WORLD && monitorAt(x, y);
    if (!M) { // 모니터 목록을 모르거나 손이 어느 모니터에도 없다
      const out = WORLD && (x < 0 || x > W || y < 0 || y > H);
      return out ? [x, y] : [clamp(x, 60 * S, W - 60 * S), clamp(y, 30 * S, floorY - 66 * S)];
    }
    const [mx, my, w, h, ground] = M, D = 60 * S;
    const L = monitorAt(mx - 1, y), R = monitorAt(mx + w + 1, y), T = monitorAt(x, my - 1), B = monitorAt(x, my + h + 1);
    // 옆·위 여백은 맞닿은 끝에 가까워질수록 없앤다(모서리에서 이쪽은 막히고 저쪽은 열려 있어도 이어지게)
    const kx = Math.min(T ? (y - my) / D : 1, B ? (my + h - y) / D : 1, 1), ky = Math.min(L ? (x - mx) / D : 1, R ? (mx + w - x) / D : 1, 1);
    const tx = clamp(x, L ? x : mx + D * kx, R ? x : mx + w - D * kx);
    let ty = Math.min(T ? y : Math.max(y, my + 30 * S * ky), ground - 66 * S);
    if (T) { // 위 모니터의 바닥은 막는다(거기 놓으면 바닥에 서야 한다). 그만큼 밀린 것은 이쪽 위에서 두 배로 따라잡는다
      const gap = my - (T[4] - 66 * S);
      if (y < my + gap) ty = Math.min(ty, my - gap + 2 * (y - my));
    }
    return [tx, ty];
  }
  function walls() {
    const c = cat, m = (c.climbFall ? 40 : 92) * S; // 머리·수염까지 무대 안에 들어오게(벽에서 떨어질 땐 벽에 붙은 자리부터)
    // 뛰는 중이면 jumpTo(setMode)까지는 막지 않는다 — 좁은 방에서 끝 칸 캣휠·소파가 이 여백 안쪽에 걸려,
    // 뛰어오르다 벽에 튕겨 바닥으로 떨어지고 다시 뛰기만 했다(사용자: 캣휠에 들어갔다 나왔다만 한다)
    const lo = Math.min(m, c.jumpTo ?? m), hi = Math.max(W - m, c.jumpTo ?? W - m);
    // 열린 쪽은 벽이 아니다. 닫힌 쪽 밖에 있다가 걸어 들어오는 중(returning)이면 들어올 때까지 막지 않는다
    if (returning && c.x >= lo && c.x <= hi) returning = false;
    // 막힌 끝 밖에서 놓았으면(맞닿은 모니터 쪽) 자리는 안 당기고 나가던 속도만 돌린다 — 당기면 놓는 순간 안쪽으로 튄다
    if (returning && c.x < lo && c.vx < 0 && !EDGES.left) c.vx *= -0.45;
    if (returning && c.x > hi && c.vx > 0 && !EDGES.right) c.vx *= -0.45;
    if (!returning && !EDGES.left && c.x < lo) { c.x = lo; c.vx = Math.abs(c.vx) * 0.45; }
    if (!returning && !EDGES.right && c.x > hi) { c.x = hi; c.vx = -Math.abs(c.vx) * 0.45; }
    // 천장: 무대 위로 머리가 나가지 않게. 방·거실에 가구가 있으면(캣타워 2층은 무대 위쪽 가까이) 뛰는 동안은 더 높이까지 —
    // 머리 끝이 잠깐 잘려도 꼭대기에 올라선다
    const ceil = (!WORLD && TOPS.length ? 10 : 56) * S;
    if (c.y >= ceil) releasedHigh = false;
    if (c.y < ceil && !releasedHigh) { c.y = ceil; c.vy = Math.abs(c.vy) * 0.3; }
  }

  /* ----- 파일 물려주기(docs/neko-screen-mode.md §7, 화면 모드) -----
     호스트가 파일을 끄는 동안 커서 자리를 준다(fileDrag). 네코는 하던 놀이를 멈추고(자고 있었으면 깨서) 입이 커서 밑에 오게
     걸어오고, 끄는 파일이 입 원(MOUTH_R) 안에 들어오면 입을 '와앙' 한 번 벌린다. 끄는 동안 쓰다듬기·잡기 반응은 하지 않는다.
     감독이 그사이 보낸 활동은 끝난 뒤에 한다(deferAct) */
  const MOUTH_R = 50, GAPE_S = 0.9;
  let fileAt = null, gape = 0, gapeT = -1, gapeArmed = true, deferAct;
  const mouthPt = () => H2W(FO, 13.5);
  function fileDrag(at) {
    const was = !!fileAt;
    fileAt = Array.isArray(at) && at.length >= 2 && Number.isFinite(at[0]) && Number.isFinite(at[1]) ? [at[0], at[1]] : null;
    if (fileAt) {
      mouse.x = fileAt[0]; mouse.y = fileAt[1]; mouse.t = time; mouse.seen = true; // 눈은 끄는 파일을 본다
      if (!was) {
        if (cat.act && cat.mode !== "grabbed") { deferAct = undefined; endAct(); } // 하던 걸 멈추고 온다(사용자)
        if (POSE_MODES.has(cat.mode) || cat.mode === "act") setMode("idle"); // 자고 있었으면 깨서 온다(사용자)
        startTailEp("up", 1.6);
      }
      kick();
    } else {
      gapeArmed = true;
      if (was) startDeferred();
    }
  }
  /** 받아 둔 활동(감독이 마지막에 보낸 것)을 이제 한다 */
  function startDeferred() { if (deferAct === undefined) return; const k = deferAct; deferAct = undefined; if (k) startAct(k); }
  /** 감독이 고른 활동(null = 하던 것을 끝낸다). 지금 못 하는 때면 받아 뒀다가 끝난 뒤에 한다: 파일을 끄는 동안 · 놓인 뒤 그루밍 · 고양이 문으로 나설 때부터 다 들어올 때까지 */
  function chooseAct(key) {
    const next = !key || key === "none" ? null : key, A = cat.act;
    if (fileAt || (cat.tidy && (cat.mode === "shake" || (cat.mode === "land" && cat.afterGrab))) || (doorway.away && !(A && A.key === next))) { deferAct = next; cat.pendingAct = null; return; }
    deferAct = undefined; // 받아 둔 것이 있어도 마지막에 온 것만
    if (cat.pendingAct && cat.pendingAct !== next) cat.pendingAct = null; // 창에서 내려가 하려던 것 대신 다른 걸
    if (A && A.key === next) return;
    if (A && (A.key === "climb" ? climbHold(A, next) : A.key === "tower" ? towerHold(A, next) : A.key === "vacuum" ? vacuumHold(A, next) : false)) return; // 벽·공중: 내려와 착지한 뒤 넘긴다. 청소기: 다 타고 내린 뒤
    if (!next) endAct(); else startAct(next);
  }
  /* ----- 꿈(0.1.25, 사용자: 중간중간 잘 때 꿈을 꾸게) -----
     호스트가 꿈에 나온 것(dream-art 의 content: 선물 모양 또는 가구)을 주면, 누워 깊이 자는 동안만 머리 위에 꿈 말풍선을 띄운다:
     DREAM_IN 동안 피어나 DREAM_S 머물고 DREAM_IN 동안 접힌다. 깨거나 잡히거나 산책 나가면 바로 접는다. 무엇을 언제 꿀지는 호스트 몫 */
  const DREAM_S = 7, DREAM_IN = 0.6;
  let dreamC = null, dreamT = 0, dreamV = 0;
  const asleep = () => cat.mode === "lie" && !AWAY;
  function dream(content) {
    const ok = content && typeof content === "object" && (content.shape && typeof content.shape === "object" ? true : FURN_KINDS.has(content.furniture));
    if (!ok) { if (dreamC) dreamT = Math.max(dreamT, DREAM_S); return false; } // null: 접는다
    if (!asleep()) return false;
    dreamC = content.shape ? { shape: validateShape(content.shape) } : { furniture: content.furniture, ...(typeof content.accent === "string" ? { accent: content.accent } : {}) };
    dreamT = 0; dreamV = 0;
    emit("dream", true); kick();
    return true;
  }
  function dreamStep(dt) {
    if (!dreamC) return;
    if (!asleep()) dreamT = Math.max(dreamT, DREAM_S); // 깼다: 바로 접는다
    dreamT += dt;
    dreamV = clamp(dreamT < DREAM_S ? dreamV + dt / DREAM_IN : dreamV - dt / DREAM_IN, 0, 1);
    if (dreamT >= DREAM_S && dreamV <= 0) { dreamC = null; emit("dream", false); }
  }

  /** 입이 커서 밑에 오도록 걸어온다(가까우면 그쪽으로 돌아서기만) */
  function fileApproach() {
    if (cat.perch && cat.hopDir) return; // 내려오는 중
    // 파일이 다른 모니터에 있어 건너가는 중(호스트 walkOut): 이 화면 안으로 되돌리지 않는다. 그새 닫혔으면 walkTo 가 안으로 묶는다
    if (crossingEdge()) { if (cat.mode === "walk" || cat.modeT > 0.2) walkTo(cat.target); return; }
    const c = cat, m = mouthPt(), dx = fileAt[0] - c.x, dir = Math.sign(dx) || c.face;
    const off = Math.abs(m[0] - c.x) || 38 * S, want = clamp(fileAt[0] - dir * off, ...roamSpan());
    if (c.mode === "walk") {
      if (offBy(want) < 8 * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
      else if (Math.abs(want - c.target) > 16 * S) walkTo(want);
      return;
    }
    if (offBy(want) > 22 * S && c.modeT > 0.2) { walkTo(want); return; }
    if (dir !== c.face && Math.abs(dx) > 12 * S && c.modeT > 0.3) { c.face = dir; setMode("idle"); }
  }
  /** 와앙: 끄는 파일이 입 원에 들어오면 한 번(나갔다 다시 오면 또). 0.15초 벌리고 0.45초 있다 0.3초에 다문다 */
  function gapeStep(dt) {
    if (fileAt) {
      // 다른 모니터 위면 입이 가까워도 안 벌린다 — 아직 못 받는다
      const m = mouthPt(), out = fileAt[0] < 0 || fileAt[0] >= W || fileAt[1] < 0 || fileAt[1] >= H, d = out ? Infinity : Math.hypot(fileAt[0] - m[0], fileAt[1] - m[1]);
      if (gapeArmed && d < MOUTH_R * S) { gapeArmed = false; gapeT = 0; }
      else if (d > 1.6 * MOUTH_R * S) gapeArmed = true;
    }
    if (gapeT < 0) { gape = 0; return; }
    gapeT += dt;
    gape = gapeT < 0.15 ? smooth(gapeT / 0.15) : gapeT < 0.6 ? 1 : 1 - smooth((gapeT - 0.6) / 0.3);
    if (gapeT >= GAPE_S) { gapeT = -1; gape = 0; }
  }

  /**
   * 기분을 몸에 옮긴다: 평소 얼굴(mood 기본)로 쉬거나 걷는 동안만 그 기분 쪽으로 천천히(1초쯤), 다른 것(mood·활동·곁들임)이 있으면
   * 평소로 빨리 물러난다. 꼬리 신호·짜증은 잠깐이라 값은 두고 몸에서만 가린다(feelShows — 다가오는 거리·걸음은 그대로)
   */
  function feelStep(dt) {
    const free = expression() === "idle" && !cat.act && !cat.side;
    const to = free ? FEELINGS[feeling] : FEELINGS.calm, k = 1 - Math.exp(-dt * (free ? 1.6 : 8));
    for (const key in to) feel[key] = lerp(feel[key], to[key], k);
  }
  /** 꼬리 신호(react·사건)나 짜증이 나와 있으면 몸은 그쪽 것만 보인다(귀·눈은 그쪽이 제 값으로 덮어쓴다) */
  const feelShows = () => !activeTailSign() && !(cat.petSulk > 0);
  /** 기분을 꼬리에 얹는다: 서거나 걸을 땐 높이·말림까지, 앉거나 식빵일 땐 흔드는 크기·빠르기만(바닥에 둔 모양은 그대로). 꼬리 신호·활동 꼬리는 그대로 */
  function feelTail(B) {
    const m = cat.mode, up = m === "idle" || m === "walk", q = feel.quick;
    if (!feelShows() || !(up || m === "sit" || m === "loaf")) return B;
    return {
      ...B, sway: B.sway * feel.sway, period: B.period / q, flick: B.flick && [B.flick[0] / q, B.flick[1] / q, B.flick[2], B.flick[3]],
      ...(up ? { base: clamp(B.base + feel.tail, Math.min(B.base, TAIL_SIGNS.down.base), Math.max(B.base, TAIL_SIGNS.up.base)), curl: B.curl + feel.curl } : {}),
    };
  }

  /** 마우스를 따라가려는 때인가. 짜증 중엔 다가오지 않는다 */
  const following = () => chaseOn && mouseActive() && !reduced.matches && cat.mood !== "sleepy" && cat.pose === "stand" && !cat.act && !(cat.petSulk > 0);
  /** 마우스 쪽으로: 멀면 그 앞까지 걸어가고, 가까우면 그쪽으로 몸만 돌린다. 기분에 따라 다가오는 거리가 다르다(feel.near) */
  function chaseMouse() {
    const c = cat, START = WALK_START * feel.near, STOP = WALK_STOP * feel.near;
    if (!following()) return false;
    const m = byMover(); if (m) {
      const far = m.reach(); if (far === null) return false; // 바닥을 가리킬 때만 따라간다
      if (c.mode === "walk" ? c.heed && Math.abs(mouse.x - c.target) > 12 * S : far > START * S) walkTo(mouse.x, true);
      return c.mode !== "walk" || !!c.heed;
    }
    const dx = mouse.x - c.x;
    if (c.mode === "walk") {
      const want = clamp(mouse.x - Math.sign(dx) * STOP * S, ...roamSpan());
      if (Math.abs(dx) > STOP * S && Math.abs(want - c.target) > 24 * S) walkTo(want);
      return true;
    }
    if (Math.abs(dx) > START * S) { walkTo(mouse.x - Math.sign(dx) * STOP * S); return true; }
    if (Math.sign(dx) !== c.face && Math.abs(dx) > 26 * S && c.modeT > 0.4) { c.face = Math.sign(dx); setMode("idle"); }
    return true;
  }

  /* ---------- 한 스텝 (고정 120Hz) ---------- */
  function step(dt) {
    if (AWAY) { time += dt; return; } // 산책 중: 고양이는 없다(팻말만)
    const c = cat; time += dt; c.modeT += dt;
    gapeStep(dt);
    feelStep(dt);
    fadeStep(dt);
    dreamStep(dt);
    c.nyangT = Math.max(0, c.nyangT - dt); c.petT = Math.max(0, (c.petT || 0) - dt); c.petSulk = Math.max(0, (c.petSulk || 0) - dt);
    c.petLean = Math.max(0, c.petLean - dt);
    c.annoy = Math.max(0, c.annoy - dt * 0.12); // 짜증은 천천히 풀린다
    if (c.tailEp && (c.tailEp.t += dt) >= c.tailEp.dur) c.tailEp = null;
    // 체형은 고르면 천천히 바뀐다
    const BT = BUILDS[c.build], kb = 1 - Math.exp(-dt * 5);
    for (const key of ["bx", "by", "legR", "neck", "hipDx", "hipDy"]) c.bd[key] = lerp(c.bd[key], BT[key], kb);
    const LT = LEG_LENS[c.legLen];
    for (const key of ["len", "hind", "front"]) c.ll[key] = lerp(c.ll[key], LT[key], kb);
    if (c.act && !doorway.busy) actStep(dt);
    if (c.side) sideStep(dt);
    ownerStep(dt);
    propsStep(dt);
    carryStep(dt);
    magicStep(dt);
    hatStep(dt);
    hpStep(dt);
    decorStep(dt); furnitureStep(dt); wandStep(dt);
    if (WORLD) checkEdges();
    if (crossGoal != null && (!crossingEdge() || !freeRoam() || c.act)) { // 가다 다른 일로 목표가 바뀌었다: 연 끝을 닫는다
      const side = crossSide;
      crossGoal = crossSide = null;
      if (EDGES[side]) setEdges({ ...EDGES, [side]: false });
    }
    if (WORLD && !AWAY) { // 마지막 안전장치: 어떤 탈것·어떤 길로든 모니터 밖(닫힌 끝 너머)에 3초 넘게 남으면 화면 안으로 — 열린 끝으로 건너는 중은 빼고
      const side = c.x < 0 ? "left" : c.x > W ? "right" : null;
      c.outT = side && !EDGES[side] && c.mode !== "grabbed" ? (c.outT || 0) + dt : 0;
      if (c.outT > 3) {
        c.outT = 0; returning = true;
        if (c.fly && c.fly.goal) landHere(c.fly);
        else if (GROUND.has(c.mode) && c.mode !== "walk") walkTo(clamp(c.x, EDGE * S, W - EDGE * S));
      }
    }
    if (putId && !doorway.busy && c.x > EDGE * S && c.x < W - EDGE * S && (c.mode === "idle" || c.mode === "sit" || c.mode === "loaf")) putDown(); // 들어와 멈췄다
    const mainP = c.mode === "act" && c.act ? actPose() : c.landFx && c.mode === "land" ? landFxPose() : c.mode === "shake" && c.tidy ? tidyPose() : null;
    c.actP = c.side ? sidePose(mainP) : mainP;
    const P = c.actP, AD = (P && P.add) || NO_ADD;
    if ((WORLD || TOPS.length) && (c.mode === "air" || c.mode === "fall")) settleSurface(); // 화면 모드는 창 윗변, 방·거실은 가구 위
    const standY = floorY - standH() * S;

    // 1) 상태별 이동. 고양이 문을 지나는 동안은 걸음을 문이 맡는다
    if (!doorway.step(dt)) switch (c.mode) {
      case "idle":
        c.vx = 0;
        if (c.seeking) break; // 두리번: 그 자리에 서서 돌아보기만(ownerStep)
        if (c.hopDir && hopStep()) break;
        if (fileAt) { fileApproach(); break; } // 파일을 끄는 중: 커서 쪽으로(앉기·눕기로 넘어가지 않는다)
        if (c.pendingAct && !c.hopDir) { const k = c.pendingAct; c.pendingAct = null; startAct(k); break; } // 잡힌 채·공중에서 받아 둔 놀이: 내려앉아 그루밍까지 마쳤다(창 위면 여기서 내려가러 간다)
        if (c.resume && c.act && !isRoam()) c.resume = false; // 소품을 놓는 활동 중엔 하던 걸음을 잇지 않는다(소품에서 멀어진다)
        if (c.resume && c.modeT > 0.2) { c.resume = false; setMode("walk"); break; }
        if (isRoam()) { if (!c.resume) roam(); break; }
        if (c.act && c.modeT > 0.25) {
          // 뛰는 중·떨어지는 중에 시작해 소품에서 떨어진 곳에 내렸으면 여기서 다시 편다(소품이 고양이 앞에 다시 '뿅').
          // 안 그러면 머리·발이 멀리 놓인 소품까지 끌려가 목·다리가 늘어났다
          if (Math.abs(c.x - c.act.x0) > 12 * S || Math.abs(floorY - (c.act.y0 ?? floorY)) > 4 * S) { const k = c.act.key; endAct(false); startAct(k); break; }
          setMode("act"); break;
        }
        if (c.pose !== "stand" && c.modeT > 0.25) { if (sleepToSofa()) break; setMode(c.pose); break; } // 소파가 있으면 졸릴 때 소파로(사용자)
        if (!c.resume && chaseMouse()) break;
        if (wanderOn && !c.resume && c.mood !== "sleepy" && c.modeT > c.wanderT) chooseWander();
        break;
      case "walk": {
        if (fileAt) fileApproach(); else if (isRoam()) { if (!(c.hopDir && c.perch && c.perch.win !== "furniture")) roam(); } /* 창에서 내려가러 가는 중엔 바닥 놀이가 걸음을 안 돌린다 */ else if (!crossingEdge()) chaseMouse();
        if (c.mode !== "walk") break; // 마우스가 반대편으로 가서 돌아서는 중
        if (c.treadmill) { // 캣휠 안에서 달린다: 발은 걷고 몸은 제자리, 바퀴가 돈다
          c.speed = lerp(c.speed, WALK * S * 1.4, 1 - Math.exp(-dt * 4)); c.vx = 0;
          c.gait += (c.speed * dt) / (STRIDE * S); // 바퀴는 furnitureStep 이 이 속도·방향으로 돌린다
          break;
        }
        const pace = WALK * S * (c.act && actOf(c.act.key).run ? 2.1 : c.act && c.act.pace ? c.act.pace : c.trot ? TROT : feel.walk); // 쫓아가기는 달린다. 주인을 찾아 데스크탑을 건너올 땐 종종걸음. 평소 걸음은 기분 따라
        const body = byMover();
        if (body) {
          const w = body.walk(dt, c.x, c.target, pace, !!c.heed);
          follow(dt, w); c.speed = pace;
          if (w.done) { c.vx = 0; c.speed = 0; c.trot = false; setMode("idle"); }
          break;
        }
        const dx = c.target - c.x, dir = Math.sign(dx) || c.face;
        if (dir !== c.face) { c.face = dir; c.resume = true; setMode("idle"); break; }
        c.speed = lerp(c.speed, pace, 1 - Math.exp(-dt * 5));
        c.vx = c.face * c.speed * clamp(Math.abs(dx) / (26 * S), 0.3, 1);
        c.x += c.vx * dt;
        c.gait += (Math.abs(c.vx) * dt) / (STRIDE * S);
        if (Math.abs(dx) < 2.5 * S) { c.vx = 0; c.speed = 0; c.trot = false; setMode("idle"); }
        break;
      }
      case "loaf": case "sit": case "lie":
        c.vx = 0;
        if (c.pose !== c.mode || c.act) setMode("idle");
        break;
      case "act":
        c.vx = 0;
        if (!c.act) setMode("idle");
        break;
      case "crouch":
        if (c.ride != null) { c.vx = 0; if (time - c.ride > RIDE_STILL) setMode("idle"); break; } // 타고 가는 중: 뛰지 않고 버틴다. 멈추면 서서 하던 자세·활동으로
        if (c.modeT > (c.pounce ? 0.62 : 0.17)) launch(); // 사냥: 엉덩이를 씰룩이며 더 오래 노린다
        break;
      case "air": case "fall":
        if (c.fly && c.fly.phase !== "close") flyMove(dt); // 탄 것이 몸을 옮긴다(날기)
        else {
          // E5: 화면 위쪽에서 놓으면 수백 단위를 떨어진다. 끝없이 빨라지면 한두 프레임 만에 바닥을 뚫고 지나가 보여,
          // 몸을 펴고 떨어지는 고양이처럼 속도 상한을 둔다(이 속도면 착지 반응도 이미 가장 크다)
          const p = c.preLand && c.preLand.dived && c.preLand.kind === "roll" ? c.preLand : null; // 데굴데굴로 들어오는 중: 옆 빠르기를 지키고 내려오기는 천천히
          if (p) c.vx = p.dir * p.v0;
          c.vy = Math.min(c.vy + GRAV * S * dt, (p ? ROLL_VY : FALL_VMAX) * S); c.x += c.vx * dt; c.y += c.vy * dt;
          walls();
          if (c.flyArm && !c.fly) flyArmStep(dt);
        }
        if (c.y >= standY && c.vy > 0) land();
        break;
      case "land":
        if (c.landFx) { landFxStep(dt); break; } // 착지 동작(데굴데굴·짠·엉덩방아·히어로)이 끝날 때까지
        c.vx *= Math.exp(-dt * 10); c.x += c.vx * dt; walls();
        if (c.modeT > (c.hardLand ? 0.5 : 0.3)) {
          if (c.afterGrab) { c.afterGrab = false; startTidy(); }
          else if (c.jumpFromWalk && c.target != null && Math.abs(c.target - c.x) > 12 * S) { c.speed = WALK * S * 0.6; setMode("walk"); }
          else setMode("idle");
        }
        break;
      case "shake": { // 머쓱한 그루밍(startTidy)
        const T = c.tidy; c.vx = 0;
        if (!T || c.modeT > T.total) { // 끝나고 꼬리로 기분을 말한다: 겁(내리기)·화(세워 부풀리기)는 멈칫부터 이어 왔고, 그냥 머쓱하면 짜증(탁탁)
          if (!T || T.kind === "calm") startTailEp("thump", 3);
          c.tidy = null; setMode("idle");
          walkIn();
          startDeferred(); // 그루밍 동안 감독이 보낸 활동은 끝난 뒤에
        }
        break;
      }
      case "grabbed": {
        // 약한 스프링: 손을 한 박자 늦게 따라오고 더 크게 데롱거린다
        const vx0 = c.scruff.vx, [tx, ty] = holdTarget(mouse.x, mouse.y);
        c.scruff.step(tx, ty, lerp(520, 250, c.soft), lerp(40, 24, c.soft), dt);
        c.ax = clamp((c.scruff.vx - vx0) / dt, -16000 * S, 16000 * S);
        break;
      }
    }

    // 2) 몸 자세 스프링
    const m = c.mode;
    c.turn.step(c.face, 240, 25, dt);
    const turning = 1 - Math.min(1, Math.abs(c.turn.x));
    c.loaf.step(m === "loaf" || (P && P.loaf) ? 1 : 0, 70, 13, dt);
    c.sit.step(m === "sit" || (P && P.sit) ? 1 : 0, 60, 12, dt);
    c.lie.step(m === "lie" ? 1 : 0, 45, 11, dt);
    const breathe = (reduced.matches ? 0 : Math.sin(time * (c.mood === "sleepy" || m === "lie" ? 1.3 : 2.3))) * lerp(0.75, 1.35, c.soft);
    let sq = 1;
    if (m === "idle") sq = 1 + 0.022 * breathe;
    else if (m === "loaf") sq = 0.88 + 0.018 * breathe;
    else if (m === "sit") sq = 0.97 + 0.015 * breathe;
    else if (m === "lie") sq = 0.92 + 0.03 * breathe; // 자면서 깊게 숨 쉰다
    else if (m === "act") sq = P && P.sq != null ? P.sq : 1 + 0.015 * breathe;
    else if (m === "walk") sq = 1 + 0.02 * Math.cos(c.gait * TAU * 2);
    else if (m === "crouch") sq = 0.8;
    else if (m === "air") sq = 1 + clamp(Math.abs(c.vy) / (2600 * S), 0, 0.15);
    sq += AD.sq || 0;
    sq -= 0.12 * turning;
    if (c.calm > 0) c.calm = Math.max(0, c.calm - dt);
    const sqk = squashK() * (c.calm > 0 ? c.calmK : 1);
    c.squash.step(sq, sqk, c.calm > 0 ? 2 * Math.sqrt(sqk) : lerp(17, 6.5, c.soft), dt); // 말랑할수록 눌렸다 튀는 게 크고 오래간다(닿은 직후 멈칫 동안만 되튐 없이)
    if (m === "grabbed") c.stretch.step(lerp(1.08, 1.3, c.soft), 105, 5.5, dt); else c.stretch.step(flying() && RIDE_SPECS[c.fly.key].stretch ? RIDE_SPECS[c.fly.key].stretch(c.fly) : 1, 170, 14, dt); // 탈것이 정한 몸 길이(줄 타기: 쏠 때 늘이고 재주에서 만다)
    const ck = (m === "land" ? 160 : 230) * (c.calm > 0 ? c.calmK : 1);
    c.crouch.step(m === "crouch" ? 9 : (m === "idle" || m === "walk") && feelShows() ? feel.low : 0, ck, c.calm > 0 ? 2 * Math.sqrt(ck) : m === "land" ? 13 : 18, dt);

    let at = -SIT_TILT * c.face * clamp(c.sit.x, 0, 1), k = 140, d = 16; // 앉기: 엉덩이를 내리고 앞을 든다
    if (P && P.tilt) at += P.tilt * c.face;
    at += (AD.tilt || 0) * c.face;
    if (m === "crouch") at = c.pounce ? (0.07 + 0.05 * Math.sin(c.modeT * 30)) * c.face : 0.07 * c.face;
    else if (m === "air") at = c.face * clamp(c.vy / (2800 * S), -0.3, 0.3);
    else if (m === "grabbed") { at = -1.12 * c.face; k = 50; d = 8.5; }
    else if (m === "fall") { k = 110; d = 15; } // 공중에서 몸을 바로 세우는 반사
    if (flying()) { const fp = RIDE_SPECS[c.fly.key].pose(c.fly); at = fp.tilt; k = fp.k; d = fp.d; } // 탄 것에 매달리거나 기대어 기운다
    c.ang.step(at, k, d, dt);
    if (m === "grabbed") { // 진자: 손이 가속하면 몸이 반대로 흔들림
      c.swing.v += (c.ax / (46 * S)) * dt;
      c.swing.step(0, 30, 2.0, dt);
      c.swing.x = clamp(c.swing.x, -1.2, 1.2);
      // 뒤로 끌면 몸이 앞으로 흔들리는데, 수직을 넘으면 배가 앞을 보며 가슴이 목·얼굴보다 앞으로 나가 구조가 이상해진다.
      // 앞쪽(코가 들리는 쪽)으로는 거의 수직(1.45)까지만, 닿으면 살짝 튕겨 돌아온다
      const up = -c.face * (c.ang.x + c.swing.x), upMax = 1.45;
      if (up > upMax) { c.swing.x = -c.face * upMax - c.ang.x; if (-c.face * c.swing.v > 0) c.swing.v *= -0.25; }
    } else c.swing.step(0, 90, 13, dt);
    c.shakeRot = rollRot() + flipRot(); // 데굴데굴 착지 · 줄 타기의 공중 재주
    c.rot = c.ang.x + c.swing.x + c.shakeRot;

    // 3) 몸 위치 확정
    if (m === "grabbed") {
      const [sx0, sy0] = deform(SCRUFF[0], SCRUFF[1]);
      const [ox, oy] = rotv(sx0 * c.turn.x * S, sy0 * S, c.rot);
      c.x = c.scruff.x - ox; c.y = c.scruff.y - oy; c.vx = c.scruff.vx; c.vy = c.scruff.vy;
    } else if (GROUND.has(m)) {
      const l = clamp(c.loaf.x, 0, 1.15), sv = clamp(c.sit.x, 0, 1), lv = clamp(c.lie.x, 0, 1);
      const h = lerp(lerp(standH(), loafH(), l), lieH(), lv);
      let y = floorY - h * S + c.crouch.x * S + (m === "walk" ? 1.5 * S * Math.cos(c.gait * TAU * 2) : 0);
      if (sv > 0.001) { // 앉기: 엉덩이는 바닥에 깔린 뒷다리(뒤꿈치·발) 위에 얹힌다. 바닥까지 내리면 몸통이 뒷다리 밑으로 빠져나와 보인다
        const rb = L2W(-34, 27)[1] - c.y, seat = SIT_SEAT * c.legs[2].r[1] * S;
        y = lerp(y, floorY - seat - rb, sv);
      }
      if (P && P.dy) y += P.dy * S;
      y += (AD.dy || 0) * S;
      const q = ballK(); if (q > 0) y = lerp(y, floorY - ballFloor(), q); // 공: 바닥에 딱 붙어 구른다(몸 높이·눌림 무시)
      c.y = y;
      // 몸을 앞으로 내밀기(pose lean, S 단위 — 상자 뒤지기): 발은 그 자리에 둔 채 몸만. 내민 만큼만 옮겼다 되돌린다(쌓이지 않게)
      const ln = (P && P.lean ? P.lean : 0) * S * c.face;
      if (ln !== (c.leanX || 0)) { c.x += ln - (c.leanX || 0); c.leanX = ln; }
      if (P && P.pos) { c.x = P.pos[0]; c.y = P.pos[1]; } // 활동이 몸 자리를 직접 정함(벽 타기)
    } else c.leanX = 0;

    // 다리: 뿌리 자리(체형), 길이와 마디 비율(다리 길이), 굵기(체형). 앉을 땐 앞다리를 곧게 펴서 바닥을 짚는다
    const sv = clamp(c.sit.x, 0, 1);
    c.legs.forEach((L) => {
      // 앉으면 몸이 뒤로 기울어 엉덩이가 바닥에 닿으므로, 뒷다리 관절은 배 쪽이 아니라 허벅지 가운데 높이로 올린다
      const fw = P && P.feet && P.feet[L.idx] ? (P.feetW == null ? 1 : P.feetW) : 0;
      // 식빵: 다리를 몸 안으로 완전히 접어 넣는다. 뿌리는 몸 안쪽으로 올리고, 다리는 짧고 가늘게, 발바닥도 작게
      // (무릎·발끝·허벅지가 배 밑이나 엉덩이 모서리로 삐져나오지 않게). 활동이 자리를 정한 발(상자 끝에 건 앞발)은 그대로
      const lf = (L.fold = Math.max(clamp(c.loaf.x, 0, 1), ballK()) * (1 - fw));
      const hy = lerp(L.front ? c.bd.hipDy : lerp(c.bd.hipDy, -3, sv), 0, lf);
      L.hip = [L.def.hip[0] + Math.sign(L.def.hip[0]) * c.bd.hipDx * (1 - lf), L.def.hip[1] + hy];
      // 접을 땐 위·아래 마디를 비슷하게(한쪽이 길면 끝까지 접히지 못하고 발이 밀려난다)
      const total = (L.def.a + L.def.b) * c.ll.len, share = lerp(L.front ? c.ll.front : c.ll.hind, 0.5, lf);
      let reach = (P && P.reach && P.reach[L.idx]) || 1;
      // 바닥에 있을 때만: 떨어지거나 잡힌 순간엔 앉기가 아직 덜 풀렸고 floorY 는 저 아래 땅이라, 그 거리만큼 팔이 늘어났다(사용자: 창 위 활동 중 창을 옮기면 팔이 튀어나가며 늘어남)
      if (L.front && sv > 0 && GROUND.has(m)) { // 다리가 짧아도 앉았을 때 앞발이 바닥에 닿을 만큼은 편다(활동이 들어 올린 발은 원래 길이로)
        const need = (floorY - PAW.ry * S - hipWorld(L)[1]) / (S * total) * 1.03;
        reach *= lerp(1, Math.max(1.22, need), sv * (1 - fw));
      }
      if (P && P.feet && P.feet[L.idx]) { // 활동이 이 발 자리를 정하면, 다리가 짧아도 거기까지 닿게 늘린다(최대 1.5배)
        const h = hipWorld(L), t = P.feet[L.idx](L, h), d = Math.hypot(t[0] - h[0], t[1] - h[1]) / (S * total);
        reach = Math.max(reach, lerp(1, Math.min(1.5, d * 1.02), P.feetW == null ? 1 : P.feetW));
      }
      reach *= lerp(1, 0.55, lf);
      L.a = total * share * reach; L.b = total * (1 - share) * reach;
      for (let i = 0; i < 3; i++) L.r[i] = L.def.r[i] * c.bd.legR * lerp(1, 0.8, lf);
    });

    // 4) 발
    if (GROUND.has(m)) groundFeet(); else airFeet(dt);
    for (const L of c.legs) solveLeg(L);

    // 5) 머리 · 얼굴 · 꼬리 · 몸통 출렁임
    updateHead(dt); updateFace(dt); updateTail(dt); updateJiggle(dt);
    flyStep(dt); // 탄 것의 리그는 몸을 다 움직인 뒤(줄·날개 뿌리가 이번 자리에 붙게)
  }

  const RELEASE_S = 0.25; // 활동이 갑자기 끝났을 때 든 발을 내려놓는 시간
  function groundFeet() {
    const c = cat, sweep = BETA * STRIDE * S, l = Math.max(clamp(c.loaf.x, 0, 1), ballK()), sv = clamp(c.sit.x, 0, 1), lv = clamp(c.lie.x, 0, 1), P = c.actP;
    c.legs.forEach((L, i) => {
      let off = 0, lift = 0;
      if (c.mode === "walk") {
        const p = (((c.gait + L.ph) % 1) + 1) % 1;
        if (p < BETA) off = sweep / 2 - sweep * (p / BETA); // 디딤: 몸이 나아가는 만큼 뒤로 → 발이 미끄러지지 않음
        else { const u = (p - BETA) / (1 - BETA); off = -sweep / 2 + sweep * smooth(u); lift = LIFTH * S * Math.sin(Math.PI * u); }
        const w = smooth(c.modeT / 0.22);
        L.off = lerp(L.off0, off, w); L.lift = lerp(L.lift0, lift, w);
      } else if (c.mode === "crouch") {
        L.lift = Math.max(0, L.lift - 2);
      } else { // 제자리로 한 발씩 정리
        const w = smooth((c.modeT - i * 0.05) / 0.2);
        L.off = lerp(L.off0, 0, w);
        const stepH = Math.min(Math.abs(L.off0) * 0.45, 6 * S);
        L.lift = Math.max(lerp(L.lift0, 0, w), stepH * Math.sin(Math.PI * w));
      }
      const h = hipWorld(L);
      let fx = h[0] + c.face * L.off, fy = floorY - PAW.ry * S - L.lift - (L.far ? 2.5 * S : 0);
      if (l > 0) { // 식빵: 발을 배 밑으로 완전히 접어 넣는다(몸 외곽 안쪽)
        const t = L2W(L.hip[0] + (L.front ? 0 : 7), 23); // 배 밑 가운데로
        fx = lerp(fx, t[0], l); fy = Math.min(lerp(fy, t[1], l), floorY - PAW.ry * S);
      }
      const ground = floorY - PAW.ry * S - (L.far ? 2.5 * S : 0);
      if (sv > 0) { // 앉기: 앞발은 가슴 아래를 곧게 짚는다
        let tx = h[0] + c.face * 3 * S;
        if (!L.front) { // 뒷다리: 실제 앉은 고양이처럼 뒤꿈치(가운데 관절)는 엉덩이 뒤쪽 바닥에, 발은 거기서 앞으로 바닥을 따라
          const A = L.a * S, B = L.b * S, ky = floorY - L.r[1] * S, dyk = ky - h[1];
          const kx = h[0] - c.face * Math.sqrt(Math.max(0, A * A - dyk * dyk));
          tx = kx + c.face * B * 0.97;
        }
        fx = lerp(fx, tx, sv); fy = lerp(fy, ground, sv);
      }
      if (lv > 0) { // 누워 자기: 앞발은 앞으로 쭉 뻗고, 뒷발은 배 밑으로
        const t = L.front ? [h[0] + c.face * 24 * S, ground] : L2W(L.hip[0] + 12, 23);
        fx = lerp(fx, t[0], lv); fy = Math.min(lerp(fy, t[1], lv), floorY - PAW.ry * S);
      }
      let t = null, w = 0;
      L.aim = null; L.onFace = null;
      if (P && P.feet && P.feet[i] && (P.feetW == null || P.feetW > 0)) { t = P.feet[i](L, h); w = P.feetW == null ? 1 : P.feetW; L.rel = null; L.aim = { at: t, w, face: L.onFace }; } // 활동: 이 발은 활동이 정한 자리로(붓 든 앞발, 기지개 등)
      else if (L.held) L.rel = { dx: L.held[0] - h[0], dy: L.held[1] - h[1], t0: time }; // 활동이 갑자기 끝났다(창이 움직여 떨어짐·act(null)): 든 발을 한 번에 내리지 않는다
      if (!t && L.rel) { // 든 자리(어깨 기준)에서 RELEASE_S 동안 같은 호로 내려놓는다 — 안 그러면 한 프레임에 발이 수십 단위 튀었다
        w = 1 - smooth((time - L.rel.t0) / RELEASE_S);
        if (w > 0) t = [h[0] + L.rel.dx, h[1] + L.rel.dy]; else L.rel = null;
      }
      if (t) {
        // 섞는 동안은 엉덩이(어깨) 둘레로 호를 그리며 옮기고, 중간엔 관절을 접어 몸 가까이로 든다.
        // (곧게 섞으면 발이 어깨 바로 옆을 스쳐 관절이 휙 돌고, 반지름을 그대로 두면 바닥을 쓸며 앞으로 크게 뻗는다)
        // 각도는 몸 앞쪽을 0 으로 재서 섞는다: 항상 앞을 지나가는 호(바로 위·아래 사이를 오갈 때 뒤로 도는 일 없이)
        const fa = Math.atan2(c.face * Math.sin(c.rot), c.face * Math.cos(c.rot));
        const a0 = wrapAng(Math.atan2(fy - h[1], fx - h[0]) - fa), a1 = wrapAng(Math.atan2(t[1] - h[1], t[0] - h[0]) - fa);
        const a = fa + lerp(a0, a1, w), r = lerp(Math.hypot(fx - h[0], fy - h[1]), Math.hypot(t[0] - h[0], t[1] - h[1]), w) * (1 - 0.3 * Math.sin(Math.PI * w));
        fx = h[0] + Math.cos(a) * r; fy = Math.min(h[1] + Math.sin(a) * r, Math.max(t[1], floorY - PAW.ry * S));
      }
      L.held = t && !L.rel ? [fx, fy] : null;
      L.foot.set(fx, fy);
      L.ptMode = "";
    });
  }

  function airFeet(dt) {
    const c = cat;
    for (const L of c.legs) {
      L.held = null; L.rel = null; // 공중·잡힘은 발이 스프링으로 따라온다(내려놓기 필요 없음). 내린 뒤 옛 자리에서 다시 내려놓지 않게
      let t, k = 420, d = 32;
      if (c.mode === "grabbed" && L.front) { // 앞발: 힘 빼고 아래로 대롱대롱
        const h = hipWorld(L);
        t = [h[0] + c.face * 2 * S, h[1] + (L.a + L.b) * 0.95 * S]; k = 150; d = 7.5;
      } else {
        let tl;
        if (c.mode === "air") {
          const down = c.vy > 0; // 내려올 땐 앞발을 뻗어 착지 준비
          tl = L.front ? (down ? [L.hip[0] + 6, L.hip[1] + 25] : [L.hip[0] + 10, L.hip[1] + 15])
                       : (down ? [L.hip[0] - 2, L.hip[1] + 25] : [L.hip[0] - 11, L.hip[1] + 13]);
        } else if (c.mode === "fall") tl = [L.hip[0] + (L.front ? 3 : -2), L.hip[1] + 26];
        else tl = [L.hip[0] + 12, L.hip[1] + 11]; // 뒷발: 배 쪽으로 오므림
        t = L2W(tl[0], tl[1]);
      }
      const ft = c.fly && RIDE_SPECS[c.fly.key].foot ? RIDE_SPECS[c.fly.key].foot(c.fly, L) : null; // 풍선 줄을 쥔 앞발
      if (ft) t = ft;
      if (L.ptMode !== c.mode) { // 상태가 바뀐 첫 스텝: 몸의 속도를 물려받는다
        L.ptMode = c.mode; L.pt = t; L.foot.vx = c.vx; L.foot.vy = c.vy;
      }
      follow(L.foot, t[0], t[1], L.pt[0], L.pt[1], k, d, dt);
      L.pt = t;
    }
  }

  /** 마우스 방향을 머리 기준 -1..1 로. 귀·수염·고개가 같이 쓴다. */
  function lookVec() {
    const p = cat.pupil;
    return [clamp(p.x / 3.4, -1, 1), clamp(p.y / 3.4, -1, 1)];
  }

  function updateHead(dt) {
    const c = cat, m = c.mode, ex = expression(), P = c.actP;
    const l = clamp(c.loaf.x, 0, 1.15), sv = clamp(c.sit.x, 0, 1), lv = clamp(c.lie.x, 0, 1);
    // 머리는 목 주변 외곽 출렁임도 같이 탄다
    let anc = jigged(HEAD_ANCHOR[0] - 3 * l, HEAD_ANCHOR[1] + 8 * l, NECK_PROBE, 0.8);
    if (lv > 0) anc = [anc[0] + c.face * 8 * S * lv, lerp(anc[1], floorY - 30 * S, lv)]; // 누워 자기: 앞발 위에 머리를 얹는다
    if (sv > 0) { // 앉으면 몸이 뒤로 기운 만큼 머리도 뒤로 밀려 보인다: 서 있을 때처럼 어깨보다 조금 앞(앞발 위)에 둔다
      const sh = c.legs[NEAR_FRONT].hipW, base = L2W(HEAD_ANCHOR[0], HEAD_ANCHOR[1]);
      anc = [anc[0] + (sh[0] + c.face * 8 * S - base[0]) * sv, anc[1]];
    }
    c.headAnc0 = anc; // 활동이 옮기기 전 자리(목 기준). 활동이 머리를 끌어도 여기서 HEAD_REACH 까지만
    if (P && P.head) {
      const a = P.head(anc), dx = a[0] - anc[0], dy = a[1] - anc[1], d = Math.hypot(dx, dy), lim = HEAD_REACH * S;
      anc = d > lim ? [anc[0] + (dx / d) * lim, anc[1] + (dy / d) * lim] : a;
    }
    // 머리 쓰다듬기: 눌렸다가 말랑함만큼 출렁이며 돌아오고, 기분 좋으면 손 쪽으로 고개를 기울여 기댄다(손을 따라간다)
    const sf = c.soft ** 0.7;
    c.headPress.step(0, lerp(900, 260, sf), lerp(40, 9, sf), dt); c.headPress.x = clamp(c.headPress.x, -0.15, 0.2);
    const leanOn = leaning(), lean = leanOn ? leanSide() : 0; // 손 쪽으로 조금 옮기고 손에 밀어 올린다
    anc = [anc[0] + lean * 3 * S, anc[1] + c.headPress.x * 18 * S - (leanOn ? 1.5 * S : 0)];
    const vy0 = c.head.vy, ball = ballK() > 0.5; // 공: 머리는 돌아가는 몸에 딱 붙는다(따라오면 삐져나온다)
    if (ball) c.head.set(anc[0], anc[1]);
    else follow(c.head, anc[0], anc[1], c.headAnc[0], c.headAnc[1], m === "grabbed" ? 760 : 560, m === "grabbed" ? 42 : 30, dt);
    // 목은 늘어나지 않는다: 머리는 제자리에서 조금만(잡혔을 땐 3, 평소 6) 늦게 따라온다.
    // 스프링만 두면 목덜미를 잡고 세게 흔들거나 뛰어오를 때 머리가 수십 단위나 뒤처져서, 그 사이를 잇는 목이 길게 빠져 보였다.
    { const gx = c.head.x - anc[0], gy = c.head.y - anc[1], gd = Math.hypot(gx, gy), gm = (m === "grabbed" ? 3 : 6) * S;
      if (gd > gm) {
        c.head.x = anc[0] + (gx / gd) * gm; c.head.y = anc[1] + (gy / gd) * gm;
        const vn = (c.head.vx * gx + c.head.vy * gy) / gd; // 더 멀어지려는 속도는 덜어 낸다
        if (vn > 0) { c.head.vx -= (vn * gx) / gd; c.head.vy -= (vn * gy) / gd; }
      } }
    c.headAnc = anc;
    c.headAy = ball ? 0 : (c.head.vy - vy0) / dt;
    const [lx, ly] = lookVec();
    let tt = 0.05 * Math.sin(time * 0.8) + ly * 0.12 * c.face; // 마우스가 위에 있으면 고개를 든다
    if (ex === "curious") tt += 0.16 * c.face;
    if (m === "lie") tt = 0.1 * c.face;
    if (P && P.tt != null) tt = P.tt * c.face;
    tt += (addOf("tt") + (feelShows() ? feel.tilt : 0)) * c.face; // 기분: 외롭거나 소심하면 고개를 숙이고, 들뜨면 든다
    if (c.petSulk > 0) tt -= 0.12 * c.face; // 짜증: 코를 살짝 들고 고개를 돌린다
    if (doorway.passing) tt += 0.13 * c.face; // 고양이 문: 고개를 숙이고 이마로 민다
    tt += 0.2 * lean; // 정수리를 손 쪽으로(화면 기준 회전)
    if (m === "grabbed") tt = -0.2 * c.face + 0.05 * Math.sin(time * 1.4);
    else if (m === "crouch") tt = 0.06 * c.face;
    c.headTilt.step(tt, 120, 12, dt);
    c.headRot = c.rot * 0.38 * (1 - sv) + c.headTilt.x + (rollRot() + flipRot()) * 0.62; // 몸이 기울어도 머리는 덜 기운다(앉으면 머리는 수평). 데굴데굴 구를 땐 몸과 같이 돈다

    let earT = { idle: 0, walk: -0.06, crouch: 0.18, air: -0.08, land: 0.1, grabbed: 0.5, fall: 0.22, shake: 0, loaf: 0.12, sit: 0.04, lie: 0.3 }[m] ?? 0;
    if (P && P.ear != null) earT = P.ear;
    if (m === "land" && c.calm > 0) earT = c.hardLand ? 0.28 : 0.2; // 놀라 귀를 살짝 눕힌다(터는 게 아니라 눕혔다 푼다)
    if (flying()) earT = c.fly.startle > 0 || (c.fly.why === "back" && c.fly.t < 0.5) ? 0.5 : c.fly.why === "down" ? 0.14 : -0.06;
    earT += addOf("ear") + feel.ear + (hp.on ? 0.07 : 0); // 기분: 들뜨면 쫑긋, 삐지거나 소심하면 뒤로 · 쓴 헤드폰이 귀를 살짝 누른다
    const sg = activeTailSign(); if (sg && m !== "grabbed" && TAIL_SIGNS[sg].ear != null) earT = TAIL_SIGNS[sg].ear; // 꼬리 신호와 같이: 화나면 귀를 젖힌다
    if (c.petSulk > 0 && m !== "grabbed") earT = Math.max(earT, 0.42); // 너무 만져 짜증: 귀를 뒤로 젖힌다
    if (ex === "curious") earT -= 0.14;
    if (ex === "sleepy") earT += 0.28;
    c.ears.forEach((e, i) => {
      const side = i === 0 ? -1 : 1;
      e.v += -c.headAy * 0.00009 / S; // 관성으로 귀가 출렁
      // 마우스 쪽으로 두 귀가 같이 돈다 (그리기에서 좌우가 뒤집히므로 side 를 곱해 되돌린다)
      if (ball) e.set(earT); else e.step(earT + side * lx * 0.3 * c.face, 170, c.calm > 0 ? 26 : 9, dt); // 닿은 직후 멈칫 동안은 되튐 없이
    });
    c.twitchT -= dt;
    if (c.twitchT < 0 && ex !== "sleepy") { c.twitchT = rand(2.2, 6); c.ears[Math.random() < 0.5 ? 0 : 1].v += rand(4, 6) * (Math.random() < 0.5 ? 1 : -1); }
    c.whisk.v += (-c.headAy * 0.00004) / S;
    c.whisk.step(ly * 0.32 + (ex === "dangle" || ex === "sleepy" ? 0.2 : 0), 300, 10, dt); // 수염은 시선 위아래를 따라 기운다
  }

  function updateFace(dt) {
    const c = cat, m = c.mode, ex = expression();
    c.blinkT -= dt;
    let lidT = 0;
    if (m === "grabbed" && c.modeT > 0.45) lidT = 0.52; // 체념한 반쯤 감은 눈
    else if (m === "crouch") lidT = 0.12;
    else if (m === "land" && c.modeT < 0.16 && !(c.calm > 0)) lidT = 0.45; // 멈칫(calmLand)은 눈을 찡그리지 않고 크게 뜬다
    else if (ex === "sleepy") lidT = 1;
    else if (m === "loaf" && ex === "idle") lidT = 0.38; // 식빵 굽는 느긋한 눈
    lidT = Math.max(lidT, feel.lid); // 기분: 편안·외로움·삐짐은 눈을 조금 내리깐다
    if (c.actP && c.actP.lid != null) lidT = c.actP.lid;
    const sg = activeTailSign(); if (sg && m !== "grabbed" && TAIL_SIGNS[sg].lid != null) lidT = TAIL_SIGNS[sg].lid; // 짜증은 반쯤 감은 눈, 놀람·화남은 번쩍
    if (c.petSulk > 0 && m !== "grabbed") lidT = Math.max(lidT, 0.38); // 너무 만져 짜증: 시큰둥하게 반쯤 감은 눈
    // 깜빡임: 웃고 있거나(웃는 눈) 이미 거의 감고 있으면 건너뛴다(아치가 사라졌다 나타나 깜빡이는 것처럼 보이지 않게)
    if (c.blinkT < 0) { c.blinkT = rand(2, 5.5); if (c.smile.x < 0.08 && ex !== "happy" && ex !== "nyang" && lidT < 0.8 && c.lid.x < 0.8) c.blinkP = 0; }
    if (c.blinkP >= 0 && (c.smile.x > 0.08 || ex === "happy" || ex === "nyang")) c.blinkP = -1;
    if (c.blinkP >= 0) { c.blinkP += dt; c.blinkFast = 0.2; if (c.blinkP < 0.08) lidT = 1; else c.blinkP = -1; }
    // 깜빡일 땐 빠르게, 졸려서 감거나 뜰 땐 눈꺼풀이 내려오는 게 보이도록 천천히(약 0.3초)
    c.blinkFast = Math.max(0, c.blinkFast - dt);
    const fast = c.blinkFast > 0 || ballK() > 0.5; // 공으로 말 땐 눈을 바로 꼭 감는다
    c.lid.step(lidT, fast ? 900 : 230, fast ? 55 : 28, dt);
    c.lidCross.step(m !== "grabbed" && (c.petSulk > 0 || sg === "thump") ? 1 : feelShows() ? feel.cross : 0, 120, 22, dt); // 시큰둥한 눈(삐짐·짜증)만 윗눈꺼풀이 곧다
    c.eyeWide.step(ex === "surprised" || sg === "puff" || sg === "angry" ? 1 : 0, 230, 28, dt); // 놀람·화남: 늘 살짝 내려온 눈꺼풀(올라간 눈·시크한 눈)도 번쩍 올라간다
    // 웃는 눈: 아래 눈꺼풀이 올라와 위쪽 초승달(^)만 남는다
    c.smile.step((ex === "happy" || ex === "nyang") && !(c.petSulk > 0) ? 1 : 0, 170, 24, dt); c.smile.x = clamp(c.smile.x, 0, 1); // 짜증 중엔 웃지 않는다
    // 웃는 눈이 이긴다: 아래 눈꺼풀이 올라온 만큼 위 눈꺼풀은 물러난다. 자세(세수·기지개 …)가 감긴 눈을 쥐고 있을 때 쓰다듬으면
    // 위아래가 같이 덮어 눈이 통째로 사라졌다(사용자)
    c.lid.x = clamp(c.lid.x, 0, 1 - c.smile.x);

    // 링 눈: 눈동자가 작을수록 색 테두리가 두껍다
    let ps = 1;
    if (ex === "surprised") ps = 0.55; else if (m === "air") ps = 0.8;
    else if (ex === "curious") ps = 1.12; else if (ex === "dangle") ps = 0.95;
    if (m === "shake" && c.tidy) ps = c.tidy.ps; // 놓인 뒤 멈칫: 놀라 눈동자가 커졌다 돌아온다
    if (m === "land" && c.calm > 0) ps = c.hardLand ? 1.3 : 1.18; // 닿은 멈칫: 눈동자가 조금 커졌다 돌아온다
    c.pupilSize.step(ps * feel.pupil, 200, 20, dt);

    let tx = 0, ty = 0;
    if (snowU != null && !c.act) { if (glanceLeft > 0) glanceLeft -= dt; else if ((glanceIn -= dt) < 0) { glanceIn = rand(25, 60); glanceLeft = 1.8; } }
    const tgt = lookTarget();
    if (tgt) { // 커서(또는 활동 중 보는 것: 붓 끝, 나비)를 바라봄
      const e = H2W(FO, 1);
      const [lx0, ly] = rotv(tgt[0] - e[0], tgt[1] - e[1], -c.headRot);
      const lx = lx0 * (Math.sign(c.turn.x) || 1);
      const dd = Math.hypot(lx, ly) || 1, mag = Math.min(1, dd / (140 * S)) * 3.4;
      tx = (lx / dd) * mag; ty = (ly / dd) * mag;
    } else if (ex !== "sleepy") { // 커서가 없으면 두리번(졸 때는 가운데 — 감은 눈으로 고개만 마우스를 따라다녔다, 사용자 2026-12-26)
      c.saccadeT -= dt;
      if (c.saccadeT < 0) { c.saccadeT = rand(0.8, 2.4); c.saccade = [rand(-2.6, 2.6), rand(-1.6, 1.6)]; }
      [tx, ty] = c.saccade;
    }
    if (ex === "dangle") ty = Math.max(ty, 1.6);
    if (c.petSulk > 0 && c.mode !== "grabbed") { tx = -2.8; ty = -0.6; } // 짜증: 손(앞)에서 눈을 돌려 뒤쪽 위를 본다
    c.pupil.step(tx, ty, 220, 22, dt);
  }

  /* ---------- 꼬리: 버렛 체인 + '근육' 목표 곡선 ---------- */
  // 기분·상태별 목표 자세. base·curl·hook 은 각도(도), amp 는 물결 크기, freq 는 물결 속도(rad/s).
  // 물결은 뿌리에서 끝으로 늦게 전해져서, 파닥이지 않고 천천히 휘감는다.
  /* ---------- 꼬리 ----------
     마디마다 '각도'를 스프링으로 움직이고, 위치는 뿌리부터 이어 붙인다(정방향 운동학).
     예전처럼 점 위치를 서로 당겨 맞추면 감쇠가 약해 스스로 바르르 떨렸다. 각도 스프링은 임계 감쇠(zeta = 1)라 떨지 않는다.
     움직임은 실제 고양이 꼬리 언어를 따른다.
       편안함   : 낮고 느슨한 곡선. 대부분 가만히, 가끔 느리게 흔들다 쉬고, 가끔 끝만 한 번 까딱
       행복     : 꼬리를 세우고 끝을 물음표처럼 말기(친근함 신호). 끝 갈고리가 천천히 숨 쉬듯 말렸다 풀린다
       궁금     : 반쯤 세우고 끝만 자주 까딱
       졸림·식빵: 내려놓고 거의 움직이지 않음. 아주 가끔 느린 까딱
       점프 준비: 낮게 깔고 끝을 살랑(사냥 직전)
       잡힘     : 힘이 빠져 중력대로 늘어지고, 흔들면 데롱데롱 */
  // base·curl·hook: 각도(도). sway: 느린 흔들림 진폭(끝 기준°), period: 주기(초, 0 이면 걸음에 맞춤), still: 쉬는 비율
  // flick: [최소 간격, 최대 간격, 진폭°, 길이(초)]. dyn: w0 고유진동수, zeta 감쇠비, grav·inert 중력·몸 가속을 받는 정도
  const TAIL_CALM = { w0: 8, zeta: 1, grav: 0, inert: 0.3 };
  // 앉은 꼬리는 두 가지를 앉을 때마다 번갈아:
  //   흘러내림 뿌리에서 엉덩이를 타고 바닥으로 흘러내려 바닥을 따라 뒤로 눕고, 끝만 살짝 든다
  //   감기     흘러내린 꼬리를 바닥을 따라 앞으로 감아 와서, 끝은 앞발 옆에서 말아 올린다(이땐 꼬리를 몸 앞에 그린다)
  // 각도는 몸 기준이라 앉아 기운 만큼(약 28°) 실제로는 더 아래를 향하고, 바닥에 닿은 마디는 바닥을 따라 눕는다.
  // 감기는 tailS.wrap(0→1)으로 흘러내린 모양에서 섞는다: 마디가 '아래'를 지나 앞으로 돌아오고, 그 사이 바닥에 닿은 마디는
  // 바닥에 비친 것처럼 짧아졌다 길어진다(옆으로 쓸며 감는 3D 동작을 옆모습으로).
  const SIT_TAIL = { base: 132, curl: 5, hook: 20 }, WRAP_TAIL = { base: 130, curl: -12, hook: -15 };
  function sitTail(o = {}) {
    const c = cat;
    if (!c.sitStyle) { c.sitStyle = c.sitNext || "wrap"; c.sitNext = c.sitStyle === "wrap" ? "drape" : "wrap"; }
    c.sitTailT = time; // 앉은 꼬리를 쓰는 중(식빵·선 채 쓰는 활동 꼬리도 — updateTail 이 이걸 보고 모양을 지킨다)
    return { ...SIT_TAIL, wrap: c.sitStyle === "wrap" ? 1 : 0, sway: 2.5, period: 8, still: 0.4, flick: [4, 9, 14, 0.5], dyn: TAIL_CALM, ...o };
  }

  /* ---------- 꼬리 언어 ----------
     고양이 꼬리 신호를 모양(base·curl·hook) + 움직임(sway·flick·thump·quiver) + 털(puff) + 귀·눈으로 하나씩 정의하고,
     기분과 사건에 맞춰 고른다. 꼬리 하나만으로 단정하지 않고 귀·눈과 같이 보여 준다.
       수평 level    보통 상태(기본 기분)            세우기 up       인사·반가움(마우스가 다시 나타나면, 행복하게 걸을 때)
       물음표 question 친근함·관심(행복)             떨기 quiver     흥분·좋음(클릭하면 바르르)
       살랑살랑 sway  관심·집중(궁금, 사냥 준비)       내리기 down     겁·불안(높이서 떨어진 뒤 꼬리를 감아 내림)
       꼬리펑 puff    깜짝·무서움(잡히는 순간 털이 섬)  세워 부풀리기 angry 화남·경고(자꾸 잡거나 연타하면, 귀를 젖힌다)
       탁탁 thump    짜증(잡혔다 풀려난 뒤·연타: 앉아 있으면 바닥을 탁탁, 서 있으면 낮게 휙휙) */
  const TAIL_SIGNS = {
    level: { name: "수평", base: 186, curl: 3.5, hook: 7, sway: 11, period: 7, still: 0.3, flick: [5, 10, 18, 0.5], dyn: TAIL_CALM },
    up: { name: "세우기", base: 262, curl: 0.5, hook: 6, sway: 3, period: 5, still: 0.3, flick: [3, 6, 8, 0.5], ear: -0.05, dyn: { w0: 9, zeta: 1, grav: 0, inert: 0.3 } },
    question: { name: "물음표", base: 250, curl: 2, hook: 17, sway: 6, period: 6, still: 0.2, breath: 5, flick: [7, 13, 9, 0.6], dyn: TAIL_CALM },
    quiver: { name: "떨기", base: 264, curl: 0.5, hook: 5, sway: 0, period: 0, flick: null, quiver: 1, ear: -0.08, dyn: { w0: 10, zeta: 1, grav: 0, inert: 0.3 } },
    sway: { name: "살랑살랑", base: 180, curl: 7, hook: 6, sway: 16, period: 2.6, still: 0, flick: [3, 6, 10, 0.4], dyn: TAIL_CALM },
    down: { name: "내리기", base: 114, curl: -7, hook: 0, sway: 0, period: 0, flick: null, ear: 0.32, dyn: { w0: 7, zeta: 1, grav: 0.2, inert: 0.3 } },
    puff: { name: "꼬리펑", base: 176, curl: 1, hook: 0, sway: 0, period: 0, flick: null, puff: 1, ear: 0.4, lid: 0, dyn: { w0: 10, zeta: 0.9, grav: 0, inert: 0.3 } },
    angry: { name: "세워 부풀리기", base: 256, curl: -3, hook: -6, sway: 0, period: 0, flick: null, puff: 1, ear: 0.6, lid: 0, dyn: { w0: 10, zeta: 0.9, grav: 0, inert: 0.3 } },
    thump: { name: "탁탁", base: 172, curl: 5, hook: 4, sway: 24, period: 0.8, still: 0, flick: null, ear: 0.18, lid: 0.32, dyn: { w0: 16, zeta: 0.75, grav: 0, inert: 0.3 } },
  };
  /** 지금 보여 줄 꼬리 신호: 미리보기로 고른 것 > 사건으로 잠깐 나오는 것. */
  function activeTailSign() {
    const c = cat;
    if (c.tailForce) return c.tailForce;
    return c.tailEp && c.tailEp.t < c.tailEp.dur ? c.tailEp.key : null;
  }
  /** 사건에 맞춰 꼬리 신호를 잠깐(dur 초) 보여 준다. 앱에서도 __neko.tail("thump") 처럼 부를 수 있다. */
  function startTailEp(key, dur = 2.6) { if (TAIL_SIGNS[key]) cat.tailEp = { key, t: 0, dur }; }
  /** 신호의 꼬리 동작. 앉아 있을 땐 바닥에 둔 꼬리로 바꿔 읽는다: 탁탁은 바닥을 치고, 내리기는 몸에 바짝 감고,
   *  꼬리펑은 흘러내린 채로 부풀리고, 수평·살랑살랑은 바닥의 꼬리 끝으로. */
  function signTail(key) {
    const g = TAIL_SIGNS[key], sv = clamp(cat.sit.x, 0, 1);
    if (sv > 0.5) {
      if (key === "thump") return { ...g, ...SIT_TAIL, hook: 3, wrap: 0, sway: 2, period: 8, thump: 1, dyn: { w0: 16, zeta: 0.75, grav: 0, inert: 0.3 } };
      if (key === "down") return { ...g, ...SIT_TAIL, wrap: 1, sway: 0 };
      if (key === "puff") return { ...g, ...SIT_TAIL, wrap: 0 };
      if (key === "level") return sitTail();
      if (key === "sway") return sitTail({ sway: 9, period: 2.6, still: 0 });
    }
    return g;
  }
  /** 탁탁: 들었다가(0.55) 바닥으로 내리치고(0.13) 잠깐 쉰다. 0..1 */
  const thumpLift = (ph) => (ph < 0.55 ? smooth(ph / 0.55) : ph < 0.68 ? 1 - smooth((ph - 0.55) / 0.13) : 0);
  function tailBehavior() {
    const c = cat, ex = expression(), sign = activeTailSign();
    if (doorway.passing) return { base: 158, curl: 2, hook: 0, sway: 0, period: 0, flick: null, dyn: { w0: 8, zeta: 1, grav: 0.2, inert: 0.4 } }; // 고양이 문: 낮게 끌려 문짝에 안 걸린다
    if (sign && c.mode !== "grabbed") return signTail(sign);
    if (c.landFx && c.actP && c.actP.tail) return c.actP.tail; // 착지 동작: 짠·히어로는 세운 꼬리
    if (flying() && RIDE_SPECS[c.fly.key].tail) return RIDE_SPECS[c.fly.key].tail; // 탈것이 정한 꼬리(비눗방울 안: 배 쪽으로 만다)
    if (flying()) { // 날 땐 꼬리로 균형: 몸이 앞으로 기울면 꼬리를 내리고, 뒤로 기울면 든다
      const lean = clamp(c.rot * c.face, -0.6, 0.6) / DEG;
      return { base: 196 - lean * 0.8, curl: 6, hook: 8, sway: reduced.matches ? 0 : 6, period: 1.6, flick: null, dyn: { w0: 5, zeta: 0.55, grav: 0.3, inert: 0.8 } };
    }
    switch (c.mode) {
      // 걷기·점프: 잡혔을 때처럼 힘을 빼고(약한 스프링 + 몸의 관성을 그대로) 몸 움직임에 늦게 따라오며 살랑인다.
      // 실제로 흔들리는 빠르기(약 1Hz)·감쇠(약 0.45)를 잡혔을 때와 맞췄다.
      case "walk":
        // 행복하면 꼬리를 세우고 걸어온다(인사). 그 밖엔 힘을 빼고 늦게 따라오며 살랑
        if (c.mood === "happy") return { ...TAIL_SIGNS.up, sway: 7, period: 0, flick: null, dyn: { w0: 7, zeta: 0.6, grav: 0, inert: 0.7 } };
        return { base: 228, curl: 8, hook: 10, sway: 9, period: 0, flick: null, dyn: { w0: 5, zeta: 0.5, grav: 0.1, inert: 1 } };
      case "crouch": return { base: 194, curl: 4, hook: 4, sway: 10, period: 0.6, flick: null, dyn: { w0: 6, zeta: 0.55, grav: 0.3, inert: 1 } };
      case "air": return { base: 198, curl: 5, hook: 0, sway: 0, flick: null, dyn: { w0: 5, zeta: 0.45, grav: 1, inert: 1 } };
      case "fall": return { base: 198, curl: 5, hook: 0, sway: 0, flick: null, dyn: { w0: 4, zeta: 0.6, grav: 1, inert: 1 } };
      case "grabbed": return { base: 168, curl: -10, hook: 0, sway: 0, flick: null, dyn: { w0: 2.4, zeta: 1.2, grav: 1, inert: 1 } }; // 힘 빼고 배 쪽으로, 흔들면 몇 번 데롱이다 멈춤
      case "land": case "shake": return { base: 205, curl: 7, hook: 3, sway: 0, flick: null, dyn: { w0: 5, zeta: 0.5, grav: 0.5, inert: 1 } };
      case "loaf": return { base: 172, curl: 4.5, hook: 6, sway: 4, period: 9, still: 0.4, flick: [6, 12, 12, 0.7], dyn: TAIL_CALM }; // 바닥에 내려놓은 꼬리
      case "sit": return sitTail(); // 앉기: 바닥으로 흘러내린 꼬리
      // 누워 자기: 바닥에 길게, 꿈꾸듯 아주 가끔 까딱
      case "lie": return { base: 178, curl: -2, hook: 8, sway: 2, period: 12, still: 0.5, flick: [7, 15, 12, 0.8], dyn: TAIL_CALM };
      case "act": if (c.actP && c.actP.tail) return c.actP.tail; break;
    }
    if (ex === "happy" || ex === "nyang") return TAIL_SIGNS.question; // 친근함
    if (ex === "sleepy") return { base: 186, curl: 6, hook: 0, sway: 3, period: 10, still: 0.4, flick: [7, 14, 10, 0.8], dyn: TAIL_CALM };
    if (ex === "curious") return TAIL_SIGNS.sway; // 관심·집중: 낮게 살랑살랑
    return TAIL_SIGNS.level; // 보통: 수평
  }
  const wrapAng = (a) => a - TAU * Math.round(a / TAU);
  /** 마디 i(1..)의 목표 방향(월드 각도, 라디안). */
  function tailGoal(i) {
    const c = cat, P = c.tailS, v = (i - 0.5) / TAIL_K + 0.5, f = v / 11; // v: 예전 10마디 기준 위치(마디 가운데)
    const hookN = Math.max(0, v - 7); // 끝 3/10 만 더 말린다
    const tipW = smooth((v - 6) / 4);  // 까딱은 끝 4/10 에
    const wave = P.sway * P.env * Math.pow(f, 1.2) * Math.sin(P.phase - v * 0.33);
    let th = (P.base + v * P.curl + hookN * (P.hook + P.breath) + wave + (P.flick + addOf("tail")) * tipW) * DEG;
    if (P.thump > 0.01) th += P.thump * 80 * DEG * smooth((f - 0.2) / 0.6) * thumpLift(P.thumpPh); // 바깥 절반을 들었다 내리친다
    if (P.wrap > 0.001) th = lerp(th, (WRAP_TAIL.base + v * WRAP_TAIL.curl + hookN * WRAP_TAIL.hook - wave - P.flick * tipW) * DEG, P.wrap); // 감은 꼬리: 끝 흔들림은 위로
    return Math.atan2(Math.sin(th), Math.cos(th) * c.face) + c.rot;
  }
  function tailAnchor() {
    return jigged(TAIL_ROOT[0], TAIL_ROOT[1] + 6 * clamp(cat.loaf.x, 0, 1), TAIL_PROBE);
  }
  function updateTail(dt) {
    const c = cat, B = feelTail(tailBehavior()), P = c.tailS, F = c.tailFlick, moving = !reduced.matches;
    // 앉은 꼬리를 한동안 안 쓰면(일어나면) 다음엔 다른 꼬리로. 예전엔 앉기(sit)만 봐서 식빵·선 채 쓰는 앉은 꼬리는 매 프레임 지워져 감기·늘어뜨리기를
    // 번갈아 골랐다 — 감은 정도가 0.5 언저리에서 오르내려 꼬리가 몸 앞·뒤로 프레임마다 바뀌었다(사용자: 소파에서 식빵 구우면 깜빡깜빡)
    if (time - (c.sitTailT ?? -Infinity) > 0.25) c.sitStyle = null;
    c.tailFront = P.wrap > 0.5; // 앞으로 감은 꼬리는 몸·뒷다리 앞에
    // 자세·성질은 천천히 바꾼다(기분이 바뀌어도 꼬리가 한 번에 튀지 않게)
    const k = 1 - Math.exp(-dt * 3.2), kd = 1 - Math.exp(-dt * 6);
    for (const key of ["base", "curl", "hook", "sway"]) P[key] = lerp(P[key], B[key], k);
    P.wrap = lerp(P.wrap, B.wrap || 0, 1 - Math.exp(-dt * 2.2)); // 감기·풀기는 조금 천천히
    P.thump = lerp(P.thump, B.thump || 0, k); P.quiver = lerp(P.quiver, B.quiver || 0, 1 - Math.exp(-dt * 8));
    c.puffHold = Math.max(0, c.puffHold - dt);
    const puffT = Math.max(B.puff || 0, c.puffHold > 0 ? 1 : 0); // 털은 순식간에 서고 천천히 가라앉는다
    P.puff = lerp(P.puff, puffT, 1 - Math.exp(-dt * (puffT > P.puff ? 14 : 1.4)));
    if (P.thump > 0.01) {
      const ph0 = P.thumpPh; P.thumpPh = (P.thumpPh + dt / 0.95) % 1;
      if (ph0 < 0.66 && P.thumpPh >= 0.66 && P.thump > 0.5 && moving) { const e = c.tail[c.tail.length - 2]; for (let i = 0; i < 3; i++) effects.push({ kind: "puff", x: e.x + (i - 1) * 3 * S, y: floorY - 1.5 * S, vx: (i - 1) * 14 * S, vy: -10 * S, t: 0, life: 0.4, r: 1.3, col: theme.floor === THEMES.dark.floor ? "rgba(200,190,210,0.55)" : "rgba(120,108,96,0.45)" }); }
    }
    P.breath = lerp(P.breath, moving && B.breath ? B.breath * Math.sin(time * 1.4) : 0, k);
    for (const key of ["w0", "zeta", "grav", "inert"]) P[key] = lerp(P[key], B.dyn[key], kd);
    // 느린 흔들림: 걸을 땐 걸음에 맞춰 한 번씩, 쉴 땐 느린 주기로. still 만큼은 거의 멈춰서 쉰다
    if (B.period) P.phase += (TAU / B.period) * dt;
    // 걸을 땐 두 걸음에 한 번: 꼬리가 스스로 흔들리는 빠르기와 비슷해서, 몸보다 한 박자 늦게 크게 살랑인다
    else if (c.mode === "walk") P.phase = lerp(P.phase, P.phase + wrapAng(c.gait * Math.PI - P.phase), k);
    const e = 0.5 + 0.5 * Math.sin(time * 0.21 + 1.3 * Math.sin(time * 0.07));
    P.env = lerp(P.env, moving ? (B.still ? smooth((e - B.still * 0.6) / 0.4) : 1) : 0, k);
    // 끝 까딱: 무작위 간격으로 한 번씩, 빠르게 올렸다 천천히 내린다
    if (!B.flick || !moving) F.next = Math.max(F.next, time + 1.5);
    else if (F.t0 < 0 && time >= F.next) { F.t0 = time; F.dur = B.flick[3]; F.amp = B.flick[2] * (Math.random() < 0.7 ? 1 : -0.7); }
    P.flick = 0;
    if (F.t0 >= 0) {
      const u = (time - F.t0) / F.dur;
      if (u >= 1) { F.t0 = -1; F.next = time + (B.flick ? rand(B.flick[0], B.flick[1]) : 2); }
      else P.flick = F.amp * Math.sin(Math.PI * Math.pow(u, 0.7));
    }

    // 뿌리(엉덩이)의 가속도: 몸이 갑자기 움직이면 꼬리가 관성으로 늦게 따라온다
    const anc = tailAnchor(), R = c.tailRoot;
    if (!R.init) Object.assign(R, { x: anc[0], y: anc[1], vx: 0, vy: 0, ax: 0, ay: 0, init: true });
    const vx = (anc[0] - R.x) / dt, vy = (anc[1] - R.y) / dt, lim = 25000 * S;
    R.ax = lerp(R.ax, clamp((vx - R.vx) / dt, -lim, lim), 0.25);
    R.ay = lerp(R.ay, clamp((vy - R.vy) / dt, -lim, lim), 0.25);
    R.x = anc[0]; R.y = anc[1]; R.vx = vx; R.vy = vy;

    const A = c.tailA, n = A.length, seg = TAIL_SEG * S;
    // KB·CB: 이웃 마디끼리 굽힘 강성·감쇠(사슬이 한 몸처럼). 마디가 짧아진 만큼(1/TAIL_K) 키워서 길이당 뻣뻣함은 그대로
    const K = P.w0 * P.w0, C = 2 * P.zeta * P.w0, KB = 90 * TAIL_K * TAIL_K, CB = 9 * TAIL_K * TAIL_K;
    const Lh = (n - 1) * seg * 0.5; // 중력·관성은 꼬리 전체에 고르게(뿌리 쪽만 세게 받으면 끝이 갈고리처럼 꺾인다)
    const gx = -R.ax * P.inert, gy = 1150 * S * P.grav - R.ay * P.inert;
    const goal = [0];
    for (let i = 1; i < n; i++) goal.push(tailGoal(i));
    const acc = [0];
    for (let i = 1; i < n; i++) {
      const a = A[i].a, prevA = i === 1 ? goal[1] : A[i - 1].a, prevW = i === 1 ? 0 : A[i - 1].w;
      let bend = wrapAng(prevA - a), bendW = prevW - A[i].w;
      if (i < n - 1) { bend += wrapAng(A[i + 1].a - a); bendW += A[i + 1].w - A[i].w; }
      const tq = (gx * -Math.sin(a) + gy * Math.cos(a)) / Lh;
      acc.push(K * wrapAng(goal[i] - a) - C * A[i].w + KB * bend + CB * bendW + tq);
    }
    for (let i = 1; i < n; i++) { A[i].w += acc[i] * dt; A[i].a += A[i].w * dt; }
    // 이웃 마디 사이는 꼬리 1/10 길이당 최대 28°까지만 꺾는다: 세게 휘둘려도 끝이 동그랗게 말려 매듭처럼 보이지 않게
    const maxBend = (28 * DEG) / TAIL_K;
    for (let i = 2; i < n; i++) {
      const d = wrapAng(A[i].a - A[i - 1].a);
      if (Math.abs(d) > maxBend) { A[i].a = A[i - 1].a + Math.sign(d) * maxBend; A[i].w = A[i - 1].w; }
    }

    // 위치는 뿌리부터 이어 붙인다. 바닥을 뚫으려는 마디는 바닥을 따라 눕힌다
    const T = c.tail, floorLim = floorY - 3 * S;
    T[0].x = T[0].px = anc[0]; T[0].y = T[0].py = anc[1];
    for (let i = 1; i < n; i++) {
      let a = A[i].a, x = T[i - 1].x + Math.cos(a) * seg, y = T[i - 1].y + Math.sin(a) * seg;
      if (y > floorLim && P.wrap > 0.02) y = floorLim; // 감는 중: 옆으로 쓸며 도는 마디는 바닥에 비친 것처럼(짧아졌다 길어진다)
      else if (y > floorLim) {
        const sn = clamp((floorLim - T[i - 1].y) / seg, -1, 1);
        const flat = Math.cos(a) >= 0 ? Math.asin(sn) : Math.PI - Math.asin(sn);
        a = A[i].a = a + wrapAng(flat - a); A[i].w *= 0.5;
        x = T[i - 1].x + Math.cos(a) * seg; y = T[i - 1].y + Math.sin(a) * seg;
      }
      T[i].x = T[i].px = x; T[i].y = T[i].py = y;
    }
    if (P.quiver > 0.01 && moving) for (let i = 2; i < n; i++) { // 떨기: 세운 꼬리 위쪽이 바르르
      const q = P.quiver * 1.3 * S * smooth((i - 2) / (n - 3)) * Math.sin(time * TAU * 11 + (i / TAIL_K) * 1.1), a = A[i].a;
      T[i].x += -Math.sin(a) * q; T[i].y += Math.cos(a) * q;
    }
    if (ballK() > 0) ballTail(ballK());
  }
  /** 공: 꼬리는 둘레 안쪽 원호를 따라 뒤에서 바닥을 지나 앞 아래로 말아 감는다. 돌 땐 그 자리에 붙고(관성 없음) 펼 때 그 모양에서 이어 간다 */
  function ballTail(q) {
    const c = cat, T = c.tail, A = c.tailA, R = (ballR() - 8) * S, d = (TAIL_SEG * S) / R, face = Math.sign(c.turn.x) || 1;
    for (let i = 0; i < T.length; i++) {
      const th = BALL_TAIL_FROM - i * d, [rx, ry] = rotv(Math.cos(th) * R * face, Math.sin(th) * R, c.rot);
      T[i].x = T[i].px = lerp(T[i].x, c.x + rx, q); T[i].y = T[i].py = Math.min(lerp(T[i].y, c.y + ry, q), floorY - 3 * S); // 펴며 몸이 내려가도 바닥 밑으로 안 간다(물리 꼬리와 같은 선)
    }
    c.tailFront = q > 0.5;
    if (q <= 0.5) return;
    for (let i = 1; i < T.length; i++) { A[i].a = Math.atan2(T[i].y - T[i - 1].y, T[i].x - T[i - 1].x); A[i].w = 0; }
    c.tailRoot.ax = c.tailRoot.ay = 0;
  }
  /** 꼬리를 지금 자세의 목표 모양으로 바로 맞춘다(처음 그릴 때·크기 바뀔 때). */
  function resetTail() {
    const c = cat, anc = tailAnchor(), seg = TAIL_SEG * S;
    c.tailRoot.init = false;
    c.tail[0].x = c.tail[0].px = anc[0]; c.tail[0].y = c.tail[0].py = anc[1];
    for (let i = 1; i < TAIL_N; i++) {
      const a = tailGoal(i);
      c.tailA[i].a = a; c.tailA[i].w = 0;
      c.tail[i].x = c.tail[i].px = c.tail[i - 1].x + Math.cos(a) * seg;
      c.tail[i].y = c.tail[i].py = c.tail[i - 1].y + Math.sin(a) * seg;
    }
  }

  /**
   * 몸통 출렁임(2차 운동): 외곽 점마다 '뼈대가 정한 자리'에서 벗어난 만큼을 스프링으로 기억한다.
   * 뼈대가 가속하면 점은 반대로 밀렸다가 돌아온다. 배 쪽(아래) 점일수록 더 무겁게 출렁인다.
   */
  function updateJiggle(dt) {
    // 말랑함 0 → 단단(거의 안 흔들림), 1 → 젤리처럼 크게·오래 출렁임. 배 쪽 점은 무게로 살짝 처진다(말랑할수록 더)
    const c = cat, sf = c.soft ** 0.7, K = lerp(1400, 150, sf), D = lerp(46, 7.5, sf), maxO = lerp(8, 16, sf) * S;
    const rest = 1 - clamp(Math.max(c.loaf.x, c.lie.x), 0, 1); // 식빵·누움: 배가 바닥에 닿아 처지지 않는다
    const kick = 700 * S * dt, kickK = lerp(0.55, 1.45, sf), sag = lerp(0.15, 2.6, sf) * S * K * rest;
    for (let i = 0; i < c.jig.length; i++) {
      const j = c.jig[i], [lx, ly] = bodyLocal(i), g = L2W(lx, ly);
      if (!j.init) { j.gx = g[0]; j.gy = g[1]; j.init = true; continue; }
      const gvx = (g[0] - j.gx) / dt, gvy = (g[1] - j.gy) / dt;
      j.vx -= clamp(gvx - j.gvx, -kick, kick) * j.w * kickK;
      j.vy -= clamp(gvy - j.gvy, -kick, kick) * j.w * kickK;
      j.vx += (-K * j.ox - D * j.vx) * dt;
      j.vy += (-K * j.oy - D * j.vy + sag * clamp((j.w - 0.4) / 0.6, 0, 1)) * dt;
      j.ox = clamp(j.ox + j.vx * dt, -maxO, maxO);
      j.oy = clamp(j.oy + j.vy * dt, -maxO, maxO);
      const q = ballK();
      if (q > 0) { j.ox *= 1 - q; j.oy *= 1 - q; j.vx *= 1 - q; j.vy *= 1 - q; } // 공: 출렁이지 않는다(돌면서 떨려 네모나게 보였다)
      // 바닥이 배를 받친다: 처짐·출렁임이 바닥을 뚫지 않게(식빵·상자·누워 있을 때)
      if (g[1] <= floorY && g[1] + j.oy > floorY) { j.oy = floorY - g[1]; if (j.vy > 0) j.vy = 0; }
      j.gx = g[0]; j.gy = g[1]; j.gvx = gvx; j.gvy = gvy;
    }
    // 이웃끼리 살짝 평균 → 점 하나만 튀지 않고 덩어리째 출렁인다
    const n = c.jig.length;
    for (let i = 0; i < n; i++) {
      const a = c.jig[(i - 1 + n) % n], b = c.jig[i], d2 = c.jig[(i + 1) % n];
      b.ox = lerp(b.ox, (a.ox + d2.ox) / 2, 0.25); b.oy = lerp(b.oy, (a.oy + d2.oy) / 2, 0.25);
    }
  }

  /* ---------- 실루엣: 테두리 없이 같은 색으로 칠해 한 덩어리로 (g = 별도 판) ---------- */
  function bez(p, a, b, d) { p.bezierCurveTo(a[0], a[1], b[0], b[1], d[0], d[1]); }
  // 몸을 돌려 옆폭이 납작해질 땐 가로 출렁임도 같은 비율로 줄인다. 안 그러면 납작한 외곽이 출렁임에 꼬여 접히고,
  // 접힌 부분(반대 감김)이 같은 경로의 목·몸통 심을 지워 머리와 몸이 끊겨 보인다
  function bodyWorld() { const k = Math.min(1, Math.abs(cat.turn.x) * 1.5); return cat.jig.map((j) => [j.gx + j.ox * k, j.gy + j.oy]); }
  function traceBody(p) {
    const pts = bodyWorld(), n = pts.length;
    p.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
  }
  function traceHead(p) {
    const P = H2W;
    const s = P(0, -27); p.moveTo(s[0], s[1]);
    for (const [a, b, d] of HEAD_SEGS) bez(p, P(a[0], a[1]), P(b[0], b[1]), P(d[0], d[1]));
    p.closePath();
  }
  /** 몸이 바닥 밑으로 내려갈 수 있는 끝(y). 거실·방 무대는 바닥 밑에 6px 뿐이라, 엎드린 다리·바닥에 끌리는 털이 바닥을 뚫으면 캔버스 끝에서 일자로 잘렸다(사용자 2026-12-22).
   *  창 위(perch)에선 꼬리·발이 모서리 밑으로 늘어질 수 있어 두지 않는다 */
  const floorLim = () => (cat.perch ? Infinity : floorY + 1.5 * S);
  function legSamples(L) {
    const out = [], stepLen = 1.6 * S;
    const seg = (a, b, r0, r1) => {
      const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / stepLen));
      for (let i = 0; i <= n; i++) { const t = i / n; out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(r0, r1, t) * S]); }
    };
    // 넓적다리를 위로 갈수록 넓혀서, 몸통 외곽과 만나는 곳에 V자 홈 대신 완만한 곡선이 생기게
    seg(L.hipW, L.knee, L.r[0] * 1.35, L.r[1] * 1.1);
    seg(L.knee, L.footW, L.r[1] * 1.1, L.r[2]);
    const q = ballK();
    return q > 0 ? out.map(([x, y, r]) => [...tuck(x, y, 0.55, q), r * lerp(1, 0.75, q)]) : out.map(([x, y, r]) => [x, Math.min(y, floorLim() - r), r]); // 공: 다리를 원 안으로. 아니면 바닥 위에 얹는다
  }
  /** 다리 실루엣(동그라미 + 발 타원). 모두 시계 방향이라 겹쳐도 합쳐지고, 그대로 오려 내기(clip)에 쓸 수 있다. */
  function legsPath(far) {
    const c = cat, p = new Path2D();
    for (const L of c.legs) {
      if (L.far !== far) continue;
      for (const [x, y, r] of legSamples(L)) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); }
      const onGround = GROUND.has(c.mode) && L.lift < 1;
      const pa = onGround ? 0 : (Math.atan2(L.footW[1] - L.knee[1], L.footW[0] - L.knee[0]) - Math.PI / 2) * 0.7;
      const q = ballK(), pk = lerp(1, 0.65, L.fold || 0) * lerp(1, 0.75, q), [px, py] = tuck(L.footW[0] + c.face * 1.6 * S, Math.min(L.footW[1], floorLim() - PAW.ry * S * pk), 0.55, q); // 식빵: 발바닥도 접어 작게
      p.moveTo(px + PAW.rx * S * pk, py);
      p.ellipse(px, py, PAW.rx * S * pk, PAW.ry * S * pk, pa, 0, TAU);
      if (furryLeg(L) && q < 0.5) longFurLeg(p, L);
    }
    return p;
  }

  /** 꼬리 중심선(부드러운 곡선 위 점들)과 점마다의 반지름. 무늬도 같은 값을 쓴다. */
  function tailSamples() {
    const c = cat, T = c.tail, sh = TAIL_SHAPES[c.tailShape], fluff = FUR_FLUFF[c.fur], N = T.length;
    // 마디 점을 그대로 지나가게 이으면(캣멀롬) 굽힘이 관절마다 몰려 막대를 이은 것처럼 보인다.
    // 그래서 마디 점을 '조종점'으로 쓰는 3차 B-스플라인으로 그린다: 굽힘이 꼬리 전체에 고르게 퍼져 물처럼 매끈하게 휜다.
    // 양 끝 점은 세 번 겹쳐서 뿌리는 엉덩이에, 끝은 마지막 마디에 그대로 붙는다. 마디 수와 물리는 그대로.
    const Q = [T[0], T[0], ...T, T[N - 1], T[N - 1]], raw = [];
    for (let i = 0; i + 3 < Q.length; i++) {
      const a = Q[i], b = Q[i + 1], d = Q[i + 2], e = Q[i + 3];
      for (let j = 0; j < 3; j++) {
        const u = j / 3, u2 = u * u, u3 = u2 * u;
        const w0 = (1 - u) ** 3 / 6, w1 = (3 * u3 - 6 * u2 + 4) / 6, w2 = (-3 * u3 + 3 * u2 + 3 * u + 1) / 6, w3 = u3 / 6;
        raw.push([w0 * a.x + w1 * b.x + w2 * d.x + w3 * e.x, w0 * a.y + w1 * b.y + w2 * d.y + w3 * e.y]);
      }
    }
    raw.push([T[N - 1].x, T[N - 1].y]);
    // 길이를 따라 고르게 다시 찍는다(굵기·끝 모임이 마디 간격이 아니라 실제 길이를 따라가게)
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    const total = cum[cum.length - 1] || 1e-6, n = Math.max(4, Math.round(50 * sh.show) + 1), pts = [];
    for (let k = 0, j = 1; k < n; k++) {
      const sLen = (k / (n - 1)) * total * sh.show;
      while (j < raw.length - 1 && cum[j] < sLen) j++;
      const f = clamp((sLen - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1e-6), 0, 1);
      pts.push([lerp(raw[j - 1][0], raw[j][0], f), lerp(raw[j - 1][1], raw[j][1], f)]);
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      // 뿌리 쪽 첫 부분은 조금 더 굵게 시작해서 엉덩이와 부드럽게 이어진다. 다만 원래 길쭉 꼬리 뿌리보다 굵어지진 않게
      // (복슬 꼬리·장모는 이미 굵어서 더 키우면 엉덩이 뒤로 혹처럼 튀어나온다)
      const r = S * lerp(sh.r0, sh.r1, t) * fluff, root = Math.min(1 + 0.3 * Math.max(0, 1 - t / 0.12), Math.max(1, (8.3 * S) / r));
      const tip = 1 - sh.taper * smooth((t - 0.7) / 0.3); // 끝은 뭉툭하게 끊기지 않고 둥글게 모인다
      const puff = 1 + PUFF_UP[c.fur] * c.tailS.puff * smooth(t / 0.18); // 꼬리펑: 뿌리만 빼고 굵게
      const R = r * root * tip * puff * (c.fur === "short" ? 1 : lerp(0.66, 1.1, smooth(t / 0.5))) * lerp(1, 0.75, ballK()); // 중모·장모: 뿌리는 가늘고 가운데부터 부푼다
      out.push([pts[i][0], Math.min(pts[i][1], floorLim() - R), R]); // 굵은 꼬리도 바닥 위에 얹힌다. 공: 꼬리도 조금 가늘게(원 안에)
    }
    return out;
  }
  /** 꼬리 실루엣: 동그라미 사슬(+ 장모면 털 다발). 다리처럼 감김 방향이 같아 오려 내기에 쓴다. */
  function tailPath() {
    const ts = tailSamples(), p = new Path2D();
    for (const [x, y, r] of ts) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); }
    if (cat.fur !== "short" && ballK() < 0.5) longFurTail(p, ts);
    if (cat.tailS.puff > 0.05 && ballK() < 0.5) puffTail(p, ts, cat.tailS.puff);
    return { path: p, ts };
  }
  /** 꼬리펑: 꼬리 털이 바깥으로 곤두선다(병솔처럼). */
  function puffTail(p, ts, k) {
    const n = ts.length;
    for (let i = Math.round(n * 0.18); i < n - 1; i += 2) {
      const [x, y, r] = ts[i], a = ts[i - 1], b = ts[i + 1];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      for (const side of [-1, 1]) {
        const nx = -ty * side, ny = tx * side, j = hash(i * 3.7 + side);
        let dx = nx * 0.9 + tx * 0.35, dy = ny * 0.9 + ty * 0.35;
        const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        lockPath(p, x + nx * r * 0.55, y + ny * r * 0.55, dx, dy, r * (0.45 + 0.35 * j) * k, Math.max(1.8 * S, r * 0.3), (j - 0.5) * 0.4);
      }
    }
  }

  /**
   * 그리는 귀 각도. 귀가 바깥으로 0.65 넘게 돌면 머리 안에 박힌 밑동이 살 당김(addEarStretch)으로 다 못 덮일 만큼
   * 드러나 관절이 각졌다(누워 자며 마우스 쪽으로 돌린 귀, 화나 젖힌 귀). EAR_KNEE 까지는 그대로, 그 뒤로는 부드럽게
   * 눌러 EAR_MAX 를 넘지 않게 한다 — 딱 멈추지 않아 스프링 출렁임도 살아 있다.
   */
  const EAR_KNEE = 0.45, EAR_MAX = 0.6;
  const earAng = (a) => (a <= EAR_KNEE ? a : EAR_KNEE + (EAR_MAX - EAR_KNEE) * Math.tanh((a - EAR_KNEE) / (EAR_MAX - EAR_KNEE)));
  /** 귀의 한 점(머리 로컬). fold = 고양이 문에 눌려 뒤로 접힌 만큼(0~1, 음수는 튕겨 앞으로) */
  function earLocal(side, q, ang, fold = doorway.ears.b) {
    const pv = [20.5 * side, -16.5], [dx, dy] = rotv(q[0] * side - pv[0], q[1] - pv[1], ang * side), up = fold ? Math.max(0, -dy) : 0;
    return [pv[0] + dx - up * 0.95 * fold, pv[1] + dy + up * 0.8 * Math.max(0, fold)];
  }
  function earPoint(side, x, y, ang) { const p = earLocal(side, [x, y], ang); return H2W(p[0], p[1]); }
  /*
   * 아래 실루엣 조각들은  /*
   * 아래 실루엣 조각들은 모두 '시계 방향'(캔버스 arc 와 같은 방향)으로 만든다.
   * 그래서 한 경로에 모아도 겹친 곳이 지워지지 않고 그대로 합쳐지며, 그 경로로 오려 내(clip) 무늬를 칠할 수 있다.
   */
  const ccw = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a < 0; };
  /** 목: 몸통과 머리를 잇는 굵은 다리(캡슐). 머리가 늦게 따라와도 사이가 벌어지지 않는다. */
  function addCapsule(p, a, b, r) {
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const nx = dy * r, ny = -dx * r;
    p.moveTo(a[0] + r, a[1]); p.arc(a[0], a[1], r, 0, TAU);
    p.moveTo(b[0] + r, b[1]); p.arc(b[0], b[1], r, 0, TAU);
    p.moveTo(a[0] + nx, a[1] + ny); p.lineTo(b[0] + nx, b[1] + ny); p.lineTo(b[0] - nx, b[1] - ny); p.lineTo(a[0] - nx, a[1] - ny); p.closePath();
  }
  function addNeck(p) {
    const q = ballK(), k = lerp(1, 0.6, q), pull = (xy) => tuck(xy[0], xy[1], 0.5, q); // 공: 목·몸통 심도 원 안으로
    // 고개를 숙인 만큼(0..1): 목 뿌리를 등선 안으로 내리고(목 굵기가 등 위로 혹처럼 솟았다), 등과 머리 뒤를 곧게 이어 목덜미를 채운다
    const low = smooth(((cat.head.y - L2W(HEAD_ANCHOR[0], HEAD_ANCHOR[1])[1]) / S - 3) / 22) * (1 - q), B = cat.bd;
    const sink = low * Math.max(0, TOP(NECK[0]) + (14 * B.neck) / B.by - NECK[1]);
    const a = pull(jigged(NECK[0], NECK[1] + sink, NECK_PROBE));
    addCapsule(p, a, H2W(2, 9), 14 * S * B.neck * k);
    if (low > 0.001) addNape(p, a, low);
    // 몸통 심: 목에서 배 가운데까지. 옆에서 볼 땐 몸 안에 숨어 있고, 정면으로 돌아 몸통이 납작해지는 순간엔
    // 몸통 두께가 되어 머리와 다리가 끊어져 보이지 않게 한다
    addCapsule(p, a, pull(jigged(CORE[0], CORE[1], CORE_PROBE)), 12 * S * cat.bd.neck * k);
  }
  /** grow > 0 이면 외곽을 바깥으로 그만큼 부풀린 경로(옷이 몸보다 살짝 크게 덮인다) */
  /** 목덜미: 등선과 머리 뒤쪽을 함께 감싸는 볼록 껍질 — 두 곡선에 닿는 선이라 이음매가 꺾이지 않는다. low 0 이면 머리 쪽 점이 목 안에 모여 아무것도 안 보인다 */
  function addNape(p, a, low) {
    const pts = [a], bw = bodyWorld();
    BODY_PTS.forEach(([x, y], i) => { if (x > -14 && x < 40 && y < -18) pts.push(bw[i]); });
    for (const [x, y] of HEAD_PTS) if (x <= 4 && y < 0) { const h = H2W(x, y); pts.push([lerp(a[0], h[0], low), lerp(a[1], h[1], low)]); }
    pts.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const half = (L) => { const o = []; for (const q of L) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
    let hull = [...half(pts), ...half(pts.slice().reverse())];
    if (ccw(hull)) hull.reverse(); // 감는 방향을 몸통·머리와 같게(다르면 겹친 곳이 지워진다)
    hull.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath();
  }
  function addBody(p, grow = 0) {
    let pts = bodyWorld();
    if (grow) { const s = Math.sign(cat.turn.x) || 1, src = pts; pts = src.map((q, i) => { const o = outward(src, i, s); return [q[0] + o[2] * grow, q[1] + o[3] * grow]; }); }
    if (ccw(pts)) pts = pts.slice().reverse();
    const n = pts.length;
    p.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
  }
  function addHead(p) {
    const st = H2W(0, -27), segs = HEAD_SEGS.map(([a, b, d]) => [H2W(a[0], a[1]), H2W(b[0], b[1]), H2W(d[0], d[1])]);
    p.moveTo(st[0], st[1]);
    if (!ccw([st, ...segs.map((q) => q[2])])) {
      for (const [a, b, d] of segs) bez(p, a, b, d);
    } else { // 좌우가 뒤집혀 반시계가 됐으면 거꾸로 따라간다
      for (let k = segs.length - 1; k >= 0; k--) bez(p, segs[k][1], segs[k][0], k ? segs[k - 1][2] : st);
    }
    p.closePath();
  }
  /** 귀: 밑변은 귀와 같이 돌지만, 머리 안쪽 두 점에 뿌리를 박아 두어 흔들려도 머리에서 떨어지지 않는다. */
  function addEar(p, side, ang) {
    const sh = EAR_SHAPES[cat.earShape];
    const P = (q) => earPoint(side, q[0], q[1], ang);
    const n1 = [lerp(sh.b1[0], sh.tip[0], sh.round), lerp(sh.b1[1], sh.tip[1], sh.round)];
    const n2 = [lerp(sh.b2[0], sh.tip[0], sh.round), lerp(sh.b2[1], sh.tip[1], sh.round)];
    const A = P(sh.b1), B = P(n1), T = P(sh.tip), D = P(n2);
    const R2 = H2W(side * 24, -6), R1 = H2W(side * 9, -15);
    // 바깥쪽 밑동 모서리: 귀가 돌다가 이 모서리가 머리 옆선 밖으로 나가면, 귀가 머리 위에 얹혀 뜬 것처럼 턱이 진다.
    // 그때는 모서리를 머리 외곽(뿌리 R2 → 모서리 선이 외곽을 지나는 점)에 붙여서, 귀 바깥 선이 머리에서 바로 이어지게 한다
    const eL = earLocal(side, sh.b2, ang);
    const E = inPoly(HEAD_PTS, eL[0], eL[1]) ? P(sh.b2) : (() => { const g = crossing(HEAD_PTS, [side * 24, -6], eL); return H2W(g[0], g[1]); })();
    if (!ccw([A, B, T, D, E, R2, R1])) {
      p.moveTo(A[0], A[1]); p.lineTo(B[0], B[1]); p.quadraticCurveTo(T[0], T[1], D[0], D[1]); p.lineTo(E[0], E[1]);
      p.lineTo(R2[0], R2[1]); p.lineTo(R1[0], R1[1]);
    } else {
      p.moveTo(R1[0], R1[1]); p.lineTo(R2[0], R2[1]); p.lineTo(E[0], E[1]); p.lineTo(D[0], D[1]);
      p.quadraticCurveTo(T[0], T[1], B[0], B[1]); p.lineTo(A[0], A[1]);
    }
    p.closePath();
  }

  /*
   * 살 당김(메타볼처럼): 움직이다가 안에 숨어 있던 뿌리가 드러나는 관절에만, 살이 당겨진 것처럼 곡선으로 메운다.
   * 가만히 있을 땐 아무것도 더하지 않아 원래 모양 그대로다.
   * addFillet: 오목한 모서리 c 에서 양쪽 외곽을 '따라' 걸어간 두 점을 c 를 조절점으로 한 곡선으로 잇고 안쪽을 채운다.
   * side1·side2 = c 에서 각 외곽을 따라 바깥쪽으로 간 점들(마지막 점이 곡선의 양 끝).
   */
  function addFillet(p, c, side1, side2) {
    const ring = [c, ...side1, ...side2.slice().reverse()];
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const q = ring[i], w = ring[(i + 1) % ring.length]; area += q[0] * w[1] - w[0] * q[1]; }
    const [s1, s2] = area > 0 ? [side1, side2] : [side2, side1]; // 다른 조각들처럼 시계 방향으로
    const e2 = s2[s2.length - 1];
    p.moveTo(c[0], c[1]);
    for (const q of s1) p.lineTo(q[0], q[1]);
    p.quadraticCurveTo(c[0], c[1], e2[0], e2[1]);
    for (let i = s2.length - 2; i >= 0; i--) p.lineTo(s2[i][0], s2[i][1]);
    p.closePath();
  }
  function inPoly(pts, x, y) {
    let ins = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  /** 안쪽 점 a → 바깥 점 b 선분이 외곽을 지나는 자리 */
  function crossing(pts, a, b) {
    let lo = 0, hi = 1;
    for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (inPoly(pts, lerp(a[0], b[0], m), lerp(a[1], b[1], m))) lo = m; else hi = m; }
    const m = (lo + hi) / 2;
    return [lerp(a[0], b[0], m), lerp(a[1], b[1], m)];
  }
  /** 닫힌 외곽을 따라 c 에서 away(이 방향과 가까운 쪽)로 dist 만큼 걸어간 점들 */
  function walkOutline(pts, c, away, dist) {
    const n = pts.length;
    let bi = 0, best = Infinity;
    for (let i = 0; i < n; i++) { const d = segDist(c[0], c[1], pts[i], pts[(i + 1) % n]); if (d < best) { best = d; bi = i; } }
    const a = pts[bi], b = pts[(bi + 1) % n];
    const step = (b[0] - a[0]) * away[0] + (b[1] - a[1]) * away[1] >= 0 ? 1 : -1;
    const out = [];
    let cur = c, left = dist, idx = step > 0 ? (bi + 1) % n : bi;
    for (let g = 0; g < n && left > 1e-6; g++) {
      const q = pts[idx], len = Math.hypot(q[0] - cur[0], q[1] - cur[1]);
      if (len >= left) { const t = left / len; out.push([lerp(cur[0], q[0], t), lerp(cur[1], q[1], t)]); return out; }
      out.push(q); left -= len; cur = q; idx = (idx + step + n) % n;
    }
    return out;
  }
  /** 두 직선 p1 + t·d1, p2 + s·d2 의 교점(거의 평행하면 null) */
  function lineHit(p1, d1, p2, d2) {
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-4) return null;
    const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
    return [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
  }
  /**
   * 귀: 귀가 바깥으로 돌면 머리 안에 박혀 있던 안쪽 밑동(뿌리 점 R → 밑변 점 P)이 머리 밖으로 드러나 각진 선이 보인다.
   * 그때만, 드러난 만큼 머리 외곽에서 귀 안쪽 가장자리로 살이 당겨진 곡선을 그려 덮는다. 바깥쪽 귀 선은 건드리지 않는다.
   * 계산은 머리 로컬 좌표에서.
   */
  function addEarStretch(p, side, ang) {
    const sh = EAR_SHAPES[cat.earShape];
    const n1 = [lerp(sh.b1[0], sh.tip[0], sh.round), lerp(sh.b1[1], sh.tip[1], sh.round)];
    const A = earLocal(side, sh.b1, ang), B = earLocal(side, n1, ang), E = earLocal(side, sh.b2, ang), Tp = earLocal(side, sh.tip, ang);
    const mid = [(A[0] + E[0] + Tp[0]) / 3, (A[1] + E[1] + Tp[1]) / 3];
    const W = (q) => H2W(q[0], q[1]);
    // addEar 의 머리 안쪽 뿌리 점(R1·R2)과 같은 자리
    for (const [R, P, Q] of [[[side * 9, -15], A, B]]) {
      if (inPoly(HEAD_PTS, P[0], P[1]) || !inPoly(HEAD_PTS, R[0], R[1])) continue; // 밑동이 안 드러났으면 그대로
      const c = crossing(HEAD_PTS, R, P);
      const r = Math.min(8, 2.2 * Math.hypot(P[0] - c[0], P[1] - c[1])); // 많이 드러날수록 살이 넓게 당겨진다
      if (r < 0.4) continue;
      const lq = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1, v = [(Q[0] - P[0]) / lq, (Q[1] - P[1]) / lq], ev = Math.min(r, lq * 0.7);
      const Qp = [P[0] + v[0] * ev, P[1] + v[1] * ev];
      const head = walkOutline(HEAD_PTS, c, [c[0] - mid[0], c[1] - mid[1]], r);
      if (!head.length) continue;
      const H = head[head.length - 1], Hp = head.length > 1 ? head[head.length - 2] : c;
      // 곡선은 H 에서 머리 외곽에, Qp 에서 귀 가장자리에 접하게 → 두 접선의 교점을 조절점으로
      let X = lineHit(H, [Hp[0] - H[0], Hp[1] - H[1]], Qp, [-v[0], -v[1]]);
      if (!X || Math.hypot(X[0] - c[0], X[1] - c[1]) > r * 2.5) X = c;
      const ring = [c, ...head, X, Qp, P].map(W);
      let area = 0;
      for (let i = 0; i < ring.length; i++) { const q = ring[i], w = ring[(i + 1) % ring.length]; area += q[0] * w[1] - w[0] * q[1]; }
      const wc = W(c), wh = head.map(W), wx = W(X), wq = W(Qp), wp = W(P), wH = wh[wh.length - 1];
      p.moveTo(wc[0], wc[1]);
      if (area > 0) {
        for (const q of wh) p.lineTo(q[0], q[1]);
        p.quadraticCurveTo(wx[0], wx[1], wq[0], wq[1]);
        p.lineTo(wp[0], wp[1]);
      } else { // 다른 조각들처럼 시계 방향이 되게 거꾸로
        p.lineTo(wp[0], wp[1]); p.lineTo(wq[0], wq[1]);
        p.quadraticCurveTo(wx[0], wx[1], wH[0], wH[1]);
        for (let i = wh.length - 2; i >= 0; i--) p.lineTo(wh[i][0], wh[i][1]);
      }
      p.closePath();
    }
  }
  /**
   * 꼬리: 꼬리가 가려던 방향보다 관성·중력에 끌려 더 돌아가면, 멀어지는 쪽 뿌리의 살이 당겨진다.
   * 그쪽 엉덩이 외곽과 꼬리 가장자리 사이만 당겨진 만큼 곡선으로 메운다(몸통 무늬로 칠해진다).
   */
  function addTailFillets(p, ts) {
    const pw = bodyWorld(), n = ts.length;
    if (n < 4) return;
    const pull = wrapAng(cat.tailA[1].a - tailGoal(1)); // + 면 시계 방향으로 끌려감
    // 실제로 그려지는 외곽은 점들의 중점을 지나는 곡선이라, 중점 다각형(곡선보다 살짝 안쪽)을 쓴다
    const body = pw.map((q, i) => { const w = pw[(i + 1) % pw.length]; return [(q[0] + w[0]) / 2, (q[1] + w[1]) / 2]; });
    for (const sgn of [1, -1]) {
      const r = 9 * S * smooth(Math.max(0, -sgn * pull) / (22 * DEG)); // 멀어지는 쪽만, 끌린 만큼
      if (r < 0.5 * S) continue;
      const edge = [[ts[0][0], ts[0][1]]]; // 뿌리 중심(몸 안)에서 시작: 뿌리 가장자리가 이미 몸 밖으로 드러난 경우도 잡는다
      for (let k = 0; k < n - 1; k++) {
        const [x, y, rr] = ts[k], q = ts[k + 1];
        let tx = q[0] - x, ty = q[1] - y;
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const ri = Math.max(0, rr - 1.2 * S); // 꼬리 안쪽으로 살짝 겹쳐서 이음 선(안티에일리어싱 틈)이 안 보이게
        edge.push([x - ty * sgn * ri, y + tx * sgn * ri]);
      }
      for (let k = 1; k < Math.min(edge.length, 16); k++) {
        if (!inPoly(body, edge[k - 1][0], edge[k - 1][1]) || inPoly(body, edge[k][0], edge[k][1])) continue;
        const c = crossing(body, edge[k - 1], edge[k]);
        // 꼬리 쪽: 꼬리 가장자리를 따라 바깥으로 r 만큼
        const tailSide = [];
        let cur = c, left = r;
        for (let j = k; j < edge.length && left > 1e-6; j++) {
          const q = edge[j], len = Math.hypot(q[0] - cur[0], q[1] - cur[1]);
          if (len >= left) { const t = left / len; tailSide.push([lerp(cur[0], q[0], t), lerp(cur[1], q[1], t)]); left = 0; break; }
          tailSide.push(q); left -= len; cur = q;
        }
        // 몸 쪽: 외곽을 따라 꼬리에서 멀어지는 쪽(이 가장자리의 바깥 방향)으로
        const kk = Math.max(0, k - 1), nrm = [edge[kk + 1][0] - ts[kk][0], edge[kk + 1][1] - ts[kk][1]];
        addFillet(p, c, walkOutline(body, c, nrm, r), tailSide);
        break;
      }
    }
  }

  /* ---------- 털 길이 ---------- */
  const FUR_FLUFF = { short: 1, medium: 1.7, long: 2.05 }; // 꼬리 굵기 배율
  const PUFF_UP = { short: 0.75, medium: 0.3, long: 0.25 }; // 꼬리펑으로 더 굵어지는 비율: 이미 부푼 털은 조금만 더 선다(그대로 곱하면 몸통만 해졌다 — 사용자 2026-12-22)
  /** 털이 길어지는 곳(S). 중모는 소말리처럼(사용자 사진 2026-12-22): 얼굴·등·배는 단모처럼 매끈하고, 목·가슴 갈기와 뒷다리 바지 털, 여우 꼬리만 풍성하다.
   *  장모는 시베리안처럼(같은 날 사진): 볼·목 갈기가 가슴까지 이어지고 배털이 늘어지고 꼬리가 깃털처럼 굵다. mane = 턱 밑 갈기 길이 */
  const FUR_LONG = { medium: { chest: 9, belly: 0, rear: 10, leg: 1.05, mane: 19 }, long: { chest: 11, belly: 11, rear: 12, leg: 1.3, mane: 22 } };
  /** 턱 밑 갈기: 머리 뒤(몸 쪽)에 그려 얼굴 윤곽은 그대로 두고, 턱 밑에서 가슴으로 흘러내린다 */
  function neckMane(p) {
    const c = cat, sway = reduced.matches ? 0 : 1, q = ballK();
    if (q > 0.5 || (wornFur && wornFur.some((v, i) => v && BODY_PTS[i][0] > 40))) return; // 공·가슴을 덮은 옷
    HEAD_PTS.forEach(([lx, ly], i) => {
      if (ly < 13 || lx > 20) return; // 앞쪽 턱선(+x = 보는 쪽)은 비운다 — 턱 밖으로 끝만 점점이 나왔다
      const w = 1 - 0.55 * sstep(8, 30, Math.abs(lx)), h = hash(i * 3.7), [x, y] = H2W(lx * 0.9, ly - 5);
      let dx = (lx / 60) * (Math.sign(c.turn.x) || 1) - c.face * 0.12 - c.head.vx * 0.0012 + Math.sin(time * 1.3 + i) * 0.05 * sway, dy = 1, L = FUR_LONG[c.fur].mane * (0.8 + 0.5 * h) * w * S * (1 - 2 * q);
      const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
      [dx, dy, L] = floorLock(y, dx, dy, L, -c.face);
      if (L > 2 * S) lockPath(p, x, y, dx, dy, L, 5 * S * w, (h - 0.5) * 0.4);
    });
  }

  /**
   * 털 한 다발: 뿌리는 넓고 끝으로 갈수록 가늘어지다가 둥글게 끝나는 붓 자국(뾰족한 가시처럼 보이지 않게).
   * 방향만 돌린 같은 모양이라 감김 방향이 늘 같아서(동그라미와 같은 시계 방향), 털뭉치·다발을 한 경로에 모아
   * 칠하거나 오려 내도 겹친 곳이 지워지지 않는다.
   */
  function lockPath(p, x, y, dx, dy, L, w, bend) {
    const px = dy, py = -dx, b = bend * L; // 이 수직 방향이면 캔버스 arc 와 같은 시계 방향
    const tx = x + dx * L + px * b, ty = y + dy * L + py * b, r = w * 0.28;
    const lim = floorLim(), at = (v) => Math.min(v, lim); // 조절점까지 바닥 위에 두면 곡선도 바닥을 안 뚫는다(바닥에 닿은 털은 눕는다)
    p.moveTo(x + px * w, at(y + py * w));
    p.quadraticCurveTo(x + dx * L * 0.5 + px * (w * 0.95 + b * 0.5), at(y + dy * L * 0.5 + py * (w * 0.95 + b * 0.5)), tx + px * r, at(ty + py * r));
    p.quadraticCurveTo(tx + dx * r * 1.7, at(ty + dy * r * 1.7), tx - px * r, at(ty - py * r));
    p.quadraticCurveTo(x + dx * L * 0.5 + px * (b * 0.5 - w * 0.95), at(y + dy * L * 0.5 + py * (b * 0.5 - w * 0.95)), x - px * w, at(y - py * w));
    p.closePath();
  }
  /** 외곽 점 i 의 접선(tx,ty)과 바깥쪽 법선(nx,ny). 외곽은 오른쪽을 볼 때 시계 방향이다. */
  function outward(pts, i, s) {
    const n = pts.length, a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    return [tx, ty, ty * s, -tx * s];
  }
  /**
   * 바닥에 닿는 털: 끝이 바닥을 뚫고 내려가지 않게, 닿는 만큼 짧게 하고 뒤로 눕힌다(바닥에 퍼진 느낌).
   * 반환값 [dx, dy, L] — L 이 아주 짧으면 그 다발은 그리지 않는다.
   */
  function floorLock(by, dx, dy, L, back) {
    const lim = floorY - 1.5 * S;
    if (!GROUND.has(cat.mode) || by + dy * L <= lim) return [dx, dy, L];
    const f = clamp((lim - by) / (dy * L), 0, 1);
    dx = lerp(back, dx, f); dy = lerp(0.15, dy, f);
    const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    return [dx, dy, dy > 0 ? Math.min(L, Math.max(0, lim - by) / dy) : L];
  }
  /** 털 경로(중모·장모의 갈기와 바지 털): 몸·머리. 그리기(composeCat)와 이젤 자리 재기(furReach)가 같이 쓴다 */
  function addBodyFur(p) {
    if (cat.fur !== "short") longFurBody(p);
    if (cat.fur !== "short") neckMane(p);
  }
  function addHeadFur(p) {
    if (cat.fur === "long") longFurHead(p);
  }
  /**
   * 털이 고양이 앞쪽(보는 쪽)으로 늘어난 폭(px): 높이 y0~y1 띠에서, 털 경로가 실제로 닿는 가장 앞과 털 없는 윤곽(몸·머리·다리·
   * 단모 굵기 꼬리)의 가장 앞의 차이. 짧은 털은 0. 그리는 함수(addBodyFur·addHeadFur·longFurLeg·longFurTail·꼬리 굵기)를 경로 대신
   * 점을 모으는 기록기에 그려 잰다 — 따로 어림한 값이 없다
   */
  function furReach(y0, y1) {
    const c = cat;
    if (c.fur === "short") return 0;
    const f = c.face;
    let bare = -Infinity, bareAll = -Infinity, fur = -Infinity;
    const see = (x, y, r = 0, isBare = false) => {
      const v = (x - c.x) * f + r;
      if (isBare) bareAll = Math.max(bareAll, v);
      if (y < y0 || y > y1) return; // 그 높이 띠에 가운데가 든 것만(위·아래로 스친 털뭉치는 그림을 안 가린다)
      if (isBare) bare = Math.max(bare, v); else fur = Math.max(fur, v);
    };
    for (const [x, y] of bodyWorld()) see(x, y, 0, true);
    for (const [lx, ly] of HEAD_PTS) { const [x, y] = H2W(lx, ly); see(x, y, 0, true); }
    for (const L of c.legs) for (const [x, y, r] of legSamples(L)) see(x, y, r, true);
    const ts = tailSamples(), fluff = FUR_FLUFF[c.fur];
    for (const [x, y, r] of ts) { see(x, y, r / fluff, true); see(x, y, r); }
    // 경로 대신 점을 모은다: 2차 곡선은 곡선 위 점으로(조절점은 곡선 밖이라 세지 않는다), 원은 가장 앞 점
    let px = 0, py = 0;
    const at = (x, y) => { see(x, y); px = x; py = y; };
    const rec = {
      moveTo: at, lineTo: at, closePath() {},
      quadraticCurveTo: (a, b, x, y) => { for (const t of [0.25, 0.5, 0.75]) { const u = 1 - t; see(u * u * px + 2 * u * t * a + t * t * x, u * u * py + 2 * u * t * b + t * t * y); } at(x, y); },
      arc: (x, y, r) => see(x, y, r),
    };
    addBodyFur(rec); addHeadFur(rec);
    if (c.fur !== "short") { for (const L of c.legs) if (furryLeg(L)) longFurLeg(rec, L); longFurTail(rec, ts); }
    if (fur === -Infinity) return 0;
    return Math.max(0, fur - (bare === -Infinity ? bareAll : bare));
  }

  /** 장모 몸통: 등은 매끈하게 두고, 가슴 갈기·배 아래 술·엉덩이 바지털을 길게, 아래로 처지며 뒤로 흐르게. */
  function longFurBody(p) {
    const c = cat, pts = bodyWorld(), n = pts.length, s = Math.sign(c.turn.x) || 1, sway = reduced.matches ? 0 : 1;
    const back = -c.face, F = FUR_LONG[c.fur]; // 꼬리 쪽
    const vol = p, locks = p;
    for (let i = 0; i < n; i++) {
      if (wornFur && wornFur[i]) continue; // 옷이 덮은 자리: 털 다발이 옷 밖으로 삐져나오지 않는다(사용자: 고슴도치처럼 보였다)
      const [lx, ly] = BODY_PTS[i];
      const chest = sstep(24, 40, lx) * sstep(-26, -8, ly) * (1 - 0.6 * sstep(8, 24, ly)); // 갈기는 가슴 위쪽이 가장 길고 앞다리 위에서 짧아진다
      const belly = sstep(14, 28, ly);
      const rear = sstep(-34, -44, lx) * sstep(-8, 10, ly);
      const L0 = 3.5 + F.chest * chest + F.belly * belly + F.rear * rear;
      if (L0 < 6) continue; // 등은 매끈하게
      const drop = Math.max(chest * 0.85, belly * 0.85, rear * 0.7) * (1 - ballK()); // 얼마나 아래로 처지는지(공은 바깥으로만)
      const [tx, ty, nx, ny] = outward(pts, i, s), q = pts[i], j = c.jig[i];
      const L = L0 * S * (1 - 0.65 * ballK()), r = L * 0.4; // 공: 짧게(긴 다발이 바닥 밑으로 처졌다)
      const out = lerp(0.1, 0.25, belly * (1 - ballK())); // 배털은 바탕부터 부풀린다(가닥만 길면 앙상하다). 가슴은 턱보다 앞으로 튀어나오지 않게 아래로만 흐른다(사용자 2026-12-22)
      const vx = q[0] + nx * L * out, vy = Math.min(q[1] + ny * L * out, floorLim() - r);
      vol.moveTo(vx + r, vy); vol.arc(vx, vy, r, 0, TAU);
      // 한 자리에 길고 짧은 다발 두 개: 바깥과 아래 사이로, 뒤(꼬리 쪽)로 흐르고,
      // 몸이 출렁이면 반대쪽으로 눕고, 아주 천천히 살랑인다
      for (const [o, h, k] of [[0, 3.1, 1.3], [0.5, 8.3, 0.95]]) {
        let dx = lerp(nx, 0, drop) + back * (0.32 + 0.25 * hash(i * h)) * drop - j.vx * 0.0022 + Math.sin(time * 1.5 + i * 0.8 + o) * 0.07 * drop * sway;
        let dy = lerp(ny, 1, drop) - j.vy * 0.0012;
        const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        let Lk = L * k * (0.65 + 0.6 * hash(i * h + 0.5));
        const bx = q[0] + tx * o * 5 * S + nx * (L * (out - 0.1) - Lk * 0.3), by = q[1] + ty * o * 5 * S + ny * (L * (out - 0.1) - Lk * 0.3);
        [dx, dy, Lk] = floorLock(by, dx, dy, Lk, back);
        if (Lk < 2 * S) continue;
        lockPath(locks, bx, by, dx, dy, Lk, clamp(L0 * 0.36, 2.8, 6.4) * S, (hash(i * h + 2) - 0.5) * 0.4);
      }
    }
  }
  /** 장모 다리: 넓적다리·정강이를 덮는 털 다발이 바깥·아래·뒤로 처진다. 발로 갈수록 짧아져 발목 아래는 매끈. */
  const furryLeg = (L) => cat.fur === "long" || (cat.fur === "medium" && !L.front);
  function longFurLeg(p, L) {
    const c = cat, sm = legSamples(L), n = sm.length, back = -c.face, sway = reduced.matches ? 0 : 1;
    for (let i = 1; i < n - 1; i += 2) {
      const t = i / (n - 1);
      if (t > 0.72) break;
      if (c.fur === "medium" && t < 0.2) continue; // 넓적다리 위쪽은 매끈하게
      if (wornLegs && wornLegs[L.idx] && t <= wornLegs[L.idx].reach + 0.06) continue; // 소매·바짓가랑이가 덮은 데는 다리 털도 안 나온다
      const [x, y, r] = sm[i], a = sm[i - 1], b = sm[i + 1];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const Lk0 = lerp(9, 3, t / 0.72) * S * FUR_LONG[c.fur].leg;
      for (const side of [-1, 1]) {
        const nx = -ty * side, ny = tx * side;
        if (c.fur === "medium" && nx * back < 0) continue; // 바지 털은 다리 뒤쪽에만
        const h = hash(L.idx * 7.1 + i * 1.7 + side);
        let dx = nx * 0.5 + back * 0.35 + Math.sin(time * 1.5 + i + L.idx) * 0.05 * sway, dy = ny * 0.5 + 0.8;
        const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        let Lk = Lk0 * (0.7 + 0.5 * h);
        [dx, dy, Lk] = floorLock(y, dx, dy, Lk, back);
        if (Lk < 1.5 * S) continue;
        lockPath(p, x + nx * r * 0.45, y + ny * r * 0.45, dx, dy, Lk, Math.max(2 * S, r * 0.42), (h - 0.5) * 0.4);
      }
    }
  }
  /** 장모 머리: 볼에서 턱으로 갈수록 길어지는 갈기. 정수리·이마는 매끈하게. */
  function longFurHead(p) {
    const c = cat, s = Math.sign(c.turn.x) || 1, sway = reduced.matches ? 0 : 1;
    const pts = HEAD_PTS.map(([x, y]) => H2W(x, y)), n = pts.length;
    const vol = p, locks = p;
    for (let i = 0; i < n; i++) {
      const [lx, ly] = HEAD_PTS[i];
      if (ly < -6) continue;
      const L0 = lerp(6, 14, sstep(-6, 18, ly)) * lerp(0.85, 1.1, sstep(8, 30, Math.abs(lx)));
      const drop = lerp(0.15, 0.6, sstep(4, 24, ly));
      const [, , nx, ny] = outward(pts, i, s), q = pts[i];
      let dx = lerp(nx, 0, drop) - c.head.vx * 0.0015 + Math.sin(time * 1.3 + i) * 0.05 * sway;
      let dy = lerp(ny, 1, drop) - c.head.vy * 0.001;
      const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const L = L0 * (0.85 + 0.3 * hash(i * 4.3 + 1)) * S * lerp(1, 0.55, ballK()), r = L * 0.42 + 1.5 * S;
      const vx = q[0] + nx * L * 0.12, vy = Math.min(q[1] + ny * L * 0.12, floorLim() - r);
      vol.moveTo(vx + r, vy); vol.arc(vx, vy, r, 0, TAU);
      const by = q[1] - ny * L * 0.3;
      let Lk;
      [dx, dy, Lk] = floorLock(by, dx, dy, L * 1.25, -c.face);
      if (Lk < 2 * S) continue;
      lockPath(locks, q[0] - nx * L * 0.3, by, dx, dy, Lk, clamp(L0 * 0.42, 3, 5.5) * S, (hash(i * 6.1) - 0.5) * 0.35);
    }
  }
  /** 장모 꼬리: 양옆으로 끝 쪽을 향해 빗긴 넓은 다발 + 끝 한 다발(꼬리 경로 p 에 더한다). */
  function longFurTail(p, ts) {
    const locks = p, n = ts.length;
    for (let i = 2; i < n - 1; i += 3) {
      const [x, y, r] = ts[i], a = ts[i - 1], b = ts[i + 1];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      for (const side of [-1, 1]) {
        const nx = -ty * side, ny = tx * side;
        let dx = nx * 0.65 + tx * 0.75, dy = ny * 0.65 + ty * 0.75;
        const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        lockPath(locks, x + nx * r * 0.25, y + ny * r * 0.25, dx, dy, r * (1 + 0.35 * hash(i * 5.3 + side)), Math.max(2.6 * S, r * 0.5), (hash(i * 2.9 + side) - 0.5) * 0.35);
      }
    }
    const e = ts[n - 1], f = ts[Math.max(0, n - 3)];
    let tx = e[0] - f[0], ty = e[1] - f[1];
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    lockPath(locks, e[0] - tx * e[2] * 0.3, e[1] - ty * e[2] * 0.3, tx, ty, e[2] * 1.4, e[2] * 0.6, 0);
  }

  /* ---------- 털 무늬 생성기 ----------
     실제 고양이에서 무늬가 생기는 방식을 줄여서 돌린다. 씨앗(seed)이 바뀌면 배치가 새로 나온다.
     · 흰 반점: 등줄기(신경능선)에서 출발한 색소세포가 무작위 속도로 퍼지고, 늦게 닿는 곳(배·가슴·발·주둥이)이 희게 남는다 (Mort 외 2016)
     · 삼색: 일찍 정해진 X 염색체 클론 몇 개가 서로 먼저 자리를 차지하며 퍼져 큰 조각이 된다
     · 줄무늬: 가까이는 켜고 멀리는 끄는 활성자–억제자(튜링) 모형(Young 1984). 범위를 세로로 길게 → 고등어 줄무늬 (Kaelin 외 2021)
     · 포인트: 온도에 민감한 효소 → 체온이 낮은 끝(얼굴 가운데·귀·발·꼬리)만 진하게
     결과: 몸통·머리는 로컬 좌표 텍스처, 다리·꼬리는 뿌리→끝 색 띠. */
  const css = (c) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
  const hueSat = (hex) => hueSatOf(hex2rgb(hex));
  const gauss = (x, y, cx, cy, r) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r));
  function mulberry32(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** 씨앗을 따르는 값 노이즈(fbm). 반환값은 대략 -1..1. */
  function makeNoise(rng) {
    const P = new Uint8Array(512), G = new Float32Array(256);
    for (let i = 0; i < 256; i++) { P[i] = i; G[i] = rng() * 2 - 1; }
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = P[i]; P[i] = P[j]; P[j] = t; }
    for (let i = 0; i < 256; i++) P[i + 256] = P[i];
    const v = (ix, iy) => G[P[(P[ix & 255] + iy) & 255]];
    const n2 = (x, y) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return lerp(lerp(v(ix, iy), v(ix + 1, iy), sx), lerp(v(ix, iy + 1), v(ix + 1, iy + 1), sx), sy);
    };
    return (x, y, oct = 3) => {
      let sum = 0, amp = 1, f = 1, norm = 0;
      for (let o = 0; o < oct; o++) { sum += n2(x * f + o * 17.3, y * f - o * 9.1) * amp; norm += amp; amp *= 0.5; f *= 2; }
      return (sum / norm) * 1.6;
    };
  }
  // 로컬 좌표 위 격자
  function makeGrid(x0, y0, x1, y1, cell) {
    const nx = Math.round((x1 - x0) / cell) + 1, ny = Math.round((y1 - y0) / cell) + 1;
    return { x0, y0, cell, nx, ny, n: nx * ny };
  }
  const cellXY = (G, i) => [G.x0 + (i % G.nx) * G.cell, G.y0 + Math.floor(i / G.nx) * G.cell];
  const cellAt = (G, x, y) => clamp(Math.round((y - G.y0) / G.cell), 0, G.ny - 1) * G.nx + clamp(Math.round((x - G.x0) / G.cell), 0, G.nx - 1);
  function sampleGrid(G, f, x, y) {
    const u = clamp((x - G.x0) / G.cell, 0, G.nx - 1.001), v = clamp((y - G.y0) / G.cell, 0, G.ny - 1.001);
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * G.nx + i;
    return lerp(lerp(f[k], f[k + 1], fu), lerp(f[k + G.nx], f[k + G.nx + 1], fu), fv);
  }
  function blurGrid(G, f, passes) {
    let a = f;
    for (let p = 0; p < passes; p++) {
      const b = new Float32Array(G.n);
      for (let y = 0; y < G.ny; y++) for (let x = 0; x < G.nx; x++) {
        let sum = 0, w = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= G.nx || yy >= G.ny) continue;
          const k = (dx ? 1 : 2) * (dy ? 1 : 2);
          sum += a[yy * G.nx + xx] * k; w += k;
        }
        b[y * G.nx + x] = sum / w;
      }
      a = b;
    }
    return a;
  }
  const NB8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  /**
   * 색소세포가 퍼지는 시간(최초 도달 시간). speed = 칸마다 이동 속도, rates = 클론마다 퍼지는 빠르기.
   * 먼저 닿은 클론이 그 칸을 차지해서 다른 클론은 못 지나간다(삼색 얼룩의 클론 경쟁).
   */
  function colonize(G, speed, sources, rates) {
    const { n, nx, ny } = G;
    const T = new Float32Array(n).fill(1e9), lab = new Int16Array(n).fill(-1), done = new Uint8Array(n);
    let hk = new Float32Array(4096), hv = new Int32Array(4096), hn = 0;
    const push = (k, v) => {
      if (hn === hk.length) {
        const k2 = new Float32Array(hn * 2); k2.set(hk); hk = k2;
        const v2 = new Int32Array(hn * 2); v2.set(hv); hv = v2;
      }
      let i = hn++;
      while (i > 0) { const q = (i - 1) >> 1; if (hk[q] <= k) break; hk[i] = hk[q]; hv[i] = hv[q]; i = q; }
      hk[i] = k; hv[i] = v;
    };
    const pop = () => {
      const top = hv[0], k = hk[--hn], v = hv[hn];
      let i = 0;
      for (;;) {
        let ch = 2 * i + 1;
        if (ch >= hn) break;
        if (ch + 1 < hn && hk[ch + 1] < hk[ch]) ch++;
        if (hk[ch] >= k) break;
        hk[i] = hk[ch]; hv[i] = hv[ch]; i = ch;
      }
      hk[i] = k; hv[i] = v;
      return top;
    };
    for (const sc of sources) { T[sc.i] = 0; lab[sc.i] = sc.label; push(0, sc.i); }
    while (hn > 0) {
      const u = pop();
      if (done[u]) continue;
      done[u] = 1;
      const ux = u % nx, uy = (u / nx) | 0, r = rates ? rates[lab[u]] : 1;
      for (const [dx, dy, w] of NB8) {
        const x = ux + dx, y = uy + dy;
        if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
        const v = y * nx + x;
        if (done[v]) continue;
        const t = T[u] + (w * G.cell) / (0.5 * (speed[u] + speed[v]) * r);
        if (t < T[v]) { T[v] = t; lab[v] = lab[u]; push(t, v); }
      }
    }
    return { T, lab };
  }
  /**
   * 줄무늬: Young(1984)의 활성자–억제자 모형. 각 칸은 가까운 타원(a1×b1) 안의 무늬 세포에 켜지고
   * 그 바깥 고리(a2×b2)의 무늬 세포에 꺼진다. 타원을 세로로 길게 잡으면 세로 줄이 된다.
   * 켜지는 기준은 '무늬가 전체의 frac 만큼'이 되게 매번 맞춘다 → 씨앗이 달라도 줄이 사라지거나 뒤덮지 않는다.
   */
  function turing(G, rng, a1, b1, a2, b2, w, iters, frac) {
    const { nx, ny, n, cell } = G;
    const R1x = a1 / cell, R1y = b1 / cell, R2x = a2 / cell, R2y = b2 / cell, K = [];
    for (let dy = -Math.floor(R2y); dy <= Math.floor(R2y); dy++) {
      for (let dx = -Math.floor(R2x); dx <= Math.floor(R2x); dx++) {
        if ((dx / R2x) ** 2 + (dy / R2y) ** 2 > 1) continue;
        K.push(dx, dy, (dx / R1x) ** 2 + (dy / R1y) ** 2 <= 1 ? 1 : -w);
      }
    }
    let u = new Float32Array(n);
    for (let i = 0; i < n; i++) u[i] = rng() < 0.5 ? 1 : 0;
    const sum = new Float32Array(n);
    for (let it = 0; it < iters; it++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          let acc = 0;
          for (let k = 0; k < K.length; k += 3) {
            let xx = x + K[k], yy = y + K[k + 1];
            if (xx < 0) xx = -xx; else if (xx >= nx) xx = 2 * nx - 2 - xx;
            if (yy < 0) yy = -yy; else if (yy >= ny) yy = 2 * ny - 2 - yy;
            acc += u[yy * nx + xx] * K[k + 2];
          }
          sum[y * nx + x] = acc;
        }
      }
      const q = Float32Array.from(sum).sort()[Math.floor(n * (1 - frac))];
      const v = new Float32Array(n);
      for (let i = 0; i < n; i++) v[i] = sum[i] > q ? 1 : 0;
      u = v;
    }
    return u;
  }
  function segDist(x, y, a, b) {
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const t = clamp(((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t);
  }
  // 몸통 윗선(등줄기): x 에서 외곽의 가장 높은 y. 외곽 밖이면 Infinity.
  const TOP = (() => {
    let k = 0;
    BODY_PTS.forEach(([x], i) => { if (x > BODY_PTS[k][0]) k = i; });
    const pts = BODY_PTS.slice(0, k + 1);
    return (x) => {
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        if (ax !== bx && (x - ax) * (x - bx) <= 0) best = Math.min(best, lerp(ay, by, (x - ax) / (bx - ax)));
      }
      return best;
    };
  })();
  function makeTex(x0, y0, x1, y1, fn) {
    const R = 2, w = Math.round((x1 - x0) * R), h = Math.round((y1 - y0) * R);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d"), img = g.createImageData(w, h), d = img.data;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const c = fn(x0 + (i + 0.5) / R, y0 + (j + 0.5) / R), k = (j * w + i) * 4;
        d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return { canvas: cv, x0, y0, w: x1 - x0, h: y1 - y0 };
  }

  function generateCoat() {
    const c = cat, P = c.patterns, rng = mulberry32(c.seed), noise = makeNoise(rng);
    const cal = P.has("calico"), hasW = P.has("white") || cal, tab = P.has("tabby"), pnt = P.has("point");
    const pal = (co) => ({ b: hex2rgb(co.body), tg: hex2rgb(co.tabby[0]), ts: hex2rgb(co.tabby[1]), pb: hex2rgb(co.point.body), pt: hex2rgb(co.point.pt) });
    const C0 = pal(c.coat), C1 = pal(c.coat.altCoat || COATS[c.coat.alt]); // 삼색의 다른 한 색: 고른 색(coatOf) — 처음 기본 털엔 없어 짝으로
    // 한 클론의 색: 포인트면 옅은 몸색↔진한 끝색, 줄무늬면 바탕↔줄
    const one = (C, st, pg) => {
      if (pnt) return mixc(C.pb, tab ? mixc(mixc(C.pb, C.pt, 0.5), C.pt, st) : C.pt, pg);
      return tab ? mixc(C.tg, C.ts, st) : C.b;
    };
    const resolve = (ca, st, pg, w) => {
      const col = ca <= 0.001 ? one(C0, st, pg) : ca >= 0.999 ? one(C1, st, pg) : mixc(one(C0, st, pg), one(C1, st, pg), ca);
      return w > 0.001 ? mixc(col, WHITE, w) : col;
    };

    // 흰 반점 등급: 0 = 발끝 정도, 1 = 반 넘게 흰 고양이. 삼색은 흰 바탕이 넓은 쪽에서 뽑는다.
    const grade = cal ? lerp(0.35, 0.85, rng()) : 0.04 + 0.86 * Math.pow(rng(), 1.15);
    // 포인트에 흰 반점이 겹치면(랙돌 미티드처럼) 얼굴 흰 털은 턱까지만: 마스크가 반으로 갈려 콧수염처럼 보이지 않게
    const tauB = lerp(1.1, 0.32, grade), tauH = pnt ? Math.max(0.98, lerp(1.15, 0.42, grade)) : lerp(1.15, 0.42, grade);
    const dens = lerp(0.82, 1, rng()), shadeB = lerp(0.1, 0.3, rng()), maskR = lerp(12, 18, rng());
    const GB = makeGrid(-78, -58, 78, 58, 1.5), GH = makeGrid(-62, -60, 62, 60, 1.5), GS = makeGrid(-78, -58, 78, 58, 2);

    // 1) 등줄기에서 출발한 색소세포가 닿는 시간 (배 가운데 = 1 로 맞춘다)
    const spB = new Float32Array(GB.n), srcB = [];
    for (let i = 0; i < GB.n; i++) {
      const [x, y] = cellXY(GB, i), top = TOP(x);
      // 가슴은 앞으로 돌아 들어가는 먼 자리라 느리게
      spB[i] = Math.exp(0.38 * noise(x / 24, y / 24, 3)) * (1 - 0.32 * gauss(x, y, 44, 8, 13));
      if (x <= 18 && ((isFinite(top) && y <= top + 1) || (x < -44 && y < -2))) srcB.push({ i, label: 0 });
    }
    const TB = colonize(GB, spB, srcB).T;
    let ref = 0, cnt = 0;
    for (const [x, y] of BODY_PTS) if (y > 24 && x > -30 && x < 26) { ref += sampleGrid(GB, TB, x, y); cnt++; }
    ref = ref / Math.max(1, cnt) || 1;
    // 턱 바로 밑 가슴은 늘 턱과 같이 희다(앞가슴 가운데는 배처럼 맨 나중에 닿는 자리) — 사이에 검은 띠가 남으면 턱의 흰 털이 따로 떠 입처럼 보인다
    const TnB = TB.map((v, i) => { const [x, y] = cellXY(GB, i); return v / ref + (hasW ? 0.9 * gauss(x, y, 44, 4, 12) * sstep(-14, -3, y) : 0); });

    const spH = new Float32Array(GH.n), srcH = [];
    for (let i = 0; i < GH.n; i++) {
      const [x, y] = cellXY(GH, i);
      // 얼굴 가운데(콧등·주둥이)는 양쪽에서 온 세포가 마지막에 만나는 곳이라 느리게 → 흰 털이 ∧ 모양으로 올라간다
      spH[i] = Math.exp(0.3 * noise(x / 18 + 31, y / 18, 3)) * (y > -20 ? lerp(0.5, 1, sstep(3, 16, Math.abs(x - FO))) : 1);
      if (y < -23) srcH.push({ i, label: 0 });
    }
    const TH = colonize(GH, spH, srcH).T, refH = sampleGrid(GH, TH, FO, 25) || 1;
    // 머리 아래쪽(턱·목)은 겹쳐 보이는 몸통 가슴과 늦게 닿는 정도를 맞춘다 → 흰 가슴 위에 검은 목도리가 생기지 않게
    // 볼 쪽(가운데에서 멀수록)은 거꾸로 늦춘다: 흰 털이 주둥이에서 턱 가운데로 좁게 내려와 가슴으로 이어진다 — 턱선을 따라 옆으로 퍼지면 씩 웃는 입처럼 보였다(사용자 2026-12-22).
    // 반 넘게 흰 고양이는 볼까지 희니 늦추지 않는다
    const jaw = 0.5 * (1 - sstep(0.66, 0.86, grade));
    const TnH = TH.map((v, i) => { const [x, y] = cellXY(GH, i), side = sstep(9, 24, Math.abs(x - FO)); return v / refH + (0.3 * sstep(6, 26, y) + 0.35 * sstep(18, 40, y)) * (1 - side) - jaw * side * sstep(2, 18, y); });

    // 2) 삼색: 클론 몇 개를 등 쪽·머리 위에 두고 서로 경쟁하며 퍼지게
    let indB = null, indH = null, tailRoot = 0;
    const labels = [];
    if (cal) {
      const nB = 3 + Math.floor(rng() * 3), nH = rng() < 0.7 ? 2 : 3;
      for (let k = 0; k < nB + nH; k++) labels.push(rng() < 0.5 ? 0 : 1);
      if (labels.every((l) => l === labels[0])) labels[Math.floor(rng() * labels.length)] ^= 1;
      const rates = labels.map(() => lerp(0.75, 1.3, rng()));
      const spC = (G, o) => {
        const sp = new Float32Array(G.n);
        for (let i = 0; i < G.n; i++) { const [x, y] = cellXY(G, i); sp[i] = Math.exp(0.5 * noise(x / 15 + o, y / 15 - o, 2)); }
        return sp;
      };
      const fb = [];
      for (let k = 0; k < nB; k++) {
        const x = lerp(-44, 34, (k + 0.15 + 0.7 * rng()) / nB), top = TOP(clamp(x, -44, 36));
        fb.push({ i: cellAt(GB, x, lerp(isFinite(top) ? top + 2 : -24, 6, rng() * 0.8)), label: k });
      }
      const cb = colonize(GB, spC(GB, 7), fb, rates);
      indB = blurGrid(GB, Float32Array.from(cb.lab, (l) => (l >= 0 ? labels[l] : 0)), 2);
      const fh = [];
      for (let k = 0; k < nH; k++) {
        const side = nH === 2 ? (k ? 1 : -1) : k - 1;
        fh.push({ i: cellAt(GH, FO + side * lerp(12, 24, rng()), lerp(-26, -6, rng())), label: nB + k });
      }
      const ch = colonize(GH, spC(GH, 19), fh, rates);
      indH = blurGrid(GH, Float32Array.from(ch.lab, (l) => (l >= 0 ? labels[l] : 0)), 2);
      tailRoot = sampleGrid(GB, indB, TAIL_ROOT[0], TAIL_ROOT[1]) > 0.5 ? 1 : 0;
    }

    // 3) 줄무늬: 몸통은 튜링 모형, 등줄기엔 짙은 선. 얼굴은 이마 M자와 눈꼬리·뺨 선을 무작위로.
    let stB = null;
    const strokes = [];
    if (tab) {
      const u = turing(GS, rng, 3, 14, 9.5, 28, 0.3, 10, 0.32);
      for (let i = 0; i < GS.n; i++) { const [x, y] = cellXY(GS, i); if (sampleGrid(GB, TnB, x, y) < 0.07) u[i] = 1; } // 등줄기 선
      stB = blurGrid(GS, u, 1);
      const nM = rng() < 0.5 ? 3 : 5, sp = lerp(3.6, 4.6, rng());
      for (let k = 0; k < nM; k++) {
        const o = (k - (nM - 1) / 2) * sp, len = lerp(10, 16, rng()) - Math.abs(o) * 0.5;
        const x0 = FO + o, y0 = -31, x1 = FO + o * 1.25 + (rng() - 0.5) * 2, y1 = -27 + len;
        strokes.push({ pts: [[x0, y0], [lerp(x0, x1, 0.5) + (rng() - 0.5) * 1.5, lerp(y0, y1, 0.5)], [x1, y1]], w: 1.15 });
      }
      for (const side of [-1, 1]) {
        strokes.push({ pts: [[FO + side * 19, 1], [FO + side * 27, (rng() - 0.5) * 2], [FO + side * 36, 3 + rng() * 3]], w: 1.1 });
        if (rng() < 0.8) strokes.push({ pts: [[FO + side * 17, 12], [FO + side * 26, 11 + (rng() - 0.5) * 2], [FO + side * 36, 14 + rng() * 4]], w: 1 });
      }
    }
    const strokeField = (x, y) => {
      let m = 0;
      for (const sk of strokes) {
        for (let i = 0; i < sk.pts.length - 1; i++) m = Math.max(m, 1 - sstep(sk.w * 0.6, sk.w * 1.6, segDist(x, y, sk.pts[i], sk.pts[i + 1])));
      }
      return m;
    };

    const jit = (x, y, o) => noise(x / 9 + o, y / 9 - o, 2);
    const body = makeTex(-78, -58, 78, 58, (x, y) => {
      const tn = sampleGrid(GB, TnB, x, y);
      const w = hasW ? sstep(tauB - 0.03, tauB + 0.03, tn + 0.05 * jit(x, y, 3)) : 0;
      const ca = cal ? sstep(0.42, 0.58, sampleGrid(GB, indB, x, y)) : 0;
      const st = tab ? 0.88 * sstep(0.4, 0.62, sampleGrid(GS, stB, x - 0.004 * (y + 30) ** 2, y)) * (1 - 0.7 * sstep(0.4, 1.05, tn)) : 0;
      const pg = pnt ? dens * clamp(shadeB * sstep(10, -30, y) + 0.35 * gauss(x, y, -48, -6, 9), 0, 1) : 0;
      return resolve(ca, st, pg, w);
    });
    const headFn = (x, y) => {
      const tn = sampleGrid(GH, TnH, x, y);
      const w = hasW ? sstep(tauH - 0.03, tauH + 0.03, tn + 0.05 * jit(x, y, 9)) : 0;
      const ca = cal ? sstep(0.42, 0.58, sampleGrid(GH, indH, x, y)) : 0;
      const st = tab ? strokeField(x, y) : 0;
      // 마스크: 코·주둥이를 중심으로 옆으로 퍼진 타원, 눈 위로는 옅게
      const mask = 1 - sstep(maskR * 0.5, maskR, Math.hypot((x - FO) / 1.35, (y - 13) / (y < 13 ? 0.95 : 0.8)));
      const ears = sstep(-14, -24, y) * sstep(6, 12, Math.abs(x));
      const pg = pnt ? dens * Math.max(mask, ears) : 0;
      return resolve(ca, st, pg, w);
    };
    const head = makeTex(-62, -60, 62, 60, headFn);

    // 다리: 엉덩이에서 발끝으로 갈수록 색소세포가 늦게 닿는다(양말), 포인트는 발끝이 진하다
    const legs = LEG_DEFS.map((d) => {
      const [hx, hy] = d.hip, tn0 = sampleGrid(GB, TnB, hx, hy + 6), more = 0.62 + (rng() - 0.5) * 0.3;
      const ca0 = cal ? (sampleGrid(GB, indB, hx, hy + 4) > 0.5 ? 1 : 0) : 0;
      const flip = cal && rng() < 0.25 ? lerp(0.45, 0.8, rng()) : 2;
      const nb = 3 + Math.floor(rng() * 2), ph = rng(), t0 = lerp(0.22, 0.45, rng());
      const out = [];
      for (let k = 0; k <= 24; k++) {
        const t = k / 24;
        const w = hasW ? sstep(tauB - 0.025, tauB + 0.025, tn0 + t * more) : 0;
        const st = tab ? sstep(0.62, 0.8, 0.5 + 0.5 * Math.sin((t * nb + ph) * TAU)) * sstep(0.2, 0.4, t) : 0;
        const pg = pnt ? dens * sstep(t0, t0 + 0.35, t) : 0;
        out.push(css(resolve(t > flip ? 1 - ca0 : ca0, st, pg, w)));
      }
      return out;
    });
    // 꼬리: 등 쪽이라 거의 희지 않다. 삼색은 마디마다 색이 바뀔 수 있고, 줄무늬는 고리, 포인트는 진하게.
    const flips = cal ? Array.from({ length: Math.floor(rng() * 3) }, () => lerp(0.2, 0.85, rng())) : [];
    const whiteTip = hasW && grade > 0.25 && rng() < 0.3 ? lerp(0.8, 0.92, rng()) : 2;
    const nr = 6 + Math.floor(rng() * 3), tph = rng();
    const tail = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40;
      const ca = flips.reduce((v, f) => (t > f ? 1 - v : v), tailRoot);
      const ring = Math.max(sstep(0.5, 0.7, 0.5 + 0.5 * Math.sin((t * nr + tph) * TAU)), sstep(0.88, 0.92, t));
      const st = tab ? ring * sstep(0.06, 0.2, t) : 0;
      const pg = pnt ? dens * lerp(0.55, 1, sstep(0, 0.25, t)) : 0;
      tail.push(css(resolve(ca, st, pg, t > whiteTip ? 1 : 0)));
    }

    // 수염이 놓이는 얼굴 털이 얼마나 어두운가(왼·오, 0..1): 어두우면 수염을 밝은 회색으로 덧칠한다(whiskers)
    const whiskDark = [-1, 1].map((side) => { let m = 0; for (let i = 0; i < 12; i++) { const [r, g, b] = headFn(FO + side * (19 + (i % 4) * 3.5), 8 + (i >> 2) * 3); m += 1 - sstep(50, 95, r * 0.3 + g * 0.59 + b * 0.11); } return m / 12; });

    c.coatTex = {
      whiskDark, body, head, legs, tail, grade,
      base: css(resolve(0, 0, pnt ? dens * 0.1 : 0, 0)),
      shade: css(resolve(0, 0, pnt ? dens * 0.1 : 0, 0).map((v, i) => Math.min(v * 0.7, v * 0.45 + [58, 36, 48][i] * 0.55))), // 겹친 부위의 은은한 그늘(inkShade). 어두운 털에서도 털보다 밝아지지 않게
    };
  }
  function reroll() { cat.seed = (Math.random() * 4294967296) >>> 0; generateCoat(); }

  /* ---------- 고양이 합성 도우미 ---------- */
  function affineOf(map) {
    const o = map(0, 0), a = map(1, 0), b = map(0, 1);
    return [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]];
  }
  // 식빵일 때 몸통이 낮아지는 만큼 무늬도 같이 눌러 준다(bodyLocal 의 근사)
  // 식빵·누워 자기로 몸통이 눌리는 만큼 무늬도 같이 눌러 준다(bodyLocal 의 위 -29 / 아래 31 을 맞춘 1차 근사)
  const bodyMatrix = () => {
    const l = clamp(cat.loaf.x, 0, 1.2), lv = clamp(cat.lie.x, 0, 1);
    const kt = 1 - 0.14 * l - 0.2 * lv, kb = 1 - 0.06 * lv, a = (31 * kb + 29 * kt) / 60, b = 31 * kb - 31 * a;
    return affineOf((x, y) => L2W(x * (1 + 0.06 * l + 0.08 * lv), y * a + b));
  };
  const headMatrix = () => affineOf(H2W);
  function drawTex(g, t, m) {
    const k = DPR * PQ;
    g.setTransform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, (m[4] - RX) * k - PXO[0], (m[5] - RY) * k - PXO[1]);
    g.drawImage(t.canvas, t.x0, t.y0, t.w, t.h);
    baseXf();
  }
  /** 뿌리→끝 색 띠를 동그라미로 찍는다. 같은 색이 이어지면 한 번에 칠한다. */
  function stamp(g, items, colors) {
    const m = colors.length - 1;
    let cur = null;
    for (const [x, y, r, t] of items) {
      const col = colors[Math.round(clamp(t, 0, 1) * m)];
      if (col !== cur) { if (cur !== null) g.fill(); g.fillStyle = col; g.beginPath(); cur = col; }
      g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU);
    }
    if (cur !== null) g.fill();
  }
  function paintLegs(g, far) {
    const c = cat, legs = c.coatTex.legs;
    c.legs.forEach((L, li) => {
      if (L.far !== far) return;
      const sm = legSamples(L), n = sm.length;
      const legK = furryLeg(L) ? 2.3 : 1; // 장모 다리 털 다발까지 칠한다
      const items = sm.map(([x, y, r], i) => [x, y, r * legK + 3 * S, i / (n - 1)]);
      items.push([L.footW[0] + c.face * 1.6 * S, L.footW[1], (PAW.rx + 3) * S, 1]);
      stamp(g, items, legs[li]);
    });
  }
  /** 소매·바짓가랑이: 다리 뿌리에서 reach 까지를 옷 색으로 덮고 끝동은 조금 어둡게. 다리 실루엣으로 오려 낸 안에서 부른다 */
  function paintSleeves(g, far) {
    if (!wornLegs) return;
    // 소매 밑에는 다리 털이 없다(longFurLeg 가 건너뛴다) — 털 폭으로 칠하면 발까지 번졌다
    cat.legs.forEach((L, li) => {
      const sl = wornLegs[li];
      if (L.far !== far || !sl) return;
      const sm = legSamples(L), end = Math.max(1, Math.round((sm.length - 1) * sl.reach));
      // 다리와 직각으로 곧게 끊고 끝에 단을 두른다(골지 단이면 골도)
      const [ex, ey, er] = sm[end], b = sm[Math.max(0, end - 3)], L0 = Math.hypot(ex - b[0], ey - b[1]) || 1, ux = (ex - b[0]) / L0, uy = (ey - b[1]) / L0, R = er + 4 * S, cw = 4.6 * S;
      const quad = (a0, a1) => { g.beginPath(); g.moveTo(ex + ux * a0 - uy * R, ey + uy * a0 + ux * R); g.lineTo(ex + ux * a1 - uy * R, ey + uy * a1 + ux * R); g.lineTo(ex + ux * a1 + uy * R, ey + uy * a1 - ux * R); g.lineTo(ex + ux * a0 + uy * R, ey + uy * a0 - ux * R); g.closePath(); };
      const free = new Path2D(), tipDots = new Path2D(); // 끝 가까운 동그라미만 끊는 선으로 오린다(접힌 다리의 넓적다리는 그대로 덮는다)
      for (let i = 0; i <= Math.min(sm.length - 1, end + 4); i++) { const [x, y, r] = sm[i], q = r + 3 * S, near = i > end - Math.ceil((er + 4 * S) / (1.6 * S)) - 1, P = near ? tipDots : free; P.moveTo(x + q, y); P.arc(x, y, q, 0, TAU); }
      g.save(); // 편 다리: 끝동 바로 아래는 비운다(접힌 다리의 넓적다리는 그대로 덮는다)
      const h0 = sm[0], hm = sm[Math.min(sm.length - 1, Math.round(end * 0.5))], hl = Math.hypot(hm[0] - h0[0], hm[1] - h0[1]) || 1;
      if (((hm[0] - h0[0]) * ux + (hm[1] - h0[1]) * uy) / hl > 0.1) { const cut = new Path2D(); cut.rect(ex - 900, ey - 900, 1800, 1800); cut.moveTo(ex - uy * R, ey + ux * R); cut.lineTo(ex + ux * 9 * S - uy * R, ey + uy * 9 * S + ux * R); cut.lineTo(ex + ux * 9 * S + uy * R, ey + uy * 9 * S - ux * R); cut.lineTo(ex + uy * R, ey - ux * R); cut.closePath(); g.clip(cut, "evenodd"); }
      g.fillStyle = sl.col; g.fill(free); g.restore(); g.fillStyle = sl.col;
      g.save(); const half = new Path2D(); half.moveTo(ex - uy * 60 * S, ey + ux * 60 * S); half.lineTo(ex + uy * 60 * S, ey - ux * 60 * S); half.lineTo(ex + uy * 60 * S - ux * 90 * S, ey - ux * 60 * S - uy * 90 * S); half.lineTo(ex - uy * 60 * S - ux * 90 * S, ey + ux * 60 * S - uy * 90 * S); half.closePath();
      g.clip(half); g.fill(tipDots);
      g.strokeStyle = "rgba(58, 44, 52, 0.08)"; g.lineWidth = 3 * S; const m = sm[Math.max(0, end - 9)]; g.beginPath(); g.moveTo(m[0] - uy * R, m[1] + ux * R); g.quadraticCurveTo(m[0] + ux * 3 * S, m[1] + uy * 3 * S, m[0] + uy * R, m[1] - ux * R); g.stroke();
      quad(-cw, 0); g.fillStyle = sl.cuff; g.fill();
      if (sl.rib && !PIXDRAW) { g.strokeStyle = "rgba(58, 44, 52, 0.2)"; g.lineWidth = 0.6 * S; for (let k = -R; k <= R; k += 1.9 * S) { g.beginPath(); g.moveTo(ex - ux * cw - uy * k, ey - uy * cw + ux * k); g.lineTo(ex - uy * k, ey + ux * k); g.stroke(); } }
      g.strokeStyle = "rgba(58, 44, 52, 0.28)"; g.lineWidth = 0.8 * S; g.beginPath(); g.moveTo(ex - ux * cw - uy * R, ey - uy * cw + ux * R); g.lineTo(ex - ux * cw + uy * R, ey - uy * cw - ux * R); g.stroke();
      g.restore();
    });
  }
  /**
   * 고양이 합성: 부위마다 실루엣 경로를 만들고, 본 화면에 그 경로로 오려 내(clip) 무늬를 칠한다.
   * 중간 캔버스를 거치지 않아 가볍고, 가장자리 안티에일리어싱도 한 번만 일어난다.
   */
  /**
   * 까만 고양이(무늬 없음)만: 온몸이 한 가지 검정이라 겹치면 한 덩어리로 보였다. 몸 색은 그대로 두고, 바깥 부위가 겹칠 때 뒤쪽에만 앞 부위의 그늘을 더 검게
   * 드리운다 — 머리↔몸, 앞으로 감은 꼬리↔몸, 가까운 다리↔먼 다리, 몸 앞으로 든 발. 엉덩이·어깨 같은 안쪽 관절은 나누지 않는다(사용자 2026-12-22: 나누니 옷 입은 것
   * 같고, 털을 밝히니 회색이 됐다). 앞 부위를 몇 겹 부풀려 옅게 겹치니 가장자리에서 짙고 밖으로 옅어진다.
   * 다른 털도 같은 자리에 넣되 훨씬 짧고 옅게(사용자 2026-12-25: "살짝 은은하게 티 안날정도로 짧고 자연스럽게"), 제 털색을 어둡게 한 색으로 — 검정을 얹으면 탁해진다
   */
  const inkCat = () => cat.coat.body === COATS.black.body && !cat.patterns.size;
  /** 그늘 겹들의 폭(세계 px). 픽셀 모드는 도트 칸에 맞춰 두 겹 */
  const inkRings = () => { const dark = inkCat(); return PIXDRAW && pixNow ? (dark ? [2.4, 1.3] : [1.3]).map((k) => (k * pixNow.base) / DPR) : (dark ? [6, 5, 4, 3, 2, 1.1] : [3.8, 3, 2.2, 1.5, 0.8]).map((k) => k * S); };
  const inkShade = (behind, grown) => {
    ctx.save(); ctx.clip(behind); if (inkCat()) ctx.fillStyle = ctx.strokeStyle = PIXDRAW ? "rgba(0, 0, 0, 0.45)" : "rgba(0, 0, 0, 0.2)";
    else { ctx.fillStyle = ctx.strokeStyle = cat.coatTex.shade; ctx.globalAlpha *= PIXDRAW ? 0.16 : 0.05; }
    for (const g of inkRings()) grown(g);
    ctx.restore();
  };
  /** 동그라미로 이은 부위(다리·꼬리)의 그늘. list = [x, y, 반지름, 부풀리는 정도 0..1] — 뿌리 쪽을 0 으로 두면 몸에 스며든다 */
  const inkCircles = (behind, list) => inkShade(behind, (g) => {
    const q = new Path2D();
    for (const [x, y, rr, k = 1] of list) { const R = rr + g * k; q.moveTo(x + R, y); q.arc(x, y, R, 0, TAU); }
    ctx.fill(q);
  });
  function composeCat() {
    const c = cat, tex = c.coatTex;
    // 입은 것(자리마다 미리 그린 그림). 경로를 만들기 전에 챙긴다 — 옷이 덮은 곳의 털 다발을 경로에서 뺀다(wornFur·wornLegs)
    const wt = wearTex();
    const tail = tailPath(), farLegs = legsPath(true), nearLegs = legsPath(false);
    const body = new Path2D();
    addBody(body);
    addTailFillets(body, tail.ts);
    addBodyFur(body);
    addNeck(body);
    const head = new Path2D();
    const eL = earAng(c.ears[0].x), eR = earAng(c.ears[1].x);
    addEar(head, -1, eL); addEar(head, 1, eR);
    addEarStretch(head, -1, eL); addEarStretch(head, 1, eR);
    addHead(head);
    addHeadFur(head);

    // 아주 옅은 그림자로 가장자리만 띄운다(선 없이도 흰 털이 밝은 배경에 묻히지 않게).
    // 실루엣 전체를 화면 밖에 칠하고 그림자만 제자리로 보내서, 흐림은 한 번만.
    // 픽셀 모드에선 안 그린다: 도트로 줄이면 반투명 번짐은 버려지고(윤곽선이 그 일을 한다), 흐림이 그리기에서 가장 비싸다
    if (!PIXDRAW) {
      const all = new Path2D();
      for (const q of [tail.path, farLegs, body, nearLegs, head]) all.addPath(q);
      ctx.save();
      ctx.shadowColor = "rgba(40, 28, 48, 0.32)";
      ctx.shadowBlur = 5 * DPR;
      ctx.shadowOffsetX = 5000 * DPR;
      ctx.shadowOffsetY = 0.8 * DPR;
      ctx.translate(-5000, 0);
      ctx.fillStyle = "#000";
      ctx.fill(all);
      ctx.restore();
    }

    const clipped = (path, paint) => { ctx.save(); ctx.clip(path); paint(ctx); ctx.restore(); };
    const tailK = c.fur !== "short" ? 1.8 : 1.2, nT = tail.ts.length;
    // 꼬리·다리: 뿌리→끝 색 띠를 찍는다(찍는 동그라미가 실루엣보다 커서 빈틈이 없다)
    // 꼬리 것은 꼬리 바로 위에, 옷은 몸통 실루엣에 맞춰, 목 것은 머리 밑에, 머리 것은 머리 위에
    const paintTail = () => {
      clipped(tail.path, (g) => stamp(g, tail.ts.map(([x, y, r], i) => [x, y, r * tailK + 3 * S, i / (nT - 1)]), tex.tail));
      if (wt && wt.tail && nT > 2 && ballK() < 0.5) drawTex(ctx, wt.tail, tailWearMatrix(tail.ts));
    };
    if (!c.tailFront) paintTail();
    // 식빵·누워 자기(발을 접어 넣음)와 장모(몸 털이 다리 윗부분을 덮음)일 땐 가까운 다리도 몸 아래에 칠한다.
    // 위에 칠하면 줄무늬·양말이 몸 위로 다리 모양 그대로 도드라져 어색하다
    const legsUnder = c.fur === "long" || c.loaf.x > 0.5 || c.lie.x > 0.5 || ballK() > 0.5;
    clipped(farLegs, (g) => { paintLegs(g, true); paintSleeves(g, true); });
    if (legsUnder) clipped(nearLegs, (g) => { paintLegs(g, false); paintSleeves(g, false); });
    // 몸통·머리: 로컬 좌표에 그려 둔 무늬를 뼈대 변환 그대로 입힌다.
    // 정면으로 돌아 옆폭이 거의 0이 되는 순간엔 무늬 그림도 가로로 납작해져서, 실제 크기로 그리는 목·몸통 심·털을
    // 다 덮지 못한다(그 자리가 비어 머리와 몸이 끊겨 보였다). 그때만 바탕색을 먼저 깐다.
    const bare = !wornLegs; // 옷을 입었으면 옷이 부위를 가른다 — 옷 위에는 그늘을 안 드리운다
    if (bare) inkCircles(farLegs, c.legs.filter((L) => !L.far).flatMap(legSamples));
    const flat = Math.abs(c.turn.x) < 0.3;
    const base = (g) => { if (flat) { g.fillStyle = tex.base; g.fillRect(0, 0, W, H); } };
    const bm = bodyMatrix();
    clipped(body, (g) => { base(g); drawTex(g, tex.body, bm); });
    // 옷(아랫옷 → 윗옷 — 윗옷 밑단이 바지 위로 온다): 몸통 외곽(출렁이는 실루엣)을 살짝 부풀린 경로로 오려 내고 몸통 무늬와 같은 변환으로
    // 찍는다 — 몸이 휘고 눌리고 늘어나도 옷은 몸에 맞게 따라가고, 몸보다 조금 크게 덮여 칠한 것이 아니라 입은 것으로 보인다.
    // 옷이 덮은 곳의 털 다발은 위에서 경로에 넣지 않았다(wornFur)
    const garments = wt ? [wt.bottom, wt.top].filter(Boolean) : [];
    if (garments.length) { const torso = new Path2D(); addBody(torso, 1.6 * S); clipped(torso, (g) => { for (const t of garments) drawTex(g, t, bm); }); }
    if (c.fly && c.fly.rig.straps) clipped(body, () => drawStraps(c.fly)); // 날기: 꾸러미·제트팩 멜빵 — 몸·옷 위, 가까운 다리 밑
    if (c.fly) drawFly("pack"); // 날기: 등에 멘 것·가까운 날개 — 몸 위, 머리 밑(구도상 얼굴 앞으로 못 온다)
    const dressed = garments.length > 0;
    if (bare && !dressed && !legsUnder) { // 몸 앞으로 들어 올린 발: 무릎에서 0, 발끝에서 다
      const low = Math.max(...bodyWorld().map((q) => q[1]));
      for (const L of c.legs) {
        const lift = L.far ? 0 : clamp((low - L.footW[1]) / (10 * S), 0, 1);
        if (lift > 0) { const sm = legSamples(L), n = sm.length, h = n >> 1; inkCircles(body, sm.slice(h).map(([x, y, q], i) => [x, y, q, lift * smooth(i / (n - h))])); }
      }
    }
    if (!legsUnder) clipped(nearLegs, (g) => { paintLegs(g, false); paintSleeves(g, false); });
    if (!dressed && c.tailFront) { const all = new Path2D(); for (const q of [body, nearLegs, farLegs]) all.addPath(q); inkCircles(all, tail.ts.slice(4).map(([x, y, q], i) => [x, y, q, Math.min(1, i / 8)])); }
    if (c.tailFront) paintTail(); // 앉아서 앞으로 감은 꼬리
    // 몸 밖으로 늘어지는 자락(자켓 밑단·망토 자락·치마): 오려 내지 않고 다리 위에. 엎드리면 바닥 밑으로 내려가지 않게 바닥에서 자른다
    if (garments.some((t) => t.over)) {
      ctx.save(); ctx.beginPath(); ctx.rect(RX, RY, RW, Math.max(0, floorY + 1.5 * S - RY)); ctx.clip();
      for (const t of garments) if (t.over) drawTex(ctx, t.over, bm);
      ctx.restore();
    }
    const hm = headMatrix();
    // 목: 머리(턱 밑)를 따라가고, 바로 다음에 칠하는 머리(턱·머리 둘레 털)가 위쪽을 가린다 — 그림이 목둘레 호로 휘어 있어(bendNeck)
    // 양 끝은 머리 밑으로 들어간다. 턱을 바닥에 대면 바닥 밑으로 나가므로 자락처럼 바닥에서 자른다
    if (wt && wt.neck && ballK() < 0.5) { // 공: 머리에 쓴·두른 것은 잠깐 감춘다(작아진 머리 밖으로 삐져나온다)
      ctx.save(); ctx.beginPath(); ctx.rect(RX, RY, RW, Math.max(0, floorY + 1.5 * S - RY)); ctx.clip();
      drawTex(ctx, wt.neck, hm);
      ctx.restore();
    }
    if (!dressed && !(wt && wt.neck)) { // 머리가 몸에 드리우는 그늘: 조금 아래로 — 목덜미 쪽은 옅다. 공으로 말면 사라진다
      const on = new Path2D(), k = 1 - ballK(); on.addPath(body); on.addPath(nearLegs);
      if (k > 0.01) inkShade(on, (g) => { ctx.save(); ctx.translate(-c.face * 0.1 * g, 0.45 * g); ctx.lineJoin = "round"; ctx.lineWidth = 2 * g * k; ctx.stroke(head); ctx.restore(); });
    }
    clipped(head, (g) => { base(g); drawTex(g, tex.head, hm); });
    hpDraw("band"); // 헤드폰 띠(가까운 쪽 반쪽): 머리 바로 위, 쓴 모자 밑 — 귀는 띠 앞으로 나온다
    if (wt && wt.head && ballK() < 0.5) { if (hatFx) drawHat(wt.head, hm); else drawTex(ctx, wt.head, hm); } // 머리 위: 머리·귀보다 앞. 눈·코보다 위쪽이라 얼굴은 안 가린다
  }

  /* ================= 활동 엔진 =================
     새 활동은 defineActivity("키", spec) 하나로 끝난다. 버튼도 자동으로 생기고, 엔진은 spec 의 훅만 부른다.
       name · label     버튼 이름 · 상태 글자
       room             앞에 소품을 놓을 자리(로컬 단위). 그쪽이 벽에 막혀 있으면 돌아앉는다
       roam             true 면 걷기·점프를 그대로 쓰며(나비·공·벽 타기) 필요할 때만 setMode("act")
       keepOnGrab       목덜미를 잡혀도 이어 가는지(기본 false: 잡히면 그만)
       start(A, kit)    상태 준비. kit.back / kit.front(기준점(), 그리기(), { delay, follow }) 로 소품을 등록하면
                        시작할 때 쫀득하게 '뿅' 나오고, 끝날 때 쏙 들어간다(follow: 기준점을 계속 따라감)
       step(A, dt)      매 스텝(roam 이 아니면 'act' 상태일 때만). A.t 는 엔진이 늘린다
       pose(A, ramp)    'act' 상태일 때의 자세. ramp = 시작 후 0→1(0.6초)
       wander(A)        roam: 쉬거나 걷는 동안 할 일 · look(A): roam 에서 'act' 가 아닐 때 바라볼 곳
       drawBack(A) / drawFront(A)   소품 말고 따로 그릴 것(고양이 뒤 / 앞) · end(A): 끝날 때 정리
       mix              겹치기 선언(activity-mix.js 의 MIX 와 같은 모양). 없으면 MIX[키], 그것도 없으면 전부 차지함(혼자만)
       overlay(A, ramp) 곁들일 때 더할 차이 { tt, ear, sq, tilt, dy, tail }. 얹는 부위가 있는 활동만
       kit.wear         몸에 쓰는 소품: 고양이 바로 다음, 앞 소품보다 먼저 그린다 — 상자 앞벽·그릇에 가려진다(헤드폰은 활동이 아니라 연결 상태가 정해 hpDraw 가 그린다 — 2026-12-17)
     곁들임(cat.side): 주 활동(없으면 기본 상태) 위에 얹는 활동 하나. 같이 되는지는 activity-mix.js 의 mixable 이 정한다
     pose 키: sit·loaf 바탕 자세 · tilt 몸 기울기(+면 앞이 내려감) · dy 몸 낮추기 · lean 몸을 앞으로 내밀기(발은 그대로) · sq 눌림 · pos 몸 자리(월드)
       feet{다리번호: (L, 엉덩이) → [x, y]} 발 목표 · feetW 섞는 정도 · pawFront 앞발(아래팔)을 얼굴 앞에(true | 다리번호 배열, pawBeans: false 면 젤리 없이)
       bend{다리번호: [x, y]} 관절이 꺾이는 쪽(월드 방향, bendW 로 섞음. 기본은 발 방향을 따라 돌아가서 거의 필요 없다)
       reach{다리번호: 배율} 다리를 더 뻗게 · 들어 올린 발이 다리 길이보다 멀면 최대 1.5배까지 자동으로 늘지만, 머리를 숙여 오게 하는 편이 자연스럽다(pawToFace)
       head(anc) → 머리 자리 · look 시선 · tt 고개 · ear 귀 · lid 눈꺼풀 · expr 표정
       tail 꼬리 동작(tailBehavior 와 같은 모양). 입은 없다: 감정은 눈(lid·expr)·귀(ear)·꼬리로 */
  const ACTIVITIES = new Map();
  const NEAR_FRONT = 3, FAR_FRONT = 1; // LEG_DEFS 순서: 0 먼 뒷발, 1 먼 앞발, 2 가까운 뒷발, 3 가까운 앞발
  const effects = [];   // 떠오르는 음표·글자·부스러기·반짝이
  const leftovers = []; // 활동이 끝난 뒤 쏙 들어가는 소품, 날아가는 나비 등
  function defineActivity(key, spec) {
    ACTIVITIES.set(key, { roam: false, room: 0, keepOnGrab: false, ...spec, key });
    okCache.clear();
    buildActUI();
  }
  const actOf = (key) => ACTIVITIES.get(key);
  /** 겹치기 선언: spec.mix 가 있으면 그것(없으면 activity-mix.js 의 MIX) */
  const declFor = (key) => (ACTIVITIES.get(key) || {}).mix;
  const okCache = new Map();
  /** 같이 되나(활동 키 둘마다 한 번만 계산) */
  function sideOk(on, side) {
    const k = on + "|" + side;
    let v = okCache.get(k);
    if (v === undefined) okCache.set(k, (v = mixable(on, side, declFor).ok));
    return v;
  }
  /** 주 활동이 없을 때의 기본 상태. 잡힘·점프 같은 잠깐 상태는 서기로 본다 */
  const baseKey = () => { const m = cat.mode; return m === "lie" ? "base:lie" : m === "loaf" ? "base:loaf" : m === "sit" ? "base:sit" : "base:stand"; };
  /** 곁들임이 얹히는 아래쪽: 주 활동, 없으면 기본 상태 */
  const onKey = () => (cat.act ? cat.act.key : baseKey());
  const isRoam = () => !!(cat.act && actOf(cat.act.key).roam);

  // ── 활동 모듈이 같이 쓰는 도구 ──
  const ahead = (d) => cat.x + cat.face * d * S;                          // 고양이 앞쪽 d 만큼
  const gnd = (far) => floorY - PAW.ry * S - (far ? 2.5 * S : 0);        // 발바닥 높이
  const say = () => {}; // 앱: 고양이 주변엔 글자를 띄우지 않는다(탁·꾹·깍깍·골골·톡·!·머쓱 등). 몸짓으로만
  const PROP = 1.3; // 노트북·신문·캔버스 크기 배율(고양이 얼굴에 견줘 보기 좋게)
  const calmTail = (sway = 4, flick = [4, 8, 10, 0.45]) => sitTail({ sway, period: 7, still: 0.35, flick }); // 앉아서 하는 활동의 차분한 꼬리
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function drawStar(x, y, r, col) {
    ctx.fillStyle = col; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, q = i % 2 ? r * 0.38 : r; i ? ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q) : ctx.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    ctx.closePath(); ctx.fill();
  }

  // ── 쫀득하게 '뿅' ──
  // 나올 때: 0 에서 튀어나와 한 번 넘쳤다가 출렁이며 자리 잡는다(가로·세로가 엇갈려 말랑하게). 들어갈 때: 살짝 부풀었다가 쏙
  function popIn(t) {
    if (t <= 0) return [0, 0];
    const k = Math.exp(-7 * t), s = 1 - k * Math.cos(17 * t), q = 0.2 * k * Math.sin(18.5 * t);
    return [Math.max(0, s * (1 + q)), Math.max(0, s * (1 - q))];
  }
  function popOut(t) {
    if (t < 0.09) { const u = Math.sin((t / 0.09) * Math.PI * 0.5); return [1 + 0.16 * u, 1 + 0.06 * u]; }
    const s = 1.12 * (1 - smooth((t - 0.09) / 0.26));
    return [s * 0.9, s * 1.15];
  }
  let popK = 1; // withPop 안에서 그리는 동안의 크기(칸에 맞춰 직접 찍는 것이 쓴다)
  /**
   * 복셀 방(solidProps)이 소품을 모으는 동안: 입체 본이 있는 소품은 그리지 않고 무엇이 어디에 어떤 모습인지만 적는다 — 그림 함수의 첫 줄에서
   * if (solidly({ kind, … })) return. 자리는 무대 px 그대로, k = 나올 때·들어갈 때의 크기. null 이면 적을 것 없이 안 그리기만 한다(다른 겹에서 이미 적었다)
   */
  let solid = null, solids = 0;
  const solidly = (o) => { if (!solid) return false; solids++; if (o) solid.push({ k: popK, ...o }); return true; };
  function withPop(ax, ay, sc, fn) { // (ax, ay) 를 기준으로 sc 만큼 키워서 그린다
    if (sc[0] <= 0.002 || sc[1] <= 0.002) return;
    ctx.save(); ctx.translate(ax, ay); ctx.scale(sc[0], sc[1]); ctx.translate(-ax, -ay); popK = sc[0]; fn(); popK = 1; ctx.restore();
  }
  function burst(x, y, n = 7, col = null) { // 뿅 하고 나올 때 둘레로 퍼지는 반짝이
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.5, sp = rand(60, 120) * S;
      effects.push({ kind: "puff", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30 * S, t: 0, life: 0.45, col: col || theme.accent, r: rand(1.6, 2.8) });
    }
  }

  // ── 시작 · 끝 · 흐름 ──
  function buildActUI() {} // 앱엔 활동 칩이 없다(컨트롤러 act 로 고른다)
  function syncActUI() { emit("activity", cat.act ? cat.act.key : null); }
  const kitFor = (A) => {
    const add = (layer) => (anchor, draw, opt = {}) => A.props.push({ layer, anchor, draw, delay: opt.delay || 0, follow: !!opt.follow, tiny: !!opt.tiny });
    return { back: add("back"), front: add("front"), wear: add("wear") };
  };
  /** 끝난 활동의 소품: 그 자리에서 쏙 들어간다 */
  function retireProps(A) {
    if (A.kept) return; // 남는 눈사람: 선물 창이 같은 자리에 그리고 있다
    for (const p of A.props) {
      const fixed = p.anchor();
      leftovers.push({ kind: "prop", layer: p.layer, anchor: p.follow ? p.anchor : () => fixed, draw: p.draw, tiny: p.tiny, t: 0, life: 0.36 });
    }
  }
  /** 발을 디뎠고, 잡혔다 놓인 뒤의 그루밍까지 끝났나 */
  const settled = () => GROUND.has(cat.mode) && cat.mode !== "shake" && !(cat.mode === "land" && cat.afterGrab);
  function startAct(key) {
    const c = cat;
    const spec = actOf(key);
    // 잡혀 있거나 공중(던져짐·떨어짐·점프·날기)이거나 놓인 뒤 그루밍을 마치기 전이면 돌아다니는 놀이는 아직 안 편다 — 내려앉은 뒤(land·idle) 시작한다.
    // 안 그러면 소품이 바닥에 먼저 나오고, 창 위에 내려앉은 몸이 그 소품으로 순간이동했다(로봇청소기, 사용자 2026-12-22)
    if (spec && spec.roam && !settled() && !(c.side && c.side.key === key)) { if (c.act) endAct(); c.pendingAct = key; return; }
    // 돌아다니는 놀이(공·나비·벽 타기…)는 바닥에서: 먼저 내려온다. 가구 위(소파·캣타워)에선 소품을 펴는 활동도 내려와서 한다
    if (spec && (spec.roam || (c.perch && c.perch.win === "furniture")) && !spec.perchOk && c.perch && !(c.side && c.side.key === key)) {
      if (c.act) endAct();
      c.pendingAct = key; hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); return;
    }
    if (c.act) endAct(false);
    if (!spec) { syncActUI(); return; }
    if (c.side && c.side.key === key) { // 곁들임을 주 활동으로 옮겨 탄다: 소품(헤드폰)이 다시 뜨지 않는다
      c.act = c.side; c.side = null; c.act.x0 = c.x; emit("side", null);
    } else {
      const A = (c.act = { key, t: 0, props: [], x0: c.x, y0: floorY });
      if (spec.room) { const x = c.x + c.face * spec.room * S; if (x < 24 * S || x > W - 24 * S) c.face = -c.face; }
      if (spec.start) spec.start(A, kitFor(A));
    }
    if (!spec.roam) { if (GROUND.has(c.mode) && c.mode !== "crouch") { c.vx = 0; c.speed = 0; setMode("act"); } }
    else if (c.mode === "act" || POSE_MODES.has(c.mode)) setMode("idle");
    else if (c.mode === "idle" || c.mode === "walk") setMode(c.mode); // 상태 글자만 갱신
    syncActUI();
  }
  function endAct(sync = true) {
    const c = cat, A = c.act;
    if (!A) return;
    retireProps(A);
    const spec = actOf(A.key);
    if (spec.end) spec.end(A);
    c.act = null; c.actP = null; c.pounce = null;
    if (c.mode === "act") setMode("idle");
    else if (c.mode === "idle" || c.mode === "walk") setMode(c.mode);
    if (sync) syncActUI();
  }
  function roam() { const A = cat.act, s = actOf(A.key); if (s.wander) s.wander(A); }
  function actStep(dt) {
    const c = cat, A = c.act, s = actOf(A.key);
    if (!s.roam && c.mode !== "act") return; // 잡혀 있는 동안 등은 멈춰 둔다
    A.t += dt;
    if (s.step) s.step(A, dt);
  }
  function actPose() {
    const A = cat.act, s = actOf(A.key);
    return (s.pose && s.pose(A, smooth(A.t / 0.6))) || {};
  }

  /* ----- 곁들임(활동 겹치기, docs/neko-activity-mix.md) -----
     주 활동이 바뀌거나 끝나도, 기본 상태가 바뀌어도(식빵 → 누워 자기) 매 스텝 다시 본다. 안 되면 끝낸다(쏙).
     주 활동이 끝나도 곁들임은 기본 상태 위에 그대로 남는다 — 이어받기는 없다("activity" 는 null). */
  function startSide(key) {
    const c = cat;
    if (c.side && c.side.key === key) return true;
    const spec = actOf(key);
    if (!spec || !sideOk(onKey(), key)) { emit("side", c.side ? c.side.key : null); return false; } // 거절: 하던 곁들임은 그대로
    if (c.side) endSide(false);
    const A = (c.side = { key, t: 0, props: [] });
    if (spec.start) spec.start(A, kitFor(A));
    emit("side", key); refreshLabel();
    return true;
  }
  function endSide(sync = true) {
    const c = cat, A = c.side;
    if (!A) return;
    retireProps(A);
    const spec = actOf(A.key);
    if (spec.end) spec.end(A);
    c.side = null;
    if (sync) { emit("side", null); refreshLabel(); }
  }
  function sideStep(dt) {
    const c = cat, A = c.side;
    if (!sideOk(onKey(), A.key)) { endSide(); return; }
    A.t += dt;
    const s = actOf(A.key);
    if (s.step) s.step(A, dt);
  }
  /** 곁들임을 얹은 자세: 곁들임이 차지한 부위는 그 값, 나머지는 주 활동 값(없으면 엔진 기본값), overlay 는 add 로 */
  function sidePose(mainP) {
    const A = cat.side, s = actOf(A.key), ramp = smooth(A.t / 0.6);
    const sp = (s.pose && s.pose(A, ramp)) || null, ov = (s.overlay && s.overlay(A, ramp)) || null;
    return mergePose(onKey(), A.key, mainP, sp, ov, declFor);
  }
  // 마당 눈사람(사용자 2026-12-17): 호스트가 눈사람 자리(모니터 폭에서, 없으면 null)를 알리면 한가할 때 가끔 눈동자만 그쪽으로 흘끗
  let snowU = null, glanceIn = 30, glanceLeft = 0;
  function setSnowman(u) { snowU = Number.isFinite(u) ? clamp(u, 0, 1) : null; if (snowU == null) glanceLeft = 0; }
  /** 활동이 보는 것(붓 끝·나비…). 없으면 null */
  function actLook() {
    const c = cat, A = c.act;
    if (c.actP && c.actP.look) return c.actP.look;
    if (A) { const s = actOf(A.key); if (s.look) { const p = s.look(A); if (p) return p; } }
    return null;
  }
  /** 눈을 감고 존다(깜빡임은 아니다): 마우스를 안 보고 두리번거리지도 않는다 */
  const dozing = () => expression() === "sleepy";
  function lookTarget() {
    const p = actLook(); if (p) return p;
    if (dozing()) return null;
    if (mouseActive()) return [mouse.x, mouse.y];
    if (glanceLeft > 0 && snowU != null) return [snowU * W, BASE_Y - 45 * S];
    return null;
  }
  /** 소품·효과 시간 흐름(활동과 상관없이 매 스텝) */
  function propsStep(dt) {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      e.t += dt; e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.kind === "crumb") e.vy += 900 * S * dt;
      if (e.kind === "shard") { e.vy += 700 * S * dt; e.vx *= Math.exp(-dt * 2); e.rot += e.vr * dt; } // 터진 풍선 조각
      if (e.kind === "drop") e.vy += 600 * S * dt; // 터진 비눗방울의 물방울
      if (e.kind === "paper" && !e.flat) {
        e.vy += 520 * S * dt; e.vx *= Math.exp(-dt * 1.5); e.rot += e.vr * dt;
        if (e.vy > 0 && e.y > floorY - 3.5 * S) Object.assign(e, { flat: true, y: floorY - 3.5 * S, vx: 0, vy: 0, rot: 0 }); // 바닥에 닿으면 납작하게 누워 옅어진다
      }
      if (e.kind === "note") e.x += Math.sin(e.t * 3 + e.ph) * 12 * S * dt;
      if (e.kind === "puff") { e.vx *= Math.exp(-dt * 6); e.vy *= Math.exp(-dt * 6); }
      if (e.kind === "feather") { // 깃털: 공기에 걸려 천천히 떨어지며 좌우로 살랑, 빙글
        e.vy = lerp(e.vy, 45 * S, 1 - Math.exp(-dt * 2.5)); e.vx = lerp(e.vx, Math.sin(e.t * 4 + e.ph) * 35 * S, 1 - Math.exp(-dt * 3));
        e.rot += e.vr * dt + Math.cos(e.t * 4 + e.ph) * 1.5 * dt;
      }
      if (e.t > e.life || (e.y > floorY && (e.kind === "crumb" || ((e.kind === "drop" || e.kind === "shard") && e.vy > 0)))) effects.splice(i, 1);
    }
    bubbleStep(dt);
    for (let i = leftovers.length - 1; i >= 0; i--) {
      const o = leftovers[i];
      o.t += dt;
      if (o.step) o.step(dt);
      if (o.t > o.life) leftovers.splice(i, 1);
    }
  }

  // ── 그리기: 고양이 뒤(drawActBack) / 얼굴까지 그린 뒤 앞(drawActFront) ──
  function drawProps(layer, visit = (draw) => draw()) {
    const pop = ([x, y], sc, draw) => { if (sc[0] > 0.002) visit(() => withPop(x, y, sc, draw)); };
    for (const o of leftovers) if (o.kind === "prop" && o.layer === layer) pop(o.anchor(), popOut(o.t), o.draw);
    for (const A of [cat.act, cat.side]) if (A) for (const p of A.props) if (p.layer === layer) pop(p.anchor(), popIn(A.t - p.delay), p.draw);
  }
  function drawActBack() {
    hpDraw("far"); // 헤드폰 먼 쪽 띠 반쪽·컵: 고양이 뒤
    drawProps("back");
    for (const A of [cat.act, cat.side]) if (A) { const s = actOf(A.key); if (s.drawBack) s.drawBack(A); }
    drawOrbit(false); // 별빛 궤도의 뒤 반쪽(마법)
  }
  function drawActFront(skipFx = false) {
    const c = cat;
    hpDraw("cup");     // 헤드폰 가까운 쪽 컵: 얼굴 앞. 내민 앞발·앞 소품(상자 앞벽·그릇)에 가려진다
    drawProps("wear"); // 몸에 쓰는 것: 내민 앞발·앞 소품(상자 앞벽·그릇)에 가려진다
    drawMagicWear();   // 고깔모자·별 지팡이(마법을 쓰는 동안만)
    const pf = c.actP && c.actP.pawFront; // true 면 가까운 앞발, 배열이면 그 다리들
    if (pf) {
      const ids = Array.isArray(pf) ? pf : [NEAR_FRONT], beans = c.actP.pawBeans !== false, paint = () => { for (const i of ids) drawLegOnTop(i, beans); };
      // 픽셀 모드: 내민 발도 도트로(고양이와 같은 격자). 따로 찍으니 발 둘레에 윤곽선이 생겨 얼굴 앞에 있는 게 보인다
      const points = (add) => { for (const i of ids) { const L = c.legs[i]; add(L.knee[0], L.knee[1], 14 * S); add(L.footW[0], L.footW[1], 14 * S); } };
      // 앞 소품 겹(front)을 그리는 중이면(PIXDRAW) 그 겹에 같이 그린다
      if (PIXDRAW || !pixNow || !pixelLayer(pixLayers.paw, pixNow, points, paint, false)) paint();
    }
    else if (flying() && RIDE_SPECS[c.fly.key].pawFront) drawLegOnTop(NEAR_FRONT, false); // 마법 부유: 지팡이를 쥔 앞발
    drawProps("front");
    drawOrbit(true);
    drawFurnitureFront(); // 상자·캣휠의 앞 겹: 들어간 고양이를 가린다
    for (const o of leftovers) if (o.drawFront) o.drawFront(o.t / o.life);
    for (const A of [c.act, c.side]) if (A) { const s = actOf(A.key); if (s.drawFront) s.drawFront(A); }
    if (!skipFx) drawEffects2();
    if (!bubblesApart) for (const b of bubbles) drawBubble(b); // 비눗방울: 맨 앞에 떠다닌다(픽셀 모드에선 따로 찍는다 — draw 의 bubbles 겹)
  }
  /**
   * 활동 소품만 다른 캔버스에 그린다(복셀 방 — room/VoxelRoom 이 읽어 블록으로 부풀린다). 고양이·선물·가구·머리에 쓴 것·내민 발·탈것(stage.cat.fly)은 뺀다: 복셀에 제 몸이 있다.
   * layer = 고양이의 뒤("back")·앞("front"). 낚싯대와 바구니는 뺀다 — wandLine·basket 자리에 입체로 세운다(voxel-toys). k = 무대 1px 이 그림판의 몇 px, ox = 그림판 왼쪽 끝의 무대 x. 그릴 게 없으면 false(그림판은 그대로)
   */
  function paintProps(g, layer, k, ox = 0) {
    if (!hasPropLayer(layer)) return false;
    const main = ctx; ctx = g; solid = [];
    try {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, g.canvas.width, g.canvas.height); ctx.setTransform(k, 0, 0, k, -ox * k, 0);
      tourProps(layer); ctx.restore();
    } finally { ctx = main; solid = null; }
    return true;
  }
  const mine = (o) => !o.ride; // 탈것이 뿌린 것은 뺀다(rideFx)
  const hasPropLayer = (layer) => (layer === "back" ? hasActBack() : !!(carrying.length || bubbles.length || effects.some(mine) || leftovers.some(mine) || cat.act || cat.side || (dreamC && dreamV > 0.01)));
  /** 그 겹의 소품을 차례로 그린다. visit = 하나를 그리는 함수를 받아 부른다 */
  function tourProps(layer, visit = (draw) => draw()) {
    const acts = [cat.act, cat.side].filter(Boolean);
    drawProps(layer, visit);
    if (layer === "back") { for (const A of acts) { const s = actOf(A.key); if (s.drawBack) visit(() => s.drawBack(A)); } return; }
    if (carrying.length) visit(drawCarry);
    for (const o of leftovers) if (o.drawFront && mine(o)) visit(() => o.drawFront(o.t / o.life));
    for (const A of acts) { const s = actOf(A.key); if (s.drawFront) visit(() => s.drawFront(A)); }
    for (const e of effects) if (mine(e)) visit(() => drawEffect(e));
    for (const b of bubbles) visit(() => drawBubble(b));
    if (dreamC && dreamV > 0.01) visit(() => DR.drawDream(ctx, cat.head.x, cat.head.y, S, { face: cat.face, k: dreamV, t: reduced.matches ? 0 : time, dark: themeDark, W, H, content: dreamC }));
  }
  /** 복셀 방이 매 프레임 읽는 소품: items = 입체로 세울 것들(무대 px), flat = 입체 본이 없어 아직 그림으로 부풀려야 하는 겹(paintProps) */
  const blind = document.createElement("canvas").getContext("2d"); // 적지 않고 그려 버리는 것을 받아 버리는 한 칸짜리 판
  function solidProps() {
    const items = [], flat = { back: false, front: false }, main = ctx; ctx = blind; solid = items;
    try {
      for (const layer of ["back", "front"]) if (hasPropLayer(layer)) tourProps(layer, (draw) => { const n = solids; draw(); if (solids === n) flat[layer] = true; });
    } finally { ctx = main; solid = null; }
    return { items, flat };
  }
  /** 떠오르는 효과(음표·하트·부스러기·반짝이). 픽셀 모드에선 앞 소품 겹과 따로 그린다(draw 의 fx 겹) */
  function drawEffects2() { for (const e of effects) drawEffect(e); }
  /* ---------- 입에 물기 ----------
     아무 물건이나 문다(선물 모양·파일 아이콘). 문 상태는 앱 세션 동안만이고 저장은 호스트 몫이다.
     자리는 매 프레임 머리의 입 기준점에서 구하므로 무대 크기·자리(사이드바·아래 띠·화면 띠)와 무관하다.
     여럿이면 최대 3장을 부채처럼 겹친다 — 숫자 없이 하나인지 여럿인지만 보인다. 설계: docs/neko-gifts.md §6 */
  const LIFT_T = 0.38; // 크리스마스 꾸밈을 놓기 전 고개를 드는 시간(예비 동작)
  const carryBottom = (py, h) => Math.min(py + h * 0.85, floorY); // 문 물건의 밑: 입 높이 + 키 0.85 — 바닥보다 키가 크면 바닥 위에 세운 채(바닥 밑으로 안 파고든다)
  const MOUTH = [FO + 9, 23];   // 머리 로컬: 턱 앞
  const CARRY_SIZE = 28;        // 문 물건 한 변(S 단위) — 알아보게, 머리(폭 74)보다는 한참 작게
  const MOUTH_ACTS = new Set(["snack", "meal", "hungry", "groom", "bubbles"]); // 입을 쓰는 활동: 그동안은 앞 바닥에 내려 둔다
  const carrying = [];
  const carrySway = new Spring(0);
  let carryBox = null;          // 마지막으로 그린 묶음의 사각형(무대 px)
  const imgSize = (im) => { const w = im && (im.naturalWidth || im.width), h = im && (im.naturalHeight || im.height); return w > 0 && h > 0 ? [w, h] : null; };
  function carryItem(it) {
    if (!it || it.id == null) return null;
    if (it.kind === "image") return it.image ? { id: String(it.id), kind: "image", image: it.image } : null;
    // float: 물지 않고 별 지팡이로 띄워 데려간다(마법 — floatStep·drawFloat)
    return { id: String(it.id), kind: "shape", shape: validateShape(it.shape), k: sizeK(it.size), ...(it.float ? { float: true } : {}) };
  }
  /** 한 장의 그릴 크기(px): [폭, 높이, 그리기(x, 바닥)] */
  function carryDims(it) {
    const box = CARRY_SIZE * S;
    if (it.kind === "image") {
      const sz = imgSize(it.image); if (!sz) return null;
      const k = box / Math.max(sz[0], sz[1]), w = sz[0] * k, h = sz[1] * k;
      return [w, h, (x, b) => ctx.drawImage(it.image, x - w / 2, b - h, w, h)];
    }
    const bd = shapeBounds(it.shape), u = (box * (it.k || 1)) / Math.max(bd.w, bd.h);
    return [bd.w * u, bd.h * u, (x, b) => drawShape(ctx, it.shape, x - ((bd.x0 + bd.x1) / 2) * u, b, u, edgeBlur(ctx, Math.max(bd.w, bd.h) * u), motionOf(it.id))];
  }
  /** 바닥에 내려 두는가(누워 잠·입 쓰는 활동) */
  const carryOnFloor = () => cat.lie.x > 0.5 || (cat.act && MOUTH_ACTS.has(cat.act.key));
  function carryStep(dt) {
    if (!carrying.length) return;
    for (const it of carrying) if (it.float) floatStep(it, dt);
    const c = cat, want = clamp(-c.vx / (700 * S), -0.35, 0.35) + c.headRot * 0.5;
    carrySway.step(carryOnFloor() ? 0 : want, 70, 7, dt); // 고개·걸음을 살짝 늦게 따라 흔들린다
  }
  function drawCarry() {
    carryBox = null;
    if (!carrying.length) return;
    for (const it of carrying) if (it.float) drawFloat(it);
    const c = cat, items = carrying.filter((it) => !it.float).slice(-3).map((it) => [it, carryDims(it)]).filter(([, d]) => d), n = items.length;
    if (!n) return;
    const floor = carryOnFloor(), m = H2W(MOUTH[0], MOUTH[1]);
    // 누워 자면 머리 앞, 입을 쓰는 활동이면 배 밑(앞엔 그릇이 놓인다)
    const px = !floor ? m[0] : cat.lie.x > 0.5 ? c.head.x + c.face * 26 * S : c.x - c.face * 6 * S, py = floor ? floorY : m[1];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    items.forEach(([, d], i) => {
      const off = (i - (n - 1) / 2) * 5 * S * c.face, w = d[0], h = d[1];
      const bottom = floor ? py : carryBottom(py, h); // 물 땐 윗부분을 이로 문다
      x0 = Math.min(x0, px + off - w / 2); x1 = Math.max(x1, px + off + w / 2); y0 = Math.min(y0, bottom - h); y1 = Math.max(y1, bottom);
    });
    items.forEach(([, d], i) => {
      const off = (i - (n - 1) / 2) * 5 * S * c.face, rot = (i - (n - 1) / 2) * 0.22 * c.face + carrySway.x, h = d[1];
      ctx.save();
      ctx.translate(px, py); ctx.rotate(floor ? (i - (n - 1) / 2) * 0.12 : rot); ctx.translate(-px, -py);
      d[2](px + off, floor ? py : carryBottom(py, h));
      ctx.restore();
    });
    const pad = 3 * S;
    carryBox = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  /* ---------- 놓아 둔 물건(선물) ----------
     자리는 면 + 비율로만 받는다. 바닥: u = 양끝 여백을 뺀 무대 폭 비율. 벽: u 와 v = 바닥 위 쓸 수 있는 높이 비율.
     px 로 굳히지 않으니 자리를 옮기거나 높이를 끌어도 같은 자리·같은 배율에 있다(소품 배율 버그와 같은 문제가 안 생긴다).
     잡고 끌면 옮기고(decorMove), 우클릭하면 그 옆에 '정리' 버튼을 띄울 자리를 알린다(decorMenu) — 저장·버튼은 호스트 몫.
     설계: docs/neko-gifts.md §4 */
  // 크기·자리 계산과 그리기는 decor-draw.js(화면 모드의 선물 창과 같이 쓴다 — 엔진이 잡았다 놓을 때 안 튀게)
  // 노는 방식(§5). 모델이 고르고, 없으면 모양으로 짐작한다: 납작하면 위에 앉기, 동글면 굴리기, 그 밖엔 앞발로 톡
  const PLAYS = new Set(["roll", "bat", "sniff", "sit_on", "carry", "scratch", "lean", "hide"]);
  // 큰 물건 놀이: 큰 걸 물고 옮기거나 굴리는 건 어색해서 이걸로 바꾼다. 작거나 중간 크기는 이걸 못 한다(냄새만)
  const LARGE_PLAYS = ["scratch", "lean", "hide"];
  function defaultPlay(shape) {
    const b = shapeBounds(shape);
    return b.h < b.w * 0.5 ? "sit_on" : Math.abs(b.w - b.h) < b.w * 0.2 ? "roll" : "bat";
  }
  let decor = [];          // { id, surface, u, v, shape, t0, box }
  /* ----- 입은 것(옷·소품, docs/neko-wear-look.md): 자리(wear-frame.js WEAR_SLOTS)마다 하나 ----- */
  const worn = {};         // 자리 → 검사 거친 도형
  const wornCut = {};      // 옷 자리(윗옷·아랫옷) → 옷 본(wear-cut.js)
  /**
   * 입은 것을 통째로 바꾼다: { 자리: 도형 | { shape, cut } | null }. 없는 자리·null 은 벗은 것이다. 도형은 선물과 같은 꼴(gift-shape)이고
   * 여기서 다시 검사한다 — 쓸 만한 도형이 없으면 그 자리는 안 입은 것으로 친다(기본 조약돌을 입히지 않는다).
   * 옷 자리(윗옷·아랫옷)는 본(cut)을 같이 받는다: 없거나 모르는 본이면 그 자리의 기본 본(윗옷 자리 = 윗옷, 아랫옷 자리 = 바지).
   * 전신 옷·치마 달린 옷은 윗옷 자리 하나로 온다(아랫도리까지 본이 덮는다). 옛 키 body 는 윗옷 자리의 전신 옷으로 받는다
   */
  function setWear(w) {
    const own = (k) => (w && Object.hasOwn(w, k) ? w[k] : null);
    const oldHat = hatFx && worn.head ? wornTex.head : null, first = !wearSeen; // 쓰고 있던 모자(벗으면 쏙 들어간다) · 켜고 처음 맞추는 것(이미 쓴 채다)
    wearSeen = true;
    let newHatFx = false;
    for (const slot of WEAR_SLOTS) {
      let raw = own(slot), cut;
      if (slot === "top" && !raw && own("body")) { raw = own("body"); cut = "full"; }
      if (raw && typeof raw === "object" && raw.shape && !Array.isArray(raw.parts)) { cut = cut || raw.cut; if (slot === "head") newHatFx = !!raw.fx; raw = raw.shape; }
      const shape = raw ? validateShape(raw) : null;
      if (shape && shape !== DEFAULT_SHAPE) { worn[slot] = shape; if (GARMENT_SLOTS.includes(slot)) wornCut[slot] = cutOf(cut, slot); }
      else { delete worn[slot]; delete wornCut[slot]; }
    }
    newHatFx = newHatFx && !!worn.head;
    // 모자(fx): 새로 쓰면 위에서 툭 얹히고, 벗으면 쏙. 켜고 처음 맞출 땐 이미 쓴 채다 — 연출 없이
    if (newHatFx && !hatFx && !first && !reduced.matches) { hatAt = time; hatLanded = false; }
    if (!newHatFx && oldHat && !first && !reduced.matches) hatFall(oldHat, headMatrix().slice());
    hatFx = newHatFx;
    wornStale = true;
    kick();
  }
  /* ----- 모자 연출(사용자 지시 2026-12-17): 새로 쓰면 머리 위에서 툭 떨어져 얹히고(고양이도 움찔) 방울이 달랑, 걸음 따라 모자가 살짝 달랑이고,
     벗으면 쏙 작아져 사라진다. 모자는 한 장으로 구워 둔 그림이라 머리 맞춤 변환에 그 몫만 더한다. 움직임 줄이기면 없다 ----- */
  let hatFx = false, hatAt = -1e9, hatLanded = true, wearSeen = false;
  const hatSw = { x: 0, v: 0 };
  const HAT_FALL = 0.32;
  function hatStep(dt) {
    if (!hatFx) return;
    const c = cat, target = reduced.matches ? 0 : clamp(-c.vx / (S * 700), -0.32, 0.32) + c.headTilt.x * 0.4; // 걸을 때 반대쪽으로 달랑
    hatSw.v += (90 * (target - hatSw.x) - 9 * hatSw.v) * dt; hatSw.x += hatSw.v * dt;
    if (!hatLanded && time - hatAt >= HAT_FALL) { // 얹혔다
      hatLanded = true; c.squash.v -= 1.8; c.ears.forEach((e) => (e.v -= 3)); hatSw.v += 2.2 * c.face;
    }
  }
  /** 변환 P 를 머리 맞춤 변환 m 에 이어 건 변환(둘 다 [a, b, c, d, e, f] — drawTex 가 이 값으로 transform 을 통째로 정한다) */
  const afterM = (P, m) => [P[0] * m[0] + P[2] * m[1], P[1] * m[0] + P[3] * m[1], P[0] * m[2] + P[2] * m[3], P[1] * m[2] + P[3] * m[3], P[0] * m[4] + P[2] * m[5] + P[4], P[1] * m[4] + P[3] * m[5] + P[5]];
  /** 머리 맞춤 변환으로 모자를 찍는다(연출 몫: 떨어지는 높이·달랑 각 — 모자 밑 가운데를 축으로) */
  function drawHat(tex, hm) {
    const k = (time - hatAt) / HAT_FALL, [bx, by] = H2W(0, -21);
    let dy = 0;
    if (k < 1) dy = -(1 - k * k) * 42 * S; // 위에서 떨어진다
    else if (k < 1.6) dy = -Math.abs(Math.sin((k - 1) * TAU * 1.6)) * 5 * S * (1 - (k - 1) / 0.6); // 튕겨 앉는다
    const co = Math.cos(hatSw.x), si = Math.sin(hatSw.x);
    drawTex(ctx, tex, afterM([co, si, -si, co, bx - co * bx + si * by, by + dy - si * bx - co * by], hm));
  }
  /**
   * 모자를 벗는다(사용자 지시 2026-12-17: 제자리에서 작아져 사라지지 않게 — 예비 → 본 → 여운): 머리 위에서 뒤로 살짝 젖혀 들썩(예비 0.22초) → 벗겨져 포물선으로
   * 날아올라 → 중력으로 바닥에 떨어져 통통 튀고(반발 0.38 — 구르던 각이 눕는 각으로 잦아든다) → 눕는다 → 한참 뒤 천천히 옅어진다(여운). 머리를 떠난 뒤엔
   * 벗을 때의 머리 변환을 그대로 쓴다(머리는 움직여도 모자는 안 따라간다)
   */
  function hatFall(tex, hm) {
    const [bx, by] = H2W(0, -21), dir = -cat.face || 1, h = { x: bx, y: by, vx: 0, vy: 0, a: 0, w: 0, went: false, lie: false, n: 0 };
    leftovers.push({ kind: "hat", t: 0, life: 4.4, fade: 1,
      step(dt) {
        if (!h.went) { // 예비: 모자가 뒤로 젖혀지며 살짝 들린다
          const u = smooth(this.t / 0.22);
          h.a = -dir * 0.4 * u; h.y = by - 5 * S * u;
          if (this.t >= 0.22) { h.went = true; h.vx = dir * 95 * S; h.vy = -330 * S; h.w = dir * 6.5; cat.ears.forEach((e) => (e.v += 3.5)); cat.squash.v -= 1.2; }
        } else if (!h.lie) { // 본: 포물선 → 바닥에서 통통
          h.vy += 2000 * S * dt; h.x += h.vx * dt; h.y += h.vy * dt; h.a += h.w * dt;
          if (h.n > 0) h.a = lerp(h.a, dir * 1.5, 1 - Math.exp(-dt * 9)); // 튕긴 뒤엔 누운 각으로
          const floor = floorY - 5 * S;
          if (h.y > floor) {
            h.y = floor;
            if (Math.abs(h.vy) > 110 * S) { h.vy *= -0.38; h.vx *= 0.55; h.w *= 0.4; h.n++; } else { h.lie = true; h.vx = h.vy = h.w = 0; this.lieAt = this.t; }
          }
        } else this.fade = 1 - smooth((this.t - this.lieAt - 1.6) / 0.9); // 여운: 누운 채 한참 있다 옅어진다
        if (this.fade <= 0) this.t = Math.max(this.t, this.life);
      },
      box() { return [h.x - 40 * S, h.y - 42 * S, h.x + 40 * S, h.y + 30 * S]; },
      alpha() { return this.fade; },
      drawFront() {
        const co = Math.cos(h.a), si = Math.sin(h.a);
        ctx.save(); ctx.globalAlpha *= this.fade;
        drawTex(ctx, tex, afterM([co, si, -si, co, h.x - co * bx + si * by, h.y - si * bx - co * by], hm));
        ctx.restore();
      } });
  }
  /* 입은 것은 자리마다 한 장씩 미리 그려 둔다(그 부위 로컬 좌표의 그림 — 털 무늬 coatTex 와 같은 꼴). 매 프레임에는 그 그림을
     부위의 변환 그대로 옮겨 찍기만 한다(drawImage 한 번씩) — 도형을 다시 그리지 않고 흐림(shadowBlur)도 다시 계산하지 않는다.
     입은 것·크기(S)·화면 배율(DPR)이 바뀌거나 iOS 가 그림을 버렸을 때만 다시 만든다. 움직임(mv)이 든 도형은 멈춘 모습으로 */
  const wornTex = {};      // 자리 → { canvas, x0, y0, w, h }(로컬 상자). 옷 자리는 over(몸 밖 자락)·legs·covers 도
  let wornStale = false, wornS = 0, wornD = 0, wornFurLen = "", wornAccent = "", wornPix = false; // wornAccent: 포인트 색을 쓴 입은 것(크리스마스 모자)은 색이 바뀌면 다시 굽는다
  let wornFur = null;      // 몸통 외곽 점마다: 옷이 덮어 털 다발을 숨기나(옷을 안 입었으면 null)
  let wornLegs = null;     // 다리마다: 소매·바짓가랑이 { reach, col, cuff } 또는 null(옷을 안 입었으면 null)
  /** 소품(머리·목·꼬리)의 몸 쪽 그늘: 몸에 닿는 쪽을 살짝 어둡게 해 붙어 보이게(사용자 결정 2026-12-11 — 부드러운 음영 덧입히기) */
  function shadeProp(g, slot, b) {
    const ink = (a) => `rgba(58, 44, 52, ${a})`;
    let gr;
    if (slot === "head") { gr = g.createLinearGradient(0, b.y0 + b.h, 0, b.y0 + b.h - 14); gr.addColorStop(0, ink(0.24)); gr.addColorStop(1, ink(0)); }       // 머리에 닿는 아래쪽
    else if (slot === "neck") { gr = g.createLinearGradient(0, b.y0 + b.h * 0.3, 0, b.y0 + b.h * 0.75); gr.addColorStop(0, ink(0.26)); gr.addColorStop(1, ink(0)); } // 턱 밑(칸을 따라 — 털 길이로 칸이 커진다)
    else { gr = g.createLinearGradient(-9, 0, 9, 0); gr.addColorStop(0, ink(0.16)); gr.addColorStop(0.5, ink(0)); gr.addColorStop(1, ink(0.16)); }      // 꼬리를 감싼 양옆
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = gr; g.fillRect(b.x0, b.y0, b.w, b.h);
    g.globalCompositeOperation = "source-over";
  }
  /**
   * 목 것을 목둘레를 따라 둥글게 휜다(사용자 2026-12-11: 목줄·스카프는 턱에 매달린 것이 아니라 목을 감은 것처럼 — 애초에 둥글게,
   * 호에 맞게 그린다). 곧게 그린 그림(src, 칸 상자 fb)의 세로줄마다 호만큼 위로 올려 옮긴다(wear-frame neckLift): 칸 가운데는
   * 제자리, 양옆으로 갈수록 말려 올라가 끝은 머리 밑에 가려진다. 가로 폭과 세로 방향은 그대로라 가운데에 달린 것은 거의 안 변하고
   * 늘어진 것은 곧게 늘어진다. 구울 때 한 번(세로줄마다 drawImage) — 매 프레임 비용은 없다
   */
  function bendNeck(src, fb, b, f, R, out) {
    const og = out.getContext("2d");
    if (!og) return;
    const top = (fb.y0 - b.y0) * R; // 안 올린 줄이 놓이는 높이
    for (let px = 0; px < src.width; px++) {
      const gx = (fb.x0 + (px + 0.5) / R - f.ox) / f.u;
      og.drawImage(src, px, 0, 1, src.height, px, top - neckLift(gx) * f.u * R, 1, src.height);
    }
  }
  function buildWear() {
    wornStale = false; wornS = S; wornD = DPR; wornFurLen = cat.fur; wornAccent = theme.accent; wornPix = appearance.pixel === true; setShapeAccent(theme.accent);
    const R = clamp(S * DPR * 1.2, 1, 4); // 로컬 1 = 화면 S·DPR px(체형으로 조금 더 커진다)
    const canvasOf = (w, h) => { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; return cv; };
    for (const slot of WEAR_SLOTS) {
      const shape = worn[slot];
      delete wornTex[slot];
      if (!shape) continue;
      if (GARMENT_SLOTS.includes(slot)) { // 옷: 본대로 구운 두 장(몸 위·몸 밖 자락)
        const G = composeGarment(shape, wornCut[slot], R, canvasOf, wornPix);
        if (G) wornTex[slot] = { canvas: G.on, ...G.box, over: G.over && { canvas: G.over, ...G.box }, legs: G.legs, covers: G.covers };
        continue;
      }
      // fb: 도형 칸의 상자, b: 구워 둘 그림의 상자(목은 호로 휘어 칸보다 위로 길다)
      const f = wearFrame(slot, cat.fur), fb = wearBox(slot, cat.fur), b = wearTexBox(slot, cat.fur);
      const flat = canvasOf(Math.ceil(fb.w * R), Math.ceil(fb.h * R)), fg = flat.getContext("2d");
      if (!fg) continue;
      fg.setTransform(R, 0, 0, R, -fb.x0 * R, -fb.y0 * R);
      const bd = shapeBounds(shape);
      drawShape(fg, shape, f.ox, f.oy, f.u, edgeBlur(fg, Math.max(bd.w, bd.h) * f.u));
      let cv = flat;
      if (slot === "neck") { cv = canvasOf(Math.ceil(b.w * R), Math.ceil(b.h * R)); bendNeck(flat, fb, b, f, R, cv); }
      const g = cv.getContext("2d");
      g.setTransform(R, 0, 0, R, -b.x0 * R, -b.y0 * R);
      shadeProp(g, slot, b);
      wornTex[slot] = { canvas: cv, x0: b.x0, y0: b.y0, w: b.w, h: b.h };
    }
    // 옷이 덮는 곳: 외곽 점(조금 안쪽)마다 털 다발을 숨길지, 다리마다 소매·바짓가랑이(윗옷 것이 먼저)
    const clothes = GARMENT_SLOTS.map((s) => wornTex[s]).filter(Boolean);
    wornFur = clothes.length ? BODY_PTS.map(([x, y]) => clothes.some((t) => t.covers(x + (2 - x) * 0.08, y * 0.92))) : null;
    wornLegs = clothes.length ? LEG_DEFS.map((_, i) => { for (const t of clothes) if (t.legs[i]) return t.legs[i]; return null; }) : null;
  }
  /** 이번 프레임에 쓸 입은 것 그림들(바뀐 것이 있으면 다시 만든다). 아무것도 안 입었으면 null — 그릴 일이 하나도 없다 */
  function wearTex() {
    if (wornStale || wornS !== S || wornD !== DPR || wornFurLen !== cat.fur || wornAccent !== theme.accent || wornPix !== (appearance.pixel === true)) buildWear(); // 목 칸은 털 길이를 따른다(wear-frame)
    for (const slot of WEAR_SLOTS) if (wornTex[slot]) return wornTex;
    return null;
  }
  /**
   * 꼬리에 단 것의 변환: 꼬리 길(ts — 뿌리→끝, 고른 간격) 위 WEAR_TAIL_AT 자리가 원점, 칸의 위(-y)가 꼬리 끝 쪽.
   * 바라보는 쪽에 따라 좌우를 뒤집어 한쪽으로 치우친 모양도 같이 뒤집힌다
   */
  function tailWearMatrix(ts) {
    const n = ts.length, i = clamp(Math.round((n - 1) * WEAR_TAIL_AT), 1, n - 2), p = ts[i], a = ts[i - 1], b = ts[i + 1];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1, ux = tx / l, uy = ty / l; // 끝 쪽 단위 벡터 = 로컬 -y
    const fx = cat.face < 0 ? -1 : 1;
    return [-uy * S * fx, ux * S * fx, -ux * S, -uy * S, p[0], p[1]];
  }
  let decorDrag = null;    // { id, pointerId, dx, dy, x, bottom, sx, sy, started?, hang?, hold? } 끄는 중(무대 px). hold = 터치 꾹 누르기 재는 중, started = 누른 자리(sx·sy)에서 HOLD_SLOP 넘게 움직였다(끌기 시작), hang = 걸기 링(DD.hangStep)
  let thrownId = null;     // 마지막으로 던진 물건(쫓아가기 chase 가 쫓는다)
  /** 새로 나온 물건이 놓일 자리 위(물건 높이의 절반)에서 위로 튀어 올랐다 떨어진다(상자에서 선물이 폴짝) */
  function hopFrom(d, shape, u) {
    const g = geomNow(), dm = DD.decorDims(shape, DD.decorK(shape, d.size, d.scale, d.at, g).k, S), x = DD.decorAt({ surface: "floor", u: clamp(u, 0, 1) }, dm.h, g, dm.w)[0];
    return { x, bottom: BASE_Y - dm.h * 0.5, vx: (Math.random() < 0.5 ? -1 : 1) * 55 * S, vy: -400 * S };
  }
  function setDecor(items) {
    // 갖고 노는 중인 물건(굴러가는 자리·입에 문 상태)은 다시 넣어도 이어 간다
    const prev = new Map(decor.map((d) => [d.id, d]));
    decor = (items || []).filter((d) => d && d.id != null && Number.isFinite(d.u)).map((d) => {
      const o = prev.get(String(d.id)), shape = validateShape(d.shape);
      const surface = d.surface === "wall" ? "wall" : d.surface === "furniture" && d.fid != null ? "furniture" : "floor";
      const u = clamp(d.u, 0, 1), v = clamp(Number.isFinite(d.v) ? d.v : 0.5, 0, 1);
      const fid = surface === "furniture" ? String(d.fid) : null, fi = Number.isInteger(d.i) ? d.i : 0, fu = clamp(Number.isFinite(d.fu) ? d.fu : 0.5, 0, 1);
      // 호스트가 자리를 바꿨다(굴러가는 중에 사용자가 선물 창에서 끌어 놓음 등): 사용자 자리가 이긴다 — 굴러가던 자리를 버린다
      const keep = o && o.surface === surface && o.u === u && (surface === "floor" || (surface === "wall" ? o.v === v : o.fid === fid && o.fi === fi && o.fu === fu));
      // 가구 윗면 위에 있다가 바닥으로 내려왔는데 그 면이 없어졌다(탁자를 치움 — 호스트가 바닥으로 적는다): 그 자리에서 떨어진다
      const off = o && o.surface === "furniture" && surface === "floor" && o.box && !o.fall && !HOLD_TOPS.some((t) => t.fid === o.fid && t.i === o.fi);
      const fall = keep && o.fall ? o.fall : off ? { x: o.box.x + o.box.w / 2, bottom: o.box.y + o.box.h, vx: 0, vy: 0 } : !o && d.hop && surface === "floor" ? hopFrom(d, shape, u) : null; // hop: 새로 나온 물건(상자에서 나온 선물)은 위로 튀어 올랐다 떨어진다
      // 각도: 움직이는 중(굴러감·떨어짐·미끄러짐·끄는 중)이면 이어 가고, 아니면 저장된 각도(placed.rot — 다른 기기에서 굴린 것도). 벽은 똑바로
      const live = (keep && (o.px || o.fall || o.slide)) || off || (o && decorDrag && decorDrag.id === o.id);
      return {
        id: String(d.id), surface, u, v, fid, fi, fu, z: Number.isFinite(d.z) ? clamp(d.z, 0, 1) : null, // z: 앞뒤 자리(복셀 방만 쓴다. 0 뒤 ~ 1 앞, 없으면 기본 자리)
        shape, play: PLAYS.has(d.play) ? d.play : defaultPlay(shape), size: d.size, scale: d.scale, at: d.at, k: 1, frame: !!d.frame,
        fall, // 떨어지는 중(액자 아닌 걸 벽 쪽에 놓음·탁자를 치움)이면 이어서
        drop: !!(o && o.drop && fall), land: o ? o.land : null, amp: o ? o.amp : 0, // 입에서 놓여 떨어지는 중인가(크리스마스) · 마지막으로 닿은 때와 센 정도(눌림)
        bringing: !!d.bring,
        pending: !!d.bring && (!o || o.pending || !o.bringing), // bring: 아직 안 놓였다 — 네코가 물고 들어와 내려놓을 때까지 안 보인다(aim bring)
        run: !!(keep && o.run), ran: o ? o.ran : -Infinity, // 혼자 달리는 물건: 달리는 중인가·마지막으로 달린 때
        // 새로 놓인 것만 '뿅'. 화면 모드는 안 한다 — 선물 창이 멈춘 그림으로 그린다(모니터를 건너가도 다 뿅 하지 않게)
        t0: o ? o.t0 : WORLD ? -1e9 : time, box: null, showTo: o ? o.showTo : 0,
        px: keep ? o.px : off || (!o && fall) ? [fall.x, fall.bottom] : null, vx: keep ? o.vx : 0, slide: keep ? o.slide : null, rot: live ? o.rot : surface === "wall" ? 0 : DD.normRot(d.rot), wob: o ? o.wob : new Spring(0), hidden: d.bring ? (!o || !o.bringing || o.pending ? true : o.hidden) : o ? (o.bringing ? carrying.some((q) => q.id === "decor:" + o.id) : o.hidden) : false, front: o ? o.front : false, // bring: 놓일 때까지 숨겨 둔다(물고 오는 중에 목록을 다시 받아도 그대로) — 안 놓인 채 그냥 보이게 바뀌면(bring 가 빠지면) 보인다
        // 마지막으로 놀아 준 때(호스트가 decorPlayed 를 저장해 돌려준다). 없으면 한 번도 안 논 것
        lastPlayed: Number.isFinite(d.lastPlayed) ? d.lastPlayed : o ? o.lastPlayed : null,
      };
    });
    refreshDecorK();
    // 빠진 물건을 입에 물고 있었으면 입에서도 뺀다(다른 모니터로 건너가며 목록이 바뀜 등)
    for (let i = carrying.length - 1; i >= 0; i--) {
      const cid = String(carrying[i].id);
      if (cid.startsWith("decor:") && !decor.some((d) => "decor:" + d.id === cid)) carrying.splice(i, 1);
    }
  }
  const sizeK = DD.sizeK;
  // 마당 선물은 화면 바닥 기준(창 윗변에 올라앉아도). tops = 물건을 얹는 가구 윗면(탁자, layoutFurniture 가 만든다)
  const geomNow = () => ({ W, floorY: BASE_Y, S, tops: HOLD_TOPS });
  /** 그릴 배율 = 크기 × 사용자 배율, 그 자리 상한까지(무대 크기에 달려 크기가 바뀌면 다시 잰다) */
  function refreshDecorK() { const g = geomNow(); for (const d of decor) d.k = DD.decorK(d.shape, d.size, d.scale, d.at, g).k; }
  const decorDims = (shape, k = 1) => DD.decorDims(shape, k, S);
  const decorM = () => DD.decorM(S);
  const wallSpan = (h) => DD.wallSpan(h, geomNow());
  /** 자리(면·비율) → 그릴 자리(가운데 x, 바닥 y) */
  const decorAt = (d, h) => DD.decorAt(d.surface === "furniture" ? { ...d, i: d.fi } : d, h, geomNow(), decorDims(d.shape, d.k).w); // 벽에 건 것은 날씨 창문을 피한다
  /** 무대의 한 점(물건 가운데 x, 바닥 y) → 자리(면·비율). 바닥 가까이면 바닥, 높이 띄우면 벽 */
  const spotOf = (x, bottom, h) => DD.spotOf(x, bottom, h, geomNow());
  /** 물건 하나를 그릴 자리·크기(무대 px). 끄는 중이면 손을 따라, 놀다 옮겨졌으면 그 자리 */
  function decorLayout(d) {
    const { bd, u, w, h } = decorDims(d.shape, d.k), drag = !!decorDrag && decorDrag.id === d.id;
    let [x, bottom] = d.px || decorAt(d, h);
    if (drag) { x = decorDrag.x + (decorDrag.slip ? decorDrag.slip[0] : 0); bottom = decorDrag.bottom + (decorDrag.slip ? decorDrag.slip[1] : 0); }
    const onTop = !drag && !d.px && d.surface === "furniture" && HOLD_TOPS.some((t) => t.fid === d.fid && t.i === d.fi);
    // 바닥의 액자는 떨어진 것: 옆으로 눕는다(사용자가 다시 벽에 걸 때까지) — 칸 가로세로를 바꾸고 바닥에 붙인다(그림은 drawDecorItem 이 90° 돌린다)
    if (d.frame && d.surface === "floor" && !drag && !d.fall) return { bd, u, w: h, h: w, h0: h, lie: true, x, bottom: d.px ? d.px[1] : BASE_Y, drag, onFloor: true };
    // 든 것은 아직 안 걸렸다(걸기 링이 다 차야 걸린다) — 압정은 걸린 것만
    return { bd, u, w, h, x, bottom, drag, onFloor: drag ? floorY - bottom < DD.WALL_GAP * S : d.surface !== "wall", pin: !drag, ...(onTop ? { shadowY: bottom } : {}) };
  }
  /** 물건 하나를 g 에 그린다(앱 무대는 고양이 캔버스, 화면 모드는 선물 캔버스) */
  /*
   * 벽에 건 선물(액자 등)은 가구 뒤(사용자: 가구 위에 액자가 걸리지 않게): 벽 → 벽 선물 → 가구 → 고양이. 정지 가구는 호스트 층
   * (고양이 캔버스 밑)이라, 호스트가 그 층 밑에 벽 층 캔버스를 주면(setWallCanvas) 벽 선물은 거기에 그린다. 없으면 고양이 캔버스에서
   * 엔진이 맡은 가구보다 먼저. 끄는 것·떨어지는 것은 그 밖(맨 위 쪽)이다. 바닥 선물·뒤에 숨기·입에 묾은 그대로
   */
  let wallCv = null, wallG = null, wallDrawn = false;
  const onWall = (d) => d.surface === "wall" && !d.front && !d.fall && !(decorDrag && decorDrag.id === d.id);
  function setWallCanvas(cv) {
    if (wallG && wallCv !== cv) { wallG.clearRect(0, 0, wallCv.width, wallCv.height); wallCv.style.imageRendering = ""; }
    wallCv = !WORLD && cv ? cv : null; wallG = wallCv && wallCv.getContext("2d"); wallDrawn = true;
    if (!paused) draw();
  }
  function drawWallLayer() {
    const any = decor.some((d) => !d.hidden && onWall(d));
    if (!any && !wallDrawn) return; // 비어 있고 이미 지웠다
    if (wallCv.width !== canvas.width) wallCv.width = canvas.width;
    if (wallCv.height !== canvas.height) wallCv.height = canvas.height;
    wallG.setTransform(1, 0, 0, 1, 0, 0); wallG.clearRect(0, 0, wallCv.width, wallCv.height);
    wallG.setTransform(DPR, 0, 0, DPR, 0, 0);
    setShapePixel(wallG, pixNow ? pixNow.base : 0, pixNow ? pixNow.fine : 1);
    drawDecor(wallG, false, true);
    wallDrawn = any;
  }
  /** 물건의 지금 가로·세로 배율: 뿅 나옴·들어 올린 느낌·바닥에 닿은 눌림 */
  function decorSc(d, L) {
    let sc = popIn(time - d.t0).map((k) => k * (L.drag ? 1.08 : 1)); // 들어 올린 느낌
    const tl = d.land == null ? 9 : time - d.land; // 바닥에 닿은 지 얼마: 발 밑(바닥)을 축으로 납작해졌다 위로 늘었다 가라앉는다
    if (tl < 0.6) { const e = Math.exp(-tl * 9) * Math.cos(tl * 28) * d.amp; sc = [sc[0] * (1 + 0.13 * e), sc[1] * (1 - 0.2 * e)]; }
    return sc;
  }
  function drawDecorItem(g, d, L) {
    const sc = decorSc(d, L);
    const rot = L.lie ? (Math.sign(d.rot) || 1) * (Math.PI / 2) : d.rot; // 누운 액자는 떨어지며 돈 쪽으로 90°
    setShapeAccent(theme.accent); // 포인트 색을 쓰는 물건(크리스마스 트리·상자)
    DD.paintDecor(g, d.shape, L, geomNow(), { shadow: theme.shadow, sc, rot, wob: d.wob.x, edge: L.drag ? DD.LIFT_EDGE : 1, t: motionOf(d.id), air: !!(d.drop && d.fall), frame: !!d.frame });
    if (L.drag && decorDrag.hang) DD.paintHangRing(g, L, decorDrag.hang.p, S, themeDark, reduced.matches); // 걸기 링(글자 없이)
  }
  /**
   * 벽에 걸기(사용자: 들고 벽의 한 자리에서 잠깐 가만히 있으면 링이 차고, 다 차면 그 자리에 걸린다 — 액자와 다른 물건을 나누지 않는다).
   * 끄는 동안 스텝마다 본다. 다 차면 창을 비킨 자리(hungSpot)에 걸고 끌기를 끝낸다 — 손을 떼지 않아도 걸린 것이다(다시 잡으면 든다)
   */
  function hangStep() {
    const g = decorDrag, d = g && decor.find((o) => o.id === g.id);
    if (!d || g.placed || g.toss) return; // 복셀 방: 거는 것은 꾸미기 모드에서
    const dm = decorDims(d.shape, d.k), spot = spotOf(g.x, g.bottom, dm.h);
    g.hang = DD.hangStep(g.hang, { x: g.x, bottom: g.bottom, wall: spot.surface === "wall" && !g.on, started: !!g.started }, time * 1000);
    if (!g.hang || g.hang.p < 1) return;
    if (g.hold) clearTimeout(g.hold.t);
    const hung = DD.hungSpot(spot, dm.h, geomNow(), dm.w, d.at);
    takeSpot(d, hung); d.px = null; d.vx = 0; d.rot = 0; d.wob.v += 1.5; // 걸리며 살짝 흔들린다
    emit("decorMove", { id: d.id, ...hung, rot: 0 });
    try { g.el.releasePointerCapture(g.pointerId); } catch { /* 이미 끝난 포인터 */ }
    g.el.classList.remove("dragging"); decorDrag = null; emit("hold", false);
  }
  /** 마당에서 끄는 물건이 모니터 끝에 걸치거나 넘어갔다: 다른 모니터 몫은 그 모니터 선물 창이 그린다 — 스텝마다 자리를 알리고(decorCarry), 끝나면 null */
  let dragOutTold = false;
  function dragOutStep(dt) {
    const g = decorDrag, d = g && MONITORS && g.started && !g.toss && decor.find((o) => o.id === g.id);
    if (!d) { if (dragOutTold) { dragOutTold = false; emit("decorCarry", null); } return; }
    if (g.slip) slipStep(g.slip, dt);
    const L = decorLayout(d); dragOutTold = true;
    emit("decorCarry", { item: { id: d.id, shape: d.shape, size: d.size, scale: d.scale, at: d.at, frame: d.frame, surface: "floor", u: d.u }, x: L.x, bottom: L.bottom, w: L.w, h: L.h, ring: g.hang ? g.hang.p : 0 });
  }
  /** 고양이 뒤에 그릴 물건들(front: 뒤에 숨기 동안 앞에 그릴 것은 빼고). 누르기 판정용 칸도 여기서 정한다.
   *  wall: 벽에 건 것만(true)·그 밖(false) — 벽 선물은 가구 뒤라 따로(onWall).
   *  화면 모드는 잡은 것(과 놓은 뒤 잠깐)만 — 나머지는 선물 창이 그리고 누르기도 받는다 */
  /* 주머니(크리스마스 상자를 꺼낼 때): 끈 달린 작은 자루 — 포인트 색. 뿅 나왔다가 물건을 꺼내면 쏙 들어간다 */
  const POUCH = validateShape({ v: 1, parts: [
    { t: "ellipse", x: 0, y: -8, rx: 10, ry: 8.5, rot: 0, c: "accent" },
    { t: "rrect", x: 0, y: -15.8, w: 12, h: 3.2, rad: 1.4, rot: 0, c: "accent.dark" },
    { t: "poly", pts: [[-5, -17], [-8.5, -23], [-2, -18.5]], round: 1, c: "accent.light" }, { t: "poly", pts: [[5, -17], [8.5, -23], [2, -18.5]], round: 1, c: "accent.light" },
    { t: "line", pts: [[-5, -9], [-2, -6], [3, -7]], w: 0.8, c: "accent.light" },
  ] });
  /** 주머니: 위에서 툭 떨어져 눌렸다 통통 튀고(앉는다), 물건을 꺼내면 빈 자루가 납작하게 주저앉아 누웠다가 천천히 옅어진다 — 제자리에서 작아져 사라지지 않는다 */
  function drawPouch(g, d) {
    const age = time - d.pouchAt, out = d.pouchOut != null ? time - d.pouchOut : -1;
    if (out > 1.1) { d.pouchAt = null; return; }
    let dy = 0, sx = 1, sy = 1, al = 1;
    if (age < 0.28) dy = -(1 - (age / 0.28) ** 2) * 70 * S; // 위에서 떨어진다
    else if (age < 0.6) { const u = (age - 0.28) / 0.32; dy = -Math.abs(Math.sin(u * Math.PI * 1.6)) * 7 * S * (1 - u); sy = 1 - 0.2 * Math.sin(Math.min(1, u * 3) * Math.PI) * (1 - u); sx = 2 - sy; } // 눌렸다 통통
    if (out >= 0) { const u = smooth(out / 0.45); sy *= lerp(1, 0.32, u); sx *= lerp(1, 1.3, u); al = 1 - smooth((out - 0.6) / 0.5); } // 빈 자루가 납작해진다
    const L = decorLayout(d), dm = decorDims(POUCH, 0.55);
    setShapeAccent(theme.accent);
    g.save(); g.globalAlpha *= al;
    DD.paintDecor(g, POUCH, { ...dm, x: L.x, bottom: L.bottom + dy, onFloor: dy > -2 * S }, geomNow(), { shadow: theme.shadow, sc: [sx, sy] });
    g.restore();
  }
  function drawDecor(g = ctx, front = false, wall = false) {
    for (const d of decor) {
      if (d.pouchAt != null && !front && !wall) drawPouch(g, d);
      // 고양이가 물고 있다(입에 물기로 그린다)
      if (d.hidden || (WORLD && !(time < d.showTo))) { d.box = null; continue; }
      if (!!d.front !== front || (!front && onWall(d) !== wall)) continue;
      const L = decorLayout(d);
      d.box = { x: L.x - L.w / 2, y: L.bottom - L.h, w: L.w, h: L.h };
      drawDecorItem(g, d, L);
    }
  }

  /* 화면 모드(world): 마당 선물은 모니터마다 선물 창이 그리고 만진다(docs/neko-screen-mode.md §8-1). 고양이 캔버스는
     고양이 둘레만 덮으니 엔진은 지금 '잡은' 것 — 입에 묾·뒤에 숨기·굴림·옮김·흔들림·끌기 — 만 그리고, 잡은 목록이 바뀌면
     decorHeld 로 알린다(선물 창은 그걸 빼고 그린다). 위에 앉기·기대기·냄새는 선물이 그대로라 안 잡는다(고양이 창이 위다).
     풀리면 바로 목록에서 빼되 HOLD_GRACE 동안 더 그린다 — 선물 창이 받아 그리기 전 한두 프레임 비지 않게(그림자가 잠깐 겹친다) */
  const HOLD_GRACE = 0.3;
  const held = (d) => d.hidden || d.front || !!d.px || !!d.vx || Math.abs(d.wob.x) > 1e-3 || Math.abs(d.wob.v) > 1e-3 || (!!decorDrag && decorDrag.id === d.id);
  let heldKey = "";
  function syncHeld() {
    const ids = [];
    for (const d of decor) if (held(d)) { ids.push(d.id); d.showTo = time + HOLD_GRACE; }
    const key = ids.join("\n");
    if (key !== heldKey) { heldKey = key; emit("decorHeld", ids); }
  }

  /**
   * 물건을 건드렸다(네코가 놀다가·사용자가 눌러서): 움직이는 도형이 움직이기 시작한다(stir.js). kick 이면 혼자 달리는 물건(shape.run)이 달린다 —
   * 바닥에 가만히 놓여 있을 때만. 고양이가 보면(깨어 서 있고 한가하면) 던진 것처럼 쫓는다. 마당은 선물 창이 달린다. 움직임 줄이기면 안 달린다
   */
  function touched(d, kick = false) {
    d = d && decor.find((o) => o.id === d.id); // 놓은 자리를 알리는 사이 호스트가 목록을 새로 넣었을 수 있다(setDecor)
    if (!d) return;
    stir(d.id, { kick });
    if (!kick || WORLD || reduced.matches || !DD.isRunner(d) || d.px || d.fall || d.slide || d.hidden || d.front || time - d.ran < DD.RUN_REST) return;
    const x = decorLayout(d).x;
    d.ran = time; d.px = [x, BASE_Y]; d.vx = DD.runKick(x, geomNow()); d.run = true;
    if (catSees()) { thrownId = d.id; emit("play", { kind: "chase", id: d.id }); }
  }
  /** 복셀 방에서 들고 던지는 물건인가: 액자와 크리스마스 꾸밈은 아니다 */
  const loose = (d) => !!tosser && !d.frame && !d.id.startsWith("xmas:");
  /** 복셀 방: 날고 구르는 것은 앞뒤까지 저쪽이 셈하고, 여기는 가로와 높이만 받아 적는다. 다 서면 그 자리를 알린다. 저쪽이 아직 준비 안 됐으면 false */
  function tossStep(d, dt) {
    const m = d.fall ? { ...d.fall } : { x: d.px[0], bottom: d.px[1], vx: d.vx, vy: 0 }, now = tosser.step(d.id, dt, m);
    if (!now || !Number.isFinite(m.x + m.bottom + m.vx + m.vy)) return false;
    d.px = [m.x, m.bottom]; d.rot = 0; // 돌아간 모양은 저쪽이 그린다
    if (now.at === "air") { d.fall = m; d.vx = 0; return true; }
    d.fall = null; d.drop = false;
    if (now.at === "roll") { d.vx = m.vx || 1e-3; return true; } // 앞뒤로만 굴러도 구르는 중이다
    const { u } = spotOf(m.x, BASE_Y, decorDims(d.shape, d.k).h), spot = now.top ? { surface: "furniture", u, ...now.top } : { surface: "floor", u, z: now.z };
    takeSpot(d, spot); d.px = null; d.vx = 0; emit("decorMove", { id: d.id, ...spot, rot: 0 }); return true;
  }
  /** 놓아 둔 물건의 움직임: 흔들림이 가라앉고, 굴러가는 건 구르다 선다 */
  function decorStep(dt) {
    hangStep(); dragOutStep(dt);
    if (WORLD) syncHeld();
    for (const d of decor) {
      d.wob.step(0, 160, 7, dt);
      if ((d.fall || (d.vx && !d.run)) && loose(d) && !(decorDrag && decorDrag.id === d.id) && tossStep(d, dt)) continue;
      if (d.fall) { // 떨어지는 중: 바닥에 내려앉으면 그 자리를 알린다. 던진 건(roll) 내려앉은 뒤 그 빠르기로 굴러간다
        if (d.frame) d.rot += ((d.fall.vx < 0 ? -1 : 1) * (Math.PI / 2) - d.rot) * (1 - Math.exp(-dt * 7)); // 액자는 떨어지며 옆으로 돈다
        const vy0 = d.fall.vy, done = DD.fallStep(d.fall, dt, geomNow());
        if (d.drop) { // 입에서 놓인 물건: 닿는 순간마다 무게만큼 눌린다(센 만큼 크게) — 세게 떨어진 첫 닿음은 크게, 튕겨 내려온 건 작게. 쥐었던 기울기는 떨어지며 편다
          d.rot *= Math.exp(-dt * 8);
          if (done || (d.fall.vy < 0 && vy0 >= 0)) { d.land = time; d.amp = clamp((Math.max(vy0, 0) + DD.FALL_G * S * dt) / (550 * S), 0.35, 1); }
        }
        if (done) {
          const roll = d.fall.roll && Math.abs(d.fall.vx) > 8 * S ? d.fall.vx : 0;
          d.px = [d.fall.x, BASE_Y]; d.fall = null; d.wob.v += 2; d.drop = false;
          if (roll) d.vx = roll; else settleDecor(d);
        } else d.px = [d.fall.x, d.fall.bottom];
        continue;
      }
      if (d.slide) { // 탁자 위에서 밀렸다: 상판 위로 미끄러지다 끝을 넘으면 떨어지고(fall), 서면 그 자리(상판 위)를 알린다
        const sl = d.slide, half = decorDims(d.shape, d.k).w / 2;
        d.px[0] += sl.vx * dt; sl.vx *= Math.exp(-dt * 2.4);
        if (d.px[0] - half * 0.2 > sl.x1 || d.px[0] + half * 0.2 < sl.x0) { d.fall = { x: d.px[0], bottom: sl.y, vx: sl.vx * 0.8, vy: 0 }; d.slide = null; }
        else if (Math.abs(sl.vx) < 6 * S) { d.slide = null; settleDecor(d); }
        continue;
      }
      if (d.vx) { // 굴러가다 서면 그 자리를 알린다(던진 것·네코가 굴린 것)
        const r = { x: d.px[0], vx: d.vx, rot: d.rot };
        const stop = DD.rollStep(r, dt, geomNow(), decorDims(d.shape, d.k).h);
        d.px[0] = r.x; d.vx = r.vx;
        if (d.run) d.px[1] = BASE_Y - (stop ? 0 : DD.runHop(r.x, S)); else d.rot = r.rot; // 혼자 달리는 건 구르지 않고 통통 뛴다
        if (stop) settleDecor(d);
      }
    }
  }
  /** 놀다가 자리가 바뀐 물건을 면·비율로 바꿔 알린다(저장은 호스트). 그다음부턴 비율 자리를 따른다 */
  function settleDecor(d) {
    if (!d || !d.px) return;
    if (d.run) { d.px[1] = BASE_Y; d.run = false; } // 달리다 선 것(뛰던 높이는 버린다)
    const spot = spotOf(d.px[0], d.px[1], decorDims(d.shape, d.k).h);
    takeSpot(d, spot); d.px = null; d.vx = 0;
    d.rot = spot.surface === "wall" ? 0 : DD.normRot(d.rot); // 멈춘 각도도 저장한다(동기화로 다른 기기도 같은 각도)
    emit("decorMove", { id: d.id, ...spot, rot: d.rot });
  }
  /**
   * 사용자가 움직이는 물건(굴러감·날아감·미끄러짐)을 잡았다: 움직임을 멈추고 지금 자리를 알린다 — 그다음은 끌기만 자리를 정한다.
   * 굴림이 끌기 밑에서 계속 돌아 각도가 끌기와 싸워 버벅였고, 꾹 눌러 메뉴만 띄우면 선 자리가 저장되지 않았다(사용자)
   */
  function stopDecor(d) {
    if (!d.px) return;
    if (d.fall) d.px[1] = BASE_Y; // 날던 것은 그 아래 바닥 자리로(액자도 — 벽에는 걸기 링으로만 건다)
    d.fall = null; d.slide = null; d.vx = 0;
    settleDecor(d);
  }
  /** 알린 자리를 물건에 바로 적는다(호스트가 다시 넣기 전까지도 제자리에). 가구 윗면 번호는 엔진에선 fi */
  function takeSpot(d, spot) {
    if (Number.isFinite(spot.z)) d.z = spot.z;
    if (spot.surface === "furniture") Object.assign(d, { surface: "furniture", u: spot.u, fid: spot.fid, fi: spot.i, fu: spot.fu });
    else Object.assign(d, spot.surface === "wall" ? spot : { ...spot, v: d.v });
  }

  /** 이 점(무대 px)이 놓아 둔 물건 위면 그 id(위에 그린 것부터) */
  function hitDecor(x, y) {
    const pad = 3 * S;
    for (let i = decor.length - 1; i >= 0; i--) {
      const b = decor[i].box;
      if (b && x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return decor[i].id;
    }
    return null;
  }

  /** 이 점(무대 px)이 문 물건 위인가 */
  function hitCarry(x, y) {
    if (AWAY || doorway.between) return null;
    const b = carryBox;
    return b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h ? "bundle" : null;
  }

  /** 그림판 [x0, x1, y0, y1]: 이 밖은 잘린다 — 마당은 고양이 둘레 그리는 영역(placeRegion)과 이 모니터가 겹치는 곳, 앱 패널은 무대 */
  const paneBox = () => (WORLD ? [Math.max(RX, 0), Math.min(RX + RW, W), Math.max(RY, 0), Math.min(RY + RH, H)] : [RX, RX + RW, RY, RY + RH]);
  /** lo..hi 안으로 부드럽게: 끝 w 안쪽부터 눌려 끝에 다가가기만 한다 — 보이지 않는 벽에 딱 막히거나 튕기지 않게(hi 는 Infinity 여도 된다) */
  const softIn = (v, lo, hi, w) => (hi - lo < 2 * w ? (lo + hi) / 2 : v > hi - w ? hi - w * Math.exp(-(v - hi + w) / w) : v < lo + w ? lo + w * Math.exp(-(lo + w - v) / w) : v);
  /** 상자(x0..x1 · y0..y1)가 그림판 끝으로 band 만큼 다가가는 동안 1 → 0: 끝에 닿기 전에 다 옅어진다(잘린 채 사라지지 않게) */
  function edgeFade(x0, y0, x1, y1, band = 20 * S) {
    const [a, b, c, d] = paneBox();
    return smooth(Math.min(x0 - a, b - x1, y0 - c, d - y1) / band);
  }
  /** 효과 하나가 가운데에서 차지하는 반지름 */
  const effectR = (e) => (e.kind === "note" ? 14 : e.kind === "text" ? 30 : e.kind === "crumb" ? 1.5 : e.kind === "heart" ? e.r * 1.2 : e.kind === "paper" ? 10 : e.kind === "feather" ? e.len * 1.2 : e.r || 4) * S;
  const effectBox = (e) => { const r = effectR(e); return [e.x - r, e.y - r, e.x + r, e.y + r]; };
  /** 떠오르는 음표·하트·반짝이·깃털·연기 등: 고양이가 빨리 움직이면(던져져 날아감·제트팩) 그림판이 따라가 뒤에 남은 게 끝에 걸린다 — 끝 앞에서 옅어진다 */
  function drawEffect(e) {
    if (e.kind !== "text" && solidly({ kind: "fx", id: e, x: e.x, y: e.y })) return;
    const k = edgeFade(...effectBox(e));
    if (k <= 0) return;
    ctx.save(); ctx.globalAlpha *= k;
    drawEffectIn(e);
    ctx.restore();
  }
  function drawEffectIn(e) {
    if (e.kind === "note") drawNote(e);
    else if (e.kind === "text") {
      ctx.save(); ctx.globalAlpha *= Math.min(1, (e.life - e.t) * 3); ctx.fillStyle = e.col || theme.accent; ctx.textAlign = "center";
      ctx.font = `${15 * S}px "Jua", sans-serif`; ctx.fillText(e.text, e.x, e.y); ctx.restore();
    } else if (e.kind === "crumb") { ctx.fillStyle = "#c2834a"; ctx.beginPath(); ctx.arc(e.x, e.y, 1.2 * S, 0, TAU); ctx.fill(); }
    else if (e.kind === "heart") { // 쓰다듬기 하트(글자 ♡ 가 아니라 도형)
      const u = e.t / e.life, r = e.r * S * (0.7 + 0.3 * Math.min(1, u * 4));
      ctx.save(); ctx.globalAlpha *= Math.min(1, (1 - u) * 2.2); ctx.fillStyle = e.col; ctx.translate(e.x, e.y); ctx.beginPath();
      ctx.moveTo(0, r * 0.35); ctx.bezierCurveTo(-r * 1.1, -r * 0.35, -r * 0.45, -r * 1.05, 0, -r * 0.45);
      ctx.bezierCurveTo(r * 0.45, -r * 1.05, r * 1.1, -r * 0.35, 0, r * 0.35); ctx.fill(); ctx.restore();
    }
    else if (e.kind === "paper") { // 상자에서 튀어나온 종이 한 장(글자 대신 회색 줄)
      const u = e.t / e.life, s = S;
      ctx.save(); ctx.globalAlpha *= Math.min(1, (1 - u) * 3); ctx.translate(e.x, e.y); ctx.rotate(e.rot); if (e.flat) ctx.scale(1, 0.4); else ctx.scale(Math.cos(e.t * 5 + e.ph), 1);
      ctx.fillStyle = "#fbfaf6"; roundRect(ctx, -6 * s, -8 * s, 12 * s, 16 * s, 1.2 * s); ctx.fill();
      ctx.fillStyle = "#cfc9d6"; for (let i = 0; i < 4; i++) ctx.fillRect(-4 * s, (-5 + i * 3) * s, (i === 3 ? 5 : 8) * s, 1 * s);
      ctx.restore();
    }
    else if (e.kind === "twinkle") { // 마법 반짝이: 네 꼭지 별이 커졌다 스러진다
      const u = e.t / e.life, k = Math.sin(u * Math.PI);
      ctx.save(); ctx.globalAlpha *= k; drawStar(e.x, e.y, e.r * S * (0.5 + 0.5 * k), e.col); ctx.restore();
    }
    else if (e.kind === "shard") { // 터진 풍선 조각: 풍선 색의 작은 세모가 튀었다 떨어지며 옅어진다
      const r = e.r * S;
      ctx.save(); ctx.globalAlpha *= Math.min(1, (1 - e.t / e.life) * 2.5); ctx.translate(e.x, e.y); ctx.rotate(e.rot); ctx.fillStyle = e.col;
      ctx.beginPath(); ctx.moveTo(-r, -r * 0.5); ctx.quadraticCurveTo(0, -r * 0.9, r, -r * 0.2); ctx.lineTo(-r * 0.2, r * 0.8); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    else if (e.kind === "drop") { // 터진 비눗방울의 작은 물방울
      ctx.save(); ctx.globalAlpha *= 1 - e.t / e.life; ctx.fillStyle = darkBehind() ? "#e4f1ff" : "#9cc4ee";
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * S, 0, TAU); ctx.fill(); ctx.restore();
    }
    else if (e.kind === "feather") { // 잎 모양 깃털(선 없이) + 아주 옅은 깃대
      const u = e.t / e.life, L = e.len * S;
      ctx.save(); ctx.globalAlpha *= Math.min(1, (1 - u) * 2.5, e.t * 8); ctx.translate(e.x, e.y); ctx.rotate(e.rot);
      ctx.fillStyle = e.col; ctx.beginPath(); ctx.moveTo(-L, 0); ctx.quadraticCurveTo(0, -L * 0.42, L, 0); ctx.quadraticCurveTo(0, L * 0.42, -L, 0); ctx.fill();
      ctx.strokeStyle = "rgba(40, 28, 48, 0.18)"; ctx.lineWidth = 0.5 * S; ctx.beginPath(); ctx.moveTo(-L * 1.15, 0); ctx.lineTo(L * 0.8, 0); ctx.stroke();
      ctx.restore();
    }
    else if (e.kind === "puff") {
      const u = e.t / e.life; ctx.save(); ctx.globalAlpha *= 1 - u; ctx.fillStyle = e.col;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * S * (1 - 0.5 * u), 0, TAU); ctx.fill(); ctx.restore();
    }
  }
  /** 가까운 앞발의 아래팔과 발만 맨 위에 다시 그린다(세수할 때 발이 얼굴 앞으로 오게, 굵은 윗다리는 그대로 뒤에) */
  function drawLegOnTop(i, beans = true) {
    const c = cat, L = c.legs[i], p = new Path2D(), sm = [];
    const n = Math.max(2, Math.ceil(Math.hypot(L.footW[0] - L.knee[0], L.footW[1] - L.knee[1]) / (1.6 * S)));
    for (let k = 0; k <= n; k++) { const t = k / n; sm.push([lerp(L.knee[0], L.footW[0], t), lerp(L.knee[1], L.footW[1], t), lerp(L.r[1] * 1.1, L.r[2], t) * S]); }
    for (const [x, y, r] of sm) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); }
    const px = L.footW[0] + c.face * 1.6 * S, py = L.footW[1];
    p.moveTo(px + PAW.rx * S, py); p.ellipse(px, py, PAW.rx * S, PAW.ry * S, 0, 0, TAU);
    const items = sm.map(([x, y, r], k) => [x, y, r + 3 * S, 0.5 + (0.5 * k) / n]);
    items.push([px, py, (PAW.rx + 3) * S, 1]);
    if (!PIXDRAW && inkCat() && !wornLegs) { const hp = new Path2D(); addHead(hp); inkCircles(hp, sm.map(([x, y, q], k) => [x, y, q, smooth((k / n - 0.35) / 0.3)]).concat([[px, py, PAW.rx * 0.8 * S]])); } // 까만 고양이: 발끝 쪽이 얼굴에 그늘
    // 얼굴과 같은 털색이라 선 없이는 묻힌다: 고양이 외곽과 같은 옅은 그림자를 둘러 앞에 있는 게 보이게
    if (!PIXDRAW) { // 픽셀 모드에선 윤곽선이 이 일을 한다
      ctx.save(); ctx.translate(-5000, 0); ctx.shadowColor = "rgba(40, 28, 48, 0.4)"; ctx.shadowBlur = 4 * DPR; ctx.shadowOffsetX = 5000 * DPR;
      ctx.fillStyle = "#000"; ctx.fill(p); ctx.restore();
    }
    ctx.save(); ctx.clip(p); stamp(ctx, items, c.coatTex.legs[i]); ctx.restore();
    if (!beans) return;
    // 얼굴 쪽을 향한 발바닥 젤리
    const s = S * 0.9, dx = c.face * 1.5 * S;
    ctx.fillStyle = "#f2a7b8";
    ctx.beginPath(); ctx.ellipse(px + dx, py + 0.6 * s, 2.6 * s, 2 * s, 0, 0, TAU); ctx.fill();
    for (const [ox, oy] of [[-2.7, -2], [-0.9, -3.2], [0.9, -3.2], [2.7, -2]]) { ctx.beginPath(); ctx.arc(px + dx + ox * s, py + oy * s, 0.95 * s, 0, TAU); ctx.fill(); }
  }

  /* ----- 기존 활동의 도우미(그림·음악·간식·나비) ----- */
  /* ----- 그림 그리기 ----- */
  // 이젤 캔버스: 앉은 고양이 앞발이 붓으로 닿는 거리(어깨에서 약 60 안쪽)에 낮게 세운다
  /**
   * push(S 단위): 털이 그림 쪽으로 늘어난 만큼 더 앞에(EASEL_AT 에 furReach 로 잰다, 짧은 털 0 — 사용자: 털이 복슬하면 그림이 가려진다).
   * 무대 끝(24) 너머로는 안 민다. 실제로 민 만큼(px)을 push 로 돌려준다 — 붓도 그만큼 길어진다(pawFor)
   */
  function easelRect(push = 0) {
    // 크게 키운 만큼 고양이 쪽으로 붙인다: 가까운 가장자리는 그대로, 먼 쪽은 붓이 닿는 데까지
    const c = cat, w = 36 * S * PROP, h = 32 * S * PROP;
    const room = Math.max(0, c.face > 0 ? W - 24 * S - (c.x + 43 * S + w) : c.x - 43 * S - w - 24 * S), p = Math.min(Math.max(0, push) * S, room);
    const cx = c.x + c.face * (43 * S + p + w / 2), cy = floorY - 15 * S - h / 2;
    return { x0: cx - w / 2, y0: cy - h / 2, w, h, cx, cy, push: p };
  }
  /** 이젤이 나타나는 때(초): 앉는 자세(0.6초)를 다 잡은 뒤 — 털 폭은 앉은 몸으로 잰다. 붓질은 0.7초부터 */
  const EASEL_AT = 0.6;
  /** 그림이 그려지는 칸(uvWorld 0.08~0.92) 높이에서 털이 늘어난 폭(S 단위) */
  const easelPush = (r) => furReach(r.y0 + 0.08 * r.h, r.y0 + 0.92 * r.h) / S;
  const uvWorld = (r, u, v) => [r.x0 + (0.08 + u * 0.84) * r.w, r.y0 + (0.08 + v * 0.84) * r.h];
  function pawFor(tip, push = 0) { // 붓 끝에서 어깨 쪽으로 붓 길이만큼 물러난 자리
    const L = cat.legs[NEAR_FRONT], sh = hipWorld(L), B = 30 * S + push; // 캔버스가 커진 만큼 붓도 길게. 이젤을 민 만큼(털) 더
    const dx = tip[0] - sh[0], dy = tip[1] - sh[1], d = Math.hypot(dx, dy) || 1, rmin = (L.def.a + L.def.b) * cat.ll.len * 0.6 * S;
    if (d - B >= rmin) return [tip[0] - (dx / d) * B, tip[1] - (dy / d) * B];
    // 붓 끝이 몸 가까이 오면 발이 어깨 뒤로 넘어가지 않게: 어깨에서 rmin, 붓 끝에서 붓 길이인 자리 중 아래쪽(붓을 위로 세워 쥔다)
    const r = ik2(sh[0], sh[1], tip[0], tip[1], rmin, B, 0, 1);
    return [r.kx, r.ky];
  }
  function strokeOf(color, pts, w = 7) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { color, pts, w, cum, len: cum[cum.length - 1] || 1e-6 };
  }
  function pointAt(st, d) {
    const { pts, cum } = st;
    let i = 1;
    while (i < pts.length - 1 && cum[i] < d) i++;
    const t = clamp((d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), 0, 1);
    return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)];
  }
  /** 그릴 그림: 몇 가지 주제 중 하나를 손으로 그린 듯 살짝 흔들리는 획으로 */
  function planPainting() {
    const R = Math.random, j = (a) => a + (R() - 0.5) * 0.025;
    const ring = (cx, cy, rx, ry, n = 22, a0 = 0, a1 = TAU) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [j(cx + Math.cos(a) * rx), j(cy + Math.sin(a) * ry)]; });
    const subjects = [
      () => [strokeOf("#f2b33d", ring(0.5, 0.48, 0.17, 0.19)),
        ...Array.from({ length: 8 }, (_, k) => { const a = (k / 8) * TAU + 0.2; return strokeOf("#f2b33d", [[0.5 + Math.cos(a) * 0.25, 0.48 + Math.sin(a) * 0.28], [0.5 + Math.cos(a) * 0.37, 0.48 + Math.sin(a) * 0.41]], 5); })],
      () => [strokeOf("#5b9bd5", ring(0.42, 0.5, 0.25, 0.16)), strokeOf("#5b9bd5", [[0.66, 0.5], [0.88, 0.33], [0.88, 0.67], [0.66, 0.5]]),
        strokeOf("#33303a", ring(0.29, 0.46, 0.025, 0.03, 8), 5), strokeOf("#8cc7ee", [[0.1, 0.88], [0.3, 0.82], [0.5, 0.88], [0.7, 0.82], [0.9, 0.88]], 5)],
      () => [strokeOf("#6cbf6a", [[0.5, 0.95], [0.49, 0.72], [0.5, 0.5]]), strokeOf("#6cbf6a", [[0.49, 0.78], [0.33, 0.68], [0.48, 0.73]], 6),
        ...Array.from({ length: 5 }, (_, k) => { const a = (k / 5) * TAU - Math.PI / 2; return strokeOf("#f08fb0", ring(0.5 + Math.cos(a) * 0.12, 0.36 + Math.sin(a) * 0.13, 0.07, 0.075, 12), 7); }),
        strokeOf("#f5c542", ring(0.5, 0.36, 0.035, 0.04, 10), 7)],
      () => [strokeOf("#ef6b7b", Array.from({ length: 31 }, (_, i) => { const a = (i / 30) * TAU; return [j(0.5 + 0.3 * Math.pow(Math.sin(a), 3)), j(0.5 - 0.022 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)))]; }), 8)],
      () => ["#ef6b6b", "#f5c542", "#6cbf6a", "#5b9bd5"].map((col, k) => strokeOf(col, ring(0.5, 0.82, 0.42 - k * 0.09, 0.56 - k * 0.11, 18, Math.PI, TAU), 7)),
      () => [strokeOf("#8b7aa8", [[0.25, 0.42], [0.3, 0.16], [0.42, 0.33], [0.58, 0.33], [0.7, 0.16], [0.75, 0.42]]), strokeOf("#8b7aa8", ring(0.5, 0.56, 0.26, 0.24, 20, -0.15, Math.PI + 0.15)),
        strokeOf("#33303a", ring(0.4, 0.55, 0.025, 0.03, 8), 5), strokeOf("#33303a", ring(0.6, 0.55, 0.025, 0.03, 8), 5), strokeOf("#ef8fa0", [[0.46, 0.67], [0.5, 0.71], [0.54, 0.67]], 5)],
    ];
    return subjects[Math.floor(R() * subjects.length)]();
  }
  /** 다 그린 뒤(초): 붓을 치우는 동안, 종이를 갈아 끼우기 시작하는 때, 갈아 끼우는 동안 */
  const PAINT_T = { aside: 0.5, show: 2.8, swap: 0.8 };
  /** 치운 붓의 끝: 그림을 안 가리게 캔버스와 고양이 사이 */
  const brushAside = (r) => [r.cx - cat.face * (r.w / 2 + 7 * S), r.y0 + 0.5 * r.h];
  function paintStep(A, dt) {
    const r = A.r, g = A.paint.getContext("2d"), PW = A.paint.width, PH = A.paint.height;
    if (A.hold >= 0) { // 다 그렸다: 붓을 옆으로 치워 그림을 보여 주고, 종이를 옆으로 갈아 끼운 뒤 새 그림(사용자 2026-12-31)
      A.hold += dt;
      const k = smooth(A.hold / PAINT_T.aside), to = brushAside(r); A.away = cat.face; // 종이는 고양이 반대쪽으로 빠진다. 치우는 중에 고양이가 돌아서도 그대로
      A.tip = [lerp(A.from[0], to[0], k), lerp(A.from[1], to[1], k) - Math.sin(Math.PI * k) * 5 * S];
      A.slide = reduced.matches ? 0 : smooth((A.hold - PAINT_T.show) / PAINT_T.swap);
      if (A.hold > PAINT_T.show + PAINT_T.swap) { g.clearRect(0, 0, PW, PH); A.plan = planPainting(); A.si = 0; A.d = 0; A.hold = -1; A.slide = 0; A.travel = 0.4; A.from = A.tip; }
      return;
    }
    const st = A.plan[A.si];
    if (A.t < 0.7) { A.tip = uvWorld(r, st.pts[0][0], st.pts[0][1]); return; } // 자세 잡는 동안 첫 점에 붓을 댄다
    if (A.travel > 0) { // 다음 획으로 붓을 살짝 들고 옮긴다
      A.travel -= dt;
      const k = smooth(1 - Math.max(0, A.travel) / 0.35), to = uvWorld(r, st.pts[0][0], st.pts[0][1]);
      A.tip = [lerp(A.from[0], to[0], k), lerp(A.from[1], to[1], k) - Math.sin(Math.PI * k) * 5 * S];
      return;
    }
    const [u0, v0] = pointAt(st, A.d);
    A.d = Math.min(st.len, A.d + 0.42 * dt);
    const [u1, v1] = pointAt(st, A.d);
    g.lineCap = g.lineJoin = "round"; g.strokeStyle = st.color; g.lineWidth = st.w;
    g.beginPath(); g.moveTo(u0 * PW, v0 * PH); g.lineTo(u1 * PW, v1 * PH); g.stroke();
    A.tip = uvWorld(r, u1, v1);
    if (A.d >= st.len) {
      A.from = A.tip; A.d = 0;
      if (A.si + 1 >= A.plan.length) A.hold = 0; else { A.si++; A.travel = 0.35; }
    }
  }
  /** slide(-1~1): 종이를 갈아 끼우는 정도. 부호 = 다 그린 종이가 빠져나가는 쪽 */
  function drawEasel(r, paint, slide) {
    if (solidly({ kind: "easel", id: paint, x: r.cx, y: r.cy, w: r.w, h: r.h, paint, slide })) return;
    if (PIXDRAW) fineBox = r; // 픽셀 모드: 그림은 늘 가장 잔 칸으로(pixelLayer)
    ctx.save(); ctx.lineCap = "round";
    const wood = "#c3905f", dark = "#9a6a40";
    ctx.strokeStyle = dark; ctx.lineWidth = 2.6 * S; // 뒷다리
    ctx.beginPath(); ctx.moveTo(r.cx, r.y0 - 6 * S); ctx.lineTo(r.cx + 3 * S, floorY); ctx.stroke();
    ctx.strokeStyle = wood; ctx.lineWidth = 3 * S;    // 앞다리 둘
    ctx.beginPath(); ctx.moveTo(r.cx - 4 * S, r.y0 - 8 * S); ctx.lineTo(r.cx - r.w * 0.47, floorY);
    ctx.moveTo(r.cx + 4 * S, r.y0 - 8 * S); ctx.lineTo(r.cx + r.w * 0.47, floorY); ctx.stroke();
    ctx.fillStyle = ptc(0.72); roundRect(ctx, r.x0 - 2 * S, r.y0 - 2 * S, r.w + 4 * S, r.h + 4 * S, 2.5 * S); ctx.fill(); // 캔버스 테: 옅은 포인트 색
    // 다 그린 종이가 테 안에서 옆으로 빠지고, 틈(테 색)을 두고 새 종이가 따라 들어온다
    ctx.save(); roundRect(ctx, r.x0, r.y0, r.w, r.h, 1.5 * S);
    if (slide) { ctx.fillStyle = ptc(0.4); ctx.fill(); ctx.clip(); }
    const step = r.w + 3 * S, x = r.x0 + slide * step;
    ctx.fillStyle = "#fffdf7";
    if (slide) { ctx.fillRect(x, r.y0, r.w, r.h); ctx.fillRect(x - Math.sign(slide) * step, r.y0, r.w, r.h); } else ctx.fill();
    ctx.drawImage(paint, x + 0.08 * r.w, r.y0 + 0.08 * r.h, 0.84 * r.w, 0.84 * r.h);
    ctx.restore();
    ctx.fillStyle = wood; roundRect(ctx, r.x0 - 4 * S, r.y0 + r.h, r.w + 8 * S, 3.2 * S, 1.5 * S); ctx.fill(); // 받침
    ctx.restore();
  }
  function drawBrush(A) {
    const c = cat, paw = c.legs[NEAR_FRONT].footW, tip = A.tip;
    if (!tip) return;
    if (solidly({ kind: "brush", id: A.paint, x: tip[0], y: tip[1], col: A.plan[Math.min(A.si, A.plan.length - 1)].color })) return;
    let dx = tip[0] - paw[0], dy = tip[1] - paw[1];
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const a = smooth(A.t / 0.5), col = A.plan[Math.min(A.si, A.plan.length - 1)].color;
    ctx.save(); ctx.globalAlpha = a; ctx.lineCap = "round";
    ctx.strokeStyle = ptc(0); ctx.lineWidth = 2.2 * S; // 자루: 포인트 색
    ctx.beginPath(); ctx.moveTo(paw[0] - dx * 4 * S, paw[1] - dy * 4 * S); ctx.lineTo(tip[0] - dx * 6 * S, tip[1] - dy * 6 * S); ctx.stroke();
    ctx.strokeStyle = "#b8b4bd"; ctx.lineWidth = 2.6 * S; // 쇠붙이
    ctx.beginPath(); ctx.moveTo(tip[0] - dx * 7.5 * S, tip[1] - dy * 7.5 * S); ctx.lineTo(tip[0] - dx * 5.5 * S, tip[1] - dy * 5.5 * S); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 3.4 * S; // 붓털(지금 칠하는 색)
    ctx.beginPath(); ctx.moveTo(tip[0] - dx * 5 * S, tip[1] - dy * 5 * S); ctx.lineTo(tip[0] - dx * 0.8 * S, tip[1] - dy * 0.8 * S); ctx.stroke();
    ctx.restore();
  }


  /* ----- 음악 듣기 ----- */
  function spawnNote() {
    if (STILL) return;
    const c = cat, side = Math.random() < 0.5 ? -1 : 1;
    effects.push({ kind: "note", x: c.head.x + side * 26 * S, y: c.head.y - 18 * S, vx: side * 6 * S, vy: -24 * S, t: 0, life: 2.2, ph: Math.random() * 6, two: Math.random() < 0.45 });
  }
  /*
   * 헤드폰: 통통한 띠 하나 + 뺨 옆에 붙은 세로로 긴 동글한 컵. 선 없이 면으로만(고양이 그림체와 같게).
   * 띠는 두 귀 사이 정수리에 얹혀, 귀 밑동을 지날 땐 귀 뒤로 숨는다(귀 모양으로 오려 낸다) — 귀가 띠 앞으로 쫑긋 나온다.
   * 색은 털 색에서 고른 파스텔, 가까운 쪽 컵 바깥엔 작은 무늬 하나, 박자마다 컵이 살짝 통통.
   */
  /** 헤드폰 색: 털 색상을 분홍(340°) 쪽으로 40° 돌린 파스텔. 무채색 털(까망·회색·하양)이나 이미 분홍 언저리면 정해 둔 파스텔 중 하나 */
  function phoneColors() { // 포인트 색의 색상(hue)에 헤드폰의 옅은 밝기 그대로. 회색 포인트면 채도도 거의 없이
    const [hue, sat] = hueSat(theme.accent), ks = sat < 0.15 ? 0.2 : 1;
    const at = (sv, l) => `hsl(${Math.round(hue)}, ${Math.round(sv * ks)}%, ${l}%)`;
    return { light: at(70, 93), col: at(62, 84), deep: at(46, 72), motif: Math.random() < 0.5 ? "paw" : "star" };
  }
  /**
   * 헤드폰은 3/4 구도(네코는 살짝 사선을 본다)에 맞춰 비대칭으로 그린다. 머리 로컬 +x 가 바라보는 쪽(먼 쪽), -x 가 가까운 쪽이다.
   * part "near": 가까운 쪽 띠 반쪽과 컵 — 고양이 앞(쓰는 소품 층)에, 조금 크고 조금 바깥에. 띠는 귀 모양으로 오려 귀 뒤로 숨긴다.
   * part "far": 먼 쪽 띠 반쪽과 컵 — 고양이 뒤(뒤 소품 층)에, 조금 작게. 머리·귀가 덮고 바깥 가장자리만 보인다.
   * 고개를 돌리는 중(옆폭이 줄어듦)엔 둘이 같아진다.
   */
  /** 헤드폰을 그릴 틀. 머리에 쓴 채(off: 떨어지거나 들썩이는 몫 { dy, rot, sw } — 머리 가운데를 축으로) — to 가 머리 로컬 → 월드 */
  const HP_PIVOT = -8; // 머리 로컬: 띠(−29.5)와 컵 바닥(+11) 사이 가운데쯤
  function hpFrame(off) {
    const c = cat, hs = headSize(), o = off || { dy: 0, rot: 0, sw: 0 }, moved = o.dy || o.rot;
    const [px, py] = moved ? H2W(0, HP_PIVOT) : [0, 0], co = Math.cos(o.rot), si = Math.sin(o.rot);
    const to = (lx, ly) => {
      const q = H2W(lx, ly);
      if (!moved) return q;
      const dx = q[0] - px, dy = q[1] - py;
      return [px + dx * co - dy * si, py + dx * si + dy * co + o.dy];
    };
    return { to, r: c.headRot + o.rot, w: clamp(Math.abs(c.turn.x), 0, 1), sg: Math.sign(c.turn.x) || 1, s: S * hs, ears: true, sw: o.sw || 0 };
  }
  /** 벗겨져 떨어진 헤드폰의 틀: 벗을 때의 머리 모양(옆폭 tx·크기 k)을 그대로, 자리(x, y)·각(a)만 제 것 */
  function hpFreeFrame(f) {
    return { to: (lx, ly) => { const [rx, ry] = rotv(lx * f.k * f.tx * S, (ly - HP_PIVOT) * f.k * S, f.a); return [f.x + rx, f.y + ry]; },
      r: f.a, w: clamp(Math.abs(f.tx), 0, 1), sg: Math.sign(f.tx) || 1, s: S * f.k, ears: false, sw: f.sw || 0 };
  }
  /**
   * part: "far" 먼 쪽 띠 반쪽+컵(고양이 뒤) · "band" 가까운 쪽 띠 반쪽(머리를 칠한 바로 뒤 — 쓴 모자·귀는 띠 앞이다) · "cup" 가까운 쪽 컵(얼굴 앞) · "all" 벗겨 떨어진 것 통째로.
   * beat: 고개 까딱의 시간(초) — 박자마다 컵이 통통. 음악이 안 나오면 null
   */
  function drawHeadphones(hp, beat, part, f = hpFrame()) {
    const c = cat, { to, r, w, sg, s } = f, tsx = Math.max(0.15, w);
    const bop = beat == null ? 1 : 1 + 0.07 * Math.max(0, Math.sin(beat * 1.6 * TAU)); // 고개 까딱과 같은 박자
    // 컵: 가까운 쪽은 가운데 ±35.5 에 1.19배, 먼 쪽은 ±33 에 1배(머리 뒤에서 가장자리가 보이게. 옆폭이 줄면 둘 다 ±34·1.12 로). 띠 끝(±35, -2)은 컵 위쪽 안에 묻힌다
    const BAND_X = 35;
    const band = (near, dy, wd, color) => { // 반타원의 반쪽: 꼭대기는 정수리(-27) 살짝 위 -29.5. 가운데서 조금 겹쳐 이음매가 안 보이게
      ctx.strokeStyle = color; ctx.lineWidth = wd; ctx.beginPath();
      const [i0, i1] = near ? [0, 13] : [11, 24];
      for (let i = i0; i <= i1; i++) {
        const a = Math.PI * (1 + i / 24), p = to(BAND_X * Math.cos(a), -2 + dy + 27.5 * Math.sin(a));
        i > i0 ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
      }
      ctx.stroke();
    };
    const drawBand = (near) => {
      ctx.save(); ctx.lineCap = ctx.lineJoin = "round";
      if (near && f.ears) { // 화면 전체에서 두 귀를 뺀 곳(먼 쪽은 고양이 뒤라 귀가 알아서 덮는다)
        const clip = new Path2D();
        clip.rect(-1e5, -1e5, 2e5, 2e5);
        addEar(clip, -1, earAng(c.ears[0].x)); addEar(clip, 1, earAng(c.ears[1].x));
        ctx.clip(clip, "evenodd");
      }
      band(near, 1.4, 7.2 * s, "rgba(50,32,60,0.13)"); // 털 위에 얹힌 그림자
      band(near, 0, 6.6 * s, hp.col);
      band(near, -1.3, 1.7 * s, "rgba(255,255,255,0.5)"); // 위쪽 반짝
      ctx.restore();
    };
    const drawCup = (near) => { // 이 좌표계에서 +x 가 머리 바깥쪽
      const side = near ? -1 : 1, cupX = lerp(34, near ? 35.5 : 33, w), cupK = lerp(1.12, near ? 1.19 : 1, w);
      const q = to(side * cupX, 3);
      ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(r + f.sw * side); ctx.scale(tsx * sg * side * bop * cupK, bop * cupK);
      const G = 4.8; // 세로로 긴 컵(사용자): 바닥은 그대로, 위로만 이만큼 더 크다
      ctx.fillStyle = hp.deep; ctx.beginPath(); ctx.ellipse(-3.2 * s, (0.4 - G) * s, 4.4 * s, (7.6 + G) * s, 0, 0, TAU); ctx.fill(); // 머리 쪽 쿠션
      const g = ctx.createRadialGradient(-0.5 * s, (-3.5 - G * 1.6) * s, 1 * s, 1.4 * s, (0.5 - G) * s, (9 + G) * s); // 위쪽이 밝은 볼륨
      g.addColorStop(0, hp.light); g.addColorStop(0.45, hp.col); g.addColorStop(1, hp.deep);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(1.4 * s, (0.5 - G) * s, (7.4 + G * 0.15) * s, (8.4 + G) * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.translate(0, -G * s);
      // 무늬는 가까운 쪽만: 먼 쪽 컵은 바깥 면이 안 보여, 그리면 머리 옆으로 잘려 비친다
      if (near && hp.motif === "star") drawStar(1.8 * s, 1.2 * s, 3.6 * s, ctx.fillStyle);
      else if (near) { // 발바닥: 큰 젤리 하나 + 발가락 셋
        ctx.beginPath(); ctx.ellipse(1.8 * s, 2.6 * s, 2.3 * s, 1.8 * s, 0, 0, TAU);
        for (const [dx, dy] of [[-1.9, -0.9], [0, -1.8], [1.9, -0.9]]) { ctx.moveTo((1.8 + dx + 0.95) * s, (dy + 0.2) * s); ctx.arc((1.8 + dx) * s, (dy + 0.2) * s, 0.95 * s, 0, TAU); }
        ctx.fill();
      }
      ctx.restore();
    };
    if (part === "far" || part === "all") { drawBand(false); drawCup(false); }
    if (part === "band" || part === "all") drawBand(true);
    if (part === "cup" || part === "all") drawCup(true);
  }

  /* ----- 헤드폰 착용(사용자 지시 2026-12-17): 이어폰(에어팟)이 연결된 동안은 노래가 안 나와도 헤드폰을 계속 쓰고 있다 — 연결될 때 한 번 쓰고, 해제될 때 한 번 벗는다.
     노래 시작·끝은 고개 까딱·꼬리 박자·음표만 켜고 끈다(음악 듣기 활동에는 헤드폰 소품이 없다). 호스트(setHeadphones)가 알린다: 맥 = 이어폰이 연결된 동안,
     폰 = 다른 앱이 실제로 소리를 낼 때만(2026-11-20). 처음 알린 값은 이미 낀 채다(연출 없이 — 마당 엔진이 새로 서도 다시 안 쓴다). 바뀌면 HP_HOLD 동안 그대로여야 움직인다
     (블루투스가 깜빡여도 쓰고 벗기가 난사되지 않게). 쓰기: 고양이가 귀를 쫑긋 → 위에서 기울어 떨어져 얹히고(움찔·귀가 띠에 눌림·컵이 달랑) 한 번 튕겨 앉는다.
     벗기: 뒤로 젖혀 들썩(예비) → 벗겨져 포물선으로 날아 바닥에 통통 → 서서 쉬다 한참 뒤 천천히 옅어진다(모자 hatFall 과 같은 결). 누워 자기(깊은 잠)는 벗은 채(사용자 확정) —
     누울 때 미끄러져 벗겨지고, 깨면 다시 쓴다. 움직임 줄이기면 위치는 그대로 두고 천천히 나타나고 사라진다. 그림은 세 겹: 먼 쪽(고양이 뒤) · 가까운 쪽 띠(머리 바로 위 — 쓴 모자·귀는 띠 앞) · 가까운 쪽 컵(얼굴 앞) ----- */
  const HP_HOLD = 1.5;  // 연결·해제가 이만큼(초) 그대로여야 쓰고 벗는다
  const HP_FALL = 0.5;  // 쓰기: 머리 위에서 떨어지는 시간
  const HP_LIFT = 0.28; // 벗기: 들썩이는 예비 시간
  const HP_UP = 95;     // 쓰기: 떨어지기 시작하는 머리 위 높이(S)
  const HP_REST = 21.5; // 띠 가운데(HP_PIVOT)에서 컵 바닥까지(머리 로컬) — 바닥에 선 헤드폰의 높이
  const hp = { want: false, seen: false, pend: 0, on: false, anim: null, col: null, accent: "", sw: { x: 0, v: 0 } };
  /** 헤드폰 색: 쓸 때 한 번 고르고(무늬는 그대로), 포인트 색이 바뀌면 색만 다시 */
  function hpColors() {
    if (!hp.col) hp.col = phoneColors();
    else if (hp.accent !== theme.accent) hp.col = { ...phoneColors(), motif: hp.col.motif };
    hp.accent = theme.accent;
    return hp.col;
  }
  const hpShown = () => hp.on || (!!hp.anim && hp.anim.kind === "don");
  /** 호스트가 알린다. 처음 값은 이미 낀 채, 뒤로는 HP_HOLD 지나서 따른다(hpStep) */
  function setHeadphones(on) {
    hp.want = !!on;
    if (!hp.seen) { hp.seen = true; hp.on = hp.want; hp.pend = 0; if (hp.on) hpColors(); }
  }
  /** 연출 몫(머리 가운데를 축으로): 쓰는 중 = 위에서 기울어 떨어져 수평으로 얹히고 한 번 튕김, 벗는 중 = 뒤로 젖혀 들썩 */
  function hpOff() {
    const A = hp.anim, o = { dy: 0, rot: 0, sw: hp.sw.x * 0.6 };
    if (!A) return o;
    const dir = -cat.face || 1;
    if (A.kind === "don") {
      const k = A.t / HP_FALL;
      if (k < 1) { o.dy = -(1 - k * k) * HP_UP * S; o.rot = -dir * 0.45 * (1 - k); }
      else if (k < 1.6) o.dy = -Math.abs(Math.sin((k - 1) * TAU * 1.6)) * 5 * S * (1 - (k - 1) / 0.6);
    } else if (A.kind === "doff") { const u = smooth(A.t / A.lift), d = A.slip ? -dir : dir; o.dy = -6 * S * u; o.rot = -d * 0.4 * u; } // 누울 땐 고개가 숙여져 앞으로 흘러내린다
    return o;
  }
  const hpAlpha = () => { const A = hp.anim; return !A ? 1 : A.kind === "don" ? smooth(A.t / 0.16) : A.kind === "fade" ? (A.to ? smooth(A.t / 0.3) : 1 - smooth(A.t / 0.3)) : 1; };
  /** 노래가 나오는 동안(이어폰) 컵이 박자마다 통통 — 음악 듣기 활동의 시간. 아니면 null */
  function hpBeat() {
    const A = cat.side && cat.side.key === "music" ? cat.side : cat.act && cat.act.key === "music" ? cat.act : null;
    return A && !A.spk ? A.t : null;
  }
  /** 머리에 쓴 헤드폰의 한 겹: "far"(고양이 뒤) · "band"(머리 바로 위) · "cup"(얼굴 앞) */
  function hpDraw(part) {
    if (!hpShown()) return;
    const a = hpAlpha();
    if (a <= 0.003) return;
    ctx.save();
    if (a < 1) ctx.globalAlpha *= a;
    drawHeadphones(hpColors(), hpBeat(), part, hpFrame(hpOff()));
    ctx.restore();
  }
  /** 쓰고 벗어도 어색하지 않은 때: 서서·앉아·식빵·활동 중. 날거나 구르거나 잡히거나 뛰는 중, 자리를 비운 동안은 기다린다 */
  const hpCalm = () => { const c = cat; return !AWAY && !c.fly && ballK() < 0.05 && ["idle", "walk", "sit", "loaf", "act"].includes(c.mode); };
  function hpDon() {
    hpColors();
    for (const o of leftovers) if (o.kind === "hp" && !o.hurry) { o.hurry = true; o.hurryAt = o.t; } // 앞서 벗어 둔 것은 얼른 옅어진다 — 두 벌이 되지 않게
    if (reduced.matches || STILL) { hp.on = true; hp.anim = { kind: "fade", t: 0, to: true }; return; }
    hp.anim = { kind: "don", t: 0 };
    cat.ears.forEach((e) => (e.v += 2.5)); // 뭔가 떨어진다: 귀가 쫑긋
  }
  function hpDoff(slip) {
    if (reduced.matches || STILL) { hp.anim = { kind: "fade", t: 0, to: false }; return; }
    hp.anim = { kind: "doff", t: 0, slip, lift: slip ? 0.1 : HP_LIFT };
  }
  /** 벗겨져 머리를 떠난다: 그때의 자리·각·머리 모양 그대로 날아가 떨어지고(중력), 바닥에 통통(반발 0.38) → 서서 쉬다 → 한참 뒤 옅어진다 */
  function hpDetach(slip) {
    const c = cat, o = hpOff(), p = hpFrame(o).to(0, HP_PIVOT), dir = (slip ? c.face : -c.face) || 1, hpc = hpColors(), rest = dir * 0.12; // 벗을 땐 뒤로, 누울 땐 숙인 머리에서 앞(코 앞 바닥)으로 흘러내린다
    const F = { x: p[0], y: p[1], a: o.rot, tx: c.turn.x, k: headSize(), sw: o.sw, vx: dir * (slip ? 175 : 140) * S, vy: -(slip ? 120 : 330) * S, w: dir * (slip ? 3 : 6.5), n: 0, lie: false };
    hp.on = false; hp.anim = null;
    c.ears.forEach((e) => (e.v += 3.5)); c.squash.v -= 1.2; // 벗겨지며 귀가 펴진다
    leftovers.push({ kind: "hp", t: 0, life: 5, fade: 1, hurry: false, hurryAt: 0, lieAt: 0,
      step(dt) {
        const h = F;
        if (!h.lie) {
          h.vy += 2000 * S * dt; h.x += h.vx * dt; h.y += h.vy * dt; h.a += h.w * dt;
          if (h.n > 0) h.a = lerp(h.a, rest, 1 - Math.exp(-dt * 9)); // 튕긴 뒤엔 서는 각으로
          const floor = floorY - HP_REST * S * h.k;
          if (h.y > floor) {
            h.y = floor;
            if (h.n === 0) { const d = h.a - rest; h.a = rest + Math.atan2(Math.sin(d), Math.cos(d)); } // 돌며 감긴 각을 가장 가까운 서는 각으로(거꾸로 풀리지 않게)
            if (Math.abs(h.vy) > 110 * S) { h.vy *= -0.38; h.vx *= 0.55; h.w *= 0.4; h.n++; } else { h.lie = true; h.vx = h.vy = h.w = 0; this.lieAt = this.t; }
          }
        }
        let f = h.lie ? 1 - smooth((this.t - this.lieAt - 1.6) / 0.9) : 1;
        if (this.hurry) f = Math.min(f, 1 - smooth((this.t - this.hurryAt) / 0.35));
        this.fade = f;
        if (f <= 0) this.t = Math.max(this.t, this.life);
      },
      box() { return [F.x - 44 * S, F.y - 34 * S, F.x + 44 * S, F.y + 26 * S]; },
      alpha() { return this.fade; },
      drawFront() { ctx.save(); ctx.globalAlpha *= this.fade; drawHeadphones(hpc, null, "all", hpFreeFrame(F)); ctx.restore(); } });
  }
  function hpStep(dt) {
    const c = cat;
    // 음악이 나오는 곳(스피커·이어폰)도 같은 유예 — 헤드폰은 아직 쓴 채인데 몸을 흔들거나 그 반대가 되지 않게
    if (outWant !== MUSIC_OUT) { if ((outPend += dt) >= HP_HOLD) { outPend = 0; MUSIC_OUT = outWant; } } else outPend = 0;
    const swT = !hp.on ? 0 : reduced.matches ? 0 : clamp(-c.vx / (S * 700), -0.32, 0.32) + c.headTilt.x * 0.4; // 걸을 때 컵이 반대쪽으로 달랑
    hp.sw.v += (90 * (swT - hp.sw.x) - 9 * hp.sw.v) * dt; hp.sw.x += hp.sw.v * dt;
    const A = hp.anim;
    if (A) {
      A.t += dt;
      if (A.kind === "don") {
        if (!hp.on && A.t >= HP_FALL) { hp.on = true; c.squash.v -= 1.8; c.ears.forEach((e) => (e.v -= 3)); hp.sw.v += 2.4 * c.face; burst(c.head.x, c.head.y - 30 * S, 4); } // 얹혔다
        if (A.t >= HP_FALL * 1.6) hp.anim = null;
      } else if (A.kind === "doff") { if (A.t >= A.lift) hpDetach(A.slip); }
      else if (A.t >= 0.3) { hp.on = A.to; hp.anim = null; }
      return;
    }
    const lying = c.mode === "lie";
    if (hp.on && lying) { hpDoff(true); return; } // 누워 잔다: 머리가 눕는 동안 미끄러져 벗겨진다
    const target = hp.want && !lying;
    if (target === hp.on) { hp.pend = 0; return; }
    if ((hp.pend += dt) >= HP_HOLD && hpCalm()) { hp.pend = 0; if (target) hpDon(); else hpDoff(false); }
  }

  /**
   * 픽셀 모드의 음표: 기울인 그림을 칸으로 줄이면 머리·기둥·꼬리가 한 덩어리로 뭉갠다(사용자 2026-12-22) — 잔 칸에 맞춘 음표를 칸으로 직접 찍는다.
   * 크기는 원래 음표와 같고(칸 수로 옮긴다), 아주 작아도 머리·기둥·꼬리가 갈리는 만큼은 지킨다. 기울이는 대신 자리가 좌우로 흔들리며 오른다(effects 의 움직임 그대로)
   */
  function drawNotePix(e, a, s) {
    const c = pixNow.base / pixNow.fine, ax = Math.round(-RX * DPR), u = (s * DPR) / c; // c: 잔 칸(기기 px), u: 원래 그림 1 단위가 몇 칸인가
    const i0 = Math.round(((e.x - RX) * DPR - ax) / c), j0 = Math.round(((e.y - RY) * DPR - pixNow.ay) / c);
    const put = (i, j, w, h) => ctx.fillRect(RX + (ax + (i0 + i) * c) / DPR, RY + (pixNow.ay + (j0 + j) * c) / DPR, (w * c) / DPR, (h * c) / DPR);
    const hw = Math.max(3, Math.round(5.6 * u)), hh = Math.max(2, Math.round(4 * u)), H = Math.max(hh + 4, Math.round(13 * u)), t = Math.max(1, Math.round(1.5 * u));
    /** 머리(네 귀를 깎은 타원)와 오른쪽 기둥. (i, j) = 머리의 왼쪽 아래 칸 */
    const one = (i, j) => { if (hh > 2) { put(i + 1, j - hh + 1, hw - 1, 1); put(i, j - hh + 2, hw, hh - 2); put(i, j, hw - 1, 1); } else { put(i, j - 1, hw, 1); put(i, j, hw - 1, 1); } put(i + hw - t, j - H + 1, t, H - hh + 1); };
    ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = theme.accent;
    if (e.two) { // 이은 음표: 기둥 둘 사이가 세 칸은 비게, 가로대는 오른쪽이 한 칸 높다
      const gap = Math.max(hw + 3, Math.round(9 * u)), l = -Math.round((gap + hw) / 2), bar = Math.max(2, Math.round(2.4 * u)), x0 = l + hw - t, half = Math.ceil((gap + t) / 2);
      one(l, 1); one(l + gap, 0);
      put(x0, 1 - H + 1, half, bar); put(x0 + half, -H + 1, gap + t - half, bar);
    } else { // 홑음표: 기둥 끝에서 꼬리가 오른쪽 아래로 두 번 꺾인다
      const l = -Math.round(hw / 2), x = l + hw, f = Math.max(1, Math.round(1.8 * u)), top = -H + 2;
      one(l, 1); put(x, top + 1, f, f + 1); put(x + f, top + 1 + f, f, f + 1);
    }
    ctx.restore();
  }
  function drawNote(e) {
    const a = Math.sin(Math.min(1, e.t / e.life) * Math.PI), s = S * 1.05;
    if (PIXDRAW && pixNow) { drawNotePix(e, a, s); return; }
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(e.x, e.y); ctx.rotate(Math.sin(e.t * 2 + e.ph) * 0.15);
    ctx.fillStyle = ctx.strokeStyle = theme.accent; ctx.lineWidth = 1.6 * s; ctx.lineCap = "round";
    const heads = e.two ? [[-4 * s, 2 * s], [5 * s, 0]] : [[0, 2 * s]];
    for (const [hx, hy] of heads) { ctx.beginPath(); ctx.ellipse(hx, hy, 3 * s, 2.3 * s, -0.4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(hx + 2.6 * s, hy - 0.5 * s); ctx.lineTo(hx + 2.6 * s, hy - 12 * s); ctx.stroke(); }
    ctx.beginPath();
    if (e.two) { ctx.moveTo(heads[0][0] + 2.6 * s, heads[0][1] - 12 * s); ctx.lineTo(heads[1][0] + 2.6 * s, heads[1][1] - 12 * s); }
    else { ctx.moveTo(2.6 * s, -10 * s); ctx.quadraticCurveTo(7 * s, -8 * s, 6 * s, -3 * s); }
    ctx.stroke();
    ctx.restore();
  }

  /* ----- 간식 먹기 ----- */
  function snackStep(A) {
    if (A.bowl.left > 0 && A.t >= A.next) { // 한 입: 사료 한 알이 줄고 '냠'
      A.bowl.left--; A.next += 0.8;
      const c = cat, m = H2W(FO, 14);
      for (let i = 0; i < 3; i++) effects.push({ kind: "crumb", x: m[0] + rand(-4, 4) * S, y: m[1] + 4 * S, vx: rand(-30, 30) * S, vy: rand(-80, -30) * S, t: 0, life: 1.2 });
    }
    if (A.bowl.left === 0 && A.doneT == null && A.t > A.next - 0.8 + 0.75) A.doneT = A.t;
    if (A.doneT != null && A.t - A.doneT > 2.3) endAct();
  }
  function drawBowl(x, left, alpha, id = null, rot = 0) {
    if (alpha <= 0 || solidly({ kind: "bowl", id, x, left, rot })) return;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(x, floorY); ctx.scale(1.25, 1.25); ctx.translate(-x, -floorY); // 고양이 얼굴 크기에 맞게 조금 크게
    const top = floorY - 10 * S;
    ctx.fillStyle = "#c2834a"; // 사료: 그릇 위로 소복이
    for (let i = 0; i < left; i++) {
      const row = i < 4 ? 0 : 1, k = row ? i - 4 : i, n = row ? 3 : 4;
      const px = x + (k - (n - 1) / 2) * 6 * S, py = top - 1.5 * S - row * 4 * S;
      ctx.beginPath(); ctx.ellipse(px, py, 3.4 * S, 2.4 * S, (i % 2 ? 0.3 : -0.3), 0, TAU); ctx.fill();
    }
    ctx.fillStyle = ptc(0.35); // 그릇: 포인트 색
    ctx.beginPath(); ctx.moveTo(x - 17 * S, top); ctx.lineTo(x + 17 * S, top); ctx.quadraticCurveTo(x + 15 * S, floorY, x + 11 * S, floorY);
    ctx.lineTo(x - 11 * S, floorY); ctx.quadraticCurveTo(x - 15 * S, floorY, x - 17 * S, top); ctx.closePath(); ctx.fill();
    ctx.fillStyle = ptc(0.62); ctx.beginPath(); ctx.ellipse(x, top, 17 * S, 2.6 * S, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.globalAlpha = alpha * 0.8; // 생선 무늬 하나
    ctx.beginPath(); ctx.ellipse(x - 1 * S, floorY - 4.5 * S, 3.6 * S, 1.8 * S, 0, 0, TAU); ctx.moveTo(x + 2.5 * S, floorY - 4.5 * S);
    ctx.lineTo(x + 5 * S, floorY - 6.3 * S); ctx.lineTo(x + 5 * S, floorY - 2.7 * S); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ----- 나비 쫓기 ----- */
  const WINGS = [["#ffb3c7", "#ffd9a0"], ["#a8d8ff", "#d6c1ff"], ["#ffe08a", "#ffb38a"]];
  /**
   * 마당에서 나비가 날 곳 [x0, x1, y0, y1]: 고양이 둘레 그리는 영역(placeRegion)과 이 모니터가 겹치는 안쪽. 고양이가 모니터 끝에 있거나
   * 밖으로 들려 나가도 비지 않고 모니터 안쪽으로 모인다. 나비를 이 안에 가두지는 않는다 — 고양이가 멀어지면 여기로 날아온다.
   * 위쪽은 뛰어오른 동안에도 서 있을 때 영역으로 본다: 따라 올라가면 착지한 뒤 나비만 영역 위에 남아 안 보인다
   */
  function flyBox() {
    const c = cat, m = 60 * S, low = floorY - 25 * S, top = Math.min(40 * S, low);
    const y1 = clamp(c.y + RH * 0.3 - 30 * S, top, low);
    const rest = c.mode === "grabbed" ? c.y : Math.max(c.y, floorY - standH() * S);
    return [clamp(c.x - RW / 2 + m, m, W - m), clamp(c.x + RW / 2 - m, m, W - m), clamp(rest - RH * 0.7 + m, top, y1), y1];
  }
  const FLY_FAST = 420; // 마당: 고양이와 멀어진 나비가 날아올 때 가장 빠른 속도(S/초)
  /** 그림판 끝(마당: 그리는 영역·모니터, 앱 패널: 무대)에 가까우면 흐려져, 날개가 잘리기 전에 안 보인다(날개가 옆 16·위 26, 몸이 아래 6 을 차지한다) */
  function flyAlpha(b) {
    const [x0, x1, y0, y1] = paneBox(), d = (v, cut, full) => clamp((v / S - cut) / (full - cut), 0, 1);
    return Math.min(d(b.x - x0, 16, 40), d(x1 - b.x, 16, 40), d(b.y - y0, 26, 40), d(y1 - b.y, 6, 22));
  }
  function spawnButterfly() {
    const c = cat, [x0, x1, y0, y1] = WORLD ? flyBox() : [40 * S, W - 40 * S, -Infinity, Infinity];
    const left = c.x > (x0 + x1) / 2, w = WINGS[Math.floor(Math.random() * WINGS.length)];
    return { x: left ? x0 : x1, y: clamp(floorY - 170 * S, y0, y1), vx: 0, vy: 0, tx: c.x, ty: floorY - 120 * S, rt: 1.5, flap: 0, seed: Math.random() * 9, boost: 0, c1: w[0], c2: w[1] };
  }
  /** 마당의 나비. 날 곳은 고양이를 따라 움직이지만 나비는 밀지 않는다: 목적지만 그 안으로 다시 잡고 멀수록 빨리 날아온다 */
  function butterflyWorldStep(b, dt) {
    const c = cat, [x0, x1, y0, y1] = flyBox();
    const out = Math.hypot(b.x - clamp(b.x, x0, x1), b.y - clamp(b.y, y0, y1));
    if (!b.leave) {
      b.rt -= dt;
      const front = () => { b.tx = c.x + c.face * rand(40, 110) * S; b.ty = floorY - rand(50, 125) * S; }; // 고양이 앞 낮은 곳으로 놀리듯
      if (b.rt <= 0 || Math.hypot(b.tx - b.x, b.ty - b.y) < 12 * S) {
        b.rt = rand(1.6, 3.2);
        if (Math.random() < 0.45) front();
        else { b.tx = rand(x0 + 40 * S, Math.max(x0 + 40 * S, x1 - 40 * S)); b.ty = rand(y0 + 30 * S, Math.max(y0 + 30 * S, y1 - 65 * S)); } // 끝에서 조금 안쪽: 다 와서 돌아설 때 끝에 붙어 꺾이지 않게
      }
      if (out > 40 * S && Math.abs(b.tx - clamp(c.x, x0, x1)) > 150 * S) { b.rt = Math.max(b.rt, 1); front(); } // 멀어졌다: 고양이 곁으로
      if ((c.mode === "air" || c.mode === "crouch") && Math.hypot(b.x - c.head.x, b.y - c.head.y) < 95 * S && b.boost <= 0) { // 덮치려 하면 위로 훌쩍 달아난다
        b.tx = b.x + (Math.sign(b.x - c.x) || 1) * 110 * S; b.ty = b.y - 130 * S; b.rt = 1.3; b.boost = 0.7;
      }
      b.tx = clamp(b.tx, x0, x1); b.ty = clamp(b.ty, y0, y1);
    }
    const px = b.x, py = b.y;
    // 날 곳 끝으로 가던 기세는 끝 가까이에서 미리 줄이고 안쪽으로 돈다(flyTo box) — 휙 달아나다 영역 위로 넘어가지도, 끝에서 꺾여 튕기지도 않게
    flyTo(b, dt, b.leave ? 120 * S : Math.max(b.boost > 0 ? 260 * S : 0, Math.min(FLY_FAST * S, 85 * S + out * 1.5)), [x0, x1, y0, y1]);
    // 모니터 안에 있던 나비는 밖으로 못 나간다. 밖에 있으면(잡혀서 다른 모니터로 넘어왔다, 발판이 바뀌었다) 당기지 않고 날아 들어온다
    const keep = (v, p, lo, hi) => (p >= lo && p <= hi ? clamp(v, lo, hi) : v);
    b.x = keep(b.x, px, 20 * S, W - 20 * S); b.y = keep(b.y, py, 27 * S, floorY - 25 * S);
    b.flap += dt * (b.boost > 0 || out > 40 * S ? 24 : 15);
  }
  /**
   * 목적지로 팔랑팔랑 위아래로 흔들리며. box([x0, x1, y0, y1])가 있으면 그 끝 70 안쪽부터 끝 쪽으로 가는 빠르기를 미리 줄여(가려는 빠르기도,
   * 지금 빠르기도 끝에 가까울수록 더) 안쪽으로 부드럽게 돈다 — 끝에서 꺾이거나 투명한 벽에 부딪혀 튕긴 듯 보이지 않게
   */
  function flyTo(b, dt, sp, box = null) {
    b.boost = Math.max(0, b.boost - dt);
    const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy) || 1, k = 1 - Math.exp(-dt * 2.2);
    let wx = (dx / d) * sp, wy = (dy / d) * sp + Math.sin(time * 7 + b.seed) * 60 * S;
    if (box) {
      const [x0, x1, y0, y1] = box, band = 70 * S, near = (v, p, lo, hi) => 1 - smooth((v < 0 ? p - lo : hi - p) / band); // 끝 쪽으로 가는 중이면 끝에 가까운 만큼 0 → 1
      const nx = near(wx, b.x, x0, x1), ny = near(wy, b.y, y0, y1);
      wx *= 1 - nx; wy *= 1 - ny;
      b.vx *= Math.exp(-dt * 8 * near(b.vx, b.x, x0, x1)); b.vy *= Math.exp(-dt * 8 * near(b.vy, b.y, y0, y1));
    }
    b.vx = lerp(b.vx, wx, k);
    b.vy = lerp(b.vy, wy, k);
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  function butterflyStep(b, dt) {
    if (WORLD) { butterflyWorldStep(b, dt); return; }
    const c = cat;
    b.rt -= dt;
    if (b.rt <= 0 || Math.hypot(b.tx - b.x, b.ty - b.y) < 12 * S) {
      b.rt = rand(1.6, 3.2);
      if (Math.random() < 0.45) { b.tx = c.x + c.face * rand(40, 110) * S; b.ty = floorY - rand(50, 125) * S; } // 고양이 앞 낮은 곳으로 놀리듯
      else { b.tx = rand(50 * S, W - 50 * S); b.ty = rand(40 * S, floorY - 90 * S); }
    }
    // 덮치려 하면 위로 훌쩍 달아난다
    if (b.rt < 99 && (c.mode === "air" || c.mode === "crouch") && Math.hypot(b.x - c.head.x, b.y - c.head.y) < 95 * S && b.boost <= 0) {
      b.tx = b.x + (Math.sign(b.x - c.x) || 1) * 110 * S; b.ty = Math.max(30 * S, b.y - 130 * S); b.rt = 1.3; b.boost = 0.7;
    }
    flyTo(b, dt, (b.boost > 0 ? 260 : 85) * S, b.rt < 99 ? [26 * S, W - 26 * S, 33 * S, floorY - 30 * S] : null); // 떠날 땐(rt 99) 무대 밖으로 — 끝에서 흐려진다
    // 날개가 몸통 위로 24 남짓 솟는다: 위쪽은 그만큼 띄워야 낮은 자리(채팅 바 아래 150px)에서 날개 끝이 안 잘린다
    if (b.rt < 99) { b.x = clamp(b.x, 20 * S, W - 20 * S); b.y = clamp(b.y, 27 * S, floorY - 25 * S); }
    b.flap += dt * (b.boost > 0 ? 24 : 15);
  }
  /** 나비 쪽으로: 멀면 걸어가고, 가까이 낮게 내려오면 엉덩이를 씰룩이다 덮친다. */
  function huntButterfly(A) {
    const c = cat, b = A.b, dx = b.x - c.x, adx = Math.abs(dx), dir = Math.sign(dx) || c.face;
    const low = b.y > floorY - 150 * S;
    if (c.mode === "walk") {
      if (adx < 90 * S || (low && adx < 125 * S && dir === c.face)) { c.vx = 0; c.speed = 0; setMode("idle"); return; }
      const want = clamp(b.x - dir * 80 * S, EDGE * S, W - EDGE * S);
      if (Math.abs(want - c.target) > 30 * S) walkTo(want);
      return;
    }
    if (dir !== c.face && adx > 30 * S && c.modeT > 0.35) { c.face = dir; setMode("idle"); return; }
    if (low && adx < 130 * S && adx > 22 * S && dir === c.face && A.cool <= 0 && c.modeT > 0.5) { c.pounce = b; A.cool = 2.6; jump(); return; } // 덮칠 대상
    const to = b.x - dir * 80 * S; // 마당: 나비가 아직 옆 모니터에서 날아오는 중이어도 이 모니터 안에서 기다린다
    if (adx > 150 * S && c.modeT > 0.6) walkTo(WORLD ? clamp(to, EDGE * S, W - EDGE * S) : to);
  }
  /* 나비(사용자 2026-12-15 — 잎사귀 덩어리 둘처럼 보였다): 옆에서 조금 내려다본 모습. 날개는 몸 축에 달려 있고 날개 칸 좌표는 (u 앞쪽, v 몸에서
     멀어지는 쪽) — 앞날개는 크고 앞·위로, 뒷날개는 작고 둥글게 뒤로. 날갯짓은 가까운 날개가 접힌 모양(위로 세워 먼 날개와 겹친다 — 옆에서 본
     모양)과 펼친 모양(우리 쪽으로 내려와 몸 아래로 살짝) 사이를 오가고, 먼 날개는 위에서 조금만 눕는다. 선 없이 면으로: 먼 날개는 조금 짙게,
     가까운 날개 밑엔 옅은 그림자. 그리는 칸은 그대로(옆 16·위 26·아래 6 — flyAlpha 가 이만큼 끝에서 흐린다) */
  const WING_FORE = [[1.8, 0], [5.6, 5], [7.6, 11.6], [5.2, 14.4], [0.4, 12.6], [-2.4, 8.4], [-1, 2.4]]; // 뿌리 → 앞가장자리 → 끝 → 바깥 가장자리
  const WING_HIND = [[0.4, 0.2], [-0.2, 5.6], [-3, 9.6], [-7.2, 9.2], [-8.8, 5.2], [-6.8, 1.2], [-2.4, 0]];
  const shadeHex = (hex, k) => { const c = mixc(hex2rgb(hex), k >= 0 ? [255, 255, 255] : [60, 44, 66], Math.abs(k)); return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`; };
  function drawButterfly(b, alpha) {
    if (alpha <= 0 || solidly({ kind: "butterfly", id: b, x: b.x, y: b.y, alpha })) return;
    const calm = reduced.matches, k = 0.5 + 0.5 * Math.sin(b.flap * (calm ? 0.35 : 1)), dir = Math.sign(b.vx) || 1, s = S * 1.6;
    const near = calm ? lerp(0.55, 1, k) : lerp(-0.28, 1, k), far = lerp(0.74, 1, k); // 날개 높이(1 = 위로 세움, 0 = 눕힘, 음수 = 우리 쪽으로 내려옴). 움직임 줄이기면 살짝만
    /** 날개 한 장: 뿌리 (hx, 0), 높이 배율 ys, 뿌리에서 rot 만큼 돌린다. 점 사이는 둥글게 잇는다 */
    const wing = (pts, ys, col, hx = 0.6, rot = 0, ox = 0, oy = 0) => {
      const cs = Math.cos(rot), sn = Math.sin(rot), P = pts.map(([u, v]) => { const x = u, y = -v * ys; return [(hx + x * cs - y * sn + ox) * s, (x * sn + y * cs + oy) * s]; });
      ctx.fillStyle = col; ctx.beginPath();
      const n = P.length, m = (i) => [(P[i % n][0] + P[(i + 1) % n][0]) / 2, (P[i % n][1] + P[(i + 1) % n][1]) / 2], m0 = m(n - 1);
      ctx.moveTo(m0[0], m0[1]);
      for (let i = 0; i < n; i++) { const q = m(i); ctx.quadraticCurveTo(P[i][0], P[i][1], q[0], q[1]); }
      ctx.closePath(); ctx.fill();
    };
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(b.x, b.y); ctx.scale(dir, 1); ctx.rotate(-0.15); // 머리를 살짝 들고 난다
    // 먼 날개: 조금 뒤로 물러나 비스듬히, 조금 짙게
    wing(WING_HIND, far, shadeHex(b.c2, -0.2), 0.6, 0.1, -0.7, -0.2);
    wing(WING_FORE, far, shadeHex(b.c1, -0.2), 0.6, 0.1, -0.7, -0.2);
    // 몸: 배(마디 둘이 옅게 비친다)·가슴·머리, 더듬이 둘
    const INK_B = themeDark ? "#d9cfe0" : "#4a3b45"; // 어두운 테마에선 밝게(짙은 몸이 배경에 묻혔다)
    ctx.fillStyle = INK_B;
    ctx.beginPath(); ctx.ellipse(-2.9 * s, 0.5 * s, 3.3 * s, 0.95 * s, -0.12, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.7 * s, 0, 1.75 * s, 1.3 * s, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(2.8 * s, -0.35 * s, 1.05 * s, 0, TAU); ctx.fill();
    ctx.strokeStyle = themeDark ? "rgba(60,44,66,0.3)" : "rgba(255,255,255,0.2)"; ctx.lineWidth = 0.35 * s; ctx.lineCap = "round";
    for (const x of [-2.2, -3.7]) { ctx.beginPath(); ctx.moveTo(x * s, -0.25 * s); ctx.lineTo((x - 0.15) * s, 1.15 * s); ctx.stroke(); }
    ctx.strokeStyle = INK_B; ctx.lineWidth = 0.42 * s;
    for (const [cx, cy, ex, ey] of [[5, -2.6, 6.6, -4.6], [4.2, -3.6, 5, -5.6]]) {
      ctx.beginPath(); ctx.moveTo(3.3 * s, -1 * s); ctx.quadraticCurveTo(cx * s, cy * s, ex * s, ey * s); ctx.stroke();
      ctx.beginPath(); ctx.arc(ex * s, ey * s, 0.42 * s, 0, TAU); ctx.fill(); // 더듬이 끝 방울
    }
    // 가까운 날개: 밑에 옅은 그림자, 뒷날개 위로 앞날개. 무늬는 끝의 짙은 띠와 옅은 점
    ctx.globalAlpha = alpha * 0.14; wing(WING_HIND, near, "#3c2c42", 0.6, 0, -0.35, 0.45); wing(WING_FORE, near, "#3c2c42", 0.6, 0, -0.35, 0.45); ctx.globalAlpha = alpha;
    wing(WING_HIND, near, b.c2);
    wing(WING_HIND.map(([u, v]) => [u * 0.5 - 1.6, v * 0.5 + 1.6]), near, shadeHex(b.c2, 0.45));
    wing(WING_FORE, near, b.c1);
    wing([[5.6, 9.6], [7.6, 11.6], [5.2, 14.4], [0.4, 12.6], [0, 10.4]], near, shadeHex(b.c1, -0.16)); // 앞날개 끝 띠
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    for (const [u, v, r] of [[4.6, 11.9, 0.66], [2.5, 11.5, 0.48]]) { ctx.beginPath(); ctx.ellipse((0.6 + u) * s, -v * near * s, r * s, r * Math.max(0.25, Math.abs(near)) * s, 0, 0, TAU); ctx.fill(); }
    ctx.restore();
  }


  /* ================= 마법(고깔모자·별 지팡이, 사용자 결정 2026-12-15) =================
     쓰는 동안만 있다: 마법 놀이(magic)·띄워 옮기기(물건 carrying 의 float)·지팡이로 조명 켜기(lamp)·마법 부유(날기 탈것 RIDE_SPECS.magic)가 매 스텝 magicUse 를 부르고,
     안 부르면 소품이 쏙 들어간 뒤 magic 을 치운다(null — 안 쓸 땐 계산·그림 0). 구워 두는 그림도 없다.
     - 고깔모자: 머리 리그(H2W)에 붙어 두 귀 사이에 앉는다(귀는 모자 앞으로 나온다 — 헤드폰 띠와 같은 오려 내기). 고깔 끝은
       스프링으로 머리 움직임을 늦게 따라 흔들린다. 머리 옷(wear head)을 쓰고 있으면 모자는 생략한다(겹치지 않게).
     - 별 지팡이: 앞발을 든 자세(hand)면 가까운 앞발(IK 발끝)에 쥐이고, 걷는 동안은 입에 문다(네 발로 걷는다) — 자리는 둘 사이를 잇는다.
     - 별빛 궤도: 타원 고리와 그 위를 도는 작은 별. 뒤 반쪽은 고양이 뒤, 앞 반쪽은 앞에. 움직임 줄이기면 고리만 옅게, 반짝이는 없다.
     색은 털 색에서: 모자는 털 색상을 보라 쪽으로 돌려 털보다 짙거나 옅게, 별은 따뜻한 노랑(털이 노랗면 더 밝게). 선 없이 면과 음영으로 */
  let magic = null;
  const FLOAT_DOWN = 0.5; // 띄운 물건이 내려앉는 시간(초)
  const WAND_STAR = 7.5;  // 지팡이 끝 별의 크기(S)
  /** 지팡이 끝 별의 [x, y, 기운 각] */
  const wandStarAt = () => { const [b, , t] = staffPts(), dx = t[0] - b[0], dy = t[1] - b[1], d = Math.hypot(dx, dy) || 1; return [t[0] + (dx / d) * 4 * S, t[1] + (dy / d) * 4 * S, Math.atan2(dx, -dy) * 0.5]; };
  function magicColors() {
    const { hue, light: L, warm } = wizardTone(hex2rgb(cat.coat.body));
    const at = (s, li) => `hsl(${hue}, ${s}%, ${li}%)`; // warm(노란 털): 별을 더 밝게
    return { light: at(62, L + 15), col: at(54, L), deep: at(48, L - 14), star: warm ? "hsl(48, 100%, 84%)" : "hsl(45, 96%, 66%)", shine: "hsl(52, 100%, 91%)", glow: "hsla(48, 100%, 76%, " };
  }
  /** 이번 스텝에 마법을 쓴다(쓰는 동안 매 스텝). hand: 앞발에 쥔다 · aim: 지팡이 기울기(rad, +면 바라보는 쪽) · orbit: 궤도 { x, y, rx, ry } */
  function magicUse(o = {}) {
    if (!magic) {
      magic = { t: 0, off: -1, need: true, col: magicColors(), tip: new Spring(0), ang: new Spring(1.1), w: 0, hand: false, aim: 0, orbit: null, ok: 0, hx: cat.head.x, tw: 0 };
      if (!STILL) burst(cat.head.x, cat.head.y - 34 * S, 6, magic.col.star);
    }
    const m = magic;
    if (m.off >= 0) { m.off = -1; m.t = 0; } // 들어가던 중이면 다시 '뿅'
    m.need = true; m.hand = !!o.hand; m.aim = o.aim ?? -0.12; m.orbit = o.orbit || null; m.noStar = o.star === false; // star: false = 끝 별이 떠났다(별 타기 — 그 별을 키워 탄다)
  }
  function magicStep(dt) {
    const m = magic;
    if (!m) return;
    m.t += dt;
    if (m.need) m.need = false; else if (m.off < 0) { m.off = 0; m.orbit = null; }
    if (m.off >= 0 && (m.off += dt) > 0.36) { magic = null; return; } // 쏙 들어갔다: 치운다
    const c = cat, hv = (c.head.x - m.hx) / dt; m.hx = c.head.x;
    m.tip.step(clamp(-hv / (40 * S), -9, 9) * (Math.sign(c.turn.x) || 1) - c.headRot * 14, 70, 5, dt); // 고깔 끝: 머리를 늦게 따라간다
    m.w = clamp(m.w + (m.hand ? dt : -dt) / 0.3, 0, 1);
    m.ang.step(m.hand ? m.aim : 1.1 + clamp(-c.vx / (900 * S), -0.2, 0.2) * c.face, 60, 9, dt);
    m.ok = clamp(m.ok + (m.orbit ? dt : -dt) / 0.4, 0, 1);
    if (m.orbit) m.orb = m.orbit; // 사라지는 동안 마지막 자리
    if (!reduced.matches && !STILL && m.off < 0 && (m.tw -= dt) <= 0) { // 별 끝에서 흩어지는 반짝이(적게)
      m.tw = rand(0.3, 0.55);
      const t = staffPts()[2];
      effects.push({ kind: "twinkle", x: t[0] + rand(-5, 5) * S, y: t[1] + rand(-5, 5) * S, vx: rand(-14, 14) * S, vy: rand(-26, -8) * S, t: 0, life: rand(0.5, 0.9), r: rand(1.8, 3), col: m.col.star });
    }
  }
  const magicPop = (m) => (m.off >= 0 ? popOut(m.off) : popIn(m.t));
  function starPath(g, x, y, r, rot = 0) {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = rot - Math.PI / 2 + (i / 10) * TAU, q = i % 2 ? r * 0.52 : r; i ? g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q) : g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    g.closePath();
  }
  /** 통통한 다섯 꼭지 별(모서리는 둥글게 — 같은 색 굵은 선으로 불린다)과 둘레 빛 */
  function drawGlowStar(x, y, r, col, glow = 1, rot = 0) {
    if (solidly({ kind: "star", x, y, r, rot })) return;
    if (glow > 0) {
      const lg = ctx; lg.save();
      const gr = lg.createRadialGradient(x, y, r * 0.3, x, y, r * 2.6);
      gr.addColorStop(0, col.glow + 0.5 * glow + ")"); gr.addColorStop(1, col.glow + "0)");
      lg.fillStyle = gr; lg.beginPath(); lg.arc(x, y, r * 2.6, 0, TAU); lg.fill(); lg.restore();
    }
    ctx.fillStyle = ctx.strokeStyle = col.star; ctx.lineJoin = "round"; ctx.lineWidth = r * 0.4;
    starPath(ctx, x, y, r * 0.8, rot); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col.shine; starPath(ctx, x - r * 0.1, y - r * 0.12, r * 0.4, rot); ctx.fill(); // 가운데 밝은 볼륨
  }
  /** 지팡이의 [아래 끝, 쥔 자리, 별 자리] — 입(걷는 동안)과 가까운 앞발(든 자세) 사이를 잇는다 */
  function staffPts() {
    const m = magic, c = cat, mo = H2W(MOUTH[0] - 2, MOUTH[1] - 3), paw = c.legs[NEAR_FRONT].footW, w = smooth(m.w);
    const gx = lerp(mo[0], paw[0], w), gy = lerp(mo[1], paw[1] - 2 * S, w), a = m.ang.x, dx = Math.sin(a) * c.face, dy = -Math.cos(a);
    const len = 44 * S, lo = lerp(0.42, 0.22, w), up = Math.max(0, gy - dy * len * lo - floorY); // 아래 끝이 바닥을 뚫지 않게(내려앉는 순간)
    return [[gx - dx * len * lo, gy - dy * len * lo - up], [gx, gy - up], [gx + dx * len * (1 - lo), gy + dy * len * (1 - lo) - up]];
  }
  function drawStaff() {
    const m = magic, [b, g, t] = staffPts(), dx = t[0] - b[0], dy = t[1] - b[1], d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    withPop(g[0], g[1], magicPop(m), () => {
      const w0 = 1.9 * S, w1 = 1.35 * S, gr = ctx.createLinearGradient(b[0] - nx * w0, b[1] - ny * w0, b[0] + nx * w0, b[1] + ny * w0);
      gr.addColorStop(0, "#d6a873"); gr.addColorStop(0.55, "#b98a58"); gr.addColorStop(1, "#8a6442"); // 나무: 한쪽이 밝은 둥근 막대
      ctx.fillStyle = gr; ctx.beginPath();
      ctx.moveTo(b[0] - nx * w0, b[1] - ny * w0); ctx.lineTo(t[0] - nx * w1, t[1] - ny * w1); ctx.lineTo(t[0] + nx * w1, t[1] + ny * w1); ctx.lineTo(b[0] + nx * w0, b[1] + ny * w0);
      ctx.arc(b[0], b[1], w0, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.closePath(); ctx.fill();
      const pulse = reduced.matches ? 0.8 : 0.75 + 0.25 * Math.sin(m.t * 4.2);
      if (!m.noStar) drawGlowStar(t[0] + (dx / d) * 4 * S, t[1] + (dy / d) * 4 * S, WAND_STAR * S, m.col, pulse, Math.atan2(dx, -dy) * 0.5);
    });
  }
  function drawWizHat() {
    const m = magic, c = cat, col = m.col, bx = 0, by = -24.5, h = 44, bend = -9 + m.tip.x, N = 9;
    const mid = (u) => [bx + bend * Math.pow(u, 2.2), by - h * (u - 0.1 * u * u * u)], hw = (u) => 17.5 * Math.pow(1 - u, 0.9) + 0.9;
    const edge = (u0, u1) => { // 고깔의 u0~u1 띠(왼쪽 가장자리로 올라가 오른쪽으로 내려온다)
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const u = lerp(u0, u1, i / N), q = mid(u), p = H2W(q[0] - hw(u), q[1]); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
      for (let i = N; i >= 0; i--) { const u = lerp(u0, u1, i / N), q = mid(u), p = H2W(q[0] + hw(u), q[1]); ctx.lineTo(p[0], p[1]); }
      ctx.closePath();
    };
    const ell = (cy, rx, ry) => { ctx.beginPath(); for (let i = 0; i < 22; i++) { const a = (i / 22) * TAU, p = H2W(bx + Math.cos(a) * rx, cy + Math.sin(a) * ry); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.closePath(); };
    const a = H2W(bx, by);
    withPop(a[0], a[1], magicPop(m), () => {
      ctx.save();
      const clip = new Path2D(); // 두 귀를 뺀 곳: 귀가 챙 앞으로 쫑긋 나온다
      clip.rect(-1e5, -1e5, 2e5, 2e5);
      addEar(clip, -1, earAng(c.ears[0].x)); addEar(clip, 1, earAng(c.ears[1].x));
      ctx.clip(clip, "evenodd");
      ctx.fillStyle = "rgba(50,32,60,0.14)"; ell(by + 2.6, 29.5, 6.2); ctx.fill(); // 털 위에 얹힌 그림자
      const l = H2W(bx - 29, by), r = H2W(bx + 29, by), g = ctx.createLinearGradient(l[0], l[1], r[0], r[1]);
      g.addColorStop(0, col.light); g.addColorStop(0.5, col.col); g.addColorStop(1, col.deep);
      ctx.fillStyle = g; ell(by + 0.4, 29, 5.8); ctx.fill(); // 챙
      edge(0, 1); ctx.fill();                              // 고깔
      ctx.fillStyle = col.deep; edge(0.05, 0.19); ctx.fill(); // 띠
      ctx.restore();
      // 챙의 앞 반쪽: 귀 밑동 앞을 지난다(귀는 챙을 뚫고 올라온 것처럼 보인다)
      ctx.fillStyle = g; ctx.beginPath();
      for (let i = 0; i <= 14; i++) { const t = (i / 14) * Math.PI, p = H2W(bx + Math.cos(t) * 29, by + 0.4 + Math.sin(t) * 5.8); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
      for (let i = 14; i >= 0; i--) { const t = (i / 14) * Math.PI, p = H2W(bx + Math.cos(t) * 29, by + 0.4 + Math.sin(t) * 1.6); ctx.lineTo(p[0], p[1]); }
      ctx.closePath(); ctx.fill();
      const s = mid(0.46), sp = H2W(s[0] + 2.5, s[1]);
      drawGlowStar(sp[0], sp[1], 5 * S * Math.max(0.2, Math.abs(c.turn.x)), col, 0, -0.2); // 별 장식
    });
  }
  /** 쓰는 소품 층: 얼굴 다음, 내민 앞발보다 먼저(지팡이를 쥔 발이 자루 위에 온다) */
  function drawMagicWear() {
    if (!magic) return;
    if (!worn.head) drawWizHat();
    drawStaff();
  }
  /** 별빛 궤도의 반쪽: front = 앞 반쪽(아래), 아니면 뒤 반쪽(위) */
  function drawOrbit(front) {
    const m = magic, o = m && m.orb;
    if (!o || m.ok <= 0.01) return;
    ctx.save(); ctx.globalAlpha = m.ok * (reduced.matches ? 0.5 : 1);
    ctx.strokeStyle = m.col.glow + "0.55)"; ctx.lineWidth = 1.5 * S; ctx.lineCap = "round";
    ctx.beginPath(); ctx.ellipse(o.x, o.y, o.rx, o.ry, 0, front ? 0 : Math.PI, front ? Math.PI : TAU); ctx.stroke();
    if (!reduced.matches) for (let i = 0; i < 3; i++) {
      const a = m.t * 1.7 + (i * TAU) / 3, sn = Math.sin(a);
      if (sn > 0 === front) drawStar(o.x + Math.cos(a) * o.rx, o.y + sn * o.ry, (2.6 + 1.2 * sn) * S, m.col.star);
    }
    ctx.restore();
  }
  /** 띄운 물건의 자리(가운데 x, 아래 y): 떠오르는 중·떠 있는 중·내려앉는 중 */
  function floatSpot(it) {
    let x = it.p.x, y = it.p.y + (reduced.matches ? 0 : Math.sin(time * 2.4) * 2.5 * S);
    if (it.from) { const k = smooth((time - it.t0) / 0.6); x = lerp(it.from[0], x, k); y = lerp(it.from[1], y, k); }
    if (it.to) { const k = smooth((time - it.dn) / FLOAT_DOWN); x = lerp(x, it.to[0], k); y = lerp(y, it.to[1], k); }
    return [x, y];
  }
  function floatStep(it, dt) {
    const c = cat, d = carryDims(it), h = d ? d[1] : 20 * S, w = d ? d[0] : 20 * S;
    const T = [c.x + c.face * (46 * S + w / 2), floorY - 40 * S]; // 머리 앞, 물건 폭만큼 더 앞에(몸을 안 가린다)
    if (!it.p) { it.p = new Spring2(T[0], T[1]); it.pt = T; }
    follow(it.p, T[0], T[1], it.pt[0], it.pt[1], 55, 9, dt); it.pt = T;
    const [x, y] = floatSpot(it);
    magicUse({ hand: c.mode === "act", aim: 0.45, orbit: { x, y: y - h * 0.45, rx: w * 0.5 + 9 * S, ry: 5 * S + h * 0.12 } });
  }
  function drawFloat(it) {
    const d = carryDims(it);
    if (!d || !it.p || !magic) return;
    const [x, y] = floatSpot(it), r = Math.max(d[0], d[1]) * 0.72 + 4 * S, cy = y - d[1] / 2;
    const lg = ctx; lg.save();
    const gr = lg.createRadialGradient(x, cy, r * 0.2, x, cy, r); // 별빛에 감싸인다
    gr.addColorStop(0, magic.col.glow + "0.34)"); gr.addColorStop(1, magic.col.glow + "0)");
    lg.fillStyle = gr; lg.beginPath(); lg.arc(x, cy, r, 0, TAU); lg.fill(); lg.restore();
    d[2](x, y);
  }

  defineActivity("magic", { // 앉아서 별 지팡이를 휘두른다: 휘두를 때마다 별이 하나씩 떠오르고(셋까지), 별빛 궤도가 몸 둘레를 돈다
    name: "마법 놀이", label: "마법 부리는 중", keepOnGrab: false,
    start(A) { A.stars = []; A.swing = 0; },
    step(A, dt) {
      const c = cat, sw = Math.sin((A.t * TAU) / 2.6), tip = magic ? staffPts()[2] : [c.head.x, c.head.y];
      magicUse({ hand: true, aim: -0.1 + 0.42 * sw, orbit: { x: c.x + c.face * 4 * S, y: floorY - 34 * S, rx: 60 * S, ry: 13 * S } });
      const n = Math.floor(A.t / 2.6 + 0.25); // 휘두름의 꼭대기마다
      if (n > A.swing && A.t > 0.9) {
        A.swing = n;
        if (A.stars.length < 3) { const i = A.stars.length; A.stars.push({ x: tip[0], y: tip[1], t: 0, ph: i * 2.1, dx: (i - 1) * 36 - 8, dy: 46 + (i % 2) * 16 }); }
        else if (!reduced.matches) burst(tip[0], tip[1], 5, magic.col.star);
      }
      for (const s of A.stars) { // 머리 위 제자리로 떠올라 둥실거린다
        s.t += dt;
        const tx = c.head.x + c.face * s.dx * S, ty = Math.max(14 * S, c.head.y - s.dy * S) + (reduced.matches ? 0 : Math.sin(A.t * 2 + s.ph) * 3 * S), k = 1 - Math.exp(-dt * 2.4);
        s.x = lerp(s.x, tx, k); s.y = lerp(s.y, ty, k);
      }
    },
    pose(A, ramp) {
      const c = cat, sw = Math.sin((A.t * TAU) / 2.6), up = Math.max(0, sw);
      const paw = () => [ahead(17 + 4 * sw), c.head.y + (17 - 6 * up) * S];
      return {
        sit: true, expr: "happy", ear: 0.08, tt: -0.05 * ramp, look: magic ? staffPts()[2] : null,
        feetW: ramp, feet: { [NEAR_FRONT]: paw }, pawFront: true, pawBeans: false,
        tail: sitTail({ sway: 8, period: 2.6, still: 0.1, flick: [3, 6, 12, 0.4] }),
      };
    },
    drawFront(A) { if (magic) for (const s of A.stars) withPop(s.x, s.y, popIn(s.t), () => drawGlowStar(s.x, s.y, 5.2 * S, magic.col, 0.8, Math.sin(A.t * 1.3 + s.ph) * 0.25)); },
    end(A) { // 떠 있던 별도 쏙
      const col = magic ? magic.col : magicColors();
      for (const s of A.stars) leftovers.push({ kind: "prop", layer: "front", anchor: () => [s.x, s.y], draw: () => drawGlowStar(s.x, s.y, 5.2 * S, col, 0.8), t: 0, life: 0.36 });
    },
  });

  /* ================= 활동 모듈 =================
     활동 하나 = defineActivity 하나. 순서대로 버튼이 생긴다. 소품 그리기·계획 같은 도우미는 각 활동 바로 위에 둔다. */

  defineActivity("draw", { // 앉아서 앞발로 붓을 쥐고 이젤에 그림 하나를 획마다 그린다. 눈은 붓 끝을 따라간다
    name: "그림 그리기", label: "그림 그리는 중", room: 96,
    start(A, kit) {
      A.r = easelRect(); A.push = 0; A.fitted = false; // 자리는 앉은 뒤(EASEL_AT) 털 폭을 재서 정한다 — 그때 '뿅'
      A.paint = document.createElement("canvas"); A.paint.width = 180; A.paint.height = 160;
      A.plan = planPainting(); A.si = 0; A.d = 0; A.hold = -1; A.slide = 0; A.away = cat.face; A.travel = 0; A.tip = null;
      kit.back(() => [A.r.cx, floorY], () => drawEasel(A.r, A.paint, A.slide * A.away), { delay: EASEL_AT, tiny: true });
    },
    // 무대가 바뀌었다: 그리던 그림(획·종이)은 그대로 두고 이젤만 새 자리·새 배율로(털로 민 거리도 같이). 붓은 다음 점에서 다시 잡는다
    restage(A) { A.r = easelRect(A.push); A.tip = [A.r.cx, A.r.cy]; A.from = A.tip; A.travel = 0; },
    step(A, dt) {
      if (!A.fitted && A.t >= EASEL_AT) { A.fitted = true; A.push = easelPush(A.r); A.r = easelRect(A.push); burst(A.r.cx, A.r.cy); }
      paintStep(A, dt);
    },
    pose(A, ramp) {
      const done = A.hold >= 0;
      return {
        sit: true, ear: -0.04, lid: done ? null : 0.12, expr: done ? "happy" : "idle", look: done ? null : A.tip, feetW: ramp,
        feet: A.tip ? { [NEAR_FRONT]: () => pawFor(A.tip, A.r.push) } : null,
        tail: sitTail({ sway: 6, period: 2.8, still: 0.1, flick: [2, 5, 14, 0.4] }),
      };
    },
    drawFront(A) {
      if (cat.mode !== "act" || !A.tip) return;
      const paw = cat.legs[NEAR_FRONT].footW;
      withPop(paw[0], paw[1], popIn(A.t - EASEL_AT), () => drawBrush(A)); // 이젤과 같이
    },
  });

  // 음악 듣기: 주 활동이면 앉아서 듣고, 곁들임이면 하던 일을 하며 듣는다(걷기·식빵·타이핑…, docs/neko-activity-mix.md).
  // 헤드폰은 이 활동 몫이 아니다 — 이어폰이 연결된 동안 늘 쓰고 있다(setHeadphones). 노래 시작·끝은 고개 까딱·꼬리 박자·음표만 켜고 끈다.
  // 곁들일 땐 귀만 정하고(쓴 헤드폰이 누른다) 고개 까딱·꼬리 박자·몸 통통은 overlay 로 더한다. 걸을 땐 박자를 걸음에 싣는다
  const movingNow = () => cat.mode === "walk" || isRoam();
  /* 음악이 나오는 곳(호스트 setMusicOut — 맥 Core Audio·폰 AVAudioSession 이 가른다, 사용자 결정 2026-12-16): 이어폰이면 차분히 고개를 까딱이며 듣고
     (헤드폰은 setHeadphones 가 따로 — 연결된 동안 늘), 스피커면 헤드폰 없이 신나서 몸을 흔들며 둘레로 음표(포인트 색)가 퐁퐁. 듣는 중에 바뀌면 HP_HOLD 지나
     그 자리에서 바뀐다(활동은 안 다시 시작한다). 처음 알린 값은 바로. 호스트가 알리기 전엔 이어폰(예전 모습) */
  let MUSIC_OUT = "earbuds", outWant = "earbuds", outSeen = false, outPend = 0;
  function setMusicOut(o) {
    const v = o === "speaker" ? "speaker" : "earbuds";
    outWant = v;
    if (!outSeen) { outSeen = true; MUSIC_OUT = v; outPend = 0; }
  }
  /** 스피커: 머리 둘레 여기저기(양옆·위아래)에서 음표가 퐁 */
  function spawnNoteAround() {
    if (STILL) return;
    const c = cat, side = Math.random() < 0.5 ? -1 : 1;
    effects.push({ kind: "note", x: c.head.x + side * rand(22, 52) * S, y: c.head.y - rand(-10, 30) * S, vx: side * rand(4, 14) * S, vy: -rand(20, 34) * S, t: 0, life: 2, ph: Math.random() * 6, two: Math.random() < 0.45 });
  }
  defineActivity("music", { // 박자(96 BPM)에 맞춰 고개를 까딱(스피커면 신나서 몸을 흔들며), 꼬리도 두 박자에 한 번, 음표가 떠오른다
    name: "음악 듣기", label: "음악 듣는 중", keepOnGrab: true,
    start(A) {
      A.noteT = 0.3; A.spk = MUSIC_OUT === "speaker";
      if (A.spk) spawnNoteAround();
    },
    step(A, dt) {
      A.spk = MUSIC_OUT === "speaker"; // 듣는 중에 나오는 곳이 바뀌면(유예 뒤) 활동을 다시 시작하지 않고 모습만 바뀐다
      A.noteT -= dt;
      if (A.noteT > 0) return;
      if (A.spk) { A.noteT = (movingNow() ? 0.9 : 0.42) * (reduced.matches ? 3 : 1); spawnNoteAround(); } // 스피커: 자주, 움직임 줄이기면 드문드문
      else { A.noteT = movingNow() ? 1.1 : 0.62; if (!reduced.matches) spawnNote(); } // 움직이는 동안은 음표를 줄인다
    },
    overlay(A, ramp) {
      const walking = cat.mode === "walk", ph = walking ? cat.gait * TAU * 2 : A.t * 1.6 * TAU, beat = Math.max(0, Math.sin(ph)); // 걸을 땐 한 걸음에 한 번
      if (A.spk) { // 신나서: 고개를 크게 까딱, 몸을 앞뒤로 흔들며 통통, 꼬리를 두 박자에 한 번 크게(움직임 줄이기면 작게)
        const k = ramp * (reduced.matches ? 0.35 : 1);
        return { tt: (walking ? 0.08 : 0.16) * beat * k, tilt: walking ? 0 : 0.05 * Math.sin(ph / 2) * k, dy: walking ? 0 : 2 * beat * k, sq: walking ? 0 : -0.035 * beat * k, tail: 14 * Math.sin(ph / 2) * k, ear: 0.1 * beat * k };
      }
      return { tt: (walking ? 0.05 : 0.09) * beat * ramp, sq: walking ? 0 : -0.025 * beat * ramp, tail: 6 * beat * ramp };
    },
    pose(A, ramp) {
      const ph = A.t * 1.6 * TAU, beat = Math.max(0, Math.sin(ph));
      if (A.spk) {
        const k = reduced.matches ? 0.35 : 1;
        return {
          sit: true, expr: "happy", ear: 0.16 + 0.1 * beat * k, tt: (0.05 + 0.15 * beat * k) * ramp, tilt: 0.05 * Math.sin(ph / 2) * k * ramp, dy: 2 * beat * k * ramp,
          sq: 1 - 0.035 * beat * k * ramp, tail: sitTail({ sway: reduced.matches ? 6 : 16, period: 2 / 1.6, still: 0, flick: null }),
        };
      }
      return {
        sit: true, expr: "happy", ear: hp.on ? 0.22 : 0.08, tt: (0.04 + 0.09 * beat) * ramp, sq: 1 - 0.025 * beat * ramp, // 쓴 헤드폰이 귀를 누른다
        tail: sitTail({ sway: 10, period: 2 / 1.6, still: 0, flick: null }), // 바닥에 둔 꼬리 끝으로 박자를 톡톡
      };
    },
  });

  defineActivity("butterfly", { // 걸어서 쫓다가, 낮게 내려오면 엉덩이를 씰룩이다 덮친다. 나비는 위로 달아난다
    name: "나비 쫓기", label: "나비 쫓는 중", roam: true, keepOnGrab: true,
    start(A) { A.b = spawnButterfly(); A.cool = 1.2; burst(A.b.x, A.b.y, 7, A.b.c1); },
    step(A, dt) { A.cool -= dt; butterflyStep(A.b, dt); },
    wander: huntButterfly,
    look: (A) => [A.b.x, A.b.y],
    drawFront(A) { withPop(A.b.x, A.b.y, popIn(A.t), () => drawButterfly(A.b, WORLD ? flyAlpha(A.b) : 1)); }, // 앱 패널은 노는 동안 무대 안에 가둔다(butterflyStep) — 떠날 때만 끝에서 흐려진다
    end(A) { // 멀리 날아가며 사라진다
      const b = A.b;
      if (WORLD) { // 고양이 반대쪽 위로, 날 곳(모니터·그리는 영역) 안에서. 그쪽이 막혔으면 반대로
        const [x0, x1, y0, y1] = flyBox(), away = b.x < cat.x ? -1 : 1, dir = (away < 0 ? b.x - x0 : x1 - b.x) < 100 * S ? -away : away;
        b.leave = true; b.tx = clamp(b.x + dir * 160 * S, x0, x1); b.ty = clamp(b.y - 220 * S, y0, y1);
      } else { b.tx = b.x + (b.x < W / 2 ? -1 : 1) * 300 * S; b.ty = -60 * S; b.rt = 99; }
      leftovers.push({ kind: "butterfly", t: 0, life: 1.8, b, step: (dt) => butterflyStep(b, dt), alpha: (k) => (1 - k) * flyAlpha(b), drawFront(k) { drawButterfly(b, this.alpha(k)); } });
    },
  });

  defineActivity("snack", { // 그릇에 고개를 묻고 한 알씩 '냠', 다 먹으면 입맛을 다시고 뿌듯하게
    name: "간식 먹기", label: "간식 먹는 중", room: 82,
    start(A, kit) {
      const bowl = (A.bowl = { x: ahead(64), left: 7 }); A.next = 1.05; A.doneT = null;
      kit.front(() => [bowl.x, floorY], () => drawBowl(bowl.x, bowl.left, 1, bowl));
      burst(bowl.x, floorY - 12 * S);
    },
    step: (A) => snackStep(A),
    pose(A, ramp) {
      const c = cat, done = A.doneT == null ? -1 : A.t - A.doneT;
      const down = done < 0 ? ramp : 1 - smooth(done / 0.5);
      const chew = done < 0 && A.t > 0.95 ? Math.max(0, Math.sin((A.t - 0.95) * 13)) : 0;
      return {
        tilt: 0.15 * down, dy: 3 * down, ear: 0.08, tt: 0.3 * down,
        head: (anc) => [lerp(anc[0], A.bowl.x - c.face * 7 * S, down), lerp(anc[1], floorY - 37 * S + chew * 1.6 * S, down)],
        expr: (done < 0 && A.t > 1.05) || done >= 0.4 ? "happy" : "idle", // 냠냠 먹는 동안은 웃는 눈(오물오물은 머리 까딱으로)
      };
    },
  });

  defineActivity("stretch", { // 앞발을 앞으로 쭉 뻗고 가슴을 낮춰 엉덩이를 들고, 눈을 꼭 감고 고개를 젖힌다. 끝나면 원래대로
    name: "기지개", label: "기지개 켜는 중",
    step(A) { if (A.t > 3.0) endAct(); },
    pose(A) {
      const c = cat, t = A.t, a = t < 0.7 ? smooth(t / 0.7) : t < 2.2 ? 1 : 1 - smooth((t - 2.2) / 0.7);
      const yawn = t > 0.9 && t < 2.05 ? Math.sin((Math.PI * (t - 0.9)) / 1.15) : 0;
      return {
        tilt: 0.3 * a, dy: 6 * a, sq: 1 - 0.05 * a, ear: 0.15 * a,
        feet: {
          0: (L, h) => [h[0] - c.face * 5 * a * S, gnd(true)], 2: (L, h) => [h[0] - c.face * 6 * a * S, gnd(false)],
          1: (L, h) => [h[0] + c.face * (2 + 24 * a) * S, gnd(true)], 3: (L, h) => [h[0] + c.face * (2 + 27 * a) * S, gnd(false)],
        },
        head: (anc) => [anc[0] + c.face * 8 * a * S, anc[1] + 7 * a * S], tt: 0.05 * a - 0.28 * yawn,
        lid: a > 0.5 ? 1 : null, expr: "idle",
        tail: { base: 250, curl: 2, hook: 8, sway: 0, flick: null, dyn: { w0: 6, zeta: 0.8, grav: 0, inert: 0.4 } },
      };
    },
  });

  /* ----- 노트북 타이핑 ----- */
  const newLine = () => ({ w: 0, max: rand(0.35, 0.85), c: Math.floor(Math.random() * 4), ind: Math.floor(Math.random() * 3) });
  function drawLaptop(lap) {
    if (solidly({ kind: "laptop", id: lap, x: lap.x, lines: lap.lines, press: lap.press, blink: Math.floor(time * 2.4) % 2 === 0 })) return;
    const f = lap.face, x = lap.x, s = S * PROP, sx = x + f * 9 * s, sw = 32 * s, sh = 23 * s, sb = floorY - 4 * s;
    ctx.fillStyle = ptc(-0.5); roundRect(ctx, sx - sw / 2, sb - sh, sw, sh, 2.5 * s); ctx.fill();               // 화면 테두리: 짙은 포인트 색
    ctx.fillStyle = "#1f2633"; roundRect(ctx, sx - sw / 2 + 2 * s, sb - sh + 2 * s, sw - 4 * s, sh - 5 * s, 1.5 * s); ctx.fill();
    const cols = ["#7fd1a8", "#f7c76b", "#8ab4ff", "#f49ac1"], lx = (ln) => sx - sw / 2 + (4 + ln.ind * 3) * s, ly = (i) => sb - sh + (4.2 + i * 2.8) * s;
    lap.lines.forEach((ln, i) => { if (ln.w > 0) { ctx.fillStyle = cols[ln.c]; roundRect(ctx, lx(ln), ly(i), ln.w * (sw - 12 * s), 1.5 * s, 0.7 * s); ctx.fill(); } });
    const li = lap.lines.length - 1, last = lap.lines[li]; // 깜빡이는 커서
    if (Math.floor(time * 2.4) % 2 === 0) { ctx.fillStyle = "#e8e6ef"; ctx.fillRect(lx(last) + last.w * (sw - 12 * s) + 0.8 * s, ly(li) - 0.3 * s, 1.2 * s, 2.1 * s); }
    const kx = Math.min(x - f * 22 * s, x + f * 12 * s); // 키보드: 바닥에 납작하게, 고양이 쪽으로
    ctx.fillStyle = ptc(0.55); roundRect(ctx, kx, floorY - 4.5 * s, 34 * s, 4.5 * s, 1.5 * s); ctx.fill(); // 키보드: 옅은 포인트 색
    ctx.fillStyle = ptc(0.85); for (let i = 0; i < 6; i++) ctx.fillRect(kx + (3 + i * 5) * s, floorY - 4 * s, 3.4 * s, 1.4 * s);
  }
  defineActivity("typing", { // 두 앞발로 번갈아 톡톡(누를 때 내려가고 떼면 올라온다), 화면엔 코드가 한 줄씩
    name: "노트북 타이핑", label: "타이핑하는 중", room: 80,
    start(A, kit) {
      const lap = (A.lap = { x: ahead(50), face: cat.face, lines: [newLine()], keyT: 0.25, paw: 0, press: [0, 0] });
      kit.back(() => [lap.x, floorY], () => drawLaptop(lap));
      burst(lap.x + cat.face * 9 * S * PROP, floorY - 18 * S * PROP);
    },
    step(A, dt) {
      const lap = A.lap;
      lap.press = lap.press.map((v) => Math.max(0, v - dt * 7));
      // 쉼(setRest): 다른 앱에서 타이핑을 멈췄다. 키 위에 발만 얹고 화면을 보며 가끔 천천히 깜빡인다(글자 안 늘어남)
      A.rk = (A.rk || 0) + ((A.rest ? 1 : 0) - (A.rk || 0)) * Math.min(1, dt * 5);
      if (A.rest) {
        A.blink = (A.blink ?? rand(1.5, 3)) - dt;
        if (A.blink < -0.5) A.blink = rand(3, 5);
        return;
      }
      lap.keyT -= dt;
      if (lap.keyT <= 0 && A.t > 0.6) {
        lap.keyT = rand(0.1, 0.2); lap.paw ^= 1; lap.press[lap.paw] = 1;
        const ln = lap.lines[lap.lines.length - 1];
        ln.w += rand(0.05, 0.1);
        if (ln.w > ln.max) { lap.lines.push(newLine()); if (lap.lines.length > 6) lap.lines.shift(); }
        if (Math.random() < 0.05) say("탁탁", lap.x - cat.face * 6 * S, floorY - 30 * S, null, 0.7);
      }
    },
    pose(A, ramp) {
      const c = cat, lap = A.lap, k = S * PROP, keyY = floorY - 6 * k, r = smooth(A.rk || 0);
      const up = (i) => lerp((1 - lap.press[i]) * 5, 6.5, r) * S; // 쉴 땐 키 위에 살짝 띄워 둔다
      const blink = A.rest && A.blink < 0 ? Math.sin(Math.PI * (-A.blink / 0.5)) : 0;
      return {
        sit: true, ear: lerp(-0.05, 0.06, r), lid: lerp(0.2, 0.12, r) + 0.85 * blink, expr: "idle", tt: 0.08 + 0.07 * r, // 화면을 보며 고개 살짝 갸웃
        look: [lap.x + c.face * 9 * k, floorY - (17 + 2 * r) * k], feetW: ramp,
        feet: { [NEAR_FRONT]: () => [lap.x - c.face * 11 * k, keyY - up(0)], [FAR_FRONT]: () => [lap.x - c.face * 5 * k, keyY - 2.5 * S - up(1)] },
        tail: calmTail(4, [3, 7, 10, 0.4]),
      };
    },
  });

  /* ----- 신문 읽기 ----- */
  function drawPaper(np) {
    if (solidly({ kind: "news", id: np, x: np.x, page: np.page, flip: np.flip })) return;
    const s = S * PROP, f = np.face, x = np.x, pw = 21 * s, ph = 30 * s, top = floorY - 34 * s;
    ctx.fillStyle = "#c3905f"; ctx.fillRect(x - 1.2 * s, top + ph - 1 * s, 2.4 * s, floorY - top - ph + 1 * s); // 받침대
    roundRect(ctx, x - 9 * s, floorY - 2.2 * s, 18 * s, 2.2 * s, 1 * s); ctx.fill();
    const page = (w, seed, back) => { // 가운데 접힌 곳에서 w 만큼(음수면 반대쪽). back = 넘어가는 종이의 뒷면
      const xl = Math.min(x, x + w), aw = Math.abs(w);
      if (aw < 0.5) return;
      ctx.fillStyle = back ? "#ece7dc" : "#f7f4ec"; ctx.fillRect(xl, top, aw, ph);
      if (back) return;
      ctx.fillStyle = "#5a5560"; ctx.fillRect(xl + aw * 0.1, top + 3 * s, aw * 0.8, 3 * s); // 제목
      ctx.fillStyle = "#c9c4cf";
      for (let i = 0; i < 6; i++) ctx.fillRect(xl + aw * 0.1, top + (9 + i * 3.4) * s, aw * (i === 5 ? 0.5 : 0.8), 1.3 * s);
      if (seed % 2 === 0) { ctx.fillStyle = ["#9fd0f0", "#f5c4a0", "#bfe3b0"][seed % 3]; ctx.fillRect(xl + aw * 0.12, top + 9 * s, aw * 0.38, 8 * s); } // 사진
    };
    const k = np.flip;
    page(f * pw, np.page * 2 + 1, false);                                // 먼 쪽 면
    page(-f * pw, k >= 0 ? np.page * 2 + 2 : np.page * 2, false);       // 고양이 쪽 면(넘기는 중엔 다음 장이 보인다)
    if (k >= 0) page(-f * pw * Math.cos(Math.PI * k), np.page * 2, k > 0.5); // 넘어가는 종이
    ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(x - 0.6 * s, top, 1.2 * s, ph);
  }
  defineActivity("reading", { // 줄을 따라 눈이 움직이고, 가끔 앞발로 한 장 넘긴다
    name: "신문 읽기", label: "신문 읽는 중", room: 96,
    start(A, kit) {
      const np = (A.np = { x: ahead(37 + 21 * PROP), face: cat.face, flip: -1, nextFlip: 3, page: 0 }); // 가까운 쪽 가장자리는 그대로
      kit.back(() => [np.x, floorY], () => drawPaper(np));
      burst(np.x, floorY - 20 * S * PROP);
    },
    step(A, dt) {
      const np = A.np;
      if (np.flip < 0 && A.t >= np.nextFlip) np.flip = 0;
      if (np.flip >= 0) { np.flip += dt / 0.7; if (np.flip >= 1) { np.flip = -1; np.page++; np.nextFlip = A.t + rand(3.2, 4.8); } }
    },
    pose(A) {
      const c = cat, np = A.np, s = S * PROP, pw = 21 * s, top = floorY - 34 * s, k = np.flip;
      const line = Math.floor(A.t / 1.4) % 5, u = (A.t % 1.4) / 1.4;
      const look = k >= 0 ? [lerp(np.x - c.face * pw, np.x, k), top + 12 * s]
        : [lerp(np.x - c.face * pw * 0.85, np.x + c.face * pw * 0.85, u), top + 9 * s + line * 3.4 * s];
      // 앞발은 종이 귀퉁이를 반쯤만 밀어 주고, 나머지는 종이가 스스로 넘어간다(커진 신문의 가운데까지는 닿지 않아서)
      const kk = Math.max(0, k), near = np.x - c.face * (pw - 3 * S);
      const paw = [lerp(near, np.x - c.face * pw * 0.4, smooth(Math.min(1, kk * 1.6))), top + 16 * s - Math.sin(Math.PI * kk) * 6 * S];
      return { sit: true, ear: 0, lid: 0.15, expr: "idle", tt: 0.07, look, feetW: k >= 0 ? Math.sin(Math.PI * Math.min(1, k * 1.15)) : 0, feet: { [NEAR_FRONT]: () => paw }, tail: calmTail(3) };
    },
  });

  /* ----- 발도장 ----- */
  function cellCenter(cal, col, row) { // 달력 칸 가운데. col 0 이 고양이 쪽. cal.sc: 크기 배율(달력 보기·지우기는 크게)
    const k = cal.sc || 1, w = 34 * S * k, top = floorY - 36 * S * k, near = cal.x - (cal.face * w) / 2;
    return [near + cal.face * (col + 0.5) * (w / 5), top + 8 * S * k + (row + 0.5) * 6 * S * k];
  }
  function drawPawPrint(x, y, s) {
    ctx.fillStyle = "#f2a7b8";
    ctx.beginPath(); ctx.ellipse(x, y + 0.8 * s, 2.2 * s, 1.8 * s, 0, 0, TAU); ctx.fill();
    for (const [dx, dy] of [[-2.2, -1.6], [-0.75, -2.6], [0.75, -2.6], [2.2, -1.6]]) { ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, 0.8 * s, 0, TAU); ctx.fill(); }
  }
  function drawCalendar(cal) {
    if (solidly({ kind: "calendar", id: cal, x: cal.x, sc: cal.sc || 1, marks: cal.marks.map((m) => ({ col: m.col, row: m.row, k: popIn(time - m.t0)[0] * (1 - (m.fade || 0)) })) })) return;
    const s = S * (cal.sc || 1), w = 34 * s, h = 34 * s, x0 = cal.x - w / 2, top = floorY - 36 * s;
    ctx.fillStyle = "#c3905f"; ctx.fillRect(cal.x - 1.2 * s, top + h - 2 * s, 2.4 * s, floorY - top - h + 2 * s); // 받침
    roundRect(ctx, cal.x - 9 * s, floorY - 2.2 * s, 18 * s, 2.2 * s, 1 * s); ctx.fill();
    ctx.fillStyle = "#fbfaf6"; roundRect(ctx, x0, top, w, h, 2 * s); ctx.fill();
    ctx.fillStyle = ptc(0.25); roundRect(ctx, x0, top, w, 7 * s, 2 * s); ctx.fill(); ctx.fillRect(x0, top + 4 * s, w, 3 * s); // 머리: 포인트 색
    ctx.fillStyle = "#eeeaf1";
    for (let col = 1; col < 5; col++) ctx.fillRect(x0 + (col * w) / 5 - 0.3 * s, top + 8 * s, 0.6 * s, h - 9 * s);
    for (let r = 1; r < 4; r++) ctx.fillRect(x0 + 1 * s, top + (8 + r * 6) * s - 0.3 * s, w - 2 * s, 0.6 * s);
    ctx.fillStyle = "#d9d3df"; // 날짜 자리
    for (let r = 0; r < 4; r++) for (let col = 0; col < 5; col++) { const [cx, cy] = cellCenter(cal, col, r); ctx.beginPath(); ctx.arc(cx - 1.6 * s, cy - 1.6 * s, 0.6 * s, 0, TAU); ctx.fill(); }
    for (const m of cal.marks) {
      const [cx, cy] = cellCenter(cal, m.col, m.row), a = 1 - (m.fade || 0);
      if (a <= 0) continue;
      ctx.save(); ctx.globalAlpha *= a; withPop(cx, cy, popIn(time - m.t0), () => drawPawPrint(cx, cy, s)); ctx.restore();
    }
  }
  defineActivity("stamp", { // 앞발을 번쩍 들었다가 달력 칸에 꾹, 젤리 발자국이 뿅. 두 번 찍고 뿌듯하게
    name: "발도장", label: "발도장 찍는 중", room: 70,
    start(A, kit) {
      const pick = (c0, c1) => [c0 + Math.floor(Math.random() * (c1 - c0 + 1)), Math.floor(Math.random() * 4)];
      const cal = (A.cal = { x: ahead(48), face: cat.face, marks: [], plan: [pick(0, 1), pick(1, 2)], done: 0 });
      kit.back(() => [cal.x, floorY], () => drawCalendar(cal));
      burst(cal.x, floorY - 18 * S);
    },
    step(A) {
      const cal = A.cal;
      cal.plan.forEach(([col, row], k) => {
        if (A.t >= 0.7 + k * 1.6 + 0.47 && cal.done <= k) {
          cal.done = k + 1; cal.marks.push({ col, row, t0: time });
          const p = cellCenter(cal, col, row); say("꾹", p[0], p[1] - 12 * S); burst(p[0], p[1], 5, ptc(0.4));
        }
      });
      if (A.t > 0.7 + 1.6 * (cal.plan.length - 1) + 2.0) endAct();
    },
    pose(A) {
      const c = cat, cal = A.cal;
      let w = 0, pt = null;
      cal.plan.forEach(([col, row], k) => {
        const u = A.t - (0.7 + k * 1.6);
        if (u < 0 || u > 1.05) return;
        const cc = cellCenter(cal, col, row);
        if (u < 0.35) { pt = [cc[0] - c.face * 3 * S, cc[1] - 14 * S]; w = smooth(u / 0.35); }          // 번쩍
        else if (u < 0.5) { const e = smooth((u - 0.35) / 0.15); pt = [cc[0] - c.face * 3 * S * (1 - e), lerp(cc[1] - 14 * S, cc[1], e)]; w = 1; } // 꾹
        else if (u < 0.75) { pt = cc; w = 1; }
        else { const e = smooth((u - 0.75) / 0.15); pt = [cc[0] - c.face * 4 * S * e, cc[1] - 6 * S * e]; w = 1 - smooth((u - 0.75) / 0.3); } // 살짝 떼면서 내린다
      });
      const happy = A.t > 0.7 + 1.6 * (cal.plan.length - 1) + 0.8;
      return { sit: true, ear: -0.05, expr: happy ? "happy" : "idle", lid: happy ? null : 0.1, look: !happy && pt ? pt : null, feetW: w, feet: pt ? { [NEAR_FRONT]: () => pt } : null, tail: calmTail(5) };
    },
  });

  const bez2 = (a, b, c2, t) => [lerp(lerp(a[0], b[0], t), lerp(b[0], c2[0], t), t), lerp(lerp(a[1], b[1], t), lerp(b[1], c2[1], t), t)];
  /** 머리 좌표의 얼굴 점 q 에 발을 댄다. 앉으면 머리가 어깨보다 뒤에 있어서 발이 얼굴을 따라가면 가슴 속으로 접혀 들어간다.
   *  그래서 발은 가슴 앞의 편한 자리(어깨에서 위로 el 도, 다리 길이의 0.85)에 두고, 기준 얼굴 점 refQ 가 거기 오도록
   *  머리를 앞-아래로 내민다(최대 maxMove). 실제 얼굴 점 q 는 그 머리 자리에서 계산하고, 다리로 닿는 데까지만 간다.
   *  머리를 얼마나 옮길지는 A.headOff 에 남겨 head 훅이 쓴다. */
  function pawToFace(A, L, h, q, refQ, el, nod, maxMove = 24) {
    const c = cat, anc = A.anc || c.headAnc, nat = (L.def.a + L.def.b) * c.ll.len * S;
    const face = (p) => { const [rx, ry] = rotv(p[0] * c.turn.x * S, p[1] * S, c.headRot); return [anc[0] + nod[0] + rx, anc[1] + nod[1] + ry]; };
    const M = [h[0] + c.face * Math.cos(el) * nat * 0.85, h[1] - Math.sin(el) * nat * 0.85], F = face(refQ);
    let ox = M[0] - F[0], oy = M[1] - F[1];
    const om = Math.hypot(ox, oy), lim = maxMove * S;
    if (om > lim) { ox *= lim / om; oy *= lim / om; }
    A.headOff = [nod[0] + ox, nod[1] + oy]; L.onFace = [q[0] - FO, q[1]];
    const Q = face(q), px = Q[0] + ox - h[0], py = Q[1] + oy - h[1], d = Math.hypot(px, py), R = nat * 0.95, t = d > R ? R / d : 1;
    return [h[0] + px * t, h[1] + py * t];
  }

  defineActivity("groom", { // 앞발을 입 앞에 들고 할짝할짝 → 고개를 숙여 그 발로 볼에서 코까지 쓸어내리기 세 번
    name: "세수", label: "세수하는 중",
    pose(A) {
      const c = cat, u = A.t % 5.2;
      const lickQ = [FO + 9, 21], cheekQ = [FO + 12, 4];
      let w = 1, tt = 0.1, q = lickQ, nod = [0, 0], k = 0;
      const dip = smooth((u - 2.05) / 0.3) * (1 - smooth((u - 4.25) / 0.3)); // 닦는 동안 고개를 발 쪽으로
      if (u < 0.45) w = smooth((u - 0.1) / 0.35); // 앉는 동안 잠깐 기다렸다가 든다
      else if (u < 2.05) { const b = Math.max(0, Math.sin((u - 0.45) * TAU * 2.5)); tt = 0.14 + 0.1 * b; nod = [0, 1.5 * b * S]; } // 핥을 때마다 고개를 까딱
      else if (u < 4.45) tt = 0.16;
      else { w = 1 - smooth((u - 4.45) / 0.6); tt = 0.06; }
      if (u >= 2.05 && u < 4.85) { // 닦기: 눈 위 → 볼 → 코, 살짝 띄워 다시 위로. 들어갈 때·나올 때는 핥던 자리와 섞는다
        const j = ((u - 2.05) / 0.8) % 1, s0 = [FO + 3, -6], s1 = [FO + 13, 2], s2 = [FO + 20, 13];
        let qs, e;
        if (j < 0.62) { e = smooth(j / 0.62); qs = bez2(s0, s1, s2, e); if (u < 4.45) tt = 0.16 + 0.1 * e; }
        else { e = smooth((j - 0.62) / 0.38); qs = bez2(s2, [FO + 26, 0], s0, e); if (u < 4.45) tt = 0.22 - 0.06 * e; }
        k = smooth((u - 2.05) / 0.3) * (1 - smooth((u - 4.45) / 0.4));
        q = [lerp(lickQ[0], qs[0], k), lerp(lickQ[1], qs[1], k)];
      }
      nod = [nod[0] + c.face * 3 * S * dip, nod[1] + 4 * S * dip];
      return {
        sit: true, ear: 0.1 + 0.15 * dip, lid: 1, tt, expr: "idle", feetW: w, feet: { [NEAR_FRONT]: (L, h) => pawToFace(A, L, h, q, [lerp(lickQ[0], cheekQ[0], k), lerp(lickQ[1], cheekQ[1], k)], lerp(1.0, 1.1, k), nod) },
        pawFront: w > 0.05,
        head: (anc) => { A.anc = anc; const o = A.headOff || [0, 0]; return [anc[0] + o[0] * w, anc[1] + o[1] * w]; }, tail: calmTail(4),
      };
    },
  });


  /* ----- 꾹꾹이 ----- */
  function drawBlanket(bl) {
    if (solidly({ kind: "blanket", id: bl, x: bl.x, dents: bl.dents })) return;
    const s = S, w = 64 * s, x0 = bl.x - w / 2, th = 7 * s;
    const top = (x) => { let d = 0; bl.px.forEach((px, k) => { d += bl.dents[k] * 2.2 * s * Math.exp(-((x - px) ** 2) / (2 * (5 * s) ** 2)); }); return floorY - th + d; }; // 앞발에 눌려 패인다
    ctx.fillStyle = ptc(0.7); // 담요: 옅은 포인트 색
    ctx.beginPath(); ctx.moveTo(x0, floorY);
    for (let i = 0; i <= 24; i++) { const x = x0 + (w * i) / 24, edge = Math.min(i, 24 - i); ctx.lineTo(x, top(x) + (edge < 2 ? (2 - edge) * 1.8 * s : 0)); }
    ctx.lineTo(x0 + w, floorY); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.45)"; // 누빔 선
    for (let i = 1; i < 6; i++) { const x = x0 + (w * i) / 6; ctx.fillRect(x - 0.6 * s, top(x) + 1.5 * s, 1.2 * s, th - 2.5 * s); }
  }
  defineActivity("knead", { // 담요를 앞발로 번갈아 꾹꾹(담요가 눌려 패인다), 눈은 행복하게 감고 골골
    name: "꾹꾹이", label: "꾹꾹이 하는 중", room: 60,
    start(A, kit) {
      const bl = (A.bl = { x: ahead(26), dents: [0, 0], px: [0, 0] }); A.purrT = 1.2;
      kit.back(() => [bl.x, floorY], () => drawBlanket(bl));
      burst(bl.x, floorY - 5 * S);
    },
    step(A, dt) {
      A.purrT -= dt;
      if (A.purrT <= 0) { A.purrT = 1.7; say("골골", cat.head.x + cat.face * 30 * S, cat.head.y - 30 * S, null, 1.2); }
    },
    pose(A, ramp) {
      const c = cat, bl = A.bl, top = floorY - 7 * S, ph = A.t * TAU * 1.5, lift = (k) => Math.max(0, Math.sin(ph + k * Math.PI)) * 6 * S;
      bl.dents = [0, 1].map((k) => (1 - lift(k) / (6 * S)) * ramp);
      bl.px = [c.legs[NEAR_FRONT].footW[0], c.legs[FAR_FRONT].footW[0]];
      return {
        tilt: -0.05, dy: 2 * ramp, ear: 0.18, expr: "happy", tt: 0.05 + 0.03 * Math.sin(ph * 2), feetW: ramp,
        feet: { [NEAR_FRONT]: () => [bl.x + c.face * 6 * S, top + 2 * S - lift(0)], [FAR_FRONT]: () => [bl.x - c.face * 2 * S, top - 0.5 * S - lift(1)] },
        tail: { base: 238, curl: 3, hook: 14, sway: 6, period: 3, still: 0, flick: null, dyn: TAIL_CALM },
      };
    },
    end(A) { A.bl.dents = [0, 0]; },
  });

  /* ----- 털실 공놀이 ----- */
  /**
   * 공이 굴러다닐 폭: 자리의 실제 끝(공 반지름 + 2 안)까지. 끝에 닿은 공은 튕겨 돌아온다(ballStep). 화면 모드에선 화면 끝이다 —
   * 옆 모니터로 열린 가장자리라도 공은 넘어가지 않는다.
   * 예전엔 고양이가 공 뒤로 돌아갈 자리를 남기려고 양 끝 EDGE + 50 안쪽을 벽으로 써서, 자리가 한참 남았는데 공이 '투명 벽'에 튕겼다.
   * 이제 고양이는 걸을 수 있는 끝에서 앞발을 뻗어 끝에 붙은 공을 끌어낸다(pawReach).
   * 좁은 자리(사이드바 220px)는 걷는 폭이 거의 없어, 전처럼 걸을 수 있는 끝에 서서 앞발이 닿는 데(EDGE - 44)까지만 굴린다.
   */
  function yarnBounds(pane = WORLD) {
    const r = 11 * S, [lo, hi] = W - 2 * (EDGE + 50) * S >= 120 * S ? [r, W - r] : [Math.max(r, (EDGE - 44) * S), Math.min(W - r, W - (EDGE - 44) * S)];
    if (!pane) return [lo, hi];
    // 마당: 그림판(고양이 둘레) 안에서만 구른다 — 공 뒤로 풀린 실(40)까지 끝에 안 걸리게. 고양이가 따라가면 그림판도 따라간다.
    // 그림판 끝이 모니터 끝이면(고양이가 모니터 끝 가까이라 그림판이 더 못 따라간다) 모니터 벽(lo·hi — 튕기고 끌어낸다)만 쓴다: 여기에도 여백을 두면
    // 공이 벽보다 44 안에서 멈춰 고양이가 공 뒤에 설 수 있다고 보고 밀기만 되풀이했다(사용자 2026-12-15: 끼어서 무한 발차기)
    const [x0, x1] = paneBox(), m = r + 44 * S, a = x0 > 0.5 ? Math.max(lo, x0 + m) : lo, b = x1 < W - 0.5 ? Math.min(hi, x1 - m) : hi;
    return a <= b ? [a, b] : [(a + b) / 2, (a + b) / 2];
  }
  /**
   * 바라보는 쪽 x 에 놓인 물건을 앞발로 칠 수 있나. 앞발 자리(ahead 44)에서 물건까지 바라보는 쪽으로 잰 거리로 본다.
   * push: 앞발 앞이거나 발밑 — 밀어 찬다. pull: 앞발보다 멀다 — 뻗어서 이쪽으로 끌어낸다(끝에 붙어 뒤로 못 돌아갈 때).
   * 둘 사이에 빈틈이 없어서, 걸을 수 있는 끝에 선 고양이는 끝까지 굴러간 공도 늘 친다(구석에서 헛발질만 되풀이하지 않는다).
   */
  function pawReach(x, near = 22) {
    const d = (x - ahead(44)) * cat.face;
    if (d > -50 * S && d < near * S) return "push";
    if (d >= near * S && d < 75 * S) return "pull";
    return null;
  }
  function ballStep(b, dt) {
    const [lo, hi] = yarnBounds(false); // 무대·모니터 끝(벽)에선 튕긴다
    if (WORLD) { // 마당 그림판 끝(보이지 않는 벽)은 튕기지 않는다: 남은 거리만큼만 빨라서 다가가며 느려져 선다
      const [a, z] = yarnBounds(true), room = b.vx > 0 ? z - b.x : a - b.x;
      if (b.vx > 0 ? b.x <= z : b.x >= a) b.vx = Math.sign(b.vx) * Math.min(Math.abs(b.vx), Math.max(0, Math.abs(room)) * 3);
    }
    b.x += b.vx * dt; b.vx *= Math.exp(-dt * 1.3);
    if (b.x < lo) { b.x = lo; b.vx = Math.abs(b.vx) * 0.6; } else if (b.x > hi) { b.x = hi; b.vx = -Math.abs(b.vx) * 0.6; }
    b.rot += (b.vx / b.r) * dt;
    if (Math.abs(b.vx) > 5 * S) b.trail = -Math.sign(b.vx);
    if (b.x - lo < 44 * S) b.trail = 1; else if (hi - b.x < 44 * S) b.trail = -1; // 벽(무대·모니터 끝) 가까이에선 풀린 실(40)이 안쪽으로 — 끝 밖으로 안 나간다
  }
  /* 털실 공(사용자 2026-12-15 — 평면 스티커 같았다): 바닥 그림자 위에, 위가 밝고 아래가 짙은 둥근 공. 실 다발이 세 방향으로 감긴 결은 구르는
     만큼 같이 돌고(b.rot), 결 위에도 명암을 한 번 더 얹어 둥글게 보인다. 풀린 실은 공 아래쪽 표면에서 나와 바닥으로 내려앉아 구불구불 이어진다
     (닿는 거리는 그대로 — 공 가운데에서 40). 색은 포인트 색 계열(ptc) */
  /** 털실 공 몸통(그림자·풀린 실 없이): 가운데 (x, y), 감긴 결이 rot 만큼 돈다. 털실 놀이 공·줄 타기 손에 쥔 뭉치가 같이 쓴다 */
  function paintYarnBall(x, y, r, rot, col) {
    if (r < 0.3 * S) return;
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.1, x, y, r);
    g.addColorStop(0, ptc(0.5)); g.addColorStop(0.55, col); g.addColorStop(1, ptc(-0.08));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
    ctx.lineWidth = Math.min(0.85 * S, r * 0.09); ctx.lineCap = "round";
    [0, 1.05, 2.2].forEach((a0, gi) => { // 다발 셋: 다발마다 나란한 실 여섯(공 위의 나란한 감김 = 긴 축이 같은 타원들), 밝은 실·짙은 실이 번갈아
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = i % 2 ? "rgba(255,255,255,0.36)" : "rgba(60,44,66,0.17)";
        ctx.beginPath(); ctx.ellipse(x, y, r * 1.04, r * (0.1 + 0.135 * i), rot + a0, gi % 2 ? 0 : Math.PI, gi % 2 ? Math.PI : TAU); ctx.stroke();
      }
    });
    const sh = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.3, x, y, r * 1.02); // 결 위의 명암: 아래·가장자리가 짙다
    sh.addColorStop(0, "rgba(60,44,66,0)"); sh.addColorStop(0.6, "rgba(60,44,66,0.04)"); sh.addColorStop(1, "rgba(60,44,66,0.3)");
    ctx.fillStyle = sh; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    ctx.fillStyle = "rgba(255,255,255,0.28)"; ctx.beginPath(); ctx.ellipse(x - r * 0.36, y - r * 0.45, r * 0.3, r * 0.2, -0.6, 0, TAU); ctx.fill(); // 윗빛
    ctx.restore();
  }
  function drawYarn(b) {
    if (solidly({ kind: "yarn", id: b, x: b.x, y: floorY - b.r, r: b.r, vx: b.vx })) return;
    const x = b.x, y = floorY - b.r, r = b.r, s = S, t = b.trail;
    ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(x, floorY + 0.6 * s, r * 0.95, 2.2 * s, 0, 0, TAU); ctx.fill();
    paintYarnBall(x, y, r, b.rot, b.col);
    // 풀린 실: 공 아래쪽 표면 → 바닥 → 구불구불
    const P = [[x + t * r * 0.5, y + r * 0.55], [x + t * r * 0.95, floorY - 2.2 * s]];
    for (let i = 2; i <= 8; i++) P.push([x + t * i * 5 * s, floorY - 1.2 * s - Math.sin(i * 1.3 + b.rot) * 1.5 * s]);
    ctx.strokeStyle = ptc(0.08); ctx.lineWidth = 1.4 * s; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) ctx.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    ctx.lineTo(P[P.length - 1][0], P[P.length - 1][1]); ctx.stroke();
  }
  /** 끌어낼 때 공 속도: 고양이 너머로 70~120 더 굴러가게(구름 감쇠 1.3 이면 굴러가는 거리 = 속도 / 1.3) */
  const pullSpeed = (x) => (Math.abs(cat.x - x) + rand(70, 120) * S) * 1.3;
  function huntYarn(A) { // 공 뒤까지 걸어가서, 서면 앞발로 툭
    const c = cat, b = A.ball, dir = Math.sign(b.x - c.x) || c.face, raw = b.x - dir * 44 * S, want = clamp(raw, EDGE * S, W - EDGE * S);
    const rolling = Math.abs(b.vx) > 70 * S;
    if (c.mode === "walk") {
      if (offBy(want) < 6 * S && !rolling) { c.vx = 0; c.speed = 0; setMode("idle"); return; }
      if (Math.abs(want - c.target) > 10 * S) walkTo(want);
      return;
    }
    if (rolling) return; // 굴러가는 동안은 눈으로만 쫓는다
    if (offBy(want) > 12 * S && c.modeT > 0.25) { walkTo(want); return; }
    if (dir !== c.face && c.modeT > 0.3) { c.face = dir; setMode("idle"); return; }
    // 공 뒤로 못 돌아가면(벽 쪽에 붙음) 늘 끌어낸다 — 벽 쪽으로 밀면 튕겨 나왔다 다시 밀기를 되풀이했다. 쳐도 공이 안 움직였으면(still) 끌어낸다
    if (A.cool <= 0 && c.modeT > 0.35) { A.swipe = 0; A.pull = (A.still >= 2 || Math.abs(raw - want) > 12 * S) && pawReach(b.x) !== null; setMode("act"); }
  }
  defineActivity("yarn", {
    name: "털실 공놀이", label: "털실 공 노는 중", roam: true, keepOnGrab: true,
    start(A, kit) {
      const [lo, hi] = yarnBounds();
      const ball = (A.ball = { x: clamp(ahead(78), lo, hi), vx: 0, rot: 0, r: 9 * S, col: ptc(0.2), trail: -cat.face }); // 털실: 포인트 색
      A.cool = 0.6; A.swipe = -1; A.still = 0; A.hitX = null;
      kit.back(() => [ball.x, floorY], () => drawYarn(ball));
      burst(ball.x, floorY - 9 * S, 7, ball.col);
    },
    step(A, dt) {
      A.cool -= dt; ballStep(A.ball, dt);
      if (cat.mode !== "act" || A.swipe < 0) return;
      const prev = A.swipe; A.swipe += dt;
      const how = prev < 0.27 && A.swipe >= 0.27 && pawReach(A.ball.x);
      if (how) { // 툭! 끌어낼 땐 고양이 너머까지 이쪽으로
        // 지난번 친 뒤로 공이 거의 안 움직였으면 헛발질: 둘째부터 끌어내고(huntYarn), 넷째면 놀이를 끝낸다 — 어디에 끼어도 무한 발차기는 없다
        A.still = A.hitX != null && Math.abs(A.ball.x - A.hitX) < 4 * S ? (A.still || 0) + 1 : 0; A.hitX = A.ball.x;
        if (A.still >= 4) { endAct(); return; }
        A.ball.vx = A.pull ? -cat.face * pullSpeed(A.ball.x) : cat.face * rand(170, 300) * S; A.cool = 0.5; say("톡", A.ball.x, floorY - 26 * S);
      }
      if (A.swipe > 0.5) { A.swipe = -1; setMode("idle"); }
    },
    wander: huntYarn,
    look: (A) => [A.ball.x, floorY - A.ball.r],
    pose(A) { // 공을 향해 앞발을 뒤로 뺐다가 툭. 끌어낼 땐 공 너머로 뻗어 이쪽으로
      const c = cat, u = Math.max(0, A.swipe), b = A.ball, hit = [b.x - (A.pull ? -1 : 1) * c.face * 7 * S, floorY - b.r * 0.9], up = [ahead(30), floorY - 22 * S];
      let pt, w;
      if (u < 0.2) { pt = up; w = smooth(u / 0.2); }
      else if (u < 0.3) { const e = smooth((u - 0.2) / 0.1); pt = [lerp(up[0], hit[0], e), lerp(up[1], hit[1], e)]; w = 1; }
      else { pt = hit; w = 1 - smooth((u - 0.3) / 0.2); }
      return { tilt: 0.05, ear: -0.12, expr: "curious", look: [b.x, floorY - b.r], feetW: w, feet: { [NEAR_FRONT]: () => pt }, reach: A.pull ? { [NEAR_FRONT]: 1.5 } : null,
        tail: { base: 214, curl: 4, hook: 10, sway: 8, period: 1.2, still: 0, flick: null, dyn: { w0: 5, zeta: 0.5, grav: 0.1, inert: 1 } } };
    },
  });

  /* ----- 로봇청소기 타기(사용자 결정 2026-12-15 — 고양이가 로봇청소기 타고 다니는 짤처럼) -----
     청소기가 '뿅' 나오면 폴짝 올라타 앉고(오래 타면 식빵), 1~2분 바닥을 천천히 돌아다닌다. 벽·무대 끝·모니터 끝에 닿으면 살짝 튕겨 멈췄다가
     돌아서고, 가끔(정해진 때마다 — 확률 없이) 제자리에서 빙글 돈다. 네코는 청소기에 실려 가며 몸이 따라 흔들리고 멈출 때 관성으로 쏠린다(스프링).
     다 타면 폴짝 내리고 청소기는 쏙. 잡히면 내려 잡히고 청소기는 쏙. 안 탈 땐 아무것도 없다(상태는 활동 A 에만) */
  const VAC = { r: 52, h: 13, speed: 46, up: 8.6 }; // 반지름·높이·빠르기(S) — 고양이 몸(약 95)만 한 납작한 원통(사용자: 크게, 납작하게, 조금만 더 두껍게)
  // up = 바닥선 위로 띄운 만큼: 브러시 끝·그림자가 바닥선에 닿는다. 마당은 바닥선이 화면 맨 아래라 그 밑에 그리면 잘린다(사용자 2026-12-16)
  /** 고양이만(몸에 딸린 점까지) 옆으로 dx 옮긴다 — 청소기에 실려 갈 때. transformWorld 의 고양이 몫만(소품·효과는 그대로) */
  function slideCat(dx) {
    const c = cat, mp = (p) => (p ? [p[0] + dx, p[1]] : p);
    c.x += dx; c.head.x += dx; c.headAnc = [c.headAnc[0] + dx, c.headAnc[1]];
    for (const L of c.legs) { L.foot.x += dx; L.hipW = mp(L.hipW); L.knee = mp(L.knee); L.footW = mp(L.footW); L.pt = mp(L.pt); }
    for (const j of c.jig) j.gx += dx;
    for (const t of c.tail) { t.x += dx; t.px += dx; }
    c.scruff.x += dx;
    if (c.tailRoot.init) c.tailRoot.x += dx; // 꼬리가 옮겨진 만큼을 빠르기로 읽어 튕기지 않게
    if (c.target != null) c.target += dx;
  }
  /**
   * 타는 동안(정한 시간까지) 감독이 다른 활동을 보내면 받아 두고 다 탄 뒤 내려서 넘긴다 — 쓰다듬기·앱을 쓰는 것으로 계획이 바뀌어도 청소기가
   * 도중에 사라지지 않게(사용자 2026-12-15). 잡히면 그때 내린다(grab — keepOnGrab 아님). 내리는 중이면 그대로 넘긴다
   */
  function vacuumHold(A, next) { if (A.stage === "off") return false; A.held = true; A.next = next; return true; }
  /** 다른 장소로 나선다: 시간이 남았어도 멈춰 서서 내린다(안 그러면 다 탈 때까지 못 나가 순간이동했다). 아직 안 올라탔으면 그만둔다 */
  function vacuumStop(A) { if (A.stage === "call") endAct(); else A.dur = 0; }
  /** 청소기가 다닐 수 있는 가운데 자리 범위: 걷는 끝(EDGE)까지 — 옆 모니터로 열린 끝이어도 이 모니터 안에서만 */
  const vacSpan = () => [EDGE * S + 6 * S, W - EDGE * S - 6 * S];
  /** 청소기 그림: 납작한 원통(옆에서 본 둥근 몸 + 위 뚜껑 타원), 앞쪽 범퍼 띠, 위 버튼 하나, 바닥 그림자. 선 없이 면과 옅은 그늘 — 색은 다 포인트 색에서
   *  (설정 › 포인트 색상을 바꾸면 같이 바뀐다, 사용자 2026-12-15): 몸은 옅은 포인트 색, 뚜껑은 더 옅게, 범퍼 띠는 짙게, 버튼은 또렷하게 */
  function drawVacuum(v, stage) {
    if (solidly({ kind: "vacuum", id: v, x: v.x, vx: v.v, dir: v.dir || 1, spin: v.spin, stage, dust: v.dust || [] })) return;
    // 로봇청소기(사용자 2026-12-16 — 사진처럼): 위에서 조금 내려다본 납작한 원통 — 넓은 윗면 타원과 곧은 옆면, 옆면을 두르는 띠, 윗면 뒤쪽의 작은
    // 둥근 탑, 앞쪽 버튼. 원래 흰 물건이라 따뜻한 흰 바탕에 포인트 색은 띠·탑 줄·버튼·브러시(사용자가 고른 시안 D)
    const s = S, r = VAC.r * s, h = VAC.h * s, x = v.x, yb = BASE_Y - (1.2 + VAC.up) * s, yt = yb - h, d = v.dir || 1, ry = 8.5 * s;
    const base = themeDark ? [226, 222, 214] : [247, 244, 238], rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(",")},${a})`, ink = [52, 46, 60];
    /** 옆면의 앞쪽 띠(위 y0 ~ 아래 y1): 두 앞 반타원 사이 */
    const ring = (y0, y1) => { const p = new Path2D(); p.moveTo(x - r, y0); p.lineTo(x - r, y1); p.ellipse(x, y1, r, ry, 0, Math.PI, 0, true); p.lineTo(x + r, y0); p.ellipse(x, y0, r, ry, 0, 0, Math.PI, false); p.closePath(); return p; };
    ctx.save();
    ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(x, BASE_Y - ry - 2.4 * s, r * 1.06, ry + 2.4 * s, 0, 0, TAU); ctx.fill(); // 바닥 그림자(아래 끝이 바닥선)
    for (const p of v.dust || []) { // 앞에서 쓸려 들어가는 먼지(옅은 회색 알갱이 — 브러시 쪽으로 빨려 들며 옅어진다)
      ctx.fillStyle = `rgba(150, 142, 150, ${(0.55 * (1 - p.t / 0.7)).toFixed(3)})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    const side = ctx.createLinearGradient(x - r, 0, x + r, 0); // 옆면: 둥근 몸이라 가운데가 밝고 양 끝으로 어둡게
    side.addColorStop(0, rgb(mixc(base, ink, 0.28))); side.addColorStop(0.45, rgb(mixc(base, ink, 0.04))); side.addColorStop(1, rgb(mixc(base, ink, 0.24)));
    ctx.fillStyle = side; ctx.fill(ring(yt, yb));
    const band = ring(yt + h * 0.3, yt + h * 0.62); // 옆면을 두르는 띠
    ctx.fillStyle = ptc(0.05); ctx.fill(band);
    ctx.save(); ctx.clip(band); // 띠 위 센서 창: 가는 쪽 앞의 짙은 창 하나
    ctx.fillStyle = rgb(mixc(hex2rgb(accentNow()), [20, 16, 28], 0.6), 0.9);
    ctx.fillRect(x + (d > 0 ? r * 0.18 : -r * 0.58), yt, r * 0.4, yb - yt + ry); ctx.restore();
    ctx.fillStyle = "rgba(40, 28, 48, 0.2)"; ctx.fill(ring(yb - 1.6 * s, yb)); // 바닥 쪽 틈
    const lid = ctx.createLinearGradient(0, yt - ry, 0, yt + ry); // 윗면: 넓은 타원, 옆면보다 밝게
    lid.addColorStop(0, rgb(mixc(base, [255, 255, 255], 0.55))); lid.addColorStop(1, rgb(mixc(base, [255, 255, 255], 0.2)));
    ctx.fillStyle = lid; ctx.beginPath(); ctx.ellipse(x, yt, r, ry, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(60, 52, 70, 0.08)"; ctx.lineWidth = 1 * s; ctx.beginPath(); ctx.ellipse(x, yt + 0.4 * s, r * 0.8, ry * 0.8, 0, 0, TAU); ctx.stroke(); // 윗면 판 이음매
    { // 뒤쪽 작은 둥근 탑(센서) — 흰 몸에 포인트 색 고리
      const tx = x - d * r * 0.3, tr = 9 * s, th = 4.5 * s, ty = yt - 1.6 * s;
      ctx.fillStyle = rgb(mixc(base, ink, 0.12)); ctx.fillRect(tx - tr, ty - th, 2 * tr, th);
      ctx.beginPath(); ctx.ellipse(tx, ty, tr, tr * 0.32, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = ptc(-0.2); ctx.fillRect(tx - tr, ty - th * 0.55, 2 * tr, th * 0.3);
      ctx.fillStyle = rgb(mixc(base, [255, 255, 255], 0.6)); ctx.beginPath(); ctx.ellipse(tx, ty - th, tr, tr * 0.32, 0, 0, TAU); ctx.fill();
    }
    const bx = x + d * r * 0.42, by = yt + ry * 0.35; // 앞쪽 버튼과 불빛
    ctx.fillStyle = ptc(0.05); ctx.beginPath(); ctx.ellipse(bx, by, 3.4 * s, 1.5 * s, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.beginPath(); ctx.ellipse(bx - 1 * s, by - 0.5 * s, 1.2 * s, 0.45 * s, 0, 0, TAU); ctx.fill();
    { // 사이드 브러시(사용자 2026-12-16 — 앞에서 파닥파닥 진짜 청소하는 느낌): 앞쪽 바닥 아래에서 빙글빙글 도는 털 넷, 끝이 바닥을 쓸며 살짝 튄다.
      // 바닥에 눕혀 돌아 앞뒤로 길어졌다 짧아진다(몸 밖으로 나온 털만 보인다). 움직임 줄이기면 천천히
      const hx = x + d * (r - 10 * s), hy = yb + ry * 0.55, L = 15 * s, a0 = time * (reduced.matches ? 4 : 19) * d;
      ctx.strokeStyle = "rgba(70, 62, 78, 0.62)"; ctx.lineWidth = 1.15 * s; ctx.lineCap = "round"; ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = a0 + (i * Math.PI) / 2, tx = Math.cos(a) * L * d, ty = Math.sin(a) * L * 0.3 - Math.abs(Math.sin(a * 2)) * 1.6 * s;
        if (tx * d < 2 * s) continue; ctx.moveTo(hx, hy); ctx.quadraticCurveTo(hx + tx * 0.55, hy + ty * 0.3 + 0.8 * s, hx + tx, hy + ty);
      }
      ctx.stroke();
      ctx.fillStyle = ptc(-0.2); ctx.beginPath(); ctx.ellipse(hx, hy, 2.2 * s, 1 * s, 0, 0, TAU); ctx.fill(); // 브러시 가운데(포인트 색)
    }
    ctx.restore();
  }
  defineActivity("vacuum", {
    name: "로봇청소기 타기", label: "로봇청소기 타는 중", roam: true, keepOnGrab: false,
    start(A, kit) {
      const c = cat, [lo, hi] = vacSpan();
      const vac = (A.vac = { x: clamp(ahead(70), lo, hi), dir: c.face, v: 0, spin: 0 });
      A.stage = "call"; A.st = 0; A.on = false; A.dur = rand(60, 120); A.lean = new Spring(0); A.acc = 0; A.bumps = 0; A.spinAt = 18;
      kit.back(() => [vac.x, BASE_Y], () => drawVacuum(vac, A.stage));
      burst(vac.x, BASE_Y - (VAC.h + VAC.up) * S, 7, accentNow());
    },
    step(A, dt) {
      const c = cat, v = A.vac, calm = reduced.matches, top = BASE_Y - (VAC.h - 2 + VAC.up) * S, [lo, hi] = vacSpan();
      A.st += dt;
      if (A.stage === "hop" || A.stage === "off") { // 폴짝: 바닥 높이를 호로 올리고(내리고) 그만큼 옆으로 — 다리는 디딘 채 몸째 뛴다
        const k = Math.min(1, A.st / 0.42), [y0, y1] = A.stage === "hop" ? [BASE_Y, top] : [top, BASE_Y];
        floorY = lerp(y0, y1, smooth(k)) - Math.sin(Math.PI * k) * 20 * S;
        slideCat(lerp(A.hx0, A.hx1, smooth(k)) - c.x);
        if (k < 1) return;
        c.squash.v -= 1.4; c.ears.forEach((e) => (e.v += 1.5));
        if (A.stage === "off") { floorY = BASE_Y; A.on = false; if (A.held && A.next) startAct(A.next); else endAct(); return; } // 타는 동안 받아 둔 다음 활동이 있으면 그걸로
        A.stage = "ride"; A.st = 0; A.on = true;
      }
      if (A.stage !== "ride") return;
      floorY = top; // 무대 크기가 바뀌어도(resize) 청소기 위
      if (c.mode !== "act") return; // 쓰다듬기 등으로 잠깐 멈춘 동안은 서 있다(wander 가 다시 태운다)
      if (A.t > A.dur && Math.abs(v.v) < 4 * S && v.spin <= 0) { // 다 탔다: 남은 쪽으로 폴짝 내린다
        const side = v.x - lo > hi - v.x ? -1 : 1;
        A.stage = "off"; A.st = 0; A.hx0 = c.x; A.hx1 = clamp(c.x + side * 62 * S, EDGE * S, W - EDGE * S); c.face = side; return;
      }
      // 움직임: 가다(go) → 끝에 닿으면 살짝 튕겨(bump) 멈췄다(rest) 돌아선다 → 다시 간다. spinAt 마다 제자리 빙글(정해진 때 — 확률 없음)
      const want = A.mode === "rest" || A.mode === "spin" || A.t > A.dur ? 0 : (calm ? 0.6 : 1) * VAC.speed * S * v.dir;
      if (!A.mode) A.mode = "go";
      if (A.mode === "go") {
        v.v = lerp(v.v, want, 1 - Math.exp(-dt * 2.2));
        if ((v.dir > 0 && v.x >= hi) || (v.dir < 0 && v.x <= lo)) { A.mode = "bump"; A.mt = 0; v.v = -v.dir * 14 * S; A.bumps++; }
        else if (!calm && A.t > A.spinAt) { A.mode = "spin"; A.mt = 0; A.spinAt = A.t + 24; }
      } else if (A.mode === "bump") { A.mt += dt; v.v *= Math.exp(-dt * 9); if (A.mt > 0.3) { A.mode = "rest"; A.mt = 0; } }
      else if (A.mode === "rest") { A.mt += dt; v.v = 0; if (A.mt > 0.7) { v.dir = -v.dir; c.face = v.dir; A.mode = "go"; } }
      else if (A.mode === "spin") { // 제자리에서 한 바퀴: 몸이 두 번 돌아선다
        A.mt += dt; v.v = lerp(v.v, 0, 1 - Math.exp(-dt * 8)); v.spin = 1.4 - A.mt;
        if (A.mt > 0.45 && A.mt - dt <= 0.45) c.face = -c.face;
        if (A.mt > 0.95 && A.mt - dt <= 0.95) c.face = -c.face;
        if (A.mt > 1.4) { v.spin = 0; A.mode = "go"; }
      }
      const v0 = A.vprev ?? v.v; A.acc = (v.v - v0) / dt; A.vprev = v.v;
      const nx = clamp(v.x + v.v * dt, lo - 20 * S, hi + 20 * S), dx = nx - v.x; v.x = nx; slideCat(dx);
      { // 먼지: 가는 동안 앞바닥에서 가끔 생겨 브러시 쪽으로 빨려 든다(정해진 간격 — 움직임 줄이기면 없다)
        const d = v.dir || 1, hx = v.x + d * (VAC.r - 7) * S;
        v.dust = (v.dust || []).filter((p) => (p.t += dt) < 0.7 && (p.x - hx) * d > 0).map((p) => ({ ...p, x: p.x + (hx - p.x) * (1 - Math.exp(-dt * 5)) }));
        if (!calm && Math.abs(v.v) > 10 * S && (A.dustT = (A.dustT ?? 0) - dt) < 0) { A.dustT = 0.16; const k = v.dust.length; v.dust.push({ x: hx + d * (16 + (A.bumps * 7 + k * 5) % 14) * S, y: BASE_Y - (1.6 + (k % 3) * 0.6) * S, r: (1 + (k % 2) * 0.5) * S, t: 0 }); }
      }
      A.lean.step(calm ? 0 : clamp(-A.acc / (260 * S), -1, 1) * 0.12, 55, 6, dt); // 멈추면 앞으로, 떠나면 뒤로 쏠렸다 돌아온다
    },
    wander(A) { // 바닥에 선 동안: 청소기가 나오면 폴짝 올라탄다(쓰다듬기 등으로 섰으면 다시 앉는다)
      const c = cat, v = A.vac;
      if (A.stage === "call" && A.t > 0.55) { A.stage = "hop"; A.st = 0; A.hx0 = c.x; A.hx1 = v.x; c.face = v.dir; c.vx = 0; c.speed = 0; setMode("act"); c.squash.v += 2; return; }
      if (A.stage === "ride" && c.modeT > 0.2) setMode("act");
    },
    look: (A) => (A.stage === "call" ? [A.vac.x, BASE_Y - (VAC.h + VAC.up) * S] : null),
    pose(A, ramp) { // 느긋·도도: 반쯤 감은 눈, 꼬리는 청소기 옆으로 늘어뜨려 흔든다. 오래 타면 식빵
      const v = A.vac, moving = Math.min(1, Math.abs(v.v) / (VAC.speed * S)), calm = reduced.matches;
      const bob = calm ? 0 : Math.sin(A.t * 11) * 0.5 * S * moving; // 바퀴 진동이 몸에 살짝
      return {
        sit: A.stage === "ride" && A.st < 22 ? true : undefined, loaf: A.stage === "ride" && A.st >= 22 ? true : undefined,
        tilt: A.lean.x, dy: bob, expr: "idle", lid: 0.42, ear: 0.06, tt: 0.04, look: null,
        tail: { base: 106, curl: -4, hook: 3, sway: calm ? 2 : 8, period: 2.6, still: 0, flick: null, dyn: { w0: 7, zeta: 1, grav: 0.2, inert: 0.3 } }, // 늘어뜨려 청소기 옆으로
      };
    },
    end(A) { // 잡히거나 다른 놀이로 넘어가면: 청소기 위였으면 바닥으로 떨어져 내린다(청소기는 쏙 — retireProps)
      const c = cat;
      if (A.on || A.stage === "hop" || A.stage === "off") { if (!c.perch) floorY = BASE_Y; if (GROUND.has(c.mode)) { c.vy = 0; setMode("fall"); } }
      A.on = false;
    },
  });

  /* ----- 선물 갖고 놀기(docs/neko-gifts.md §5) -----
     놓아 둔 물건 하나를 골라, 그 물건에 붙은 노는 방식으로 논다. 한 판이 끝나면 잠깐 쉬고 다음 물건으로, 물건 둘(하나뿐이면
     하나)과 놀면 스스로 끝낸다(한 번짜리 — 감독이 다른 놀이와 번갈아 고른다. 예전엔 2–4분 내내 선물만 건드렸다).
     벽에 건 것은 올려다보기만 한다. 굴리기·물고 옮기기로 자리가 바뀌면 settleDecor 가 decorMove 로 알린다. */
  const GIFT_ROUNDS = 2;
  const giftOf = (A) => decor.find((d) => d.id === A.id) || null;
  function giftPos(d) { const h = decorDims(d.shape, d.k).h; const [x, bottom] = d.px || decorAt(d, h); return { x, bottom, h }; }
  /** 놀 물건: 오래 안 놀아 준 것부터(한 번도 안 논 것이 먼저). 놓인 건 돌아가며 하나도 빠짐없이 논다 */
  /** 사용자가 시킨 대상(neko.act): 다음에 시작하는 선물 놀이·자유 가구 놀이 한 번에만 쓴다 */
  let wish = null;
  function aim(w) {
    wish = w && typeof w === "object"
      ? { gift: w.gift != null ? String(w.gift) : null, play: PLAYS.has(w.play) ? w.play : null, fetch: !!w.fetch, fid: w.fid != null ? String(w.fid) : null, magic: !!w.magic, bring: w.bring === "pocket" ? "pocket" : !!w.bring }
      : null;
  }
  function pickGift(A) {
    const want = wish && wish.gift && decor.find((d) => d.id === wish.gift && (!d.hidden || (wish.bring && d.pending)));
    if (want) { // 시킨 선물 하나와 한 판(fetch = 물고 다른 장소로 나간다)
      const w = wish; wish = null;
      A.id = want.id; A.kicks = 0; A.stage = "go"; A.rest = 0; A.dt = 0; A.maxRounds = 1; A.out = w.fetch;
      A.play = w.fetch ? "carry" : playFor(w.play ? { ...want, play: w.play } : want);
      // 마법으로(neko.act magic): 물지 않고 띄워 옮긴다 — 크기를 안 가린다(큰 것도 뜬다). 벽에 건 것은 그대로
      A.float = w.magic && want.surface !== "wall" && (w.fetch || w.play === "carry");
      if (A.float) A.play = "carry";
      if (w.bring === "pocket" && want.pending) { // 주머니에서 꺼낸다(크리스마스 상자): 제 자리 곁에 서서 주머니에 고개를 넣었다가 물건을 꺼내 놓는다('뿅' + 반짝이)
        want.pending = false; A.play = "carry"; A.stage = "go"; A.pocket = true; want.pouchAt = null;
      } else if (w.bring && want.pending) { // 처음 놓일 물건(크리스마스 트리): 물고 들어와 제 자리에 내려놓는다 — 내려놓는 건 아래 carry 끝 그대로('뿅')
        const h = decorDims(want.shape, want.k).h;
        want.pending = false; want.hidden = true; A.play = "carry"; A.stage = "move"; A.dest = clamp(decorAt(want, h)[0], EDGE * S, W - EDGE * S);
        carrying.push({ id: "decor:" + want.id, kind: "shape", shape: want.shape, k: (want.k * DD.DECOR_SIZE) / CARRY_SIZE });
      }
      return;
    }
    const free = decor.filter((d) => !d.hidden && d.surface !== "furniture"), when = (d) => d.lastPlayed ?? -Infinity; // 탁자 위는 탁자 놀이 몫
    const oldest = Math.min(...free.map(when)), pool = free.filter((d) => when(d) === oldest);
    const d = pool[Math.floor(Math.random() * pool.length)];
    A.id = d ? d.id : null; A.kicks = 0; A.stage = d ? "go" : "rest"; A.rest = d ? 0 : 1.5; A.dt = 0;
    A.play = d ? playFor(d) : null;
  }
  /**
   * 물건의 종류·자리·입 상태·기운에 맞는 놀이. 크기는 그려지는 크기가 아니라 종류(소·중·대 × 사용자 배율, 중 = 1)로 본다 —
   * 그려지는 크기(기본 한 변 96, 자리 상한, 폰 가로 0.7)로 보면 기본 크기에선 작은 것도 커서 물고 굴리기가 아예 안 나왔다.
   * 작으면 굴리기·물기, 크면 기대기·숨기·발톱, 위에 앉기는 작지도 아주 크지도 않을 때. 기운이 없으면(30 아래) 움직이는
   * 놀이 대신 곁에서 냄새 맡기·기대기
   */
  function playFor(d) {
    if (d.surface === "wall") return wallPlay(d);
    let p = d.play;
    const cls = DD.sizeK(d.size) * DD.clampScale(d.scale), small = cls <= 0.75, big = cls >= 1.3;
    if (!small && (p === "carry" || p === "roll")) p = big ? LARGE_PLAYS[Math.floor(Math.random() * LARGE_PLAYS.length)] : "bat";
    if (!big && LARGE_PLAYS.includes(p)) p = "sniff";
    if (p === "sit_on" && (small || cls > 1.6)) p = small ? "sniff" : "lean"; // 작은 건 못 앉고, 너무 크면 기대 잔다
    const tired = cat.needs && Number.isFinite(cat.needs.energy) && cat.needs.energy < 30;
    if (tired && ["carry", "roll", "bat", "scratch", "hide"].includes(p)) p = big ? "lean" : "sniff";
    if (p === "carry" && carrying.length) p = "bat"; // 입에 다른 걸(파일) 물고 있으면
    return p;
  }
  /**
   * 벽에 건 것(액자)과 놀기(0.1.28, 사용자: 꼬리 살랑이거나 앞발 들어서 건드리거나 점프해서 액자를 바닥으로 툭 떨구는 것도) — 꼬리 살랑(가장
   * 흔하다)·올려다보기·앞발 들기(가끔, 닿지 않으면 허공을 휘젓는다)·뛰어올라 떨구기(드물다). 벽에 걸린 것이면 액자든 아니든 같다(사용자: 거는
   * 물건을 나누지 않는다) — 바닥 놀이(굴리기·물기·앉기…)는 벽에 걸린 것에는 안 한다. 떨구기는 뛰어 닿는 높이(아래가 바닥에서 160·S 안)이고
   * 기운이 있을 때만. 마당은 선물 창 몫이라 떨구지 않는다. 떨어진 것은 바닥에 놓이고(액자는 눕는다), 사용자가 다시 걸 때까지 그대로다
   */
  function wallPlay(d) {
    const tired = cat.needs && Number.isFinite(cat.needs.energy) && cat.needs.energy < 30, p = giftPos(d), r = Math.random();
    if (!WORLD && !tired && BASE_Y - p.bottom < 160 * S && r < 0.1) return "knock";
    if (r < 0.55) return "tail";
    if (r < 0.75 && !tired) return "reach";
    return "look";
  }
  /** 뒷발로 서서 앞발을 뻗는 자리: 액자 아래 가장자리. 닿을 높이(바닥에서 110·S)보다 높으면 그 높이 허공(hit false) */
  function reachTo(d) {
    const p = giftPos(d), top = BASE_Y - 110 * S, y = Math.max(p.bottom - 3 * S, top);
    return { x: p.x - cat.face * Math.min(decorDims(d.shape, d.k).w / 2, 12 * S), y, hit: p.bottom - 3 * S >= top };
  }
  /** 물건 옆 설 자리: 노는 방식마다 물건과의 거리가 다르다(위에 앉기는 바로 위) */
  function giftStand(A, d) {
    // 물건 가장자리에서 놀이마다 정한 만큼 떨어져 선다 — 크면 그만큼 멀리, 작으면 가까이(위에 앉기·숨기는 바로 그 자리)
    const { x } = giftPos(d), half = decorDims(d.shape, d.k).w / 2 / S;
    const off = A.float ? 30 : { sniff: 22, bat: 28, roll: 28, carry: 14, look: 10, tail: 10, reach: -12, knock: 40, scratch: 16, lean: 36 }[A.play];
    const gap = off == null ? 0 : half + off;
    const side = Math.sign(cat.x - x) || -cat.face;
    return clamp(x + side * gap * S, EDGE * S, W - EDGE * S);
  }
  function giftWander(A) {
    const c = cat, d = giftOf(A);
    if (A.stage === "rest" || A.stage === "out" || A.stage === "landing") return; // out: 물고 다른 장소로 나가는 중(leave 가 걷는다)
    if (!d) { pickGift(A); return; }
    if (A.stage === "rolling" || A.stage === "eye") return; // 굴러가는 동안·노려보는 동안은 눈으로만 쫓는다(step 이 멈추면 다시 간다)
    const want = A.stage === "move" ? A.dest : giftStand(A, d), { x } = giftPos(d);
    if (c.mode === "walk") {
      if (offBy(want) < 6 * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
      else if (Math.abs(want - c.target) > 10 * S) walkTo(want);
      return;
    }
    if (offBy(want) > 12 * S && c.modeT > 0.25) { walkTo(want); return; }
    if (d.fall) return; // 아직 날아가는 중(던진 것): 내려앉으면 친다
    const dir = A.stage === "move" ? c.face : Math.sign(x - c.x) || c.face;
    if (A.play !== "sit_on" && A.play !== "hide" && dir !== c.face && c.modeT > 0.3) { c.face = dir; setMode("idle"); return; }
    if (A.play === "knock" && c.modeT > 0.35) { // 웅크렸다 액자 아래쪽을 노려 뛰어오른다(닿으면 step 이 떨군다)
      const p = giftPos(d); c.pounce = { x: p.x, y: p.bottom - p.h * 0.3 }; A.stage = "jump"; A.dt = 0; jump(); return;
    }
    if (c.modeT > 0.35) { A.dt = 0; A.hit = false; A.pull = A.play === "roll" && pawReach(x, 26) === "pull"; setMode("act"); }
  }
  function giftDone(A, rest = rand(2, 4)) {
    const d = giftOf(A);
    settleDecor(d);
    if (d) { d.front = false; d.lastPlayed = Date.now(); emit("decorPlayed", { id: d.id, at: d.lastPlayed }); if (A.play !== "look" && A.play !== "tail") touched(d, true); }
    A.stage = "rest"; A.rest = rest;
    if (cat.mode === "act") setMode("idle");
    // 물건 둘(하나뿐이면 하나)과 놀았으면 끝(한 번짜리). 같은 물건을 연달아 건드리지 않는다
    A.rounds = (A.rounds || 0) + 1;
    if (A.rounds >= Math.min(A.maxRounds ?? GIFT_ROUNDS, Math.max(1, decor.filter((o) => !o.hidden).length)) && cat.act === A) endAct();
  }
  defineActivity("giftplay", {
    name: "선물 갖고 놀기", label: "선물 갖고 노는 중", roam: true, keepOnGrab: true,
    start(A) { pickGift(A); },
    wander: giftWander,
    look(A) { const d = giftOf(A); if (!d || d.hidden) return null; const p = giftPos(d); return [p.x, p.bottom - p.h * 0.5]; },
    step(A, dt) {
      const c = cat, d = giftOf(A);
      if (A.stage === "rest") { if ((A.rest -= dt) <= 0) pickGift(A); return; }
      if (A.stage === "out") return;
      if (A.stage === "landing") { if (!d || !d.fall) giftDone(A); return; } // 입에서 놓인 물건이 바닥에 내려앉을 때까지(자세는 그대로) — 놀이가 끝났다고 알리는 건 그 뒤
      // 놀던 선물이 목록에서 빠졌다(버리기·치우기·다른 장소로 옮김): 'act' 에선 wander 가 안 돌아 빈 자세로 멈췄다. 쉬었다 다시 고른다
      if (!d) { A.stage = "rest"; A.rest = rand(1, 2); if (c.mode === "act") setMode("idle"); return; }
      if (A.stage === "rolling") {
        if (d.vx || (tosser && d.fall)) return; // 복셀 방에서는 가구 위에서 굴러 떨어지기도 한다
        A.stage = A.kicks < (A.kickMax ?? 2) ? "go" : "done";
        if (A.stage === "done") giftDone(A);
        else if (A.key === "chase") { A.stage = "eye"; A.eye = rand(0.35, 0.9); } // 쫓기: 다시 치기 전에 잠깐 노려본다
        return;
      }
      if (A.stage === "eye") { // 노려본 뒤 가끔 엉덩이를 씰룩이며 물건 앞으로 덮친다(가까우면 걸어간다)
        if ((A.eye -= dt) > 0) return;
        A.stage = "go";
        const p = giftPos(d), ax = Math.abs(p.x - c.x);
        if (ax > 50 * S && ax < 220 * S && Math.random() < 0.5 && (c.mode === "idle" || c.mode === "walk")) {
          c.face = Math.sign(p.x - c.x) || c.face; c.pounce = { x: p.x - c.face * 24 * S, y: floorY - 8 * S }; jump();
        }
        return;
      }
      if (A.stage === "jump") { // 떨구기: 공중에서 앞발·머리가 액자 아래쪽에 닿으면 쳐서 떨어진다(빙글 돌며). 내려앉으면 떨어진 걸 냄새 맡는다
        if (c.mode === "air" && d.surface === "wall" && !d.fall) {
          const p = giftPos(d), paw = [c.head.x + c.face * 14 * S, c.head.y];
          if (Math.abs(paw[0] - p.x) < decorDims(d.shape, d.k).w / 2 + 10 * S && paw[1] < p.bottom + 6 * S && paw[1] > p.bottom - p.h) {
            d.fall = { x: p.x, bottom: p.bottom, vx: c.face * rand(90, 150) * S, vy: -rand(40, 90) * S }; d.px = [p.x, p.bottom];
            d.wob.v += c.face * 4; say("툭", p.x, p.bottom - p.h); touched(d);
          }
        }
        if (GROUND.has(c.mode) && c.mode !== "land" && c.mode !== "crouch" && c.modeT > 0.2) { A.stage = "go"; A.play = d.surface === "wall" && !d.fall ? "look" : "sniff"; } // 못 닿았으면 올려다보기
        return;
      }
      if (c.mode !== "act") return;
      const prev = A.dt; A.dt += dt;
      const p = giftPos(d), crossed = (t) => prev < t && A.dt >= t;
      if (crossed(0.3) && A.play !== "look" && A.play !== "tail" && !(A.play === "reach" && !reachTo(d).hit)) touched(d); // 바라보기만 하는 것 말고는 몸이 닿는다
      switch (A.play) {
        case "sniff": if (crossed(0.8)) startTailEp("question", 1.4); if (A.dt > 2.6) giftDone(A); break;
        case "look": if (crossed(0.5)) startTailEp("question", 1.6); if (A.dt > 3) giftDone(A); break;
        case "tail": if (A.dt > 3.4) giftDone(A); break; // 앉아 올려다보며 꼬리 살랑
        case "reach": // 뒷발로 서서 앞발을 뻗는다: 닿으면 0.35초마다 톡(살짝 흔들림), 안 닿으면 허공을 휘젓는다
          if (Math.floor(A.dt / 0.35) > Math.floor(prev / 0.35) && reachTo(d).hit) d.wob.v += (Math.floor(A.dt / 0.35) % 2 ? 0.6 : -0.6);
          if (A.dt > 2.8) giftDone(A); break;
        case "sit_on": if (A.dt > 6) giftDone(A, rand(3, 5)); break;
        case "scratch": // 발톱 긁기: 0.32초마다 한 번씩 긁으면 물건이 살짝 흔들린다
          if (Math.floor(A.dt / 0.32) > Math.floor(prev / 0.32)) d.wob.v += (Math.floor(A.dt / 0.32) % 2 ? 0.5 : -0.5);
          if (A.dt > 3.2) giftDone(A); break;
        case "lean": if (A.dt > 8) giftDone(A, rand(3, 5)); break; // 기대어 잔다
        case "hide": // 뒤에 숨는 동안만 물건이 앞에(화면 모드는 엔진이 잡아 고양이 캔버스에)
          d.front = true;
          if (A.dt > 4.6) giftDone(A); break;
        case "bat": // 0.8초마다 톡, 세 번
          if (Math.floor((A.dt - 0.27) / 0.8) > Math.floor((prev - 0.27) / 0.8) && Math.abs(p.x - ahead(44)) < 26 * S) d.wob.v += c.face * 5;
          if (A.dt > 2.4) giftDone(A); break;
        case "roll":
          if (crossed(0.27) && pawReach(p.x, 26)) { // 툭: 굴러간다. 끝에 붙어 뒤로 못 돌아가면 뻗어서 이쪽으로 끌어낸다(털실과 같다)
            d.px = [p.x, p.bottom]; d.vx = pawReach(p.x, 26) === "pull" ? -c.face * pullSpeed(p.x) * (1.3 / 1.6) : c.face * rand(150, 240) * S; A.kicks++; // 선물은 감쇠 1.6
          }
          if (A.dt > 0.5) { setMode("idle"); A.stage = d.vx || d.fall ? "rolling" : "done"; if (A.stage === "done") giftDone(A); }
          break;
        case "carry":
          if (A.pocket && A.stage === "go" && A.dt > 0.45) { A.stage = "pull"; A.dt = 0; d.pouchAt = time; d.pouchOut = null; } // 주머니가 뿅 나온다
          else if (A.pocket && A.stage === "pull" && A.dt > 1) { // 꺼냈다: 물건이 뿅 나오고 주머니는 쏙 들어간다
            const hx = clamp(p.x, decorM() + p.h / 2, W - decorM() - p.h / 2);
            A.pocket = false; d.hidden = false; d.px = [hx, floorY]; d.t0 = time; d.pouchOut = time;
            burst(p.x, floorY - p.h * 0.7, 9, accentNow());
            giftDone(A);
            d.fall = { x: hx, bottom: floorY - p.h * 0.55, vx: c.face * 60 * S, vy: -430 * S }; d.px = [hx, d.fall.bottom]; // 주머니에서 포물선으로 튀어나와 바닥에서 통통(중력 — 내려앉으면 그 자리가 알려진다)
          }
          if (A.pocket) break;
          if (A.float) magicUse({ hand: true, aim: A.stage === "move" ? 0.7 : 0.1 + 0.5 * smooth(A.dt / 0.5) }); // 지팡이를 들어 올린다 · 내린다
          if (A.stage === "move" && A.float) { // 띄워 온 것: 지팡이를 내리면 그 자리에 내려앉는다(다 내려온 뒤에 놓는다)
            const it = carrying.find((o) => o.id === "decor:" + d.id);
            if (it && it.dn == null) { it.dn = time; it.to = [clamp(ahead(30), decorM() + p.h / 2, W - decorM() - p.h / 2), floorY]; }
            if (A.dt <= FLOAT_DOWN + 0.1) break;
          }
          if (A.stage === "go" && A.dt > (A.float ? 0.6 : 0.45)) { // 물었다: 바닥에서 감추고 입에 문다, 놓을 곳으로(마법이면 그 자리에서 떠오른다)
            d.hidden = true; carrying.push({ id: "decor:" + d.id, kind: "shape", shape: d.shape, k: (d.k * DD.DECOR_SIZE) / CARRY_SIZE, ...(A.float ? { float: true, t0: time, from: [p.x, p.bottom] } : {}) }); // 바닥과 같은 크기로 문다
            if (A.out) { A.stage = "out"; setMode("idle"); leave(c.x < W / 2 ? "left" : "right"); break; } // 물고 다른 장소로
            const m = decorM() + p.h, far = c.x < W / 2 ? [W / 2, W - m] : [m, W / 2];
            A.dest = clamp(rand(far[0], far[1]), EDGE * S, W - EDGE * S); A.stage = "move"; setMode("idle");
          } else if (A.stage === "move" && A.dt > 0.45) { // 내려놓는다
            const i = carrying.findIndex((o) => o.id === "decor:" + d.id), put = i >= 0 && carrying[i].to;
            if (!put && d.id.startsWith("xmas:")) { A.stage = "lift"; A.dt = 0; } // 크리스마스 꾸밈은 뿅 없이: 고개를 들어 입에서 놓는다(아래 lift)
            else {
              if (i >= 0) carrying.splice(i, 1);
              d.hidden = false; d.px = put || [clamp(ahead(26), decorM() + p.h / 2, W - decorM() - p.h / 2), floorY]; if (!put) d.t0 = time; // 내려놓으며 '뿅'(띄워 온 건 내려앉은 그대로)
              giftDone(A);
            }
          } else if (A.stage === "lift" && A.dt > LIFT_T) { // 고개를 든 높이에서 입을 벌려 놓는다: 앞으로 살짝 던져지듯 포물선으로 떨어져 바닥에 닿아 무게만큼 눌렸다 통통 튀며 선다. 다 서면 giftDone(landing)
            const i = carrying.findIndex((o) => o.id === "decor:" + d.id); if (i >= 0) carrying.splice(i, 1);
            const m = H2W(MOUTH[0], MOUTH[1]), hx = clamp(m[0], decorM() + p.h / 2, W - decorM() - p.h / 2); // 문 자리 그대로(drawCarry 와 같은 밑)
            const b0 = carryBottom(m[1], p.h), vy0 = -300 * S, g = DD.FALL_G * S, t1 = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * g * Math.max(0, floorY - b0))) / g; // 첫 내려앉기까지
            const t2 = (2 * 0.35 * (g * t1 + vy0)) / g, hw = decorDims(d.shape, d.k).w / 2, to = clamp(m[0] + c.face * (hw + 4 * S), decorM() + hw, W - decorM() - hw); // 한 번 튕겨 다시 닿을 때(둘째 닿음에서 선다) · 코 앞(몸·얼굴과 안 겹치는 자리)
            d.hidden = false; d.front = true; d.fall = { x: hx, bottom: b0, vx: (to - hx) / (t1 + 0.75 * t2), vy: vy0 }; d.px = [hx, b0]; d.rot = carrySway.x; d.drop = true; d.land = null; // front: 입에 물렸던 그대로 고양이 앞에서 떨어진다(닿으면 giftDone 이 뒤로 보낸다)
            A.stage = "landing";
          }
          break;
      }
    },
    pose(A, ramp) {
      const c = cat, d = giftOf(A); if (!d) return {};
      const p = giftPos(d), look = [p.x, p.bottom - p.h * 0.5];
      if (A.play === "sit_on") return { loaf: true, lid: 0.45, expr: "happy", ear: 0.05, look: null };
      if (A.play === "tail") return { sit: true, look, ear: -0.1, expr: "curious", tt: -0.14 * ramp, tail: sitTail({ sway: 10, period: 1.3, still: 0, flick: [0.8, 1.8, 16, 0.35] }) }; // 꼬리 살랑
      if (A.play === "reach") { // 뒷발로 서서 두 앞발을 번갈아 뻗는다
        const t = reachTo(d), ph = A.dt * TAU * 1.4, paw = (o) => [t.x + Math.sin(ph + o) * 6 * S, t.y + (t.hit ? Math.max(0, Math.sin(ph + o)) * 4 * S : Math.sin(ph + o) * 10 * S)];
        return { tilt: -0.36 * ramp, ear: 0.1, expr: "curious", lid: 0, look, feetW: ramp, feet: { [NEAR_FRONT]: () => paw(0), [FAR_FRONT]: () => paw(Math.PI) }, reach: { [NEAR_FRONT]: 1.45, [FAR_FRONT]: 1.45 } };
      }
      if (A.play === "lean") return { loaf: true, lid: 0.95, expr: "happy", ear: 0.18, tt: 0.22 * ramp, look: null }; // 머리를 물건 쪽으로 기대고 눈을 감는다
      if (A.play === "hide") { // 물건 뒤에 식빵으로 엎드려(몸은 물건에 가린다) 고개를 숙였다가 1.5초마다 빼꼼
        const peek = smooth(Math.max(0, Math.sin(((A.dt - 0.8) / 1.5) * TAU)) * 1.6);
        return { loaf: true, dy: lerp(p.h / S * 0.45, 0, peek) * ramp, ear: -0.16, expr: "curious", lid: 0.05, look: null };
      }
      if (A.play === "scratch") { // 뒷발로 서서 두 앞발로 물건 옆면을 번갈아 긁는다
        const side = p.x - c.face * (decorDims(d.shape, d.k).w / 2 - 1 * S), ph = A.dt * TAU * 1.56;
        const paw = (o) => [side, p.bottom - p.h * (0.42 + 0.22 * Math.sin(ph + o))];
        return { tilt: -0.32 * ramp, ear: 0.12, expr: "curious", lid: 0.1, look, feetW: ramp,
          feet: { [NEAR_FRONT]: () => paw(0), [FAR_FRONT]: () => paw(Math.PI) }, reach: { [NEAR_FRONT]: 1.3, [FAR_FRONT]: 1.3 } };
      }
      if (A.play === "look") return { sit: true, look, ear: -0.14, expr: "curious", tt: -0.12 * ramp };
      if (A.play === "carry" && A.float) { // 띄워 옮기기: 서서 가까운 앞발로 지팡이를 든다(올릴 땐 위로, 내릴 땐 아래로)
        const up = A.stage === "move" ? 1 - smooth(A.dt / FLOAT_DOWN) : smooth(A.dt / 0.5);
        return { ear: 0.08, expr: "happy", look, feetW: ramp, feet: { [NEAR_FRONT]: () => [ahead(20), floorY - (20 + 12 * up) * S] }, pawFront: true, pawBeans: false };
      }
      if (A.play === "carry" && (A.stage === "lift" || A.stage === "landing")) return { tilt: -0.16, tt: -0.75, ear: 0.08, expr: "curious", look: A.stage === "landing" ? look : null }; // 크리스마스 꾸밈: 고개를 들어 입을 벌려 놓고 떨어지는 걸 본다
      if (A.play === "sniff" || A.play === "carry") { // 고개를 낮춰 코를 댄다(물기·내려놓기도 같은 자세)
        const k = ramp; return { tilt: 0.28 * k, dy: 6 * k, tt: 0.3 * k, ear: -0.08, expr: "curious", look };
      }
      // bat · roll: 털실처럼 앞발을 뒤로 뺐다가 톡(bat 은 0.8초 박자마다 0.27 에)
      const u = A.play === "bat" ? A.dt % 0.8 : A.dt, hit = [p.x - (A.pull ? -1 : 1) * c.face * 7 * S, p.bottom - p.h * 0.5], up = [ahead(30), floorY - 22 * S];
      let pt, w;
      if (u < 0.2) { pt = up; w = smooth(Math.max(0, u) / 0.2); }
      else if (u < 0.3) { const e = smooth((u - 0.2) / 0.1); pt = [lerp(up[0], hit[0], e), lerp(up[1], hit[1], e)]; w = 1; }
      else { pt = hit; w = 1 - smooth((u - 0.3) / 0.2); }
      return { tilt: 0.05, ear: -0.12, expr: "curious", look, feetW: w, feet: { [NEAR_FRONT]: () => pt }, reach: A.pull ? { [NEAR_FRONT]: 1.5 } : null };
    },
    end(A) { // 그만하라면: 물고 있던 건 그 자리에 내려놓는다. 굴러가던 건 서면서 알린다
      const d = giftOf(A); if (!d) return;
      d.front = false;
      if (A.exited) return; // 물고 다른 장소로 나갔다 — 입에 문 채로(호스트가 옮긴다)
      const i = carrying.findIndex((o) => o.id === "decor:" + d.id);
      if (i >= 0) { carrying.splice(i, 1); d.hidden = false; d.px = [clamp(ahead(26), decorM(), W - decorM()), floorY]; }
      if (A.pocket) { A.pocket = false; d.hidden = false; d.t0 = time; d.pouchOut = d.pouchAt != null ? time : null; } // 주머니에서 꺼내다 끊겼다: 물건은 제 자리에 나온다
      if (d.bringing && (i >= 0 || !d.pending)) { d.lastPlayed = Date.now(); emit("decorPlayed", { id: d.id, at: d.lastPlayed }); } // 처음 놓일 물건은 끊겨도 놓였다고 알린다(호스트가 다음 차례로)
      if (d.px && !d.vx && !d.fall) settleDecor(d); // 굴러가는(날아가는) 건 그대로 — 서면 decorStep 이 알린다
    },
  });

  /* ----- 쫓아가기(사용자와 놀기, 사용자: 바닥 물건을 흔들다 던지면 네코가 막 따라가서 때린다) -----
     사용자가 던진 물건(thrownId)으로 달려가 앞발로 툭 쳐서 굴린다. 가끔 한 번 더. 날아가는 동안은 따라 달리기만 한다.
     엔진이 던지기를 play 사건으로 알리면 감독이 놀아주기로 받아 시킨다(감독 흐름: 밥·에이전트 일 중이면 그쪽이 먼저).
     한 번 더 칠 거면 칠 때 다시 알려 놀아주기를 잇는다. 던진 건 한 번만 쫓는다(thrownId 를 가져간다) — 다 놀고 끝났는데 놀아주기가
     남아 다시 시켜도 같은 걸 또 쫓지 않고 그 자리에서 지켜본다. 쫓는 중에 또 던지면 새 물건으로 바꿔 쫓는다.
     선물 갖고 놀기의 굴리기(roll)를 그대로 쓴다 */
  /** 마당(화면 모드)은 모니터가 넓다: 던진 것이 고양이에서 이만큼(S) 안일 때만 쫓는다. 방·거실은 늘 */
  const CHASE_NEAR = 560;
  const chaseNear = (x) => !WORLD || (!AWAY && Math.abs(cat.x - x) <= CHASE_NEAR * S);
  /** 혼자 달리는 물건을 보나: 깨어 서 있고 한가할 때만(자거나 앉아 쉬거나 일하는 중엔 안 쫓는다 — 사용자가 던진 것과 달리 깨우지 않는다) */
  const catSees = () => !cat.act && cat.mood !== "sleepy" && cat.pose === "stand" && (cat.mode === "idle" || cat.mode === "walk") && !AWAY;
  function chaseTarget(A) {
    const d = decor.find((o) => o.id === thrownId && !o.hidden && o.surface === "floor");
    thrownId = null;
    // 치는 횟수: 한 번 + 0~3번 더(사용자: 한 번만 때리잖아, 최대 3~4번 더). 기운이 낮으면 덜 친다
    const e = cat.needs && cat.needs.energy, more = !Number.isFinite(e) || e >= 50 ? 4 : e >= 30 ? 3 : e >= 15 ? 2 : 1;
    A.id = d ? d.id : null; A.play = "roll"; A.kicks = 0; A.kickMax = 1 + Math.floor(Math.random() * more); A.maxRounds = 1; A.rounds = 0;
    A.stage = d ? "go" : "watch"; A.dt = 0;
  }
  defineActivity("chase", {
    name: "던진 장난감 쫓기", label: "던진 장난감 쫓는 중", roam: true, keepOnGrab: true, run: true,
    start: chaseTarget,
    wander(A) { if (A.id) giftWander(A); },
    look(A) { return A.id ? actOf("giftplay").look(A) : null; },
    step(A, dt) {
      if (!A.id) return; // 쫓을 게 없다: 놀아주기가 끝날 때까지 지켜본다
      const k = A.kicks;
      actOf("giftplay").step(A, dt);
      if (A.kicks > k && A.kicks < A.kickMax) emit("play", { kind: "chase", id: A.id }); // 한 번 더 친다: 놀아주기를 잇는다
    },
    pose(A, ramp) { return actOf("giftplay").pose(A, ramp); },
    end(A) { actOf("giftplay").end(A); },
  });

  /* ----- 낚싯대 장난감(사용자와 놀기, 사용자: 막대기에 실 달려서 띠용띠용 하는 거 — 막대 잡고 흔들어 같이 놀아 주는 느낌) -----
     방·거실 바닥 구석에 장난감 바구니. 바구니를 누르면 커서·손가락이 막대 손잡이 끝을 쥔다 — 막대는 거기서 위·무대 안쪽으로 뻗고
     (사용자: 집은 자리에 막대 가운데가 있어 손가락에 가려 안 보였다), 끝에 달린 실(간단한 줄 물리)과 장난감이 출렁인다. 놓으면 막대는
     바구니로 돌아간다. 잡은 동안 play 사건(wand)을 2.5초마다 알려 감독이 놀아주기로 받는다 —
     네코는 장난감 쪽으로 다가가 웅크렸다 뛰어올라 덮치고(pounce), 가끔 물어 잠깐 놓지 않는다. 화면 모드(마당)엔 없다 */
  const WAND_LEN = 66, WAND_N = 9, WAND_ROD = 60, WAND_TILT = 0.6; // 실 길이(S)·마디 수, 막대 길이(S)·기본 기울기(라디안, 위에서 무대 안쪽으로)
  // { pts: 실의 마디(wand.js), hand(손이 쥔 손잡이 끝 — 커서·손가락), handAt(그린 손잡이)·tip(막대 끝) = [가로, 아래, 앞], deep(앞뒤가 있나), lean(앞뒤로 기운 각), ang(막대 각, 0 = 위·+ = 오른쪽으로 기움),
  //   side(기우는 쪽 ±1), pid, held, grabT(바구니에서 꺼내는 0~1), back(돌아가는 0~1), from, cueT, bite(초), grip(문 지 0.12초에 걸쳐 0~1) }
  let wand = null;
  const basketAt = () => [W - 46 * S, BASE_Y];
  const restTip = () => { const [bx, by] = basketAt(); return [bx - 20 * S, by - 60 * S]; };
  const restHandle = () => { const [bx, by] = basketAt(); return [bx + 7 * S, by - 9 * S]; };
  const restAng = () => { const t = restTip(), h = restHandle(); return Math.atan2(t[0] - h[0], h[1] - t[1]); };
  function wandInit() {
    const [tx, ty] = restTip(), seg = (WAND_LEN * S) / WAND_N;
    wand = { pts: Array.from({ length: WAND_N + 1 }, (_, i) => ({ x: tx, y: ty + i * seg, z: 0, ox: tx, oy: ty + i * seg, oz: 0 })), tip: [tx, ty, 0], hand: restHandle(), handAt: [...restHandle(), 0], deep: false, lean: new Lean(), ang: restAng(), side: -1,
      pid: null, held: false, grabT: 1, back: 0, from: null, cueT: -9, bite: 0, grip: 0 };
  }
  // 바구니는 호스트가 켤 때만(setToys) — 앱 방·거실은 켜고, 하네스·초상화 등은 고양이만 그린다(실루엣 검사가 바구니를 조각으로 셌다)
  let toysOn = false;
  const wandOn = () => toysOn && !WORLD && !AWAY;
  function hitBasket(x, y) { if (!wandOn()) return false; const [bx, by] = basketAt(); return Math.abs(x - bx) < 24 * S && y > by - 64 * S && y < by + 4 * S; }
  /** 장난감(실 끝) 자리. 바구니에 놓여 있으면 null(쫓을 게 아니다) */
  const wandToy = () => (wand && (wand.held || wand.back > 0) ? wand.pts[wand.pts.length - 1] : null);
  /** 장난감에서 머리까지. 입체 방이면 앞뒤도 닿아야 문다 */
  const toyFrom = (t) => { const h = mover ? mover.mouth() : [cat.head.x, cat.head.y, 0]; return Math.hypot(t.x - h[0], t.y - h[1], t.z - h[2]); };
  function grabWand(e, el, x, y) {
    if (!wand) wandInit();
    // 손잡이 끝을 쥔다: 바구니에 있던 막대가 0.25초에 걸쳐 손으로 온다(grabT). 각은 바구니에 꽂힌 각에서 이어 돈다
    wand.held = true; wand.pid = e.pointerId; wand.back = 0; wand.hand = [x, y]; wand.grabT = 0; wand.from = { hand: wand.handAt.slice(), tip: wand.tip.slice() }; wand.cueT = time;
    wand.side = x < W / 2 ? 1 : -1;
    try { el.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 포인터 */ }
    el.classList.add("dragging"); e.preventDefault(); emit("hold", true); emit("play", { kind: "wand" });
  }
  function releaseWand(el) {
    wand.held = false; wand.pid = null; wand.back = 1e-3; wand.from = { hand: wand.handAt.slice(), tip: wand.tip.slice(), ang: wand.ang }; wand.bite = 0;
    el?.classList.remove("dragging"); emit("hold", false);
  }
  function wandStep(dt) {
    if (!wandOn()) return;
    if (!wand) wandInit();
    // 복셀 방이면 앞뒤도 있다: 손의 깊이는 저쪽이 마우스에서 읽어 준다. 바구니에 꽂힌 막대의 끝은 앞으로 기운다(실이 바구니를 안 뚫는다)
    const w = wand, seg = (WAND_LEN * S) / WAND_N, deep = mover ? mover.wand() : null, restZ = deep ? deep.rest : 0, tipZ = deep ? restZ + 26 * S : 0;
    if (!!deep !== w.deep) { w.deep = !!deep; setDepth(w.pts, tipZ, deep ? 0.6 * S : 0); w.handAt[2] = restZ; w.tip[2] = tipZ; w.lean.reset(); if (w.from) { w.from.hand[2] = restZ; w.from.tip[2] = tipZ; } }
    if (w.held && time - w.cueT > 2.5) { w.cueT = time; emit("play", { kind: "wand" }); } // 흔드는 동안 놀아주기를 잇는다
    if (w.held) {
      // 막대 방향: 위로, 무대 안쪽으로 기운다(손이 가운데를 40·S 넘게 넘어가야 쪽을 바꾼다 — 가운데서 막대가 흔들리지 않게).
      // 끝이 무대 위로 나가면 더 눕히고(손이 위에 있을 땐 옆으로까지), 옆으로 나가면 덜 기울인다
      const L = WAND_ROD * S, [hx, hy] = w.hand, top = 8 * S;
      if (hx < W / 2 - 40 * S) w.side = 1; else if (hx > W / 2 + 40 * S) w.side = -1;
      let a = WAND_TILT;
      if (hy - L * Math.cos(a) < top) a = Math.acos(clamp((hy - top) / L, -0.5, 1));
      const room = w.side > 0 ? W - 8 * S - hx : hx - 8 * S;
      if (L * Math.sin(a) > room && room > 0) a = Math.min(a, Math.asin(clamp(room / L, 0, 1)));
      w.ang = lerp(w.ang, w.side * a, 1 - Math.exp(-dt * 12));
      const hand = [hx, hy, deep ? deep.hand : 0], tip = rodTip(hand, L, w.ang, deep ? w.lean.step(dt, hand[2], deep.deep, 500 * S, reduced.matches) : 0);
      w.grabT = Math.min(1, w.grabT + dt / 0.25);
      const e = smooth(w.grabT); // 바구니에서 꺼내는 동안은 꽂힌 자리에서 손으로 막대째 옮긴다
      w.handAt = hand.map((v, i) => lerp(w.from.hand[i], v, e)); w.tip = tip.map((v, i) => lerp(w.from.tip[i], v, e));
    } else if (w.back > 0) { // 놓으면 바구니로: 0.45초에 걸쳐 손잡이·끝을 같이(막대째)
      w.back = Math.min(1, w.back + dt / 0.45);
      const e = smooth(w.back), rt = [...restTip(), tipZ], rh = [...restHandle(), restZ];
      w.handAt = rh.map((v, i) => lerp(w.from.hand[i], v, e)); w.tip = rt.map((v, i) => lerp(w.from.tip[i], v, e));
      if (w.back >= 1) { w.back = 0; w.ang = restAng(); }
    } else { w.tip = [...restTip(), tipZ]; w.handAt = [...restHandle(), restZ]; w.ang = restAng(); w.lean.reset(); }
    w.bite = Math.max(0, w.bite - dt);
    let bite = w.bite > 0 && !deep ? [...mouthPt(), 0] : null; w.grip = w.bite > 0 ? Math.min(1, w.grip + dt / 0.12) : 0;
    if (w.bite > 0 && deep && !(bite = biteAt(w.pts[WAND_N], w.tip, mover.mouth(), smooth(w.grip), WAND_LEN * S, 50 * S))) w.bite = 0; // 너무 멀어지면 입에서 빠진다
    stepString(w.pts, w.tip, { g: 900 * S * dt * dt, seg, floor: BASE_Y - 2 * S, wall: deep ? 3 * S : null, bite });
  }
  /** 바구니(바닥 구석)와 거기 꽂힌 막대 — 잡지 않았을 때. 맨 위 겹(draw 끝) */
  function drawBasket() {
    if (!wandOn()) return;
    const [bx, by] = basketAt(), s = S;
    ctx.save();
    ctx.fillStyle = theme.shadow; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.ellipse(bx, by + 1 * s, 22 * s, 2.6 * s, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    if (wand && !wand.held && !wand.back) drawWand();
    ctx.fillStyle = "#c9935a"; ctx.beginPath(); // 바구니: 아래가 좁은 사다리꼴, 엮은 줄
    ctx.moveTo(bx - 20 * s, by - 20 * s); ctx.lineTo(bx + 20 * s, by - 20 * s); ctx.lineTo(bx + 16 * s, by); ctx.lineTo(bx - 16 * s, by); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(120, 74, 36, 0.45)"; ctx.lineWidth = 1.2 * s;
    for (const k of [0.3, 0.6]) { ctx.beginPath(); ctx.moveTo(bx - (20 - 4 * k) * s, by - 20 * s * (1 - k)); ctx.lineTo(bx + (20 - 4 * k) * s, by - 20 * s * (1 - k)); ctx.stroke(); }
    ctx.fillStyle = "#b07b45"; roundRect(ctx, bx - 22 * s, by - 23 * s, 44 * s, 4.5 * s, 2 * s); ctx.fill(); // 테두리
    ctx.restore();
  }
  /** 막대·실·장난감(깃털 셋과 방울). 잡았거나 돌아가는 동안은 맨 위에 */
  function drawWand() {
    const w = wand, s = S, P = w.pts, toy = P[P.length - 1];
    const [hx, hy] = w.handAt; // 손잡이 끝(잡았으면 손이 쥔 자리)
    ctx.save(); ctx.lineCap = "round";
    ctx.strokeStyle = "#a8743f"; ctx.lineWidth = 3.2 * s; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(w.tip[0], w.tip[1]); ctx.stroke(); // 막대
    ctx.strokeStyle = "rgba(70, 60, 70, 0.75)"; ctx.lineWidth = 1 * s; ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); // 실
    for (let i = 1; i < P.length; i++) ctx.lineTo(P[i].x, P[i].y);
    ctx.stroke();
    const prev = P[P.length - 2], a = Math.atan2(toy.y - prev.y, toy.x - prev.x) - Math.PI / 2;
    ctx.translate(toy.x, toy.y); ctx.rotate(a);
    for (const [r, col] of [[-0.45, theme.accent], [0, "#f5c542"], [0.45, theme.accent]]) { // 깃털 셋
      ctx.save(); ctx.rotate(r); ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 9 * s, 3.2 * s, 9 * s, 0, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = "#f28fb0"; ctx.beginPath(); ctx.arc(0, 0, 3.6 * s, 0, TAU); ctx.fill(); // 방울
    ctx.restore();
  }
  defineActivity("wand", {
    name: "낚싯대 놀이", label: "낚싯대 장난감 잡는 중", roam: true, run: true,
    start(A) { A.cool = 0.4; A.tryBite = false; },
    wander(A) {
      const c = cat, t = wandToy();
      if (!t) return; // 바구니에 놓였다: 지켜본다
      if (wand.bite > 0) { if (GROUND.has(c.mode) && c.mode !== "land") setMode("act"); return; } // 물었다
      const dx = t.x - c.x, dir = Math.sign(dx) || c.face, m = byMover(), ax = m ? m.gap(t.x, t.z) : Math.abs(dx), want = clamp(t.x - dir * 80 * S, walkLo(), walkHi()); // 입체 방이면 앞뒤까지 잰 거리. 몸은 장난감 앞 80·S 로 간다(actor)
      if (c.mode === "walk") {
        if (ax < 150 * S || offBy(want) < 8 * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
        else if (Math.abs(want - c.target) > 20 * S) walkTo(want);
        return;
      }
      if (ax > 170 * S) { if (c.modeT > 0.2) walkTo(want); return; }
      if (dir !== c.face && c.modeT > 0.2 && (!m || Math.abs(dx) > 25 * S)) { c.face = dir; setMode("idle"); return; } // 입체 방에서 거의 앞뒤에 있으면 좌우를 안 따진다(몸이 스스로 본다)
      // 닿을 높이(바닥에서 170·S 안)면 웅크렸다(엉덩이 씰룩) 덮친다. 가끔(35%) 닿으면 문다
      if (A.cool <= 0 && c.modeT > 0.3 && t.y > floorY - 170 * S) { c.pounce = { x: t.x, y: t.y, ...(m ? { z: t.z } : {}) }; A.cool = rand(1, 1.8); A.tryBite = Math.random() < 0.35; jump(); }
    },
    step(A, dt) {
      A.cool -= dt;
      const t = wandToy(), c = cat;
      if (t && A.tryBite && c.mode === "air" && wand.held && toyFrom(t) < 50 * S) { A.tryBite = false; wand.bite = rand(1, 1.6); emit("wandBite"); } // 무는 순간 한 번(호스트가 놀이 게이지 +5)
      if (c.mode === "act" && !(wand && wand.bite > 0)) setMode("idle");
    },
    look(A) { const t = wandToy(); return t ? [t.x, t.y] : null; },
    pose(A) { // 물고 있는 동안: 고개를 흔들며 놓지 않는다
      const sh = reduced.matches ? 0 : Math.sin(A.t * TAU * 3);
      return { expr: "happy", ear: -0.12, tilt: 0.12, tt: 0.08 * sh, tail: { base: 214, curl: 4, hook: 10, sway: 9, period: 0.9, still: 0, flick: null, dyn: { w0: 5, zeta: 0.5, grav: 0.1, inert: 1 } } };
    },
    end() { if (wand) wand.bite = 0; },
  });

  /* ----- 비눗방울(사용자 결정 2026-12-15) -----
     앉아서 막대 고리에 '후' — 방울이 줄지어 떠오르고, 앞발이 닿는 방울은 톡 터트린다. 사용자도 방울을 누르면 터진다(잡기보다 먼저 — onPointerDown.
     마당은 hitDecor 가 답해 창이 클릭을 받는다). 방울은 활동과 따로 산다(bubbles): 놀이가 끝나도 떠다니다 제 수명에 터진다. 없으면 비용 0.
     그림판 끝 가까이에선 안쪽으로 돌고(bubbleStep), 그래도 끝에 걸리면(고양이가 떠나 그림판이 옮겨졌다) 닿기 전에 옅어진다(edgeFade).
     움직임 줄이기면 물방울 없이 방울만 사라진다 */
  const bubbles = []; // { x, y, vx, vy, r(지금 반지름), R(다 큰 반지름), lift(떠오르는 빠르기 — 무거운 방울은 가라앉는다), t, life, ph }
  const bubbleCap = () => (W < 520 * S ? 5 : 8); // 한 번에 떠 있는 수. 좁은 자리(폰·사이드바)는 가볍게
  const bubbleBox = (b) => [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r];
  /* 크고 화려하게(사용자 2026-12-16 — 너무 작고 잘 안 보였다. 시안 셋 가운데 둘째에 셋째의 반짝을 더해 확정): 큰 방울(15~21)·작은 방울(7~12)이
     섞이고, 무지갯빛 막 두 겹이 서로 반대로 돌아 무늬가 흐른다. 테두리가 살짝 빛나고 큰 반사광 하나·작은 반사광 하나, 큰 반사광은 가끔 별처럼
     반짝인다(BUBBLE_GLINT). 터지면 물방울과 반짝이. 움직임 줄이기면 막이 안 돌고 반짝임·반짝이·물방울이 없다 */
  const BUBBLE_SMALL = [7, 12], BUBBLE_BIG = [15, 21], BUBBLE_BIG_P = 0.45; // 반지름(S) · 큰 방울 몫
  const BUBBLE_GLINT = { every: 1.9, len: 0.75 }; // 한 방울의 반사광이 반짝이는 주기 · 길이(초)
  function blowBubble(x, y, dir) {
    if (bubbles.length >= bubbleCap()) return;
    const R = rand(...(Math.random() < BUBBLE_BIG_P ? BUBBLE_BIG : BUBBLE_SMALL));
    // 불려 나가는 빠르기·위아래를 넓게: 크니까 얼굴 앞에 뭉치면 서로 가린다
    bubbles.push({ x, y, vx: dir * rand(30, 130) * S, vy: rand(-50, 26) * S, r: 0, R: R * S, lift: rand(-9, 15) * S, t: 0, life: rand(5, 8), ph: rand(0, 6) });
  }
  /** 반사광 반짝임 0~1(커졌다 스러진다). 방울마다 때가 어긋난다 */
  const bubbleGlint = (b) => { const u = ((b.t + b.ph) % BUBBLE_GLINT.every) / BUBBLE_GLINT.len; return u < 1 && !reduced.matches ? Math.sin(u * Math.PI) : 0; };
  /** 막이 돈 각: 천천히 돈다. 움직임 줄이기면 방울마다 제 각에 멈춰 있다 */
  const bubbleSpin = (b) => b.ph + (reduced.matches ? 0 : b.t * 0.45);
  function popBubble(i) {
    const [b] = bubbles.splice(i, 1);
    bubbleSplash(b);
  }
  /** 방울(x, y, r)이 터진 자리의 물방울과 반짝이 — 타는 방울(날기 탈것 bubble)도 같이 쓴다. 움직임 줄이기면 없다 */
  function bubbleSplash(b) {
    if (reduced.matches) return;
    const n = 5 + Math.round(b.r / (6 * S)), stars = Math.max(6, Math.round(b.r / (7 * S))), big = clamp(b.r / (BUBBLE_BIG[1] * S), 1, 2.2); // 타는 큰 방울은 물방울·반짝이도 크게
    const dk = darkBehind();
    for (let k = 0; k < n; k++) { // 작은 물방울 몇 개(큰 방울은 조금 더)
      const a = (k / n) * TAU + rand(0, 0.9), sp = rand(40, 80) * S * big;
      effects.push({ kind: "drop", x: b.x + Math.cos(a) * b.r * 0.7, y: b.y + Math.sin(a) * b.r * 0.7, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20 * S, t: 0, life: rand(0.3, 0.45) * Math.sqrt(big), r: rand(0.8, 1.3) * big });
    }
    for (let k = 0; k < stars; k++) { // 반짝이 톡: 작은 별 여섯(큰 방울은 더)이 둘레에서 커졌다 스러진다. 어두운 바탕은 막 빛깔, 밝은 바탕은 옅은 빛이 안 보여 포인트 색으로 진하고 조금 크게
      const a = rand(0, TAU), d = b.r * rand(0.45, 1.1);
      effects.push({ kind: "twinkle", x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vx: Math.cos(a) * 16 * S, vy: Math.sin(a) * 16 * S - 8 * S, t: 0, life: rand(0.3, 0.5),
        r: (dk ? rand(2.4, 4.4) : rand(3.4, 5.8)) * Math.sqrt(big), col: dk ? ["#ff8fc6", "#ffd45e", "#7fcaff", ptc(0.3)][k % 4] : ptc(k % 2 ? 0 : -0.14) });
    }
  }
  /* 막 무늬는 한 번 구워 돌려 쓴다(포인트 색·바탕의 밝고 어두운 쪽이 바뀔 때만 다시 — bubbleBakes): film = 어긋난 동심 띠 셋이 겹친 간섭 무늬(분홍·노랑·하늘·보라·
     포인트 색), 가운데는 비치고 가장자리로 갈수록 짙다. shell = 테두리 빛 + 큰 반사광(왼쪽 위 휜 창 빛) + 작은 반사광(오른쪽 아래) — 빛 방향이라
     안 돈다. 방울마다 매 프레임 drawImage 세 번(그라데이션을 새로 만들지 않는다 — 폰도 가볍게) */
  let bubbleTexKey = "", bubbleTexV = null, bubbleBakes = 0;
  function bubbleTex() {
    const dk = darkBehind(), key = theme.accent + dk;
    if (bubbleTexKey === key) return bubbleTexV;
    const mk = (n) => { const cv = document.createElement("canvas"); cv.width = cv.height = n; return [cv, cv.getContext("2d")]; };
    const ac = hex2rgb(theme.accent).map(Math.round).join(","), cols = ["255,130,195", "255,222,110", "110,200,255", "178,135,255", ac];
    const N = 128, c = N / 2, r = c - 1, [film, g] = mk(N);
    [[-0.28, -0.22, 1.3, 0], [0.32, 0.12, 1.15, 2], [-0.04, 0.36, 1.0, 4]].forEach(([ox, oy, rr, k0], li) => {
      const gr = g.createRadialGradient(c + ox * r, c + oy * r, r * 0.04, c + ox * r, c + oy * r, r * rr);
      for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, `rgba(${cols[(i + k0) % 5]},1)`); // 띠가 넓어야 빛깔이 따로 보인다
      g.globalAlpha = [1, 0.42, 0.3][li]; g.fillStyle = gr; g.fillRect(0, 0, N, N);
    });
    g.globalAlpha = 1; g.globalCompositeOperation = "destination-in";
    const m = g.createRadialGradient(c, c, 0, c, c, r), k = dk ? 1 : 1.25; // 밝은 바탕에선 조금 더 짙게
    m.addColorStop(0, `rgba(0,0,0,${0.22 * k})`); m.addColorStop(0.5, `rgba(0,0,0,${0.275 * k})`); m.addColorStop(0.8, `rgba(0,0,0,${0.5 * k})`);
    m.addColorStop(0.95, `rgba(0,0,0,${Math.min(1, 0.95 * k)})`); m.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = m; g.fillRect(0, 0, N, N);
    const M = 176, cs = M / 2, rs = cs / 1.2, [shell, h] = mk(M);
    const hg = h.createRadialGradient(cs, cs, rs * 0.84, cs, cs, rs * 1.2), hc = dk ? "255,255,255" : ac; // 테두리 빛: 테두리에 걸쳐 안팎으로 번진다. 밝은 바탕에선 흰빛이 안 보여 포인트 색으로
    hg.addColorStop(0, `rgba(${hc},0)`); hg.addColorStop(0.44, `rgba(${hc},0.225)`); hg.addColorStop(1, `rgba(${hc},0)`);
    h.fillStyle = hg; h.fillRect(0, 0, M, M);
    const rg = h.createRadialGradient(cs, cs, rs * 0.8, cs, cs, rs);
    rg.addColorStop(0, "rgba(255,255,255,0)"); rg.addColorStop(0.72, "rgba(255,255,255,0.45)"); rg.addColorStop(0.93, dk ? "rgba(255,255,255,0.7)" : "rgba(120,135,215,0.45)"); rg.addColorStop(1, "rgba(255,255,255,0)");
    h.fillStyle = rg; h.beginPath(); h.arc(cs, cs, rs, 0, TAU); h.fill();
    h.lineCap = "round";
    h.strokeStyle = "rgba(255,255,255,0.8)"; h.lineWidth = rs * 0.1; h.beginPath(); h.arc(cs, cs, rs * 0.74, Math.PI * 1.08, Math.PI * 1.4); h.stroke();
    h.fillStyle = "rgba(255,255,255,0.95)"; h.beginPath(); h.ellipse(cs - rs * 0.3, cs - rs * 0.52, rs * 0.2, rs * 0.1, -0.5, 0, TAU); h.fill();
    h.strokeStyle = "rgba(255,255,255,0.42)"; h.lineWidth = rs * 0.06; h.beginPath(); h.arc(cs, cs, rs * 0.78, Math.PI * 0.16, Math.PI * 0.3); h.stroke();
    h.fillStyle = "rgba(255,255,255,0.7)"; h.beginPath(); h.arc(cs + rs * 0.44, cs + rs * 0.46, rs * 0.07, 0, TAU); h.fill();
    bubbleTexKey = key; bubbleBakes++;
    return (bubbleTexV = { film, shell });
  }
  /** 그 자리의 방울(없으면 -1): 위에 그려진 것부터. 손가락으로도 누르기 쉽게 둘레 5 를 더 본다 */
  function hitBubble(x, y) {
    for (let i = bubbles.length - 1; i >= 0; i--) { const b = bubbles[i]; if (Math.hypot(x - b.x, y - b.y) < b.r + 5 * S) return i; }
    return -1;
  }
  function bubbleStep(dt) {
    if (!bubbles.length) return;
    const [x0, x1, y0, y1] = paneBox(), band = 44 * S, calm = reduced.matches, k = 1 - Math.exp(-dt * 1.5);
    // 끝 가까이(band)면 가려는 쪽을 안쪽으로 돌리고, 끝 쪽으로 가던 빠르기는 미리 줄인다 — 보이지 않는 벽에 닿거나 튕기지 않는다. lo·hi = 양 끝까지 남은 거리
    const turn = (w, v, lo, hi) => { const n = 1 - smooth(Math.min(lo, hi) / band), s = lo < hi ? 1 : -1; return lerp(v * s < 0 ? v * Math.exp(-dt * 7 * n) : v, lerp(w, s * 12 * S, n), k); };
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.t += dt; b.r = b.R * smooth(0.3 + b.t / 0.4); // 고리에서 부풀며 나온다
      b.vx = turn(calm ? 0 : Math.sin(b.t * 1.3 + b.ph) * 11 * S, b.vx, b.x - b.r - x0, x1 - b.x - b.r);           // 살랑살랑
      b.vy = turn(-b.lift + (calm ? 0 : Math.cos(b.t * 1.7 + b.ph) * 6 * S), b.vy, b.y - b.r - y0, y1 - b.y - b.r); // 천천히 떠오르거나 가라앉는다
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.t > b.life || b.y + b.r >= floorY) popBubble(i); // 제 수명이 다했거나 바닥에 닿았다
      else if (b.t > 0.4 && edgeFade(...bubbleBox(b)) <= 0) bubbles.splice(i, 1); // 그림판 밖에 남았다(고양이가 떠났다): 이미 안 보인다
    }
  }
  /**
   * 픽셀 모드의 비눗방울(놀이의 방울·타는 방울): 칸에 맞춘 동그라미를 직접 찍는다. 매끈한 그림을 도트로 줄이면 방울이 격자 위를 지나갈 때마다
   * 가는 테두리가 칸을 반쯤만 덮어 끊기고 깜빡였다(사용자 2026-12-22). 가운데와 지름을 칸에 맞추니 떠다녀도 모양이 그대로고, 테두리 한 칸은 늘 이어진다.
   * 색은 원래 그림에서 읽는다: 테두리 쪽(BUBBLE_IN 밖)은 도는 막(film)과 껍질(shell)의 빛, 안쪽은 반투명한 면 둘(포인트 색과, 막의 빛깔 가운데
   * 포인트 색과 가장 다른 것 — 사용자 2026-12-21: 면으로 반투명 색 채워서 그냥 동그라미로 보이지 않게)
   */
  const BUBBLE_IN = 0.8; // 안쪽 면의 반지름(방울 반지름의 몫). 그 밖은 원래 테두리
  /** 방울을 G 격자의 칸으로: 지름 d(칸), 왼쪽 위 칸 (i, j) */
  function bubbleSnap(G, b) {
    const c = G.cell, d = Math.max(3, Math.round((2 * b.r * DPR) / c)), at = (v) => (d % 2 ? Math.floor(v) + 0.5 : Math.round(v)) - d / 2;
    return { d, i: at(((b.x - RX) * DPR - G.ax) / c), j: at(((b.y - RY) * DPR - G.ay) / c) };
  }
  /** T = 구운 막·껍질(pad = 껍질 그림의 절반이 반지름의 몇 배인가), face = 안쪽 면의 불투명도, rimAt = 테두리가 가장 짙은 자리(반지름의 몫), two = 거꾸로 도는 막도 겹친다, front = 앞에 있는 방울들(겹친 자리는 앞 방울 것) */
  function drawBubbleCells(G, b, T, { pad = 1.2, face = 0.4, rimAt = 0.93, two = false, front = [] } = {}) {
    const a = edgeFade(...bubbleBox(b)) * Math.min(1, b.t / 0.12);
    if (a <= 0 || b.r < 0.5) return;
    const { d, i, j } = bubbleSnap(G, b), R = d / 2, R2 = (R - 0.2) ** 2, c = G.cell, over = front.map((f) => bubbleSnap(G, f)).filter((f) => f.i < i + d && f.i + f.d > i && f.j < j + d && f.j + f.d > j);
    const q = bubbleGlint(b), arm = d >= 7 && q > 0.25 ? Math.max(1, Math.round(R * 0.4 * q)) : 0, key = [G.stamp, d, arm, theme.accent, ...over.flatMap((f) => [f.d, f.i - i, f.j - j])].join();
    const P = (b.pix ??= { cv: document.createElement("canvas"), key: "" });
    if (P.key !== key) {
      P.key = key; P.cv.width = P.cv.height = d;
      const read = (cv) => ({ n: cv.width, d: cv.getContext("2d").getImageData(0, 0, cv.width, cv.width).data }), film = (T.filmPx ??= read(T.film)), shell = (T.shellPx ??= read(T.shell));
      const sp = bubbleSpin(b), cs = Math.cos(sp), sn = Math.sin(sp), n0 = d > 24 ? 2 : 3, s2 = -b.ph - b.t * 0.8, c2 = Math.cos(s2), n2 = Math.sin(s2), ac = hex2rgb(theme.accent), dist = (k) => Math.hypot(k[0] - ac[0], k[1] - ac[1], k[2] - ac[2]);
      const lit = mixc(ac, WHITE, 0.45), dim = mixc([[255, 130, 195], [255, 222, 110], [110, 200, 255], [178, 135, 255]].reduce((m, k) => (dist(k) > dist(m) ? k : m)), WHITE, 0.3);
      const inside = (x, y) => (x + 0.5 - R) ** 2 + (y + 0.5 - R) ** 2 <= R2, img = new ImageData(new Uint8ClampedArray(d * d * 4), d, d), D = img.data, sum = [0, 0, 0, 0];
      const lay = (px, u, v, al = 1) => { // 구운 그림의 (u, v)(-1..1) 자리를 지금 색 위에 얹는다
        const x = Math.min(px.n - 1, Math.max(0, ((u + 1) / 2) * px.n | 0)), y = Math.min(px.n - 1, Math.max(0, ((v + 1) / 2) * px.n | 0)), p = (y * px.n + x) * 4, k = (px.d[p + 3] / 255) * al;
        for (let m = 0; m < 3; m++) cur[m] = cur[m] * (1 - k) + px.d[p + m] * k; cur[3] = cur[3] * (1 - k) + k;
      }, cur = [0, 0, 0, 0]; // 색은 불투명도를 곱한 값
      for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
        if (!inside(x, y) || over.some((f) => (x + i - f.i + 0.5 - f.d / 2) ** 2 + (y + j - f.j + 0.5 - f.d / 2) ** 2 <= (f.d / 2 - 0.2) ** 2)) continue;
        const rim = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1), p = (y * d + x) * 4;
        const n = Math.hypot(x + 0.5 - R, y + 0.5 - R) < (BUBBLE_IN - 0.05) * R && d > 24 ? 1 : n0; // 큰 방울의 안쪽은 고른 면이라 한 번만 본다
        sum.fill(0);
        for (let s = 0; s < n * n; s++) {
          let u = (x + ((s % n) + 0.5) / n - R) / R, v = (y + (((s / n) | 0) + 0.5) / n - R) / R; const l = Math.hypot(u, v);
          if (rim) { u *= rimAt / l; v *= rimAt / l; } // 테두리 칸: 막이 가장 짙은 자리의 빛깔로
          cur.fill(0);
          if (rim || l > BUBBLE_IN) { lay(film, u * cs + v * sn, v * cs - u * sn, two ? 0.85 : 1); if (two) lay(film, -(u * c2 + v * n2), v * c2 - u * n2, 0.4); }
          else { const f = (u + 0.2) ** 2 + (v + 0.24) ** 2 < 0.81 * BUBBLE_IN ** 2 ? lit : dim; for (let m = 0; m < 3; m++) cur[m] = f[m] * face; cur[3] = face; }
          if (d >= 7) lay(shell, u / pad, v / pad); // 작은 방울은 껍질의 반짝임들이 저마다 한 칸씩 찍혀 흰 점투성이가 된다
          for (let m = 0; m < 4; m++) sum[m] += cur[m];
        }
        const A = sum[3] / (n * n); if (A <= 0) continue;
        D[p] = sum[0] / sum[3]; D[p + 1] = sum[1] / sum[3]; D[p + 2] = sum[2] / sum[3];
        D[p + 3] = rim || A >= 0.5 ? 255 : (Math.max(1, Math.round(A * 5)) / 5) * 255; // 도트의 반투명은 다섯 단계(pixelate 의 ghost 와 같다)
      }
      const dot = (x, y) => { if (inside(x, y)) { const p = (y * d + x) * 4; if (D[p + 3]) D[p] = D[p + 1] = D[p + 2] = D[p + 3] = 255; } };
      if (d >= 5 && d < 7) dot(1 + (d > 5), 1 + (d > 5)); // 작은 방울: 반짝임 한 칸
      const gx = Math.floor(R - R * 0.3), gy = Math.floor(R - R * 0.52);
      if (arm) for (let k = -arm; k <= arm; k++) { dot(gx + k, gy); dot(gx, gy + k); }
      P.cv.getContext("2d").putImageData(img, 0, 0);
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.globalAlpha *= a;
    ctx.drawImage(P.cv, 0, 0, d, d, G.ax + i * c, G.ay + j * c, d * c, d * c);
    ctx.restore();
  }
  /** 방울: 구운 막 두 겹(둘째는 뒤집어 반대로 돈다 — 무늬가 흐르는 것처럼) 위에 테두리 빛·반사광, 큰 반사광 자리에 가끔 별 */
  function drawBubble(b) {
    if (solidly({ kind: "bubble", id: b, x: b.x, y: b.y, r: b.r * Math.min(1, b.t / 0.12), t: b.t, near: !!(cat.act && cat.act.tap && cat.act.tap.b === b) })) return;
    const a = edgeFade(...bubbleBox(b)) * Math.min(1, b.t / 0.12), r = b.r;
    if (a <= 0 || r < 0.5) return;
    const calm = reduced.matches, wob = calm ? 0 : Math.sin(b.t * 5 + b.ph) * 0.05, T = bubbleTex(), q = bubbleGlint(b);
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(b.x, b.y); ctx.scale(1 + wob, 1 - wob);
    ctx.save(); ctx.rotate(bubbleSpin(b)); ctx.drawImage(T.film, -r, -r, 2 * r, 2 * r); ctx.restore();
    if (!calm) { ctx.save(); ctx.globalAlpha *= 0.55; ctx.rotate(-b.ph - b.t * 0.8); ctx.scale(-1, 1); ctx.drawImage(T.film, -r, -r, 2 * r, 2 * r); ctx.restore(); }
    ctx.drawImage(T.shell, -r * 1.2, -r * 1.2, 2.4 * r, 2.4 * r);
    if (q > 0) drawStar(-r * 0.3, -r * 0.52, r * 0.54 * q, "#ffffff");
    ctx.restore();
  }
  /** 막대 고리 자리: 쥔 앞발에서 앞·위로(막대가 발을 따라온다) */
  const bubbleRing = () => { const p = cat.legs[NEAR_FRONT].footW; return [p[0] + cat.face * 6 * S, p[1] - 17 * S]; };
  /** 비눗방울 막대: 손잡이(쥔 발 → 고리 밑)와 고리, 고리 안엔 옅은 비눗물 막. 포인트 색 */
  function drawBubbleWand() {
    const p = cat.legs[NEAR_FRONT].footW, [x, y] = bubbleRing(), s = S, f = cat.face;
    if (solidly({ kind: "loop", x: p[0], y: p[1] })) return;
    if (PIXDRAW) { wandPix.push({ p: [...p], x, y, f, k: popK }); return; } // 픽셀 모드: 앞 소품 겹 위에 따로 찍는다(draw)
    ctx.save(); ctx.lineCap = "round";
    ctx.strokeStyle = ptc(-0.06); ctx.lineWidth = 2.4 * s; ctx.beginPath(); ctx.moveTo(p[0] - f * 1.5 * s, p[1] + 3 * s); ctx.lineTo(x - f * 1.2 * s, y + 5.6 * s); ctx.stroke();
    ctx.fillStyle = "rgba(170,215,255,0.3)"; ctx.beginPath(); ctx.ellipse(x, y, 3.6 * s, 5.6 * s, f * 0.12, 0, TAU); ctx.fill();
    ctx.strokeStyle = ptc(0.12); ctx.lineWidth = 1.8 * s; ctx.beginPath(); ctx.ellipse(x, y, 3.6 * s, 5.6 * s, f * 0.12, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  /**
   * 픽셀 모드의 막대: 잔 칸에 맞춰 직접 찍는다 — 앞 소품 겹에선 가는 고리 안팎에 윤곽선이 붙어 구멍이 메워지고 덩어리가 됐다(사용자 2026-12-22).
   * 고리는 구멍이 늘 남게 적어도 3×5 칸. k = 나올 때·들어갈 때의 크기
   */
  function drawWandCells(G, { p, x, y, f, k }) {
    const c = G.cell, u = (S * DPR * k) / c, col = (v, o) => Math.floor(((v - o) * DPR) / c); if (u <= 0.05) return;
    const at = (q, m) => p[m] + (q - p[m]) * k, i0 = Math.floor(((at(x, 0) - RX) * DPR - G.ax) / c), j0 = Math.floor(((at(y, 1) - RY) * DPR - G.ay) / c);
    const a = Math.max(1, Math.round(3.6 * u)), b = Math.max(2, Math.round(5.6 * u)), inside = (i, j) => (i / (a + 0.35)) ** 2 + (j / (b + 0.35)) ** 2 <= 1, t = Math.max(1, Math.min(a - 1, Math.round(1.6 * u)));
    const put = (i, j, w = 1) => ctx.fillRect(G.ax + (i0 + i) * c, G.ay + (j0 + j) * c, w * c, c);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 손잡이: 고리 밑에서 쥔 발까지
    const ex = Math.round((-(x - p[0]) - f * 1.5 * S) * DPR * k / c), ey = Math.max(b + 1, Math.round(((p[1] - y) + 3 * S) * DPR * k / c)), hw = Math.max(1, Math.round(2.2 * u));
    ctx.fillStyle = ptc(-0.06); for (let j = b; j <= ey; j++) put(Math.round((ex * (j - b)) / (ey - b)) - ((hw / 2) | 0), j, hw);
    for (let j = -b; j <= b; j++) for (let i = -a; i <= a; i++) {
      if (!inside(i, j)) continue;
      const rim = !inside(i - t, j) || !inside(i + t, j) || !inside(i, j - t) || !inside(i, j + t);
      ctx.fillStyle = rim ? ptc(0.12) : "rgba(170,215,255,0.4)"; put(i, j); // 구멍엔 옅은 비눗물 막
    }
    ctx.restore();
  }
  const bubbleWandOut = () => leftovers.push({ kind: "prop", layer: "front", anchor: () => cat.legs[NEAR_FRONT].footW, draw: drawBubbleWand, t: 0, life: 0.36 }); // 막대 쏙
  /** 앉은 채 몸을 내밀어 앞발이 닿는 방울(어깨에서 방울 겉까지 50 안, 앞쪽) 가운데 가장 가까운 것 — 큰 방울은 가운데가 멀어도 겉이 닿는다 */
  function reachBubble() {
    const c = cat, h = c.legs[NEAR_FRONT].hipW;
    let best = null, bd = 50 * S;
    for (const b of bubbles) { const d = Math.hypot(b.x - h[0], b.y - h[1]) - b.r * 0.8; if (b.t > 0.5 && (b.x - h[0]) * c.face > 4 * S && d < bd) { bd = d; best = b; } }
    return best;
  }
  defineActivity("bubbles", { // 막대가 뿅 → 고리에 후(방울 서넛) → 막대는 쏙, 닿는 방울을 앞발로 톡 → 다시 후
    name: "비눗방울", label: "비눗방울 부는 중", room: 64,
    start(A) { A.ph = "blow"; A.pt = 0; A.wt = 0; A.next = 0.7; A.puff = 9; A.tap = null; A.cool = 0; A.saw = null; },
    step(A, dt) {
      const c = cat;
      A.pt += dt; A.cool -= dt; A.puff += dt;
      if (A.saw && (A.saw.t -= dt) <= 0) A.saw = null;
      if (A.ph === "blow") {
        A.wt += dt;
        if (A.pt >= A.next && A.pt < 2) { A.next = A.pt + rand(0.3, 0.42); A.puff = 0; const [x, y] = bubbleRing(); blowBubble(x + c.face * 3 * S, y, c.face); }
        if (A.pt > 2.3) { A.ph = "play"; A.pt = 0; A.cool = 0.25; bubbleWandOut(); }
        return;
      }
      const T = A.tap;
      if (T) { // 앞발이 방울까지 갔다(0.2초) 톡, 다시 내린다
        const was = T.u, live = bubbles.includes(T.b);
        T.u += dt;
        if (live && was < 0.2) T.at = [T.b.x, T.b.y, T.b.r];
        if (live && was < 0.2 && T.u >= 0.2) popBubble(bubbles.indexOf(T.b));
        if (T.u > 0.46) { A.tap = null; A.cool = rand(0.25, 0.5); }
      } else if (A.cool <= 0) { const b = reachBubble(); if (b) A.tap = { b, u: 0, at: [b.x, b.y, b.r] }; }
      if (!A.tap && (A.pt > 3.4 || (A.pt > 1.2 && !bubbles.length))) { A.ph = "blow"; A.pt = 0; A.wt = 0; A.next = 0.7; } // 다시 분다
    },
    pose(A, ramp) {
      const c = cat, m = mouthPt(), blow = A.ph === "blow", T = A.tap;
      let pt = [m[0] + c.face * 8 * S, m[1] + 16 * S], w = blow ? smooth((A.pt - 0.1) / 0.35) : 1 - smooth(A.pt / 0.3), tapW = 0; // 막대를 입 앞에 든다 · 내린다
      if (T) {
        const e = smooth(T.u / 0.2), from = [ahead(22), floorY - 30 * S], to = [T.at[0] - c.face * T.at[2] * 0.4, T.at[1] + T.at[2] * 0.3];
        pt = [lerp(from[0], to[0], e), lerp(from[1], to[1], e)]; w = tapW = T.u < 0.2 ? smooth(T.u / 0.1) : 1 - smooth((T.u - 0.24) / 0.22);
      }
      const puff = blow ? Math.max(0, 1 - A.puff / 0.25) : 0; // 불 때마다 고개를 살짝 내민다
      let near = null;
      if (!blow && !T) for (const b of bubbles) if (!near || Math.hypot(b.x - c.head.x, b.y - c.head.y) < Math.hypot(near.x - c.head.x, near.y - c.head.y)) near = b;
      return {
        sit: true, lean: 14 * tapW, expr: blow ? "idle" : "curious", lid: blow ? 0.42 : null, ear: blow ? 0.02 : 0.1, tt: blow ? 0.05 + 0.05 * puff : -0.04,
        look: A.saw ? [A.saw.x, A.saw.y] : T ? [T.at[0], T.at[1]] : blow ? bubbleRing() : near ? [near.x, near.y] : null,
        feetW: w * ramp, feet: { [NEAR_FRONT]: () => pt }, reach: T ? { [NEAR_FRONT]: 1.5 } : null, pawFront: w > 0.05, pawBeans: false,
        tail: sitTail({ sway: 6, period: 3, still: 0.2, flick: [3, 6, 10, 0.4] }),
      };
    },
    drawFront(A) { if (A.ph === "blow") { const p = cat.legs[NEAR_FRONT].footW; withPop(p[0], p[1], popIn(A.wt - 0.1), drawBubbleWand); } },
    end(A) { if (A.ph === "blow" && A.wt > 0.1) bubbleWandOut(); }, // 떠 있는 방울은 그대로 떠다니다 터진다
  });

  /* ----- 상자에 쏙 ----- */
  /* 상자 그림(상자에 쏙·상자 뒤지기): 앞에서 살짝 내려다본 한 시점. 입구는 앞 테두리(top)와 뒤 테두리(그 위 D, 양끝이 IN 만큼 좁다) 사이.
     뚜껑 날개 넷 — 뒤는 서 있고, 좌우는 옆으로 벌어지고(둘 다 뒤 겹: 고양이 뒤), 앞은 앞으로 접혀 앞면에 늘어진다(앞 겹).
     bx.lean(-1 왼쪽 | 1 오른쪽)·bx.press(0..1): 고양이가 기댄 쪽 옆 날개는 눌려 옆면을 따라 접힌다(고양이 밑에 깔린다) */
  function drawBox(bx, part) {
    if (solidly(part === "back" ? { kind: "box", id: bx, x: bx.x, w: bx.w, h: bx.h, press: bx.press || 0 } : null)) return; // 입체 상자는 앞뒤가 한 덩어리다
    const s = S, x0 = bx.x - bx.w / 2, x1 = bx.x + bx.w / 2, top = floorY - bx.h, D = 6 * s, IN = 5 * s;
    const quad = (col, ...p) => { ctx.fillStyle = col; ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
    if (part === "back") { // 포인트 색 계열 — 안쪽은 짙게, 빛 받는 날개 안쪽 면은 옅게
      quad(ptc(0.2), [x0 + IN, top - D], [x0 + IN + 1.5 * s, top - D - 13 * s], [x1 - IN - 1.5 * s, top - D - 13 * s], [x1 - IN, top - D]); // 뒤 날개: 서 있다
      quad(ptc(-0.12), [x0 + IN, top - D], [x1 - IN, top - D], [x1, top], [x0, top]); // 입구로 보이는 안쪽 뒷벽
      for (const d of [-1, 1]) { // 옆 날개: 옆 테두리(앞 모서리 → 뒤 모서리)에서 바깥으로. a = 곧게 선 데서 바깥으로 젖힌 각
        const xf = d < 0 ? x0 : x1, xb = xf - d * IN, pr = bx.lean === d ? bx.press || 0 : 0, a = lerp(1.0, 2.9, pr), L = 14 * s;
        const ox = d * Math.sin(a) * L, oy = -Math.cos(a) * L;
        quad(ptc(lerp(0.3, 0.08, pr)), [xf, top], [xb, top - D], [xb + ox * 0.9, top - D + oy * 0.9], [xf + ox, top + oy]);
      }
      return;
    }
    const hh = bx.h, fl = Math.min(13 * s, bx.h * 0.42); // 앞면은 바닥선까지(그 아래는 마당에서 화면 밖이라 잘렸다). 상자 밑 털은 고양이를 바닥선에서 잘라 안 비친다
    ctx.fillStyle = ptc(0.42); roundRect(ctx, x0, top, bx.w, hh, 2 * s); ctx.fill(); // 앞면
    ctx.fillStyle = "rgba(255,255,255,0.3)"; ctx.fillRect(bx.x - 5 * s, top + hh * 0.62, 10 * s, hh * 0.38); // 바닥 이음매 테이프가 앞면으로 올라온 끝
    quad(ptc(0.26), [x0 + s, top + fl - s], [x1 - s, top + fl - s], [x1 - s, top + fl + 1.8 * s], [x0 + s, top + fl + 1.8 * s]); // 앞 날개 밑 그림자
    quad(ptc(0.55), [x0, top], [x1, top], [x1 + 1.5 * s, top + fl], [x0 - 1.5 * s, top + fl]); // 앞 날개: 앞으로 접혀 앞면에 늘어졌다(안쪽 면)
    ctx.fillStyle = ptc(0.68); ctx.fillRect(x0, top, bx.w, 2 * s); // 접힌 모서리(앞 테두리)
  }
  defineActivity("box", { // 상자가 뿅 → 쏙 들어가서: 눈만 빼꼼 / 얼굴을 쑥 내밀고 두리번 / 앞발을 걸치고 얼굴 내밀기 / 쏙 숨기
    name: "상자에 쏙", label: "상자 속에 숨는 중",
    start(A, kit) {
      A.ph = "peek"; A.pt = 0; A.dur = 1.6; A.hy = 6; A.hv = 0; A.pw = 0; A.ta = 0;
      // 상자 가구가 놓여 있으면 그리로 걸어가 들어간다(사용자: 상자 놀이는 상자 가구로). 그림은 정지 그림 층(뒤)과 엔진(앞 겹)
      const f = furnOf("box");
      if (f) { A.fbox = f; A.box = { x: f.x, w: f.box.w, h: -FA.boxOpening(S, f.slotW).rim }; return; } // 높이 = 앞 테두리(머리·걸친 앞발의 기준)
      // 상자는 고양이를 다 담아야 한다: 높이는 식빵 자세 몸통 위까지, 폭은 엉덩이 끝부터 (안쪽으로 당긴) 머리 앞까지 + 털 여유
      const c = cat, B = c.bd, fur = { short: 3, medium: 7, long: 16 }[c.fur];
      const back = (50 * B.bx + fur) * S, front = (64 * B.bx + fur * 0.6) * S;
      const box = (A.box = { x: c.x + (c.face * (front - back)) / 2, w: back + front, h: (loafH() + 25 * B.by + 4 + fur * 0.4) * S });
      kit.back(() => [box.x, floorY], () => drawBox(box, "back"));
      kit.front(() => [box.x, floorY], () => drawBox(box, "front"));
      burst(box.x, floorY - 40 * S);
    },
    // 상자 가구: 상자 가운데로 걸어가 쏙(그때부터 A.ta 기준으로 들어간다)
    wander(A) {
      const f = A.fbox && furnOf("box");
      if (!f) { if (cat.mode !== "act") setMode("act"); return; }
      A.box = { x: f.x, w: f.box.w, h: -FA.boxOpening(S, f.slotW).rim };
      if (approachX(f.x - cat.face * 7 * S, 3)) { A.ta = A.t; setMode("act"); } // 머리 쪽이 상자 안에 들게(뿅 상자와 같은 자리)
    },
    step(A, dt) {
      if (cat.mode !== "act") return;
      A.pt += dt;
      if (A.t - A.ta > 0.75 && A.pt > A.dur) { // 다음 동작을 무작위로(같은 건 연달아 하지 않게)
        const next = { peek: ["face", "paws", "duck"], face: ["paws", "peek", "duck"], paws: ["face", "duck", "peek"], duck: ["peek", "face", "paws"] }[A.ph];
        A.ph = next[Math.floor(Math.random() * next.length)]; A.pt = 0;
        A.dur = { peek: rand(1.4, 2.2), face: rand(1.8, 2.8), paws: rand(2.2, 3.2), duck: rand(0.6, 0.9) }[A.ph];
      }
      // 머리 높이(상자 테두리 기준, 로컬 단위)와 앞발 걸치기. 머리는 살짝 넘쳤다 자리 잡는 쫀득한 스프링으로
      const [ty, tw] = { peek: [-7, 0], face: [-23, 0], paws: [-21, 1], duck: [22, 0] }[A.ph]; // 숨을 땐 귀 끝만 남게
      A.hv += ((ty - A.hy) * 170 - A.hv * 13) * dt; A.hy += A.hv * dt;
      A.pw = lerp(A.pw, tw, 1 - Math.exp(-dt * 6));
    },
    pose(A) {
      const c = cat, bx = A.box, inn = smooth((A.t - A.ta - 0.25) / 0.5), rim = floorY - bx.h;
      const look = A.ph === "face" ? Math.sin(A.pt * 2.2) : 0; // 얼굴을 내밀면 두리번
      const paw = (near) => () => [c.head.x + c.face * (near ? 11 : -3) * S, rim - PAW.ry * S + (near ? 1 : -1) * S]; // 테두리에 걸친 앞발
      return {
        // 몸은 식빵 자세로 바닥에 그대로(바닥 밑으로 가라앉히면 상자 아래로 비친다). 앞발을 걸칠 땐 앞다리를 더 뻗는다
        loaf: true, dy: -2.5 * inn, expr: "idle", reach: { [NEAR_FRONT]: 1 + 0.25 * A.pw, [FAR_FRONT]: 1 + 0.25 * A.pw },
        ear: A.ph === "duck" ? -0.1 : A.ph === "face" ? -0.08 : 0.05, tt: A.ph === "face" ? 0.07 * look : null,
        head: (anc) => [anc[0] - c.face * 10 * S * inn + c.face * 3 * S * look, lerp(anc[1], rim + A.hy * S, inn)], // 머리는 상자 안쪽으로
        feetW: A.pw * inn, feet: { [NEAR_FRONT]: paw(true), [FAR_FRONT]: paw(false) },
        pawFront: A.pw > 0.3 ? [FAR_FRONT, NEAR_FRONT] : null, pawBeans: false, // 내민 얼굴보다 앞에 보이게
        // 상자 가구는 칸에 맞춰 작아 엉덩이가 상자 끝 가까이라, 세운 꼬리는 상자 밖으로 솟는다 — 몸에 붙여 눕혀 상자 안에(앞벽이 가린다)
        tail: A.fbox ? calmTail(3, [4, 9, 0, 0.5]) : { base: 245, curl: 3, hook: 14, sway: 7, period: 3.5, still: 0.2, flick: [2, 4, 12, 0.4], dyn: TAIL_CALM },
      };
    },
  });


  /* ----- 가구 놀이(docs/neko-furniture.md §2): 조명·캣타워·캣휠·소파. 상자는 위의 상자 놀이가 상자 가구를 쓴다 -----
     놓인 가구가 있을 때만 감독이 고른다. 모두 돌아다니는 활동이라 가구로 걸어가고, 올라앉는 건 창 윗변과 같은 길(towerJump ·
     settleSurface)이다 — 그래서 잡았다 놓아도 가구 위에 내린다. */
  /** 바닥에서 x 로 걸어가 선다(가까우면 그쪽을 보고). 닿았으면 true */
  function approachX(x, tol = 6) {
    const c = cat, want = clamp(x, walkLo(), walkHi());
    if (c.mode === "walk") {
      if (offBy(want) < tol * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
      else if (Math.abs(want - c.target) > 10 * S) walkTo(want);
      return false;
    }
    if (offBy(want) > (tol + 6) * S) { if (c.modeT > 0.15) walkTo(want); return false; }
    return c.mode === "idle" && c.modeT > 0.2;
  }
  /** 가구 면(top) 위로: 다른 면 위면 먼저 내려오고, 바닥에선 면 끝 바깥에서 뛰어오른다. 다 올라갔으면 true */
  function goOnto(st, top) {
    const c = cat;
    if (c.perch && c.perch.id === top.id) return true;
    if (!GROUND.has(c.mode) || c.mode === "land") return false;
    if (c.perch && c.perch.fid !== top.fid) { if (!c.hopDir) hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); return false; }
    const mid = (top.x0 + top.x1) / 2, half = (top.x1 - top.x0) / 2, land = clamp(c.x, top.x0 + Math.min(half, 30 * S), top.x1 - Math.min(half, 30 * S));
    if (!c.perch) { // 바닥: 면 끝 바깥 쪽에서
      const side = Math.sign(c.x - mid) || -c.face, take = mid + side * (half + 34 * S);
      if (!approachX(take, 8)) return false;
    } else if (c.mode !== "idle" || c.modeT < 0.3) return false;
    towerJump(st, top, land);
    return false;
  }
  const topsOf = (f) => (f ? TOPS.filter((t) => t.fid === f.id) : []);

  defineActivity("lamp", { // 조명으로 걸어가 앞발로 기둥을 톡: 켜고 끈다(밖이 어두운데 꺼져 있거나 밝은데 켜져 있을 때 감독이 고른다)
    name: "조명 켜고 끄기", label: "조명 만지는 중", roam: true,
    // 마법으로(neko.act magic): 다가가지 않고 그 자리에서(멀면 120 안까지만) 별 지팡이로 가리켜 켜고 끈다
    start(A) { A.at = -1; A.magic = !!(wish && wish.magic && !wish.gift && !wish.fid); if (A.magic) wish = null; },
    wander(A) {
      const f = furnOf("lamp");
      if (!f) { endAct(); return; }
      const dir = Math.sign(f.x - cat.x) || cat.face, stand = A.magic ? clamp(cat.x, f.x - 120 * S, f.x + 120 * S) : f.x - dir * (f.box.w / 2 + 24 * S);
      if (!approachX(stand)) return;
      if (cat.face !== dir) { cat.face = dir; setMode("idle"); return; }
      A.at = A.t; setMode("act");
    },
    step(A) {
      const f = furnOf("lamp");
      if (cat.mode !== "act" || A.at < 0 || !f) return;
      const u = A.t - A.at;
      if (A.magic) {
        magicUse({ hand: true, aim: 0.55 });
        if (!A.done && u > 0.8) { A.done = true; toggleLamp(f); if (!reduced.matches) burst(f.x, BASE_Y - f.box.h * 0.8, 6, magic.col.star); }
        if (u > 2) endAct();
        return;
      }
      if (!A.done && u > 0.55) { A.done = true; toggleLamp(f); }
      if (u > 1.7) endAct();
    },
    pose(A) {
      const f = furnOf("lamp"), u = A.t - Math.max(0, A.at);
      if (A.magic) { // 서서 지팡이를 조명 쪽으로 들어 톡
        const k = u < 0.5 ? smooth(u / 0.5) : u < 1.3 ? 1 : 1 - smooth((u - 1.3) / 0.5), flick = u > 0.6 && u < 0.9 ? Math.sin(((u - 0.6) / 0.3) * Math.PI) : 0;
        return { ear: 0.08, expr: "happy", look: f ? [f.x, BASE_Y - f.box.h * 0.8] : null, feetW: k, feet: { [NEAR_FRONT]: () => [ahead(20 + 3 * flick), floorY - (24 + 8 * k) * S] }, pawFront: true, pawBeans: false, tail: calmTail(5) };
      }
      const w = u < 0.45 ? smooth(u / 0.45) : u < 0.75 ? 1 : 1 - smooth((u - 0.75) / 0.4);
      const pt = f ? [f.x - cat.face * 3 * S, BASE_Y - Math.min(f.box.h * 0.32, 46 * S)] : null;
      return { ear: -0.1, expr: "curious", look: pt, feetW: pt ? w : 0, feet: pt ? { [NEAR_FRONT]: () => pt } : null, tail: calmTail(5) };
    },
  });

  defineActivity("cattower", { // 1층으로 폴짝, 2층으로 폴짝, 꼭대기에서 두리번, 내려와 다시(감독이 그만하게 할 때까지)
    name: "캣타워", label: "캣타워에서 노는 중", roam: true, perchOk: true,
    start(A) { A.stage = "up"; A.rest = 0; },
    wander(A) {
      const c = cat, f = furnOf("cattower"), tiers = topsOf(f).sort((a, b) => b.y - a.y); // 아래층부터
      if (!f || !tiers.length) { endAct(); return; }
      if (A.rest > 0) return;
      const on = c.perch && c.perch.fid === f.id ? tiers.findIndex((t) => t.id === c.perch.id) : -1;
      if (A.stage === "up") {
        const next = tiers[on + 1];
        if (!next) { A.stage = "look"; A.rest = rand(2.5, 4.5); setMode("act"); return; } // 꼭대기
        if (on >= 0 && c.mode === "idle" && c.modeT > 0.2 && A.pausedOn !== c.perch.id) { A.pausedOn = c.perch.id; A.rest = rand(0.8, 1.6); setMode("act"); return; } // 층마다 한 번 잠깐
        goOnto(A, next);
        return;
      }
      if (A.stage === "look") { A.stage = "down"; return; }
      if (A.stage === "down") {
        if (!c.perch) { A.stage = "up"; A.pausedOn = null; A.rest = rand(1.5, 3); return; }
        if (!c.hopDir) hopDown(Math.random() < 0.5 ? -1 : 1);
      }
    },
    step(A, dt) {
      if (A.rest > 0) { A.rest -= dt; if (A.rest <= 0 && cat.mode === "act") setMode("idle"); }
    },
    look() { return null; },
    pose(A) {
      const look = A.stage === "look" ? Math.sin(A.t * 1.7) : 0;
      return { sit: true, ear: -0.12, expr: "curious", tt: 0.12 * look, look: [cat.x + cat.face * 80 * S + look * 60 * S, cat.head.y - 30 * S], tail: sitTail({ sway: 4, period: 3, still: 0.2, flick: [0.8, 2, 14, 0.3] }) };
    },
  });

  defineActivity("wheel", { // 캣휠 안으로 들어가 달린다(바퀴가 돈다). 가끔 멈춰 숨 고르기
    // 숨 고르기는 바퀴 안 레일에 선 채 헥헥(사용자: 잠깐 멈출 때는 캣휠 안에서, 밖으로 나오는 건 활동이 끝날 때만)
    name: "캣휠", label: "캣휠 달리는 중", roam: true,
    start(A) { A.run = 0; A.pause = 0; A.pause0 = 0; },
    wander(A) {
      const c = cat, f = furnOf("wheel");
      if (!f) { endAct(); return; }
      if (c.treadmill) return;
      if (A.pause > 0) return;
      const rail = topsOf(f)[0]; // 바퀴 안 레일
      if (!rail || !goOnto(A, rail) || c.mode !== "idle" || c.modeT < 0.2) return; // 안으로 폴짝
      c.treadmill = { r: f.box.h * 0.42, get spin() { return f.spin || 0; }, set spin(v) { f.spin = v; } };
      f.spinning = true; syncFurnHeld();
      A.run = rand(5, 9);
      c.target = c.x + c.face * 1000 * S; c.speed = 0; setMode("walk");
    },
    step(A, dt) {
      const c = cat, f = furnOf("wheel");
      if (A.pause > 0) { A.pause -= dt; if (A.pause <= 0 && c.mode === "act") setMode("idle"); return; } // 다 쉬면 idle → wander 가 다시 달린다
      if (!c.treadmill) return;
      A.run -= dt;
      if (A.run <= 0 && (c.mode === "walk" || c.mode === "idle")) { c.treadmill = null; if (f) { f.spinning = false; syncFurnHeld(); } c.speed = 0; setMode("act"); A.pause = A.pause0 = rand(1.6, 2.8); } // 숨 고르기(폴짝 중이면 내려앉은 뒤 — 공중에서 멈추지 않게)
    },
    pose(A) { // act 는 숨 고르기 때뿐: 선 채 입을 벌리고 빠르게 헥헥
      const ph = reduced.matches ? 0 : Math.sin(A.t * TAU * 2.6), k = smooth(Math.min(1, (A.pause0 - A.pause) / 0.3));
      return { expr: "happy", pant: k * (0.55 + 0.12 * ph), sq: 1 + 0.03 * ph * k, ear: -0.08 };
    },
    end() {
      const f = furnOf("wheel");
      cat.treadmill = null; if (f) { f.spinning = false; syncFurnHeld(); }
      if (cat.mode === "walk") { cat.speed = 0; cat.vx = 0; setMode("idle"); } // 달리던 목표로 걸어가지 않게
      if (f && cat.perch && cat.perch.fid === f.id) hopDown(f.x < W / 2 ? 1 : -1); // 활동이 끝나면 바퀴 밖으로(무대 안쪽으로 폴짝)
    },
  });

  /* ----- 탁자(0.1.28, 사용자: 탁자 위 물건을 가끔 앞발로 툭 밀어 떨어뜨린다 — 고양이답게, 쳐다보다 밀기도) -----
     윗면에 올라가 앉거나 식빵. 위에 물건이 있으면 한 판에 45% 만(너무 잦지 않게) 먼저 탁자 옆 바닥에 서서 그 물건을 올려다보다가,
     뒷발로 서서 앞발로 자기 쪽 끝으로 툭 끌어 떨어뜨린다 — 물건이 상판 위로 미끄러져(decorStep slide) 끝을 넘으면 떨어지고, 서면 그
     자리를 알린다. 탁자 위는 고양이보다 좁아 위에서 밀면 물건 위에 겹쳐 섰다. 한 판에 한 번, 그 뒤엔 올라가 쉰다 */
  const tableTop = () => topsOf(furnOf("table")).find((t) => t.hold) || null;
  const onTable = (f) => decor.filter((d) => !d.hidden && d.surface === "furniture" && d.fid === f.id && !d.px && !d.fall);
  defineActivity("table", {
    name: "탁자에서 놀기", label: "탁자 위에서 노는 중", roam: true,
    start(A) { A.sitAs = Math.random() < 0.5 ? "sit" : "loaf"; A.wantPush = Math.random() < 0.45; A.stage = "go"; A.st = 0; A.id = null; },
    wander(A) {
      const c = cat, f = furnOf("table"), top = tableTop();
      if (!f || !top) { endAct(); return; }
      const items = A.wantPush && A.stage === "go" ? onTable(f) : [];
      if (items.length) {
        // 끝에 가장 가까운 물건: 그 끝 바깥 바닥에 서서(탁자 쪽을 보고) 자기 쪽으로 끌어 떨어뜨린다
        const edge = (d) => { const x = decorLayout(d).x; return Math.min(x - top.x0, top.x1 - x); };
        const d = items.reduce((a, b) => (edge(a) <= edge(b) ? a : b)), L = decorLayout(d);
        // 가까운 끝 바깥에 설 바닥이 없으면(벽 끝 칸 탁자) 반대쪽 끝에서. 둘 다 없으면 올라가서 쉰다
        const near = L.x - top.x0 < top.x1 - L.x ? -1 : 1, standOf = (k) => (k < 0 ? top.x0 : top.x1) + k * 30 * S;
        const e = [near, -near].find((k) => standOf(k) > walkLo() - 2 * S && standOf(k) < walkHi() + 2 * S), stand = e ? standOf(e) : 0;
        if (e) {
          if (c.perch) { if (!c.hopDir) hopDown(e); return; }
          if (!approachX(stand, 4)) return;
          if (c.face !== -e) { c.face = -e; setMode("idle"); return; }
          A.id = d.id; A.e = e; A.stage = "stare"; A.st = 0; A.stareFor = rand(1.2, 2.4); setMode("act");
          return;
        }
        A.wantPush = false;
      }
      if (!goOnto(A, top) || c.mode !== "idle" || c.modeT < 0.2) return;
      A.stage = "rest"; setMode("act"); // 앉거나 식빵(소파처럼)
    },
    step(A, dt) {
      if (cat.mode !== "act") return;
      const prev = A.st; A.st += dt;
      const d = A.id && decor.find((o) => o.id === A.id), top = tableTop();
      if ((A.stage === "stare" || A.stage === "push") && (!d || !top || d.surface !== "furniture")) { A.stage = "go"; A.wantPush = false; setMode("idle"); return; } // 물건이 없어졌다
      if (A.stage === "stare" && A.st > A.stareFor) { A.stage = "push"; A.st = 0; }
      else if (A.stage === "push" && prev < 0.35 && A.st >= 0.35) { // 툭: 자기 쪽 끝으로 미끄러진다 — 끝까지 남은 길을 넉넉히 넘게
        const L = decorLayout(d), dist = A.e > 0 ? top.x1 - L.x : L.x - top.x0;
        d.px = [L.x, top.y]; d.slide = { vx: A.e * ((dist + L.w / 2) * 2.4 + 30 * S), x0: top.x0, x1: top.x1, y: top.y };
        A.wantPush = false;
      } else if (A.stage === "push" && A.st > 0.75) { A.stage = "watch"; A.st = 0; }
      else if (A.stage === "watch" && A.st > 1.6) { A.stage = "go"; A.st = 0; setMode("idle"); } // 그다음 올라가 쉰다
    },
    look(A) {
      if (A.stage !== "stare" && A.stage !== "push" && A.stage !== "watch") return null;
      const d = A.id && decor.find((o) => o.id === A.id); if (!d || d.hidden) return null;
      const L = decorLayout(d); return [L.x, L.bottom - L.h * 0.5];
    },
    pose(A, ramp) {
      if (A.stage === "rest" || A.stage === "go") return A.sitAs === "sit" ? { sit: true, ear: 0, lid: 0.25, expr: "idle", tail: sitTail({ sway: 2, period: 5, still: 0.3 }) } : { loaf: true, ear: 0.02, lid: 0.45, expr: "idle", tail: calmTail(6) };
      const d = A.id && decor.find((o) => o.id === A.id), L = d ? decorLayout(d) : null;
      if (A.stage === "stare" || !L) return { sit: true, ear: -0.14, expr: "curious", lid: 0, tail: sitTail({ sway: 5, period: 1.6, still: 0, flick: [0.6, 1.4, 14, 0.3] }) }; // 올려다본다(꼬리 끝 탁탁)
      if (A.stage === "watch") return { sit: true, ear: -0.1, expr: "curious" }; // 떨어진 걸 본다
      // 툭: 뒷발로 서서 가까운 앞발을 올렸다가 물건 먼 쪽에 걸어 자기 쪽으로 끈다
      const u = A.st, far = [L.x + A.e * L.w * 0.3, L.bottom - L.h * 0.45], near = [L.x - A.e * L.w * 0.6, L.bottom - L.h * 0.3], up = [ahead(26), L.bottom - L.h - 12 * S];
      let pt, w;
      if (u < 0.25) { pt = up; w = smooth(u / 0.25); } else if (u < 0.35) { const k = smooth((u - 0.25) / 0.1); pt = [lerp(up[0], far[0], k), lerp(up[1], far[1], k)]; w = 1; }
      else if (u < 0.55) { const k = smooth((u - 0.35) / 0.2); pt = [lerp(far[0], near[0], k), lerp(far[1], near[1], k)]; w = 1; } else { pt = near; w = 1 - smooth((u - 0.55) / 0.2); }
      return { tilt: -0.3 * Math.min(1, u / 0.2), ear: -0.12, expr: "curious", feetW: w, feet: { [NEAR_FRONT]: () => pt }, reach: { [NEAR_FRONT]: 1.5 } };
    },
  });

  /* ----- 자유 가구 쓰임새 넷(docs/neko-furniture-free.md §8): 올라앉기·들어가 숨기·발톱 긁기·매달린 것 치기 -----
     산책에서 물어온 가구(kind "free")가 그 무대에서 내주는 쓰임새(usesOn, §7 다시 보기)를 쓴다. 고를 가구는 그 쓰임새를 내주는 놓인 것 중
     가장 오래 안 논 것. 기본 가구 활동(소파·상자·캣타워)은 그대로. 좌표는 칸 단위 × u(한 칸 px, 칸 맞춤 반영) */
  const freeU = (f) => FA.furnitureBox("free", S, f.slotW, f.shape).u;
  function freeFor(use, A) {
    const list = furniture.filter((f) => f.kind === "free" && f.usesOn?.some((x) => x.u === use));
    if (!list.length) return null;
    if (wish && wish.fid && !A.fid && list.some((f) => f.id === wish.fid)) { A.fid = wish.fid; wish = null; } // 시킨 가구
    const cur = A.fid && list.find((f) => f.id === A.fid);
    if (cur) return cur;
    const f = list.reduce((a, b) => ((a.played ?? -1) <= (b.played ?? -1) ? a : b));
    f.played = time; A.fid = f.id;
    return f;
  }
  /** 숨기 입구(px, 가구 가운데·바닥 기준): boxOpening 과 같은 모양 */
  function freeOpening(f) {
    const io = f.usesOn?.find((x) => x.u === "inside"), u = freeU(f);
    return io ? { x0: io.x0 * u, x1: io.x1 * u, rim: io.rim * u } : { x0: 0, x1: 0, rim: 0 };
  }
  /** 소파가 없을 때 잘 자리: 자유 가구 면 중 누운 고양이(키 1.1배)가 들어가는 것, 푹신한 것 먼저 */
  function freeSleepTop() {
    const tops = TOPS.filter((t) => furniture.some((f) => f.id === t.fid && f.kind === "free") && t.x1 - t.x0 >= 110 * S);
    return tops.find((t) => t.soft) || tops[0] || null;
  }
  const isFree = (fid) => furniture.some((f) => f.id === fid && f.kind === "free");
  function freeStand(A, x, dir) { // 바닥에서 x 에 dir 쪽을 보고 선다(가구 위면 먼저 내려온다). 섰으면 true
    const c = cat;
    if (c.perch) { if (!c.hopDir) hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); return false; }
    if (!approachX(x, 4)) return false;
    if (c.face !== dir) { c.face = dir; setMode("idle"); return false; }
    return true;
  }
  defineActivity("fperch", { // 위로 한 면씩(캣타워처럼) 꼭대기까지, 거기서 앉거나 식빵 — 푹신한 면이면 먼저 꾹꾹이. 끝나면 내려온다
    name: "가구 위에 올라앉기", label: "가구 위에 올라앉는 중", roam: true, perchOk: true,
    start(A) { A.sitAs = Math.random() < 0.5 ? "sit" : "loaf"; A.stage = "up"; A.st = 0; A.kneaded = false; },
    wander(A) {
      const c = cat, f = freeFor("perch", A), tiers = topsOf(f).sort((a, b) => b.y - a.y); // 아래 면부터
      if (!f || !tiers.length) { endAct(); return; }
      const on = c.perch && c.perch.fid === f.id ? tiers.findIndex((t) => t.id === c.perch.id) : -1, next = tiers[on + 1];
      if (next) { goOnto(A, next); return; }
      if (c.mode === "idle" && c.modeT > 0.2) { A.stage = c.perch && c.perch.soft && !A.kneaded ? "knead" : "rest"; A.kneaded = true; A.st = 0; setMode("act"); stir(f.id); }
    },
    step(A, dt) { if (cat.mode !== "act") return; A.st += dt; if (A.stage === "knead" && A.st > 2.6) { A.stage = "rest"; A.st = 0; } },
    pose(A, ramp) {
      if (A.stage === "knead") { // 앞발을 번갈아 꾹꾹(담요 없이 면 위에서)
        const c = cat, top = floorY - 1 * S, ph = A.st * TAU * 1.5, lift = (k) => Math.max(0, Math.sin(ph + k * Math.PI)) * 6 * S, x = ahead(26);
        return { tilt: -0.05, dy: 2 * ramp, ear: 0.18, expr: "happy", feetW: ramp, feet: { [NEAR_FRONT]: () => [x + c.face * 6 * S, top - lift(0)], [FAR_FRONT]: () => [x - c.face * 2 * S, top - 2 * S - lift(1)] }, tail: calmTail(4) };
      }
      return A.sitAs === "sit" ? { sit: true, ear: 0, lid: 0.25, expr: "idle", tail: sitTail({ sway: 2, period: 5, still: 0.3 }) } : { loaf: true, ear: 0.02, lid: 0.45, expr: "idle", tail: calmTail(6) };
    },
    end() { if (cat.perch && isFree(cat.perch.fid)) hopDown(cat.x < W / 2 ? 1 : -1); },
  });
  defineActivity("fhide", { // 입구로 쏙 들어가 상자 놀이처럼 머리만 내민다(앞 겹·자르기는 상자와 같은 길)
    name: "가구 안에 숨기", label: "가구 안에 숨는 중", roam: true,
    start(A) { A.ph = "peek"; A.pt = 0; A.dur = 1.6; A.hy = 6; A.hv = 0; A.pw = 0; A.ta = 1e9; },
    wander(A) {
      const c = cat, f = freeFor("inside", A);
      if (!f || !f.usesOn.some((x) => x.u === "inside")) { endAct(); return; }
      const o = freeOpening(f);
      A.box = { x: f.x + (o.x0 + o.x1) / 2, w: o.x1 - o.x0, h: -o.rim }; A.fbox = f; // 상자 놀이 자세가 쓰는 칸(fbox 면 꼬리를 눕힌다)
      if (c.perch) { if (!c.hopDir) hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); return; }
      if (approachX(A.box.x - c.face * 7 * S, 3)) { A.ta = A.t; setMode("act"); stir(f.id); }
    },
    step(A, dt) { actOf("box").step(A, dt); },
    pose(A, ramp) { return actOf("box").pose(A, ramp); },
  });
  defineActivity("fscratch", { // 그 옆면 앞 바닥에 서서 뒷발로 서고, 앞발을 번갈아 옆면에 대고 내린다. 한 판 긁고 잠깐 앉았다 다시
    name: "가구에 발톱 긁기", label: "가구에 발톱 긁는 중", roam: true,
    start(A) { A.stage = "go"; A.st = 0; A.side = null; },
    wander(A) {
      const f = freeFor("scratch", A), list = f ? f.usesOn.filter((x) => x.u === "scratch") : [];
      if (!list.length) { endAct(); return; }
      const sc = list.find((x) => x.side === A.side) || list[Math.floor(Math.random() * list.length)], u = freeU(f), sx = f.x + sc.x * u, dir = sc.side === "left" ? 1 : -1;
      A.side = sc.side; A.sx = sx; A.top = BASE_Y + sc.top * u; A.dir = dir;
      if (freeStand(A, clamp(sx - dir * 22 * S, walkLo(), walkHi()), dir)) { A.stage = "scratch"; A.st = 0; setMode("act"); stir(f.id); }
    },
    step(A, dt) {
      if (cat.mode !== "act") return;
      A.st += dt;
      if (A.stage === "scratch" && A.st > 3.2) { A.stage = "rest"; A.st = 0; }
      else if (A.stage === "rest" && A.st > rand(2, 3.5)) { A.stage = "go"; setMode("idle"); }
    },
    look(A) { return A.sx ? [A.sx, (A.top + BASE_Y) / 2] : null; },
    pose(A, ramp) {
      if (A.stage !== "scratch") return { sit: true, ear: 0.05, lid: 0.3, expr: "idle", tail: sitTail({ sway: 2, period: 5, still: 0.3 }) };
      const ph = A.st * TAU * 1.56, hi = Math.max(A.top + 6 * S, BASE_Y - 72 * S), paw = (o) => [A.sx - A.dir * 1 * S, lerp(BASE_Y - 30 * S, hi, 0.5 + 0.5 * Math.sin(ph + o))];
      return { tilt: -0.32 * ramp, ear: 0.12, expr: "curious", lid: 0.1, feetW: ramp, feet: { [NEAR_FRONT]: () => paw(0), [FAR_FRONT]: () => paw(Math.PI) }, reach: { [NEAR_FRONT]: 1.3, [FAR_FRONT]: 1.3 } };
    },
  });
  defineActivity("fbat", { // 매달린 점 아래에 서서 고개를 들고 앞발로 톡톡(그림은 안 흔든다 — 멈춘 층이다). 한 판 치고 잠깐 앉았다 다시
    name: "매달린 것 치기", label: "매달린 것 치는 중", roam: true,
    start(A) { A.stage = "go"; A.st = 0; },
    wander(A) {
      const c = cat, f = freeFor("bat", A), b = f && f.usesOn.find((x) => x.u === "bat");
      if (!b) { endAct(); return; }
      const u = freeU(f), bx = f.x + b.x * u, by = BASE_Y + b.y * u, dir = Math.sign(bx - c.x) || c.face;
      A.bx = bx; A.by = by;
      if (freeStand(A, clamp(bx - dir * 20 * S, walkLo(), walkHi()), dir)) { A.stage = "bat"; A.st = 0; setMode("act"); stir(f.id); }
    },
    step(A, dt) {
      if (cat.mode !== "act") return;
      A.st += dt;
      if (A.stage === "bat" && A.st > 3) { A.stage = "rest"; A.st = 0; }
      else if (A.stage === "rest" && A.st > rand(2, 3.5)) { A.stage = "go"; setMode("idle"); }
    },
    look(A) { return A.bx ? [A.bx, A.by] : null; },
    pose(A, ramp) {
      if (A.stage !== "bat") return { sit: true, ear: 0.05, lid: 0.3, expr: "idle", look: [A.bx, A.by], tail: sitTail({ sway: 4, period: 2, still: 0.2 }) };
      const u = A.st % 0.6, near = u < 0.3, k = smooth(near ? u / 0.3 : 1 - (u - 0.3) / 0.3), rest = [ahead(24), BASE_Y - 40 * S], hit = [A.bx, A.by + 3 * S];
      const pt = [lerp(rest[0], hit[0], k), lerp(rest[1], hit[1], k)];
      return { tilt: -0.3 * ramp, ear: -0.1, expr: "curious", look: [A.bx, A.by], feetW: ramp, feet: { [NEAR_FRONT]: () => pt }, reach: { [NEAR_FRONT]: 1.45 } };
    },
  });

  defineActivity("sofa", { // 소파에 올라가 앉거나 식빵(졸리면 누워 잔다 — 그건 잠 쪽 sleepToSofa)
    name: "소파", label: "소파에서 쉬는 중", roam: true,
    start(A) { A.sitAs = Math.random() < 0.5 ? "sit" : "loaf"; },
    wander(A) {
      const top = topsOf(furnOf("sofa"))[0];
      if (!top) { endAct(); return; }
      if (goOnto(A, top) && cat.mode === "idle" && cat.modeT > 0.2) setMode("act");
    },
    pose(A) {
      return A.sitAs === "sit"
        ? { sit: true, ear: 0, lid: 0.25, expr: "idle", tail: sitTail({ sway: 2, period: 5, still: 0.3 }) }
        : { loaf: true, ear: 0.02, lid: 0.45, expr: "idle", tail: calmTail(6) };
    },
  });

  /** 졸려 앉거나 누우려 할 때 소파가 있으면 먼저 소파 위로(사용자: 소파가 있으면 졸릴 때 소파에서 잔다). 가는 중이면 true */
  const sleepGo = {};
  function sleepToSofa() {
    const c = cat, top = topsOf(furnOf("sofa"))[0] || freeSleepTop();
    if (!top || c.mood !== "sleepy" || c.act || fileAt) return false;
    if (c.perch && c.perch.id === top.id) return false;
    goOnto(sleepGo, top);
    return true;
  }

  /* ----- 창밖 구경 ----- */
  function makeWindow() {
    const w = 70 * S, h = 58 * S, cx = ahead(70), cy = Math.max(floorY - 150 * S, 14 * S + h / 2), branchY = cy + h * 0.22;
    return { cx, cy, w, h, branchY, bird: { x: cx + rand(-14, 14) * S, y: branchY - 6 * S, hop: -1, hx0: 0, hopT: rand(0.8, 1.6), away: 0, awayT: rand(5, 8), dir: 1, peck: 0 } };
  }
  function drawBird(b) {
    const s = S, x = b.x, y = b.y, d = b.dir, pk = b.peck > 0 ? 2 * s : 0;
    ctx.fillStyle = "#8a6a55"; ctx.beginPath(); ctx.ellipse(x - d * 5 * s, y + 1 * s, 3 * s, 1.4 * s, -0.4 * d, 0, TAU); ctx.fill(); // 꽁지
    ctx.fillStyle = "#a07a60"; ctx.beginPath(); ctx.ellipse(x, y, 5.2 * s, 4.4 * s, 0, 0, TAU); ctx.fill();                       // 몸
    ctx.fillStyle = "#f2b48a"; ctx.beginPath(); ctx.ellipse(x + d * 1.5 * s, y + 1.5 * s, 3.2 * s, 2.6 * s, 0, 0, TAU); ctx.fill();   // 배
    ctx.fillStyle = "#a07a60"; ctx.beginPath(); ctx.arc(x + d * 4 * s, y - 3.5 * s + pk, 3.2 * s, 0, TAU); ctx.fill();               // 머리
    ctx.fillStyle = "#f2a640"; ctx.beginPath(); ctx.moveTo(x + d * 6.8 * s, y - 4 * s + pk); ctx.lineTo(x + d * 9.4 * s, y - 3.2 * s + pk); ctx.lineTo(x + d * 6.8 * s, y - 2.4 * s + pk); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#2b2730"; ctx.beginPath(); ctx.arc(x + d * 5 * s, y - 4.2 * s + pk, 0.7 * s, 0, TAU); ctx.fill();
  }
  function drawWindow(win) {
    const { cx, cy, w, h } = win, x0 = cx - w / 2, y0 = cy - h / 2, s = S;
    ctx.fillStyle = ptc(0.78); roundRect(ctx, x0 - 4 * s, y0 - 4 * s, w + 8 * s, h + 8 * s, 4 * s); ctx.fill(); // 창틀: 옅은 포인트 색
    ctx.save(); roundRect(ctx, x0, y0, w, h, 2 * s); ctx.clip();
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h); g.addColorStop(0, "#a9d6f5"); g.addColorStop(1, "#e2f3fb");
    ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.85)"; // 구름
    for (const [dx, dy, r] of [[-0.22, -0.28, 6], [-0.12, -0.3, 8], [-0.02, -0.27, 5.5]]) { ctx.beginPath(); ctx.arc(cx + dx * w, cy + dy * h, r * s, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = "#8a6a4c"; ctx.lineWidth = 2.4 * s; ctx.lineCap = "round"; // 나뭇가지
    ctx.beginPath(); ctx.moveTo(x0 - 2 * s, win.branchY + 3 * s); ctx.quadraticCurveTo(cx, win.branchY - 1 * s, x0 + w + 2 * s, win.branchY + 2 * s); ctx.stroke();
    ctx.fillStyle = "#8cc37a"; for (const dx of [-0.3, 0.12, 0.34]) { ctx.beginPath(); ctx.ellipse(cx + dx * w, win.branchY - 2 * s, 3.4 * s, 1.8 * s, -0.5, 0, TAU); ctx.fill(); }
    drawBird(win.bird);
    ctx.restore();
    ctx.fillStyle = ptc(0.78); ctx.fillRect(cx - 1.5 * s, y0, 3 * s, h); ctx.fillRect(x0, cy - 1.5 * s, w, 3 * s); // 창살
    ctx.fillStyle = ptc(0.6); roundRect(ctx, x0 - 8 * s, y0 + h + 2 * s, w + 16 * s, 5 * s, 2 * s); ctx.fill(); // 창턱
  }
  /* 방·거실 벽의 진짜 창문(화면이 그린다, room-window.js). 호스트가 setRoomWindow 로 자리와 커튼(날씨가 있으면 열림)을 알린다.
     창이 있으면 '창밖 구경'은 그 아래로 걸어가 올려다본다(돌아다니는 활동). 커튼이 닫혀 있으면 앞발로 커튼 쪽을 살짝 톡톡.
     마당(화면 모드, 창 없음)은 예전처럼 고양이 앞에 창을 그려 새를 본다 */
  let ROOM_PLACE = null, ROOM_OPEN = false;
  /** 이번 구경의 창(시작할 때 고양이와 가까운 것, A.wi). 거실은 창이 둘 */
  const roomWin = (A) => { const all = WORLD ? [] : roomWindows(ROOM_PLACE, W, H); return all[Math.min(A.wi || 0, all.length - 1)] || null; };
  function nearestWindow() {
    const all = WORLD ? [] : roomWindows(ROOM_PLACE, W, H), d = (r) => Math.abs(r.x + r.w / 2 - cat.x);
    return all.reduce((best, r, i) => (d(r) < d(all[best]) ? i : best), 0);
  }
  function setRoomWindow(place, open) {
    const p = place === "sidebar" || place === "dock" ? place : null;
    ROOM_OPEN = !!open;
    if (p === ROOM_PLACE) return;
    ROOM_PLACE = p; doorway.settle(true); // 다른 방으로 옮겨졌다: 서 있던 고양이 문은 두고 온다
    if (cat.act && cat.act.key === "window") endAct(); // 창 자리·방식이 바뀌었다: 하던 구경은 접는다(감독이 다시 고른다)
    actOf("window").roam = !WORLD && !!p;
  }
  /** 창을 보고 앉을 자리: 창 가운데에서 고양이 쪽으로 조금 비켜(바로 밑에선 올려다보기 힘들다) */
  function windowSpot(r) {
    const cx = r.x + r.w / 2, dir = Math.sign(cx - cat.x) || cat.face;
    return { cx, want: clamp(cx - dir * Math.min(r.w / 2, 24 * S), walkLo(), walkHi()) };
  }
  function goWindow(A) {
    const c = cat, r = roomWin(A);
    if (!r) return;
    const { cx, want } = windowSpot(r);
    if (c.mode === "walk") {
      if (offBy(want) < 6 * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
      else if (Math.abs(want - c.target) > 10 * S) walkTo(want);
      return;
    }
    if (offBy(want) > 12 * S && c.modeT > 0.25) { walkTo(want); return; }
    const f = Math.sign(cx - c.x) || c.face;
    if (f !== c.face && c.modeT > 0.3) { c.face = f; setMode("idle"); return; }
    if (c.modeT > 0.3) { A.at = A.t; setMode("act"); }
  }
  defineActivity("window", { // 창밖 새를 올려다보며 '깍깍'(채터링) 하고 꼬리 끝을 자주 까딱. 방·거실은 벽의 창 아래로 가서 올려다본다
    name: "창밖 구경", label: "창밖 구경하는 중", room: 100,
    start(A, kit) {
      if (actOf("window").roam) { A.at = 0; A.wi = nearestWindow(); return; } // 방·거실: 소품 없이 벽의 창으로(가까운 창)
      const win = (A.win = makeWindow());
      kit.back(() => [win.cx, win.cy], () => drawWindow(win));
      burst(win.cx, win.cy);
    },
    wander: goWindow,
    look(A) { const r = roomWin(A); return r ? [r.x + r.w / 2, r.y + r.h / 2] : null; },
    step(A, dt) {
      if (!A.win) return;
      const win = A.win, b = win.bird, chat = () => { if (Math.random() < 0.6) say("깍깍", cat.head.x + cat.face * 26 * S, cat.head.y - 34 * S); };
      if (b.away > 0) { // 날아갔다가 돌아온다
        b.away += dt;
        const k = b.away < 1.2 ? b.away / 1.2 : b.away > 2.4 ? Math.max(0, 1 - (b.away - 2.4)) : 1;
        b.y = win.branchY - 6 * S - smooth(k) * 60 * S;
        if (b.away > 3.4) { b.away = 0; b.y = win.branchY - 6 * S; b.awayT = rand(5, 8); chat(); }
        return;
      }
      b.awayT -= dt; if (b.awayT <= 0) { b.away = 0.001; return; }
      b.peck = Math.max(0, b.peck - dt);
      if (b.hop >= 0) {
        b.hop = Math.min(1, b.hop + dt / 0.28);
        b.x = clamp(b.hx0 + b.dir * 9 * S * smooth(b.hop), win.cx - win.w * 0.38, win.cx + win.w * 0.38);
        b.y = win.branchY - 6 * S - Math.sin(Math.PI * b.hop) * 5 * S;
        if (b.hop >= 1) b.hop = -1;
      }
      b.hopT -= dt;
      if (b.hopT <= 0) {
        b.hopT = rand(0.7, 1.8);
        if (Math.random() < 0.55) { b.hop = 0; b.hx0 = b.x; b.dir = Math.random() < 0.5 ? -1 : 1; chat(); } else b.peck = 0.35;
      }
    },
    pose(A) {
      if (!A.win) return roomPose(A);
      const b = A.win.bird;
      return { sit: true, ear: -0.15, lid: 0.02, expr: "idle", tt: -0.2, look: [b.x, b.y],
        tail: sitTail({ sway: 3, period: 4, still: 0.2, flick: [0.5, 1.3, 16, 0.25] }) }; // 바닥의 꼬리 끝만 파르르
    },
  });
  /** 벽의 창 아래에서: 열려 있으면 창밖을 천천히 훑고(가끔 갸웃), 닫혀 있으면 커튼 아래 끝을 보다 앞발로 톡톡 */
  function roomPose(A) {
    const c = cat, r = roomWin(A);
    if (!r) return { sit: true };
    const u = A.t - (A.at || 0), tail = sitTail({ sway: 3, period: 4, still: 0.2, flick: [0.5, 1.3, 16, 0.25] });
    if (ROOM_OPEN) {
      const look = [r.x + r.w / 2 + Math.sin(u * 0.6) * r.w * 0.3, r.y + r.h * (0.45 + 0.12 * Math.sin(u * 0.37))];
      return { sit: true, ear: -0.15, lid: 0.02, expr: "curious", tt: -0.2 + 0.12 * Math.sin(u * 0.5), look, tail };
    }
    // 커튼 톡톡: 4초마다 한 번, 얼굴 앞 위쪽(커튼 쪽)으로 앞발을 뻗어 허공을 두어 번 톡톡 하고 내린다. 창은 닿지 않는 높이라
    // 닿는 데까지만 — 머리와 겹치면 검은 고양이는 발이 안 보여 얼굴 앞으로 낸다
    const hem = [r.x + r.w / 2, r.y + r.h], k = u % 4 - 1.5;
    const w = k > 0 && k < 1.1 ? Math.sin(Math.PI * k / 1.1) : 0;
    const pt = [c.head.x + c.face * 30 * S, c.head.y + 8 * S + Math.sin(k * 13) * 3 * S];
    return { sit: true, tilt: -0.3 * w, ear: -0.08, expr: "curious", tt: -0.25, look: hem, feetW: w, feet: w ? { [NEAR_FRONT]: () => pt } : null,
      pawFront: w > 0.2 ? [NEAR_FRONT] : null, reach: { [NEAR_FRONT]: 1.4 }, tail };
  }



  /* ================= 날씨 놀이(사용자 결정 2026-12-15) =================
     호스트가 setWeather({ kind, leaves }) 로 지금 날씨를 넘긴다(방·거실·마당·폰 같은 값, 모르면 null). 어느 날씨에 어느 놀이인지는
     weather-play.js 표 하나 — 감독도 그 표로 날씨가 맞을 때만 고른다(무게 없이). 날씨가 바뀌어 안 맞으면 하던 날씨 놀이는 접는다.
     - 눈: 눈송이 잡기(마당은 둘레로 내리는 눈송이를 앞발로 톡, 방·거실은 창 유리에 내려앉는 눈송이를 보며 톡톡) · 눈사람 만들기
       (눈덩이를 굴려 모아 두세 단으로 쌓고 꾸민 뒤 잠깐 바라보다 끝 — 방·거실은 쏙, 마당은 그 자리에 남는다(snowman.js))
     - 비: 빗방울 톡톡(방·거실은 창 유리를 흘러내리는 빗방울을 따라가 톡톡, 마당은 바닥 물웅덩이를 찰박) · 나뭇잎 우산(잎 위로 빗방울이 튄다)
     - 가을·바람: 굴러가는 낙엽 쫓아가 덮치기
     - 천둥: 상자에 숨어 빼꼼 — 번쩍이면 쏙 숨었다가 다시 빼꼼(방·거실은 벽 창이 번쩍일 때 호스트가 lightning(), 마당은 머리 위 작은 먹구름)
     소품은 쓸 때만 '뿅' 나오고 끝나면 쏙(안 쓸 땐 계산·그림 0). 입자는 적게: 폰(options.lite)은 더 적게, 움직임 줄이기는 더 적게·흔들림 없이 */
  const LITE = !!options.lite;
  let WEATHER = null;
  function setWeather(w) {
    WEATHER = w && typeof w.kind === "string" ? { kind: w.kind, leaves: !!w.leaves, xmas: !!w.xmas } : null;
    if (cat.act && !WP.weatherFits(cat.act.key, WEATHER)) endAct();
  }
  /** 입자 수 상한: 폰은 줄이고 움직임 줄이기는 더 줄인다 */
  const fxN = (n) => Math.max(1, Math.round(n * (reduced.matches ? 0.4 : LITE ? 0.6 : 1)));
  /** 날씨가 안 맞으면(바뀌었거나 모른다) 접는다 — 접었으면 true */
  function offWeather(A) { if (WP.weatherFits(A.key, WEATHER)) return false; endAct(); return true; }
  const drip = (x, y, n, col, up = 1) => { // 튀는 물방울·눈가루(효과 puff — 그림판 끝 앞에서 옅어진다)
    for (let i = 0; i < n; i++) effects.push({ kind: "puff", x: x + rand(-3, 3) * S, y, vx: (reduced.matches ? 0 : rand(-60, 60)) * S, vy: -rand(50, 120) * S * up, t: 0, life: 0.42, col, r: rand(1.1, 1.8) });
  };

  // ── 방·거실의 창 유리: 흘러내리는 빗방울·내려앉는 눈송이(그린 창의 유리 칸, 커튼이 모인 양 끝은 뺀다 — weatherWindowDraw 와 같은 치수) ──
  function glassOf(r) {
    const F = Math.max(4, Math.round(Math.min(r.w, r.h) * 0.08)), cg = Math.min((r.w / 2 + WINDOW_PAD - 2) * 0.22, Math.max(8, r.h * 0.28));
    return { x0: Math.max(r.x + F, r.x - WINDOW_PAD + 2 + cg), x1: Math.min(r.x + r.w - F, r.x + r.w + WINDOW_PAD - 2 - cg), y0: r.y + F, y1: r.y + r.h - F };
  }
  const glassMode = () => !WORLD && !!ROOM_PLACE && roomWindows(ROOM_PLACE, W, H).length > 0;
  function glassBit(g, drop, fresh) {
    return { x: rand(g.x0, g.x1), y: fresh ? rand(g.y0, lerp(g.y0, g.y1, 0.6)) : g.y0 + 2 * S, r: (drop ? rand(2, 3) : rand(1.6, 2.6)) * S, v: 0, wait: rand(0, 1.2), t: 0, ph: rand(0, TAU), tr: 0 };
  }
  function glassStart(A, kind) { A.glass = glassMode(); A.drop = kind === "drop"; A.bits = []; A.wi = A.glass ? nearestWindow() : 0; A.tap = -1; A.cool = 1; A.tg = null; }
  function glassStep(A, dt) {
    const r = roomWin(A);
    if (!r) return;
    const g = glassOf(r), n = fxN(A.drop ? 3 : 4);
    while (A.bits.length < n) A.bits.push(glassBit(g, A.drop, true));
    A.bits.forEach((b, i) => {
      b.t += dt;
      if (A.drop) { // 멈칫멈칫: 멈췄다가 미끄러진다. 흘러온 자리에 짧은 꼬리
        if (b.wait > 0) { b.wait -= dt; b.v = 0; b.tr = Math.max(0, b.tr - 5 * S * dt); }
        else { b.v = Math.min(60 * S, b.v + 150 * S * dt); b.tr = Math.min(12 * S, b.tr + b.v * dt * 0.6); if (Math.random() < dt * 0.7) b.wait = rand(0.3, 1.1); }
        b.y += b.v * dt;
      } else { b.y += 12 * S * dt; if (!reduced.matches) b.x += Math.sin(b.t * 1.5 + b.ph) * 5 * S * dt; }
      b.x = clamp(b.x, g.x0 + b.r, g.x1 - b.r);
      if (b.y > g.y1 - b.r) { if (A.tg === b) A.tg = null; A.bits[i] = glassBit(g, A.drop, false); }
    });
    if (!A.tg) A.tg = A.bits.reduce((m, b) => (!m || b.y > m.y ? b : m), null); // 가장 낮은 것(가까운 것)을 따라간다
    // 앉아서 보다가 때때로 뒷발로 서서 두 앞발로 톡톡(창은 닿지 않는 높이라 닿는 데까지만). 따라가던 것이 멀어지면 그 아래로 옮긴다
    if (cat.mode !== "act") return;
    if (A.tap < 0 && A.tg && Math.abs(A.tg.x - cat.x) > 30 * S) { setMode("idle"); return; }
    A.cool -= dt;
    if (A.tap < 0 && A.cool <= 0) A.tap = 0;
    if (A.tap >= 0 && (A.tap += dt) > 1.6) { A.tap = -1; A.cool = rand(1.2, 2.6); }
  }
  function glassWander(A) {
    const r = roomWin(A), b = A.tg;
    if (!r) { if (cat.mode !== "act") setMode("act"); return; }
    const aim = b ? b.x : r.x + r.w / 2, dir = Math.sign(aim - cat.x) || cat.face;
    if (!approachX(aim - dir * 12 * S, 8)) return;
    if (dir !== cat.face) { cat.face = dir; setMode("idle"); return; }
    setMode("act");
  }
  function glassPose(A, ramp) {
    const c = cat, b = A.tg, u = A.tap, tail = sitTail({ sway: 3, period: 3, still: 0.2, flick: [0.5, 1.3, 16, 0.25] });
    if (!b) return { sit: true, ear: -0.1, expr: "curious", tt: -0.25, tail };
    const look = [b.x, b.y];
    if (u < 0) return { sit: true, ear: -0.12, lid: 0, expr: "curious", tt: -0.25, look, tail };
    const w = (u < 0.25 ? smooth(u / 0.25) : u > 1.3 ? 1 - smooth((u - 1.3) / 0.3) : 1) * ramp;
    const hi = Math.max(b.y + 6 * S, floorY - 78 * S), ph = u * TAU * 2.2;
    const paw = (o) => [b.x - c.face * 4 * S, lerp(floorY - 40 * S, hi, 0.55 + 0.45 * Math.sin(ph + o))];
    return { tilt: -0.32 * w, ear: 0.1, expr: "curious", lid: 0, look, feetW: w, feet: { [NEAR_FRONT]: () => paw(0), [FAR_FRONT]: () => paw(Math.PI) },
      reach: { [NEAR_FRONT]: 1.3, [FAR_FRONT]: 1.3 }, tail };
  }
  function drawGlass(A) {
    const r = roomWin(A);
    if (!r || !A.bits.length) return;
    const g = glassOf(r);
    ctx.save(); ctx.beginPath(); ctx.rect(g.x0, g.y0, g.x1 - g.x0, g.y1 - g.y0); ctx.clip();
    for (const b of A.bits) {
      const a = Math.min(smooth(b.t / 0.5), smooth((g.y1 - b.y) / (6 * S)));
      if (A.drop) WP.drawDrop(ctx, b.x, b.y, b.r, b.tr, a); else WP.drawFlake(ctx, b.x, b.y, b.r, a);
    }
    ctx.restore();
  }
  /** 끝날 때 유리의 것들도 제자리에서 쏙 */
  function glassEnd(A) {
    for (const b of A.bits || []) leftovers.push({ kind: "prop", layer: "back", anchor: () => [b.x, b.y], draw: () => (A.drop ? WP.drawDrop(ctx, b.x, b.y, b.r) : WP.drawFlake(ctx, b.x, b.y, b.r)), t: 0, life: 0.36 });
  }

  // ── 마당·창 없는 곳의 눈송이: 머리 위에서 내려와 둘레로 떨어진다. 얼굴 앞 닿는 데로 오면 앞발로 톡 잡는다 ──
  function flakeStep(A, dt) {
    const c = cat;
    if (A.fl.length < fxN(7) && (A.spawn -= dt) <= 0) {
      A.spawn = rand(0.3, 0.8);
      A.fl.push({ x: c.head.x + c.face * rand(-30, 80) * S, y: c.head.y - rand(70, 115) * S, r: rand(2, 3.2) * S, vy: rand(18, 30) * S, t: 0, ph: rand(0, TAU) });
    }
    for (let i = A.fl.length - 1; i >= 0; i--) {
      const f = A.fl[i];
      f.t += dt; f.y += f.vy * dt;
      if (!reduced.matches) f.x += Math.sin(f.t * 1.7 + f.ph) * 10 * S * dt;
      if (f.y > floorY - 2 * S) A.fl.splice(i, 1); // 바닥에 닿으면 녹는다(그리기에서 그 앞부터 옅어진다)
    }
    if (c.mode !== "act") return;
    A.cool -= dt;
    if (A.swipe < 0 && A.cool <= 0) {
      const sh = [c.head.x + c.face * 14 * S, c.head.y + 10 * S];
      const f = A.fl.find((q) => (q.x - c.head.x) * c.face > 8 * S && q.y < floorY - 40 * S && Math.hypot(q.x - sh[0], q.y - sh[1]) < 48 * S);
      if (f) { A.swipe = 0; A.tgt = f; }
    }
    if (A.swipe >= 0) {
      const prev = A.swipe; A.swipe += dt;
      if (prev < 0.22 && A.swipe >= 0.22) { const k = A.fl.indexOf(A.tgt); if (k >= 0) { A.fl.splice(k, 1); A.got++; drip(A.tgt.x, A.tgt.y, reduced.matches ? 1 : 2, "#ffffff", 0.4); } }
      if (A.swipe > 0.75) { A.swipe = -1; A.cool = rand(0.5, 1.4); A.tgt = null; }
    }
  }
  function catchPose(A, ramp) {
    const c = cat, u = A.swipe, f = A.tgt, near = A.fl.reduce((b, q) => (!b || Math.hypot(q.x - c.head.x, q.y - c.head.y) < Math.hypot(b.x - c.head.x, b.y - c.head.y) ? q : b), null);
    let w = 0, pt = null;
    if (u >= 0 && f) {
      const up = [c.head.x + c.face * 22 * S, c.head.y + 14 * S], e = smooth(u / 0.22);
      pt = u < 0.22 ? [lerp(up[0], f.x, e), lerp(up[1], f.y, e)] : [f.x, f.y];
      w = (u < 0.22 ? e : 1 - smooth((u - 0.4) / 0.35)) * ramp;
    }
    return { sit: true, ear: -0.1, expr: "curious", lid: 0, tt: -0.15, look: f ? [f.x, f.y] : near ? [near.x, near.y] : null,
      feetW: w, feet: pt ? { [NEAR_FRONT]: () => pt } : null, reach: { [NEAR_FRONT]: 1.5 }, pawFront: w > 0.2 ? [NEAR_FRONT] : null,
      tail: sitTail({ sway: 5, period: 2.2, still: 0.1, flick: [1, 2.5, 14, 0.3] }) };
  }
  const flakeAlpha = (f) => Math.min(smooth(f.t / 0.5), smooth((floorY - f.y) / (10 * S)), edgeFade(f.x - f.r, f.y - f.r, f.x + f.r, f.y + f.r, 12 * S));

  defineActivity("snowcatch", {
    name: "눈송이 잡기", label: "눈송이 잡는 중", roam: true,
    start(A) { glassStart(A, "flake"); A.fl = []; A.spawn = 0; A.swipe = -1; A.got = 0; },
    wander(A) { if (A.glass) glassWander(A); else if (cat.mode !== "act") setMode("act"); },
    step(A, dt) { if (!offWeather(A)) (A.glass ? glassStep : flakeStep)(A, dt); },
    look: (A) => (A.tg ? [A.tg.x, A.tg.y] : null),
    pose: (A, ramp) => (A.glass ? glassPose(A, ramp) : catchPose(A, ramp)),
    drawBack(A) { if (A.glass) drawGlass(A); },
    drawFront(A) { for (const f of A.fl) WP.drawFlake(ctx, f.x, f.y, f.r, flakeAlpha(f)); },
    end(A) {
      glassEnd(A);
      for (const f of A.fl) { const a = flakeAlpha(f); if (a > 0.05) leftovers.push({ kind: "prop", layer: "front", anchor: () => [f.x, f.y], draw: () => WP.drawFlake(ctx, f.x, f.y, f.r, a), t: 0, life: 0.36 }); }
    },
  });

  // ── 마당의 물웅덩이: 앞 바닥에 뿅, 빗방울이 떨어져 동그라미가 번진다. 앞발로 찰박 치고, 가끔 젖은 발을 턴다 ──
  const PUDDLE_W = 34, PUDDLE_H = 4.5;
  const puddleY = () => floorY - PUDDLE_H * S; // 웅덩이 가운데: 아래 끝이 바닥선(마당은 그 밑이 화면 밖)
  function ripple(pd, x, str = 0.6) { if (pd.rip.length < 6) pd.rip.push({ x, t: 0, str }); }
  function puddleStep(A, dt) {
    const pd = A.pd;
    if (pd.drops.length < fxN(3) && Math.random() < dt * 2.5) pd.drops.push({ x: pd.x + rand(-0.8, 0.8) * PUDDLE_W * S, y: floorY - rand(70, 110) * S, t: 0 });
    for (let i = pd.drops.length - 1; i >= 0; i--) {
      const d = pd.drops[i];
      d.t += dt; d.y += 240 * S * dt;
      if (d.y >= puddleY()) { pd.drops.splice(i, 1); ripple(pd, d.x); }
    }
    for (let i = pd.rip.length - 1; i >= 0; i--) if ((pd.rip[i].t += dt) > 0.9) pd.rip.splice(i, 1);
    if (cat.mode !== "act") return;
    A.cool -= dt;
    if (A.tap < 0 && A.cool <= 0) { A.tap = 0; A.shake = Math.random() < 0.5; }
    if (A.tap >= 0) {
      const prev = A.tap; A.tap += dt;
      if (prev < 0.32 && A.tap >= 0.32) { const x = pd.x - cat.face * 8 * S; ripple(pd, x, 1); drip(x, puddleY() - 1.5 * S, fxN(5), "#a9cdea"); } // 찰박
      if (A.tap > (A.shake ? 1.5 : 0.8)) { A.tap = -1; A.cool = rand(0.7, 1.8); }
    }
  }
  function puddlePose(A, ramp) {
    const c = cat, pd = A.pd, u = A.tap, hit = [pd.x - c.face * 8 * S, puddleY() - 0.5 * S], up = [ahead(32), floorY - 20 * S], dry = [up[0] - c.face * 6 * S, up[1] - 6 * S];
    let pt = null, w = 0;
    if (u >= 0) {
      if (u < 0.22) { pt = up; w = smooth(u / 0.22); }
      else if (u < 0.32) { const e = smooth((u - 0.22) / 0.1); pt = [lerp(up[0], hit[0], e), lerp(up[1], hit[1], e)]; w = 1; }
      else if (A.shake && u < 1.3) { // 젖은 발 털기(움직임 줄이기면 들고만 있다)
        const e = smooth((u - 0.32) / 0.2), sh = reduced.matches ? 0 : Math.sin(u * 46) * 3 * S * (1 - smooth((u - 1) / 0.3));
        pt = [lerp(hit[0], dry[0], e) + sh, lerp(hit[1], dry[1], e)]; w = 1;
      } else { pt = A.shake ? dry : hit; w = 1 - smooth((u - (A.shake ? 1.3 : 0.32)) / 0.2); }
    }
    return { tilt: 0.08, dy: 1.5, ear: -0.1, expr: "curious", look: [pd.x, floorY], feetW: w * ramp, feet: pt ? { [NEAR_FRONT]: () => pt } : null,
      tail: { base: 205, curl: 4, hook: 10, sway: 6, period: 1.6, still: 0.1, flick: null, dyn: { w0: 5, zeta: 0.6, grav: 0.1, inert: 1 } } };
  }

  defineActivity("raindrop", {
    name: "빗방울 톡톡", label: "빗방울 톡톡 치는 중", roam: true, room: 70,
    start(A, kit) {
      glassStart(A, "drop");
      if (A.glass) return;
      const pd = (A.pd = { x: ahead(58), rip: [], drops: [] });
      A.cool = 0.9;
      kit.back(() => [pd.x, floorY], () => WP.drawPuddle(ctx, pd.x, puddleY(), PUDDLE_W * S, PUDDLE_H * S));
      burst(pd.x, floorY - 6 * S, 6, "#9cc4e4");
    },
    wander(A) { if (A.glass) glassWander(A); else if (cat.mode !== "act") setMode("act"); },
    step(A, dt) { if (!offWeather(A)) (A.glass ? glassStep : puddleStep)(A, dt); },
    look: (A) => (A.tg ? [A.tg.x, A.tg.y] : null),
    pose: (A, ramp) => (A.glass ? glassPose(A, ramp) : puddlePose(A, ramp)),
    drawBack(A) {
      if (A.glass) { drawGlass(A); return; }
      const pd = A.pd, k = popIn(A.t)[1], y = puddleY();
      if (k <= 0.05) return;
      ctx.save(); ctx.beginPath(); ctx.ellipse(pd.x, y, PUDDLE_W * S * k, PUDDLE_H * S * k, 0, 0, TAU); ctx.clip();
      for (const r of pd.rip) WP.drawRipple(ctx, r.x, y, 12 * S * r.str, r.t / 0.9, r.str);
      ctx.restore();
    },
    drawFront(A) {
      if (A.glass) return;
      for (const d of A.pd.drops) WP.drawRainStreak(ctx, d.x, d.y, 7 * S, 0.9 * S, Math.min(smooth(d.t / 0.2), edgeFade(d.x - S, d.y - 7 * S, d.x + S, d.y, 12 * S)));
    },
    end: glassEnd,
  });

  // ── 나뭇잎 우산: 개구리가 쓴 큰 잎처럼(사용자 2026-12-16 — 작은 양산 같았다) 줄기를 가슴 앞에서 곧게 쥐고, 큰 잎이 머리 위를 덮어 앞으로 처진다.
  // 잎 위로 빗방울이 톡톡 튀고, 처진 잎 끝에서 물방울이 똑똑 떨어지고, 가끔 잎을 앞으로 기울여 고인 물을 쪼르르 ──
  const LEAF_W = 170; // 잎 길이(고양이 몸보다 길게)
  /** 줄기 끝(잎이 붙은 곳) — 머리 위, 주둥이 앞쪽 */
  const leafAt = (A) => [cat.head.x + cat.face * 22 * S, cat.head.y - 74 * S + (A.tipK || 0) * 3 * S];
  function umbrellaStep(A, dt) {
    const [cx, cy] = leafAt(A), w = LEAF_W * S, f = cat.face;
    if (A.rain.length < fxN(9) && Math.random() < dt * 14) A.rain.push({ x: cx + rand(-0.6, 0.42) * w * f, y: cy - rand(60, 100) * S, t: 0 });
    for (let i = A.rain.length - 1; i >= 0; i--) {
      const d = A.rain[i], top = WP.leafTop(w, d.x - cx, f);
      d.t += dt; d.y += 260 * S * dt;
      if (top != null && d.y >= cy + top) { A.rain.splice(i, 1); if (!reduced.matches || Math.random() < 0.4) drip(d.x, cy + top, 1, "#bcd9ef", 0.7); } // 톡
      else if (d.y >= floorY) A.rain.splice(i, 1);
    }
    // 처진 잎 끝에서 물방울이 똑똑(정해진 간격)
    if ((A.dripT = (A.dripT ?? 0.8) - dt) < 0) { A.dripT = reduced.matches ? 2.4 : 1.1; const [tx, ty] = WP.leafTip(w, f); effects.push({ kind: "puff", x: cx + tx, y: cy + ty, vx: 0, vy: 30 * S, t: 0, life: 0.9, col: "#bcd9ef", r: 1.6 }); }
    // 고인 물 쪼르르: 6~9초마다 잎을 뒤로 기울였다 세운다
    A.tipT -= dt;
    if (A.tipT <= 0) { A.tipT = rand(6, 9); A.tipU = 0; }
    if (A.tipU >= 0) {
      A.tipU += dt;
      A.tipK = Math.sin(Math.PI * Math.min(1, A.tipU / 1.4));
      if (A.tipU > 0.5 && A.tipU < 0.9 && Math.random() < dt * 8) { const [tx, ty] = WP.leafTip(w, f); effects.push({ kind: "puff", x: cx + tx, y: cy + ty, vx: 0, vy: 60 * S, t: 0, life: 0.6, col: "#bcd9ef", r: 1.5 }); } // 기울인 잎 끝으로 쪼르르
      if (A.tipU > 1.4) { A.tipU = -1; A.tipK = 0; }
    }
  }
  defineActivity("leafbrella", {
    name: "나뭇잎 우산", label: "나뭇잎 우산 쓰는 중",
    start(A, kit) {
      A.rain = []; A.tipT = rand(4, 6); A.tipU = -1; A.tipK = 0;
      const paw = () => cat.legs[NEAR_FRONT].footW;
      kit.front(() => leafAt(A), () => { const [x, y] = leafAt(A), p = paw(); WP.drawUmbrellaLeaf(ctx, x, y, LEAF_W * S, p[0], p[1], 0.2 * (A.tipK || 0), cat.face); }, { follow: true }); // 기울이면 앞으로
    },
    step(A, dt) { if (!offWeather(A)) umbrellaStep(A, dt); },
    pose(A, ramp) {
      const c = cat, paw = () => [c.head.x + c.face * 24 * S, c.head.y + (30 - 3 * (A.tipK || 0)) * S], up = A.t % 7 < 2.4; // 가슴 앞에서 줄기를 곧게 쥔다(줄기는 주둥이 앞으로 올라간다)
      return { sit: true, expr: A.tipK > 0.3 ? "happy" : "idle", lid: up ? 0 : 0.2, ear: -0.06, tt: up ? -0.2 : 0,
        look: up ? leafAt(A) : null, feetW: ramp, feet: { [NEAR_FRONT]: paw }, pawFront: true, pawBeans: false,
        tail: sitTail({ sway: 3, period: 6, still: 0.4 }) };
    },
    drawFront(A) { for (const d of A.rain) WP.drawRainStreak(ctx, d.x, d.y, 7 * S, 0.9 * S, Math.min(smooth(d.t / 0.2), edgeFade(d.x - S, d.y - 7 * S, d.x + S, d.y, 12 * S))); },
  });

  // ── 낙엽 쫓기: 바람에 굴러가는 낙엽(맥 둘, 폰 하나)을 따라가 엉덩이를 씰룩이다 덮친다. 덮치면 잠깐 누르고 있다가 바람이 다시 데려간다 ──
  /** 바람: 들쭉날쭉 세졌다 약해진다(움직임 줄이기면 고르게 약하게) */
  const gustOf = (t) => (reduced.matches ? 0.5 : 0.25 + 0.75 * Math.max(0, Math.sin(t * 0.8)) ** 2);
  function leavesStep(A, dt) {
    A.gt += dt;
    const [lo, hi] = yarnBounds(WORLD), gust = gustOf(A.gt);
    for (const l of A.lv) {
      if (l.pin > 0) { // 눌렸다: 그 자리에 가만히, 다 되면 바람이 다시 데려간다
        l.vx = 0;
        if ((l.pin -= dt) <= 0) { l.vx = l.dir * 110 * S; l.vy = -rand(80, 130) * S; l.air = true; }
        continue;
      }
      if (l.dir > 0 ? l.x > hi - 70 * S : l.x < lo + 70 * S) l.dir = -l.dir; // 끝 가까이에서 바람이 돌아선다(느려지며 돈다 — 튕기지 않는다)
      l.vx = lerp(l.vx, l.dir * 95 * S * gust, 1 - Math.exp(-dt * (l.air ? 2.5 : 1.8)));
      if (!l.air && gust > 0.85 && Math.random() < dt * 1.5) { l.vy = -rand(40, 90) * S; l.air = true; } // 센 바람에 폴짝
      if (l.air) { l.vy += 420 * S * dt; l.y += l.vy * dt; if (l.y >= floorY - 2 * S) { l.y = floorY - 2 * S; l.vy = 0; l.air = false; } }
      l.x = clamp(l.x + l.vx * dt, lo, hi);
      l.rot += (l.vx / l.len) * dt * (l.air ? 1.2 : 0.7);
    }
    // 덮쳐 내려앉았다: 앞발 앞에 있으면 누른다
    const c = cat;
    if (A.prey && c.mode === "land") {
      const l = A.prey;
      if (Math.abs(l.x - ahead(30)) < 34 * S && !l.air) { l.pin = rand(1.2, 2); l.x = ahead(30); }
      A.prey = null;
    } else if (A.prey && c.mode !== "crouch" && c.mode !== "air" && c.mode !== "fall") A.prey = null;
  }
  function huntLeaf(A) {
    const c = cat, l = (A.target = A.lv.reduce((b, q) => (!b || Math.abs(q.x - c.x) < Math.abs(b.x - c.x) ? q : b), null));
    if (!l) return;
    if (l.pin > 0) { if (c.mode === "walk") { c.vx = 0; c.speed = 0; setMode("idle"); } return; } // 눌렀다: 내려다본다
    const dx = l.x - c.x, adx = Math.abs(dx), dir = Math.sign(dx) || c.face;
    if (c.mode === "walk") {
      if (adx < 95 * S && dir === c.face) { c.vx = 0; c.speed = 0; setMode("idle"); return; }
      const want = l.x - dir * 80 * S;
      if (Math.abs(want - c.target) > 25 * S) walkTo(want);
      return;
    }
    if (dir !== c.face && adx > 24 * S && c.modeT > 0.3) { c.face = dir; setMode("idle"); return; }
    if (adx < 135 * S && adx > 30 * S && dir === c.face && A.cool <= 0 && c.modeT > 0.45 && !l.air) { // 덮칠 대상(굴러가는 쪽으로 조금 앞)
      c.pounce = { x: clamp(l.x + l.vx * 0.35, walkLo(), walkHi()), y: floorY - 6 * S }; A.prey = l; A.cool = 2.2; jump(); return; // 벽 너머로는 안 뛴다
    }
    if (adx > 140 * S && c.modeT > 0.4) walkTo(l.x - dir * 80 * S);
  }
  /** 바닥에 누운 낙엽: 옆·위 그림판 끝에서 옅어진다. 마당은 아래 끝에서도(날아올라 영역이 바닥 위로 떠도 잘려 사라지지 않고 천천히 옅어진다 —
   *  화면 아래 끝이 아니라 영역 아래 끝: 영역은 화면 밖으로 이어지니 바닥이 화면 끝 가까이여도 안 옅어진다). 방은 바닥 = 무대 아래 끝 가까이라 아래로는 안 본다 */
  const leafAlpha = (l) => {
    const [a, b, c] = paneBox(), e = Math.min(l.x - l.len * 1.3 - a, b - l.x - l.len * 1.3, l.y - l.len - c) / (14 * S);
    return smooth(WORLD ? Math.min(e, (RY + RH - l.y - l.len * 0.6) / (24 * S)) : e);
  };
  defineActivity("leafchase", {
    name: "낙엽 쫓기", label: "낙엽 쫓는 중", roam: true, keepOnGrab: true,
    start(A) {
      const [lo, hi] = yarnBounds(WORLD), n = fxN(2), d0 = Math.random() < 0.5 ? -1 : 1;
      A.lv = []; A.gt = 0; A.cool = 1.2; A.prey = null;
      for (let i = 0; i < n; i++) {
        const x = clamp(cat.x + cat.face * (90 + i * 70) * S, lo, hi);
        A.lv.push({ x, y: floorY - 2 * S, vx: 0, vy: 0, rot: rand(0, TAU), len: rand(10, 12) * S, col: WP.LEAF_COLORS[Math.floor(Math.random() * WP.LEAF_COLORS.length)], pin: 0, air: false, dir: i % 2 ? -d0 : d0 });
        burst(x, floorY - 6 * S, 5, A.lv[i].col);
      }
    },
    step(A, dt) { if (offWeather(A)) return; A.cool -= dt; leavesStep(A, dt); },
    wander: huntLeaf,
    look: (A) => (A.target ? [A.target.x, A.target.y] : null),
    drawBack(A) { const k = popIn(A.t)[0]; for (const l of A.lv) WP.drawFallenLeaf(ctx, l.x, l.y, l.len * Math.min(1, k), l.rot, l.col, leafAlpha(l)); },
    end(A) { // 바람이 데려간다: 날려 가며 옅어진다
      for (const l of A.lv) {
        const dir = l.dir || 1;
        leftovers.push({ kind: "leaf", t: 0, life: 1.2, l, box: () => [l.x - l.len * 1.3, l.y - l.len, l.x + l.len * 1.3, l.y + l.len], step(dt) { l.x += dir * 150 * S * dt; l.y -= 50 * S * dt; l.rot += 6 * dt; },
          alpha: (k) => (1 - k) * leafAlpha(l), drawFront(k) { WP.drawFallenLeaf(ctx, l.x, l.y, l.len, l.rot, l.col, this.alpha(k)); } });
      }
    },
  });

  // ── 눈사람: 눈덩이를 하나씩 굴려 와(구르며 커진다) 두세 단으로 쌓고, 단추·목도리를 뿅 달고 잠깐 바라본 뒤 끝
  //    (방·거실은 쏙 — 바닥에 안 남는다. 마당은 남는다: 눈덩이 크기·쌓는 식은 선물 창과 같은 snowman.js) ──
  /** 쌓인 눈덩이 k 의 가운데 높이(아래 눈덩이에 조금 파묻힌다) */
  const stackY = (A, k) => stackYs(A.balls.slice(0, k + 1).map((b) => b.r), floorY)[k];
  /** 이번 눈덩이(A.k)를 굴려 올 길: 다 와서 설 자리(end)·출발 자리(start)·눈덩이가 닿을 곳(dest) */
  function snowPath(A) {
    const R = SNOW_R[A.k] * S, side = A.side, dest = A.k === 0 ? A.spot : A.spot + side * (A.balls[0].r + R + 3 * S);
    const end = clamp(dest + side * (36 * S + R), walkLo(), walkHi());
    return { R, dest, end, start: clamp(end + side * 70 * S, walkLo(), walkHi()) };
  }
  /* 소품 달기(마당 — 사용자 2026-12-17): 다 쌓고 눈을 단 뒤 네코가 가지 팔·돌 단추·당근 코·(가끔) 목도리·모자를 하나씩 물어다 달아 준다.
     소품 더미(바닥) → 물어 오기(take) → 입에 문 채 눈사람 곁으로(carry) → 던져 꽂고·눌러 박고·둘러 주고·얹기(plant) → 다음 소품. 모양은 weather-play propParts */
  const piece = (g) => (g === "arms" ? ["arm0", "arm1"] : [g]);
  const groupOf = (k) => (k === "arm0" || k === "arm1" ? "arms" : k);
  const isStone = (k) => k[0] === "s" && k[1] === "t";
  /** 이 눈사람에 달 소품들의 차례(심부름 한 번 = 한 덩어리. 가지는 둘을 한 번에, 돌은 하나씩): 가지 → 돌 단추 → 당근 → (목도리) → 모자 */
  const snowQueue = (p) => ["arms", ...(p.stones || []).map((_, i) => "st" + i), "nose", ...(p.scarf ? ["scarf"] : []), "hat"];
  const snowCols = () => ({ eye: ptc(-0.65), scarf: ptc(0), scarfLo: ptc(-0.22), button: ptc(-0.3), hat: ptc(0), hatLo: ptc(-0.28), hatHi: ptc(0.5) });
  const snowPts = (A) => A.balls.map((b, i) => ({ x: A.spot, y: stackY(A, i), r: b.r }));
  const snowSpots = (A) => WP.propSpots(snowPts(A), A.sprops);
  /** 소품 더미의 자리(눈사람에서 R0 + 150 쪽 바닥, 심부름 차례대로 바깥으로 10 씩) */
  const pileX = (A, key) => clamp(A.spot + A.side * (A.balls[0].r + (150 + 10 * A.pileKeys.indexOf(key)) * S), 24 * S, W - 24 * S);
  /** 달 때 서는 자리(눈사람 곁)·물어 올 자리(이번 소품 앞에 입이 닿게) */
  function propPath(A) {
    const R0 = A.balls[0].r, d = A.side, key = piece(A.queue[0] ?? "hat")[0];
    return { stand: clamp(A.spot + d * (R0 + 68 * S), walkLo(), walkHi()), take: clamp(pileX(A, key) - d * 52 * S, walkLo(), walkHi()) };
  }
  /** 심부름 길: 가까워지면(느려지는 중이라 멈춰 서길 기다리지 않고) 다 온 것으로 */
  const errandArrive = (x) => { if (Math.abs(cat.x - clamp(x, walkLo(), walkHi())) < 9 * S && cat.mode === "walk") return true; return approachX(x, 6); };
  /** 소품이 붙는 한 점(고양이가 볼 곳·먼지가 일 곳) */
  function snowAttach(A, key) {
    const sp = snowSpots(A);
    return key === "nose" ? [sp.nose.x + sp.nose.n * sp.nose.len * 0.5, sp.nose.y] : key === "hat" ? [sp.hat.x, sp.hat.y] : key === "scarf" ? [sp.scarf.x + sp.scarf.w * 0.4, sp.scarf.y] : isStone(key) ? [sp.stone[+key.slice(2)].x, sp.stone[+key.slice(2)].y] : [sp.arm[+key.slice(3)].x, sp.arm[+key.slice(3)].y];
  }
  /**
   * 붙은 소품의 움직임. 가지·당근은 던져 온 끝이 살짝 빠진 채(SLIDE0)로 닿아 꾹 밀려 들어가 박히고(조금 더 들어갔다 제자리),
   * 돌은 눈 위에 떠(STONE_LIFT) 닿았다가 눌려 박히며 둘레가 패이고, 목도리는 느슨하게 감겼다가 조여들며 늘어진 끝이 흔들리고, 모자는 얹힌 뒤 한 번 튀고 흔들리다 가라앉는다
   */
  const SLIDE0 = 0.14, STONE_LIFT = 1.5;
  function propMove(A, key) {
    const at = A.pp[key];
    if (!(at >= 0)) return { off: true };
    const t = A.t - at;
    if (key === "hat") return { dy: -0.16 * A.balls[A.balls.length - 1].r * Math.exp(-8 * t) * Math.abs(Math.sin(13 * t)), rot: 0.1 * Math.exp(-8 * t) * Math.sin(16 * t) };
    if (key === "scarf") return { drape: 1 - smooth(t / 0.5), wind: 0.9 * Math.exp(-4 * t) * Math.sin(13 * t) };
    if (isStone(key)) return { lift: STONE_LIFT * (1 - smooth(t / 0.1)), press: smooth((t - 0.06) / 0.14) };
    return { slide: SLIDE0 * (1 - smooth(t / 0.12)) - 0.03 * Math.exp(-12 * t) * Math.sin(30 * t) };
  }
  /** 붙기 직전 자리(던져 온 끝이 닿는 곳): 가지·당근은 SLIDE0 만큼 빠진 자리, 돌은 눈 위에 뜬 자리, 목도리는 느슨하게 감긴 모습 */
  const approachPart = (A, key) => WP.propParts(snowPts(A), A.sprops, {
    arm: [{ slide: key === "arm0" ? SLIDE0 : 0 }, { slide: key === "arm1" ? SLIDE0 : 0 }], nose: { slide: key === "nose" ? SLIDE0 : 0 },
    stone: (A.sprops.stones || []).map((_, i) => (key === "st" + i ? { lift: STONE_LIFT, press: 0 } : { off: true })), scarf: key === "scarf" ? { drape: 1 } : { off: true },
  }).find((q) => q.key === key);
  /** 바닥에 누운 소품 더미의 한 조각 */
  function pileRest(A, key) {
    const sp = snowSpots(A), x = pileX(A, key), y = floorY + 1 * S, d = A.side, len = sp.arm[0].len + sp.arm[0].dep;
    if (key === "nose") return { key, kind: "carrot", x, y: y - 3 * S, ang: d > 0 ? 0.04 : Math.PI - 0.04, len: sp.nose.len, k: 1 };
    if (key === "hat") return { key, kind: "hat", x, y: y - 0.1 * sp.hat.r, rot: d * 0.1, r: sp.hat.r, k: 1 };
    if (key === "scarf") return { key, kind: "scarf", x, y: y - sp.scarf.h * 0.55, w: sp.scarf.w, h: sp.scarf.h, flat: 1, wind: 0, drape: 0, k: 1 };
    if (isStone(key)) { const t = sp.stone[+key.slice(2)]; return { key, kind: "stone", x, y: y - t.r * t.sq, r: t.r, sh: t.sh, sq: t.sq, ang: 0, dent: false, k: 1 }; }
    return { key, kind: "twig", x, y: y - 1.5 * S, ang: key === "arm0" ? (d > 0 ? 0.12 : Math.PI - 0.12) : d > 0 ? -0.08 : Math.PI + 0.08, len, w: sp.arm[0].w, k: 1 };
  }
  /** 더미가 놓이는 모습(i 번째): 위에서 툭 떨어져(옅게 나타나며) 바닥에 한 번 튕기고 눕는다 — dy 높이(≤0)·a 불투명·hit 처음 닿았다·tumble 구르는 정도 */
  function pileDrop(A, i) {
    const t = A.t - A.pile - 0.05 - i * 0.12, g = 620 * S, h0 = 80 * S, tl = Math.sqrt((2 * h0) / g);
    if (t <= 0) return { dy: -h0, a: 0, hit: false, tumble: 0.9 };
    if (t < tl) return { dy: -(h0 - 0.5 * g * t * t), a: Math.min(1, t / 0.12), hit: false, tumble: 0.9 * (1 - t / tl) };
    const tb = t - tl, vb = 0.3 * g * tl;
    return { dy: tb < (2 * vb) / g ? -(vb * tb - 0.5 * g * tb * tb) : 0, a: 1, hit: true, tumble: 0 };
  }
  function pileStep(A) { // 처음 닿는 순간 먼지가 인다
    if (A.pile == null) return;
    A.pileKeys.forEach((k, i) => { if (!A.landed[i] && pileDrop(A, i).hit) { A.landed[i] = true; const q = pileRest(A, k); if (!reduced.matches) burst(q.x, floorY - 2 * S, 3, "#ffffff"); } });
  }
  function drawPile(A, cols) {
    A.pileKeys.forEach((k, i) => {
      if (A.took[groupOf(k)]) return;
      const q = pileRest(A, k), dr = pileDrop(A, i);
      if (dr.a <= 0) return;
      const up = Math.min(1, -dr.dy / (80 * S));
      ctx.save(); ctx.globalAlpha *= dr.a;
      ctx.save(); ctx.globalAlpha *= 1 - 0.6 * up; ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(q.x, floorY + 0.8 * S, (q.kind === "hat" ? q.r * 0.6 : q.kind === "stone" ? q.r * 0.9 : q.kind === "scarf" ? q.w * 0.8 : q.len * 0.42) * (1 - 0.35 * up), 1.5 * S, 0, 0, TAU); ctx.fill(); ctx.restore(); // 바닥 그림자
      WP.drawProp(ctx, { ...q, y: q.y + dr.dy, ang: (q.ang || 0) + dr.tumble, rot: (q.rot || 0) + dr.tumble }, cols);
      ctx.restore();
    });
  }
  function drawSnowProps(A, on) {
    const p = A.sprops, m = { arm: [propMove(A, "arm0"), propMove(A, "arm1")], nose: propMove(A, "nose"), hat: propMove(A, "hat"), stone: (p.stones || []).map((_, i) => propMove(A, "st" + i)), scarf: p.scarf ? propMove(A, "scarf") : undefined }, cols = snowCols();
    WP.drawSnowmanProps(ctx, on, p, cols, m);
    drawPile(A, cols);
  }
  /** 물고 있는(또는 던져 날아가는) 소품들 — 고양이 앞에 그린다 */
  function carriedParts(A) {
    if (!A.carry) return [];
    const c = cat, f = c.face, m = mouthPt(), sp = snowSpots(A);
    const items = piece(A.carry).filter((k) => !(A.pp[k] >= 0)), cur = A.stage === "plant" ? plantItem(A) : null;
    const bob = A.stage === "carry" ? Math.sin(A.t * 11) * 0.05 : 0, tk = (A.t - A.took[A.carry]) / 0.24; // 걸음 따라 살짝 흔들리고, 막 문 것은 더미에서 입으로 옮겨 온다
    return items.map((k, j) => {
      if (k === cur && A.st >= 0.2) { // 던져 날아간다(입 → 붙기 직전 자리, 포물선)
        const fin = approachPart(A, k), e = smooth((A.st - 0.2) / 0.26);
        return { ...fin, x: lerp(A.mp[0], fin.x, e), y: lerp(A.mp[1], fin.y, e) - Math.sin(Math.PI * e) * (isStone(k) ? 16 : 22) * S };
      }
      const q = k === "hat" ? { key: k, kind: "hat", x: m[0] + f * 5 * S, y: m[1] + 3 * S, rot: f * 0.8 + bob, r: sp.hat.r, k: 1 }
        : k === "nose" ? { key: k, kind: "carrot", x: m[0], y: m[1] + S, ang: (f > 0 ? 0.28 : Math.PI - 0.28) + bob, len: sp.nose.len, k: 1 }
          : k === "scarf" ? { key: k, kind: "scarf", x: m[0] + f * 4 * S, y: m[1] + 3 * S, w: sp.scarf.w * 0.45, h: sp.scarf.h * 0.8, flat: 0.3, wind: bob * 12, drape: 0, k: 1 } // 입에 문 목도리: 한 덩이가 늘어진다
            : isStone(k) ? { key: k, kind: "stone", x: m[0] + f * 3 * S, y: m[1] + 2 * S, r: sp.stone[+k.slice(2)].r, sh: sp.stone[+k.slice(2)].sh, sq: sp.stone[+k.slice(2)].sq, ang: 0, dent: false, k: 1 }
              : { key: k, kind: "twig", x: m[0] + f * (sp.arm[0].len + sp.arm[0].dep) * 0.32, y: m[1] - (2 + 2 * j) * S, ang: (f > 0 ? -0.32 - 0.28 * j : Math.PI + 0.32 + 0.28 * j) + bob, len: sp.arm[0].len + sp.arm[0].dep, w: sp.arm[0].w, k: 1 };
      if (!(tk < 1)) return q;
      const r = pileRest(A, k), e = smooth(tk); // 더미 자리 → 입(포물선으로 살짝 들려)
      return { ...q, x: lerp(r.x, q.x, e), y: lerp(r.y, q.y, e) - Math.sin(Math.PI * e) * 9 * S, ang: lerp(r.ang ?? 0, q.ang ?? 0, e), rot: lerp(r.rot ?? 0, q.rot ?? 0, e), flat: lerp(r.flat ?? 0, q.flat ?? 0, e) };
    });
  }
  /** 지금 달고 있는 소품(가지는 고양이 쪽 팔부터) */
  const plantItem = (A) => (A.queue[0] === "arms" ? (A.side > 0 ? ["arm1", "arm0"] : ["arm0", "arm1"])[A.pi] : A.queue[0]);
  function plantStep(A) {
    const item = plantItem(A);
    A.tg = snowAttach(A, item);
    if (A.st > 0.46 && !(A.pp[item] >= 0)) { A.pp[item] = A.t; burst(A.tg[0], A.tg[1], item === "scarf" ? 2 : 4, "#ffffff"); }
    if (A.st > 0.8) {
      A.st = 0; A.pi++; A.mp = mouthPt();
      if (A.pi >= piece(A.queue[0]).length) { A.queue.shift(); A.pi = 0; A.carry = null; if (A.queue.length) { A.stage = "fetch"; setMode("idle"); } else toLook(A); }
    }
  }
  /** 다 만들었다: 물러나 바라본다. 마당은 남는다(사용자 2026-12-17) — 선물 창이 같은 자리에 이어 그리게 알리고, 끝날 때 쏙 들어가지 않는다(kept) */
  function toLook(A) {
    A.stage = "look"; A.st = 0; setMode("idle");
    if (WORLD) A.emitIn = A.sprops ? 1 : 0; // 소품이 달린 뒤 통통이 가라앉고서 알린다(선물 창 그림과 겹쳐 출렁여 보이지 않게)
  }
  function snowEmit(A) {
    A.emitIn = null; A.kept = true; // 알린 때부터 남는다(그 전에 끊기면 예전처럼 쏙 들어간다)
    emit("snowman", { u: A.spot / W, levels: A.levels, rot: A.balls.map((b) => b.rot), accent: theme.accent, ...(A.sprops ? { props: A.sprops } : {}) }); // 눈덩이 무늬·꾸밈 색까지 같게 — 넘겨받을 때 안 튀게
  }
  function snowmanWander(A) {
    const c = cat, p = A.stage === "go" || A.stage === "push" ? snowPath(A) : null;
    if (A.stage === "go") { // 출발 자리로 가서 눈사람 쪽을 보고, 발 앞에 작은 눈덩이가 뿅
      if (!approachX(p.start, 6)) return;
      if (c.face !== -A.side) { c.face = -A.side; setMode("idle"); return; }
      const r = p.R * 0.45;
      A.balls.push({ x: c.x - A.side * (36 * S + r), r, R: p.R, rot: 0, born: A.t, on: false });
      A.stage = "push"; A.st = 0; burst(c.x - A.side * (36 * S + r), floorY - r, 5, "#ffffff");
      return;
    }
    if (A.stage === "push" && approachX(p.end, 4) && A.st > 1.2) { A.stage = "nudge"; A.st = 0; A.from = A.balls[A.k].x; setMode("act"); }
    if (A.stage === "fetch") { // 소품 더미로 걸어가 그쪽을 본다
      if (!errandArrive(propPath(A).take)) return;
      if (c.face !== A.side) { c.face = A.side; setMode("idle"); return; }
      A.stage = "take"; A.st = 0; c.vx = 0; c.speed = 0; setMode("act"); return;
    }
    if (A.stage === "carry") { // 입에 문 채 눈사람 곁으로 가 눈사람을 본다
      if (!errandArrive(propPath(A).stand)) return;
      if (c.face !== -A.side) { c.face = -A.side; setMode("idle"); return; }
      A.stage = "plant"; A.st = 0; A.pi = 0; A.mp = mouthPt(); c.vx = 0; c.speed = 0; setMode("act"); return;
    }
    if (A.stage === "deco" || A.stage === "look") { // 눈사람을 본다(바라볼 땐 한 걸음 물러나서)
      if (A.stage === "look" && !approachX(clamp(A.spot + A.side * (A.balls[0].r + 96 * S), walkLo(), walkHi()), 8)) return;
      const f = Math.sign(A.spot - c.x) || c.face;
      if (f !== c.face) { c.face = f; setMode("idle"); return; }
      setMode("act");
    }
  }
  function snowmanStep(A, dt) {
    if (A.stage !== "look" || cat.mode === "act") A.st += dt; // 바라보기는 물러나 앉은 뒤부터 센다
    const b = A.balls[A.k], c = cat;
    if (A.stage === "push" && b) { // 앞발 앞에 붙어 구르며 커진다
      const x = c.x + c.face * (36 * S + b.r);
      b.rot += (x - b.x) / b.r; b.x = x;
      b.r = b.R * (0.45 + 0.55 * smooth(A.st / 1.2));
    } else if (A.stage === "nudge" && b) { // 마지막으로 톡 밀어 제자리로
      const p = snowPath(A), e = smooth(A.st / 0.45), x = lerp(A.from, p.dest, e);
      b.rot += (x - b.x) / b.r; b.x = x; b.r = b.R;
      if (A.st > 0.5) {
        if (A.k === 0) { b.on = true; A.k = 1; A.stage = "go"; setMode("idle"); }
        else { A.stage = "lift"; A.st = 0; A.from = b.x; }
      }
    } else if (A.stage === "lift" && b) { // 앞발로 받쳐 올리면 폴짝 위에 올라앉는다
      const e = smooth(A.st / 0.55), y0 = floorY - b.r, y1 = stackY(A, A.k);
      b.x = lerp(A.from, A.spot, e); b.y = lerp(y0, y1, e) - Math.sin(Math.PI * e) * 16 * S;
      if (A.st > 0.6) {
        b.on = true; b.y = null;
        if (!reduced.matches) drip(A.spot, y1 - b.r * 0.2, 2, "#ffffff", 0.5);
        A.k++; A.st = 0; A.stage = A.k < A.levels ? "go" : "deco";
        if (A.stage === "go") setMode("idle"); else A.deco = A.t;
      }
    } else if (A.stage === "deco" && A.st > 1.2) {
      if (A.sprops) { A.stage = "fetch"; A.st = 0; A.pile = A.t; setMode("idle"); } // 마당: 소품을 하나씩 물어다 단다
      else toLook(A);
    } else if (A.stage === "take") { // 소품 더미에서 하나(가지는 둘) 문다
      if (A.st > 0.3 && A.took[A.queue[0]] == null) { A.took[A.queue[0]] = A.t; A.carry = A.queue[0]; }
      if (A.st > 0.68) { A.stage = "carry"; A.st = 0; setMode("idle"); }
    } else if (A.stage === "plant") plantStep(A);
    pileStep(A);
    A.pace = A.stage === "fetch" || A.stage === "carry" ? 1.7 : null; // 심부름은 평소보다 빠른 걸음
    if (A.stage === "look" && A.emitIn != null && (A.emitIn === 0 || A.st >= A.emitIn)) snowEmit(A);
    if (A.stage === "look" && A.st > 3.4) endAct();
  }
  function snowmanPose(A, ramp) {
    const c = cat, b = A.balls[A.k] || A.balls[A.balls.length - 1];
    if (A.stage === "lift" && b) { // 두 앞발로 받쳐 올린다
      const pt = [b.x - c.face * b.r * 0.6, (b.y ?? floorY - b.r) + b.r * 0.2], w = 1 - smooth((A.st - 0.35) / 0.25);
      return { tilt: -0.2 * w, expr: "curious", ear: 0.05, look: pt, feetW: w, feet: { [NEAR_FRONT]: () => pt, [FAR_FRONT]: () => [pt[0] - c.face * 4 * S, pt[1] + 3 * S] }, reach: { [NEAR_FRONT]: 1.4, [FAR_FRONT]: 1.4 } };
    }
    if (A.stage === "nudge") return { tilt: 0.1, ear: -0.05, expr: "curious", look: b ? [b.x, floorY - b.r] : null };
    if (A.stage === "take") { // 고개를 낮춰 소품 더미에서 문다
      const k = smooth(A.st / 0.25) * (1 - smooth((A.st - 0.5) / 0.25));
      return { tilt: 0.28 * k, dy: 6 * k, tt: 0.3 * k, ear: -0.08, expr: "curious", look: [pileX(A, piece(A.queue[0])[0]), floorY - 4 * S] };
    }
    if (A.stage === "plant") { // 일어서 앞발을 뻗어 톡 — 물고 온 걸 던져 꽂는다
      const u = A.st, w = smooth(u / 0.2) * (1 - smooth((u - 0.6) / 0.25)), sw = Math.sin(clamp((u - (isStone(A.queue[0]) ? 0.3 : 0.2)) / 0.28, 0, 1) * Math.PI), tg = A.tg || [A.spot, floorY - 40 * S];
      const m = mouthPt(), pt = [lerp(m[0], tg[0], 0.55 * sw), lerp(m[1] + 6 * S, tg[1], 0.55 * sw)];
      return { tilt: -0.34 * w, expr: "curious", ear: 0.1, lid: 0, look: tg, feetW: sw * ramp, feet: { [NEAR_FRONT]: () => pt }, reach: { [NEAR_FRONT]: 1.45 } };
    }
    const top = A.balls[A.balls.length - 1], ty = top ? stackY(A, A.balls.length - 1) : floorY - 30 * S;
    if (A.stage === "deco") { // 앞발로 톡톡 꾸민다
      const k = Math.max(0, Math.sin(A.st * TAU * 1.6)), pt = [A.spot - c.face * (top ? top.r : 8 * S), ty + 4 * S];
      return { sit: true, expr: "curious", ear: 0.05, look: [A.spot, ty], feetW: k * ramp, feet: { [NEAR_FRONT]: () => pt }, reach: { [NEAR_FRONT]: 1.5 } };
    }
    return { sit: true, expr: "happy", lid: 0.25, ear: 0.08, tt: -0.1, look: [A.spot, ty], tail: sitTail({ sway: 7, period: 2.4, still: 0.1, flick: [3, 6, 12, 0.4] }) };
  }
  function drawSnowman(A) {
    const pts = [];
    if (A.sprops?.scarf && A.pp.scarf >= 0) WP.drawScarfBack(ctx, snowPts(A), A.sprops, snowCols(), { scarf: propMove(A, "scarf") }); // 목도리 뒤쪽은 눈덩이 뒤
    A.balls.forEach((b, i) => {
      const y = b.on ? stackY(A, i) : b.y ?? floorY - b.r, x = b.on ? A.spot : b.x;
      pts.push({ x, y, r: b.r });
      if (!b.on || i === 0) { ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(x, floorY + 0.6 * S, b.r * 0.95, 2.2 * S, 0, 0, TAU); ctx.fill(); }
      withPop(x, y + b.r, popIn(A.t - b.born), () => WP.drawSnowball(ctx, x, y, b.r, b.rot));
    });
    if (A.deco >= 0) {
      const on = pts.filter((_, i) => A.balls[i].on);
      WP.drawSnowmanDeco(ctx, on, popIn(A.t - A.deco)[0], snowCols(), 0, { ...(A.sprops?.stones ? { scarf: false, buttons: false } : null), dot: PIXDRAW && pixNow && !pixelInner(pixNow.base, pixNow.fine) ? { c: pixNow.base / DPR, floorY: Math.round(floorY * DPR) / DPR } : null }); // 소품 눈사람은 눈만 — 목도리·돌 단추는 네코가 달아 준다
      if (A.sprops && A.pile != null) drawSnowProps(A, on);
    }
  }
  defineActivity("snowman", {
    name: "눈사람 만들기", label: "눈사람 만드는 중", roam: true,
    start(A, kit) {
      const lo = walkLo(), hi = walkHi(), need = (SNOW_R[0] + 96) * S, m = (SNOW_R[0] + 14) * S;
      A.spot = clamp(ahead(50), lo, hi);
      A.side = hi - A.spot >= A.spot - lo ? 1 : -1; // 넓은 쪽에서 굴려 오고, 다 만들면 그쪽으로 물러나 바라본다
      // 물러날 자리가 모자라면 눈사람 자리를 반대쪽으로 민다(눈사람은 걸을 수 있는 곳 밖이어도 무대 안이면 된다)
      if (A.side > 0 && hi - need >= m) A.spot = Math.min(A.spot, hi - need);
      else if (A.side < 0 && lo + need <= W - m) A.spot = Math.max(A.spot, lo + need);
      A.levels = Math.random() < 0.5 ? 2 : 3; A.balls = []; A.k = 0; A.stage = "go"; A.st = 0; A.deco = -1;
      // 마당만 소품을 단다(방·거실은 쏙 들어가 안 남는다): 당근은 네코가 있는 쪽을 보고, 모자 기울기·팔 각도는 눈사람마다 조금씩
      A.sprops = WORLD ? { nose: A.side, tilt: (Math.random() - 0.5) * 0.16, arm: [0.32 + Math.random() * 0.3, 0.32 + Math.random() * 0.3],
        scarf: Math.random() < 0.4, stones: Array.from({ length: Math.random() < 0.5 ? 2 : 3 }, () => Math.random()) } : null; // 목도리를 둘러 줄지(가끔)·돌 단추 수·돌마다의 생김은 눈사람마다 만들 때 한 번 정해 저장한다(정책·횟수 제한 없음)
      A.queue = A.sprops ? snowQueue(A.sprops) : []; A.pileKeys = A.queue.flatMap(piece);
      A.pp = {}; A.took = {}; A.pi = 0; A.carry = null; A.pile = null; A.emitIn = null; A.landed = [];
      kit.back(() => [A.spot, floorY], () => drawSnowman(A), { follow: true });
    },
    wander: snowmanWander,
    step(A, dt) { if (!offWeather(A)) snowmanStep(A, dt); },
    look(A) { const b = A.balls[A.k]; return b ? [b.x, b.y ?? floorY - b.r] : [A.spot, floorY - 20 * S]; },
    pose: snowmanPose,
    drawFront(A) { if (A.sprops) { const cols = snowCols(); for (const q of carriedParts(A)) WP.drawProp(ctx, q, cols); } }, // 입에 문(던지는) 소품
  });

  // ── 천둥: 상자에 숨어 빼꼼 — 상자 놀이(box)의 상자·자세를 그대로 쓰고 단계만 번쩍임이 정한다 ──
  /* 번쩍이면 귀를 젖히고 쏙 숨었다가(상자가 움찔), 조금 뒤 눈만 빼꼼 → 얼굴을 쑥. 방·거실은 벽 창이 번쩍일 때 호스트가 lightning() 을
     부르고, 번쩍임이 한동안 없으면(창이 멈춤·안 보임) 천둥소리만 들린 듯 스스로 숨는다. 마당(창 없음)은 상자 위 작은 먹구름이 번쩍인다 */
  const THUNDER_EVERY = 6.5; // 창 번쩍임과 같은 간격(weatherWindowDraw STORM_FLASH_S)
  let flashAt = -1e9;
  function lightning() { flashAt = time; }
  const cloudAt = (A) => { const bx = A.box; return [bx.x, Math.max(paneBox()[2] + 26 * S, floorY - bx.h - 100 * S)]; };
  defineActivity("thunder", {
    name: "천둥에 숨기", label: "천둥에 숨는 중",
    start(A, kit) {
      const box = actOf("box");
      box.start(A, kit);
      actOf("thunder").roam = !!A.fbox; // 상자 가구가 있으면 그리로 걸어가 들어간다(상자 놀이와 같다)
      A.dur = Infinity; A.seen = time; A.flash = 0; A.shake = 0; A.bx0 = A.box.x;
      A.own = WORLD || !glassMode(); // 창이 없으면 머리 위 먹구름이 번쩍인다
      if (A.own) { A.next = 2.5; kit.back(() => cloudAt(A), () => { const [x, y] = cloudAt(A); WP.drawStormCloud(ctx, x, y, 24 * S, A.flash, !reduced.matches); }, { follow: true }); }
    },
    wander: (A) => actOf("box").wander(A),
    step(A, dt) {
      if (offWeather(A)) return;
      A.flash = Math.max(0, A.flash - dt * 3);
      if (A.own && (A.next -= dt) <= 0) { A.next = THUNDER_EVERY; A.flash = 1; flashAt = time; }
      if (!A.own && time - Math.max(flashAt, A.seen) > THUNDER_EVERY * 1.6) flashAt = time; // 창이 번쩍이지 않는다: 소리만
      if (flashAt > A.seen) {
        A.seen = flashAt;
        if (cat.mode === "act") { A.ph = "duck"; A.pt = 0; A.shake = reduced.matches || A.fbox ? 0 : 1; cat.ears.forEach((e) => (e.v -= 3)); }
      }
      A.shake = Math.max(0, A.shake - dt * 2.5);
      if (!A.fbox) A.box.x = A.bx0 + Math.sin(A.t * 47) * 1.6 * S * A.shake;
      if (A.ph === "duck" && A.pt > 1.6) { A.ph = "peek"; A.pt = 0; } else if (A.ph === "peek" && A.pt > 2.4) { A.ph = "face"; A.pt = 0; }
      actOf("box").step(A, dt); // 머리 스프링·A.pt(단계는 안 바꾼다 — A.dur 무한)
    },
    pose(A, ramp) { const p = actOf("box").pose(A, ramp); return A.ph === "duck" ? { ...p, ear: -0.3 } : p; },
  });

  /* ================= P3 활동: 골똘히 · 기다림 · 밥 먹기 · 빈 그릇 · 상자 뒤지기 · 달력 보기 · 지우기 =================
     감독(director)이 에이전트 단계·앱 상황에 맞춰 고른다(설계 docs/neko-v26-integration.md §7). 글자는 띄우지 않는다. */

  /** 동공을 가운데로: 화면 밖(사용자)을 똑바로 보는 시선 */
  const lookAtUser = () => H2W(FO, 1);

  defineActivity("think", { // 골똘히: 앉아서 고개를 이쪽저쪽 갸웃하며 위를 올려다보고, 가끔 앞발로 턱 밑을 받쳐 괸다. 꼬리 끝은 자주 까딱
    name: "골똘히", label: "생각하는 중",
    pose(A, ramp) {
      const c = cat, u = A.t % 9.5, side = Math.floor(A.t / 2.7) % 2 ? -1 : 1;
      const chin = u > 4.6 && u < 8.2 ? smooth((u - 4.6) / 0.5) * (1 - smooth((u - 7.6) / 0.6)) : 0; // 턱 괴기
      // 턱 끝 밑(턱 아래 선 27 보다 6 아래)을 받친다. 예전엔 턱 위(25)라 발이 입 앞을 가려 '손을 입에 댔다 내리는' 것처럼 보였다
      const chinQ = [FO + 5, 33];
      return {
        sit: true, ear: -0.04, lid: lerp(0.3, 0.42, chin), expr: "idle",
        tt: lerp(0.04 + 0.13 * side, 0.13, chin) * ramp, // 괴는 동안 고개를 받친 발 쪽으로 살짝 기울인다
        look: [c.head.x + c.face * (36 + 14 * side) * S, c.head.y - 64 * S], // 앞 위쪽 허공
        feetW: chin, feet: chin > 0 ? { [NEAR_FRONT]: (L, h) => pawToFace(A, L, h, chinQ, chinQ, 1.0, [0, 2 * S * chin], 12) } : null, // 턱을 발에 얹어 살짝 누른다
        pawFront: chin > 0.05,
        head: (anc) => { A.anc = anc; const o = A.headOff || [0, 0]; return [anc[0] + o[0] * chin, anc[1] + o[1] * chin]; },
        tail: sitTail({ sway: 2, period: 6, still: 0.3, flick: [0.9, 2, 12, 0.3] }),
      };
    },
  });

  defineActivity("wait", { // 기다림(확인·질문): 앉아서 화면 앞(사용자)을 똑바로 보고 귀를 쫑긋. 가끔 앞발을 들썩, 고개를 살짝 갸웃
    name: "기다림", label: "기다리는 중",
    pose(A, ramp) {
      const c = cat, u = A.t % 4.4;
      const lift = u > 2.8 && u < 3.5 ? Math.sin((Math.PI * (u - 2.8)) / 0.7) : 0; // 앞발 들썩
      const tilt = Math.floor(A.t / 4.4) % 2 ? 0.13 : -0.02; // 갸웃 번갈아
      return {
        sit: true, ear: -0.12, lid: 0, expr: "curious", tt: tilt * ramp, look: lookAtUser(),
        feetW: lift, feet: lift > 0 ? { [NEAR_FRONT]: (L) => [L.footW[0], gnd(false) - 6 * S * lift] } : null,
        tail: sitTail({ sway: 1.5, period: 7, still: 0.5, flick: [3, 6, 10, 0.4] }),
      };
    },
  });

  defineActivity("gaze", { // 쳐다보기(애정이 낮을 때): 앉아서 화면 앞(사용자)을 가만히 보고, 가끔 눈을 천천히 감았다 뜬다(고양이 눈인사)
    name: "쳐다보기", label: "쳐다보는 중",
    pose(A, ramp) {
      const u = A.t % 5.2, blink = u > 3.4 && u < 4.8 ? Math.sin((Math.PI * (u - 3.4)) / 1.4) : 0;
      return {
        sit: true, ear: -0.06, lid: 0.9 * blink, expr: "idle", tt: (Math.floor(A.t / 5.2) % 2 ? 0.07 : 0.02) * ramp, look: lookAtUser(),
        tail: sitTail({ sway: 3, period: 6, still: 0.3, flick: [4, 8, 10, 0.5] }),
      };
    },
  });

  /* 삐짐(감독이 시킨다 — 혼자 논 시간이 길고 놀이 게이지가 낮을 때, docs/neko-activity-mix.md §2.9). 구석으로 걸어가 벽 쪽을
     보고(등은 사용자 쪽) 식빵 자세로 엎드린다. 귀는 젖히고 눈은 반쯤, 꼬리는 가끔만. 어느 끝·벽에서 얼마나 안쪽인지는 시작할
     때마다 고른다(가까운 끝이 많고 가끔 먼 끝) — 매번 같은 자리가 아니다. 끝은 열린 가장자리(마당 여러 모니터)여도 이 무대 안.
     삐진 동안의 쓰다듬기는 setSulk 가 받는다(고개만 돌린다) */
  function sulkSpot(A) {
    const lo = EDGE * S, hi = Math.max(lo, W - EDGE * S);
    return clamp(A.side < 0 ? lo + A.off : hi - A.off, lo, hi);
  }
  function goSulk(A) {
    const c = cat, want = sulkSpot(A);
    if (c.mode === "walk") {
      if (offBy(want) < 6 * S) { c.vx = 0; c.speed = 0; setMode("idle"); }
      else if (Math.abs(want - c.target) > 10 * S) walkTo(want);
      return;
    }
    if (offBy(want) > 12 * S && c.modeT > 0.25) { walkTo(want); return; }
    if (A.side !== c.face && c.modeT > 0.3) { c.face = A.side; setMode("idle"); return; } // 벽 쪽을 본다
    if (c.modeT > 0.3) setMode("act");
  }
  defineActivity("sulk", {
    name: "삐짐", label: "삐진 중", roam: true,
    start(A) {
      const near = cat.x < W / 2 ? -1 : 1;
      A.side = Math.random() < 0.75 ? near : -near;
      A.off = rand(0, 36) * S;
    },
    wander: goSulk,
    pose(A, ramp) {
      const c = cat;
      return {
        loaf: true, ear: 0.42 * ramp, lid: 0.45, expr: "idle",
        look: [c.head.x + c.face * 90 * S, c.head.y + 12 * S], // 벽 아래쪽을 본다
        tail: sitTail({ sway: 0.6, period: 9, still: 0.6, flick: [6, 11, 12, 0.35] }),
      };
    },
  });

  /** 밥그릇에 고개를 묻고 오물오물(간식·밥 먹기가 같이 쓴다). done: 다 먹은 뒤 지난 시간(없으면 -1) */
  function eatPose(A, ramp, done) {
    const c = cat, down = done < 0 ? ramp : 1 - smooth(done / 0.5);
    const chew = done < 0 && A.t > 0.95 ? Math.max(0, Math.sin((A.t - 0.95) * 13)) : 0;
    return {
      tilt: 0.15 * down, dy: 3 * down, ear: 0.08, tt: 0.3 * down,
      head: (anc) => [lerp(anc[0], A.bowl.x - c.face * 7 * S, down), lerp(anc[1], floorY - 37 * S + chew * 1.6 * S, down)],
      expr: (done < 0 && A.t > 1.05) || done >= 0.4 ? "happy" : "idle", // 냠냠 먹는 동안은 웃는 눈(오물오물은 머리 까딱으로)
    };
  }
  defineActivity("meal", { // 밥 먹기(대화 요약 동안): 그릇에 고개를 묻고 냠냠. 그릇이 비어 가면 사료가 '뿅' 하고 다시 채워진다(끝은 감독이 정함)
    name: "밥 먹기", label: "밥 먹는 중", room: 82,
    start(A, kit) {
      const bowl = (A.bowl = { x: ahead(64), left: 7 }); A.next = 1.05;
      kit.front(() => [bowl.x, floorY], () => drawBowl(bowl.x, bowl.left, 1, bowl));
      burst(bowl.x, floorY - 12 * S);
    },
    step(A) {
      if (A.t < A.next) return;
      const b = A.bowl;
      if (b.left > 1) {
        b.left--; A.next += rand(0.7, 0.95);
        const m = H2W(FO, 14);
        for (let i = 0; i < 3; i++) effects.push({ kind: "crumb", x: m[0] + rand(-4, 4) * S, y: m[1] + 4 * S, vx: rand(-30, 30) * S, vy: rand(-80, -30) * S, t: 0, life: 1.2 });
      } else { b.left = 7; A.next += 0.9; burst(b.x, floorY - 16 * S, 6, "#c2834a"); } // 더 담아 준다
    },
    pose: (A, ramp) => eatPose(A, ramp, -1),
  });

  defineActivity("hungry", { // 빈 그릇: 빈 그릇 앞에 앉아 사용자를 보며 기다리고, 가끔 앞발로 그릇을 톡(그릇이 달그락 흔들린다)
    name: "빈 그릇", label: "밥 기다리는 중", room: 70,
    start(A, kit) {
      const bowl = (A.bowl = { x: ahead(56), rot: 0, rv: 0 }); A.tapT = 2.4; A.tap = -1;
      kit.front(() => [bowl.x, floorY], () => {
        ctx.save(); ctx.translate(bowl.x, floorY); ctx.rotate(bowl.rot); ctx.translate(-bowl.x, -floorY);
        drawBowl(bowl.x, 0, 1, bowl, bowl.rot); ctx.restore();
      });
      burst(bowl.x, floorY - 12 * S);
    },
    step(A, dt) {
      const b = A.bowl;
      b.rv += (-b.rot * 260 - b.rv * 8) * dt; b.rot += b.rv * dt; // 달그락: 바닥을 축으로 흔들렸다 멈춘다
      A.tapT -= dt;
      if (A.tap < 0 && A.tapT <= 0) A.tap = 0;
      if (A.tap >= 0) {
        const prev = A.tap; A.tap += dt;
        if (prev < 0.34 && A.tap >= 0.34) b.rv += cat.face * 2.6; // 톡
        if (A.tap > 0.8) { A.tap = -1; A.tapT = rand(3, 5.5); }
      }
    },
    pose(A) {
      const c = cat, b = A.bowl, u = A.tap, rim = [b.x - c.face * 17 * S, floorY - 13 * S], up = [rim[0] - c.face * 5 * S, rim[1] - 10 * S];
      let w = 0, pt = null;
      if (u >= 0) {
        if (u < 0.26) { pt = up; w = smooth(u / 0.26); }
        else if (u < 0.36) { const e = smooth((u - 0.26) / 0.1); pt = [lerp(up[0], rim[0], e), lerp(up[1], rim[1], e)]; w = 1; }
        else { pt = rim; w = 1 - smooth((u - 0.36) / 0.4); }
      }
      const atBowl = u >= 0 || A.t % 6.5 > 4.8; // 가끔 그릇을 내려다본다
      return {
        sit: true, ear: 0.12, lid: 0.24, expr: "idle", tt: atBowl ? 0.2 : 0.02,
        look: atBowl ? [b.x, floorY - 10 * S] : lookAtUser(),
        feetW: w, feet: pt ? { [NEAR_FRONT]: () => pt } : null,
        tail: sitTail({ sway: 1, period: 9, still: 0.6, flick: [5, 9, 8, 0.5] }),
      };
    },
  });

  /* ----- 상자에서 나온 장난감(사용자 결정 2026-12-15) -----
     바닥에서 뒤지다 보면 종이 석 장 다음엔 장난감이 튀어나온다 — 처음엔 종이들 사이의 구겨진 종이 공, 더 뒤지면 밑에 있던 태엽 쥐, 그 뒤로 번갈아
     (확률·가중치 없이 뒤진 순서로: digFinds). 바닥에 떨어지면 상자는 쏙 들어가고 바로 이어 논다: 종이 공은 털실 공처럼 톡톡 쳐서 굴리고(네 번),
     태엽 쥐는 제 태엽으로 달리는 것을 살금살금 쫓다 엉덩이를 씰룩이고 덮친다. 다 놀면 장난감은 쏙 — 바닥에 안 남고, 그 자리에서 상자가 다시 뿅 나와
     뒤지기를 잇는다. 창·가구 위나 놀 자리가 없는 좁은 데선 종이만 나온다. 활동 키는 그대로 dig — 노는 동안만 돌아다니는 활동(roam)이 된다.
     색: 종이는 제 색(구겨진 면의 그늘만 포인트 색), 쥐는 포인트 색 */
  let digFinds = 0;
  function drawToy(t) {
    if (solidly({ kind: t.kind === "ball" ? "scrap" : "mouse", id: t, x: t.x, y: t.y, r: t.r, vx: t.vx, dir: t.dir, key: t.key, st: t.st })) return;
    const s = S, r = t.r, poly = (col, p) => { ctx.fillStyle = col; ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
    ctx.save(); ctx.globalAlpha *= clamp(1 - (floorY - r - t.y) / (36 * S), 0, 1); // 바닥 그림자: 떠 있으면 옅다
    ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(t.x, floorY + 0.6 * s, (t.kind === "ball" ? 0.95 * r : 12 * s), 2 * s, 0, 0, TAU); ctx.fill(); ctx.restore();
    ctx.save();
    if (t.kind === "ball") { // 구겨진 종이 공: 울퉁불퉁한 둘레, 접힌 면 셋은 그늘
      ctx.translate(t.x, t.y); ctx.rotate(t.rot);
      const P = [1, 0.86, 1.04, 0.9, 1.02, 0.84, 0.98, 0.9, 1.05].map((k, i, a) => { const an = (i / a.length) * TAU; return [Math.cos(an) * r * k, Math.sin(an) * r * k]; });
      poly("#fbfaf6", P);
      poly(ptc(0.78), [P[0], P[1], P[2], [r * 0.2, r * 0.12]]);
      poly(ptc(0.6), [P[3], P[4], P[5], [-r * 0.25, r * 0.1]]);
      poly(ptc(0.7), [P[6], P[7], P[8], [r * 0.05, -r * 0.3]]);
    } else { // 태엽 쥐(옆모습, 앞 = 달리는 쪽): 물방울 꼴 몸, 둥근 귀, 등 위에서 도는 태엽, 가는 꼬리
      ctx.translate(t.x, t.y + r); ctx.scale(t.dir * 1.2, 1.2);
      ctx.strokeStyle = ptc(-0.1); ctx.lineWidth = 1.1 * s; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-9 * s, -2.5 * s); ctx.quadraticCurveTo(-15 * s, (-7 + Math.sin(t.key * 2) * 1.5) * s, -19 * s, -2 * s); ctx.stroke();
      const kw = Math.cos(t.key); // 태엽 손잡이: 고리 둘이 축 둘레를 돈다
      ctx.fillStyle = ptc(-0.15); ctx.fillRect(-2.7 * s, -15 * s, 1.4 * s, 6 * s);
      ctx.beginPath(); for (const d of [-1, 1]) ctx.ellipse(-2 * s + d * 2.5 * s * kw, -16.5 * s, Math.max(0.5, 2.3 * Math.abs(kw)) * s, 2.3 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = ptc(0.3); ctx.beginPath(); ctx.moveTo(11 * s, -2.6 * s); ctx.quadraticCurveTo(4 * s, -11 * s, -4 * s, -10 * s);
      ctx.quadraticCurveTo(-11 * s, -9 * s, -10.5 * s, -2 * s); ctx.quadraticCurveTo(-10 * s, 0, -6 * s, 0); ctx.lineTo(8 * s, 0); ctx.quadraticCurveTo(11 * s, -0.5 * s, 11 * s, -2.6 * s); ctx.fill();
      ctx.fillStyle = ptc(0.12); ctx.beginPath(); ctx.ellipse(-1 * s, -1.2 * s, 8 * s, 1.2 * s, 0, 0, TAU); ctx.fill(); // 배 밑 그늘
      ctx.fillStyle = ptc(0.5); ctx.beginPath(); ctx.arc(2.5 * s, -9.6 * s, 3.1 * s, 0, TAU); ctx.fill();               // 귀
      ctx.fillStyle = ptc(0.78); ctx.beginPath(); ctx.arc(2.8 * s, -9.4 * s, 1.7 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = ptc(-0.55); ctx.beginPath(); ctx.arc(6.6 * s, -5.2 * s, 0.9 * s, 0, TAU); ctx.fill();             // 눈
      ctx.fillStyle = ptc(-0.2); ctx.beginPath(); ctx.arc(10.8 * s, -2.6 * s, 1 * s, 0, TAU); ctx.fill();               // 코
    }
    ctx.restore();
  }
  /** 장난감이 상자에서 튀어나온다: 고양이 뒤쪽 빈 바닥으로 포물선(그쪽이 좁으면 상자 너머로) */
  function digToy(A) {
    const c = cat, b = A.box, [lo, hi] = yarnBounds(), kind = digFinds++ % 2 ? "mouse" : "ball";
    let tx = clamp(c.x - c.face * rand(80, 120) * S, lo, hi);
    if (Math.abs(tx - c.x) < 50 * S) tx = clamp(b.x + c.face * (b.w / 2 + rand(40, 70) * S), lo, hi);
    const y0 = floorY - b.h - 2 * S, r = (kind === "ball" ? 8.5 : 6) * S, vy = -260 * S, g = 700 * S, T = (-vy + Math.sqrt(vy * vy + 2 * g * (floorY - r - y0))) / g;
    A.toy = { kind, st: "fly", x: b.x, y: y0, vx: (tx - b.x) / T, vy, rot: 0, r, t: 0, dir: Math.sign(tx - b.x) || 1, key: 0, wind: 1, hits: 0, trail: 0 };
    A.lastPaper = null;
  }
  /** 다 놀았다: 장난감은 쏙, 그 자리에서 상자가 다시 뿅 */
  function toyDone(A) {
    const c = cat, t = A.toy;
    leftovers.push({ kind: "prop", layer: "back", anchor: () => [t.x, floorY], draw: () => drawToy(t), t: 0, life: 0.36 });
    A.toy = A.ball = A.label = A.pace = null; actOf("dig").roam = false; c.pounce = null;
    if (c.mode === "walk" || c.mode === "act") { c.vx = 0; c.speed = 0; setMode("idle"); }
    { const x = c.x + c.face * 114 * S; if (x < 24 * S || x > W - 24 * S) c.face = -c.face; }
    digBox(A, kitFor(A));
    refreshLabel();
  }
  function toyStep(A, dt) {
    const c = cat, t = A.toy;
    t.t += dt;
    if (t.st === "fly") {
      t.vy += 700 * S * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.rot += t.dir * 9 * dt; t.key += 9 * dt;
      if (t.vy < 0 || t.y < floorY - t.r) return;
      // 바닥에 닿았다: 상자는 쏙, 이제 돌아다니며 논다
      t.y = floorY - t.r; t.st = "floor"; t.t = 0;
      retireProps(A); A.props = []; actOf("dig").roam = true;
      A.cool = 0.5; A.swipe = -1; A.still = 0; A.hitX = null; A.pull = false; A.leapt = 0; A.hold = 0;
      if (t.kind === "ball") { A.ball = t; A.label = "종이 공 굴리는 중"; t.vx = clamp(t.vx * 0.5, -140 * S, 140 * S); }
      else { A.label = "태엽 쥐 쫓는 중"; A.pace = 0.55; A.cool = 1.5; t.vx = t.dir * 150 * S; } // 살금살금: 걸음을 늦추고, 바로 덮치지 않고 잠깐 지켜본다
      if (c.mode === "act") setMode("idle"); else refreshLabel();
      return;
    }
    if (t.kind === "ball") { // 털실 공과 같은 길(공 뒤로 가서 톡 — huntYarn·yarn.step). 네 번 치고 공이 서면 끝
      const cool = A.cool;
      actOf("yarn").step(A, dt);
      if (c.act !== A) return; // 헛발질만 이어져 놀이째 끝났다(yarn.step)
      if (A.cool > cool) t.hits++;
      if ((t.hits >= 4 && A.swipe < 0 && c.mode !== "act" && Math.abs(t.vx) < 25 * S) || t.t > 16) toyDone(A);
      return;
    }
    A.cool -= dt;
    if (t.st === "held") { // 덮쳐 잡았다: 앞발 밑에 잠깐 누르고 있다가 쏙
      if (c.mode !== "act") return;
      t.x = lerp(t.x, ahead(24), 1 - Math.exp(-dt * 10));
      if ((A.hold += dt) > 0.8) toyDone(A);
      return;
    }
    // 태엽 쥐: 태엽이 풀리며(7초) 느려지다 선다. 끝(벽·그림판) 가까이에선 돌아선다
    t.wind = Math.max(0, t.wind - dt / 7);
    const [lo, hi] = yarnBounds().map((v, i) => v + (i ? -16 : 16) * S); // 꼬리(뒤로 23)까지 끝 안에
    if (GROUND.has(c.mode) && Math.abs(t.x - c.x) < 48 * S && Math.sign(c.x - t.x) === t.dir) t.dir = -t.dir; // 고양이에 부딪히면 돌아선다(밑으로 지나가지 않는다)
    if (t.x < lo + 18 * S) t.dir = 1; else if (t.x > hi - 18 * S) t.dir = -1;
    t.vx = lerp(t.vx, t.wind > 0 ? t.dir * (50 + 110 * t.wind) * S : 0, 1 - Math.exp(-dt * 5));
    t.x = clamp(t.x + t.vx * dt, Math.min(lo, hi), Math.max(lo, hi)); t.key += (Math.abs(t.vx) / S) * 0.09 * dt;
    if (A.leapt === 1 && c.mode === "air") { A.leapt = 2; c.vy *= 0.72; c.vx *= 1.3; } // 바닥의 쥐는 낮고 길게 덮친다
    if (A.leapt && c.mode === "land") { // 덮친 자리에 쥐가 있으면 잡았다
      A.leapt = 0;
      if (Math.abs(t.x - c.x) < 52 * S) { t.st = "held"; t.vx = 0; t.wind = 0; A.hold = 0; if (!reduced.matches) burst(t.x, floorY - 8 * S, 5); }
    }
    if (t.t > 18) toyDone(A);
  }
  /** 태엽 쥐 쪽으로: 멀면 살금살금 걸어가고, 가까우면 엉덩이를 씰룩이다 덮친다 */
  function huntMouse(A) {
    const c = cat, t = A.toy, dx = t.x - c.x, adx = Math.abs(dx), dir = Math.sign(dx) || c.face;
    if (t.st === "held") {
      if (c.mode === "walk") { c.vx = 0; c.speed = 0; setMode("idle"); return; }
      if (dir !== c.face && adx > 8 * S) c.face = dir;
      if (c.modeT > 0.1) setMode("act");
      return;
    }
    const want = clamp(t.x - dir * 70 * S, EDGE * S, W - EDGE * S);
    if (c.mode === "walk") {
      if (adx < 90 * S && dir === c.face) { c.vx = 0; c.speed = 0; setMode("idle"); return; }
      if (Math.abs(want - c.target) > 24 * S) walkTo(want);
      return;
    }
    if (dir !== c.face && adx > 24 * S && c.modeT > 0.3) { c.face = dir; setMode("idle"); return; }
    if (adx < 105 * S && dir === c.face && A.cool <= 0 && c.modeT > 0.4) { // 뛰어오르는 순간 쥐가 조금 더 가 있을 자리를 노린다
      c.pounce = { get x() { return t.x + t.vx * 0.3; }, y: floorY - 6 * S }; A.cool = 1.8; A.leapt = 1; jump(); return;
    }
    if (adx >= 105 * S && c.modeT > 0.3) walkTo(want);
  }
  function digBox(A, kit) {
    // 가까운 옆면은 서 있던 앞발 바로 앞(36): 일어서기 전에도 발이 상자에 안 묻힌다. 그쪽 옆 날개는 기대면 눌린다(drawBox lean·press)
    // 상자는 일어선 다음에 뿅(0.25초 뒤): 앞발을 드는 길이 상자 옆면을 지나지 않게
    A.t0 = A.t; A.x0 = cat.x; A.y0 = floorY; // 뒤지기를 (다시) 시작한 때·자리
    const box = (A.box = { x: ahead(36 + 32), w: 64 * S, h: 28 * S, lean: -cat.face, press: 0 }); A.paperT = 1.4; A.lastPaper = null;
    kit.back(() => [box.x, floorY], () => drawBox(box, "back"), { delay: A.t0 + 0.25 });
    kit.front(() => [box.x, floorY], () => drawBox(box, "front"), { delay: A.t0 + 0.25 });
    burst(box.x, floorY - 30 * S);
  }
  defineActivity("dig", { // 상자 뒤지기(파일 도구): 뒷발로 서서 상자 테두리에 기대 앞발을 테두리 너머 안으로 넣어 뒤적뒤적, 고개를 넣었다 뺐다, 가끔 종이가 툭 튀어나온다 — 종이 석 장 다음엔 장난감(위)
    name: "상자 뒤지기", label: "상자 뒤지는 중", room: 114,
    start(A, kit) { actOf("dig").roam = false; A.pops = 0; A.toy = null; digBox(A, kit); },
    step(A, dt) {
      if (A.toy) { toyStep(A, dt); return; }
      A.paperT -= dt;
      if (A.paperT <= 0 && A.t - A.t0 > 1) {
        A.paperT = rand(1.6, 2.8);
        if (++A.pops % 4 === 0 && !cat.perch && walkHi() - walkLo() >= 160 * S) { digToy(A); return; } // 바닥이고 놀 자리가 있을 때만
        const b = A.box, e = { kind: "paper", x: b.x + rand(-8, 8) * S, y: floorY - b.h - 2 * S, vx: rand(-50, 50) * S, vy: -rand(150, 200) * S, t: 0, life: 1.3, rot: rand(-0.5, 0.5), vr: rand(-5, 5), ph: rand(0, 6) };
        effects.push(e); A.lastPaper = e;
      }
      if (A.lastPaper && A.lastPaper.t > A.lastPaper.life) A.lastPaper = null;
    },
    wander(A) { const t = A.toy; if (t && t.st !== "fly") (t.kind === "ball" ? huntYarn : huntMouse)(A); },
    look(A) { const t = A.toy; return t ? [t.x, t.y] : null; },
    drawBack(A) { const t = A.toy; if (t && t.st !== "fly") drawToy(t); },
    drawFront(A) { const t = A.toy; if (t && t.st === "fly") withPop(t.x, t.y, popIn(t.t + 0.08), () => drawToy(t)); }, // 날아오는 동안은 고양이 앞
    end(A) { // 놀던 장난감도 쏙
      const t = A.toy;
      actOf("dig").roam = false;
      if (t) leftovers.push({ kind: "prop", layer: "back", anchor: () => [t.x, floorY], draw: () => drawToy(t), t: 0, life: 0.36 });
    },
    /* 구조에 맞게(사용자 2026-12-15 — 상자를 뚫고 보는 것 같았다): 앞을 들고 일어서 어깨가 테두리보다 높다 — 앞발은 테두리 위를 넘어 안으로
       내려가고(테두리 아래는 앞면이 가린다 = 상자 안), 고개도 테두리 위를 넘어 안쪽에서 숙인다. 옆면을 가로지르는 몸은 늘 테두리 위 */
    pose(A) {
      const c = cat, t = A.toy;
      if (t && t.st !== "fly") {
        if (t.kind === "ball") return actOf("yarn").pose(A);
        return { // 덮쳐 잡은 쥐를 앞발로 누른다
          tilt: 0.14, dy: 3, expr: "happy", ear: -0.1, look: [t.x, t.y], feetW: smooth(c.modeT / 0.15), feet: { [NEAR_FRONT]: () => [t.x - c.face * 2 * S, floorY - 10 * S] },
          tail: { base: 214, curl: 4, hook: 10, sway: 9, period: 0.9, still: 0, flick: null, dyn: { w0: 5, zeta: 0.5, grav: 0.1, inert: 1 } },
        };
      }
      const b = A.box, at = A.t - A.t0, ramp = smooth(at / 0.6), rimY = floorY - b.h, near = b.x - (c.face * b.w) / 2;
      b.press = ramp;
      const sc = at * TAU * 3.2, dig = (k) => [near + c.face * (11 + 4 * Math.sin(sc + k * Math.PI)) * S, rimY + (3 + 7 * Math.cos(sc + k * Math.PI)) * S]; // 긁어 올릴 때 발끝이 테두리 위로 잠깐 보인다
      const cyc = at % 3.4, inBox = (cyc < 2.2 ? smooth(cyc / 0.4) : 1 - smooth((cyc - 2.2) / 0.4)) * ramp * (t ? 1 - smooth(t.t / 0.25) : 1); // 고개를 넣었다 뺐다. 장난감이 튀어나오면 고개를 들고 본다
      const pp = A.lastPaper;
      return {
        // 고개를 넣을 땐 목을 빼지 않고 몸이 간다(사용자 2026-12-15 — 목이 너무 빠진 느낌): 세웠던 앞을 내려 가슴을 테두리 위로 눕히고 몸을
        // 상자 쪽으로 내밀어(lean) 어깨가 옆면 안쪽에 온다. 머리는 테두리 위에서 턱이 테두리에 닿을 만큼만 숙인다
        tilt: -(0.45 - 0.5 * inBox) * ramp, dy: -(8 - 5 * inBox) * ramp, lean: 2 * ramp + 16 * inBox, ear: -0.06, expr: "curious", lid: 0.05, tt: 0.18 * inBox,
        head: (anc) => [lerp(anc[0], near + c.face * 22 * S, inBox), lerp(anc[1], Math.min(rimY - 24 * S, anc[1] + 30 * S), inBox)], // 체형이 커도 목은 30 까지만
        look: t ? [t.x, t.y] : pp ? [pp.x, pp.y] : [b.x, rimY + 6 * S],
        feetW: ramp, feet: { [NEAR_FRONT]: () => dig(0), [FAR_FRONT]: () => dig(1) },
        tail: { base: 214, curl: 4, hook: 12, sway: 9, period: 1.4, still: 0, flick: null, dyn: TAIL_CALM },
      };
    },
  });

  /** 달력 칸 몇 개에 이미 찍힌 발도장(일정) */
  function someMarks(n, maxCol = 2) {
    const out = [];
    while (out.length < n) { const col = Math.floor(Math.random() * (maxCol + 1)), row = Math.floor(Math.random() * 4); if (!out.some((m) => m.col === col && m.row === row)) out.push({ col, row, t0: -99 }); }
    return out;
  }
  defineActivity("calendar", { // 달력 보기(일정 조회): 달력을 세워 두고 칸을 차례로 훑는다. 일정(발도장)이 있는 칸에선 앞발로 가리키고 끄덕
    name: "달력 보기", label: "달력 보는 중", room: 90,
    start(A, kit) {
      const cal = (A.cal = { x: ahead(60), face: cat.face, sc: 1.35, marks: someMarks(3), plan: [], done: 0 });
      A.cell = -1; A.next = 0.7; A.dwell = 0.5; A.since = 0;
      kit.back(() => [cal.x, floorY], () => drawCalendar(cal));
      burst(cal.x, floorY - 18 * S);
    },
    step(A) {
      if (A.t < A.next) return;
      A.cell = (A.cell + 1) % 20; A.since = A.t;
      const col = A.cell % 5, row = Math.floor(A.cell / 5);
      A.marked = A.cal.marks.some((m) => m.col === col && m.row === row);
      A.dwell = A.marked ? 1.4 : 0.42; A.next = A.t + A.dwell;
    },
    pose(A) {
      const c = cat, k = Math.max(0, A.cell), cc = cellCenter(A.cal, k % 5, Math.floor(k / 5));
      const p = clamp((A.t - A.since) / A.dwell, 0, 1), w = A.marked ? Math.sin(Math.PI * p) : 0;
      return {
        sit: true, ear: -0.06, lid: 0.12, expr: "idle", tt: 0.07 + (A.marked ? 0.06 * Math.sin(p * TAU * 2) : 0),
        look: A.cell < 0 ? null : cc, feetW: w, feet: w > 0 ? { [NEAR_FRONT]: () => [cc[0] - c.face * 3 * S, cc[1] + 1 * S] } : null,
        tail: calmTail(4),
      };
    },
  });

  defineActivity("erase", { // 지우기(일정 삭제): 달력의 발도장 하나를 앞발로 쓱쓱 문질러 지운다(먼지가 폴폴). 다 지우면 뿌듯하게
    name: "지우기", label: "일정 지우는 중", room: 90,
    start(A, kit) {
      const marks = someMarks(2, 1).concat(someMarks(1, 4).filter((m) => m.col > 1)), target = marks[0];
      const cal = (A.cal = { x: ahead(60), face: cat.face, sc: 1.35, marks, plan: [], done: 0 });
      A.target = target;
      kit.back(() => [cal.x, floorY], () => drawCalendar(cal));
      burst(cal.x, floorY - 18 * S);
    },
    step(A, dt) {
      const m = A.target;
      if (A.t > 1.0 && A.t < 2.6) {
        m.fade = clamp((A.t - 1.1) / 1.3, 0, 1);
        if (Math.random() < dt * 9) { const [x, y] = cellCenter(A.cal, m.col, m.row); effects.push({ kind: "puff", x: x + rand(-3, 3) * S, y, vx: rand(-40, 40) * S, vy: rand(-50, -20) * S, t: 0, life: 0.5, col: "#e3dce6", r: rand(1.2, 2) }); }
      }
      if (A.t > 2.6 && !A.gone) { A.gone = true; A.cal.marks = A.cal.marks.filter((x) => x !== m); }
      if (A.t > 3.8) endAct();
    },
    pose(A) {
      const c = cat, m = A.target, cc = cellCenter(A.cal, m.col, m.row), u = A.t;
      const w = u < 0.7 ? 0 : u < 1.0 ? smooth((u - 0.7) / 0.3) : u < 2.6 ? 1 : 1 - smooth((u - 2.6) / 0.35);
      const pt = [cc[0] - c.face * 2 * S + Math.sin(u * 17) * 3.2 * S * (u > 1 && u < 2.6 ? 1 : 0), cc[1]];
      const happy = u > 2.9;
      return {
        sit: true, ear: -0.05, lid: happy ? null : 0.12, expr: happy ? "happy" : "idle", look: happy ? null : cc,
        feetW: w, feet: w > 0 ? { [NEAR_FRONT]: () => pt } : null, tail: calmTail(5),
      };
    },
  });


  /* ----- 벽 타기 ----- */
  // 가까운 벽까지 걸어가 → 뛰어올라 벽에 붙고 → 앞발을 번갈아 짚으며 자리 높이에 맞춰 기어오른다 → 꼭대기에서 허우적이다
  // 주르륵 미끄러져 떨어지고 머쓱하게 그루밍(높이 오를수록 미끄러짐·머쓱함이 조금 길다). 높이 올랐을 땐 가끔 성공해서
  // 두리번거리다 뛰어내린다. 오를 높이는 자리 천장의 70~85%(귀 끝 기준), 화면 모드에선 고양이 키의 4~5배까지
  const CLIMB_LO = 116, CLIMB_HI = 480, CLIMB_EAR = 99, CLIMB_SPEED = 60, CLIMB_STRIDE = 22; // S 단위: 몸 가운데 높이 · 매달렸을 때 귀 끝이 가운데보다 높은 만큼 · 오르는 속도 · 한 번 짚어 오르는 만큼
  const climbWallX = (side) => (side > 0 ? W - 3 * S : 3 * S);
  /** 그 벽에서 몸 가운데가 오를 수 있는 가장 높은 곳(바닥에서, S 단위). 벽에 건 선물과 겹치면 그 아래까지 */
  function climbRoom(side) {
    const top = floorY / S - CLIMB_EAR - 8; // 귀 끝이 천장에서 8 아래
    let hi = Math.min(CLIMB_HI, top);
    const col = [climbWallX(side) - side * 75 * S, climbWallX(side)].sort((p, q) => p - q);
    for (const d of decor) {
      if (d.hidden || d.surface !== "wall") continue;
      const L = decorLayout(d);
      if (L.x + L.w / 2 < col[0] || L.x - L.w / 2 > col[1]) continue;
      hi = Math.min(hi, (floorY - L.bottom) / S - CLIMB_EAR - 6); // 귀 끝이 선물 아래 6
    }
    return hi;
  }
  function climbPlan(A) { // 뛰어오르는 순간 정한다
    const room = climbRoom(A.side), want = (floorY / S) * rand(0.7, 0.85) - CLIMB_EAR;
    const yS = floorY - (standH() + 52) * S, h0 = standH() + 52;
    const h = Math.max(Math.min(h0 + 10, room), Math.min(Math.max(CLIMB_LO, want), room)); // 낮은 방은 지금처럼 조금만
    const frac = clamp((h - CLIMB_LO) / (CLIMB_HI - CLIMB_LO), 0, 1), dist = Math.max(0, h - h0);
    A.yG = floorY - h * S; A.yS = dist > 12 ? yS : A.yG; A.frac = frac; // 조금만 오를 땐 바로 그 높이로 뛰어 붙는다
    A.T = dist > 12 ? dist / CLIMB_SPEED : 0;           // 기어오르는 시간
    A.N = Math.max(1, Math.round(dist / CLIMB_STRIDE));  // 짚는 횟수
    A.win = frac > 0.3 && Math.random() < 0.35;         // 높이 올랐을 땐 가끔 성공
    A.hold = A.win ? 2.4 : 0.6 + 0.4 * frac;            // 꼭대기에서 버티는(두리번거리는) 시간
    A.slideT = 0.85 + 0.5 * frac; A.slideD = 46 + 0.25 * dist;
    A.tTop = 0.38 + A.T; A.tSlide = A.tTop + A.hold; A.tFall = A.tSlide + A.slideT;
  }
  function climbPose(A) {
    const c = cat, u = A.t - A.t0, wallX = A.wallX ?? climbWallX(A.side); // 창 탐험은 창 옆면(wallX)
    const xc = wallX - A.side * (31 * c.bd.by + 7) * S;
    let x = xc, y, slide = 0, lead = -1, reachK = 0;
    if (u < 0.38) { const k = smooth(u / 0.38); x = lerp(A.x0, xc, k); y = lerp(A.y0, A.yS, k) - Math.sin(Math.PI * k) * 14 * S; }
    else if (u < A.tTop) { // 한 걸음씩: 앞발 하나를 위로 뻗어 짚고 몸을 끌어올린다
      const s = ((u - 0.38) / A.T) * A.N, i = Math.min(A.N - 1, Math.floor(s)), f = s - i;
      y = lerp(A.yS, A.yG, (i + smooth(f)) / A.N); lead = i % 2; reachK = Math.sin(Math.PI * Math.min(1, f * 1.4));
    } else if (u < A.tSlide) y = A.yG - 4 * S * Math.sin(Math.min(1, (u - A.tTop) / 0.5) * Math.PI * 0.5); // 꼭대기: 버티기
    else { slide = (u - A.tSlide) / A.slideT; y = A.yG - 4 * S + slide * slide * A.slideD * S; }
    const top = u >= A.tTop && u < A.tSlide, scr = top && !A.win ? Math.sin(u * 24) : slide > 0 ? Math.sin(u * 34) : 0;
    const front = [FAR_FRONT, NEAR_FRONT];
    const paw = (i) => (L, h) => {
      let dy = (L.front ? -5 : 5) * S + (i % 2 ? scr : -scr) * 5 * S;
      if (L.front && lead >= 0) dy -= (front[lead] === i ? 14 : 0) * reachK * S;  // 짚으러 뻗는 앞발
      else if (!L.front && lead >= 0) dy += (i % 2 === lead ? 4 : 0) * reachK * S; // 미는 뒷발
      return [wallX - A.side * 1.5 * S, h[1] + dy];
    };
    A.wallK = smooth(u / 0.38); // 벽에 붙은 정도(복셀 방: 몸을 세운다)
    const look = top && A.win // 성공: 두리번(바깥 → 위 → 바깥)
      ? [wallX - A.side * (120 + 60 * Math.sin((u - A.tTop) * 2.2)) * S, y - (40 + 50 * Math.cos((u - A.tTop) * 1.7)) * S]
      : [wallX, A.yG - 90 * S];
    return {
      pos: [x, y], tilt: -1.45, feetW: smooth(u / 0.3), feet: { 0: paw(0), 1: paw(1), 2: paw(2), 3: paw(3) },
      ear: slide > 0 ? 0.45 : -0.12, expr: slide > 0.25 ? "surprised" : top && A.win && u > A.tSlide - 0.6 ? "happy" : "curious", look, // 두리번거린 뒤 뿌듯
      tail: { base: 172, curl: -4, hook: 4, sway: 0, flick: null, dyn: { w0: 4, zeta: 0.5, grav: 0.6, inert: 1 } },
    };
  }
  function climbDrop(A, vx, vy) {
    const c = cat;
    A.phase = "falling"; c.climbFall = true; c.afterGrab = true; c.vx = vx; c.vy = vy; setMode("fall");
  }
  /**
   * 벽 타는 중에 다른 활동(또는 그만)이 오면: 벽에서 그냥 사라지듯 바닥에 붙지 않게, 벽에 붙어 있으면 바로 벽을 차고
   * 뛰어내려 착지를 마친 뒤 넘긴다. 그동안 activity 는 아직 climb 이고, 같은 다음 활동이 또 와도 그대로다.
   * 걸어가는 중·착지한 뒤라면 바로 넘긴다(false)
   */
  function climbHold(A, next) {
    if (A.phase !== "leap" && A.phase !== "cling" && A.phase !== "falling") return false;
    A.leave = true; A.next = next;
    if (A.phase !== "falling" && cat.mode === "act") climbDrop(A, -A.side * rand(110, 150) * S, -60 * S);
    return true;
  }
  function climbLeave(A) { if (A.next) startAct(A.next); else endAct(); }
  defineActivity("climb", {
    name: "벽 타기", label: "벽 타는 중", roam: true,
    start(A) { // 가까운 벽. 벽에 건 선물에 막혀 거의 못 오르면 반대쪽 벽으로
      A.side = cat.x > W / 2 ? 1 : -1; A.phase = "approach";
      if (climbRoom(A.side) < standH() + 62 && climbRoom(-A.side) > climbRoom(A.side)) A.side = -A.side;
    },
    step(A) {
      const c = cat;
      if ((A.phase === "leap" || A.phase === "cling") && c.mode === "act") {
        const u = A.t - A.t0;
        if (u > 0.38) A.phase = "cling";
        if (A.win && u > A.tSlide) climbDrop(A, -A.side * rand(160, 220) * S, -150 * S); // 성공: 벽을 차고 바깥으로 뛰어내린다
        else if (!A.win) {
          if (u > A.tSlide && !A.yelp) { A.yelp = true; say("!", c.head.x, c.head.y - 42 * S); }
          if (u > A.tFall) climbDrop(A, -A.side * 110 * S, 80 * S);
        }
      }
    },
    wander(A) {
      const c = cat;
      if (A.phase === "approach") {
        if (c.mode !== "idle") return;
        const goal = A.side > 0 ? W - EDGE * S : EDGE * S;
        if (offBy(goal) > 6 * S) { if (c.modeT > 0.15) walkTo(goal); }
        else if (c.face !== A.side) { c.face = A.side; setMode("idle"); }
        else if (c.modeT > 0.35) { A.phase = "leap"; A.t0 = A.t; A.x0 = c.x; A.y0 = c.y; climbPlan(A); setMode("act"); }
      } else if (A.phase === "falling" && c.mode === "idle") {
        if (A.leave) { climbLeave(A); return; } // 끊겼다: 내려왔으니 이제 다음 활동으로(머쓱·꼬리는 건너뛴다)
        A.phase = "after"; A.tAfter = A.t;
        if (A.win) startTailEp("up", 1.6); else say("머쓱", c.head.x - c.face * 20 * S, c.head.y - 44 * S, null, 1.4);
      } else if (A.phase === "after" && A.t - A.tAfter > (A.win ? 0.8 : 1.8 + 0.8 * A.frac)) endAct();
    },
    pose: climbPose,
    drawFront(A) { // 머쓱한 땀방울
      if (A.phase !== "after" || A.win) return;
      const k = Math.min(1, (A.t - A.tAfter) / 0.25), p = H2W(-24, -14), s = S * k;
      ctx.fillStyle = "#8ec5ec"; ctx.beginPath(); ctx.moveTo(p[0], p[1] - 6 * s);
      ctx.quadraticCurveTo(p[0] + 4 * s, p[1] + 1 * s, p[0], p[1] + 3 * s); ctx.quadraticCurveTo(p[0] - 4 * s, p[1] + 1 * s, p[0], p[1] - 6 * s); ctx.fill();
    },
  });

  /* ----- 창 탐험(캣타워 2단계, 화면 모드) -----
     다른 창들을 캣타워처럼: 창 옆면을 타고 올라 윗변에 올라서고(벽 타기 동작 그대로), 윗변에서 다른 창 윗변으로 뛰어 건너고,
     가끔 뛰어내린다. 길 찾기는 단순하게 — 지금 선 바닥(화면 바닥이나 윗변)에서 바로 갈 수 있는 것(닿는 옆면·뛸 수 있는 윗변) 중
     하나를 고르고, 몇 번(3~6) 옮기면 그 자리에서 끝낸다(윗변 위에 남는다). 갈 곳이 없으면 바로 끝낸다. */
  // 뛰어 건너기: 가로·위로·아래로(S). 옆면: 밑에서 설 자리(벽에서), 뛰어 잡을 수 있는 높이(옆면 아래 끝이 바닥에서 이만큼 안), 오를 높이 상한
  const TOWER_JUMP_X = 240, TOWER_JUMP_UP = 120, TOWER_JUMP_DOWN = 420, TOWER_STAND = 70, TOWER_GRAB = 150, TOWER_CLIMB_MAX = 1600;
  const TOWER_MIN_TOP = 44; // 이보다 좁은 윗변엔 안 올라간다(네 발이 못 선다). 몸보다 짧으면 가운데에 앉는다
  /** 옆면을 다 오르면 올라설 그 창의 윗변(가려져 없으면 null) */
  const topOfWall = (w) => TOPS.find((t) => t.win === w.win && Math.abs(t.y - w.y0) < 4 && w.x >= t.x0 - 3 && w.x <= t.x1 + 3) || null;
  /**
   * 지금 바닥에서 갈 수 있는 곳들. why 를 주면 창마다 못 가는 까닭을 적는다(개발 빌드 표시 — towerWhy)
   * 옆면: 그 창 윗변이 남아 있고(안 가려짐), 설 자리가 지금 바닥 위이고, 옆면 아래 끝이 뛰어 잡을 높이 안, 오를 높이 50~1600
   */
  function towerMoves(why) {
    const c = cat, here = c.perch, [lo, hi] = roamSpan(), out = [], leapY = floorY - (standH() + 52) * S;
    // 설 자리: 넓으면 끝에서 띄우고, 좁으면(스티키 메모처럼 몸보다 짧은 창) 가운데에만 — 거기 앉아 있는다
    const span = (t) => { const m = (PERCH_M + 6) * S, mid = (t.x0 + t.x1) / 2; return t.x1 - t.x0 > 2 * m ? [t.x0 + m, t.x1 - m] : [mid, mid]; };
    const no = (win, r) => { if (why && !why.has(win)) why.set(win, r); };
    for (const t of TOPS) { // 뛰어 건너기·뛰어오르기
      if (here && t.id === here.id) continue;
      const [a, b] = span(t), up = floorY - t.y;
      if (t.x1 - t.x0 < TOWER_MIN_TOP * S) { no(t.win, "윗변이 좁다"); continue; }
      if (up > TOWER_JUMP_UP * S || -up > TOWER_JUMP_DOWN * S || Math.abs(up) < 16 * S) continue;
      const from = clamp((a + b) / 2, lo, hi), land = clamp(from, a, b);
      if (Math.abs(land - from) > TOWER_JUMP_X * S) continue;
      out.push({ kind: "jump", t, from, land, w: here ? 2 : 3 });
    }
    for (const w of WALLS) { // 옆면 타기
      const t = topOfWall(w), side = w.face === "right" ? -1 : 1, stand = w.x - side * TOWER_STAND * S;
      if (!t) { no(w.win, "윗변이 가려졌다"); continue; }
      if (here && t.id === here.id) continue;
      if (stand < lo - 1 || stand > hi + 1) { no(w.win, here ? "지금 창에서 옆면 밑에 설 자리가 없다" : "옆면 밑에 설 자리가 화면 끝이다"); continue; }
      const rise = floorY - t.y;
      if (w.y1 < floorY - TOWER_GRAB * S) { no(w.win, "옆면이 너무 높이 떠 있다(뛰어 못 잡음)"); continue; }
      if (w.y0 > Math.min(leapY, w.y1 - 12 * S) - 30 * S || rise < 50 * S) { no(w.win, "너무 낮다"); continue; }
      if (rise > TOWER_CLIMB_MAX * S) { no(w.win, "너무 높다"); continue; }
      if (t.x1 - t.x0 < TOWER_MIN_TOP * S) { no(w.win, "윗변이 좁다"); continue; }
      out.push({ kind: "climb", w, t, side, stand, w8: 2 });
      if (why) why.set(w.win, "갈 수 있다");
    }
    if (why) for (const m of out) if (m.kind === "jump") why.set(m.t.win, "갈 수 있다(뛰어서)");
    // 날아 오르기(사용자 2026-12-15): 뛰어서도 옆면을 타서도 못 닿는 더 높은 윗변만 — 닿는 곳은 지금처럼 가서 너무 자주 날지 않게
    const reach = new Set(out.map((m) => m.t.id));
    for (const t of TOPS) {
      if ((here && t.id === here.id) || reach.has(t.id) || floorY - t.y <= TOWER_JUMP_UP * S || t.x1 - t.x0 < TOWER_MIN_TOP * S) continue;
      if (t.y - (standH() + 40) * S < 56 * S) continue; // 천장(walls) 밑에선 내려앉지 못한다
      const [a, b] = span(t), from = clamp((a + b) / 2, lo, hi);
      out.push({ kind: "fly", t, from, land: clamp(from, a, b), w: 1 });
      if (why) why.set(t.win, "갈 수 있다(날아서)");
    }
    return out;
  }
  /** 개발 빌드: 창마다 창 탐험으로 갈 수 있나·못 가면 왜 [{ win, why }] */
  function towerWhy() {
    const why = new Map();
    towerMoves(why);
    for (const t of TOPS) if (!why.has(t.win)) why.set(t.win, "멀다(뛰기엔 멀고 옆면도 없다)");
    for (const w of WALLS) if (!why.has(w.win)) why.set(w.win, "윗변이 가려졌다");
    return [...why].map(([win, r]) => ({ win, why: r, ok: r.startsWith("갈 수 있다") }));
  }
  const pickW = (list) => { let s = 0; for (const m of list) s += m.w ?? m.w8 ?? 1; let r = Math.random() * s; for (const m of list) if ((r -= m.w ?? m.w8 ?? 1) <= 0) return m; return list[list.length - 1]; };
  function towerPick(A) {
    const c = cat, moves = towerMoves().filter((m) => m.kind !== "fly" || !A.flew); // 한 번 탐험에 한 번만 난다
    if (A.n >= A.max || (!moves.length && !c.perch)) { endAct(); return; }
    if (c.perch && (!moves.length || Math.random() < 0.12 + 0.05 * A.n)) { // 가끔(또는 갈 데가 없으면) 뛰어내린다
      if (!moves.length && A.n >= 1) { endAct(); return; } // 다 둘러봤다: 그 위에서 쉰다
      A.move = { kind: "down" }; hopDown(c.x < (c.perch.x0 + c.perch.x1) / 2 ? -1 : 1); A.phase = "go"; return;
    }
    A.move = pickW(moves); A.phase = "go";
  }
  /** 바닥에서 윗변으로(또는 윗변끼리) 포물선으로 뛴다: 착지할 x 에 닿게, 꼭대기는 높은 쪽보다 30 위 */
  function towerJump(A, t, land) {
    const c = cat, g = GRAV * S, dy = t.y - floorY, h = Math.max(0, -dy) + 30 * S, vy0 = -Math.sqrt(2 * g * h);
    const tt = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * g * dy)) / g;
    if (c.perch) skipTop = { id: c.perch.id, until: time + tt + 0.15 }; // 아래 창으로 내려갈 땐 지금 윗변을 지나쳐야 한다
    c.vx = (land - c.x) / Math.max(0.2, tt); c.vy = vy0; c.face = Math.sign(land - c.x) || c.face; c.jumpTo = land; c.jumpTop = t.id;
    c.squash.v += 4.2; c.ears.forEach((e) => (e.v -= 3.5)); c.jumpFromWalk = false; c.resume = false;
    A.phase = "flying"; setMode("air");
  }
  /** 못 닿는 높은 윗변으로 날아 오른다: 폴짝 뜨며 펴고(날개·제트팩·풍선), 그 윗변 위에 살며시 내려앉는다 */
  function towerFly(A, m) {
    const c = cat;
    A.phase = "flying"; A.flew = true;
    c.vx = 0; c.vy = -220 * S; c.squash.v += 3; c.jumpFromWalk = false; c.resume = false;
    if (c.perch) skipTop = { id: c.perch.id, until: time + 0.5 };
    if (!flyStart("up", { x: m.land, top: m.t.id })) setMode("air");
  }
  function towerClimbPlan(A, m) { // 벽 타기와 같은 몸짓, 목표는 그 창 윗변(머리가 윗변 위로 나오게)
    // 옆면 아래 끝이 높으면(떠 있는 창) 그 끝을 뛰어 잡는다. 높은 창은 빨리 오른다(9초 안)
    const c = cat, yS = Math.min(floorY - (standH() + 52) * S, m.w.y1 - 12 * S), yG = m.t.y + 30 * S, dist = Math.max(0, (yS - yG) / S);
    A.side = m.side; A.wallX = m.w.x; A.t0 = A.t; A.x0 = c.x; A.y0 = c.y; A.yS = yS; A.yG = yG; A.frac = 0.5;
    A.T = dist / Math.max(CLIMB_SPEED, dist / 9); A.N = Math.max(1, Math.round(dist / CLIMB_STRIDE)); A.win = true; A.hold = 0;
    A.tTop = 0.38 + A.T; A.tSlide = A.tTop; A.slideT = 1; A.slideD = 0; A.tFall = A.tTop + 1;
    A.top = m.t; A.phase = "leap"; setMode("act");
  }
  function towerHold(A, next) {
    const c = cat;
    if (A.phase === "leap" || A.phase === "cling" || A.phase === "mount") {
      A.leave = true; A.next = next; c.perch = null; floorY = BASE_Y;
      climbDrop(A, -A.side * 120 * S, -40 * S); return true;
    }
    if (c.mode === "air" || c.mode === "fall") { A.leave = true; A.next = next; return true; }
    return false;
  }
  defineActivity("tower", {
    name: "창 탐험", label: "창 탐험 중", roam: true, perchOk: true,
    start(A) { A.n = 0; A.max = 3 + Math.floor(Math.random() * 4); A.phase = "pick"; A.until = 0; if (!WORLD) endAct(); },
    step(A) {
      const c = cat;
      if ((A.phase === "leap" || A.phase === "cling") && c.mode === "act") {
        const u = A.t - A.t0;
        if (u > 0.38) A.phase = "cling";
        if (u > A.tTop) { // 다 올랐다: 윗변으로 넘어 올라선다
          const t = TOPS.find((o) => o.id === A.top.id);
          if (!t) { A.phase = "falling"; climbDrop(A, -A.side * 110 * S, 40 * S); return; } // 그새 창이 사라졌다
          const xc = A.wallX - A.side * (31 * c.bd.by + 7) * S;
          const narrow = t.x1 - t.x0 <= 2 * PERCH_M * S, mx = narrow ? (t.x0 + t.x1) / 2 : clamp(A.wallX + A.side * (PERCH_M + 8) * S, t.x0 + PERCH_M * S, t.x1 - PERCH_M * S);
          A.mFrom = [xc, A.yG]; A.mTo = [mx, t.y - standH() * S];
          A.phase = "mount"; A.tm = A.t; c.perch = t; floorY = t.y;
        }
      } else if (A.phase === "mount" && c.mode === "act" && A.t - A.tm > 0.5) {
        c.x = A.mTo[0]; c.y = A.mTo[1]; c.face = A.side; A.n++; A.phase = "rest"; A.until = A.t + rand(1.5, 4); setMode("idle");
      }
    },
    wander(A) {
      const c = cat;
      if (A.phase === "falling" || A.phase === "flying") {
        if (c.mode !== "idle") return;
        if (A.leave) { climbLeave(A); return; }
        A.n++; A.phase = "rest"; A.until = A.t + rand(1.5, 4); return;
      }
      if (c.mode !== "idle" && c.mode !== "walk") return;
      if (A.phase === "leap" || A.phase === "cling" || A.phase === "mount") { A.phase = "rest"; A.until = A.t + 1; return; } // 오르다 떨어졌다(발판이 움직임 등)
      if (A.phase === "rest") { if (A.t > A.until && c.mode === "idle") towerPick(A); return; }
      if (A.phase === "pick") { towerPick(A); return; }
      if (A.phase !== "go" || !A.move) return;
      const m = A.move;
      if (m.kind === "down") { if (!c.perch && c.mode === "idle") { A.n++; A.phase = "rest"; A.until = A.t + rand(1, 2.5); } else if (!c.hopDir && c.perch) hopDown(c.face); return; }
      const goal = m.kind === "climb" ? m.stand : m.from, dir = m.kind === "climb" ? m.side : Math.sign(m.land - goal) || c.face;
      if (Math.abs(c.x - goal) > 6 * S) { if (c.mode === "idle" && c.modeT > 0.15) walkTo(goal); return; }
      if (c.mode !== "idle") return;
      if (c.face !== dir) { c.face = dir; setMode("idle"); return; }
      if (c.modeT < 0.35) return;
      // 그새 창이 움직였을 수 있다: 갈 곳을 다시 보고 그대로면 간다
      const still = towerMoves().find((o) => o.kind === m.kind && (m.kind === "climb" ? o.w.id === m.w.id : o.t.id === m.t.id));
      if (!still) { A.phase = "pick"; return; }
      if (m.kind === "jump") towerJump(A, still.t, still.land); else if (m.kind === "fly") towerFly(A, still); else towerClimbPlan(A, still);
    },
    pose(A, ramp) {
      if (A.phase === "leap" || A.phase === "cling") return climbPose(A);
      if (A.phase === "mount") { // 윗변 너머로 몸을 끌어올리며 선다
        const k = smooth(Math.min(1, (A.t - A.tm) / 0.5)), x = lerp(A.mFrom[0], A.mTo[0], k), y = lerp(A.mFrom[1], A.mTo[1], k) - Math.sin(Math.PI * k) * 10 * S;
        return { pos: [x, y], tilt: lerp(-1.45, 0, smooth(Math.min(1, k * 1.25))), ear: -0.05, expr: "curious", look: [A.mTo[0] + A.side * 80 * S, A.mTo[1] - 20 * S] };
      }
      return null;
    },
  });
  /** 감독용: 지금 창 탐험을 할 만한가(화면 모드에서 갈 곳이 있거나 이미 창 위) */
  const towerOk = () => WORLD && !AWAY && (!!cat.perch || towerMoves().length > 0);

  /* ---------- 날기(사용자 2026-12-15) ----------
     높은 데서 떨어지면(놓임·발판이 사라짐·창에서 뛰어내림 — 발 아래 바닥까지 FLY_OPEN_H 넘게 남았을 때) 펴서 천천히 내려오고,
     점프·옆면 타기로 못 닿는 높은 창 윗변엔 날아 오르고(마당 창 탐험), 세게 던지면(THROW_BACK_V) 날아가다 멈추고 펴서 잡혔던 자리로
     돌아온다. 탈것은 그 상황에 맞는 것 중에서 바로 앞에 쓴 것을 빼고 고른다(fly-rig pickRide). 몸은 '떨어지는 중(fall)' 그대로 날고,
     바닥에 닿으면 land 가 접는다(쏙). 리그 물리는 fly-rig.js(순수 함수), 칠은 고양이와 같다(paintSil — 선 없는 같은 색 실루엣·무늬·옅은 그림자).
     탈것 틀: RIDE_SPECS[키] = {
       sink 내려오는 빠르기 · speed·acc 날아가는 빠르기·가속(S 단위)
       open(F) 펴기 — 리그·텍스처를 만든다(접으면 F 와 같이 버린다) · step(F, dt) 리그 물리(매 스텝, 접는 동안도)
       move(F, dt) 몸에 주는 힘(없어도 된다) · pose(F) → { tilt, k, d } 몸 기울기 스프링 · foot(F, L) → 발 목표(없으면 떨어질 때 발)
       stretch(F) → 몸 길이(없으면 1 — 줄 타기가 쏠 때 늘이고 재주에서 만다)
       draw(F, layer) "back" 고양이 뒤 · "pack" 몸 위·머리 밑(등에 멘 것 — composeCat 이 부른다) · "front" 얼굴 다음(지금은 없다)
       land(F) 내려앉는 순간(풍선 놓기) · pawFront: true 면 가까운 앞발을 얼굴·소품 앞에 다시 그린다(마법 부유의 지팡이 쥔 발) }
     F = cat.fly { key, why: down|up|back, t, phase: open → go → close, goal: { x, top }, ax(몸 가로 가속), rig }. 새 탈것은 fly-rig.js 의
     RIDES 에 쓰임을 적고 여기에 spec 하나를 더하면 고르기·펴기·날기·접기·그리기가 다 붙는다 */
  const PACK = [2, -27], PACK_PROBE = jigProbe(PACK[0], PACK[1]); // 등 가운데: 낙하산 꾸러미·제트팩
  const WING_REST = [0.4, 0.25, 0.2]; // 날개 마디 각(몸 위쪽에서 등 쪽으로) — 덜 휘어 날개답게
  const FLY_CLOSE = 0.36, FLY_LABEL = "나는 중";
  const FLY_ROOM = 110; // 내려오며 펼 때 머리 위로 남아야 하는 높이(S)
  const DROP = { hero: 110, bump: 60, roll: 130 }; // 착지를 맞춰 탈것을 접고 떨어지는 높이(S)
  const ROLL_V = 420, ROLL_VY = 300; // 데굴데굴로 들어오는 옆 빠르기·내려오는 빠르기 상한(S/초)
  const PLAN_D = 560, PLAN_H = 260; // 갈 곳까지·바닥까지 이만큼(S) 남으면 착지를 고른다
  let lastRide = null;
  const accentNow = () => theme.accent; // 앱 포인트 색(readTheme 이 덮는다)
  const tint = (hex, k) => "#" + mixc(hex2rgb(hex), [255, 255, 255], k).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const packAt = () => jigged(PACK[0], PACK[1], PACK_PROBE);
  const bodyUp = () => [Math.sin(cat.rot), -Math.cos(cat.rot)];
  /** 그 자리(o)를 원점으로 ang 만큼 돌리고 sx·sy 배 한 변환(무늬 텍스처를 탈것에 붙인다) */
  const frameM = (o, ang, sx, sy = sx) => affineOf((x, y) => { const [rx, ry] = rotv(x * sx, y * sy, ang); return [o[0] + rx, o[1] + ry]; });
  const flying = () => !!cat.fly && cat.fly.phase !== "close" && (cat.mode === "fall" || cat.mode === "air");
  /** 펴진 정도 0..1(펼 땐 쫀득하게 넘쳤다 돌아오고, 접을 땐 소품처럼 살짝 부풀었다 쏙 — popIn·popOut) */
  function flyOpen(F) {
    if (F.phase === "close") return Math.max(0, popOut(F.t - F.tc)[0]);
    return reduced.matches ? smooth(F.t / 0.3) : popIn(F.t * 1.15)[0];
  }
  const PASTEL = [["#f6b8c8", "#fde2e8"], ["#a9d3f5", "#e2f1fc"], ["#ffd88a", "#fff1cc"], ["#c6b5f2", "#ece6fc"], ["#a8e0c4", "#e3f6ec"]];
  const pastel = () => PASTEL[Math.floor(Math.random() * PASTEL.length)];
  /** 탈것 천·몸의 무늬: 털 무늬처럼 낮은 주파수 얼룩(로컬 -24..24). stripes 면 세로 폭(낙하산 갓) */
  function flyTex(pair, stripes = 0) {
    const rgb = (v) => (Array.isArray(v) ? v : hex2rgb(v)), nz = makeNoise(mulberry32((Math.random() * 4294967296) >>> 0)), A = rgb(pair[0]), B = rgb(pair[1]);
    const t = makeTex(-24, -24, 24, 24, (x, y) => {
      const col = stripes && Math.floor(((x + 24) / 48) * stripes) % 2 ? B : A, n = nz(x / 10, y / 10, 2);
      return n > 0 ? mixc(col, [255, 255, 255], n * 0.18) : mixc(col, [52, 40, 62], -n * 0.1);
    });
    const m = mixc(A, B, 0.5);
    t.base = `rgb(${Math.round(m[0])},${Math.round(m[1])},${Math.round(m[2])})`; // 무늬가 덜 닿는 가장자리를 메울 바탕
    return t;
  }
  /** 고양이처럼 칠한다: 선 없이 같은 색 실루엣을 무늬로 채우고(drawTex), 가장자리만 아주 옅은 그림자로 띄운다(composeCat 과 같은 방식) */
  function paintSil(path, tex, m, shade = 0) {
    ctx.save();
    ctx.shadowColor = "rgba(40, 28, 48, 0.28)"; ctx.shadowBlur = 4 * DPR; ctx.shadowOffsetX = 5000 * DPR; ctx.shadowOffsetY = 0.8 * DPR;
    ctx.translate(-5000, 0); ctx.fillStyle = "#000"; ctx.fill(path);
    ctx.restore();
    ctx.save(); ctx.clip(path);
    if (tex.base) { ctx.fillStyle = tex.base; ctx.fill(path); } // 바탕을 먼저: 출렁이거나 펴지며 넘친 가장자리가 비어 잘려 보이지 않게
    drawTex(ctx, tex, m);
    if (shade) { ctx.fillStyle = `rgba(40, 28, 48, ${shade})`; ctx.fill(path); } // 먼 쪽(뒤 날개)은 살짝 어둡게
    ctx.restore();
  }
  /* ----- 몸에 붙는 것: 몸 로컬로 짓는다 — 뼈대 변형(눌림·늘어남·기울기)·체형·출렁임을 몸과 같이 탄다 ----- */
  const lineAt = (pts, x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (pts[i][0] >= x) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return lerp(y0, y1, (x - x0) / (x1 - x0 || 1)); }
    return pts[pts.length - 1][1];
  };
  const BACK_LINE = BODY_PTS.filter(([, y]) => y < -10).sort((a, b) => a[0] - b[0]); // 등선(몸 위 가장자리)
  const BELLY_LINE = BODY_PTS.filter(([, y]) => y > 22).sort((a, b) => a[0] - b[0]); // 배선
  const backY = (x) => lineAt(BACK_LINE, x), bellyY = (x) => lineAt(BELLY_LINE, x);
  const PROBES = new Map();
  /** 몸에 붙은 점(몸 로컬 → 화면): 외곽 출렁임까지 같이(jigged). 가까운 외곽 점 무게는 자리마다 한 번만 잰다 */
  function onBody(lx, ly) {
    const key = `${Math.round(lx * 2)},${Math.round(ly * 2)}`;
    let p = PROBES.get(key);
    if (!p) { p = jigProbe(lx, ly); PROBES.set(key, p); }
    return jigged(lx, ly, p);
  }
  /**
   * 등선을 타는 덩어리(꾸러미·멜빵판·통): 몸 로컬 x0..x1 에서 아랫면은 등선 그대로(lift 만큼 띄우고, 음수면 그만큼 등에 파묻힌다),
   * 윗면은 그 위 h, 양끝은 둥글게 내려온다. k: 펴진 정도(가로·높이가 같이)
   */
  function backShape(x0, x1, h, lift = -1.5, k = 1) {
    const N = 12, xm = (x0 + x1) / 2, hw = ((x1 - x0) / 2) * k, bot = [], top = [];
    for (let i = 0; i <= N; i++) {
      const x = xm - hw + (2 * hw * i) / N, u = (x - xm) / (hw || 1), rd = Math.pow(Math.max(0, 1 - u * u), 0.4), b = backY(x) - lift;
      bot.push(onBody(x, b)); top.push(onBody(x, b - h * k * rd));
    }
    const path = new Path2D();
    path.moveTo(bot[0][0], bot[0][1]);
    for (const q of bot) path.lineTo(q[0], q[1]);
    for (let i = N; i >= 0; i--) path.lineTo(top[i][0], top[i][1]);
    path.closePath();
    const sx = (Math.sign(cat.turn.x) || 1) * hw * S / 24;
    return { path, m: frameM(onBody(xm, backY(xm) - lift - (h * k) / 2), cat.rot, sx, (h * k * S) / 24), xm, hw };
  }
  /**
   * 멜빵: 등(xa)에서 배(xb)로 몸 옆을 두른 띠. composeCat 이 몸 무늬·옷 다음, 가까운 다리 전에 몸 실루엣 안에서 부른다
   * — 그래서 몸 밖으로 안 나가고 가까운 다리가 그 위를 지나간다(입은 것처럼). 띠 가운데쯤 고리 하나
   */
  function drawStraps(F) {
    const sp = F.rig.straps;
    if (!sp || F.phase === "close" && (F.rig.o ?? 0) < 0.5) return;
    ctx.save(); ctx.lineCap = "butt"; ctx.lineJoin = "round";
    for (const [xa, xb] of sp) {
      const P = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8; P.push(onBody(lerp(xa, xb, t) + Math.sin(Math.PI * t) * 1.5, lerp(backY(xa) + 0.5, bellyY(xb) - 0.5, t))); }
      ctx.strokeStyle = ptc(-0.35); ctx.lineWidth = 2.6 * S; ctx.beginPath();
      P.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.stroke();
      ctx.strokeStyle = ptc(0.55); ctx.lineWidth = 3.2 * S; ctx.beginPath(); ctx.moveTo(P[2][0], P[2][1]); ctx.lineTo(lerp(P[2][0], P[3][0], 0.6), lerp(P[2][1], P[3][1], 0.6)); ctx.stroke(); // 고리
    }
    ctx.restore();
  }
  /** 고양이처럼 칠한 털(날개): 몸 무늬를 몸과 같은 변환으로 — 어깨에서 털 색·무늬가 끊기지 않는다. 몸 위로 겹친 뿌리엔 그림자를 안 드리운다 */
  function paintFur(path, near, shade = 0) {
    const tex = cat.coatTex;
    ctx.save();
    if (near) { const out = new Path2D(); out.rect(RX, RY, RW, RH); addBody(out); ctx.clip(out, "evenodd"); }
    ctx.shadowColor = "rgba(40, 28, 48, 0.28)"; ctx.shadowBlur = 4 * DPR; ctx.shadowOffsetX = 5000 * DPR; ctx.shadowOffsetY = 0.8 * DPR;
    ctx.translate(-5000, 0); ctx.fillStyle = "#000"; ctx.fill(path);
    ctx.restore();
    ctx.save(); ctx.clip(path); ctx.fillStyle = tex.base; ctx.fill(path); drawTex(ctx, tex.body, bodyMatrix());
    if (shade) { ctx.fillStyle = `rgba(40, 28, 48, ${shade})`; ctx.fill(path); }
    ctx.restore();
  }

  /* ----- 날개: 어깨뼈에서 자라난 털 날개 한 쌍. 뿌리는 어깨 속에 넓게 묻히고(몸 무늬가 그대로 이어진다), 접을 땐 등을 따라 눕는다 ----- */
  const WING_FOLD = [1.35, 1.5, 1.62]; // 접힌 날개 마디 각(등을 따라 뒤로 눕는다)
  // 날개 뿌리(몸 로컬 x, 등선 위): 날개·흩날리는 깃털·머리 위 높이 맞춤이 같이 쓴다. 등 가운데에서 한 걸음 뒤 — 어깨(13)에 달면
  // 들어 올린 날개가 머리 바로 뒤에서 솟아 목에서 난 듯했고(사용자 2026-12-15: 조금 더 몸통 쪽이면), 가운데(2)도 아주 조금만 더 내려 달랬다
  const WING_X = -2;
  /** 날개 뿌리 [x, y](몸 로컬): 먼 날개는 4 뒤, 등선에서 살짝 아래(등 속에 묻힌다) */
  const wingRoot = (far) => { const x = WING_X - (far ? 4 : 0); return [x, backY(x) + (far ? 1.5 : 2)]; };
  /** 날갯짓에 흩날리는 깃털 하나: 가까운 날개 가운데쯤 뒷가장자리에서. 색은 깃 끝(포인트 색)이나 털 색 */
  function wingFeather(F) {
    const c = cat, r = F.rig, w = r.near, dir = (a) => { const b = c.rot - c.face * a; return [Math.sin(b), -Math.cos(b)]; };
    const root = onBody(...wingRoot(false)), d0 = dir(w.a[0]), d1 = dir(w.a[1]), u = rand(0.3, 1), n = dir(w.a[1] + Math.PI / 2), off = rand(6, 14) * S;
    const x = root[0] + d0[0] * r.len[0] + d1[0] * r.len[1] * u + n[0] * off, y = root[1] + d0[1] * r.len[0] + d1[1] * r.len[1] * u + n[1] * off;
    effects.push({ kind: "feather", x, y, vx: c.vx * 0.25 + rand(-30, 30) * S, vy: c.vy * 0.25 + rand(-25, 10) * S, t: 0, life: rand(1.1, 1.6),
      rot: rand(0, TAU), vr: rand(-3, 3), len: rand(5, 7.5), col: Math.random() < 0.6 ? r.tipCol : c.coatTex.base, ph: rand(0, TAU) });
  }
  function drawWing(F, w, far) {
    const c = cat, r = F.rig, o = r.o ?? 0;
    if (o < 0.02 || !c.coatTex) return;
    const fk = clamp(o, 0, 1), kk = (0.55 + 0.45 * fk) * Math.min(1, o * 1.6) * (far ? 0.9 : 1) * (r.fit ?? 1);
    const [rx, ry] = wingRoot(far), root = onBody(rx, ry);
    const ang = (i) => lerp(WING_FOLD[i], w.a[i], fk);
    const dir = (a) => { const b = c.rot - c.face * a; return [Math.sin(b), -Math.cos(b)]; };
    const P = [root];
    for (let i = 0; i < 3; i++) { const d = dir(ang(i)), q = P[i]; P.push([q[0] + d[0] * r.len[i] * kk, q[1] + d[1] * r.len[i] * kk]); }
    const width = WING_WIDTH.map((v) => v * S * kk * r.fluff);
    const T = P.map((q, i) => { const n = dir(ang(Math.min(2, i)) + Math.PI / 2); return [q[0] + n[0] * width[i], q[1] + n[1] * width[i], n]; });
    const bf = onBody(rx + 7, ry + 3), bb = onBody(rx - 8, ry + 2.5), path = new Path2D(); // 뿌리 앞뒤: 어깨 속에 넓게
    path.moveTo(bf[0], bf[1]); path.quadraticCurveTo(P[0][0], P[0][1], (P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2);
    for (let i = 1; i < 3; i++) path.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    path.lineTo(P[3][0], P[3][1]); path.lineTo(T[3][0], T[3][1]);
    for (let i = 3; i > 0; i--) { // 뒷가장자리: 끝 → 뿌리, 마디 사이마다 털 다발 셋(바깥으로 볼록)
      const a = T[i], b = T[i - 1];
      for (const [u0, u1] of [[0, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 1]]) {
        const x0 = lerp(a[0], b[0], u0), y0 = lerp(a[1], b[1], u0), x1 = lerp(a[0], b[0], u1), y1 = lerp(a[1], b[1], u1), n = b[2], bump = (1.8 + 0.5 * i) * S * kk;
        path.quadraticCurveTo((x0 + x1) / 2 + n[0] * bump, (y0 + y1) / 2 + n[1] * bump, x1, y1);
      }
    }
    path.quadraticCurveTo(T[0][0], T[0][1], bb[0], bb[1]);
    path.closePath();
    const show = r.tip ? smooth((fk - 0.15) / 0.35) : 0; // 깃은 펼치며 나타난다(접힌 동안은 안 편다)
    const at = (u) => { // 날개 앞선(뼈) 위 u(0 뿌리 .. 1 끝): 자리·뼈 방향·뒤쪽 방향·그 자리 폭
      const sv = u * 3, i = Math.min(2, Math.floor(sv)), f = sv - i, a = ang(i);
      return { q: [lerp(P[i][0], P[i + 1][0], f), lerp(P[i][1], P[i + 1][1], f)], d: dir(a), nn: dir(a + Math.PI / 2), wd: lerp(width[i], width[i + 1], f) };
    };
    const feather = (bs, fd, L, w, out = new Path2D()) => { // 깃 한 장: 뿌리는 좁고 가운데가 넓고 끝은 둥글게
      const pp = [-fd[1], fd[0]], Q = (u, v) => [bs[0] + fd[0] * u + pp[0] * v, bs[1] + fd[1] * u + pp[1] * v];
      const pts = [Q(0, -0.35 * w), Q(0.55 * L, -w), Q(0.92 * L, -0.62 * w), Q(L, 0), Q(0.92 * L, 0.62 * w), Q(0.55 * L, w), Q(0, 0.35 * w)];
      out.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) out.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      out.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); out.closePath();
      return out;
    };
    const fdir = (d, nn, kd, kn) => { const x = d[0] * kd + nn[0] * kn, y = d[1] * kd + nn[1] * kn, l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const wingM = frameM(P[2], c.rot - c.face * ang(0), 1.3 * S); // 포인트 색 무늬를 한 틀로: 깃끼리 이음매가 안 보인다
    const base = (u) => { const { q, nn, wd } = at(u); return [q[0] + nn[0] * wd * 0.3, q[1] + nn[1] * wd * 0.3]; };
    ctx.save();
    paintFur(path, !far, far ? 0.1 : 0);
    { // 뿌리에서 끝으로 아주 옅게 밝아지는(밝은 털이면 짙어지는) 결: 뿌리는 몸과 이어지고, 몸 위로 펼친 날개 면은 몸과 갈려 보인다
      const lum = hueSat(c.coat.body)[2], tone = lum < 0.5 ? "255, 255, 255" : "40, 28, 48", g = ctx.createLinearGradient(P[0][0], P[0][1], P[2][0], P[2][1]);
      g.addColorStop(0, `rgba(${tone}, 0)`); g.addColorStop(1, `rgba(${tone}, ${lum < 0.5 ? 0.14 : 0.09})`);
      ctx.save(); ctx.clip(path); ctx.fillStyle = g; ctx.fill(path); ctx.restore();
    }
    if (show > 0) {
      ctx.save(); ctx.globalAlpha *= show;
      // 깃: 크게 겹쳐 한 덩어리(그림자 하나)로 칠하고, 날개 끝 세 장만 살짝 갈린다
      const mass = new Path2D(), N = far ? 7 : 10;
      for (const f of wingFeathers(N, (u) => at(u).wd, S * kk)) { const { q, d, nn } = at(f.u); feather([q[0] + nn[0] * f.base, q[1] + nn[1] * f.base], fdir(d, nn, f.kd, f.kn), f.len, f.w, mass); } // 가운데 깃이 길어 깃 끝선이 바깥으로 볼록
      paintSil(mass, r.tip, wingM, far ? 0.12 : 0);
      for (let j = 0; j < 3; j++) { const v = j / 2, u = 0.84 + 0.16 * v, { d, nn, wd } = at(u);
        paintSil(feather(base(u), fdir(d, nn, 0.55 + 0.4 * v, 0.8 - 0.45 * v), wd * 0.8 + (4.5 + 2 * v) * S * kk, 3.1 * S * kk), r.tip, wingM, far ? 0.12 : j % 2 ? 0.06 : 0); }
      { // 깃 뿌리는 날개 속에서 블러로 털에 번진다: 뼈와 뒷가장자리 사이 띠를 흐린 그림자로만 칠해(날개 안에서만) 경계가 안 생긴다
        const band = new Path2D(), lo = (u, f) => { const { q, nn, wd } = at(u); return [q[0] + nn[0] * wd * f, q[1] + nn[1] * wd * f]; };
        const us = [0.1, 0.3, 0.5, 0.7, 0.9, 1], A = us.map((u) => lo(u, 0.42)), B = us.map((u) => lo(u, 0.92));
        band.moveTo(A[0][0], A[0][1]); for (const q of A.slice(1)) band.lineTo(q[0], q[1]); for (const q of B.reverse()) band.lineTo(q[0], q[1]); band.closePath();
        ctx.save(); ctx.clip(path);
        ctx.shadowBlur = 7 * S * DPR; ctx.shadowOffsetX = 5000 * DPR; ctx.translate(-5000, 0); ctx.fillStyle = "#000";
        ctx.shadowColor = r.tip.base; ctx.fill(band);
        if (far) { ctx.shadowColor = "rgba(40, 28, 48, 0.12)"; ctx.fill(band); } // 먼 날개는 살짝 어둡게
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ----- 낙하산: 등선을 타는 꾸러미(뚜껑 덮개)를 가슴·배 멜빵으로 메고, 꾸러미 앞뒤 고리(라이저)에서 줄이 갓으로 갈라진다 ----- */
  const CHUTE = { x0: -19, x1: 10, h: 12 };
  /** 꾸러미 앞·뒤 고리(줄이 모이는 곳) */
  const risers = () => [onBody(CHUTE.x1 - 3, backY(CHUTE.x1 - 3) + 1.5 - CHUTE.h * 0.8), onBody(CHUTE.x0 + 3, backY(CHUTE.x0 + 3) + 1.5 - CHUTE.h * 0.8)];
  function drawChute(F, layer) {
    const r = F.rig, o = r.o ?? 0;
    if (layer === "pack") { // 꾸러미 + 뚜껑(덮개 끝이 살짝 짙다)
      const k = F.phase === "close" ? Math.min(1, o * 1.4) : 1;
      if (k < 0.02) return;
      const body = backShape(CHUTE.x0, CHUTE.x1, CHUTE.h, -1.5, k), lid = backShape(CHUTE.x0 - 1, CHUTE.x1 + 1, 3.4 * k + 1, CHUTE.h * k - 3.4 * k - 1.5, 1);
      paintSil(body.path, r.tex, body.m); paintSil(lid.path, r.tex, lid.m, 0.14);
      return;
    }
    if (layer !== "back" || o < 0.02 || !r.C) return;
    const rs = risers(), P = r.pts, n = P.length;
    ctx.save(); ctx.strokeStyle = "rgba(96, 84, 108, 0.55)"; ctx.lineWidth = 0.8 * S; ctx.beginPath(); // 줄: 갓 테두리 → 가까운 고리
    for (let i = 0; i < n; i++) { const q = P[i], a = Math.hypot(q.x - rs[0][0], q.y - rs[0][1]) < Math.hypot(q.x - rs[1][0], q.y - rs[1][1]) ? rs[0] : rs[1]; ctx.moveTo(q.x, q.y); ctx.lineTo(a[0], a[1]); }
    ctx.stroke(); ctx.restore();
    const th = r.sw.th, up = [Math.sin(th), -Math.cos(th)], path = new Path2D();
    { // 갓 아가리: 아랫단 너머로 보이는 안쪽 면(살짝 아래에서 올려다본 깊이) — 짙게, 갓보다 먼저
      const A = P[0], B = P[n - 1], mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, half = Math.hypot(B.x - A.x, B.y - A.y) / 2, ang = Math.atan2(B.y - A.y, B.x - A.x);
      const mouth = new Path2D(); mouth.ellipse(mx, my, half, r.R * 0.16 * o, ang, 0, Math.PI);
      paintSil(mouth, r.tex, frameM(r.C, th, (r.R * o) / 24), 0.3);
    }
    path.moveTo(P[0].x, P[0].y);
    for (let i = 1; i < n - 1; i++) path.quadraticCurveTo(P[i].x, P[i].y, (P[i].x + P[i + 1].x) / 2, (P[i].y + P[i + 1].y) / 2);
    path.lineTo(P[n - 1].x, P[n - 1].y);
    const E1 = P[n - 1], E0 = P[0], dep = 5 * S * o;
    for (let k = 1; k <= 4; k++) { // 아랫단: 양끝을 잇는 선 위로, 칸마다 안쪽(갓 쪽)으로 살짝 파인 물결(오른끝 → 왼끝)
      const um = (k - 0.5) / 4, u1 = k / 4;
      path.quadraticCurveTo(lerp(E1.x, E0.x, um) + up[0] * dep, lerp(E1.y, E0.y, um) + up[1] * dep, lerp(E1.x, E0.x, u1), lerp(E1.y, E0.y, u1));
    }
    path.closePath();
    paintSil(path, r.tex, frameM(r.C, th, (r.R * o * 1.15) / 24));
  }

  /* ----- 제트팩: 등선을 타는 멜빵판 위에 통 하나를 눕혀 메고(가슴·배 멜빵), 꼬리 쪽 노즐로 뿜는다(불꽃·연기는 짧은 입자) ----- */
  const JET = { x0: -24, x1: 11, plate: 4.5, tank: 15 };
  const tankMidY = () => backY(JET.x0) + 1.5 - JET.plate - JET.tank / 2;
  const nozzleAt = () => onBody(JET.x0 - 7, tankMidY());
  /** 뿜는 쪽(몸 뒤, 화면 방향 단위 벡터) */
  function jetBack() { const a = onBody(JET.x0 - 5, tankMidY()), b = onBody(JET.x0 - 15, tankMidY()), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; }
  function drawJet(F) {
    const r = F.rig, o = r.o ?? 0;
    if (o < 0.02) return;
    const k = Math.min(1.1, o), lift = JET.plate * k - 1.5, plate = backShape(JET.x0 + 2, JET.x1 - 2, JET.plate, -1.5, k);
    const far = backShape(JET.x0 + 3, JET.x1 + 2, JET.tank * 0.9, lift + 3.5 * k, k), tank = backShape(JET.x0, JET.x1, JET.tank, lift, k); // 통 둘: 먼 통은 조금 위·앞으로 비쳐 보인다
    paintSil(plate.path, r.plate, plate.m); paintSil(far.path, r.tex, far.m, 0.2); paintSil(tank.path, r.tex, tank.m);
    { // 통을 두르는 띠 둘(짙은 포인트 색) — 통 실루엣 안에서
      ctx.save(); ctx.clip(tank.path); ctx.strokeStyle = ptc(-0.35); ctx.lineWidth = 2.2 * S * k; ctx.beginPath();
      for (const x of [JET.x0 + 8, JET.x1 - 8]) { const b = backY(x) - lift, a0 = onBody(x, b + 1), a1 = onBody(x + 1.5, b - JET.tank * k - 1); ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); }
      ctx.stroke(); ctx.restore();
    }
    if (o < 0.5) return;
    const my = tankMidY(), nz = new Path2D(), Q = [[JET.x0 + 1.5, my - 3.4], [JET.x0 - 7, my - 4.6], [JET.x0 - 7, my + 4.6], [JET.x0 + 1.5, my + 3.4]].map(([x, y]) => onBody(x, y)); // 노즐(통 뒤끝에서 벌어지는 깔때기)
    nz.moveTo(Q[0][0], Q[0][1]); for (const q of Q.slice(1)) nz.lineTo(q[0], q[1]); nz.closePath();
    ctx.fillStyle = ptc(-0.55); ctx.fill(nz);
    if (!r.lit || F.phase === "close") return;
    drawFlame(nozzleAt(), jetBack(), (12 + 4 * Math.sin(time * 40)) * S, 4 * S); // 노즐 끝 불꽃
  }
  /** 분사 불꽃(선 없이 세 겹): n 에서 (ux, uy) 쪽으로 길이 L, 반폭 w — 제트팩 노즐·로켓 부츠 밑창 */
  function drawFlame(n, [ux, uy], L, w) {
    for (const [col, kf] of [["#ff9a4a", 1], ["#ffc46b", 0.72], ["#fff1cc", 0.42]]) {
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(n[0] - uy * w * kf, n[1] + ux * w * kf);
      ctx.quadraticCurveTo(n[0] + ux * L * kf * 0.5 - uy * w * kf, n[1] + uy * L * kf * 0.5 + ux * w * kf, n[0] + ux * L * kf, n[1] + uy * L * kf);
      ctx.quadraticCurveTo(n[0] + ux * L * kf * 0.5 + uy * w * kf, n[1] + uy * L * kf * 0.5 - ux * w * kf, n[0] + uy * w * kf, n[1] - ux * w * kf);
      ctx.fill();
    }
  }

  /* ----- 풍선 다발: 등 멜빵 고리에 맨 줄(점 사슬), 풍선끼리 부딪혀 흔들리고 몸은 줄에 매달려 흔들린다 ----- */
  /** 줄을 맨 고리: 등 가운데 멜빵 받침 위(앞발로 쥐면 관절이 어색했다 — 사용자) */
  const BALLOON_PAD = { x0: -7, x1: 6, h: 4 };
  const balloonTie = () => onBody(-0.5, backY(-0.5) + 1.5 - BALLOON_PAD.h - 1.2);
  function drawBalloons(bs, o, alpha = 1) {
    if (o < 0.02) return;
    ctx.save(); ctx.globalAlpha *= alpha;
    ctx.strokeStyle = "rgba(96, 84, 108, 0.6)"; ctx.lineWidth = 0.7 * S; ctx.beginPath();
    for (const b of bs) { // 줄: 점 사이를 부드럽게(꺾이지 않게)
      const R = b.rope; ctx.moveTo(R[0].x, R[0].y);
      for (let i = 1; i < R.length - 1; i++) ctx.quadraticCurveTo(R[i].x, R[i].y, (R[i].x + R[i + 1].x) / 2, (R[i].y + R[i + 1].y) / 2);
      ctx.lineTo(R[R.length - 1].x, R[R.length - 1].y);
    }
    ctx.stroke();
    for (const b of bs) {
      const e = b.rope[b.rope.length - 1], q = b.rope[b.rope.length - 2], ang = Math.atan2(e.x - q.x, -(e.y - q.y)); // 줄 끝이 향하는 쪽이 풍선 위
      if (b.pop) { // 터진 풍선: 줄 끝에 매듭과 찢어진 조각만 남는다
        const k = 2.6 * S * o, [ux, uy] = [Math.sin(ang), -Math.cos(ang)];
        ctx.fillStyle = b.tex.base; ctx.beginPath(); ctx.moveTo(e.x - uy * k * 0.8, e.y + ux * k * 0.8); ctx.lineTo(e.x + ux * k * 1.9 - uy * k * 0.3, e.y + uy * k * 1.9 + ux * k * 0.3); ctx.lineTo(e.x + ux * k * 0.9 + uy * k, e.y + uy * k * 0.9 - ux * k); ctx.closePath(); ctx.fill();
        continue;
      }
      const rx = (b.r * o) / Math.sqrt(b.wob.x), ry = b.r * 1.1 * o * b.wob.x, path = new Path2D();
      const P = (x, y) => { const [a, c] = rotv(x, y, ang); return [e.x + a, e.y + c]; };
      // 뒤집은 물방울: 위는 둥글고 아래(매듭 쪽)로 갈수록 좁아져 매듭에서 모인다. 아래 절반은 길게 늘이고 폭을 조인다
      const low = 1.45, cy = -ry * low, kn = 2.6 * S * o, N = 28;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU, cs = Math.cos(a), dn = Math.max(0, cs), pinch = 1 - 0.62 * dn * dn * (0.6 + 0.4 * dn);
        const p = P(Math.sin(a) * rx * pinch, cy + cs * ry * (cs > 0 ? low : 1));
        i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]);
      }
      path.closePath();
      const k1 = P(-kn * 0.8, kn), k2 = P(kn * 0.8, kn), k0 = P(0, 0); // 매듭: 물방울 끝에 붙은 작은 세모
      path.moveTo(k0[0], k0[1]); path.lineTo(k2[0], k2[1]); path.lineTo(k1[0], k1[1]); path.closePath();
      paintSil(path, b.tex, frameM(P(0, cy), ang, rx / 22, (ry * 1.25) / 22));
    }
    ctx.restore();
  }

  /**
   * 낙하산 크기를 그림판에 맞춘다(k: 이번에 따라가는 몫, 1 이면 바로): 고리 위로 남은 높이(갓 꼭대기 = 줄 + 0.95·R)와 폭(갓 폭 2.4·R).
   * 위가 낮은 무대(방·거실)도, 마당에서 모니터 위 끝 가까이 들어 놓았을 때도 — 내려오며 자리가 나면 다시 커진다
   */
  function chuteFit(r, k) {
    const [x0, x1, y0] = paneBox(), rs = risers(), top = Math.min(rs[0][1], rs[1][1]);
    const fit = clamp(Math.min((top - y0 - 10 * S) / (r.len0 + 1.05 * r.R0), (x1 - x0 - 8 * S) / (2.4 * r.R0)), 0.3, 1);
    r.fit = r.fit == null ? fit : lerp(r.fit, fit, k);
    r.len = r.len0 * r.fit; r.R = r.R0 * r.fit;
  }
  /** 풍선 다발이 차지하는 상자 [x0, y0, x1, y1]: 줄 점들과, 풍선마다 매듭에서 줄 끝 쪽으로 선 물방울(가운데 둘레 원) */
  function balloonBox(bs, o = 1) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    for (const b of bs) {
      const R = b.rope, e = R[R.length - 1], q = R[R.length - 2], a = Math.atan2(e.x - q.x, -(e.y - q.y)), h = 1.45 * b.r * 1.1 * o * b.wob.x;
      for (const p of R) add(p.x, p.y, 0);
      if (!b.pop) add(e.x + Math.sin(a) * h, e.y - Math.cos(a) * h, h);
    }
    return [x0, y0, x1, y1];
  }

  /* 종이비행기(사용자 결정 2026-12-16 — 납작 다트): 뾰족한 코에서 뒤로 넓어지는 날개 두 장(먼 날개는 살짝 그늘, 가까운 날개는 흰 종이)과 그 밑에 접힌
     용골, 가운데 접힌 선. 흰 종이에 면 그늘만 — 밝은 바탕에서도 보이게 옅은 테두리. 포인트 색은 두 날개 끝의 가는 줄 */
  /** 비행기 접힌 선의 높이(몸 로컬): 엉덩이·어깨 높이 아래 — 접은 발이 그 위에 얹힌다 */
  const planeY = () => cat.legs.reduce((a, L) => a + L.hip[1], 0) / cat.legs.length + 16;
  const planeAt = () => L2W(4, planeY());
  const planeBox = (x, y, L) => [x - 0.56 * L, y - 0.23 * L, x + 0.56 * L, y + 0.23 * L];
  function drawPlane(x, y, rot, face, L, k, alpha = 1) {
    if (k <= 0.02 || alpha <= 0.01) return;
    const a = hex2rgb(accentNow()), col = (c, f = 1) => `rgba(${c.map(Math.round).join(",")},${f})`, edge = "rgba(104,94,128,0.42)";
    const N = [0.54 * L, 0], T = [-0.44 * L, 0], Nr = [-0.55 * L, 0.165 * L], Fr = [-0.52 * L, -0.21 * L], Kl = [-0.39 * L, 0.21 * L]; // 코 · 접힌 선 꼬리 · 가까운 날개 끝 · 먼 날개 끝 · 용골 밑
    const at = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
    const poly = (pts, fill) => { ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 0.9 * S; ctx.lineJoin = "round"; ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.fill(); ctx.stroke(); };
    const line = (p, q, c, w) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); };
    ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(face * k, k);
    poly([N, T, Fr], col([226, 221, 232]));   // 먼 날개: 살짝 그늘
    line(at(Fr, T, 0.04), at(Fr, N, 0.3), col(a, 0.85), 2.2 * S);
    poly([N, T, Kl], col([212, 206, 221]));   // 접힌 용골
    poly([N, T, Nr], col([253, 252, 249]));   // 가까운 날개: 흰 종이
    line(at(N, Nr, 0.06), at(T, Nr, 0.42), "rgba(104,94,128,0.2)", 0.8 * S); // 날개에 접었던 자국
    line(N, T, "rgba(104,94,128,0.62)", 1.3 * S); // 가운데 접힌 선
    line(at(Nr, T, 0.1), at(Nr, N, 0.3), col(a, 0.95), 3 * S); // 날개 끝 줄
    ctx.restore();
  }
  /** 타는 방울이 감싸야 할 고양이 둘레: 몸·머리·귀·다리·꼬리·털이 닿는 점들을 품는 원 — [가운데 x, y(고양이 자리에서 잰), 반지름] */
  function catCircle() {
    const c = cat, pts = [], see = (x, y, r = 0) => pts.push([x, y, r]);
    for (const [x, y] of bodyWorld()) see(x, y);
    for (const [lx, ly] of HEAD_PTS) see(...H2W(lx, ly));
    const sh = EAR_SHAPES[c.earShape];
    for (const [i, side] of [-1, 1].entries()) see(...earPoint(side, sh.tip[0], sh.tip[1], earAng(c.ears[i].x)));
    for (const L of c.legs) for (const [x, y, r] of legSamples(L)) see(x, y, r);
    const ts = tailSamples();
    for (const [x, y, r] of ts) see(x, y, r);
    if (c.fur !== "short") {
      let px = 0, py = 0;
      const at = (x, y) => { see(x, y); px = x; py = y; };
      const rec = { moveTo: at, lineTo: at, closePath() {}, quadraticCurveTo: (a, b, x, y) => { const u = 0.5; see(u * u * px + 2 * u * u * a + u * u * x, u * u * py + 2 * u * u * b + u * u * y); at(x, y); }, arc: (x, y, r) => see(x, y, r) };
      addBodyFur(rec); addHeadFur(rec);
      if (c.fur !== "short") { for (const L of c.legs) if (furryLeg(L)) longFurLeg(rec, L); longFurTail(rec, ts); }
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y, r] of pts) { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); }
    let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, far = 0, R = 0;
    const scan = () => { R = 0; for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - cx, pts[i][1] - cy) + pts[i][2]; if (d > R) { R = d; far = i; } } };
    for (let i = 1; i <= 10; i++) { scan(); cx += (pts[far][0] - cx) * (0.3 / i); cy += (pts[far][1] - cy) * (0.3 / i); }
    scan();
    return [cx - c.x, cy - c.y, R]; // 고양이 자리에서 잰 어긋남(날아도 늦지 않는다)
  }
  let rideTexKey = "", rideTexV = null;
  /** 타는 큰 방울 전용 막: 놀이 방울 막을 크게 늘리면 테두리가 두꺼워진다 — 가장자리 빛을 가늘게 따로 굽는다 */
  function rideBubbleTex() {
    const dk = darkBehind(), key = theme.accent + dk;
    if (rideTexKey === key) return rideTexV;
    const mk = (n) => { const cv = document.createElement("canvas"); cv.width = cv.height = n; return [cv, cv.getContext("2d")]; };
    const ac = hex2rgb(theme.accent).map(Math.round).join(","), cols = ["255,130,195", "255,222,110", "110,200,255", "178,135,255", ac];
    const N = 256, c = N / 2, r = c - 1, [film, g] = mk(N);
    [[-0.28, -0.22, 1.3, 0], [0.32, 0.12, 1.15, 2], [-0.04, 0.36, 1.0, 4]].forEach(([ox, oy, rr, k0], li) => {
      const gr = g.createRadialGradient(c + ox * r, c + oy * r, r * 0.04, c + ox * r, c + oy * r, r * rr);
      for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, `rgba(${cols[(i + k0) % 5]},1)`);
      g.globalAlpha = [1, 0.42, 0.3][li]; g.fillStyle = gr; g.fillRect(0, 0, N, N);
    });
    g.globalAlpha = 1; g.globalCompositeOperation = "destination-in";
    const m = g.createRadialGradient(c, c, 0, c, c, r), k = dk ? 1 : 1.2;
    for (const [at, a] of [[0, 0.07], [0.55, 0.09], [0.82, 0.17], [0.93, 0.32], [0.985, 0.62], [1, 0]]) m.addColorStop(at, `rgba(0,0,0,${Math.min(1, a * k)})`);
    g.fillStyle = m; g.fillRect(0, 0, N, N);
    const M = 384, cs = M / 2, rs = cs - 4, [shell, h] = mk(M);
    const glow = h.createRadialGradient(cs, cs, rs * 0.9, cs, cs, rs);
    glow.addColorStop(0, "rgba(255,255,255,0)"); glow.addColorStop(0.7, dk ? "rgba(255,255,255,0.2)" : `rgba(${ac},0.1)`); glow.addColorStop(1, "rgba(255,255,255,0)");
    h.fillStyle = glow; h.beginPath(); h.arc(cs, cs, rs, 0, TAU); h.fill();
    h.lineCap = "round";
    h.strokeStyle = dk ? "rgba(235,240,255,0.6)" : "rgba(128,140,214,0.6)"; h.lineWidth = 2.2; h.beginPath(); h.arc(cs, cs, rs - 1, 0, TAU); h.stroke();
    h.lineWidth = 2.6; // 테두리를 따라 무지갯빛이 잠깐씩
    [[0, 3.5, 4.5], [2, 5.4, 6.3], [1, 0.5, 1.3], [3, 1.9, 2.7], [4, 2.8, 3.3]].forEach(([i, a0, a1]) => { h.strokeStyle = `rgba(${cols[i]},0.75)`; h.beginPath(); h.arc(cs, cs, rs - 3.5, a0, a1); h.stroke(); });
    h.strokeStyle = "rgba(255,255,255,0.85)"; h.lineWidth = rs * 0.045; h.beginPath(); h.arc(cs, cs, rs * 0.82, Math.PI * 1.1, Math.PI * 1.38); h.stroke();
    h.fillStyle = "rgba(255,255,255,0.95)"; h.beginPath(); h.ellipse(cs - rs * 0.34, cs - rs * 0.6, rs * 0.11, rs * 0.055, -0.5, 0, TAU); h.fill();
    h.strokeStyle = "rgba(255,255,255,0.45)"; h.lineWidth = rs * 0.025; h.beginPath(); h.arc(cs, cs, rs * 0.85, Math.PI * 0.17, Math.PI * 0.3); h.stroke();
    h.fillStyle = "rgba(255,255,255,0.7)"; h.beginPath(); h.arc(cs + rs * 0.52, cs + rs * 0.55, rs * 0.032, 0, TAU); h.fill();
    rideTexKey = key;
    return (rideTexV = { film, shell, pad: M / 2 / rs });
  }
  function drawRideBubble(b) {
    const a = edgeFade(...bubbleBox(b)) * Math.min(1, b.t / 0.12), r = b.r;
    if (a <= 0 || r < 0.5) return;
    const calm = reduced.matches, wob = calm ? 0 : Math.sin(b.t * 5 + b.ph) * 0.02, T = rideBubbleTex(), q = bubbleGlint(b);
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(b.x, b.y); ctx.scale(1 + wob, 1 - wob);
    ctx.save(); ctx.globalAlpha *= 0.85; ctx.rotate(bubbleSpin(b)); ctx.drawImage(T.film, -r, -r, 2 * r, 2 * r); ctx.restore();
    if (!calm) { ctx.save(); ctx.globalAlpha *= 0.4; ctx.rotate(-b.ph - b.t * 0.8); ctx.scale(-1, 1); ctx.drawImage(T.film, -r, -r, 2 * r, 2 * r); ctx.restore(); }
    ctx.drawImage(T.shell, -r * T.pad, -r * T.pad, 2 * T.pad * r, 2 * T.pad * r);
    if (q > 0) drawStar(-r * 0.34, -r * 0.6, 13 * S * q, "#ffffff");
    ctx.restore();
  }
  const STAR_R = 58, STAR_FLAT = 0.55, STAR_SWING = 0.32, STAR_GROW = 0.3, STAR_TAIL = 0.34; // 타는 별 크기(S) · 눕힌 정도(발밑에 눕혀 탄다 — 세로 배율) · 지팡이를 드는 시간 · 별이 커지며 발밑으로 오는 시간 · 꼬리 길이(초)
  const ptcA = (k, a) => ptc(k).replace("rgb(", "rgba(").replace(")", `,${a})`);
  /* ----- 털실 줄 타기(사용자 결정 2026-12-16 — 멋있는 날기): 마당 창에 털실(포인트 색)을 휙 던져 걸고 진자처럼 흔들다 놓고, 다음 자리에 다시 걸며 건너간다.
     걸 길(fly-rig hookPath)이 있을 때만 고른다(can — 방·거실이거나 걸 데가 없으면 안 고른다). 흔드는 동안은 지나는 창 윗변에 내려앉지 않고(F.through — surfaceAt),
     마지막 자리에서 갈 곳으로 휙 던져진 뒤 여느 탈것처럼 내려앉는다. 놓은 줄은 감아 들인다.
     rig.mode: aim(겨눔 — 털실 쥔 앞발을 당긴다) → throw(앞발을 뻗어 쏜다, 실이 뻗어 나감) → hang(매달려 흔들며 당겨 들임) → air(놓고 나는 중 — 재주) → throw …
     → fling(갈 곳으로 휙) → free(여느 날기)
     스파이더맨처럼(사용자 확정 2026-12-21): 놓을 때 속도를 새로 정하지 않고 진자가 달리던 빠르기·방향 그대로 날아간다. 그러려면 놓는 자리에서 그 빠르기여야 하니,
     놓을 각·빠르기를 먼저 구해(swingAimFor) 매달린 동안 줄을 따라 밀어 그 힘을 채운다(맨 아래에서 가장 빠르다). 놓는 순간 뒤로 한 바퀴 재주(flip — 말았다 편다),
     펴면서 날던 그대로 다음 자리에 실을 쏘고, 실이 닿으면 그 자리의 거리가 줄 길이가 되어 날던 속도로 진자가 이어진다(팽팽해지는 덜컥은 털실이 조금 늘어나며 받는다 — give).
     허공에 걸지 않는다(사용자 2026-12-21: "줄을 허공에 걸지말고, 창 끝이나 모니터 벽에" · "창의 아래쪽 면을 먼저 타고 이동해서 올라가는"): 걸 자리는 창 윗모서리·창 아래쪽 면·
     창 옆면·모니터 천장뿐이고(hookPoints), 고양이 그림판 안에 걸린 것이 보이는 거리에서만 건다(inView — 멀리 걸어 줄 끝이 그림판 끝에서 옅어지던 긴 줄·화면 밖 위쪽에 걸던
     줄은 뺐다). 그래서 높은 창은 아래쪽 면에 걸어 그 밑에서 흔들며 옆 끝으로 가고, 옆면에 걸어 그 선을 좌우로 넘나들며 오른 뒤, 윗모서리에서 창 위로 넘어간다. 그렇게 이을
     길이 없으면 줄 타기를 안 고른다(다른 탈것). 곧장 당겨 오르지 않게(사용자: "어느정도 스윙이 있게 수직으로 올라가지 말고") 걸 자리가 한 줄로 서 있어도(옆면) 걸린 자리 밑을
     진자로 지나 반대쪽으로 차올라 놓는다. 진자로는 닿을 길이 없는 자리(좁은 창 위 등)만 마지막 수로 줄을 당겨 솟구친다(yank) ----- */
  const SWING = { aimT: 0.16, throwT: 0.13, min: 95, max: 250, push: 340, hold: 0.3, let: 2.6, reelT: 0.24, // 겨누는·쏘는 시간(초)·줄 길이(S)·(길이 없을 때) 흔들기 힘·놓기 전 최소·최대(초)·감아 들이는 시간
    zip: 0.28, zipV: 520, yank: 0.12, give: 0.04, drive: 1700, brake: 5000, vcap: 1080, vlike: 800, air: 0.4, flip: 0.34, flipMin: 0.2, // 당겨 들이는 시간 하한·빠르기(S/초) · 당겨 솟구치는 시간(초) · 팽팽해질 때 털실이 받아 주는 시간(초) · 줄을 따라 미는·늦추는 힘 상한(S/초²) · 맨 아래 빠르기 상한·바라는 값(S/초) · 놓고 다음 줄이 닿기까지 하한(초) · 재주 한 바퀴(초)·하한
    gap: 20, step: 70, ceil: 10, hops: 10, room: 280, kickZone: 6, kickT: 0.16 }; // 호 맨 아래와 바닥 사이(S) · 면 위에 걸 자리를 찍는 간격(S) · 천장에 거는 높이(S — 그림판 위 끝 안쪽이라 매듭이 보인다) · 한 번에 잇는 줄 수 상한 · 옆면에 걸려면 모니터 옆 끝에서 이만큼(S) 떨어져 있어야
  /** 창 아래쪽 면(보이는 구간): 호스트가 주면(setPerches 의 bottoms) 그것. 아직 안 주면 같은 창의 두 옆면이 같은 높이에서 끝나는 데를 이어 어림한다 —
   *  옆면은 보이는 구간이라 그 끝이 창 아래 끝이 아닐 수 있고(앞 창의 윗변일 수 있다), 사이가 가렸는지는 모른다 */
  function bottoms() {
    if (BOTS) return BOTS;
    const by = new Map(), out = [];
    for (const w of WALLS) { const a = by.get(w.win) || {}; if (!a[w.face] || w.y1 > a[w.face].y1) a[w.face] = w; by.set(w.win, a); }
    for (const [win, a] of by) if (a.left && a.right && a.right.x > a.left.x && Math.abs(a.left.y1 - a.right.y1) < 2 * S && a.left.y1 < BASE_Y - 4 * S) out.push({ id: `${win}:b`, win, x0: a.left.x, x1: a.right.x, y: a.left.y1 });
    return out;
  }
  /** 걸 수 있는 자리: 이 모니터의 창 윗변 양끝 모서리(캣휠 레일 빼고)·창 아래쪽 면·창 옆면·모니터 천장. 면은 step 간격으로 점을 찍는다.
   *  모니터 옆 끝·위 끝에 붙은 것은 뺀다(천장은 ceil 만큼 안쪽에). 아래쪽 면은 그 밑에 매달릴 높이가 남을 때만. kind 와 id 로 다시 찾는다(swingCheck) */
  function hookPoints() {
    const out = [], st = SWING.step * S, okx = (x) => x > 8 * S && x < W - 8 * S, lowest = BASE_Y - (standH() + 4 + SWING.gap + SWING.min * 0.5) * S;
    const along = (a, b, step = st) => { const n = Math.max(1, Math.round((b - a) / step)); return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
    for (const t of TOPS) if (!t.wheel && t.y > 40 * S) for (const [x, end] of [[t.x0, 0], [t.x1, 1]]) if (okx(x)) out.push({ x, y: t.y, id: t.id, end, kind: "top" });
    for (const b of bottoms()) if (b.y > 40 * S && b.y < lowest) for (const x of along(b.x0, b.x1)) if (okx(x)) out.push({ x, y: b.y, id: b.id, end: 0, kind: "bot" });
    // 옆면은 그 선을 좌우로 넘나들며 오르니 양옆에 흔들 자리가 있어야 한다(모니터 옆 끝 가까운 옆면에 걸면 벽에 막혀 못 흔든다 — 반대쪽 옆면으로 간다)
    for (const w of WALLS) if (w.x > SWING.room * S && w.x < W - SWING.room * S) { const y0 = Math.max(w.y0 + st * 0.5, 40 * S), y1 = Math.min(w.y1, lowest); if (y1 >= y0) for (const y of along(y0, y1)) out.push({ x: w.x, y, id: w.id, end: 0, kind: "side" }); }
    for (const x of along(40 * S, W - 40 * S, 90 * S)) out.push({ x, y: SWING.ceil * S, id: "ceil", end: 0, kind: "ceil", fin: 170 * S }); // fin: 천장에서는 옆으로 낮게만 던져진다 — 갈 창이 이보다 멀면 천장을 한 번 더
    // 모니터 좌우 벽(사용자 2026-12-21: 창 벽면이랑 모니터 타고타고): 벽 밑으로는 못 지나가니 벽 안쪽에서 걸려 벽으로 쓸어 들어가 벽을 차고 안쪽 위로 솟는다 — 벽과 그 안쪽을 지그재그로 오른다
    // (swingMove 의 벽 줄). hx = 벽에 닿는 몸 자리(걷는 몸의 여백), at = 차고 나와 다음 줄을 쏠 즈음의 자리(길을 이을 때). 매듭이 그림판 끝에 잘리지 않게 벽에서 조금 안쪽에 걸고,
    // 옆 모니터와 맞닿은 높이는 벽이 아니다(허공에 거는 셈 — 뺀다)
    if (lowest > 60 * S) for (const [x, hx, inw, id] of [[12 * S, 96 * S, 1, "wall:l"], [W - 12 * S, W - 96 * S, -1, "wall:r"]])
      for (const y of along(60 * S, lowest)) if (!monitorAt(inw > 0 ? -1 : W + 1, y)) out.push({ x, y, hx, at: [hx + inw * 150 * S, y + 95 * S], id, end: 0, kind: "wall" });
    return out;
  }
  /** 갈 곳 [x, y](flyGoal 과 같은 높이, 모니터 밖 집은 그 끝 너머) — 고르기 전에 길을 볼 때(flyGoal 은 모니터 끝을 연다) */
  function goalAt(g) {
    const t = g.top != null ? TOPS.find((o) => o.id === g.top) : null, h = (standH() + 22) * S;
    return t ? [clamp(g.x, t.x0, t.x1), t.y - h] : [clamp(g.x, -BEYOND * S, W + BEYOND * S), (g.fy ?? BASE_Y) - h];
  }
  /** 그 윗변에 설 자리가 있나: 모니터 위 끝(walls 의 천장)에 붙은 창 위에는 못 내려선다 */
  const roomOn = (t) => t.y - (standH() + 4) * S >= 56 * S;
  /** from 에서 갈 곳 g({ x, top })까지 걸 자리를 잇는 길(보이는 거리 안에서만 — fly-rig HOOK). 없으면 null: 줄 타기를 안 고른다.
   *  갈 곳이 창 위면 그 윗변 어디든 닿으면 된다(넓은 창의 가운데는 모서리에서 멀다 — 닿은 뒤 그 위를 따라간다) */
  function swingPlan(g, from = [cat.x, cat.y]) {
    const G = g && goalAt(g), t = g && g.top != null ? TOPS.find((o) => o.id === g.top) : null;
    if (!WORLD || !G || G[0] < 0 || G[0] > W || (t && !roomOn(t))) return null;
    // 창 면끼리(아래쪽 면·옆면·모서리·천장) 이어지면 그 길로, 안 이어질 때만 모니터 벽까지 쓴다(벽 줄은 흔들 폭이 좁다)
    const pts = hookPoints(), path = (list) => hookPath(from, G, list, S, SWING.hops, t ? [t.x0, t.x1] : null);
    return path(pts.filter((a) => a.kind !== "wall")) || path(pts);
  }
  const swingHand = () => cat.legs[NEAR_FRONT].footW;
  const swingAnchor = (r) => (r.path ? r.path[r.i] : null);
  /** 그림판 안(실이 잘리지 않게 끝에서 m 띄워) — 지금 그려진 그림판(그릴 때 쓴다) */
  const inPane = (x, y, m = 6 * S) => { const [x0, x1, y0, y1] = paneBox(); return x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m; };
  /** 걸린 것이 보이는 자리인가: 고양이를 따라오는 그림판(가운데 x, 위로 0.7)이 지금 몸 자리에 왔을 때 그 안(끝에서 m 띄워). 그리기와 따로 — 몸 자리로 바로 센다 */
  const inView = (x, y, m = 10 * S) => Math.abs(x - cat.x) < RW / 2 - m && x > m * 0.5 && x < W - m * 0.5 && y > Math.max(cat.y - RH * 0.7, 0) + m * 0.5 && y < cat.y + RH * 0.3 - m;
  /** 놓은 줄 끝: 묶였던 자리에서 손으로 감겨 들어온다 */
  const reelTip = (r, h) => { const k = smooth(r.reel.t / SWING.reelT); return [lerp(r.reel.x, h[0], k), lerp(r.reel.y, h[1], k), k]; };
  /** 뻗어 나가는 실 끝(쏜 뒤 throwT 동안 손 → 걸 자리, 처음에 빠르고 닿을 때 느리게). [x, y, 0..1] */
  const shotTip = (r, h, a) => { const k = 1 - (1 - clamp(r.mt / SWING.throwT, 0, 1)) ** 2; return [lerp(h[0], a.x, k), lerp(h[1], a.y, k), k]; };
  /** 공중 재주(놓는 순간부터 한 바퀴): 돈 각(라디안). 진자가 돌던 쪽(나아가는 쪽 기준 뒤로)으로 돌고, 끝은 꼭 한 바퀴(= 0)라 다 돌고 버려도 자세가 안 튄다.
   *  몸 기울기 스프링(c.ang)에 넣으면 풀려 버리니 데굴데굴(rollRot)처럼 더하는 자리(c.shakeRot)로 들어간다 */
  const flipAngle = (f) => f.s * TAU * lerp(f.t / f.T, smooth(f.t / f.T), 0.55);
  const flipRot = () => { const F = cat.fly, f = F && F.key === "swing" && F.phase !== "close" ? F.rig.flip : null; return f ? flipAngle(f) : 0; };
  /** 만 정도 0..1: 재주 앞머리에 말고 끝에서 편다(네 발을 배 밑으로, 몸을 짧게) */
  const swingTuck = (r) => { const f = r.flip; if (!f) return 0; const u = f.t / f.T; return smooth(u / 0.2) * (1 - smooth((u - 0.66) / 0.34)); };
  function swingThrow(r) { r.mode = "throw"; r.mt = 0; r.wait = 0; }
  function swingLet(r) { const a = swingAnchor(r); if (r.mode === "hang" && a) r.reel = { x: a.x, y: a.y, t: 0 }; }
  /** 줄 타기를 그만두고 여느 날기로(갈 곳으로 steer·내려앉기) */
  function swingFree(F) { swingLet(F.rig); F.rig.mode = "free"; F.through = false; }
  /** 걸린 자리를 다시 본다(창이 움직였거나 닫혔다·가려졌다): 그대로면 자리를 맞추고 true */
  function swingCheck(a) {
    const near = (v, w) => Math.abs(v - w) <= 30 * S;
    if (a.kind === "ceil" || a.kind === "wall") return true;
    if (a.kind === "bot") { const b = bottoms().find((o) => o.id === a.id); if (!b || !near(b.y, a.y) || a.x < b.x0 - 30 * S || a.x > b.x1 + 30 * S) return false; a.y = b.y; a.x = clamp(a.x, b.x0, b.x1); return true; }
    if (a.kind === "side") { const w = WALLS.find((o) => o.id === a.id); if (!w || !near(w.x, a.x) || a.y < w.y0 - 30 * S || a.y > w.y1 + 30 * S) return false; a.x = w.x; a.y = clamp(a.y, w.y0, w.y1); return true; }
    const t = TOPS.find((o) => o.id === a.id), x = t && (a.end ? t.x1 : t.x0);
    if (!t || !near(x, a.x) || !near(t.y, a.y)) return false;
    a.x = x; a.y = t.y; return true;
  }
  /**
   * 이 줄(걸린 자리 a, 처음 길이 len0)에서 놓아 보낼 계획: 줄 길이 L 로 당겨 들이고 dir 쪽으로 흔들다 각 ph(바로 밑 0)에서 진자 빠르기 v 그대로 놓으면 T 초 뒤 tgt 를 지난다.
   * tgt = 마지막이면 갈 곳. 다음 걸 자리가 있으면 그 줄이 팽팽해질 자리 — 다음 자리가 옆으로 떨어져 있으면 그 밑, 오던 쪽으로 물러난 곳(큰 호로 이어진다). 거의 바로 위면
   * (옆면을 오를 때) 그 선을 넘어 반대쪽 옆으로 넉넉히 간 곳: 거기서 다음 줄에 걸려 되돌아오며 흔든다(좌우로 넘나든다). 맨 아래 빠르기 vb 가 바라는 값(vlike)에
   * 가장 가까운 것을 고른다(상한 vcap). 그렇게 닿을 길이 없으면 null — 그때는 줄을 당겨 솟구친다(yank)
   */
  function swingAimFor(F, G, a, dir, len0) {
    const r = F.rig, g = GRAV * S, last = r.i >= r.path.length - 1, n = last ? null : r.path[r.i + 1];
    const clear = BASE_Y - (standH() + 4) * S - a.y - SWING.gap * S, top = (F.why === "up" ? 70 : 100) * S, floor = BASE_Y - (standH() + 4 + SWING.gap) * S;
    const Ls = [...new Set([180, 140, 110, SWING.min].map((v) => Math.min(v * S, len0, Math.max(clear, 40 * S))))];
    const over = !last && Math.abs(n.x - a.x) <= 60 * S; // 다음 자리가 거의 바로 위: 그 선을 넘어가 걸린다
    const inw = n && n.kind === "wall" ? Math.sign(W / 2 - n.x) : 0; // 다음 자리가 모니터 벽: 벽 안쪽 밑에서 걸려 벽 쪽으로 쓸어 들어간다
    const tgts = last ? [[clamp(G[0], a.x - 220 * S, a.x + 220 * S), G[1]]] // 갈 곳이 옆으로 멀면 닿을 만한 데까지만 겨눈다(나머지는 여느 날기가 마저 간다)
      : inw ? [[190, 135], [185, 170], [150, 150], [185, 200], [120, 150], [185, 235]].map(([ox, oy]) => [n.hx + inw * ox * S, Math.min(n.y + oy * S, floor)])
      : (over ? [[0.92, 240], [0.8, 220], [0.95, 200], [0.7, 240]] : [[0.8, 150], [0.55, 150], [0.3, 140], [0.8, 110], [0.3, 110]])
        .map(([p0, lc]) => [n.x + (over ? dir : -dir) * Math.sin(p0) * lc * S, Math.min(n.y + Math.cos(p0) * lc * S, floor)]);
    const tmin = last ? 0.3 : SWING.air;
    for (const tgt of tgts) { // 앞쪽 후보(더 큰 호로 이어지는 자리)가 되면 그걸로
      let best = null;
      for (const L of Ls) for (let ph = 0.45; ph <= 1.3 + 1e-6; ph += 0.05) {
        const px = a.x + dir * Math.sin(ph) * L, py = a.y + Math.cos(ph) * L, s = aimShot(px, py, dir * Math.cos(ph), -Math.sin(ph), tgt[0], tgt[1], g);
        if (!s || s[1] < tmin || s[1] > 1.2 || py - (s[0] * Math.sin(ph)) ** 2 / (2 * g) < top) continue; // 너무 짧게·길게 난다 · 꼭대기가 모니터 위 끝에 닿는다
        const vb = Math.sqrt(s[0] * s[0] + 2 * g * L * (1 - Math.cos(ph)));
        if (vb > SWING.vcap * S) continue;
        // 고르기: 맨 아래 빠르기가 바라는 값에 가까운 것. 마지막(갈 곳으로)은 닿을 때 느린 것이 먼저다 — 좁은 창 위에도 얹히게(가파르게 올라 꼭대기 즈음에 닿는다)
        const off = Math.abs(vb - SWING.vlike * S) * (last ? 0.3 : 1) + (last ? Math.hypot(s[0] * Math.cos(ph), g * s[1] - s[0] * Math.sin(ph)) : 0);
        if (!best || off < best.off) best = { L, ph, v: s[0], T: s[1], vb, py, tgt, tmin, off };
      }
      if (best) return best;
    }
    return null;
  }
  /** 닿을 길이 없을 때 던져 올릴 포물선: 다음 걸 자리 밑(매달릴 자리)으로, 마지막이면 갈 곳으로. [vx, vy, 걸리는 시간] */
  function swingLob(F, G) {
    const r = F.rig, c = cat, last = r.i >= r.path.length - 1, n = !last && r.path[r.i + 1];
    const T = last ? G : n.kind === "wall" ? [n.hx + Math.sign(W / 2 - n.x) * 190 * S, n.y + 135 * S] : [n.x, n.y + HOOK.hang * S]; // 벽은 그 안쪽 밑으로(벽으로 쓸어 들어갈 자리를 남긴다)
    return lob(c.x, c.y, T[0], T[1], GRAV * S, last ? clamp(G[1] - 62 * S, 6 * S, 46 * S) : 26 * S); // 마지막 꼭대기는 천장(walls 의 56) 밑
  }
  /**
   * 매달린 채 놓는다 — 지금 속도 그대로. shot = { v, T }: 달리던 방향 그대로 빠르기만 v 로 맞춰(거의 같다) T 초 뒤 겨눈 자리에 닿는다.
   * 놓는 순간 한 바퀴 재주를 돌고(다 돌 시간이 될 때만), 다음 걸 자리가 있으면 재주가 끝날 즈음 실을 쏜다(air)
   */
  function swingRelease(F, G, shot) {
    const r = F.rig, c = cat, last = r.i >= r.path.length - 1, sp = Math.hypot(c.vx, c.vy) || 1, tt = shot.T;
    c.vx *= shot.v / sp; c.vy *= shot.v / sp;
    swingLet(r);
    r.p = [c.x, c.y]; r.T = tt; r.plan = null; r.yank = null; c.stretch.v += 1.2;
    const fromWall = !last && (r.path[r.i] || {}).kind === "wall"; // 벽을 차고 나올 땐 벽을 본 채 뒤로 재주를 돈다(줄마다 두 번 돌아서면 몸이 납작하게 뒤집혀 보인다)
    if (Math.abs(c.vx) > 120 * S && !fromWall) c.face = Math.sign(c.vx); // 거의 위로 솟을 땐 돌아서지 않는다
    r.face = c.face; // 나는 동안 보는 쪽(갈 곳 위를 지나쳐도 재주 도중에 돌아서지 않게)
    const room = last ? tt * 0.7 : tt - SWING.throwT + 0.03; // 재주를 돌 시간(다음 실은 몸을 펴며 쏜다)
    r.flip = !reduced.matches && room >= SWING.flipMin ? { t: 0, T: Math.min(SWING.flip, room), s: -(Math.sign(c.vx) || c.face) } : null;
    if (last) { r.mode = "fling"; r.mt = 0; return; }
    // 다음 줄에서 흔들 쪽(swingHook 과 같은 셈 — 걸릴 자리는 겨눈 자리로 미리 안다): 그쪽으로는 재주 도중에 돌아선다(걸린 뒤에 돌면 당겨지는 몸이 납작하게 뒤집혀 보인다)
    const n = r.path[r.i + 1], nn = r.path[r.i + 2], tx = nn ? nn.x : G[0];
    r.turn = n.kind === "wall" ? Math.sign(n.x - n.hx) : Math.abs(tx - n.x) > 60 * S ? Math.sign(tx - n.x) : shot.tgt ? Math.sign(n.x - shot.tgt[0]) : 0;
    r.i++; r.mode = "air"; r.mt = 0; r.shotAt = Math.max(tt - SWING.throwT, r.flip ? r.flip.T * 0.8 : 0);
  }
  /** 실이 걸 자리에 닿았다: 지금 거리가 줄 길이(그대로 팽팽해진다 — 자르지 않는다). 바닥에 안 닿게, 놓아 보낼 계획이 있으면 그 길이로 당겨 들인다 */
  function swingHook(F, G, a, dt) {
    const r = F.rig, c = cat, d = Math.hypot(c.x - a.x, c.y - a.y), last = r.i >= r.path.length - 1, tx = last ? G[0] : r.path[r.i + 1].x;
    r.len = r.len0 = Math.max(d, 20 * S);
    // 흔들 쪽: 다음 걸 자리(마지막이면 갈 곳)가 옆에 있으면 그쪽. 거의 바로 위면 걸린 자리 밑을 지나 반대쪽으로 — 진자가 가는 쪽(몸이 있는 쪽의 반대)
    r.dir = Math.abs(tx - a.x) > 60 * S ? Math.sign(tx - a.x) : Math.sign(a.x - c.x) || Math.sign(G[0] - a.x) || c.face;
    const clear = BASE_Y - (standH() + 4) * S - a.y - SWING.gap * S; // 호 맨 아래가 바닥 위에 오는 길이
    r.plan = a.kind === "wall" ? null : swingAimFor(F, G, a, r.dir, r.len0);
    r.lenTo = r.plan ? r.plan.L : Math.max(Math.min(SWING.min * S, r.len0), Math.min(r.len0, clear, 140 * S));
    r.yankT = SWING.yank;
    if (a.kind === "wall") { r.dir = Math.sign(a.x - a.hx) || 1; r.lenTo = r.len0 * 0.68; } // 모니터 벽: 줄을 당기며 벽 쪽으로 쓸어 들어간다
    r.zip = Math.max(SWING.zip, (r.len0 - r.lenTo) / (SWING.zipV * S)); // 멀수록 오래(빠르기 상한)
    if (!r.p) r.p = [c.x - c.vx * dt, c.y - c.vy * dt];
    r.give = Math.max(0, (c.vx * (c.x - a.x) + c.vy * (c.y - a.y)) / (d || 1)); // 걸린 자리에서 멀어지던 빠르기: 털실이 그만큼 늘어나며 받아 준다(한 걸음에 뚝 서지 않게)
    r.len0 += r.give * dt; r.len = r.len0; // 이번 걸음에 더 멀어질 만큼(줄 길이는 이 걸음을 옮기기 전의 거리로 쟀다)
    r.mode = "hang"; r.mt = 0; r.want = null; r.bump = 0; r.yank = null; r.out = 0; c.stretch.v += 1.4; c.ears.forEach((e) => (e.v += 2)); // 줄이 팽팽해지는 덜컥
  }
  /** 몸 움직임: 매달린 동안은 진자(stepHang), 놓은 뒤는 포물선 — steer 대신 지난 자리(r.p)에서 속도를 읽는다(벽에 막힌 것까지) */
  function swingMove(F, dt) {
    const r = F.rig, c = cat, g = GRAV * S;
    if (r.mode === "free") { swingAgain(F, dt); return; }
    const G = flyGoal(F);
    if (!G || F.goal !== r.goal || F.t > 14) { swingFree(F); return; } // 갈 곳이 바뀌었다(모니터 안으로 — landHere)·너무 오래: 여느 날기로
    r.mt += dt;
    if (r.p && r.mode !== "hang") { const vx = (c.x - r.p[0]) / dt, vy = (c.y - r.p[1]) / dt + g * dt; r.p = [c.x, c.y]; c.vx = vx; c.vy = vy; if (r.face) c.face = r.face; }
    const a = swingAnchor(r);
    if (r.mode === "air") { // 놓고 나는 중: 재주 도중에 다음 줄 쪽으로 돌아서고, 재주가 끝날 즈음(몸을 펴며) 다음 자리에 실을 쏜다
      if (r.turn && r.mt > r.shotAt * 0.45) c.face = r.face = r.turn;
      if (r.mt >= r.shotAt) swingThrow(r);
      return;
    }
    if (r.mode === "aim" || r.mode === "throw") {
      if (r.mode === "aim") { if (F.t < (F.why === "back" ? 0.24 : SWING.aimT)) return; swingThrow(r); }
      // 걸 자리가 아직 안 보인다(그림판 밖): 실은 손에 쥔 채 다가간다 — 허공으로는 안 쏜다. 첫 줄은 좀 기다리고, 날면서 쏘는 줄은 잠깐만 보고 여느 날기로
      if (!inView(a.x, a.y)) { r.mt = 0; if ((r.wait += dt) > (r.p ? 0.3 : 1.2)) swingFree(F); return; }
      if (r.mt < SWING.throwT) return;
      if (!swingCheck(a)) { const p = swingPlan(F.goal); if (p) { r.path = p; r.i = 0; swingThrow(r); } else swingFree(F); return; }
      swingHook(F, G, a, dt);
      return;
    }
    if (r.mode === "hang") {
      c.vx = (c.x - r.p[0]) / dt; c.vy = (c.y - r.p[1]) / dt; // 실제로 움직인 속도(여느 날기의 steer 가 건드린 값 말고)
      const dir = r.dir, dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 1, sp = Math.hypot(c.vx, c.vy);
      const vt = (c.vx * dy - c.vy * dx) / d, ang = Math.atan2(dx * dir, dy); // 줄과 직각 빠르기(밑에서 오른쪽 +) · 줄이 선 각(바로 밑 0, 흔들 쪽 +)
      if (r.yank != null) { // 줄을 확 당겨 솟구친다(진자로는 못 닿는 자리의 마지막 수): 달리던 속도에서 던져 올릴 속도로 SWING.yank 초에 걸쳐 넘어가고 놓는다
        r.yank += dt;
        const [lx, ly, lt] = swingLob(F, G), k = smooth(r.yank / r.yankT);
        c.vx = lerp(r.yv[0], lx, k); c.vy = lerp(r.yv[1], ly, k);
        if (k < 1) { const px = c.x + c.vx * dt - a.x, py = c.y + c.vy * dt - a.y, m = Math.max(d, r.len) / (Math.hypot(px, py) || 1); if (m < 1) { const q = smooth((k - 0.6) / 0.4); c.vx = lerp((a.x + px * m - c.x) / dt, c.vx, q); c.vy = lerp((a.y + py * m - c.y) / dt, c.vy, q); } } // 줄은 안 늘어난다: 줄 길이 안에서 휘어 솟다가 놓을 즈음 던져 올릴 속도로 풀린다
        r.p = [c.x, c.y]; r.want = null;
        if (a.kind === "wall") c.face = dir; // 벽을 차는 동안은 벽을 본다
        r.len = Math.max(20 * S, Math.min(r.len, d)); // 당긴 만큼 줄이 짧아진다(다시 늘어나지 않는다)
        if (r.yank >= r.yankT) swingRelease(F, G, { v: Math.hypot(lx, ly), T: lt });
        return;
      }
      const yank = () => { r.yank = 0; r.yv = [c.vx, c.vy]; c.stretch.v += 1.6; }; // 당기는 순간 몸이 쭉(yv = 당기기 시작할 때의 속도)
      if (!inView(a.x, a.y, 4 * S)) { if ((r.out += dt) > 0.2) { swingFree(F); return; } } else r.out = 0; // 걸린 자리가 그림판 밖으로 나갔다(창이 옮겨졌다 등): 줄 끝이 허공에서 옅어진 채 매달려 있지 않는다
      if (r.want != null && Math.abs(c.x - r.want) > 1.5 * S) r.bump = (r.bump || 0) + 1; // 가려던 자리에 못 갔다(모니터 끝 벽)
      if (r.plan && (r.bump > 2 || r.mt > r.zip + 1.5)) r.plan = null; // 벽에 막혀 힘이 안 모인다·너무 오래 못 놓는다: 겨누기를 그만두고 당겨 솟구친다
      if (a.kind === "wall") { // 모니터 벽에 건 줄: 진자로 벽까지 쓸어 들어가 발이 닿으면 벽을 차고 안쪽 위로 솟는다(yank 와 같은 길 — 속도를 kickT 초에 걸쳐 넘긴다, 한 걸음에 안 튄다)
        const near = Math.abs(c.x - a.hx) <= SWING.kickZone * S + Math.max(0, c.vx * dir) * SWING.kickT * 0.5 || (c.x - a.hx) * dir > 0; // 빠르게 들어올수록 일찍 발을 뻗어 받는다(벽에 부딪혀 뚝 서지 않게)
        if ((near && r.mt > 0.1) || r.mt > 1.4) { yank(); r.yankT = SWING.kickT; c.face = dir; c.ears.forEach((e) => (e.v += 2)); return; }
        if (r.give > 1) { r.len0 += r.give * dt; r.give *= Math.exp(-dt / SWING.give); }
        r.len = lerp(r.len0, r.lenTo, smooth(r.mt / r.zip));
        let [wx, wy] = stepHang(c.x, c.y, r.p[0], r.p[1], a.x, a.y, r.len, dt, g, dir * SWING.drive * S, 0.15);
        wx = dir < 0 ? Math.max(wx, a.hx) : Math.min(wx, a.hx); // 벽은 못 뚫는다
        r.p = [c.x, c.y]; r.want = null; c.vx = (wx - c.x) / dt; c.vy = (Math.min(wy, BASE_Y - (standH() + 4) * S) - c.y) / dt; c.face = dir;
        return;
      }
      const P = r.plan;
      let aim = null; // 지금 달리는 방향 그대로 겨눈 자리에 닿는 빠르기 [v, T](다 당겨 들였고 앞으로 차오르는 중에만 본다)
      if (P && (r.mt > r.zip + 0.05 || r.len <= r.lenTo + S) && vt * dir > 0 && c.vy < 0 && ang > 0.3 && sp > 120 * S) {
        const s = aimShot(c.x, c.y, c.vx / sp, c.vy / sp, P.tgt[0], P.tgt[1], g);
        if (s && s[1] >= P.tmin * 0.9 && s[1] < 1.3) aim = s;
        if (aim && Math.abs(aim[0] / sp - 1) < 0.12) { swingRelease(F, G, { v: aim[0], T: aim[1], tgt: P.tgt }); return; } // 놓는다: 달리던 그대로(빠르기는 12% 안에서만 맞춘다)
      }
      if (!P && r.mt > Math.max(r.zip, SWING.hold)) { yank(); return; } // 진자로 닿을 길이 없다: 흔들며 기다리지 않고 조금 당겨 오른 뒤 솟구친다
      if (ang > 1.32 && vt * dir > 300 * S) { yank(); return; } // 놓을 때를 놓친 채 앞으로 끝까지 차올랐다: 최대 각에 부딪혀 뚝 서지 않고 달리던 그대로 솟구친다
      if (r.mt > SWING.let) { yank(); return; } // 오래 걸리면 그냥 당겨 솟구친다
      if (r.give > 1) { r.len0 += r.give * dt; r.give *= Math.exp(-dt / SWING.give); } // 팽팽해지는 덜컥: 털실이 조금 늘어나며 멀어지던 빠르기를 몇 걸음에 걸쳐 받는다
      r.len = lerp(r.len0, r.lenTo, smooth(r.mt / r.zip)); // 당겨 들인다(처음·끝을 천천히 — 몸이 튀지 않게)
      let push = dir * SWING.push * S;
      if (P) { // 놓을 자리에서 겨눈 빠르기가 되게 줄을 따라 민다(힘이 넘치면 늦춘다): 모자란 힘 = 놓을 자리의 운동·위치 에너지 − 지금
        let need = ((P.v * P.v) / 2 - g * P.py - ((vt * vt) / 2 - g * c.y)) / (0.1 * Math.max(Math.abs(vt), 160 * S)); // 줄 따라 달리는 빠르기만 센다(당겨 들이는 빠르기는 줄이 정한다)
        if (aim) need = (aim[0] - sp) / 0.05; // 놓을 수 있는 자리에 왔다: 지금 방향으로 닿는 빠르기에 바로 맞춘다(지나쳐 한 번 더 흔들지 않게)
        if (ang < -0.7 && vt * dir < 0) need = Math.min(need, 0); // 뒤로 높이 젖혀지는 중엔 힘을 안 보탠다(앞으로 올 때 민다)
        push = (Math.abs(vt) > 30 * S ? Math.sign(vt) : dir) * clamp(need, -SWING.brake * S, SWING.drive * S);
      }
      { // 최대 각 앞에서 미리 늦춘다(아래 한계에 부딪혀 뚝 서지 않게). 뒤로 젖혀질 땐 더 일찍 — 너무 높이 되올라 갔다 오지 않는다
        const [e0, e1] = ang < 0 ? [0.7, 0.95] : [1.27, 1.39];
        if (Math.abs(ang) > e0 && vt * dir * ang > 0) push = lerp(push, -Math.sign(vt) * 7000 * S, smooth((Math.abs(ang) - e0) / (e1 - e0)));
      }
      let [nx, ny] = stepHang(c.x, c.y, r.p[0], r.p[1], a.x, a.y, r.len, dt, g, push, P ? 0.15 : 0.4);
      if (vt * dir * ang > 0 && (ang < -0.8 || ang > 1.22)) { // 너무 높이 젖혀진다: 몇 걸음에 걸쳐 가라앉힌다(최대 각에 부딪혀 뚝 서지 않게)
        const q = Math.exp(-dt * 40 * smooth(ang < 0 ? (-ang - 0.8) / 0.4 : (ang - 1.22) / 0.16));
        nx = c.x + (nx - c.x) * q; ny = c.y + (ny - c.y) * q;
      }
      { // 최대 각 안(진자가 터지지 않게)
        const ex = nx - a.x, ey = ny - a.y, el = Math.hypot(ex, ey) || 1, an = Math.atan2(ex, ey), lim = 1.4;
        if (Math.abs(an) > lim) { const sg = Math.sign(an); nx = a.x + sg * Math.sin(lim) * el; ny = a.y + Math.cos(lim) * el; }
      }
      r.p = [c.x, c.y]; r.want = nx; c.vx = (nx - c.x) / dt; c.vy = (ny - c.y) / dt; c.face = dir;
      c.vy = Math.min(c.vy, Math.max(0, BASE_Y - (standH() + 4) * S - c.y) * 14); // 바닥 가까이로 낮게 지나는 첫 줄: 바닥에 부딪혀 뚝 서지 않고 스치듯 눕는다
      return;
    }
    // fling(마지막 줄을 놓고 갈 곳으로): 갈 창 위로 다 솟았거나 갈 곳 가까이 내려오면 내려앉기에 넘긴다. 창 위면 달리던 빠르기로 설 만한 자리로 내려설 곳을 옮긴다(지나쳤다 되돌아오지 않게)
    const T = F.goal.top != null ? TOPS.find((o) => o.id === F.goal.top) : null, above = !!T && c.y < G[1] + 10 * S;
    if (r.mt > r.T * 0.8 || (above && c.vy > -60 * S) || (Math.abs(c.x - G[0]) < 40 * S && c.vy > 0 && c.y > G[1] - 50 * S)) {
      if (above) { const m = Math.min((PERCH_M + 6) * S, (T.x1 - T.x0) / 2); F.goal = { ...F.goal, x: clamp(c.x + (c.vx * Math.abs(c.vx)) / (2 * 700 * S), T.x0 + m, T.x1 - m) }; }
      swingFree(F);
    }
  }
  /** 여느 날기로 날다가도 갈 곳이 멀고(모니터를 건넜다 등) 걸 길이 다시 생기면 또 건다 */
  function swingAgain(F, dt) {
    const r = F.rig, c = cat;
    if (F.phase !== "go" || F.settle || F.t > 12 || (r.replan -= dt) > 0) return;
    r.replan = 0.5;
    const G = flyGoal(F), p = G && Math.hypot(G[0] - c.x, G[1] - c.y) > 320 * S ? swingPlan(F.goal) : null;
    if (!p) return;
    r.path = p; r.i = 0; r.face = null; r.goal = F.goal; r.p = [c.x - c.vx * dt, c.y - c.vy * dt]; F.through = true; swingThrow(r);
  }
  function swingStep(F, dt) {
    const r = F.rig;
    r.o = flyOpen(F);
    if (r.reel && (r.reel.t += dt) > SWING.reelT) r.reel = null;
    if (r.flip && (r.flip.t += dt) >= r.flip.T) r.flip = null; // 한 바퀴 다 돌았다(각 = 한 바퀴 = 0)
    if (F.phase === "close" && r.mode !== "free") swingFree(F); // 내려앉았다(잡혔다): 줄을 감아 들인다
  }
  /** 털실 한 가닥(포인트 색, 꼬인 결): a → b, 가운데가 sag 만큼 처진다 */
  function yarnLine(a, b, sag = 0) {
    ctx.save(); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag, b[0], b[1]);
    ctx.strokeStyle = ptc(-0.1); ctx.lineWidth = 2.1 * S; ctx.stroke();
    ctx.strokeStyle = ptc(0.42); ctx.lineWidth = 0.8 * S; ctx.setLineDash([2 * S, 3 * S]); ctx.stroke(); // 꼬인 결
    ctx.restore();
  }
  /** 손 h → 줄 끝 b 가 그림판(8S 안쪽)을 나가면 나가는 점, 안이면 null */
  function ropeEnd(h, b) {
    const [x0, x1, y0, y1] = paneBox(), m = 8 * S, dx = b[0] - h[0], dy = b[1] - h[1];
    if (b[0] > x0 + m && b[0] < x1 - m && b[1] > y0 + m && b[1] < y1 - m) return null;
    let t = 1;
    if (dx > 0) t = Math.min(t, (x1 - m - h[0]) / dx); else if (dx < 0) t = Math.min(t, (x0 + m - h[0]) / dx);
    if (dy > 0) t = Math.min(t, (y1 - m - h[1]) / dy); else if (dy < 0) t = Math.min(t, (y0 + m - h[1]) / dy);
    t = clamp(t, 0, 1);
    return [h[0] + dx * t, h[1] + dy * t];
  }
  /** 그림판 밖으로 나가는 줄: 끝 앞에서 옅어지며 사라진다(잘린 채 보이지 않게). 화면 밖에 걸린 긴 줄 */
  function fadeRope(h, e) {
    ctx.save(); ctx.lineCap = "round";
    for (const [k, w, dash] of [[-0.1, 2.1, null], [0.42, 0.8, [2 * S, 3 * S]]]) {
      const gr = ctx.createLinearGradient(h[0], h[1], e[0], e[1]);
      gr.addColorStop(0, ptcA(k, 1)); gr.addColorStop(0.55, ptcA(k, 1)); gr.addColorStop(1, ptcA(k, 0));
      ctx.strokeStyle = gr; ctx.lineWidth = w * S; ctx.setLineDash(dash || []);
      ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
    }
    ctx.restore();
  }
  const yarnKnot = (x, y, r = 2.6 * S) => { ctx.save(); ctx.strokeStyle = ptc(-0.1); ctx.lineWidth = 1.6 * S; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); ctx.restore(); };
  function drawSwing(F, layer) {
    const r = F.rig, h = swingHand(), a = swingAnchor(r);
    if (layer === "back") { // 줄은 고양이 뒤(쥔 앞발이 그 위)
      if (r.mode === "hang" && a) { const e = ropeEnd(h, [a.x, a.y]); if (e) fadeRope(h, e); else { yarnLine(h, [a.x, a.y], Math.min(30 * S, Math.max(0, r.len - Math.hypot(a.x - h[0], a.y - h[1])) * 0.6)); yarnKnot(a.x, a.y + 0.5 * S); } } // 모서리에 감은 매듭
      else if (r.mode === "throw" && a && r.mt > 0) { // 뻗어 나가는 실: 끝 고리가 모서리로 휙(살짝 위로 휜다)
        const tip = shotTip(r, h, a), k = tip[2];
        const e = ropeEnd(h, tip); if (e) fadeRope(h, e); else { yarnLine(h, tip, -Math.sin(Math.PI * k) * 10 * S); yarnKnot(tip[0], tip[1]); }
      }
      if (r.reel) { const [x, y, k] = reelTip(r, h); if (k < 0.98) { const e = ropeEnd(h, [x, y]); if (e) fadeRope(h, e); else yarnLine(h, [x, y], Math.sin(k * 9) * 8 * S * (1 - k)); } } // 놓은 줄: 출렁이며 감겨 들어온다
      return;
    }
    const o = clamp(r.o ?? 0, 0, 1);
    if (layer === "front" && o > 0.03) paintYarnBall(h[0] + cat.face * 2 * S, h[1] - 3 * S, 5 * S * o, F.t * 3, ptc(0)); // 앞발에 쥔 털실 뭉치(실이 여기서 풀린다)
  }

  /* ----- 로켓 부츠 + 망토(사용자 결정 2026-12-16 — 멋있는 날기): 뒷발에 작은 로켓 부츠(포인트 색)를 신고 발바닥으로 뿜으며, 목덜미에 맨 망토(포인트 색
     계열)를 휘날리고 앞발 하나를 앞으로 쭉 뻗은 채 몸을 곧게 펴고 난다(제트팩은 등에 멘 통이 꼬리 쪽으로 뿜고 몸이 들썩인다). 망토는 점 사슬(stepRope) —
     매듭에서 늘어져 날아가는 반대쪽으로 날린다. 내려앉으면 부츠·망토가 쏙 ----- */
  const CAPE = { n: 8, seg: 7.5, x: 12 }; // 망토 점 수·마디(S)·매는 자리(몸 로컬 x — 목덜미 쪽 등선)
  const capeTie = () => onBody(CAPE.x, backY(CAPE.x) + 1.5);
  const HIND = [0, 2]; // 먼 뒷발·가까운 뒷발(LEG_DEFS 순서)
  /** 부츠 밑창(뿜는 곳)과 뿜는 쪽(무릎 → 발 방향) */
  function bootSole(L, o = 1) {
    const f = L.footW, k = L.knee, d = Math.hypot(f[0] - k[0], f[1] - k[1]) || 1, ux = (f[0] - k[0]) / d, uy = (f[1] - k[1]) / d;
    return { x: f[0] + ux * 9 * S * o, y: f[1] + uy * 9 * S * o, ux, uy };
  }
  function drawCape(F) {
    const r = F.rig, o = clamp(r.o ?? 0, 0, 1), P = r.cape, n = P.length;
    if (o < 0.03) return;
    const L = [], R = [];
    for (let i = 0; i < n; i++) { // 매듭에서 끝으로 넓어지는 띠, 물결이 끝으로 갈수록 크게 지나간다
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
      const u = i / (n - 1), w = lerp(3.5, 12, u) * S * o, wave = reduced.matches ? 0 : Math.sin(time * 11 - i * 0.9) * 2.4 * S * u * o;
      L.push([P[i].x + nx * (w + wave), P[i].y + ny * (w + wave)]); R.push([P[i].x - nx * (w - wave), P[i].y - ny * (w - wave)]);
    }
    const path = new Path2D(), e0 = L[n - 1], e1 = R[n - 1], tx = P[n - 1].x - P[n - 2].x, ty = P[n - 1].y - P[n - 2].y, tl = Math.hypot(tx, ty) || 1;
    path.moveTo(L[0][0], L[0][1]);
    for (let i = 1; i < n; i++) path.lineTo(L[i][0], L[i][1]);
    for (let k = 1; k <= 3; k++) { const m = (k - 0.5) / 3, q = k / 3; path.quadraticCurveTo(lerp(e0[0], e1[0], m) + (tx / tl) * 3.5 * S * o, lerp(e0[1], e1[1], m) + (ty / tl) * 3.5 * S * o, lerp(e0[0], e1[0], q), lerp(e0[1], e1[1], q)); } // 끝단: 물결 셋
    for (let i = n - 2; i >= 0; i--) path.lineTo(R[i][0], R[i][1]);
    path.closePath();
    const g = ctx.createLinearGradient(P[0].x, P[0].y, P[n - 1].x, P[n - 1].y);
    g.addColorStop(0, ptc(-0.32)); g.addColorStop(1, ptc(-0.02));
    ctx.save(); ctx.shadowColor = "rgba(40, 28, 48, 0.25)"; ctx.shadowBlur = 4 * DPR; ctx.shadowOffsetY = 0.8 * DPR; ctx.fillStyle = g; ctx.fill(path); ctx.restore();
    ctx.save(); ctx.clip(path); // 안감: 펄럭일 때 비치는 한쪽 가장자리(밝게)
    ctx.strokeStyle = ptc(0.32); ctx.lineWidth = 3.2 * S * o; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(L[1][0], L[1][1]); for (const q of L.slice(2)) ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.fillStyle = ptc(0.5); ctx.strokeStyle = ptc(-0.4); ctx.lineWidth = S; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, 2.8 * S * o, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore(); // 매듭(목덜미)
  }
  function drawBoots(F) {
    const r = F.rig, o = clamp(r.o ?? 0, 0, 1.1), c = cat;
    if (o < 0.03) return;
    for (const i of HIND) { // 먼 발 먼저(짙게)
      const L = c.legs[i], f = L.footW, s = bootSole(L, o), { ux, uy } = s, ang = Math.atan2(uy, ux), wd = 5.6 * S * o, len = 12 * S * o;
      const A = [f[0] - ux * len * 0.7, f[1] - uy * len * 0.7], B = [f[0] + ux * len * 0.3, f[1] + uy * len * 0.3], p = new Path2D(); // 발목에서 발끝까지 둥근 통(발을 덮는다)
      p.moveTo(A[0] - uy * wd, A[1] + ux * wd); p.lineTo(B[0] - uy * wd, B[1] + ux * wd); p.arc(B[0], B[1], wd, ang + Math.PI / 2, ang - Math.PI / 2, true);
      p.lineTo(A[0] + uy * wd, A[1] - ux * wd); p.arc(A[0], A[1], wd, ang - Math.PI / 2, ang + Math.PI / 2, true); p.closePath();
      const g = ctx.createLinearGradient(f[0] - uy * wd, f[1] + ux * wd, f[0] + uy * wd, f[1] - ux * wd);
      g.addColorStop(0, ptc(L.far ? -0.15 : 0.18)); g.addColorStop(1, ptc(L.far ? -0.38 : -0.18));
      ctx.save(); ctx.fillStyle = g; ctx.fill(p);
      ctx.strokeStyle = ptc(0.5); ctx.lineWidth = 1.6 * S * o; ctx.beginPath(); ctx.moveTo(A[0] - uy * wd * 0.95, A[1] + ux * wd * 0.95); ctx.lineTo(A[0] + uy * wd * 0.95, A[1] - ux * wd * 0.95); ctx.stroke(); // 발목 띠
      ctx.fillStyle = ptc(-0.55); ctx.beginPath(); ctx.ellipse(s.x - ux * 1.5 * S, s.y - uy * 1.5 * S, 1.8 * S * o, wd * 0.8, ang, 0, TAU); ctx.fill(); // 밑창 분사구
      ctx.restore();
      if (r.lit && F.phase !== "close") drawFlame([s.x, s.y], [ux, uy], (10 + 3 * Math.sin(time * 38 + i)) * S, 3.2 * S);
    }
  }

  const RIDE_SPECS = {
    // 털실 줄 타기: 창 윗변 모서리에 걸고 흔들어 건너간다(마당 — 걸 길이 있을 때만)
    swing: {
      sink: 110, speed: 300, acc: 900, head: 30,
      can(why, goal, from) { return WORLD && !!goal && !!swingPlan(goal, from); }, // from: 떠날 자리(개발자 칸이 미리 볼 때). 마당이면 늘(창이 없어도 화면 위에)
      cant: "걸 데 없음",
      open(F) {
        const path = WORLD && F.goal ? swingPlan(F.goal) : null; // 강제로 골랐어도(개발자 칸) 걸 길이 없으면 여느 날기로
        if (path && F.goal.top != null) { // 넓은 창 위: 마지막 줄에서 가까운 쪽에 내려선다(가운데까지 창 위를 따라 날아가지 않는다)
          const t = TOPS.find((o) => o.id === F.goal.top), l = path[path.length - 1], lx = l.at ? l.at[0] : l.x, m = t ? Math.min((PERCH_M + 6) * S, (t.x1 - t.x0) / 2) : 0;
          if (t) F.goal = { ...F.goal, x: clamp(clamp(F.goal.x, lx - 180 * S, lx + 180 * S), t.x0 + m, t.x1 - m) };
        }
        F.rig = { o: 0, mode: path ? "aim" : "free", mt: 0, wait: 0, path, i: 0, goal: F.goal, p: null, len: 0, reel: null, replan: 0 };
        F.through = !!path;
      },
      step: swingStep,
      move: swingMove,
      busy: (F) => F.rig.mode !== "free" || !!F.rig.flip, // 줄에 매달려 가는 동안·재주를 도는 동안은 착지를 아직 안 고른다(데굴데굴과 겹쳐 두 번 돌지 않게)
      land(F) { const r = F.rig; if (r.flip) { cat.ang.x += wrapAng(flipAngle(r.flip)); r.flip = null; } }, // 재주 도중 내려앉거나 잡혔다: 남은 각을 몸 기울기에 넘겨 스프링이 가까운 쪽으로 푼다(뚝 서지 않게)
      pose(F) {
        const r = F.rig, c = cat, a = r.mode === "hang" || r.mode === "throw" || r.mode === "aim" ? swingAnchor(r) : null;
        const fly = clamp(Math.atan2(c.vy, Math.abs(c.vx) + 80 * S) * 0.6, -0.7, 0.5) * c.face; // 나는 쪽으로 코를 든다·숙인다
        if (!a) return { tilt: fly, k: 80, d: 10 };
        const e = Math.atan2(c.y - a.y, (a.x - c.x) * c.face); // 줄이 선 각(앞 0, 바로 위 π/2)
        if (r.mode === "hang") return { tilt: -clamp(e * 0.75, -0.5, 1.25) * c.face, k: 70, d: 9 }; // 몸이 줄을 따라 매달린다
        if (r.mode === "aim") return { tilt: lerp(fly, 0.14 * c.face, 0.6), k: 110, d: 12 }; // 겨눔: 살짝 움츠려 숙인다
        return { tilt: lerp(fly, -clamp(e * 0.62, -0.4, 1.05) * c.face, 0.75), k: 130, d: 13 }; // 쏜다: 몸을 줄 방향으로 비스듬히
      },
      /** 몸 길이(1 = 그대로): 겨눌 땐 움츠리고, 쏠 땐 줄 쪽으로 늘이고, 재주에선 말았다가 편다 */
      stretch(F) {
        const r = F.rig, base = r.mode === "aim" ? 0.94 : r.mode === "throw" ? 1.14 : r.mode === "hang" ? 1.05 : 1.08;
        return lerp(base, 0.84, swingTuck(r));
      },
      foot(F, L) {
        const c = cat, r = F.rig, near = L === c.legs[NEAR_FRONT], tk = swingTuck(r), at = (x, y) => L2W(L.hip[0] + x, L.hip[1] + y);
        if (F.phase === "close") return null;
        const a = r.mode === "hang" || r.mode === "throw" ? swingAnchor(r) : null;
        let t = null;
        if (a && near) { // 가까운 앞발 하나: 줄 쪽으로 뻗어 쥔다(쏠 땐 끝까지 뻗는다)
          const h = hipWorld(L), dx = a.x - h[0], dy = a.y - h[1], d = Math.hypot(dx, dy) || 1, k = Math.min(d, (r.mode === "throw" ? 38 : 34) * S);
          t = [h[0] + (dx / d) * k, h[1] + (dy / d) * k];
        } else if (r.mode === "aim") t = near ? at(-8, 0) : null; // 겨눔: 털실 쥔 발을 가슴께로 당긴다
        else if (r.mode === "hang") { // 다른 앞발은 가슴에 붙이고 뒷다리는 접는다 — 앞으로 차오를 땐 뒷발이 앞으로 나간다
          const kick = clamp((c.vx * c.face) / (600 * S), -1, 1);
          t = L.front ? at(-3, 12) : at(10 + 7 * kick, 12 - 2 * Math.abs(kick));
        } else if (r.mode === "throw") t = L.front ? at(-3, 12) : null; // 쏠 땐 뒷다리를 늘어뜨려 몸이 줄 쪽으로 길게
        else t = near ? at(16, -8) : L.front ? at(11, 3) : at(-13, 15); // 펴고 난다: 털실 쥔 발을 앞으로, 뒷다리는 뒤로
        if (tk <= 0) return t;
        const p = t || at(L.front ? 3 : -2, 26), q = L.front ? at(-5, 11) : at(13, 9); // 말 땐 네 발을 배 밑으로
        return [lerp(p[0], q[0], tk), lerp(p[1], q[1], tk)];
      },
      draw: drawSwing,
    },
    // 로켓 부츠 + 망토: 앞발 하나를 앞으로 쭉, 뒷발은 뒤로 곧게 — 히어로 자세로 곧게 난다
    boots: {
      sink: 110, speed: 380, acc: 950, head: 40,
      open(F) { const t = capeTie(); F.rig = { o: 0, lit: false, emit: 0, cape: makeRope(CAPE.n, t[0], t[1], 0.4 * S, -cat.face, 0.5) }; },
      step(F, dt) {
        const r = F.rig, c = cat, calm = reduced.matches;
        r.o = flyOpen(F);
        stepRope(r.cape, capeTie(), null, dt, { seg: CAPE.seg * S * clamp(r.o, 0.05, 1), grav: 420 * S, drag: 2.6, wind: calm ? 0 : Math.sin(time * 7.3) * 240 * S });
        if (F.phase === "close" || F.t < 0.18) return;
        if (!r.lit) { r.lit = true; c.stretch.v += 1.6; } // 불이 붙는 순간 몸이 쭉
        if (calm || (r.emit -= dt) > 0) return;
        r.emit = 0.07;
        for (const i of HIND) {
          const s = bootSole(c.legs[i]), sp = rand(140, 220) * S, smoke = Math.random() < 0.3;
          effects.push({ kind: "puff", x: s.x, y: s.y, vx: s.ux * sp + c.vx * 0.3, vy: s.uy * sp + c.vy * 0.3, t: 0, life: smoke ? 0.36 : 0.18,
            col: smoke ? "#dcd7e3" : Math.random() < 0.5 ? "#ffb35c" : "#ffd88a", r: smoke ? rand(2, 2.8) : rand(1.3, 2) });
        }
      },
      pose() { const c = cat; return { tilt: clamp(Math.atan2(c.vy, Math.abs(c.vx) + 30 * S), -1.15, 0.35) * c.face, k: 150, d: 16 }; }, // 곧게: 나는 쪽으로 코를(오를 땐 높이 든다)
      foot(F, L) {
        if (F.phase === "close") return null;
        const i = cat.legs.indexOf(L), at = i === NEAR_FRONT ? [26, -9] : i === FAR_FRONT ? [7, 14] : i === 2 ? [-27, 11] : [-24, 14];
        return L2W(L.hip[0] + at[0], L.hip[1] + at[1]);
      },
      draw(F, layer) { if (layer === "pack") drawCape(F); else if (layer === "front") drawBoots(F); }, // 망토는 몸 위·가까운 다리 밑, 부츠는 맨 앞
    },
    chute: {
      sink: 105, head: 150, // head: 몸 가운데 위로 탈것이 차지하는 높이(S) — 날 때 그림판 위 끝 아래로
      open(F) {
        const p = risers()[0];
        const a = accentNow(); // 갓의 폭은 포인트 색과 그 옅은 색으로 번갈아
        F.rig = { sw: { th: 0, w: 0 }, len0: 76 * S * cat.bd.by, R0: 56 * S * cat.bd.bx, tex: flyTex([tint(a, 0.15), tint(a, 0.78)], 8), jolt: false, straps: [[CHUTE.x1 + 1, CHUTE.x1 + 4], [CHUTE.x0 - 1, CHUTE.x0 - 3]],
          pts: Array.from({ length: 9 }, () => ({ x: p[0], y: p[1], vx: 0, vy: 0 })) };
        chuteFit(F.rig, 1);
      },
      step(F, dt) {
        const r = F.rig, o = (r.o = flyOpen(F)), rs = risers(), p = [(rs[0][0] + rs[1][0]) / 2, (rs[0][1] + rs[1][1]) / 2], calm = reduced.matches;
        chuteFit(r, 1 - Math.exp(-dt * 6));
        stepSwing(r.sw, calm ? 0 : F.ax || 0, dt, { len: r.len, d: calm ? 9 : 2.6, lim: 0.7 });
        r.C = [p[0] + Math.sin(r.sw.th) * r.len * o, p[1] - Math.cos(r.sw.th) * r.len * o];
        { const [x0, x1] = paneBox(), m = 1.2 * r.R * o + 4 * S; r.C[0] = softIn(r.C[0], x0 + m, x1 - m, 20 * S); } // 갓(테두리 출렁임까지)이 그림판 옆 끝을 안 넘게: 끝 가까이에서 바람에 밀린 듯 부드럽게 안쪽으로
        stepCanopy(r.pts, canopyRest(r.pts.length, r.C[0], r.C[1], r.sw.th, r.R, o, time, calm ? 0 : 0.06), dt, { k: lerp(260, 130, cat.soft), d: lerp(16, 9, cat.soft), maxDev: 0.12 * r.R * Math.max(0.3, o) });
      },
      move(F, dt) {
        const c = cat;
        if (F.t < 0.16) return;
        c.vy = lerp(c.vy, this.sink * S, 1 - Math.exp(-dt * 7)); // 다 펴지면 덜컥: 떨어지던 빠르기가 확 준다(몸·털이 출렁인다 — updateJiggle)
        if (!F.rig.jolt) { F.rig.jolt = true; c.stretch.v += 2.2; c.ears.forEach((e) => (e.v += 3)); }
        if (!reduced.matches) c.vx += Math.sin(time * 0.9) * 10 * S * dt; // 바람에 살랑
      },
      pose(F) { return { tilt: F.rig.sw.th * 0.85, k: 120, d: 14 }; },
      draw: drawChute,
    },
    wings: {
      sink: 115, speed: 300, acc: 900, head: 90,
      open(F) {
        const fast = F.why !== "down", c = cat;
        F.rig = { near: makeWing(WING_REST), far: makeWing(WING_REST), rate: fast ? 13 : 9, amp: fast ? 0.9 : 0.5, lift: 0, o: 0, feather: 0.3, tipCol: tint(accentNow(), 0.45),
          tip: flyTex([tint(accentNow(), 0.3), tint(accentNow(), 0.62)]), len: [24, 23, 20].map((v) => v * S * c.bd.bx), fluff: c.fur === "long" ? 1.15 : c.fur === "medium" ? 1.07 : 1 };
        F.rig.far.ph = 0.5;
      },
      step(F, dt) {
        const r = F.rig, calm = reduced.matches, o = { rate: r.rate * (calm ? 0.6 : 1), amp: F.phase === "close" ? 0 : r.amp * (calm ? 0.5 : 1), rest: WING_REST, k: lerp(420, 300, cat.soft), d: lerp(22, 15, cat.soft) };
        r.lift = stepWing(r.near, dt, o); stepWing(r.far, dt, o); r.o = flyOpen(F);
        { // 어깨 위로 남은 높이(그림판 위 끝까지)가 날개 길이보다 짧으면 날개를 줄인다 — 들어 올린 날개 끝이 잘리지 않게
          const sh = onBody(...wingRoot(false)), fit = clamp((sh[1] - paneBox()[2] - 6 * S) / (r.len[0] + r.len[1] + r.len[2] + 12 * S), 0.35, 1);
          r.fit = r.fit == null ? fit : lerp(r.fit, fit, 1 - Math.exp(-dt * 6));
        }
        if (F.phase === "go" && !calm && (r.feather -= dt) < 0) { r.feather = rand(0.22, 0.5); wingFeather(F); } // 날갯짓에 깃털이 몇 개씩 흩날린다
      },
      move(F, dt) { cat.vy -= F.rig.lift * (F.why === "down" ? 200 : 320) * S * dt; }, // 날갯짓에 몸이 오르내린다(힘 있게)
      pose(F) { return { tilt: clamp(cat.vx / (900 * S), -0.32, 0.32) + 0.04 * F.rig.lift, k: 90, d: 12 }; },
      draw(F, layer) { if (layer === "back") drawWing(F, F.rig.far, true); else if (layer === "pack") drawWing(F, F.rig.near, false); }, // 먼 날개는 몸 뒤, 가까운 날개는 몸 위·머리 밑
    },
    jet: {
      sink: 120, speed: 360, acc: 1100, head: 40,
      open(F) { const a = accentNow(); F.rig = { tex: flyTex([tint(a, 0.3), tint(a, 0.6)]), plate: flyTex([mixc(hex2rgb(a), [40, 30, 50], 0.32), mixc(hex2rgb(a), [40, 30, 50], 0.18)]), emit: 0, lit: false, o: 0, straps: [[JET.x1 + 1, JET.x1 + 4], [JET.x0 + 2, JET.x0]] }; }, // 통은 포인트 색
      step(F, dt) {
        const r = F.rig, c = cat; r.o = flyOpen(F);
        if (F.phase === "close" || F.t < 0.22) return;
        if (!r.lit) { r.lit = true; const p = onBody(-4, backY(-4)); boingAt(p[0], p[1], 0, 0, 0.35); c.squash.v -= 1.2; } // 불이 붙는 반동: 멘 자리가 눌린다
        if (reduced.matches || (r.emit -= dt) > 0) return;
        r.emit = 0.05;
        const [ux, uy] = jetBack(), n = nozzleAt(), smoke = Math.random() < 0.35, sp = rand(160, 240) * S;
        effects.push({ kind: "puff", x: n[0], y: n[1], vx: ux * sp + c.vx * 0.3, vy: uy * sp + c.vy * 0.3, t: 0, life: smoke ? 0.42 : 0.2,
          col: smoke ? "#dcd7e3" : Math.random() < 0.5 ? "#ffb35c" : "#ffd88a", r: smoke ? rand(2.4, 3.4) : rand(1.6, 2.4) });
      },
      move(F, dt) { if (F.phase === "go" && !reduced.matches) cat.vy += rand(-1, 1) * 60 * S * dt; }, // 분사가 들쭉날쭉: 몸·털·꼬리가 따라 흔들린다
      pose() { const c = cat; return { tilt: clamp(Math.atan2(c.vy, Math.abs(c.vx) + 60 * S), -0.9, 0.3) * c.face, k: 80, d: 10 }; }, // 코가 나는 쪽으로: 오를 땐 들고 뒤로 뿜는다
      draw(F, layer) { if (layer === "pack") drawJet(F); },
    },
    balloons: {
      sink: 90, speed: 170, acc: 520, head: 140,
      open(F) {
        const c = cat, at = balloonTie(), first = Math.floor(Math.random() * PASTEL.length);
        F.rig = { o: 0, pad: flyTex([mixc(hex2rgb(accentNow()), [40, 30, 50], 0.25), mixc(hex2rgb(accentNow()), [40, 30, 50], 0.1)]), straps: [[8, 11], [-11, -13]], bs: [0, 1, 2].map((i) => ({ rope: makeRope(6, at[0], at[1], 0.2 * S, 0, -1), r: rand(22, 25) * S * c.bd.bx,
          len: ((70 + i * 12) * S) / 5, tex: flyTex(PASTEL[(first + i * 2) % PASTEL.length]), wob: { x: 1, v: 0 } })) };
      },
      step(F, dt) {
        const r = F.rig, calm = reduced.matches;
        r.o = flyOpen(F);
        if (r.gone) return;
        const at = balloonTie(), [px0, px1, py0, py1] = paneBox();
        { // 고리 위로 남은 높이(그림판 위 끝까지)에 맞춰 줄을 줄이고, 그래도 모자라면 풍선도 줄인다 — 높이 들어 놓거나(모니터 위 끝) 낮은 방에서 잘리지 않게
          const L = Math.max(...r.bs.map((b) => b.len * 5)), H0 = 2.75 * Math.max(...r.bs.map((b) => b.r)), room = at[1] - py0 - 6 * S;
          const fit = clamp((room - H0) / L, 0.25, 1), sz = clamp(room / (0.25 * L + H0), 0.55, 1);
          if (r.fit == null) { r.fit = fit; r.sz = sz; } else { const k = 1 - Math.exp(-dt * 6); r.fit = lerp(r.fit, fit, k); r.sz = lerp(r.sz, sz, k); }
        }
        r.bs.forEach((b, i) => {
          if (b.pop) { stepRope(b.rope, at, null, dt, { seg: Math.max(0.2 * S, b.len * r.o * r.fit), grav: 900 * S, lift: 0, drag: calm ? 6 : 1.2 }); return; } // 터졌다: 뜨는 힘 없이 늘어져 출렁인다
          stepRope(b.rope, at, null, dt, { seg: Math.max(0.2 * S, b.len * r.o * r.fit), grav: 150 * S, lift: 2600 * S, drag: calm ? 6 : 2.2, wind: calm ? 0 : Math.sin(time * 1.3 + i * 2) * 140 * S });
          const e = b.rope[b.rope.length - 1], sp = Math.hypot(e.x - e.px, e.y - e.py) / dt;
          b.wob.v += (-200 * (b.wob.x - (1 + clamp(sp / (2400 * S), 0, 0.1))) - 7 * b.wob.v) * dt; b.wob.x += b.wob.v * dt; // 출렁: 빨리 움직이면 길쭉
        });
        const ends = r.bs.filter((b) => !b.pop).map((b) => { const e = b.rope[b.rope.length - 1]; return { b, e, x: e.x, y: e.y, r: b.r * r.o * r.sz }; });
        pushApart(ends, 0.5);
        for (const q of ends) { // 바람·밀치기에도 풍선(둘레 원 — balloonBox)이 그림판 안에: 끝 가까이에서 부드럽게 눌린다
          const R = q.b.rope, p = R[R.length - 2], a = Math.atan2(q.x - p.x, -(q.y - p.y)), h = 1.45 * 1.1 * q.r * q.b.wob.x, cx = q.x + Math.sin(a) * h, cy = q.y - Math.cos(a) * h;
          q.e.x = q.x + softIn(cx, Math.min(px0 + h, at[0]), Math.max(px1 - h, at[0]), 12 * S) - cx; q.e.y = q.y + softIn(cy, py0 + h, Math.max(py0 + h, py1 - h), 12 * S) - cy; /* 아래 끝도(막 펴자마자 내려앉으면 줄이 덜 떠 풍선이 바닥 밑으로 처졌다) */ // 고양이가 끝 밖이면(맞닿은 모니터로 건너는 중·끝에 걸쳐 던져짐) 그쪽은 고양이까지 — 풍선이 안쪽에 걸려 고양이와 버티지 않게
        }
      },
      pose(F) { // 등 고리로 매달렸다: 몸 위쪽이 풍선 다발 쪽(줄 첫 마디)을 따라 기운다(진자)
        const r = F.rig, at = balloonTie(), up = r.bs.filter((b) => !b.pop), q = up.reduce((a, b) => { const p = b.rope[2]; return [a[0] + p.x / up.length, a[1] + p.y / up.length]; }, [0, 0]);
        const th = r.gone || !up.length ? 0 : Math.atan2(q[0] - at[0], -(q[1] - at[1]));
        return { tilt: clamp(th * 0.7, -0.5, 0.5), k: 90, d: 11 };
      },
      land(F) { // 반쯤은 고리를 풀어 날려 보낸다(나머지는 쏙)
        const r = F.rig, bs = r.bs.filter((b) => !b.pop); // 터진 것은 줄째 쏙
        if (!bs.length || reduced.matches || Math.random() < 0.5) return;
        r.gone = true;
        // 그림판 끝(마당은 머리 위 300 남짓, 방은 무대 위) 앞에서 다 옅어진다 — 위 끝에 닿아 잘린 채 사라지지 않게. 천천히 떠올라 옅어지는 걸 본다
        leftovers.push({ kind: "balloons", t: 0, life: 3.2, bs, fade: edgeFade(...balloonBox(bs), 60 * S),
          step(dt) {
            this.vy = (this.vy || 0) - 55 * S * dt;
            for (const [i, b] of bs.entries()) for (const q of b.rope) { q.y += this.vy * dt; q.x += Math.sin(time * 1.4 + i) * 12 * S * dt; }
            this.fade = Math.min(1 - smooth((this.t / this.life - 0.7) / 0.3), edgeFade(...balloonBox(bs), 60 * S));
            if (this.fade <= 0) this.t = Math.max(this.t, this.life); // 다 옅어졌다: 바로 치운다
          },
          alpha() { return this.fade; },
          drawFront() { drawBalloons(bs, 1, this.fade); } });
      },
      draw(F, layer) { // 줄·풍선은 고양이 뒤(머리 뒤로 올라간다), 고리 받침은 몸 위·머리 밑
        const r = F.rig;
        if (layer === "pack") {
          const k = F.phase === "close" ? Math.min(1, (r.o ?? 0) * 1.4) : 1;
          if (k < 0.02) return;
          const pad = backShape(BALLOON_PAD.x0, BALLOON_PAD.x1, BALLOON_PAD.h, -1.5, k), ring = balloonTie();
          paintSil(pad.path, r.pad, pad.m);
          ctx.save(); ctx.strokeStyle = ptc(-0.45); ctx.lineWidth = 1.3 * S; ctx.beginPath(); ctx.arc(ring[0], ring[1], 1.9 * S * k, 0, TAU); ctx.stroke(); ctx.restore(); // 고리
        } else if (layer === "back" && !r.gone) drawBalloons(r.bs, (r.o ?? 0) * (r.sz ?? 1));
      },
    },
    // 마법 부유: 고깔모자·별 지팡이(마법 소품 — magicUse)를 꺼내 별빛에 감싸여 뜬다. 리그·텍스처가 없다(고리·빛·별가루뿐)
    magic: {
      sink: 70, speed: 230, acc: 700, head: 80, pawFront: true, // 지팡이를 쥔 앞발은 자루 위에(마법 놀이와 같은 겹)
      open(F) { F.rig = { o: 0, tw: 0 }; },
      step(F, dt) {
        const r = F.rig, c = cat, calm = reduced.matches;
        r.o = flyOpen(F);
        if (F.phase === "close") return; // 안 부르면 모자·지팡이·고리는 제 힘으로 쏙 들어간다(magicStep)
        // 지팡이는 오를 때 높이 든다. 별빛 고리는 몸을 감싸고 위아래로 훑는다
        magicUse({ hand: true, aim: c.vy < -20 * S ? 0.7 : 0.42, orbit: { x: c.x, y: c.y + (8 + (calm ? 0 : Math.sin(F.t * 2.2) * 16)) * S, rx: 52 * S * c.bd.bx, ry: 10 * S } });
        if (calm || STILL || (r.tw -= dt) > 0) return;
        r.tw = rand(0.12, 0.2); // 발 아래로 흩어지는 별가루(적게 — 한 번에 넷쯤)
        effects.push({ kind: "twinkle", x: c.x + rand(-30, 30) * S, y: c.y + rand(14, 30) * S, vx: rand(-10, 10) * S, vy: rand(20, 50) * S, t: 0, life: rand(0.5, 0.8), r: rand(1.6, 2.8), col: magic.col.star });
      },
      move(F, dt) { if (F.phase === "go" && !reduced.matches) cat.vy += Math.sin(F.t * 2.6) * 50 * S * dt; }, // 둥실둥실
      pose() { return { tilt: clamp(cat.vx / (1100 * S), -0.25, 0.25) + (reduced.matches ? 0 : 0.04 * Math.sin(time * 1.7)), k: 60, d: 10 }; },
      foot(F, L) { return F.phase !== "close" && L === cat.legs[NEAR_FRONT] ? L2W(L.hip[0] + 23, L.hip[1] + 5) : null; }, // 지팡이를 쥔 앞발을 앞으로 내민다(별이 얼굴을 안 가리게)
      draw(F, layer) { // 몸을 감싼 별빛(고양이 뒤). 고리·모자·지팡이는 마법 소품 겹이 그린다
        const o = clamp(F.rig.o ?? 0, 0, 1), c = cat;
        if (layer !== "back" || !magic || o < 0.02) return;
        const [x0, x1, y0, y1] = paneBox(), R = Math.min(78 * S * c.bd.bx, Math.max(24 * S, Math.min(c.x - x0, x1 - c.x, c.y - y0, y1 - c.y))), lg = ctx, g = lg.createRadialGradient(c.x, c.y, R * 0.25, c.x, c.y, R); // 그림판 끝 가까이면 빛을 줄인다(빛 가장자리가 잘리지 않게) · 빛 층
        lg.save();
        g.addColorStop(0, magic.col.glow + 0.3 * o + ")"); g.addColorStop(1, magic.col.glow + "0)");
        lg.fillStyle = g; lg.beginPath(); lg.arc(c.x, c.y, R, 0, TAU); lg.fill(); lg.restore();
      },
    },
    /* 비눗방울 타기(사용자 결정 2026-12-16): 비눗방울 안에 쏙 들어가 둥실 — 내려올 때·돌아올 때. 안에서는 발을 모아 웅크리고 방울 따라 흔들린다.
       크기는 그때 고양이 둘레(catCircle — 몸·머리·귀·다리·꼬리·털)에 맞추고, 막은 놀이 방울과 따로 굽는다(rideBubbleTex — 크게 늘려도 테두리가 가늘게).
       방울이 먼저 바닥에 닿아 톡 터지고(물방울·반짝이 — land) 폴짝 내려앉는다. 누르면 '퐁' 터진다(popRideBubble) */
    bubble: {
      sink: 62, speed: 190, acc: 520, head: 120, own: true, // own: 방울이 바닥에 닿아 톡 터지며 떨어지는 제 도착
      tail: { base: 150, curl: -14, hook: -6, sway: 3, period: 3, flick: null, dyn: { w0: 4, zeta: 0.8, grav: 0.3, inert: 0.6 } }, // 방울 안: 꼬리를 배 쪽으로 만다
      open(F) { rideBubbleTex(); F.rig = { o: 0, ox: 0, oy: 0, R: 0, b: { x: cat.x, y: cat.y, r: 0, t: 0, ph: rand(0, 6) } }; }, // 막은 펼 때 구워 둔다(그리는 중에 굽지 않게)
      step(F, dt) {
        const r = F.rig, c = cat, b = r.b;
        r.o = flyOpen(F);
        if (r.gone) return;
        b.t += dt;
        if ((r.scan = (r.scan ?? 0) - dt) <= 0) { r.scan = 0.08; r.fit = catCircle(); }
        const [cx, cy, need] = r.fit, k = r.R ? 1 - Math.exp(-dt * 4) : 1;
        r.ox = lerp(r.ox, cx, k); r.oy = lerp(r.oy, cy, k); // 가운데는 천천히 따라간다(꼬리 흔들림에 콩닥대지 않게)
        const R = need + 7 * S + Math.hypot(r.ox - cx, r.oy - cy); // 가운데가 뒤따르는 만큼(몸을 돌릴 때)은 더 크게 — 그려지는 원이 늘 고양이를 담는다
        r.R = Math.max(R, lerp(r.R || R, R, 1 - Math.exp(-dt * 1.2))); // 늘 땐 바로, 줄 땐 천천히
        b.x = c.x + r.ox; b.y = c.y + r.oy; b.r = r.R * r.o;
        if (F.phase === "go" && b.y + b.r >= floorY && (F.why === "down" || F.settle || !F.goal || (F.to && Math.abs(F.to[0] - c.x) < 60 * S))) flyClose(); // 방울이 바닥에 닿았다: 톡(갈 곳 가까이서도 — 커진 방울이 고양이보다 먼저 닿는다)
      },
      move(F, dt) {
        const c = cat, b = F.rig.b;
        if (F.phase !== "go") return;
        if (!reduced.matches) { c.vy += Math.sin(F.t * 2.1) * 40 * S * dt; c.vx += Math.sin(F.t * 1.3 + 1) * 16 * S * dt; } // 둥실둥실 · 살랑
        if (F.goal && !F.settle && !(F.to && Math.abs(F.to[0] - c.x) < 60 * S)) { const low = b.y + b.r - (floorY - 8 * S); if (low > 0) c.vy = Math.min(c.vy, -low * 4); } // 가는 길엔 바닥을 스치지 않게 살짝 뜬다
      },
      pose(F) { return { tilt: clamp(cat.vx / (1500 * S), -0.18, 0.18) + (reduced.matches ? 0 : 0.08 * Math.sin(F.t * 1.7)), k: 50, d: 9 }; }, // 방울 따라 흔들
      foot(F, L) { return F.phase !== "close" ? L2W(L.hip[0] + (L.front ? 7 : 10), L.hip[1] + 12) : null; }, // 발을 배 쪽으로 모아 웅크린다
      land(F) { const r = F.rig; if (!r.gone) { r.gone = true; bubbleSplash(r.b); } },
      draw(F, layer) { const r = F.rig; if (layer === "front" && !rideBubbleApart && !r.gone && r.b.r > 1) drawRideBubble(r.b); }, // 고양이 앞: 막 너머로 비친다(픽셀 모드에선 따로 찍는다 — rideBubbleApart)
    },
    /* 별 타기(사용자 결정 2026-12-16): 마법 소품(고깔모자·별 지팡이 — magicUse)을 꺼내 지팡이를 뒤로 들었다 휘두르면 끝 별이 떠나 포옹 커지고, 그 위에 앉아
       빠르게 난다(마법 부유는 둥실, 별은 슝) — 오를 때·돌아올 때. 별은 밝은 가운데에서 별 색으로 스르르, 뒤로 포인트 색 별가루 꼬리(띠 + 반짝이).
       다 오면 별이 조각·빛가루로 깨지고 톡 튀었다 툭 떨어져 내려앉는다(어설픈 착지). 소품은 그 뒤 제 힘으로 쏙. 움직임 줄이기면 조각·반짝이 없이 사라진다 */
    star: {
      sink: 110, speed: 430, acc: 1500, head: 80, pawFront: true, own: true, // own: 별이 깨지며 툭 떨어지는 제 도착(착지를 미리 안 고른다)
      open(F) { F.rig = { o: 0, g: 0, tw: 0, x: cat.x, y: cat.y, rad: 0, rot: 0, sq: 1, lean: 0, pts: [] }; }, // g: 별이 지팡이를 떠난 뒤 시간 · pts: 꼬리 자취(세계를 옮기면 flyWorld 가 같이 옮긴다)
      step(F, dt) {
        const r = F.rig, c = cat, tipR = WAND_STAR * S;
        r.o = flyOpen(F);
        for (const q of r.pts) q.t += dt;
        while (r.pts.length && r.pts[0].t > STAR_TAIL) r.pts.shift();
        if (F.phase === "close") return; // 깨졌다 — 지팡이를 그만 부르면 소품이 제 힘으로 쏙(magicStep)
        const off = F.t >= STAR_SWING; // 휘둘렀다: 끝 별이 떠난다
        magicUse({ hand: true, aim: !off ? -0.55 : r.g < STAR_GROW ? 1.3 : 0.85, star: !off });
        if (!off) return;
        r.g += dt;
        const [tx, ty, ta] = wandStarAt(), seat = L2W(0, 54), k = smooth(r.g / STAR_GROW);
        r.rad = tipR + (STAR_R * S * c.bd.bx - tipR) * popIn(r.g * 1.5)[0];
        r.sq = lerp(1, STAR_FLAT, k); r.lean = c.rot * k; // 발밑에 눕는다: 한 꼭지가 나는 쪽을 보고, 몸 기울기를 따른다
        r.rot = k < 1 ? lerp(ta, (c.face * Math.PI) / 2, k) : lerp(r.rot, (c.face * Math.PI) / 2, 1 - Math.exp(-dt * 9));
        r.x = lerp(tx, seat[0], k); r.y = Math.min(lerp(ty, seat[1], k), floorY - r.rad * r.sq); // 바닥 밑으로는 안 내려간다(뜨고 내려앉을 때 고양이가 별 위로 내려온다)
        if (r.g < STAR_GROW) return;
        if (!r.pts.length || r.pts[r.pts.length - 1].t >= 0.02) r.pts.push({ x: r.x, y: r.y, t: 0 });
        if (reduced.matches || STILL || (r.tw -= dt) > 0) return;
        r.tw = rand(0.028, 0.045); // 별가루: 포인트 색 반짝이가 조금 따라오다 뒤로 처진다(그림판이 고양이를 따라가도 꼬리가 보이게)
        effects.push({ kind: "twinkle", x: r.x + rand(-0.6, 0.6) * r.rad, y: r.y + rand(-0.5, 0.5) * r.rad * r.sq, vx: c.vx * 0.35 + rand(-22, 22) * S, vy: c.vy * 0.35 + rand(-14, 30) * S, t: 0, life: rand(0.45, 0.8), r: rand(3.2, 6.4), col: ptc([0, 0.32, -0.12][Math.floor(Math.random() * 3)]) });
      },
      move(F, dt) {
        const c = cat, r = F.rig;
        if (F.t < STAR_SWING + STAR_GROW) { const k = 1 - Math.exp(-dt * 9); c.vx = lerp(c.vx, 0, k); if (F.t > 0.12) c.vy = lerp(c.vy, -10 * S, k); return; } // 별이 올 때까지 마법으로 떠서 기다린다
        if (!r.sat) { r.sat = true; c.squash.v += 2.4; c.ears.forEach((e) => (e.v -= 3)); } // 별에 폭 앉는다 → 슝
        if (F.settle) { flyClose(); landHint = time; if (!reduced.matches) { c.vy = -250 * S; c.vx *= 0.4; } } // 다 왔다: 별이 깨지고 툭 떨어진다(어설픈 착지 — 엉덩방아·데굴데굴)
      },
      land(F) { // 내려앉거나 잡혔다: 별이 반짝이 조각으로 깨진다(움직임 줄이기면 그냥 사라진다). 아직 지팡이 끝에 있으면 그대로 둔다
        const r = F.rig, R = r.rad;
        if (r.broken) return;
        r.broken = true; r.rad = 0;
        if (reduced.matches || R < 12 * S) return;
        for (let i = 0; i < 12; i++) { // 별 조각: 별 색과 포인트 색이 번갈아
          const a = r.rot + (i / 12) * TAU + rand(-0.2, 0.2), d = R * rand(0.25, 0.85), sp = rand(70, 170) * S;
          effects.push({ kind: "shard", x: r.x + Math.cos(a) * d, y: r.y + Math.sin(a) * d * r.sq, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - rand(60, 130) * S, t: 0, life: rand(0.45, 0.75), rot: rand(0, TAU), vr: rand(-10, 10), r: rand(4, 8.5), col: i % 2 ? ptc([0, 0.3][(i >> 1) % 2]) : magic ? magic.col.star : ptc(0.3) });
        }
        for (let i = 0; i < 14; i++) { // 빛가루
          const a = rand(0, TAU), d = R * rand(0.1, 1.15);
          effects.push({ kind: "twinkle", x: r.x + Math.cos(a) * d, y: r.y + Math.sin(a) * d * r.sq, vx: Math.cos(a) * 45 * S, vy: Math.sin(a) * 30 * S - 14 * S, t: 0, life: rand(0.35, 0.7), r: rand(3.2, 6.8), col: ptc([0, 0.32, -0.12][i % 3]) });
        }
      },
      pose(F) { const c = cat; return { tilt: F.rig.sat ? clamp(Math.atan2(c.vy, Math.abs(c.vx) + 220 * S), -0.5, 0.3) * c.face * 0.7 : -0.06 * c.face, k: 80, d: 11 }; }, // 코가 나는 쪽으로
      foot(F, L) { // 지팡이를 쥔 앞발은 앞으로 내밀고, 나머지는 별 위에 모아 앉는다
        if (F.phase === "close") return null;
        if (L === cat.legs[NEAR_FRONT]) return L2W(L.hip[0] + 23, L.hip[1] + 5);
        return F.rig.sat ? L2W(L.hip[0] + (L.front ? 8 : 10), L.hip[1] + 19) : null;
      },
      draw(F, layer) { // 꼬리 띠와 별: 고양이 뒤(그 위에 앉는다). 모자·지팡이는 마법 소품 겹이 그린다
        const r = F.rig;
        if (layer !== "back" || !magic || (r.rad < 0.5 && !r.broken)) return;
        const P = r.pts, m = (r.rad || STAR_R * S) * 0.36;
        let i0 = P.length - 1; // 그림판 안에 있는 자취까지만(끝은 어차피 0 으로 옅어진다 — 잘린 채 끝나지 않는다)
        while (i0 > 0 && edgeFade(P[i0 - 1].x - m, P[i0 - 1].y - m, P[i0 - 1].x + m, P[i0 - 1].y + m, 1) > 0) i0--;
        if (P.length - i0 > 2) {
          const a = P[i0], b = P[P.length - 1], n = P.length - 1 - i0, g = ctx.createLinearGradient(a.x, a.y, b.x, b.y), L = [], Rr = [];
          g.addColorStop(0, ptcA(0.2, 0)); g.addColorStop(1, ptcA(0.2, 0.55 * (r.broken ? 1 - smooth((F.t - F.tc) / 0.12) : 1)));
          for (let i = i0; i < P.length; i++) { // 뒤로 갈수록 가는 띠
            const p = P[Math.max(i0, i - 1)], q = P[Math.min(P.length - 1, i + 1)], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, w = m * Math.pow((i - i0) / n, 0.8);
            L.push([P[i].x - (dy / d) * w, P[i].y + (dx / d) * w]); Rr.push([P[i].x + (dy / d) * w, P[i].y - (dx / d) * w]);
          }
          ctx.fillStyle = g; ctx.beginPath();
          L.forEach((v, i) => (i ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1])));
          for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
          ctx.closePath(); ctx.fill();
        }
        if (r.rad < 0.5) return;
        const gr = 1.7 * r.rad, ga = 0.5 * edgeFade(r.x - gr, r.y - gr * r.sq, r.x + gr, r.y + gr * r.sq, 16 * S); // 둘레 빛: 발밑이라 그림판 아래 끝이 가깝다 — 작게, 끝 가까이에선 옅게(빛 가장자리가 잘리지 않게)
        ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.lean); ctx.scale(1, r.sq);
        if (ga > 0.01) { const lg = ctx; lg.save(); const g = lg.createRadialGradient(0, 0, r.rad * 0.3, 0, 0, gr); g.addColorStop(0, magic.col.glow + ga + ")"); g.addColorStop(1, magic.col.glow + "0)"); lg.fillStyle = g; lg.beginPath(); lg.arc(0, 0, gr, 0, TAU); lg.fill(); lg.restore(); } // 빛 층
        { const R = r.rad, sg = ctx.createRadialGradient(-R * 0.08, -R * 0.14, R * 0.05, -R * 0.08, -R * 0.14, R * 0.86); // 밝은 가운데에서 별 색으로 스르르(경계 없이)
          sg.addColorStop(0, magic.col.shine); sg.addColorStop(0.3, magic.col.shine); sg.addColorStop(1, magic.col.star);
          ctx.fillStyle = ctx.strokeStyle = sg; ctx.lineJoin = "round"; ctx.lineWidth = R * 0.4; starPath(ctx, 0, 0, R * 0.8, r.rot); ctx.stroke(); ctx.fill(); }
        ctx.restore();
      },
    },
    // 종이비행기(사용자 2026-12-16): 큰 종이비행기에 엎드려 타고 활공한다(오를 때·돌아올 때). 바람에 살짝 출렁, 내리면 비행기는 혼자 날아가 버린다
    plane: {
      sink: 80, speed: 280, acc: 620, head: 40,
      open(F) { F.rig = { o: 0, L: 180 * S * cat.bd.bx, wob: 0 }; },
      step(F) { const r = F.rig; r.o = flyOpen(F); r.wob = reduced.matches ? 0 : 0.035 * Math.sin(time * 1.7) + 0.02 * Math.sin(time * 0.63 + 1); },
      move(F, dt) { if (F.phase === "go" && !reduced.matches) cat.vy += Math.sin(F.t * 1.8) * 45 * S * dt; }, // 활공하며 바람에 살짝 오르내린다
      pose(F) { const c = cat; return { tilt: clamp(Math.atan2(c.vy, Math.abs(c.vx) + 120 * S), -0.3, 0.3) * c.face * 0.7 + F.rig.wob * c.face, k: 60, d: 10 }; }, // 코가 나는 쪽으로
      foot(F, L) { return F.phase !== "close" ? L2W(L.hip[0] + (L.front ? 6 : -4), planeY() - 2) : null; }, // 네 발을 접어 비행기 위에 엎드린다
      land(F) { // 내리면 비행기는 혼자 앞으로 날아가 버린다(그림판 끝 앞에서 옅어진다)
        const r = F.rig;
        if (r.gone) return;
        r.gone = true;
        const [x, y] = planeAt(), L = r.L, [px0, px1] = paneBox(), dir = px1 - x >= x - px0 ? 1 : -1; // 넓은 쪽으로 날아간다(좁은 방에서도 조금은 보이게)
        const pl = { x, y: Math.min(y, floorY - 0.25 * L), rot: cat.rot, face: dir, vx: dir * 200 * S, vy: -70 * S, k: 1 }; // 바닥에서 떠올라(용골이 바닥 밑으로 안 가게) 멀어지며 작아진다
        leftovers.push({ kind: "plane", t: 0, life: 2.4, fade: 1,
          step(dt) {
            pl.vy -= 20 * S * dt; pl.x += pl.vx * dt; pl.y += pl.vy * dt; pl.rot = lerp(pl.rot, -0.15 * pl.face, 1 - Math.exp(-dt * 2)); pl.k = 1 - 0.55 * smooth(this.t / 1.4);
            const [a, b, c] = paneBox(), q = this.box(); // 옆·위 끝 앞에서 옅어진다(떠오르며 날아가니 아래 끝은 안 본다 — 낮은 방에서도 보이게)
            this.fade = Math.min(1 - smooth((this.t / this.life - 0.6) / 0.4), smooth(Math.min(q[0] - a, b - q[2], q[1] - c) / (40 * S)));
            if (this.fade <= 0) this.t = Math.max(this.t, this.life); // 다 옅어졌다: 바로 치운다
          },
          box() { return planeBox(pl.x, pl.y, L * pl.k); },
          alpha() { return this.fade; },
          drawFront() { drawPlane(pl.x, pl.y, pl.rot, pl.face, L, pl.k, this.fade); } });
      },
      draw(F, layer) { const r = F.rig; if (layer === "back" && !r.gone) { const [x, y] = planeAt(); drawPlane(x, Math.min(y, floorY - 0.24 * r.L), cat.rot, cat.face, r.L, r.o ?? 0); } }, // 고양이 밑(뒤). 내려앉기 직전엔 비행기가 먼저 바닥에 닿는다(바닥 밑으로 안 간다)
    },
  };

  /** 탈것이 뿌리는 것(연기·깃털·조각)과 두고 가는 것(풍선·비행기)에 표시를 남긴다: 복셀 방은 제 입체를 따로 그려 이것들은 안 그린다(paintProps) */
  function rideFx(f) { const e = effects.length, l = leftovers.length; f(); for (const list of [effects.slice(e), leftovers.slice(l)]) for (const o of list) o.ride = true; }
  /**
   * 탄 것의 지금 모습: 복셀 방이 입체로 세운다(stage.cat.fly). 길이는 무대 px. 줄·망토·갓의 자리는 매인 곳에서 잰 [오른쪽, 위]라 입체 몸의 어디에 매든 그대로 쓴다.
   * at 은 누른 자리를 이 탈것으로 읽게 할 때 돌려줄 무대 자리(hitBalloon·hitRideBubble 이 받는다)
   */
  function rideNow() {
    const F = cat.fly; if (!F) return null;
    const r = F.rig, from = (q) => (p) => [p.x - q.x, q.y - p.y], now = { key: F.key, home: F.why === "back", open: Math.max(0, r.o ?? 0), closing: F.phase === "close", gone: !!(r.gone || r.broken), lit: !!r.lit };
    if (F.key === "chute" && r.C) { const [a, b] = risers(); now.canopy = { at: [r.C[0] - (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - r.C[1]], r: r.R, th: r.sw.th }; }
    if (F.key === "wings") now.wings = { near: r.near.a, far: r.far.a, fit: r.fit ?? 1 };
    if (F.key === "balloons") now.balloons = r.bs.map((b) => { const R = b.rope, e = R[R.length - 1], q = R[R.length - 2], a = Math.atan2(e.x - q.x, -(e.y - q.y)), size = b.r * (r.sz ?? 1), h = 1.45 * 1.1 * size * now.open * b.wob.x; return { line: R.map(from(R[0])), r: size, wob: b.wob.x, pop: !!b.pop, col: b.tex.base, at: [e.x + Math.sin(a) * h, e.y - Math.cos(a) * h] }; });
    if (F.key === "boots") now.cape = r.cape.map(from(r.cape[0]));
    if (F.key === "bubble") now.bubble = { r: r.R, at: [r.b.x, r.b.y] };
    if (F.key === "star") now.star = { r: r.rad, seat: smooth(r.g / STAR_GROW) };
    if (F.key === "plane") now.plane = { len: r.L };
    return now;
  }
  /** 날기 시작(why: down|up|back, goal: { x, top }) — 탈것을 고르고 편다(ride: 개발자 칸이 정한 탈것) */
  function flyStart(why, goal = null, ride = null) {
    const c = cat;
    c.flyArm = null;
    if (!FLY) return false;
    const key = ride || pickRide(why, lastRide, Math.random, RIDES, (k) => !RIDE_SPECS[k]?.can || RIDE_SPECS[k].can(why, goal));
    if (!key || !RIDE_SPECS[key]) return false;
    lastRide = key;
    c.fly = { key, why, t: 0, phase: "open", goal, ax: 0, rig: {} };
    c.preLand = null;
    emit("fly", { ride: key, why }); // 비행 하나에 한 번(호스트가 네코 기억에 남긴다)
    RIDE_SPECS[key].open(c.fly);
    if (!reduced.matches) rideFx(() => { const p = packAt(); burst(p[0], p[1], 6, accentNow()); }); // 뿅
    if (c.mode !== "fall") setMode("fall"); else refreshLabel();
    return true;
  }
  /**
   * 개발자 칸(NekoDevSection — 개발 빌드만): 이 탈것·이 상황으로 날 자리. down 은 그림판 위에서 떨어지고, back 은 옆 위에서
   * 지금 자리(home)로 날아 돌아오고, up 은 가장 높은 창 윗변으로 오른다. 못 하면 { block: 까닭 } — 탈것이 지금 못 쓰는 것(can)도
   */
  function devFlyAim(ride, why) {
    const c = cat, spec = RIDE_SPECS[ride], sky = paneBox()[2] + (FLY_ROOM + 10) * S;
    if (!FLY) return { block: "날기 꺼짐" };
    if (!spec || !RIDES[ride]?.[why]) return { block: "이 상황엔 안 탐" };
    if (RIDES[ride].yard && !WORLD) return { block: "마당에서만" };
    if (AWAY) return { block: "자리에 없음" };
    if (c.fly) return { block: "나는 중" };
    const home = { x: c.x, top: c.perch ? c.perch.id : null, fy: floorY };
    let aim;
    if (why === "up") {
      // 가장 높은 창 하나만 노리지 않는다(사용자 2026-12-21: 털실 줄 오르기가 아무것도 안 했다 — 거기까지 이을 길이 없으면 막혔다): 이 탈것으로 지금 자리에서
      // 닿는 가장 높은 창 윗변으로. 하나도 못 닿으면 그 탈것의 까닭(cant)
      const ts = TOPS.filter((o) => !(c.perch && o.id === c.perch.id) && o.x1 - o.x0 >= TOWER_MIN_TOP * S).sort((a, b) => a.y - b.y);
      if (!ts.length) return { block: "오를 창 없음" };
      if (!ts.some(roomOn)) return { block: "창 위에 설 자리 없음" };
      const from = [c.x, c.y], goalOf = (t) => ({ x: (t.x0 + t.x1) / 2, top: t.id });
      const t = ts.find((o) => roomOn(o) && (!spec.can || spec.can("up", goalOf(o), from)));
      if (!t) return { block: spec.cant || "지금 못 탐" };
      aim = { from, goal: goalOf(t) };
    } else if (why === "back") aim = { from: [clamp(c.x + (c.x < W / 2 ? 1 : -1) * 260 * S, EDGE * S, W - EDGE * S), sky], goal: home, home };
    else aim = { from: [c.x, sky], goal: null };
    if (spec.can && !spec.can(why, aim.goal, aim.from)) return { block: spec.cant || "지금 못 탐" };
    return aim;
  }
  /** 개발자 칸: 지금 이 탈것·이 상황으로 못 나는 까닭(되면 null) — 버튼을 흐리고 툴팁에 */
  /**
   * 개발자 칸(개발 빌드만): 잡았다 놓기를 흉내 낸다 — 가볍게(바닥 가까이) · 높이(겁낼 만큼) · 자주(짜증이 쌓인 채) 떨어져 내려앉으면 그루밍
   * (놓인 뒤 몸을 털던 자리). 잡거나 나는 중이면 안 하고 false
   */
  function devDrop(kind) {
    const c = cat;
    if (c.mode === "grabbed" || c.fly || c.perch || fileAt) return false;
    const h = kind === "high" ? 240 : kind === "often" ? 50 : 14;
    if (c.act) endAct();
    c.hopDir = 0; c.pounce = null; c.vx = 0; c.vy = 0; c.speed = 0;
    c.afterGrab = true; c.dropH = h; c.annoy = kind === "often" ? 2.2 : 0;
    c.y = floorY - standH() * S - h * S;
    c.flyArm = { why: "down", t: 0 };
    setMode("fall");
    return true;
  }
  const devFlyBlock = (ride, why) => devFlyAim(ride, why).block ?? null;
  /** 개발자 칸: 이 탈것·이 상황으로 지금 난다. land = 내려앉을 때 쓸 착지(devLand — 착지를 고를 때 한 번). 못 하면 false */
  function devFly(ride, why, land = null) {
    const c = cat, a = devFlyAim(ride, why);
    if (a.block) { emit("devFlyResult", { ride, why, block: a.block }); return false; } // 마당은 다른 창이라 반환값이 안 닿는다 — 개발자 칸이 이 알림으로 까닭을 보인다
    if (c.act) endAct();
    if (why !== "up") { c.perch = null; floorY = BASE_Y; c.vy = 0; } else c.vy = -220 * S;
    [c.x, c.y] = a.from;
    if (a.home) c.home = a.home;
    c.vx = 0; c.devLand = land;
    const ok = flyStart(why, a.goal, ride);
    emit("devFlyResult", { ride, why, block: ok ? null : "지금은 못 폄" });
    return ok;
  }
  /** 내려앉거나 잡혔다: 접는다(쏙). 접는 동안(FLY_CLOSE)도 리그는 움직이고 그려진다 */
  function flyClose() {
    const F = cat.fly;
    if (!F || F.phase === "close") return;
    F.phase = "close"; F.tc = F.t;
    if (F.edgeSide && EDGES[F.edgeSide]) setEdges({ ...EDGES, [F.edgeSide]: false }); // 건너려고 열어 둔 모니터 끝이 열린 채 남지 않게
    const spec = RIDE_SPECS[F.key];
    if (spec.land) rideFx(() => spec.land(F));
  }
  /* ----- 풍선 터트리기(사용자 결정 2026-12-15): 풍선을 타는 동안 풍선을 누르면 하나씩 터진다. 터질 때마다 깜짝 놀라고(표정·귀만) 남은 풍선
     수만큼만 떠서 더 빨리 내려온다(오르거나 돌아오는 중이면 그만큼 느려진다). 마지막까지 터지면 낙하산으로 갈아타 내려오고(같은 비행 — fly 는
     다시 안 알린다), 낙하산을 펼 높이가 안 남았으면 그냥 내려앉는다. 움직임 줄이기면 조각 없이 풍선만 사라진다 ----- */
  const BALLOON_SINK = [0, 230, 150]; // 남은 풍선 수 → 내려오는 빠르기(S/초). 셋이면 원래대로(90)
  /** 그 자리의 풍선(없으면 -1): 탄 풍선의 몸통 둘레. 위에 그려진 것(뒤 번호)부터 */
  function hitBalloon(x, y) {
    const F = cat.fly, r = F && F.key === "balloons" && F.phase !== "close" ? F.rig : null;
    if (!r || r.gone || (r.o ?? 0) < 0.5) return -1;
    for (let i = r.bs.length - 1; i >= 0; i--) {
      const b = r.bs[i], R = b.rope, e = R[R.length - 1], q = R[R.length - 2];
      if (b.pop) continue;
      const a = Math.atan2(e.x - q.x, -(e.y - q.y)), ry = b.r * 1.1 * r.o * (r.sz ?? 1) * b.wob.x, h = 1.45 * ry;
      if (Math.hypot(x - (e.x + Math.sin(a) * h), y - (e.y - Math.cos(a) * h)) < ry * 1.25 + 4 * S) return i;
    }
    return -1;
  }
  function popBalloon(i) {
    const c = cat, F = c.fly, r = F.rig, b = r.bs[i], R = b.rope, e = R[R.length - 1], q = R[R.length - 2];
    const a = Math.atan2(e.x - q.x, -(e.y - q.y)), h = 1.45 * 1.1 * b.r * r.o * (r.sz ?? 1), cx = e.x + Math.sin(a) * h, cy = e.y - Math.cos(a) * h;
    b.pop = true;
    if (!reduced.matches) {
      for (let k = 0; k < 9; k++) { // 조각이 사방으로 튄다
        const t = (k / 9) * TAU + rand(-0.3, 0.3), sp = rand(140, 300) * S;
        effects.push({ kind: "shard", x: cx + Math.cos(t) * h * 0.5, y: cy + Math.sin(t) * h * 0.5, vx: Math.cos(t) * sp, vy: Math.sin(t) * sp - 60 * S, t: 0, life: rand(0.4, 0.65), rot: rand(0, TAU), vr: rand(-12, 12), r: rand(3, 5.5), col: b.tex.base });
      }
      burst(cx, cy, 5, b.tex.base);
      e.px = e.x - Math.sin(a) * 7 * S + rand(-3, 3) * S; e.py = e.y + Math.cos(a) * 7 * S; // 팽팽하던 줄 끝이 튕겨 올랐다 늘어진다
      c.stretch.v += 1.8; c.ears.forEach((ear) => (ear.v += 3)); // 깜짝: 몸이 움찔
    }
    const left = r.bs.filter((o) => !o.pop).length;
    F.startle = 0.9; F.pow = left / r.bs.length;
    if (left) { F.sink = BALLOON_SINK[left] ?? RIDE_SPECS.balloons.sink; c.vy += 60 * S; return; } // 덜컥 내려앉고 더 빨리 내려온다
    // 다 터졌다: 줄은 떨어져 나가고, 높으면 낙하산으로 갈아탄다(flyArmStep 과 같은 기준). 낮으면 탈것 없이 내려앉는다
    const bs = r.bs;
    leftovers.push({ kind: "balloons", t: 0, life: 0.6, bs, fade: 1,
      step(dt) { this.vy = (this.vy || 0) + 900 * S * dt; for (const o of bs) for (const p of o.rope) p.y += this.vy * dt; this.fade = 1 - smooth(this.t / this.life); },
      alpha() { return this.fade; },
      drawFront() { drawBalloons(bs, 1, this.fade); } });
    if (c.y - paneBox()[2] > FLY_ROOM * S && shouldOpen({ armed: true, vy: 1, remain: floorY - (c.y + standH() * S), S })) {
      c.fly = { key: "chute", why: "down", t: 0, phase: "open", goal: null, ax: 0, rig: {}, startle: 0.9 };
      RIDE_SPECS.chute.open(c.fly);
      if (!reduced.matches) { const p = packAt(); burst(p[0], p[1], 6, accentNow()); }
    } else { r.gone = true; flyClose(); landHint = time; } // 줄은 이미 떨어져 나갔다. 탈것 없이 내려앉으니 어설프다(엉덩방아·데굴데굴)
    c.preLand = null; // 탈것이 바뀌었거나 그냥 떨어진다: 착지를 다시 고른다
  }

  /** 탄 것이 터졌다: 높으면(flyArmStep 과 같은 기준) 낙하산으로 갈아탄다 — 같은 비행이라 fly 는 다시 안 알린다. 낮으면 false(그냥 내려앉는다) */
  function flyToChute() {
    const c = cat;
    c.preLand = null;
    if (!(c.y - paneBox()[2] > FLY_ROOM * S && shouldOpen({ armed: true, vy: 1, remain: floorY - (c.y + standH() * S), S }))) return false;
    c.fly = { key: "chute", why: "down", t: 0, phase: "open", goal: null, ax: 0, rig: {}, startle: 0.9 };
    RIDE_SPECS.chute.open(c.fly);
    if (!reduced.matches) { const p = packAt(); burst(p[0], p[1], 6, accentNow()); }
    return true;
  }
  /* ----- 타는 비눗방울 터트리기(사용자 결정 2026-12-16): 방울을 누르면 '퐁' 터지고 깜짝 놀라 낙하산으로 갈아탄다(풍선과 같은 길 — 낮으면 그냥 내려앉는다).
     고양이가 방울 안에 있어 방울 어디를 눌러도 터진다(잡기보다 먼저) ----- */
  function hitRideBubble(x, y) {
    const F = cat.fly, r = F && F.key === "bubble" && F.phase !== "close" ? F.rig : null;
    return !!r && !r.gone && r.o >= 0.5 && Math.hypot(x - r.b.x, y - r.b.y) < r.b.r + 4 * S;
  }
  function popRideBubble() {
    const c = cat, F = c.fly;
    RIDE_SPECS.bubble.land(F); // 물방울·반짝이
    if (!reduced.matches) { c.stretch.v += 1.8; c.ears.forEach((e) => (e.v += 3)); } // 깜짝: 몸이 움찔
    if (!flyToChute()) flyClose();
  }

  /** 갈 곳(up·back): [몸 가운데 x, y, 그 바닥]. 창이 사라졌으면 null — 그 자리에서 내려온다 */
  /**
   * 집으로 못 가면 이 모니터 안 가까운 바닥에 내려앉는다 — '그 자리'가 모니터 밖(맞닿은 끝에 걸쳐 던져졌다)이어도 화면 안으로(사용자 2026-12-15:
   * 벽 너머로 던졌더니 벽 안에 들어가 안 나왔다). 이 날기가 열어 둔 모니터 끝은 닫는다
   */
  function landHere(F) {
    if (F.edgeSide && EDGES[F.edgeSide]) setEdges({ ...EDGES, [F.edgeSide]: false });
    F.edgeSide = null; F.edgeAt = null; F.crossAt = null;
    F.goal = { x: clamp(cat.x, EDGE * S, W - EDGE * S), top: null };
    return flyGoal(F);
  }
  function flyGoal(F) {
    const g = F.goal;
    if (!g) return null;
    // 집이 다른 모니터다(잡고 건너왔다 — 세계를 옮길 때 집 x 도 같이 옮겨져 이 모니터 밖을 가리킨다, flyWorld): 그쪽으로 맞닿은 모니터가 있으면
    // 그 끝을 열고(걸어서 건널 때와 같은 길 — 넘으면 checkEdges 가 "edge", 호스트가 창을 옮기고 shiftWorld) 두 모니터가 겹치는 높이로 날아 넘는다.
    // 넘을 길이 없거나(그 모니터가 빠졌다·위아래로만 붙었다) 호스트가 안 옮기면(열어 준 끝을 옮기지 않고 닫았다·넘은 채 2.5초) 이 모니터 안에 내려앉는다
    const away = WORLD && (g.x < 0 ? "left" : g.x > W ? "right" : null);
    if (away) {
      const next = MONITORS && MONITORS.find(([mx, my, w, h]) => (away === "right" ? Math.abs(mx - W) < 2 : Math.abs(mx + w) < 2) && my < H - 110 * S && my + h > 180 * S);
      const refused = F.edgeAt != null && F.edgeSide === away && !EDGES[away] && movedAt < F.edgeAt; // 열어 줬는데 창을 안 옮기고 닫았다
      const over = away === "right" ? cat.x > W : cat.x < 0; // 끝을 넘었다(호스트가 창을 옮길 차례)
      if (!over || movedAt > (F.crossAt ?? -1e9)) F.crossAt = over ? time : null;
      if (!next || refused || (F.crossAt != null && time - F.crossAt > 2.5)) return landHere(F);
      if (!EDGES[away]) { setEdges({ ...EDGES, [away]: true }); F.edgeSide = away; F.edgeAt = time; } // 건널 때마다(옮긴 뒤 호스트가 닫는다) 다시 연다
      // 처음부터 집 쪽으로 곧장(대각선, 사용자 2026-12-16 — 가로로 모니터를 건넌 뒤 꺾여 갔다): 집 높이(fy)까지 잇는 줄이 두 모니터가 겹치는 높이에서
      // 끝을 지나면 그대로, 아니면 겹치는 높이 끝을 지나도록 그 끝으로 먼저 간다(화면 밖 허공으로 건너지 않게)
      const top = Math.max(0, next[1]), low = Math.min(H, next[1] + next[3], BASE_Y), lo = top + 110 * S, hi = Math.max(lo, low - 70 * S);
      const tx = g.x, ty = (g.fy ?? low) - (standH() + 22) * S, edge = away === "right" ? W : 0;
      const yc = cat.y + (ty - cat.y) * clamp((edge - cat.x) / (tx - cat.x || 1), 0, 1); // 줄이 끝을 지나는 높이
      if (yc >= lo && yc <= hi) return [tx, ty, g.fy ?? low];
      return [away === "right" ? W + BEYOND * S : -BEYOND * S, clamp(yc, lo, hi), low];
    }
    const t = g.top != null ? TOPS.find((o) => o.id === g.top) : null;
    if (g.top != null && !t) {
      if (time - movedAt < 1.5) return [g.x, cat.y, BASE_Y]; // 막 모니터를 건넜다: 이 모니터의 창 윗변(setPerches)이 오기를 잠깐 기다리며 그쪽으로
      return landHere(F); // 올라탔던 창이 닫혔다: 이 모니터 안 바닥에
    }
    const floor = t ? t.y : BASE_Y, m = PERCH_M * S;
    const x = t ? (t.x1 - t.x0 > 2 * m ? clamp(g.x, t.x0 + m, t.x1 - m) : (t.x0 + t.x1) / 2) : clamp(g.x, EDGE * S, W - EDGE * S);
    return [x, floor - (standH() + 22) * S, floor];
  }
  /** 날아갈 때의 몸 움직임('fall' 대신). 내려앉기는 step 의 착지 그대로 */
  /* ----- 착지를 미리 고르고 맞춰 들어온다(사용자 2026-12-16: 사뿐히 닿고 웅크려 기다렸다가 갑자기 히어로·구르기를 해 어색했다) -----
     가까워지면(PLAN_D·PLAN_H) 착지를 먼저 고른다. 히어로·엉덩방아는 바닥 조금 위(DROP)에서 탈것을 접고 뚝 떨어져 그 힘으로, 데굴데굴은 접고
     비스듬히 빠르게(ROLL_V) 들어와 닿자마자 그 속도로. 사뿐히·짠은 지금처럼. 별·비눗방울은 스스로 떨어지는 도착이 있고(own), 털실 줄에
     매달린 동안(busy)은 아직 안 고른다. 움직임 줄이기면 안 고른다(사뿐히만) */
  function planLanding(F, G) {
    const c = cat, spec = RIDE_SPECS[F.key];
    if (F.planned || c.preLand || reduced.matches || spec.own || (spec.busy && spec.busy(F))) return;
    if (F.why !== "down" && (!F.goal || !G || (WORLD && (F.goal.x < 0 || F.goal.x > W)))) return; // 모니터를 건너는 중이면 건넌 뒤에
    const remain = floorY - (c.y + standH() * S);
    if (G ? Math.hypot(G[0] - c.x, G[1] - c.y) > PLAN_D * S : c.vy <= 0 || remain > PLAN_H * S) return;
    F.planned = true;
    const clumsy = time - landHint < 3 || (!G && F.t + remain / Math.max(c.vy, 40 * S) < 0.9); // 펴자마자 닿는다
    const ok = (k) => !!G || (k !== "roll" || remain >= 0.8 * DROP.roll * S) && (k !== "hero" || remain >= 0.7 * DROP.hero * S); // 내려오는 길은 남은 높이가 있어야
    const kind = c.devLand || pickLand({ v: Math.hypot(c.vx, c.vy) / S, back: F.why === "back", clumsy }, c.lastLand, Math.random, ok);
    c.devLand = null; c.lastLand = kind; c.lands = (c.lands || 0) + 1;
    c.preLand = { kind, t: time, dir: c.face, v0: 0, dived: false };
    if (kind !== "roll") return;
    let dir = (G ? Math.sign(G[0] - c.x) : Math.sign(c.vx)) || c.face;
    if (!G) { // 내려오는 길: 구를 자리가 있는 쪽으로. 모자라면 덜 빠르게
      const need = ROLL_V * 0.47 * S + TAU * ballFloor(), room = (d) => Math.max(0, (d > 0 ? walkHi() - c.x : c.x - walkLo()) - 24 * S);
      if (room(dir) < need && room(-dir) > room(dir)) dir = -dir;
      c.preLand.v0 = clamp((room(dir) - TAU * ballFloor()) / 0.47, 150 * S, ROLL_V * S);
    } else c.preLand.v0 = ROLL_V * S;
    c.preLand.dir = dir;
  }
  /** 갈 곳에서 데굴데굴이 끝나게: 접고 떨어질 자리 x(닿는 곳·옆 빠르기를 거꾸로). 창 윗변이면 그 폭 안에서 */
  function rollDiveX(F, G, p) {
    const t = F.goal && F.goal.top != null ? TOPS.find((o) => o.id === F.goal.top) : null;
    const lo = t ? t.x0 + 20 * S : EDGE * S, hi = t ? t.x1 - 20 * S : W - EDGE * S, mid = (lo + hi) / 2;
    const clip = (x) => (lo > hi ? mid : clamp(x, lo, hi));
    const xEnd = clip(G[0]), touch = clip(xEnd - p.dir * TAU * ballFloor());
    return clamp(touch - p.dir * p.v0 * 0.47, EDGE * S, W - EDGE * S);
  }
  /** 고른 착지에 맞춰 들어온다(이번 스텝의 속도를 정했으면 true). 접는 모습은 탈것 그대로(flyClose) */
  function arriveMove(F, G, p, dt) {
    const c = cat, drop = DROP[p.kind] * S;
    if (!G) { // 내려오는 길
      const remain = floorY - (c.y + standH() * S);
      if (remain <= drop) return dive(p);
      if (p.kind !== "roll" || remain > drop + 100 * S) return false;
      c.vx = lerp(c.vx, p.dir * p.v0, 1 - Math.exp(-dt * 7)); c.vy = lerp(c.vy, (F.sink ?? RIDE_SPECS[F.key].sink) * S, 1 - Math.exp(-dt * 3));
      return true;
    }
    const tx = p.kind === "roll" ? rollDiveX(F, G, p) : G[0], ty = Math.max(G[1] - drop, Math.min(G[1], 60 * S)), spec = RIDE_SPECS[F.key], pw = F.pow ?? 1;
    [c.vx, c.vy] = steer(c.x, c.y, c.vx, c.vy, tx, ty, dt, { vmax: (spec.speed || 250) * S * pw, amax: (spec.acc || 800) * S * pw, k: 6 });
    if (Math.abs(tx - c.x) > 4 * S) c.face = Math.sign(tx - c.x);
    const near = Math.abs(c.x - tx) < 30 * S && Math.abs(c.y - ty) < 30 * S;
    const passed = p.kind === "roll" && p.dir * (c.x - tx) > 0 && p.dir * c.vx > 0 && Math.abs(c.y - ty) < 60 * S;
    return near || passed || time - p.t > 3.5 ? dive(p) : true;
  }
  function dive(p) {
    const c = cat;
    p.dived = true;
    flyClose();
    if (p.kind === "roll") { c.vx = p.dir * p.v0; c.face = p.dir; } else c.vx *= 0.25;
    c.vy = Math.max(c.vy, 0);
    return true;
  }

  function flyMove(dt) {
    const c = cat, F = c.fly, spec = RIDE_SPECS[F.key], vx0 = c.vx;
    if (F.phase === "open") {
      if (F.why === "back") { const k = Math.exp(-dt * 5.5); c.vx *= k; c.vy = c.vy * k + GRAV * S * 0.12 * dt; } // 날아가다 멈춘다
      else if (F.why === "up") { c.vx *= Math.exp(-dt * 6); c.vy = Math.min(c.vy + GRAV * S * dt * 0.5, 40 * S); }
      else c.vy = Math.min(c.vy + GRAV * S * dt * 0.6, FALL_VMAX * S);
    } else {
      const G = F.why === "down" ? null : flyGoal(F);
      F.to = G; // 지금 향하는 곳(타는 방울이 그 가까이에선 바닥에 닿아도 된다)
      planLanding(F, G);
      const p = c.preLand;
      if (p && DROP[p.kind] && !p.dived && arriveMove(F, G, p, dt)) {
        // 고른 착지에 맞춰 들어오는 중(arriveMove 가 속도를 정한다)
      } else if (!G) { // 펴고 천천히 내려온다. 모니터 밖(닫힌 끝 너머 — 맞닿은 끝에 걸쳐 던져졌다)이면 내려오며 화면 안으로 흘러 들어온다
        c.vy = lerp(c.vy, (F.sink ?? spec.sink) * S, 1 - Math.exp(-dt * 3)); c.vx *= Math.exp(-dt * 0.8);
        const side = WORLD && (c.x < 0 ? "left" : c.x > W ? "right" : null);
        if (side && !EDGES[side]) c.vx = lerp(c.vx, (clamp(c.x, EDGE * S, W - EDGE * S) - c.x) * 1.2, 1 - Math.exp(-dt * 3));
      }
      else if (F.settle || (Math.abs(G[0] - c.x) < 10 * S && Math.abs(G[1] - c.y) < 14 * S)) { // 다 왔다: 그 바닥에 살며시 내려앉는다
        F.settle = true; c.vx = lerp(c.vx, (G[0] - c.x) * 3, 1 - Math.exp(-dt * 6)); c.vy = lerp(c.vy, 70 * S, 1 - Math.exp(-dt * 4));
      } else {
        const pw = F.pow ?? 1; // 뜨는 힘(풍선이 터지면 남은 만큼)
        [c.vx, c.vy] = steer(c.x, c.y, c.vx, c.vy, G[0], G[1], dt, { vmax: (spec.speed || 250) * S * pw, amax: (spec.acc || 800) * S * pw });
        if (Math.abs(G[0] - c.x) > 4 * S) c.face = Math.sign(G[0] - c.x);
      }
    }
    if (spec.move) spec.move(F, dt);
    if (F.why !== "up") { // 날 때 머리 위 탈것(날개·풍선…)이 그림판 위 끝에 닿지 않게: 다가가면 오르던 기세를 미리 죽이고, 넘었으면 살며시 내려온다
      const room = c.y - paneBox()[2] - (spec.head || 0) * S, band = 60 * S;
      if (c.vy < 0) c.vy *= Math.exp(-dt * 10 * (1 - smooth(room / band)));
      if (room < 0) c.vy = Math.max(c.vy, Math.min(-room * 3, 120 * S));
    }
    c.x += c.vx * dt; c.y += c.vy * dt;
    F.ax = (c.vx - vx0) / dt;
    walls();
  }
  /** 무장한 채 떨어지는 중: 세게 던졌으면 잠깐 날아간 뒤, 높은 데서 떨어지면 FLY_OPEN_H 넘게 남았을 때 편다 */
  function flyArmStep(dt) {
    const c = cat, A = c.flyArm;
    A.t += dt;
    if (A.why === "back") { if (A.t > 0.2) flyStart("back", c.home ? { x: c.home.x, top: c.home.top, fy: c.home.fy } : null); return; }
    // 머리 위(그림판 위 끝 — 마당은 모니터 위 끝)도 탈것이 펴질 만큼 남았을 때: 모자라면 조금 더 떨어진 뒤 편다
    if (!c.climbFall && c.y - paneBox()[2] > FLY_ROOM * S && shouldOpen({ armed: true, vy: c.vy, remain: floorY - (c.y + standH() * S), S })) flyStart("down");
  }
  /** 매 스텝(몸을 다 움직인 뒤): 단계 넘기기와 리그 물리. 다 접으면 버린다(텍스처까지) */
  function flyStep(dt) {
    const c = cat, F = c.fly;
    if (!F) return;
    F.t += dt;
    if (F.startle > 0) F.startle -= dt;
    if (F.phase === "open" && F.t > (F.why === "back" ? 0.45 : 0.32)) F.phase = "go";
    if (F.phase === "close" && F.t - F.tc > FLY_CLOSE) { c.fly = null; return; }
    if (F.phase !== "close" && c.mode !== "fall" && c.mode !== "air") flyClose(); // 다른 길로 땅에 섰다
    rideFx(() => RIDE_SPECS[F.key].step(F, dt));
  }
  function drawFly(layer) {
    const F = cat.fly;
    if (F) RIDE_SPECS[F.key].draw(F, layer);
  }
  /** 세계를 옮기면(모니터 건너기·크기 바꾸기) 리그 점도 같이 */
  function flyWorld(mx, my) {
    const c = cat, F = c.fly;
    if (c.home) { c.home.x = mx(c.home.x); if (c.home.fy != null) c.home.fy = my(c.home.fy); }
    if (!F) return;
    const r = F.rig;
    for (const q of r.pts || []) { q.x = mx(q.x); q.y = my(q.y); }
    for (const b of r.bs || []) for (const q of b.rope) { q.x = q.px = mx(q.x); q.y = q.py = my(q.y); }
    for (const q of r.cape || []) { q.x = q.px = mx(q.x); q.y = q.py = my(q.y); } // 망토
    for (const q of r.path || []) { q.x = mx(q.x); q.y = my(q.y); } // 털실을 걸 모서리·지난 자리·감아 들이는 끝
    if (r.p) r.p = [mx(r.p[0]), my(r.p[1])];
    if (r.reel) { r.reel.x = mx(r.reel.x); r.reel.y = my(r.reel.y); }
    if (F.key === "swing") { r.plan = null; r.want = null; } // 줄 타기: 겨눠 둔 놓을 자리는 옛 좌표다 — 버리고 다시 본다(없으면 당겨 솟구친다)
    if (F.goal) { F.goal.x = mx(F.goal.x); if (F.goal.fy != null) F.goal.fy = my(F.goal.fy); }
  }

  /* ----- 착지(사용자 결정 2026-12-16): 날다 내려앉을 때 다섯 가지 — 사뿐히·데굴데굴·짠·엉덩방아·히어로 -----
     내려앉는 순간(land) 한 곳에서 고른다: 내려앉는 빠르기·던져졌다 돌아왔나·어설픈가(바닥 가까이서 막 펴거나 갈아탔다, 풍선이 다 터졌다)로
     후보를 정하고 바로 앞에 쓴 것을 뺀다(fly-rig pickLand — 무게 없이). 모든 탈것이 같은 길이다. 사뿐히 말고는 c.landFx 동안 '내려앉음'
     상태를 늘리며 활동 자세와 같은 모양(mainP)을 준다 — 잡히거나 걷거나 활동하면 바로 끝(setMode). 움직임 줄이기면 사뿐히만(구르기·먼지 없이) */
  const LAND_DUR = { roll: 0.6, tada: 1.5, bump: 2.4, hero: 1.8 }; // 데굴데굴은 한 바퀴(BALL_*) 뒤 어질어질한 시간
  let landHint = -1e9;
  function landFxStart(imp, vx) {
    const c = cat, p = c.preLand, ride = c.fly, F = ride && ride.phase !== "close" ? ride : null, clumsy = time - landHint < 3 || (!!F && F.t < 0.9);
    c.preLand = null;
    landHint = -1e9;
    if (!p && !F && !clumsy && !(c.devLand && ride)) return; // 날지 않고 내려앉았다(점프·떨어짐): 늘 하던 대로
    const dropped = !ride || ride.phase === "close" || imp > 250 * S; // 탈것 없이·접고·세게 떨어져 닿았다(살며시 닿으면 사뿐히·짠만)
    let kind = p && p.kind;
    if (!p) { // 미리 안 고른 착지(터져서 떨어짐·별·비눗방울·낮아서 못 고름)
      kind = (!reduced.matches && c.devLand) || pickLand({ v: Math.hypot(imp, vx) / S, back: !!ride && ride.why === "back", clumsy, calm: reduced.matches }, c.lastLand, Math.random, dropped ? undefined : (k) => k === "soft" || k === "tada");
      c.devLand = null; // 개발자 칸이 정한 착지(devFly)는 한 번만
      c.lastLand = kind; c.lands = (c.lands || 0) + 1; // 바로 앞에 쓴 착지(다음엔 빼고 고른다)·고른 수(시험이 본다)
    }
    if (kind === "soft") return;
    const now = kind !== "tada" && !!(dropped || (p && p.dived)); // 떨어져 닿은 히어로·구르기·엉덩방아는 접기를 안 기다린다
    // 데굴데굴: 공 둘레만큼 한 바퀴(돈 각과 나아간 거리가 맞게). 그쪽 끝(벽·발판 끝)까지 모자라면 넓은 쪽으로, 그래도 모자라면 덜 나아간다.
    // 비스듬히 날아 들어왔으면(p.dived) 그 옆 빠르기로 이어 돈다(m0 = 시작 각속도 × 구르는 시간 — 3바퀴 몫을 안 넘게: 그 넘으면 거꾸로 돈다)
    const need = TAU * ballFloor(), room = (d) => Math.max(0, (d > 0 ? walkHi() - c.x : c.x - walkLo()) - 24 * S);
    const v0 = kind === "roll" && p && p.dived ? Math.abs(vx) : 0;
    let dir = Math.sign(vx) || c.face;
    if (!v0 && room(dir) < need && room(-dir) > room(dir)) dir = -dir;
    c.landFx = { kind, t: 0, dir, a: 0, rolled: null, x0: c.x, dist: Math.min(need, room(dir)), now, m0: Math.min(2.8 * TAU, (v0 * BALL_ROLL) / ballFloor()) };
    if (kind === "roll") { c.face = dir; c.turn.set(dir); c.squash.v = 0; c.crouch.set(0); if (now) c.fly = null; } // 돌아서는 중·착지 눌림 없이 바로 둥글게(남은 탈것은 치운다 — 공을 따라 돌면 안 된다)
  }
  /** 탈것이 다 접힌 뒤 동작을 시작한다(접는 동안 몸을 크게 움직이면 매단 풍선 줄·낙하산 갓이 몸 따라 휘둘린다) */
  function landFxGo(L) {
    const c = cat;
    L.go = true;
    if (L.kind === "hero") { c.squash.v -= 2.6; dustRing(c.x + c.face * 24 * S, floorY); }
    else if (L.kind === "bump") { c.squash.v -= 3.2; c.ears.forEach((e) => (e.v += 4)); }
    else if (L.kind === "tada") burst(c.head.x, c.head.y - 30 * S, 6, accentNow());
  }
  /** 히어로 착지의 먼지 고리: 바닥을 따라 양옆으로 퍼지는 먼지와 옅게 번지는 고리 */
  function dustRing(x, y) {
    for (let i = 0; i < 10; i++) { const d = i % 2 ? 1 : -1; effects.push({ kind: "puff", x: x + d * rand(4, 14) * S, y: y - rand(1, 4) * S, vx: d * rand(90, 190) * S, vy: -rand(8, 40) * S, t: 0, life: rand(0.5, 0.8), col: "#bba996", r: rand(2.6, 4) }); }
    leftovers.push({ kind: "dust", t: 0, life: 0.6, drawFront(k) {
      const rx = lerp(10, 58, smooth(k)) * S, ry = rx * 0.22, cy = y - ry, a = (1 - k) * 0.7 * edgeFade(x - rx, cy - ry, x + rx, cy + ry, 12 * S); // 아래 끝이 바닥선
      if (a <= 0.01) return;
      ctx.fillStyle = `rgba(187,169,150,${a})`; ctx.beginPath(); ctx.ellipse(x, cy, rx, ry, 0, 0, TAU); ctx.ellipse(x, cy, rx * 0.78, ry * 0.7, 0, 0, TAU); ctx.fill("evenodd");
    } });
  }
  /** 데굴데굴 구르는 중 몸이 돈 각(다 구르면 0 — 한 바퀴씩이라 모습은 그대로) */
  const rollRot = () => { const L = cat.landFx; return L && L.kind === "roll" && L.rolled == null ? cat.face * L.a : 0; };
  function landFxStep(dt) {
    const c = cat, L = c.landFx;
    if (c.fly && !L.now) { c.vx *= Math.exp(-dt * 10); c.x += c.vx * dt; walls(); return; } // 살며시 닿은 '짠': 탈것이 접히는 동안은 웅크려 기다린다
    if (!L.go) landFxGo(L);
    L.t += dt;
    if (L.kind === "roll" && L.rolled == null) { // 말고(BALL_IN) 한 바퀴(BALL_ROLL): 돈 만큼 나아간다
      const u = clamp((L.t - (L.m0 ? 0 : BALL_IN)) / BALL_ROLL, 0, 1); // 날아 들어온 속도가 있으면 닿자마자 돌며 만다
      L.a = (u * u * u - 2 * u * u + u) * L.m0 + TAU * smooth(u); // 시작 각속도 m0(속도 0 이면 매끄럽게 출발), 끝은 늘 0
      const x = L.x0 + L.dir * L.dist * (L.a / TAU);
      c.vx = (x - c.x) / dt; c.x = x; walls();
      if (u >= 1) { L.rolled = L.t; c.vx = 0; }
    } else { c.vx *= Math.exp(-dt * 10); c.x += c.vx * dt; walls(); }
    const end = L.kind === "roll" ? (L.rolled != null && L.t - L.rolled > LAND_DUR.roll) : L.t > LAND_DUR[L.kind];
    if (end) { setMode("idle"); walkIn(); } // landFx 도 비운다(setMode)
  }
  /** 착지 동작의 자세(활동 자세와 같은 모양) */
  function landFxPose() {
    if (cat.fly && !(cat.landFx && cat.landFx.now)) return null; // 탈것이 접히는 동안은 늘 하던 내려앉음
    const c = cat, L = c.landFx, u = L.t, out = L.kind === "roll" ? 1 : 1 - smooth((u - LAND_DUR[L.kind] + 0.3) / 0.3);
    if (L.kind === "roll") {
      const q = ballK(), k = ballR() / BALL_R;
      /** 공 안: 머리는 가슴께(몸 로컬 자리 — 구르면 같이 돈다). 펴는 만큼 목 자리로 */
      const head = (anc) => { const p = L2W((BALL_HEAD_AT[0] * k) / c.bd.bx, (BALL_HEAD_AT[1] * k) / c.bd.by); return [lerp(anc[0], p[0], q), lerp(anc[1], p[1], q)]; };
      if (L.rolled == null) return { loaf: true, head, tt: 0.3, ear: 0, lid: 1, expr: "happy" }; // 눈 꼭 감고 말아
      const w = Math.exp(-(u - L.rolled) * 3); // 어질어질: 고개가 흔들리다 멎는다
      return { sit: true, head, tt: 0.14 * Math.sin((u - L.rolled) * 9) * w, ear: -0.1, expr: "curious", tail: sitTail({ sway: 3 }) };
    }
    if (L.kind === "tada") { // 가슴을 펴고 앞발 하나를 번쩍 '짠', 꼬리를 세운다
      const r = smooth(u / 0.25) * out, paw = smooth((u - 0.12) / 0.18) * (1 - smooth((u - 0.75) / 0.2)) * out;
      return { tilt: -0.12 * r, tt: -0.2 * r, ear: 0.25, expr: "happy", feetW: paw, feet: { [NEAR_FRONT]: () => [c.head.x + c.face * 22 * S, c.head.y + 30 * S] },
        reach: { [NEAR_FRONT]: 1.3 }, pawFront: paw > 0.2 ? [NEAR_FRONT] : null, tail: TAIL_SIGNS.up };
    }
    if (L.kind === "bump") { // 엉덩방아: 쿠당 주저앉아 깜짝 → 멋쩍게 앞발로 털 고르기
      if (u < 0.75) return { sit: true, ear: -0.35, tt: -0.1, expr: "surprised", tail: { base: 175, curl: 6, hook: 4, sway: 0, flick: null, dyn: TAIL_CALM } };
      const g = smooth((u - 0.75) / 0.25) * out, lick = Math.sin((u - 0.75) * TAU * 2.2);
      return { sit: true, expr: "idle", lid: 0.6 * g, ear: 0.02, tt: 0.22 * g, feetW: g, feet: { [NEAR_FRONT]: () => [c.head.x + c.face * (16 + 3 * lick) * S, c.head.y + (20 - 4 * lick) * S] },
        reach: { [NEAR_FRONT]: 1.3 }, pawFront: g > 0.3 ? [NEAR_FRONT] : null, tail: sitTail({ sway: 2 }) };
    }
    // 히어로: 한쪽 무릎을 꿇고 앞발로 바닥을 쿵 → 잠깐 멈췄다 → 고개를 든다(웃는 눈, 꼬리를 세운다)
    const down = smooth(u / 0.08) * out, up = smooth((u - 0.95) / 0.45);
    return { dy: (9 - 6 * up) * down, tilt: (0.3 - 0.22 * up) * down, tt: (0.35 - 0.5 * up) * down, ear: -0.15 + 0.35 * up, lid: 0.45 * (1 - up), expr: up > 0.6 ? "happy" : "idle",
      feetW: (1 - 0.7 * up) * down, feet: { [NEAR_FRONT]: () => [ahead(36), floorY - PAW.ry * S] }, reach: { [NEAR_FRONT]: 1.25 },
      tail: up > 0.5 ? TAIL_SIGNS.up : { base: 190, curl: 4, hook: 6, sway: 0, flick: null, dyn: TAIL_CALM } };
  }

  /* ---------- 얼굴 (실루엣 위, 본 화면에 그린다) ---------- */
  /** 눈 테두리 색: 눈 색의 채도는 그대로 두고 명도만 낮춘다(탁해지지 않게). 노랑 → 진한 금빛, 파랑 → 짙은 파랑. */
  const eyeEdgeCache = {};
  function eyeEdge(hex, lf = 0.78) { // lf: 명도 배율(1 이면 눈 색 그대로)
    const key = hex + lf.toFixed(2);
    if (eyeEdgeCache[key]) return eyeEdgeCache[key];
    const [h, sat, l] = hueSat(hex);
    // 아주 어두운 눈 색(직접 고른 색): 명도를 더 낮추면 검은 털에서 눈이 털에 묻혀 안 보이니, 어두울수록 테두리를 밝게 돌려 윤곽이 남게 한다
    // (색은 그대로, 가장자리만 — 사용자 취향을 안 막는다). 기본 넷은 다 밝아(명도 0.58↑) 그대로
    const dark = clamp((0.34 - l) / 0.2, 0, 1), le = lerp(l * lf, Math.min(0.62, l + 0.4), dark);
    return (eyeEdgeCache[key] = `hsl(${Math.round(h)}, ${Math.round(sat * 100)}%, ${Math.round(le * 100)}%)`);
  }
  /** 지금 테마 그림자 색(rgba(..., 알파))의 알파 0..1 */
  const shadowAlpha = () => { const m = /([\d.]+)\s*\)\s*$/.exec(theme.shadow); return m ? Math.min(1, +m[1]) : 0.2; };
  const EYE_HALF = 12.5; // 두 눈 사이 반쪽 거리(머리 좌표)
  /**
   * 지금 눈의 생김(눈 가운데 기준 px): 눈꺼풀·눈동자·반짝임. 그리기(drawEye)와 도트로 줄이기(pixelEyes)가 같은 값을 쓴다.
   * out = 바깥쪽이 x 의 + 쪽이면 1, 아니면 -1. flat = 윗눈꺼풀을 거의 곧게(픽셀 모드)
   */
  function eyeNow(out, flat) {
    const c = cat, R = 10 * S * headSize(), lid = c.lid.x, sm = c.smile.x, T = 0.27 * R, RL = 1.35 * R, shape = c.eyeShape;
    // 위 눈꺼풀만 거의 곧게(RLU). 아래 눈꺼풀(웃는 눈)까지 곧게 하면 ^ 모양이 반달 덩어리가 된다 — 웃는 눈의 아치는 이 곡선에서 나온다
    // (사용자 2026-12-21: 픽셀 모드에서 눈웃음이 이상하다)
    const RLU = (flat ? 5 : 1.35) * R;
    // 웃을 땐 아래 눈꺼풀이 올라오는 동시에 위 눈꺼풀도 눈 윗선 모양 그대로 내려와서, 둘이 가운데서 만나 아치(^)가 눈 한가운데 남는다
    const cS = lerp(0, 0.86 * R, sm), yU = lerp(lidRest(shape, clamp(c.eyeWide.x, 0, 1)) * R, R - T, lid), yD = lerp(1.08 * R, -0.14 * R + T, sm);
    // 위 눈꺼풀이 휜 정도: 뜬 쪽에선 눈 윗선처럼 둥글게 덮고(음수: 옆이 처진다 — 나른한 눈), 반 넘게 내려오면 곧아졌다가 감으면 아래로 처진 ‿(+1).
    // 늘 처진 곡선이면 조금 내려온 단계에서 가운데만 눈을 파먹어 윗선이 물결쳤고, 반쯤 감으면 안쪽·바깥쪽이 솟아 화난 눈이 됐다(사용자 2026-12-22).
    // 시큰둥할 땐(lidCross) 둥근 만큼만 편다. 픽셀 모드는 곧은 선 그대로. 올라간 눈·시크한 눈은 둥글게 덮지 않고 제 윗선(lidDrop) 그대로 내려온다
    const round = lerp(-1.4, 1, smooth((lid - 0.45) / 0.45)), bend = shape !== "round" ? Math.max(0, round) : flat ? 1 : round < 0 ? round * (1 - clamp(c.lidCross.x, 0, 1)) : round;
    const sag = (rl, x) => rl - Math.sqrt(Math.max(0, rl * rl - x * x));
    const lidAt = (x) => yU - bend * sag(RLU, x) + (bend < 0 ? 0.16 * R * bend : 0) + lidDrop(shape, (x * out) / R, lid) * R; // 둥글게 덮는 만큼 가운데를 올려 덮이는 넓이는 그대로
    const lowAt = (x) => yD + sag(RL, x);
    const pr = clamp(R * 0.74 * c.pupilSize.x, R * 0.32, R - 1.4 * S);
    let px = c.pupil.x * S, py = c.pupil.y * S;
    const reach = R - pr - 0.8 * S, mm = Math.hypot(px, py);
    if (mm > reach) { px *= reach / mm; py *= reach / mm; }
    // 웃을 땐 눈동자가 아래 눈꺼풀 뒤로 숨는다: 지워 가며 흐리게 하면 눈 색과 섞여 탁해진다. 감을 땐 제자리에서 눈꺼풀에 덮인다
    // (위로 숨기면 눈꺼풀이 다 오기 전에 눈동자가 먼저 사라져, 0.65~0.85 에 머물면 눈을 까뒤집은 노란 반달이 됐다 — 사용자: 세수할 때 무섭다)
    py += smooth((sm - 0.5) / 0.4) * 1.05 * R;
    // 반짝임은 내려오는 눈꺼풀 바로 밑으로 밀려 내려간다(반으로 잘린 점이 남지 않게). 눈동자 가운데까지만 — 그다음엔 덮인다
    const gx = px - pr * 0.4, gy = py - pr * 0.45, free = shape === "round" && (flat || lid <= 0.001);
    const spark = free ? gy : clamp(lidAt(clamp(gx, -R, R)) + 2.6 * S, gy, Math.max(gy, py));
    // lit = 반짝임이 눈꺼풀에 안 걸렸다: 도트에선 반쯤 잘린 반짝임이 얼룩으로 남아, 걸리면 안 그린다
    return { R, T, lid, sm, shape, cS, yU, yD, lidAt, lowAt, tail: tailLen(shape, lid, sm), pr, px, py, gx, gy: spark, lit: Math.max(lid, sm) < 0.98 && spark > yU + 1.2 * S && spark < yD - 1.2 * S };
  }
  function drawEye(ex, ey) {
    const c = cat, xp = expression(), iris = c.eye.c, e = H2W(ex, ey), out = Math.sign(ex - FO), flat = PIXDRAW || FLAT_LIDS, E = eyeNow(out, flat), { R, T, lid, sm, tail } = E;
    const sx = Math.max(0.15, Math.abs(c.turn.x)) * (Math.sign(c.turn.x) || 1);
    ctx.save(); ctx.translate(e[0], e[1]); ctx.rotate(c.headRot); ctx.scale(sx, 1);
    ctx.lineCap = "round"; ctx.strokeStyle = iris;
    if (xp === "dizzy") { // 어질어질 뱅글뱅글
      ctx.lineWidth = 2 * S; ctx.beginPath();
      for (let a = 0; a <= TAU * 2.4; a += 0.25) { const r = R * 0.85 * (a / (TAU * 2.4)), q = a + time * 7; a ? ctx.lineTo(Math.cos(q) * r, Math.sin(q) * r) : ctx.moveTo(0, 0); }
      ctx.stroke(); ctx.restore(); return;
    }
    // 눈꺼풀: 위 눈꺼풀(감기·졸림·깜빡)은 위에서 내려오고, 아래 눈꺼풀(웃음)은 아래에서 올라온다. 덮지 않고 오려 내기만 해서
    // 가려진 쪽엔 밑의 털·무늬가 그대로 보인다. 눈꺼풀 가장자리는 눈보다 완만한 곡선이라, 끝까지 닫히면 남는 모양이
    // 가운데가 도톰하고 양 끝이 뾰족한 초승달(감은 눈 ‿, 웃는 눈 ^)이 된다 → 뜬 눈에서 닫히며 자연스럽게 바뀐다.
    // 픽셀 모드: 눈꺼풀 선을 더 완만하게(사용자 2026-12-19: 찡그리는 각도가 조금 더 완만하면) — 가파른 곡선은 잔 칸에서 계단이 져 눈알을 파먹은 것처럼 보였다
    const N = 16, X = (tail ? 1.3 : 1.05) * R, xs = Array.from({ length: N + 1 }, (_, i) => -X + (2 * X * i) / N), shut = lid > 0.001 || E.shape !== "round";
    // 픽셀 모드의 올라간 눈·시크한 눈은 윗선을 도트 쪽에서 자른다(pixelEyes 의 shape). 여기선 그 선 위까지 넉넉히 칠해 둔다
    const lift = PIXDRAW && E.shape !== "round" ? 0.18 * R * (1 - lid) : 0, lidAt = (x) => E.lidAt(x) - lift;
    // 웃을 때 내려오는 눈 윗선. 눈꼬리가 있는 동안은 그 위로 비켜 간다 — 꼬리는 제 길이로 줄어든다
    const archAt = (x) => E.cS - Math.sqrt(Math.max(0, R * R - x * x)) - (tail ? R * Math.min(1, tail / 0.3) * smooth(((x * out) / R - 0.8) / 0.2) : 0);
    const trace = (p, at) => { for (const x of xs) p.lineTo(x, at(x)); };
    const keep = (at, far) => { const p = new Path2D(); p.moveTo(-X, far); trace(p, at); p.lineTo(X, far); p.closePath(); ctx.clip(p); };
    const region = new Path2D();
    if (tail) { for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, r = R * edgeAt(a, tail, E.yU / R); region.lineTo(out * Math.cos(a) * r, Math.sin(a) * r); } region.closePath(); }
    else region.arc(0, 0, R, 0, TAU);
    ctx.clip(region);
    if (shut) keep(lidAt, 2 * R);
    if (sm > 0.001) { keep(E.lowAt, -2 * R); keep(archAt, 2 * R); }
    ctx.fillStyle = iris; ctx.fillRect(-X, -X, 2 * X, 2 * X);
    if (Math.max(lid, sm) < 0.98) {
      ctx.beginPath(); ctx.arc(E.px, E.py, E.pr, 0, TAU); ctx.fillStyle = INK; ctx.fill();
      if (E.lit || !flat) { ctx.beginPath(); ctx.arc(E.gx, E.gy, 1.6 * S, 0, TAU); ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.fill(); }
    }
    // 눈꺼풀 가장자리: 실제 고양이 눈꺼풀 끝은 검다. 닫힐수록 눈꺼풀 끝에 검은 띠가 붙어 같이 움직여서,
    // 다 닫히면 남은 초승달이 검게 된다(눈 색을 검정과 섞지 않으니 중간에 탁해지지 않는다)
    const kU = smooth((lid - 0.35) / 0.65), kD = smooth((sm - 0.35) / 0.65);
    const band = (at, dir, k) => {
      // 픽셀 모드·완만한 눈꺼풀: 검은 띠를 얇게 — 반쯤 감은 눈이 도트에서 검은 쐐기처럼 뭉치지 않고 눈 색이 보이게(사용자 2026-12-19: 신문 읽는 눈이 이상하다)
      const bt = T * 1.08 * k * (dir > 0 && flat ? 0.4 : 1), p = new Path2D();
      trace(p, at); for (let i = N; i >= 0; i--) p.lineTo(xs[i], at(xs[i]) + dir * bt);
      p.closePath(); ctx.fillStyle = INK; ctx.fill(p);
    };
    if (kU > 0.001) band(lidAt, 1, kU);
    if (kD > 0.001) band(E.lowAt, -1, kD);
    // 테두리: 머리카락처럼 아주 얇게, 눈 색보다 명도만 낮춘 색. 보이는 모양(눈 ∩ 눈꺼풀)의 가장자리를 다 두른다 → 감은 눈·웃는 눈도
    // (오려 낸 안쪽에만 그려지므로 두 배 굵기로 긋는다)
    // 닫힐수록 테두리는 눈 색 그대로(명도만 원래대로)·조금 굵게: 검은 초승달 둘레에 눈 색이 남아 검은 털에서도 보인다
    const kS = Math.max(kU, kD), ew = lerp(0.32, 0.62, kS) * S;
    ctx.strokeStyle = eyeEdge(iris, lerp(0.78, 1, kS)); ctx.lineWidth = 2 * ew;
    ctx.stroke(region);
    const rim = (at) => { ctx.beginPath(); ctx.moveTo(-X, at(-X)); trace(ctx, at); ctx.stroke(); };
    if (sm > 0.001) { rim(E.lowAt); rim(archAt); }
    // 올라간 눈·시크한 눈은 눈동자가 늘 윗선에 닿아, 가는 테두리로는 그 선이 끊겨 보인다 — 뜬 동안은 조금 굵게
    if (shut) { if (E.shape !== "round") ctx.lineWidth = Math.max(2 * ew, 1.7 * S * (1 - kU)); rim(lidAt); }
    ctx.restore();
  }

  /** 수염: 한쪽에 세 가닥. 실제 수염처럼 뿌리는 굵고 끝으로 갈수록 가늘어지며(테이퍼) 살짝 휜다.
   *  뿌리를 위아래로 나눠 한 점에 모이지 않게, 색은 털 색과 상관없이 같은 회색(곱하기로 털 색이 살짝 배어든다). */
  /** 수염 가닥마다의 가운데 선(세계 좌표, 뿌리→끝): 그림과 같은 자리. 도트로 줄일 때 가는 선으로 따로 긋는 데 쓴다(pixelate 의 lines) */
  function whiskerLines() {
    const c = cat, N = 8, out = [];
    for (const side of [-1, 1]) for (const [a0, len, rx, ry, bend] of [[-14, 21, 18.5, 8.5, -1.5], [1, 23, 19.5, 11, 1.5], [14, 20, 18.5, 13.5, 3]]) {
      const a = a0 * DEG + c.whisk.x, dx = Math.cos(a) * side, dy = Math.sin(a), ax = FO + side * rx, ay = ry, P = [];
      for (let i = 0; i <= N; i++) { const t = i / N; P.push(H2W(ax + dx * len * t, ay + dy * len * t + bend * t * t)); }
      out.push(P);
    }
    return out;
  }
  function whiskers() {
    const c = cat, N = 8, q = ballK();
    if (q > 0.9) return; // 공: 수염은 접어 넣는다
    ctx.save(); ctx.globalAlpha *= 1 - q; ctx.fillStyle = WHISKER;
    for (const side of [-1, 1]) {
      const path = new Path2D();
      // [각도, 길이, 뿌리 x, 뿌리 y, 휨(+면 끝이 아래로)]
      for (const [a0, len, rx, ry, bend] of [[-14, 21, 18.5, 8.5, -1.5], [1, 23, 19.5, 11, 1.5], [14, 20, 18.5, 13.5, 3]]) {
        const a = a0 * DEG + c.whisk.x, dx = Math.cos(a) * side, dy = Math.sin(a), ax = FO + side * rx, ay = ry;
        const P = [];
        for (let i = 0; i <= N; i++) { const t = i / N; P.push(H2W(ax + dx * len * t, ay + dy * len * t + bend * t * t)); }
        const L = [], R = [];
        for (let i = 0; i <= N; i++) {
          const q0 = P[Math.max(0, i - 1)], q1 = P[Math.min(N, i + 1)];
          let tx = q1[0] - q0[0], ty = q1[1] - q0[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          const w = lerp(1.15, 0.12, Math.pow(i / N, 0.85)) * 0.5 * S;
          L.push([P[i][0] - ty * w, P[i][1] + tx * w]); R.push([P[i][0] + ty * w, P[i][1] - tx * w]);
        }
        // 한 외곽선으로: 한쪽 가장자리 → 끝 → 반대 가장자리 → 뿌리는 반원으로 둥글게 닫는다
        // (뿌리에 원을 따로 겹쳐 그리면 감는 방향이 반대인 곳이 지워져 뿌리가 깨져 보인다)
        path.moveTo(L[0][0], L[0][1]); for (const q of L) path.lineTo(q[0], q[1]);
        for (let i = N; i >= 0; i--) path.lineTo(R[i][0], R[i][1]);
        const w0 = Math.hypot(L[0][0] - P[0][0], L[0][1] - P[0][1]), aR = Math.atan2(R[0][1] - P[0][1], R[0][0] - P[0][0]), aL = Math.atan2(L[0][1] - P[0][1], L[0][0] - P[0][0]);
        const aB = Math.atan2(P[0][1] - P[1][1], P[0][0] - P[1][0]), cw = (((aB - aR) % TAU) + TAU) % TAU < (((aL - aR) % TAU) + TAU) % TAU; // 뒤쪽(뿌리 바깥)으로 도는 방향
        path.arc(P[0][0], P[0][1], w0, aR, aL, !cw);
        path.closePath();
      }
      // 회색을 곱하기로 깔아 밑의 털 색이 살짝 배어들게 하고(밝은 털에선 따뜻한 회색, 배경에선 회색),
      // 같은 회색을 옅게 한 번 더 얹어 검은 털 위에서도 묻히지 않게
      const A = 1 - q, dk = c.coatTex.whiskDark[side < 0 ? 0 : 1];
      ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = 0.9 * A * (1 - dk); ctx.fill(path);
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 0.3 * A * (1 - dk); ctx.fill(path);
      if (dk > 0.01) { ctx.fillStyle = WHISKER_LIGHT; ctx.globalAlpha = 0.72 * A * dk; ctx.fill(path); ctx.fillStyle = WHISKER; }
    }
    ctx.restore();
  }

  function drawFace() {
    const c = cat, xp = expression();
    // 수염: 털 색과 상관없이 같은 회색. 픽셀 모드에선 뺀다 — 도트 한 칸보다 가늘어 점점이 남는다(사용자 2026-12-19)
    if (WHISKERS && !PIXDRAW) whiskers();

    const bk = c.smile.x;
    if (bk > 0.02) { // 볼터치: 가장자리가 털에 번지는 블러셔(웃는 눈과 같이 서서히)
      const tsx = Math.max(0.15, Math.abs(c.turn.x)), r = 4.6 * S * headSize();
      for (const bx of [-21, 21]) {
        const p = H2W(bx + FO, 9.5);
        ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(c.headRot); ctx.scale(1.7 * tsx, 1);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(242, 128, 150, ${(0.5 * bk).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(242, 128, 150, ${(0.3 * bk).toFixed(3)})`);
        g.addColorStop(1, "rgba(242, 128, 150, 0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
      }
    }

    drawEye(-EYE_HALF + FO, 0); drawEye(EYE_HALF + FO, 0);

    // 입은 그리지 않는다: 네코는 눈과 꼬리(꼬리 언어)·귀로만 감정을 보여 준다. 예외 둘 — 파일을 물려줄 때 '와앙'(§7, 사용자),
    // 캣휠에서 달리다 숨 고를 때 헥헥(활동 자세 pant, 사용자)
    const mo = Math.max(gape, (c.actP && c.actP.pant) || 0);
    if (mo > 0.02) {
      const p = H2W(FO, 13.5), w = 5 * S, h = 6.2 * S * mo;
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(c.headRot);
      ctx.fillStyle = "#4a2a33"; ctx.beginPath(); ctx.ellipse(0, h * 0.45, w, h, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "#f08aa0"; ctx.beginPath(); ctx.ellipse(0, h * 1.05, w * 0.62, h * 0.42, 0, 0, TAU); ctx.fill(); // 혀
      ctx.restore();
    }
  }

  function drawEffects() {} // 앱: 잘 때 z, 탭할 때 '냥!' 글자는 그리지 않는다

  function drawRigOverlay() {
    const c = cat, col = theme.rig || "#2f86b8";
    ctx.save(); ctx.lineWidth = 1.5; ctx.strokeStyle = col; ctx.fillStyle = col; ctx.globalAlpha = 0.9;
    const dot = (p, r = 3) => { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill(); };
    for (const L of c.legs) {
      ctx.beginPath(); ctx.moveTo(L.hipW[0], L.hipW[1]); ctx.lineTo(L.knee[0], L.knee[1]); ctx.lineTo(L.footW[0], L.footW[1]); ctx.stroke();
      dot(L.hipW); dot(L.knee, 2.5); dot(L.footW, 2.5);
    }
    ctx.beginPath(); c.tail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    c.tail.forEach((p) => dot([p.x, p.y], 2));
    const body = [c.x, c.y], neck = L2W(SCRUFF[0], SCRUFF[1]), hd = [c.head.x, c.head.y];
    ctx.beginPath(); ctx.moveTo(c.tail[0].x, c.tail[0].y); ctx.lineTo(body[0], body[1]); ctx.lineTo(neck[0], neck[1]); ctx.lineTo(hd[0], hd[1]); ctx.stroke();
    dot(body, 4); dot(hd, 4);
    ctx.globalAlpha = 0.5; // 출렁임 점: 뼈대 자리(작은 점)와 실제 자리(선)
    for (const j of c.jig) { ctx.beginPath(); ctx.moveTo(j.gx, j.gy); ctx.lineTo(j.gx + j.ox, j.gy + j.oy); ctx.stroke(); dot([j.gx, j.gy], 1.2); }
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(neck[0], neck[1], 6, 0, TAU); ctx.stroke(); dot(neck, 2);
    const lb = [hd[0] - c.face * 52 * S, hd[1] - 46 * S];
    ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(neck[0], neck[1]); ctx.lineTo(lb[0], lb[1] + 4); ctx.stroke(); ctx.globalAlpha = 0.9;
    ctx.font = "600 12px " + getComputedStyle(document.body).fontFamily; ctx.textAlign = "center";
    ctx.fillText("목덜미 (잡는 점)", lb[0], lb[1]);
    ctx.restore();
  }

  function draw() {
    const c = cat;
    if (AWAY) { drawAway(); return; }
    if (WORLD) placeRegion();
    baseXf();
    const PG = (pixNow = pixelGrid()); // 픽셀 모드면 이번 프레임의 도트 격자(아니면 null)
    setShapePixel(ctx, PG ? PG.base : 0, PG ? PG.fine : 1); // 선물·액자·가구·꿈 속 물건도 같은 크기의 도트로(gift-shape)
    if (DESKTOP) ctx.clearRect(RX, RY, RW, RH);
    else {
      const g = ctx.createRadialGradient(W / 2, floorY - 80 * S, 20, W / 2, floorY - 80 * S, Math.max(W, H) * 0.75);
      g.addColorStop(0, theme["stage-hi"]); g.addColorStop(1, theme["stage-lo"]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = theme.floor; ctx.fillRect(0, floorY, W, H - floorY);
    }
    // 캣휠 안(달리는 중·숨 고르는 중): 고양이를 바퀴 원으로 잘라 꼬리·머리가 테 밖으로 안 나온다. 테 안쪽 고리는 앞 겹이 덮는다.
    // 들고 날 때는 앞 겹과 같이(inV) 원을 크게 했다가 줄여 튀지 않게. 둥근 레일 위라 바닥 그림자는 없다(테 밖으로 삐져나왔다)
    if (wallG) drawWallLayer(); else drawDecor(ctx, false, true); // 벽 선물: 가구 뒤
    const wf = furniture.find((f) => f.kind === "wheel" && f.inV > 0), onWheel = !!c.perch && furniture.some((f) => f.id === c.perch.fid && f.kind === "wheel");
    const lowest = Math.max(...c.legs.map((L) => L.footW[1])) + PAW.ry * S;
    const k = clamp(1 - Math.max(0, floorY - lowest) / (240 * S), 0.25, 1);
    const onVac = !!(c.act && c.act.key === "vacuum" && c.act.on); // 로봇청소기 위: 그림자는 청소기가 바닥에 드리운다(고양이 발밑 그림자는 허공에 뜬다)
    if (!onWheel && !onVac && !doorway.gone) { // 바닥 그림자: 그림판 아래 끝에 걸리면 — 마당(들려 올라가 그림판이 바닥 위로 떴다)은 옅어지고, 방(무대 바닥 바로 밑이 끝)은 납작해진다
      const ry0 = 6.5 * S * (0.55 + 0.45 * k), sy = floorY + 1.5 * S, room = paneBox()[3] - sy, ry = WORLD ? ry0 : Math.min(ry0, room), a = WORLD ? k * smooth((room - ry0) / (10 * S)) : k;
      const q = ballK(); // 공: 그림자도 좁게
      const sx = c.x + clamp(c.turn.x, -1, 1) * 6 * S * (1 - q); // 몸이 도는 만큼 따라 옮긴다 — 보는 쪽(c.face)을 바로 쓰면 돌아설 때마다 그림자가 한 장 만에 튀었다
      if (PG) { if (a > 0 && ry > 0) pixelShadow(PG, a, { k, x: sx, sy, rxk: lerp(1, 0.65, q), ry }); } // 픽셀 모드: 같은 격자의 도트 타원
      else if (a > 0 && ry > 0) {
        ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = theme.shadow;
        ctx.beginPath(); ctx.ellipse(sx, sy, 58 * S * (0.55 + 0.45 * k) * lerp(1, 0.65, q), ry, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    drawFurnitureBack();
    drawDecor();
    // 픽셀 모드: 활동 소품도 도트로 — 격자는 세계에 붙인다(고양이가 걸어도 소품은 제자리). 그릴 게 없으면 겹을 만들지 않는다
    const PW = PG && { ...PG, prop: true, cell: PG.base, ax: Math.round(-RX * DPR) };
    if (signOut) { const k = 1 - (time - signOut.t) / SIGN_OUT; if (k > 0) drawSign(signOut.x, signOut.music, [k, k]); else signOut = null; }
    if (doorway.door && doorway.door.grow > 0.03) paintDoor(PW); // 막 솟기 시작한 문은 납작해 흰 조각으로만 보인다
    if (!doorway.gone) doorway.within(ctx, () => drawCatAll(PG, PW, wf));
    drawDecor(ctx, true); // 뒤에 숨기: 고양이 앞에 오는 물건
    drawEffects();
    // 낚싯대 바구니·막대·실·장난감은 맨 위(사용자: 캣휠 뒤로 막대가 박혀 보였다) — 가구(정지 층·엔진 가구 앞 겹)·선물·고양이보다 앞.
    // 꽂혀 있을 땐 막대 아래가 바구니 앞면 뒤로 들어가고, 잡았거나 돌아가는 중엔 바구니보다도 앞. 물고 있으면 장난감이 입 앞에
    const paintToys = () => { drawBasket(); if (wand && wandOn() && (wand.held || wand.back > 0)) drawWand(); };
    if (!PW || !wandOn() || !pixelLayer(pixLayers.toys, PW, stagePoints, paintToys, false)) paintToys();
    if (PG && pixFx) drawPixelSparkle(PG);
    if (showRig) drawRigOverlay();
  }

  /** 고양이 문. 고양이보다 먼저 그린다. 픽셀 모드면 도트로 */
  function paintDoor(PW) {
    const paint = () => doorway.draw(ctx, { dark: themeDark, ptc });
    if (!PW || !pixelLayer(pixLayers.door, PW, (add) => doorway.reach(add), paint, false)) paint();
  }
  /** 고양이와 고양이에 딸린 것(활동 소품·탈것·효과)을 뒤에서 앞으로. PG·PW = 픽셀 모드의 도트 격자(고양이·소품), wf = 들어가 있는 캣휠 */
  function drawCatAll(PG, PW, wf) {
    const c = cat;
    if (!PW || !hasActBack() || !pixelLayer(pixLayers.back, tinyBack() ? { ...PW, tiny: pixelTiny(PG.base) } : PW, stagePoints, drawActBack, false)) drawActBack();
    // 탈것의 고양이 뒤 부분(낙하산 갓·줄, 먼 날개, 풍선과 줄, 종이비행기): 픽셀 모드에선 이것도 도트로 — 전엔 본 캔버스에 바로 그려, 등에 멘 것·가까운 날개
    // (고양이 겹)는 도트인데 이쪽만 매끈했다(사용자 2026-12-21: 풍선 도트 적용 안됐다). 격자는 고양이와 같다(탈것은 고양이를 따라다닌다 — 세계에 붙이면 날 때마다 일렁인다)
    const flyBack = () => drawFly("back");
    if (!PG || !c.fly || !pixelLayer(pixLayers.ride, { ...PG, prop: true, cell: PG.base }, ridePoints, flyBack, false)) flyBack();
    if (wf) { const wc = FA.wheelCircle(S, wf.slotW); ctx.save(); ctx.beginPath(); ctx.arc(wf.x, BASE_Y + wc.dy, wc.r * (1 + 2.5 * (1 - wf.inV)), 0, TAU); ctx.clip(); }
    // 상자 안(상자 놀이): 테두리 아래는 상자 앞벽 폭(바닥까지), 그 위는 머리 둘레만 보인다 — 상자는 칸에 맞춰 크기가 정해져 몸·털이
    // 옆·바닥 밑으로 비쳤다(사용자: 몸통이 밖으로 빠져나옴). 상자 밖에서 솟은 꼬리·등도 안 보인다(테두리·상자 끝에서 잘린 꼬리가 떠 보였다).
    // 머리·귀·수염·걸친 앞발은 상자보다 넓어도 그대로. 들고 날 땐 inV 로 자르는 자리를 넓혔다 좁힌다
    const bf = !wf && furniture.find((f) => (f.kind === "box" || f.kind === "free") && f.inV > 0);
    if (bf) {
      // 테두리 선은 2·S 위로: 상자 밖 등 윗선이 테두리 높이에서 가는 줄로 비쳤다(상자 안은 앞벽 위로 보여도 상자 안이다). 자유 가구는 숨기 입구로
      const o = bf.kind === "box" ? FA.boxOpening(S, bf.slotW) : freeOpening(bf), m = (1 - bf.inV) * W, rim = BASE_Y + o.rim - 2 * S, hr = 62 * S + m;
      ctx.save(); ctx.beginPath();
      ctx.rect(bf.x + o.x0 - m, rim - m, o.x1 - o.x0 + 2 * m, BASE_Y + S - rim + 2 * m); // 테두리 아래: 상자 폭, 바닥까지
      const dy = rim + m - c.head.y; // 테두리 위: 머리 둘레 원의 테두리 위쪽(활꼴) — 원이 테두리 아래로 내려가 상자 옆 몸까지 보이지 않게
      if (dy >= hr) { ctx.moveTo(c.head.x + hr, c.head.y); ctx.arc(c.head.x, c.head.y, hr, 0, TAU); }
      else if (dy > -hr) { const a = Math.asin(dy / hr); ctx.moveTo(c.head.x - Math.cos(a) * hr, c.head.y + dy); ctx.arc(c.head.x, c.head.y, hr, Math.PI - a, TAU + a); ctx.closePath(); }
      ctx.clip();
    }
    const inBox = !bf && !!c.act?.box && !c.act.fbox; // 놀이 상자(뒤지기·천둥 포함): 상자 밑(바닥선 아래)으로 털이 안 비치게
    if (inBox) { ctx.save(); ctx.beginPath(); ctx.rect(RX, RY, RW, floorY - RY); ctx.clip(); }
    // 입에 문 물건은 고양이와 같은 겹: 상자 앞벽·가구 앞 겹·캣휠 테·내민 앞발·앞에 숨기 물건이 고양이처럼 가린다
    // (맨 앞에 그리면 상자에 들어가 뒤질 때 문 물건만 상자 밖으로 보였다 — 사용자)
    // 픽셀 모드: 이 셋(고양이·얼굴·문 것)만 따로 그려 도트로 줄여 찍는다 — 위의 오려 내기(캣휠·상자)는 찍을 때 그대로 먹는다
    // 픽셀 모드의 타는 비눗방울: 고양이 겹엔 반투명 칸이 없어 막이 통째로 사라진다 — 고양이 겹에선 빼고(rideBubbleApart) 그 위에 겹 하나로 따로 찍는다
    const rb = PG && c.fly && c.fly.key === "bubble" && !c.fly.rig.gone && c.fly.rig.b.r > 1 ? c.fly.rig.b : null;
    rideBubbleApart = !!rb;
    try { if (!PG || !pixelLayer(pixLayers.cat, PG, catPoints, paintCat, true)) paintCat(); } finally { rideBubbleApart = false; }
    if (inBox) ctx.restore();
    if (wf || bf) ctx.restore();
    if (rb) { const T = rideBubbleTex(); drawBubbleCells({ ...PG, cell: PG.base }, rb, T, { pad: T.pad, face: 0.26, rimAt: 0.965, two: true }); } // 큰 방울은 고양이를 덮으니 안쪽 면을 한 단계 옅게
    const dreaming = !!dreamC && dreamV > 0.01;
    // 효과(음표·하트)는 따로: 큰 도트로 줄이면 가는 기둥·꼬리가 먹혀 끊겨 보이고, 1초 15번만 갱신하면 떠오르는 움직임이 뚝뚝 끊긴다
    // (사용자 2026-12-19: 음표랑 하트 끊겨 보인다). 잔 칸으로, 매 프레임 새로 줄인다 — 작아서 싸다
    const fxApart = !!PW && effects.length > 0;
    const paintFront = () => {
      wandPix.length = 0;
      drawActFront(fxApart);
      if (dreaming) DR.drawDream(ctx, c.head.x, c.head.y, S, { face: c.face, k: dreamV, t: reduced.matches ? 0 : time, dark: themeDark, W, H, content: dreamC });
    };
    // 픽셀 모드의 비눗방울과 막대: 앞 소품 겹에서 빼고 잔 칸에 맞춰 직접 찍는다(drawBubbleCells·drawWandCells — 줄인 그림은 테두리가 끊기고 고리가 메워졌다).
    // 놀이가 끝나고 떠다니는 방울도 늘 이 겹을 탄다(전엔 앞 소품 겹을 만들 까닭이 없으면 본 캔버스에 매끈하게 그려졌다 — 도트가 됐다 안 됐다 했다)
    bubblesApart = !!PW && bubbles.length > 0;
    try { if (!PW || !hasActFront(dreaming) || !pixelLayer(pixLayers.front, PW, stagePoints, paintFront, false)) paintFront(); } finally { bubblesApart = false; }
    if (PW) {
      const G = { ...PW, cell: PG.base / PG.fine };
      if (hasActFront(dreaming)) for (const w of wandPix) drawWandCells(G, w);
      bubbles.forEach((b, i) => drawBubbleCells(G, b, bubbleTex(), { front: bubbles.slice(i + 1) }));
    }
    // 음표는 윤곽선 없는 겹으로 따로: 가는 기둥·꼬리 둘레에 짙은 윤곽선이 붙으면 사이가 메워져 덩어리가 된다. 칸에 맞춰 찍으니 덜 덮인 칸(keep 아래)은 옅은 칸뿐이다 — 들고 날 때 반투명 단계로 옅어진다
    const fxG = fxApart && { ...PW, cell: PG.base / PG.fine, fine: 1, thin: true, fresh: true }, notes = fxApart ? effects.filter((e) => e.kind === "note") : [];
    const paintFx = () => { for (const e of effects) if (e.kind !== "note") drawEffect(e); }, paintNotes = () => { for (const e of notes) drawEffect(e); };
    if (fxApart && notes.length < effects.length && !pixelLayer(pixLayers.fx, fxG, stagePoints, paintFx, false)) paintFx();
    if (notes.length && !pixelLayer(pixLayers.notes, { ...fxG, noLine: true, keep: 0.9 }, (add) => { for (const e of notes) add(e.x, e.y, effectR(e) * 1.2); }, paintNotes, false)) paintNotes();
  }

  /* ---------- 산책 중 팻말(화면 모드 마당) ----------
     화면 자리에서 산책 나가면 고양이가 그냥 사라져 산책 간 줄 몰랐다. 그동안 고양이가 있던 바닥에 나무 팻말을 꽂는다
     (발자국 셋과 가는 쪽 화살표, 네코·소품과 같은 선 없는 그림체). 고양이는 안 그리고 움직이지도 않으며, 누를 수도 없어
     클릭은 뒤로 지나간다. 나갈 때는 호스트가 문으로 다 내보낸 뒤(leave → exit) 부른다. 돌아오면(setAway(false)) 팻말이 쏙 들어가며 그 자리에 문이 솟아 네코가 나온다. */
  let AWAY = null; // { x, t0, drawn }
  let signOut = null; // 들어가는 중인 팻말 { x, music, t }
  const SIGN_OUT = 0.25;
  const SIGN = validateShape({ parts: [
    { t: "rrect", x: 0, y: -13, w: 3.4, h: 26, rad: 1.2, rot: 0, c: "brown.dark" }, // 기둥
    { t: "rrect", x: 0, y: -21.5, w: 31, h: 17, rad: 2.4, rot: -0.05, c: "brown" }, // 판자
    { t: "line", w: 0.5, c: "brown.dark", pts: [[-13.5, -26.5], [-4, -27], [13, -27.4]] }, // 나뭇결
    { t: "line", w: 0.45, c: "brown.dark", pts: [[-13.5, -15.6], [2, -15.9], [13.5, -16.6]] },
    ...[[-10.5, -18.8], [-4.8, -23.4], [1.2, -18.6]].flatMap(([x, y]) => [ // 발자국 셋(볼록살 하나 + 발가락 넷)
      { t: "ellipse", x, y, rx: 1.7, ry: 1.4, rot: 0, c: "brown.dark" },
      { t: "dot", x: x - 1.7, y: y - 1.8, r: 0.62, c: "brown.dark" }, { t: "dot", x: x - 0.6, y: y - 2.5, r: 0.62, c: "brown.dark" },
      { t: "dot", x: x + 0.6, y: y - 2.5, r: 0.62, c: "brown.dark" }, { t: "dot", x: x + 1.7, y: y - 1.8, r: 0.62, c: "brown.dark" },
    ]),
    { t: "line", w: 1.1, c: "green.dark", pts: [[5.6, -21.6], [11.6, -21.9]] }, // 가는 쪽 화살표
    { t: "poly", round: 0.3, c: "green.dark", pts: [[11, -24.2], [14.2, -21.9], [11, -19.6]] },
  ] });
  const NOTE_DOTS = ["..#..", "..##.", "..#.#", "..#.#", "..#..", "###..", "###.."]; // 픽셀 모드의 음표
  const SIGN_H = 70; // 팻말 높이(S) — 앉은 고양이 키쯤
  function setAway(on, o = {}) {
    if (on && AWAY && !!o.music !== AWAY.music) { AWAY.music = !!o.music; AWAY.drawn = false; } // 음표만 바뀜: 다시 한 번 그린다
    if (on && !AWAY) {
      doorway.home(); signOut = null;
      AWAY = { x: cat.x, t0: time, drawn: false, music: !!o.music };
      cat.fly = null; cat.flyArm = null; cat.preLand = null;
      press = null; if (decorDrag && decorDrag.toss) tosser?.drop(); decorDrag = null; canvas.classList.remove("dragging", "can-grab");
      emit("label", "산책 중");
    } else if (!on && AWAY) {
      signOut = { x: AWAY.x, music: AWAY.music, t: time }; AWAY = null;
      doorway.enter("left");
      startTailEp("up", 5); // 다녀왔다: 꼬리를 세워 반긴다(문을 다 지난 뒤까지)
    }
  }
  /** 산책 중 그리기: 팻말이 '뿅' 나오는 동안만 다시 그리고, 다 서면 그대로 둔다(마당 선물은 따로 그대로) */
  function drawAway() {
    const pop = popIn(time - AWAY.t0);
    if (AWAY.drawn && time - AWAY.t0 > 1.2) return;
    AWAY.drawn = true;
    if (WORLD) { RX = Math.round((AWAY.x - RW / 2) * GU) / GU; RY = Math.round((floorY - RH * 0.85) * GU) / GU; canvas.style.transform = `translate(${RX}px, ${RY}px)`; }
    baseXf();
    ctx.clearRect(RX, RY, RW, RH);
    drawDecor();
    drawSign(AWAY.x, AWAY.music, pop);
  }
  function drawSign(x, music, pop) {
    const bd = shapeBounds(SIGN), u = (SIGN_H * S) / bd.h;
    // 픽셀 모드: 팻말뿐 아니라 그림자와 음표도 같은 도트로
    const PG = pixelGrid(); setShapePixel(ctx, PG ? PG.base : 0, PG ? PG.fine : 1);
    if (PG) pixelShadow({ ...PG, cell: PG.base, ax: Math.round((x - RX) * DPR) }, 0.5, { k: 1, x, sy: floorY + 1 * S, rxk: 9 / 58, ry: 2.4 * S });
    else { ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = theme.shadow; ctx.beginPath(); ctx.ellipse(x, floorY + 1 * S, 9 * S, 2.4 * S, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    if (pop[0] <= 0.002 || pop[1] <= 0.002) return;
    ctx.save(); ctx.translate(x, floorY); ctx.scale(pop[0], pop[1]); ctx.translate(-x, -floorY);
    drawShape(ctx, SIGN, x - ((bd.x0 + bd.x1) / 2) * u, floorY, u, edgeBlur(ctx, Math.max(bd.w, bd.h) * u));
    if (music) { // 음악을 듣다 나갔다: 팻말 위에 음표 하나
      const s = S * 1.1, nx = x + 13 * S, ny = floorY - (SIGN_H - 12) * S; // 판자 오른쪽 위에 걸터앉게
      ctx.fillStyle = ctx.strokeStyle = theme.accent; ctx.lineWidth = 1.6 * s; ctx.lineCap = "round";
      if (PG) { // 줄이면 기둥·꼬리가 뭉개진다: 칸으로 직접 찍는다
        const u = (pixelInner(PG.base, PG.fine) ? PG.base / PG.fine : PG.base) / DPR, c = Math.max(1, Math.round((14.5 * s) / NOTE_DOTS.length / u)) * u, x0 = Math.round((nx - 3 * s) / u) * u, y1 = Math.round((ny + 2.3 * s) / u) * u;
        ctx.beginPath(); NOTE_DOTS.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === "#") ctx.rect(x0 + i * c, y1 - (NOTE_DOTS.length - j) * c, c, c); }); ctx.fill();
      } else {
        ctx.beginPath(); ctx.ellipse(nx, ny, 3 * s, 2.3 * s, -0.4, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(nx + 2.6 * s, ny - 0.5 * s); ctx.lineTo(nx + 2.6 * s, ny - 12 * s); ctx.quadraticCurveTo(nx + 7 * s, ny - 10 * s, nx + 6 * s, ny - 5 * s); ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------- 사진첩: 지금 그림에서 고양이 둘레만 ---------- */
  /**
   * 사진 긴 변(px)의 상한. 선물함·마당에서 크게 보일 때 흐리지 않게(사용자 2026-12-17 '네코가 엄청 흐리게 나온다') — 레티나 마당에서 고양이 둘레 원본이
   * 이 안팎이다(예전 160 은 0.55배로 줄여 흐렸다). 원본보다 키우지는 않는다. 선물 하나가 통째로 동기화되니 호스트(pictureGift)가 용량에 맞춰 더 줄이거나 JPEG 로 굽는다
   */
  const SNAP_PX = 256;
  /**
   * 사진으로 자를 자리(캔버스 픽셀): 고양이 둘레 180×144·S. 방·거실의 창밖 구경은 벽의 창(roomWin)까지 상자를 넓힌다 — 고양이 둘레는 그대로 안에 두고 창틀 둘레 8·S 여유
   * (사용자 2026-12-22: 창밖 구경 사진에 창이 안 보였다). 무대보다 커지면 무대 전체
   */
  function snapCrop() {
    const cw = canvas.width, ch = canvas.height;
    let x0 = cat.x - 90 * S, x1 = cat.x + 90 * S, y0 = cat.y - 84 * S; // 무대 css px
    const win = cat.act && cat.act.key === "window" ? roomWin(cat.act) : null; // 마당은 창이 없다(null) — 엔진이 고양이 앞에 그린 창이 둘레 안에 든다
    if (win) { const p = 8 * S; x0 = Math.min(x0, win.x - p); x1 = Math.max(x1, win.x + win.w + p); y0 = Math.min(y0, win.y - p); }
    const w = (x1 - x0) * GU, h = (cat.y + 60 * S - y0) * GU, sw = Math.min(w, cw), sh = Math.min(h, ch); // GU: 화면 캔버스 한 칸 per css px(슈퍼샘플이어도 칸 기준)
    const lx = (x0 - RX) * GU + (w - sw) / 2, ty = (y0 - RY) * GU;
    return { sw, sh, sx: clamp(lx, 0, cw - sw), sy: clamp(ty, 0, ch - sh) };
  }
  /** 마당: 사진 자리(창 좌표 x·y·w·h) — 호스트가 이 자리 뒤 화면 색을 읽어 snap 의 backdrop 으로 넘긴다. 못 찍으면(산책·멈춤) null */
  function snapRect() {
    if (AWAY || paused || !canvas.width || !canvas.height) return null;
    const { sx, sy, sw, sh } = snapCrop();
    return { x: RX + sx / GU, y: RY + sy / GU, w: sw / GU, h: sh / GU };
  }
  /** 방·거실 사진 배경(setSnapScene): 호스트가 무대 자리(css px x·y·w·h)에 앱이 그린 벽·바닥·창문·벽 선물·가구를 합쳐 준 캔버스. 없거나 못 그리면 null */
  let snapScene = null;
  function setSnapScene(fn) { snapScene = typeof fn === "function" ? fn : null; }
  /** 복셀 방의 사진(setSnapWhole): 무대를 다른 화면이 그리면 사진도 그 화면이 통째로 준다. null 을 주면 여기 그림으로 찍는다 */
  let snapWhole = null;
  function setSnapWhole(fn) { snapWhole = typeof fn === "function" ? fn : null; }
  /**
   * 사진첩(사용자 설계 2026-12-17, 호스트 neko/nekoPhotos): 이 캔버스에 그린 것(네코·소품)에서 고양이 둘레를 잘라 작은 PNG 로 — 화면은 담지 않는다.
   * 이 캔버스는 투명하다(방·거실의 벽·바닥·창문·가구·벽 선물은 앱이 다른 층에 그린다). 그래서 배경을 먼저 깔고 그 위에 얹는다:
   * - 마당(투명 겹창): 호스트가 넘긴 뒤 화면 색 격자(backdrop — 8×5 이하 칸의 평균 색, 사용자 결정 2026-12-17)를 부드럽게 번진 그라데이션으로
   * - 방·거실: 호스트(setSnapScene)가 앱이 그린 층을 같은 자리·크기로 합쳐 준 그림(사용자 2026-12-22: 방 사진이 옅은 포인트 색 한 가지였다)
   * - 못 받았거나 못 그리면(오염된 그림으로 PNG 를 못 만들면 포함) 옅은 포인트 색 — 사진은 늘 찍힌다.
   * emit("moment", { tag, png }). 산책 중·멈춤이면 false
   */
  function snap(tag, backdrop = null) {
    if (AWAY || paused || !canvas.width || !canvas.height) return false;
    if (snapWhole && !WORLD) {
      try {
        const png = snapWhole(SNAP_PX);
        if (png) { emit("moment", { tag: String(tag), png }); return true; }
      } catch { /* 여기 그림으로 */ }
    }
    if (unseen) draw(); // 안 그리는 동안(폰의 닫힌 서랍)에도 사진은 지금 모습으로
    const { sx, sy, sw, sh } = snapCrop(), long = Math.max(sw, sh);
    // 원본보다 키우지 않는다(키우면 흐려질 뿐). 부드럽게 줄인다
    const k = Math.min(1, SNAP_PX / long);
    const shot = (scene) => {
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(sw * k)); out.height = Math.max(1, Math.round(sh * k));
      const g = out.getContext("2d");
      if (!g) return null;
      g.fillStyle = shadeHex(accentNow(), 0.82);
      g.fillRect(0, 0, out.width, out.height);
      if (WORLD && backdrop) paintBackdrop(g, out.width, out.height, backdrop); // 못 쓸 격자면 위 포인트 색이 그대로 남는다
      if (scene) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(scene, 0, 0, out.width, out.height); }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    };
    let scene = null;
    if (!WORLD && snapScene) { try { scene = snapScene({ x: RX + sx / GU, y: RY + sy / GU, w: sw / GU, h: sh / GU }) || null; } catch { scene = null; } }
    let png = null;
    try { png = shot(scene); } catch { png = null; }
    if (!png && scene) { try { png = shot(null); } catch { png = null; } } // 배경 때문에 못 만들었으면(오염 등) 새 캔버스에 배경 없이 한 번 더
    if (!png) return false;
    emit("moment", { tag: String(tag), png });
    return true;
  }

  /* ---------- 픽셀 모드(docs/neko-pixel-mode.md) ----------
     외형의 pixel 이 켜져 있으면 고양이(몸·얼굴·입은 것·입에 문 것)만 숨은 캔버스에 따로 그려 도트로 줄인 뒤(pixelate.js) 제자리에
     찍는다. 소품·가구·선물·꿈 말풍선은 그대로다. 정지 그림을 찍는 엔진(still — 초상·지도 위 네코·머릿속 그림)은 늘 원래대로 그린다.
     - 도트 크기: 서 있을 때 키가 몇 칸인가(작게 80 · 기본 44 · 크게 30, 사용자 2026-12-19). 한 칸은 기기 px 정수(고르게 찍힌다)
     - 격자는 고양이에 붙는다(가로는 몸 가운데, 세로는 바닥): 걸어도 모양이 그대로다. 화면에 고정하면 걸을 때 가장자리가 자글거린다
     - 칸이 4px 보다 작으면 그만큼 키워 그려서 줄인다(칸마다 찍어 볼 점이 모자라면 눈·가장자리가 거칠다)
     - 그리는 상자는 고양이 둘레만(뼈대 점 + 여유): 무대 전체를 읽으면 넓은 거실에서 프레임마다 몇 배를 더 읽는다
     - 바닥에 있는 동안 도트 그림은 1초에 15번만 새로 만들고 그 사이 프레임은 만들어 둔 것을 지금 자리에 다시 찍는다: 자리는
       매 프레임 부드럽게 옮겨지고 몸짓만 15번 — 도트 그림다운 움직임이고(사용자가 고른 중간 값이 1초 12장), 새로 만드는 일(그려서
       읽고 줄이기)이 프레임마다 몇 ms 든다. 뛰거나 떨어지거나 잡혀 있을 땐 매 프레임 새로 만든다(세로로 빨리 움직인다) */
  const PIXEL_HOLD = 1 / 30; // 도트 그림을 다시 만드는 간격(초, 엔진 시간). 사용자 결정 2026-12-19: 1초 30장(전엔 15)
  const PIXEL_LIVE = new Set(["air", "fall", "grabbed", "crouch", "land"]); // 매 프레임 새로 만드는 상태
  let pixCv = null, pixG = null, pixPad = 1, pixLast = null;
  // 겹마다 만들어 둔 도트 그림: out = 그림(칸 하나가 1px), kept = { at, cell, x, y, ax, ay, cols, rows }.
  // 고양이(몸·얼굴·입은 것·입에 문 것)와 얼굴 앞에 내민 발 — 발은 헤드폰보다 앞이라 따로 찍는다(drawActFront)
  // 활동 소품(엔진이 직접 그리는 책·그릇·털실·헤드폰·효과·꿈 말풍선·낚싯대)은 무대 전체를 겹으로: 고양이 뒤(back)·앞(front)·맨 위 장난감(toys)
  const layer = () => ({ out: null, g: null, kept: null });
  const pixLayers = { cat: layer(), paw: layer(), back: layer(), door: layer(), ride: layer(), front: layer(), toys: layer(), fx: layer(), notes: layer() };
  const stagePoints = (add) => { add(RX, RY, 0); add(RX + RW, RY + RH, 0); };
  /** 탈것의 고양이 뒤 부분이 닿는 둘레: 고양이 둘레에 리그의 점(낙하산 갓과 줄, 풍선과 줄)을 더한다 — 무대 전체를 읽으면 나는 동안 프레임마다 몇 배가 든다 */
  const ridePoints = (add) => {
    const c = cat, r = c.fly && c.fly.rig;
    add(c.x, c.y, 180 * S);
    if (!r) return;
    for (const q of r.pts || []) add(q.x, q.y, 24 * S);
    for (const b2 of r.bs || []) for (const q of b2.rope) add(q.x, q.y, (b2.r || 30 * S) * 3.2);
    if (r.C) add(r.C[0], r.C[1], (r.R || 60 * S) * 1.3);
    for (const q of r.path || []) add(q.x, q.y, 12 * S); // 털실 줄: 걸 모서리·지난 자리·감아 들이는 끝(flyWorld 가 옮기는 점과 같은 목록)
    if (r.p) add(r.p[0], r.p[1], 12 * S);
    if (r.reel) add(r.reel.x, r.reel.y, 12 * S);
  };
  // 활동이 없어도 그려지는 것(쓴 헤드폰·마법 모자와 지팡이·탄 채 내민 앞발)도 여기 있어야 한다: 빠지면 도트 네코 위에 원래 그림이 얹힌다(사용자 2026-12-24)
  const hpOn = () => hpShown() && hpAlpha() > 0.003;
  /** 뒤 소품에 가장 잔 도트로 찍을 데(fineBox)가 있나 */
  const tinyBack = () => [leftovers, cat.act?.props, cat.side?.props].some((l) => l?.some((p) => p.tiny && p.layer === "back"));
  const hasActBack = () => hpOn() || !!(magic && magic.orb) || leftovers.some((o) => o.kind === "prop" && o.layer === "back") || [cat.act, cat.side].some((A) => A && (A.props.some((p) => p.layer === "back") || actOf(A.key).drawBack));
  const hasActFront = (dreaming) => dreaming || hpOn() || !!magic || (flying() && !!RIDE_SPECS[cat.fly.key].pawFront) || effects.length > 0 || leftovers.length > 0 || !!cat.act || !!cat.side || !!(cat.actP && cat.actP.pawFront) || furniture.some((f) => f.inV > 0);
  let pixNow = null; // 이번 프레임의 격자(draw 가 둔다). 끄면 null
  let rideBubbleApart = false; // 고양이 겹을 그리는 동안: 타는 비눗방울은 그리지 않는다(따로 찍는다)
  const wandPix = []; // 앞 소품 겹을 새로 만들 때 적어 둔 비눗방울 막대(그 겹을 다시 찍는 프레임에도 같은 것을 찍는다)
  let bubblesApart = false; // 앞 소품 겹을 그리는 동안: 놀이의 비눗방울은 그리지 않는다(따로 찍는다)
  // 켜는 순간의 연출(사용자 2026-12-19: 켜면 뾰로롱): 모자이크가 또렷해지고(PIXEL_FX_IN) 몸 둘레에 도트 별이 반짝인다(PIXEL_FX_LEN)
  const PIXEL_FX_IN = 0.45, PIXEL_FX_LEN = 1.1;
  let pixFx = null, pixBoot = false; // { t0, stars: [{ dx, dy, at, big }] } · 처음 만들 때(pixBoot 전)는 연출 없이
  function pixelSparkle() {
    const stars = [];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + rand(-0.3, 0.3), r = rand(46, 78); stars.push({ dx: Math.cos(a) * r, dy: -34 + Math.sin(a) * r * 0.72, at: rand(0, 0.5), big: i % 3 === 0 }); }
    pixFx = { t0: time, stars };
    if (!reduced.matches && GROUND.has(cat.mode)) boing(0.7);
  }
  /** 도트 별: 가운데 한 칸과 네 팔(커졌다 작아진다). 네코 격자에 맞춰 찍는다 */
  function drawPixelSparkle(G) {
    const u = time - pixFx.t0;
    if (u >= PIXEL_FX_LEN) { pixFx = null; return; }
    const cell = G.base, c = cat;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const st of pixFx.stars) {
      const k = (u - st.at) / 0.5; if (k <= 0 || k >= 1) continue;
      const arm = Math.round(Math.sin(k * Math.PI) * (st.big ? 2 : 1)); // 팔 길이(칸)
      const x = G.ax + Math.round(((c.x + st.dx * S - RX) * DPR - G.ax) / cell) * cell, y = G.ay + Math.round(((c.y + st.dy * S - RY) * DPR - G.ay) / cell) * cell;
      ctx.fillStyle = theme.accent;
      for (let a = 1; a <= arm; a++) { ctx.fillRect(x + a * cell, y, cell, cell); ctx.fillRect(x - a * cell, y, cell, cell); ctx.fillRect(x, y + a * cell, cell, cell); ctx.fillRect(x, y - a * cell, cell, cell); }
      ctx.fillStyle = "#fffbe6"; ctx.fillRect(x, y, cell, cell);
    }
    ctx.restore();
  }
  function pixelGrid() {
    if (STILL || appearance.pixel !== true) return null;
    const size = PIXEL_DOTS[appearance.pixelSize] ? appearance.pixelSize : "normal";
    // 켠 직후(pixFx): 굵은 모자이크에서 제 크기로 또렷해진다(뾰로롱) — 그동안은 매 프레임 새로 만든다
    const fx = pixFx && !reduced.matches ? (time - pixFx.t0) / PIXEL_FX_IN : 1;
    // base = 도트 한 칸(기기 px), fine = 눈·수염을 몇 배 가늘게 그리나(도트가 굵으면 2 — 사용자 2026-12-19: "2배가 역시 낫네")
    const base = pixelCell(S, DPR, size), fine = pixelFine(S, DPR, size);
    const cell = base * (fx < 0.34 ? 3 : fx < 0.67 ? 2 : 1), spc = base > fine ? 3 : 2; // spc: 잔 칸 하나에 찍어 볼 점(px). 잔 칸이 1px 이면 둘 — 셋이면 숨은 캔버스가 화면의 아홉 배가 된다
    const K = pixLayers.cat.kept;
    // fresh: 이번 프레임에 새로 만든다. 아니면 만들어 둔 것을 다시 찍는다
    const fresh = fx < 1 || !(K && K.cell === cell && !PIXEL_LIVE.has(cat.mode) && !press && time >= K.at && time - K.at < PIXEL_HOLD - 1e-4);
    // stamp: 이번에 찍는 그림을 만든 때. 겹마다 이 값이 같은 것만 다시 쓴다(고양이와 소품이 따로 놀지 않게)
    // q: 숨은 캔버스를 키워 그리는 배율 — 잔 칸 하나에 찍어 볼 점이 3px 은 되게
    return { size, cell, base, fine, fresh, stamp: fresh ? time : K.at, q: Math.max(1, (fine > 1 ? spc * fine : 4) / cell), spc, ax: Math.round((cat.x - RX) * DPR), ay: Math.round((floorY - RY) * DPR) };
  }
  /** 둘레 상자(캔버스 기기 px, 격자에 맞춘 것): points 가 알려 준 뼈대 점들을 감싸고 털·귀·입은 것만큼 여유를 둔다 */
  function pixelBox(G, points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    points((x, y, r) => { if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r; });
    if (!Number.isFinite(x0 + y0 + x1 + y1)) return null;
    const pad = 30 * S * pixPad, cell = G.cell;
    let bx0 = Math.max(0, Math.floor((x0 - pad - RX) * DPR)), by0 = Math.max(0, Math.floor((y0 - pad - RY) * DPR));
    let bx1 = Math.min(canvas.width, Math.ceil((x1 + pad - RX) * DPR)), by1 = Math.min(canvas.height, Math.ceil((y1 + pad - RY) * DPR));
    if (bx1 <= bx0 || by1 <= by0) return null;
    // 캔버스 끝에서 잘린 쪽(edge)은 상자가 좁아서 잘린 게 아니다 — 여유를 늘릴지 볼 때 뺀다
    const edge = [bx0 === 0, by0 === 0, bx1 === canvas.width, by1 === canvas.height];
    bx0 = G.ax + Math.floor((bx0 - G.ax) / cell) * cell; by0 = G.ay + Math.floor((by0 - G.ay) / cell) * cell;
    bx1 = G.ax + Math.ceil((bx1 - G.ax) / cell) * cell; by1 = G.ay + Math.ceil((by1 - G.ay) / cell) * cell;
    return { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0, edge };
  }
  const catPoints = (add) => {
    const c = cat;
    for (const p of bodyWorld()) add(p[0], p[1], 0);
    for (const t of c.tail) add(t.x, t.y, 26 * S);
    for (const L of c.legs) { add(L.hipW[0], L.hipW[1], 14 * S); add(L.knee[0], L.knee[1], 12 * S); add(L.footW[0], L.footW[1], 12 * S); }
    add(c.head.x, c.head.y, 64 * S); // 머리·귀·머리에 쓴 것
    if (carryBox) { add(carryBox.x, carryBox.y, 0); add(carryBox.x + carryBox.w, carryBox.y + carryBox.h, 0); }
  };
  const paintCat = () => { composeCat(); drawFace(); drawFly("front"); drawCarry(); }; // drawFly: 앞발로 쥔 풍선은 얼굴 다음
  /** 두 눈의 가운데·반지름·눈 색·반짝임 자리(숨은 캔버스 px). 생김은 drawEye 와 같은 값(eyeNow) — 도트로 줄일 때 눈을 격자에 맞추는 데 쓴다 */
  function pixelEyes(B, q) {
    const c = cat, k = DPR * q, iris = hex2rgb(c.eye.c), sx = Math.max(0.15, Math.abs(c.turn.x)), sgn = Math.sign(c.turn.x) || 1;
    const cs = Math.cos(c.headRot), sn = Math.sin(c.headRot);
    const at = (x, y) => ({ x: (x - RX) * k - B.x * q, y: (y - RY) * k - B.y * q });
    return [-1, 1].map((out) => {
      const E = eyeNow(out, true), { R, lid, sm, yU, yD } = E, closed = Math.max(lid, sm);
      const e = H2W(EYE_HALF * out + FO, 0), on = (x, y) => at(e[0] + x * sx * sgn * cs - y * sn, e[1] + x * sx * sgn * sn + y * cs); // 눈 좌표 → 숨은 캔버스 px
      // 감은 눈·웃는 눈(0.85 부터): 눈꺼풀 사이 틈의 가운데 선을 알려 준다 — 도트에선 그 선을 한 줄로 긋는다(pixelate.js eyeSliver. 색으로 눈 선을 찾으면
      // 털색이 눈 색과 비슷한 고양이에서 엉뚱한 칸이 찍혔다 — 사용자 2026-12-21). 그 전까지(웃음이 번지는 동안)는 뜬 눈처럼 그리고 아래 눈꺼풀을 제 곡선(bottomR)대로 자른다:
      // 절반 웃음부터 선으로 바꾸면 아직 눈동자가 보이는 눈이 조각났다. 눈꺼풀 곡선은 eyeNow 와 같은 값(픽셀 모드: 위 5R · 아래 1.35R)
      const sliver = closed >= 0.85 && expression() !== "dizzy" ? eyeSliver(R, yU, yD, E.cS, 5 * R, 1.35 * R) : null;
      // 올라간 눈·시크한 눈: 윤곽과 윗눈꺼풀을 모양대로(u·v 는 눈 반지름의 배 — u 는 화면 오른쪽, v 는 아래)
      const cover = (u, v) => { const d = (u * u + v * v) / 1.04; return d <= 1 || (E.tail > 0 && d <= edgeAt(Math.atan2(v, u * out * sgn), E.tail, yU / R) ** 2); }; // 1.04: 가장자리에 반쯤 걸친 칸까지(동그란 눈과 같은 여유)
      const shape = E.shape === "round" ? null : { span: 1 + E.tail, cover, inside: (u, v) => cover(u, v) && v * R >= Math.max(yU, E.lidAt(u * sgn * R)) }; // yU: 완만한 꼭대기가 도트 한 칸만 솟지 않게
      return { ...at(e[0], e[1]), r: R * k, rx: R * sx * k, iris, closed, rot: c.headRot, top: yU * k, bottom: yD * k, bottomR: 1.35 * R * k, topDrop: E.cS * k, shape,
        line: sliver && sliver.pts.map(([x, y]) => { const p = on(x, y); return [p.x, p.y]; }), lineW: sliver ? sliver.half * k : 0, glint: E.lit && expression() !== "dizzy" ? on(E.gx, E.gy) : null };
    });
  }
  /** 숨은 캔버스 (0, 0, w, h)에 그려진 것의 둘레 [x0, y0, x1, y1](px, 조금 넉넉히). 비었으면 null — 1/4 로 줄인 그림에서 찾는다 */
  let pixProbe = null, pixProbeG = null;
  function pixelExtent(w, h) {
    const P = 4, pw = Math.ceil(w / P), ph = Math.ceil(h / P);
    if (!pixProbe) { pixProbe = document.createElement("canvas"); pixProbeG = pixProbe.getContext("2d", { willReadFrequently: true }); }
    if (!pixProbeG) return [0, 0, w, h];
    if (pixProbe.width < pw || pixProbe.height < ph) { pixProbe.width = Math.max(pixProbe.width, pw); pixProbe.height = Math.max(pixProbe.height, ph); }
    pixProbeG.setTransform(1, 0, 0, 1, 0, 0); pixProbeG.clearRect(0, 0, pw, ph);
    pixProbeG.imageSmoothingEnabled = true; pixProbeG.imageSmoothingQuality = "high";
    pixProbeG.drawImage(pixCv, 0, 0, w, h, 0, 0, w / P, h / P);
    const d = pixProbeG.getImageData(0, 0, pw, ph).data;
    let x0 = pw, y0 = ph, x1 = -1, y1 = -1;
    for (let y = 0, i = 3; y < ph; y++) for (let x = 0; x < pw; x++, i += 4) if (d[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    return [Math.max(0, (x0 - 1) * P), Math.max(0, (y0 - 1) * P), Math.min(w, (x1 + 2) * P), Math.min(h, (y1 + 2) * P)];
  }
  /**
   * 한 겹을 숨은 캔버스에 그려(paint) 도트로 줄이고, 지금 문맥(오려 내기 그대로)에 찍는다. 못 하면 false — 부른 쪽이 원래대로 그린다.
   * 새로 만들 때가 아니면(G.fresh 아님) 같은 때(G.stamp) 만들어 둔 것을 다시 찍는다 — 고양이와 발·소품이 따로 놀지 않게
   */
  function pixelLayer(L, G, points, paint, eyes) {
    const K = L.kept, isCat = L === pixLayers.cat;
    if (!G.fresh && K && K.cell === G.cell && K.at === G.stamp) { pixelBlit(L, G); return true; }
    const B = pixelBox(G, points);
    if (!B) { L.kept = null; return false; }
    // 소품 겹(G.prop)은 무대 전체라 넓다: 잔 칸 하나가 3px(G.spc) 이 되게만 키운다
    const q0 = G.prop ? Math.max(1, (G.spc * G.fine) / G.cell, (2 * (G.tiny ?? 0)) / G.cell) : G.q, big = (k) => B.w * B.h * k * k > 3.2e6, q1 = Math.max(1, (2 * G.fine) / G.cell), q = !big(q0) ? q0 : !big(q1) && q1 < q0 ? q1 : 1, w = Math.ceil(B.w * q), h = Math.ceil(B.h * q);
    if (!pixCv) { pixCv = document.createElement("canvas"); pixG = pixCv.getContext("2d", { willReadFrequently: true }); }
    if (!L.out) { L.out = document.createElement("canvas"); L.g = L.out.getContext("2d"); }
    if (!pixG || !L.g) { L.kept = null; return false; }
    if (pixCv.width < w || pixCv.height < h) { pixCv.width = Math.max(pixCv.width, w); pixCv.height = Math.max(pixCv.height, h); }
    const main = ctx;
    setShapeStepped(pixG, G.cell * q); // 이 캔버스에 그리는 모양은 음영을 단계로
    ctx = pixG; PQ = q; PXO[0] = B.x * q; PXO[1] = B.y * q; PIXDRAW = true; fineBox = null;
    try {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
      baseXf();
      paint();
      ctx.restore();
    } finally { ctx = main; PQ = 1; PXO[0] = PXO[1] = 0; PIXDRAW = false; }
    const cell = G.cell * q, art = G.tiny > 1 ? fineBox : null;
    // 소품 겹: 무대 전체에서 실제로 그려진 둘레만 읽어 줄인다(넓은 거실·마당에서 빈 데까지 읽고 훑으면 프레임마다 몇 배가 든다).
    // 그린 게 없으면 빈 겹으로 적어 두고 끝낸다
    let rx = 0, ry = 0, rw = w, rh = h;
    if (G.prop) {
      const e = pixelExtent(w, h);
      if (!e) { L.kept = { at: G.stamp, cell: G.cell, empty: true }; return true; }
      rx = Math.floor(e[0] / cell) * cell; ry = Math.floor(e[1] / cell) * cell;
      rw = Math.min(w, Math.ceil(e[2] / cell) * cell) - rx; rh = Math.min(h, Math.ceil(e[3] / cell) * cell) - ry;
    }
    const r = pixelate(pixG.getImageData(rx, ry, rw, rh), {
      ...PIXEL_LOOK, cell, ox: 0, oy: 0, samples: clamp(Math.round(cell), 2, G.size === "small" ? 3 : 5), eyes: eyes ? pixelEyes(B, q) : null,
      ...(G.noLine ? { outline: "none" } : null), // 비눗방울 겹: 윤곽선 없이
      // 고양이 겹: 몸과 바깥 윤곽선은 큰 칸 그대로, 눈만 잔 칸으로 얹고 수염은 잔 칸 한 줄(pixelate 의 fine·lines)
      // 소품 겹: 바깥 모양과 윤곽선은 큰 칸 그대로, 속만 잔 칸으로(inner). 잔 칸이 기기 1px 이면 속이 원래 그림과 똑같아져 속도 큰 칸으로(pixelInner)
      fine: art ? G.tiny : isCat || G.prop ? G.fine : 1, inner: !!art || (!!G.prop && pixelInner(G.cell, G.fine)), thin: !!G.prop && !G.noLine, crisp: isCat ? G.size === "small" : !!G.prop && G.fine === 1 && G.cell === G.base, // crisp: '작게'의 눈 테두리를 잇는다. 칸이 1px 이라 더 못 나눠도 수염·가는 줄을 그린다. thin: 칸보다 가는 줄·막대는 잔 칸으로 남긴다
      // 이젤의 그림만은 도트 크기와 상관없이 늘 가장 잔 칸으로(사용자 2026-12-31)
      fineIn: art ? { x: ((art.x0 - RX) * DPR - B.x) * q - rx, y: ((art.y0 - RY) * DPR - B.y) * q - ry, w: art.w * DPR * q, h: art.h * DPR * q } : null,
      ghost: !!G.prop, // 서서히 사라지는 효과·옅은 빛은 반투명 도트로(뚝 사라지지 않게)
      keep: G.keep ?? (G.thin ? 0.3 : 0.5), // 효과 겹: 가는 것(음표 기둥)이 끊기지 않게 조금만 덮여도 남긴다
      lines: isCat && WHISKERS ? whiskerLines().map((pts) => pts.map(([x, y]) => [(x - RX) * DPR * q - B.x * q, (y - RY) * DPR * q - B.y * q])) : null,
    });
    const skip = r.fine || 1; // 결과의 한 칸 = 큰 칸의 1/skip. 첫 skip 칸·줄은 격자 앞 자투리(비어 있다)
    if (isCat) {
      pixLast = { size: G.size, cell: G.cell, fine: skip, q, cols: (r.cols - skip) / skip, rows: (r.rows - skip) / skip, box: r.box && { x: r.box.x / skip, y: r.box.y / skip, w: r.box.w / skip, h: r.box.h / skip } };
      // 상자 끝(캔버스 끝 말고)에 몸이 닿았다 = 여유가 모자라 잘렸다: 다음부터 더 넓게
      const b = r.box;
      if (b && pixPad < 3 && ((b.x <= skip && !B.edge[0]) || (b.y <= skip && !B.edge[1]) || (b.x + b.w >= r.cols && !B.edge[2]) || (b.y + b.h >= r.rows && !B.edge[3]))) pixPad = Math.min(3, pixPad * 1.5);
    }
    if (L.out.width < r.cols || L.out.height < r.rows) { L.out.width = Math.max(L.out.width, r.cols); L.out.height = Math.max(L.out.height, r.rows); }
    L.g.clearRect(0, 0, r.cols, r.rows);
    L.g.putImageData(new ImageData(r.data, r.cols, r.rows), 0, 0);
    // 자투리는 빼고 찍는다. px = 결과 한 칸의 기기 px
    L.kept = { at: G.stamp, cell: G.cell, x: B.x + rx / q, y: B.y + ry / q, ax: G.ax, ay: G.ay, cols: r.cols - skip, rows: r.rows - skip, skip, px: G.cell / skip };
    pixelBlit(L, G);
    return true;
  }
  /** 만들어 둔 도트 그림을 지금 격자 자리에 찍는다(만든 뒤 고양이가 옮겨 간 만큼 같이 옮긴다) */
  function pixelBlit(L, G) {
    const K = L.kept;
    if (K.empty) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(L.out, K.skip, K.skip, K.cols, K.rows, K.x + G.ax - K.ax, K.y + G.ay - K.ay, K.cols * K.px, K.rows * K.px);
    ctx.restore();
  }
  /** 바닥 그림자를 같은 격자의 도트로(반투명 타원 → 칸 가운데가 타원 안인 칸만) */
  function pixelShadow(G, k, o = {}) { // k = 불투명도, o = { k: 크기 몫, x, sy, rxk, ry } — 방 바닥 끝·공·청소기 위일 때 평소 그림자와 같은 모양으로
    const c = cat, cell = G.cell, f = 0.55 + 0.45 * (o.k ?? k);
    const cx = ((o.x ?? c.x + c.face * 6 * S) - RX) * DPR, cy = ((o.sy ?? floorY + 1.5 * S) - RY) * DPR, rx = 58 * S * f * (o.rxk ?? 1) * DPR, ry = Math.max(cell * 0.6, (o.ry ?? 6.5 * S * f) * DPR);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = k; ctx.fillStyle = theme.shadow;
    for (let j = Math.floor((cy - ry - G.ay) / cell); j <= Math.ceil((cy + ry - G.ay) / cell); j++) {
      const y = G.ay + j * cell, uy = (y + cell / 2 - cy) / ry; if (uy * uy >= 1) continue;
      const half = rx * Math.sqrt(1 - uy * uy);
      const i0 = Math.round((cx - half - G.ax) / cell), i1 = Math.round((cx + half - G.ax) / cell);
      if (i1 > i0) ctx.fillRect(G.ax + i0 * cell, y, (i1 - i0) * cell, cell);
    }
    ctx.restore();
  }

  /* ---------- 크기 · 초기화 ---------- */
  /** 세계 좌표 → 캔버스 픽셀. 앱 안에선 원점이 무대 왼쪽 위, 화면 모드에선 그리는 영역 왼쪽 위 */
  function baseXf() { const k = DPR * PQ; ctx.setTransform(k, 0, 0, k, -RX * k - PXO[0], -RY * k - PXO[1]); }
  /**
   * 화면 모드: 그리는 영역을 고양이 둘레로 다시 잡고(고양이가 영역 아래쪽 70% 에 오게) 캔버스를 그만큼 옮긴다.
   * 그리기와 같은 rAF 안이라 그림과 자리가 어긋나지 않는다. 기기 픽셀에 맞춰 반올림해 옮길 때 번지지 않게.
   */
  function placeRegion() {
    const c = cat, low = Math.max(...c.legs.map((L) => L.footW[1] + PAW.ry * S), ...c.tail.map((p) => p.y)) + 20 * S; // 들려 늘어진 뒷발·꼬리 끝까지(아래 끝에 걸려 잘렸다)
    RX = Math.round((c.x - RW / 2) * GU) / GU;
    // 바닥 물건(낙엽·털실·눈사람·선물…)과 바닥 그림자: 뛰어오르면 영역이 고양이를 따라 올라가 아래 끝이 바닥선 위로 떠 잘렸다(깜빡임).
    // 그래서 날지 않을 땐 아래 끝이 바닥 밑 REGION_FLOOR 를 지킨다 — 고양이 위로 REGION_HEAD(귀·머리 + 여유)가 남는 만큼(더 높이 오르면 고양이를 따라 간다)
    const keep = c.fly ? -Infinity : Math.min(floorY + REGION_FLOOR * S - RH, c.y - REGION_HEAD * S);
    RY = Math.round(Math.max(c.y - RH * 0.7, low - RH, keep) * GU) / GU;
    canvas.style.transform = `translate(${RX}px, ${RY}px)`;
  }
  function resize() {
    const W0 = W, S0 = S, F0 = floorY, old = { W, S, B: BASE_Y, x: cat.x, perch: cat.perch, target: cat.target };
    if (WORLD) { W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight); }
    const box = WORLD ? null : boxOf(canvas);
    if (box) { W = Math.max(1, box.w); H = Math.max(1, box.h); }
    DPR = GU = Math.min(window.devicePixelRatio || 1, MAX_DPR) * (box ? box.z : 1); // 글자를 키우면 그만큼 촘촘히(흐려지지 않게)
    BASE_Y = WORLD ? (GROUND_Y ?? H - 6) : DESKTOP ? H - 6 : Math.round(H * 0.84);
    floorY = cat.perch ? cat.perch.y : BASE_Y;
    // 앱 패널: 높이로 크기를 정하고(높이 200px → 몸 약 80px), 폭이 좁으면 몸이 무대에 들어오게만 줄인다
    // 폭 제한: 꼬리를 뒤로 뻗고 수염까지 무대 안에 들어오는 만큼(W/250). 사이드바가 좁으면 폭을 넓혀야 더 커진다
    S = FIXED_S ?? (SCALE_MODE === "height" ? clamp(Math.min(floorY / 240, W / 250), 0.35, 1.4) : clamp(Math.min(W / 600, floorY / 300), 0.55, 1.4));
    if (WORLD) { // 캔버스는 고양이 둘레만: 크기는 S 를 따르고 자리는 그릴 때마다(placeRegion)
      RW = Math.round(REGION[0] * S); RH = Math.round(REGION[1] * S);
      canvas.style.width = RW + "px"; canvas.style.height = RH + "px";
      setBacking(RW, RH);
    } else {
      RX = 0; RY = 0; RW = W; RH = H;
      setBacking(W, H);
    }
    const changed = W0 > 1 && (S !== S0 || W !== W0 || floorY !== F0);
    if (changed) { rescaleWorld(W0, S0, F0); if (!WORLD) { restageSoon(S0, W0); holdForResize(); } } // 마당은 모니터를 건널 때라 멈추지 않는다
    refreshDecorK();
    layoutFurniture();
    if (changed) applyAura(); // 빛 반경은 크기(S)를 따른다
    if (changed && !WORLD) rescaleLoose(old);
    if (AWAY) AWAY.drawn = false; // 캔버스 크기가 바뀌면 지워지니 팻말을 다시 그린다
    // 화면 모드는 다른 모니터로 건너가는 중일 수 있어 창 폭으로 가두지 않는다(옮기기는 shiftWorld). 끝에 가두거나 바닥에 세우느라
    // 고양이가 더 움직이면 몸에 딸린 점들도 같이 옮긴다 — 고양이만 옮기면 그 프레임에 몸과 다리가 떨어져 그려진다
    // 땅 위 높이는 자세(서기·식빵·앉기·눕기 섞임)로 매 스텝 정해진다 — 서 있는 높이로 세우면 식빵·누운 고양이가 그 프레임에 떠올랐다.
    // 크기를 바꿨으면 rescaleWorld 가 바닥에서의 높이를 배율대로 옮겼으니 그대로 둔다(처음 한 번만 서 있는 높이로)
    const x0 = cat.x || W * 0.45, x1 = (!WORLD && !doorway.busy) || !cat.x ? clamp(x0, 70 * S, W - 70 * S) : x0;
    const y0 = cat.y, y1 = W0 > 1 || !GROUND.has(cat.mode) ? y0 : floorY - standH() * S;
    if (W0 > 1 && cat.x && (x1 !== x0 || y1 !== y0)) transformWorld((x) => x + x1 - x0, (y) => y + y1 - y0, 1);
    cat.x = x1; cat.y = y1;
    if (!changed) for (const j of cat.jig) j.init = false;
    // 화면 모드에서 창 크기만 바뀌었으면(다른 모니터로 옮겨 붙음) 고양이는 안 움직였다 — 꼬리 뿌리 속도를 잇는다(새로 잡으면 꼬리가 튕긴다, shiftWorld)
    if (!WORLD || S !== S0 || floorY !== F0 || x1 !== x0 || y1 !== y0) cat.tailRoot.init = false;
    // 바로 다시 그린다. 크기 알림(ResizeObserver)은 rAF 다음·화면에 내보내기 전에 오는데, 캔버스 크기를 바꾸면
    // 그림이 지워져 그 프레임엔 빈 캔버스가 나갔다 — 창을 끄는 동안 매 프레임 깜빡였다. (처음 한 번은 아직 자세가 없다)
    if (W0 > 1 && !paused) { try { draw(); } catch (err) { paused = true; console.error("[neko]", err); emit("error", err); } }
  }
  /**
   * 크기가 바뀌는 동안(창 모서리·무대 높이를 끄는 중, 폰 회전, 자리 옮김)은 물리를 멈추고 마지막 자세를 새 크기에 맞춰 그대로
   * 그린다(사용자: 창 크기를 바꾸면 거실 네코가 찌그러짐 — 물리를 잠시 꺼 두자). 바뀜이 RESIZE_SETTLE_MS 멈추면 다시 켠다:
   * 몸에 딸린 점은 이미 새 크기로 옮겨 두었으니 그대로 잇고, 멈춰 있던 시간은 따라잡지 않는다(다시 켤 때 튀지 않게).
   * 하던 활동·문 물건·놓인 물건·가구는 그대로다
   */
  const RESIZE_SETTLE_MS = 200;
  let resizeHoldT = 0, resizeHeld = false;
  function holdForResize() {
    resizeHeld = true;
    clearTimeout(resizeHoldT);
    resizeHoldT = setTimeout(settleAfterResize, RESIZE_SETTLE_MS);
  }
  function settleAfterResize() {
    resizeHoldT = 0;
    if (!resizeHeld) return;
    resizeHeld = false;
    // 몸에 딸린 점·출렁임은 크기를 바꿀 때마다 새 크기로 옮겨 두었다(transformWorld) — 0 으로 되돌리면 그 자리에서 툭 튄다.
    // 꼬리 뿌리 속도만 새로 재고, 멈춰 있던 시간은 따라잡지 않는다
    cat.tailRoot.init = false;
    last = performance.now(); acc = 0;
    kick();
  }

  /** 캔버스 픽셀 크기. 같으면 건드리지 않는다 — 같은 값을 넣어도 그림이 지워진다 */
  function setBacking(w, h) {
    const bw = Math.round(w * DPR), bh = Math.round(h * DPR);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
  }
  /**
   * 무대 크기가 바뀌었을 때(자리 옮김·높이 끌기) 이미 px 로 굳은 것들을 새 배율에 맞춘다. 고양이는 그릴 때마다 S 를
   * 곱해 바로 새 크기가 되지만, 활동 소품(상자·공·그릇·나비…)과 효과 입자는 시작할 때의 px 그대로라 고양이와
   * 안 맞았다. 고양이 자리는 무대 폭에 대한 비율을 지키고(사이드바 → 채팅 바 아래로 옮기면 왼쪽 끝에 붙어 있었다),
   * 나머지는 '고양이에서 얼마나 떨어졌나'와 '바닥에서 얼마나 떴나'를 k 배 한다 — 소품마다 따로 고치지 않는다.
   */
  /*
   * 무대가 크게 바뀌면(폰 가로↔세로, 방↔거실, 방 높이 끌기) 진행 중인 활동을 새 무대 기준으로 다시 편다. rescaleWorld 는
   * x 를 가진 소품만 옮겨, 이젤(cx)·붓 끝(tip)처럼 다른 칸에 둔 소품은 옛 자리·옛 배율로 남고 붓이 늘어났다(사용자, 폰 가로).
   * 끌기·돌리기 동안 여러 번 오니 멈춘 뒤 한 번(RESTAGE_MS), 배율이나 폭이 5% 넘게 바뀌었을 때만. 화면 모드는 창이 곧 세계라 안 한다
   */
  const RESTAGE_MS = 200;
  let restageT = 0, staged = null; // staged = 이번에 바뀌기 시작하기 전 무대(S·W)
  function restageSoon(S0, W0) {
    if (!staged) staged = { S: S0, W: W0 };
    clearTimeout(restageT);
    restageT = setTimeout(restage, RESTAGE_MS);
  }
  function restage() {
    const base = staged; staged = null;
    if (!base || (Math.abs(S / base.S - 1) < 0.05 && Math.abs(W / base.W - 1) < 0.05)) return;
    const c = cat;
    effects.length = 0; leftovers.length = 0; // 옛 기준 음표·말풍선·사라지는 소품
    // 자리를 옮길 땐 몸에 딸린 점(머리·다리·꼬리·출렁임)도 같이 — 고양이 자리만 옮기면 머리 스프링이 늦게 따라와 다시 켤 때 툭 튀었다
    const x0 = c.x;
    const x1 = c.mode === "walk" || c.mode === "idle" || c.mode === "act" || POSE_MODES.has(c.mode) ? clearOfGifts(clamp(c.x, walkLo(), walkHi())) : x0;
    if (x1 !== x0) { transformWorld((x) => x + x1 - x0, (y) => y, 1); c.x = x1; c.target = c.x; c.vx = 0; } // 높이는 이미 맞다(resize)
    for (const j of c.jig) j.init = false;
    c.tailRoot.init = false;
    restageAct();
  }
  /** 하던 활동을 지금 무대에서 다시 편다: restage 훅이 있으면 그것(그림은 두고 이젤만), 없으면 처음부터(소품이 새 자리·새 배율로 '뿅') */
  function restageAct() {
    const A = cat.act, spec = A && actOf(A.key);
    if (spec && spec.restage) spec.restage(A);
    else if (A) { startAct(A.key); leftovers.length = 0; }
  }
  /** 고양이가 바닥 선물을 덮지 않는 가장 가까운 자리(없으면 그대로) */
  function clearOfGifts(x) {
    const half = 45 * S, boxes = decor.filter((d) => !d.hidden && d.surface === "floor").map((d) => {
      const { x: gx } = giftPos(d), w = decorDims(d.shape, d.k).w; return [gx - w / 2, gx + w / 2];
    });
    const free = (cx) => boxes.every(([a, b]) => cx + half <= a || cx - half >= b);
    if (free(x)) return x;
    const lo = walkLo(), hi = walkHi();
    for (let d = 4; d < W; d += 4) for (const cx of [x - d, x + d]) if (cx >= lo && cx <= hi && free(cx)) return cx;
    return x;
  }
  function rescaleWorld(W0, S0, F0) {
    // 화면 모드는 세계 좌표가 곧 화면 좌표라 창 크기가 바뀌어도(다른 모니터로 옮겨 붙음) 자리를 그대로 둔다 — 옮기는 건 shiftWorld
    const c = cat, k = S / S0, ax0 = c.x, ax1 = WORLD ? c.x : (c.x / W0) * W;
    transformWorld((x) => ax1 + (x - ax0) * k, (y) => floorY + (y - F0) * k, k);
    c.y = floorY + (c.y - F0) * k; // 땅 위 자세도 같은 식으로(몸에 딸린 점들과 같이). 바닥에 맞추기는 resize 가 점들과 함께 한다
    // 마우스·누른 자리도 고양이와의 거리 그대로: 옛 px 로 두면 다시 켰을 때 그쪽으로 걸어간다(진짜 자리는 다음 움직임에 온다)
    if (!WORLD) { mouse.x = ax1 + (mouse.x - ax0) * k; mouse.y = floorY + (mouse.y - F0) * k; if (press) { press.x = ax1 + (press.x - ax0) * k; press.y = floorY + (press.y - F0) * k; } }
    c.x = ax1;
  }
  /**
   * 크기가 바뀔 때 고양이에 딸리지 않은 것도 바로 새 자리로(사용자: 창 크기를 다 바꾼 뒤 장난감·유르미가 조금씩 움직인다) — 물리를 다시 켰을 때
   * 따라잡을 게 없게. 무대 폭에 대한 비율은 그대로, 바닥에서의 높이·속도는 배율대로, 새 벽·바닥 밖이면 안으로.
   * 놓인 물건은 비율(u·v)이라 그대로 맞는다. 여기서 옮기는 건 px 로 굳은 것: 굴러가는·날아가는·미끄러지는·끄는 물건, 낚싯대, 걸음 목표, 가구 위 고양이.
   * 가구 면을 새로 잡은 뒤(layoutFurniture)에 부른다. old = 바뀌기 전 { W, S, B(바닥), x(고양이), perch, target }. 화면 모드는 안 한다(shiftWorld)
   */
  function rescaleLoose(old) {
    const c = cat, k = S / old.S, rx = (x) => (x / old.W) * W, ry = (y) => BASE_Y + (y - old.B) * k, m = decorM();
    for (const d of decor) {
      if (!d.px) continue;
      const sl = d.slide, top = sl && HOLD_TOPS.find((t) => t.fid === d.fid && t.i === d.fi);
      if (top) { // 상판 위에서 미끄러지는 중: 상판에서의 자리(비율) 그대로
        d.px = [lerp(top.x0, top.x1, (d.px[0] - sl.x0) / (sl.x1 - sl.x0 || 1)), top.y];
        Object.assign(sl, { vx: sl.vx * k, x0: top.x0, x1: top.x1, y: top.y });
        continue;
      }
      if (sl) { d.fall = { x: d.px[0], bottom: d.px[1], vx: sl.vx, vy: 0 }; d.slide = null; } // 그 상판이 이 무대엔 없다: 그 자리에서 떨어진다
      const half = d.fall ? 0 : decorDims(d.shape, d.k).h / 2; // 벽 여백은 굴리기(rollStep)·떨어지기(fallStep)와 같다
      d.px = [clamp(rx(d.px[0]), m + half, Math.max(m + half, W - m - half)), Math.min(ry(d.px[1]), BASE_Y)];
      d.vx *= k;
      if (d.fall) Object.assign(d.fall, { x: d.px[0], bottom: d.px[1], vx: d.fall.vx * k, vy: d.fall.vy * k });
    }
    if (decorDrag) { decorDrag.x = rx(decorDrag.x); decorDrag.bottom = ry(decorDrag.bottom); decorDrag.dx *= k; decorDrag.dy *= k; }
    if (wand) { // 낚싯대: 손잡이에서 본 모양 그대로(바구니에 있으면 새 바구니 자리, 쥐었거나 돌아가는 중이면 무대 비율 자리)
      const w = wand, a0 = w.handAt, a1 = w.held || w.back > 0 ? [rx(a0[0]), ry(a0[1])] : restHandle();
      const at = (p) => [a1[0] + (p[0] - a0[0]) * k, a1[1] + (p[1] - a0[1]) * k, ...p.slice(2)];
      for (const p of w.pts) { [p.x, p.y] = at([p.x, p.y]); [p.ox, p.oy] = at([p.ox, p.oy]); }
      w.tip = at(w.tip); w.hand = at(w.hand); w.handAt = [...a1, a0[2]];
      if (w.from) { w.from.hand = at(w.from.hand); w.from.tip = at(w.from.tip); }
    }
    // 가구 위: 그 면에서의 자리 그대로(무대 비율로 옮기면 면 밖으로 나가 다시 켰을 때 떨어진다). 몸에 딸린 점과 같이
    const p0 = old.perch, p1 = c.perch;
    if (p0 && p1 && p0.id === p1.id) {
      const want = clamp((p1.x0 + p1.x1) / 2 + (old.x - (p0.x0 + p0.x1) / 2) * k, walkLo(), walkHi()), dx = want - c.x;
      if (dx) { transformWorld((x) => x + dx, (y) => y, 1); c.x = want; }
    }
    // 걸음 목표가 새 무대 밖이면 안으로(가장자리를 넘어가던 중이면 그대로 넘어간다)
    if (c.target != null && old.target >= 0 && old.target <= old.W) c.target = clamp(c.target, walkLo(), walkHi());
  }
  /**
   * 세계에 놓인 것들을 한꺼번에 옮긴다(mx·my: 점 옮기기, k: 크기·속도 배율). 배율 바꾸기(rescaleWorld)와 화면 옮기기
   * (shiftWorld)가 같이 쓴다. 고양이 자리(x·y)는 부르는 쪽이 정한다.
   */
  function transformWorld(mx, my, k) {
    const c = cat;
    const move = (o) => {
      if (!o || typeof o.x !== "number") return;
      o.x = mx(o.x);
      if (typeof o.y === "number") o.y = my(o.y);
      if (typeof o.tx === "number") o.tx = mx(o.tx);
      if (typeof o.ty === "number") o.ty = my(o.ty);
      for (const key of ["w", "h", "r", "vx", "vy"]) if (typeof o[key] === "number") o[key] *= k;
    };
    // 활동 상태 A 바로 아래의 소품 객체들(x 를 가진 것). 배열·숫자 칸은 뜻이 제각각이라 건드리지 않는다
    for (const A of [c.act, c.side]) if (A) {
      for (const v of Object.values(A)) if (v && typeof v === "object" && !Array.isArray(v)) move(v);
      if (typeof A.x0 === "number") A.x0 = mx(A.x0); // 시작한 자리도 같이(안 옮기면 화면을 옮긴 뒤 소품을 다시 편다)
      if (typeof A.y0 === "number") A.y0 = my(A.y0);
    }
    for (const e of effects) move(e);
    if (WORLD) for (const o of leftovers) move(o.b); // 날아가며 사라지는 나비: 안 옮기면 모니터를 건널 때 새 모니터의 같은 자리로 튄다
    // 고양이 몸에 딸린 점들: 안 옮기면 다리·꼬리·머리가 옛 자리에서 늘어났다가 따라온다(속도는 둔다 — 걸음·흔들림이 이어지게)
    c.head.x = mx(c.head.x); c.head.y = my(c.head.y); c.headAnc = [mx(c.headAnc[0]), my(c.headAnc[1])];
    for (const L of c.legs) { L.foot.x = mx(L.foot.x); L.foot.y = my(L.foot.y); }
    // 그릴 때 쓰는, 지난 스텝에 굳힌 세계 좌표도 같이: 몸 외곽 점(출렁임 포함)·엉덩이·무릎·발. 안 옮기면 resize 가 물리 없이 바로
    // 그리는 프레임에 몸·다리만 옛 자리(옛 배율)에 남고 머리만 옮겨져 늘어나거나 눌려 보였다(사용자: 창 크기를 바꾸면 거실 네코가 찌그러짐)
    const mp = (p) => (p ? [mx(p[0]), my(p[1])] : p);
    for (const j of c.jig) {
      j.gx = mx(j.gx); j.gy = my(j.gy);
      j.ox *= k; j.oy *= k; j.vx *= k; j.vy *= k; j.gvx *= k; j.gvy *= k;
    }
    for (const L of c.legs) { L.hipW = mp(L.hipW); L.knee = mp(L.knee); L.footW = mp(L.footW); L.pt = mp(L.pt); }
    for (const t of c.tail) { t.x = t.px = mx(t.x); t.y = t.py = my(t.y); }
    c.scruff.x = mx(c.scruff.x); c.scruff.y = my(c.scruff.y);
    flyWorld(mx, my);
    if (c.target != null) c.target = mx(c.target);
    c.vx *= k; c.vy *= k;
  }
  /**
   * 화면 모드 여러 모니터(docs/neko-screen-mode.md 3단계): 창이 다른 모니터로 옮겨 붙어 세계 원점이 바뀌면 호스트가
   * 부른다. 세계에 놓인 모든 것을 (dx, dy) 만큼 옮기고 속도·방향은 둔다 — 걷던 걸음, 떨어지던 속도, 잡고 끌던 손이 이어진다.
   * ground: 새 모니터의 바닥. dy 에 바닥 차이가 이미 들어 있으니 바닥만 바꾸고 세계는 다시 맞추지 않는다 — 따로 setGround 를
   * 부르면 rescaleWorld 가 바닥 차이만큼 한 번 더 옮겨 다리·머리·목덜미가 튀었다가 돌아왔다
   */
  let movedAt = -1e9; // 마지막으로 다른 모니터로 옮겨진 때(time) — 날아 돌아오다 막 건넜으면 그 모니터 창 윗변을 잠깐 기다린다(flyGoal)
  function shiftWorld(dx, dy, ground) {
    const moved = Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy);
    if (moved) movedAt = time;
    const floor = WORLD && Number.isFinite(ground) && ground !== BASE_Y;
    if (!moved && !floor) return;
    const c = cat, F0 = floorY;
    if (floor) { GROUND_Y = ground; BASE_Y = ground; }
    if (c.perch) dropped = { n: dropped.n + 1, why: "다른 모니터로" };
    TOPS = []; WALLS = []; if (BOTS) BOTS = []; c.perch = null; c.hopDir = 0; floorY = BASE_Y; // 다른 모니터: 창 목록은 호스트가 새로 보낸다
    if (moved) {
      transformWorld((x) => x + dx, (y) => y + dy, 1);
      if (crossGoal != null) crossGoal += dx;
      if (doorX != null) doorX += dx;
      c.x += dx; c.y += dy;
      mouse.x += dx; mouse.y += dy;
      if (press) { press.x += dx; press.y += dy; }
      if (decorDrag) { decorDrag.x += dx; decorDrag.bottom += dy; }
      lateShift = press ? { dx, dy, until: performance.now() + LATE_MS } : null; // 끄는 중: 옛 창 좌표 알림이 더 올 수 있다(fromOldWindow)
      lateMoves = 0;
    }
    // 바닥에 선 채로(dy 가 바닥 차이와 달라도, 올라 있던 창에서 내려도): 자세 높이는 그대로 두고 바닥 차이만큼 통째로 — 서 있는
    // 높이로 세우면 식빵·누운 고양이가 떠올랐다
    const fix = GROUND.has(c.mode) ? floorY - (F0 + (moved ? dy : 0)) : 0;
    if (fix) { transformWorld((x) => x, (y) => y + fix, 1); c.y += fix; }
    for (const j of c.jig) j.init = false;
    // 꼬리 뿌리도 같이 옮긴다. 새로 잡으면(init = false) 속도가 0 에서 다시 시작해, 끌려가던 빠르기를 갑자기 생긴 것으로 읽고 꼬리가 튕겼다
    c.tailRoot.x += moved ? dx : 0; c.tailRoot.y += (moved ? dy : 0) + fix;
    // 제자리 활동은 다시 편다: transformWorld 는 x 를 가진 소품만 옮겨 이젤(cx)·붓 끝(tip)이 옛 모니터 자리에 남고, 바닥 차이가 dy 와
    // 다르면 소품이 떠 있었다 — 붓 든 앞발이 그쪽으로 늘어났다(사용자: 마당에서 활동 중 팔이 늘어남). 돌아다니는 놀이는 소품이 x 로 따라온다
    if (c.act && c.mode === "act") restageAct();
    edgeFired = null;
    if (AWAY) { AWAY.x += dx; AWAY.drawn = false; }
    if (!paused) draw(); // 다시 보이는 첫 프레임부터 새 자리에
  }

  /* ---------- 캣타워: 창 윗변(발판)·옆면(벽) — 화면 모드(docs/neko-screen-mode.md 2단계) ----------
     호스트가 다른 창들의 윗변·옆면을 세계 좌표로 넘긴다(setPerches, 바뀔 때만·올라탄 창이 움직이는 동안은 16ms 마다). 윗변 위를
     걷고 앉고 눕는다(floorY 가 그 윗변이 된다 — 소품·그림자·다리가 다 그 위). 올라탄 창이 움직이면 같이 옮겨 타고 간다(사용자 결정
     2026-12-09 — 예전엔 떨어졌다, rideOn). 너무 빠르거나(호스트가 ride 를 안 준다) 창이 없어지거나 가려지거나 화면 밖이면 떨어져 아래
     윗변이나 화면 바닥에 내린다. 잡았다 놓아도, 뛰었다 내려와도 발 아래 가장 가까운 윗변에 선다. */
  let TOPS = [], WALLS = [], BOTS = null; // BOTS: 창 아래쪽 면의 보이는 구간 — 호스트가 준 적이 없으면 null(옆면에서 어림한다, bottoms)
  let skipTop = null; // { id, until }: 흔들려 떨어지거나 뛰어내린 윗변은 잠깐 다시 디디지 않는다(아직 발 밑이어도 내려간다)
  const PERCH_M = 36;      // 윗변 끝에서 몸 가운데까지 띄우는 여백(S): 네 발이 다 올라서게
  const RIDE_STILL = 0.3;  // 타고 가던 창이 이만큼(초) 안 움직이면 멈춘 것 — 웅크림을 풀고 원래대로
  const RIDE_LABEL = "창 타는 중";
  function perchSpan() {
    const p = cat.perch, m = PERCH_M * S, mid = (p.x0 + p.x1) / 2;
    return p.x1 - p.x0 > 2 * m ? [p.x0 + m, p.x1 - m] : [mid, mid];
  }
  /** 돌아다닐 폭: 윗변이면 그 위, 아니면 화면(가장자리 여백) */
  const roamSpan = () => (cat.perch ? perchSpan() : [EDGE * S, W - EDGE * S]);
  /** 발(feetY) 아래 가장 가까운 윗변. 몸 가운데가 끝에서 8 넘게 안쪽이어야 디딘다. 화면 바닥보다 낮은 건 없다 */
  function surfaceAt(x, feetY) {
    if (cat.fly && cat.fly.through) return null; // 털실 줄 타기: 흔들며 지나는 창 윗변엔 안 내린다
    let best = null;
    for (const t of TOPS) {
      // 지금 올라 있는 면은 웅크린 깊이만큼 봐준다: 웅크렸다 뛰는 첫 프레임엔 몸이 낮아 발이 면 아래로 잡혀 디딤이 풀렸다(캣휠 폴짝이 바닥으로 빠졌다)
      const sink = cat.perch && cat.perch.id === t.id ? 12 * S : 2;
      if (x < t.x0 + 8 * S || x > t.x1 - 8 * S || t.y < feetY - sink || t.y > BASE_Y - 12 * S) continue;
      if (skipTop && skipTop.id === t.id && time < skipTop.until) continue;
      if (mover && t.fid && cat.jumpTop !== t.id && !(cat.perch && cat.perch.id === t.id) && !mover.over(t.fid)) continue; // 입체 방: 앞뒤가 다른 가구 앞에 떨어진 것이다
      // 캣휠 레일은 테 안이다: 캣휠로 뛰어든 점프(towerJump)나 이미 그 위일 때만 디딘다 — 옆에서 그냥 뛰거나 떨어지다 테를 뚫고 들어가지 않게
      if (t.wheel && cat.jumpTop !== t.id && !(cat.perch && cat.perch.id === t.id)) continue;
      if (!best || t.y < best.y) best = t;
    }
    return best;
  }
  /** 공중: 발 아래 바닥을 다시 본다(지나간 윗변은 놓고, 아래 윗변이 오면 거기 내린다) */
  function settleSurface() {
    const c = cat, t = surfaceAt(c.x, c.y + standH() * S - Math.max(0, c.vy) / 120);
    c.perch = t; floorY = t ? t.y : BASE_Y;
  }
  /**
   * 발판에서 떨어진다(창을 옮김·사라짐·줄어 발 밑이 빔). 하던 활동은 정리한다 — 소품은 그 자리에서 쏙 들어가고, 착지한 뒤엔
   * 감독이 새로 고른다(창 위 소품이 허공에 남거나 착지 뒤 엉뚱하게 이어지지 않게). 곁들임(헤드폰)은 낀 채 떨어진다
   */
  let dropped = { n: 0, why: "" }; // 마지막으로 발판에서 떨어뜨린 까닭과 번호 — 호스트가 Rust 로그에 남긴다(왜 떨어졌나)
  function dropOff(vx = 0, why = "") {
    const c = cat;
    dropped = { n: dropped.n + 1, why };
    c.perch = null; c.hopDir = 0; floorY = BASE_Y; // 내려가서 하려던 것(pendingAct)은 그대로 — 떨어져 내려앉은 뒤 한다
    if (c.act) endAct();
    if (GROUND.has(c.mode)) { c.vx = vx; c.vy = 0; c.afterGrab = true; c.dropH = 0; c.flyArm = { why: "down", t: 0 }; setMode("fall"); }
  }
  /**
   * 그쪽(d) 끝에서 뛰어내리면 닫힌 벽 여백(walls 의 92·S) 안에 떨어지는가. 뛰어내리기(hopStep: 옆 180·S, 위 160·S)는 2층 높이에서
   * 끝에서 약 70·S 밖에 닿는다
   */
  const hopBlocked = (d) => {
    const x = (d > 0 ? walkHi() : walkLo()) + d * 70 * S, m = 92 * S;
    return d > 0 ? !EDGES.right && x > W - m : !EDGES.left && x < m;
  };
  /**
   * 이 쪽(dir) 끝으로 걸어가 뛰어내린다. 그쪽이 벽에 막혔으면 열린 쪽으로 — 끝 칸 가구(캣타워·소파·그 밖의 올라앉는 면)에서 벽
   * 쪽으로 뛰면 벽에 튕겨 발판에 다시 앉고, 또 벽 쪽으로 뛰기만 했다(사용자: 폰 거실 왼쪽 끝 캣타워에서 내려오려다 계속 벽에 부딪힘)
   */
  function hopDown(dir) {
    const c = cat;
    if (!c.perch) return;
    let d = dir > 0 ? 1 : -1;
    if (hopBlocked(d) && !hopBlocked(-d)) d = -d;
    c.hopDir = d;
    if (c.mode === "walk" || c.mode === "idle") walkTo(c.hopDir > 0 ? walkHi() : walkLo());
  }
  function hopStep() { // idle 에서: 끝에 왔으면 바깥으로 폴짝
    const c = cat, d = c.hopDir;
    if (!c.perch) { c.hopDir = 0; return false; }
    const edge = d > 0 ? walkHi() : walkLo();
    if (Math.abs(c.x - edge) > 4 * S) { if (c.modeT > 0.15) walkTo(edge); return true; }
    if (c.face !== d) { c.face = d; setMode("idle"); return true; }
    if (c.modeT < 0.25) return true;
    skipTop = { id: c.perch.id, until: time + 0.6 };
    c.hopDir = 0; c.vx = d * 180 * S; c.vy = -160 * S; c.squash.v += 3; c.jumpFromWalk = false;
    c.flyArm = { why: "down", t: 0 }; // 높은 창에서 뛰어내리면 펴고 내려온다
    setMode("air");
    return true;
  }
  /**
   * 창 윗변·옆면. tops [{ id, win, x0, x1, y }], walls [{ id, win, x, y0, y1, face: "left"|"right" }](세계 좌표).
   * partial = 창 번호: 그 창 항목만 갈아 끼운다(올라탄 창이 움직이는 동안). 없으면 전부 바꾼다.
   * ride = { win, dx, dy }: 올라탄 창이 옮겨 간 만큼 — 고양이도 같이 옮겨 탄다(rideOn). 너무 빠르면 호스트가 안 준다(떨어진다)
   */
  function setPerches(p) {
    if (!WORLD || !p) return;
    const num = (v) => Number.isFinite(+v);
    const tops = (Array.isArray(p.tops) ? p.tops : []).filter((t) => t && t.id != null && num(t.x0) && num(t.x1) && num(t.y) && +t.x1 > +t.x0)
      .map((t) => ({ id: String(t.id), win: t.win, x0: +t.x0, x1: +t.x1, y: +t.y }));
    const walls = (Array.isArray(p.walls) ? p.walls : []).filter((w) => w && w.id != null && num(w.x) && num(w.y0) && num(w.y1) && +w.y1 > +w.y0)
      .map((w) => ({ id: String(w.id), win: w.win, x: +w.x, y0: +w.y0, y1: +w.y1, face: w.face === "right" ? "right" : "left" }));
    const part = p.partial != null && p.partial !== false && p.partial !== true;
    TOPS = part ? [...TOPS.filter((t) => t.win !== p.partial), ...tops] : tops;
    WALLS = part ? [...WALLS.filter((w) => w.win !== p.partial), ...walls] : walls;
    if (Array.isArray(p.bottoms)) { // 창 아래쪽 면(보이는 구간, 윗변과 같은 꼴) — 털실 줄을 건다. 안 보내는 호스트면 옆면에서 어림한다
      const bots = p.bottoms.filter((t) => t && t.id != null && num(t.x0) && num(t.x1) && num(t.y) && +t.x1 > +t.x0).map((t) => ({ id: String(t.id), win: t.win, x0: +t.x0, x1: +t.x1, y: +t.y }));
      BOTS = part && BOTS ? [...BOTS.filter((t) => t.win !== p.partial), ...bots] : bots;
    }
    const c = cat, was = c.perch;
    if (!was) return;
    const r = p.ride;
    // 서 있거나 앉아 있을 때만 탄다 — 뛰는 중·떨어지는 중은 발 아래를 매 프레임 다시 보고, 벽 타기처럼 활동이 몸 자리를 정하면 떨어진다
    if (r && r.win === was.win && num(r.dx) && num(r.dy) && GROUND.has(c.mode) && !(c.actP && c.actP.pos)) { rideOn(was, +r.dx, +r.dy); return; }
    const t = TOPS.find((o) => o.id === was.id);
    if (!t) { dropOff(0, "윗변 없음"); return; } // 창이 닫혔거나 가려졌다
    // 탈 만큼(ride) 없이 옮겨졌다(너무 빠르다 등): 떨어진다(잠깐 그 윗변은 안 디뎌 아래 발판·바닥까지). 끝 하나만 움직이면
    // 크기만 바뀐 것(다른 창이 일부를 가렸거나 창을 늘림)이라 그대로 선다
    const moved = Math.abs(t.y - was.y) > 0.5 || (Math.abs(t.x0 - was.x0) > 0.5 && Math.abs(t.x1 - was.x1) > 0.5);
    if (moved) { skipTop = { id: t.id, until: time + 0.6 }; dropOff(0, "창이 옮겨짐"); return; }
    c.perch = t; floorY = t.y;
    if (c.x < t.x0 || c.x > t.x1) dropOff(0, "발 밑이 빔"); // 창이 줄어 발 밑이 비었다
  }
  /**
   * 올라탄 창이 (dx, dy) 옮겨 갔다: 고양이와 몸에 딸린 점·활동 소품도 같이 옮기고, 웅크려 버티는 자세(crouch — 뛰지는 않는다)로
   * 탄다. RIDE_STILL 동안 더 안 오면 일어나 하던 자세(식빵·앉기·눕기)나 활동으로 돌아간다(idle 이 c.pose·c.act 를 다시 편다).
   * 옮겨 간 자리에 그 창 윗변이 없으면(다른 창에 가림·화면 밖·다른 모니터) 떨어진다. 크기 바꾸기는 dx 가 0 이라 윗변 높이만 따라간다
   */
  function rideOn(was, dx, dy) {
    const c = cat, x = c.x + dx, y = was.y + dy;
    const t = TOPS.find((o) => o.win === was.win && Math.abs(o.y - y) < 1 && x >= o.x0 && x <= o.x1);
    if (!t) { dropOff(0, "타고 간 자리에 윗변 없음"); return; }
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
      transformWorld((v) => v + dx, (v) => v + dy, 1);
      c.x = x; c.y += dy;
      if (c.tailRoot.init) { c.tailRoot.x += dx; c.tailRoot.y += dy; } // 꼬리가 옮겨진 만큼을 빠르기로 읽어 튕기지 않게
      const start = c.ride == null;
      c.ride = time;
      if (start) { c.vx = 0; c.speed = 0; setMode("crouch"); }
    }
    c.perch = t; floorY = t.y;
  }

  /* ---------- 가구(docs/neko-furniture.md) — 방·거실만 ----------
     호스트가 이 장소에 놓인 가구를 칸 번호로 준다(setFurniture). 자리·크기는 무대가 바뀔 때마다 칸(decor-draw furnitureSlots)과
     그림(furniture-art)으로 다시 잰다. 멈춘 가구는 호스트의 정지 그림 층이 그리고, 엔진은 활동 중 움직이는 것(도는 캣휠·톡 친
     조명)만 그린 뒤 furnitureHeld 로 알린다(그 층은 그걸 빼고 그린다). 상자 앞 겹은 늘 엔진이 고양이 위에 그린다.
     캣타워 발판·소파 쿠션은 올라앉는 면(TOPS)이 된다 — 화면 모드의 창 윗변과 같은 길이라 잡았다 놓아도 그 위에 내린다. */
  let furniture = []; // [{ id, kind, at, slot, on, x, slotW, box: { x, y, w, h } }]
  let HOLD_TOPS = []; // 물건을 얹는 가구 윗면(탁자): [{ fid, i, x0, x1, y }] — 선물 자리 furniture(decor-draw tops)
  const FURN_KINDS = new Set(["lamp", "cattower", "wheel", "sofa", "box", "table", "free"]);
  /**
   * 자유 가구(kind "free", docs/neko-furniture-free.md §8): 모양(shape)·쓰임새(uses, 호스트가 검사를 거친 칸 단위 — 고양이 키 FA.FREE_U 칸).
   * 올라앉는 면은 perch 쓰임새에서(고양이 키 단위로 — 기본 가구 면 표와 같은 길). 무대 크기에서 다시 보고(§7) 안 맞는 쓰임새는 그 자리에서 끈다
   */
  function freeUses(raw) {
    const n = (v) => Number.isFinite(v);
    return (Array.isArray(raw) ? raw : []).filter((x) => x && typeof x === "object" && (
      (x.u === "perch" && n(x.y) && n(x.x0) && n(x.x1) && x.x1 > x.x0) || (x.u === "inside" && n(x.x0) && n(x.x1) && n(x.rim) && x.x1 > x.x0) ||
      (x.u === "scratch" && (x.side === "left" || x.side === "right") && n(x.x) && n(x.top)) || (x.u === "bat" && n(x.x) && n(x.y))));
  }
  /** 감독에 알릴 쓰임새 이름: 켜진 것, perch 는 물건이 안 얹힌 면이 하나라도 있을 때만 */
  function freeUsesNow(f) {
    const perchFree = (f.surfaces || []).some((s, i) => !s.off && !decor.some((d) => d.surface === "furniture" && d.fid === f.id && d.fi === i));
    return [...new Set((f.usesOn || []).filter((x) => x.u !== "perch" || perchFree).map((x) => x.u))];
  }
  /** 이 무대에서 켜진 쓰임새(§7): perch 면은 앉은 고양이(키 0.8)가 무대 위로 안 나가면, inside 는 입구가 고양이 키 0.5 이상, bat 은 높이 0.4 이상 */
  function freeOn(f) {
    const u = FA.furnitureBox("free", S, f.slotW, f.shape).u, cat1 = 100 * S;
    return f.uses.filter((x) => x.u === "perch" ? FA.perchFits(x.y, u, S, BASE_Y) : x.u === "inside" ? (x.x1 - x.x0) * u >= 0.5 * cat1 : x.u === "bat" ? -x.y * u >= 0.4 * cat1 : true);
  }
  /** ride: 가구가 다른 칸으로 옮겨졌다 — 올라앉은 고양이도 같이 실려 간다(무대 크기가 바뀐 때는 고양이 자리를 따로 맞춘다) */
  function layoutFurniture(ride = false) {
    if (WORLD) return;
    for (const f of furniture) {
      const s = DD.furnitureX(f, W);
      f.x = s ? s.x : -1e6; f.slotW = s ? s.w : 0;
      const b = FA.furnitureBox(f.kind, S, f.slotW, f.shape);
      f.box = { x: f.x - b.w / 2, y: BASE_Y - b.h, w: b.w, h: b.h };
      if (f.kind === "free") { // 이 무대에서 켜진 쓰임새와 올라앉는 면(perch 전부 — 못 쓰는 면은 off, 번호는 선물 자리가 같이 쓴다)
        f.usesOn = freeOn(f);
        f.surfaces = FA.freeSurfaces(f.uses, S, f.slotW, f.shape, BASE_Y);
      }
    }
    // 올라앉는 면(그림 furniture-art 한 곳): 캣타워 발판·소파 쿠션·캣휠 안 레일·탁자 윗면·자유 가구 perch(off 는 빼되 번호 i 는 그대로)
    TOPS = furniture.flatMap((f) => FA.furnitureSurfaces(f.kind, S, f.slotW, f.surfaces, f.shape)
      .flatMap((sf, i) => (sf.off ? [] : [{ id: `f:${f.id}:${i}`, win: "furniture", fid: f.id, i, wheel: f.kind === "wheel", hold: !!sf.hold, soft: !!f.surfaces?.[i]?.soft, x0: f.x + sf.x0, x1: f.x + sf.x1, y: BASE_Y - sf.y }])));
    HOLD_TOPS = TOPS.filter((t) => t.hold).map((t) => ({ fid: t.fid, i: t.i, x0: t.x0, x1: t.x1, y: t.y }));
    const c = cat, was = c.perch;
    if (!was) return;
    const t = TOPS.find((o) => o.id === was.id);
    if (!t) { dropOff(0, "가구 치움"); return; } // 올라 있던 가구를 치웠다
    // 올라 있던 면이 옮겨졌다(무대 크기): 자세 높이 그대로 그 차이만큼 통째로(몸에 딸린 점과 같이)
    const fy = floorY;
    c.perch = t; floorY = t.y;
    if (ride && Math.abs(t.x0 - was.x0) > 0.5) { const dx = t.x0 - was.x0; transformWorld((x) => x + dx, (y) => y, 1); c.x += dx; }
    if (GROUND.has(c.mode) && fy !== floorY) { transformWorld((x) => x, (y) => y + floorY - fy, 1); c.y += floorY - fy; }
  }
  function setFurniture(items) {
    if (WORLD) return;
    const prev = new Map(furniture.map((f) => [f.id, f]));
    furniture = (Array.isArray(items) ? items : []).filter((f) => f && f.id != null && FURN_KINDS.has(f.kind) && (f.at === "sidebar" || f.at === "dock") && Number.isInteger(f.slot))
      .map((f) => ({ id: String(f.id), kind: f.kind, at: f.at, slot: f.slot, u: f.u, on: prev.get(String(f.id))?.on ?? !!f.on, accent: typeof f.accent === "string" ? f.accent : "",
        ...(f.kind === "free" ? { shape: validateShape(f.shape), uses: freeUses(f.uses) } : {}),
        surfaces: Array.isArray(f.surfaces) ? f.surfaces.filter((s) => s && [s.y, s.x0, s.x1].every(Number.isFinite) && s.x1 > s.x0) : undefined, inV: prev.get(String(f.id))?.inV ?? 0, spin: prev.get(String(f.id))?.spin ?? 0, spinV: prev.get(String(f.id))?.spinV ?? 0, x: 0, slotW: 0, box: null }));
    const shoved = furniture.find((f) => { const o = prev.get(f.id); return o && o.at === f.at && (o.slot !== f.slot || o.u !== f.u) && furnInside(o); }); // 들어가 놀던 가구가 옮겨졌다: 나와서 다시 고른다
    if (shoved && cat.act) endAct();
    layoutFurniture(true);
    const bs = actOf("box"); if (bs) bs.roam = !!furnOf("box"); // 상자 가구가 있으면 상자 놀이는 그리로 걸어간다
    if (cat.act && FURN_ACTS.has(cat.act.key) && !furnOf(cat.act.key)) endAct(); // 그 가구를 치웠다
    const FREE_USE = { fperch: "perch", fhide: "inside", fscratch: "scratch", fbat: "bat" };
    if (cat.act && FREE_USE[cat.act.key] && !furniture.some((f) => f.kind === "free" && f.usesOn?.some((x) => x.u === FREE_USE[cat.act.key]))) endAct(); // 자유 가구를 치웠다
    syncFurnHeld();
  }
  /** 활동 키 → 가구(이 장소에 놓인 것) */
  const FURN_ACTS = new Set(["lamp", "cattower", "wheel", "sofa", "table"]);
  const furnOf = (kind) => furniture.find((f) => f.kind === kind) || null;
  function hitFurniture(x, y) {
    for (let i = furniture.length - 1; i >= 0; i--) {
      const b = furniture[i].box;
      if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return furniture[i].id;
    }
    return null;
  }
  /** 엔진이 지금 그리는 가구(움직이는 것): 정지 그림 층은 이걸 빼고 그린다 */
  // 캣휠은 서서히 멈추는 동안과 멈춘 각이 0(발바닥 로고가 바로 선 각, 정지 그림 층의 각)이 아닐 때도 엔진이 그린다 — 넘길 때 튀지 않게
  const wheelOff = (f) => f.kind === "wheel" && (Math.abs(f.spinV || 0) > 0.02 || Math.abs(Math.sin((f.spin || 0) / 2)) > 0.004);
  const furnHeld = (f) => f.spinning || f.tapT > 0 || wheelOff(f);
  const furnHeldIds = () => furniture.filter(furnHeld).map((f) => f.id);
  let furnHeldKey = "";
  function syncFurnHeld() {
    const ids = furnHeldIds(), key = ids.join("\n");
    if (key !== furnHeldKey) { furnHeldKey = key; emit("furnitureHeld", ids); }
  }
  // 엔진이 그리는 가구는 늘 통째로(두 겹 다) 고양이 뒤에 — 정지 그림 층과 같다. 맡겠다고 알린 것(furnHeld)은 다 그린다:
  // 서서히 멈추는·멈춘 각이 0 이 아닌 캣휠을 빼먹어 숨 고르기마다 바퀴 몸통이 사라졌다 나타났다(사용자: 깜빡깜빡)
  function drawFurnitureBack() {
    for (const f of furniture) if (furnHeld(f)) {
      ctx.save();
      if (f.tapT > 0) { ctx.translate(f.x, BASE_Y); ctx.rotate(Math.sin(f.tapT * 18) * 0.05 * f.tapT); ctx.translate(-f.x, -BASE_Y); }
      // front·inV: 앞 겹을 고양이 위에 또 그리는 동안 비치는 앞 겹 도형은 뒤에서 그만큼 뺀다(furniture-art — 두 번 칠해 덜 비치지 않게)
      FA.drawFurniture(ctx, f.kind, f.x, BASE_Y, S, { on: f.on, spin: f.spin || 0, slotW: f.slotW, accent: f.accent || theme.accent, layer: "all", shape: f.shape, t: motionOf(f.id), ...(f.inV > 0 ? { inV: f.inV, front: f.usesOn?.find((x) => x.u === "inside")?.front } : {}) });
      ctx.restore();
    }
  }
  /**
   * 고양이가 들어가 있는 가구(앞 겹을 고양이 위에 그린다, 사용자: 활동으로 들어갈 때만 — 옆을 지나가면 가구를 뚫고 다니는 것처럼
   * 보였다): 캣휠은 레일 위(perch — 달리기·숨 고르기), 상자는 상자 놀이로 상자 앞에 닿아 들어가는 동안
   */
  function furnInside(f) {
    const c = cat;
    if (f.kind === "wheel") return !!c.perch && c.perch.fid === f.id;
    if (f.kind === "box") return !!c.act && c.act.key === "box" && !!c.act.fbox && c.act.fbox.id === f.id && c.mode === "act";
    if (f.kind === "free") return !!c.act && c.act.key === "fhide" && c.act.fid === f.id && c.mode === "act" && c.act.t - c.act.ta > 0;
    return false;
  }
  /** 들고 날 때 앞 겹이 튀지 않게 이만큼(초) 서서히(f.inV 0~1) */
  const FURN_IN_SEC = 0.25;
  function drawFurnitureFront() {
    // 들어가 있는 상자·캣휠만 앞 겹을 고양이 위에(들어가 있으면 안에 있는 것처럼). 캣휠 이음 자국은 도는 각도로
    for (const f of furniture) if (f.inV > 0) {
      ctx.save(); ctx.globalAlpha = f.inV;
      FA.drawFurniture(ctx, f.kind, f.x, BASE_Y, S, { slotW: f.slotW, accent: f.accent || theme.accent, spin: f.spin || 0, layer: "front", shadow: null, shape: f.shape, front: f.usesOn?.find((x) => x.u === "inside")?.front, t: motionOf(f.id) });
      ctx.restore();
    }
  }
  function furnitureMenuOf(id) {
    const f = furniture.find((o) => o.id === id);
    if (!f || !f.box) return false;
    emit("furnitureMenu", { id: f.id, x: f.box.x + f.box.w, y: f.box.y });
    return true;
  }
  /** 조명을 톡: 켜고 끄고 알린다(호스트가 그 가구 항목에 적어 setFurniture 의 on 으로 돌려준다 — 다른 기기도 같이) */
  function toggleLamp(f) {
    f.on = !f.on; f.tapT = 1;
    emit("lamp", { id: f.id, on: f.on });
    syncFurnHeld();
  }
  function furnitureStep(dt) {
    for (const f of furniture) {
      // 목표에 닿으면 그대로(예전엔 1 에 닿은 다음 프레임에 도로 내려가 1 ↔ 0.97 을 오갔다 — 자르기 원이 프레임마다 커졌다 줄어
      // 테 밖으로 나온 꼬리·몸이 깜빡였다, 사용자)
      const to = furnInside(f) ? 1 : 0, v = f.inV || 0;
      f.inV = to > v ? Math.min(to, v + dt / FURN_IN_SEC) : Math.max(to, v - dt / FURN_IN_SEC);
    }
    let changed = false;
    for (const f of furniture) if (f.tapT > 0) { f.tapT = Math.max(0, f.tapT - dt * 1.4); if (!f.tapT) changed = true; }
    // 캣휠 회전(사용자: 도는 방향을 달리는 방향에 맞게): 발 밑 레일이 발과 반대로 밀린다 — 오른쪽 보고 달리면 바닥이 왼쪽 = 화면에서
    // 시계 방향(캔버스 +각). 각속도는 발 속도 ÷ 발 반지름(레일 띠 안 12.2/32·키)에 다가가고, 숨 고르기·끝나면 서서히 멈춘다(관성)
    for (const f of furniture) if (f.kind === "wheel" && f.box) {
      const run = cat.treadmill && f.spinning, to = run ? (cat.face * cat.speed) / Math.max(1, f.box.h * 0.38) : 0, was = wheelOff(f);
      f.spinV = (f.spinV || 0) + (to - (f.spinV || 0)) * (1 - Math.exp(-dt * (run ? 5 : 1.4)));
      if (!run && Math.abs(f.spinV) < 0.02) f.spinV = 0;
      f.spin = (f.spin || 0) + f.spinV * dt;
      if (was !== wheelOff(f)) changed = true;
    }
    if (changed) syncFurnHeld();
  }

  /* ---------- 열린 가장자리(여러 모니터) ----------
     닫힌 쪽은 지금처럼 벽. 열린 쪽은 호스트가 walkTo·walkOut 으로 시킬 때만 몸 길이만큼 넘어갈 수 있고, 고양이 가운데가
     세계 밖으로 나가는 순간 "edge" 를 한 번 알린다. 산책·마우스 따라가기는 열린 쪽이어도 넘지 않는다. */
  const BEYOND = 90; // 넘어갈 때 목표: 가장자리 밖 이만큼(S) — 몸 가운데가 확실히 넘는다
  let EDGES = { left: false, right: false };
  let edgeFired = null;
  /** 걸을 수 있는 폭. 열린 쪽은 밖으로 BEYOND 까지 */
  const walkLo = () => (cat.perch ? perchSpan()[0] : EDGES.left ? -BEYOND * S : EDGE * S);
  const walkHi = () => (cat.perch ? perchSpan()[1] : EDGES.right ? W + BEYOND * S : W - EDGE * S);
  /** 가장자리 밖을 향해 걷는 중(이땐 마우스 따라가기가 목표를 빼앗지 않는다) */
  const crossingEdge = () => cat.target != null && (cat.target < 0 || cat.target > W);
  let returning = false; // 닫힌 쪽 밖에 있다가 걸어 들어오는 중(이땐 벽이 막지 않는다)
  let releasedHigh = false; // 위 모니터와 맞닿은 끝에 걸쳐 놓여 떨어지는 중(이땐 천장이 당기지 않는다)
  function setEdges(e) {
    EDGES = { left: !!(e && e.left), right: !!(e && e.right) };
    const c = cat, lo = walkLo(), hi = walkHi();
    // 닫힌 쪽 밖(또는 그쪽으로 걷는 중)이면 걸어서 들어온다 — 순간이동하지 않게
    const outside = (!EDGES.left && c.x < EDGE * S) || (!EDGES.right && c.x > W - EDGE * S);
    if (outside) returning = true;
    if (outside || (c.target != null && (c.target < lo || c.target > hi))) {
      if (GROUND.has(c.mode) || c.mode === "walk") walkTo(clamp(c.x, lo, hi));
    }
    if (crossGoal != null && !EDGES[crossSide]) { // 건넌 뒤(또는 못 건너) 끝이 닫혔다: 이 모니터 안의 목표면 마저 걷는다
      const g = crossGoal;
      crossGoal = crossSide = null;
      if (g > lo && g < hi && (GROUND.has(c.mode) || c.mode === "walk")) walkTo(g);
    }
  }
  function walkOut(side) {
    if (AWAY || doorway.away) return;
    if (cat.perch) { hopDown(side === "left" ? -1 : 1); return; } // 창 위면 먼저 내려온다(다음 walkOut 에 걸어 나간다)
    setEdges({ ...EDGES, [side === "left" ? "left" : "right"]: true });
    walkTo(side === "left" ? -BEYOND * S : W + BEYOND * S);
  }
  function checkEdges() {
    if (AWAY) return;
    const c = cat, out = c.x < 0 ? "left" : c.x > W ? "right" : null;
    if (!out) { edgeFired = null; return; }
    if (EDGES[out] && edgeFired !== out) {
      edgeFired = out; emit("edge", out);
    }
  }

  /* ----- 다른 장소로 가기(neko.act, 사용자가 시킨 일) -----
     고양이 문이 솟아 그리로 지나다닌다(doorway): 방·거실은 그쪽 벽에, 마당은 네코 곁에.
     leave: 문을 지나 다 나가고 문이 닫히면 "exit" 한 번(여러 모니터 건너기의 "edge" 와 따로). 하던 놀이는 접는다(물고 나가는 선물 놀이만 그대로).
     enterFrom: 문 너머에서 지나 들어온다. put = 입에 문 그 id 를 들어와 멈추면 앞에 내려놓고 "put" 으로
     바닥 자리를 알린다(저장은 호스트) */
  let putId = null;
  function leave(side) {
    if (AWAY) return;
    if (cat.act && cat.act.key === "vacuum") vacuumStop(cat.act);
    if (!doorway.away && cat.act && !cat.act.out) chooseAct(null); doorway.leave(side === "left" ? "left" : "right");
  }
  function turnBack() { if (!AWAY) doorway.turnBack(); }
  function enterFrom(side, o) {
    if (AWAY) return;
    putId = o && o.put != null ? String(o.put) : null;
    doorway.enter(side === "left" ? "left" : "right");
  }
  /** 그쪽 끝 밖 바닥에 세운다(하던 활동은 끝, 창 위면 내려온 셈, 입에 문 것은 그대로). 닫힌 끝이라도 걸어 들어올 수 있게 */
  function placeOutside(side) {
    const from = side === "left" ? "left" : "right"; doorway.home();
    standAt(from === "left" ? -BEYOND * 0.7 * S : W + BEYOND * 0.7 * S, from === "left" ? 1 : -1);
    EDGES = { left: false, right: false }; returning = true;
    return from;
  }
  /** 마당 창이 다시 떴는데 고양이가 전에 나간 채다(문 너머·화면 밖): 안에 세운다(안 보이는 동안 옮기는 셈이다). 안에 있으면 그대로 */
  function comeBack() {
    if (AWAY) return; doorway.home(); if ((cat.x >= 0 && cat.x <= W)) return;
    const left = cat.x < 0;
    standAt(left ? W * 0.12 : W * 0.88, left ? 1 : -1);
  }
  function standAt(x, face) {
    const c = cat;
    if (c.act) endAct();
    edgeFired = null;
    const dy = c.perch ? BASE_Y - floorY : 0;
    if (c.perch) { c.perch = null; c.hopDir = 0; floorY = BASE_Y; }
    const dx = x - c.x;
    transformWorld((x) => x + dx, (y) => y + dy, 1);
    c.x += dx; c.y += dy; c.vx = 0; c.target = null;
    for (const j of c.jig) j.init = false;
    c.tailRoot.init = false;
    if (!GROUND.has(c.mode) || c.mode !== "idle") setMode("idle");
    c.y = floorY - standH() * S;
    c.face = face;
  }

  /* ----- 데스크탑(Spaces) 넘김: 주인 찾으러 오기(docs/neko-screen-mode.md, 사용자 결정 2026-12-09) -----
     고양이 창은 한 데스크탑에만 있어 주인이 넘기면 고양이는 옛 데스크탑에 그대로 남는다(setOwner(false)). 알아채기는 고양이 상태로만
     정한다 — 확률·난수 없음: 자는 중(눕기)이면 모르고 깨면, 활동 중이면 끝나고, 토라졌으면 풀리고, 산책 중이면 돌아와서 — 한가한
     채로 NOTICE_S 가 지나면 알아챈다(빠른 질문으로 부르면(call) 한가할 때 기다리지 않는다). 알아채면 두리번(몸을 양쪽으로 돌리고 꼬리
     물음표)한 뒤 "seek" → 호스트가 창을 지금 데스크탑으로 옮기고 arrive → 주인이 간 쪽의 반대 끝(Rust 가 떠날 때 본 미끄럼 —
     모르면 가까운 끝) 밖에서 넘기 전 자리 근처까지 종종걸음으로
     들어온다(하던 자세는 멈춘 뒤 다시, 창 위였으면 내려온 셈, 입에 문 것은 그대로). 그새 주인이 돌아오면(setOwner(true)) 두리번을
     멈추고 그 자리에 그대로 있는다. 안 보이는 동안 호스트가 advance 로 시간을 흘린다(그리지 않는다) */
  const NOTICE_S = 3;   // 한가한 채로 이만큼(초) 지나면 주인이 없는 걸 알아챈다
  const SEEK_S = 1.9;   // 두리번(돌아보기 두 번) 길이
  const TROT = 1.8;     // 종종걸음: 평소 걸음의 배
  const SEEK_LABEL = "주인 찾는 중";
  let owner = { here: true, free: 0, called: false, seek: null };
  /** 두리번 시작·끝(cat.seeking 은 상태 글·idle 이 본다 — 엔진을 만드는 중에도 읽혀 cat 에 둔다) */
  function setSeek(v) { owner.seek = v; if (cat.seeking !== !!v) { cat.seeking = !!v; refreshLabel(); } }
  /** 주인을 못 알아챌 상태: 자는 중(눕기)·활동 중(삐짐 포함)·토라짐·산책 중 */
  const ownerBusy = () => { const c = cat; return !!AWAY || doorway.away || c.mode === "lie" || c.pose === "lie" || !!c.act || !!c.sulky || c.petSulk > 0 || !GROUND.has(c.mode); };
  function setOwner(here) {
    owner = { here: !!here, free: 0, called: false, seek: owner.seek };
    setSeek(null);
  }
  function call() { if (!owner.here) owner.called = true; }
  function ownerStep(dt) {
    if (owner.here) return;
    const c = cat, s = owner.seek;
    if (s) {
      if (ownerBusy() || c.mode === "grabbed") { setSeek(null); owner.free = 0; return; } // 그새 다른 일(감독이 시킨 활동 등): 끝나면 다시
      s.t += dt; c.vx = 0;
      if (c.mode === "idle" && s.turns < 2 && s.t > 0.45 + 0.6 * s.turns) { c.face = -c.face; setMode("idle"); s.turns++; } // 양쪽을 돌아본다
      if (s.t >= SEEK_S && !s.sent) { s.sent = true; emit("seek"); }
      return;
    }
    owner.free = ownerBusy() ? 0 : owner.free + dt;
    if (owner.free > 0 && (owner.called || owner.free >= NOTICE_S)) {
      c.target = null; c.hopDir = 0; c.vx = 0; c.speed = 0; c.resume = false;
      if (c.mode !== "idle") setMode("idle");
      setSeek({ t: 0, turns: 0, sent: false });
      startTailEp("question", SEEK_S);
      c.ears.forEach((e) => (e.v -= 2.5)); // 귀를 쫑긋
    }
  }
  /** 호스트가 창을 지금 데스크탑으로 옮겼다(숨긴 채): from 끝(모르면 가까운 끝) 밖에 세우고 넘기 전 자리 근처까지 종종걸음으로 들어온다 */
  function arrive(from) {
    const c = cat, to = c.x;
    setOwner(true);
    if (AWAY) return;
    placeOutside(from === "left" || from === "right" ? from : to < W / 2 ? "left" : "right");
    c.trot = true;
    walkTo(to);
  }
  /** 못 옮겼다(그새 돌아왔으면 setOwner(true) 가 따로 온다): 두리번을 접고 한가해지면 다시 알아챈다 */
  function seekFailed() { owner.free = 0; setSeek(null); }

  function putDown() {
    const id = putId, i = carrying.findIndex((o) => o.id === id);
    putId = null;
    if (i < 0) return;
    const h = carrying[i].kind === "shape" ? decorDims(carrying[i].shape, carrying[i].k || 1).h : 0;
    const x = (carrying[i].to && carrying[i].to[0]) ?? clamp(ahead(26), decorM() + h / 2, W - decorM() - h / 2);
    if (carrying[i].float && !(time - carrying[i].dn >= FLOAT_DOWN)) { // 띄워 온 것: 먼저 내려앉힌 뒤에 놓는다
      if (carrying[i].dn == null) { carrying[i].dn = time; carrying[i].to = [x, floorY]; }
      putId = id; return;
    }
    const [it] = carrying.splice(i, 1);
    emit("carry", carrying.slice());
    const spot = spotOf(x, floorY, h);
    emit("put", { id: id.replace(/^(gift|decor):/, ""), ...spot });
  }

  function initPose() {
    const c = cat;
    c.y = floorY - standH() * S; c.rot = 0;
    for (const L of c.legs) { const h = hipWorld(L); L.foot.set(h[0], floorY - PAW.ry * S - (L.far ? 2.5 * S : 0)); solveLeg(L); }
    const a = L2W(HEAD_ANCHOR[0], HEAD_ANCHOR[1]); c.head.set(a[0], a[1]); c.headAnc = a;
    resetTail();
  }

  /* ---------- 입력 ---------- */
  /** 머리 원(누르기·쓰다듬기가 머리인지). k 배로 넓혀 볼 수 있다 */
  function onHead(px, py, k = 1) { return Math.hypot(px - cat.head.x, py - cat.head.y) < 38 * S * k; }
  function hitCat(px, py) {
    if (AWAY || doorway.between) return false; // 산책 중: 팻말은 누를 게 아니다(클릭은 뒤로 지나간다) · 고양이 문을 지나는 중
    const c = cat;
    if (onHead(px, py)) return true;
    const [lx0, ly0] = rotv(px - c.x, py - c.y, -c.rot);
    const lx = (lx0 / S) * c.face, ly = ly0 / S;
    return (lx / 50) ** 2 + (ly / 34) ** 2 < 1;
  }
  // E4: 화면 모드는 창이 곧 세계라 clientX·clientY 가 그대로 세계 좌표다(캔버스는 움직이는 작은 영역일 뿐)
  function toStage(e) {
    if (WORLD) return [e.clientX, e.clientY];
    const p = rawAt = rawOf(e); return pointMap ? pointMap(p[0], p[1]) : p;
  }
  let rawAt = null; // 마지막 마우스의 화면 자리(repoint)
  /** 복셀 무대: 마우스가 가만히 있어도 카메라가 돌거나 네코가 움직이면 가리키는 곳이 달라진다. 저쪽이 매 프레임 부른다 */
  function repoint() { if (!pointMap || !rawAt || !mouse.seen || WORLD) return; const [x, y] = pointMap(rawAt[0], rawAt[1]); mouse.x = x; mouse.y = y; }
  /** 이 점이 네코인가·어느 물건인가. 복셀이면 보이는 입체로 저쪽이 답하고(앞에 있는 것이 이긴다), 아니면 2D 자리로 */
  const vox = () => !!(picker && !WORLD);
  const catAt = (e, x, y) => (vox() ? !AWAY && !doorway.between && picker.cat(...rawOf(e)) : hitCat(x, y));
  const basketAtPoint = (e, x, y) => (vox() ? wandOn() && picker.basket(...rawOf(e)) : hitBasket(x, y));
  const bubbleAtPoint = (e, x, y) => (vox() ? bubbles.indexOf(picker.bubble(...rawOf(e))) : hitBubble(x, y));
  const decorAtPoint = (e, x, y) => (vox() ? picker.pick(...rawOf(e)) : hitDecor(x, y));
  let pointMap = null; // 복셀 무대: 화면에서 누른 자리 → 2D 무대 자리(setPointMap)
  let picker = null; // 복셀 무대: 무엇을 가리켰는지 보이는 입체로 답한다(setPicker). 물건을 드는 것은 tosser
  const rawOf = (e) => pointIn(e, canvas);
  let tosser = null; // 복셀 방: 물건을 앞뒤까지 있는 자리에서 들고 던진다(setTosser — room/scene/toss)
  const canHold = (e, x, y) => { const id = decorAtPoint(e, x, y), d = id && decor.find((o) => o.id === id); return !!d && (!vox() || (loose(d) && !onWall(d))); };
  /**
   * 복셀 무대(neko/voxel, 방·거실)가 매 프레임 읽는 지금 모습. 판단·움직임은 이 엔진이 하고 그리기만 저쪽이 한다. 안 그리는 동안
   * (setShown(false))에는 그리기가 정하던 물건 누르기 칸(d.box)이 낡으니 여기서 맞춘다
   */
  function stageNow() {
    const c = cat, on = c.perch && c.perch.fid ? c.perch : null, feet = GROUND.has(c.mode) ? floorY : Math.min(BASE_Y, c.y + standH() * S), in01 = (v) => clamp(v, 0, 1), top = c.jumpTop ? TOPS.find((t) => t.id === c.jumpTop) : null;
    const inside = furniture.find((f) => furnInside(f));
    return {
      W, H, S, floorY: BASE_Y, door: doorway.door, out: doorway.gone,
      cat: {
        x: c.x, lift: Math.max(0, BASE_Y - feet), turn: c.turn.x, mode: c.mode, sit: in01(c.sit.x), loaf: in01(c.loaf.x), lie: in01(c.lie.x), gait: c.gait, rot: GROUND.has(c.mode) ? 0 : c.rot * c.face,
        expr: expression(), lid: c.lid.x, smile: c.smile.x, look: [c.pupil.x, c.pupil.y], activity: c.act ? c.act.key : null, near: c.act && c.act.id != null ? String(c.act.id) : null,
        sign: activeTailSign(), sulk: (c.petSulk || 0) > 0 || !!c.sulky, magic: magic && magic.off < 0 ? { aim: magic.aim, hat: !worn.head, star: !magic.noStar } : null, phones: hpShown() ? hpAlpha() : 0,
        on: on ? { fid: on.fid, i: on.i } : top && top.fid ? { fid: top.fid, i: top.i } : null, inside: inside ? inside.id : null,
        // 복셀이 앞뒤로도 걷고, 보는 쪽을 입체로 셈하는 데 쓴다
        hold: [lerp(520, 250, c.soft), lerp(40, 24, c.soft)],
        gaze: c.petSulk > 0 && c.mode !== "grabbed" ? "away" : actLook() ?? (mouseActive() && !dozing() ? "mouse" : null),
        acting: actingOf(c, S, floorY, standH() * S), fly: rideNow(), head: [c.head.x, c.head.y], body: [c.x - c.face * 22 * S, c.y + 8 * S], pats: c.pats || 0, lean: leaning(), press: c.headPress.x, carry: carrying.some((it) => !it.float),
      },
      gifts: decor.filter((d) => !d.pending).map((d) => {
        const L = decorLayout(d); d.box = d.hidden ? null : { x: L.x - L.w / 2, y: L.bottom - L.h, w: L.w, h: L.h };
        return { id: d.id, shape: d.shape, x: L.x, bottom: L.bottom, w: L.w, h: L.h, u: L.u, rot: (d.rot || 0) + (d.wob ? d.wob.x * 0.1 : 0), hidden: !!d.hidden, drag: L.drag, z: d.z, wall: onWall(d) || (L.drag && !L.onFloor && !decorDrag.toss), lie: !!L.lie, on: !L.drag && !d.px && d.surface === "furniture" ? { fid: d.fid, i: d.fi } : null };
      }),
      furniture: furniture.filter((f) => f.slotW > 0).map((f) => ({ id: f.id, x: f.x, slotW: f.slotW, lamp: !!f.on, spin: f.spin || 0 })),
    };
  }
  let press = null;
  /**
   * 끄는 중에 창이 다른 모니터로 옮겨졌으면(shiftWorld) 옛 창 좌표로 온 알림을 새 좌표로 바꾼다. 웹뷰는 포인터 알림을 화면 갱신에
   * 맞춰 늦게 주어, 옮겼다는 알림 뒤에도 옮기기 전 창에서 잰 좌표가 하나쯤 더 온다(재 보니 건너기 30번에 19~23번). 그대로 쓰면 커서가
   * 모니터 하나만큼 떨어진 줄 알고 한 프레임에 100px 넘게 튀었다 돌아왔다. 마지막 커서에 가까운 쪽으로 읽고, 새 좌표가 하나 오면
   * 그 뒤는 다 새 좌표다
   */
  const LATE_MS = 250; // 이만큼 지나면 옛 좌표로 읽지 않는다(한 번 잘못 읽어도 오래 안 가게)
  let lateShift = null, lateMoves = 0;
  function fromOldWindow([x, y]) {
    const L = lateShift;
    if (!L) return [x, y];
    const old = [x + L.dx, y + L.dy], far = (p) => Math.hypot(p[0] - mouse.x, p[1] - mouse.y);
    if (performance.now() < L.until && far(old) < far([x, y])) { lateMoves++; return old; }
    lateShift = null;
    return [x, y];
  }
  // 눌림·움직임·우클릭은 고양이 캔버스와 (화면 모드면) 선물 캔버스에 같이 붙인다 — 마당 선물은 고양이 둘레 밖에 있어
  // 고양이 캔버스에 안 닿는다. 캡처·커서 모양은 이벤트를 받은 캔버스(el)에
  function onPointerDown(e) {
    if (fileAt || !isGrabPress(e)) return; // 파일을 끄는 동안엔 잡기·쓰다듬기 반응을 안 한다(§7). 우클릭은 메뉴만(onContextMenu)
    const el = e.currentTarget, [x, y] = toStage(e);
    mouse.x = x; mouse.y = y; mouse.t = time; mouse.seen = true;
    // 문 물건이 먼저: 입에서 끌어내기가 쓰다듬기·목덜미 잡기로 새지 않게. 끌어내기는 호스트가 한다
    if (hitCarry(x, y)) { emit("carryPress", { x, y, pointerId: e.pointerId }); e.preventDefault(); return; }
    // 탄 풍선: 누르면 하나 터진다(잡기보다 먼저 — 풍선 위에서 누른 것은 목덜미 잡기로 안 넘어간다)
    { const bi = hitBalloon(x, y); if (bi >= 0) { rideFx(() => popBalloon(bi)); e.preventDefault(); return; } }
    if (hitRideBubble(x, y)) { rideFx(popRideBubble); e.preventDefault(); return; } // 타는 비눗방울: 퐁
    // 비눗방울도 누르는 순간 터진다(잡기보다 먼저). 놀던 네코는 그쪽을 본다
    { const ui = bubbleAtPoint(e, x, y); if (ui >= 0) { const b = bubbles[ui]; popBubble(ui); if (cat.act && cat.act.key === "bubbles") cat.act.saw = { x: b.x, y: b.y, t: 0.7 }; e.preventDefault(); return; } }
    const thing = decorAtPoint(e, x, y);
    if (catAt(e, x, y)) {
      // 바로 잡지 않는다: 움직이거나 잠깐 누르고 있으면 잡기, 그냥 떼면 '냥'
      press = { id: e.pointerId, x, y, t: performance.now(), grabbing: false, el };
      el.setPointerCapture(e.pointerId);
      e.preventDefault(); emit("hold", true);
    } else if (thing && vox() && !decor.some((o) => o.id === thing && loose(o) && !onWall(o))) { // 복셀: 벽에 건 것은 톡 누르면 움직이기만 하고(옮기기는 꾸미기 모드), 크리스마스 꾸밈은 눌러 본다
      const d = decor.find((o) => o.id === thing); if (!d) return;
      if (thing.startsWith("xmas:")) emit("decorTap", { id: thing }); touched(d, true); e.preventDefault();
    } else if (thing && decor.some((o) => o.id === thing && o.box)) { // 놓아 둔 물건: 잡고 끌어 옮긴다(고양이 뒤에 있으니 고양이 다음에 본다)
      const d = decor.find((o) => o.id === thing), b = d.box;
      const toss = vox() ? tosser.grab(d.id, ...rawOf(e)) : null; if (vox() && !toss) return; // 복셀: 날던 것도 그 자리에서 잡힌다
      const [px, py] = toss ? rawOf(e) : [x, y]; // 움직였는지는 화면에서 잰다(복셀은 앞뒤로만 끌면 무대 자리가 그대로다)
      if (toss) { d.fall = null; d.slide = null; d.vx = 0; } else stopDecor(d); touched(d);
      // 기운 물건은 집는 순간 똑바로(사용자, 놓으면 0 으로 저장). 누운 액자는 끌기 시작할 때(누르기만 하면 그대로 누워 있다)
      const rot0 = d.rot;
      if (!(d.frame && d.surface === "floor")) d.rot = 0;
      // 네코가 갖고 놀던(쫓던) 그 물건이면 그만둔다 — 잡은 물건을 다시 쳐서 끌기 밑에서 굴리지 않게
      if (cat.act && (cat.act.key === "giftplay" || cat.act.key === "chase") && cat.act.id === d.id) endAct();
      decorDrag = { id: d.id, pointerId: e.pointerId, dx: x - (b.x + b.w / 2), dy: y - (b.y + b.h), x: b.x + b.w / 2, bottom: b.y + b.h, sx: px, sy: py, el, rot0, toss: !!toss };
      // 터치·펜으로 꾹 누르면(HOLD_MS 동안 HOLD_SLOP 안) 끌기를 접고 우클릭처럼 '정리' 메뉴. iOS 웹뷰엔 contextmenu 가
      // 안 온다. 마우스는 우클릭만 — 누른 채 잠깐 있다 끄는 손버릇을 막지 않게
      if (e.pointerType !== "mouse") {
        const hold = { x: px, y: py, t: 0 };
        hold.t = setTimeout(() => {
          if (!decorDrag || decorDrag.hold !== hold) return;
          const g = decorDrag; decorDrag = null; // 놓지 않고 접는다 — decorMove 없이 제자리로(각도도 — 메뉴만 띄운 건 집은 게 아니다)
          const o = decor.find((q) => q.id === g.id); if (o) { o.rot = g.rot0; if (g.toss) letGo(o); }
          g.el.classList.remove("dragging"); emit("hold", false);
          decorMenuOf(decor.find((o) => o.id === g.id));
        }, HOLD_MS);
        decorDrag.hold = hold;
      }
      try { el.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 포인터: 캡처 없이도 끌린다 */ }
      el.classList.add("dragging"); e.preventDefault(); emit("hold", true);
    } else if (basketAtPoint(e, x, y)) { // 낚싯대: 바구니를 누르면 막대가 손을 따라온다(바구니에 선물이 겹치면 선물이 먼저)
      grabWand(e, el, x, y);
    } else if (hitFurniture(x, y)) { // 가구: 끌 수 없다. 터치·펜으로 꾹 누르면 '치우기'(마우스는 우클릭)
      const id = hitFurniture(x, y);
      stir(id); // 움직이는 가구는 건드리면 움직인다
      if (e.pointerType !== "mouse") {
        const hold = { id, x, y, t: setTimeout(() => { if (furnHold === hold) { furnHold = null; furnitureMenuOf(id); } }, HOLD_MS) };
        furnHold = hold;
      }
    } else if (y > floorY - 160 * S && cat.pose === "stand" && (!cat.act || cat.act.key === "butterfly")) walkTo(x, true);
  }
  function onPointerMove(e) {
    const el = e.currentTarget, [x, y] = fromOldWindow(toStage(e));
    // 한동안 없던 마우스가 다시 나타나면 꼬리를 세워 반긴다(인사)
    if (!mouseActive() && cat.mood !== "sleepy" && cat.pose === "stand" && !cat.act && cat.mode !== "grabbed" && !cat.tailEp) startTailEp("up", 2.6);
    mouse.x = x; mouse.y = y; mouse.t = time; mouse.seen = true;
    if (furnHold && Math.hypot(x - furnHold.x, y - furnHold.y) > HOLD_SLOP) { clearTimeout(furnHold.t); furnHold = null; }
    if (wand && wand.held && e.pointerId === wand.pid) { wand.hand = [clamp(x, 0, W), clamp(y, 0, BASE_Y - 4 * S)]; return; } // 손잡이 끝이 손을 따라온다
    if (decorDrag && e.pointerId === decorDrag.pointerId) { // 바닥 아래로는 안 내려가고 무대 위로도 안 나간다
      const hold = decorDrag.hold, [px, py] = decorDrag.toss ? rawOf(e) : [x, y]; // 꾹 누르기 중 손가락이 움직이면 그냥 끌기
      if (hold && Math.hypot(px - hold.x, py - hold.y) > HOLD_SLOP) { clearTimeout(hold.t); decorDrag.hold = null; }
      // 끌기 시작: 누른 자리에서 HOLD_SLOP 넘게 움직인 뒤부터 걸기 링이 찰 수 있다 — 안 움직이고 누르고 있는 꾹 누르기(메뉴)와 겹치지 않게
      if (!decorDrag.started && Math.hypot(px - decorDrag.sx, py - decorDrag.sy) > HOLD_SLOP) decorDrag.started = true;
      if (decorDrag.toss) { decorDrag.x = x; decorDrag.bottom = y; return; } // 손을 따라가는 것은 저쪽이 한다(pointMap 이 든 물건의 자리를 준다)
      const d = decor.find((o) => o.id === decorDrag.id), h = d ? decorDims(d.shape, d.k).h : 0;
      const on = WORLD && MONITORS ? otherAt(MONITORS, x, y) + 1 : 0; // 커서가 올라간 다른 모니터(번호 + 1, 이 모니터면 0)
      const [nx, nb] = carryTo(on ? MONITORS[on - 1] : null, geomNow(), h, x - decorDrag.dx, y - decorDrag.dy), now = performance.now();
      if (on !== (decorDrag.on || 0)) { const s = decorDrag.slip || [0, 0]; decorDrag.on = on; decorDrag.slip = [s[0] + decorDrag.x - nx, s[1] + decorDrag.bottom - nb]; decorDrag.x = nx; decorDrag.bottom = nb; } // 건너며 튄 만큼은 미끄러진다
      const ds = Math.max(0.008, (now - (decorDrag.mt ?? now - 16)) / 1000); // 놓을 때 던지는 속도(액자 아닌 걸 벽 쪽에 놓으면)
      decorDrag.vx = lerp(decorDrag.vx ?? 0, (nx - decorDrag.x) / ds, 0.5); decorDrag.vy = lerp(decorDrag.vy ?? 0, (nb - decorDrag.bottom) / ds, 0.5);
      if (Math.hypot(nx - decorDrag.x, nb - decorDrag.bottom) > 2) { decorDrag.moved = true; if (d) d.rot = 0; } // 그냥 누르고 뗀 건 옮긴 게 아니다(누운 액자를 건드려도 그대로)
      decorDrag.mt = now; decorDrag.x = nx; decorDrag.bottom = nb;
      return;
    }
    if (press && e.pointerId === press.id && !press.grabbing &&
        (Math.hypot(x - press.x, y - press.y) > 5 || performance.now() - press.t > 180)) {
      press.grabbing = true;
      press.el.classList.add("dragging");
      grab(); emit("grab");
    }
    if (!press) el.classList.toggle("can-grab", catAt(e, x, y) || !!hitCarry(x, y) || canHold(e, x, y) || basketAtPoint(e, x, y) || hitBalloon(x, y) >= 0 || hitRideBubble(x, y) || bubbleAtPoint(e, x, y) >= 0);
  }
  /** 복셀 방에서 든 것을 놓는다: 놓은 데서 떨어지거나 던진 쪽으로 날아간다. 들지 않았으면(톡 눌렀다) false */
  function letGo(d) {
    const v = tosser && tosser.drop(); if (!v) return !!d.px && (settleDecor(d), true);
    d.fall = { x: v.x, bottom: v.bottom, vx: v.vx, vy: v.vy }; d.px = [v.x, v.bottom]; d.vx = 0; if (v.fast) thrown(d); return true;
  }
  /** 던졌다: 네코가 쫓아간다. 쫓는 중에 또 던졌으면 새로 쫓는다 */
  function thrown(d) {
    thrownId = d.id;
    if (cat.act && cat.act.key === "chase") { if (cat.mode === "act") setMode("idle"); chaseTarget(cat.act); }
    emit("play", { kind: "chase", id: d.id });
  }
  let furnHold = null; // 가구 꾹 누르기(터치): 움직이거나 떼면 접는다
  function endPress(e) {
    if (furnHold) { clearTimeout(furnHold.t); furnHold = null; }
    if (wand && wand.held && e.pointerId === wand.pid) { releaseWand(e.currentTarget); return; } // 놓으면 바구니로
    if (decorDrag && e.pointerId === decorDrag.pointerId) { // 놓은 자리를 면·비율로 바꿔 알린다(저장은 호스트)
      if (decorDrag.hold) clearTimeout(decorDrag.hold.t);
      const d = decor.find((o) => o.id === decorDrag.id), toss = decorDrag.toss;
      if (toss) { if (!d) tosser?.drop(); else if (letGo(d)) decorDrag.moved = true; }
      else if (d && decorDrag.on && MONITORS) { // 다른 모니터 위에서 놓았다: 그 모니터로 옮긴다(호스트). 이 창에선 바로 빠진다
        const on = decorDrag.on - 1, [ox, oy] = MONITORS[on];
        emit("decorPutOn", { id: d.id, on, x: decorDrag.x - ox, y: decorDrag.bottom - oy - decorDims(d.shape, d.k).h / 2 });
        decor = decor.filter((o) => o !== d);
      } else if (d) {
        if (decorDrag.moved) d.rot = 0; // 집어 옮기면 똑바로(던지면 0 에서 굴러간다). 누르고 떼기만 했으면 그 각도 그대로
        // 크리스마스 꾸밈(id "xmas:…" — 선물함에 없다): 바닥 위로만 놓고 던지지 않는다. 안 끌고 뗐으면 눌러 보기(상자 열기, decorTap)
        const xm = d.id.startsWith("xmas:");
        if (xm && !decorDrag.started) emit("decorTap", { id: d.id });
        const dm = decorDims(d.shape, d.k), spot = xm ? { surface: "floor", u: spotOf(decorDrag.x, decorDrag.bottom, dm.h).u } : spotOf(decorDrag.x, decorDrag.bottom, dm.h);
        // 놓기 전 잠깐(THROW_STILL) 손이 멈춰 있었으면 빠르기 0 — 빨리 끌다 멈춰 두었다 놓으면 던지지 않는다
        const moving = performance.now() - (decorDrag.mt ?? 0) < DD.THROW_STILL;
        const tvx = moving ? decorDrag.vx ?? 0 : 0, tvy = moving ? decorDrag.vy ?? 0 : 0, fast = !xm && Math.hypot(tvx, tvy) > DD.THROW_MIN * S;
        if (!decorDrag.started && d.surface === "wall" && !d.px) {
          // 걸린 것을 누르고 떼기만 했다(끌지 않았다): 그대로 걸려 있다
        } else if (fast) {
          // 던지기(사용자): 놓는 순간의 빠르기로 날아가 떨어져 튕기고, 바닥에선 굴러가 선다(서면 decorMove). 네코가 쫓아간다(chase —
          // 감독이 놀아주기로 받아 시킨다, play 사건). 마당은 넓어 가까울 때만 쫓는다(chaseNear).
          // 액자도 던진다(사용자) — 다만 굴러가지 않고 떨어진 자리에 눕는다(네모난 판이라), 그래서 쫓지도 않는다
          const [vx, vy] = DD.throwVel(tvx, tvy, decorDrag.bottom, dm.h, geomNow());
          d.fall = { x: decorDrag.x, bottom: decorDrag.bottom, vx, vy, roll: !d.frame };
          d.px = [decorDrag.x, decorDrag.bottom]; d.vx = 0;
          if (!d.frame && chaseNear(decorDrag.x)) thrown(d);
        } else if (spot.surface === "wall") {
          // 벽 높이에서 링이 차기 전에 놓았다: 고양이를 던졌을 때처럼 떨어져 바닥에 놓인다(내려앉으면 settleDecor 가 알린다). 걸린 것을 잡아
          // 든 것도 같다 — 벽에는 걸기 링으로만 건다(hangStep)
          const lim = 900 * S;
          d.fall = { x: decorDrag.x, bottom: decorDrag.bottom, vx: clamp(tvx, -lim, lim), vy: clamp(tvy, -lim, lim) };
          d.px = [decorDrag.x, decorDrag.bottom]; d.vx = 0;
        } else {
          takeSpot(d, spot); // 호스트가 다시 넣기 전까지도 제자리에
          d.px = null; d.vx = 0; // 굴러가던 걸 잡아 옮겼으면 굴러가던 자리로 돌아가지 않게
          if (!(xm && !decorDrag.started)) emit("decorMove", { id: d.id, ...spot, rot: DD.normRot(d.rot) }); // 크리스마스 꾸밈은 눌러 보기만 했으면 옮긴 게 아니다
        }
      }
      const tapped = !decorDrag.started && !decorDrag.moved && e.type !== "pointercancel";
      decorDrag.el.classList.remove("dragging"); decorDrag = null; emit("hold", false);
      if (tapped) touched(d, true); // 끌지 않고 톡 눌렀다: 혼자 달리는 물건이 달린다
      return;
    }
    if (!press || e.pointerId !== press.id) return;
    if (press.grabbing) { press.el.classList.remove("dragging"); release(); emit("drop"); } else tap(press.x, press.y);
    press = null; emit("hold", false);
  }
  // 우클릭(또는 터치로 꾹 누르기): 놓아 둔 물건이면 바로 치우지 않고, 호스트가 그 오른쪽 위에 '정리' 버튼을 띄우게
  // 자리를 알린다. 그 밖에선 기본 메뉴를 막지 않는다
  const HOLD_MS = 500, HOLD_SLOP = 8;
  function decorMenuOf(d) {
    if (!d || !d.box || d.id.startsWith("xmas:")) return false; // 크리스마스 꾸밈은 정리할 물건이 아니다
    emit("decorMenu", { id: d.id, x: d.box.x + d.box.w, y: d.box.y });
    return true;
  }
  function onContextMenu(e) {
    const [x, y] = toStage(e), id = decorAtPoint(e, x, y), onCat = catAt(e, x, y);
    if (!WORLD && onCat) { emit("catMenu", { x, y }); e.preventDefault(); return; } // 네코: 갈 곳·픽셀 모드 메뉴(호스트가 띄운다). 마당은 창이 따로 받는다(NekoScreen)
    if (decorMenuOf(id && decor.find((o) => o.id === id))) e.preventDefault();
    else if (!onCat && furnitureMenuOf(vox() ? picker.furnitureAt(...rawOf(e)) : hitFurniture(x, y))) e.preventDefault(); // 가구: '치우기'
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endPress);
  canvas.addEventListener("pointercancel", endPress);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); nyang(); emit("nyang"); }
  });
  canvas.addEventListener("pointerleave", () => { if (!press) canvas.classList.remove("can-grab"); });
  // 탭 = 쓰다듬기(웃는 눈·하트·꼬리 물음표), 0.32초 안에 두 번 = '냥' 점프
  let lastTap = 0;
  function tap(x, y) {
    const now = performance.now();
    if (now - lastTap < 320) { lastTap = 0; nyang(); emit("nyang"); return; }
    lastTap = now; emit(petReact({ x, y }) ? "pet" : "annoyed");
  }
  /**
   * 쓰다듬기 반응. 기분 좋으면 잠깐 웃고(웃는 눈·볼터치), 하트 도형이 떠오르고, 꼬리 물음표 → true.
   * 너무 오래 만져 짜증이 차면(실제 고양이의 과자극) 웃지 않고 하트도 없이 귀를 젖히고 눈을 반쯤 감고
   * 시선·고개를 손에서 돌린다(꼬리 탁탁). 그래도 계속 만지면 몸을 빼서 손 반대쪽으로 몇 걸음 피한다 → false
   */
  const PET_SULK_AT = 2.4;
  /** 몸을 콕 누른다: 눌렸다가 말랑함만큼 출렁이며 돌아온다(str 0~1.5) */
  function boing(str = 1) {
    const c = cat, sf = c.soft ** 0.7, amp = str * lerp(0.45, 1.6, sf);
    c.squash.v -= 2.6 * amp;
    for (let i = 0; i < c.jig.length; i++) {
      const j = c.jig[i], lx = bodyLocal(i)[0];
      j.vy += 150 * S * amp * j.w;
      j.vx += Math.sign(lx || 1) * c.face * 80 * S * amp * j.w; // 옆으로 퍼진다
    }
  }
  /**
   * 쓰다듬은 자리부터 출렁: 그 자리에 가까운 외곽 점일수록 크게 안쪽으로 눌리고 멀수록 작게(거리 감쇠), 문지른 결(dx, dy)이 있으면
   * 그쪽으로 살짝 쓸린다. boing 과 달리 몸 전체(squash)는 안 튄다
   */
  function boingAt(x, y, dx = 0, dy = 0, str = 1) {
    const c = cat, sf = c.soft ** 0.7, amp = str * lerp(0.45, 1.6, sf) * (reduced.matches ? 0.4 : 1);
    const [cx, cy] = L2W(0, 0), d = Math.hypot(dx, dy) || 1, sig = 16 * S;
    for (const j of c.jig) {
      const f = Math.exp(-((j.gx - x) ** 2 + (j.gy - y) ** 2) / (2 * sig * sig));
      const nx = cx - j.gx, ny = cy - j.gy, n = Math.hypot(nx, ny) || 1;
      j.vx += ((nx / n) * 170 + (dx / d) * 70) * S * amp * f;
      j.vy += ((ny / n) * 170 + (dy / d) * 70) * S * amp * f;
    }
  }
  /** 머리를 콕 누른다: 머리가 납작하게 눌렸다가 말랑함만큼 출렁이며 돌아온다(headPress, updateHead) */
  function pressHead(str = 1) {
    cat.headPress.v += 3.2 * str * lerp(0.6, 1.4, cat.soft ** 0.7) * (reduced.matches ? 0.4 : 1);
  }
  /** 쓰다듬는 손: 마지막 쓰다듬은 자리. 그 뒤로 커서가 움직였으면 커서(문지르는 동안 손을 따라간다) */
  function petHand() { const a = cat.petAt; return a && mouse.seen && mouse.t > a.t ? mouse : a; }
  /** 머리를 쓰다듬어 손에 기대는 중인지. 짜증·삐짐·잡힘엔 안 기댄다. 손이 머리에서 멀어지면 바로 그만 */
  function leaning() {
    const c = cat, h = petHand();
    if (c.petLean > 0 && h && !onHead(h.x, h.y, 1.6)) c.petLean = 0;
    return c.petLean > 0 && !!h && !(c.petSulk > 0) && !c.sulky && c.mode !== "grabbed";
  }
  /** 손이 머리 어느 쪽에 있나(-1 왼쪽 … 1 오른쪽, 화면 기준) */
  function leanSide() { return clamp((petHand().x - cat.head.x) / (28 * S), -1, 1); }
  /**
   * 토라짐(react "sulk": 마당에서 못 받는 걸 놓음 — 디스크·2GB 넘는 폴더, 세션 오류·실패). 꼬리 탁탁에 너무 만졌을 때와 같은 얼굴
   * (코를 들고 시선을 돌리고 귀를 젖히고 반쯤 감은 눈)을 잠깐. 커서가 코앞이면(놓은 걸 안 받음) 그 반대쪽으로 고개째 돌아선다 —
   * 꼬리·귀만으로는 거절인지 안 보였다(사용자). 커서가 멀면(채팅 중 도구 오류) 돌아서지 않고, 하던 활동·누워 자기도 그대로
   */
  function sulk() {
    const c = cat;
    startTailEp("thump", 3);
    c.petSulk = Math.max(c.petSulk || 0, 1.8);
    const near = mouseActive() && Math.hypot(mouse.x - c.head.x, mouse.y - c.head.y) < 140 * S;
    const away = Math.sign(c.x - mouse.x) || -c.face;
    if (near && !c.act && !fileAt && (c.mode === "idle" || c.mode === "sit" || c.mode === "loaf") && away !== c.face) { c.face = away; c.sulkAway = away; }
  }
  /**
   * at: 쓰다듬은 자리(무대 좌표, 문지르기면 그 결 dx·dy). 머리면 머리가 눌리고 몸은 살짝만, 기분 좋으면 손에 기댄다.
   * 몸이면 그 자리부터 출렁인다. 자리를 모르면 예전처럼 몸 전체가 출렁인다
   */
  function petReact(at) {
    const c = cat;
    c.annoy += 0.12; c.pats = (c.pats || 0) + 1;
    const head = !!at && onHead(at.x, at.y);
    if (!at) boing(0.45);
    else if (head) { pressHead(0.45); boing(0.1); }
    else boingAt(at.x, at.y, at.dx, at.dy, 0.45);
    if (at) c.petAt = { x: at.x, y: at.y, t: time };
    c.petLean = 0;
    // 삐진 동안(setSulk)은 처음부터 짜증 얼굴로 고개만 돌린다. 몇 번 받았는지는 감독이 센다(sulkPet)
    if (c.annoy >= PET_SULK_AT || c.petSulk > 0 || c.sulky) {
      if (c.sulky) emit("sulkPet");
      c.petT = 0;
      // 피할 쪽은 짜증이 시작될 때 한 번 정한다(손 반대쪽, 손을 모르면 지금 보는 반대쪽). 돌아선 뒤 손 쪽으로 되돌아오지 않게
      if (!(c.petSulk > 0)) c.sulkAway = (mouseActive() && Math.sign(c.x - mouse.x)) || -c.face;
      c.petSulk = 2.4; // 만질 때마다 다시 늘어난다: 손을 떼고 이만큼 지나야 다시 웃는다
      c.sulkPets = (c.sulkPets || 0) + 1;
      if (!c.tailEp || c.tailEp.key !== "angry") startTailEp("thump", 2.6);
      if (c.sulkPets >= 4) { // 그래도 계속 만지면 손 반대쪽으로 피한다
        c.sulkPets = 0;
        if (c.pose === "stand" && !c.act && (c.mode === "idle" || c.mode === "walk")) walkTo(c.x + c.sulkAway * 70 * S);
      }
      return false;
    }
    c.sulkPets = 0;
    c.petT = 1.4;
    if (head) c.petLean = 0.8; // 문지르는 동안(0.32초마다) 이어진다. 손을 떼면 이만큼 뒤 돌아온다
    if (!c.tailEp || c.tailEp.key === "question") startTailEp("question", 1.4);
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) effects.push({ kind: "heart", x: c.head.x + c.face * rand(-6, 22) * S, y: c.head.y - rand(26, 40) * S, vx: rand(-10, 10) * S, vy: rand(-34, -22) * S, t: 0, life: rand(0.9, 1.3), r: rand(3.2, 4.4), col: Math.random() < 0.5 ? "#f2a7b8" : "#ef8fa6" });
    return true;
  }

  // 화면 모드는 캔버스 크기를 엔진이 정하니 창 크기를 본다(캔버스를 보면 제가 바꾼 크기에 다시 불린다)
  const ro = new ResizeObserver(() => resize());
  if (WORLD) window.addEventListener("resize", resize); else ro.observe(canvas);
  // 배율이 다른 모니터로 옮겨지면(레티나 ↔ 1배) 크기는 같아 resize 가 안 와서 DPR 이 낡은 채 흐리게 그렸다. 배율 바뀜을 따로 듣는다
  let dprMq = null;
  function watchDpr() {
    dprMq?.removeEventListener("change", onDpr);
    dprMq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMq.addEventListener("change", onDpr);
  }
  function onDpr() { resize(); watchDpr(); }
  watchDpr();

  /* ---------- 외형 ---------- */
  const appearance = { coat: "black", color: "#c8a27a", patterns: [], seed: 1, eye: "yellow", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
  function applyAppearance(a, regen) {
    const wasPixel = appearance.pixel === true;
    Object.assign(appearance, a);
    if (pixBoot && !STILL && !wasPixel && appearance.pixel === true) pixelSparkle();
    for (const L of Object.values(pixLayers)) L.kept = null; // 픽셀 모드로 만들어 둔 그림: 생김새가 바뀌면 새로
    cat.coat = coatOf(appearance);
    cat.eye = eyeOf(appearance); // 기본 넷 또는 직접 고른 색(c 만 읽는다)
    cat.eyeShape = eyeShapeOf(appearance);
    cat.patterns = new Set((appearance.patterns || []).filter((k) => PATTERNS[k]));
    cat.fur = FURS[appearance.fur] ? appearance.fur : "short";
    cat.earShape = EAR_SHAPES[appearance.ear] ? appearance.ear : "pointy";
    cat.tailShape = TAIL_SHAPES[appearance.tail] ? appearance.tail : "long";
    cat.build = BUILDS[appearance.build] ? appearance.build : "normal";
    cat.legLen = LEG_LENS[appearance.legs] ? appearance.legs : "normal";
    cat.soft = clamp(Number(appearance.soft ?? 0.6), 0, 1);
    if (regen) { cat.seed = appearance.seed >>> 0; generateCoat(); }
  }

  readTheme(); resize(); initPose(); applyAura();
  applyAppearance(options.appearance || {}, true);
  pixBoot = true;
  wanderOn = options.wander !== false && !reduced.matches;
  for (let i = 0; i < 30; i++) step(1 / 120); // 첫 화면부터 자연스럽게

  /* ---------- 프레임 정책(docs/neko-perf.md §3) ----------
     기본 30fps 상한(maxFps, 0 이면 화면 주사율 그대로). 졸거나 누워 있으면(움직이지 않는 동안) 15(sleepFps), 잡고 끄는 동안은 60.
     폰은 호스트가 둘 다 20 으로 준다(nekoHost — 폰 발열 측정 2026-12-10, 사용자: 졸 때 15 는 너무 낮다).
     상한이 있으면 rAF 를 매번 돌며 거르지 않고 setTimeout 으로 기다렸다가 rAF 한 번 — 기다리는 동안은 아무 일도 안 한다.
     멈추거나(pause) 창이 숨으면(hidden) 다음 프레임을 아예 안 건다(예전엔 멈춘 엔진도 rAF 를 계속 돌았다).
     '바뀐 게 없는 프레임 건너뛰기'는 안 한다: 숨쉬기·눈 깜빡·꼬리가 늘 조금씩 움직여 거를 프레임이 거의 없다 — 대신 졸 때 15.
     그릴 자리가 안 보이면(setShown(false) — 폰: 네코가 방에 있고 대화 목록 장이 닫힘) 그리지 않고 다음 프레임도 안 건다. 멈춤(pause)과
     달리 시간은 흐른다: 호스트가 advance 로 흘린다. 다시 보이면 그 자리에서 바로 한 번 그리고 이어 간다 */
  let last = performance.now(), acc = 0, raf = 0, timer = 0, paused = false, unseen = false, lastDraw = 0, frames = 0;
  let maxFps = Number.isFinite(options.maxFps) ? Math.max(0, options.maxFps) : 30;
  const DT = 1 / 120, SLEEP_FPS = Number.isFinite(options.sleepFps) && options.sleepFps > 0 ? options.sleepFps : 15, HELD_FPS = 60;
  const BUSY = new Set(["walk", "air", "fall", "crouch", "land", "shake", "grabbed"]);
  function fpsNow() {
    const c = cat;
    if (c.mode === "grabbed" || press || c.ride != null) return maxFps ? Math.max(maxFps, HELD_FPS) : 0; // 창을 타고 가는 동안도 창을 따라 매끄럽게
    if (maxFps && (c.mood === "sleepy" || c.mode === "lie") && !BUSY.has(c.mode) && !doorway.door) return Math.min(maxFps, SLEEP_FPS);
    return maxFps;
  }
  function schedule() {
    if (raf || timer || paused || unseen) return;
    // rAF 는 기다린 뒤 다음 화면 갱신(최대 한 프레임 뒤)에 오니 반 프레임(8ms) 일찍 깬다
    const fps = fpsNow(), wait = fps > 0 ? 1000 / fps - (performance.now() - lastDraw) - 8 : 0;
    // 반 프레임 넘게 기다릴 때만 타이머(60 상한이면 rAF 바로 — 타이머를 끼우면 60 을 그대로 그리며 깨움만 늘었다, §5.2)
    if (wait > 8) timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, wait);
    else raf = requestAnimationFrame(frame);
  }
  /**
   * 그리지 않고 시간만 흘린다 — 안 보이는 동안(주인이 다른 데스크탑·가려짐) 호스트가 타이머로 부른다(rAF 가 안 와 활동이 안 끝나고
   * 알아채지도 못한다). 그리고 있거나(최근 0.25초 안에 그렸다) 멈췄으면(잠금 등) 아무것도 안 한다. 마당은 sec 대신 벽시계로 지난 만큼
   * (catchUp — 안 보이는 창의 타이머는 1초 넘게 늦춰진다), 거실(숨긴 장)은 sec 만큼(최대 0.5초)
   */
  function advance(sec) {
    if (paused || performance.now() - lastDraw < 250) return;
    if (WORLD) { catchUp(); return; }
    const n = Math.min(Math.round(Math.max(0, sec) / DT), 60);
    for (let i = 0; i < n; i++) step(DT);
  }
  /* 마당: 안 그린 동안 흐른 시간(사용자 2026-12-16 — 다시 돌아와도 그대로 굳어 있던 느낌). 마지막으로 따라온 벽시계(simAt) 뒤 지난
     만큼을 한 번에 — 타이머가 늦게 불려도, 가려져(document.hidden)·멈춰(잠금·영상) 못 그렸어도. 계산은 CATCH_SIM 초까지만(그 넘는
     몫을 다 돌리면 돌아오는 순간 멈칫한다): 넘는 몫은 시계만 돌리고 하던 놀이는 끝난 셈으로 접은 뒤, 마지막 CATCH_SIM 초를 지금
     흐름대로 돌린다 — 다음 상태(쉬기·걷기·자리 옮김)가 이미 진행 중인 모습으로 다시 보인다. 그리지 않으니 빨리 감기처럼 안 보인다 */
  const CATCH_SIM = 3;  // 따라잡을 때 실제로 계산하는 시간(초)
  const CATCH_GAP = 1;  // 그리다가 이보다 오래 끊겼으면(초) 따라잡는다 — 그 아래는 평소 프레임 상한(0.1초)대로
  let simAt = Date.now();
  function catchUp() {
    const now = Date.now(), gap = (now - simAt) / 1000;
    simAt = now;
    if (!(gap > 0)) return;
    if (gap > CATCH_SIM) skipAhead(gap - CATCH_SIM);
    for (let i = Math.round(Math.min(gap, CATCH_SIM) / DT); i > 0; i--) step(DT);
  }
  /** 계산하지 않고 넘기는 시간: 시계(활동·자세의 경과)만 돌리고, 하던 놀이는 그동안 끝난 셈 — 감독이 다음 것을 고른다. 주인이
   *  떠나 있었으면 그동안 한가했던 만큼 알아채기도 쌓인다(ownerStep) */
  function skipAhead(sec) {
    const c = cat;
    time += sec; c.modeT += sec;
    if (c.act && c.mode !== "grabbed") endAct();
    if (!owner.here && !owner.seek && !ownerBusy()) owner.free += sec;
  }
  /** 기다리는 중이면 지금 상한으로 다시(잡기 시작·상한 바뀜 — 졸 때 15 로 기다리다 잡혀도 바로 60) */
  function kick() { if (timer) { clearTimeout(timer); timer = 0; } schedule(); }
  function frame(now) {
    raf = 0;
    if (paused || unseen) return;
    if (document.hidden) { last = now; return; } // 다시 보이면 visibilitychange 가 건다
    lastDraw = performance.now(); frames++; // rAF 시각(now)은 화면 갱신 시각이라 실제보다 이를 수 있다
    if (lastDraw - lostAt > LOST_CHECK_MS) { lostAt = lastDraw; if (coatLost()) revive(); } // 띄워 둔 채로 그림을 잃었나(아래 revive)
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    if (resizeHeld) acc = 0; // 크기가 바뀌는 중: 물리는 멈추고 그리기만(holdForResize)
    try {
      if (WORLD) { if (!resizeHeld && Date.now() - simAt > CATCH_GAP * 1000) catchUp(); simAt = Date.now(); } // 안 그린 동안을 따라잡는다(catchUp)
      while (acc >= DT) { step(DT); acc -= DT; }
      draw();
    } catch (err) { // 엔진 예외: 멈추고 알린다(앱 전체를 깨뜨리지 않게)
      paused = true; console.error("[neko]", err); emit("error", err);
      return;
    }
    schedule();
  }
  /* 오래 뒤에 있다 오면(폰) iOS 가 캔버스 내용을 버릴 수 있다(GPU 프로세스 정리 등). 고양이 캔버스는 매 프레임 다시 그리지만
     털 무늬(coatTex 몸·머리 캔버스)는 한 번만 그려 두어, 비면 몸·머리가 안 보였다(네코가 사라짐). 산책 팻말도 한 번만 그린다.
     다시 보일 때(늦게 비워지는 때를 위해 조금 뒤 한 번 더)·캔버스 문맥이 돌아올 때 비었으면 다시 만들고 다시 그린다 */
  function coatLost() {
    const t = cat.coatTex?.body;
    try { return !!t && t.canvas.getContext("2d").getImageData(0, 0, 1, 1).data[3] === 0; } catch { return false; }
  }
  let reviveT = 0, lostAt = 0;
  /** 띄워 둔 채로도(폰 가로 화면) 잃을 수 있어 가끔 본다 — 1px 읽기라 가볍다 */
  const LOST_CHECK_MS = 20_000;
  function revive(restored) {
    const lost = coatLost();
    if (lost) generateCoat();
    if (lost || restored === true) wornStale = true; // 입은 것의 그림도 같이 버려졌을 수 있다
    if (AWAY) AWAY.drawn = false;
    resize();
    kick();
    // 그림을 잃었다(털 무늬가 비었거나 캔버스 문맥이 돌아왔다) = iOS 가 화면 그림(GPU)을 버렸다. 화면의 다른 층(벽·가구·창문)도
    // 다시 그리게 알린다 — 그대로 두면 흰 화면이 남고 돌려서 크기가 바뀌어야 돌아왔다
    if (lost || restored === true) emit("repaint");
  }
  const onRestored = () => revive(true);
  const onVisible = () => {
    if (document.hidden) return;
    last = performance.now();
    revive();
    clearTimeout(reviveT); reviveT = setTimeout(revive, 1500);
  };
  document.addEventListener("visibilitychange", onVisible);
  canvas.addEventListener("contextrestored", onRestored);
  canvas.addEventListener("pointerdown", kick, true);
  schedule();

  const on = (ev, fn) => { let s = listeners.get(ev); if (!s) listeners.set(ev, (s = new Set())); s.add(fn); return () => s.delete(fn); };
  return {
    // 외형
    setAppearance(a) {
      const regen = ["coat", "color", "patterns", "seed", "alt", "altColor"].some((k) => k in a && JSON.stringify(a[k]) !== JSON.stringify(appearance[k]));
      applyAppearance(a, regen);
    },
    getAppearance: () => ({ ...appearance, patterns: [...appearance.patterns] }),
    reroll() { appearance.seed = (Math.random() * 4294967296) >>> 0; cat.seed = appearance.seed; generateCoat(); return appearance.seed; },
    // 상태
    setMood(m) { if (MOODS[m]) cat.mood = m; },
    setFeeling(f) { if (FEELINGS[f]) feeling = f; },
    /** 지금 고른 기분(검사용) */
    get feeling() { return feeling; },
    setPose(p) {
      if (!POSES[p] || cat.pose === p) return;
      cat.pose = p; // 지금 보고 있는 방향 그대로 앉거나 눕는다
      if (p !== "stand" && cat.mode === "walk") { cat.vx = 0; cat.speed = 0; setMode("idle"); }
    },
    act: chooseAct,
    get activity() { return cat.act ? cat.act.key : null; },
    /** 곁들임(활동 겹치기): 지금 도는 것(주 활동, 없으면 기본 상태)과 안 되면 거절하고 false */
    mix(key) { if (!key || key === "none") { endSide(); return true; } return startSide(key); },
    setChase(on) { chaseOn = !!on; },
    get side() { return cat.side ? cat.side.key : null; },
    tail: (sign, sec) => startTailEp(sign, sec),
    react(kind, at) {
      if (fileAt && kind === "pet") return false; // 끄는 동안엔 쓰다듬기가 켜지지 않는다(§7)
      if (kind === "pet") return petReact(at && Number.isFinite(at.x) && Number.isFinite(at.y) ? at : undefined);
      else if (kind === "nyang") nyang();
      else if (kind === "startle") startTailEp("puff", 1.4);
      else if (kind === "greet") startTailEp("up", 2.6);
      else if (kind === "cheer") startTailEp("quiver", 1.5);
      else if (kind === "proud") startTailEp("up", 2.5);
      else if (kind === "sulk") sulk();
      else if (kind === "down") startTailEp("down", 2.6);
      return true;
    },
    setNeeds(n) { cat.needs = { ...(cat.needs || {}), ...n }; },
    /** 삐짐(감독): 그동안 쓰다듬기는 짜증 얼굴로 고개만 돌리고 sulkPet 을 알린다(놀이 게이지는 안 오른다) */
    setSulk(on) { cat.sulky = !!on; },
    setWander(onOff) { wanderOn = !!onOff && !reduced.matches; if (wanderOn && cat.mode === "idle") cat.wanderT = cat.modeT + 0.6; },
    setRig(onOff) { showRig = !!onOff; },
    // 환경
    setTheme(t) {
      if (!t) return;
      if ("dark" in t) themeDark = !!t.dark;
      if (typeof t.accent === "string") { // 앱 포인트 색. 새 색이면 옮길 방향도 새로 고른다
        const next = /^#[0-9a-f]{6}$/i.test(t.accent) ? t.accent : null;
        if (next !== accentCol) shiftDir = 0;
        accentCol = next;
      }
      readTheme();
      applyAura(); // 아우라도 포인트 색을 따른다
    },
    /** 아우라 세기(0..1, 방·거실·폰 — 호스트가 벽과의 대비로 잰다). 마당은 늘 아주 옅게라 무시한다 */
    setAura(k) { auraK = Number.isFinite(k) ? clamp(k, 0, 1) : 0; applyAura(); },
    /** 네코 뒤 바탕 밝기(0..1, null = 모름 — 앱 테마). 마당은 화면 창이 화면 밝기를, 방·거실·폰은 감독이 벽을 넘긴다 */
    setBackdrop,
    /** 프레임 상한(0 이면 화면 주사율). 졸 때 15·잡힐 때 60 은 엔진이 알아서 */
    setMaxFps(fps) { maxFps = Number.isFinite(fps) && fps > 0 ? fps : 0; kick(); },
    resize,
    /** 그림을 잃었을 수 있다(iOS 메모리 경고): 털 무늬가 비었으면 다시 만들고 다시 그리고 repaint 를 알린다 */
    repaint: () => revive(true),
    pause() { paused = true; cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0; },
    resume() { if (paused) { paused = false; last = performance.now(); schedule(); } },
    /** 그릴 자리가 보이나. false 면 그리지 않고 rAF·타이머도 안 건다(시간은 호스트가 advance 로). true 로 돌아오면 바로 한 번 그린다 */
    setShown(on) {
      if (!on === unseen) return;
      unseen = !on;
      cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0;
      if (!unseen && !paused) { last = performance.now(); frame(last); }
    },
    destroy() {
      cancelAnimationFrame(raf); clearTimeout(timer); clearTimeout(restageT); clearTimeout(resizeHoldT); clearTimeout(reviveT); raf = 0; timer = 0; paused = true; listeners.clear(); ro.disconnect();
      window.removeEventListener("resize", resize); dprMq?.removeEventListener("change", onDpr); document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("contextrestored", onRestored);
    },
    // 화면 모드(docs/neko-screen-mode.md §9): E2 크기 고정 · E3 바닥
    setScale(v) { FIXED_S = Number.isFinite(v) ? clamp(v, 0.35, 1.4) : null; resize(); },
    setGround(y) { GROUND_Y = Number.isFinite(y) ? y : null; resize(); },
    get stage() { return stageNow(); },
    paintProps,
    solidProps,
    setPicker(p) { picker = p || null; },
    setTosser(t) { tosser = t || null; if (decorDrag && decorDrag.toss) { decorDrag.el.classList.remove("dragging"); decorDrag = null; emit("hold", false); } }, // 들고 있는데 방이 바뀌면 놓는다
    setPointMap(fn) { pointMap = typeof fn === "function" ? fn : null; if (!pointMap) rawAt = null; },
    repoint,
    /** 입체 몸(복셀 방). null 이면 엔진이 가로로만 옮긴다 */
    setMover(m) { mover = m || null; doorway.settle(false); },
    /** 이 점(무대 px)이 물고 있는 것·풍선·비눗방울인가(고양이 둘레에 그린 소품) */
    hitProp(x, y) { return !!hitCarry(x, y) || hitBalloon(x, y) >= 0 || hitRideBubble(x, y); },
    get region() { return { x: RX, y: RY, w: RW, h: RH }; },
    get held() { return cat.mode === "grabbed" ? [cat.scruff.x, cat.scruff.y] : null; },
    /** 지난 shiftWorld 뒤 새 좌표로 바꾼 옛 창 좌표 알림 수(호스트가 로그에) */
    get lateMoves() { return lateMoves; },
    get busy() { return BUSY.has(cat.mode); },
    setPerches,
    get perch() { return cat.perch ? cat.perch.id : null; },
    get dropped() { return dropped; },
    get towerOk() { return towerOk(); },
    /** 날아 잡혔던 모니터로 돌아가며 연 끝("left"|"right") — 이 끝을 넘은 "edge" 는 커서와 상관없이 그쪽 모니터로 건너야 한다(호스트가 neko_screen_cross fly). 아니면 null */
    get flyCross() { const F = cat.fly; return F && F.phase !== "close" && F.edgeSide && EDGES[F.edgeSide] ? F.edgeSide : null; },
    towerWhy,
    devFly,
    devFlyBlock,
    devDrop,
    snap, snapRect, setSnapScene, setSnapWhole,
    /** 타이핑 쉼(다른 앱에서 타이핑을 잠깐 멈춤). 타이핑일 때만 듣고, 활동이 바뀌면 저절로 꺼진다 */
    setRoomWindow,
    setWeather, lightning, setSnowman,
    setMusicOut,
    setHeadphones,
    get headphones() { return { want: hp.want, on: hp.on, phase: hp.anim ? hp.anim.kind : null }; },
    setRest(on) { if (cat.act && cat.act.key === "typing") cat.act.rest = !!on; },
    hit: hitCat,
    fileDrag,
    dream,
    get dreaming() { return !!dreamC; },
    /** 이 장소에 놓인 가구(docs/neko-furniture.md): [{ id, kind, at, slot, on }]. 바뀔 때만 */
    setFurniture,
    /** 낚싯대 장난감 바구니(방·거실 바닥 구석)를 켜고 끈다. 기본 끔 — 앱 호스트가 켠다 */
    setToys(on) { toysOn = !!on; if (!toysOn && wand && wand.held) releaseWand(null); if (!paused) draw(); },
    /** 시험용: 낚싯대 장난감(실 끝) 자리와 물렸는지. 바구니에 놓였으면 null */
    /** 낚싯대 막대와 실의 자리(무대 px). out = 바구니에서 나와 있나. 복셀 방이 입체로 그린다 */
    get wandLine() { return wandOn() && wand ? { hand: wand.handAt.slice(), tip: wand.tip.slice(), line: wand.pts.map((p) => [p.x, p.y, p.z]), out: wand.held || wand.back > 0, held: wand.held } : null; },
    get wandToy() { const t = wandToy(); return t ? { x: t.x, y: t.y, z: t.z, bite: wand.bite > 0, tip: wand.tip.slice(), hand: wand.handAt.slice() } : null; },
    /** 시험용: 바구니 자리(가운데·바닥) */
    get basket() { return wandOn() ? basketAt() : null; },
    /** 벽에 건 선물만 그릴 캔버스(호스트가 정지 가구 층 밑에 둔다). null 이면 고양이 캔버스에 */
    setWallCanvas,
    /** 놓인 가구와 조명 켜짐(감독이 후보를 고를 때) */
    // itemsOn = 그 가구 윗면에 얹힌 물건 수(자유 가구 올라앉기 후보에서 물건 찬 면을 뺄 때, 집사)
    // uses = 자유 가구가 이 무대에서 내주는 쓰임새(§7 다시 보기를 거친 것, 물건이 얹힌 perch 면은 뺀다 — 감독 fperch·fhide·fscratch·fbat 후보)
    get furniture() {
      return furniture.map((f) => ({ id: f.id, kind: f.kind, on: !!f.on, spin: f.spin || 0, spinV: f.spinV || 0, inV: f.inV || 0, itemsOn: decor.filter((d) => d.surface === "furniture" && d.fid === f.id).length,
        ...(f.kind === "free" ? { uses: freeUsesNow(f) } : {}) }));
    },
    hitFurniture,
    /** 입 원(무대 px): 가운데와 받는 반지름 50 × 배율 */
    get mouth() { const m = mouthPt(); return { x: m[0], y: m[1], r: MOUTH_R * S }; },
    /** 머리 원(무대 px): 아치를 여는 자리이자 기준 */
    get head() { return { x: cat.head.x, y: cat.head.y, r: 38 * S }; },
    /**
     * 마당 선물 창에서 던진 것이 굴러가다 섰다(remoteNeko): 고양이가 가까우면 쫓아가 친다(chase — play 사건으로 감독이 시킨다).
     * 가까움은 던진 자리(from = 손을 놓은 x)나 선 자리로 잰다 — 마당은 넓어 고양이 곁에서 던져도 한참 굴러가 섰다(사용자: 근처로 던져도 안 쫓아간다).
     * 바닥 선물이고 가까울 때만 true
     */
    chaseDecor(id, from, self) {
      const d = decor.find((o) => o.id === String(id) && !o.hidden && o.surface === "floor");
      if (!d || !(chaseNear(decorLayout(d).x) || (Number.isFinite(from) && chaseNear(from)))) return false;
      if (self && !catSees()) return false; // 혼자 달린 것: 고양이가 볼 때만
      thrownId = d.id;
      if (cat.act && cat.act.key === "chase") { if (cat.mode === "act") setMode("idle"); chaseTarget(cat.act); }
      emit("play", { kind: "chase", id: d.id });
      return true;
    },
    // 입에 물기(docs/neko-gifts.md §6)
    carry(items) {
      for (const raw of Array.isArray(items) ? items : [items]) {
        const it = carryItem(raw); if (!it) continue;
        const i = carrying.findIndex((o) => o.id === it.id);
        if (i >= 0) carrying[i] = it; else carrying.push(it);
      }
      emit("carry", carrying.slice());
    },
    drop(id) {
      const out = [];
      for (let i = carrying.length - 1; i >= 0; i--) if (id == null || carrying[i].id === String(id)) out.unshift(...carrying.splice(i, 1));
      if (out.length) emit("carry", carrying.slice());
      return out;
    },
    carried: () => carrying.slice(),
    // 놓아 둔 물건(선물). 자리는 면 + 비율
    // 화면 모드 여러 모니터(docs/neko-screen-mode.md 3단계)
    shiftWorld, setEdges, walkOut, leave, turnBack, enterFrom, comeBack, setOwner, call, arrive, seekFailed, advance, aim,
    setMonitors(list) { MONITORS = Array.isArray(list) && list.length > 1 ? list : null; },
    setAway,
    get away() { return !!AWAY; },
    setDecor,
    get decorCount() { return decor.length; },
    setWear,
    /** 지금 입은 것(자리 → 도형). 안 입은 자리는 없다 */
    get wear() { return { ...worn }; },
    /** 입은 옷의 본(옷 자리 → 본) */
    get wearCuts() { return { ...wornCut }; },
    // 탄 풍선·비눗방울 위도 '네코의 물건'으로 답한다: 마당 창이 그 자리에서 클릭을 받아(화면이 hitDecor 로 묻는다) 터트릴 수 있다
    hitDecor: (x, y) => hitDecor(x, y) ?? (hitBalloon(x, y) >= 0 ? "fly:balloon" : hitRideBubble(x, y) ? "fly:bubble" : hitBubble(x, y) >= 0 ? "play:bubble" : null),
    get carrying() { return carrying.length > 0; },
    /** 마법 소품(고깔모자·별 지팡이)이 나와 있나: 없으면 null. hat = 모자를 그리나(머리 옷을 쓰면 생략), out = 들어가는 중, hand = 앞발에 쥠 */
    get magic() { return magic ? { hat: !worn.head, out: magic.off >= 0, hand: magic.hand, orbit: !!magic.orbit } : null; },
    hitCarry,
    carryRect: () => (carryBox ? { ...carryBox } : null),
    on,
    jump, walkTo, boing,
    // 시험용
    get cat() { return cat; },
    get S() { return S; }, get floorY() { return floorY; }, get W() { return W; }, get H() { return H; },
    coat: (seed) => { cat.seed = seed >>> 0; appearance.seed = cat.seed; generateCoat(); return cat.coatTex.grade; },
    draw, defineActivity,
    get activities() { return [...ACTIVITIES.keys()]; },
    get leftovers() { return leftovers.length; },
    /** 떠 있는 비눗방울(시험이 본다) */
    get bubbles() { return bubbles.map((b) => ({ x: b.x, y: b.y, r: b.r, R: b.R, glint: bubbleGlint(b), spin: bubbleSpin(b) })); },
    get frames() { return frames; },
    /** 지금 프레임 상한(0 = 화면 주사율) — 평소·졸 때·잡힐 때가 다르다. 시험이 본다 */
    get fps() { return fpsNow(); },
    step: (n) => { for (let i = 0; i < n; i++) step(DT); },
    debug: { // 회귀 검사용(qa/neko)
      /** 옷이 덮어 숨긴 털(몸통 외곽 점마다)과 다리마다의 소매·바짓가랑이 — 이번 그림 기준 */
      wearCover: () => { wearTex(); return { fur: wornFur && [...wornFur], legs: wornLegs && [...wornLegs] }; },
      bodyWorld, legSamples, tailSamples, L2W, H2W, furReach, pawFor, hipWorld, towerMoves, whiskerLines,
      /** 데굴데굴 공: 말린 정도 k(0..1)와 바닥에 닿는 반지름 r(px) */
      ball: () => ({ k: ballK(), r: ballFloor() }), ptc, accent: () => theme.accent,
      /** 비눗방울 막 무늬를 구운 횟수(포인트 색·테마가 바뀔 때만 는다) */
      get bubbleBakes() { return bubbleBakes; },
      /** 털실 줄을 걸 수 있는 자리(창 윗모서리·아래쪽 면·옆면·천장) — 시험·검사 화면이 본다 */
      hooks: () => hookPoints(),
      /** 그림판 끝 검사: 그림판 [x0, x1, y0, y1] 과 보이는 것마다 { what, box: [x0, y0, x1, y1], alpha } — 효과·놓아 보낸 풍선·떠나는 나비·낙하산 갓·풍선 다발 */
      edges: () => {
        const items = effects.map((e) => ({ what: e.kind, box: effectBox(e), alpha: edgeFade(...effectBox(e)) }));
        for (const o of leftovers) if (o.alpha) items.push({ what: o.kind, box: o.box ? o.box() : o.kind === "balloons" ? balloonBox(o.bs) : [o.b.x - 16 * S, o.b.y - 26 * S, o.b.x + 16 * S, o.b.y + 6 * S], alpha: o.alpha(o.t / o.life) });
        for (const b of bubbles) items.push({ what: "bubble", box: bubbleBox(b), alpha: edgeFade(...bubbleBox(b)) });
        { const t = cat.act && cat.act.toy; if (t) items.push({ what: "toy:" + t.kind, box: t.kind === "ball" ? [t.x - t.r * 1.05, t.y - t.r * 1.05, t.x + t.r * 1.05, t.y + t.r * 1.05] : [t.x - 24 * S, t.y + t.r - 23 * S, t.x + 24 * S, t.y + t.r], alpha: 1 }); }
        const F = cat.fly, r = F && F.rig;
        if (F && F.key === "chute" && r.C && (r.o ?? 0) >= 0.02) {
          const xs = r.pts.map((q) => q.x), ys = r.pts.map((q) => q.y), m = 3 * S;
          items.push({ what: "ride:chute", box: [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + r.R * 0.16 * r.o + m], alpha: 1 });
        }
        if (F && F.key === "balloons" && !r.gone && (r.o ?? 0) >= 0.02) items.push({ what: "ride:balloons", box: balloonBox(r.bs, r.o * (r.sz ?? 1)), alpha: 1 });
        if (F && F.key === "bubble" && !r.gone && r.b.r > 1) items.push({ what: "ride:bubble", box: bubbleBox(r.b), alpha: edgeFade(...bubbleBox(r.b)) });
        if (F && F.key === "star" && r.rad > 0.5) items.push({ what: "ride:star", box: [r.x - r.rad, r.y - r.rad * r.sq, r.x + r.rad, r.y + r.rad * r.sq], alpha: 1 });
        if (F && F.key === "swing" && (((r.mode === "hang" || r.mode === "throw") && swingAnchor(r)) || r.reel)) { // 매달린 줄(손 → 모서리)·쏘는 실·감아 들이는 줄
          const h = swingHand(), ends = [];
          if (r.mode === "hang") ends.push([swingAnchor(r).x, swingAnchor(r).y]);
          if (r.mode === "throw" && r.mt > 0) ends.push(shotTip(r, h, swingAnchor(r)));
          if (r.reel) ends.push(reelTip(r, h));
          for (const a0 of ends) { // 그림판 밖으로 나가는 줄은 나가는 점까지
            const a = ropeEnd(h, a0) || a0, m = 4 * S;
            items.push({ what: "ride:swing", box: [Math.min(h[0], a[0]) - m, Math.min(h[1], a[1]) - m, Math.max(h[0], a[0]) + m, Math.max(h[1], a[1]) + m], alpha: 1 });
          }
        }
        if (F && F.key === "boots" && (r.o ?? 0) >= 0.03) { const xs = r.cape.map((q) => q.x), ys = r.cape.map((q) => q.y), m = 14 * S; items.push({ what: "ride:boots", box: [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m], alpha: 1 }); } // 망토(물결·폭까지)
        return { pane: paneBox(), items };
      },
      /** 픽셀 모드로 마지막에 찍은 것: 크기 이름·한 칸의 기기 px·칸 수·몸이 있는 칸의 둘레(안 켰으면 null) */
      pixel: () => (pixelGrid() ? pixLast : null),
      /** px 로 굳은 것들의 지금 자리: 물건(움직이는 중이면 moving)·낚싯대 줄·마우스 */
      loose: () => ({ decor: decor.map((d) => { const L = decorLayout(d); return { id: d.id, x: L.x, bottom: L.bottom, h: L.h, vx: d.fall ? d.fall.vx : d.vx || 0, moving: !!d.px }; }), wand: wand && wand.pts.map((p) => [p.x, p.y]), mouse: [mouse.x, mouse.y] }),
    },
  };
}
