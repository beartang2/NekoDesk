/**
 * 놓아 둔 선물의 크기·자리 계산과 그리기(엔진 없이도). 엔진과 모니터별 선물 창이 같이 쓴다 — 계산이 같아야
 * 고양이가 다른 모니터로 건너가 엔진이 그 모니터 선물을 이어받을 때 선물이 튀지 않는다. 설계: docs/neko-gifts.md §4
 *
 * geom = { W, floorY, S }: 무대 폭(px)·바닥 y(px)·배율. 자리는 비율이다 — 바닥: u = 양끝 여백을 뺀 폭 비율,
 * 벽: u 와 v = 바닥 위 쓸 수 있는 높이 비율(0~1).
 */
import { shapeCell, validateShape, shapeBounds, shapeTop, drawShape, edgeBlur, hasMotion, motionNow, glowBox, setShapePixel, pixelEllipse } from "./gift-shape.js";
import { motionOf, onStir } from "./stir.js";
import { pixelCell, pixelFine } from "./pixelate.js";
import { roomWindows, windowBox } from "./room-window.js";
import { voxelStage } from "./stage-scale.js";

export const DECOR_SIZE = 96;  // 한 변(S 단위). 32 → 64 → 96: 사용자가 두 번 키웠다(아직 작다). 배율 0.5~3 은 이 기준
export const WALL_GAP = 18;    // 물건 바닥이 바닥에서 이만큼(S) 넘게 떠 있으면 벽 영역이다(그 아래는 바닥에 놓인다)
/**
 * 벽에 걸기(사용자: 물건을 들고 벽의 한 자리에서 잠깐 가만히 있으면 링이 차고, 다 차면 그 자리에 걸린다 — 액자와 다른 물건을 나누지 않는다).
 * 움직이는 동안은 안 걸려서 들고 휘두르거나 던지고 놀 수 있다. 엔진 무대·빈 방 그림·마당 선물 창이 같이 쓴다.
 *   HANG_SLOP  '가만히'의 허용 거리(css px): 처음 멈춘 자리에서 이만큼 안. 꾹 눌러 메뉴(HOLD_SLOP)와 같은 8 — 손가락·트랙패드가 가만히
 *              있어도 떨리는 만큼. 넘으면 링이 처음부터 다시 찬다(그 자리가 새 기준)
 *   HANG_WAIT  멈춘 뒤 링이 보이기까지(ms): 휘두르다 잠깐 방향을 바꾸는 멈춤(던지기 판정 THROW_STILL 90ms 의 두 배쯤)에 링이 번쩍이지 않게
 *   HANG_FILL  링이 차는 시간(ms): 합쳐 0.8초 — 꾹 눌러 메뉴(0.5초)보다 길어 실수로 안 걸리고, 걸려고 기다리기엔 지루하지 않다
 * 벽 영역 = 물건 바닥이 WALL_GAP 넘게 뜬 곳(가구 윗면에 얹힐 자리는 빼고 — spotOf 가 "wall" 인 곳). 마당은 벽이 없지만 같은 경계를 쓴다
 * (공중에 압정으로 — 마당 액자와 같은 모습)
 */
export const HANG_SLOP = 8, HANG_WAIT = 200, HANG_FILL = 600;
/**
 * 끄는 동안 틈틈이 부른다(프레임마다). st = 지난 상태(없으면 null) → 새 상태 { x, bottom, t0, p }: p = 링이 찬 만큼 0~1(1 이면 건다).
 * o = { x, bottom(물건 자리), wall(벽 영역인가), started(끌기가 시작됐나 — 누른 자리에서 HOLD_SLOP 넘게 움직인 뒤) }, now = ms.
 * 벽이 아니거나 아직 끌기 전이면 null — 꾹 눌러 메뉴(안 움직이고 누르고 있기)와 겹치지 않는다
 */
export function hangStep(st, o, now) {
  if (!o.wall || !o.started) return null;
  if (!st || Math.hypot(o.x - st.x, o.bottom - st.bottom) > HANG_SLOP) return { x: o.x, bottom: o.bottom, t0: now, p: 0 };
  return { ...st, p: clamp((now - st.t0 - HANG_WAIT) / HANG_FILL, 0, 1) };
}
/**
 * 걸기 링: 든 물건 둘레에 얇은 원, p 만큼 위에서부터 시계 방향으로 찬다. 글자 없이 링만. 밝은 바탕엔 고양이 그림자와 같은 보랏빛 갈색,
 * 어두운 바탕엔 흰색. still(움직임 줄이기)이면 차오르는 호 없이 흐린 원만 보이다 걸린다
 */
export function paintHangRing(g, L, p, S, dark = false, still = false) {
  if (!(p > 0)) return;
  const r = clamp(Math.max(L.w, L.h) / 2 + 6 * S, 16 * S, 90 * S), cy = L.bottom - L.h / 2, ink = dark ? "255, 255, 255" : "58, 44, 52";
  const cell = g.getTransform ? shapeCell(g) : 0;
  if (cell > 0) { // 픽셀 모드: 매끈한 원이 도트 위에 얹히지 않게 칸으로 찍는다
    const m = g.getTransform(), k = m.a || 1, X = L.x * k + m.e, Y = cy * (m.d || 1) + m.f, R = r * k, w = Math.max(cell * 0.62, 1.25 * S * k), n = Math.ceil((R + w) / cell) + 1, i0 = Math.round(X / cell), j0 = Math.round(Y / cell);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const dx = i + 0.5, dy = j + 0.5; if (Math.abs(Math.hypot(dx, dy) * cell - R) > w) continue;
      const turn = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1; g.fillStyle = `rgba(${ink}, ${!still && turn < p ? 0.8 : 0.22})`; g.fillRect((i0 + i) * cell, (j0 + j) * cell, cell, cell);
    }
    g.restore(); return;
  }
  g.save(); g.lineWidth = 2.5 * S; g.lineCap = "round";
  g.strokeStyle = `rgba(${ink}, 0.22)`; g.beginPath(); g.arc(L.x, cy, r, 0, Math.PI * 2); g.stroke();
  if (!still) { g.strokeStyle = `rgba(${ink}, 0.8)`; g.beginPath(); g.arc(L.x, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); g.stroke(); }
  g.restore();
}
/** 물건 크기(실제 크기를 모델이 고름). 큰 것도 고양이 몸(길이 약 100)보다 작게 */
export const SIZE_K = { small: 0.6, medium: 1, large: 1.45 };
export const sizeK = (size) => (Object.hasOwn(SIZE_K, size) ? SIZE_K[size] : 1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** 사용자 배율(선물함 슬라이더): 0.5~3(새 기본 기준 = 예전 크기의 1~6배), 이상한 값은 1 */
export const SCALE_MIN = 0.5, SCALE_MAX = 3;
export const clampScale = (s) => (typeof s === "number" && Number.isFinite(s) ? clamp(s, SCALE_MIN, SCALE_MAX) : 1);
/** 선 고양이 키(귀 끝까지, S 단위). 마당 상한의 기준 */
export const CAT_H = 100;
/**
 * 자리별 물건 높이 상한(px, 사용자 확정): 방(sidebar)은 방 높이의 80%, 거실(dock)은 띠 높이, 마당(screen)은 고양이 키의 3배.
 * g = { floorY, S }(floorY 는 무대 바닥 = 방·띠 높이쯤). 장소를 모르면 상한 없음
 *
 * 방은 방 높이로 고양이 크기가 정해진다. 배율 1(S = floorY/240)일 때 방 높이의 80% = 고양이 키의 1.92배이고, 거실도 같은 고양이 대비로 묶는다 —
 * 띠 높이 전부(고양이 키 2.4배)까지 키우면 맥 방에서 보던 것보다 크고, 화면을 채운 폰 가로 거실에선 더 커 보였다(사용자).
 * 맥 거실·폰 세로 거실·폰 가로 모두 큰 선물은 고양이 키의 1.92배에서 멈춘다(띠가 그보다 낮으면 띠 높이)
 */
export const ROOM_CAP_CATS = (0.8 * 240) / CAT_H;
export function capPx(at, g) {
  if (at === "screen") return 3 * CAT_H * g.S;
  // 방: 고양이 키 1.92배(방 배율 0.82 라 S ≤ 0.82·바닥/240 — 맥·폰 모두 방 높이의 66% 쯤, stage-scale ROOM_K). 방 높이의 80% 는 그 위 안전선
  if (at === "sidebar") return Math.min(Math.max(0, 0.8 * g.floorY), ROOM_CAP_CATS * CAT_H * g.S);
  if (at === "dock") return Math.min(Math.max(0, g.floorY), ROOM_CAP_CATS * CAT_H * g.S);
  return Infinity;
}
/**
 * 고양이보다 높은 거실(폰을 가로로 돌린 화면): 띠가 높아도 고양이는 S 1.4 에서 멈추고 선물도 고양이 대비로 같이 커져, 화면 폭에
 * 비해 세로 거실보다 1.4배쯤 커 보였다. 이런 거실에서는 선물을 고양이 대비 70% 로(사용자가 그림 두 장을 보고 골랐다).
 * 맥 거실·폰 세로 거실은 띠가 240 을 안 넘어 해당 없다
 */
export const TALL_DOCK_Y = 1.4 * 240;
export const TALL_DOCK_K = 0.7;
const tallK = (at, g) => (at === "dock" && g.floorY > TALL_DOCK_Y ? TALL_DOCK_K : 1);
/**
 * 그릴 배율 k = 크기(소·중·대) × 사용자 배율(× 높은 거실 70%), 그 자리 상한(높이)까지. capped = 상한에 걸렸나(저장값은 그대로).
 * 마당(screen)의 물건은 고양이 크기를 따라가지 않는다(사용자: 마당은 화면 크기가 고정이니 고양이 크기에 비율 맞출 필요 없다 — 액자부터,
 * 다른 물건도 같게) — 배율 1 의 크기로 잰 k 를 지금 S 로 나눠, 그릴 때(decorDims 가 S 를 곱한다) 고양이 크기와 상관없이 같은 크기가 된다.
 * 크기는 물건별 배율로만 바뀐다. 방·거실은 방 높이에 맞춰 고양이 크기가 정해지는 구조라 그대로 따라간다
 */
export function decorK(shape, size, scale, at, g) {
  if (at === "screen" && g.S !== 1) {
    const r = decorK(shape, size, scale, at, { ...g, S: 1 });
    return { k: r.k / Math.max(1e-6, g.S), capped: r.capped };
  }
  const k0 = sizeK(size) * clampScale(scale) * tallK(at, g), h1 = decorDims(shape, 1, g.S).h, kMax = capPx(at, g) / Math.max(1e-6, h1);
  return k0 > kMax ? { k: kMax, capped: true } : { k: k0, capped: false };
}

/** 물건 한 개의 크기(px)와 그리기 배율 u */
export function decorDims(shape, k, S) {
  const bd = shapeBounds(shape), u = (DECOR_SIZE * k * S) / Math.max(bd.w, bd.h);
  return { bd, u, w: bd.w * u, h: bd.h * u };
}
export const decorM = (S) => 16 * S;
/**
 * 가구 칸(docs/neko-furniture.md §4·§6): 방(sidebar) 2칸·거실(dock) 4칸, 마당은 없다. 무대 폭을 칸 수로 똑같이 나눈 자리 —
 * [{ x: 칸 가운데, w: 칸 폭 }](무대 px). 가구는 칸 바닥 가운데에 놓이고, 칸 폭의 90% 를 넘으면 줄여 그린다(furniture-art)
 */
export const FURNITURE_SLOTS = { sidebar: 2, dock: 4 };
export function furnitureSlots(at, W) {
  const n = FURNITURE_SLOTS[at] ?? 0, w = n ? W / n : 0;
  return Array.from({ length: n }, (_, i) => ({ x: (i + 0.5) * w, w }));
}
/** 놓인 가구의 가로 가운데와 칸 폭. 복셀 방에서는 자유 자리(u — 방 폭의 비율)가 있으면 거기, 2D 방은 늘 칸이다. 칸이 없으면 undefined */
export function furnitureX(place, W) {
  const s = furnitureSlots(place.at, W)[place.slot];
  return s && Number.isFinite(place.u) && voxelStage(place.at) ? { x: place.u * W, w: s.w } : s;
}
/** 벽 v = 1 이면 물건 위가 무대 위에서 10 아래 */
export const wallSpan = (h, g) => Math.max(1, g.floorY - h - 10 * g.S);
/**
 * 자리(면·비율) → 그릴 자리(가운데 x, 바닥 y). 방·거실 벽에 건 것(d.at, 폭 w 를 알 때)은 날씨 창문과 겹치면 비켜 건다(clearWindows) —
 * 받은 자리·창 크기가 바뀐 때도 같은 규칙이라 그릴 때 한다. 끌어 놓을 땐 비킨 자리를 저장한다(hungSpot). 무대 높이는 바닥 + 6(엔진 resize 와 같다)
 */
export function decorAt(d, h, g, w = 0) {
  const m = decorM(g.S), x = m + d.u * Math.max(0, g.W - 2 * m);
  if (d.surface === "furniture") { // 가구 윗면 위(탁자): 그 면이 무대에 없으면 바로 아래 바닥(u)
    const t = topOf(g, d.fid, d.i);
    if (t) { const half = Math.min(w / 2, (t.x1 - t.x0) / 2); return [clamp(t.x0 + (d.fu ?? 0.5) * (t.x1 - t.x0), t.x0 + half, t.x1 - half), t.y]; }
  }
  if (d.surface !== "wall") return [x, g.floorY];
  const bottom = g.floorY - (d.v ?? 0.5) * wallSpan(h, g);
  return w > 0 ? clearWindows(x, bottom, w, h, roomWindows(d.at, g.W, g.floorY + 6).map(windowBox), g) : [x, bottom];
}
/**
 * 벽에 건 것(가운데 x, 바닥 bottom, w×h)이 창(그린 테두리 칸)과 겹치면 위·아래·왼쪽·오른쪽 중 가장 조금 움직여 안 겹치는 쪽으로
 * 민다(사용자: 창 근처에 걸면 아래로 꺼졌다). 민 자리가 벽 밖(무대 위 10·S·바닥선·무대 옆 끝)이거나 다른 창과 겹치면 다음으로
 * 가까운 쪽, 넷 다 안 되면 창턱 아래(바닥선까지). 테두리에 맞닿는 건 겹침이 아니다(0.5px 여유 — 비율로 저장했다 읽어도 같게)
 */
function clearWindows(x, bottom, w, h, wins, g) {
  const E = 0.5, m = decorM(g.S);
  const hit = (cx, b) => wins.find((r) => cx + w / 2 > r.x0 + E && cx - w / 2 < r.x1 - E && b > r.y0 + E && b - h < r.y1 - E);
  const r = hit(x, bottom);
  if (!r) return [x, bottom];
  const fits = ([cx, b]) => cx >= Math.max(m, w / 2) - E && cx <= Math.min(g.W - m, g.W - w / 2) + E && b - h >= 10 * g.S - E && b <= g.floorY + E && !hit(cx, b);
  const ways = [[r.x0 - w / 2, bottom], [r.x1 + w / 2, bottom], [x, r.y0], [x, r.y1 + h]];
  const best = ways.sort((a, b) => Math.abs(a[0] - x) + Math.abs(a[1] - bottom) - Math.abs(b[0] - x) - Math.abs(b[1] - bottom)).find(fits);
  return best ?? [x, Math.min(g.floorY, r.y1 + h)];
}
/**
 * 끌어 놓은 벽 자리를 그려질 자리(창을 비킨 자리)의 비율로 — 저장해 맥·폰이 같은 자리에서 시작한다. 벽이 아니면 그대로.
 * at = 장소(방·거실만 창이 있다), w·h = 그릴 칸
 */
export function hungSpot(spot, h, g, w, at) {
  if (spot.surface !== "wall") return spot;
  const [x, bottom] = decorAt({ ...spot, at }, h, g, w), m = decorM(g.S);
  return { surface: "wall", u: clamp((x - m) / Math.max(0, g.W - 2 * m) || 0, 0, 1), v: clamp((g.floorY - bottom) / wallSpan(h, g), 0, 1) };
}
/**
 * 물건을 얹는 가구 윗면(사용자: 탁자 위에 물건을 둔다). g.tops = [{ fid(가구 id), i(면 번호), x0, x1, y }](무대 px, 면 위가 y).
 * 엔진은 놓인 가구의 hold 면에서, 빈 방·선물함 끌어 놓기는 가구 저장 값에서 같은 식으로 만든다(furnitureSurfaces)
 */
const topOf = (g, fid, i) => (g.tops || []).find((t) => t.fid === fid && t.i === i) || null;
/** 끌어 놓을 때 물건 바닥이 윗면에서 이만큼(S) 안이면 그 위에 얹는다 */
export const ON_TOP_SNAP = 22;
/** 끄는 중인 물건(높이 h)을 무대 안에 묶는다: 양끝 여백 안, 바닥 아래로는 안 내려가고 무대 위로도 안 나간다 */
/**
 * 던진 물건이 바닥으로 떨어진다 — 고양이를 던졌을 때와 같은 중력·최고 속도(엔진 GRAV·FALL_VMAX), 바닥에서 FALL_BOUNCE 만큼 튕긴다.
 * 액자 아닌 물건을 벽 쪽에 놓으면 이걸로 떨어뜨린다(사용자, 0.1.24). 엔진과 빈 방 그림(RoomGifts)이 같이 쓴다.
 * f = { x, bottom, vx, vy }(무대 px, px/초)를 고친다. 바닥에 내려앉아 멈추면 true
 */
export const FALL_G = 2050, FALL_VMAX = 1500, FALL_BOUNCE = 0.35;
export function fallStep(f, dt, g) {
  const S = g.S, m = decorM(S);
  f.vy = Math.min(f.vy + FALL_G * S * dt, FALL_VMAX * S);
  f.x += f.vx * dt; f.bottom += f.vy * dt;
  if (f.x < m) { f.x = m; f.vx = Math.abs(f.vx) * 0.5; } else if (f.x > g.W - m) { f.x = g.W - m; f.vx = -Math.abs(f.vx) * 0.5; }
  if (f.bottom >= g.floorY) {
    f.bottom = g.floorY;
    if (f.vy < 140 * S) { f.vy = 0; return true; }
    f.vy = -f.vy * FALL_BOUNCE; f.vx *= 0.75;
  }
  return false;
}
/**
 * 바닥에서 굴러간다(굴리기·던지기): 감쇠 1.6, 무대 끝에서 반만큼 튕기고 굴러간 만큼 돈다. 엔진과 빈 방 그림이 같이 쓴다.
 * f = { x(물건 가운데), vx, rot } 를 고친다. h = 물건 높이(굴림 반지름 h/2). 서면 true
 */
export function rollStep(f, dt, g, h) {
  const m = decorM(g.S) + h / 2;
  f.x += f.vx * dt; f.vx *= Math.exp(-dt * 1.6); f.rot = (f.rot || 0) + (f.vx / (h / 2)) * dt;
  if (f.x < m) { f.x = m; f.vx = Math.abs(f.vx) * 0.5; } else if (f.x > g.W - m) { f.x = g.W - m; f.vx = -Math.abs(f.vx) * 0.5; }
  if (Math.abs(f.vx) < 8 * g.S) { f.vx = 0; return true; }
  return false;
}
/**
 * 혼자 달리는 물건(shape.run, docs/neko-gifts.md §2): 바닥에 놓인 것만 — 벽·가구 윗면 위·액자는 제자리 움직임만.
 * 가만히 있다가 톡 건드리면(stir kick) 한쪽으로 차이듯 달려(runKick) 굴리기와 같은 감쇠·끝 튕김(rollStep — 무대·모니터 끝을 넘지 않는다)으로 서고,
 * 구르지 않고(각도 그대로) 통통 뛴다(runHop). 선 자리는 던진 것처럼 저장·동기화된다. 엔진 무대·빈 방 그림·마당 선물 창이 같이 쓴다
 */
export const isRunner = (d) => !!(d && d.shape && d.shape.run === true) && !d.frame && d.surface !== "wall" && d.surface !== "furniture";
/** 한 번 달린 뒤 이만큼(초)은 또 건드려도 안 달린다 — 쫓아가 친 네코가 끝없이 다시 달리게 하지 않게 */
export const RUN_REST = 15;
/** 달리기 첫 빠르기(px/초, 부호 = 방향): 끝 쪽에 있으면 안쪽으로, 아니면 아무 쪽. 감쇠로 140~240·S px 쯤 가다 선다(짧게) */
export function runKick(x, g) {
  const dir = x < g.W * 0.25 ? 1 : x > g.W * 0.75 ? -1 : Math.random() < 0.5 ? -1 : 1;
  return dir * (220 + Math.random() * 160) * g.S;
}
/** 달리는 동안 바닥에서 뜨는 높이(px): 간 거리로 정해 통통 뛴다 */
export const runHop = (x, S) => Math.abs(Math.sin(x / (10 * S))) * 3 * S;
/**
 * 놀다 멈춘 각도(라디안: 던지기·굴리기, 떨어져 누운 액자 ±π/2) — 놓인 자리(placed.rot)에 저장·동기화하는 값.
 * (−π, π] 로 접고 0.01 로 반올림한다. 이상한 값(손으로 고친 DB·다른 버전)은 0(똑바로)
 */
export function normRot(r) {
  if (typeof r !== "number" || !Number.isFinite(r)) return 0;
  return Math.round((r - 2 * Math.PI * Math.round(r / (2 * Math.PI))) * 100) / 100 || 0;
}
/**
 * 던지기(사용자: 바닥 물건을 흔들다 던지면 네코가 쫓아간다): 놓는 순간 이 빠르기(무대 px/초 ÷ S)를 넘으면 그 속도로 날아간다 —
 * 날다 떨어져 튕기고(fallStep) 바닥에선 굴러가 선다(rollStep). 느리면 지금처럼 그 자리에 놓는다. 액자는 안 던진다
 */
export const THROW_MIN = 520, THROW_MAX = 1400, THROW_STILL = 90; // THROW_STILL: 놓기 전 이만큼(ms) 손이 멈춰 있었으면 던지지 않는다
/** 던지는 속도: THROW_MAX 로 묶고, 위로는 물건 꼭대기가 무대 위(10·S)를 안 넘을 만큼만 — 무대 밖으로 사라졌다 떨어지지 않게 */
export function throwVel(vx, vy, bottom, h, g) {
  const lim = THROW_MAX * g.S, up = Math.sqrt(2 * FALL_G * g.S * Math.max(0, bottom - h - 10 * g.S));
  return [clamp(vx, -lim, lim), clamp(vy, -Math.min(lim, up), lim)];
}
export const clampDrag = (h, g, x, bottom) => [clamp(x, decorM(g.S), g.W - decorM(g.S)), clamp(bottom, h + 10 * g.S, g.floorY)];
/** 던진 액자가 미끄러지다 서는 빠르기(1/s) — 놓은 빠르기 v 로 v/GLIDE_K 만큼 간다 */
export const GLIDE_K = 5;
/**
 * 던진 액자(마당): 중력 없이 미끄러지다 선다 — 사용자가 던진 액자는 멈춘 자리에 걸린다(떨어지는 건 고양이가 쳤을 때만). f = { x, bottom, vx, vy }
 * (물건 가운데·바닥, px/s). 화면 안(끌기와 같은 묶음)에서만 가고, 끝에 닿으면 그 방향은 멈춘다. 서면 true
 */
export function glideStep(f, dt, g, h) {
  const k = Math.exp(-GLIDE_K * dt), tx = f.x + f.vx * dt, tb = f.bottom + f.vy * dt;
  const [x, bottom] = clampDrag(h, g, tx, tb);
  f.vx = x === tx ? f.vx * k : 0;
  f.vy = bottom === tb ? f.vy * k : 0;
  f.x = x; f.bottom = bottom;
  return Math.hypot(f.vx, f.vy) < 30 * g.S;
}
/** 끌어 들어 올린 모양: 조금 크고 가장자리 그림자가 더 흐리다. 바닥 가까이면 바닥 그림자 */
const LIFT = 1.08;
export const LIFT_EDGE = 1.75;
const liftedOnFloor = (bottom, g) => g.floorY - bottom < WALL_GAP * g.S;
/** 무대의 한 점(물건 가운데 x, 바닥 y) → 자리(면·비율). 바닥 가까이면 바닥, 높이 띄우면 벽 */
export function spotOf(x, bottom, h, g) {
  const m = decorM(g.S), u = clamp((x - m) / Math.max(1, g.W - 2 * m), 0, 1);
  // 가구 윗면 위: u 는 바로 아래 바닥 자리(모르는 자리를 바닥으로 읽는 옛 버전은 거기에 둔다)
  for (const t of g.tops || []) {
    if (x >= t.x0 && x <= t.x1 && Math.abs(bottom - t.y) < ON_TOP_SNAP * g.S) return { surface: "furniture", fid: t.fid, i: t.i, fu: clamp((x - t.x0) / Math.max(1, t.x1 - t.x0), 0, 1), u };
  }
  return g.floorY - bottom < WALL_GAP * g.S ? { surface: "floor", u } : { surface: "wall", u, v: clamp((g.floorY - bottom) / wallSpan(h, g), 0, 1) };
}

/**
 * 물건 하나를 g 에 그린다. L = { bd, u, w, h, x, bottom, onFloor }(decorDims + 자리).
 * o: shadow 색, sc 뿅 배율 [x, y], rot 구르기, wob 흔들림, edge 가장자리 그림자 세기(기본 1, 든 것은 LIFT_EDGE — 흐림은 그린 크기를 따른다: edgeBlur),
 *    t 움직임 시각(motionNow — 움직이는 물건, 없으면 멈춘 그림)
 *    air 떨어지는 중 — 떠 있는 만큼 그림자가 작고 옅다
 *    frame 액자 선물 — 픽셀 모드에서 틀만 도트로, 안의 그림은 원래대로(gift-shape drawShape)
 */
export function paintDecor(g, shape, L, geom, o = {}) {
  const { bd, u, h, x, bottom, onFloor } = L, S = geom.S, sc = o.sc || [1, 1];
  if (onFloor) { // 고양이와 같은 바닥 그림자(가구 윗면 위면 그 면에)
    // air: 떨어지는 중이다 — 떠 있는 만큼 그림자가 작고 옅다(닿으면 제 크기)
    const sh = o.air ? 1 / (1 + Math.max(0, (L.shadowY ?? geom.floorY) - bottom) / (Math.max(h, 1) * 0.9)) : 1;
    g.save(); g.globalAlpha = 0.5 * sh; g.fillStyle = o.shadow || "rgba(20, 14, 24, 0.18)";
    const sy = (L.shadowY ?? geom.floorY) + 1 * S, srx = L.w * 0.5 * (0.55 + 0.45 * sh);
    if (!pixelEllipse(g, x, sy, srx, 2.6 * S)) { g.beginPath(); g.ellipse(x, sy, srx, 2.6 * S, 0, 0, Math.PI * 2); g.fill(); } // 픽셀 모드: 같은 도트 칸의 타원
    g.restore();
  }
  if (sc[0] <= 0.002 || sc[1] <= 0.002) return;
  g.save();
  g.translate(x, bottom); g.scale(sc[0], sc[1]); g.translate(-x, -bottom);
  // 굴러가면 가운데를 축으로 돌고(rot), 앞발로 톡 치면 바닥을 축으로 흔들린다(wob)
  g.save();
  g.translate(x, bottom - h / 2); g.rotate(o.rot || 0); g.translate(-x, -(bottom - h / 2));
  g.translate(x, bottom); g.rotate(o.wob || 0); g.translate(-x, -bottom);
  // 바닥에 누운 액자(lie): 칸(L.w·L.h)은 가로세로가 바뀐 것 — 그림은 칸 가운데에 두고 돌린다(o.rot ±90°)
  drawShape(g, shape, x - ((bd.x0 + bd.x1) / 2) * u, L.lie ? bottom - h / 2 + L.h0 / 2 : bottom, u, edgeBlur(g, Math.max(L.w, L.h), o.edge ?? 1), o.t, !!o.frame);
  g.restore();
  // 벽에 건 것: 그린 모양의 맨 위 가장자리에 작은 압정. h(칸)는 회전한 네모·타원을 넉넉히 잡아 실제보다 높다.
  // pin false = 벽 높이로 들었지만 걸리지 않는 것(방·거실의 액자 아닌 물건 — 놓으면 떨어진다, 0.1.24)
  if (!onFloor && L.pin !== false) {
    const top = bottom + shapeTop(shape) * u;
    g.fillStyle = "#8f8a86";
    if (!pixelEllipse(g, x, top + 1.5 * S, 1.8 * S, 1.8 * S)) { // 픽셀 모드: 도트 한두 칸(반짝임은 칸보다 작아 뺀다)
      g.beginPath(); g.arc(x, top + 1.5 * S, 1.8 * S, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,255,255,0.6)"; g.beginPath(); g.arc(x - 0.5 * S, top + 1 * S, 0.7 * S, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
}

/** 놓인 물건(setDecor 와 같은 모양) → 그릴 자리 목록. 모양이 이상하면 검사에서 기본 모양으로 바뀐다.
 *  drag = { id, x, bottom }: 끄는 물건은 그 자리(clampDrag 로 묶은 값)에 들어 올린 모양으로 */
function layoutAll(items, geom, drag) {
  const lifts = [drag].flat().filter(Boolean); // 여럿일 수 있다(여기서 날아가는 것 + 다른 모니터에서 들고 온 것)
  return byPlaced(items).filter((d) => d && d.id != null && Number.isFinite(d.u)).map((d) => {
    const shape = validateShape(d.shape), dims = decorDims(shape, decorK(shape, d.size, d.scale, d.at, geom).k, geom.S), id = String(d.id), drag = lifts.find((o) => String(o.id) === id);
    if (drag) {
      const [x, bottom] = drag.free ? [drag.x, drag.bottom] : clampDrag(dims.h, geom, drag.x, drag.bottom); // free: 모니터 끝에 걸쳤거나 넘어갔다(carry)
      // 던져 날아가거나 굴러가는 중(fly)은 들어 올린 모양 없이 돈다(rot). 든 것은 아직 안 걸렸다 — 압정은 걸린 뒤에(링이 다 찬 뒤)
      return { id, shape, L: { ...dims, x, bottom, onFloor: liftedOnFloor(bottom, geom), pin: false }, lifted: !drag.fly, fly: !!drag.fly, rot: drag.rot || 0, ring: drag.fly ? 0 : drag.ring || 0 };
    }
    const on = d.surface === "furniture" && topOf(geom, d.fid, d.i); // 가구 윗면 위(그 면이 있을 때만, 없으면 바닥)
    // 바닥의 액자는 떨어진 것: 옆으로 눕는다(사용자가 다시 벽에 걸 때까지) — 칸 가로세로를 바꾸고 떨어진 쪽(rot 부호)으로 90° 돌려 그린다
    if (d.frame && !on && d.surface !== "wall") {
      const [x, bottom] = decorAt({ surface: "floor", u: clamp(d.u, 0, 1) }, dims.w, geom, dims.h);
      return { id, shape, L: { ...dims, w: dims.h, h: dims.w, h0: dims.h, lie: true, x, bottom, onFloor: true }, wall: false, rot: (Math.sign(normRot(d.rot)) || 1) * (Math.PI / 2) };
    }
    const spot = on ? { surface: "furniture", fid: d.fid, i: d.i, fu: d.fu, u: clamp(d.u, 0, 1) }
      : { surface: d.surface === "wall" ? "wall" : "floor", u: clamp(d.u, 0, 1), v: clamp(Number.isFinite(d.v) ? d.v : 0.5, 0, 1), at: d.at };
    const [x, bottom] = decorAt(spot, dims.h, geom, dims.w);
    // 놀다 멈춘 각도(placed.rot)로 그린다 — 엔진 무대와 같게. 벽에 건 것은 똑바로
    return { id, shape, L: { ...dims, x, bottom, onFloor: spot.surface !== "wall", ...(on ? { shadowY: bottom } : {}) }, wall: spot.surface === "wall", rot: spot.surface === "wall" ? 0 : normRot(d.rot) };
  });
}
const geomOf = ({ W, floorY, scale, tops }) => ({ W, floorY, S: clamp(Number.isFinite(scale) ? scale : 1, 0.35, 1.4), tops });
/**
 * 그리는 차례(뒤 것이 위): 액자끼리는 나중에 놓은(placed.t) 것이 위 — 다시 옮기면 그것이 나중에 놓은 것이 된다(사용자). 놓은 때가 없는
 * 액자(옛 것)와 액자 아닌 것은 지금 차례 그대로(정렬은 안정적이다). 누르기 판정(hitDecorAt)은 이 차례의 뒤에서부터라 위의 것이 잡힌다
 */
const byPlaced = (items) => [...(items || [])].sort((a, b) => (a?.frame ? a.t || 0 : 0) - (b?.frame ? b.t || 0 : 0));

/**
 * 엔진 없이 선물만 그린다(모니터별 선물 창). 캔버스를 W×H(css px) × dpr 로 맞추고 다 지운 뒤 그린다.
 * 멈춘 모양이다(뿅·흔들림·구르기 없음) — 바뀔 때만 부르면 된다. scale 은 엔진 setScale 과 같은 값.
 * 움직이는 물건(shape 의 mv)은 건드려서 움직이는 동안만 그 시각 모습으로(stir.js motionOf. t 를 주면 다 그 시각). 계속 그릴 땐 motionLoop 로, dirty = [[x, y, w, h]](css px,
 * movingBoxes)를 주면 그 칸만 지우고 다시 그린다 — 모니터를 덮는 마당 선물 창이 작은 물건 하나 때문에 통째로 다시 그려지지 않게.
 * drag = { id, x, bottom, ring }: 사용자가 끄는 물건(물건 가운데 x, 바닥 y). 엔진 끌기와 같게 묶고 들어 올린 모양으로 맨 위에. ring = 걸기 링이 찬 만큼(hangStep p).
 * pixel = 픽셀 모드의 도트 크기 이름("small"·"normal"·"large", 끄면 null — docs/neko-pixel-mode.md)
 * only = "wall": 벽에 건 것만(끄는 것 빼고) · "rest": 그 밖 — 벽 선물을 가구 밑 캔버스에 따로 그릴 때(빈 방, 사용자: 가구 위에 액자가 걸리지 않게)
 */
export function drawDecor(canvas, items, { W, H, floorY, scale, tops, dpr = 1, dark = false, drag = null, only = null, t, dirty = null, pixel = null }) {
  const geom = geomOf({ W, floorY, scale, tops }), bw = Math.round(W * dpr), bh = Math.round(H * dpr);
  const part = !!dirty && canvas.width === bw && canvas.height === bh; // 크기가 바뀌면 캔버스가 지워져 다 그린다
  if (!part && (canvas.width !== bw || canvas.height !== bh)) { canvas.width = bw; canvas.height = bh; }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  setShapePixel(g, pixel ? pixelCell(geom.S, dpr, pixel) : 0, pixel ? pixelFine(geom.S, dpr, pixel) : 1); // 픽셀 모드(도트 크기 이름): 네코와 같은 크기의 도트로, 속은 같은 가늘기로
  g.save();
  if (part) { g.beginPath(); for (const [x, y, w, h] of dirty) g.rect(x, y, w, h); g.clip(); }
  g.clearRect(0, 0, W + 1, H + 1);
  const shadow = dark ? "rgba(0, 0, 0, 0.32)" : "rgba(20, 14, 24, 0.18)";
  const all = layoutAll(items, geom, drag).filter((o) => !only || (!!o.wall && !o.lifted && !o.fly) === (only === "wall"));
  const framed = new Set((items || []).filter((d) => d && d.frame).map((d) => String(d.id))); // 액자 선물: 틀만 도트로
  for (const it of [...all.filter((o) => !o.lifted && !o.fly), ...all.filter((o) => o.lifted || o.fly)]) {
    const frame = framed.has(it.id), at = t === undefined ? motionOf(it.id) : t;
    paintDecor(g, it.shape, it.L, geom, it.lifted ? { shadow, sc: [LIFT, LIFT], edge: LIFT_EDGE, t: at, frame } : { shadow, rot: it.rot, t: at, frame });
    if (it.ring) paintHangRing(g, it.L, it.ring, geom.S, dark, motionNow() == null);
  }
  g.restore();
}

/** 움직이는 물건(shape 의 mv)이 그려지는 칸들 [[x, y, w, h]](css px, 흔들림·빛무리·그림자 몫만큼 넉넉히) — drawDecor 의 dirty */
export function movingBoxes(items, view) {
  const moving = (items || []).filter((d) => d && hasMotion(d.shape));
  const shapes = new Map(moving.map((d) => [d.id, d.shape]));
  return decorBoxes(moving, view).map((b) => {
    // 빛나는 물건: 빛무리가 움직이며 모양 칸 밖으로 나가는 만큼(칸 → px, 든 것은 조금 크게 그려 1.25배). 돌려 놓은 것도 덮게 사방 같은 여백
    const s = validateShape(shapes.get(b.id)), g = glowBox(s), sb = g && shapeBounds(s), M = Math.max(b.w, b.h);
    const reach = g ? Math.max(sb.x0 - g[0], g[2] - sb.x1, sb.top - g[1], g[3]) * (M / Math.max(sb.w, sb.h)) * 1.25 + 4 : 0;
    const p = Math.max(0.4 * M + 10, reach);
    return [b.x - p, b.y - p, b.w + 2 * p, b.h + 2 * p];
  });
}
/**
 * 건드려서 움직이는 물건이 있는 동안만 1초 20장쯤 tick() 을 부른다(ids = 이 그림에 있는 움직일 수 있는 물건). 다 멈추면 멈춘 모습으로 한 번 더 부르고
 * 쉰다 — 가만히 있는 동안은 rAF 도 안 건다. 누가 건드리면(stir) 다시 돈다. 움직임 줄이기면 안 돈다. 끄는 함수를 돌려준다
 */
export function motionLoop(ids, tick) {
  let raf = 0, last = 0;
  const awake = () => ids().some((id) => motionOf(id) != null);
  const step = (now) => {
    raf = 0;
    if (!awake()) { tick(); return; }
    raf = requestAnimationFrame(step);
    if (now - last < 48) return;
    last = now;
    tick();
  };
  const start = () => { if (!raf && awake()) raf = requestAnimationFrame(step); };
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null, off = onStir(start);
  if (mq && mq.addEventListener) mq.addEventListener("change", start);
  start();
  return () => { off(); cancelAnimationFrame(raf); raf = 0; if (mq && mq.removeEventListener) mq.removeEventListener("change", start); };
}

/** 놓인 물건마다 그린 칸(css px, 그린 순서). 누르기 판정과 '정리' 버튼 자리(엔진은 칸 오른쪽 위 x + w, y)에 쓴다 */
// tops 를 꼭 넘긴다 — 빠지면 가구 위 선물이 아래 바닥 자리로 잡혔다(사용자: 탁자 위 물건을 집으면 바닥 위치로 잡힘)
export function decorBoxes(items, { W, floorY, scale, tops }) {
  return layoutAll(items, geomOf({ W, floorY, scale, tops })).map(({ id, L }) => ({ id, x: L.x - L.w / 2, y: L.bottom - L.h, w: L.w, h: L.h }));
}

/** 이 점(css px)이 놓인 물건 위면 그 id(위에 그린 것부터). drawDecor 와 같은 자리, 엔진 hitDecor 와 같은 여유 */
export function hitDecorAt(items, view, x, y) {
  const all = decorBoxes(items, view), pad = 3 * geomOf(view).S;
  for (let i = all.length - 1; i >= 0; i--) {
    const b = all[i];
    if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b.id;
  }
  return null;
}

/**
 * 끄는 중: 물건 id 를 (물건 가운데 x, 바닥 y)로 옮기면 실제로 그릴 자리(무대 안으로 묶음)와 놓을 자리(면·비율).
 * 놓을 때 spot 을 gifts place 로 넘기면 엔진 끌기와 같은 자리가 된다. 없는 id 면 null
 */
export function dragDecor(items, view, id, x, bottom) {
  const geom = geomOf(view), it = layoutAll(items, geom, { id: String(id), x, bottom }).find((o) => o.id === String(id)); // 든 모양(누운 액자도 세운 칸)
  if (!it) return null;
  const [cx, cb] = clampDrag(it.L.h, geom, x, bottom), at = items.find((d) => String(d.id) === String(id))?.at;
  return { x: cx, bottom: cb, w: it.L.w, h: it.L.h, spot: hungSpot(spotOf(cx, cb, it.L.h, geom), it.L.h, geom, it.L.w, at) }; // 벽이면 창을 비킨 자리
}
