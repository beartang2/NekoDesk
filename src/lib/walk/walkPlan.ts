import { invoke } from "@tauri-apps/api/core";
import { mapApi, type MapPlace } from "../../api/tauri";
import { hereFrom, hereOnce } from "./here";
import { pickPlaces, ringPoints, routeThrough, toMeters, type LatLon, type Pt, type RouteFn } from "./walk";

/**
 * 산책 길 정하기(떠날 때 한 번): 집 → 근처 장소 → 들를 곳 → 걷기 길. 장소가 없거나 길을 다 못 찾으면 집 둘레 점들을 걷기 길로
 * 잇고, 그것도 안 되면 대체 경로(legs null — 부르는 쪽이 fallbackLegs 로 동심원 위를 걷는다).
 *
 * 폰은 산책을 앱이 뒤에 있을 때 떠나는 일이 많고, 그때는 위치·지도 요청이 잘 안 된다(사용자 2026-12-09: 폰 산책이 주변만 돌고
 * 길을 뚫고 다녔다 — 로그에 '장소가 하나도 없어'). 그래서 폰은 앱이 앞에 올 때 길을 미리 정해 두고(prepareWalk), 떠날 때
 * 그것을 쓴다(planWalk). '항상' 위치 권한·백그라운드 위치는 쓰지 않는다. 맥은 떠날 때 바로 정한다.
 */

export const PLACES_RADIUS_M = 800;
/** 미리 정한 길을 이만큼 지나면 쓰지 않고, 앱이 다음에 앞에 올 때 새로 받는다 */
export const PREP_MAX_MS = 12 * 60 * 60_000;
/** 집이 이만큼 옮겨졌으면 미리 정한 길을 새로 받는다 */
export const MOVED_M = 300;

export interface RoutePlan {
  /** 근처에서 찾은 곳 전부(머리의 재료) */
  found: MapPlace[];
  /** 길로 이은 들를 곳(집 둘레 길이면 없음) */
  stops: MapPlace[];
  /** 집 → … → 집 걷기 길(집 기준 미터). null 이면 대체 경로 */
  legs: Pt[][] | null;
  how: "장소" | "둘레 길" | "대체 경로";
}

/** 산책 로그 한 줄(NekoDesk.log, 배포판도 남는다). 좌표는 넣지 않는다 — 사용자 자리라서 */
export const walkLog = (line: string) => void invoke("walk_log", { line }).catch(() => {});

const route: RouteFn = (from, to) => mapApi.walkRoute({ from, to });

/** 집에서 한 번 길을 정한다 */
export async function planRoute(home: LatLon, rnd = Math.random): Promise<RoutePlan> {
  const found = await mapApi.places({ lat: home.lat, lon: home.lon, radiusM: PLACES_RADIUS_M }).catch((): MapPlace[] => []);
  const picked = pickPlaces(home, found, rnd);
  const via = picked.length ? await routeThrough(home, picked, route) : null;
  if (via) return { found, stops: via.kept, legs: via.legs, how: "장소" };
  const around = await routeThrough(home, ringPoints(home, rnd), route, true);
  return around ? { found, stops: [], legs: around.legs, how: "둘레 길" } : { found, stops: [], legs: null, how: "대체 경로" };
}

const planLine = (p: RoutePlan) =>
  `장소 ${p.found.length}곳 → ${p.how}${p.legs ? ` ${p.legs.length}구간` : ""}${p.stops.length ? `(들를 곳 ${p.stops.length})` : ""}`;
const far = (a: LatLon, b: LatLon) => Math.hypot(...toMeters(a, b.lat, b.lon)) >= MOVED_M;
const side = () => (document.hidden ? "뒤" : "앞");

/** 폰이 앞에서 미리 정해 둔 길 */
interface Prep { at: number; home: LatLon; from: string; plan: RoutePlan; used: boolean }
let prep: Prep | null = null;
let preparing = false;

/**
 * 폰: 앱이 앞에 왔을 때(watchHere 가 위치를 물은 뒤) 산책 길을 미리 정한다. 정해 둔 길이 있고 아직 안 썼고 오래되지 않았고
 * 집도 그대로면 그냥 둔다. 길을 못 이었으면(대체 경로) 두지 않는다 — 떠날 때 다시 해 본다
 */
export async function prepareWalk(): Promise<void> {
  if (preparing || document.hidden) return;
  preparing = true;
  try {
    const home = await hereOnce();
    if (!home || (prep && !prep.used && Date.now() - prep.at < PREP_MAX_MS && !far(prep.home, home))) return;
    const from = hereFrom() ?? "모름";
    const plan = await planRoute(home);
    walkLog(`산책 준비(앱 ${side()}): 집=${from} · ${planLine(plan)}`);
    if (plan.legs) prep = { at: Date.now(), home, from, plan, used: false };
  } finally {
    preparing = false;
  }
}

/**
 * 떠날 때의 집과 길. 폰이 미리 정해 둔 길이 있으면(오래되지 않은 것) 안 쓴 것이면 그대로 쓰고, 이미 한 번 썼으면 그 집에서 다시
 * 정해 보고 못 이으면 그 길을 한 번 더 걷는다(건물을 뚫는 것보다 낫다)
 */
export async function planWalk(): Promise<{ home: LatLon | null; plan: RoutePlan }> {
  const ready = prep && Date.now() - prep.at < PREP_MAX_MS ? prep : null;
  const ago = ready ? `${Math.round((Date.now() - ready.at) / 60_000)}분 전` : "";
  if (ready && !ready.used) {
    ready.used = true;
    walkLog(`산책 출발(앱 ${side()}): 미리 정한 길(${ago}) · 집=${ready.from} · ${planLine(ready.plan)}`);
    return { home: ready.home, plan: ready.plan };
  }
  const home = ready?.home ?? (await hereOnce());
  const from = ready?.from ?? hereFrom() ?? "모름";
  if (!home) {
    walkLog(`산책 출발(앱 ${side()}): 집 위치 없음 → 대체 경로`);
    return { home: null, plan: { found: [], stops: [], legs: null, how: "대체 경로" } };
  }
  const plan = await planRoute(home);
  if (!plan.legs && ready) {
    walkLog(`산책 출발(앱 ${side()}): 집=${from} · ${planLine(plan)} — 미리 정한 길(${ago})을 한 번 더`);
    return { home, plan: ready.plan };
  }
  walkLog(`산책 출발(앱 ${side()}): 집=${from} · ${planLine(plan)}`);
  return { home, plan };
}

/** 시험용: 미리 정한 길을 비운다 */
export const resetWalkPrep = () => { prep = null; preparing = false; };
