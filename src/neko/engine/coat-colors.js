// @ts-nocheck
/**
 * 털·눈 색. 엔진(neko-engine.js)이 칠할 때 쓰는 값 그대로라, 네코가 제 모습을 그릴 때 보는 색값(coatColors)도 여기서 낸다 —
 * 그림을 보고 눈대중으로 뽑으면 어긋난다
 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** [r, g, b] → [색상(0~360°), 채도(0~1), 명도(0~1)] */
export function hueSatOf(rgb) {
  const [r, g, b] = rgb.map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, sat, l];
}
/** 털색에 맞는 마법 모자의 색(2D·복셀이 같이 쓴다): 털 색상을 보라 쪽으로 돌리고, 밝은 털엔 짙게 어두운 털엔 옅게. 무채색 털은 보라. warm = 노란 털 */
export function wizardTone(rgb) {
  const [h, sat, l] = hueSatOf(rgb), toward = ((268 - h + 540) % 360) - 180, plain = sat < 0.12 || l > 0.9 || l < 0.12;
  return { hue: Math.round(plain ? 268 : (h + Math.max(-100, Math.min(100, toward)) + 360) % 360), light: l > 0.55 ? 52 : 70, warm: sat > 0.3 && h > 28 && h < 72 };
}
export const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toHex = (c) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");

/** 눈동자 */
export const INK = "#141216";
/** 흰 털(흰 반점·삼색) */
export const WHITE = [247, 243, 236];

// 털 색: body = 기본 털, light = 털 위 수염, alt = 삼색일 때 다른 한 색(다른 X 염색체가 켜진 클론),
// tabby = 줄무늬일 때 바탕·줄 색, point = 포인트일 때 몸(옅음)·끝(진함) 색
export const COATS = {
  black: { name: "까망", body: "#161418", light: "#ebe6ef", alt: "cheese", tabby: ["#8a7a6c", "#2e2624"], point: { body: "#efe6da", pt: "#3e2f2a" } },
  cheese: { name: "치즈", body: "#e2984a", light: "#fff4e6", alt: "black", tabby: ["#eeb06c", "#c46e2c"], point: { body: "#f7eee2", pt: "#d98a45" } },
  gray: { name: "회색", body: "#8f8b98", light: "#f8f6fb", alt: "cream", tabby: ["#aeaab6", "#66626f"], point: { body: "#ecebf0", pt: "#6c7290" } },
  cream: { name: "크림", body: "#ead2ac", light: "#fffaf2", alt: "gray", tabby: ["#f2dfbf", "#d2a873"], point: { body: "#f8f1e6", pt: "#d3ab7e" } },
  // 앱에서 더함: 예전 '화이트' 고양이를 옮겨 오려고(흰 반점 무늬와는 별개로 온몸이 흰 털)
  white: { name: "하양", body: "#f2efe9", light: "#ffffff", alt: "cheese", tabby: ["#f5f2ec", "#cdc4b8"], point: { body: "#f7f5f1", pt: "#b8aea4" } },
};
export const EYES = {
  yellow: { name: "노랑", c: "#f2cd3a" },
  white: { name: "하양", c: "#f4f0e8" },
  green: { name: "연두", c: "#c1dc62" },
  blue: { name: "파랑", c: "#8ec5ec" },
};
/**
 * 이 외형의 눈(홍채) 색 묶음(사용자 지시 2026-12-18: 눈 색도 기본 넷 + 직접 고르기). eye === "custom" 이고 eyeColor 가 #rrggbb 면 그 색, 아니면 기본 넷 중 하나,
 * 모르는 값·망가진 색은 노랑(기본). 엔진(cat.eye)·coatColors·칩 미리보기가 다 이 하나로 읽는다 — 홍채색은 .c 로만
 */
export const eyeOf = (a) => (a.eye === "custom" && /^#[0-9a-f]{6}$/i.test(a.eyeColor || "") ? { name: "직접", c: a.eyeColor.toLowerCase() } : EYES[a.eye] || EYES.yellow);

/**
 * 직접 고른 털 색(RGB 한 가지)으로 털 색 묶음을 만든다: 줄무늬 바탕은 조금 밝게·줄은 진하게,
 * 포인트는 옅은 몸색·진한 끝색, 삼색의 다른 한 색은 밝은 털이면 까망·어두운 털이면 치즈.
 */
export function customCoat(hex) {
  const ok = /^#[0-9a-f]{6}$/i.test(hex || "");
  const b = hex2rgb(ok ? hex : "#c8a27a"), W = [255, 255, 255], K = [0, 0, 0];
  const lum = (0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2]) / 255;
  return {
    name: "직접 고른 색", body: toHex(b), light: toHex(mixc(b, W, 0.85)), alt: lum < 0.4 ? "cheese" : "black",
    tabby: [toHex(mixc(b, W, 0.2)), toHex(mixc(b, K, 0.42))],
    point: { body: toHex(mixc(b, [250, 246, 240], 0.8)), pt: toHex(mixc(b, K, 0.12)) },
  };
}
/**
 * 외형의 털 색 묶음. altCoat = 삼색의 다른 한 색 묶음: 고른 기본 털(alt) · 직접 고른 색(alt "custom" + altColor — 줄무늬·포인트도 그
 * 색에서 만든다) · 자동("auto"·없음·모르는 값 — 털 색마다 정한 짝 co.alt)
 */
export const coatOf = (a) => {
  const co = a.coat === "custom" ? customCoat(a.color) : COATS[a.coat] || COATS.black;
  return { ...co, altCoat: a.alt === "custom" ? customCoat(a.altColor) : COATS[a.alt] || COATS[co.alt] };
};
/** 삼색의 다른 한 색(무늬 없는 몸 색) — 무늬 아이콘 */
export const altBody = (a) => coatOf(a).altCoat.body;

/** 한 클론의 색(엔진 generateCoat 의 one 과 같은 규칙): 몸 바탕, 줄무늬의 줄, 포인트의 끝(귀·얼굴·발·꼬리)과 그 줄 */
function fur(co, tab, pnt) {
  if (pnt) return { body: co.point.body, tip: tab ? toHex(mixc(hex2rgb(co.point.body), hex2rgb(co.point.pt), 0.5)) : co.point.pt, ...(tab ? { stripe: co.point.pt } : {}) };
  return tab ? { body: co.tabby[0], stripe: co.tabby[1] } : { body: co.body };
}
/** 이 외형을 그릴 때 엔진이 쓰는 색. alt = 삼색의 다른 한 색, white = 흰 털 */
export function coatColors(a) {
  const P = new Set(a.patterns || []), tab = P.has("tabby"), pnt = P.has("point"), cal = P.has("calico"), co = coatOf(a);
  return {
    ...fur(co, tab, pnt),
    ...(cal ? { alt: fur(co.altCoat, tab, pnt) } : {}),
    ...(cal || P.has("white") ? { white: toHex(WHITE) } : {}),
    eye: eyeOf(a).c, pupil: INK,
  };
}
