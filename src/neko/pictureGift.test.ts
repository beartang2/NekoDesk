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

import { IMG_MAX, shapeBounds, validateShape } from "./engine/gift-shape";
import { useNekoGifts } from "./gifts";
import { framePicture, pictureShape, pictureTitle } from "./pictureGift";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

beforeEach(() => {
  store.clear();
  useNekoGifts.setState({ gifts: [], loaded: false });
});

describe("채팅 낙서 선물", () => {
  it("제목: 부탁 말을 떼고 짧게", () => {
    expect(pictureTitle("고양이 우주비행사 그려줘")).toBe("고양이 우주비행사");
    expect(pictureTitle("귀여운 강아지 그림 그려 줘!")).toBe("귀여운 강아지");
    expect(pictureTitle("사과를 좀 그려주세요~")).toBe("사과");
    expect(pictureTitle("네코 그려줄 수 있어?")).toBe("네코");
    expect(pictureTitle("   ")).toBe("낙서 그림");
    expect(pictureTitle("아주아주 긴 이름의 무언가를 열심히 그리는 고양이와 친구들 그려줘").length).toBeLessThanOrEqual(20);
  });

  it("제목: 그린 도구에 네코가 적은 제목이 있으면 그것(마지막 고쳐 달라는 말이 아니라). 길면 줄인다", () => {
    expect(pictureTitle("귀를 좀 더 크게 고쳐 줘", "  창가에서   조는 고양이 ")).toBe("창가에서 조는 고양이");
    expect(pictureTitle("x", "가".repeat(30))).toBe(`${"가".repeat(19)}…`);
    expect(pictureTitle("사과를 좀 그려주세요~", "")).toBe("사과");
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

describe("대화의 그림을 액자로(gift.frame)", () => {
  const PHOTO = "data:image/jpeg;base64,/9j/AAAA", DRAWN = "data:image/png;base64,QUJD", OLD = "data:image/png;base64,T0xE";
  const photo = (name: string, dataUrl = PHOTO) => ({ name, type: "image/jpeg", dataUrl });
  const NOW = new Date(2026, 11, 5, 21);
  beforeEach(() => {
    // jsdom 엔 그림 읽기·캔버스가 없다: 읽으면 바로 다 읽힌 400×300 그림, 굽기는 작은 PNG 로
    vi.stubGlobal("Image", class { onload?: () => void; naturalWidth = 400; naturalHeight = 300; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => {} }) as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(PNG);
  });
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

  it("작은 모델(그림을 못 봄): 액자에 넣되 색은 갈색·흰색, 제목은 날짜", async () => {
    const r = await frame({ title: "지어낸 제목", frame: "pink", mat: "black" }, [{ attachments: [photo("a.jpg")] }], false);
    expect(r.title).toBe("12월 5일");
    expect(r.gift.shape.parts.map((x: { c?: string }) => x.c)).toEqual(["brown", "white"]);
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
