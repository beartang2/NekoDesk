/**
 * 모델이 쓴 코드를 돌리는 워커(폰 파이썬 lib/pyBox, 맥 프로그램 상자 lib/progBox)가 같이 쓰는 잠금.
 * 틀 CSP(connect-src 'none')가 첫 겹이고, 이것이 둘째 겹이다. 상자 틀은 앱과 같은 출처라(sandbox 없음 — 폰에서 sandbox 틀은 틀 스크립트가
 * 안 돌았다, docs/neko-program-gift.md §4.4) 워커가 앱 출처의 저장소(IndexedDB·캐시·OPFS)를 열 수 있다 — 그래서 저장소도 지운다.
 */
export const WORKER_BLOCKED = [
  "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches",
  "BroadcastChannel", "Worker", "SharedWorker", "WebTransport",
] as const;

/**
 * 워커 글에 끼우는 JS 한 줄: 위 전역을 프로토타입 체인째 지우고 undefined 로 고정한다. navigator.storage(OPFS)도 같은 방식으로 지운다.
 * 이 줄 뒤에 돈 코드는 되살릴 수 없다(설정 불가로 고정)
 */
export const LOCK_GLOBALS_JS =
  `for (const k of ${JSON.stringify(WORKER_BLOCKED)}) { for (let o = self; o; o = Object.getPrototypeOf(o)) { try { delete o[k]; } catch {} } try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }); } catch {} }` +
  ` if (self.navigator) { for (let o = self.navigator; o; o = Object.getPrototypeOf(o)) { try { delete o.storage; } catch {} } try { Object.defineProperty(self.navigator, "storage", { value: undefined, writable: false, configurable: false }); } catch {} }`;
