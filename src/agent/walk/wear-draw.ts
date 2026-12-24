import { fetchCompletionMessage } from "../llm-client";
import type { OpenAiToolSchema } from "../types";
import { DECO, DEFAULT_SHAPE, GIFT_COLORS, MAX_PARTS, drawShape, shapeBounds, validDeco, validateShape, type GiftShape } from "../../neko/engine/gift-shape";
import { GARMENT_SLOTS, WEAR_CUTS, WEAR_CUT_GUIDE, WEAR_CUT_LABEL, WEAR_CUT_SLOTS, WEAR_GRID, WEAR_GUIDE, WEAR_LABEL, cutOf, type WearCut, type WearSlot } from "../../neko/look/wearSlots";
import { DECO_FOR } from "../../neko/engine/wear-cut";
import { DRAW_TOKENS, GIFT_SHAPE_SCHEMA, drawingHow, partsCut } from "./gift-draw";

/**
 * 입을 것 그리기(docs/neko-wear.md §3, 사용자 결정 2026-12-11): 산책에서 물어 온 입을 것의 이름·자리를 받아, 그 자리의 칸(neko/wearSlots —
 * 모든 자리가 선물과 같은 32×32 칸, 자리마다 몸이 그 칸에 어떻게 놓이는지는 WEAR_GUIDE 의 글)으로 모양을 받는다. 선물·가구 그리기와
 * 같은 따로 부르는 호출이라 산책·채팅 시스템 프롬프트는 늘지 않는다. 예시 물건·예시 문장은 주지 않는다(자리 설명은 구조 말만).
 * 받은 도형은 코드가 검사·보정하고(validateShape — 칸 밖은 잘리고 상한을 넘는 도형은 버린다, wearProblems — 무엇이 잘렸나), 칸 위에
 * 그린 그림과 그 검사 결과를 보여 주고 한 번 고치게 한다(그대로 둘지는 모델이 — keep). 쓸 만한 도형이 없으면 null(부르는 쪽이 선물
 * 실패 길로 — 산책은 대신 주운 것).
 * 윗옷·아랫옷 자리면 옷 본(wear_cut — 그 자리에 놓이거나 그 자리를 차지하는 본만, 설명은 wearSlots WEAR_CUT_GUIDE 의 구조 말)도 같이 고른다.
 * 그린 도형은 옷감이 되고 본이 모양을 정한다(사용자 결정 2026-12-11). 본이 없거나 자리에 안 맞으면 검사가 고칠 거리로 알리고, 고치기에서도
 * 못 고르면 그 자리의 기본 본. 두 자리를 차지하는 본이면 놓이는 자리는 본을 따른다(DrawnWear.slot).
 * 장식(wear_deco — 목·밑단·여밈·주머니·길이·색)은 고르고 싶을 때만 고른다(사용자 결정 2026-12-22: 장식은 네코가 고르게). 모양의 deco 에 실려 저장된다.
 */

const SHAPE = {
  ...GIFT_SHAPE_SCHEMA,
  description:
    `입을 것 모양. 칸은 가로 ${WEAR_GRID.x0}~${WEAR_GRID.x1}, 세로 ${WEAR_GRID.y0}~${WEAR_GRID.y1}(위가 음수) — 칸 밖은 잘린다. ` +
    "도형 4~28개, 뒤에 적은 게 위에 그려진다. 입체감은 앱이 입힌다",
};

const garment = (slot: WearSlot) => (GARMENT_SLOTS as readonly string[]).includes(slot);
/** 그 자리에서 고를 수 있는 본: 그 자리를 차지하는 본(두 자리 옷 포함). 윗옷·아랫옷 자리가 아니면 없다 */
export const cutsFor = (slot: WearSlot): WearCut[] => (garment(slot) ? WEAR_CUTS.filter((c) => (WEAR_CUT_SLOTS[c] as readonly string[]).includes(slot)) : []);

/** 본 칸: 그 자리의 본만, 이름과 덮는 곳(구조 말)만 */
const cutField = (slot: WearSlot, more = "") => {
  const cuts = cutsFor(slot);
  return {
    type: "string",
    enum: cuts,
    description: `옷 본 — 몸의 어디를 어떤 모양으로 덮나(칸에 그린 것은 옷감이 된다)${more}:\n` + cuts.map((c) => `${c} ${WEAR_CUT_LABEL[c]}: ${WEAR_CUT_GUIDE[c]}`).join("\n"),
  };
};

const DECO_TEXT: Record<keyof typeof DECO, string> = {
  neck: "목둘레. rib 골지 단·collar 접힌 깃·lace 레이스·hood 등 뒤로 접힌 모자",
  hem: "밑단. rib 골지 단·wave 물결·lace 레이스·trim 색 테두리",
  close: "여밈. buttons 단추·bow 리본·clasp 쇠 장식",
  pocket: "주머니. patch 덧댄 것·flap 뚜껑 달린 것",
  len: "길이. short 짧게",
};
/** 장식 칸: 그 자리의 본에 달 수 있는 것만. 어느 본에 달 수 있는지는 코드가 아는 대로 적는다. 고르지 않아도 된다 */
const decoField = (slot: WearSlot, more = "") => {
  const cuts = cutsFor(slot).filter((c) => DECO_FOR[c].length);
  const keys = (Object.keys(DECO) as (keyof typeof DECO)[]).map((k) => [k, cuts.filter((c) => DECO_FOR[c].includes(k))] as const).filter(([, on]) => on.length);
  return {
    type: "object",
    description: `옷에 다는 장식${more}. 달고 싶은 칸만 적는다. 안 적은 것은 달리지 않는다`,
    properties: {
      ...Object.fromEntries(keys.map(([k, on]) => [k, { type: "string", enum: DECO[k], description: DECO_TEXT[k] + (on.length < cuts.length ? ` (본이 ${on.join("·")} 일 때만)` : "") }])),
      c: { type: "string", enum: GIFT_COLORS, description: "장식 색. 안 적으면 옷감 색을 따른다" },
    },
  };
};

const drawTool = (slot: WearSlot) => ({
  type: "function",
  function: {
    name: "wear_draw",
    description: "입을 것을 그 자리의 칸에 그린다",
    parameters: garment(slot)
      ? { type: "object", properties: { wear_shape: SHAPE, wear_cut: cutField(slot), wear_deco: decoField(slot) }, required: ["wear_shape", "wear_cut"] }
      : { type: "object", properties: { wear_shape: SHAPE }, required: ["wear_shape"] },
  },
}) as OpenAiToolSchema;

const fixTool = (slot: WearSlot) => ({
  type: "function",
  function: {
    name: "wear_fix",
    description: "고친 모양을 내거나, 고칠 데가 없으면 그대로 둔다",
    parameters: {
      type: "object",
      properties: {
        keep: { type: "boolean", description: "고칠 데가 없으면 true 만 낸다. 이때 wear_shape 는 적지 않는다" },
        wear_shape: SHAPE,
        ...(garment(slot) ? { wear_cut: cutField(slot, ". 바꿀 때만 적는다"), wear_deco: decoField(slot, "(바꿀 때만, 남길 것까지 다 적는다)") } : {}),
      },
    },
  },
}) as OpenAiToolSchema;

const SYSTEM = "너는 고양이가 입을 것을 도형 몇 개로 그리는 화가야.";
const HOW = drawingHow("- 자리 설명의 몸 생김새에 맞게, 그 자리에 입었을 때 보일 모습으로 그려. 고양이 몸은 그리지 마.");

/** 칸 밖으로 나간 정도(칸)가 이보다 작으면 셈하지 않는다(경계에 걸친 반올림) */
const SLACK = 0.5;

/**
 * 받은 모양(검사 전)과 검사 뒤 모양을 견줘 고칠 거리를 글로. 빈 배열이면 문제 없음. 순수 함수
 * - 쓸 만한 도형이 없다(점·선뿐이거나 비었다 — 기본 조약돌로 바뀐다)
 * - 도형이 상한(MAX_PARTS)을 넘어 뒤엣것이 버려졌다
 * - 자리가 칸 밖으로 나간 도형이 있다(검사가 칸 안으로 당겼다)
 */
export function wearProblems(raw: unknown, shape: GiftShape): string[] {
  const parts = (raw as { parts?: unknown } | null)?.parts;
  const list = Array.isArray(parts) ? (parts as Record<string, unknown>[]) : [];
  const out: string[] = [];
  if (shape === DEFAULT_SHAPE || !shape.parts.length) out.push("쓸 만한 도형이 없다(점·선만 있거나 비었다)");
  if (list.length > MAX_PARTS) out.push(`도형이 ${list.length}개라 뒤의 ${list.length - MAX_PARTS}개가 버려졌다(${MAX_PARTS}개까지)`);
  const outside = (x: unknown, y: unknown) =>
    (typeof x === "number" && (x < WEAR_GRID.x0 - SLACK || x > WEAR_GRID.x1 + SLACK)) || (typeof y === "number" && (y < WEAR_GRID.y0 - SLACK || y > WEAR_GRID.y1 + SLACK));
  const off = list.filter((p) => p && (outside(p.x, p.y) || (Array.isArray(p.pts) && (p.pts as unknown[]).some((q) => Array.isArray(q) && outside(q[0], q[1]))))).length;
  if (off) out.push(`칸 밖으로 나간 도형 ${off}개를 칸 안으로 당겼다(가로 ${WEAR_GRID.x0}~${WEAR_GRID.x1}, 세로 ${WEAR_GRID.y0}~${WEAR_GRID.y1})`);
  return out;
}

/** 칸(32×32)째로 그린 PNG — 칸 테두리를 같이 그려 그 자리 안 어디에 놓였는지 보이게. 캔버스를 못 쓰는 곳(시험 등)이면 null */
function renderInGrid(shape: GiftShape, size = 256): string | null {
  try {
    const cv = document.createElement("canvas");
    cv.width = cv.height = size;
    const g = cv.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#f4f1ea";
    g.fillRect(0, 0, size, size);
    const u = (size * 0.86) / WEAR_GRID.w, ox = size / 2, oy = size / 2 + (WEAR_GRID.h / 2) * u;
    g.strokeStyle = "#c9c2b4";
    g.setLineDash([4, 3]);
    g.strokeRect(ox + WEAR_GRID.x0 * u, oy + WEAR_GRID.y0 * u, WEAR_GRID.w * u, WEAR_GRID.h * u);
    g.setLineDash([]);
    if (shapeBounds(shape).w > 0) drawShape(g, shape, ox, oy, u, 6);
    return cv.toDataURL("image/png");
  } catch {
    return null;
  }
}

export interface DrawnWear {
  /** 검사를 거친 최종 모양(그 자리의 칸) */
  shape: GiftShape;
  /** 놓이는 자리 — 두 자리를 차지하는 본이면 본을 따른다(윗옷) */
  slot: WearSlot;
  /** 옷 본(윗옷·아랫옷 자리만) */
  wearCut?: WearCut;
  /** 처음 그림(검사 뒤). 안 고쳤으면 shape 와 같은 것 */
  first: GiftShape;
  /** 처음 그림에서 코드가 찾은 고칠 거리(고치기 호출에 같이 갔다) */
  problems: string[];
  /** 상한에 걸려 버려진 도형 수(최종 모양 기준) */
  cut: number;
}

/**
 * 입을 것 하나를 그 자리에 그린다. about 은 산책 보고가 붙인 한두 문장. 못 그리면(답이 없다·쓸 만한 도형이 없다) null.
 * 모델을 두 번 부른다(그리기 + 그림과 검사 결과를 보고 고치기).
 */
export async function drawWear(title: string, slot: WearSlot, about = "", signal?: AbortSignal): Promise<DrawnWear | null> {
  const guide = `${WEAR_LABEL[slot]} 자리:\n${WEAR_GUIDE[slot]}`;
  const turn = await fetchCompletionMessage(
    [
      { role: "system", content: `${SYSTEM} wear_draw 툴로 답해.` },
      { role: "user", content: [`그릴 것: ${title}`, about && `설명: ${about}`, guide, HOW].filter(Boolean).join("\n\n") },
    ],
    { tools: [drawTool(slot)], max_tokens: DRAW_TOKENS },
    undefined,
    signal
  ).catch(() => null);
  const drawn = turn?.toolCalls.find((c) => c.name === "wear_draw")?.params, raw = drawn?.wear_shape;
  if (!raw || typeof raw !== "object") return null;
  const cuts = cutsFor(slot), okCut = (v: unknown): v is WearCut => (cuts as unknown[]).includes(v);
  const first = validateShape(raw), problems = wearProblems(raw, first);
  if (cuts.length && !okCut(drawn?.wear_cut)) problems.push(`본(wear_cut)이 없거나 ${WEAR_LABEL[slot]} 자리에 안 맞는다 — ${cuts.join("·")} 중 하나`);
  let fixedCut: unknown, deco = cuts.length ? validDeco(drawn?.wear_deco) : null;
  let fixedRaw: unknown = null;
  const url = signal?.aborted ? null : renderInGrid(first);
  if (url) {
    const fix = await fetchCompletionMessage(
      [
        { role: "system", content: `${SYSTEM} wear_fix 툴로 답해.` },
        {
          role: "user",
          content: [
            { type: "text", text:
              `네가 '${title}'(으)로 ${WEAR_LABEL[slot]} 자리에 그린 그림이야. 점선이 그 자리의 칸이다. 그 자리에 입었을 때 바로 '${title}'인 걸 ` +
              "알아볼까? 알아보기 어렵거나 자리 설명과 안 맞는 데가 있으면 고쳐 wear_shape 를 다시 내. 이미 잘 맞으면 keep 만 true 로 내.\n\n" +
              (problems.length ? `앱이 검사하다 고친 것:\n${problems.map((p) => `- ${p}`).join("\n")}\n\n` : "") +
              `지금 모양: ${JSON.stringify({ parts: first.parts })}${okCut(drawn?.wear_cut) ? `\n지금 본: ${drawn!.wear_cut}` : ""}${deco ? `\n지금 장식(그림에는 안 보인다): ${JSON.stringify(deco)}` : ""}\n\n${guide}` },
            { type: "image_url", image_url: { url } },
          ],
        },
      ],
      { tools: [fixTool(slot)], max_tokens: DRAW_TOKENS },
      undefined,
      signal
    ).catch(() => null);
    const f = fix?.toolCalls.find((c) => c.name === "wear_fix")?.params;
    if (f && f.keep !== true && f.wear_shape && typeof f.wear_shape === "object") fixedRaw = f.wear_shape;
    fixedCut = f?.wear_cut;
    if (cuts.length && f && f.keep !== true && f.wear_deco && typeof f.wear_deco === "object") deco = validDeco(f.wear_deco);
  }
  // 고친 것이 쓸 만하면 그것, 아니면 처음 것. 둘 다 쓸 만한 도형이 없으면 못 그린 것
  const fixed = fixedRaw ? validateShape(fixedRaw) : null;
  const usable = (s: GiftShape | null) => !!s && s !== DEFAULT_SHAPE && s.parts.length > 0;
  const base = usable(fixed) ? fixed! : usable(first) ? first : null;
  if (!base) return null;
  const shape = deco ? { ...base, deco } : base;
  // 본: 고치기에서 고른 것 → 처음 것 → 그 자리의 기본 본. 놓이는 자리는 본을 따른다
  const cut = cuts.length ? (okCut(fixedCut) ? fixedCut : okCut(drawn?.wear_cut) ? drawn.wear_cut : (cutOf(undefined, slot) as WearCut)) : undefined;
  return {
    shape, first, problems, cut: partsCut(`입을 것 '${title}'`, base === fixed ? fixedRaw : raw),
    slot: cut ? (WEAR_CUT_SLOTS[cut][0] as WearSlot) : slot, ...(cut ? { wearCut: cut } : {}),
  };
}
