import { GIFT_PALETTE, primeShapeImage, validateShape, IMG_MAX, type GiftShape } from "./engine/gift-shape";
import { useNekoGifts } from "./gifts";
import { think } from "../agent/mind/neko-mind";
import { imagesBlocked } from "../lib/image/imageBlock";

/**
 * 채팅 낙서를 선물함에(채팅 그림 아래 '선물함에 넣기'). 코드 실행 + neko_draw 로 그린 PNG(data URL)를 작게 줄여(긴 변 256px,
 * 투명 배경 그대로) 나무 액자에 넣고 small 액자 선물로 넣는다. 걸기·놓기·버리기·올려다보기는 네코 그림 액자와 같다.
 *
 * 그림은 선물 모양의 img(gift-shape.js)라 선물함 칸·방·거실·마당·입에 물기 모두 같은 drawShape 로 그린다.
 * 선물 하나가 통째로 저장·동기화(neko-sync gift_add)되니 수십 KB 로 묶는다 — 넘치면 더 작게 줄인다.
 */

/** 긴 변(px)을 이 순서로 줄여 보며 BUDGET 안에 들면 쓴다 */
const SIDES = [256, 224, 192, 160, 128, 96] as const;
/** 투명한 곳이 없는 사진(opaque)이 PNG 로 예산을 넘을 때 같은 크기에서 JPEG 로 굽는 화질(높은 쪽부터) — 크기를 줄이지 않고 선명하게 둔다 */
const JPEG_Q = [0.92, 0.85, 0.78] as const;
/** data URL 길이 상한(약 45KB). 선물 100개 중 그림이 몇 개 섞여도 저장 키가 수 MB 를 넘지 않게 */
export const PICTURE_BUDGET = Math.min(60_000, IMG_MAX);
/** 그림이 들어갈 안쪽의 긴 변(칸). 매트는 +4, 나무 액자는 +8 — neko-drawing 의 액자(26×22)와 같은 두께 */
const INNER = 18;
const MIN_SIDE = 8;

/** 액자·속지(매트)로 고를 수 있는 색: 선물 팔레트의 기본 색 이름(gift.frame 의 enum) */
export const FRAME_COLORS = Object.keys(GIFT_PALETTE);
/** 고르지 않았거나(작은 모델) 모르는 색일 때 */
export const FRAME_DEFAULT = { frame: "brown", mat: "white" } as const;

/** 낙서의 가로세로 비율에 맞춘 액자 + 매트 + 그림. 바닥 y = 0, 가운데 x = 0. 색은 FRAME_COLORS 안에서(아니면 기본) */
export function pictureShape(src: string, w: number, h: number, frame: string = FRAME_DEFAULT.frame, mat: string = FRAME_DEFAULT.mat): GiftShape {
  const a = w > 0 && h > 0 ? w / h : 1;
  const iw = Math.max(MIN_SIDE, a >= 1 ? INNER : INNER * a), ih = Math.max(MIN_SIDE, a >= 1 ? INNER / a : INNER);
  const fw = iw + 8, fh = ih + 8, cy = -fh / 2;
  return validateShape({
    v: 1,
    parts: [
      { t: "rrect", x: 0, y: cy, w: fw, h: fh, rad: 1.2, rot: 0, c: FRAME_COLORS.includes(frame) ? frame : FRAME_DEFAULT.frame },
      { t: "rrect", x: 0, y: cy, w: iw + 4, h: ih + 4, rad: 0.4, rot: 0, c: FRAME_COLORS.includes(mat) ? mat : FRAME_DEFAULT.mat },
    ],
    img: { x: 0, y: cy, w: iw, h: ih, src },
  });
}

const cut = (t: string) => (t.length > 20 ? `${t.slice(0, 19)}…` : t);

/** 네코가 적은 제목을 한 줄·20자 안으로. 없으면 "" */
export const pictureTitle = (title: unknown): string => (typeof title === "string" ? cut(title.replace(/\s+/g, " ").trim()) : "");

/**
 * 답의 i 번째 그림(src)을 그린 도구가 받은 것: code.exec 의 코드, image.generate 의 묘사. 지금 대화는 그림으로 찾고, 다시 연 대화는
 * 그림 칸이 저장에서 빠져 '[이미지 생성됨]' 요약이 붙은 스텝을 차례로 센다. ponytail: 요약이 길어 저장에서 잘린 스텝은 못 세어 차례가
 * 밀릴 수 있다 — 그때는 다른 그림의 코드가 간다(이름만 어긋난다)
 */
export function drawnHow(steps: { tool: string; params?: Record<string, unknown>; summary?: string; imageDataUrl?: string }[] | undefined, i: number, src: string): string {
  const drawn = (steps ?? []).filter((s) => s.tool !== "news.figure" && (s.imageDataUrl || s.summary?.includes("[이미지 생성됨]")));
  const s = drawn.find((x) => x.imageDataUrl === src) ?? drawn[i];
  const v = s?.params?.code ?? s?.params?.prompt;
  return typeof v === "string" ? v : "";
}

/** 이름을 못 지었을 때(모델이 안 되거나 시간이 넘음·볼 것이 없음) */
export const PICTURE_FALLBACK = "낙서 그림";
/** 이름 짓기에 주는 그린 코드의 상한(글자) */
const HOW_MAX = 4000;

/**
 * 제목 없는 채팅 그림의 이름을 네코가 짓는다(사용자 2026-12-14 — 채팅 말이 이름이 되면 안 된다). 재료는 그림 자체(image — 모델이
 * 그림을 받으면), 아니면 그 그림을 그린 코드(how). 사용자 말은 싣지 않는다(베껴 쓴다). 안 되면 PICTURE_FALLBACK
 */
export async function namePicture(image: string, how = ""): Promise<string> {
  const see = !imagesBlocked();
  const code = how.trim().slice(0, HOW_MAX);
  if (!see && !code) return PICTURE_FALLBACK;
  const t = await think(
    "채팅에서 그린 그림을 선물함에 넣는다. 이 그림의 짧은 이름 하나(20자 안)",
    see ? [] : [`## 이 그림을 그릴 때 쓴 코드·묘사\n${code}`],
    undefined, undefined, undefined,
    see ? image : undefined,
  );
  return pictureTitle(t?.pick) || PICTURE_FALLBACK;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => fail(new Error("그림을 못 읽었어"));
    im.src = src;
  });
}

/**
 * 긴 변을 SIDES 순서로 줄여 PNG data URL 이 PICTURE_BUDGET 안에 들 때까지. 원래 더 작으면 키우지 않는다.
 * opaque(사진첩 폴라로이드 — 배경까지 꽉 찬 사진, 사용자 2026-12-17 '엄청 흐리다'): 같은 크기에서 PNG 가 예산을 넘으면 크기를 줄이기 전에 JPEG(JPEG_Q 순)로
 * 먼저 굽는다. gift-shape 의 그림 검증(IMG_SRC)이 jpeg 를 받는다. 투명한 곳이 있는 그림(채팅 낙서)에는 쓰지 않는다
 */
export async function shrinkPicture(src: string, opts: { opaque?: boolean } = {}): Promise<{ url: string; w: number; h: number; canvas: HTMLCanvasElement }> {
  const im = await loadImage(src);
  const W = im.naturalWidth, H = im.naturalHeight;
  if (!W || !H) throw new Error("빈 그림이야");
  let out: { url: string; w: number; h: number; canvas: HTMLCanvasElement } | null = null;
  for (const side of SIDES) {
    const k = Math.min(1, side / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    if (out && w === out.w) continue; // 원래 작은 그림: 같은 크기면 다시 안 굽는다
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("캔버스를 못 만들었어");
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    if (opts.opaque) { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); } // JPEG 엔 알파가 없다
    g.drawImage(im, 0, 0, w, h); // 투명한 곳은 투명 그대로(PNG)
    out = { url: canvas.toDataURL("image/png"), w, h, canvas };
    if (out.url.length <= PICTURE_BUDGET) return out;
    if (opts.opaque) {
      for (const q of JPEG_Q) {
        const jpg = canvas.toDataURL("image/jpeg", q);
        if (jpg.startsWith("data:image/jpeg") && jpg.length <= PICTURE_BUDGET) return { url: jpg, w, h, canvas };
      }
    }
  }
  if (!out || out.url.length > IMG_MAX) throw new Error("그림이 너무 커서 못 넣었어");
  return out;
}

/** 같은 그림을 두 번 눌러도 하나만(원본 data URL 해시로 id) */
function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 7) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); // 7자마다: 큰 그림도 빠르게
  return `pic-${(h >>> 0).toString(36)}-${s.length.toString(36)}`;
}

/**
 * 채팅 낙서(src = data URL)를 액자에 넣어 선물함에. title = 그린 도구에 네코가 적은 제목 — 없으면 네코가 짓는다(namePicture,
 * how = 그 그림을 그린 코드). frame·mat·body = 액자·속지 색과 설명(gift.frame — 없으면 갈색·흰색, 낙서 설명).
 * 이미 넣은 그림이면 다시 넣지 않고(제목도 그대로) { added: false } 를 돌려준다
 */
export async function addPictureGift(
  src: string, o: { title?: string; how?: string; frame?: string; mat?: string; body?: string } = {},
): Promise<{ id: string; added: boolean; title: string }> {
  const id = hashId(src);
  const had = useNekoGifts.getState().gifts.find((g) => g.id === id);
  if (had) return { id, added: false, title: had.title };
  const pic = await shrinkPicture(src);
  primeShapeImage(pic.url, pic.canvas); // 방금 만든 그림: 선물함·무대가 읽기를 안 기다리고 바로 그린다
  const name = pictureTitle(o.title) || await namePicture(pic.url, o.how);
  const late = useNekoGifts.getState().gifts.find((g) => g.id === id); // 이름 짓는 동안 다른 길로 먼저 들어갔다
  if (late) return { id, added: false, title: late.title };
  useNekoGifts.getState().add({
    id, title: name, body: o.body ?? "채팅에서 같이 그린 낙서", shape: pictureShape(pic.url, pic.w, pic.h, o.frame, o.mat), size: "small", frame: true,
  });
  return { id, added: true, title: name };
}

// ── 대화의 그림을 액자로(도구 gift.frame) ──────────────────────────────────────

/** 모델이 옮겨 적은 파일 이름은 한글 자모 분리(NFD)·공백 종류가 원본과 달라 그대로 맞춰 보면 빗나간다 */
export const sameName = (a: string, b: string) => {
  const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  return norm(a) === norm(b);
};

/** 대화 한 칸 중 그림을 찾는 데 쓰는 것 */
export interface PictureMessage {
  attachments?: { name: string; type: string; dataUrl?: string }[];
  images?: string[];
  /** 쓰는 중인 답: 그림이 아직 images 로 안 옮겨졌다(답이 끝날 때 옮긴다) — 이번에 그린 그림도 고를 수 있게 */
  steps?: { imageDataUrl?: string }[];
}
interface Pic { src: string; name?: string; photo: boolean }

/** 한 칸의 그림들: 사용자가 보낸 사진 → 네코가 그린 그림 차례. 동기화가 본문을 뺀 그림(빈 글)은 없는 것으로 */
const picsOf = (m: PictureMessage): Pic[] => [
  ...(m.attachments ?? []).filter((a) => a.dataUrl && a.type.startsWith("image/")).map((a) => ({ src: a.dataUrl!, name: a.name, photo: true })),
  ...(m.images?.length ? m.images : (m.steps ?? []).map((x) => x.imageDataUrl ?? "")).filter(Boolean).map((src) => ({ src, photo: false })),
];

/** 제목이 없을 때(사진을 못 보는 작은 모델·안 적음): 날짜 */
export const dateTitle = (now = new Date()) => `${now.getMonth() + 1}월 ${now.getDate()}일`;

/**
 * 도구 gift.frame: 대화(messages, 오래된 것부터)의 그림 하나를 액자에 넣어 선물함에. 고르는 차례: filename 이 있으면 그 이름의 사용자
 * 사진 → 없으면 그림이 있는 가장 최근 칸(쓰는 중인 답에서 방금 그린 그림 → 이번에 보낸 사진 → 그 앞). 그 칸에 그림이 여러 장이면 n 으로 —
 * 없으면 되묻게 오류를 돌려준다. 색은 사진을 보는 모델(see)만(아니면 갈색·흰색), 제목은 see 거나 네코가 그린 그림일 때만(아니면 날짜). 결과·오류에 그림 바이트를 싣지 않는다
 */
export async function framePicture(p: Record<string, unknown>, messages: PictureMessage[], see: boolean, now = new Date()): Promise<{ title: string; added: boolean }> {
  const name = typeof p.filename === "string" ? p.filename.trim() : "";
  let pics: Pic[];
  if (name) {
    const photos = messages.flatMap(picsOf).filter((x) => x.name);
    const hit = photos.filter((x) => sameName(x.name!, name)).pop();
    if (!hit) throw new Error(`그 이름의 사진이 대화에 없어: "${name}". 대화에 있는 사진: ${[...new Set(photos.map((x) => x.name))].join(", ") || "없음"}`);
    pics = [hit];
  } else {
    pics = [...messages].reverse().map(picsOf).find((l) => l.length) ?? [];
    if (!pics.length) throw new Error("대화에 액자에 넣을 그림이 없어");
  }
  const n = typeof p.n === "number" && Number.isInteger(p.n) ? p.n : 0;
  if (pics.length > 1 && !n) throw new Error(`그 메시지에 그림이 ${pics.length}장이야 — 어느 것인지 사용자에게 물어보고 n(1~${pics.length})으로 골라`);
  if (n && (n < 1 || n > pics.length)) throw new Error(`n 은 1~${pics.length} 사이로`);
  const pic = pics[Math.max(1, n) - 1];
  // 제목은 네코가 넘긴 것(채팅 말에서 따오지 않는다): 사진은 사진을 보는 모델만, 네코가 그린 그림은 그린 네코가 안다. 없으면 날짜
  const own = (see || !pic.photo) && typeof p.title === "string" ? pictureTitle(p.title) : "";
  const str = (v: unknown) => (see && typeof v === "string" ? v : undefined);
  const r = await addPictureGift(pic.src, {
    title: own || dateTitle(now), frame: str(p.frame), mat: str(p.mat), body: pic.photo ? "채팅에서 받은 사진" : "채팅에서 같이 그린 낙서",
  });
  return { title: r.title, added: r.added };
}
