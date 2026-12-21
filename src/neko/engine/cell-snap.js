/**
 * 칸 고정(도트 렌더): 값 v 를 step 의 정수배로 끊되, 이전 값(last)에서 0.75·step 안이면 그대로 둔다(히스테리시스).
 * 문턱(반 칸) 근처에서 값이 잔떨림으로 오르내려도 칸이 왔다 갔다 하지 않고, 한 칸 넘게 움직이면 그대로 따라간다. last 가 NaN(처음)이면 그냥 반올림.
 */
export const HYST = 0.75; // 반 칸보다 넉넉히: 오르내림의 폭이 0.5칸(=2·0.75−1) 아래면 칸이 안 바뀐다 — 숨쉬기(머리가 0.2~0.35칸)가 이 안
export const snapQ = (v, last, step) => (Math.abs(v - last) <= step * HYST ? last : Math.round(v / step) * step);
