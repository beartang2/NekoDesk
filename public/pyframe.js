// 폰의 파이썬 실행(src/lib/pyBox.ts)이 띄우는 숨은 틀의 스크립트. 틀은 앱 CSP 에 제 CSP(네트워크 없음)를 더 얹고,
// 여기서 blob: 워커를 띄워 그 CSP 가 워커에 걸리게 한다. 앱(부모)과 워커 사이에서 메시지만 나른다.
// 인라인이 아니라 파일인 까닭: 앱 CSP 의 script-src 가 'self' 뿐이라 인라인 스크립트는 막힌다.
let worker = null;
addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const m = e.data;
  if (m.type === "init") {
    try {
      worker = new Worker(URL.createObjectURL(new Blob([m.worker], { type: "text/javascript" })), { type: "module" });
      worker.onmessage = (w) => parent.postMessage(w.data, "*");
      worker.onerror = (w) => parent.postMessage({ type: "error", error: "worker: " + (w.message || "") }, "*");
      worker.postMessage({ type: "init", files: m.files, base: m.base, nekoDraw: m.nekoDraw, keep: m.keep }, Object.values(m.files));
    } catch (x) { parent.postMessage({ type: "error", error: "frame: " + x }, "*"); }
  } else if (worker) worker.postMessage(m);
});
parent.postMessage({ type: "frame-ready" }, "*");
