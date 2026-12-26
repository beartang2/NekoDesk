export interface LocalBox { /** 화면 왼쪽 위(확대된 px) */ left: number; top: number; /** 크기(확대 전 px) */ w: number; h: number; /** 몇 배로 확대돼 보이나 */ z: number }
export function boxOf(el: Element & { readonly offsetWidth?: number }): LocalBox;
/** 마우스 사건의 자리를 요소 안의 자리(확대 전 px)로 */
export function pointIn(e: { clientX: number; clientY: number }, el: Element & { readonly offsetWidth?: number }): [number, number];
