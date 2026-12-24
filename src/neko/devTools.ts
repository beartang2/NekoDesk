import { create } from "zustand";
import type { SchedulerLogEntry } from "./director/scheduler";
import type { MusicOut, NekoLayer } from "./director/types";
import type { NekoFeeling, NekoWeather } from "./engine/neko-engine";

/**
 * 개발 빌드 '개발자' 설정 칸(NekoDevSection)이 부르는 것들. 콘솔(DevTools)로 다루던 훅(nekoWalk·__nekoDirector·
 * __nekoNeeds)을 앱 화면 스위치·버튼으로 옮겼다(사용자 원칙: 개발용 표시·트리거는 화면에, 기본은 꺼짐). 배포 빌드에선
 * 아무도 채우지 않는다.
 */
interface DevTools {
  /** 산책 바로 보내기(App). 나갔으면 "출발…", 아니면 못 나간 까닭 */
  walk: (() => Promise<string>) | null;
  /** 감독(useNekoDirector): 지금 층과 적용 기록 */
  director: { layer: () => NekoLayer | null; log: () => SchedulerLogEntry[] } | null;
  /** 캣타워 표시(화면 모드). 기본 꺼짐 — 켜야 Rust 가 창마다 까닭을 계산해 보낸다 */
  perchDebug: boolean;
  /** 기분 강제(neko/feeling). null 이면 게이지로 계산한 기분(기본) */
  forceFeeling: NekoFeeling | null;
  /** 날씨 흉내(NekoDevPlay — 날씨 놀이 보기). null 이면 실제 날씨(기본). 엔진에 넘기는 날씨만 바꾼다(nekoHost pushWeather) */
  fakeWeather: FakeWeather | null;
  /** 도트 렌더(NekoDevPixel — 맥만) 켜기/끄기. 기본 꺼짐. 앱을 다시 켜면 꺼진다 */
  pixel: boolean;
  /** 복셀 방·거실(개발자 칸 — 맥만). 기본 꺼짐. 앱을 다시 켜면 꺼진다. 옷·활동 소품·변신이 다 될 때까지는 이 스위치 뒤에만 있다 */
  voxel: boolean;
  /** 음악 흉내(NekoDevPlay — 이어폰 연결·해제·노래 시작·끝을 기기 없이). null 이면 실제(기본). 감독이 읽는 outside 의 music·musicOut 을 대신한다(ambient withFakeMusic) */
  fakeMusic: FakeMusic | null;
}
export interface FakeMusic { out: MusicOut; playing: boolean }

/** 날씨 흉내 → 엔진에 넘길 날씨(눈·비·낙엽·천둥) */
export const FAKE_WEATHER = {
  snow: { kind: "snow", leaves: false },
  rain: { kind: "rain", leaves: false },
  leaves: { kind: "clear", leaves: true },
  storm: { kind: "storm", leaves: false },
} satisfies Record<string, NekoWeather>;
export type FakeWeather = keyof typeof FAKE_WEATHER;

export const useDevTools = create<DevTools>(() => ({ walk: null, director: null, perchDebug: false, forceFeeling: null, fakeWeather: null, pixel: false, voxel: false, fakeMusic: null }));
