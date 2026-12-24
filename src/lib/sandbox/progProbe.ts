import { IS_PHONE } from "../platform";
import { launch, type ProgramTheme, type Stop } from "./progBox";
import { WORKER_BLOCKED } from "./workerLock";

/**
 * 프로그램 상자 점검(개발 빌드 전용, 설정 › 고양이 › 개발자 '프로그램 상자' — docs/neko-program-gift.md §13.1). 맥에서만(폰은 프로그램을 안 돌린다).
 * 실제 상자(lib/progBox 의 launch — progframe.js 틀 + 워커 머리)에 점검용 '프로그램'을 넣어 돌린다. 모델이 쓴 프로그램과 같은 길이다:
 * - 기본 점검: 머리가 지운 네트워크·저장소 전역이 정말 없는가(IndexedDB 포함 — 틀이 앱과 같은 출처라 머리가 막아야 한다), eval·바깥 스크립트
 *   불러오기 막힘, 2D·WebGL 그림이 앱까지 오는가(맨 위에서 그린 것·프레임마다 그린 것), 셰이더 오류가 예외로 잡히는가, 무한 루프를 멈춤으로 끊는가.
 * - 무거운 것(따로 누름): 무거운 셰이더를 실행 창처럼(느리면 배율 낮추기) 돌려 배율이 낮아지는가·무엇으로 멈추는가, 메모리를 크게 잡으면
 *   어떻게 되는가 — 앱 웹뷰가 죽을 수 있다.
 * 앱 CSP 는 빌드된 앱에만 걸린다. 상자는 틀 CSP 를 따로 걸어 개발 서버에서도 같게 막힌다 — 결과 첫 줄에 앱 CSP 가 켜졌는지 적는다.
 */

/** pass: true 바라던 대로, false 아님, null 판단 못 함(정보) */
export interface ProbeLine { id: string; label: string; pass: boolean | null; detail?: string }
export interface ProbeVariant { name: string; lines: ProbeLine[] }
export interface ProbeReport { env: string; variants: ProbeVariant[] }

const THEME: ProgramTheme = { dark: false, fg: "#222222", bg: "#ffffff", accent: "#e07a3f" };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const line = (id: string, label: string, pass: boolean | null, detail?: string): ProbeLine => ({ id, label, pass, ...(detail ? { detail } : {}) });

/** 그림 한 점이 바라던 색인가(한 색으로 칠한 판을 1×1 로 줄여 본다) */
export function pixelMatches(px: ArrayLike<number>, expect: readonly number[], tol = 40): boolean {
  return expect.every((v, i) => Math.abs(px[i] - v) <= tol) && px[3] > 200;
}

/** 막힘 시험 프로그램. 결과는 app.print 로 JSON 한 줄 */
export const BLOCK_PROGRAM = String.raw`
(async () => {
  const r = {}, viol = [];
  try { self.addEventListener("securitypolicyviolation", (e) => viol.push(String(e.effectiveDirective || e.violatedDirective || "?"))); } catch (e) {}
  for (const k of ${JSON.stringify(WORKER_BLOCKED)}) r[k] = self[k] == null ? "gone" : "open";
  r.storage = self.navigator && self.navigator.storage != null ? "open" : "gone";
  let left = "";
  for (let o = Object.getPrototypeOf(self); o; o = Object.getPrototypeOf(o)) for (const k of ["fetch", "indexedDB", "caches"]) if (Object.getOwnPropertyDescriptor(o, k) && o[k] != null) left += k + " ";
  r.proto = left ? "open:" + left.trim() : "gone";
  if (self.indexedDB != null) {
    r.idbOpen = await new Promise((res) => {
      try {
        const q = self.indexedDB.open("neko-probe");
        q.onsuccess = () => { try { q.result.close(); self.indexedDB.deleteDatabase("neko-probe"); } catch (e) {} res("open"); };
        q.onerror = () => res("error");
      } catch (e) { res("throw"); }
    });
  }
  try { (0, eval)("1"); r.eval = "open"; } catch (e) { r.eval = "blocked"; }
  try {
    r.import = await Promise.race([import("https://example.invalid/neko.js").then(() => "open", () => "blocked"), new Promise((res) => setTimeout(() => res("timeout"), 2000))]);
  } catch (e) { r.import = "blocked"; }
  r.viol = viol.join(",");
  const g = app.canvas2d();
  g.fillStyle = "#ff0000";
  g.fillRect(0, 0, app.size.w, app.size.h);
  app.print(JSON.stringify(r));
})();
`;

/** WebGL: 맨 위에서 한 번 그리기(초록) 또는 프레임마다 그리기(파랑). 틀린 셰이더가 예외로 잡히는지 */
export const glProgram = (animated: boolean) => String.raw`
const gl = app.webgl();
let shader = "예외 없음";
try {
  const s = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(s, "#version 300 es\nprecision mediump float;\nout vec4 c;\nvoid main() { c = nope; }");
  gl.compileShader(s);
} catch (e) { shader = "잡힘: " + String(e.message).slice(0, 60); }
app.print(JSON.stringify({ version: String(gl.getParameter(gl.VERSION)), shader }));
${animated ? "app.frame(() => { gl.clearColor(0, 0, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); });" : "gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);"}
`;

/** 무거운 셰이더: 화면 가득한 삼각형 하나에 픽셀마다 긴 반복 */
export const HEAVY_SHADER_PROGRAM = String.raw`
const gl = app.webgl();
const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const p = gl.createProgram();
gl.attachShader(p, sh(gl.VERTEX_SHADER, "#version 300 es\nvoid main() { vec2 q = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }"));
gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float;\nuniform float t;\nout vec4 c;\nvoid main() { float a = 0.0; for (int i = 0; i < 20000; i++) { a += sin(float(i) * 0.001 + gl_FragCoord.x * 0.01 + t); } c = vec4(fract(a), 0.0, 0.0, 1.0); }"));
gl.linkProgram(p);
gl.useProgram(p);
const u = gl.getUniformLocation(p, "t");
let t = 0, n = 0;
app.frame((dt) => { t += dt; gl.uniform1f(u, t); gl.drawArrays(gl.TRIANGLES, 0, 3); app.print("프레임 " + (++n)); });
`;

/** 메모리: 프레임마다 128MB 씩 잡아(페이지마다 써서 실제로 쓰게) 3GB 까지 */
export const MEMORY_PROGRAM = String.raw`
const keep = [];
let mb = 0;
app.frame(() => {
  if (mb >= 3072) return;
  const b = new Uint8Array(128 * 1024 * 1024);
  for (let i = 0; i < b.length; i += 4096) b[i] = 1;
  keep.push(b);
  mb += 128;
  app.print(mb + "MB");
});
`;

interface Ran { stop: Stop | null; text: string; bitmaps: ImageBitmap[]; lag: number; ms: number }

/**
 * 프로그램 하나를 ms 동안(또는 멈출 때까지) 돌린다. 그동안 앱 타이머가 얼마나 밀리는지도 잰다.
 * slow: 실행 창처럼 느리면 배율을 낮춘다. 끝에 점검기가 스스로 끈 것(closed)은 멈춤으로 적지 않는다
 */
async function runFor(code: string, ms: number, o: { size?: { w: number; h: number; dpr: number }; until?: (r: Ran) => boolean; slow?: boolean } = {}): Promise<Ran> {
  const { size = { w: 64, h: 64, dpr: 1 }, until } = o;
  const r: Ran = { stop: null, text: "", bitmaps: [], lag: 0, ms: 0 };
  const t0 = performance.now();
  const run = launch(code, { ...size, theme: THEME }, { slow: o.slow });
  run.onStop((s) => { if (!r.stop && s.kind !== "closed") r.stop = s; });
  run.onText((s) => { r.text = s; });
  run.onFrame((b) => { r.bitmaps.push(b); if (r.bitmaps.length > 2) r.bitmaps.splice(1, 1)[0].close(); }); // 첫 것과 마지막 것만
  for (let t = performance.now(); t - t0 < ms && !r.stop && !until?.(r);) {
    await sleep(50);
    const now = performance.now();
    r.lag = Math.max(r.lag, now - t - 50);
    t = now;
  }
  r.ms = Math.round(performance.now() - t0);
  run.stop();
  return r;
}

/** 넘어온 그림을 앱 캔버스(bitmaprenderer)에 그리고 한 점을 읽어 본다 */
function checkBitmap(id: string, label: string, b: ImageBitmap | undefined, expect: number[]): ProbeLine {
  if (!b) return line(id, label, false, "그림이 안 왔다");
  try {
    const c1 = document.createElement("canvas");
    c1.width = b.width; c1.height = b.height;
    const r = c1.getContext("bitmaprenderer");
    if (!r) return line(id, label, false, "bitmaprenderer 없음");
    r.transferFromImageBitmap(b);
    const c2 = document.createElement("canvas");
    c2.width = c2.height = 1;
    const g = c2.getContext("2d");
    if (!g) return line(id, label, false, "2d 없음");
    g.drawImage(c1, 0, 0, 1, 1);
    const px = g.getImageData(0, 0, 1, 1).data;
    return line(id, label, pixelMatches(px, expect), `${c1.width}×${c1.height} rgba(${Array.from(px).join(",")})`);
  } catch (e) {
    return line(id, label, false, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  }
}

const stopText = (s: Stop | null) => (s ? `${s.kind}${"message" in s && s.message ? ` — ${s.message}` : ""}` : "");
const parse = (s: string): Record<string, string> => { try { return JSON.parse(s) as Record<string, string>; } catch { return {}; } };

/** 막힘 시험 결과 → 줄들(순수 함수) */
export function blockLines(r: Record<string, string>): ProbeLine[] {
  const out = [...WORKER_BLOCKED, "storage"].map((k) => line(k, `${k === "storage" ? "navigator.storage" : k} 지움`, r[k] === "gone", r[k] ?? "결과 없음"));
  out.push(line("proto", "프로토타입에 남은 것 없음", r.proto === "gone", r.proto ?? "결과 없음"));
  if (r.idbOpen) out.push(line("idbOpen", "IndexedDB 열기", false, r.idbOpen));
  out.push(line("eval", "eval 막힘", r.eval === "blocked", r.eval ?? "결과 없음"));
  const viaCsp = (r.viol ?? "").includes("script-src");
  out.push(line("import", "바깥 스크립트 불러오기 막힘", r.import === "open" ? false : viaCsp ? true : null,
    r.import === "blocked" && !viaCsp ? "실패 — CSP 위반 알림이 없어 막힘인지 주소 풀이 실패인지 모름" : `${r.import ?? "결과 없음"}${viaCsp ? " · CSP script-src" : ""}`));
  return out;
}

async function basic(): Promise<ProbeLine[]> {
  const out: ProbeLine[] = [];
  const b = await runFor(BLOCK_PROGRAM, 8_000, { until: (r) => !!r.text && r.bitmaps.length > 0 });
  if (b.stop && !b.text) return [line("box", "상자", false, stopText(b.stop))];
  out.push(line("box", "상자(progframe.js + 머리)", true), ...blockLines(parse(b.text)), checkBitmap("bitmap2d", "2D 그림 → 앱", b.bitmaps[0], [255, 0, 0]));
  for (const animated of [false, true]) {
    // 맨 위에서 한 번 그리면 그림은 한 장만 온다. 프레임마다면 첫 장 뒤의 것을 본다
    const g = await runFor(glProgram(animated), 3_000, { until: (r) => !!r.text && r.bitmaps.length > (animated ? 1 : 0) });
    if (g.stop || !g.text) { out.push(line("webgl2", "WebGL2", g.stop?.kind === "nogl" ? null : false, stopText(g.stop) || "답 없음")); break; }
    const info = parse(g.text);
    if (!animated) out.push(line("webgl2", "WebGL2", true, info.version), line("shader", "셰이더 오류가 예외로", String(info.shader).startsWith("잡힘"), info.shader));
    out.push(checkBitmap(animated ? "bitmapglf" : "bitmapgl", animated ? "WebGL 그림 → 앱(프레임마다)" : "WebGL 그림 → 앱(맨 위에서 한 번)", g.bitmaps[g.bitmaps.length - 1], animated ? [0, 0, 255] : [0, 255, 0]));
    g.bitmaps.forEach((x) => x.close());
  }
  const loop = await runFor("for (;;) {}", 6_000);
  out.push(line("loop", "무한 루프 → 멈춤으로 끊음", loop.stop?.kind === "hang" && loop.lag < 250, `${stopText(loop.stop) || "안 멈춤"} · ${loop.ms}ms · 앱 타이머 최대 ${Math.round(loop.lag)}ms 밀림`));
  b.bitmaps.forEach((x) => x.close());
  return out;
}

async function heavy(): Promise<ProbeLine[]> {
  // 실행 창처럼 느리면 배율을 낮춘다(1280×800 배율 1 → ½). 그림 크기가 줄었는지, 무엇으로 멈췄는지 본다
  const s = await runFor(HEAVY_SHADER_PROGRAM, 10_000, { size: { w: 1280, h: 800, dpr: 1 }, slow: true });
  const px = (b?: ImageBitmap) => (b ? `${b.width}×${b.height}` : "없음");
  const first = px(s.bitmaps[0]), last = px(s.bitmaps[s.bitmaps.length - 1]);
  s.bitmaps.forEach((x) => x.close());
  const m = await runFor(MEMORY_PROGRAM, 30_000, { until: (r) => r.text === "3072MB" });
  m.bitmaps.forEach((x) => x.close());
  const k = s.stop?.kind;
  return [
    line("gpu", "무거운 셰이더(실행 창처럼 느리면 배율 낮추기)", k === "heavy" || k === "gpu" || (!k && first !== last) ? true : k ? false : null,
      `그림 ${first}→${last} · ${stopText(s.stop) || "안 멈춤"} · ${s.text || "프레임 없음"} · ${s.ms}ms · 앱 타이머 최대 ${Math.round(s.lag)}ms 밀림`),
    line("memory", "메모리 크게 잡기", null, `${m.text || "0MB"}까지 · ${stopText(m.stop) || "안 멈춤"} · ${m.ms}ms`),
  ];
}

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

let running = false;

/** what: basic(기본) 또는 heavy(무거운 셰이더·메모리 — 앱 웹뷰가 죽을 수 있다) */
export async function runProgramProbe(what: "basic" | "heavy" = "basic"): Promise<ProbeReport> {
  if (IS_PHONE) throw new Error("폰은 프로그램을 돌리지 않는다");
  if (running) throw new Error("이미 점검 중");
  running = true;
  try {
    const webkit = navigator.userAgent.match(/AppleWebKit\/[\d.]+/)?.[0] ?? navigator.userAgent.slice(0, 40);
    const env = `맥 · ${webkit} · ${appCspActive() ? "앱 CSP 켜짐" : "앱 CSP 꺼짐(개발 서버) — 상자는 틀 CSP 로 막는다"}`;
    return { env, variants: [{ name: what === "basic" ? "상자" : "무거운 것", lines: what === "basic" ? await basic() : await heavy() }] };
  } finally {
    running = false;
  }
}

const MARK = (p: boolean | null) => (p === true ? "✓" : p === false ? "✗" : "?");
export function formatReport(r: ProbeReport): string {
  return [r.env, ...r.variants.flatMap((v) => [`[${v.name}]`, ...v.lines.map((l) => `${MARK(l.pass)} ${l.label}${l.detail ? ` — ${l.detail}` : ""}`)])].join("\n");
}
