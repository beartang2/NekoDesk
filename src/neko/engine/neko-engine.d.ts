/**
 * 말랑 네코 엔진 타입. 구현은 neko-engine.js (v26 시안을 감싼 것, 설계: docs/neko-v26-integration.md).
 */

/** "custom" 이면 color(RGB)로 털 색 묶음을 만든다 */
import type { GiftShape } from "./gift-shape";
import type { WearSlot } from "./wear-frame";
import type { WearCut } from "./wear-cut";
import type { NekoWeather, SnowProps } from "./weather-play";
import type { SnapBackdrop } from "./backdrop-grid";
export type { NekoWeather } from "./weather-play";

/** 입에 무는 물건(docs/neko-gifts.md §6). 이미지는 호스트가 다 불러온 것을 넘긴다 */
/** 물건의 실제 크기(그리는 크기 배율). 없으면 medium */
export type NekoGiftSize = "small" | "medium" | "large";

export type NekoCarryItem =
  /** float: 물지 않고 별 지팡이로 띄워 데려간다(마법) */
  | { id: string; kind: "shape"; shape: unknown; size?: NekoGiftSize; float?: boolean }
  | { id: string; kind: "image"; image: ImageBitmap | HTMLImageElement };
/** 엔진이 들고 있는 꼴(모양은 검사를 거친 것) */
export type NekoCarried =
  | { id: string; kind: "shape"; shape: GiftShape }
  | { id: string; kind: "image"; image: ImageBitmap | HTMLImageElement };

/** 무대에 놓은 자리(무대 크기와 무관한 비율) */
/**
 * 놓인 자리. furniture = 가구 윗면 위(탁자): fid 가구의 i 번 면, fu = 면 위 가로 비율, u = 바로 아래 바닥 비율 —
 * 그 가구가 그 장소에 없으면(치움) 바닥 u 로 내린다. 모르는 자리를 바닥으로 읽는 옛 버전도 u 바닥에 둔다.
 * rot = 던지기·굴리기로 멈춘 각도(라디안, 바닥·가구 윗면만, 떨어져 누운 액자는 ±π/2). 없으면 0(똑바로) — 옛 버전은 읽지 않는다
 */
/** 복셀 방에서 물건을 끄는 동안 놓일 자리를 정한다(room/VoxelRoom). 화면 px 를 받는다 */
/** 복셀 방에서 화면의 점(px)에 보이는 것 */
export interface NekoPicker {
  /** 선물(네코가 앞을 가리면 null) */ pick(x: number, y: number): string | null;
  /** 네코인가(앞에 물건이 있으면 false) */ cat(x: number, y: number): boolean;
  /** 가구 */ furnitureAt(x: number, y: number): string | null;
  /** 장난감 바구니나 거기 꽂힌 낚싯대인가 */ basket(x: number, y: number): boolean;
  /** 떠 있는 비눗방울(SolidProp 의 id). 앞에 다른 것이 가리면 null */ bubble(x: number, y: number): object | null;
}
/** 복셀 방에서 물건을 들고 던지는 손(setTosser). 앞뒤까지 있는 자리와 날아가는 셈은 이쪽이 하고, 엔진은 가로와 높이(무대 px)만 받는다 */
export interface NekoTosser {
  /** 화면의 (px, py)를 눌러 잡는다. 그 물건의 밑이 있는 무대 자리(없으면 null). 든 동안 pointMap 이 이 자리를 준다 */ grab(id: string, px: number, py: number): [number, number] | null;
  /** 놓는다. 톡 누르기만 했으면 null. fast = 던졌다 */ drop(): { x: number; bottom: number; vx: number; vy: number; fast: boolean } | null;
  /** 날거나 구르는 한 스텝: m 을 고친다. rest = 다 섰다(z 는 앞뒤 자리, top 은 가구 윗면이면) */
  step(id: string, dt: number, m: { x: number; bottom: number; vx: number; vy: number }): { at: "air" | "roll" } | { at: "rest"; z: number; top: { fid: string; i: number; fu: number } | null } | null;
}
/** 복셀 방의 입체 몸(setMover). 엔진은 어디로 갈지만 정하고 바닥 위에서 옮기는 것은 이쪽이 한다. 자리와 거리는 모두 무대 px */
export interface NekoMover {
  /** 걷기 한 스텝. pace = 걷는 빠르기(px/초), heed = 마우스를 보고 가는 걸음. far = 발이 간 거리 */
  walk(dt: number, x: number, target: number, pace: number, heed: boolean): { x: number; far: number; done: boolean };
  /** 고양이 문(stage.door)을 지나는 한 스텝. done = 꼬리까지 다 지났다. 그 문을 아직 안 세웠으면 null */ pass(dt: number, door: import("./cat-door").CatDoor, pace: number): { /** 문 앞에 다 왔다 */ near: boolean; x: number; far: number; done: boolean } | null;
  /** x 에서 want 까지 남은 거리(앞뒤까지) */ off(x: number, want: number): number;
  /** 마우스가 가리킨 바닥까지의 거리. 바닥이 아니면 null */ reach(): number | null;
  /** 혼자 돌아다닐 때 다음에 갈 곳과 머물 시간(초) */ roam(): { x: number; rest: number } | null;
  /** 뛰어오르는 빠르기를 몸이 향한 쪽(to 가 있으면 그쪽)으로 나눈 가로 몫 */ leap(v: number, to?: { x: number; z?: number }): number;
  /** 몸에서 바닥의 이 자리까지(z = 뒷벽에서 앞으로) */ gap(x: number, z: number): number;
  /** 입의 자리 [가로, 아래, 앞] */ mouth(): [number, number, number];
  /** 낚싯대의 앞뒤: 쥔 손의 깊이·바구니의 깊이·방의 깊이. 아직 한 장도 안 그렸으면 null */ wand(): { hand: number; rest: number; deep: number } | null;
  /** 지금 이 가구 바로 위인가 */ over(fid: string): boolean;
}
/** z = 앞뒤 자리(복셀 방만 쓴다. 0 뒤 ~ 1 앞) */
export type NekoDecorSpot = { surface: "floor"; u: number; z?: number; rot?: number } | { surface: "wall"; u: number; v: number }
  | { surface: "furniture"; u: number; fid: string; i: number; fu: number; rot?: number };

export type NekoCoat = "black" | "cheese" | "gray" | "cream" | "white" | "custom";
export type NekoPattern = "white" | "calico" | "tabby" | "point";
export type NekoEye = "yellow" | "white" | "green" | "blue" | "custom";
export type NekoEyeShape = "round" | "up" | "chic";
export type NekoFur = "short" | "medium" | "long";
export type NekoEar = "pointy" | "round" | "fold";
export type NekoTail = "long" | "fluffy" | "bob";
export type NekoBuild = "slim" | "normal" | "chubby";
export type NekoLegs = "short" | "normal" | "long";
/** 픽셀 모드의 도트 크기: 서 있을 때 키가 작게 80칸 · 기본 44칸 · 크게 30칸(docs/neko-pixel-mode.md) */
export type NekoPixelSize = "small" | "normal" | "large";

export interface NekoAppearance {
  coat: NekoCoat;
  /** coat 가 "custom" 일 때 쓰는 털 색(#rrggbb) */
  color: string;
  /** 삼색의 다른 한 색: "auto"(없음과 같다 — 털 색마다 정한 짝) · 기본 털 · "custom"(altColor) */
  alt?: "auto" | NekoCoat;
  /** alt 가 "custom" 일 때 쓰는 색(#rrggbb) */
  altColor?: string;
  patterns: NekoPattern[];
  /** 무늬 씨앗(같은 씨앗이면 같은 무늬) */
  seed: number;
  eye: NekoEye;
  /** eye 가 "custom" 일 때 쓰는 눈(홍채) 색(#rrggbb) */
  eyeColor?: string;
  /** 눈 모양: round 동그란 · up 올라간(눈꼬리) · chic 시크한(윗눈꺼풀이 살짝 내려왔다). 없으면 round */
  eyeShape?: NekoEyeShape;
  fur: NekoFur;
  ear: NekoEar;
  tail: NekoTail;
  build: NekoBuild;
  legs: NekoLegs;
  /** 말랑함 0..1 */
  soft: number;
  /**
   * 픽셀 모드: 고양이(몸·얼굴·입은 것·입에 문 것)를 도트 그림으로 그린다. 없으면 끔.
   * 정지 그림을 찍는 엔진(still)은 켜도 원래대로 그린다
   */
  pixel?: boolean;
  /** 픽셀 모드의 도트 크기. 없으면 "normal" */
  pixelSize?: NekoPixelSize;
}

export type NekoMood = "idle" | "happy" | "sleepy" | "curious";
/**
 * 기분: 같은 행동을 어떤 모습으로 하는지만 바꾼다(꼬리·귀·눈·걸음·다가오는 정도). 행동을 바꾸지 않고, mood·react 와 겹치면 그쪽이 먼저다.
 * calm 평소 · content 편안 · excited 들뜸 · lonely 외로움·심심함 · sulky 삐짐 · timid 소심함(자신감이 낮을 때)
 */
export type NekoFeeling = "calm" | "content" | "excited" | "lonely" | "sulky" | "timid";
export type NekoPose = "stand" | "sit" | "loaf" | "lie";
export type NekoActivity =
  | "draw" | "music" | "butterfly" | "snack" | "stretch" | "typing" | "reading"
  | "stamp" | "groom" | "knead" | "yarn" | "box" | "window" | "climb"
  // P3: 감독이 에이전트 단계·앱 상황에 맞춰 고른다
  | "think" | "wait" | "meal" | "hungry" | "dig" | "calendar" | "erase"
  // 놓아 둔 선물 갖고 놀기(docs/neko-gifts.md §5)
  | "giftplay"
  // 사용자와 놀기: 던진 장난감 쫓기·낚싯대(감독 놀아주기, 엔진 play 사건)
  | "chase"
  | "wand"
  // 비눗방울: 막대 고리에 후 불고, 떠다니는 방울을 앞발로 톡(사용자도 눌러 터트린다)
  | "bubbles"
  // 마법 놀이: 고깔모자를 쓰고 별 지팡이를 휘두른다(소품은 쓰는 동안만)
  | "magic"
  // 로봇청소기 타기: 청소기를 불러 올라타 한참 실려 다닌다
  | "vacuum"
  | "lamp"
  | "cattower"
  | "wheel"
  | "sofa"
  | "table"
  // 자유 가구 쓰임새(docs/neko-furniture-free.md §8): 올라앉기·들어가 숨기·발톱 긁기·매달린 것 치기
  | "fperch" | "fhide" | "fscratch" | "fbat"
  // 창 탐험(캣타워, 화면 모드)
  | "tower"
  // 쳐다보기: 애정이 낮을 때(docs/neko-activity-mix.md §2.3)
  | "gaze"
  // 삐짐: 구석으로 가서 벽 보고 엎드리기(감독, docs/neko-activity-mix.md §2.9)
  | "sulk"
  // 날씨 놀이(weather-play.js — 그 날씨일 때만): 눈송이 잡기·눈사람·빗방울 톡톡·나뭇잎 우산·낙엽 쫓기·천둥에 숨기
  | "snowcatch" | "snowman" | "raindrop" | "leafbrella" | "leafchase" | "thunder";

/** 선물 노는 방식. 없으면 엔진이 모양으로 짐작한다 */
export type NekoGiftPlay = "roll" | "bat" | "sniff" | "sit_on" | "carry"
  // 큰 물건 전용(작거나 중간 크기면 냄새 맡기로): 발톱 긁기 · 기대어 자기 · 뒤에 숨기. 큰 걸 물고 옮기기·굴리기는 이 중 하나로
  | "scratch" | "lean" | "hide";
export type NekoTailSign =
  | "level" | "up" | "question" | "quiver" | "sway" | "down" | "puff" | "angry" | "thump";
export type NekoReaction = "pet" | "nyang" | "startle" | "greet" | "cheer" | "proud" | "sulk" | "down";
/** 쓰다듬은 자리(무대 좌표). 문지르기면 그때 움직인 결(dx·dy)도 */
export interface NekoTouch { x: number; y: number; dx?: number; dy?: number }

export interface NekoEvents {
  /** 탭으로 쓰다듬었고 고양이가 좋아함 */
  pet: void;
  /** 탭으로 쓰다듬었지만 너무 만져 짜증 남(놀이 게이지를 올리지 않는다) */
  annoyed: void;
  /** 삐진 동안(setSulk) 쓰다듬었다 — 탭·문지르기 모두. 고개만 돌렸다(감독이 풀릴 때까지 센다) */
  sulkPet: void;
  nyang: void;
  grab: void;
  drop: void;
  /** 활동이 바뀌었을 때(끝나면 null) */
  activity: NekoActivity | null;
  /** 곁들임이 바뀌었을 때(끝나거나 거절되면 null). 주 활동·기본 상태와 안 맞게 되면 엔진이 스스로 끝낸다 */
  side: NekoActivity | null;
  /** 상태 이름(접근성 라벨 등) */
  label: string;
  error: unknown;
  /** 입에 문 목록이 바뀜 */
  carry: NekoCarried[];
  /** 문 물건 위에서 누름(무대 px). 끌어내기는 호스트가 시작한다 */
  carryPress: { x: number; y: number; pointerId: number };
  /** 화면 모드: 열린 가장자리(setEdges·walkOut)에서 고양이 가운데가 세계 밖으로 나간 순간 한 번 */
  edge: "left" | "right";
  /** leave 로 다 나가고 문까지 닫혔다(나간 쪽). edge 와 따로 온다(화면 창이 창을 옮기지 않게) */
  exit: "left" | "right";
  /** 주인이 다른 데스크탑으로 간 걸 알아채 두리번을 마쳤다 — 호스트가 창을 지금 데스크탑으로 옮기고 arrive(못 옮기면 seekFailed) */
  seek: void;
  /** enterFrom 의 put: 들어와 멈추고 입에 문 것을 내려놓았다 — 그 바닥 자리(id 는 머리 gift:·decor: 를 뗀 것) */
  put: { id: string } & NekoDecorSpot;
  /** 놓아 둔 물건 하나와 한 판 놀았음(at = Date.now()). 호스트가 저장해 setDecor 의 lastPlayed 로 돌려주면 껐다 켜도 오래 안 논 것부터 */
  decorPlayed: { id: string; at: number };
  /** 사용자가 무대에서 같이 논다(호스트가 감독 놀아주기로 넘긴다): 바닥 물건을 던졌다(chase, 쫓을 물건 id)·낚싯대를 잡고 흔든다(wand, 2.5초마다) */
  play: { kind: "chase" | "wand"; id?: string };
  /** 낚싯대 장난감을 문 순간 한 번(물고 있는 동안은 다시 안 온다). 호스트가 놀이 게이지를 올린다 */
  wandBite: void;
  /** 놓아 둔 물건을 끌어 옮김 */
  decorMove: { id: string } & NekoDecorSpot;
  /** 방·거실에서 네코를 우클릭했다(무대 px) */
  catMenu: { x: number; y: number };
  /** 놓아 둔 물건을 우클릭하거나 터치로 꾹 누름: (x, y) = 그 물건 오른쪽 위(무대 px). 호스트가 거기에 '정리' 버튼을 띄운다 */
  decorMenu: { id: string; x: number; y: number };
  /** 선물함에 없는 물건(크리스마스 트리·상자, id "xmas:…")을 눌렀다 — 옮기지 않고 눌러 보기만 한다 */
  decorTap: { id: string };
  /** 마당에서 끄는 물건의 지금 자리(이 창 px, 크기 w×h) — 다른 모니터에 걸친 몫은 그 모니터 선물 창이 그린다. 끝나면 null */
  decorCarry: { item: import("./decor-draw").DecorItem; x: number; bottom: number; w: number; h: number; ring: number } | null;
  /** 끌던 물건을 다른 모니터(setMonitors 의 on 번째) 위에서 놓았다. x, y = 그 모니터에서 물건 가운데 */
  decorPutOn: { id: string; on: number; x: number; y: number };
  /**
   * 화면 모드(world)만: 엔진이 지금 그리는 선물 id 전부(입에 묾·뒤에 숨기·굴림·옮김·흔들림·끌기). 바뀔 때만, 처음엔 없음.
   * 나머지는 선물 창이 그린다 — 선물 창은 이 id 를 빼고 그린다. 빠진 id 는 엔진이 0.3초 더 그려 바꿔 그리는 틈을 메운다
   */
  decorHeld: string[];
  /** 화면 모드(world)만: 눈사람을 다 쌓았다(u = 모니터 폭에서의 자리, levels = 단). 메인 창이 남겨 선물 창이 그린다 */
  snowman: { u: number; levels: number; rot: number[]; accent: string; props?: SnowProps };
  /** 가구(docs/neko-furniture.md): 엔진이 지금 그리는(움직이는) 가구 id — 정지 그림 층은 빼고 그린다. 바뀔 때만 */
  furnitureHeld: string[];
  /** 가구를 꾹 누름·우클릭: (x, y) = 그 가구 오른쪽 위(무대 px). 호스트가 '치우기' 버튼을 띄운다 */
  furnitureMenu: { id: string; x: number; y: number };
  /** 꿈 말풍선이 떴다(true)·접혔다(false) */
  dream: boolean;
  /** 날기 시작(비행 하나에 한 번): 탈것(fly-rig RIDES 키)과 상황 — down 높은 데서 내려옴 · up 못 닿는 창에 오름 · back 던져져 돌아옴 */
  fly: { ride: string; why: "down" | "up" | "back" };
  /** 개발자 칸 날기 버튼(devFly)의 답 — 날았으면 block null, 못 했으면 까닭(마당은 다른 창이라 반환값 대신 이 알림) */
  devFlyResult: { ride: string; why: "down" | "up" | "back"; block: string | null };
  /** snap(tag) 이 찍은 사진: 엔진 그림(네코·소품)에서 고양이 둘레만 자른 작은 PNG(data URL). 사진첩 후보(neko/nekoPhotos) */
  moment: { tag: string; png: string };
  /** iOS 가 화면 그림(GPU)을 버린 것을 알아채 고양이를 다시 그렸다. 호스트는 다른 층도 다시 그리게 한다(흰 화면이 남지 않게) */
  repaint: void;
  /** 네코가 조명을 톡: 켜짐이 바뀌었다(호스트가 이 기기에 기억해 setFurniture 의 on 으로 돌려준다) */
  lamp: { id: string; on: boolean };
  /** 고양이나 놓아 둔 물건을 누르기 시작(true)·뗌(false). 폰은 그동안 가장자리 손짓(대화 목록 열기)을 막는다(neko/holding) */
  hold: boolean;
}

export interface NekoOptions {
  /** 기본 true: 배경 없이 바닥선·그림자만 */
  transparent?: boolean;
  /**
   * 화면 모드(docs/neko-screen-mode.md §2): 세계 = 창 전체(innerWidth·innerHeight), 캔버스는 고양이 둘레
   * 600×440 단위만 덮고 엔진이 매 프레임 style.transform 으로 옮긴다. 포인터·hit 는 세계 좌표(clientX·clientY).
   * 호스트는 캔버스를 position: fixed/absolute; left: 0; top: 0 으로 둔다. 배경은 늘 투명
   */
  world?: boolean;
  /** 크기 고정(0.35~1.4). 없으면 무대 크기로 정한다 */
  scale?: number;
  /** 기본 "height": 무대 높이로 크기를 정한다 */
  scaleMode?: "height" | "stage";
  maxDpr?: number;
  /** 프레임 상한(기본 30, 0 이면 화면 주사율). 졸거나 누워 있을 땐 15, 잡고 끄는 동안 60 은 엔진이 알아서 */
  maxFps?: number;
  /** 졸거나 누워 있을 때의 상한(기본 15). maxFps 보다 크면 maxFps 를 따른다 */
  sleepFps?: number;
  dark?: boolean;
  /** 산책(무작위로 걷기·점프). 기본 true */
  wander?: boolean;
  /** 정지 그림을 찍는 엔진(지도 위 네코·초상): 떠다니는 음표를 안 띄운다 */
  still?: boolean;
  /** 기본 true. false 면 수염을 안 그린다(실루엣을 뜰 때 — NekoPortrait nekoShape) */
  whiskers?: boolean;
  /** 기본 true. false 면 날지 않는다(폰 — 높은 데서 놓아도·세게 던져도 탈것 없이 날기 전 그대로) */
  fly?: boolean;
  /** 폰: 날씨 놀이 입자(눈송이·빗방울·낙엽)를 줄인다 */
  lite?: boolean;
  appearance?: Partial<NekoAppearance>;
  /** 눈꺼풀 선을 완만하게 그린다(픽셀 모드가 그릴 때와 같게). 그림을 밖에서 도트로 줄일 때 쓴다 */
  flatLids?: boolean;
}

/** 탄 것의 지금 모습. 길이는 무대 px, 어긋남은 매인 곳에서 잰 [오른쪽, 위] */
export interface RideNow {
  key: string; /** 던져져 잡혔던 자리로 돌아가는 길 */ home: boolean; /** 펴진 정도(살짝 넘쳤다 1) */ open: number; closing: boolean; /** 이미 떠났거나 터졌다 */ gone: boolean; /** 불이 붙었다 */ lit: boolean;
  canopy?: { at: [number, number]; r: number; th: number };
  /** 날개 마디마다의 각(몸 위쪽이 0, 등 쪽이 +) */ wings?: { near: readonly number[]; far: readonly number[]; fit: number };
  balloons?: { line: [number, number][]; r: number; wob: number; pop: boolean; col: string; /** 누르면 터지는 무대 자리 */ at: [number, number] }[];
  cape?: [number, number][]; bubble?: { r: number; at: [number, number] }; /** seat = 지팡이 끝(0)에서 발밑(1)으로 온 정도 */ star?: { r: number; seat: number }; plane?: { len: number };
}
/** 복셀 무대(neko/voxel)가 매 프레임 읽는 지금 모습. 자리는 무대 px, lift = 바닥에서 발까지 높이 */
export interface NekoStage {
  W: number; H: number; S: number; floorY: number;
  /** 서 있는 고양이 문(방 ↔ 거실) */ door: import("./cat-door").CatDoor | null; /** 문 너머에 있다: 들어올 때까지 안 보인다 */ out: boolean;
  cat: {
    x: number; lift: number; /** 왼쪽 -1 ~ 오른쪽 1(도는 동안 사이 값) */ turn: number; mode: string; sit: number; loaf: number; lie: number; /** 걸음(1 = 한 바퀴) */ gait: number; rot: number;
    expr: string; lid: number; smile: number; look: [number, number]; activity: NekoActivity | null; /** 지금 갖고 노는 선물 id */ near: string | null;
    /** 꼬리 신호(반응: up·quiver·down·puff·angry·thump…) */ sign: string | null; /** 삐진 얼굴 */ sulk: boolean; /** 마법 소품을 쓰는 중(aim 지팡이 기울기, hat 고깔모자를 쓰나, star 지팡이 끝에 별이 있나) */ magic: { aim: number; hat: boolean; star: boolean } | null; /** 타고 나는 것 */ fly: RideNow | null; /** 헤드폰(0~1) */ phones: number;
    /** 올라앉은(뛰어오르는 중이면 내릴) 가구 면 */ on: { fid: string; i: number } | null; /** 들어가 있는 가구 */ inside: string | null;
    /** 손에 들린 목덜미의 용수철(세기·감쇠) */ hold: readonly [number, number];
    /** 보는 것: 무대 자리, 마우스, 외면(짜증), 없으면 null(두리번 — look) */ gaze: readonly [number, number] | "mouse" | "away" | null;
    /** 활동 몸짓(앞발·고개·몸 기울기·벽 타기). 활동 자세가 아니면 null */ acting: import("./act-pose").Acting | null;
    /** 2D 머리·몸통의 가운데(무대 px): 복셀의 그 부위를 누른 것을 여기로 옮긴다 */ head: [number, number]; body: [number, number];
    /** 쓰다듬은 횟수(늘면 막 쓰다듬었다)·손에 기대는 중인가·머리가 눌린 정도 */ pats: number; lean: boolean; press: number; /** 입에 물고 있다 */ carry: boolean;
  };
  gifts: { id: string; shape: import("./gift-shape").GiftShape; x: number; bottom: number; w: number; h: number; /** 도형 한 칸의 px */ u: number; rot: number; hidden: boolean; drag: boolean; /** 앞뒤 자리(0 뒤 ~ 1 앞, 안 정했으면 null) */ z: number | null; wall: boolean; lie: boolean; on: { fid: string; i: number } | null }[];
  furniture: { id: string; x: number; slotW: number; lamp: boolean; spin: number }[];
}

/** 복셀 방에 입체로 세울 활동 소품 하나. 자리·크기는 무대 px, k = 나올 때·들어갈 때의 크기(1 = 다 나왔다), id = 같은 소품인지 알아보는 것 */
export type SolidProp = { k: number; x: number } & (
  | { kind: "bowl"; id: object; /** 남은 사료 */ left: number; rot: number }
  | { kind: "laptop"; id: object; lines: { w: number; c: number; ind: number }[]; press: number[]; blink: boolean }
  | { kind: "news"; id: object; page: number; /** 넘기는 정도 0~1, 안 넘기면 음수 */ flip: number }
  | { kind: "calendar"; id: object; sc: number; marks: { col: number; row: number; k: number }[] }
  | { kind: "easel"; id: object; y: number; w: number; h: number; paint: HTMLCanvasElement; /** 종이를 갈아 끼우는 정도(-1~1). 부호 = 다 그린 종이가 빠져나가는 쪽(무대의 x) */ slide: number }
  | { kind: "brush"; id: object; y: number; col: string }
  | { kind: "blanket"; id: object; dents: number[] }
  | { kind: "box"; id: object; w: number; h: number; press: number }
  | { kind: "yarn"; id: object; y: number; r: number; vx: number }
  | { kind: "scrap" | "mouse"; id: object; y: number; r: number; vx: number; dir: number; key: number; st: "fly" | "floor" | "held" }
  | { kind: "butterfly"; id: { tx: number; vx: number; flap: number; boost: number; c1: string; c2: string }; y: number; alpha: number }
  | { kind: "vacuum"; id: object; vx: number; dir: number; spin: number; stage: "call" | "hop" | "ride" | "off"; dust: { x: number; y: number; r: number; t: number }[] }
  | { kind: "bubble"; id: object; y: number; r: number; t: number; /** 지금 앞발로 톡 치는 방울 */ near: boolean }
  | { kind: "loop"; y: number }
  | { kind: "star"; y: number; r: number; rot: number }
  | { kind: "fx"; id: PropFx; y: number });
/** 떠오르는 효과 하나(음표·하트·부스러기·반짝이…) */
export interface PropFx { kind: "note" | "crumb" | "heart" | "paper" | "twinkle" | "shard" | "drop" | "feather" | "puff"; x: number; y: number; vx: number; vy: number; t: number; life: number; r?: number; len?: number; rot?: number; ph?: number; two?: boolean; flat?: boolean; col?: string }

export interface NekoController {
  readonly stage: NekoStage;
  /** 활동 소품(복셀 방이 매 프레임 읽는다). items = 입체로 세울 것, flat = 입체 본이 없어 paintProps 로 읽어 부풀릴 겹 */
  solidProps(): { items: SolidProp[]; flat: { back: boolean; front: boolean } };
  /** 입체 본이 없는 활동 소품만 g 에 그린다(복셀 방). k = 무대 1px 이 그림판의 몇 px, ox = 그림판 왼쪽 끝의 무대 x. 그릴 게 없으면 false */
  paintProps(g: CanvasRenderingContext2D, layer: "back" | "front", k: number, ox?: number): boolean;
  /** 화면에서 누른 자리(캔버스 px)를 무대 자리로 바꾼다. 복셀 무대가 카메라에 맞춰 준다. null 이면 그대로 */
  /** 낚싯대 바구니 자리(가운데 x·바닥 y). 없으면 null */
  readonly basket: [number, number] | null;
  /** 낚싯대 막대(손잡이·끝)와 실의 마디([가로, 아래, 앞] 무대 px — 앞뒤는 복셀 방만, 뒷벽이 0). out = 바구니에서 나와 있나, held = 손에 쥐었나 */
  readonly wandLine: { hand: [number, number, number]; tip: [number, number, number]; line: [number, number, number][]; out: boolean; held: boolean } | null;
  /** 휘두르는 중인 낚싯대의 장난감(없으면 null) */
  readonly wandToy: { x: number; y: number; z: number; bite: boolean } | null;
  setPicker(p: NekoPicker | null): void;
  /** 물건을 들고 던지는 손(복셀 방). null 이면 엔진이 가로와 높이로만 던진다 */
  setTosser?(t: NekoTosser | null): void;
  /** 입체 몸(복셀 방). null 이면 엔진이 가로로만 옮긴다 */
  setMover?(m: NekoMover | null): void;
  setPointMap(fn: ((x: number, y: number) => [number, number]) | null): void;
  /** 마우스가 가만히 있어도 가리키는 무대 자리를 다시 읽는다(복셀: 카메라·네코가 움직인다) */
  repoint?(): void;
  /** 이 점(무대 px)이 문 것·타는 풍선·타는 비눗방울인가. 놀이 비눗방울은 picker 가 답한다 */
  hitProp?(x: number, y: number): boolean;
  setAppearance(a: Partial<NekoAppearance>): void;
  getAppearance(): NekoAppearance;
  /** 무늬를 다시 뽑고 새 씨앗을 돌려준다 */
  reroll(): number;

  setMood(m: NekoMood): void;
  /** 기분을 바꾼다(기본 "calm"). 몸짓은 부드럽게 옮겨 간다. 모르는 값은 무시 */
  setFeeling(f: NekoFeeling): void;
  setPose(p: NekoPose): void;
  /** 활동 시작(같은 활동이면 이어 감). null 이면 끝냄 */
  act(key: NekoActivity | null): void;
  readonly activity: NekoActivity | null;
  /**
   * 곁들임(docs/neko-activity-mix.md): 주 활동 위에, 주 활동이 없으면 기본 상태(서기·걷기·앉기·식빵) 위에 얹는다.
   * 지금 도는 것과 안 맞으면(activity-mix.js 의 mixable) 거절하고 false. null 이면 끝냄.
   * 주 활동이 끝나도 곁들임은 남는다. act(지금 곁들임) 이면 곁들임이 주 활동으로 옮겨 탄다(소품이 다시 안 뜬다)
   */
  mix(key: NekoActivity | null): boolean;
  /** 쉬는 동안 커서 따라오기(기본 켬). 2단계 감독은 애정이 낮을 때만 켠다 */
  setChase(on: boolean): void;
  readonly side: NekoActivity | null;
  /** 꼬리 언어를 잠깐(초) */
  tail(sign: NekoTailSign, sec?: number): void;
  /**
   * "pet" 은 기분 좋게 받으면 true, 너무 만져 짜증 났으면 false(웃지 않고 피함). 나머지는 true.
   * at: 쓰다듬은 자리(무대 좌표 — hit 과 같다). 머리면 머리가 눌리고 손에 기대고, 몸이면 그 자리부터 출렁인다. 없으면 몸 전체
   */
  react(kind: NekoReaction, at?: NekoTouch): boolean;
  /** energy: 숨은 게이지 기운(0–100). 30 아래면 선물 놀이가 움직이는 놀이 대신 곁에서 냄새 맡기·기대기 */
  setNeeds(n: { hunger?: number; play?: number; energy?: number }): void;
  /** 삐짐: 그동안 쓰다듬기는 짜증 얼굴로 고개만 돌리고(react "pet" 은 false) sulkPet 을 알린다 */
  setSulk(on: boolean): void;
  setWander(on: boolean): void;
  setRig(on: boolean): void;

  /** accent: 앱 포인트 색(#rrggbb) — 탈것(날개·제트팩·낙하산)이 따른다 */
  setTheme(t: { dark: boolean; accent?: string }): void;
  /** 아우라 세기(0..1, 방·거실·폰 — 벽과의 대비로 잰다): 고양이 둘레 아주 옅은 포인트 색 빛. 마당은 늘 아주 옅게라 무시한다 */
  setAura(k: number): void;
  /**
   * 네코 뒤 바탕 밝기 0~1(capture.rs 의 화면 흑백 잣대 — sRGB 로 눌린 회색). null = 모름(앱 테마). 소품 포인트 색은 고른 색이 그 바탕과
   * 안 갈릴 때만 살짝 옮기고, 아우라는 바탕의 반대 톤. 0.4초에 걸쳐 물든다. 마당 대리(remoteNeko)는 안 넘긴다 — 화면 창이 직접 읽는다
   */
  setBackdrop(brightness: number | null): void;
  /** 0 이면 제한 없음 */
  /** 프레임 상한(0 이면 화면 주사율). 졸 때 15·잡힐 때 60 은 엔진이 알아서 바꾼다 — 호스트는 사용자 설정값만 넘긴다 */
  setMaxFps(fps: number): void;
  resize(): void;
  /** 그림을 잃었을 수 있다(iOS 메모리 경고): 다시 그리고 repaint 를 알린다 */
  repaint(): void;
  pause(): void;
  resume(): void;
  destroy(): void;
  hit(x: number, y: number): boolean;
  /** 크기 고정(0.35~1.4). null 이면 무대 크기로 */
  setScale(s: number | null): void;
  /** 바닥(세계 y). 화면 모드에선 visibleFrame 바닥. null 이면 무대 아래쪽 */
  setGround(y: number | null): void;
  /**
   * 화면 모드 여러 모니터(docs/neko-screen-mode.md 3단계): 세계에 놓인 모든 것(고양이·궤적·잡은 손·나비·소품·효과)을
   * (dx, dy) 세계 px 만큼 옮긴다. 속도·방향은 그대로. 호스트 순서: shiftWorld(dx, dy, 새 바닥) → setEdges.
   * ground: 새 모니터 바닥. dy 에 바닥 차이가 이미 들어 있어 바닥만 바꾼다(따로 setGround 하면 바닥 차이만큼 한 번 더 옮겨 튄다)
   */
  shiftWorld(dx: number, dy: number, ground?: number): void;
  /**
   * 모니터 목록 [x, y, 폭, 높이, 바닥][](이 창 왼쪽 위 기준, 이 모니터 포함). 잡힌 고양이가 맞닿은 끝에서 안 묶이고 손을 따라 건넌다.
   * 하나뿐이면 예전처럼 끝에 묶는다. 창을 옮기면 shiftWorld 바로 뒤에 새로 준다
   */
  setMonitors(list: [number, number, number, number, number][]): void;
  /** 열린 쪽은 벽이 아니다: walkTo·walkOut 으로만 넘어간다(산책·마우스 따라가기는 안 넘음). 기본 둘 다 닫힘. 닫힌 쪽 밖이면 걸어 들어온다 */
  setEdges(e: { left: boolean; right: boolean }): void;
  /** 그쪽을 열고 가장자리 너머(몸이 다 넘어가는 만큼)로 걸어간다. 넘어가는 순간 "edge" */
  walkOut(side: "left" | "right"): void;
  /** 다른 장소로 가기: 하던 것을 마치고(창 위면 내려와) 고양이 문으로 나간다. 문까지 닫히면 "exit". 여러 번 일러도 된다. 마당은 네코 곁에 문이 서고 쪽도 엔진이 고른다 */
  leave(side: "left" | "right"): void;
  /** leave 를 그만둔다: 문에 닿기 전이면 그 자리에 서고, 이미 문간이면 나갔다가 바로 같은 문으로 돌아온다 */
  turnBack(): void;
  /** 그쪽 고양이 문으로 들어온다(하던 활동은 끝낸다). put = 입에 문 그 id 를 들어와 멈추면 내려놓고 "put" */
  enterFrom(side: "left" | "right", o?: { put?: string }): void;
  /** 전에 나간 채면(문 너머·화면 밖) 안에 세운다(마당 창이 다시 뜰 때) */
  comeBack(): void;
  /**
   * 데스크탑(Spaces) — 주인이 고양이 데스크탑에 있나(사용자 결정 2026-12-09). false 면 고양이는 그 자리에서 제 할 일을 하다 상태대로
   * 알아챈다(자는 중이면 깬 뒤, 활동 중이면 끝난 뒤, 토라졌으면 풀린 뒤, 한가하면 3초 뒤 — 난수 없음). 알아채면 두리번 뒤 "seek".
   * true(주인이 돌아왔다)면 두리번을 멈추고 그대로 있는다
   */
  setOwner(here: boolean): void;
  /** 주인이 불렀다(빠른 질문): 한가하면 기다리지 않고 알아챈다(자는 중·활동 중·토라짐이면 그대로) */
  call(): void;
  /** "seek" 뒤 호스트가 창을 지금 데스크탑으로 옮겼다(숨긴 채): from 끝(주인이 간 쪽의 반대 — 모르면 가까운 좌우 끝) 밖에서 지금 자리 근처까지 종종걸음으로 들어온다 */
  arrive(from?: "left" | "right"): void;
  /** "seek" 뒤 창을 못 옮겼다: 두리번을 접고 한가해지면 다시 알아챈다 */
  seekFailed(): void;
  /**
   * 그리지 않고 시간만 흘린다. 창이 안 보여 그리기가 멈춘 동안 호스트가 타이머로 부른다. 그리는 중이면 아무것도 안 한다.
   * 마당(world)은 sec 대신 벽시계로 지난 만큼(늦게 불려도 그동안을 한 번에 — 3초 넘는 몫은 하던 놀이를 끝낸 셈으로 넘긴다), 거실은 sec 만큼(최대 0.5초)
   */
  advance(sec: number): void;
  /** 그릴 자리가 보이나. false 면 그리지 않고 rAF·타이머도 안 건다(시간은 호스트가 advance 로 흘린다). true 로 돌아오면 바로 한 번 그린다 */
  setShown(on: boolean): void;
  /**
   * 사용자가 시킨 대상(neko.act): 다음에 시작하는 선물 놀이(giftplay)는 그 선물 하나와 한 판(play 가 있으면 그 방식 — 크기·기운이
   * 안 맞으면 엔진이 맞는 것으로), fetch 면 물고 가까운 끝으로 나간다(leave → "exit"). 자유 가구 놀이는 fid 그 가구에서. 한 번 쓰면 지운다
   */
  aim(w: { gift?: string; play?: NekoGiftPlay; fetch?: boolean; fid?: string; magic?: boolean; bring?: boolean | "pocket" } | null): void;
  /** 마법 소품(고깔모자·별 지팡이)이 나와 있으면 그 상태, 없으면 null. hat = 모자를 그리나(머리 옷을 쓰면 생략) */
  readonly magic: { hat: boolean; out: boolean; hand: boolean; orbit: boolean } | null;
  /**
   * 산책 중(화면 모드 마당): 고양이를 감추고 그 자리 바닥에 나무 팻말(발자국·화살표)을 꽂는다. 그동안 고양이는 움직이지
   * 않고 hit·hitCarry 는 거짓이라 클릭은 뒤로 지나간다(마당 선물은 그대로). false 면 팻말을 거두고 그 자리에서 다시 보인다
   */
  setAway(on: boolean, o?: { music?: boolean }): void;
  readonly away: boolean;
  /** 지금 그리는 영역(세계 좌표). 화면 모드에선 고양이 둘레, 아니면 무대 전체 */
  readonly region: { x: number; y: number; w: number; h: number };
  /** 잡혀 있을 때 목덜미 자리(세계 좌표), 아니면 null. 화면 모드에선 커서가 창 밖이면 묶지 않고 따라가니, 호스트가 이 점이 다른 모니터에 닿을 때 창을 옮긴다 */
  readonly held: [number, number] | null;
  /** 끄는 중 shiftWorld 뒤에 온, 새 좌표로 바꿔 읽은 옛 창 좌표 포인터 알림 수(다음 shiftWorld 때 0) */
  readonly lateMoves: number;
  /** 스스로 움직이는 중(걷기·뛰기·떨어짐·잡힘·창 타기) — 호스트가 쉬는 fps 로 내리지 않게 */
  readonly busy: boolean;
  /**
   * 캣타워(화면 모드): 다른 창들의 윗변(발판)과 옆면(벽), 세계 좌표. 가려진 부분은 빼고 준다. 바뀔 때만.
   * partial = 창 번호면 그 창 항목만 갈아 끼운다(올라탄 창이 움직일 때). 빈 목록이면 다 내린다.
   * ride = 올라탄 창이 옮겨 간 만큼: 고양이도 같이 옮겨 웅크린 채 타고 가고, 0.3초 안 움직이면 하던 자세·활동으로(사용자 결정
   * 2026-12-09). ride 없이 옮겨졌거나(너무 빠름) 옮겨 간 자리에 윗변이 없으면(가림·화면 밖) 떨어진다. 끝 하나만 바뀌면(크기·가림) 그대로
   */
  setPerches(p: {
    tops: { id: string; win: number; x0: number; x1: number; y: number }[];
    walls: { id: string; win: number; x: number; y0: number; y1: number; face: "left" | "right" }[];
    /** 창 아래쪽 면의 보이는 구간(윗변과 같은 꼴) — 털실 줄을 건다. 안 주면 엔진이 옆면에서 어림한다 */
    bottoms?: { id: string; win: number; x0: number; x1: number; y: number }[];
    partial?: number;
    ride?: { win: number; dx: number; dy: number };
  }): void;
  /** 올라앉아 있는 윗변 id(없으면 null). 호스트가 바뀔 때 Rust 에 알려 그 창을 따라 읽게 한다 */
  readonly perch: string | null;
  /** 마지막으로 발판에서 떨어뜨린 까닭과 번호(n 이 바뀌면 새로 떨어졌다). 호스트가 Rust 로그에 남긴다 */
  readonly dropped: { n: number; why: string };
  /** 지금 창 탐험(tower)을 할 만한가: 화면 모드에서 바로 갈 수 있는 옆면·윗변이 있거나 이미 창 위. 감독이 고르기 전에 본다 */
  readonly towerOk: boolean;
  /** 날아 잡혔던 모니터로 돌아가며 연 모니터 끝. 그 끝을 넘은 edge 는 커서와 상관없이 그쪽 모니터로 건넌다(호스트) */
  readonly flyCross: "left" | "right" | null;
  /** 개발 빌드 표시용: 창마다 창 탐험으로 갈 수 있나, 못 가면 까닭(지금 고양이 자리 기준) */
  towerWhy(): { win: number; why: string; ok: boolean }[];
  /**
   * 개발자 칸(개발 빌드만): 이 탈것(fly-rig RIDES 키)·이 상황으로 지금 난다. up 은 오를 창 윗변이 있어야(마당). land = 내려앉을 때 쓸 착지
   * (fly-rig LANDS — 착지를 고를 때 한 번). 못 하면 false
   */
  devFly(ride: string, why: "down" | "up" | "back", land?: string | null): boolean;
  /** 개발자 칸: 지금 이 탈것·이 상황으로 못 나는 까닭(되면 null). 마당 대리는 답하지 않는다(undefined) */
  devFlyBlock(ride: string, why: "down" | "up" | "back"): string | null;
  /** 개발자 칸(개발 빌드만): 잡았다 놓기 흉내 — light 가볍게 · high 높이(겁) · often 자주(화). 내려앉으면 머쓱한 그루밍. 잡거나 나는 중이면 false */
  devDrop(kind: "light" | "high" | "often"): boolean;
  /**
   * 사진첩: 지금 그림에서 고양이 둘레를 찍어 "moment" 로 알린다(tag 를 그대로 돌려준다). 산책 중·멈춤이면 false.
   * backdrop(마당만): 사진 뒤에 깔 화면 색 격자(8×5 이하 칸의 평균 색 — 호스트가 찍는 순간 한 번 읽어 넘긴다). 방·거실은 setSnapScene 의 그림.
   * 둘 다 없거나 못 쓰면 포인트 색을 옅게 깐다
   */
  snap(tag: string, backdrop?: SnapBackdrop | null): boolean;
  /**
   * 방·거실 사진 배경: snap 이 자를 무대 자리(css px)를 넘기면 그 자리의 앱 그림(벽·바닥·창문·벽 선물·가구)을 합친 캔버스를 돌려준다.
   * 무대 자리 전체를 늘려 깐다. null·오류면 포인트 색. 마당에선 안 부른다
   */
  /** 복셀 방: 사진(PNG data URL, 긴 변 max px)을 통째로 주는 곳 */
  setSnapWhole(fn: ((max: number) => string | null) | null): void;
  setSnapScene(fn: ((r: { x: number; y: number; w: number; h: number }) => CanvasImageSource | null) | null): void;
  /** 마당: 사진 자리(창 좌표 x·y·w·h) — 호스트가 이 뒤 화면 색을 읽을 자리. 못 찍으면(산책·멈춤) null */
  snapRect(): { x: number; y: number; w: number; h: number } | null;
  /**
   * 타이핑 쉼: 다른 앱에서 타이핑을 잠깐 멈췄을 때. 발은 키 위에 멈추고 글자가 안 늘며 화면을 보고 가끔 천천히 깜빡인다.
   * 타이핑일 때만 듣고(다른 활동은 무시) 활동이 바뀌면 저절로 꺼진다
   */
  setRest(on: boolean): void;
  /**
   * 파일을 끄는 중(docs/neko-screen-mode.md §7): 커서 자리(무대 px — 다른 모니터면 창 밖). null 이면 끝(놓음·취소). 끄는 동안 하던 놀이를
   * 멈추고(자고 있었으면 깨서) 입이 커서 밑에 오게 걸어오고, at 이 mouth 원 안이면 입을 '와앙' 한 번 벌린다. 쓰다듬기 반응은 안 하고,
   * 그사이 act() 로 온 활동은 끝난 뒤에 한다
   */
  fileDrag(at: [number, number] | null): void;
  /**
   * 꿈(0.1.25): 누워 깊이 자는 중이면 머리 위에 꿈 말풍선(dream-art)을 7초쯤 띄우고 true. 자는 중이 아니면 false(안 띄운다).
   * 깨거나 잡히면 바로 접는다. null 이면 띄운 걸 접는다. 무엇을 언제 꿀지는 호스트 몫(src/neko/dream.ts)
   */
  dream(content: import("./dream-art").DreamContent | null): boolean;
  readonly dreaming: boolean;
  /** 입 원: 가운데와 받는 반지름(50 단위 × 배율). 호스트가 받는 자리 판단에 쓴다 */
  readonly mouth: { x: number; y: number; r: number };
  /** 머리 원: 아치를 여는 자리이자 아치의 기준(머리 위 가운데에 편다) */
  readonly head: { x: number; y: number; r: number };
  /** 마당 선물 창에서 던진 것이 섰다: 던진 자리(from = 손을 놓은 x)나 선 자리가 고양이 가까우면 쫓아가 친다(play chase). 바닥 선물이고 가까울 때만 true */
  chaseDecor(id: string, from?: number, /** 혼자 달린 것(shape.run): 고양이가 볼 때(깨어 서 있고 한가할 때)만 쫓는다 */ self?: boolean): boolean;
  /**
   * 이 장소에 놓인 가구(칸 번호로, docs/neko-furniture.md §4). 자리·크기는 엔진이 무대가 바뀔 때마다 칸과 그림으로 다시 잰다.
   * 캣타워 발판·소파 쿠션은 올라앉는 면이 된다. on = 조명 켜짐(엔진이 바꾸면 lamp 사건)
   */
  setFurniture(items: { id: string; kind: "lamp" | "cattower" | "wheel" | "sofa" | "box" | "table" | "free"; at: "sidebar" | "dock"; slot: number; /** 복셀 방의 자유 자리(가로 비율) */ u?: number; on?: boolean; accent?: string;
    /** 자유 가구만: 모양(고양이 키 12칸 축척)·쓰임새(검사를 거친 칸 단위, neko/furnitureUses FurnUse) */
    shape?: unknown; uses?: unknown[];
    /** 올라앉는 면 목록(고양이 키 단위, hold = 물건도 얹는다). 없으면 종류 표(furniture-art) */
    surfaces?: { y: number; x0: number; x1: number; hold?: boolean }[] }[]): void;
  /**
   * 벽에 건 선물(액자 등)만 그릴 캔버스. 호스트가 정지 가구 층 밑에 고양이 캔버스와 같은 크기로 둔다 — 벽 → 벽 선물 → 가구 → 고양이.
   * 끄는 것·떨어지는 것은 고양이 캔버스에. null 이면 다 고양이 캔버스에(엔진이 맡은 가구보다 먼저). 화면 모드는 안 쓴다
   */
  setWallCanvas(cv: HTMLCanvasElement | null): void;
  /** 낚싯대 장난감 바구니(방·거실 바닥 구석)를 켜고 끈다(같이 놀기). 기본 끔 — 앱 호스트가 켠다 */
  setToys(on: boolean): void;
  /** 놓인 가구와 조명 켜짐(감독이 혼자 놀기 후보를 고를 때) */
  /** itemsOn = 윗면에 얹힌 물건 수, uses = 자유 가구가 이 무대에서 내주는 쓰임새(감독 후보) */
  readonly furniture: { id: string; kind: string; on: boolean; itemsOn?: number; uses?: string[] }[];
  /** 이 점(무대 px)이 가구 위면 그 id */
  hitFurniture(x: number, y: number): string | null;
  /**
   * 방·거실 벽의 날씨 창문(room-window.js). place = 지금 자리("sidebar"·"dock", 그 밖은 창 없음), open = 커튼이 열렸나(날씨가 있나).
   * 창이 있으면 '창밖 구경'은 창 아래로 걸어가 올려다보고, 닫혀 있으면 앞발로 커튼 쪽을 톡톡. 없으면(마당) 고양이 앞에 창을 그린다
   */
  setRoomWindow(place: string | null, open: boolean): void;
  /** 지금 날씨(날씨 놀이 — weather-play.js). 모르면 null: 날씨 놀이는 안 하고, 하던 것도 날씨가 안 맞으면 접는다 */
  setWeather(w: NekoWeather | null): void;
  /** 마당 눈사람이 이 모니터에 서 있다(u = 모니터 폭에서의 자리). 없으면 null. 한가할 때 가끔 눈동자만 그쪽으로 흘끗 본다 */
  setSnowman(u: number | null): void;
  /** 방·거실 벽 창이 번쩍였다(천둥 — 천둥에 숨기 중이면 쏙 숨는다) */
  lightning(): void;
  /** 음악이 나오는 곳: 이어폰이면 차분히 고개를 까딱이며 듣고, 스피커면 신나서 몸을 흔들며 음표가 퐁퐁(듣는 중이면 1.5초 그대로여야 그 자리에서 바뀐다 — 처음 알린 값은 바로). 기본 이어폰 */
  setMusicOut(out: "earbuds" | "speaker"): void;
  /**
   * 헤드폰을 쓰고 있어야 하나(호스트가 정한다 — 맥: 이어폰이 연결된 동안 노래가 안 나와도, 폰: 다른 앱이 소리를 낼 때만). 처음 알린 값은 이미 낀 채(연출 없이).
   * 바뀌면 1.5초 그대로여야 움직인다: 쓸 땐 머리 위에서 떨어져 얹히고, 벗을 땐 들썩이다 벗겨져 바닥에 통통 떨어진다. 노래 시작·끝은 건드리지 않는다. 기본 안 씀
   */
  setHeadphones(on: boolean): void;
  /** 헤드폰 상태(검사용): want = 호스트가 바란 것 · on = 머리에 얹혀 있다 · phase = 쓰는 중(don)·벗는 중(doff)·옅어지는 중(fade — 움직임 줄이기) */
  readonly headphones: { want: boolean; on: boolean; phase: "don" | "doff" | "fade" | null };
  /** 입에 문다. 같은 id 면 바꾼다. 여럿이면 최대 3장이 겹쳐 보인다 */
  carry(items: NekoCarryItem | NekoCarryItem[]): void;
  /** 입에서 뺀다(id 없으면 전부). 뺀 것을 돌려준다 */
  drop(id?: string): NekoCarried[];
  carried(): NekoCarried[];
  /**
   * 무대에 놓아 둔 물건(선물). 바닥: u = 양끝 여백을 뺀 무대 폭 비율 0~1. 벽: u 와 v = 바닥 위 쓸 수 있는 높이 비율 0~1.
   * 새로 놓인 것만 '뿅' 하고 나온다. 잡고 끌면 decorMove, 우클릭하면 decorMenu(저장·버튼은 호스트).
   * 화면 모드(world)는 자리·크기만 쓰고(놀 것 고르기·피하기) 그리기·누르기는 잡은 것만(decorHeld). 뿅은 없다
   */
  /** frame = 액자(그림 선물): 액자만 벽에 걸린다. 다른 물건을 벽 쪽에 놓으면 떨어져 바닥에 놓인다(0.1.24) */
  setDecor(items: ({ id: string; shape: unknown; play?: NekoGiftPlay; size?: NekoGiftSize; lastPlayed?: number; frame?: boolean } & NekoDecorSpot)[]): void;
  /** 놓아 둔 물건 수(감독이 '선물 갖고 놀기'를 고를지 볼 때) */
  readonly decorCount: number;
  /**
   * 입은 것(옷·소품)을 통째로 바꾼다: 자리(머리 위·목·윗옷·아랫옷·꼬리)마다 하나, 없는 자리·null 은 벗은 것. 값은 그 자리 좌표계의
   * gift-shape(neko/wearSlots.ts)이거나, 옷 자리(윗옷·아랫옷)는 { shape, cut }(cut = 옷 본 — 없거나 모르면 그 자리의 기본 본).
   * 전신 옷·치마 달린 옷은 윗옷 자리 하나로 준다. 엔진이 도형을 다시 검사하고, 쓸 만한 도형이 없으면 그 자리는 안 입은 것으로 친다
   */
  setWear(wear: Partial<Record<WearSlot, unknown>> | null): void;
  /** 지금 입은 것(자리 → 검사 거친 도형). 안 입은 자리는 없다 */
  readonly wear: Partial<Record<WearSlot, GiftShape>>;
  /** 입은 옷의 본(옷 자리 → 본) */
  readonly wearCuts: Partial<Record<"top" | "bottom", WearCut>>;
  /** 이 점(무대 px)이 놓아 둔 물건 위면 그 id */
  /** 탄 풍선 위면 "fly:balloon", 타는 비눗방울 위면 "fly:bubble", 비눗방울 위면 "play:bubble"(선물 id 가 아니다 — 누르면 터진다): 마당 창이 그 자리에서도 클릭을 받게 */
  hitDecor(x: number, y: number): string | null;
  readonly carrying: boolean;
  /** 이 점(무대 px, hit 와 같은 좌표)이 문 물건 위면 "bundle" */
  hitCarry(x: number, y: number): "bundle" | null;
  /** 문 물건이 그려진 사각형(무대 px). 안 물었으면 null */
  carryRect(): { x: number; y: number; w: number; h: number } | null;
  on<K extends keyof NekoEvents>(ev: K, fn: (payload: NekoEvents[K]) => void): () => void;
  jump(): void;
  /** 몸을 콕 누른다: 눌렸다가 말랑함(soft)만큼 출렁이며 돌아온다. str 0~1.5 (기본 1) */
  boing(str?: number): void;
  walkTo(x: number): void;
}

export function createNeko(canvas: HTMLCanvasElement, options?: NekoOptions): NekoController;
