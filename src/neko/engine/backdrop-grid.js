/**
 * 사진 배경(사용자 결정 2026-12-17, 마당 사진첩): 사진을 찍는 순간 호스트가 네코 뒤 화면을 8×5 이하 칸의 평균 색으로만 넘겨 주면, 그것을
 * 부드럽게 번진 그라데이션으로 깔고 그 위에 고양이 그림을 얹는다 — 글자·형체는 읽히지 않고 색 분위기만 남는다. 원본 화면은 여기 없다.
 *
 * bg = { cols, rows, rgb(칸마다 R·G·B 0~255, 첫 칸이 왼쪽 위), frac(요청한 자리 가운데 실제로 읽은 몫 [왼, 위, 오른, 아래] 0~1) }
 */

/** 쓸 만한 격자인가: 8×5 이하, 칸마다 세 값, 숫자만 */
export function gridOk(bg) {
  if (!bg || !Number.isInteger(bg.cols) || !Number.isInteger(bg.rows) || bg.cols < 1 || bg.rows < 1 || bg.cols > 8 || bg.rows > 5) return false;
  if (!Array.isArray(bg.rgb) || bg.rgb.length !== bg.cols * bg.rows * 3 || !bg.rgb.every((v) => Number.isFinite(v))) return false;
  const f = bg.frac;
  return Array.isArray(f) && f.length === 4 && f.every((v) => Number.isFinite(v)) && f[2] - f[0] > 0.05 && f[3] - f[1] > 0.05;
}

/** 읽은 몫을 0~1 안으로 */
export const gridFrac = (bg) => bg.frac.map((v) => Math.min(1, Math.max(0, v)));

/** 칸 평균 색(전체 평균) — 읽지 못한 바깥(모니터 밖)을 채울 색 */
export function gridMean(bg) {
  const n = bg.cols * bg.rows, m = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) m[c] += bg.rgb[i * 3 + c];
  return m.map((v) => Math.round(v / n));
}

/**
 * 칸 색을 up 배로 쌍선형 확대(칸 가운데가 칸 색)한 뒤 3×3 상자 번짐을 passes 번(가장자리는 늘려 붙인다). 격자 선이 보이지 않게 부드러운 판을 낸다.
 * 돌려주는 것: { w: cols·up, h: rows·up, data: RGBA 바이트 }
 */
export function blurGrid(rgb, cols, rows, up = 4, passes = 2) {
  const w = cols * up, h = rows * up, px = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const v = Math.min(rows - 1, Math.max(0, ((y + 0.5) / h) * rows - 0.5)), y0 = Math.floor(v), y1 = Math.min(rows - 1, y0 + 1), fy = v - y0;
    for (let x = 0; x < w; x++) {
      const u = Math.min(cols - 1, Math.max(0, ((x + 0.5) / w) * cols - 0.5)), x0 = Math.floor(u), x1 = Math.min(cols - 1, x0 + 1), fx = u - x0;
      for (let c = 0; c < 3; c++) {
        const a = rgb[(y0 * cols + x0) * 3 + c] * (1 - fx) + rgb[(y0 * cols + x1) * 3 + c] * fx, b = rgb[(y1 * cols + x0) * 3 + c] * (1 - fx) + rgb[(y1 * cols + x1) * 3 + c] * fx;
        px[(y * w + x) * 3 + c] = a * (1 - fy) + b * fy;
      }
    }
  }
  let src = px, dst = new Float32Array(px.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[(Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))) * 3 + c];
      dst[(y * w + x) * 3 + c] = s / 9;
    }
    [src, dst] = [dst, src];
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = src[i * 3]; data[i * 4 + 1] = src[i * 3 + 1]; data[i * 4 + 2] = src[i * 3 + 2]; data[i * 4 + 3] = 255; }
  return { w, h, data };
}

/**
 * 사진 바탕에 깐다: 읽지 못한 바깥은 전체 평균 색으로 먼저 채우고, 읽은 몫 자리에 번진 판을 늘려 그린다(쌍선형).
 * g = 사진 캔버스의 2D 그림판, w·h = 사진 크기, make = 캔버스 만들기(시험에서 바꾼다). 깔았으면 true
 */
export function paintBackdrop(g, w, h, bg, make = () => document.createElement("canvas")) {
  if (!gridOk(bg)) return false;
  const [x0, y0, x1, y1] = gridFrac(bg), grid = blurGrid(bg.rgb, bg.cols, bg.rows), tiny = make();
  tiny.width = grid.w; tiny.height = grid.h;
  const tg = tiny.getContext("2d");
  if (!tg) return false;
  const im = tg.createImageData(grid.w, grid.h);
  im.data.set(grid.data);
  tg.putImageData(im, 0, 0);
  const [r, gg, b] = gridMean(bg);
  g.fillStyle = `rgb(${r},${gg},${b})`; g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(tiny, 0, 0, grid.w, grid.h, x0 * w, y0 * h, (x1 - x0) * w, (y1 - y0) * h);
  return true;
}
