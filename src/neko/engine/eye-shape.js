/**
 * 네코의 눈 모양(꾸미기 '눈 모양', 사용자 2026-12-30): 동그란 눈 · 올라간 눈(살짝 내려온 눈꺼풀 + 눈꼬리) · 시크한 눈(꼬리 없이 눈꺼풀만 내려왔다).
 * 표정(깜빡임·웃음·삐짐)은 엔진이 그대로 움직이고, 여기는 뜬 눈의 생김만 안다. 2D(drawEye)·픽셀(pixelEyes)이 같이 쓰고, 복셀 눈(voxel-cat catFace)은
 * 다섯 칸짜리라 따로 짠다.
 * 길이는 눈 반지름의 배, u 는 눈 가운데에서 바깥쪽이 +, v 는 아래가 +. lid·smile·wide 는 0~1(감은 정도·웃는 정도·놀라 크게 뜬 정도)
 */
export const EYE_SHAPES = Object.freeze(["round", "up", "chic"]);
/** 외형의 눈 모양. 없거나 모르는 값은 동그란 눈 */
export const eyeShapeOf = (a) => (EYE_SHAPES.includes(a.eyeShape) ? a.eyeShape : "round");

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
/** 다 뜬 눈에서 윗눈꺼풀 가운데의 높이. 동그란 눈은 눈 밖(안 보인다) */
const REST = { round: -1.08, up: -0.655, chic: -0.66 };
export const lidRest = (shape, wide = 0) => REST[shape] + (REST.round - REST[shape]) * wide;
/** 윗눈꺼풀이 가운데(u = 0)보다 처진 만큼: 올라간 눈은 안쪽이 더 처지고 바깥 끝이 든 완만한 곡선. 눈꺼풀이 내려오면 곧아진다 */
export const lidDrop = (shape, u, lid) => (shape === "up" ? (0.235 * u - 0.12) * u * (1 - smooth(lid / 0.5)) : 0);

const TAIL = 0.3, TAIL_AT = -22 * (Math.PI / 180), TAIL_W = 0.2;
/** 눈꼬리의 길이. 눈을 감거나 웃으면 줄어든다(감은 선과 웃는 선은 세 모양이 같다) */
export const tailLen = (shape, lid, smile) => (shape === "up" ? TAIL * (1 - smooth((lid - 0.5) / 0.35)) * (1 - smooth(smile / 0.4)) : 0);
/** 눈 윤곽의 반지름: a = 바깥쪽이 0, 위가 음수인 각. 꼬리는 바깥쪽 위에 뾰족하고, 눈꺼풀(lidV = 그 가운데 높이)이 내려오면 그 선을 타고 내려간다 */
export function edgeAt(a, len, lidV) {
  if (!len) return 1;
  const at = Math.max(TAIL_AT, Math.asin(clamp(lidV, -0.9, 0.9)) + 0.09), d = a - at, off = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
  return 1 + len * Math.exp(-((off / TAIL_W) ** 1.25));
}
