/**
 * 화면 자리와 크기를 재는 자 하나. 앱의 글자 크기 조절(⌘+·⌘− — TitleBar 의 html zoom)을 걸면 마우스 자리와 getBoundingClientRect 는 확대된 px 이고
 * clientWidth 와 style 은 확대 전 px 다. 둘을 섞으면 네코가 보이는 데와 눌리는 데가 달라진다(사용자 2026-12-26). 무대의 단위는 늘 확대 전 px 다
 */
/** 요소의 화면 왼쪽 위(확대된 px)와 크기(확대 전 px), z = 몇 배로 확대돼 보이나 */
export function boxOf(el) {
  const r = el.getBoundingClientRect(), own = el.offsetWidth, q = own > 0 && r.width > 0 ? r.width / own : 1;
  const z = Math.abs(q - 1) < 0.02 ? 1 : q; // 폭의 소수점 반올림은 확대가 아니다
  return { left: r.left, top: r.top, w: r.width / z, h: r.height / z, z };
}
/** 마우스 사건의 자리를 요소 안의 자리(확대 전 px)로 */
export function pointIn(e, el) {
  const b = boxOf(el);
  return [(e.clientX - b.left) / b.z, (e.clientY - b.top) / b.z];
}
