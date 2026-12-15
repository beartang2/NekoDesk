import { useEffect, useState } from "react";
import { coatColors, type CoatColors } from "./engine/coat-colors";
import type { NekoAppearance } from "./engine/neko-engine";

/**
 * 앱 바탕 위에 투명하게 그린 네코(부팅 화면·초상)가 바탕에 묻히지 않게 하는 옅은 테두리(림 라이트)
 * (사용자 2026-12-15: 까망 네코로 다크 모드 부팅하면 안 보인다).
 *
 * 바탕색은 늘 모드를 따른다(App.css --bg-base). 털 색을 면적 몫으로 나눠, 바탕과 대비가 넉넉한 털이 절반이 안 되면 켠다:
 * 어두운 바탕엔 밝은 테두리, 밝은 바탕엔 어두운 테두리. 대비가 넉넉한 털은 지금과 똑같이(테두리 없음).
 */

/** 이 대비(WCAG 대비 비) 아래면 바탕에 묻힌다: 까망·다크 1.05, 하양·라이트 1.02, 크림·라이트 1.30 */
export const LOW_CONTRAST = 1.25;

/** #rrggbb 의 상대 휘도(WCAG) */
export function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export const contrast = (y1: number, y2: number) => (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);

/** 털 색을 면적 몫으로: 포인트는 끝(귀·얼굴·발·꼬리 — 실루엣 가장자리)이 넷 중 둘쯤, 줄무늬는 줄이 셋 중 하나쯤, 흰 반점·삼색의 흰 털 */
export function furShares(c: CoatColors): [string, number][] {
  const out: [string, number][] = [];
  const add = (f: { body: string; stripe?: string; tip?: string }, w: number) => {
    if (f.tip) out.push([f.body, w * 0.6], [f.tip, w * 0.4]);
    else if (f.stripe) out.push([f.body, w * 0.65], [f.stripe, w * 0.35]);
    else out.push([f.body, w]);
  };
  if (c.alt) { add(c, 0.35); add(c.alt, 0.3); out.push([c.white ?? "#f7f3ec", 0.35]); }
  else if (c.white) { add(c, 0.7); out.push([c.white, 0.3]); }
  else add(c, 1);
  return out;
}

/** 테두리 쪽: 바탕(휘도 bgY)과 대비가 넉넉한 털이 절반이 안 되면 "light"(밝은 테두리 — 어두운 바탕)·"dark", 아니면 null */
export function rimFor(c: CoatColors, bgY: number): "light" | "dark" | null {
  const seen = furShares(c).reduce((s, [hex, w]) => s + (contrast(luminance(hex), bgY) >= LOW_CONTRAST ? w : 0), 0);
  if (seen >= 0.5) return null;
  return bgY < 0.18 ? "light" : "dark";
}

/**
 * 방·거실·폰 무대의 아우라 세기(0..1 — 엔진 setAura): 털 몫마다 벽과의 대비로 '보이는 정도'(대비 1.15 → 0, 1.8 → 1)를 재서 더한 것이
 * 0.75 넘으면 0(잘 보인다 — filter 를 안 건다), 0.25 아래면 1(묻힌다). 사이는 묻힐수록 세진다
 */
export function auraStrength(c: CoatColors, bgY: number): number {
  const vis = (x: number) => { const t = Math.max(0, Math.min(1, (x - 1.15) / 0.65)); return t * t * (3 - 2 * t); };
  const seen = furShares(c).reduce((s, [hex, w]) => s + w * vis(contrast(luminance(hex), bgY)), 0);
  return Math.max(0, Math.min(1, (0.75 - seen) / 0.5));
}

/** CSS 색(rgb·color-mix·oklab 등 무엇이든)의 휘도: 1×1 캔버스에 칠해 읽는다. 못 읽으면 null */
export function cssLuminance(color: string): number | null {
  try {
    const x = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!x || !color) return null;
    x.fillStyle = "#000"; x.fillStyle = color; x.fillRect(0, 0, 1, 1);
    const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
    return luminance("#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join(""));
  } catch { return null; }
}

/** 방·거실 벽(.neko-room__wall 의 칠 — 방과 거실이 같은 색)의 휘도. 벽이 아직 없으면 앱 바탕 */
export function wallLuminance(): number {
  const el = document.querySelector(".neko-room__wall");
  return (el && cssLuminance(getComputedStyle(el).fill)) ?? bgLuminance();
}

/** 테두리를 CSS filter 로(그림의 투명도를 따라 실루엣에만 둘린다). size = 그림 높이(px) — 작으면 얇게 */
export function rimFilter(rim: "light" | "dark" | null, size: number): string {
  if (!rim) return "";
  const col = rim === "light" ? "255, 255, 255" : "40, 28, 48", a = rim === "light" ? [0.55, 0.2] : [0.42, 0.16];
  const thin = Math.max(0.8, size * 0.008), halo = Math.max(3, size * 0.045);
  return `drop-shadow(0 0 ${thin.toFixed(1)}px rgba(${col}, ${a[0]})) drop-shadow(0 0 ${halo.toFixed(1)}px rgba(${col}, ${a[1]}))`;
}

/** 지금 앱 바탕(--bg-base, oklch)의 휘도: 무채색에 가까우니 OKLab L³ ≈ 상대 휘도. 못 읽으면 모드의 기본값 */
export function bgLuminance(root: HTMLElement = document.documentElement): number {
  const m = /oklch\(\s*([\d.]+)/.exec(getComputedStyle(root).getPropertyValue("--bg-base"));
  if (m) return Number(m[1]) ** 3;
  return root.classList.contains("light") ? 0.879 : 0.0045;
}

/** 외형과 지금 모드(html 의 light class — 열려 있는 동안 바뀌어도)에 맞는 테두리 filter */
export function useNekoRim(a: NekoAppearance, size: number): string {
  const [bgY, setBgY] = useState(() => bgLuminance());
  useEffect(() => {
    const root = document.documentElement, ob = new MutationObserver(() => setBgY(bgLuminance()));
    ob.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    setBgY(bgLuminance());
    return () => ob.disconnect();
  }, []);
  return rimFilter(rimFor(coatColors(a), bgY), size);
}
