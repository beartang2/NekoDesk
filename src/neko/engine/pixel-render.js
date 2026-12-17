/**
 * 도트 렌더(개발자 스위치, 맥만) — 엔진이 그린 그림은 그대로 두고, 화면에 나가기 직전 래스터만 도트 아트처럼 바꾼다.
 *
 * 길: 엔진이 '도트 한 칸 = 한 픽셀'인 작은 그림(DPR = 1/dot)으로 그린다 → 알파 컷(반투명 없음) → 톤 단계 → 1px 윤곽선
 * → 화면 캔버스에 1:1 로 옮기고, CSS(image-rendering: pixelated)가 정수배로 키운다. 색을 박아 두지 않는다 — 털색·무늬·옷·포인트색은
 * 엔진이 그린 그대로 따라오고, 여기선 픽셀의 밝기·알파·이웃만 본다.
 * 꺼져 있으면(setPixel(null)) 이 모듈은 불리지도 않는다 — 버퍼·리스너·프레임당 일 0.
 */

/** 도트 한 칸의 CSS px — 작게·보통·크게. 마당 기본 크기(0.8배)에서 고양이 키가 약 53·43·36 칸 */
export const DOT_CSS = [2, 2.5, 3];

/**
 * 도트 한 칸(CSS px). 기기 픽셀의 정수배로 맞춘다: 레티나(2배)에선 4·5·6 기기 픽셀, 1배에선 2·3·3 — 반 칸 어긋나면 칸 너비가 들쭉날쭉해진다
 */
export function dotSize(level, dpr) {
  const css = DOT_CSS[level] ?? DOT_CSS[1], r = dpr || 1;
  return Math.max(1, Math.round(css * r)) / r;
}

const CUT = 128;       // 알파가 이 이상이면 꽉 채우고 아니면 비운다
const FAINT = 36;      // 옅은 것(그림자·빛)은 한 칸 걸러 찍는다(체커) — 통째로 없어지거나 진한 덩어리가 되지 않게
const TONE_STEP = 0.1; // 톤 한 단계: 밝기의 제곱근(지각 밝기에 가깝다) 0.1 — 한 재질의 명암이 두세 단으로 끊긴다
const TONE_FLOOR = 0.27; // 가장 어두운 톤: 완전 검정보다 살짝 위 — 검은 털이 윤곽선과 구분된다
const OUTLINE_K = 0.4; // 윤곽선 = 이웃 부위 색 × 이 값

/** 0..255 밝기 → 톤을 끊었을 때 더할 양(색은 그대로, 밝기만 옮긴다) */
const TONE_DY = (() => {
  const t = new Int16Array(256);
  for (let y = 0; y < 256; y++) {
    const q = Math.max(TONE_FLOOR, Math.round(Math.sqrt(y / 255) / TONE_STEP) * TONE_STEP);
    t[y] = Math.round(q * q * 255 - y);
  }
  return t;
})();

let mask = new Uint8Array(0);

/**
 * 한 프레임의 픽셀을 도트로. d: ImageData.data(RGBA, 곱해지지 않은 색), o: { tone, outline }
 * 이웃을 보는 윤곽선은 톤을 끊은 뒤 색을 쓴다
 */
export function dotPass(d, w, h, o) {
  const n = w * h;
  if (mask.length < n) mask = new Uint8Array(n);
  // 1) 알파 컷 + 톤. mask: 1 칠함, 0 빔, 2 윤곽선, 3 옅은 체커(이웃을 볼 땐 1 만 센다)
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++, i += 4) {
      const a = d[i + 3];
      if (a >= CUT || (a >= FAINT && ((x + y) & 1) === 0)) {
        mask[p] = a >= CUT ? 1 : 3; d[i + 3] = 255; // 3: 체커로 찍은 옅은 칸 — 윤곽선은 두르지 않는다
        if (o.tone) {
          const dy = TONE_DY[(d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0];
          d[i] += dy; d[i + 1] += dy; d[i + 2] += dy; // Uint8ClampedArray 가 0..255 로 자른다
        }
      } else { mask[p] = 0; d[i + 3] = 0; }
    }
  }
  // 2) 홀로 남은 점 지우기(가는 수염·반짝이가 알파 컷에서 한 칸만 살아남은 것) — 위·아래·왼·오른쪽에 칠한 칸이 하나도 없는 칸
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p] !== 1) continue;
      if ((y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w]) || (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1])) continue;
      mask[p] = 0; d[p * 4 + 3] = 0;
    }
  }
  // 3) 윤곽선: 빈 칸이 위·아래·왼·오른쪽 중 칠한 칸에 닿으면, 그 이웃들 색의 평균을 어둡게
  if (!o.outline) return;
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p]) continue;
      let r = 0, g = 0, b = 0, c = 0;
      if (y > 0 && mask[p - w] === 1) { const j = (p - w) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
      if (y < h - 1 && mask[p + w] === 1) { const j = (p + w) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
      if (x > 0 && mask[p - 1] === 1) { const j = (p - 1) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
      if (x < w - 1 && mask[p + 1] === 1) { const j = (p + 1) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; }
      if (!c) continue;
      const k = OUTLINE_K / c, i = p * 4;
      d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k; d[i + 3] = 255;
      mask[p] = 2;
    }
  }
}

/**
 * 엔진이 그릴 곳과 화면 캔버스 사이. 엔진은 begin() 이 준 문맥에 그리고(화면 캔버스를 안 건드려 읽기에 알맞은 소프트웨어 캔버스),
 * end() 가 도트로 바꿔 화면 캔버스에 1:1 로 옮긴다
 */
export function createDot(canvas, onCost) {
  const buf = document.createElement("canvas");
  const g = buf.getContext("2d", { willReadFrequently: true });
  const show = canvas.getContext("2d");
  let opt = { tone: true, outline: true }, n = 0, tDraw = 0, tPass = 0, t0 = 0;
  return {
    ctx: g,
    set(o) { opt = o; n = tDraw = tPass = 0; },
    size(w, h) { if (buf.width !== w) buf.width = w; if (buf.height !== h) buf.height = h; },
    begin() {
      t0 = performance.now();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, buf.width, buf.height);
    },
    end() {
      const t1 = performance.now(), w = buf.width, h = buf.height;
      if (w && h) {
        const img = g.getImageData(0, 0, w, h);
        dotPass(img.data, w, h, opt);
        show.setTransform(1, 0, 0, 1, 0, 0);
        show.putImageData(img, 0, 0);
      }
      const t2 = performance.now();
      tDraw += t1 - t0; tPass += t2 - t1;
      if (++n === 120) { onCost?.({ draw: tDraw / n, pass: tPass / n, w, h }); n = tDraw = tPass = 0; }
    },
  };
}
