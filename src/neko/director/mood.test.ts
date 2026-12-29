import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeMood, MOOD_START, moodMoved, readMood, type Mood } from "./mood";

/** 혼자 논 시간·삐짐·기분은 맥·폰이 같이 쓴다(docs/neko-activity-mix.md §2.13) */
const MIN = 60_000;
const T = Date.parse("2026-12-29T05:00:00Z");
const mood = (m: Partial<Mood>): Mood => ({ ...MOOD_START, ...m });

describe("두 기록 합치기", () => {
  it("화해하기 전의 삐짐은 늦게 와도 되살아나지 않고, 같이 논 뒤에 삐진 것은 그대로다", () => {
    const madeUp = mood({ together: T + 10 * MIN }), sulking = mood({ together: T - 60 * MIN, alone: 60 * MIN, sulk: { since: T, tries: 1 } });
    for (const newer of [true, false]) {
      expect(mergeMood(madeUp, sulking, newer)).toMatchObject({ sulk: null, alone: 0, together: T + 10 * MIN });
      expect(mergeMood(sulking, madeUp, newer)).toMatchObject({ sulk: null, alone: 0, together: T + 10 * MIN });
    }
    const later = mood({ ...sulking, sulk: { since: T + 80 * MIN, tries: 0 } });
    expect(mergeMood(madeUp, later, true).sulk).toEqual({ since: T + 80 * MIN, tries: 0 });
  });

  it("둘 다 삐져 있으면 더 달랜 쪽, 기분은 나중에 잰 쪽", () => {
    const a = mood({ sulk: { since: T, tries: 2 }, feel: { f: "sulky", since: T } }), b = mood({ sulk: { since: T + 1, tries: 0 }, feel: { f: "calm", since: T } });
    expect(mergeMood(a, b, true)).toMatchObject({ sulk: { since: T, tries: 2 }, feel: { f: "calm" } });
    expect(mergeMood(a, b, false).feel?.f).toBe("sulky");
  });

  it("쓰다듬을 때마다가 아니라, 오래 혼자이던 끝에 같이 놀았거나 삐짐이 바뀔 때만 바로 알린다", () => {
    expect(moodMoved(mood({ alone: 2 * MIN }), mood({}))).toBe(false);
    expect(moodMoved(mood({ alone: 2 * MIN }), mood({ alone: 30 * MIN }))).toBe(false);
    expect(moodMoved(mood({ alone: 30 * MIN }), mood({}))).toBe(true);
    expect(moodMoved(mood({}), mood({ sulk: { since: T, tries: 0 } }))).toBe(true);
    expect(moodMoved(mood({ sulk: { since: T, tries: 0 } }), mood({ sulk: { since: T, tries: 1 } }))).toBe(true);
  });

  it("옛 버전 기록엔 없고, 이상한 값은 버린다", () => {
    expect(readMood(undefined)).toBeNull();
    expect(readMood({ alone: "x", together: -1, sulk: { tries: 2 }, feel: { f: "angry" } })).toEqual(MOOD_START);
  });
});

/**
 * 기기 둘과 서버 하나를 흉내 낸다: 기기마다 DB(kv)·스토어가 따로고, 서버는 나중에 적은 기록 하나만 갖는다(sync/mod.rs 의 규칙).
 * vi.resetModules 로 같은 모듈을 두 벌 띄운다
 */
interface Device { kv: Map<string, string>; ts: number; store: typeof import("./needsStore"); lead: typeof import("../lead"); events: typeof import("../../lib/events") }
const KEY = "neko_needs";
let server: { value: string; ts: number } | null = null;
let all: Device[] = [];

async function device(): Promise<Device> {
  vi.resetModules();
  const kv = new Map<string, string>();
  vi.doMock("../../api/tauri", () => ({
    settingsApi: { get: async (k: string) => kv.get(k) ?? null, set: async (k: string, v: string) => { kv.set(k, v); d.ts = Math.max(d.ts + 1, Date.now()); } }, // DB 트리거와 같다
  }));
  const d: Device = { kv, ts: 0, store: await import("./needsStore"), lead: await import("../lead"), events: await import("../../lib/events") };
  all.push(d);
  return d;
}
/** 올리고 받는다: 내 것이 더 나중이면 서버 것을 덮고, 아니면 서버 것을 받는다 */
async function sync(d: Device) {
  if (d.ts > (server?.ts ?? 0)) server = { value: d.kv.get(KEY)!, ts: d.ts };
  else if (server && server.ts > d.ts) {
    d.kv.set(KEY, server.value); d.ts = server.ts;
    d.events.appEvents.emit("syncChanged", { colls: ["setting"] });
  }
  await vi.advanceTimersByTimeAsync(0);
}
const m = (d: Device) => d.store.useNekoNeeds.getState().mood;
const set = (d: Device, p: Partial<Mood>) => d.store.useNekoNeeds.getState().setMood(p);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** a 를 쓰는 중(다른 기기는 뒤) */
const use = (a: Device) => all.forEach((d) => d.lead.setFollowing(d !== a));

describe("맥과 폰", () => {
  let mac: Device, phone: Device;
  beforeEach(async () => {
    vi.useFakeTimers({ now: T });
    server = null; all = [];
    mac = await device(); phone = await device();
    await mac.store.useNekoNeeds.getState().load();
    use(mac);
    await wait(100);
    await sync(mac); await sync(phone);
    await phone.store.useNekoNeeds.getState().load();
    await wait(mac.store.OPEN_MS);
  });
  afterEach(() => { vi.useRealTimers(); });

  const sulkOnMac = async () => {
    set(mac, { alone: 60 * MIN, sulk: { since: Date.now(), tries: 0 }, feel: { f: "sulky", since: Date.now() } });
    await wait(15_000);
    await sync(mac);
  };

  it("맥에서 삐지면 폰에서도 삐져 있고, 폰에서 달래면 맥에서도 풀린다", async () => {
    await sulkOnMac(); await sync(phone);
    expect(m(phone)).toMatchObject({ sulk: { tries: 0 }, feel: { f: "sulky" } });

    await wait(MIN);
    use(phone);
    set(phone, { together: Date.now(), alone: 0, sulk: null });
    await wait(phone.store.OPEN_MS);
    await sync(phone); await sync(mac);
    expect(m(mac)).toMatchObject({ sulk: null, alone: 0 });
  });

  it("오래 닫혀 있던 폰을 열면 받은 뒤에 적는다 — 낡은 값이 맥에서 삐진 것을 지우지 않는다", async () => {
    use(phone); await wait(MIN); // 마지막으로 폰을 쓰고 닫았다. 그 뒤 맥을 썼지만 폰은 모른다
    mac.lead.setFollowing(false);
    await wait(mac.store.OPEN_MS);
    await sulkOnMac();
    await wait(60 * MIN);
    phone.store.useNekoNeeds.getState().settle(); // 다시 열었다(visibilitychange)
    phone.store.useNekoNeeds.getState().tick(MIN, "awake", []);
    await wait(1000);
    await sync(phone);
    await wait(phone.store.OPEN_MS);
    await sync(phone); await sync(mac);
    expect(m(phone).sulk).not.toBeNull();
    expect(m(mac).sulk).not.toBeNull();
  });

  it("인터넷 없이 켠 폰이 낡은 값을 나중에 올려도, 맥이 합쳐 다시 올려 둘이 같아진다", async () => {
    await sulkOnMac(); await sync(phone);
    await wait(MIN);
    set(mac, { together: Date.now(), alone: 0, sulk: null }); // 맥에서 풀렸다(폰은 아직 모른다)
    await sync(mac);
    await wait(30 * MIN);
    use(phone); // 폰이 못 받은 채 적었다
    await wait(phone.store.OPEN_MS);
    expect(m(phone).sulk).not.toBeNull();
    await sync(phone); await sync(mac);
    expect(m(mac).sulk).toBeNull();
    await wait(1);
    await sync(mac); await sync(phone);
    expect(m(phone).sulk).toBeNull();
    // 여기서 멈춘다: 더 주고받을 것이 없다
    const at = server!.ts;
    for (let i = 0; i < 4; i++) { await wait(1000); await sync(mac); await sync(phone); }
    expect(server!.ts).toBe(at);
  });

  it("앱을 다시 켜도 삐짐과 기분이 이어진다", async () => {
    await sulkOnMac();
    const again = await device();
    again.kv.set(KEY, mac.kv.get(KEY)!);
    await again.store.useNekoNeeds.getState().load();
    expect(m(again)).toMatchObject({ alone: 60 * MIN, sulk: { tries: 0 }, feel: { f: "sulky" } });
  });

  it("옛 버전이 적은 기록(마음 칸이 없다)은 이 기기 마음을 안 건드린다", async () => {
    await sulkOnMac();
    mac.kv.set(KEY, JSON.stringify({ energy: 50, curiosity: 50, clean: 50, affection: 50, at: Date.now() + 1000 }));
    mac.events.appEvents.emit("syncChanged", { colls: ["setting"] });
    await wait(0);
    expect(mac.store.useNekoNeeds.getState().needs.energy).toBeCloseTo(50, 0);
    expect(m(mac).sulk).not.toBeNull();
    expect(JSON.parse(mac.kv.get(KEY)!).mood).toBeUndefined(); // 되받아 올리지 않는다(서로 덮어쓰기가 안 끝난다)
  });
});
