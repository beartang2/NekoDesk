// home.html 의 2D·픽셀 비교에 쓰는 엔진 묶음(neko-engine.js)을 만든다: node docs/neko-voxel/build-engine.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = await build({
  configFile: false, root: at("../../"), publicDir: false, logLevel: "error",
  build: { write: false, lib: { entry: at("engine-entry.js"), formats: ["iife"], name: "NekoEngineBundle" } },
});
writeFileSync(at("neko-engine.js"), (Array.isArray(out) ? out[0] : out).output[0].code);
