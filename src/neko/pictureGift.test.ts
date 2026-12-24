// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = new Map<string, string>();
// 백엔드(sync::gift_*)처럼 선물 하나씩 DB 배열에 합친다(gifts.test.ts 와 같다)
const dbGifts = (): Record<string, unknown>[] => JSON.parse(store.get("neko_gifts") ?? "[]");
const saveDb = (l: Record<string, unknown>[]) => void store.set("neko_gifts", JSON.stringify(l));
vi.mock("../api/tauri", () => ({
  settingsApi: {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
  },
  giftsApi: {
    add: vi.fn(async (g: { id: string }) => saveDb([...dbGifts().filter((x) => x.id !== g.id), g])),
    patch: vi.fn(async () => true),
    remove: vi.fn(async (ids: string[]) => saveDb(dbGifts().filter((x) => !ids.includes(x.id as string)))),
  },
}));

// 이름 짓기(네코 생각하기)와 그림을 받는 서버인지 — 실제 모델은 안 부른다
const mind = vi.hoisted(() => ({ think: vi.fn(), blocked: false }));
vi.mock("../agent/mind/neko-mind", () => ({ think: mind.think }));
vi.mock("../lib/image/imageBlock", () => ({ imagesBlocked: () => mind.blocked }));

import { IMG_MAX, shapeBounds, validateShape } from "./engine/gift-shape";
import { useNekoGifts } from "./gifts";
import { addPictureGift, drawnHow, framePicture, PICTURE_BUDGET, pictureShape, pictureTitle, shrinkPicture } from "./pictureGift";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

beforeEach(() => {
  store.clear();
  useNekoGifts.setState({ gifts: [], loaded: false });
  mind.think.mockReset();
  mind.blocked = false;
});

/** jsdom 엔 그림 읽기·캔버스가 없다: 읽으면 바로 다 읽힌 400×300 그림, 굽기는 작은 PNG 로 */
function stubCanvas() {
  vi.stubGlobal("Image", class { onload?: () => void; naturalWidth = 400; naturalHeight = 300; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => {} }) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(PNG);
}

describe("채팅 낙서 선물", () => {
  it("제목: 네코가 적은 제목을 한 줄로, 길면 줄인다. 없으면 빈 값", () => {
    expect(pictureTitle("  창가에서   조는 고양이 ")).toBe("창가에서 조는 고양이");
    expect(pictureTitle("가".repeat(30))).toBe(`${"가".repeat(19)}…`);
    expect(pictureTitle("   ")).toBe("");
    expect(pictureTitle(undefined)).toBe("");
  });

  it("액자 모양: 비율에 맞춘 액자·매트 + 그림 칸, 세로 그림은 세로 액자", () => {
    const wide = pictureShape(PNG, 256, 128), tall = pictureShape(PNG, 128, 256);
    expect(wide.img).toMatchObject({ w: 18, h: 9, src: PNG });
    expect(tall.img).toMatchObject({ w: 9, h: 18 });
    const frame = tall.parts[0] as { w: number; h: number };
    expect(frame.h).toBeGreaterThan(frame.w);
    expect(shapeBounds(wide).top).toBeLessThan(0);
    expect(wide.parts).toHaveLength(2);
  });

  it("그림 칸은 검사를 통과한 data URL 만(다른 주소·너무 긴 것·스크립트는 버린다)", () => {
    const base = { parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 20, rad: 1, rot: 0, c: "brown" }] };
    expect(validateShape({ ...base, img: { x: 0, y: -10, w: 10, h: 10, src: PNG } }).img?.src).toBe(PNG);
    for (const src of ["https://example.com/a.png", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${"A".repeat(IMG_MAX)}`, 3]) {
      expect(validateShape({ ...base, img: { x: 0, y: -10, w: 10, h: 10, src } }).img).toBeUndefined();
    }
  });

  it("선물함에 넣고 저장·다시 불러와도 그림이 남는다(작은 액자)", async () => {
    useNekoGifts.getState().add({ id: "pic-1", title: "사과", body: "", shape: pictureShape(PNG, 1, 1), size: "small", frame: true });
    await new Promise((r) => setTimeout(r, 0));
    const saved = JSON.parse(store.get("neko_gifts") ?? "[]");
    expect(saved[0].shape.img.src).toBe(PNG);
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    const g = useNekoGifts.getState().gifts[0];
    expect(g).toMatchObject({ id: "pic-1", size: "small", frame: true });
    expect(g.shape.img?.src).toBe(PNG);
    useNekoGifts.getState().place("pic-1", "auto", "sidebar"); // 걸기: 다른 액자와 같게 벽에
    expect(useNekoGifts.getState().gifts[0].placed).toMatchObject({ surface: "wall", at: "sidebar" });
  });
});

describe("그림 줄이기(shrinkPicture) — 사진첩 폴라로이드는 선명하게", () => {
  const JPG = "data:image/jpeg;base64,/9j/4AAQ";
  const big = (n: number) => `data:image/png;base64,${"A".repeat(n)}`;
  /** 굽기를 흉내: PNG 는 sizes 가 가리키는 길이로(큰 것부터 차례로), JPEG 는 화질별 길이로 */
  function stubBake(png: number[], jpeg: Record<string, number> = {}) {
    const calls: { type: string; q?: number; w: number }[] = [], fills: string[] = [];
    vi.stubGlobal("Image", class { onload?: () => void; naturalWidth = 400; naturalHeight = 300; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return new Proxy({} as Record<string, unknown>, { get: () => () => {}, set: (t, k: string, v) => { if (k === "fillStyle") fills.push(String(v)); t[k] = v; return true; } }) as never;
    });
    let nth = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string, q?: number) {
      calls.push({ type: type ?? "", q, w: this.width });
      if (type === "image/jpeg") return `data:image/jpeg;base64,${"J".repeat(jpeg[String(q)] ?? 999_999)}`;
      return big(png[Math.min(nth++, png.length - 1)]);
    });
    return { calls, fills };
  }
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("사진(opaque): PNG 가 예산 안이면 그대로 PNG — 크기도 줄이지 않는다(긴 변 256)", async () => {
    const { calls } = stubBake([PICTURE_BUDGET - 200]);
    const r = await shrinkPicture(PNG, { opaque: true });
    expect(r.url.startsWith("data:image/png")).toBe(true);
    expect([r.w, r.h]).toEqual([256, 192]);
    expect(calls).toHaveLength(1);
  });

  it("사진(opaque): PNG 가 예산을 넘으면 크기를 줄이기 전에 같은 크기에서 JPEG 를 화질 높은 쪽부터 굽는다", async () => {
    const { calls, fills } = stubBake([PICTURE_BUDGET + 5000, PICTURE_BUDGET + 5000], { "0.92": PICTURE_BUDGET + 1, "0.85": PICTURE_BUDGET - 1000 });
    const r = await shrinkPicture(PNG, { opaque: true });
    expect(r.url.startsWith("data:image/jpeg")).toBe(true);
    expect([r.w, r.h]).toEqual([256, 192]); // 크기는 그대로(흐려지지 않는다)
    expect(calls.map((c) => c.type)).toEqual(["image/png", "image/jpeg", "image/jpeg"]);
    expect(calls.filter((c) => c.type === "image/jpeg").map((c) => c.q)).toEqual([0.92, 0.85]);
    expect(calls.every((c) => c.w === 256)).toBe(true);
    expect(fills).toContain("#fff"); // JPEG 엔 알파가 없다 — 흰 바탕을 먼저
  });

  it("사진(opaque): JPEG 도 다 예산을 넘으면 그제야 한 단계 작은 크기로", async () => {
    const { calls } = stubBake([PICTURE_BUDGET + 5000, PICTURE_BUDGET + 5000], { "0.92": PICTURE_BUDGET + 1, "0.85": PICTURE_BUDGET + 1, "0.78": PICTURE_BUDGET + 1 });
    const r = await shrinkPicture(PNG, { opaque: true });
    expect(r.w).toBeLessThan(256); // 224 단계에서 다시
    expect(calls.filter((c) => c.w === 256 && c.type === "image/jpeg")).toHaveLength(3);
  });

  it("투명한 곳이 있는 그림(채팅 낙서)은 JPEG 로 안 굽는다(알파를 잃는다) — 예전처럼 PNG 로만 줄인다", async () => {
    const { calls, fills } = stubBake([PICTURE_BUDGET + 5000, PICTURE_BUDGET - 10]);
    const r = await shrinkPicture(PNG);
    expect(r.url.startsWith("data:image/png")).toBe(true);
    expect(calls.some((c) => c.type === "image/jpeg")).toBe(false);
    expect(fills).not.toContain("#fff"); // 투명한 곳은 투명 그대로
    expect(r.w).toBeLessThan(256);
  });

  it("JPEG 사진은 선물 모양의 그림 검사를 통과한다(gift-shape IMG_SRC 가 jpeg 를 받는다)", () => {
    const shape = validateShape({ parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 20, rad: 1, rot: 0, c: "white" }], img: { x: 0, y: -10, w: 10, h: 10, src: JPG } });
    expect(shape.img?.src).toBe(JPG);
  });
});

describe("채팅 그림 '선물함에 넣기' 이름(네코가 짓는다)", () => {
  const SRC = "data:image/png;base64,TkFNRQ==";
  beforeEach(stubCanvas);
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  /** think 에 간 것을 한 덩어리 글로(채팅 말이 섞였는지 본다) */
  const sent = () => JSON.stringify(mind.think.mock.calls[0]);

  it("네코가 적은 제목이 있으면 모델을 안 부르고 그것", async () => {
    expect((await addPictureGift(SRC, { title: " 별 보는 밤 " })).title).toBe("별 보는 밤");
    expect(mind.think).not.toHaveBeenCalled();
  });

  it("없으면 네코가 그림을 보고 짓는다 — 재료는 줄인 그림, 그린 코드·채팅 말은 안 간다", async () => {
    mind.think.mockResolvedValue({ pick: "  달빛 정원 ", why: "" });
    const r = await addPictureGift(SRC, { how: "draw_moon()" });
    expect(r).toMatchObject({ added: true, title: "달빛 정원" });
    expect(useNekoGifts.getState().gifts[0].title).toBe("달빛 정원");
    const [ask, material, , , , image] = mind.think.mock.calls[0];
    expect(image).toBe(PNG); // 선물함에 넣을 크기로 줄인 그림
    expect(material).toEqual([]);
    expect(ask).not.toMatch(/예|처럼|같은/); // 예시 이름·문장 없이 재료만
  });

  it("그림을 못 받는 서버면 그린 코드를 재료로(그림은 안 보낸다)", async () => {
    mind.blocked = true;
    mind.think.mockResolvedValue({ pick: "동그라미 세 개", why: "" });
    expect((await addPictureGift(SRC, { how: "circle(1)\ncircle(2)" })).title).toBe("동그라미 세 개");
    expect(mind.think.mock.calls[0][5]).toBeUndefined();
    expect(sent()).toContain("circle(1)");
  });

  it("실패·시간 초과(null)·빈 이름이면 '낙서 그림' — 채팅 말로 돌아가지 않는다", async () => {
    mind.think.mockResolvedValue(null);
    expect((await addPictureGift(SRC)).title).toBe("낙서 그림");
    mind.think.mockResolvedValue({ pick: "   ", why: "" });
    expect((await addPictureGift("data:image/png;base64,Qg==")).title).toBe("낙서 그림");
  });

  it("그림도 코드도 못 주면 모델을 안 부르고 '낙서 그림'", async () => {
    mind.blocked = true;
    expect((await addPictureGift(SRC, { how: "  " })).title).toBe("낙서 그림");
    expect(mind.think).not.toHaveBeenCalled();
  });

  it("이미 넣은 그림은 이름을 다시 짓지 않는다", async () => {
    mind.think.mockResolvedValue({ pick: "첫 이름", why: "" });
    await addPictureGift(SRC);
    expect(await addPictureGift(SRC)).toMatchObject({ added: false, title: "첫 이름" });
    expect(mind.think).toHaveBeenCalledTimes(1);
  });

  it("그린 코드 찾기: 지금 대화는 그림으로, 다시 연 대화는 '[이미지 생성됨]' 스텝 차례로(기사 그림은 빼고)", () => {
    const live = [
      { tool: "web.search", params: { query: "q" }, summary: "결과" },
      { tool: "code.exec", params: { code: "a()" }, summary: "ok\n[이미지 생성됨]", imageDataUrl: "A" },
      { tool: "image.generate", params: { prompt: "moon" }, summary: "[이미지 생성됨]", imageDataUrl: "B" },
    ];
    expect(drawnHow(live, 0, "B")).toBe("moon");
    const reopened = [{ tool: "news.figure", params: { code: "x" }, summary: "[이미지 생성됨]" }, ...live.map(({ imageDataUrl: _i, ...s }) => s)];
    expect(drawnHow(reopened, 0, "A")).toBe("a()");
    expect(drawnHow(reopened, 1, "B")).toBe("moon");
    expect(drawnHow(undefined, 0, "A")).toBe("");
  });
});

describe("대화의 그림을 액자로(gift.frame)", () => {
  const PHOTO = "data:image/jpeg;base64,/9j/AAAA", DRAWN = "data:image/png;base64,QUJD", OLD = "data:image/png;base64,T0xE";
  const photo = (name: string, dataUrl = PHOTO) => ({ name, type: "image/jpeg", dataUrl });
  const NOW = new Date(2026, 11, 5, 21);
  beforeEach(stubCanvas);
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const frame = async (p: Record<string, unknown>, msgs: Parameters<typeof framePicture>[1], see = true) => {
    const r = await framePicture(p, msgs, see, NOW);
    const gifts = useNekoGifts.getState().gifts;
    return { ...r, gift: gifts[gifts.length - 1] };
  };

  it("고르는 차례: 이번 메시지의 사진 → 쓰는 중인 답에서 방금 그린 그림 → 이름으로 고른 옛 사진", async () => {
    const r = await frame({ title: "바다 사진", frame: "blue", mat: "white" }, [{ images: [OLD] }, { attachments: [photo("바다.jpg")] }]);
    expect(r).toMatchObject({ title: "바다 사진", added: true });
    expect(r.gift.body).toBe("채팅에서 받은 사진");
    expect(r.gift.shape.parts.map((x: { c?: string }) => x.c)).toEqual(["blue", "white"]);

    const drawn = await frame({}, [{ attachments: [photo("바다.jpg")] }, { steps: [{}, { imageDataUrl: DRAWN }] }]);
    expect(drawn.gift.body).toBe("채팅에서 같이 그린 낙서");

    // 이름은 자모 분리·공백이 달라도 맞는다
    const named = await frame({ filename: "고양이  사진.jpg".normalize("NFD") }, [{ attachments: [photo("고양이 사진.jpg", "data:image/jpeg;base64,Q0FU")] }, { images: [OLD] }]);
    expect(named.added).toBe(true);
  });

  it("작은 모델(그림을 못 봄): 액자에 넣되 색은 갈색·흰색, 사진 제목은 날짜", async () => {
    const r = await frame({ title: "지어낸 제목", frame: "pink", mat: "black" }, [{ attachments: [photo("a.jpg")] }], false);
    expect(r.title).toBe("12월 5일");
    expect(r.gift.shape.parts.map((x: { c?: string }) => x.c)).toEqual(["brown", "white"]);
  });

  it("네코가 그린 그림은 그린 네코가 넘긴 제목(작은 모델도) — 이름 짓기 모델은 안 부른다, 없으면 날짜", async () => {
    expect((await frame({ title: "  구름 위 집 " }, [{ steps: [{ imageDataUrl: DRAWN }] }], false)).title).toBe("구름 위 집");
    expect((await frame({}, [{ images: ["data:image/png;base64,T0xEMg=="] }], false)).title).toBe("12월 5일");
    expect(mind.think).not.toHaveBeenCalled();
  });

  it("모르는 색은 기본으로. 이미 넣은 그림은 다시 안 넣고 그 제목을 알린다", async () => {
    const first = await frame({ title: "첫 이름", frame: "rainbow" }, [{ attachments: [photo("a.jpg")] }]);
    expect(first.gift.shape.parts[0].c).toBe("brown");
    expect(await framePicture({ title: "새 이름" }, [{ attachments: [photo("a.jpg")] }], true, NOW)).toEqual({ title: "첫 이름", added: false });
    expect(useNekoGifts.getState().gifts).toHaveLength(1);
  });

  it("못 고르면 되묻게 오류 — 그림 바이트는 오류 글에 없다", async () => {
    const two = [{ attachments: [photo("a.jpg"), photo("b.jpg", "data:image/jpeg;base64,Qg==")] }];
    await expect(framePicture({}, two, true)).rejects.toThrow("그림이 2장이야 — 어느 것인지 사용자에게 물어보고 n(1~2)으로 골라");
    await expect(framePicture({ n: 3 }, two, true)).rejects.toThrow("n 은 1~2 사이로");
    expect((await framePicture({ n: 2 }, two, true)).added).toBe(true);
    await expect(framePicture({}, [{ images: [""] }], true)).rejects.toThrow("대화에 액자에 넣을 그림이 없어");
    const miss = await framePicture({ filename: "없는.png" }, two, true).catch((e: Error) => e.message);
    expect(miss).toBe('그 이름의 사진이 대화에 없어: "없는.png". 대화에 있는 사진: a.jpg, b.jpg');
    expect(miss).not.toContain("data:");
  });
});
