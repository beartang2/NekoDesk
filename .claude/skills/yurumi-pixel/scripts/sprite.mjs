#!/usr/bin/env node
// 유르미(네코)를 네코 엔진으로 그려 도트 스프라이트(PNG)로 뽑는다.
//   node <스킬 폴더>/scripts/sprite.mjs --out <폴더> [--dots 44] [--look yurumi] [--shots stand,walk,sit]
// 엔진은 스킬에 묶어 둔 것(assets/engine.js)을 쓴다 — 어느 폴더에서 돌려도 된다. 묶음이 없으면(NekoDesk 저장소 안의 원본)
// 저장소의 엔진을 바로 쓴다(그땐 저장소 뿌리에서). 도트로 줄이는 방식은 앱의 픽셀 모드와 같다(pixelate.js).
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split(/\s*--/).filter(Boolean).map((a) => { const [k, ...v] = a.trim().split(/\s+/); return [k, v.join(" ") || "true"]; }));
const root = process.cwd(), here = dirname(fileURLToPath(import.meta.url));
const bundled = existsSync(join(here, "../assets/engine.js")); // 스킬에 묶어 둔 엔진
if (!bundled && !existsSync(join(root, "src/neko/engine/neko-engine.js"))) { console.error("묶어 둔 엔진(assets/engine.js)이 없습니다. NekoDesk 저장소 뿌리에서 돌리거나, 저장소에서 scripts/build.mjs 로 묶음을 만들어 주세요."); process.exit(2); }
const out = resolve(args.out || "yurumi-sprites");
const fps = Number(args.fps) || 12, frames = Number(args.frames) || 8, preview = Number(args.preview) || 6;
const dotsList = String(args.dots || "44").split(",").map(Number).filter((d) => d >= 12 && d <= 120);
const shots = String(args.shots || "stand,walk,sit,loaf,lie,happy,sleepy").split(",").map((s) => s.trim()).filter(Boolean);

// 생김새: 이름(yurumi·black·cheese)이나 JSON 파일(앱의 neko_appearance 값), --set 으로 덮어쓰기
const LOOKS = {
  yurumi: { coat: "custom", color: "#8b5cf6", patterns: ["point", "tabby"], eye: "blue", fur: "long", ear: "round", tail: "fluffy", build: "normal", legs: "normal" },
  black: { coat: "black", patterns: [], eye: "yellow", fur: "short", ear: "pointy", tail: "long" },
  cheese: { coat: "cheese", patterns: ["white", "tabby"], eye: "yellow", fur: "short", ear: "pointy", tail: "long" },
};
const lookArg = args.look || "yurumi";
const look = { ...(LOOKS[lookArg] || JSON.parse(readFileSync(lookArg, "utf8"))), ...(args.set ? JSON.parse(args.set) : {}), pixel: false };

// Playwright: 지금 폴더 → 스킬 폴더 → 전역 차례로 찾는다
function loadPlaywright() {
  for (const base of [join(root, "package.json"), join(here, "package.json"), (() => { try { return join(execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), "x.js"); } catch { return null; } })()].filter(Boolean)) {
    try { return createRequire(base)("playwright"); } catch { /* 다음 */ }
  }
  console.error("Playwright 가 필요합니다. 한 번만: npm i -g playwright && npx playwright install chromium"); process.exit(2);
}
const { chromium } = loadPlaywright();
let server = null, url = pathToFileURL(join(here, "../assets/stage.html")).href;
if (!bundled) { // 저장소 안: 엔진을 vite 로 바로 읽는다
  const { createServer } = await import(join(root, "node_modules/vite/dist/node/index.js"));
  server = await createServer({ root, server: { port: 0 }, logLevel: "error" });
  await server.listen();
  url = `${server.resolvedUrls.local[0].replace(/\/$/, "")}/qa/neko/harness.html?transparent=1`;
}
const exe = process.env.CHROMIUM_PATH || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(url);
await page.waitForFunction(() => window.__nekoReady === true || !!window.NekoEngine);

const result = await page.evaluate(async ({ look, dotsList, shots, fps, frames, preview }) => {
  if (window.__neko) window.__neko.pause();
  const E = window.NekoEngine || { ...(await import("/src/neko/engine/neko-engine.js")), ...(await import("/src/neko/engine/pixelate.js")), ...(await import("/src/neko/engine/coat-colors.js")) };
  const { createNeko, pixelate, coatColors, hex2rgb } = E;
  const SCALE = 1.3, DPR = 2, REF = 128, W = 640, H = 440;
  const cv = document.createElement("canvas"); Object.assign(cv.style, { width: W + "px", height: H + "px", position: "fixed", left: "0", top: "0" }); document.body.append(cv);
  const n = createNeko(cv, { transparent: true, scale: SCALE, maxDpr: DPR, maxFps: 0, wander: false, whiskers: false, flatLids: true, appearance: look });
  n.pause();
  const g = cv.getContext("2d"), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  /** 두 눈의 자리(엔진 drawEye 와 같은 식) — 눈을 격자에 맞춰 찍는 데 쓴다 */
  const eyes = () => {
    const c = n.cat, S = n.S, R = 10 * S, iris = hex2rgb(c.eye.c), sx = Math.max(0.15, Math.abs(c.turn.x)), sgn = Math.sign(c.turn.x) || 1, lid = c.lid.x, sm = c.smile.x, T = 0.27 * R;
    const pr = clamp(R * 0.74 * c.pupilSize.x, R * 0.32, R - 1.4 * S);
    let px = c.pupil.x * S, py = c.pupil.y * S; const reach = R - pr - 0.8 * S, mm = Math.hypot(px, py); if (mm > reach) { px *= reach / mm; py *= reach / mm; }
    py += smooth((sm - 0.5) / 0.4) * 1.05 * R;
    const gx = (px - pr * 0.4) * sx * sgn, gy = py - pr * 0.45, yU = -1.08 * R + (R - T + 1.08 * R) * lid, yD = 1.08 * R + (-0.14 * R + T - 1.08 * R) * sm;
    const shown = Math.max(lid, sm) < 0.98 && gy > yU + 1.2 * S && gy < yD - 1.2 * S, cs = Math.cos(c.headRot), sn = Math.sin(c.headRot);
    return [-9.5, 15.5].map((lx) => { const e = n.debug.H2W(lx, 0); return { x: e[0] * DPR, y: e[1] * DPR, r: R * DPR, rx: R * sx * DPR, iris, closed: Math.max(lid, sm), rot: c.headRot, top: yU * DPR, bottom: yD * DPR, glint: shown ? { x: (e[0] + gx * cs - gy * sn) * DPR, y: (e[1] + gx * sn + gy * cs) * DPR } : null }; });
  };
  const seeds = []; (function walk(o) { for (const v of Object.values(o)) { if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) seeds.push(hex2rgb(v)); else if (v && typeof v === "object") walk(v); } })(coatColors(look));
  /**
   * 지금 모습 한 장을 도트로: { cols, rows, data, ax, ay(몸 가운데·바닥의 칸 번호), box }.
   * 앱의 픽셀 모드와 같게: 도트가 굵으면(fine 2) 몸과 바깥 윤곽선은 큰 도트 그대로, 눈과 수염만 반 칸으로 — 그땐 결과의 한 칸이 반 도트다
   */
  const fineOf = (dots) => (dots <= 60 ? 2 : 1);
  const shoot = (dots, palette) => {
    n.draw();
    const cell = (REF * SCALE * DPR) / dots, ox = n.cat.x * DPR, oy = n.floorY * DPR, fine = fineOf(dots);
    const lines = fine > 1 ? n.debug.whiskerLines().map((pts) => pts.map(([x, y]) => [x * DPR, y * DPR])) : null;
    const r = pixelate(g.getImageData(0, 0, cv.width, cv.height), { cell, ox, oy, samples: clamp(Math.round(cell), 3, 6), outline: "out", lineColor: "shade", detail: 0.38, palette, eyes: eyes(), fine, lines });
    return { ...r, ax: Math.round((ox - r.x0) / r.cell), ay: Math.round((oy - r.y0) / r.cell) };
  };
  const MOODS = ["happy", "sleepy", "curious"], POSES = ["stand", "sit", "loaf", "lie"];
  const reset = () => { n.act(null); n.setMood("idle"); n.setPose("stand"); n.cat.x = W / 2; n.step(360); };
  const out = {};
  for (const dots of dotsList) {
    const palette = { tol: dots <= 32 ? 10 : 20, colors: seeds.map((c) => [...c]) }, list = [];
    for (const shot of shots) {
      reset();
      let count = 1, gap = Math.round(120 / fps);
      if (shot === "walk") { n.cat.x = 110; n.step(60); n.walkTo(W - 110); n.step(50); count = frames; }
      else if (POSES.includes(shot)) { n.setPose(shot); n.step(420); count = shot === "stand" ? 1 : 1; }
      else if (MOODS.includes(shot)) { n.setMood(shot); n.step(420); }
      else if (shot === "idle") { count = frames; gap = Math.round(120 / Math.min(fps, 6)); } // 숨쉬기·꼬리·눈 깜빡임
      else if (shot === "jump") { n.jump(); n.step(6); count = frames; }
      else { if (!n.activities.includes(shot)) { list.push({ name: shot, error: "모르는 동작" }); continue; } n.act(shot); n.step(720); count = frames; }
      const fr = []; for (let i = 0; i < count; i++) { if (i) n.step(gap); fr.push(shoot(dots, palette)); }
      // 프레임마다 같은 크기로: 몸 가운데·바닥(ax, ay)을 기준으로 모든 프레임의 둘레를 합친다
      let l = 0, t = 0, rgt = 0, btm = 0;
      for (const f of fr) if (f.box) { l = Math.max(l, f.ax - f.box.x); rgt = Math.max(rgt, f.box.x + f.box.w - f.ax); t = Math.max(t, f.ay - f.box.y); btm = Math.max(btm, f.box.y + f.box.h - f.ay); }
      const pad = fineOf(dots); l += pad; rgt += pad; t += pad; btm += pad; // 큰 도트 한 칸 여유
      const fw = l + rgt, fh = t + btm, sheet = document.createElement("canvas"); sheet.width = fw * fr.length; sheet.height = fh;
      const sg = sheet.getContext("2d");
      fr.forEach((f, i) => { const c2 = document.createElement("canvas"); c2.width = f.cols; c2.height = f.rows; c2.getContext("2d").putImageData(new ImageData(f.data, f.cols, f.rows), 0, 0); sg.drawImage(c2, f.ax - l, f.ay - t, fw, fh, i * fw, 0, fw, fh); });
      list.push({ name: shot, frames: fr.length, w: fw, h: fh, anchor: { x: l, y: t }, fps: fr.length > 1 ? (shot === "idle" ? Math.min(fps, 6) : fps) : 0, png: sheet.toDataURL("image/png") });
    }
    // 한눈에 보기: 모든 동작을 preview 배로 키워 한 장에
    const pvk = Math.max(1, Math.round(preview / fineOf(dots))), ok = list.filter((s) => s.png), pw = Math.max(...ok.map((s) => s.w * s.frames)) * pvk + 16, ph = ok.reduce((a, s) => a + s.h * pvk + 26, 8);
    const pv = document.createElement("canvas"); pv.width = pw; pv.height = ph; const pg = pv.getContext("2d");
    pg.fillStyle = "#e7e4ee"; pg.fillRect(0, 0, pw, ph); pg.imageSmoothingEnabled = false; pg.font = "13px sans-serif";
    let y = 8;
    for (const s of ok) { const im = new Image(); im.src = s.png; await im.decode(); pg.fillStyle = "#333"; pg.fillText(`${s.name} · ${s.frames}장 · ${s.w}x${s.h}`, 8, y + 12); pg.drawImage(im, 8, y + 18, im.width * pvk, im.height * pvk); y += s.h * pvk + 26; }
    out[dots] = { list, preview: pv.toDataURL("image/png"), colors: palette.colors.length, fine: fineOf(dots) };
  }
  return out;
}, { look, dotsList, shots, fps, frames, preview });

const b64 = (url) => Buffer.from(url.split(",")[1], "base64");
for (const [dots, r] of Object.entries(result)) {
  const dir = dotsList.length > 1 ? join(out, `dots-${dots}`) : out;
  mkdirSync(dir, { recursive: true });
  const meta = { dots: Number(dots), px: r.fine, look, note: `PNG 의 ${r.fine}px 이 도트 한 칸(px 가 2 면 눈과 수염만 반 칸으로 가늘게 그린 것 — 1px = 반 도트). anchor = 프레임 안에서 몸 가운데(x)·바닥(y)의 px. 여러 장이면 가로로 이어 붙인 시트(w×h 가 한 프레임, px 단위).`, sprites: {} };
  for (const s of r.list) {
    if (!s.png) { console.log(`  ✗ ${s.name}: ${s.error}`); continue; }
    writeFileSync(join(dir, `${s.name}.png`), b64(s.png));
    meta.sprites[s.name] = { file: `${s.name}.png`, frames: s.frames, w: s.w, h: s.h, anchor: s.anchor, fps: s.fps };
    console.log(`  ✓ ${s.name}: ${s.frames}장 · 한 프레임 ${s.w}x${s.h}px`);
  }
  writeFileSync(join(dir, "sprites.json"), JSON.stringify(meta, null, 2));
  writeFileSync(join(dir, "preview.png"), b64(r.preview));
  console.log(`키 ${dots}칸 → ${dir} (도트 한 칸 = ${r.fine}px, 색 ${r.colors}가지, preview.png 로 한눈에 보기)`);
}
if (errors.length) console.log("엔진 오류:", errors.slice(0, 3).join(" | "));
await browser.close(); if (server) await server.close();
