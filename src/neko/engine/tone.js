/**
 * 뒤 바탕 밝기에 맞추는 색(사용자 2026-12-16). 밝기 0~1 은 화면 흑백(capture.rs — sRGB 로 눌린 회색) 잣대다. CaptureOverlay(커서 발바닥)와
 * 네코 엔진(소품 포인트 색·아우라)이 같은 기준(BRIGHT·HYSTERESIS)을 쓴다. 순수 함수
 */
import { hex2rgb, mixc } from "./coat-colors.js";

/** 바탕이 '밝다'로 보는 밝기. 0.55 였을 땐 캡처 막 아래에서 거의 흰 화면에서만 바뀌었고 적당히 밝은 화면에선 밝은 발바닥이 묻혔다 */
export const BRIGHT = 0.42;
/** 기준 둘레의 여유 폭: 지금 판정을 바꾸려면 기준을 이만큼 넘어야 한다 — 기준 언저리 바탕에서 깜빡이지 않게 */
export const HYSTERESIS = 0.04;
/** 바탕이 밝은 쪽인가. prev(지난 판정)가 있으면 여유 폭을 둔다 */
export const isBright = (v, prev) => v > BRIGHT + (prev === undefined ? 0 : prev ? -HYSTERESIS : HYSTERESIS);

/** sRGB 한 칸(0~1) ↔ 선형 */
export const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toGray = (y) => (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055);
const lumRgb = (c) => 0.2126 * toLinear(c[0] / 255) + 0.7152 * toLinear(c[1] / 255) + 0.0722 * toLinear(c[2] / 255);
/** #rrggbb 의 상대 휘도(WCAG) */
export const luminance = (hex) => lumRgb(hex2rgb(hex));
/** 대비 비(WCAG) */
export const contrast = (y1, y2) => (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
/** 포인트 색이 바탕과 갈려 보이는 최소 대비 — nekoRim 의 '바탕에 묻힌다' 기준 */
export const MIN_CONTRAST = 1.25;
/** 아주 밝은 바탕: 소품의 큰 면(상자)은 고른 색보다 더 옅게 칠해 1.25 로는 묻혔다 */
export const LIGHT_CONTRAST = 1.5;
/** 아주 어두운 바탕: 짙은 칠(망토·멜빵)·가는 음표는 1.5 로도 흐렸다(값 셋 다 캡처로 맞춤) */
export const DARK_CONTRAST = 2;

/**
 * 고른 색(hex)을 그 바탕에서 쓸 색으로: 이미 갈리면 그대로, 아니면 밝은 바탕에선 어둡게·어두운 바탕에선 밝게 5% 씩 섞어 갈리는 첫 단에서
 * 멈춘다(경계가 보일 만큼만 — 사용자: "살짝만 어두워지면 되거든"). gray: 바탕 밝기 0~1, bright: 바탕이 밝은 쪽인가
 */
export function visibleAccent(hex, gray, bright) {
  const bg = toLinear(gray), need = bg > 0.5 ? LIGHT_CONTRAST : bg < 0.05 ? DARK_CONTRAST : MIN_CONTRAST, from = hex2rgb(hex), to = bright ? [0, 0, 0] : [255, 255, 255];
  let c = from;
  for (let i = 1; i <= 20 && contrast(lumRgb(c), bg) < need; i++) c = mixc(from, to, i / 20);
  return "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}
