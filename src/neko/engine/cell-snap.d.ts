/** 이전 값에서 0.75·step 이상 벗어나야 바뀌는 칸 맞춤(step 의 정수배) — 처음(last NaN)엔 그냥 반올림 */
export function snapQ(v: number, last: number, step: number): number;
export const HYST: number;
