// 기기 연결 QR(sync_pair_qr 의 SVG — 네코 얼굴, 꾸밈 점, 둥근 눈, 가운데 발바닥)이 읽히는지 확인한다(맥에서만 — qlmanage).
//   NEKO_QR_OUT=/tmp/qr cargo test --lib sync::run   (src-tauri 에서, 가짜 코드)  →  node qa/qr-read.mjs /tmp/qr/qr-pointy.svg [그림 폴더]
// 앱과 같은 WebKit(QuickLook)으로 그대로 그려 jsQR(폰 앱이 쓰는 것)로 읽는다. 네 번: 발바닥 다 있음·다 사라짐(타이머 끝)
// × 밝은 바탕·어두운 바탕. 그림 폴더를 주면 그린 PNG 를 거기 남긴다(미리 보기).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { inflateSync } from "node:zlib";
import jsQR from "jsqr";

const svg = readFileSync(process.argv[2], "utf8");
const out = process.argv[3] ?? mkdtempSync(join(tmpdir(), "qr-read-"));
const [, vb] = svg.match(/viewBox="([^"]+)"/);
const [, , vw, vh] = vb.split(" ").map(Number);
const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
const PX = 4; // 칸 하나를 4px 로(폰 카메라에서 칸이 작게 잡히는 쪽에 가깝게)

/** 8비트 RGB(A) PNG → RGBA */
function png(buf) {
  let at = 8, w = 0, h = 0, type = 0;
  const data = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at), kind = buf.toString("latin1", at + 4, at + 8), body = buf.subarray(at + 8, at + 8 + len);
    if (kind === "IHDR") { w = body.readUInt32BE(0); h = body.readUInt32BE(4); type = body[9]; if (body[8] !== 8 || (type !== 2 && type !== 6) || body[12]) throw new Error("모르는 PNG"); }
    if (kind === "IDAT") data.push(body);
    at += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, row = w * bpp, raw = inflateSync(Buffer.concat(data)), px = new Uint8ClampedArray(w * h * 4);
  const cur = Buffer.alloc(row), prev = Buffer.alloc(row);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      cur[i] = line[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) px[(y * w + x) * 4 + k] = k < 3 || bpp === 4 ? cur[x * bpp + k] : 255;
    cur.copy(prev);
  }
  return { w, h, px };
}

let bad = 0;
for (const withPaw of [true, false]) for (const dark of [false, true]) {
  const name = `${withPaw ? "paw" : "nopaw"}-${dark ? "dark" : "light"}`;
  const style = withPaw ? "" : "--paw0:0;--paw1:0;--paw2:0;--paw3:0;--paw4:0";
  const file = join(out, `${basename(process.argv[2], ".svg")}-${name}.svg`);
  const side = Math.max(vw, vh) + 8;
  writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}"><rect width="${side}" height="${side}" fill="${dark ? "#1f2328" : "#f4f5f7"}"/>`
    + `<svg x="${(side - vw) / 2}" y="${(side - vh) / 2}" width="${vw}" height="${vh}" viewBox="${vb}"><g style="${style}">${inner}</g></svg></svg>`);
  execFileSync("qlmanage", ["-t", "-s", String(side * PX), "-o", out, file], { stdio: "ignore" });
  const { w, h, px } = png(readFileSync(`${file}.png`));
  const got = jsQR(px, w, h)?.data;
  const label = `${withPaw ? "발바닥 있음" : "발바닥 사라짐"} · ${dark ? "어두운 바탕" : "밝은 바탕"}`;
  if (got?.startsWith("nekodesk://pair?d=")) console.log(`읽힘(${label}): ${got.length}글자 — ${file}.png`);
  else { console.error(`못 읽음(${label}):`, got, `— ${file}.png`); bad++; }
}
process.exit(bad ? 1 : 0);
