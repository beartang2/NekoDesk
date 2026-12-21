#!/usr/bin/env node
// 스킬 꾸러미에 넣을 것을 만든다(NekoDesk 저장소 뿌리에서만): 네코 엔진 묶음(assets/engine.js)과 미리 뽑아 둔 유르미 스프라이트.
// 엔진이나 픽셀 모드가 바뀌면 다시 돌리고 꾸러미를 새로 만든다.
//   node <스킬 폴더>/scripts/build.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.cwd(), here = dirname(fileURLToPath(import.meta.url)), assets = join(here, "../assets");
if (!existsSync(join(root, "src/neko/engine/neko-engine.js"))) { console.error("NekoDesk 저장소 뿌리에서 돌려 주세요."); process.exit(2); }
mkdirSync(assets, { recursive: true });
const entry = join(assets, ".entry.js"), eng = join(root, "src/neko/engine");
writeFileSync(entry, `import { createNeko } from ${JSON.stringify(join(eng, "neko-engine.js"))};
import { coatColors, hex2rgb } from ${JSON.stringify(join(eng, "coat-colors.js"))};
import { pixelate, PIXEL_LOOK } from ${JSON.stringify(join(eng, "pixelate.js"))};
window.NekoEngine = { createNeko, coatColors, hex2rgb, pixelate, PIXEL_LOOK };
`);
const { build } = await import(join(root, "node_modules/vite/dist/node/index.js"));
const out = await build({ configFile: false, root, logLevel: "error", build: { write: false, minify: true, lib: { entry, formats: ["iife"], name: "NekoEngineBundle" } } });
writeFileSync(join(assets, "engine.js"), (Array.isArray(out) ? out[0] : out).output[0].code);
rmSync(entry);
console.log("엔진 묶음 → assets/engine.js");
// 자주 쓰는 동작을 세 가지 도트 크기로 미리 뽑아 둔다(브라우저가 없는 곳에서도 바로 쓰게)
const sprites = join(assets, "sprites/yurumi");
rmSync(sprites, { recursive: true, force: true });
execFileSync("node", [join(here, "sprite.mjs"), "--out", sprites, "--dots", "30,44,80", "--preview", "3", "--shots", "stand,idle,walk,sit,loaf,lie,happy,sleepy,curious,jump,reading,typing,music,groom,stretch,think"], { stdio: "inherit", cwd: root });
