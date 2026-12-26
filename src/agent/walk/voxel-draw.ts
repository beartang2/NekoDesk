import { fetchCompletionMessage } from "../llm-client";
import type { OpenAiToolSchema } from "../types";
import type { GiftShape } from "../../neko/engine/gift-shape";
import { DEFAULT_VOXEL, VOXEL_SHAPE_SCHEMA, validateVoxel, type VoxelShape } from "../../neko/voxel/voxel-shape";
import { cellOf, chunksOf, type PropKind } from "../../neko/voxel/voxel-prop";
import { sideView, type Side } from "../../neko/voxel/voxel-views";

/**
 * 물건을 입체로 그리기(docs/neko-voxel/engine.md): 이름·설명을 읽고 입체 형식(VoxelShape)으로 적게 한다. 이미 있는 2D 선물이면 그 도형도 보여 줘 색과
 * 특징을 잇는다. 그린 뒤 앞·오른쪽·뒤·위에서 본 그림을 보여 주고 한 번 고치게 한다 — 앞에서만 그럴듯하고 위·뒤가 틀린 것을 여기서 잡는다
 * (사용자 2026-12-24). 예시 물건은 주지 않는다(편향). 부르는 곳은 개발자 칸의 시험(NekoDevVoxel)과 쉴 때 다시 만들기(agent/mind/voxel-redo).
 */
const how = (kind: PropKind) => [
  "그리는 법:",
  "- 귀엽고 깔끔하게 추상화해. 몸통은 반듯하고 통통한 큰 덩어리 하나로 줄이고, 무엇인지 알아보게 하는 특징만 한두 블록 크기로 얹어. 자잘한 장식은 빼.",
  "- 실제 물건을 손에 들고 돌려 본다고 생각해. 앞·옆·뒤·위가 어떻게 생겼는지 먼저 정해. 그림 한 장을 앞뒤로 찍어낸 판이 되면 안 된다.",
  "- 둥근 물건은 앞뒤로도 둥글게(ball 의 rx 와 rz 를 비슷하게). 납작한 물건만 납작하게.",
  "- 속이 빈 물건은 cut 으로 실제로 파내. 담는 물건은 위에서 보면 뚫려 있고, 구멍이 있는 것은 반대쪽이 보여야 한다. 담긴 것이 있으면 파낸 뒤에 넣어.",
  "- 얼굴·글씨 자리·문·손잡이처럼 한쪽에만 있는 것은 그쪽에만 붙여(앞이 z 양수). 겉에 붙이는 것은 몸통 겉면에서 한 블록 나오게.",
  `- 큰 덩어리부터 적고 특징을 얹어. 블록 한 변이 ${Math.round(cellOf(kind) * 10) / 10}칸이라 그보다 작은 것은 한 블록이 된다. 크기와 자리를 그 배수로 맞추고, 벽과 막대는 한 블록, 떨어져 보여야 할 것 사이도 한 블록은 비워. 색은 두세 가지만.`,
  "- 재질이 뚜렷한 덩어리에는 m 을 적어. 무늬는 앱이 입히니 도형으로 그리지 마.",
  `- ${kind === "gift" ? "긴 쪽이 20~28칸" : "고양이가 쓰는 가구야. 고양이 키가 12칸, 몸길이가 14칸쯤이니 거기에 맞는 크기로(긴 쪽이 대개 8~24칸)"}, 맨 아래가 바닥(y=0)에 닿게. 바닥·배경은 그리지 마.`,
].join("\n");
const SYSTEM = "너는 물건을 블록으로 쌓는 조각가야. voxel_draw 툴로 답해.";
const tool = (name: string, description: string, keep: boolean) => ({ type: "function", function: { name, description, parameters: { type: "object", properties: { ...(keep ? { keep: { type: "boolean", description: "이미 어느 쪽에서 봐도 맞으면 true" } } : {}), voxel_shape: VOXEL_SHAPE_SCHEMA }, required: keep ? [] : ["voxel_shape"] } } }) as OpenAiToolSchema;
const DRAW = tool("voxel_draw", "물건을 블록 모양으로 그린다", false), FIX = tool("voxel_fix", "블록 모양을 고친다", true);
/** 도형 24개 안팎과 생각 몫(gift-draw DRAW_TOKENS 와 같은 까닭) */
const TOKENS = 8000;

const SIDES: [Side, string][] = [["front", "앞"], ["right", "오른쪽"], ["back", "뒤"], ["top", "위"]];
/** 네 쪽에서 본 그림 한 장. 캔버스를 못 쓰는 곳(테스트 등)이면 null */
export function renderSides(shape: VoxelShape, kind: PropKind = "gift", px = 256): string | null {
  try {
    const cv = document.createElement("canvas"), g = cv.getContext("2d"); if (!g) return null;
    cv.width = cv.height = px * 2; g.fillStyle = "#f4f1ea"; g.fillRect(0, 0, cv.width, cv.height);
    const chunks = chunksOf(shape, kind);
    SIDES.forEach(([side, name], q) => {
      const v = sideView(chunks, side), u = (px * 0.8) / Math.max(1, v.w, v.h), ox = (q % 2) * px + (px - v.w * u) / 2, oy = Math.floor(q / 2) * px + (px - v.h * u) / 2 + 8;
      v.rows.forEach((row, y) => row.forEach((c, x) => { if (!c) return; const k = 1 - c[3] * 0.4; g.fillStyle = `rgb(${c.slice(0, 3).map((n) => Math.round(n * k))})`; g.fillRect(ox + x * u, oy + y * u, u + 0.6, u + 0.6); }));
      g.fillStyle = "#3a2c34"; g.font = "bold 15px sans-serif"; g.fillText(name, (q % 2) * px + 8, Math.floor(q / 2) * px + 18);
    });
    return cv.toDataURL("image/png");
  } catch { return null; }
}

export interface DrawnVoxel { shape: VoxelShape; /** 고치기 전. 안 고쳤으면 shape 와 같은 것 */ first: VoxelShape }
export interface DrawOptions { /** 지금 있는 2D 그림 */ was?: GiftShape; /** 크기 기준. 기본은 선물 */ kind?: PropKind; signal?: AbortSignal; /** 어디까지 왔는지, 못 했으면 까닭(시험 칸이 보여 준다) */ say?: (text: string) => void }
/** 못 그리면 null(부르는 쪽이 voxel-form 의 어림으로 둔다) */
export async function drawVoxel(title: string, about = "", { was, kind = "gift", signal, say }: DrawOptions = {}): Promise<DrawnVoxel | null> {
  const failed = (what: string) => (e: unknown) => { say?.(`${what}: ${e instanceof Error ? e.message : String(e)}`); return null; };
  const old = was && `전에 옆에서 본 그림으로 그린 것(위가 음수인 평면 도형). 색과 알아보게 하는 특징은 잇고, 안 보이는 쪽은 실제 물건대로 정해.${was.parts.some((p) => p.mv) ? " mv 가 적힌 도형은 움직이는 부분이야 — 그 부분은 새 도형에도 mv 와 축을 적어 계속 움직이게 해." : ""}\n${JSON.stringify({ parts: was.parts, ...(was.glow ? { glow: was.glow } : {}) })}`;
  say?.("블록으로 쌓는 중");
  const turn = await fetchCompletionMessage([{ role: "system", content: SYSTEM }, { role: "user", content: [`그릴 물건: ${title}`, about && `설명: ${about}`, old, how(kind)].filter(Boolean).join("\n\n") }], { tools: [DRAW], max_tokens: TOKENS }, undefined, signal).catch(failed("모델이 답하지 못했어요"));
  const raw = turn?.toolCalls.find((c) => c.name === "voxel_draw")?.params["voxel_shape"], first = validateVoxel(raw);
  if (first === DEFAULT_VOXEL) { if (turn) say?.(raw ? "모델이 낸 도형 가운데 쓸 수 있는 것이 없어요" : "모델이 도형을 내지 않았어요"); return null; }
  const url = signal?.aborted ? null : renderSides(first, kind);
  if (!url) return { shape: first, first };
  say?.("네 쪽에서 보고 고치는 중");
  const fix = await fetchCompletionMessage([{ role: "system", content: "너는 물건을 블록으로 쌓는 조각가야. voxel_fix 툴로 답해." }, { role: "user", content: [
    { type: "text", text: `네가 '${title}'(으)로 쌓은 것을 앞·오른쪽·뒤·위에서 본 그림이야. 네 쪽 모두 실제 '${title}'처럼 보이는지 봐: 둥근 것이 납작하지 않은지, 뚫려야 할 데가 뚫렸는지, 한쪽에만 있어야 할 것이 반대쪽에도 있지 않은지. 틀린 데가 있으면 고쳐 voxel_shape 전부를 다시 내고, 다 맞으면 keep 만 true 로 내.\n\n지금: ${JSON.stringify(first)}\n\n${how(kind)}` },
    { type: "image_url", image_url: { url } }] }], { tools: [FIX], max_tokens: TOKENS }, undefined, signal).catch(failed("처음 그림 그대로예요. 보고 고치지 못했어요"));
  const p = fix?.toolCalls.find((c) => c.name === "voxel_fix")?.params, next = p && p["keep"] !== true && p["voxel_shape"] ? validateVoxel(p["voxel_shape"]) : DEFAULT_VOXEL;
  return { first, shape: next === DEFAULT_VOXEL ? first : next };
}
