import { describe, it, expect } from "vitest";
import { buildPath, fallbackLegs, hurryHome, pickPlaces, positionAt, ringPoints, routeThrough, toLatLon, toMeters, type RouteFn, type TimedPt, lastWalkWith, walkingElsewhere, walkGate, walksDoneOn, walksOn, WALK_COOLDOWN_MS, WALK_MS } from "./walk";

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

describe("언제 나가나(사용자 결정 2026-12-14): 하루 1–3번(맥·폰 합쳐서), 낮 7–21시, 지난 산책 끝나고 1시간", () => {
  const t = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
  const min = 60_000;
  /** 그날 횟수가 n 인 12월의 날 */
  const dayWith = (n: number) => Array.from({ length: 31 }, (_, i) => i + 1).find((d) => walksOn(t(d, 12)) === n)!;

  it("그날 몇 번인지는 로컬 날짜로만 정한다 — 같은 날이면 몇 시에 물어도 같고(두 기기가 같은 수), 1–3번이 날마다 바뀐다", () => {
    const days = Array.from({ length: 60 }, (_, i) => walksOn(new Date(2026, 11, 1 + i, 9).getTime()));
    expect(new Set(days)).toEqual(new Set([1, 2, 3]));
    for (let d = 1; d <= 20; d++) expect(new Set([0, 7, 13, 23].map((h) => walksOn(t(d, h, 59)))).size).toBe(1);
  });

  it("그날 나간 수: 다른 기기가 다녀온 것도 세고, 같은 산책이 기록·같이 보는 값으로 겹쳐 와도 한 번, 다른 날 것은 안 센다", () => {
    expect(walksDoneOn(t(14, 15), [t(14, 9), t(14, 9) + 300, t(14, 12), t(13, 20), t(15, 8)])).toBe(2);
  });

  it("7–21시에만, 지난 산책(다른 기기 것 포함)이 끝나고 1시간이 지나야", () => {
    const d = dayWith(3);
    expect(walkGate({ now: t(d, 6, 59), lastWalk: null, starts: [] })).toMatchObject({ ok: false, why: "낮(7–21시)이 아님" });
    expect(walkGate({ now: t(d, 21), lastWalk: null, starts: [] }).ok).toBe(false);
    expect(walkGate({ now: t(d, 7), lastWalk: null, starts: [] }).ok).toBe(true);
    const lastWalk = { start: t(d, 9, 30), end: t(d, 10) };
    expect(walkGate({ now: t(d, 10, 59), lastWalk, starts: [lastWalk.start] })).toMatchObject({ ok: false, why: "다음 산책까지 1분" });
    expect(walkGate({ now: t(d, 11), lastWalk, starts: [lastWalk.start] }).ok).toBe(true);
    expect(WALK_COOLDOWN_MS).toBe(60 * min);
  });

  it("그날 횟수를 채우면 더 안 나가고, 다음 날 새로 센다", () => {
    for (const n of [1, 2, 3]) {
      const d = dayWith(n);
      const starts = Array.from({ length: n }, (_, i) => t(d, 8 + i * 2));
      const lastWalk = { start: starts[n - 1], end: starts[n - 1] + WALK_MS };
      expect(walkGate({ now: t(d, 19), lastWalk, starts })).toMatchObject({ ok: false, why: `오늘 산책 ${n}번 다 함` });
      expect(walkGate({ now: t(d, 19), lastWalk, starts: starts.slice(1) }).ok).toBe(true);
      expect(walkGate({ now: t(d + 1, 8), lastWalk, starts }).ok).toBe(true);
    }
  });

  it("고를 확률은 남은 횟수가 남은 낮에 고르게 퍼지게 — 저녁이 가까울수록 오른다(정한 시각표 없음)", () => {
    const d = dayWith(2);
    const chance = (h: number) => walkGate({ now: t(d, h), lastWalk: null, starts: [] }).chance;
    expect(chance(9)).toBeGreaterThan(0);
    expect(chance(9)).toBeLessThan(chance(15));
    expect(chance(15)).toBeLessThan(chance(20));
    expect(chance(20)).toBeLessThanOrEqual(1);
  });

  it("한 달 시뮬레이션(할 게 없을 때마다 고른다): 낮에만, 그날 횟수 이하, 산책 사이 1시간 이상, 거의 다 채우고 아침에 몰리지 않는다", () => {
    const rnd = seeded(7);
    let done = 0, planned = 0;
    const firsts: number[] = [];
    for (let d = 1; d <= 30; d++) {
      const starts: number[] = [];
      let now = t(d, 6), last: { start: number; end: number } | null = null;
      while (now < t(d, 22)) {
        const g = walkGate({ now, lastWalk: last, starts });
        if (g.ok && rnd() < g.chance) {
          starts.push(now);
          last = { start: now, end: now + WALK_MS };
          now = last.end;
          continue;
        }
        now += (3.5 + rnd() * 3) * min; // 다음에 고르는 때
      }
      for (const s of starts) expect(new Date(s).getHours()).toBeGreaterThanOrEqual(7);
      for (const s of starts) expect(new Date(s).getHours()).toBeLessThan(21);
      expect(starts.length).toBeLessThanOrEqual(walksOn(t(d, 12)));
      for (let i = 1; i < starts.length; i++) expect(starts[i] - (starts[i - 1] + WALK_MS)).toBeGreaterThanOrEqual(WALK_COOLDOWN_MS);
      done += starts.length;
      planned += walksOn(t(d, 12));
      if (starts.length) firsts.push(new Date(starts[0]).getHours());
    }
    expect(done / planned).toBeGreaterThan(0.9);
    expect(firsts.sort((a, b) => a - b)[Math.floor(firsts.length / 2)]).toBeGreaterThanOrEqual(9);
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
