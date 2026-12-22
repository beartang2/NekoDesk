/**
 * 가구 그림(docs/neko-furniture.md §9): 조명·2층 캣타워·캣휠·소파·상자. 엔진(활동 중)·정지 그림 층·선물함 칸이 같이 쓴다.
 * 그림체는 선물과 같다(gift-shape drawShape: 선 없이 면, 위 밝게·아래 INK, 옅은 가장자리 그림자). 모양 좌표는 바닥 가운데가 (0,0),
 * 위가 음수인 칸 단위이고, 기준 키(고양이 키 100·S 단위)에 맞춰 키운다. 크기는 고양이를 따라 S 로 줄고 는다(폰 70% 도 그대로).
 */
import { drawShape, edgeBlur, glowBox, pixelEllipse } from "./gift-shape.js";

/** 고양이 키(S 단위) — decor-draw CAT_H 와 같다 */
const CAT = 100;

const LAMP_PARTS = (on) => [
  { t: "ellipse", x: 0, y: -1.2, rx: 6, ry: 1.6, rot: 0, c: "gray.dark" },
  { t: "line", pts: [[0, -1.5], [0, -25]], w: 1.3, c: "gray.dark" },
  { t: "poly", pts: [[-7, -23], [7, -23], [4.5, -32], [-4.5, -32]], round: 1.2, c: on ? "yellow.light" : "white" },
  { t: "rrect", x: 0, y: -23, w: 14, h: 1.2, rad: 0.6, rot: 0, c: on ? "yellow" : "gray" },
];
// 캣타워: 1층 발판 윗변 0.8, 2층 1.5, 맨 위 기둥 끝 1.8(고양이 키) — 32 칸 = 1.8 이라 한 칸 = 0.05625
const TOWER_PARTS = [
  { t: "rrect", x: 0, y: -1.5, w: 22, h: 3, rad: 1.2, rot: 0, c: "brown" },
  { t: "rrect", x: -5, y: -8.4, w: 3.6, h: 11, rad: 1, rot: 0, c: "brown.light" },
  { t: "rrect", x: -2, y: -13, w: 17, h: 2.4, rad: 1.1, rot: 0, c: "brown" },
  { t: "rrect", x: 5, y: -19.9, w: 3.6, h: 11.6, rad: 1, rot: 0, c: "brown.light" },
  { t: "rrect", x: 3.5, y: -25.5, w: 15, h: 2.4, rad: 1.1, rot: 0, c: "brown" },
  { t: "rrect", x: -2.5, y: -29.4, w: 2.6, h: 5.6, rad: 0.9, rot: 0, c: "brown.light" },
  { t: "line", pts: [[-2.5, -31.4], [-7.5, -31.4], [-7.5, -28]], w: 0.5, c: "gray" },
  { t: "dot", x: -7.5, y: -27.2, r: 1.3, c: "red" },
];
/** 캣타워 방석(포인트 색으로 따로 칠한다): 2층 발판 위 타원 */
const TOWER_CUSHION = { x: 4, y: -27.4, rx: 6, ry: 1.5 };
// 캣휠: 바퀴 가운데 (0, -16.5), 테 반지름 15.5 — 다리·받침·테·레일·판은 그대로, 이음 자국과 발바닥 로고만 돈다.
// 상자처럼 두 겹: 뒤 겹(다리·받침·먼 테·레일·판·발바닥)과 앞 겹(가까운 테와 레일 턱·이음 자국). 고양이가 안에서 달리면 그 사이에 그려
// 안에 들어간 것처럼 보인다(사용자) — 발은 레일 띠 안(반지름 12.2)에 디뎌 앞 턱이 발끝을 덮는다
const WHEEL_CY = -16.5, WHEEL_RIM = [13.4, 15.5], WHEEL_RAIL = [11.2, 13.4];
const WHEEL_STILL = [
  { t: "poly", pts: [[-10, 0], [-6.5, 0], [0, -16], [-1.6, -16]], round: 0.6, c: "brown" },
  { t: "poly", pts: [[10, 0], [6.5, 0], [0, -16], [1.6, -16]], round: 0.6, c: "brown" },
  { t: "rrect", x: 0, y: -0.8, w: 22, h: 1.6, rad: 0.8, rot: 0, c: "brown.dark" },
  { t: "circle", x: 0, y: WHEEL_CY, r: 15.5, c: "brown" },
  { t: "circle", x: 0, y: WHEEL_CY, r: 13.4, c: "gray.dark" },
  { t: "circle", x: 0, y: WHEEL_CY, r: 11.2, c: "brown.light" },
];
/** 도는 것(바퀴 가운데 기준 좌표). 앞 겹: 테의 이음 자국 6개 */
const WHEEL_MARKS = Array.from({ length: 6 }, (_, i) => {
  const a = (i * Math.PI) / 3;
  return { t: "rrect", x: Math.cos(a) * 14.45, y: Math.sin(a) * 14.45, w: 0.7, h: 2.2, rad: 0.3, rot: a, c: "brown.dark" };
});
/** 뒤 겹: 판의 발바닥 로고(포인트 색 계열, 없으면 흰색) */
const WHEEL_SPIN = (paw) => [
  { t: "ellipse", x: 0, y: 1.5, rx: 2.6, ry: 2.1, rot: 0, c: paw },
  { t: "dot", x: -2.9, y: -1.8, r: 1, c: paw },
  { t: "dot", x: -1, y: -3.1, r: 1, c: paw },
  { t: "dot", x: 1, y: -3.1, r: 1, c: paw },
  { t: "dot", x: 2.9, y: -1.8, r: 1, c: paw },
];
// 소파: 폭 34 칸 = 고양이 키 2.2, 높이 14 칸 ≈ 0.9. 천은 포인트 색 계열(c, 없으면 파랑) — 등받이는 그늘, 방석은 밝은 쪽
const SOFA_PARTS = (c) => [
  { t: "rrect", x: -12, y: -1, w: 2, h: 2, rad: 0.5, rot: 0, c: "brown.dark" },
  { t: "rrect", x: 12, y: -1, w: 2, h: 2, rad: 0.5, rot: 0, c: "brown.dark" },
  { t: "rrect", x: 0, y: -10.5, w: 28, h: 7, rad: 2.6, rot: 0, c: `${c}.dark` },
  { t: "rrect", x: 0, y: -4.5, w: 28, h: 5, rad: 2.2, rot: 0, c },
  { t: "rrect", x: -6.8, y: -8.2, w: 12.6, h: 2.8, rad: 1.4, rot: 0, c: `${c}.light` },
  { t: "rrect", x: 6.8, y: -8.2, w: 12.6, h: 2.8, rad: 1.4, rot: 0, c: `${c}.light` },
  { t: "rrect", x: -14.5, y: -6.5, w: 5, h: 9, rad: 2.3, rot: 0, c },
  { t: "rrect", x: 14.5, y: -6.5, w: 5, h: 9, rad: 2.3, rot: 0, c },
];
// 탁자(0.1.28, 사용자: 기본 가구에 탁자 하나 — 그 위에 물건을 둔다): 폭 26 칸 = 고양이 키 1.6, 높이 12 칸 ≈ 0.74. 나무 상판·앞판·다리 둘,
// 상판 가운데 짧은 덮개(포인트 색 계열, 없으면 흰색). 윗면(상판 위)은 고양이가 올라앉고 물건도 얹는다(hold)
const TABLE_PARTS = (runner) => [
  { t: "rrect", x: -9.6, y: -4.6, w: 2, h: 9.2, rad: 0.7, rot: 0, c: "brown" },
  { t: "rrect", x: 9.6, y: -4.6, w: 2, h: 9.2, rad: 0.7, rot: 0, c: "brown" },
  { t: "rrect", x: 0, y: -9, w: 22, h: 2, rad: 0.6, rot: 0, c: "brown.dark" },
  { t: "rrect", x: 0, y: -10.8, w: 26, h: 1.8, rad: 0.8, rot: 0, c: "brown.light" },
  { t: "rrect", x: 0, y: -10.5, w: 8, h: 1.3, rad: 0.4, rot: 0, c: runner },
];
// 상자: 앞에서 살짝 내려다본 한 시점(엔진의 뿅 상자 drawBox 와 같은 구조, 사용자 2026-12-15). 입구는 앞 테두리(BOX_RIM)와 뒤 테두리(그 위 1.4,
// 양끝이 1.2 좁다) 사이. 뚜껑 날개 넷 — 뒤는 서 있고 좌우는 옆 테두리에서 바깥으로 벌어지고(뒤 겹), 앞은 앞으로 접혀 앞벽에 늘어진다(앞 겹).
// 고양이가 들어가면 두 겹 사이에 그린다. 높이 18.5 칸 = 0.8, 폭 27.6 칸(벌어진 옆 날개 끝)
const BOX_RIM = -14;
/**
 * 상자 색(사용자 2026-12-15 — 상자 가구도 포인트 색에): 포인트 색(#rrggbb)이 있으면 엔진의 뿅 상자(drawBox 의 ptc)와 같은 계열 —
 * 밝게는 흰색, 짙게는 어두운 보라 쪽으로 섞는다. 없으면 골판지 색(밝은 나무·연주황, 흰 테이프)
 */
export function boxTones(accent) {
  if (!/^#[0-9a-f]{6}$/i.test(accent || "")) return { wall: "brown.light", back: "orange", inside: "brown.dark", side: "orange.light", flap: "orange.light", shade: "brown", tape: "white" };
  const a = rgb(accent), t = (k) => `#${mix(a, k >= 0 ? WHITE : [40, 30, 50], Math.abs(k)).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  return { wall: t(0.42), back: t(0.2), inside: t(-0.12), side: t(0.3), flap: t(0.55), shade: t(0.26), tape: t(0.62) };
}
const BOX_BACK = (c) => [
  { t: "rrect", x: 0, y: -7, w: 21, h: 13.4, rad: 0.6, rot: 0, c: c.shade }, // 앞벽 뒤(안 보인다 — 앞벽 둥근 모서리 틈 메우기)
  { t: "poly", pts: [[-9.8, -15.4], [-9.45, -18.5], [9.45, -18.5], [9.8, -15.4]], round: 0.4, c: c.back },
  { t: "poly", pts: [[-9.8, -15.4], [9.8, -15.4], [11, BOX_RIM], [-11, BOX_RIM]], round: 0.2, c: c.inside },
  { t: "poly", pts: [[-11, BOX_RIM], [-9.8, -15.4], [-12.3, -17], [-13.8, -15.8]], round: 0.4, c: c.side },
  { t: "poly", pts: [[11, BOX_RIM], [9.8, -15.4], [12.3, -17], [13.8, -15.8]], round: 0.4, c: c.side },
];
/** 테이프: 바닥 이음매에서 앞벽으로 올라온 끝 */
const BOX_FRONT = (c) => [
  { t: "rrect", x: 0, y: -7, w: 22, h: 14, rad: 0.9, rot: 0, c: c.wall },
  { t: "rrect", x: 0, y: -2.6, w: 3, h: 5.2, rad: 0.5, rot: 0, c: c.tape },
  { t: "rrect", x: 0, y: -10.5, w: 21.4, h: 0.9, rad: 0.3, rot: 0, c: c.shade }, // 앞 날개 밑 그림자
  { t: "poly", pts: [[-11, BOX_RIM], [11, BOX_RIM], [11.4, -10.7], [-11.4, -10.7]], round: 0.5, c: c.flap }, // 앞 날개: 앞으로 접혀 늘어졌다
];

/**
 * 가구마다: 기준 크기(고양이 키 단위, by = 키 "h" 나 폭 "w" 에 맞춘다), 모양 칸(span = 그 방향의 칸 수), 올라앉는 면
 * (y = 바닥에서 높이, x0·x1 = 가운데에서 가로 — 모두 고양이 키 단위. hold = 물건도 얹는다 — 탁자 윗면·소파 방석·캣타워 발판.
 * 캣휠 레일은 바퀴 안이라, 조명·상자는 올라앉는 면이 없어서 빠진다)
 */
export const FURNITURE_ART = {
  lamp: { size: 1.5, by: "h", span: 32, surfaces: [] },
  cattower: { size: 1.8, by: "h", span: 32, surfaces: [{ y: 0.8, x0: -0.59, x1: 0.37, hold: true }, { y: 1.5, x0: -0.22, x1: 0.62, hold: true }] },
  // 캣휠: 고양이 키 2.0(사용자: 1.3 은 고양이에 비해 작았다 — 안쪽 레일 지름 1.4 라 몸이 다 들어간다). 고양이가 디디는 곳은 어두운 회색
  // 레일 띠 안(반지름 12.2 — 띠는 11.2~13.4, 앞 턱이 발끝을 덮는다) → (16.5 − 12.2)/32 × 2.0 = 0.269, 가로 ±0.6
  wheel: { size: 2.0, by: "h", span: 32, surfaces: [{ y: 0.269, x0: -0.6, x1: 0.6 }] },
  // 소파: 앉는 면은 방석 앞 가장자리(바닥에서 6.8 칸 = 0.44). 방석 뒤 가장자리(0.62)에 두면 누운 고양이 등이 등받이 위로 올라와
  // 등받이에서 자는 것처럼 보였다(사용자). 가로는 팔걸이 안쪽(±12 칸 = 0.78)
  sofa: { size: 2.2, by: "w", span: 34, surfaces: [{ y: 0.44, x0: -0.7, x1: 0.7, hold: true }] },
  box: { size: 0.8, by: "h", span: 18.5, surfaces: [] },
  // 탁자: 상판 위(바닥에서 11.7 칸 = 0.72), 가로 상판 안쪽(±12 칸 = 0.74). 물건도 얹는다
  table: { size: 1.6, by: "w", span: 26, surfaces: [{ y: 0.72, x0: -0.74, x1: 0.74, hold: true }] },
};
/** 모양의 폭·높이(칸) */
const EXTENT = { lamp: [14, 32], cattower: [22, 32], wheel: [31, 32], sofa: [34, 14], box: [27.6, 18.5], table: [26, 12] };

/** 한 칸의 px 와 그린 크기(px). slotW 를 주면 폭이 칸의 90% 를 넘지 않게 줄인다(키·폭을 같이, 고양이 대비보다 칸이 먼저) */
/**
 * 자유 가구(kind "free", docs/neko-furniture-free.md): 모델이 그린 모양(shape)을 고양이 키 FREE_U 칸 축척으로 — 한 칸 px = 100·S/12
 * (neko/furnitureUses CAT_U 와 같다). 가운데 x 0·바닥 y 0. 폭은 가운데에서 먼 쪽의 두 배로 잰다(쓰임새 좌표가 가운데 기준이라 옮기지 않는다)
 */
export const FREE_U = 12;
/** 자유 가구 모양의 실제 칠한 칸(가로 x0·x1, 맨 위 top). shapeBounds 는 돌린 네모·타원을 둘레 원으로 넉넉히 잡아 가구 칸이 실제보다 컸다 */
function freeExtent(shape) {
  let x0 = 0, x1 = 0, top = 0;
  for (const p of shape.parts) {
    let b;
    if (p.t === "ellipse") { const s = Math.sin(p.rot || 0), c = Math.cos(p.rot || 0), ex = Math.hypot(p.rx * c, p.ry * s), ey = Math.hypot(p.rx * s, p.ry * c); b = [p.x - ex, p.y - ey, p.x + ex, p.y + ey]; }
    else if (p.t === "rrect") { const s = Math.abs(Math.sin(p.rot || 0)), c = Math.abs(Math.cos(p.rot || 0)), ex = (p.w / 2) * c + (p.h / 2) * s, ey = (p.w / 2) * s + (p.h / 2) * c; b = [p.x - ex, p.y - ey, p.x + ex, p.y + ey]; }
    else if (p.t === "circle" || p.t === "dot") b = [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
    else if (Array.isArray(p.pts) && p.pts.length) { const e = p.t === "line" ? (p.w || 0) / 2 : 0, xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]); b = [Math.min(...xs) - e, Math.min(...ys) - e, Math.max(...xs) + e, Math.max(...ys) + e]; }
    else continue;
    if (p.mv === "spin" && Number.isFinite(p.ax) && Number.isFinite(p.ay)) { // 도는 도형: 축 둘레로 쓸고 지나가는 원
      const r = Math.max(...[[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => Math.hypot(x - p.ax, y - p.ay)));
      b = [p.ax - r, p.ay - r, p.ax + r];
    }
    x0 = Math.min(x0, b[0]); top = Math.min(top, b[1]); x1 = Math.max(x1, b[2]);
  }
  return { x0, x1, h: Math.max(1, -top) };
}
/**
 * 움직이는 자유 가구를 다시 그릴 칸 { x, y, w, h }(css px): 그린 칸(box)에 흔들림·그림자 몫을 더하고, 빛나는 가구면 빛무리가 움직이며
 * 닿는 데까지(glowBox). x·bottom·u = 그린 자리(가운데·바닥)와 한 칸 px(furnitureBox 의 u)
 */
export function furnitureDirty(box, x, bottom, u, shape) {
  const m = 0.3 * Math.max(box.w, box.h) + 10, g = glowBox(shape);
  const x0 = Math.min(box.x - m, g ? x + g[0] * u - 2 : Infinity), y0 = Math.min(box.y - m, g ? bottom + g[1] * u - 2 : Infinity);
  const x1 = Math.max(box.x + box.w + m, g ? x + g[2] * u + 2 : -Infinity), y1 = Math.max(box.y + box.h + m, g ? bottom + g[3] * u + 2 : -Infinity);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function furnitureBox(kind, S, slotW, shape) {
  if (kind === "free") {
    if (!shape || !Array.isArray(shape.parts) || !shape.parts.length) return { u: 0, w: 0, h: 0, fit: 1 };
    const b = freeExtent(shape), ew = 2 * Math.max(Math.abs(b.x0), Math.abs(b.x1), 0.5), eh = b.h, u0 = (CAT * S) / FREE_U;
    const u = slotW > 0 && ew * u0 > 0.9 * slotW ? (0.9 * slotW) / ew : u0;
    return { u, w: ew * u, h: eh * u, fit: u / u0 };
  }
  const a = FURNITURE_ART[kind], [ew, eh] = EXTENT[kind];
  let u = (a.size * CAT * S) / a.span;
  if (slotW > 0 && ew * u > 0.9 * slotW) u = (0.9 * slotW) / ew;
  return { u, w: ew * u, h: eh * u, fit: u / ((a.size * CAT * S) / a.span) };
}

/**
 * 캣휠 바퀴 원(px): 바닥에서 가운데까지 dy(위가 음수)·테 바깥 반지름 r·테 안쪽 반지름 rIn. 안에 든 고양이를 r 원으로 잘라 꼬리가 테 밖으로
 * 안 나오게(사용자), 안에서 폴짝할 땐 머리 끝이 rIn 원 안에 머물게(사용자)
 */
export function wheelCircle(S, slotW) {
  const { u } = furnitureBox("wheel", S, slotW);
  return { dy: WHEEL_CY * u, r: WHEEL_RIM[1] * u, rIn: WHEEL_RIM[0] * u };
}

/**
 * 상자 입구(px, 가운데·바닥 기준): 앞벽 왼쪽·오른쪽 끝 x0·x1, 앞벽 테두리 높이 rim(위가 음수). 안에 든 고양이를 테두리 아래에선
 * 이 폭 밖을 잘라 몸·털이 상자 옆으로 안 비치게(사용자). 테두리 위(머리·귀·걸친 앞발)는 그대로
 */
export function boxOpening(S, slotW) {
  const { u } = furnitureBox("box", S, slotW);
  return { x0: -11 * u, x1: 11 * u, rim: BOX_RIM * u };
}

/** 올라앉는 면(px, 가운데 x·바닥 y 기준): 엔진이 캣타워·소파 위에 앉을 때. 칸 맞춤으로 줄면 면도 같이 */
export function furnitureSurfaces(kind, S, slotW, list, shape) {
  // 면 목록은 가구 항목이 주면 그것(자유 가구 uses 의 perch 등, docs/neko-furniture-free.md §8), 없으면 종류 표
  const { fit } = furnitureBox(kind, S, slotW, shape), k = CAT * S * fit, src = Array.isArray(list) ? list : FURNITURE_ART[kind]?.surfaces || [];
  return src.map((s) => ({ y: s.y * k, x0: s.x0 * k, x1: s.x1 * k, ...(s.hold ? { hold: true } : {}), ...(s.off ? { off: true } : {}) }));
}
/** 자유 가구 면(perch, 높이 py: 위가 음수 FREE_U 칸)에 앉은 고양이(키 0.8)가 무대(바닥 floorY) 위로 안 나가나. u = 그 가구 한 칸 px */
export const perchFits = (py, u, S, floorY) => -py * u + 0.8 * CAT * S + 4 <= floorY;
/**
 * 자유 가구의 올라앉는 면(perch 쓰임새 → furnitureSurfaces 의 list, 고양이 키 단위). 물건도 얹는다(hold). 이 무대에서 앉은 고양이가
 * 무대 위로 나가는 면은 off(엔진·빈 방 모두 안 쓴다) — 번호는 그대로 둬, 무대가 다른 기기에서도 같은 번호가 같은 면이다
 */
export function freeSurfaces(uses, S, slotW, shape, floorY) {
  const u = furnitureBox("free", S, slotW, shape).u;
  return (uses || []).filter((x) => x.u === "perch").map((x) => ({ y: -x.y / FREE_U, x0: x.x0 / FREE_U, x1: x.x1 / FREE_U, hold: true, ...(x.soft ? { soft: true } : {}), ...(perchFits(x.y, u, S, floorY) ? {} : { off: true }) }));
}

const rgb = (hex) => { const n = parseInt(hex.replace("#", ""), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const INK = [58, 44, 52], WHITE = [255, 255, 255];
/** 고리(r0~r1)를 gift-shape 원과 같은 칠(위 밝게·아래 INK, 반지름 r1 원의 높이에 걸친 그라데이션)로 — 캣휠 앞 겹이 뒤 겹과 똑같이 보이게 */
function ring(g, cx, cy, r0, r1, c) {
  const gr = g.createLinearGradient(0, cy - r1, 0, cy + r1);
  gr.addColorStop(0, `rgb(${mix(c, WHITE, 0.3)})`); gr.addColorStop(0.45, `rgb(${c})`); gr.addColorStop(1, `rgb(${mix(c, INK, 0.16)})`);
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r1, 0, Math.PI * 2); g.arc(cx, cy, r0, 0, Math.PI * 2, true); g.fill();
}
const BROWN = [176, 122, 74], RAIL = mix([167, 163, 156], INK, 0.32); // gift-shape 의 brown·gray.dark

/**
 * 포인트 색(#rrggbb) → 가구 색(사용자: 강조 색과 같은 계열로 자연스럽게): 색상(hue)은 그대로, 채도는 sMax 까지, 밝기는 l(0~1).
 * 아무 색을 골라도(형광·아주 진한 색) 가구 그림체의 차분한 파스텔에 맞는다. 포인트 색이 없으면 ""
 */
export function accentTone(hex, sMax, l) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return "";
  const [r, g, b] = rgb(hex).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, L = (mx + mn) / 2;
  const h = !d ? 0 : mx === r ? (((g - b) / d) % 6 + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s = Math.min(d ? d / (1 - Math.abs(2 * L - 1)) : 0, sMax), c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = l - c / 2;
  const [R, G, B] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return `#${[R, G, B].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}
/** 가구마다 포인트 색 계열(밝기·채도 상한): 소파 천은 넓어 차분하게, 방석·발바닥·테이프는 조금 더 또렷하게 */
const TONE = { sofa: [0.45, 0.64], cushion: [0.6, 0.66], paw: [0.62, 0.6], runner: [0.5, 0.7] };
const toneOf = (accent, k, dflt) => accentTone(accent, TONE[k][0], TONE[k][1]) || dflt;

/**
 * 가구 하나를 (x, bottom) 에 그린다. S = 무대 배율.
 * o: on(조명 켜짐) · accent(포인트 색 #rrggbb — 캣타워 방석·캣휠 발바닥·소파 천·상자가 그 계열) · spin(캣휠 각, 라디안) ·
 *    layer("back"·"front"·"all" — 상자·캣휠은 두 겹(고양이가 안에 들면 그 사이에), 나머지는 back 이 전부·front 는 없음) ·
 *    slotW(칸 폭, 칸 맞춤) · shadow(바닥 그림자 색) · t(자유 가구의 움직임 시각 — gift-shape motionNow, 없으면 멈춘 그림)
 */
export function drawFurniture(g, kind, x, bottom, S, o = {}) {
  if (!FURNITURE_ART[kind] && kind !== "free") return;
  const box = furnitureBox(kind, S, o.slotW, o.shape), { u, w } = box, layer = o.layer || "all", edge = edgeBlur(g, Math.max(box.w, box.h)); // 가장자리 그림자: 그린 크기를 따른다
  if (kind === "free" && !u) return;
  const back = layer !== "front", front = layer !== "back";
  if (back && o.shadow !== null) { // 고양이와 같은 바닥 그림자
    g.save(); g.globalAlpha = 0.5; g.fillStyle = o.shadow || "rgba(20, 14, 24, 0.18)";
    if (!pixelEllipse(g, x, bottom + S, w * 0.48, 2.6 * S)) { g.beginPath(); g.ellipse(x, bottom + S, w * 0.48, 2.6 * S, 0, 0, Math.PI * 2); g.fill(); } // 픽셀 모드: 같은 도트 칸의 타원
    g.restore();
  }
  if (kind === "free") { // 자유 가구: 그림 전체가 뒤 겹, 앞 겹은 숨기 입구 앞에 다시 그릴 도형(o.front 번호)만
    // 비치는 앞 겹 도형: 앞 겹을 고양이 위에 또 그리는 동안(o.inV 0~1)은 뒤 겹에서 그만큼 뺀다 — 두 번 칠하면 고양이가 없는 데가 덜 비친다
    const dim = back && o.inV > 0 && Array.isArray(o.front) && o.shape.parts.some((p, i) => p.a < 1 && o.front.includes(i));
    if (back) drawShape(g, dim ? { ...o.shape, parts: o.shape.parts.map((p, i) => (p.a < 1 && o.front.includes(i) ? { ...p, a: p.a * (1 - o.inV) } : p)) } : o.shape, x, bottom, u, edge, o.t);
    if (front && layer === "front" && Array.isArray(o.front) && o.front.length) drawShape(g, { ...o.shape, glow: undefined, parts: o.shape.parts.filter((_, i) => o.front.includes(i)) }, x, bottom, u, edge, o.t); // 빛무리는 뒤 겹에서 한 번만(앞 겹에 또 그리면 안에 든 고양이 위로 번진다)
    return;
  }
  if (kind === "box") {
    const c = boxTones(o.accent);
    if (back) drawShape(g, { v: 1, parts: BOX_BACK(c) }, x, bottom, u, edge);
    if (front) drawShape(g, { v: 1, parts: BOX_FRONT(c) }, x, bottom, u, edge);
    return;
  }
  if (kind === "wheel") {
    const cy = bottom + WHEEL_CY * u;
    if (back) {
      drawShape(g, { v: 1, parts: WHEEL_STILL }, x, bottom, u, edge, null, false, true); // 납작한 원판이라 둥근 음영을 안 입힌다
      g.save(); g.translate(x, cy); g.rotate(o.spin || 0);
      drawShape(g, { v: 1, parts: WHEEL_SPIN(toneOf(o.accent, "paw", "white")) }, 0, 0, u, 0, null, false, true);
      g.restore();
    }
    if (front) {
      ring(g, x, cy, WHEEL_RIM[0] * u, WHEEL_RIM[1] * u, BROWN);
      ring(g, x, cy, WHEEL_RAIL[0] * u, WHEEL_RAIL[1] * u, RAIL);
      g.save(); g.translate(x, cy); g.rotate(o.spin || 0);
      drawShape(g, { v: 1, parts: WHEEL_MARKS }, 0, 0, u, 0, null, false, true);
      g.restore();
    }
    return;
  }
  if (!back) return;
  if (kind === "lamp") drawShape(g, { v: 1, parts: LAMP_PARTS(!!o.on), ...(o.on ? { glow: "yellow" } : {}) }, x, bottom, u, edge);
  else if (kind === "cattower") {
    drawShape(g, { v: 1, parts: TOWER_PARTS }, x, bottom, u, edge);
    // 방석: 포인트 색 계열(없으면 보라). 위 밝게·아래 살짝 어둡게 — 선물 그림과 같은 입체
    const c = rgb(toneOf(o.accent, "cushion", "#a98ad8")), cx = x + TOWER_CUSHION.x * u, cy = bottom + TOWER_CUSHION.y * u;
    const ry = TOWER_CUSHION.ry * u, gr = g.createLinearGradient(0, cy - ry, 0, cy + ry);
    gr.addColorStop(0, `rgb(${mix(c, [255, 255, 255], 0.3)})`); gr.addColorStop(1, `rgb(${mix(c, [58, 44, 52], 0.18)})`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, TOWER_CUSHION.rx * u, ry, 0, 0, Math.PI * 2); g.fill();
  } else if (kind === "sofa") drawShape(g, { v: 1, parts: SOFA_PARTS(toneOf(o.accent, "sofa", "blue")) }, x, bottom, u, edge);
  else if (kind === "table") drawShape(g, { v: 1, parts: TABLE_PARTS(toneOf(o.accent, "runner", "white")) }, x, bottom, u, edge);
}
