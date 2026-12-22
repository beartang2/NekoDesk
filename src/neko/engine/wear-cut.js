// @ts-nocheck
/**
 * 몸에 입는 옷의 '옷 본'(docs/neko-wear-look.md §4). 사용자 결정 2026-12-11: 무늬만 다른 쫄쫄이 하나가 아니라 옷의 스타일이
 * 제각각이게 — 전신 옷·윗옷·자켓·바지·망토·치마 달린 옷, 그리고 본이 자르지 않는 자유 옷(특별한 옷: 판타지·개그).
 * 기본 본의 모양은 실제 고양이 옷을 따랐다(사용자: 외부 레퍼런스를 찾아보고): 윗옷은 등이 꼬리 앞까지 길고 배가 짧다, 전신 옷은
 * 네 다리를 덮고 엉덩이 둘레가 열려 있다, 코트는 등을 덮고 배에 끈을 두른다, 망토는 목에 묶는다, 치마는 허리에서 엉덩이 쪽으로 퍼진다.
 *
 * 모델이 그린 도형은 옷감(색·무늬)이다. 옷의 모양은 본이 정한다: 몸통의 어디를 덮는지(on), 목둘레를 파는지(scoop), 몸 밖으로
 * 늘어지는 자락이 있는지(over — 자켓 밑단·망토 자락·치마), 다리를 어디까지 덮는지(legs — 소매·바짓가랑이).
 * 좌표는 몸통 로컬(오른쪽을 보는 고양이: +x 가슴, -x 엉덩이, -y 등, +y 배. 몸통은 x -46~50, y -31~31).
 *
 * composeGarment 가 옷 한 벌을 그림 두 장(몸 위·몸 밖 자락)으로 미리 굽는다 — 단(가장자리 띠)과 그늘까지. 엔진은 매 프레임 그 두 장을
 * 몸통 변환 그대로 찍기만 한다(몸 위 것은 몸통 외곽으로 오려 내고, 자락은 그대로). 미리보기(WearThumb)도 같은 그림을 쓴다
 */
import { drawShape } from "./gift-shape.js";
import { WEAR_FRAME, WEAR_BODY_OUTLINE } from "./wear-frame.js";

export const WEAR_CUTS = ["full", "top", "jacket", "pants", "cape", "dress", "free"];
/** 옷 그림 한 장이 덮는 로컬 상자: 몸통보다 넉넉하다(늘어지는 자락 몫) */
export const GARMENT_BOX = { x0: -66, y0: -44, w: 126, h: 100 };
/** 다리 뿌리(몸통 로컬) — 엔진 LEG_DEFS 순서: 먼 뒷발, 먼 앞발, 가까운 뒷발, 가까운 앞발 */
export const GARMENT_HIPS = [[-22, 13], [28, 13], [-27, 16], [23, 16]];
const HIPS = GARMENT_HIPS;
const B = 400; // 본의 바깥쪽 끝(몸통 밖은 엔진이 외곽으로 잘라 낸다)
const BODY = WEAR_BODY_OUTLINE.segs;
const INK = "58, 44, 52";

/** 본마다: on(경로) = 몸통에서 덮는 곳, scoop = 목둘레 [x, y, r], over(경로) = 몸 밖 자락, legs = 다리마다 덮는 길이(0~1, 뿌리→발) */
const CUTS = {
  // 전신 옷(우주복·잠옷): 목에서 엉덩이 앞까지와 네 다리. 엉덩이·꼬리 둘레는 열려 있다
  full: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-34, -B); p.lineTo(-34, -44); p.quadraticCurveTo(-44, 0, -32, 44); p.lineTo(-32, B); p.lineTo(B, B); p.closePath(); },
    scoop: [36, -27, 10], legs: [0.6, 0.6, 0.6, 0.6],
  },
  // 윗옷(티셔츠·스웨터): 등은 꼬리 앞까지 길고 배는 짧다(뒤 밑단이 비스듬하다). 앞다리에 짧은 소매
  top: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-30, -B); p.lineTo(-30, -44); p.quadraticCurveTo(-30, -6, -2, 44); p.lineTo(-2, B); p.lineTo(B, B); p.closePath(); },
    scoop: [36, -27, 11], legs: [0, 0.32, 0, 0.32],
  },
  // 자켓(코트): 등과 옆구리를 덮고 배는 열려 있다 — 배에는 끈 하나만 두른다. 가슴 앞이 열려 있고 앞다리에 긴 소매
  jacket: {
    on: (p) => {
      p.moveTo(44, -B); p.lineTo(-32, -B); p.lineTo(-32, -44); p.quadraticCurveTo(-42, -10, -30, 15); p.quadraticCurveTo(4, 21, 37, 15); p.quadraticCurveTo(48, -6, 44, -44); p.closePath();
      p.moveTo(-3, 12); p.lineTo(8, 12); p.lineTo(8, B); p.lineTo(-3, B); p.closePath(); // 배 끈
    },
    scoop: [35, -26, 12], legs: [0, 0.72, 0, 0.72],
  },
  // 바지: 허리에서 엉덩이까지와 뒷다리 발목 위까지
  pants: {
    on: (p) => { p.moveTo(-B, -B); p.lineTo(6, -B); p.lineTo(6, -44); p.quadraticCurveTo(15, 0, 4, 44); p.lineTo(4, B); p.lineTo(-B, B); p.closePath(); },
    legs: [0.84, 0, 0.84, 0],
  },
  // 망토: 목에 묶고 등을 덮으며 엉덩이 뒤로 자락이 늘어진다. 배와 다리는 안 덮는다
  cape: {
    on: (p) => { p.moveTo(-B, -B); p.lineTo(B, -B); p.lineTo(B, -12); p.lineTo(42, -10); p.quadraticCurveTo(0, -9, -50, 18); p.lineTo(-B, 18); p.closePath(); },
    over: (p) => { p.moveTo(-28, -30); p.quadraticCurveTo(-56, -30, -62, -2); p.quadraticCurveTo(-66, 24, -56, 38); p.quadraticCurveTo(-48, 28, -38, 16); p.closePath(); },
    legs: [0, 0, 0, 0],
  },
  // 치마 달린 옷: 윗옷에 허리에서 엉덩이 쪽으로 퍼지는 치마(튀튀)가 달렸다 — 치마는 몸 둘레보다 크게 퍼지고 끝이 물결이다
  dress: {
    on: (p) => { p.moveTo(B, -B); p.lineTo(-14, -B); p.lineTo(-14, B); p.lineTo(B, B); p.closePath(); },
    over: (p) => {
      p.moveTo(-6, -33); p.quadraticCurveTo(-24, -40, -39, -47);
      for (let i = 0; i < 4; i++) { const y0 = -47 + i * 23.5; p.quadraticCurveTo(-50, y0 + 11.75, -40, y0 + 23.5); }
      p.quadraticCurveTo(-24, 40, -6, 34); p.quadraticCurveTo(-12, 0, -6, -33); p.closePath();
    },
    scoop: [36, -27, 10], legs: [0, 0.3, 0, 0.3],
  },
  // 자유(특별한 옷): 본이 자르지 않는다 — 그린 것이 그대로 옷이다. 몸통 밖(위·뒤·아래)에 그린 것도 잘리지 않고 보인다
  free: { on: (p) => p.rect(-B, -B, 2 * B, 2 * B), free: true, legs: [0, 0, 0, 0] },
};

/** 본마다 차지하는 자리(앞의 것이 그 옷이 놓이는 자리). 전신 옷·치마 달린 옷은 윗옷·아랫옷을 다 차지한다 */
export const WEAR_CUT_SLOTS = { top: ["top"], jacket: ["top"], cape: ["top"], pants: ["bottom"], full: ["top", "bottom"], dress: ["top", "bottom"], free: ["top", "bottom"] };
/** 아는 본이면 그대로. 아니면 그 자리의 기본 본: 아랫옷 자리는 바지, 윗옷 자리는 윗옷, 자리를 모르면(옛 몸 자리) 전신 옷 */
export const cutOf = (cut, slot) => (typeof cut === "string" && Object.hasOwn(CUTS, cut) ? cut : slot === "bottom" ? "pants" : slot === "top" ? "top" : "full");

/** 옷감의 바탕색: 모델이 그린 면 중 가장 넓은 것의 색(모델이 칸을 다 안 칠해도 옷에 구멍이 나지 않게 밑에 깐다) */
function baseColor(shape) {
  let best = "gray", area = -1;
  for (const p of shape.parts) {
    const a = p.t === "circle" ? Math.PI * p.r * p.r : p.t === "ellipse" ? Math.PI * p.rx * p.ry : p.t === "rrect" ? p.w * p.h
      : p.t === "poly" ? Math.abs(p.pts.reduce((s, q, i) => { const w = p.pts[(i + 1) % p.pts.length]; return s + q[0] * w[1] - w[0] * q[1]; }, 0)) / 2 : 0;
    if (a > area && !(p.a < 1)) { area = a; best = p.c; }
  }
  return best;
}

/**
 * 옷 한 벌을 굽는다. R = 로컬 1 의 px, makeCanvas(w, h) = 그림판을 만드는 함수.
 * 돌려주는 것: on(몸 위 — 엔진이 몸통 외곽으로 오려 내 찍는다) · over(몸 밖 자락, 없으면 null) · box(둘의 로컬 상자) ·
 * legs(다리마다 { reach, col, cuff } 또는 null — 소매·바짓가랑이의 길이와 색) · covers(x, y)(그 로컬 점을 옷이 덮나 — 털 다발 숨기기)
 */
export function composeGarment(shape, cut, R, makeCanvas) {
  const spec = CUTS[cutOf(cut)], box = GARMENT_BOX, f = WEAR_FRAME.top;
  const W = Math.ceil(box.w * R), H = Math.ceil(box.h * R);
  const local = (g) => g.setTransform(R, 0, 0, R, -box.x0 * R, -box.y0 * R);
  // 옷감: 바탕색을 상자 전체에 깔고(선물과 같은 입체 칠), 그 위에 모델이 그린 무늬
  const fabric = makeCanvas(W, H), fg = fabric.getContext("2d");
  if (!fg) return null;
  local(fg);
  // 자유 본은 바탕을 깔지 않는다: 그린 것만 옷이다(가장자리 그림자도 선물처럼)
  if (!spec.free) drawShape(fg, { parts: [{ t: "rrect", x: 0, y: -16, w: 32, h: 32, rad: 0, rot: 0, c: baseColor(shape) }] }, box.x0 + box.w / 2, box.y0 + box.h + 14, (box.w + 28) / 32, 0, null, false, true);
  // 소매·바짓가랑이의 색은 바탕색에서(무늬 위에서 집으면 물방울 하나의 색이 소매 전체가 된다): 무늬를 얹기 전에 다리 뿌리 자리를 읽어 둔다
  const pix = (x, y) => { try { return fg.getImageData(Math.round((x - box.x0) * R), Math.round((y - box.y0) * R), 1, 1).data; } catch { return null; } };
  const hipRgb = HIPS.map(([x, y]) => pix(x, y));
  drawShape(fg, shape, f.ox, f.oy, f.u, 0, null, false, !spec.free); // 옷감 무늬는 납작하게(자유 옷은 물건처럼 입체로)
  /** 본의 한 조각: 경로 안에만 옷감을 옮기고, 그 위에 단(가장자리 띠)과 그늘을 얹는다 */
  const piece = (path, scoop, shade) => {
    const cv = makeCanvas(W, H), g = cv.getContext("2d");
    if (!g) return null;
    local(g);
    g.save(); g.beginPath(); path(g); g.clip();
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fabric, 0, 0); local(g);
    g.restore();
    if (scoop) { g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(scoop[0], scoop[1], scoop[2], 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = "source-atop";
    // 단: 잘린 가장자리를 따라 살짝 어두운 띠(몸통 밖으로 나간 가장자리는 엔진이 잘라 내 안 보인다). 자유 본은 자르지 않아 단이 없다
    if (!spec.free) {
      g.strokeStyle = `rgba(${INK}, 0.2)`; g.lineWidth = 3.4; g.lineJoin = "round";
      g.beginPath(); path(g); g.stroke();
      if (scoop) { g.beginPath(); g.arc(scoop[0], scoop[1], scoop[2], 0, Math.PI * 2); g.stroke(); }
    }
    shade(g);
    g.globalCompositeOperation = "source-over";
    return cv;
  };
  // 몸 위: 배 쪽으로 갈수록 그늘
  const on = piece(spec.on, spec.scoop, (g) => {
    const gr = g.createLinearGradient(0, -6, 0, 34);
    gr.addColorStop(0, `rgba(${INK}, 0)`); gr.addColorStop(1, `rgba(${INK}, 0.17)`);
    g.fillStyle = gr; g.fillRect(box.x0, box.y0, box.w, box.h);
  });
  // 자락: 몸에 붙은 쪽에 그늘, 늘어지는 결을 따라 옅은 주름 선 셋
  // 자유 본의 몸 밖 그림: 그린 것 전부에서 몸통 안쪽(쉬는 자세의 외곽을 조금 줄인 것)을 뺀 나머지 — 몸통 가장자리에서 몸 위 그림과 겹쳐 틈이 없다
  const outside = spec.free ? piece(spec.on, null, (g) => {
    g.globalCompositeOperation = "destination-out";
    g.save(); g.translate(2, 0); g.scale(0.9, 0.86); g.translate(-2, 0);
    g.beginPath(); g.moveTo(-45, 2);
    for (const [a, b2, d] of BODY) g.bezierCurveTo(a[0], a[1], b2[0], b2[1], d[0], d[1]);
    g.closePath(); g.fill(); g.restore();
  }) : null;
  const over = outside || (spec.over ? piece(spec.over, null, (g) => {
    g.strokeStyle = `rgba(${INK}, 0.1)`; g.lineWidth = 1.2; g.lineCap = "round";
    const fold = cut === "cape" ? [[-42, -22, -56, 28], [-50, -14, -61, 14], [-38, -6, -50, 26]] : cut === "dress" ? [[-10, -22, -42, -30], [-12, -2, -46, -4], [-10, 22, -42, 30]] : [];
    for (const [x0, y0, x1, y1] of fold) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + 2, (y0 + y1) / 2, x1, y1); g.stroke(); }
  }) : null);
  if (!on) return null;
  // 소매·바짓가랑이: 다리 뿌리 자리의 바탕색(끝동은 조금 어둡게)
  const legs = spec.legs.map((reach, i) => {
    if (!reach) return null;
    const d = hipRgb[i] && hipRgb[i][3] ? hipRgb[i] : [167, 163, 156, 255];
    const mix = (k) => `rgb(${[0, 1, 2].map((j) => Math.round(d[j] + ((j === 0 ? 58 : j === 1 ? 44 : 52) - d[j]) * k)).join(",")})`;
    return { reach, col: mix(0.06), cuff: mix(0.24) };
  });
  // 덮는 곳: 몸 위 그림의 불투명한 자리(한 번 읽어 둔다)
  let alpha = null;
  try { alpha = on.getContext("2d").getImageData(0, 0, W, H).data; } catch { alpha = null; }
  const covers = (x, y) => {
    const px = Math.round((x - box.x0) * R), py = Math.round((y - box.y0) * R);
    return !!alpha && px >= 0 && py >= 0 && px < W && py < H && alpha[(py * W + px) * 4 + 3] > 96;
  };
  return { on, over, box, legs, covers };
}
