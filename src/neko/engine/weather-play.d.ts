// weather-play.js 의 타입

/** 엔진에 넘기는 날씨: 창밖 그림 6가지와 낙엽 날(가을이거나 바람이 셀 때) */
export interface NekoWeather {
  kind: "clear" | "cloud" | "rain" | "snow" | "storm" | "fog";
  leaves: boolean;
}
export type WeatherPlay = "snowcatch" | "snowman" | "raindrop" | "leafbrella" | "leafchase" | "thunder";
export const WEATHER_PLAYS: Record<WeatherPlay, ("rain" | "snow" | "storm" | "leaves")[]>;
export function weatherFits(key: string, w: NekoWeather | null | undefined): boolean;
export function weatherPlays(w: NekoWeather | null | undefined): WeatherPlay[];
export const LEAF_COLORS: string[];
