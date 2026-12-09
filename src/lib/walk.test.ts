import { describe, it, expect } from "vitest";
import { buildPath, fallbackLegs, hurryHome, nextWalkAt, pickPlaces, positionAt, ringPoints, routeThrough, toLatLon, toMeters, type RouteFn, type TimedPt, lastWalkWith, walkingElsewhere, WALK_MS } from "./walk";

/** 시드 고정 난수(mulberry32) — 대체 경로가 매번 같게. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const end = (p: TimedPt[]) => p[p.length - 1][2];

describe("positionAt", () => {
  // 0→1초 동쪽 100m, 1→3초 머묾, 3→4초 집으로.
  const path: TimedPt[] = [[0, 0, 0], [100, 0, 1000], [100, 0, 3000], [0, 0, 4000]];

  it("구간 안은 잇고, 머무는 동안은 그 자리", () => {
    expect(positionAt(path, 500)).toEqual([50, 0]);
    expect(positionAt(path, 2000)).toEqual([100, 0]);
    expect(positionAt(path, 3500)).toEqual([50, 0]);
  });

  it("떠나기 전·다녀온 뒤는 끝점", () => {
    expect(positionAt(path, -10)).toEqual([0, 0]);
    expect(positionAt(path, 9999)).toEqual([0, 0]);
  });
});

it("경로 길이와 상관없이 정한 시간에 끝나고, 머문 만큼 그 자리에 있다", () => {
  const legs = [[[0, 0], [300, 0]], [[300, 0], [300, 400], [0, 0]]] as [number, number][][];
  const path = buildPath(legs, 1000, 30 * 60_000, [3 * 60_000]);
  expect(end(path) - 1000).toBeCloseTo(30 * 60_000);
  // 걷는 시간 27분 중 300/1200 을 걸으면 도착, 거기서 3분.
  const arrive = 1000 + (27 * 60_000 * 300) / 1200;
  expect(positionAt(path, arrive + 60_000)).toEqual([300, 0]);
  expect(positionAt(path, arrive + 3 * 60_000 + 1000)[1]).toBeGreaterThan(0);
});

it("대체 경로는 멀어졌다가 집에서 끝난다", () => {
  for (const seed of [1, 2, 3, 42]) {
    const legs = fallbackLegs(seeded(seed));
    const last = legs[legs.length - 1];
    expect(last[last.length - 1]).toEqual([0, 0]);
    const far = Math.max(...legs.flat().map(([x, y]) => Math.hypot(x, y)));
    expect(far).toBeGreaterThan(140);
    expect(far).toBeLessThan(900);
  }
});

it("서둘러 돌아오면 2분 안에 집", () => {
  const path = buildPath(fallbackLegs(seeded(7)), 0, 30 * 60_000, [120_000, 120_000]);
  const now = 10 * 60_000;
  const back = hurryHome(path, now);
  expect(end(back) - now).toBeLessThanOrEqual(120_000);
  expect(positionAt(back, now)).toEqual(positionAt(path, now)); // 순간이동 없이 지금 자리에서
  expect(positionAt(back, now + 120_000)).toEqual([0, 0]);
});

it("들를 곳은 가까운 순, 집 앞은 뺀다", () => {
  const home = { lat: 37.5, lon: 127 };
  const at = (x: number, y: number, name: string) => {
    const [lat, lon] = toLatLon(home, [x, y]);
    return { name, category: "", lat, lon };
  };
  const picked = pickPlaces(home, [at(500, 0, "c"), at(10, 0, "door"), at(0, 200, "a"), at(-300, 0, "b"), at(0, -700, "d")], seeded(3));
  expect(picked.length).toBeGreaterThanOrEqual(2);
  expect(picked.map((p) => p.name)).not.toContain("door");
  const d = picked.map((p) => Math.hypot(...toMeters(home, p.lat, p.lon)));
  expect([...d].sort((a, b) => a - b)).toEqual(d);
});

it("pickPlaces 는 한쪽 방향으로 고르고 같은 이름은 한 번만", () => {
  const home = { lat: 37.5, lon: 127 };
  const at = (east: number, north: number, name: string) => {
    const [lat, lon] = toLatLon(home, [east, north]);
    return { name, category: "", lat, lon };
  };
  // 동쪽 셋(같은 이름 둘), 서쪽 셋. 어느 쪽을 골라도 반대편은 섞이지 않는다.
  const east = [at(200, 10, "e1"), at(400, -20, "e2"), at(410, -20, "e2"), at(600, 30, "e3")];
  const west = [at(-200, 10, "w1"), at(-400, -20, "w2"), at(-600, 30, "w3")];
  for (let s = 1; s < 20; s++) {
    const picked = pickPlaces(home, [...east, ...west], seeded(s)).map((p) => p.name);
    expect(new Set(picked).size).toBe(picked.length);
    expect(picked.every((n) => n[0] === picked[0][0])).toBe(true);
  }
});

describe("nextWalkAt: 정기 산책(아침·점심·저녁, 지난 산책 1시간 뒤) + 추가 산책(3시간 간격)", () => {
  const t = (h: number, m = 0) => new Date(2026, 10, 18, h, m).getTime();
  const min = 60_000, wait = 10 * min;
  it("정기 산책 시간대에 졸면 기다리지 않고 바로", () => {
    expect(nextWalkAt({ dozeAt: t(12, 30), lastWalk: null, extraWait: wait })).toEqual({ at: t(12, 30), routine: true });
  });
  it("정기 산책도 지난 산책이 끝나고 1시간은 지나서(0.1.25 — 추가 산책 40분 뒤 또 나갔다)", () => {
    const lastWalk = { start: t(6, 0), end: t(6, 30) };
    expect(nextWalkAt({ dozeAt: t(6, 50), lastWalk, extraWait: wait })).toEqual({ at: t(7, 30), routine: true });
  });
  it("1시간이 시간대 끝을 넘으면 그 시간대는 건너뛴다", () => {
    const lastWalk = { start: t(11, 0), end: t(13, 10) };
    expect(nextWalkAt({ dozeAt: t(13, 20), lastWalk, extraWait: wait })).toEqual({ at: t(16, 10), routine: false });
  });
  it("그 시간대에 이미 다녀왔으면(추가 산책이어도) 다시 안 나가고 추가 산책 규칙대로", () => {
    const lastWalk = { start: t(12, 5), end: t(12, 35) };
    expect(nextWalkAt({ dozeAt: t(13, 0), lastWalk, extraWait: wait })).toEqual({ at: t(15, 35), routine: false });
  });
  it("시간대 밖: 졸고 나서 기다린 뒤, 지난 산책 끝나고 3시간 뒤 중 늦은 때", () => {
    expect(nextWalkAt({ dozeAt: t(10, 0), lastWalk: { start: t(8, 30), end: t(9, 0) }, extraWait: wait }).at).toBe(t(12, 0));
    expect(nextWalkAt({ dozeAt: t(14, 0), lastWalk: { start: t(9, 30), end: t(10, 0) }, extraWait: wait })).toEqual({ at: t(14, 10), routine: false });
    expect(nextWalkAt({ dozeAt: t(14, 0), lastWalk: { start: t(12, 0), end: t(12, 30) }, extraWait: wait })).toEqual({ at: t(15, 30), routine: false });
  });
  it("추가 산책을 기다리는 사이 정기 산책 시간대가 열리면 그게 먼저", () => {
    expect(nextWalkAt({ dozeAt: t(11, 30), lastWalk: { start: t(10, 0), end: t(10, 30) }, extraWait: wait })).toEqual({ at: t(12, 0), routine: true });
  });
  it("오늘 정기 산책이 다 지났으면 추가 산책 규칙대로(내일 아침은 그보다 늦다)", () => {
    expect(nextWalkAt({ dozeAt: t(21, 0), lastWalk: null, extraWait: wait })).toEqual({ at: t(21, 10), routine: false });
  });
  it("오래 졸고 있으면 졸기 시작한 뒤 지나간 시간대는 닫힌 것(now) — 지난 시각을 내놓지 않는다", () => {
    const lastWalk = { start: t(9, 40), end: t(10, 20) };
    expect(nextWalkAt({ dozeAt: t(6, 5), now: t(10, 20), lastWalk, extraWait: wait })).toEqual({ at: t(12, 0), routine: true });
  });
  // 하루 내내 비운 날·한 시간마다 잠깐 돌아오는 날 모두 산책 사이(끝 → 다음 시작)가 1시간 아래로 내려가지 않고, 하루 7번을 넘지 않는다
  it("하루 시뮬레이션: 가장 짧은 간격 1시간 이상, 하루 7번 이하", () => {
    for (const backEvery of [null, 1, 1.5, 3]) {
      const day0 = t(6, 0), end = day0 + 18 * 60 * min, walkLen = WALK_MS + 9 * min;
      let now = day0, dozeAt = day0 + 5 * min, last: { start: number; end: number } | null = null, nextBack = backEvery ? day0 + backEvery * 60 * min : Infinity;
      const starts: number[] = [], gaps: number[] = [];
      while (now < end) {
        const at = Math.max(nextWalkAt({ dozeAt, now, lastWalk: last, extraWait: wait }).at, now);
        if (at >= nextBack) { now = nextBack + 10 * min; dozeAt = now + 5 * min; nextBack += backEvery! * 60 * min; continue; }
        if (last) gaps.push(at - last.end);
        starts.push(at); last = { start: at, end: at + walkLen }; now = last.end + min;
      }
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(60 * min);
      expect(starts.length).toBeLessThanOrEqual(8);
    }
  });
});

describe("기기들이 같이 보는 산책", () => {
  it("지난 산책은 이 기기 것과 같이 보는 것 중 늦게 나간 쪽", () => {
    const mine = { start: 100, end: 200 }, other = { start: 300, end: 400, mine: false };
    expect(lastWalkWith(null, null)).toBeNull();
    expect(lastWalkWith(mine, null)).toEqual(mine);
    expect(lastWalkWith(null, other)).toEqual({ start: 300, end: 400 });
    expect(lastWalkWith(mine, other)).toEqual({ start: 300, end: 400 });
    expect(lastWalkWith({ start: 500, end: 600 }, other)).toEqual({ start: 500, end: 600 });
  });
  it("다른 기기가 나가 있는 동안만 '다른 데서 산책 중'", () => {
    const other = { start: 300, end: 400, mine: false };
    expect(walkingElsewhere(other, 350)).toBe(true);
    expect(walkingElsewhere(other, 400)).toBe(false);
    expect(walkingElsewhere(other, 299)).toBe(false);
    expect(walkingElsewhere({ ...other, mine: true }, 350)).toBe(false);
    expect(walkingElsewhere(null, 350)).toBe(false);
  });
});

describe("길로 잇기(routeThrough) — 폰 산책이 길을 뚫고 다녔다(사용자 2026-12-09)", () => {
  const home = { lat: 37.5, lon: 127 };
  const at = (e: number, n: number) => { const [lat, lon] = toLatLon(home, [e, n]); return { lat, lon }; };
  const A = at(300, 0), B = at(300, 300), C = at(0, 400);
  const key = ([lat, lon]: [number, number]) => `${lat.toFixed(6)},${lon.toFixed(6)}`;
  /** 가짜 길 찾기: 출발 → 중간(길 위) 한 점 → 도착. fail 에 든 구간("출발>도착")은 못 찾는다 */
  const fakeRoute = (fail: string[] = []) => {
    const asked: string[] = [];
    const name = (p: [number, number]) => [["집", home], ["A", A], ["B", B], ["C", C]].find(([, q]) => key([(q as typeof home).lat, (q as typeof home).lon]) === key(p))?.[0] ?? "?";
    const route: RouteFn = async (from, to) => {
      const leg = `${name(from)}>${name(to)}`;
      asked.push(leg);
      if (fail.includes(leg)) throw new Error("길 없음");
      const mid: [number, number] = [(from[0] + to[0]) / 2 + 0.0001, (from[1] + to[1]) / 2];
      return [from, [from[0] + 0.00001, from[1]], mid, [to[0] + 0.00001, to[1]], to];
    };
    return { route, asked };
  };

  it("다 이어지면 집 → 곳들 → 집, 구간마다 길 한 줄(집 기준 미터)", async () => {
    const { route, asked } = fakeRoute();
    const r = await routeThrough(home, [A, B, C], route);
    expect(asked).toEqual(["집>A", "A>B", "B>C", "C>집"]);
    expect(r!.kept).toEqual([A, B, C]);
    expect(r!.legs).toHaveLength(4);
    expect(r!.legs[0][0]).toEqual([0, 0]);
    expect(Math.hypot(...r!.legs[3][r!.legs[3].length - 1])).toBeLessThan(0.01);
  });

  it("한 곳으로 가는 길을 못 찾으면 그곳만 건너뛴다(뚫고 가지 않는다)", async () => {
    const { route, asked } = fakeRoute(["A>B"]);
    const r = await routeThrough(home, [A, B, C], route);
    expect(asked).toEqual(["집>A", "A>B", "A>C", "C>집"]);
    expect(r!.kept).toEqual([A, C]);
    expect(r!.legs).toHaveLength(3);
  });

  it("돌아오는 길을 못 찾으면 마지막 곳을 빼고 그 앞 곳에서 돌아온다. 다 못 찾으면 null(그때만 대체 경로)", async () => {
    const { route, asked } = fakeRoute(["C>집"]);
    const r = await routeThrough(home, [A, B, C], route);
    expect(asked.slice(-2)).toEqual(["C>집", "B>집"]);
    expect(r!.kept).toEqual([A, B]);
    expect(r!.legs).toHaveLength(3);
    expect(await routeThrough(home, [A, B], fakeRoute(["집>A", "집>B"]).route)).toBeNull();
    expect(await routeThrough(home, [], fakeRoute().route)).toBeNull();
  });

  it("집 둘레 점(snap)은 길 밖의 끝 토막을 떼어 길 위로만 — 집 쪽 끝은 둔다", async () => {
    const { route } = fakeRoute();
    const r = await routeThrough(home, [A, B], route, true);
    // 집>A: [집, …, A 앞] — A 를 뗀다. A>B: 둘 다 뗀다. B>집: B 를 떼고 집은 둔다
    expect(r!.legs.map((l) => l.length)).toEqual([4, 3, 4]);
    expect(r!.legs[0][0]).toEqual([0, 0]);
    expect(Math.hypot(...r!.legs[2][3])).toBeLessThan(0.01);
    const a = toMeters(home, A.lat, A.lon);
    expect(r!.legs.flat().some((p) => Math.hypot(p[0] - a[0], p[1] - a[1]) < 0.01)).toBe(false);
  });

  it("집 둘레 점은 2–4곳, 150–700m — 대체 경로의 목표와 같은 꼴", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const pts = ringPoints(home, seeded(seed));
      expect(pts.length).toBeGreaterThanOrEqual(2);
      expect(pts.length).toBeLessThanOrEqual(4);
      for (const p of pts) {
        const d = Math.hypot(...toMeters(home, p.lat, p.lon));
        expect(d).toBeGreaterThan(149);
        expect(d).toBeLessThan(701);
      }
    }
  });
});
