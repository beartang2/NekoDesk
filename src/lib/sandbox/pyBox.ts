import nekoDraw from "../../../src-tauri/src/exec/neko_draw.py?raw";
import { LOCK_GLOBALS_JS } from "./workerLock";

/**
 * 폰의 파이썬 실행(code.exec 의 python). 맥은 python3 하위 프로세스(src-tauri/src/exec)인데 iOS 는 프로세스를 못 띄워,
 * Pyodide(WASM CPython)를 앱에 묶어 돌린다 — 그림 도구 neko_draw.py 를 맥과 같은 파일 그대로 쓴다(유르미 그림체).
 *
 * 격리(모델이 쓴 코드가 앱에 닿지 않게):
 * - 숨은 iframe(srcdoc) 안의 Web Worker 에서 돈다. 워커엔 window·DOM·Tauri invoke 가 없다. 밖과는 postMessage 뿐이고,
 *   받는 쪽(여기)은 글·숫자만 꺼내 쓴다.
 * - 틀은 앱의 CSP(tauri.conf.json)를 물려받고 제 CSP 를 더 얹는다 — 둘 다 지켜야 한다. 그 CSP 가 워커(blob: 로 띄운다)에
 *   그대로 걸린다: 네트워크 없음(connect-src 'none'), 스크립트는 앱 자체 주소('self')뿐, 글을 코드로 돌리기(eval) 없음.
 *   Pyodide 의 스크립트 둘은 워커가 앱 자체 주소에서 불러오고(blob: 스크립트는 앱 CSP 가 막는다), 나머지 파일(WASM·표준
 *   라이브러리)은 여기서 읽어 메시지로 건넨다 — 워커는 아무것도 내려받지 않는다.
 * - 파이썬에서 JS 로 가는 모듈(js·pyodide_js)을 지우고, 워커의 네트워크·저장소 전역(fetch·WebSocket·indexedDB …)도 지운다.
 * - 30초를 넘으면 iframe 째 없앤다(무한 루프). 2분 안 쓰면 내려놓는다(메모리). 앱이 뒤로 가도 쉬던 상자는 바로 내려놓는다.
 */
import type { MadeFile } from "../../agent/types";
import { IS_PHONE } from "../platform";

export interface PyResult { stdout: string; stderr: string; exit_code: number; truncated: boolean; image_data_url?: string; files?: MadeFile[] }

/** 여기서 읽어 워커에 건네는 파일. 스크립트 둘(pyodide.mjs·pyodide.asm.mjs)은 워커가 앱 주소에서 직접 불러온다 */
const FILES = ["pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"] as const;
const RUN_MS = 30_000, START_MS = 90_000, IDLE_MS = 120_000;
/** 맥과 같은 출력 상한(src-tauri/src/exec/mod.rs MAX_OUTPUT) */
const MAX_OUTPUT = 4000;
/** 다시 띄운 워커에 되돌려 줄 파일(그림·그린 코드)의 크기 상한 */
const KEEP_BYTES = 2_000_000;
/** 만든 파일 카드 하나의 상한과 수(맥 exec MADE_MAX·MADE_COUNT 와 같다, docs/neko-chat-files.md) */
const MADE_MAX = 1_000_000, MADE_COUNT = 8;
const MIME: Record<string, string> = {
  html: "text/html", htm: "text/html", csv: "text/csv", tsv: "text/tab-separated-values", txt: "text/plain", md: "text/plain", log: "text/plain",
  json: "application/json", js: "text/javascript", css: "text/css", xml: "application/xml", py: "text/x-python", pdf: "application/pdf",
};
/** 만든 파일의 종류(확장자로 — 워커가 준 종류는 믿지 않는다) */
export const madeMime = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/**
 * 쓴 코드(/neko/run.py)를 돌리는 파이썬. 맥처럼 그린 코드를 NEKO_SOURCE 로 넣어 주고(neko_draw.save 가 .py 로 남긴다),
 * 오류는 쓴 코드의 줄부터 보이고, 끝난 값(exit code)을 돌려준다
 */
export const PY_BOOT = [
  "import os, sys, runpy, traceback",
  "os.environ['NEKO_SOURCE'] = open('/neko/run.py', encoding='utf-8').read()",
  "__neko_code = 0",
  "try:",
  "    runpy.run_path('/neko/run.py', run_name='__main__')",
  "except SystemExit as e:",
  "    __neko_code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)",
  "except BaseException as e:",
  "    tb = e.__traceback__",
  "    while tb is not None and tb.tb_frame.f_code.co_filename != '/neko/run.py':",
  "        tb = tb.tb_next",
  "    traceback.print_exception(type(e), e, tb)",
  "    __neko_code = 1",
  "sys.stdout.flush(); sys.stderr.flush()",
  "__neko_code",
].join("\n");

/** 워커 안에서 도는 코드. 번들러를 거치지 않는 글이다(틀이 blob: 워커로 띄운다) */
export const WORKER_SOURCE = String.raw`
const files = {};
let py = null, out = [], err = [], size = 0;
const push = (to) => (s) => { if (size < 200000) { to.push(s); size += s.length + 1; } };
const b64 = (bytes) => { let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };
const IMG = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const OUT = "/neko/out";
const BOOT = ${JSON.stringify(PY_BOOT)};

async function init(m) {
  Object.assign(files, m.files);
  // Pyodide 가 제 파일을 찾을 때만 쓰는 가짜 fetch: 받은 바이트를 돌려준다(진짜 네트워크는 CSP 가 막는다)
  self.fetch = async (u) => {
    const name = String(u).split("/").pop();
    if (!(name in files)) throw new TypeError("blocked");
    return new Response(files[name], { headers: { "content-type": name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
  };
  const { loadPyodide } = await import(m.base + "pyodide.mjs");
  const createPyodideModule = (await import(m.base + "pyodide.asm.mjs")).default;
  py = await loadPyodide({
    indexURL: "https://pyodide.invalid/",
    createPyodideModule,
    lockFileContents: JSON.parse(new TextDecoder().decode(files["pyodide-lock.json"])),
    stdout: (s) => push(out)(s),
    stderr: (s) => push(err)(s),
  });
  py.FS.mkdirTree("/neko/lib");
  py.FS.mkdirTree(OUT);
  py.FS.writeFile("/neko/lib/neko_draw.py", m.nekoDraw);
  for (const [name, text] of Object.entries(m.keep || {})) py.FS.writeFile(OUT + "/" + name, text);
  py.runPython("import sys, os\nsys.path.insert(0, '/neko/lib')\nos.chdir('" + OUT + "')");
  // 파이썬에서 JS 로 가는 길을 끊는다
  py.unregisterJsModule("js");
  py.unregisterJsModule("pyodide_js");
  py.runPython("for _m in ('js', 'pyodide_js'):\n    sys.modules.pop(_m, None)\ndel _m");
  ${LOCK_GLOBALS_JS}
  for (const k of Object.keys(files)) delete files[k];
  self.postMessage({ type: "ready" });
}

/** 출력 폴더의 파일마다 고친 때·크기(이번 실행이 만들거나 바꾼 것을 가린다) */
function listing() {
  const seen = {};
  for (const name of py.FS.readdir(OUT)) {
    if (name === "." || name === "..") continue;
    const st = py.FS.stat(OUT + "/" + name);
    if (py.FS.isFile(st.mode)) seen[name] = [st.mtime.getTime ? st.mtime.getTime() : Number(st.mtime), st.size];
  }
  return seen;
}

function run(m) {
  out = []; err = []; size = 0;
  const before = listing();
  py.FS.writeFile("/neko/run.py", m.code);
  let code = 1;
  try { code = Number(py.runPython(BOOT)) || 0; } catch (e) { push(err)(String(e && e.message || e)); }
  // 이번에 만든 그림 중 가장 새것(맥의 collect_output_image 와 같다)과, 다시 띄울 때 되돌릴 글 파일들, 그림 아닌 만든 파일(카드 —
  // 맥 collect_made_files 와 같다: 이번에 만든 그림과 이름이 같은 그린 코드 .py 는 뺀다)
  let image = null, newest = -1;
  const keep = {}, made = [], pics = new Set();
  const stem = (n) => n.replace(/\.[^.]*$/, "");
  for (const [name, [at, bytes]] of Object.entries(listing())) {
    const path = OUT + "/" + name, ext = name.split(".").pop().toLowerCase(), was = before[name];
    const fresh = !was || was[0] !== at || was[1] !== bytes;
    if (IMG[ext] && fresh) pics.add(stem(name));
    if (IMG[ext] && fresh && at >= newest && bytes <= 4000000) { newest = at; image = [path, IMG[ext]]; }
    if ((ext === "svg" || ext === "py") && bytes <= 400000) keep[name] = py.FS.readFile(path, { encoding: "utf8" });
    if (!IMG[ext] && fresh && !name.startsWith(".")) made.push([name, bytes, path]);
  }
  const files = made.filter(([n]) => !pics.has(stem(n))).slice(0, ${MADE_COUNT})
    .map(([n, bytes, path]) => [n, bytes, bytes <= ${MADE_MAX} ? b64(py.FS.readFile(path)) : null]);
  self.postMessage({ type: "done", id: m.id, exit_code: code, stdout: out.join("\n"), stderr: err.join("\n"),
    image: image ? "data:" + image[1] + ";base64," + b64(py.FS.readFile(image[0])) : null, keep, files });
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === "init") init(m).catch((x) => self.postMessage({ type: "error", error: String(x && x.message || x) }));
  else if (m.type === "run") { try { run(m); } catch (x) { self.postMessage({ type: "error", id: m.id, error: String(x && x.message || x) }); } }
};
`;

/**
 * 워커를 품는 숨은 틀. 이 CSP 가 앱 CSP 에 더해져 워커(blob: 로 띄운다)에 그대로 걸린다. 스크립트는 파일(public/pyframe.js)이다 —
 * 앱 CSP 가 인라인 스크립트를 막는다. origin = 앱 주소(srcdoc 틀의 'self' 도 이 주소다)
 */
export const FRAME_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'";
export const frameHtml = (origin: string): string =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script src="${origin}/pyframe.js"></script>`;

type Msg = { type?: unknown; id?: unknown; error?: unknown; exit_code?: unknown; stdout?: unknown; stderr?: unknown; image?: unknown; keep?: unknown; files?: unknown };
interface Box { frame: HTMLIFrameElement; send(m: unknown, transfer?: Transferable[]): void; on: ((m: Msg) => void) | null; stop(): void }

let box: Promise<Box> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idle: ReturnType<typeof setTimeout> | undefined;
let runId = 0;
/** 지난 실행들이 남긴 그림·코드(이름 → 글). 워커를 다시 띄울 때 되돌려, 앞서 그린 것을 고쳐 다시 돌릴 수 있게 */
let kept: Record<string, string> = {};

const text = (v: unknown, max = 400_000): string => (typeof v === "string" ? v.slice(0, max) : "");
function clip(s: string): [string, boolean] {
  const chars = Array.from(s);
  return chars.length <= MAX_OUTPUT ? [s, false] : [chars.slice(0, MAX_OUTPUT).join("") + "…(잘림)", true];
}

function start(): Promise<Box> {
  return new Promise<Box>((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.display = "none";
    frame.srcdoc = frameHtml(location.origin);
    const b: Box = {
      frame,
      on: null,
      send: (m, transfer) => frame.contentWindow?.postMessage(m, "*", transfer ?? []),
      stop: () => { window.removeEventListener("message", listen); frame.remove(); clearTimeout(timer); },
    };
    const fail = (why: string) => { b.stop(); reject(new Error(why)); };
    const timer = setTimeout(() => fail("파이썬을 준비하지 못했습니다(시간 초과)."), START_MS);
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const m = (e.data ?? {}) as Msg;
      if (m.type === "frame-ready") {
        // 앱에 묶인 Pyodide 파일(폰 빌드에만 있다 — vite.config.ts)을 읽어 건넨다
        Promise.all(FILES.map(async (n) => {
          const res = await fetch(`${import.meta.env.BASE_URL}pyodide/${n}`);
          if (!res.ok) throw new Error(`pyodide/${n} ${res.status}`);
          return [n, await res.arrayBuffer()] as const;
        })).then((got) => {
          const files = Object.fromEntries(got);
          const base = new URL(`${import.meta.env.BASE_URL}pyodide/`, location.href).href;
          b.send({ type: "init", worker: WORKER_SOURCE, files, base, nekoDraw, keep: kept }, Object.values(files));
        }, (x) => fail(`파이썬 파일을 읽지 못했습니다(${x instanceof Error ? x.message : x}).`));
      } else if (m.type === "ready") { clearTimeout(timer); resolve(b); }
      else if (m.type === "error" && !b.on) fail(`파이썬을 준비하지 못했습니다(${text(m.error, 300)}).`);
      else b.on?.(m);
    };
    window.addEventListener("message", listen);
    document.body.appendChild(frame);
  });
}

function drop(): void {
  clearTimeout(idle);
  const b = box;
  box = null;
  void b?.then((x) => x.stop(), () => {});
}

async function runOnce(code: string): Promise<PyResult> {
  clearTimeout(idle);
  let b: Box;
  try { b = await (box ??= start()); } catch (x) {
    box = null;
    return { stdout: "", stderr: x instanceof Error ? x.message : String(x), exit_code: -1, truncated: false };
  }
  const id = ++runId;
  const m = await new Promise<Msg | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), RUN_MS);
    b.on = (msg) => { if (msg.id === id) { clearTimeout(timer); resolve(msg); } };
    b.send({ type: "run", id, code });
  });
  b.on = null;
  if (!m || m.type !== "done") {
    drop(); // 멈춘 워커는 틀째 없앤다. 다음 실행은 새로 띄운다
    return { stdout: "", stderr: m ? `실행하지 못했습니다(${text(m.error, 300)}).` : "실행 시간 초과 (30초)", exit_code: -1, truncated: false };
  }
  // 워커가 준 것은 글·숫자만 꺼내 쓴다
  if (m.keep && typeof m.keep === "object") {
    const next: Record<string, string> = {};
    let bytes = 0;
    for (const [name, body] of Object.entries(m.keep as Record<string, unknown>)) {
      if (typeof body !== "string" || !/^[^/\\]{1,120}\.(svg|py)$/.test(name) || (bytes += body.length) > KEEP_BYTES) continue;
      next[name] = body;
    }
    kept = next;
  }
  idle = setTimeout(drop, IDLE_MS);
  const [stdout, cutOut] = clip(text(m.stdout)), [stderr, cutErr] = clip(text(m.stderr));
  const image = typeof m.image === "string" && /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(m.image) ? m.image : undefined;
  const files = madeFiles(m.files);
  return { stdout, stderr, exit_code: Number.isInteger(m.exit_code) ? (m.exit_code as number) : -1, truncated: cutOut || cutErr, ...(image ? { image_data_url: image } : {}), ...(files.length ? { files } : {}) };
}

/** 워커가 준 만든 파일 목록 [이름, 크기, base64|null] — 꼴이 맞는 것만. 종류는 이름으로 정한다. 폰엔 경로가 없다 */
export function madeFiles(raw: unknown): MadeFile[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MADE_COUNT).flatMap((x): MadeFile[] => {
    if (!Array.isArray(x)) return [];
    const [name, size, b64] = x as unknown[];
    if (typeof name !== "string" || !/^[^/\\]{1,120}$/.test(name) || typeof size !== "number" || !(size >= 0)) return [];
    const ok = typeof b64 === "string" && b64.length <= Math.ceil(MADE_MAX / 3) * 4 && /^[A-Za-z0-9+/=]*$/.test(b64);
    const mime = madeMime(name);
    return [{ name, mime, size, data: ok ? `data:${mime};base64,${b64}` : "", path: "" }];
  });
}

/** 돌고 있거나 차례를 기다리는 실행 수 */
let busy = 0;

/** 파이썬 코드를 격리된 곳에서 돌린다. 한 번에 하나씩(먼저 온 것부터) */
export function runPython(code: string): Promise<PyResult> {
  busy++;
  const next = queue.then(() => runOnce(code)).finally(() => { busy--; });
  queue = next.catch(() => {});
  return next;
}

// 폰 앱이 뒤로 가면 쉬던 상자를 바로 내려놓는다(사용자 결정 2026-12-10 — 쉬는 상자가 WebContent 에 150MB 넘게 남는다,
// docs/neko-perf.md §5.5). 돌고 있으면 그대로 두고 끝난 뒤 2분 타이머를 따른다. 다시 쓰면 새로 띄운다(남긴 파일은 되살린다)
if (IS_PHONE) document.addEventListener("visibilitychange", () => { if (document.hidden && !busy) drop(); });

/** 시험용: 워커를 내려놓고 남긴 파일을 비운다 */
export function resetPyBox(): void { drop(); kept = {}; }
