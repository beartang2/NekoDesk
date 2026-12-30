import { coatColors, type FurColors } from "../engine/coat-colors";
import { eyeShapeOf } from "../engine/eye-shape";
import type { NekoAppearance } from "../engine/neko-engine";

/** 지금 모습을 한 줄로: "크림 · 줄무늬 · 노란 눈 · 단모 · 보통 체형" */
const COAT_NAME: Record<NekoAppearance["coat"], string> = { black: "까망", cheese: "치즈", gray: "회색", cream: "크림", white: "하양", custom: "직접 고른 색" };
const PATTERN_NAME = { white: "흰 반점", calico: "삼색", tabby: "줄무늬", point: "포인트" } as const;
const EYE_NAME = { yellow: "노란", white: "하얀", green: "연두", blue: "파란", custom: "직접 고른 색" } as const;
/** 동그란 눈은 처음 모양이라 말하지 않는다 */
const EYE_SHAPE_NAME = { round: "", up: "올라간 ", chic: "시크한 " } as const;
const FUR_NAME = { short: "단모", medium: "중모", long: "장모" } as const;
const BUILD_NAME = { slim: "날씬", normal: "보통 체형", chubby: "통통" } as const;

/** 무늬 이름. 삼색에 다른 한 색을 골랐으면 그 색도(자동이면 그대로) */
const patternName = (a: NekoAppearance, p: NekoAppearance["patterns"][number]) =>
  p === "calico" && a.alt && a.alt !== "auto" ? `${PATTERN_NAME[p]}(${a.alt === "custom" ? "고른 색" : COAT_NAME[a.alt]})` : PATTERN_NAME[p];

export function summarizeAppearance(a: NekoAppearance): string {
  return [COAT_NAME[a.coat], ...a.patterns.map((p) => patternName(a, p)), `${EYE_SHAPE_NAME[eyeShapeOf(a)]}${EYE_NAME[a.eye]} 눈`, FUR_NAME[a.fur], BUILD_NAME[a.build]].join(" · ");
}

/** 털 색 견본(직접 고른 색이면 그 색) */
export const COAT_SWATCH: Record<Exclude<NekoAppearance["coat"], "custom">, string> = {
  black: "#161418", cheese: "#e2984a", gray: "#8f8b98", cream: "#ead2ac", white: "#f2efe9",
};
export const coatSwatch = (a: NekoAppearance) => (a.coat === "custom" ? a.color : COAT_SWATCH[a.coat]);

const fur = (f: FurColors, name: string) => [`${name} ${f.body}`, f.tip && `끝(귀·얼굴·발·꼬리) ${f.tip}`, f.stripe && `줄 ${f.stripe}`].filter(Boolean).join(", ");
/** 엔진이 칠하는 색값 한 줄: "몸 #e3d7f5, 줄 #80778d, 눈 #f2cd3a, 눈동자 #141216" */
export function colorsText(a: NekoAppearance): string {
  const c = coatColors(a);
  return [fur(c, "몸"), c.alt && fur(c.alt, "다른 얼룩"), c.white && `흰 털 ${c.white}`, `눈 ${c.eye}`, `눈동자 ${c.pupil}`].filter(Boolean).join(", ");
}

const EAR = { pointy: "뾰족한 귀", round: "짧고 뭉툭한 귀", fold: "접힌 귀" } as const;
const TAIL = { long: "평범한 꼬리", fluffy: "복슬 꼬리", bob: "짧은 꼬리" } as const;
const LEGS = { short: "짧은 다리", normal: "평범한 다리", long: "긴 다리" } as const;
/** 글로 쓴 모습(그림을 못 볼 때): 꾸미기에서 고른 것 전부와 색값 */
const PIXEL_SIZE = { small: "작은 도트", normal: "기본 크기 도트", large: "큰 도트" } as const;
/** 픽셀 모드가 켜져 있으면 그 사실 한 마디(네코가 제 모습을 알게 — 사용자 2026-12-19). 꺼져 있으면 빈 글 */
export const pixelText = (a: NekoAppearance) => (a.pixel ? `지금은 픽셀 모드라 도트 그림으로 보인다(${PIXEL_SIZE[a.pixelSize ?? "normal"]})` : "");
export const lookText = (a: NekoAppearance) =>
  [`${summarizeAppearance(a)} · ${EAR[a.ear]} · ${TAIL[a.tail]} · ${LEGS[a.legs]} · 말랑함 ${Math.round(a.soft * 100)}/100`, pixelText(a), `색값: ${colorsText(a)}`].filter(Boolean).join(" · ");
