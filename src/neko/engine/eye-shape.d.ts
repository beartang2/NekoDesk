// eye-shape.js 의 타입. 길이는 눈 반지름의 배, u 는 바깥쪽이 +, v 는 아래가 +
import type { NekoAppearance, NekoEyeShape } from "./neko-engine";
export const EYE_SHAPES: readonly NekoEyeShape[];
/** 외형의 눈 모양. 없거나 모르는 값은 동그란 눈 */
export function eyeShapeOf(a: Pick<NekoAppearance, "eyeShape">): NekoEyeShape;
/** 다 뜬 눈의 윗눈꺼풀 가운데 높이. wide = 놀라 크게 뜬 정도 0~1 */
export function lidRest(shape: NekoEyeShape, wide?: number): number;
/** 윗눈꺼풀이 가운데보다 처진 만큼 */
export function lidDrop(shape: NekoEyeShape, u: number, lid: number): number;
/** 눈꼬리의 길이(없으면 0) */
export function tailLen(shape: NekoEyeShape, lid: number, smile: number): number;
/** 눈 윤곽의 반지름. a = 바깥쪽이 0, 위가 음수인 각(라디안) */
export function edgeAt(a: number, len: number, lidV: number): number;
