/**
 * 대화 목록의 그림이 늦게 불려도 스크롤 자리를 지킨다(사용자: 이미지가 있는 대화 세션은 열었을 때 맨 끝이 아니라 조금 중간에서 열린다).
 *
 * 원인: 세션을 열면 목록을 그린 직후 바닥으로 내리는데, 그때 그림(`<img>`)은 아직 안 불려 높이가 0 이다. 그림이 불리면 목록이 그만큼
 * 길어지지만 스크롤 위치는 그대로라 바닥에서 그림 높이만큼 위에 남는다. 그림이 여러 장이면 더 멀다.
 *
 * 말풍선(목록의 바로 아래 칸)마다 높이가 바뀌는 것을 듣는다(ResizeObserver — 화면에 그리기 전에 알려 줘서 튀는 모습이 안 보인다).
 * 그림 자체가 아니라 말풍선을 재는 까닭: 한 줄에 그림 둘이 나란히 있으면 그림은 둘 다 커져도 말풍선은 한 번만 커진다 — 아래 글이
 * 밀리는 양은 말풍선이 커진 만큼이다. (`load` 알림은 크기가 배치에 반영된 뒤에 와서 그사이에 잰 값이 어긋났다.)
 * - 바닥을 따라가는 중이면: 말풍선이 커질 때마다 다시 바닥으로.
 * - 위로 올려 읽는 중이면(보던 자리를 되찾은 세션 포함): 화면 위쪽에 있는 말풍선이 커진 만큼 내려, 보던 글이 제자리에 있게 한다.
 *   브라우저가 스스로 자리를 고정해 주면(`overflow-anchor` 지원 — Chromium) 맡긴다. 거기서 또 옮기면 두 번 움직인다.
 *
 * 나중에 붙는 말풍선도 듣는다(MutationObserver). 떼는 함수를 돌려준다
 */
export function watchImageLoads(
  list: HTMLElement,
  o: { following: () => boolean; toBottom: () => void; /** 브라우저가 스크롤 자리를 고정해 주나(기본: 기능 확인) */ anchors?: boolean },
): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const anchors = o.anchors ?? (typeof CSS !== "undefined" && !!CSS.supports?.("overflow-anchor", "auto"));
  /** 말풍선마다 마지막으로 본 높이. 처음 볼 때 바로 적어 둔다(그림이 아직 안 불린 높이) — 그 뒤 커진 만큼만 센다 */
  const seen = new WeakMap<Element, number>();
  const ro = new ResizeObserver((entries) => {
    let grewAny = false;
    const top = list.getBoundingClientRect().top;
    for (const { target } of entries) {
      const height = (target as HTMLElement).offsetHeight, grew = height - (seen.get(target) ?? height);
      seen.set(target, height);
      // 그림이 든 말풍선만 본다 — 글을 펼치거나 답이 길어져 커지는 것은 지금 하던 대로 둔다(따라가기는 메시지가 바뀔 때 한다)
      if (!grew || !target.querySelector("img")) continue;
      grewAny = true;
      if (!anchors && !o.following() && target.getBoundingClientRect().top < top) list.scrollTop += grew;
    }
    if (grewAny && o.following()) o.toBottom();
  });
  const watch = (el: Element) => {
    if (seen.has(el)) return;
    seen.set(el, (el as HTMLElement).offsetHeight);
    ro.observe(el);
  };
  for (const el of list.children) watch(el);
  const mo = new MutationObserver((changes) => {
    for (const c of changes) for (const n of c.addedNodes) if (n instanceof Element) watch(n);
  });
  mo.observe(list, { childList: true });
  return () => { ro.disconnect(); mo.disconnect(); };
}
