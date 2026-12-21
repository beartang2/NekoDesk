/** 도트 눈(eye-dot.js): 눈을 칸 단위로 — 계산만(그리기는 엔진). 좌표는 눈 한가운데가 칸 모서리 (0, 0), 길이 단위는 칸 */
export const IRIS: 0;
export const PUPIL: 1;
export const SHINE: 2;
export const LID: 3;
export interface EyeBox { cols: { i: number; top: number; bot: number }[]; i0: number; j0: number; w: number; h: number; pw: number; ph: number }
/** 눈 원이 차지하는 칸과 눈동자 크기. rx·ry = 눈 반지름(칸), pupil = 눈동자 반지름 / 눈 반지름 */
export function eyeBox(rx: number, ry: number, pupil: number): EyeBox;
/** 그릴 칸들 [i, j, 종류]. lid = 위 눈꺼풀 감김 0..1, smile = 웃음 0..1, px·py = 눈동자 왼쪽 위 칸 */
export function eyeCells(rx: number, ry: number, box: EyeBox, lid: number, smile: number, px: number, py: number): [number, number, 0 | 1 | 2 | 3][];
