import { eyeBox } from "./eye-dot.js";

/**
 * 눈 반지름(R, 화면 px)과 두 눈 사이 반쪽 거리(half, 머리 좌표) — dc: 도트 한 칸(CSS px, 도트 꺼짐이면 0), u: 화면 배율 × 머리 크기.
 * 도트일 땐 눈을 최소 5칸(반지름 2.5칸)으로 하되, 두 눈이 한 칸 틈을 두고 원래 자리에 들어갈 만큼까지만 — 그래도 눈동자 2×2칸 + 홍채 고리 한 칸(반지름 2칸)보다는
 * 작아지지 않고, 그만큼 커서 원래 눈 사이(25)에 안 들어가면 두 눈 사이를 한 칸 틈이 남게 벌린다(최대 16 — 얼굴 끝에 안 닿게).
 * 4px 처럼 칸이 큰 크기에서 두 눈이 한 덩어리로 붙던 것을 막는다. 두 눈 중심 사이는 칸의 정수로 올린다(눈 자리를 칸에 맞춰도 틈이 줄지 않게 — 한계 16 에 걸리면 못 한다). 꺼져 있으면 예전 그대로(R = 10u, half = 12.5)
 */
export function eyeGeo(dc, u) {
  if (!dc) return { R: 10 * u, half: 12.5 };
  if (dc === memo.dc && u === memo.u) return memo.geo;
  const R = Math.max(2 * dc, Math.min(Math.max(10 * u, 2.5 * dc), (25 * u - dc) / 2));
  // 두 눈 중심 사이를 칸의 정수로 올린다 — 눈 자리를 칸에 맞춰도(눈마다 반올림) 한 칸 틈이 줄어 붙지 않는다.
  // 틈은 칸으로 옮긴 눈 폭(eye-dot — 원보다 조금 넉넉하다: 반지름 2.33칸이면 6칸)에 한 칸을 더해 잰다. 원의 지름(2R)으로만 재면 그 사이 크기에서
  // 6칸 눈이 6칸 간격에 놓여 붙고, 붙지 않게 폭만 줄이면 세로로 긴 눈이 됐다
  const cells = Math.ceil(Math.max(25 * u, 2 * R + dc, (eyeBox(R / dc, R / dc, 0.5).w + 1) * dc) / dc - 1e-9);
  memo.dc = dc; memo.u = u; memo.geo = { R, half: Math.min(16, (cells * dc) / (2 * u)) };
  return memo.geo;
}
const memo = { dc: 0, u: 0, geo: null }; // 프레임마다 여러 번 불린다 — 같은 크기면 다시 안 잰다
