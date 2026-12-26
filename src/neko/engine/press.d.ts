/** 잡는 누름인가: 왼쪽 버튼·터치·펜. 우클릭(맥은 ⌃클릭도)은 아니다 */
export function isGrabPress(e: { button: number; ctrlKey: boolean }): boolean;
