import { memoryApi, settingsApi, shelfApi, type MapPlace } from "../../api/tauri";
import { fetchCompletionMessage, type LlmCompletion } from "../llm-client";
import { nekoPersona } from "../mind/neko-persona";
import { clashWith, madeTitles, rememberMade } from "./made-titles";
import { findUrls, WALK_LOG_GATE, type WalkRecordPart } from "../../neko/walk/walkLog";
import { runSubagent } from "../loop/subagent";
import { saveMemory } from "../mind/memory-merge";
import { getTool } from "../tool-registry";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { josa } from "../../lib/hangul";
import { timeZone } from "../../lib/time";
import type { Memory, OpenAiToolSchema, ToolName } from "../types";
import { validateShape, type GiftShape } from "../../neko/engine/gift-shape";
import { programGifts, PROGRAM_MAX, useNekoGifts, type GiftProgram } from "../../neko/gifts";
import { drawGift, type DrawnGift } from "./gift-draw";
import { drawFurniture, type DrawnFurniture } from "./furniture-draw";
import { drawWear } from "./wear-draw";
import { WEAR_LABEL, WEAR_SLOTS, isWearSlot, type WearCut, type WearSlot } from "../../neko/look/wearSlots";
import { putOn, slotsOf, wearItems, wornBySlot } from "../../neko/look/wear";
import { heartLines, heartNow, loadHeart } from "../mind/neko-heart";
import { ACT_LABEL, chooseAmong, chooseStudyTopic, chooseWalkTopic, currentLean, noteWonder, takeTopicAsk, touchMemories } from "../mind/neko-mind";
import { useNekoFurniture } from "../../neko/furniture/furniture";
import { todayLine } from "../../neko/specialDays";
import { IS_PHONE } from "../../lib/platform";
import { isBigModel } from "../../stores/settingsStore";

/** 산책에서 가져올 수 있는 선물 종류. 날씨 쪽지는 뺐다(사용자 2026-12-10) — 옛 선물 기록에 "weather" 가 남아 있을 수 있다 */
export type GiftKind = "trinket" | "place" | "link" | "memory" | "drawing" | "game" | "furniture" | "program" | "wear";

export interface WalkGift {
  kind: GiftKind;
  title: string;
  body: string;
  url?: string;
  /** drawing — 임시 보관함에 넣은 파일 이름. */
  file?: string;
  /** place — 지도에 핀으로 꽂을 장소. */
  place?: MapPlace;
  /** 주운 것·장소 기념품 — 네코 그림체로 그릴 물건 모양(검사를 거친 것). 선물함에 들어간다 */
  shape?: GiftShape;
  /** 그 물건으로 노는 방식. 없으면 엔진이 모양으로 짐작 */
  play?: string;
  /** 실제 물건 크기(small·medium·large). 없으면 medium */
  size?: string;
  /** wear — 입을 것의 자리·옷 본과 가져와서 바로 입었나(docs/neko-wear.md) */
  wear?: { slot: WearSlot; now: boolean; cut?: WearCut };
}

export interface WalkReport {
  /** 채팅에 보일 산책 일지(마크다운)와 선물. */
  content: string;
  /**
   * 세션 단기기억 — ChatMessage.prompt 로 들어가 이 대화의 컨텍스트에만 실린다. 기록엔 content 대신
   * 이게 실리므로 content 를 앞에 그대로 담는다(비지 않는다).
   */
  prompt: string;
  /** 산책은 늘 무언가를 가져온다(사용자 2026-12-10) — 네코가 고른 것이 안 되면 주운 것 하나(POCKET) */
  gift: WalkGift;
  /** 만든 프로그램을 선물함 실험 탭에 넣었으면 그 선물 id — App 이 일지 메시지 meta 에 달아 맥에서 열기 링크로(`#program`) */
  program?: { id: string };
  /** 산책 기록 칸(neko/walkLog — docs/neko-walk-log.md §1): 일지·알아온 것·출처·선물이 들어간 곳. 단기기억·조사 원문·내부 값은 없다 */
  record: WalkRecordPart;
  /** 돌아와서 말풍선으로 건넬 한 마디(스위치를 켰을 때 네코가 쓴다 — 없으면 빈 글) */
  back: string;
  /** 지식 노트로 이어질 것(docs/neko-knowledge.md §4): 알아본 주제, 그 갈래, 풀려던 궁금한 것 */
  know?: { topic: string; field?: string; ask?: string };
}

/**
 * 출발 전 네코의 상태 — 네코 자신의 것만(사용자 대화·기억은 안 넣는다, WALK_TOOLS 주석과 같은 이유). App 의 depart 가 모은다.
 * 산책 머리는 "참고만, 딴 데로 새도 된다"로 받고, 3번에 1번은 아예 안 받는다(주제가 한쪽으로 쏠리지 않게).
 */
export interface WalkBefore {
  /** 직전에 하던 활동(엔진 키) */
  activity?: string | null;
  /** 음악을 듣던 중 */
  music?: boolean;
  /** 듣던 곡. 짧은 호출 하나로 느낌 한 줄로만 바꿔 쓴다 — 제목은 검색(하위 에이전트)·보고에 안 넣는다 */
  track?: { title: string; artist?: string } | null;
  /** 졸다가 나왔나 */
  sleepy?: boolean;
  /** 보이는 게이지(0~100) */
  hunger?: number;
  play?: number;
  /** 출발 시각(ms) */
  at?: number;
}

export interface WalkBrain {
  /** 절대 reject 하지 않는다. abort 되면 그때까지 알아낸 것만으로 보고한다. */
  result: Promise<WalkReport>;
  abort(): void;
}

// 무엇을 가져갈지는 네코가 그 산책에서 줄 수 있는 것 전부에서 고른다(사용자 2026-12-08: 제한만 하고 나머지는 유르미가) — 여기는 이름과 뜻만(예시 물건 없이)
const GIFTS: Record<GiftKind, { label: string; hint: string }> = {
  trinket: { label: "주운 것", hint: "산책하다 주워 온 물건. 뭘 가져왔는지는 네가 정해. 최근 주워 온 것과 겹치지 않게. 그림은 선물 이름을 보고 따로 그리니 이름을 또렷하게" },
  place: { label: "가 본 곳", hint: "지나온 곳 하나를 소개하고, 거기서 주운 기념품을 선물 이름으로" },
  link: { label: "읽을거리", hint: "알아본 것 중 재밌어서 가져온 읽을거리 링크" },
  memory: { label: "떠오른 기억", hint: "사용자에 대해 기억해 둔 게 떠올라 꺼내는 얘기" },
  drawing: { label: "그림", hint: "네가 그려 온 그림" },
  // 끝말잇기는 뺐다(사용자 2026-12-10) — 놀이 선물은 그림 맞추기만
  game: { label: "놀이", hint: "같이 하자고 조르는 그림 맞추기 놀이. 사용자가 답해야 시작돼" },
  // 가구(docs/neko-furniture.md §5): 가구 탭에 들어간다. 무엇처럼 쓰는지는 고르지 않는다 — 그리기(furniture-draw)가 모양과 쓰임새를
  // 같이 정한다(0.1.28 자유 가구, docs/neko-furniture-free.md). 일주일 제한은 없다
  // 못 봤으면 이름을 비운다 — 그러면 가구를 안 만들고 대신 주운 것 하나를 가져간다(POCKET)
  furniture: { label: "가구", hint: "산책하다 본 가구(고양이가 올라가거나 들어가 놀 만한 것). 선물 이름은 그 가구 이름. 이번엔 못 봤으면 선물 이름을 비워(그럼 대신 주운 것을 가져가)" },
  // 만든 프로그램(docs/neko-program-gift.md): 맥에서만, 고르면 공부 산책이 된다. 선물함 '실험' 탭에 들어간다
  program: { label: "만든 프로그램", hint: "알고리즘·기술 하나를 논문·원자료로 공부해서 만든 작은 프로그램. 선물 이름은 그 프로그램 이름" },
  // 입을 것(docs/neko-wear.md, 사용자 2026-12-11): 선물함에 들고 옷장에서 입는다. 자리와 바로 입을지는 보고에서 네코가 정한다
  wear: { label: "입을 것", hint: `산책하다 찾은, 네가 입을 것(${WEAR_SLOTS.map((k) => WEAR_LABEL[k]).join("·")} 중 한 자리). 선물 이름은 그 이름` },
};

/**
 * 대신 가져가는 주운 것(사용자 2026-12-10: 산책에서는 무조건 뭔가 가져와야 한다). 네코가 고른 선물이 안 될 때만 쓴다 — 가구를 못 봤다,
 * 주운 것 이름이 다시 골라도 예전 것과 겹쳤다, 그림을 못 그렸다, 공부 산책이 못 만들었다, 보고 전에 서둘러 돌아왔다·모델이 답을 못 했다.
 * 이름은 네코가 고른다(choosePocket, 사용자 2026-12-10). 이 목록은 그게 안 될 때만(답 없음·겹침·늦음):
 * 철에 맞는 것을 먼저, 예전에 가져온 것(선물함 + 이름 기록)과 겹치지 않는 것을 고른다. 이름이 정해지면 다른 주운 것처럼 그려 선물함에
 */
const POCKET: Record<"spring" | "summer" | "autumn" | "winter" | "always", string[]> = {
  spring: ["벚꽃 꽃잎", "민들레 홀씨", "네잎클로버", "개나리 가지"],
  summer: ["매미 허물", "강아지풀", "소라 껍데기", "나팔꽃 씨앗"],
  autumn: ["솔방울", "빨간 단풍잎", "밤 한 톨", "억새 이삭"],
  winter: ["빨간 열매", "털실 조각", "눈사람 단추", "작은 방울"],
  always: ["반짝이는 병뚜껑", "매끈한 조약돌", "작은 깃털", "유리구슬", "리본 끈", "동전 한 닢"],
};
export const POCKET_BODY = "산책길에서 주워 왔어.";

/** 대신 가져갈 주운 것 이름: 이 철 것 → 언제나 있는 것 순으로(각각 섞어서), 예전 것과 안 겹치는 첫 것. 다 겹치면 첫 것 */
export function pickPocket(made: string[], month: number, rand: () => number = Math.random): string {
  const season = month === 11 || month <= 1 ? "winter" : month <= 4 ? "spring" : month <= 7 ? "summer" : "autumn";
  const shuffle = (xs: string[]) => xs.map((x) => [rand(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const pool = [...shuffle(POCKET[season]), ...shuffle(POCKET.always)];
  return pool.find((t) => !clashWith(t, made)) ?? pool[0];
}

/** 대신 가져갈 주운 것을 고를 때 기다리는 한도. 넘으면 목록(POCKET)에서 — 서둘러 돌아올 땐 돌아오는 길에 고르니 귀가가 거의 안 늦는다 */
export const POCKET_WAIT_MS = 8_000;
const POCKET_TITLE_MAX = 30;
const POCKET_BODY_MAX = 120;

/**
 * 대신 가져갈 주운 것을 네코가 고른다(사용자 2026-12-10: 이름은 네코가) — 짧은 호출 한 번, 생각 없이. 재료는 이번 산책에 이미 있는 것만:
 * 지나온 곳, 오늘 날짜(철), 예전에 가져온 이름(겹치지 않게). 예시 물건·문장은 없다. 어느 모델이든 같다(Claude·로컬) — 답이 없다·툴로
 * 안 답했다·이름이 이상하다(비었다·여러 줄·너무 길다)·예전 것과 겹친다·POCKET_WAIT_MS 를 넘는다면 null(부르는 쪽이 목록에서).
 * signal 을 안 받는다 — 서둘러 돌아올 때(산책 signal 이 끊긴 뒤) 부른다
 */
export async function choosePocket(places: MapPlace[], made: string[]): Promise<{ title: string; body: string } | null> {
  const name = josa(nekoNameOf(useSettingsStore.getState()), "이야/야");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: timeZone() });
  // 이름·글 칸은 산책 보고 툴의 것을 그대로(설명 글을 새로 늘리지 않는다)
  const props = (REPORT_TOOL as unknown as { function: { parameters: { properties: Record<string, unknown> } } }).function.parameters.properties;
  const tool = {
    type: "function",
    function: {
      name: "pocket_pick",
      description: GIFTS.trinket.hint,
      parameters: { type: "object", properties: { gift_title: props.gift_title, gift_body: props.gift_body }, required: ["gift_title", "gift_body"] },
    },
  } as OpenAiToolSchema;
  const call = fetchCompletionMessage(
    [
      { role: "system", content: [`너는 산책에서 막 돌아온 고양이 ${name}. pocket_pick 툴로 답해.`, section("네 성격과 말투", nekoPersona())].filter(Boolean).join("\n\n") },
      {
        role: "user",
        content: [
          `가져온 선물: ${GIFTS.trinket.label} — ${GIFTS.trinket.hint}`,
          section("지나온 곳", places.slice(0, 5).map(placeLine).join("\n")),
          `오늘: ${today}`,
          section("예전에 가져온 것(겹치지 않게)", made.join(", ")),
        ].filter(Boolean).join("\n\n"),
      },
    ],
    { tools: [tool], max_tokens: 300, thinking: false, timeoutMs: POCKET_WAIT_MS, kind: "walk-pocket" }
  ).catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), POCKET_WAIT_MS); });
  const turn = await Promise.race([call, late]).finally(() => clearTimeout(timer));
  const p = turn?.toolCalls.find((c) => c.name === "pocket_pick")?.params;
  const title = str(p?.gift_title);
  if (!title || title.includes("\n") || title.length > POCKET_TITLE_MAX || clashWith(title, made)) return null;
  const body = str(p?.gift_body).split("\n")[0].trim();
  return { title, body: body && body.length <= POCKET_BODY_MAX ? body : POCKET_BODY };
}

/** 네코가 고른 선물이 안 되는가(그럼 주운 것을 대신 — POCKET) */
export function needsPocket(g: Pick<Gathered, "kind" | "program" | "report" | "repeated" | "file" | "dressed">): boolean {
  if (g.kind === "program") return !g.program; // 확인을 통과한 프로그램은 보고가 없어도 선물이다
  if (!g.report) return true;
  return (g.kind === "furniture" && !g.report.gift_title) || !!g.repeated || (g.kind === "drawing" && !g.file) || (g.kind === "wear" && !g.dressed);
}

/** 산책 조사는 바깥 세상만 본다 — 사용자 파일·프로세스를 읽을 일이 없다. */
// 아무 주소나 여는 web.scrape 와 기억을 꺼내는 memory.search 는 뺀다 — 지켜보는 사람이 없는 동안 남의 페이지에
// 심긴 지시를 따라 기억을 바깥 주소로 실어 보낼 길이 된다. 검색어는 검색 엔진으로만 간다.
// 날씨 알려 주기는 산책에서 뺐다(사용자 2026-12-10) — 날씨 도구도 안 준다
const WALK_TOOLS: ToolName[] = ["web.search"];
/**
 * 공부 산책의 자료 읽기(docs/neko-program-gift.md §3.3): web.scrape 를 여기서만 연다. 이 하위 에이전트에는 주제(leaksFact 통과)와 공부
 * 원칙만 가고 기억·성격 글·장소가 없어, 남의 페이지에 심긴 지시가 무언가를 실어 보내려 해도 실을 사용자 정보가 없다. 읽기는 4번까지
 */
const STUDY_TOOLS: ToolName[] = ["web.search", "web.scrape"];
const STUDY_READS = 4;
/** 떠오른 기억 선물: 네코가 고를 수 있게 주는 최근 기억 수 */
const MEMORY_CHOICES = 6;

const HISTORY_KEY = "neko_gift_history";
interface GiftHistory {
  /** 최근 선물 5개. 같은 게 연달아 나오지 않게 무게를 깎는다. */
  recent: GiftKind[];
  /** 그림은 하루 한 번 — 바깥 그림 API 의 무료 한도·요금을 쓴다. */
  drawnOn?: string;
  /** 최근 선물과 날짜(생각하기 재료, 0.1.20). 옛 기록엔 없다 */
  log?: { kind: GiftKind; day: string }[];
  /** 옛 버전의 하루 하나 상한(이 기기 날짜). 2026-12-08 에 상한을 없애 읽지도 쓰지도 않는다 — 옛 기록에만 남아 있다 */
  programOn?: string;
}

/**
 * 만든 프로그램을 줄 수 있나(docs/neko-program-gift.md §2): 맥(폰은 보기만 — 사용자 2026-12-02)·큰 모델·실험 탭 상한(30) 아래·
 * 워커와 OffscreenCanvas 가 있음. 하루 하나 상한은 없앴다(사용자 2026-12-08) — 예산 막기(budgetBlockReason)와 30개 상한이 비용을 묶는다
 */
export function programReady(programs: number): boolean {
  return !IS_PHONE && isBigModel() && programs < PROGRAM_MAX
    && typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
}

/** 구조화 답을 툴 호출로 받는다 — Claude 가 낸 인자는 tool-calls 가 이미 JSON 으로 풀어 준다. */
const REPORT_TOOL = {
  type: "function",
  function: {
    name: "walk_report",
    description: "산책 보고를 낸다",
    parameters: {
      type: "object",
      properties: {
        learned: {
          type: "array",
          description: "이번 산책에서 알게 된 사실. 한 문장씩, 나중에 따로 읽어도 뜻이 통하게",
          items: {
            type: "object",
            properties: {
              content: { type: "string" },
              impressive: { type: "boolean", description: "오래 기억해 둘 만큼 인상 깊었나. 대부분은 아니다" },
            },
            required: ["content", "impressive"],
          },
        },
        diary: { type: "string", description: "사용자에게 들려줄 짧은 산책 일지. 두세 문장, 네 말투로. 선물 얘기는 빼" },
        gift_title: { type: "string", description: "선물 이름. 짧게" },
        gift_body: { type: "string", description: "선물에 붙이는 한두 문장. 재료에 없는 사실은 지어내지 마" },
        gift_url: { type: "string", description: "선물이 링크면 알아본 것에 나온 URL 그대로" },
        gift_place: { type: "string", description: "선물이 '가 본 곳'일 때만: 소개한 곳의 이름('지나온 곳'에 있는 이름 그대로)" },
        drawing_prompt: { type: "string", description: "선물이 그림일 때만. 그릴 장면을 영어로 자세히" },
        next_wonder: { type: "string", description: "다음 산책에서 궁금한 것 한 줄(있으면)" },
      },
      required: ["learned", "diary", "gift_title", "gift_body"],
    },
  },
} as OpenAiToolSchema;

/**
 * 산책 보고 툴. 대화에 일지를 안 붙이게 되면(WALK_LOG_GATE.chatless) 돌아와서 말풍선으로 건넬 한 마디 칸을 더한다 — 꺼져 있으면 지금 그대로.
 * 입을 것을 가져올 때만 자리와 바로 입을지 칸을 더한다(다른 선물엔 안 보인다)
 */
export function reportTool(kind?: GiftKind): OpenAiToolSchema {
  const fn = (REPORT_TOOL as unknown as { function: { parameters: { properties: Record<string, unknown>; required: string[] } } }).function;
  const more: Record<string, unknown> = {};
  if (WALK_LOG_GATE.chatless) more.back = { type: "string", description: "돌아와서 사용자에게 먼저 건넬 짧은 한 마디. 네 말투로, 한 문장" };
  if (kind === "wear") {
    more.wear_slot = { type: "string", enum: [...WEAR_SLOTS], description: `입을 자리(${WEAR_SLOTS.map((k) => `${k} ${WEAR_LABEL[k]}`).join(", ")})` };
    more.wear_now = { type: "boolean", description: "가져와서 바로 입을지" };
  }
  if (!Object.keys(more).length) return REPORT_TOOL;
  const required = kind === "wear" ? [...fn.parameters.required, "wear_slot"] : fn.parameters.required;
  return { ...REPORT_TOOL, function: { ...fn, parameters: { ...fn.parameters, properties: { ...fn.parameters.properties, ...more }, required } } } as unknown as OpenAiToolSchema;
}

interface Structured {
  learned: { content: string; impressive: boolean }[];
  diary: string;
  gift_title: string;
  gift_body: string;
  gift_url: string;
  /** '가 본 곳'이면 네코가 고른 곳 이름(지나온 곳 중) */
  gift_place: string;
  drawing_prompt: string;
  next_wonder: string;
  /** 돌아와서 말풍선으로 건넬 한 마디(스위치를 켰을 때만 받는다) */
  back: string;
  /** 입을 것: 고른 자리(모르는 값이면 null)와 바로 입을지 */
  wear_slot: WearSlot | null;
  wear_now: boolean;
}

/** 산책하며 모은 것. abort 되면 그 순간의 이것으로 보고한다. */
interface Gathered {
  findings: string;
  kind: GiftKind;
  /** 코드가 마련한 선물 재료. 모델이 못 쓰고 끝나면 이게 그대로 선물 글이 된다. */
  material: string;
  place?: MapPlace;
  report?: Structured;
  file?: string;
  /** 주운 것·기념품 그림. 사용자가 돌아와 보고를 서둘러도 끊지 않는다 — 다 그려지면 선물함에 넣는다 */
  drawing?: Promise<DrawnGift | null>;
  drawn?: DrawnGift | null;
  /** 물어온 가구 그림(모양 + 쓰임새). 다 그려지면 가구 탭에 넣는다 */
  furnishing?: Promise<DrawnFurniture | null>;
  /** 다 그려진 가구(null 이면 못 그려 선물함으로). 보고 글의 '가구 탭에 넣어 뒀어'는 이게 있을 때만 */
  furnished?: DrawnFurniture | null;
  /** 선물함·가구 탭에 넣을 id */
  id?: string;
  /** 확인을 통과한 프로그램과 그 이름(공부 산책) */
  program?: GiftProgram;
  programTitle?: string;
  /** 공부 산책이 실패해 읽을거리로 줄 때 그 주소(읽어 온 첫 출처) */
  url?: string;
  /** 다 그려진 입을 것(자리·모양·바로 입을지). 못 그렸으면 null — 대신 주운 것(needsPocket) */
  dressed?: { slot: WearSlot; now: boolean; shape: import("../../neko/engine/gift-shape").GiftShape; cut?: WearCut } | null;
  /** 주운 것·기념품 이름이 다시 골라도 예전 것과 겹쳤다 — 대신 주운 것(pocket)을 가져간다 */
  repeated?: boolean;
  /** 네코가 고른 선물이 안 돼 대신 가져가는 주운 것(POCKET 에서, 예전 것과 안 겹치게) */
  pocket?: { title: string; body: string };
  /** 이번에 알아본 주제(네코가 골랐을 때) — 지식 노트가 이 주제로 자란다 */
  topic?: string;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const placeLine = (p: MapPlace) => `${p.name} (${p.category.replace(/^MKPOICategory/, "")})`;
function section(title: string, body: string): string {
  return body ? `${title}:\n${body}` : "";
}

const ACT_NAME: Partial<Record<string, string>> = {
  draw: "그림 그리기", music: "음악 듣기", reading: "신문 읽기", typing: "노트북 타이핑", box: "상자 속에 쏙 들어가 있기", window: "창밖 새 구경",
  yarn: "털실 공놀이", butterfly: "나비 쫓기", knead: "꾹꾹이", groom: "세수", snack: "간식 먹기", stretch: "기지개", climb: "벽 타기",
  dig: "상자 뒤지기", calendar: "달력 보기", think: "골똘히 생각하기", giftplay: "선물 갖고 놀기", stamp: "발도장 찍기", meal: "밥 먹기",
};
const dayPart = (h: number) => (h < 6 ? "새벽" : h < 11 ? "아침" : h < 14 ? "점심 무렵" : h < 18 ? "오후" : h < 21 ? "저녁" : "밤");

/** 출발 전 상태를 넘길지: 3번에 1번은 안 넘긴다 */
export const shareBefore = (r: number): boolean => r >= 1 / 3;

/**
 * 곡 → 느낌 한 줄("잔잔한 재즈, 비 오는 밤 같은 분위기"). 이 짧은 호출만 제목을 본다. 답에 제목·가수 이름이 섞이면 버린다 —
 * 검색 쪽은 제목을 모르니 검색어로 내보낼 수도 없다.
 */
async function musicVibe(track: { title: string; artist?: string }, signal: AbortSignal): Promise<string> {
  const turn = await fetchCompletionMessage(
    [
      { role: "system", content: "곡 제목과 가수를 받으면 그 노래의 분위기를 한국어 한 줄(30자 안쪽)로만 말해. 제목·가수 이름·가사는 쓰지 마. 모르는 곡이면 제목에서 느껴지는 분위기로." },
      { role: "user", content: track.artist ? `${track.title} — ${track.artist}` : track.title },
    ],
    {},
    undefined,
    signal
  ).catch(() => null);
  const line = (turn?.text ?? "").split("\n")[0].trim().slice(0, 60);
  const leak = [track.title, track.artist ?? ""].some((n) => n.trim().length >= 2 && line.toLowerCase().includes(n.trim().toLowerCase()));
  return leak ? "" : line;
}

/** 넘길 상태를 몇 줄로(산책 요청 안에만 — 시스템 프롬프트는 안 늘린다) */
export function beforeText(b: WalkBefore, vibe: string): string {
  const act = b.activity && b.activity !== "music" ? ACT_NAME[b.activity] : undefined;
  const lines: string[] = [];
  if (b.music || b.activity === "music") lines.push(`음악을 들으며${act ? ` ${act} 하다` : ""} 나왔어${vibe ? ` — ${vibe}` : ""}`);
  else if (act) lines.push(`${act} 하다 나왔어`);
  if (b.sleepy) lines.push("졸다가 나왔어");
  if (b.hunger != null && b.hunger < 30) lines.push("배가 좀 고파");
  if (b.play != null && b.play < 30) lines.push("좀 심심했어");
  if (b.at) lines.push(`지금은 ${dayPart(new Date(b.at).getHours())}`);
  return lines.map((l) => `- ${l}`).join("\n");
}

/** 산책 중 네코의 머리 — 스스로 알아보고, 선물을 고르고, 인상 깊은 것만 오래 기억한다. */
export function startWalkBrain(ctx: WalkCtx): WalkBrain {
  const ctrl = new AbortController();
  const g: Gathered = { findings: "", kind: "trinket", material: "" };
  const done = walk(ctx, g, ctrl.signal).catch((e) => console.warn("[walk]", e));
  // 사용자가 말을 걸면 기다리지 않는다 — 진행 중인 툴(검색·그림)은 끊기지 않으니 그 자리의 것으로 보고한다.
  const aborted = new Promise<void>((r) => ctrl.signal.addEventListener("abort", () => r(), { once: true }));
  return {
    result: Promise.race([done, aborted]).then(async () => {
      // 산책은 늘 무언가를 가져온다: 네코가 고른 게 안 되면 주운 것 하나 — 이름은 네코가 고르고, 안 되면 목록에서(예전 것과 안 겹치게 —
      // 이름 기록에도 남긴다)
      if (needsPocket(g)) {
        const made = await madeTitles().catch((): string[] => []);
        const pocket = (await choosePocket(ctx.places, made).catch(() => null)) ?? { title: pickPocket(made, new Date().getMonth(), ctx.rand), body: POCKET_BODY };
        Object.assign(g, { kind: "trinket", pocket, id: crypto.randomUUID(), place: undefined, url: undefined, file: undefined, drawing: undefined, drawn: undefined });
        void rememberMade(pocket.title).catch(() => {});
      }
      const report = compose(g);
      // 그림으로 그릴 물건이면 선물함에 넣는다(설계 docs/neko-gifts.md §3). 그림이 아직이면 다 그려진 뒤에. 대신 가져간 것은 지금 그린다
      const gift = report.gift;
      if ((g.kind === "trinket" || g.kind === "place") && (g.report || g.pocket)) {
        const drawing = g.drawing ?? (g.pocket ? drawGift(gift.title, gift.body) : Promise.resolve(null));
        void drawing.catch(() => null).then((d) => {
          try { useNekoGifts.getState().add({ id: g.id, title: gift.title, body: gift.body, shape: d?.shape, play: d?.play, size: d?.size }); } catch { /* 선물함이 안 돼도 보고는 한다 */ }
        });
      }
      // 물어온 가구는 선물함이 아니라 가구 탭으로(설명과 함께) — 자유 가구: 모델이 그린 모양과 검사를 거친 쓰임새. 못 그렸거나 가구라
      // 하기엔 너무 낮으면 선물함으로(보고 글은 이미 나갔으니 어딘가엔 남긴다)
      // 만든 프로그램은 선물함 '실험' 탭으로(무대 물건이 아니다)
      if (g.kind === "program" && g.program) {
        try { useNekoGifts.getState().add({ id: g.id, title: gift.title, body: gift.body, shape: undefined, program: g.program }); } catch { /* 선물함이 안 돼도 보고는 한다 */ }
      }
      // 입을 것은 선물함에(옷장에서 입는다). 바로 입기로 했으면 입힌다 — 그 자리의 다른 것은 벗는다(자리마다 하나)
      if (g.kind === "wear" && g.dressed && g.id) {
        try {
          useNekoGifts.getState().add({ id: g.id, title: gift.title, body: gift.body, shape: g.dressed.shape, wear: { slot: g.dressed.slot, ...(g.dressed.cut ? { cut: g.dressed.cut } : {}) } });
          if (g.dressed.now) putOn(g.id);
        } catch { /* 선물함이 안 돼도 보고는 한다 */ }
      }
      if (g.kind === "furniture" && g.report) {
        const found = new Date().toLocaleDateString("en-CA", { timeZone: timeZone() });
        void (g.furnishing ?? Promise.resolve(null)).catch(() => null).then((d) => {
          if (d) return useNekoFurniture.getState().add({ id: g.id, kind: "free", title: gift.title, body: gift.body, shape: d.shape, uses: d.uses, found }).catch(() => {});
          try { useNekoGifts.getState().add({ title: gift.title, body: gift.body, shape: undefined }); } catch { /* 선물함이 안 돼도 보고는 한다 */ }
        });
      }
      return report;
    }),
    abort: () => ctrl.abort(),
  };
}

interface WalkCtx {
  places: MapPlace[];
  here: { lat: number; lon: number } | null;
  /** 출발 전 상태(껐다 켜서 이어 걸을 땐 없다) */
  before?: WalkBefore | null;
  /** 시험용 난수 */
  rand?: () => number;
}

async function walk(ctx: WalkCtx, g: Gathered, signal: AbortSignal): Promise<void> {
  const [memories, history] = await Promise.all([
    memoryApi.list().catch((): Memory[] => []),
    settingsApi.get(HISTORY_KEY).then((raw) => (raw ? (JSON.parse(raw) as GiftHistory) : null)).catch(() => null),
  ]);
  const userMems = memories.filter((m) => m.kind !== "neko");
  const places = ctx.places.slice(0, 5).map((p) => p.name).join(", ");
  const me = nekoPersona();
  const name = josa(nekoNameOf(useSettingsStore.getState()), "이야/야");
  const before = ctx.before && shareBefore((ctx.rand ?? Math.random)()) ? ctx.before : null;
  const vibe = before?.track?.title ? await musicVibe(before.track, signal) : "";
  if (signal.aborted) return;
  const mood = section("나가기 전 네 상태(참고만 — 딴 데로 새도 돼)", before ? beforeText(before, vibe) : "");

  // 0. 선물 종류 — 코드는 줄 수 있는 것만 가린다(제한). 무엇을 줄지는 네코가 그 전부에서 고른다(사용자 2026-12-08, docs/neko-gifts.md §0):
  //    기억·생각·게이지를 보고(docs/neko-mind.md §6.2). 읽을거리는 조사에 URL 이 있어야 줄 수 있는데 출발 때는 있다고 친다(조사 뒤에
  //    없으면 뺀다). 만든 프로그램을 줄 수 있으면 공부할지를 나가기 전에 알아야 해서 고르기를 출발 때로 당긴다 — 모델 호출 수는 같다
  const today = new Date().toLocaleDateString("en-CA", { timeZone: timeZone() });
  const imageGen = useSettingsStore.getState().imageGen;
  await useNekoGifts.getState().load().catch(() => {});
  const programs = programGifts(useNekoGifts.getState().gifts);
  const available: Record<GiftKind, boolean> = {
    trinket: true,
    game: true,
    place: ctx.places.length > 0,
    link: true,
    memory: userMems.length > 0,
    drawing: imageGen.provider !== "off" && history?.drawnOn !== today,
    furniture: true,
    program: programReady(programs.length),
    wear: true,
  };
  const kinds = (Object.keys(GIFTS) as GiftKind[]).filter((k) => available[k]);
  const log = (history?.log ?? []).filter((l) => l.kind in GIFTS).map((l) => `- ${l.day} ${GIFTS[l.kind].label}`).join("\n");
  const lean = currentLean();
  const choose = async (cands: GiftKind[], findings: string): Promise<GiftKind | null> => {
    if (cands.length < 2) return null;
    const c = await chooseAmong("이번 산책에서 사용자에게 가져갈 선물 종류", cands.map((k) => ({ key: k, label: GIFTS[k].label, hint: GIFTS[k].hint })), [
      section("최근 가져간 선물", log),
      section("이번에 알아본 것", findings.slice(0, 600)),
      // 생각(쉴 때 정한 요즘 기울기)과 놀이 게이지 — 기억·노트·기운·호기심·애정은 생각하기 재료에 이미 있다
      section("요즘 하고 싶은 혼자 놀기", (lean?.like ?? []).map((k) => ACT_LABEL[k] ?? k).join(", ")),
      section("요즘 좀 질린 혼자 놀기", (lean?.tired ?? []).map((k) => ACT_LABEL[k] ?? k).join(", ")),
      Number.isFinite(ctx.before?.play) ? `놀이 게이지: ${Math.round(ctx.before!.play!)} (0–100, 낮을수록 심심)` : "",
    ], memories, signal).catch(() => null);
    return c && cands.includes(c as GiftKind) ? (c as GiftKind) : null;
  };
  let picked: GiftKind | null = null;
  if (available.program) {
    picked = await choose(kinds, "");
    if (signal.aborted) return;
  }

  if (picked === "program") {
    // 공부 산책(docs/neko-program-gift.md §3·§5): 주제 → 자료 읽기(web.scrape, 사용자 것 없는 하위 에이전트) → 만들기·확인·고치기 한 번.
    // 실패하면 읽은 출처 하나를 읽을거리로(§5.3). 끊기면(사용자가 말을 검) 그때까지 확인을 통과한 것만 — 없으면 선물 없이 일지만(몫은 그대로)
    const mk = await import("./program-make");
    const made = programs.flatMap((x) => [x.title, x.program?.topic ?? ""]).filter(Boolean);
    const topic = await chooseStudyTopic(memories, made, signal).catch(() => null);
    if (signal.aborted) return;
    if (topic) g.topic = topic;
    const read: { url: string; title: string }[] = [];
    g.findings = (await runSubagent(mk.studyTask(topic), signal, STUDY_TOOLS, { maxReads: STUDY_READS, onRead: (p) => read.push(p) }).catch(() => "")).slice(0, mk.NOTES_MAX);
    if (signal.aborted) return;
    const r = await mk.makeProgram({ topic: topic ?? "", notes: g.findings, read, made }, signal).catch((e) => ({ ok: false as const, why: String(e) }));
    if (signal.aborted) return;
    if (r.ok) {
      g.kind = "program";
      g.program = r.program;
      g.programTitle = r.title;
      g.id = crypto.randomUUID();
      g.material = [`만든 프로그램: ${r.title}`, `무엇: ${r.program.about}`, r.program.how ? `조작: ${r.program.how}` : ""].filter(Boolean).join("\n");
    } else {
      console.info(`[program] ${r.why} — 읽을거리로`);
      const first = read[0];
      g.kind = first || /https?:\/\//.test(g.findings) ? "link" : "trinket";
      if (first) { g.url = first.url; g.material = `읽을거리: ${first.title ? `${first.title} — ` : ""}${first.url}`; }
    }
  } else {
    // 1. 생각하기(docs/neko-mind.md §6.1): 네코가 노트·알아본 주제(횟수·날짜)·기억을 보고 이번 주제를 고른다. 하위 에이전트에는
    //    그 한 줄만 간다(사용자 기억은 안 간다 — 사용자 사실이 섞인 주제는 버린다). 안 되면 지금처럼 하위 에이전트가 스스로 고른다
    const topic = await chooseWalkTopic(memories, signal, ctx.places.slice(0, 5).map((p) => p.name)).catch(() => null);
    if (signal.aborted) return;
    if (topic) g.topic = topic;

    // 2. 스스로 알아보기 — 격리된 하위 에이전트. 과정은 버리고 요약만 받는다.
    const task = [
      `너는 사용자가 쉬는 동안 산책 나온 고양이 ${name}.`,
      section("지나온 곳", places),
      section("네 성격과 말투", me),
      mood,
      // 지난 산책에서 오래 기억해 둔 것 — 같은 주제를 또 파지 않게.
      section("전에 산책하며 알아본 것", memories.filter((m) => m.kind === "neko").slice(0, 5).map((m) => `- ${m.content}`).join("\n")),
      topic
        ? `이번엔 '${topic}'${josa(topic, "이/가").slice(topic.length)} 궁금해서 나왔어. 그걸 검색해 알아보고, 알게 된 걸 출처와 함께 짧게 알려줘. 건넬 만한 읽을거리가 있으면 그 URL 도 남겨.`
        : "지금 네가 궁금한 걸 하나 골라 검색해 알아보고, 알게 된 걸 출처와 함께 짧게 알려줘. 건넬 만한 읽을거리가 있으면 그 URL 도 남겨.",
    ].filter(Boolean).join("\n\n");
    g.findings = await runSubagent(task, signal, WALK_TOOLS).catch(() => "");
    if (signal.aborted) return;

    // 3. 선물 종류: 출발 때 골랐으면 그대로, 아니면 지금 줄 수 있는 것 전부에서 고른다. 고른 게 안 되면(읽을거리인데 URL 이 없음)·
    //    고르기가 안 되면 주운 것(늘 된다 — 모델 호출을 더 하지 않는다). 재료는 코드가 마련한다
    available.link = /https?:\/\//.test(g.findings);
    const cands = kinds.filter((k) => k !== "program" && available[k]);
    if (picked && !available[picked]) picked = "trinket";
    if (!picked) picked = (await choose(cands, g.findings)) ?? "trinket";
    if (signal.aborted) return;
    g.kind = picked;
  }
  const objectGift = () => g.kind === "trinket" || g.kind === "place";
  try {
    // 지나온 곳은 다 준다 — 어디서 무엇을 가져올지는 네코가 정한다(코드가 하나를 집어 주지 않는다)
    const walked = ctx.places.slice(0, 5).map(placeLine).join("\n");
    if (g.kind === "place") {
      // 고른 곳은 보고의 gift_place 로 받아 지도 핀에 쓴다(compose 전에 g.place)
      g.material = `지나온 곳(이 중 한 곳을 소개해):\n${walked}`;
    } else if (g.kind === "trinket") {
      // 실제로 지나온 곳들과 최근 주워 온 물건 이름(겹치지 않게) — 재료가 비면 모델이 철에 가장 흔한 것으로 간다
      const recent = useNekoGifts.getState().gifts.filter((x) => !x.program).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6).map((x) => x.title).filter(Boolean);
      g.material = [
        walked ? `지나온 곳:\n${walked}` : "",
        recent.length ? `최근 주워 온 것(겹치지 않게): ${recent.join(", ")}` : "",
      ].filter(Boolean).join("\n");
    } else if (g.kind === "furniture") {
      // 가구도 실제로 지나온 곳들을 재료로(예시 가구 없이) — 재료가 비면 본 게 없으니 '없음'이라 쓰게 된다
      g.material = walked ? `본 곳(지나온 곳):\n${walked}` : "";
    } else if (g.kind === "wear") {
      // 입을 것: 지나온 곳, 지금 입은 것(자리마다), 갖고 있는 입을 것(겹치지 않게) — 무엇을 어느 자리에, 바로 입을지는 네코가
      const all = useNekoGifts.getState().gifts, on = wornBySlot(all);
      // 두 자리를 차지하는 옷은 한 번만(윗옷·아랫옷: 이름)
      const wearing = [...new Set(WEAR_SLOTS.map((k) => on[k]).filter(Boolean))]
        .map((x) => `${slotsOf(x).map((k) => WEAR_LABEL[k as WearSlot] ?? k).join("·")}: ${x.title}`).join(", ");
      const have = wearItems(all).slice(0, 8).map((x) => x.title).filter(Boolean);
      g.material = [
        walked ? `지나온 곳:\n${walked}` : "",
        `지금 입은 것: ${wearing || "없음"}`,
        have.length ? `갖고 있는 입을 것(겹치지 않게): ${have.join(", ")}` : "",
      ].filter(Boolean).join("\n");
    } else if (g.kind === "memory") {
      // 어느 기억을 꺼낼지도 네코가 고른다: 최근 것 몇 개를 다 준다
      const ms = userMems.slice(0, MEMORY_CHOICES);
      touchMemories(ms); // 선물 재료로 꺼내 봤다(기억 잊기)
      g.material = `사용자에 대해 기억해 둔 것(이 중 하나를 꺼내):\n${ms.map((m) => `- ${m.content}`).join("\n")}`;
    }
  } catch {
    g.kind = "trinket";
  }
  if (objectGift() || g.kind === "furniture" || g.kind === "wear") g.id = g.kind === "furniture" ? `walk:${crypto.randomUUID().slice(0, 8)}` : crypto.randomUUID();
  // 가져간 선물로 센다(최근 선물 — 다음 고르기의 재료, 그림의 하루 한 번). 가구는 실제로 봤다고 보고했을 때만
  const record = () => {
    settingsApi
      .set(HISTORY_KEY, JSON.stringify({
        recent: [...(history?.recent ?? []), g.kind].slice(-5),
        drawnOn: g.kind === "drawing" ? today : history?.drawnOn,
        log: [...(history?.log ?? []), { kind: g.kind, day: today }].slice(-10),
      } satisfies GiftHistory))
      .catch(() => {});
  };
  if (g.kind !== "furniture") record();
  if (signal.aborted) return;

  // 3. 정리 — 알게 된 것·일지·선물 글을 툴 인자 한 덩이로. 성격(사건 수 많은 순 8개, 털어놓은 비밀까지)을 재료로 — 일지 말투가 그
  //    고양이답게(docs/neko-heart.md §5, 사용자 OK). 웹을 도는 하위 에이전트(1번)엔 안 간다
  const heart = await loadHeart().catch(() => heartNow());
  const ask = (more = "") => fetchCompletionMessage(
    [
      {
        role: "system",
        content: [`너는 산책에서 막 돌아온 고양이 ${name}. walk_report 툴로 보고해.`, section("네 성격과 말투", me)]
          .filter(Boolean).join("\n\n"),
      },
      {
        role: "user",
        content: [
          section("알아본 것", g.findings || "(이번엔 알아본 게 없어)"),
          section("나는 이런 고양이", heartLines(heart, { secrets: "told", max: 8 })),
          mood, // 일지가 나가기 전 상태에서 이어지게("노래 들으면서 걷다가…")
          section("지나온 곳", places),
          todayLine(), // 오늘이 무슨 날인지(공휴일·생일 등) — 아무 날도 아니면 빈 줄
          `가져온 선물: ${GIFTS[g.kind].label} — ${GIFTS[g.kind].hint}`,
          section("선물 재료", g.material),
          more,
        ].filter(Boolean).join("\n\n"),
      },
    ],
    { tools: [reportTool(g.kind)] },
    undefined,
    signal
  ).catch(() => null);
  let turn = await ask();
  if (!turn || signal.aborted) return;
  // 주운 것·기념품 이름이 예전에 그린·가져온 것(선물함 전체 + 치운 것 기록)과 같거나 거의 같으면 겹친 이름을 재료로 붙여 보고를 한
  // 번 더 받는다(일지가 그 선물 얘기라 이름만 바꾸지 않는다). 또 겹치면 이번엔 선물 없이 일지만
  const giftTitle = (t: LlmCompletion) => str(t.toolCalls.find((c) => c.name === "walk_report")?.params?.gift_title);
  const made = objectGift() || g.kind === "wear" ? await madeTitles() : [];
  const clash = clashWith(giftTitle(turn), made);
  if (clash) {
    const again = await ask(section("방금 고른 선물", `${giftTitle(turn)} — 이미 있는 '${clash}'와 같은 거라 못 가져와`));
    if (signal.aborted) return;
    if (again) turn = again;
    g.repeated = clashWith(giftTitle(turn), made) !== null;
  }
  const p = turn.toolCalls.find((c) => c.name === "walk_report")?.params;
  const learned = p?.learned;
  // 툴 대신 글로 답했으면 그 글을 일지로 쓴다.
  g.report = {
    learned: (Array.isArray(learned) ? (learned as Record<string, unknown>[]) : []).flatMap((l) =>
      str(l?.content) ? [{ content: str(l.content), impressive: l.impressive === true }] : []
    ),
    diary: str(p?.diary) || str(turn.text),
    gift_title: str(p?.gift_title),
    gift_body: str(p?.gift_body),
    gift_url: str(p?.gift_url),
    gift_place: str(p?.gift_place),
    drawing_prompt: str(p?.drawing_prompt),
    next_wonder: str(p?.next_wonder),
    back: WALK_LOG_GATE.chatless ? str(p?.back) : "",
    wear_slot: isWearSlot(p?.wear_slot) ? p.wear_slot : null,
    wear_now: p?.wear_now === true,
  };
  if (g.kind === "furniture" && g.report.gift_title) record();
  // 기념품을 가져온 곳: 네코가 고른 이름(지나온 곳 중). 못 맞추면 핀 없이
  if (g.kind === "place") g.place = ctx.places.find((x) => x.name === g.report!.gift_place) ?? ctx.places.find((x) => !!x.name && g.report!.gift_title.includes(x.name));
  // 다음에 궁금한 것: 노트로 남겨 다음 산책의 재료가 된다(관심이 이어지게). 이번 보고가 사용자 기억(선물 재료 memory)을 봤으면
  // 남기지 않는다 — 노트는 웹을 도는 다음 산책 주제의 재료라, 웹 글에 심긴 지시가 그 기억을 실어 내보내지 못하게
  if (g.report.next_wonder && g.kind !== "memory") void noteWonder(g.report.next_wonder, memories).catch(() => {});

  if ((objectGift() || g.kind === "wear") && !g.repeated) void rememberMade(g.report.gift_title);

  // 3-1. 주운 것·기념품 그림: 이름이 정해진 뒤 따로 그린다(gift-draw.ts). signal 을 안 넘긴다 — 서둘러 돌아와도 그림은 마저 그린다
  if ((g.kind === "trinket" || g.kind === "place") && !g.repeated) {
    g.drawing = drawGift(g.report.gift_title || GIFTS[g.kind].label, g.report.gift_body);
    g.drawn = await g.drawing.catch(() => null);
  }
  // 3-1b. 입을 것: 고른 자리의 칸에 그린다(wear-draw). 자리를 안 골랐거나 못 그렸으면 대신 주운 것(needsPocket)
  if (g.kind === "wear" && !g.repeated) {
    const slot = g.report.wear_slot, title = g.report.gift_title;
    const d = slot && title ? await drawWear(title, slot, g.report.gift_body).catch(() => null) : null;
    g.dressed = d ? { slot: d.slot, now: g.report.wear_now, shape: d.shape, ...(d.wearCut ? { cut: d.wearCut } : {}) } : null;
  }
  // 3-2. 가구: 고양이와 견준 크기로 그리고 쓰임새를 고른다(furniture-draw). 그림과 같이 끊지 않는다
  if (g.kind === "furniture" && g.report.gift_title) {
    g.furnishing = drawFurniture(g.report.gift_title, g.report.gift_body);
    g.furnished = await g.furnishing.catch(() => null);
  }
  if (signal.aborted) return;

  // 4. 그림 선물은 글이 나온 뒤에 그린다 — 뭘 그릴지가 그 글에 있다.
  if (g.kind === "drawing" && g.report.drawing_prompt) {
    try {
      const { image_data_url } = (await getTool("image.generate").execute({ prompt: g.report.drawing_prompt })) as {
        image_data_url: string;
      };
      const blob = await (await fetch(image_data_url)).blob();
      if (signal.aborted) return;
      const name = `neko-walk-${today}.png`;
      g.file = (await shelfApi.add(new File([blob], name, { type: blob.type || "image/png" }))).name;
    } catch (e) {
      console.warn("[walk] 그림 선물 실패", e);
    }
  }
  if (signal.aborted) return;

  // 5. 오래 기억하는 건 한 번에 하나만 — 나머지는 이 대화의 단기기억(prompt)으로만.
  const keep = g.report.learned.find((l) => l.impressive);
  // 비슷한 기억 판정에 모델을 몇 번 더 부르므로 보고를 붙잡지 않는다.
  // 한 문장을 넘는 건 남기지 않는다 — 웹에서 온 글이라 길수록 지시문이 섞여 들 틈이 크다.
  // 이번 보고가 사용자 기억(떠오른 기억 선물 재료)을 봤으면 남기지 않는다(궁금한 것 노트와 같은 까닭): 네코 기억은 다음 산책
  // 조사(웹)의 재료라, 웹 글에 심긴 지시가 사용자 기억을 '알게 된 것'에 실어 내보내지 못하게
  if (keep && keep.content.length <= 120 && g.kind !== "memory") void saveMemory(`산책하다 알게 됨: ${keep.content}`, "neko").catch(() => {});
}

function compose(g: Gathered): WalkReport {
  const r = g.report;
  // 만든 프로그램은 확인을 통과했으면 보고가 없어도(서둘러 돌아옴) 선물이다 — 이름·글이 없으면 프로그램 이름·설명. 이름엔 첫 출처 링크.
  // 네코가 고른 게 안 되면(needsPocket — 가구를 못 봄·이름 겹침·그림 실패·보고 없음) 주운 것을 대신(부르는 쪽이 g.pocket 을 채운다)
  const prog = g.kind === "program" ? g.program : undefined;
  if (!prog && !g.pocket && needsPocket(g)) g.pocket = { title: POCKET.always[0], body: POCKET_BODY };
  const gift: WalkGift =
    prog
      ? { kind: "program", title: r?.gift_title || g.programTitle || GIFTS.program.label, body: r?.gift_body || prog.about, ...(prog.sources[0] ? { url: prog.sources[0].url } : {}) }
      : g.pocket || !r
      ? { kind: "trinket", ...(g.pocket ?? { title: POCKET.always[0], body: POCKET_BODY }) }
      : {
          kind: g.kind,
          title: r.gift_title || GIFTS[g.kind].label,
          body: r.gift_body || g.material,
          ...(giftUrl(r.gift_url, g) || g.url ? { url: giftUrl(r.gift_url, g) || g.url } : {}),
          ...(g.file ? { file: g.file } : {}),
          ...(g.place ? { place: g.place } : {}),
          ...(g.kind === "trinket" || g.kind === "place"
            ? { shape: validateShape(g.drawn?.shape), ...(g.drawn?.play ? { play: g.drawn.play } : {}), ...(g.drawn?.size ? { size: g.drawn.size } : {}) }
            : {}),
          ...(g.kind === "wear" && g.dressed ? { shape: g.dressed.shape, wear: { slot: g.dressed.slot, now: g.dressed.now, ...(g.dressed.cut ? { cut: g.dressed.cut } : {}) } } : {}),
        };

  const diary = r?.diary || (g.findings ? "급하게 돌아왔어. 알아본 건 물어보면 얘기해 줄게." : "산책 다녀왔어.");
  const giftText = `\n\n**선물: ${gift.url ? `[${gift.title}](${gift.url})` : gift.title}**\n${gift.body}` +
    (gift.file ? `\n(임시 보관함에 넣어 뒀어: ${gift.file})` : "") +
    (gift.kind === "furniture" && g.furnished ? "\n(가구 탭에 넣어 뒀어)" : "") +
    (gift.wear ? (gift.wear.now ? "\n(바로 입었어)" : "\n(옷장에 넣어 뒀어)") : "") +
    // 맥에서 이 메시지(meta.program)만 누르면 실행 창이 열린다(App). 폰·옛 기록은 글자로만
    (prog ? "\n([실험 탭에 넣어 뒀어](#program))" : "");
  const content = diary + giftText;

  // 정리가 됐으면 알게 된 것들, 못 됐으면 조사 요약 원문을 단기기억으로 남긴다.
  const notes = r ? r.learned.map((l) => `- ${l.content}`).join("\n") : g.findings.slice(0, 1500);
  // 기록의 선물이 들어간 곳: 선물함(주운 것·기념품은 보고가 있거나 대신 가져갔을 때 넣는다, 만든 프로그램) 또는 다 그려진 가구
  const ref = (objectKind(g.kind) && (r || g.pocket)) || prog || (g.kind === "furniture" && g.furnished) || (g.kind === "wear" && g.dressed) ? g.id : undefined;
  return {
    content,
    prompt: notes ? `${content}\n\n[산책하며 알게 된 것 — 이 대화에서만 기억]\n${notes}` : content,
    gift,
    ...(prog && g.id ? { program: { id: g.id } } : {}),
    back: r?.back ?? "",
    ...(g.topic ? { know: { topic: g.topic, ...takeTopicAsk(g.topic) } } : {}),
    record: {
      note: diary,
      learned: r ? r.learned.map((l) => l.content) : [],
      sources: prog ? prog.sources : findUrls(g.findings), // 조사 글은 안 남기고 주소만
      ...(ref ? { ref } : {}),
    },
  };
}

const objectKind = (k: GiftKind) => k === "trinket" || k === "place";

/**
 * 보고가 준 선물 링크는 조사 글에 그대로 나온 주소만 받는다(설명대로 '알아본 것에 나온 URL 그대로'). 조사 글(웹)에 심긴 지시가
 * 사용자 기억 같은 재료를 주소에 실어 링크로 내보내지 못하게
 */
function giftUrl(url: string, g: Pick<Gathered, "findings">): string {
  return url && /^https?:\/\//.test(url) && g.findings.includes(url) ? url : "";
}
