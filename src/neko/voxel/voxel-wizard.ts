/**
 * 마당으로 가기 전의 마법(사용자 2026-12-25): 네코가 마법사로 변신해 — 고깔모자가 톡 씌워지고 별 지팡이가 떠올라 — 제 몸에 마법을 건 다음 블록으로 풀린다(voxel-burst).
 * 모자와 별의 색은 2D 의 마법 놀이와 같다(털 색에서 나온다). 지팡이는 스스로 떠서 움직인다: 네 발로 선 네코가 쥐지 않아도 마법처럼 보인다
 */
import { coatOf, hex2rgb, wizardTone } from "../engine/coat-colors";
import type { NekoAppearance } from "../engine/neko-engine";
import { Grid } from "./voxel-grid";
import { STRIDE, meshOf, type MeshData } from "./voxel-mesh";

export const CAST_MS = 1900;
type RGB = [number, number, number];
/** 별의 색(가운데가 더 밝다). 타는 별도 같다 */
export const GOLD: RGB = [255, 212, 82], SHINE: RGB = [255, 243, 190];
const hsl = (h: number, s: number, l: number): RGB => { const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; };
/** 다섯 꼭지 별을 도트로(가운데가 0) */
const STAR = ["...#...", "...#...", "#######", ".#####.", "..###..", ".##.##.", ".#...#."];
const star = (g: Grid, x: number, y: number, z0: number, z1: number, c: RGB, shine: RGB) => STAR.forEach((row, j) => { for (let i = 0; i < 7; i++) if (row[i] === "#") for (let z = z0; z < z1; z++) g.set(x + i - 3, y + 3 - j, z, { c: i > 1 && i < 5 && j > 1 && j < 5 ? shine : c, a: 1, e: true }); });

/** at = 모자 챙이 앉는 자리(머리 좌표) */
export interface Wizard { hat: MeshData; staff: MeshData; /** 끝 별이 떠난 지팡이 */ rod: MeshData; spark: MeshData; at: [number, number, number]; glow: RGB }
/** head = 이 네코의 머리 덩어리: 정수리가 어디인지 거기서 잰다(귀 사이) */
export function wizardOf(a: NekoAppearance, head: MeshData): Wizard {
  let top = -Infinity; const { v } = head, mid: number[] = []; for (let i = 0; i < v.length; i += STRIDE) if (Math.abs(v[i]) < 1.5) top = Math.max(top, v[i + 1]);
  for (let i = 0; i < v.length; i += STRIDE) if (Math.abs(v[i]) < 1.5 && v[i + 1] > top - 0.4) mid.push(v[i + 2]);
  const { hue, light: L } = wizardTone(hex2rgb(coatOf(a).body)), light = hsl(hue, 0.62, (L + 12) / 100), main = hsl(hue, 0.54, L / 100), deep = hsl(hue, 0.48, (L - 15) / 100), gold = GOLD, shine = SHINE;
  const s = 1.1, hat = new Grid(s), R = 7, H = 15;
  for (let i = -R - 1; i <= R; i++) for (let k = -R - 1; k <= R; k++) if (Math.hypot(i + 0.5, k + 0.5) <= R) hat.set(i, 0, k, { c: i < -2 ? light : i > 3 ? deep : main, a: 1, e: false }); // 챙
  for (let j = 1; j < H; j++) { // 고깔: 위로 갈수록 가늘고 끝이 뒤로 꺾인다
    const u = j / H, r = 4.7 * (1 - u) ** 0.85 + 0.45, back = -(u ** 2.4) * 4.2, side = u ** 2.4 * 2.6;
    for (let i = -8; i <= 8; i++) for (let k = -12; k <= 8; k++) { const x = i + 0.5 - side, z = k + 0.5 - back; if (Math.hypot(x, z) <= r) hat.set(i, j, k, { c: j < 3 ? deep : x < -r * 0.3 ? light : x > r * 0.45 ? deep : main, a: 1, e: false }); }
  }
  for (const [i, j] of [[0, 7], [-1, 6], [0, 6], [1, 6], [0, 5]]) for (let k = 5; k > 0; k--) if (hat.get(i, j, k - 1)) { hat.set(i, j, k, { c: gold, a: 1, e: true }); break; } // 앞의 별 장식
  const staff = new Grid(1), wood: RGB = [185, 138, 88], dark: RGB = [146, 104, 66]; for (let j = -13; j < 9; j++) for (const [i, k] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) staff.set(i, j, k, { c: i < 0 ? wood : dark, a: 1, e: false }); const rod = meshOf(staff); star(staff, 0, 12, -1, 1, gold, shine);
  const spark = new Grid(1); spark.set(0, 0, 0, { c: shine, a: 1, e: true }); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) spark.set(i, j, 0, { c: gold, a: 1, e: true });
  return { hat: meshOf(hat), staff: meshOf(staff), rod, spark: meshOf(spark), at: [0, top - 0.5, mid.length ? (Math.min(...mid) + Math.max(...mid)) / 2 : 5], glow: gold };
}

const clamp = (v: number) => Math.max(0, Math.min(1, v)), ease = (v: number) => { const u = clamp(v); return u * u * (3 - 2 * u); };
/** 살짝 넘쳤다 돌아오는 '뿅' */
const pop = (v: number) => { const u = clamp(v); return u <= 0 ? 0 : 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2; };
export interface Cast {
  /** 앉은 정도, 고개(위가 +), 얼굴 */ sit: number; nod: number; mood: "basic" | "happy";
  /** 모자: 크기와 떨어지는 높이 */ hat: number; drop: number;
  /** 지팡이: 네코 발밑 가운데에서의 자리, 기울기(z 축), 크기 */ staff: { x: number; y: number; z: number; tilt: number; size: number };
  /** 몸을 감고 오르는 별빛 */ sparks: { x: number; y: number; z: number; size: number }[];
  /** 마법이 걸리는 순간의 빛(0~1) */ flash: number;
}
/** 마법을 시작한 뒤 u(0~1)의 모습. 0 에서는 아무것도 안 바뀐 네코고, 1 에서 블록으로 풀리기 시작한다 */
export function castAt(u: number): Cast {
  const t = u * (CAST_MS / 1000), up = ease((t - 0.35) / 0.4), spin = ease((t - 0.7) / 0.7), tap = ease((t - 1.36) / 0.24), th = spin * Math.PI * 2;
  const sparks = Array.from({ length: 18 }, (_, i) => { const p = clamp((t - 0.62 - i * 0.045) / 0.85), a = i * 2.4 + p * 5.5, r = 14.5 - 8 * ease((t - 1.5) / 0.4); return { x: Math.cos(a) * r, y: 2 + p * 37, z: Math.sin(a) * r, size: Math.sin(Math.PI * p) * 0.95 }; }).filter((s) => s.size > 0.03);
  return {
    sit: ease(t / 0.4) * 0.85, nod: 0.16 * up * (1 - tap), mood: t > 1.2 ? "happy" : "basic",
    hat: pop((t - 0.12) / 0.32), drop: 14 * (1 - ease((t - 0.12) / 0.3)),
    staff: { x: 15 - 15 * ease((t - 0.6) / 0.3) + Math.sin(th) * 11 + 9 * tap, y: 13 + 25 * up + Math.cos(th) * 3 - 3 - 2 * tap, z: 13 - 7 * up, tilt: -0.15 - Math.sin(th) * 0.55 + 1.15 * tap, size: pop((t - 0.3) / 0.3) },
    sparks, flash: ease((t - 1.5) / 0.3),
  };
}
