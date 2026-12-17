/**
 * 팔레트 스냅(도트 렌더 선명 토글) — 한 층에서 많이 쓰인 색 몇 개를 뽑아, 그 사이에 섞여 탁해진 중간색을 가장 가까운 뽑은 색으로 바꾼다.
 * 색 거리는 지각 균등 공간(Lab). 프레임마다 팔레트가 흔들려 깜빡이지 않게 색 장부(색 칸별 개수·색 합)를 완만하게 갱신한다 —
 * 새 프레임이 쌓이면 낡은 것은 KEEP 배씩 옅어지고, 장면이 통째로 바뀌면(평균 오차가 BAD 를 넘으면) 낡은 장부를 버리고 다시 뽑는다.
 * 작지만 눈에 띄는 색(눈 노랑·코 분홍)이 큰 털색에 묻히지 않게, 뽑는 순위는 개수 × (1 + 채도/30).
 * 칠한 칸의 색만 본다(알파·윤곽선은 건드리지 않는다). 꺼져 있으면 이 모듈은 불리지도 않는다.
 */
const BITS = 5, SH = 8 - BITS, N = 1 << (3 * BITS);
const KEEP = 0.8;   // 프레임마다 낡은 장부에 곱하는 값
const RADIUS = 12;  // 한 색으로 묶는 Lab 거리
const REPICK = 4;   // 몇 번에 한 번 팔레트를 다시 뽑나(그 사이엔 그대로 — 깜빡임 방지)
const BAD = 14;     // 장부의 평균 오차(Lab)가 이보다 크면 장면이 바뀐 것

const LIN = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
  return t;
})();
const F = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** sRGB(0..255 정수) → Lab. out = [L, a, b] */
export function labOf(r, g, b, out) {
  const lr = LIN[r], lg = LIN[g], lb = LIN[b];
  const fx = F((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047), fy = F(0.2126 * lr + 0.7152 * lg + 0.0722 * lb), fz = F((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883);
  out[0] = 116 * fy - 16; out[1] = 500 * (fx - fy); out[2] = 200 * (fy - fz);
}

const key = (r, g, b) => ((r >> SH) << (2 * BITS)) | ((g >> SH) << BITS) | (b >> SH);

/** K: 뽑을 색 수(8~12) */
export function createPalette(K = 10) {
  const cnt = new Float32Array(N), sr = new Float32Array(N), sg = new Float32Array(N), sb = new Float32Array(N);
  const seen = new Uint8Array(N), idx = new Uint8Array(N), stamp = new Uint32Array(N), err = new Float32Array(N), cur = new Float32Array(N); // cur: 이번 프레임에 쓴 개수(오차를 이번 프레임 기준으로 잰다)
  const pr = new Uint8Array(K), pg = new Uint8Array(K), pbl = new Uint8Array(K), pl = new Float32Array(K), pa = new Float32Array(K), pb = new Float32Array(K);
  const lab = [0, 0, 0];
  let list = [], curList = [], ver = 1, calls = 0, nPal = 0, lastE = 0;

  const decay = () => {
    let j = 0;
    for (let n = 0; n < list.length; n++) {
      const b = list[n];
      cnt[b] *= KEEP; sr[b] *= KEEP; sg[b] *= KEEP; sb[b] *= KEEP;
      if (cnt[b] < 0.3) { cnt[b] = sr[b] = sg[b] = sb[b] = 0; seen[b] = 0; } else list[j++] = b;
    }
    list.length = j;
  };
  const clearCur = () => { for (const b of curList) cur[b] = 0; curList = []; };
  const reset = () => { for (const b of list) { cnt[b] = sr[b] = sg[b] = sb[b] = 0; seen[b] = 0; } list = []; clearCur(); nPal = 0; ver++; };
  const add = (d, mask, w, h) => {
    for (let p = 0, n = w * h; p < n; p++) {
      if (mask[p] !== 1 && mask[p] !== 3) continue;
      const i = p * 4, b = key(d[i], d[i + 1], d[i + 2]);
      if (!seen[b]) { seen[b] = 1; stamp[b] = 0; list.push(b); }
      if (!cur[b]) curList.push(b);
      cur[b]++; cnt[b]++; sr[b] += d[i]; sg[b] += d[i + 1]; sb[b] += d[i + 2];
    }
  };
  /** 장부에서 K 색을: 점수가 가장 큰 색부터, 그 둘레(RADIUS 안)는 같은 색으로 묶는다 */
  const pick = () => {
    const C = list.length, cl = new Float32Array(C), ca = new Float32Array(C), cb = new Float32Array(C), score = new Float32Array(C);
    for (let j = 0; j < C; j++) {
      const b = list[j], c = cnt[b];
      labOf(Math.round(sr[b] / c), Math.round(sg[b] / c), Math.round(sb[b] / c), lab);
      cl[j] = lab[0]; ca[j] = lab[1]; cb[j] = lab[2];
      score[j] = c * (1 + Math.hypot(lab[1], lab[2]) / 30);
    }
    nPal = 0;
    while (nPal < K) {
      let best = -1, bs = 0;
      for (let j = 0; j < C; j++) if (score[j] > bs) { bs = score[j]; best = j; }
      if (best < 0) break;
      let wr = 0, wg = 0, wb = 0, wc = 0;
      for (let j = 0; j < C; j++) {
        if (score[j] <= 0) continue;
        if (j !== best && (cl[j] - cl[best]) ** 2 + (ca[j] - ca[best]) ** 2 + (cb[j] - cb[best]) ** 2 > RADIUS * RADIUS) continue;
        const b = list[j]; wr += sr[b]; wg += sg[b]; wb += sb[b]; wc += cnt[b]; score[j] = 0;
      }
      pr[nPal] = Math.round(wr / wc); pg[nPal] = Math.round(wg / wc); pbl[nPal] = Math.round(wb / wc);
      labOf(pr[nPal], pg[nPal], pbl[nPal], lab);
      pl[nPal] = lab[0]; pa[nPal] = lab[1]; pb[nPal] = lab[2];
      nPal++;
    }
    ver++;
  };
  /** 장부의 평균 오차를 재면서 칸마다 가장 가까운 팔레트 색을 정해 둔다 */
  const assign = () => {
    let sum = 0, tot = 0;
    for (const b of curList) {
      if (stamp[b] !== ver) {
        const c = cnt[b];
        labOf(Math.round(sr[b] / c), Math.round(sg[b] / c), Math.round(sb[b] / c), lab);
        let bj = 0, bd = Infinity;
        for (let j = 0; j < nPal; j++) {
          const dd = (lab[0] - pl[j]) ** 2 + (lab[1] - pa[j]) ** 2 + (lab[2] - pb[j]) ** 2;
          if (dd < bd) { bd = dd; bj = j; }
        }
        idx[b] = bj; err[b] = Math.sqrt(bd); stamp[b] = ver;
      }
      sum += err[b] * cur[b]; tot += cur[b];
    }
    return tot ? sum / tot : 0;
  };

  /** 이번 프레임을 장부에 쌓고 팔레트를 정한다(아직 칸은 안 바꾼다) */
  const observe = (d, mask, w, h) => {
    decay(); add(d, mask, w, h);
    if (!nPal || ++calls % REPICK === 0) pick();
    let e = assign();
    // 장면이 바뀌었다(오차가 크고, 직전보다 확 뛰었다): 낡은 장부를 버리고 이번 프레임만으로 다시. 하늘 그라데이션처럼 늘 오차가 큰 층은 그대로 둔다
    if (e > BAD && e > lastE * 1.6 + 3 && list.length) { reset(); add(d, mask, w, h); pick(); e = assign(); }
    lastE = e;
    clearCur();
  };
  return {
    observe,
    /** 한 프레임의 칠한 칸(mask 1·3)을 팔레트 색으로. d: RGBA, mask: dotPass 의 칸 표 */
    snap(d, mask, w, h) {
      observe(d, mask, w, h);
      for (let p = 0, n = w * h; p < n; p++) {
        if (mask[p] !== 1 && mask[p] !== 3) continue;
        const i = p * 4, j = idx[key(d[i], d[i + 1], d[i + 2])];
        d[i] = pr[j]; d[i + 1] = pg[j]; d[i + 2] = pbl[j];
      }
    },
    /** 지금 팔레트(시험·표시용) */
    colors() { return Array.from({ length: nPal }, (_, j) => [pr[j], pg[j], pbl[j]]); },
  };
}

/* ---------- 램프 스냅(선명 토글, pixelfx 방식의 아이디어) ----------
 * 털색·포인트색 같은 바탕 색마다 어두움 → 밝음 램프(RAMP_DL 만큼 밝기를 옮기고, 어두운 쪽은 푸르게·밝은 쪽은 따뜻하게)를 만들어 두고,
 * 칸을 가장 가까운 램프 단계에 붙인다(Lab). 램프에서 먼 색(눈·코·말풍선)은 그대로 둔다. 톤 단계(더하기)를 대신한다.
 * 램프는 바탕 색이 바뀔 때만 다시 만든다(깜빡임 방지). 바탕 색을 안 주면 층의 지배색(createPalette)으로 — 창문·액자처럼 털색이 없는 층 */
const RAMP_DL = [-18, -9, 0, 9, 18]; // 램프 단계의 밝기(Lab L) 옮김
const RAMP_WARM = 0.2;               // 밝기 1 옮길 때 b(노랑-파랑)를 옮기는 양
const RAMP_LIMIT = 20;               // 가장 가까운 단계가 이보다 멀면 그대로 둔다(Lab)
const cl255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
/** Lab → sRGB(0..255 정수) */
export function rgbOfLab(L, a, b, out) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t > 0.2069 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  const lin = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
  for (let i = 0; i < 3; i++) { const c = Math.max(0, Math.min(1, lin[i])); out[i] = cl255(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)); }
}

export function createRamp(K = 5) {
  const dom = createPalette(K);
  const idx = new Uint8Array(N), stamp = new Uint32Array(N), dist = new Float32Array(N);
  let bases = null, sig = "", ver = 1, steps = []; // steps: [{ rgb, lab }]
  const lab = [0, 0, 0], rgb = [0, 0, 0];

  const build = (list) => {
    steps = [];
    for (const c of list) {
      labOf(c[0], c[1], c[2], lab);
      for (const dl of RAMP_DL) {
        const L = Math.max(3, Math.min(97, lab[0] + dl)), a = lab[1], b = lab[2] + dl * RAMP_WARM;
        rgbOfLab(L, a, b, rgb);
        const st = { rgb: [rgb[0], rgb[1], rgb[2]], lab: [0, 0, 0] };
        labOf(st.rgb[0], st.rgb[1], st.rgb[2], st.lab);
        if (!steps.some((o) => (o.lab[0] - st.lab[0]) ** 2 + (o.lab[1] - st.lab[1]) ** 2 + (o.lab[2] - st.lab[2]) ** 2 < 16)) steps.push(st); // 거의 같은 단계는 하나로(어두운 색이 바닥에 몰릴 때)
      }
    }
    ver++;
  };
  const setBases = (list) => {
    const s = list.map((c) => c.map((v) => v >> 3).join(",")).join(";");
    if (s === sig) return;
    sig = s; bases = list; build(list);
  };
  return {
    /** 바탕 색(RGB 배열들)을 정한다 — 바뀔 때만 램프를 다시 만든다. 안 부르면 snap 이 지배색으로 정한다 */
    setBases(list) { if (list) setBases(list); },
    snap(d, mask, w, h, own) {
      if (own !== false) { dom.observe(d, mask, w, h); const c = dom.colors(); if (c.length) setBases(c); }
      if (!steps.length) return;
      for (let p = 0, n = w * h; p < n; p++) {
        if (mask[p] !== 1 && mask[p] !== 3) continue;
        const i = p * 4, b = key(d[i], d[i + 1], d[i + 2]);
        if (stamp[b] !== ver) {
          labOf(((b >> (2 * BITS)) << SH) + 4, (((b >> BITS) & 31) << SH) + 4, ((b & 31) << SH) + 4, lab);
          let bj = 0, bd = Infinity;
          for (let j = 0; j < steps.length; j++) {
            const q = steps[j].lab, dd = (lab[0] - q[0]) ** 2 + (lab[1] - q[1]) ** 2 + (lab[2] - q[2]) ** 2;
            if (dd < bd) { bd = dd; bj = j; }
          }
          idx[b] = bj; dist[b] = Math.sqrt(bd); stamp[b] = ver;
        }
        if (dist[b] > RAMP_LIMIT) continue;
        const c = steps[idx[b]].rgb;
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      }
    },
    steps: () => steps.map((s) => s.rgb),
  };
}
