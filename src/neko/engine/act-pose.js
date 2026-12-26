/**
 * 활동 몸짓을 밖(복셀 방)이 읽을 값으로 뽑는다: 앞발이 닿을 자리, 고개를 옮긴 만큼, 몸 기울기, 벽에 붙은 높이. 2D 는 이 값을 안 쓰고 제 리그로 그린다.
 * 앞발 자리는 엔진이 발을 놓을 때(groundFeet) 다리마다 적어 둔 aim 을 읽는다 — 자세 함수를 다시 부르지 않는다.
 */
const NEAR = 3, FAR = 1; // 다리 차례: 0 먼 뒷발, 1 먼 앞발, 2 가까운 뒷발, 3 가까운 앞발
const MODES = new Set(["act", "shake"]); // 활동, 놓인 뒤의 그루밍

/** 앞발 하나: 몸 자리에서 앞으로·바닥에서 위로(px), 섞는 정도. face = 얼굴의 이 점에 댄다(얼굴 가운데에서 앞·아래, S 단위) */
const pawOf = (L, c, floorY) => (L.aim && L.aim.w > 0 ? { at: [(L.aim.at[0] - c.x) * c.face, floorY - L.aim.at[1]], w: L.aim.w, face: L.aim.face } : null);

/** c = 엔진의 고양이, S = 배율, floorY = 디딘 바닥, standH = 서 있을 때 몸 가운데의 높이(px). 활동 자세가 없으면 null */
export function actingOf(c, S, floorY, standH) {
  const P = c.actP;
  if (!P || !MODES.has(c.mode)) return null;
  const add = P.add || {}, plus = (k) => (P[k] || 0) + (add[k] || 0), head = P.head ? P.head(c.headAnc0) : c.headAnc0, act = c.act;
  const wall = act && act.wallK != null && P.pos ? { up: Math.max(0, floorY - P.pos[1] - standH), k: act.wallK, feet: c.legs.map((L) => (L.aim ? (L.hipW[1] - L.aim.at[1]) * L.aim.w : 0)) } : null;
  return {
    near: wall ? null : pawOf(c.legs[NEAR], c, floorY), far: wall ? null : pawOf(c.legs[FAR], c, floorY),
    head: [(head[0] - c.headAnc0[0]) * c.face, c.headAnc0[1] - head[1]],
    nod: plus("tt"), tilt: plus("tilt"), drop: plus("dy") * S, lean: plus("lean") * S, wall,
  };
}
