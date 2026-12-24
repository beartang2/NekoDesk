import type { MapPlace } from "../../api/tauri";

/**
 * 네코 산책 경로. 떠날 때 한 번 다 정해 저장하고, 지금 자리는 시각만으로 구한다(positionAt) —
 * 앱을 껐다 켜거나 맥이 잠들어도 산책이 끊기지 않는다.
 */

export interface LatLon {
  lat: number;
  lon: number;
}

/** 집 기준 미터 [동, 북]. */
export type Pt = [number, number];
/** 경로 한 점 [동, 북, 시각 ms]. 같은 자리가 두 번 이어지면 그 사이는 머문다. */
export type TimedPt = [number, number, number];

export interface Walk {
  /** 집(출발한 곳). null 이면 위치를 몰라 지도 없이 걷는다. */
  home: LatLon | null;
  /** 실제 길을 따라 걷는가(들를 곳이나 집 둘레 점을 걷기 길로 이었다). 아니면 대체 경로(fallbackLegs)라 지도 대신 동심원 위에 그린다. */
  onMap: boolean;
  /** 들르는 곳(onMap) 또는 근처에서 찾은 곳. 머리(startWalkBrain)에 그대로 준다. */
  places: MapPlace[];
  path: TimedPt[];
  /** 다녀왔다. 지우지 않고 남겨 다음 산책까지의 간격과 선물 핀에 쓴다. */
  done?: boolean;
  pin?: MapPlace;
  /** 음악을 듣다 나갔다: 헤드폰을 낀 채 걷는다(지도 위 네코·산책 중 그림·마당 팻말 음표) */
  music?: true;
}

export const WALK_MS = 30 * 60_000;

/** 집 둘레를 평평하게 펴서 미터로(등장방형). 1 km 남짓이면 오차는 무시할 만하다. */
export function toMeters(o: LatLon, lat: number, lon: number): Pt {
  return [(lon - o.lon) * Math.cos((o.lat * Math.PI) / 180) * 111320, (lat - o.lat) * 110540];
}

export function toLatLon(o: LatLon, [x, y]: Pt): [number, number] {
  return [o.lat + y / 110540, o.lon + x / (Math.cos((o.lat * Math.PI) / 180) * 111320)];
}

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const walkEnd = (w: Walk) => w.path[w.path.length - 1][2];
export const walkStart = (w: Walk) => w.path[0][2];

/* ---------- 언제 나가나(사용자 결정 2026-12-14) ----------
   하루 1–3번, 맥·폰 합쳐서(그날 몇 번인지는 로컬 날짜로만 정해 두 기기가 같다 — walksOn). 낮 7–21시 아무 때, 지난 산책이 끝나고
   1시간은 지나서(쿨타임). 나가는 때는 네코가 깨어 있고 할 게 없을 때다: 감독이 혼자 놀 거리를 고르는 순간(neko/useNekoDirector)에
   남은 횟수를 남은 낮에 고르게 퍼뜨리는 확률로 산책을 고른다 — 정한 시각표는 없다. 낮잠 자는 동안(졸 때)은 안 나간다.
   꺼져 있던 시간은 따라잡지 않는다(켜져 있을 때 고르는 순간에만 따진다). */
/** 나갈 수 있는 낮 [시작 시, 끝 시) — 로컬 시각 */
export const WALK_HOURS: [number, number] = [7, 21];
/** 지난 산책이 끝나고 이만큼은 지나서 */
export const WALK_COOLDOWN_MS = 60 * 60_000;
/** 감독이 혼자 놀 거리를 고르는 대략의 간격(기다림 45초–2분 + 놀기 2–4분). 확률을 잴 때만 쓴다 */
export const PICK_EVERY_MS = 4.5 * 60_000;

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** 그날(로컬 날짜) 나갈 산책 수 1–3. 날짜만으로 정해(FNV-1a) 기기마다 다르게 굴리지 않는다 */
export function walksOn(t: number): number {
  let h = 2166136261;
  for (const c of dayKey(t)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return 1 + ((h >>> 0) % 3);
}

/** 그날 나간 산책 수. starts = 산책 기록·이 기기 산책·같이 보는 산책의 출발 시각(같은 산책이 겹쳐 와도 한 번만 센다) */
export function walksDoneOn(t: number, starts: number[]): number {
  const k = dayKey(t);
  return new Set(starts.filter((s) => dayKey(s) === k).map((s) => Math.round(s / 1000))).size;
}

export interface WalkGate {
  ok: boolean;
  /** 못 나가는 까닭(개발 빌드 '산책 바로 보내기' 옆에 보인다) */
  why: string;
  /** 할 게 없어 고르는 이번 한 번에 산책을 고를 확률 */
  chance: number;
}

/**
 * 지금 나갈 수 있나(낮·오늘 남은 횟수·쿨타임)와 이번에 고를 확률. lastWalk = 지난 산책(다른 기기 것 포함 — lastWalkWith).
 * 확률: 남은 낮에서 남은 산책 사이사이 쉬는 시간(산책 + 쿨타임)을 빼고, 그 안의 고르는 기회(PICK_EVERY_MS 마다)에 남은 횟수를 고르게.
 * 네코가 늘 한가하지는 않으니 실제로는 덜 고르게 되고, 저녁이 가까울수록 확률이 올라 따라잡는다
 */
export function walkGate(o: { now: number; lastWalk: { start: number; end: number } | null; starts: number[] }): WalkGate {
  const { now, lastWalk } = o;
  const d = new Date(now);
  const [from, to] = WALK_HOURS.map((h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime());
  if (now < from || now >= to) return { ok: false, why: `낮(${WALK_HOURS[0]}–${WALK_HOURS[1]}시)이 아님`, chance: 0 };
  const total = walksOn(now), left = total - walksDoneOn(now, o.starts);
  if (left <= 0) return { ok: false, why: `오늘 산책 ${total}번 다 함`, chance: 0 };
  const ready = lastWalk ? lastWalk.end + WALK_COOLDOWN_MS : 0;
  if (now < ready) return { ok: false, why: `다음 산책까지 ${Math.ceil((ready - now) / 60_000)}분`, chance: 0 };
  const room = to - now - (left - 1) * (WALK_MS + WALK_COOLDOWN_MS);
  return { ok: true, why: "", chance: Math.min(1, (left * PICK_EVERY_MS) / Math.max(PICK_EVERY_MS, room)) };
}

/**
 * 감독(neko/useNekoDirector)이 깨어 있고 할 게 없을 때 묻는다: 산책을 고르나. App 이 채운다(나갈 수 있으면 확률로 고르고 출발을 건다).
 * true 면 감독은 혼자 놀 거리를 고르지 않는다
 */
export const walkWish: { ask: (() => Promise<boolean>) | null } = { ask: null };

/** 기기들이 같이 보는 마지막 산책(동기화, docs/neko-sync.md §5.4). mine = 이 기기가 나간 것 */
export interface SharedWalk { start: number; end: number; mine: boolean }

/** 쿨타임을 잴 '지난 산책': 이 기기 것과 같이 보는 것 중 더 늦게 나간 쪽. 다른 기기가 막 다녀왔으면 그 끝에서 잰다 */
export function lastWalkWith(local: { start: number; end: number } | null, shared: SharedWalk | null): { start: number; end: number } | null {
  if (!shared) return local;
  const s = { start: shared.start, end: shared.end };
  return local && local.start >= s.start ? local : s;
}

/** 다른 기기가 지금 산책 중인가 — 그동안 이 기기의 네코도 자리에 없다 */
export const walkingElsewhere = (shared: SharedWalk | null, now: number): boolean =>
  !!shared && !shared.mine && now >= shared.start && now < shared.end;

/** 들를 곳 2–4 곳. 집에서 가까운 순으로 세워 점점 멀어졌다가 마지막에 돌아오게 한다. */
export function pickPlaces(home: LatLon, places: MapPlace[], rnd = Math.random): MapPlace[] {
  const names = new Set<string>();
  const all = places
    .map((p) => {
      const [x, y] = toMeters(home, p.lat, p.lon);
      return { p, d: Math.hypot(x, y), a: Math.atan2(y, x) };
    })
    // 바로 집 앞은 산책이 아니다. 같은 이름(체인점 여러 곳)은 한 번만.
    .filter((c) => c.d > 60 && !names.has(c.p.name) && !!names.add(c.p.name));
  if (!all.length) return [];
  // 한쪽으로 나갔다 오게 — 가까운 순으로만 세우면 집을 사이에 두고 오가며 지그재그가 됐다.
  const dir = all[Math.floor(rnd() * all.length)].a;
  const side = all.filter((c) => Math.abs(Math.atan2(Math.sin(c.a - dir), Math.cos(c.a - dir))) < Math.PI * 0.4);
  const far = side.length >= 2 ? side : all;
  for (let i = far.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [far[i], far[j]] = [far[j], far[i]];
  }
  return far
    .slice(0, 2 + Math.floor(rnd() * 3))
    .sort((a, b) => a.d - b.d)
    .map((c) => c.p);
}

/**
 * 구간들(집→곳→…→집)을 이어 durationMs 동안 걷는 경로. 빠르기는 일정하게 길이에 맞춰 늘이고,
 * 구간 사이(들른 곳)마다 dwellMs[k] 만큼 머문다.
 */
export function buildPath(legs: Pt[][], start: number, durationMs: number, dwellMs: number[] = []): TimedPt[] {
  const pts: Pt[] = [];
  const stays = new Map<number, number>();
  legs.forEach((leg, k) => {
    pts.push(...leg);
    if (k < legs.length - 1) stays.set(pts.length - 1, dwellMs[k] ?? 0);
  });
  const len = pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : s), 0);
  const stayMs = [...stays.values()].reduce((a, b) => a + b, 0);
  const msPerM = len > 0 ? Math.max(0, durationMs - stayMs) / len : 0;
  const out: TimedPt[] = [];
  let t = start;
  pts.forEach((p, i) => {
    if (i) t += dist(pts[i - 1], p) * msPerM;
    out.push([p[0], p[1], t]);
    const stay = stays.get(i);
    if (stay) out.push([p[0], p[1], (t += stay)]);
  });
  return out;
}

/** now 의 자리. 떠나기 전엔 첫 점, 다녀온 뒤엔 마지막 점. */
export function positionAt(path: TimedPt[], now: number): Pt {
  const i = path.findIndex((p) => p[2] > now);
  const p = path[i === -1 ? path.length - 1 : i];
  if (i <= 0) return [p[0], p[1]];
  const a = path[i - 1];
  const f = (now - a[2]) / (p[2] - a[2]);
  return [a[0] + (p[0] - a[0]) * f, a[1] + (p[1] - a[1]) * f];
}

/** 지금까지 걸어온 자취(지금 자리까지). */
export function walkedAt(path: TimedPt[], now: number): Pt[] {
  return [...path.filter((p) => p[2] <= now).map((p): Pt => [p[0], p[1]]), positionAt(path, now)];
}

/**
 * 사용자가 돌아오면 남은 길을 버리고 곧장 집으로 — 1–2분. route 는 지금 자리→집 걷기 경로,
 * 없으면 직선. 앞뒤에 지금 자리와 집을 붙여 경로가 길에 붙느라 어긋나도 끊기지 않게 한다.
 */
export function hurryHome(path: TimedPt[], now: number, route: Pt[] = []): TimedPt[] {
  const way: Pt[] = [positionAt(path, now), ...route, [0, 0]];
  const len = way.reduce((s, p, i) => (i ? s + dist(way[i - 1], p) : s), 0);
  const ms = 60_000 + 60_000 * Math.min(1, len / 1500);
  return [...path.filter((p) => p[2] <= now), ...buildPath([way], now, ms)];
}

/** 집 둘레의 목표 2–4곳(150–700m, 집에서 점점 멀리 한 방향으로 뻗어 나간다) — 집 기준 미터 */
function spreadTargets(rnd: () => number): Pt[] {
  let bearing = rnd() * 2 * Math.PI;
  return Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => 150 + rnd() * 550)
    .sort((a, b) => a - b)
    .map((r) => {
      bearing += (rnd() - 0.5) * 1.5; // 한 방향으로 뻗어 나간다
      return [Math.cos(bearing) * r, Math.sin(bearing) * r];
    });
}

/** 들를 곳이 없을 때 걸어서 이을 집 둘레의 아무 점들(routeThrough 의 snap 으로 잇는다) */
export function ringPoints(home: LatLon, rnd = Math.random): LatLon[] {
  return spreadTargets(rnd).map((pt) => {
    const [lat, lon] = toLatLon(home, pt);
    return { lat, lon };
  });
}

/** 걷기 길 찾기 한 번: [lat, lon] 두 점 → 길 위 [lat, lon] 점들(출발·도착 포함). 못 찾으면 거절 — mapApi.walkRoute 꼴 */
export type RouteFn = (from: [number, number], to: [number, number]) => Promise<[number, number][]>;

/**
 * 집 → 들를 곳들 → 집을 걷는 길로 잇는다(한 구간씩 차례로). 어느 곳으로 가는 길을 못 찾으면 그곳만 건너뛰고, 돌아오는 길을
 * 못 찾으면 마지막 곳을 빼고 그 앞 곳에서 다시 돌아온다. 남은 곳이 하나도 없으면 null(그때만 대체 경로).
 * snap: 들를 곳이 길 밖의 아무 점(ringPoints)이면 그 점까지 붙인 끝 토막을 떼어 길 위로만 걷는다(집 쪽 끝은 둔다)
 */
export async function routeThrough<T extends LatLon>(home: LatLon, stops: T[], route: RouteFn, snap = false): Promise<{ legs: Pt[][]; kept: T[] } | null> {
  const ll = (p: LatLon): [number, number] => [p.lat, p.lon];
  const leg = async (from: LatLon, to: LatLon): Promise<Pt[] | null> => {
    const r = await route(ll(from), ll(to)).catch(() => null);
    if (!r?.length) return null;
    const on = snap && r.length > 3 ? r.slice(from === home ? 0 : 1, to === home ? undefined : -1) : r;
    return on.map(([lat, lon]) => toMeters(home, lat, lon));
  };
  const legs: Pt[][] = [], kept: T[] = [];
  let from: LatLon = home;
  for (const s of stops) {
    const l = await leg(from, s);
    if (l) { legs.push(l); kept.push(s); from = s; }
  }
  while (kept.length) {
    const l = await leg(from, home);
    if (l) return { legs: [...legs, l], kept };
    legs.pop();
    kept.pop();
    from = kept[kept.length - 1] ?? home;
  }
  return null;
}

/**
 * 지도나 길을 다 못 쓸 때의 산책(동심원 위에 그린다). 목표를 향해 조금씩만 꺾으며 흔들리는 편향 상관 랜덤 워크(BCRW) —
 * 곧장 가면 기계 같고, 그냥 랜덤 워크는 제자리를 맴돈다. 목표는 집에서 점점 먼 곳들, 마지막은 집.
 */
export function fallbackLegs(rnd = Math.random): Pt[][] {
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const STEP = 15, MAX_TURN = 0.5, SIGMA = 0.25;
  const targets = spreadTargets(rnd);
  targets.push([0, 0]);
  let pos: Pt = [0, 0];
  let theta = Math.atan2(targets[0][1], targets[0][0]);
  return targets.map((target) => {
    const leg: Pt[] = [pos];
    // 꺾는 반경(STEP/MAX_TURN ≈ 30m)보다 넓게 잡아야 목표 둘레를 맴돌지 않는다.
    for (let i = 0; i < 300 && dist(pos, target) > 2 * STEP; i++) {
      const want = Math.atan2(target[1] - pos[1], target[0] - pos[0]);
      const turn = Math.atan2(Math.sin(want - theta), Math.cos(want - theta));
      theta += Math.max(-MAX_TURN, Math.min(MAX_TURN, turn)) + gauss() * SIGMA;
      pos = [pos[0] + Math.cos(theta) * STEP, pos[1] + Math.sin(theta) * STEP];
      leg.push(pos);
    }
    leg.push((pos = target));
    return leg;
  });
}
