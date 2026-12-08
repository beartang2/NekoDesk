// 기기 연결 QR(sync_pair_qr 의 SVG)이 고양이 얼굴과 가운데 발바닥을 넣고도 읽히는지 확인한다.
//   NEKO_QR_OUT=/tmp/qr.svg cargo test --lib sync::run   (src-tauri 에서)  →  node qa/qr-read.mjs /tmp/qr.svg
// SVG 의 칸(M x.06 y.06 …)을 그대로 점으로 찍어 jsQR(폰이 쓰는 것)로 읽는다. 네 번 읽는다:
// 발바닥이 다 있을 때(발바닥 칸도 어두운 칸으로 친다)와 타이머로 다 사라졌을 때 × 둘레가 밝을 때(라이트)와
// 둘레 빈칸 4칸 밖이 다 어두울 때(다크 — 얼굴 여백·귀도 없는 것으로 친다, 가장 나쁜 경우).
import { readFileSync } from "node:fs";
import jsQR from "jsqr";

const svg = readFileSync(process.argv[2], "utf8");
const dots = (d) => [...d.matchAll(/M(\d+)\.06 (\d+)\.06/g)].map(([, x, y]) => [Number(x), Number(y)]);
const paths = [...svg.matchAll(/<path d="([^"]*)"([^>]*)>/g)];
const dark = paths.filter((p) => !p[2].includes("--paw")).flatMap((p) => dots(p[1]));
const paw = paths.filter((p) => p[2].includes("--paw")).flatMap((p) => dots(p[1]));
// QR 은 모서리 찾기 무늬가 있어 어두운 칸의 끝이 곧 QR 의 끝이다
const x0 = Math.min(...dark.map(([x]) => x)), y0 = Math.min(...dark.map(([, y]) => y));
const n = Math.max(...dark.map(([x]) => x)) - x0 + 1;
const QUIET = 4, OUT = 6, K = 4; // 둘레 빈칸, 그 밖 어두운 띠, 칸 하나를 4px 로(폰 카메라에서 칸이 작게 잡히는 쪽에 가깝게)
const size = n + 2 * (QUIET + OUT);

function read(withPaw, darkAround) {
  const px = new Uint8ClampedArray(size * K * size * K * 4).fill(255);
  const paint = (x, y, v) => {
    for (let dy = 0; dy < K; dy++) for (let dx = 0; dx < K; dx++) {
      const i = ((y * K + dy) * size * K + (x * K + dx)) * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
  };
  const edge = OUT, end = OUT + n + 2 * QUIET;
  if (darkAround) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (x < edge || y < edge || x >= end || y >= end) paint(x, y, 32);
  for (const [x, y] of withPaw ? [...dark, ...paw] : dark) paint(x - x0 + QUIET + OUT, y - y0 + QUIET + OUT, 0);
  return jsQR(px, size * K, size * K)?.data;
}

let bad = 0;
for (const withPaw of [true, false]) for (const darkAround of [false, true]) {
  const got = read(withPaw, darkAround);
  const name = `${withPaw ? "발바닥 있음" : "발바닥 사라짐"} · ${darkAround ? "다크" : "라이트"}`;
  if (got?.startsWith("nekodesk://pair?d=")) console.log(`읽힘(${name}): ${n}칸, ${got.length}글자`);
  else { console.error(`못 읽음(${name}):`, got); bad++; }
}
process.exit(bad ? 1 : 0);
