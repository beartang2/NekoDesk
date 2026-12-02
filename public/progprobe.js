// 프로그램 상자 점검(개발용, src/lib/progProbe.ts — docs/neko-program-gift.md §12 의 0번)이 띄우는 틀의 스크립트.
// 틀은 앱 CSP 에 제 CSP(네트워크 없음)를 더 얹고, 여기서 blob: 워커를 띄운다. 앱(top)과 워커 사이에서 메시지만 나른다.
// 앱 CSP 의 script-src 가 앱 주소뿐이라 인라인이 아니라 파일이다(public/pyframe.js 와 같은 까닭).
// 앱 CSP 흉내(개발 서버) 때는 틀이 한 겹 더 안에 있어 parent 가 앱이 아니다 — 그래서 parent 대신 top 과 주고받는다.
let worker = null;
const up = (m, t) => top.postMessage(m, "*", t || []);
addEventListener("message", (e) => {
  if (e.source !== top) return;
  const m = e.data || {};
  if (m.type === "init") {
    try {
      worker = new Worker(URL.createObjectURL(new Blob([String(m.worker)], { type: "text/javascript" })));
      worker.onmessage = (w) => up(w.data, w.data && w.data.bitmap ? [w.data.bitmap] : []);
      worker.onerror = (w) => up({ type: "werr", err: String(w.message || "") });
      up({ type: "worker", ok: true });
    } catch (x) {
      up({ type: "worker", ok: false, err: String((x && x.name) || "") + ": " + String((x && x.message) || x) });
    }
  } else if (worker) worker.postMessage(m);
});
let tauri = false;
try { tauri = typeof window.__TAURI_INTERNALS__ !== "undefined" || typeof window.__TAURI__ !== "undefined"; } catch { tauri = false; }
up({ type: "frame", origin: String(self.origin), tauri });
