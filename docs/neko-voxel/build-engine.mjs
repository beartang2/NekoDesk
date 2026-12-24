// 시안 페이지가 쓰는 묶음을 만든다: node docs/neko-voxel/build-engine.mjs
// neko-engine.js = home.html 의 2D·픽셀 비교, voxel-engine.js = engine.html(src/neko/voxel 의 엔진)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const [entry, file] of [["engine-entry.js", "neko-engine.js"], ["engine-demo.ts", "voxel-engine.js"]]) {
  const out = await build({
    configFile: false, root: at("../../"), publicDir: false, logLevel: "error",
    build: { write: false, lib: { entry: at(entry), formats: ["iife"], name: "NekoBundle" } },
  });
  writeFileSync(at(file), (Array.isArray(out) ? out[0] : out).output[0].code);
}
