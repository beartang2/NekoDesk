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
