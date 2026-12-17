// weather-play.js 의 타입

/** 엔진에 넘기는 날씨: 창밖 그림 6가지와 낙엽 날(가을이거나 바람이 셀 때) */
export interface NekoWeather {
  kind: "clear" | "cloud" | "rain" | "snow" | "storm" | "fog";
  leaves: boolean;
  /** 마당의 12/20~25 — 눈이 안 와도 눈사람 */
  xmas?: boolean;
  /** 결과물이 이미 서 있어 새로 고르지 않는 놀이(마당 눈사람 — director/needs soloBlock) */
  standing?: string[];
}
export type WeatherPlay = "snowcatch" | "snowman" | "raindrop" | "leafbrella" | "leafchase" | "thunder";
export const WEATHER_PLAYS: Record<WeatherPlay, ("rain" | "snow" | "storm" | "leaves" | "xmas")[]>;
export function weatherFits(key: string, w: NekoWeather | null | undefined): boolean;
export function weatherPlays(w: NekoWeather | null | undefined): WeatherPlay[];
export const LEAF_COLORS: string[];
export function drawSnowmanDeco(g: CanvasRenderingContext2D, balls: { x: number; y: number; r: number }[], k: number, col: { eye: string; scarf: string; scarfLo: string; button: string }, wind?: number): void;
/** 눈사람 소품(나뭇가지 팔·당근 코·작은 모자)의 모양 — 팔은 위로 든 각도(왼·오른), 당근은 향한 쪽, 모자는 기울기. 엔진이 쌓을 때 정하고 선물 창이 같게 그린다 */
export const HAT_BRIM: number;
export interface SnowProps { nose: 1 | -1; tilt: number; arm: [number, number] }
export interface PropMove { rot?: number; k?: number; off?: boolean; dx?: number; dy?: number; slide?: number }
export interface PropPart { key: string; kind: "twig" | "carrot" | "hat"; x: number; y: number; k?: number; ang?: number; len?: number; w?: number; rot?: number; r?: number; cut?: { x: number; y: number; r: number } | null }
export interface PropCols { hat: string; hatLo: string; hatHi: string }
export function propSpots(balls: { x: number; y: number; r: number }[], p: SnowProps): {
  arm: { d: -1 | 1; x: number; y: number; a: number; len: number; dep: number; w: number }[];
  nose: { n: 1 | -1; x: number; y: number; len: number };
  hat: { x: number; y: number; r: number; tilt: number };
};
export function propParts(balls: { x: number; y: number; r: number }[], p: SnowProps | null | undefined, m?: { arm?: PropMove[]; nose?: PropMove; hat?: PropMove }): PropPart[];
export function drawProp(g: CanvasRenderingContext2D, part: PropPart, col: PropCols): void;
export function drawSnowmanProps(g: CanvasRenderingContext2D, balls: { x: number; y: number; r: number }[], p: SnowProps | null | undefined, col: PropCols, m?: { arm?: PropMove[]; nose?: PropMove; hat?: PropMove }): void;
