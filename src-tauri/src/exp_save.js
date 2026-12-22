// 실험 문서 맨 앞에 심는 다리(exp_view::respond): <a download> 저장을 앱에 부탁한다. 격리 틀에는 다운로드 허락이 없어 눌러도 아무 일이 없었다.
// 실험과 같은 자리에서 도는 코드라 여기서 하는 검사는 믿지 않는다 — 확인은 앱(components/ExpFrame)과 Rust(exp_save)가 한다.
// connect-src 'none' 이라 blob: 주소를 fetch 로 못 읽는다. 그래서 주소를 만들 때 Blob 을 적어 둔다.
(() => {
  document.currentScript?.remove();
  const up = parent, MAX = 20 * 1024 * 1024;
  const blobs = new Map();
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (o) => { const u = createObjectURL.call(URL, o); if (o instanceof Blob) blobs.set(u, o); return u; };
  URL.revokeObjectURL = (u) => { blobs.delete(String(u)); revokeObjectURL.call(URL, u); };
  const send = (m, move) => up.postMessage({ kind: "neko-exp-save", ...m }, "*", move);
  const fromData = (url) => {
    const m = /^data:([^,]*?)(;\s*base64)?,([\s\S]*)$/i.exec(url);
    let body = m[3];
    if (m[2]) return new Blob([Uint8Array.from(atob(decodeURIComponent(body)), (c) => c.charCodeAt(0))], { type: m[1] });
    try { body = decodeURIComponent(body); } catch { /* %를 그대로 쓴 글 */ }
    return new Blob([body], { type: m[1] });
  };
  const save = async (a) => {
    const name = a.download, href = (a.getAttribute("href") || "").trim();
    try {
      const b = /^data:/i.test(href) ? fromData(href) : blobs.get(a.href);
      if (!b || b.size > MAX) return send({ name, mime: b ? b.type : "", size: b ? b.size : 0 });
      const bytes = await b.arrayBuffer();
      send({ name, mime: b.type, size: b.size, bytes }, [bytes]);
    } catch { send({ name, mime: "", size: 0 }); }
  };
  const take = (e, a) => {
    if (e.defaultPrevented) return;
    void save(a);
    if (e.cancelable) return e.preventDefault();
    // 못 막는 click(new MouseEvent("click")): 주소를 잠깐 떼어 틀이 그 주소로 옮겨 가지 않게
    const href = a.getAttribute("href");
    a.removeAttribute("href");
    setTimeout(() => { if (href !== null && !a.hasAttribute("href")) a.setAttribute("href", href); });
  };
  addEventListener("click", (e) => {
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.hasAttribute("download"));
    if (a) take(e, a);
  });
  const P = HTMLAnchorElement.prototype, { click } = HTMLElement.prototype, { dispatchEvent } = EventTarget.prototype;
  // 화면에 안 붙인 <a> 의 click 은 window 까지 안 올라온다 — 그 <a> 에서 바로 받는다(페이지가 단 처리 뒤에)
  const loose = (a, run) => {
    if (a.isConnected) return run();
    const on = (e) => { if (a.hasAttribute("download")) take(e, a); };
    a.addEventListener("click", on);
    try { return run(); } finally { a.removeEventListener("click", on); }
  };
  P.click = function () { return loose(this, () => click.call(this)); };
  P.dispatchEvent = function (e) { return loose(this, () => dispatchEvent.call(this, e)); };
})();
