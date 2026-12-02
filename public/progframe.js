// 프로그램 상자(src/lib/progBox.ts)가 띄우는 숨은 틀의 스크립트. 틀은 제 CSP(네트워크 없음, 스크립트는 앱 주소만)를 걸고,
// 여기서 blob: 워커를 띄워 그 CSP 가 워커에 걸리게 한다. 앱(top)과 워커 사이에서 메시지만 나른다 — 받은 것을 돌리거나 그리지 않는다.
// 틀은 앱과 같은 출처라(sandbox 없음 — 폰 WKWebView 에서 sandbox 틀은 이 스크립트가 안 돌았다) 모델이 쓴 코드는 여기서 절대 돌리지 않고
// 워커에서만 돈다. 인라인이 아니라 파일인 까닭: 앱 CSP 의 script-src 가 앱 주소뿐이다(public/pyframe.js 와 같다).
// 점검기(개발용)가 틀을 한 겹 더 안에 띄울 수 있어 parent 대신 top 과 주고받는다.
let worker = null;
const up = (m, t) => top.postMessage(m, "*", t || []);
addEventListener("message", (e) => {
  if (e.source !== top) return;
  const m = e.data || {};
  if (m.type === "init") {
    if (worker) return;
    try {
      worker = new Worker(URL.createObjectURL(new Blob([String(m.source)], { type: "text/javascript" })));
      worker.onmessage = (w) => {
        const d = w.data;
        up(d, d && d.type === "frame" && d.bitmap ? [d.bitmap] : []);
      };
      // 워커 안의 오류 처리가 서기 전(문법 오류로 워커 글이 아예 안 돈 때)만 여기로 온다
      worker.onerror = (w) => {
        w.preventDefault();
        up({ type: "werr", message: String(w.message || ""), lineno: Number(w.lineno) || 0 });
      };
    } catch (x) {
      up({ type: "werr", message: "frame: " + String((x && x.message) || x), lineno: 0 });
    }
  } else if (m.type === "kill") {
    if (worker) worker.terminate();
    worker = null;
  } else if (worker) worker.postMessage(m);
});
up({ type: "frame-ready" });
