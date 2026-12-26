// 오려 내는 셈만 본다(그림은 캔버스가 한다)
import { expect, it } from "vitest";
import { doorAt, doorClip } from "./cat-door-art.js";

/** 오려 낸 길을 모아 그 점이 남는지 본다(캔버스와 같은 규칙: 도는 쪽을 세는 nonzero 와 evenodd) */
function clips() {
  type P = [number, number]; let path: P[][] = []; const cut: { path: P[][]; rule: string }[] = [];
  const g = { beginPath: () => { path = []; }, moveTo: (x: number, y: number) => path.push([[x, y]]), lineTo: (x: number, y: number) => path[path.length - 1].push([x, y]), closePath() {}, rect: (x: number, y: number, w: number, h: number) => path.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), clip: (rule = "nonzero") => cut.push({ path, rule }) };
  const turns = (pts: P[], x: number, y: number) => pts.reduce((n, [x0, y0], i) => { const [x1, y1] = pts[(i + 1) % pts.length]; return y0 > y === y1 > y || x > x0 + ((y - y0) * (x1 - x0)) / (y1 - y0) ? n : n + (y1 > y0 ? 1 : -1); }, 0);
  return { g: g as never, seen: (x: number, y: number) => cut.every(({ path: ps, rule }) => { const ns = ps.map((p) => turns(p, x, y)); return rule === "evenodd" ? ns.filter(Boolean).length % 2 === 1 : ns.reduce((a, b) => a + b, 0) !== 0; }) };
}
const view = { W: 400, S: 1, floorY: 190 };

it.each([["right", 1], ["left", -1]] as const)("%s 문: 문 앞의 몸은 다 보이고, 문 너머는 구멍 안만, 문짝 너머로 나온 털은 안 보인다", (side, out) => {
  const d = doorAt(side, view), at = (u: number, y: number): [number, number] => [d.x + out * u, view.floorY - y];
  const leave = clips(), lean = 0.9; doorClip(leave.g, d, out * lean, out); // 나가며 문짝을 문 너머로 밀었다
  expect(leave.seen(...at(-60, 40))).toBe(true); expect(leave.seen(...at(-12, 40))).toBe(true); expect(leave.seen(...at(-5, 40))).toBe(true); // 문 앞(구멍의 먼 반쪽 앞까지)
  expect(leave.seen(...at(6, 12))).toBe(true); expect(leave.seen(...at(40, 40))).toBe(false); // 문 너머: 구멍 안 · 틀 뒤
  const enter = clips(); doorClip(enter.g, d, -out * lean, -out); const on = (l: number, n: number) => at(-(Math.sin(lean) * l + Math.cos(lean) * n), d.size.H - Math.cos(lean) * l + Math.sin(lean) * n); // 문짝을 따라 l, 문짝 바깥으로 n
  expect(enter.seen(...on(60, -30))).toBe(true); expect(enter.seen(...on(60, 6))).toBe(false); expect(enter.seen(...on(d.size.L + 8, 6))).toBe(true); // 문짝 밑의 몸 · 문짝을 뚫은 털 · 문짝 끝을 벗어난 머리
});
