/**
 * 오로라 색: 포인트 색에서 채도·색상만 조금씩 바꾼 색들. 자리(0~1)를 따라 물결치듯 서서히 바뀌어
 * 이웃끼리는 비슷하고, 부를 때마다 굽이 자리가 달라져 배치가 매번 다르다. 밝기는 포인트 색 그대로라
 * 어느 색도 튀지 않는다. CSS 에선 oklch(from var(--accent) l calc(c * chroma) calc(h + hue)) 로 쓴다.
 * 캡처 막의 가장자리 빛(edge-flow.ts)과 채팅 위 오로라가 같이 쓴다.
 */

export interface Tint {
  /** 채도 배수(0.7~1.3). */
  chroma: number;
  /** 색상환에서 돌리는 각도(-50~50°, 단위 없는 숫자). */
  hue: number;
}

/**
 * 자리(0~1)를 따라 부드럽게 오르내리는 물결(0~1). 한 바퀴에 두세 번 굽이치고, 부를 때마다 굽이
 * 자리가 달라진다.
 */
export function wave(): (at: number) => number {
  const a = Math.random() * Math.PI * 2;
  const b = Math.random() * Math.PI * 2;
  return (u) => 0.5 + 0.3 * Math.sin(Math.PI * 2 * 2 * u + a) + 0.2 * Math.sin(Math.PI * 2 * 3 * u + b);
}

/** 오로라 빛 덩이 하나: 가운데 자리(0~1), 색(채도 배수·색상 각), 커튼이 다 내려왔을 때의 세로 배율 */
export interface Lobe { x: number; y: number; chroma: number; hue: number; swell: number }

/**
 * 폰의 멈춘 오로라 한 장(SVG 글). 움직이는 오로라(.chat-aurora — 덩이 다섯에 CSS 흐림·마스크)와 같은 그림을 일렁임의 가운데 모습으로 멈춰
 * 한 장으로 굽는다: 같은 자리·크기·색의 타원, 같은 흐림(20px)·채도(1.2), 같은 세로 마스크. 배경 그림으로 쓰면 한 번만 그려지고 다시 계산되지
 * 않는다 — CSS filter 층은 멈춰 있어도 화면이 바뀔 때마다 흐림을 다시 계산했다(폰 발열 측정 2026-12-10). 크기는 칸을 따른다(viewBox 없음 —
 * % 는 칸 크기, 흐림은 px). accent 는 CSS 색 값(html 의 --accent — #rrggbb·oklch(…) 꼴)이고 글에 그대로 넣는다: 색 값에 쓰이는 글자만
 * 받고, 아니면 빈 글
 */
export function auroraStill(lobes: Lobe[], accent: string): string {
  if (!/^[\w#(),.%\s/+-]{3,80}$/.test(accent)) return "";
  const n = (v: number, d = 2) => +v.toFixed(d);
  const shapes = lobes.map(({ x, y, chroma, hue, swell }, i) => {
    // 일렁임(aurora-sway)의 가운데: 가로 1, 세로 (0.72 + swell) / 2 — 위를 축으로 늘어난다. 짙기 (0.65 + 1) / 2
    const ry = 40 * (0.72 + swell) / 2, color = `oklch(from ${accent} l calc(c * ${n(chroma, 3)}) calc(h + ${n(hue, 1)}))`;
    return `<radialGradient id="g${i}"><stop offset="0" style="stop-color:${color};stop-opacity:${n(0.52 * 0.825, 3)}"/><stop offset="1" style="stop-color:${color};stop-opacity:0"/></radialGradient>`
      + `<ellipse cx="${n(x * 100)}%" cy="${n(y * 100 - 40 + ry)}%" rx="26%" ry="${n(ry)}%" fill="url(#g${i})"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">`
    + `<filter id="f" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="20"/><feColorMatrix type="saturate" values="1.2"/></filter>`
    + `<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".55"/><stop offset=".85" stop-color="#fff" stop-opacity="0"/></linearGradient>`
    + `<mask id="m"><rect width="100%" height="100%" fill="url(#fade)"/></mask>`
    + `<g mask="url(#m)"><g filter="url(#f)">${shapes}</g></g></svg>`;
}

/** 이번 배치의 오로라 색을 자리(0~1)마다 돌려주는 함수. */
export function auroraTints(): (at: number) => Tint {
  const hue = wave();
  const chroma = wave();
  return (u) => ({ chroma: 0.7 + chroma(u) * 0.6, hue: (hue(u) - 0.5) * 100 });
}

/** 지금 포인트 색(html 의 --accent 값 그대로 — theme-colors 가 html style 에 단다, 테마가 바뀌면 class 도 바뀐다) */
let accentSeen: string | null = null;
const readAccent = () => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
export const accentNow = (): string => (accentSeen ??= readAccent());
/** 포인트 색이 바뀌면 알린다. 끄는 함수를 돌려준다 */
export function onAccentChange(f: () => void): () => void {
  const mo = new MutationObserver(() => { const a = readAccent(); if (a !== accentSeen) { accentSeen = a; f(); } });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
  return () => mo.disconnect();
}
