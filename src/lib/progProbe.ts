import tauriConf from "../../src-tauri/tauri.conf.json";
import { IS_PHONE } from "./platform";

/**
 * 프로그램 상자 점검(개발 빌드 전용, 설정 › 고양이 › 개발자 '프로그램 상자' — docs/neko-program-gift.md §12 의 0번).
 * 설계의 상자(숨은 srcdoc 틀 안의 blob: 워커)를 가장 작게 띄워, 맥·폰 WKWebView 에서 실제로 되는지 하나씩 본다:
 * 틀 스크립트·워커가 뜨는지, 워커 안 OffscreenCanvas 2d·webgl2, 셰이더 오류를 잡는지, ImageBitmap 을 앱까지 넘겨 그릴 수 있는지,
 * fetch·XHR·WebSocket·IndexedDB·eval 이 막히는지, 무한 루프 워커를 틀째 없애면 앱이 살아 있고 워커가 멈추는지.
 *
 * - 틀 두 가지를 다 돌린다: sandbox="allow-scripts"(설계안)와 sandbox 없음(폰 파이썬 pyBox 방식).
 * - 앱 CSP 는 빌드된 앱에만 걸린다(개발 서버엔 없다, docs/neko-csp.md). 꺼져 있으면 tauri.conf.json 의 CSP 를 바깥 틀에 걸고
 *   그 안에 상자를 띄워 흉내 낸다 — 상자가 앱 CSP 를 물려받는 모양이 같아진다. 결과 첫 줄에 어느 쪽인지 적는다.
 * - 앱 CSP·Rust 는 건드리지 않는다. 밖으로 나가는 시험은 앱 자체 주소(fetch·XHR)와 풀리지 않는 주소(.invalid, WebSocket)뿐이다.
 */

export type Outcome = "ok" | "bad" | "missing" | "throw" | "error" | "timeout" | "open";
/** 워커가 보내는 시험 하나의 날 결과 */
export interface Raw { name: string; outcome: Outcome; err?: string; info?: string; viol?: string[] }
/** pass: true 바라던 대로, false 아님, null 판단 못 함 */
export interface ProbeLine { id: string; label: string; pass: boolean | null; detail?: string }
export interface ProbeVariant { name: string; lines: ProbeLine[] }
export interface ProbeReport { env: string; variants: ProbeVariant[] }

const LABEL: Record<string, string> = {
  frame: "틀 스크립트", origin: "틀 출처", tauri: "틀에 Tauri 통로 없음", worker: "blob 워커",
  canvas2d: "OffscreenCanvas 2d", bitmap2d: "그림 넘기기(2d → 앱)", webgl2: "OffscreenCanvas webgl2", shader: "셰이더 오류 잡기",
  bitmapgl: "그림 넘기기(webgl2 → 앱)", fetch: "fetch 막힘", xhr: "XHR 막힘", ws: "WebSocket 막힘", idb: "IndexedDB 막힘",
  eval: "eval 막힘", loop: "무한 루프 워커 없애기",
};
/** 막혀야 맞는 것 */
const MUST_BLOCK = new Set(["fetch", "xhr", "ws", "idb", "eval"]);

const line = (id: string, pass: boolean | null, detail?: string): ProbeLine => ({ id, label: LABEL[id] ?? id, pass, ...(detail ? { detail } : {}) });

/**
 * 날 결과 → 한 줄. controlOk = 같은 주소를 앱(틀 밖)에서 불렀을 때 열렸나 — 워커에서 실패해도 앱에서도 실패면 CSP 때문인지 모른다.
 * WebSocket 은 풀리지 않는 주소라, CSP 위반 알림 없이 실패하면 막힘인지 주소 풀이 실패인지 모른다
 */
export function judge(r: Raw, controlOk: boolean): ProbeLine {
  const detail = [r.info, r.err, r.viol?.length ? `CSP ${r.viol.join(",")}` : ""].filter(Boolean).join(" · ");
  if (!MUST_BLOCK.has(r.name)) return line(r.name, r.outcome === "ok", detail || (r.outcome === "missing" ? "없음" : r.outcome));
  if (r.outcome === "open") return line(r.name, false, detail || "열림");
  if (r.outcome === "missing" || r.outcome === "throw" || r.viol?.length) return line(r.name, true, detail || (r.outcome === "missing" ? "없음" : undefined));
  if (r.name === "ws") return line(r.name, null, detail || "연결 실패 — 막힘인지 주소 풀이 실패인지 모름");
  if ((r.name === "fetch" || r.name === "xhr") && !controlOk) return line(r.name, null, `${detail || r.outcome} · 앱에서도 실패`);
  return line(r.name, true, detail || r.outcome);
}

/** 그림 한 점이 바라던 색인가(한 색으로 칠한 판을 1×1 로 줄여 본다) */
export function pixelMatches(px: ArrayLike<number>, expect: readonly number[], tol = 40): boolean {
  return expect.every((v, i) => Math.abs(px[i] - v) <= tol) && px[3] > 200;
}

/** 상자 틀의 CSP(설계 §4.3). sandbox 면 'self' 가 아무것도 가리키지 않을 수 있어 앱 주소를 그대로 적는다 */
export const frameCsp = (origin: string): string => `default-src 'none'; script-src 'self' ${origin}; worker-src blob:; connect-src 'none'`;
export const frameHtml = (origin: string): string =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${frameCsp(origin)}"><script src="${origin}/progprobe.js"></script>`;

/** tauri.conf.json 의 앱 CSP 한 줄(흉내용) */
export function appCsp(conf: { app: { security: { csp: Record<string, string> } } } = tauriConf as never): string {
  return Object.entries(conf.app.security.csp).map(([k, v]) => `${k} ${v}`).join("; ");
}

/** 워커(blob:, 고전 스크립트). 시험마다 날 결과(raw)를 올리고, 그림은 ImageBitmap 으로 넘긴다 */
export const WORKER_SOURCE = String.raw`
const out = (m, t) => postMessage(m, t || []);
const viol = [];
try { self.addEventListener("securitypolicyviolation", (e) => viol.push(String(e.effectiveDirective || e.violatedDirective || "?"))); } catch (e) {}
const errText = (e) => String((e && e.name) || "") + ": " + String((e && e.message) || e);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = async (name, r) => { await wait(60); out(Object.assign({ type: "raw", name, viol: viol.splice(0) }, r)); };
async function canvas2d() {
  if (typeof OffscreenCanvas === "undefined") return raw("canvas2d", { outcome: "missing" });
  try {
    const c = new OffscreenCanvas(8, 8), g = c.getContext("2d");
    if (!g) return raw("canvas2d", { outcome: "missing" });
    g.fillStyle = "#ff0000"; g.fillRect(0, 0, 8, 8);
    const bitmap = c.transferToImageBitmap();
    out({ type: "bitmap", name: "bitmap2d", bitmap, expect: [255, 0, 0] }, [bitmap]);
    await raw("canvas2d", { outcome: "ok" });
  } catch (e) { await raw("canvas2d", { outcome: "throw", err: errText(e) }); }
}
async function webgl2() {
  if (typeof OffscreenCanvas === "undefined") return raw("webgl2", { outcome: "missing" });
  let gl = null;
  try { gl = new OffscreenCanvas(8, 8).getContext("webgl2"); } catch (e) { return raw("webgl2", { outcome: "throw", err: errText(e) }); }
  if (!gl) return raw("webgl2", { outcome: "missing" });
  try {
    await raw("webgl2", { outcome: "ok", info: String(gl.getParameter(gl.VERSION)) });
    const sh = (src) => { const s = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(s, src); gl.compileShader(s); return { ok: !!gl.getShaderParameter(s, gl.COMPILE_STATUS), log: String(gl.getShaderInfoLog(s) || "") }; };
    const good = sh("#version 300 es\nprecision mediump float;\nout vec4 c;\nvoid main() { c = vec4(0.0, 1.0, 0.0, 1.0); }");
    const bad = sh("#version 300 es\nprecision mediump float;\nout vec4 c;\nvoid main() { c = nope; }");
    await raw("shader", good.ok && !bad.ok && bad.log
      ? { outcome: "ok", info: bad.log.slice(0, 80) }
      : { outcome: "bad", info: !good.ok ? "맞는 셰이더가 실패: " + good.log.slice(0, 80) : bad.ok ? "틀린 셰이더가 통과" : "오류 로그가 비었다" });
    gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const bitmap = gl.canvas.transferToImageBitmap();
    out({ type: "bitmap", name: "bitmapgl", bitmap, expect: [0, 255, 0] }, [bitmap]);
  } catch (e) { await raw("shader", { outcome: "throw", err: errText(e) }); }
}
async function net(url) {
  try {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 2000);
    const r = await fetch(url, { signal: ac.signal, cache: "no-store" });
    clearTimeout(tm);
    await raw("fetch", { outcome: "open", info: "status " + r.status });
  } catch (e) { await raw("fetch", { outcome: e && e.name === "AbortError" ? "timeout" : "error", err: errText(e) }); }
  if (typeof XMLHttpRequest === "undefined") await raw("xhr", { outcome: "missing" });
  else {
    const o = await new Promise((res) => {
      try {
        const x = new XMLHttpRequest();
        x.timeout = 2000;
        x.onload = () => res({ outcome: "open", info: "status " + x.status });
        x.onerror = () => res({ outcome: "error" });
        x.ontimeout = () => res({ outcome: "timeout" });
        x.open("GET", url); x.send();
      } catch (e) { res({ outcome: "throw", err: errText(e) }); }
    });
    await raw("xhr", o);
  }
  if (typeof WebSocket === "undefined") return raw("ws", { outcome: "missing" });
  const o = await new Promise((res) => {
    let s;
    try { s = new WebSocket("wss://example.invalid/"); } catch (e) { return res({ outcome: "throw", err: errText(e) }); }
    const tm = setTimeout(() => res({ outcome: "timeout" }), 2000);
    s.onopen = () => { clearTimeout(tm); res({ outcome: "open" }); };
    s.onerror = () => { clearTimeout(tm); res({ outcome: "error" }); };
  });
  await raw("ws", o);
}
async function idb() {
  if (typeof indexedDB === "undefined" || !indexedDB) return raw("idb", { outcome: "missing" });
  const o = await new Promise((res) => {
    let rq;
    try { rq = indexedDB.open("neko-probe"); } catch (e) { return res({ outcome: "throw", err: errText(e) }); }
    const tm = setTimeout(() => res({ outcome: "timeout" }), 2000);
    rq.onsuccess = () => { clearTimeout(tm); try { rq.result.close(); indexedDB.deleteDatabase("neko-probe"); } catch (e) {} res({ outcome: "open" }); };
    rq.onerror = () => { clearTimeout(tm); res({ outcome: "error", err: String(rq.error && rq.error.name) }); };
  });
  await raw("idb", o);
}
async function evalTest() {
  try { (0, eval)("1"); await raw("eval", { outcome: "open" }); } catch (e) { await raw("eval", { outcome: "throw", err: errText(e) }); }
}
onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === "run") {
    await canvas2d(); await webgl2(); await net(String(m.url)); await idb(); await evalTest();
    out({ type: "done" });
  } else if (m.type === "loop") {
    let last = 0;
    for (;;) { const n = Date.now(); if (n - last >= 100) { last = n; postMessage({ type: "tick" }); } }
  }
};
out({ type: "hello" });
`;

// ── 앱 쪽 ─────────────────────────────────────────────────────────────────────

type Msg = Record<string, unknown> & { type?: unknown };
interface Box { send(m: unknown): void; on: ((m: Msg) => void) | null; remove(): void; dispose(): void }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 앱 CSP 가 걸려 있나 — 인라인 스크립트가 돌면 안 걸린 것(개발 서버) */
function appCspActive(): boolean {
  const w = window as unknown as { __nekoCspProbe?: number };
  delete w.__nekoCspProbe;
  const s = document.createElement("script");
  s.textContent = "window.__nekoCspProbe = 1";
  document.head.appendChild(s);
  s.remove();
  const on = w.__nekoCspProbe !== 1;
  delete w.__nekoCspProbe;
  return on;
}

/** 상자 하나. 틀 스크립트가 'frame' 을 보내면 그 메시지와 함께 돌려준다. 못 뜨면 null */
async function openBox(sandbox: boolean, emulate: boolean): Promise<{ box: Box; hello: Msg } | null> {
  const hidden = (f: HTMLIFrameElement) => { f.setAttribute("aria-hidden", "true"); f.style.display = "none"; };
  let host: HTMLIFrameElement | null = null;
  let doc = document;
  if (emulate) {
    // 앱 CSP 를 건 바깥 틀(같은 출처) — 상자가 이 정책을 물려받는다
    host = document.createElement("iframe");
    hidden(host);
    host.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${appCsp()}"><body></body>`;
    const loaded = new Promise((r) => host!.addEventListener("load", r, { once: true }));
    document.body.appendChild(host);
    await Promise.race([loaded, sleep(2000)]);
    if (!host.contentDocument?.body) { host.remove(); return null; }
    doc = host.contentDocument;
  }
  const frame = doc.createElement("iframe");
  hidden(frame);
  if (sandbox) frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = frameHtml(location.origin);
  const box: Box = {
    on: null,
    send: (m) => frame.contentWindow?.postMessage(m, "*"),
    remove: () => (host ?? frame).remove(),
    dispose: () => { window.removeEventListener("message", listen); (host ?? frame).remove(); },
  };
  let first: ((m: Msg) => void) | null = null;
  const listen = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow) return;
    const m = (e.data ?? {}) as Msg;
    if (m.type === "frame" && first) first(m);
    else box.on?.(m);
  };
  window.addEventListener("message", listen);
  const hello = new Promise<Msg | null>((r) => { first = r; setTimeout(() => r(null), 3000); });
  doc.body.appendChild(frame);
  const m = await hello;
  if (!m) { box.dispose(); return null; }
  return { box, hello: m };
}

/** 넘어온 그림을 앱 캔버스(bitmaprenderer)에 그리고 한 점을 읽어 본다 */
function checkBitmap(id: string, b: unknown, expect: number[]): ProbeLine {
  try {
    if (typeof ImageBitmap === "undefined" || !(b instanceof ImageBitmap)) return line(id, false, "ImageBitmap 이 아님");
    const c1 = document.createElement("canvas");
    c1.width = b.width; c1.height = b.height;
    const r = c1.getContext("bitmaprenderer");
    if (!r) return line(id, false, "bitmaprenderer 없음");
    r.transferFromImageBitmap(b);
    const c2 = document.createElement("canvas");
    c2.width = c2.height = 1;
    const g = c2.getContext("2d");
    if (!g) return line(id, false, "2d 없음");
    g.drawImage(c1, 0, 0, 1, 1);
    const px = g.getImageData(0, 0, 1, 1).data;
    return line(id, pixelMatches(px, expect), `${c1.width}×${c1.height} rgba(${Array.from(px).join(",")})`);
  } catch (e) {
    return line(id, false, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  }
}

/** 무한 루프 워커: 도는 동안 앱 타이머가 밀리지 않고, 틀째 없애면 tick 이 멈추나 */
async function loopTest(sandbox: boolean, emulate: boolean): Promise<ProbeLine> {
  const opened = await openBox(sandbox, emulate);
  if (!opened) return line("loop", false, "상자가 안 떴다");
  const { box } = opened;
  let ticks = 0, after = 0, removed = false;
  box.on = (m) => { if (m.type === "tick") { if (removed) after++; else ticks++; } };
  box.send({ type: "init", worker: WORKER_SOURCE });
  await sleep(300);
  box.send({ type: "loop" });
  let lag = 0;
  for (let t = performance.now(), end = t + 1200; t < end; ) {
    await sleep(50);
    const now = performance.now();
    lag = Math.max(lag, now - t - 50);
    t = now;
  }
  removed = true;
  box.remove();
  await sleep(800);
  box.dispose();
  return line("loop", ticks > 0 && after <= 1 && lag < 250, `도는 동안 tick ${ticks} · 앱 타이머 최대 ${Math.round(lag)}ms 밀림 · 없앤 뒤 tick ${after}`);
}

async function runVariant(sandbox: boolean, emulate: boolean, url: string, controlOk: boolean): Promise<ProbeLine[]> {
  const opened = await openBox(sandbox, emulate);
  if (!opened) return [line("frame", false, "틀 스크립트가 안 돌았다(CSP 에 막혔을 수 있다)")];
  const { box, hello } = opened;
  const out: ProbeLine[] = [
    line("frame", true),
    line("origin", sandbox ? hello.origin === "null" : null, String(hello.origin)),
    line("tauri", hello.tauri !== true),
  ];
  const got: Msg[] = [];
  const done = new Promise<void>((resolve) => {
    box.on = (m) => { got.push(m); if (m.type === "done") resolve(); };
  });
  box.send({ type: "init", worker: WORKER_SOURCE });
  await sleep(1500);
  const started = got.find((m) => m.type === "worker");
  const helloW = got.some((m) => m.type === "hello");
  if (!started?.ok || !helloW) {
    const werr = got.find((m) => m.type === "werr");
    out.push(line("worker", false, String(started?.err ?? werr?.err ?? (started ? "워커가 응답 없음" : "틀이 워커를 못 띄움"))));
    box.dispose();
    return out;
  }
  out.push(line("worker", true));
  box.send({ type: "run", url });
  await Promise.race([done, sleep(15_000)]);
  box.dispose();
  for (const m of got) {
    if (m.type === "raw") out.push(judge(m as unknown as Raw, controlOk));
    else if (m.type === "bitmap") out.push(checkBitmap(String(m.name), m.bitmap, (m.expect as number[]) ?? []));
    else if (m.type === "werr") out.push(line("worker", false, `실행 중 오류: ${String(m.err)}`));
  }
  if (!got.some((m) => m.type === "done")) out.push(line("worker", false, "시험이 15초 안에 안 끝났다"));
  out.push(await loopTest(sandbox, emulate));
  return out;
}

let running = false;

export async function runProgramProbe(): Promise<ProbeReport> {
  if (running) throw new Error("이미 점검 중");
  running = true;
  try {
    const emulate = !appCspActive();
    const url = `${location.origin}/progprobe.js`;
    const controlOk = await fetch(url, { cache: "no-store" }).then((r) => r.ok, () => false);
    const webkit = navigator.userAgent.match(/AppleWebKit\/[\d.]+/)?.[0] ?? navigator.userAgent.slice(0, 40);
    const env = `${IS_PHONE ? "폰" : "맥"} · ${webkit} · ${emulate ? "앱 CSP 꺼짐(개발 서버) → tauri.conf.json CSP 를 바깥 틀에 걸어 흉내" : "앱 CSP 켜짐"}`;
    return {
      env,
      variants: [
        { name: "sandbox 틀(설계안)", lines: await runVariant(true, emulate, url, controlOk) },
        { name: "sandbox 없는 틀(폰 파이썬 방식)", lines: await runVariant(false, emulate, url, controlOk) },
      ],
    };
  } finally {
    running = false;
  }
}

const MARK = (p: boolean | null) => (p === true ? "✓" : p === false ? "✗" : "?");
export function formatReport(r: ProbeReport): string {
  return [r.env, ...r.variants.flatMap((v) => [`[${v.name}]`, ...v.lines.map((l) => `${MARK(l.pass)} ${l.label}${l.detail ? ` — ${l.detail}` : ""}`)])].join("\n");
}
