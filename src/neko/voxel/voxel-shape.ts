/**
 * 복셀 그림의 데이터 형식(docs/neko-voxel/engine.md). 2D 의 GiftShape 처럼 도형 몇 개로 적고, 블록으로 쌓는 것은 엔진이 한다 — 네코·가구·선물이
 * 같은 형식, 같은 규칙을 지난다. 그림체(색·블록 크기·모서리·빛)는 여기와 voxel-mesh·voxel-gl 이 정하고, 그리는 쪽(모델)은 모양만 정한다.
 *
 * 자리: 가운데 x = 0(왼쪽이 음수), 바닥 y = 0(위가 양수), 가운데 z = 0(앞이 양수). 칸은 2D 와 같은 32칸.
 */
import { GIFT_COLORS, MATERIALS, MOVES, type GiftColor, type GiftMaterial, type GiftMove } from "../engine/gift-shape";

export type VoxelBase = {
  x: number; y: number; z: number; c: GiftColor;
  /** 좌우에 하나 더(x 를 뒤집은 자리) */
  mirror?: true;
  /** 앞의 도형들에서 이 모양만큼 파낸다(색은 안 쓴다) */
  cut?: true;
  /** 비침 0.2~0.9. 없으면 안 비친다 */
  a?: number;
  /** 재질(2D 그림과 같은 여섯) */
  m?: GiftMaterial;
  /** 움직임과 그 축. spin 은 앞에서 볼 때 돌기(축 z), turn 은 위에서 볼 때 돌기(축 y) */
  mv?: VoxelMove; ax?: number; ay?: number; az?: number;
};
export type VoxelMove = GiftMove | "turn";
/** x·y·z = 도형 가운데 */
export type VoxelPart = VoxelBase & (
  | { t: "box"; w: number; h: number; d: number; /** 모서리 둥글기. 없으면 엔진이 정한다 */ rad?: number }
  | { t: "ball"; rx: number; ry: number; rz: number }
  | { t: "tube"; r: number; len: number; axis: "x" | "y" | "z"; /** 안쪽을 비운 반지름(고리·컵) */ hole?: number }
  | { t: "cone"; r: number; /** 위쪽 반지름 */ r2: number; h: number }
  | { t: "bar"; x2: number; y2: number; z2: number; r: number }
);
export interface VoxelShape { v: 1; parts: VoxelPart[]; /** 스스로 빛나는 물건의 빛 색. 이 색(과 그 밝은·어두운 쪽)으로 칠한 도형이 빛난다 */ glow?: GiftColor }

export const VOXEL_KINDS = ["box", "ball", "tube", "cone", "bar"] as const;
export const VOXEL_MOVES: VoxelMove[] = [...MOVES, "turn"];
export const MAX_VOXEL_PARTS = 40;
const HALF = 16, TOP = 32;

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const color = (v: unknown): GiftColor => ((GIFT_COLORS as string[]).includes(v as string) ? (v as GiftColor) : "gray");

/** 못 알아볼 값만 왔을 때의 조약돌 */
export const DEFAULT_VOXEL: VoxelShape = Object.freeze({ v: 1 as const, parts: [{ t: "ball" as const, x: 0, y: 5, z: 0, rx: 8, ry: 5, rz: 6, c: "gray" as const }] });

/** 모델이 적은 값을 그릴 수 있는 꼴로: 모르는 도형·칸은 버리고 숫자는 범위 안으로. 쌓을 도형이 없으면 조약돌 */
export function validateVoxel(raw: unknown): VoxelShape {
  const r = (raw ?? {}) as Record<string, unknown>, list = Array.isArray(r["parts"]) ? (r["parts"] as unknown[]) : [], parts: VoxelPart[] = [];
  for (const item of list) {
    if (parts.length >= MAX_VOXEL_PARTS) break;
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const at: VoxelBase = { x: num(p["x"], -HALF, HALF, 0), y: num(p["y"], 0, TOP, HALF / 2), z: num(p["z"], -HALF, HALF, 0), c: color(p["c"]) };
    if (p["mirror"] === true) at.mirror = true;
    if (p["cut"] === true) at.cut = true;
    if (typeof p["a"] === "number" && p["a"] <= 0.9) at.a = num(p["a"], 0.2, 0.9, 0.9);
    if (!at.cut && (MATERIALS as unknown[]).includes(p["m"])) at.m = p["m"] as GiftMaterial;
    if (!at.cut && (VOXEL_MOVES as unknown[]).includes(p["mv"])) {
      at.mv = p["mv"] as VoxelMove;
      if (typeof p["ax"] === "number") at.ax = num(p["ax"], -HALF, HALF, 0);
      if (typeof p["ay"] === "number") at.ay = num(p["ay"], 0, TOP, 0);
      if (typeof p["az"] === "number") at.az = num(p["az"], -HALF, HALF, 0);
    }
    const size = (k: string, d: number) => num(p[k], 0.5, TOP, d), rad = (k: string, d: number) => num(p[k], 0.4, HALF, d);
    if (p["t"] === "box") parts.push({ ...at, t: "box", w: size("w", 8), h: size("h", 8), d: size("d", 8), ...(typeof p["rad"] === "number" ? { rad: num(p["rad"], 0, HALF, 0) } : {}) });
    else if (p["t"] === "ball") parts.push({ ...at, t: "ball", rx: rad("rx", 4), ry: rad("ry", 4), rz: rad("rz", 4) });
    else if (p["t"] === "tube") { const hole = num(p["hole"], 0, HALF, 0), q = rad("r", 3); parts.push({ ...at, t: "tube", r: q, len: size("len", 6), axis: p["axis"] === "x" || p["axis"] === "z" ? p["axis"] : "y", ...(hole > 0 && hole < q ? { hole } : {}) }); }
    else if (p["t"] === "cone") parts.push({ ...at, t: "cone", r: rad("r", 4), r2: num(p["r2"], 0, HALF, 0), h: size("h", 6) });
    else if (p["t"] === "bar") parts.push({ ...at, t: "bar", x2: num(p["x2"], -HALF, HALF, at.x), y2: num(p["y2"], 0, TOP, at.y), z2: num(p["z2"], -HALF, HALF, at.z), r: num(p["r"], 0.3, 4, 0.6) });
  }
  if (!parts.some((p) => !p.cut)) return DEFAULT_VOXEL;
  const glow = r["glow"];
  return { v: 1, parts, ...((GIFT_COLORS as unknown[]).includes(glow) ? { glow: glow as GiftColor } : {}) };
}

const N = (description: string) => ({ type: "number", description });
/** 모델에게 줄 도구 스키마. 아직 어디에도 잇지 않았다(선물·가구를 복셀로 그리게 할 때 쓴다) */
export const VOXEL_SHAPE_SCHEMA = {
  type: "object",
  description: "블록으로 쌓을 입체 모양. 가운데 x=0·z=0, 바닥 y=0(위가 양수), 앞이 z 양수. 좌우·앞뒤 ±16, 높이 32까지. 도형 4~24개. 뒤에 적은 것이 겹친 자리를 차지한다. 모서리 둥글기·빛·그늘은 앱이 입힌다",
  properties: {
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          t: { type: "string", enum: [...VOXEL_KINDS], description: "box 상자, ball 타원 공, tube 원기둥(hole 이 있으면 고리), cone 원뿔, bar 두 점을 잇는 막대" },
          x: N("가운데(bar 는 한쪽 끝)"), y: N("가운데 높이"), z: N("가운데 앞뒤"),
          w: N("box 폭"), h: N("box·cone 높이"), d: N("box 앞뒤 두께"), rad: N("box 모서리 둥글기"),
          rx: N("ball 반지름"), ry: N("ball 반지름"), rz: N("ball 반지름"),
          r: N("tube·cone 아래·bar 반지름"), r2: N("cone 위 반지름"), len: N("tube 길이"), hole: N("tube 안쪽 빈 반지름"), axis: { type: "string", enum: ["x", "y", "z"], description: "tube 가 뻗은 쪽" },
          x2: N("bar 다른 끝"), y2: N("bar 다른 끝"), z2: N("bar 다른 끝"),
          c: { type: "string", enum: GIFT_COLORS, description: "색" },
          mirror: { type: "boolean", description: "좌우에 하나 더" }, cut: { type: "boolean", description: "앞의 도형에서 이만큼 파낸다" }, a: N("비침 0.2~0.9. 비치는 것만"),
          m: { type: "string", enum: MATERIALS, description: "재질. shiny 윤기·glass 유리(비친다)·metal 쇠·cloth 천·wood 나무·fur 털. 재질이 뚜렷한 도형에만" },
          mv: { type: "string", enum: VOXEL_MOVES, description: "움직이는 도형만. 평소엔 가만히 있다가 건드리면 움직인다. spin 앞에서 볼 때 돌기·turn 위에서 볼 때 돌기·swing 축에 매달려 좌우로 흔들리기·bob 위아래로 살짝" }, ax: N("움직임 축"), ay: N("움직임 축"), az: N("움직임 축"),
        },
        required: ["t", "x", "y", "z", "c"],
      },
    },
    glow: { type: "string", enum: GIFT_COLORS, description: "스스로 빛나는 물건일 때만" },
  },
  required: ["parts"],
};
