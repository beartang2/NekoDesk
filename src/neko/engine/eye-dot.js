/**
 * 도트 눈(사용자 결정 2026-12-18): 눈을 칸 단위로 직접 그린다 — 안티앨리어싱 원을 작은 버퍼에 그리면 홍채와 눈동자 사이 칸이 섞인 탁한 색이 되고,
 * 감은 눈·웃는 눈(한 칸보다 가는 호)은 끊긴 옅은 점만 남았다. 여기선 칸마다 한 색(홍채·눈동자·하이라이트·눈꺼풀 끝)을 정한다.
 * 계산만 한다(그리기·칸 고정은 엔진). 좌표: 눈 한가운데가 칸 모서리 (0, 0), 칸 (i, j) 는 [i, i+1) × [j, j+1). 길이 단위는 칸.
 *
 * 눈꺼풀은 엔진의 뜬 눈과 같은 곡선(위 눈꺼풀은 가운데가 처지고, 웃을 땐 아래 눈꺼풀이 솟고 윗선이 내려온다)을 세로줄마다 '보이는 구간'으로 자른다.
 * 구간이 한 칸보다 얇아져도 0 이 되기 전까진 그 줄에 한 칸을 남긴다 → 감기는 동안 칸 수·폭이 줄기만 하고(한 번에 커지거나 줄지 않는다),
 * 다 감으면 남는 것이 가운데가 처진 ‿, 다 웃으면 가운데가 솟은 ^ — 따로 그리는 모양이 아니라 같은 규칙의 끝이다.
 */
const BIAS = 0.2;                 // 원을 칸으로 옮길 때 반지름에 더하는 여유(지름 5.2칸 → 2·4·6·6·4·2 의 둥근 6칸 원)
const T = 0.27, RL = 1.35;        // 눈꺼풀 띠 두께 · 눈꺼풀 곡선의 반지름(눈 반지름의 배 — 엔진 drawEye 와 같은 값)
const ARCH = 3;                   // 다 웃었을 때 아치의 휨을 이만큼 과장한다(웃음이 0 일 땐 1 배 — 서서히): 원래 휨은 반 칸쯤이라 칸으로 옮기면 평평한 줄(—)이 된다. 양 끝이 한 칸 내려가야 ^ 로 읽힌다
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const sag = (x) => RL - Math.sqrt(Math.max(0, RL * RL - x * x));

/** 칸의 종류 */
export const IRIS = 0, PUPIL = 1, SHINE = 2, LID = 3;

/**
 * 눈 원이 차지하는 칸과 눈동자 크기. rx·ry = 눈 반지름(칸 — 고개를 돌리면 rx 가 준다), pupil = 눈동자 반지름 / 눈 반지름(0..1).
 * 반환: cols = 세로줄마다 { i, top, bot }(그 줄의 원 칸은 top..bot 줄), i0·j0·w·h = 둘레 상자, pw·ph = 눈동자 가로·세로 칸 수.
 * 눈동자는 가로·세로를 따로 잰다(돌아설 때 가로만 좁아진다 — 2×2 로 작아지지 않는다), 최소 2칸, 둘레에 홍채 한 칸은 남기고(자리가 있으면), 가운데에 오게 짝·홀을 맞춘다
 */
export function eyeBox(rx, ry, pupil) {
  const ex = rx + BIAS, ey = ry + BIAS, cols = [];
  let j0 = Infinity, j1 = -Infinity;
  for (let i = -Math.ceil(ex); i < Math.ceil(ex); i++) {
    const u = (i + 0.5) / ex;
    if (u * u > 1) continue;
    const y = Math.sqrt(1 - u * u) * ey, top = Math.ceil(-y - 0.5), bot = Math.floor(y - 0.5);
    if (bot < top) continue;
    cols.push({ i, top, bot }); if (top < j0) j0 = top; if (bot > j1) j1 = bot;
  }
  if (!cols.length) return { cols, i0: 0, j0: 0, w: 0, h: 0, pw: 0, ph: 0 };
  const i0 = cols[0].i, w = cols.length, h = j1 - j0 + 1;
  const size = (r, n) => { let s = Math.max(2, Math.min(Math.round(2 * pupil * r), Math.max(2, n - 2))); if ((n - s) % 2) s += s > 2 ? -1 : n - s >= 1 ? 1 : 0; return Math.min(s, n); };
  return { cols, i0, j0, w, h, pw: size(rx, w), ph: size(ry, h) };
}

/**
 * 그릴 칸들 [i, j, 종류]. box = eyeBox 결과, lid = 위 눈꺼풀 감김 0..1, smile = 웃음 0..1, px·py = 눈동자 왼쪽 위 칸(엔진이 시선·칸 고정으로 정한다).
 * 종류: IRIS 홍채 · PUPIL 눈동자 · SHINE 하이라이트(눈동자 왼쪽 위, 한 칸) · LID 눈꺼풀 끝(반쯤 넘게 감기면 보이는 맨 윗칸 / 웃으면 맨 아랫칸)
 */
export function eyeCells(rx, ry, box, lid, smile, px, py) {
  const out = [], { pw, ph } = box, cut = pw >= 4 && ph >= 4; // 4칸 이상이면 네 귀를 깎아 둥글게
  const yU = lerp(-1.08, 1 - T, lid), yD = lerp(1.08, -0.14 + T, smile), cS = lerp(0, 0.86, smile);
  const kU = smooth((lid - 0.35) / 0.65), kD = smooth((smile - 0.35) / 0.65);
  const hx = px + (cut ? 1 : 0), hy = py + (cut ? 1 : 0);
  const shut = lid > 0.001 || smile > 0.001;
  for (const { i, top, bot } of box.cols) {
    const x = Math.min(1, Math.abs(i + 0.5) / rx);
    let a = top, b = bot + 1, upLid = false, dnLid = false; // 보이는 구간(칸, 위 끝·아래 끝)
    if (shut) { const half = Math.sqrt(1 - x * x) * ry; if (-half > a) a = -half; if (half < b) b = half; } // 눈꺼풀이 걸리면 원의 진짜 끝(여유 없이)까지만 — 다 감길 때 양 끝 줄이 먼저 닫힌다(반올림하면 뜬 눈과 같은 칸)
    if (lid > 0.001) { const v = (yU - sag(x)) * ry; if (v > a) { a = v; upLid = true; } }
    if (smile > 0.001) {
      const g = lerp(1, ARCH, smile), rise = (1 - Math.sqrt(1 - x * x)) * g, v = (cS - 1 + rise) * ry; if (v > a) { a = v; upLid = true; }
      const u = (yD + sag(x) * g) * ry; if (u < b) { b = u; dnLid = true; }
    }
    if (b - a <= 0.02) continue; // 이 줄은 다 덮였다
    let jA = Math.round(a), jB = Math.round(b) - 1;
    if (jB < jA) jA = jB = Math.floor((a + b) / 2); // 한 칸보다 얇아도 한 칸은 남긴다
    if (jA < top) jA = top; if (jB > bot) jB = bot; if (jB < jA) jA = jB = Math.max(top, Math.min(bot, jA));
    for (let j = jA; j <= jB; j++) {
      let k = IRIS;
      const u = i - px, v = j - py;
      if (u >= 0 && v >= 0 && u < pw && v < ph && !(cut && (u === 0 || u === pw - 1) && (v === 0 || v === ph - 1))) k = PUPIL;
      if (i === hx && j === hy && u >= 0 && v >= 0 && u < pw && v < ph) k = SHINE;
      if ((upLid && kU > 0.5 && j === jA) || (dnLid && kD > 0.5 && j === jB) || (upLid && smile > 0.001 && kD > 0.5 && j === jA)) k = LID;
      out.push([i, j, k]);
    }
  }
  // 위 눈꺼풀도 다 감기고 웃음도 가득이면 두 구간이 안 겹쳐 아무것도 안 남는다 — 눈이 사라지지 않게 더 많이 닫힌 쪽 하나만으로 그린다
  if (!out.length && lid > 0.001 && smile > 0.001) return lid >= smile ? eyeCells(rx, ry, box, lid, 0, px, py) : eyeCells(rx, ry, box, 0, smile, px, py);
  return out;
}
