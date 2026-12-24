import { beforeEach, describe, expect, it, vi } from "vitest";

/** 네코가 제 상태를 안다(0.1.28): 최근 행동 기록과 내부 도구 결과 */
const h = vi.hoisted(() => {
  const kv = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) } as Storage;
  return { kv, settings: new Map<string, string>(), notes: [] as { at: string; kind: string; text: string }[] };
});
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.settings.get(k) ?? null, set: async (k: string, v: string) => void h.settings.set(k, v) },
  syncApi: { status: async () => ({}) },
  giftsApi: {},
}));
vi.mock("../agent/mind/neko-mind", () => ({ loadMind: async () => ({ v: 1, notes: h.notes, topics: [] }) }));

const T = Date.parse("2026-11-23T05:00:00Z"); // 14:00 KST
const min = (n: number) => T + n * 60_000;
/** 지금 상태(모듈 안)를 테스트마다 새로. phone 이면 폰 빌드(IS_PHONE) */
const fresh = async (phone = false) => {
  vi.resetModules();
  vi.doMock("../lib/platform", async (orig) => ({ ...(await orig<typeof import("../lib/platform")>()), IS_PHONE: phone }));
  return { ...(await import("./selfState")), ...(await import("./nekoStore")) };
};

// 시각 글자는 앱 시간대(날씨 위치, lib/time)로 찍는다 — 테스트는 그 시간대를 서울로 박아 어느 기계(CI 는 UTC)에서나 같게
beforeEach(() => { h.kv.clear(); h.kv.set("nekodesk_weather_tz", "Asia/Seoul"); h.settings.clear(); h.notes = []; });

describe("최근 행동 기록", () => {
  it("20초 넘게 이어진 것만 시작·끝과 함께 남고, 몇 초씩 오간 쉬기·걷기는 안 남는다. 같은 것이 금방 다시 오면 한 줄", async () => {
    const { noteLabel, recentDoings } = await fresh();
    noteLabel("캣휠 달리는 중", min(0));
    noteLabel("쉬는 중", min(10));
    noteLabel("걷는 중", min(10) + 3000);
    noteLabel("쉬는 중", min(10) + 6000);
    noteLabel("자는 중", min(10) + 15_000);
    noteLabel("쉬는 중", min(40));
    noteLabel("자는 중", min(40) + 5000);
    noteLabel("식빵 굽는 중", min(70));
    expect(await recentDoings(min(71))).toBe("- 14:00–14:10 캣휠 달리는 중\n- 14:10–15:10 자는 중\n- 15:10– 식빵 굽는 중(지금)");
  });

  it("방금까지 하던 일: 이어진 상태만 — 막 바뀐 몇 초짜리 걷기·한순간의 일이 아니라 그 앞에 하던 것", async () => {
    const { noteLabel, noteMoment, lastDoing } = await fresh();
    noteLabel("창밖 새 구경", min(0));
    expect(lastDoing(min(5))).toBe("창밖 새 구경");
    noteMoment("직접 고름: 마당으로 가기", min(5));
    noteLabel("걷는 중", min(5));
    expect(lastDoing(min(5) + 3000)).toBe("창밖 새 구경");
  });

  it("날기(몇 초짜리)도 한 줄: 탈것·상황. 같은 상황이 1분 안에 이어지면 그 줄에 탈것을 더하고 센다", async () => {
    const { noteFly, noteLabel, recentDoings, lastDoing } = await fresh();
    noteLabel("창밖 새 구경", min(0));
    noteFly("chute", "down", min(1));
    noteFly("balloons", "back", min(2));
    noteFly("wings", "back", min(2) + 20_000);
    noteFly("balloons", "back", min(2) + 50_000); // 탄 것은 겹치지 않게, 횟수만
    noteFly("magic", "up", min(3));
    noteFly("jet", "up", min(5)); // 1분 넘게 지나 새 줄
    noteFly("chute", "sideways", min(6)); // 모르는 상황은 안 남긴다
    expect(await recentDoings(min(6))).toBe([
      "- 14:00– 창밖 새 구경(지금)",
      "- 14:01 날기: 높은 데서 떨어지다 펴고 내려옴(낙하산)",
      "- 14:02 날기: 세게 던져졌다가 날아 돌아옴(풍선·날개) 3번",
      "- 14:03 날기: 못 닿는 높은 창 위로 날아 오름(마법)",
      "- 14:05 날기: 못 닿는 높은 창 위로 날아 오름(제트팩)",
    ].join("\n"));
    noteLabel("걷는 중", min(7));
    expect(lastDoing(min(7) + 3000)).toBe("창밖 새 구경"); // 날기는 '하던 일'이 아니다
  });

  it("맥에서 난 날기 줄은 맞추는 설정(neko_flights)을 거쳐 폰의 최근 한 일에 '맥에서'로 — 6시간 넘은 것은 빠진다", async () => {
    const mac = await fresh();
    mac.noteFly("chute", "down", min(-400)); // 6시간 40분 전
    mac.noteFly("balloons", "back", min(1));
    mac.noteFly("wings", "back", min(1) + 20_000);
    const shared = JSON.parse(h.settings.get("neko_flights")!);
    expect(shared.lines.map((l: { label: string }) => l.label)).toEqual(["날기: 세게 던져졌다가 날아 돌아옴(풍선·날개) 2번"]); // 6시간 넘은 줄은 안 싣는다
    expect(await mac.recentDoings(min(2))).not.toContain("맥에서"); // 맥은 제 기록 그대로

    h.kv.delete("neko_self_log"); // 다른 기기(폰): 제 기록은 없다
    h.settings.set("neko_flights", JSON.stringify({ lines: [{ at: min(-400), label: "날기: 높은 데서 떨어지다 펴고 내려옴(낙하산)" }, ...shared.lines, { at: min(1), label: "날기 아닌 줄" }, { label: "날기: 시각 없음" }] }));
    const phone = await fresh(true);
    expect(await phone.recentDoings(min(2))).toBe("- 14:01 맥에서 날기: 세게 던져졌다가 날아 돌아옴(풍선·날개) 2번");
  });

  it("폰 neko.self: 날기는 맥에서만 저절로 — 폰에서는 안 난다", async () => {
    const { selfStateText } = await fresh(true);
    const line = (await selfStateText(min(1))).split("\n").find((l) => l.startsWith("저절로 하는 것:"));
    expect(line).toBe("저절로 하는 것: 날기 — 맥에서는 높은 데서 떨어질 때, 세게 던져졌을 때, 마당에서 못 닿는 높은 창 위로 갈 때 탈것(낙하산·날개·제트팩·풍선·마법·털실 줄 타기·로켓 부츠·비눗방울·별·종이비행기) 하나를 펴고 난다. 폰에서는 안 난다. neko.act 로는 못 한다");
  });

  it("neko.self: 저절로 하는 것(날기)은 사실만 한 줄 — 언제·탈것. neko.act 의 할 수 있는 행동엔 없다", async () => {
    const { selfStateText } = await fresh();
    const text = await selfStateText(min(1));
    const line = text.split("\n").find((l) => l.startsWith("저절로 하는 것:"));
    expect(line).toBe("저절로 하는 것: 날기 — 높은 데서 떨어질 때, 세게 던져졌을 때, 마당에서 못 닿는 높은 창 위로 갈 때 탈것(낙하산·날개·제트팩·풍선·마법·털실 줄 타기·로켓 부츠·비눗방울·별·종이비행기) 하나를 펴고 난다. neko.act 로는 못 한다");
    const { actOptions, actOptionsText } = await import("./nekoAct");
    expect(actOptions().map((o) => o.key as string)).not.toContain("fly");
    expect(actOptionsText()).not.toMatch(/날기|낙하산|제트팩/);
  });

  it("산책 기록과 꿈 노트를 시각 순으로 이어 붙이고, 6시간 넘은 것은 뺀다", async () => {
    const { recentDoings } = await fresh();
    h.settings.set("neko_walk", JSON.stringify({ home: null, onMap: false, places: [], path: [[0, 0, min(-60)], [0, 0, min(-30)]], done: true }));
    h.notes = [
      { at: new Date(min(-400)).toISOString(), kind: "dream", text: "오래된 꿈" },
      { at: new Date(min(-20)).toISOString(), kind: "dream", text: "소파가 구름이 되는 꿈" },
      { at: new Date(min(-10)).toISOString(), kind: "wonder", text: "궁금" },
    ];
    expect(await recentDoings(min(0))).toBe("- 13:00–13:30 산책\n- 13:40 꿈: 소파가 구름이 되는 꿈");
  });
});

describe("산책 중 neko.self", () => {
  /** 자리 설정이 어디든(마당·방·거실, 폰의 inYard) 산책 중이면 '있는 곳'은 자리가 아니라 나가 있다는 사실 */
  const lineOf = (text: string, head: string) => text.split("\n").find((l) => l.startsWith(head));
  it("있는 곳은 방·거실·마당이 아니라 산책 나가 있음이고, 묵은 '지금' 줄과 (지금) 표시가 없다. 산책이 아니면 지금과 똑같다", async () => {
    const { noteLabel, selfStateText, useNekoStore } = await fresh();
    const { setGone } = await import("./presence");
    noteLabel("음악 듣는 중", min(-60));
    for (const [placement, inYard] of [["sidebar", false], ["dock", false], ["screen", false], ["dock", true], ["screen", true]] as const) {
      useNekoStore.setState({ inYard, stage: { ...useNekoStore.getState().stage, placement } });
      setGone(false);
      const here = await selfStateText(min(0));
      expect(lineOf(here, "있는 곳:")).toBe(`있는 곳: ${inYard || placement === "screen" ? "마당" : placement === "dock" ? "거실" : "방"}`);
      expect(lineOf(here, "지금:")).toBe("지금: 음악 듣는 중");
      expect(lineOf(here, "상태:")).toBe("상태: 깨어 있음");
      expect(here).toContain("- 13:00– 음악 듣는 중(지금)");
      setGone(true);
      const away = await selfStateText(min(0));
      expect(lineOf(away, "있는 곳:"), `${placement}/${inYard}`).toBe("있는 곳: 산책 나가 있어서 방·거실·마당 어디에도 없음");
      expect(lineOf(away, "상태:")).toBe("상태: 산책 중");
      expect(lineOf(away, "지금:")).toBeUndefined();
      expect(away).not.toContain("(지금)");
      expect(away).toContain("지금 할 수 있는 행동(neko.act): 없음(산책 나가 있어서 못 해)");
    }
  });

  it("다른 기기가 앞이라 그 기기가 '깨어 있음'을 적어 둬도 이 기기가 나가 있으면 산책 중", async () => {
    const { selfStateText } = await fresh();
    const { resetPresence, setGone, usedAtNow } = await import("./presence");
    resetPresence("mac", { state: "awake", at: Date.now(), used: usedAtNow() + 60_000, device: "phone" });
    setGone(true);
    const text = await selfStateText(min(0));
    expect(lineOf(text, "상태:")).toBe("상태: 산책 중");
    expect(lineOf(text, "있는 곳:")).toContain("산책 나가 있어서");
  });

  it("폰도 같다 — 맥이 마당이라 inYard 여도, 폰이 걷거나 맥이 걷는 중이면 마당에 있다고 안 한다", async () => {
    const { noteLabel, selfStateText, useNekoStore } = await fresh(true);
    const { setGone } = await import("./presence");
    noteLabel("창밖 새 구경", min(-60));
    useNekoStore.setState({ inYard: true });
    expect(lineOf(await selfStateText(min(0)), "있는 곳:")).toBe("있는 곳: 마당");
    setGone(true);
    const text = await selfStateText(min(0));
    expect(lineOf(text, "있는 곳:")).toBe("있는 곳: 산책 나가 있어서 방·거실·마당 어디에도 없음");
    expect(lineOf(text, "지금:")).toBeUndefined();
  });

  it("최근 한 일: 묵은 활동은 지금이 아니라 나가기 전에 하던 일 — 이 기기가 나갔으면 나간 시각까지, 다른 기기가 나갔으면 끝 시각 없이", async () => {
    const { noteLabel, recentDoings } = await fresh();
    const { setGone } = await import("./presence");
    noteLabel("음악 듣는 중", min(-60));
    h.settings.set("neko_walk", JSON.stringify({ home: null, onMap: false, places: [], path: [[0, 0, min(-30)], [0, 0, min(30)]], done: false }));
    expect(await recentDoings(min(0))).toBe("- 13:00– 음악 듣는 중(지금)\n- 13:30– 산책(아직 다녀오는 중)");
    setGone(true);
    expect(await recentDoings(min(0))).toBe("- 13:00–13:30 음악 듣는 중\n- 13:30– 산책(아직 다녀오는 중)");
    h.settings.clear(); // 이 기기엔 산책 기록이 없다 — 다른 기기가 걷는 중
    expect(await recentDoings(min(0))).toBe("- 13:00 음악 듣는 중");
  });
});

describe("neko.self 결과", () => {
  it("모습(털 색 포함)·자리·지금 하는 일·최근 기록을 사람이 읽는 말로, 게이지는 싣지 않는다", async () => {
    const { noteLabel, selfStateText, useNekoStore } = await fresh();
    useNekoStore.setState({ appearance: { ...useNekoStore.getState().appearance, coat: "cheese", patterns: ["tabby"], eye: "green", ear: "fold", tail: "bob", legs: "short" } });
    useNekoStore.setState({ stage: { ...useNekoStore.getState().stage, placement: "dock" } });
    noteLabel("캣휠 달리는 중", min(0));
    const text = await selfStateText(min(1));
    expect(text).toContain("모습: 치즈 · 줄무늬 · 연두 눈");
    expect(text).toContain("접힌 귀 · 짧은 꼬리 · 짧은 다리");
    expect(text).toMatch(/^모습: .* · 색값: 몸 #eeb06c, 줄 #c46e2c, 눈 #c1dc62, 눈동자 #141216$/m);
    expect(text).toContain("있는 곳: 거실");
    expect(text).toContain("지금: 캣휠 달리는 중");
    expect(text).toContain("상태: 깨어 있음");
    expect(text).not.toMatch(/게이지|배고픔|심심함/);
    expect(text).toContain("- 14:00– 캣휠 달리는 중(지금)");
    // 직접 고를 수 있는 행동(neko.act) — 무대(감독)가 없으면 왜 못 하는지
    expect(text).toContain("지금 할 수 있는 행동(neko.act): 없음(지금은 무대에 없어서 못 해)");
  });

  it("지금 기분을 한 줄 재료로(뜻만, 게이지 수치 없이)", async () => {
    const { selfStateText } = await fresh();
    expect(await selfStateText(min(1))).toContain("기분: 평소");
    (await import("./devTools")).useDevTools.setState({ forceFeeling: "sulky" });
    const text = await selfStateText(min(1));
    expect(text).toContain("기분: 삐짐");
    expect(text).not.toMatch(/sulky|자신감|\d+\/100 기분/);
  });

  it("성격은 털어놓은 것까지만 내용이 보이고, 아직 말 안 한 비밀은 수만(docs/neko-heart.md §4)", async () => {
    const { selfStateText } = await fresh();
    const tr = (id: string, kind: string, text: string, extra = {}) => ({ id, kind, text, since: "2026-11-20", at: "2026-11-22", n: 2, ...extra });
    h.settings.set("neko_heart", JSON.stringify({ traits: [tr("a", "like", "창가 햇볕"), tr("s", "secret", "몰래 하는 것"), tr("k", "secret", "털어놓은 것", { told: "2026-11-23" })] }));
    const text = await selfStateText(min(1));
    expect(text).toContain("창가 햇볕");
    expect(text).toContain("털어놓은 것");
    expect(text).not.toContain("몰래 하는 것");
    expect(text).toContain("아직 말하지 않은 비밀: 1개");
  });

  it("마당(화면 자리)의 대리 엔진이 모르는 칸에 함수를 돌려줘도 행동 줄이 나온다(0.1.32: i.map is not a function 으로 통째 실패)", async () => {
    const { selfStateText } = await fresh();
    const { setActController } = await import("./nekoAct");
    // remoteNeko 대리처럼: 아는 칸만 값, 나머지는 화면 창에 보내는 함수
    setActController(new Proxy({}, { get: (_, k) => (k === "decorCount" ? 0 : k === "towerOk" ? false : () => undefined) }) as never);
    const text = await selfStateText(min(1));
    expect(text).toMatch(/지금 할 수 있는 행동\(neko\.act\): .*\(yarn\)/);
    expect(text).not.toContain("is not a function");
  });

  it("옛 형식·빈 값·이상한 저장 값을 견디고, 한 줄이 실패해도 나머지 줄은 돌려준다", async () => {
    for (const [key, raw] of [["neko_heart2", "[]"], ["neko_heart2", "null"], ["neko_heart2", '"글"'], ["neko_heart2", '{"traits":{"a":1}}'],
      ["neko_heart2", '{"traits":[null,1,"x",{"id":"a"}]}'], ["neko_heart", '{"traits":"옛 값"}'], ["neko_heart2", "{망가짐"]] as const) {
      const { selfStateText } = await fresh();
      h.settings.clear();
      h.settings.set(key, raw);
      const text = await selfStateText(min(1));
      expect(text, raw).toContain("내 속마음:\n- 아직 굳은 것 없음");
      expect(text, raw).toContain("상태: 깨어 있음");
    }
    // 모습 값이 망가져도(다른 기기·옛 버전에서 온 외형) 그 줄만 알 수 없음
    const { selfStateText, useNekoStore } = await fresh();
    useNekoStore.setState({ appearance: { ...useNekoStore.getState().appearance, patterns: "줄무늬" as never } });
    const text = await selfStateText(min(1));
    expect(text).toContain("모습: 알 수 없음");
    expect(text).toContain("있는 곳:");
    expect(text).toContain("지금 할 수 있는 행동(neko.act):");
  });
});
