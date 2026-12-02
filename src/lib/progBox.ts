import { LOCK_GLOBALS_JS } from "./workerLock";

/**
 * 프로그램 상자(맥 전용 — docs/neko-program-gift.md §4·§5·§8.2). 네코가 공부해 만든 프로그램(워커에서 도는 JS)을 돌린다.
 * 폰은 프로그램을 보기만 한다(실행 없음, 사용자 결정 2026-12-02). 그래서 이 파일은 IS_PHONE 이 아닐 때만 동적 import 로 부른다 —
 * 정적 import 하지 않는다(폰 번들 경로에서 타지 않게).
 *
 * 구조(폰 파이썬 lib/pyBox 와 같은 방식): 숨은 srcdoc 틀(sandbox 없음 — 폰 WKWebView 에서 sandbox 틀은 틀 스크립트가 안 돌았다) 안의
 * blob: 워커. 틀 CSP(connect-src 'none', 스크립트는 앱 주소만)가 워커에 걸리고, 워커 머리(prelude)가 네트워크·저장소 전역을 지운다
 * (lib/workerLock — pyBox 와 같은 목록). 틀은 앱과 같은 출처라 모델 코드는 틀(window)에서 절대 돌지 않고 워커에서만 돈다.
 * 화면은 워커가 그린 OffscreenCanvas 를 ImageBitmap 으로 넘기고 앱이 bitmaprenderer 캔버스에 그린다. 조작 칸·글 칸은 앱이 그린다.
 * 워커가 보낸 것은 아는 종류만, 검사·자른 값만 쓴다(parseControls·clipText·toStop). 멈추면(답 없음) 틀째 없앤다.
 */

export interface ProgramTheme { dark: boolean; fg: string; bg: string; accent: string }
export type Control =
  | { id: string; kind: "button"; label: string }
  | { id: string; kind: "slider"; label: string; min: number; max: number; step: number; value: number }
  | { id: string; kind: "toggle"; label: string; value: boolean }
  | { id: string; kind: "select"; label: string; options: string[]; value: string }
  | { id: string; kind: "text"; label: string; value: string };
export type Stop =
  | { kind: "closed" }
  | { kind: "error" | "hang" | "nogl" | "gpu" | "heavy"; message?: string; line?: number };
export interface StartOpts { w: number; h: number; dpr: number; theme: ProgramTheme }
export interface ProgramRun {
  /** 가장 최근 그림만 그린다(받은 비트맵은 받는 쪽 것 — 다 쓰면 close 하거나 transferFromImageBitmap) */
  onFrame(fn: (b: ImageBitmap) => void): void;
  /** 바뀔 때마다 통째로 */
  onControls(fn: (c: Control[]) => void): void;
  /** 글자로만 보인다 */
  onText(fn: (s: string) => void): void;
  /** 한 번만 온다. 온 뒤엔 죽은 것 — 다시 시작은 startProgram 을 새로 */
  onStop(fn: (s: Stop) => void): void;
  /** 캔버스 왼쪽 위 기준 CSS px */
  pointer(e: { type: "down" | "move" | "up"; x: number; y: number }): void;
  key(e: { type: "down" | "up"; key: string }): void;
  /** button 은 true */
  control(id: string, value: number | boolean | string): void;
  resize(w: number, h: number, dpr: number): void;
  /** 안 보이면 프레임을 멈춘다(멈춤 감시도 쉰다) */
  visible(on: boolean): void;
  /** 틀째 없앤다 → onStop({kind:"closed"}) */
  stop(): void;
}

export const LIMIT = { controls: 8, label: 40, id: 40, options: 20, textValue: 200, text: 2_000, message: 300, side: 1280, dpr: 2 } as const;
/** 실행 창에서 답이 없으면 멈춘 것으로 보는 때. 확인 단계는 더 짧다(CHECK_HANG_MS) */
const HANG_MS = 3_000;
const PING_MS = 500;
const START_MS = 8_000;
/**
 * 실행 창의 느림(§4.5): 움직이는 프로그램이 ms 동안 평균 초당 fps 장이 안 되면 그리는 배율을 scales 다음 단계로 낮춘다.
 * 가장 낮춰도 느리면 heavy 로 멈춘다. 확인 단계(360×240, 배율 1)에서 가볍던 GL 프로그램이 큰 창·배율 2 에서 무거울 수 있어서다
 */
export const SLOW = { ms: 2_000, fps: 10, scales: [2, 1, 0.5] } as const;

// ── 워커 글 ───────────────────────────────────────────────────────────────────

/**
 * 워커 머리. 첫 줄의 INIT(크기·테마)는 한 줄 JSON 이라 줄 수가 늘 같다 — 모델 코드의 줄 번호는 PRELUDE_LINES 를 빼서 맞춘다.
 * 머리는 함수 안에 있어 제 이름이 모델 코드와 부딪히지 않고, 밖으로는 고정된 전역 app 하나만 낸다.
 * 머리가 먼저 쓸 것(postMessage·setTimeout·OffscreenCanvas·createImageBitmap)은 모델 코드가 돌기 전에 붙잡아 둔다.
 */
const PRELUDE_BODY = String.raw`
${LOCK_GLOBALS_JS}
const post = self.postMessage.bind(self);
const later = self.setTimeout.bind(self);
const clock = performance.now.bind(performance);
const Offscreen = self.OffscreenCanvas;
const toBitmap = typeof self.createImageBitmap === "function" ? self.createImageBitmap.bind(self) : null;
const size = { w: INIT.w, h: INIT.h, dpr: INIT.dpr };
let canvas = null, g2 = null, gl = null, kind = "";
let frameFn = null, pointerFn = null, keyFn = null, controlFn = null, resizeFn = null;
let visible = true, dirty = true, pending = false, stopped = false, last = 0, frames = 0, busy = 0, glChecks = 0, copyBack = !toBitmap;
const stop = (k, message) => { if (stopped) return; stopped = true; post({ type: "stop", kind: k, message: String(message || "").slice(0, 300) }); };
const report = (message, lineno, stack) => {
  if (stopped) return;
  stopped = true;
  post({ type: "stop", kind: "error", message: String(message || "오류").slice(0, 300), lineno: Number(lineno) || 0, stack: String(stack || "").slice(0, 2000) });
};
self.addEventListener("error", (e) => { e.preventDefault(); report(e.message, e.lineno, e.error && e.error.stack); });
self.addEventListener("unhandledrejection", (e) => { e.preventDefault(); const r = e.reason; report("처리 안 된 Promise 거부: " + String((r && r.message) || r), 0, r && r.stack); });
const fn = (f) => (typeof f === "function" ? f : null);
const scale2d = () => { if (g2) g2.setTransform(size.dpr, 0, 0, size.dpr, 0, 0); };
const surface = () => {
  if (!canvas) {
    if (typeof Offscreen !== "function") throw new Error("이 기기엔 OffscreenCanvas 가 없다");
    canvas = new Offscreen(INIT.pw, INIT.ph);
  }
  return canvas;
};
const app = {
  get size() { return { w: size.w, h: size.h, dpr: size.dpr }; },
  theme: Object.freeze(Object.assign({}, INIT.theme)),
  canvas2d() {
    if (kind === "gl") throw new Error("app.canvas2d() 와 app.webgl() 은 하나만 쓴다");
    if (!g2) {
      g2 = surface().getContext("2d");
      if (!g2) throw new Error("2D 컨텍스트를 못 만들었다");
      kind = "2d";
      scale2d();
    }
    return g2;
  },
  webgl() {
    if (kind === "2d") throw new Error("app.canvas2d() 와 app.webgl() 은 하나만 쓴다");
    if (!gl) {
      const c = surface();
      try { gl = c.getContext("webgl2"); } catch (e) { gl = null; }
      if (!gl) { stop("nogl", "WebGL2 를 만들 수 없다"); throw new Error("WebGL2 없음"); }
      kind = "gl";
      c.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stop("gpu", "WebGL 컨텍스트를 잃었다(GPU 부담)"); });
      // WebGL 은 컴파일 실패에 예외를 안 낸다 — 로그를 담은 예외로 바꿔 확인·고치기가 잡게 한다
      const compile = gl.compileShader.bind(gl), link = gl.linkProgram.bind(gl);
      gl.compileShader = (s) => { compile(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error("셰이더 컴파일 실패: " + String(gl.getShaderInfoLog(s) || "").slice(0, 500)); };
      gl.linkProgram = (p) => { link(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("셰이더 연결 실패: " + String(gl.getProgramInfoLog(p) || "").slice(0, 500)); };
    }
    return gl;
  },
  frame(f) { frameFn = fn(f); last = 0; },
  onPointer(f) { pointerFn = fn(f); },
  onKey(f) { keyFn = fn(f); },
  onControl(f) { controlFn = fn(f); },
  onResize(f) { resizeFn = fn(f); },
  controls(list) { post({ type: "controls", list: JSON.parse(JSON.stringify(list === undefined ? null : list)) }); },
  print(text) { post({ type: "text", text: String(text == null ? "" : text).slice(0, 2000) }); },
};
Object.freeze(app);
Object.defineProperty(self, "app", { value: app, writable: false, configurable: false });
// 2D 는 그림을 지우지 않고 베낀다(쌓아 그리는 프로그램). 베끼기가 안 되는 기기면 넘긴 그림을 다시 깔아 둔다
const send = () => {
  dirty = false;
  if (kind === "gl") { const b = canvas.transferToImageBitmap(); pending = true; post({ type: "frame", bitmap: b }, [b]); return; }
  pending = true;
  const copy = () => {
    const b = canvas.transferToImageBitmap();
    g2.save(); g2.setTransform(1, 0, 0, 1, 0, 0); g2.globalAlpha = 1; g2.globalCompositeOperation = "copy"; g2.drawImage(b, 0, 0); g2.restore();
    post({ type: "frame", bitmap: b }, [b]);
  };
  if (copyBack) { copy(); return; }
  toBitmap(canvas).then((b) => { if (stopped) b.close(); else post({ type: "frame", bitmap: b }, [b]); }, () => { copyBack = true; if (!stopped) copy(); });
};
const tick = () => {
  if (stopped) return;
  later(tick, 33);
  if (!visible) return;
  if (frameFn) {
    const t = clock();
    const dt = last ? Math.min((t - last) / 1000, 0.25) : 0;
    last = t;
    frameFn(dt);
    busy += clock() - t;
    frames++;
    dirty = true;
    if (gl && glChecks < 5) { glChecks++; const err = gl.getError(); if (err && !gl.isContextLost()) throw new Error("WebGL 오류 0x" + err.toString(16)); }
  }
  if (dirty && !pending && kind) send();
};
self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (stopped) return;
  handle(m);
  // WebGL 은 그린 작업 안에서 넘긴다(다음 작업으로 미루면 그리는 판이 비워질 수 있다)
  if (kind === "gl" && dirty && !pending && visible) send();
});
const handle = (m) => {
  if (m.type === "ping") post({ type: "pong", n: m.n, anim: !!frameFn, frames, busy: Math.round(busy), kind });
  else if (m.type === "ack") pending = false;
  else if (m.type === "visible") { visible = !!m.on; last = 0; }
  else if (m.type === "pointer") { if (pointerFn) { pointerFn({ type: String(m.kind), x: Number(m.x), y: Number(m.y) }); dirty = true; } }
  else if (m.type === "key") { if (keyFn) { keyFn({ type: String(m.kind), key: String(m.key) }); dirty = true; } }
  else if (m.type === "control") { if (controlFn) { controlFn(String(m.id), m.value); dirty = true; } }
  else if (m.type === "resize") {
    size.w = m.w; size.h = m.h; size.dpr = m.dpr;
    if (canvas) { canvas.width = m.pw; canvas.height = m.ph; scale2d(); if (gl) gl.viewport(0, 0, m.pw, m.ph); }
    if (resizeFn) resizeFn({ w: size.w, h: size.h, dpr: size.dpr });
    dirty = true;
  }
};
post({ type: "boot" });
// 맨 위 코드가 다 돈 뒤(같은 작업이 끝난 뒤) — 끝없이 돌면 여기 안 오고 감시가 멈춤으로 본다
later(() => { if (stopped) return; post({ type: "ready" }); tick(); }, 0);
`;

interface WorkerInit { w: number; h: number; dpr: number; pw: number; ph: number; theme: ProgramTheme }
const head = (init: WorkerInit) => `(() => {\n"use strict";\nconst INIT = ${JSON.stringify(init)};${PRELUDE_BODY}})();`;
/** 머리의 줄 수(모델 코드 1번 줄 = 워커 글의 PRELUDE_LINES + 1번 줄) */
export const PRELUDE_LINES = head({ w: 1, h: 1, dpr: 1, pw: 1, ph: 1, theme: { dark: false, fg: "", bg: "", accent: "" } }).split("\n").length;
export const workerSource = (code: string, init: WorkerInit): string => `${head(init)}\n${code}`;

/** 상자 틀(srcdoc). 이 CSP 가 앱 CSP 에 더해져 워커에 걸린다. 스크립트는 앱 파일(public/progframe.js) — 앱 CSP 가 인라인을 막는다 */
export const FRAME_CSP = "default-src 'none'; script-src 'self'; worker-src blob:; connect-src 'none'";
export const frameHtml = (origin: string): string =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script src="${origin}/progframe.js"></script>`;

// ── 받은 값 검사(순수 함수) ────────────────────────────────────────────────────

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 그릴 크기: 배율 2 까지, 그리는 판의 긴 변 1280px 까지 */
export function fitSize(w: number, h: number, dpr: number): { w: number; h: number; dpr: number; pw: number; ph: number } {
  const W = Math.round(num(w, 1, 8192, 360)), H = Math.round(num(h, 1, 8192, 240));
  const d = Math.min(num(dpr, 0.25, LIMIT.dpr, 1), LIMIT.side / Math.max(W, H));
  return { w: W, h: H, dpr: d, pw: Math.max(1, Math.round(W * d)), ph: Math.max(1, Math.round(H * d)) };
}

const cleanTheme = (t: ProgramTheme): ProgramTheme => ({ dark: t?.dark === true, fg: str(t?.fg, 60), bg: str(t?.bg, 60), accent: str(t?.accent, 60) });

/** 워커가 준 조작 칸 → 앱이 그릴 것. 8개까지, 아는 종류만, 같은 id 는 처음 것만, 수는 범위로 */
export function parseControls(v: unknown): Control[] {
  const out: Control[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    if (out.length >= LIMIT.controls) break;
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const id = str(o.id, LIMIT.id), label = str(o.label, LIMIT.label);
    if (!id || seen.has(id)) continue;
    let c: Control | null = null;
    if (o.kind === "button") c = { id, kind: "button", label };
    else if (o.kind === "toggle") c = { id, kind: "toggle", label, value: o.value === true };
    else if (o.kind === "text") c = { id, kind: "text", label, value: typeof o.value === "string" ? o.value.slice(0, LIMIT.textValue) : "" };
    else if (o.kind === "slider") {
      const min = num(o.min, -1e9, 1e9, 0), max = num(o.max, -1e9, 1e9, 1);
      if (!(min < max)) continue;
      const step = num(o.step, 0, max - min, 0) || (max - min) / 100;
      c = { id, kind: "slider", label, min, max, step, value: num(o.value, min, max, min) };
    } else if (o.kind === "select") {
      const options = [...new Set((Array.isArray(o.options) ? o.options : []).map((s) => str(s, LIMIT.label)).filter(Boolean))].slice(0, LIMIT.options);
      if (!options.length) continue;
      c = { id, kind: "select", label, options, value: options.includes(o.value as string) ? (o.value as string) : options[0] };
    }
    if (c) { seen.add(id); out.push(c); }
  }
  return out;
}

export const clipText = (v: unknown): string => (typeof v === "string" ? v.slice(0, LIMIT.text) : "");

/** 워커 글의 줄 → 모델 코드의 줄. 스택에서 머리 밖의 첫 자리, 없으면 lineno. 머리 안이면 없음 */
export function modelLine(stack: string, lineno: number, offset = PRELUDE_LINES): number | undefined {
  for (const l of stack.split("\n")) {
    const m = /:(\d+):\d+\)?\s*$/.exec(l);
    if (m && Number(m[1]) > offset) return Number(m[1]) - offset;
  }
  return lineno > offset ? lineno - offset : undefined;
}

/** 워커·틀이 보낸 멈춤 → Stop. 모르는 종류는 오류로 */
export function toStop(m: Record<string, unknown>): Stop {
  const kind = m.kind === "hang" || m.kind === "nogl" || m.kind === "gpu" ? m.kind : "error";
  const message = typeof m.message === "string" ? m.message.slice(0, LIMIT.message) : "";
  const line = modelLine(typeof m.stack === "string" ? m.stack : "", typeof m.lineno === "number" ? m.lineno : 0);
  return { kind, ...(message ? { message } : {}), ...(line ? { line } : {}) };
}

export interface Pong { anim: boolean; frames: number; busy: number; kind: "" | "2d" | "gl" }
const parsePong = (m: Record<string, unknown>): Pong => ({
  anim: m.anim === true, frames: num(m.frames, 0, 1e9, 0), busy: num(m.busy, 0, 1e12, 0), kind: m.kind === "2d" || m.kind === "gl" ? m.kind : "",
});

// ── 상자 ──────────────────────────────────────────────────────────────────────

interface LaunchOpts {
  boot?(): void; ready?(): void; pong?(p: Pong): void;
  hangMs?: number;
  /** 느리면 배율을 낮추고 그래도 느리면 heavy 로 멈춘다(SLOW — 실행 창만) */
  slow?: boolean;
}

/** 상자 하나를 띄운다(실행 창·확인 단계·점검기가 같이 쓴다) */
export function launch(code: string, o: StartOpts, opt: LaunchOpts = {}): ProgramRun {
  const hangMs = opt.hangMs ?? HANG_MS;
  // 창이 바란 크기와 지금 배율 단계(SLOW.scales). 창이 크기를 바꿔도 낮춘 단계는 이어 간다. 새로 띄우면 처음(2)부터
  let want = { w: o.w, h: o.h, dpr: o.dpr }, scale = 0, base: { t: number; frames: number } | null = null;
  const fit = () => fitSize(want.w, want.h, Math.min(want.dpr, SLOW.scales[scale]));
  const source = workerSource(code, { ...fit(), theme: cleanTheme(o.theme) });
  const on: { frame?: (b: ImageBitmap) => void; controls?: (c: Control[]) => void; text?: (s: string) => void; stop?: (s: Stop) => void } = {};
  let ended: Stop | null = null, booted = false, visible = true, ping = 0, waitSince = 0;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.display = "none";
  frame.srcdoc = frameHtml(location.origin);
  const send = (m: unknown) => frame.contentWindow?.postMessage(m, "*");
  const end = (s: Stop) => {
    if (ended) return;
    ended = s;
    window.removeEventListener("message", listen);
    clearInterval(dog);
    clearTimeout(startTimer);
    send({ type: "kill" });
    frame.remove();
    on.stop?.(s);
  };
  const startTimer = setTimeout(() => { if (!booted) end({ kind: "error", message: "상자를 띄우지 못했다" }); }, START_MS);
  // 멈춤 감시: 답을 기다리는 물음이 hangMs 넘게 남아 있으면 멈춘 것. 앱 타이머가 늦게 돌아도(창이 가려짐) 물음을 늦게 보낼 뿐 잘못 끊지 않는다
  const dog = setInterval(() => {
    if (!booted || !visible || ended) return;
    const now = performance.now();
    if (waitSince && now - waitSince > hangMs) return end({ kind: "hang", message: `${hangMs / 1000}초 동안 답이 없다` });
    if (!waitSince) { waitSince = now; send({ type: "ping", n: ++ping }); }
  }, PING_MS);
  // 느림: 워커가 센 프레임 수(pong)를 SLOW.ms 마다 본다. 안 보이거나 크기를 바꾼 뒤엔 다시 잰다
  const pace = (p: Pong) => {
    const now = performance.now();
    if (!p.anim || !visible) { base = null; return; }
    if (!base) { base = { t: now, frames: p.frames }; return; }
    if (now - base.t < SLOW.ms) return;
    const fps = ((p.frames - base.frames) * 1000) / (now - base.t);
    base = { t: now, frames: p.frames };
    if (fps >= SLOW.fps) return;
    const d = fit().dpr;
    const next = SLOW.scales.findIndex((s, i) => i > scale && fitSize(want.w, want.h, Math.min(want.dpr, s)).dpr < d);
    if (next < 0) return end({ kind: "heavy", message: `초당 ${fps.toFixed(1)}장 — 가장 낮은 배율에서도 느리다` });
    scale = next;
    base = null;
    send({ type: "resize", ...fit() });
  };
  const listen = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || ended) return;
    const m = (e.data && typeof e.data === "object" ? e.data : {}) as Record<string, unknown>;
    switch (m.type) {
      case "frame-ready": send({ type: "init", source }); break;
      case "boot": if (!booted) { booted = true; opt.boot?.(); } break;
      case "ready": opt.ready?.(); break;
      case "pong": {
        if (m.n === ping) waitSince = 0;
        const p = parsePong(m);
        opt.pong?.(p);
        if (opt.slow) pace(p);
        break;
      }
      case "frame": {
        send({ type: "ack" });
        const b = m.bitmap;
        if (typeof ImageBitmap !== "undefined" && b instanceof ImageBitmap) { if (on.frame) on.frame(b); else b.close(); }
        break;
      }
      case "controls": on.controls?.(parseControls(m.list)); break;
      case "text": on.text?.(clipText(m.text)); break;
      case "stop": case "werr": end(toStop(m)); break;
    }
  };
  window.addEventListener("message", listen);
  document.body.appendChild(frame);
  return {
    onFrame: (fn) => { on.frame = fn; },
    onControls: (fn) => { on.controls = fn; },
    onText: (fn) => { on.text = fn; },
    onStop: (fn) => { on.stop = fn; if (ended) fn(ended); },
    pointer: (e) => send({ type: "pointer", kind: e.type, x: Number(e.x) || 0, y: Number(e.y) || 0 }),
    key: (e) => send({ type: "key", kind: e.type, key: String(e.key).slice(0, 40) }),
    control: (id, value) => send({ type: "control", id: String(id), value: typeof value === "string" ? value.slice(0, LIMIT.textValue) : value }),
    resize: (w, h, dpr) => { want = { w, h, dpr }; base = null; send({ type: "resize", ...fit() }); },
    visible: (v) => { visible = v; waitSince = 0; base = null; send({ type: "visible", on: v }); },
    stop: () => end({ kind: "closed" }),
  };
}

let current: ProgramRun | null = null;

/** 실행 창이 부른다. 한 창에서 한 번에 하나만 돈다(앞의 것은 멈춘다) */
export function startProgram(code: string, o: StartOpts): ProgramRun {
  current?.stop();
  const run = launch(code, o, { slow: true });
  current = run;
  return run;
}

// ── 확인 단계(§5.1) ───────────────────────────────────────────────────────────

/** 너무 큼·불러오기 오류·예외·멈춤·WebGL 없음·GPU·너무 무거움·빈 화면 */
export type CheckKind = "big" | "load" | "error" | "hang" | "nogl" | "gpu" | "heavy" | "blank";
export type CheckResult =
  | { ok: true; gl: boolean }
  | { ok: false; kind: CheckKind; message: string; line?: number; during?: string };

export const CHECK_KIND_TEXT: Record<CheckKind, string> = {
  big: "너무 큼", load: "불러오기 오류", error: "예외", hang: "멈춤", nogl: "WebGL 없음", gpu: "GPU", heavy: "너무 무거움", blank: "빈 화면",
};
const CHECK_HANG_MS = 2_000;
const CHECK_SIZE = { w: 360, h: 240, dpr: 1 } as const;
const CHECK_THEME: ProgramTheme = { dark: false, fg: "#222222", bg: "#ffffff", accent: "#e07a3f" };
/** 프레임 한 번에 평균 이보다 오래 걸리면 초당 10장이 안 된다 */
const HEAVY_MS = 100;
export const CODE_MAX = 40_000;

/** 작게 줄인 그림이 한 색인가(픽셀 rgba 배열) */
export function isBlank(px: ArrayLike<number>, tol = 6): boolean {
  for (let i = 4; i < px.length; i += 4) for (let k = 0; k < 4; k++) if (Math.abs(px[i + k] - px[k]) > tol) return false;
  return true;
}

/** 흉내 입력: 세 자리 누르기·끌기·떼기, 조작 칸마다 한 번, 크기 바꾸기 한 번 */
export function checkInputs(controls: Control[], w: number = CHECK_SIZE.w, h: number = CHECK_SIZE.h): { label: string; act: (r: ProgramRun) => void }[] {
  const out: { label: string; act: (r: ProgramRun) => void }[] = [];
  for (const [fx, fy] of [[0.25, 0.3], [0.5, 0.5], [0.75, 0.7]]) {
    const x = Math.round(w * fx), y = Math.round(h * fy);
    out.push({ label: `누르기(${x},${y})`, act: (r) => r.pointer({ type: "down", x, y }) });
    out.push({ label: `끌기(${x},${y}→${x + 30},${y + 15})`, act: (r) => { r.pointer({ type: "move", x: x + 15, y: y + 8 }); r.pointer({ type: "move", x: x + 30, y: y + 15 }); } });
    out.push({ label: `떼기(${x + 30},${y + 15})`, act: (r) => r.pointer({ type: "up", x: x + 30, y: y + 15 }) });
  }
  for (const c of controls) {
    const name = `조작 칸 '${c.label || c.id}'`;
    if (c.kind === "button") out.push({ label: `${name} 누르기`, act: (r) => r.control(c.id, true) });
    else if (c.kind === "slider") out.push({ label: `${name} 끝에서 끝`, act: (r) => { r.control(c.id, c.min); r.control(c.id, c.max); } });
    else if (c.kind === "toggle") out.push({ label: `${name} 바꾸기`, act: (r) => r.control(c.id, !c.value) });
    else if (c.kind === "select") out.push({ label: `${name} 고르기`, act: (r) => r.control(c.id, c.options[c.options.length - 1]) });
    else out.push({ label: `${name} 입력`, act: (r) => r.control(c.id, "가나 ab 12") });
  }
  out.push({ label: "크기 바꾸기(300×300)", act: (r) => r.resize(300, 300, 1) });
  return out;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 그림을 64×64 로 줄여 픽셀을 읽는다 */
function pixelsOf(b: ImageBitmap): Uint8ClampedArray | null {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    if (!g) return null;
    g.drawImage(b, 0, 0, 64, 64);
    return g.getImageData(0, 0, 64, 64).data;
  } catch {
    return null;
  }
}

/**
 * 선물로 주기 전에 숨은 상자에서 돌려 본다(10초 안, 모델 호출 없음). 맨 위 코드 2초 → 흉내 입력하며 4초 → 무거움·빈 화면.
 * 산책한 기기(맥)에서만
 */
export async function checkProgram(code: string): Promise<CheckResult> {
  if (code.length > CODE_MAX) return { ok: false, kind: "big", message: `${code.length.toLocaleString()}자 — ${CODE_MAX.toLocaleString()}자를 넘는다` };
  let booted = false, ready = false, stop: Stop | null = null, last: ImageBitmap | null = null, text = "", controls: Control[] = [], pong: Pong | null = null;
  let during = "시작(맨 위 코드)";
  const run = launch(code, { ...CHECK_SIZE, theme: CHECK_THEME }, { boot: () => { booted = true; }, ready: () => { ready = true; }, pong: (p) => { pong = p; }, hangMs: CHECK_HANG_MS });
  run.onStop((s) => { stop = s; });
  run.onFrame((b) => { last?.close(); last = b; });
  run.onText((s) => { text = s; });
  run.onControls((c) => { controls = c; });
  const until = async (ms: number, done: () => boolean) => { for (const end = performance.now() + ms; !done() && performance.now() < end;) await sleep(50); };
  const fail = (s: Stop): CheckResult => s.kind === "closed"
    ? { ok: false, kind: "error", message: "상자가 닫혔다" }
    : { ok: false, kind: s.kind === "error" && !booted ? "load" : s.kind, message: s.message ?? "", ...(s.line ? { line: s.line } : {}), during };
  try {
    await until(START_MS + CHECK_HANG_MS, () => ready || !!stop);
    if (stop) return fail(stop);
    if (!ready) return { ok: false, kind: booted ? "hang" : "load", message: booted ? "맨 위 코드가 끝나지 않는다" : "워커가 뜨지 않았다", during };
    await sleep(200); // 맨 위 코드가 낸 조작 칸을 받는다
    const steps = checkInputs(controls);
    const gap = Math.max(80, Math.floor(3_400 / steps.length));
    for (const s of steps) {
      during = s.label;
      s.act(run);
      await sleep(gap);
      if (stop) return fail(stop);
    }
    during = "그리기(프레임)";
    await sleep(600);
    if (stop) return fail(stop);
    const p = pong as Pong | null;
    if (p?.anim && p.frames >= 3 && p.busy / p.frames > HEAVY_MS) return { ok: false, kind: "heavy", message: `프레임 한 번에 평균 ${Math.round(p.busy / p.frames)}ms — 초당 10장이 안 된다`, during };
    const px = last ? pixelsOf(last) : null;
    if (!text.trim() && (!px || isBlank(px))) return { ok: false, kind: "blank", message: last ? "그림이 한 색뿐이고 글 칸도 비었다" : "그림도 글도 없다", during };
    return { ok: true, gl: p?.kind === "gl" };
  } finally {
    run.stop();
    (last as ImageBitmap | null)?.close();
  }
}

/** 고치기 호출에 넣을 오류 보고: 종류·메시지·줄과 앞뒤 3줄·어느 흉내 입력에서 */
export function checkReport(r: Exclude<CheckResult, { ok: true }>, code: string): string {
  const lines = code.split("\n");
  const at = r.line && r.line <= lines.length ? r.line : 0;
  const from = Math.max(1, at - 3), to = Math.min(lines.length, at + 3), wide = String(to).length;
  const near = at ? lines.slice(from - 1, to).map((l, i) => `${from + i === at ? ">" : " "}${String(from + i).padStart(wide)} | ${l}`).join("\n") : "";
  return [
    `종류: ${CHECK_KIND_TEXT[r.kind]}`,
    r.message ? `메시지: ${r.message}` : "",
    r.line ? `줄: ${r.line}` : "",
    near,
    r.during ? `어디서: ${r.during}` : "",
  ].filter(Boolean).join("\n");
}
