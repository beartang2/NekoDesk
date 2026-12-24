import { validateShape, primeShapeImage, type GiftShape } from "./engine/gift-shape";
import type { NekoController } from "./engine/neko-engine";
import { ACT_LABEL, RIDE_LABEL } from "./actLabels";
import { SOLO_KEYS } from "./director/needs";
import { PLACE_NAME, useNekoGifts } from "./gifts";
import { pictureTitle, shrinkPicture } from "./pictureGift";
import { useNekoStore } from "./nekoStore";
import { addMoment, type Moment } from "./moments";

/**
 * 네코 사진첩(사용자 설계 2026-12-17): 혼자 놀기·날기 순간에 엔진이 제 그림(네코·소품)을 잘라 찍어 두고(engine snap — 화면 캡처는 안 한다. 마당은 뒤 화면의
 * 색 분위기만 8×5 칸으로 아주 뭉개 배경에 깐다: 사용자 결정 2026-12-17, 화면 창이 찍는 순간 한 번 읽는다 — docs/neko-screen-mode.md. 방·거실은 앱이 그린
 * 벽·바닥·창문·벽 선물·가구를 같은 자리로 깐다: 2026-12-22, roomScene),
 * 네코가 쉴 때 생각하며 남길 것을 고르면(neko-mind restThink) 폴라로이드 선물로 선물함에 넣는다. 뒷면 한 줄은 선물 설명(body)이라
 * 선물함에서 열면 보인다. 찍는 때는 정해 두지만 남길지·몇 장·무엇은 네코가 고른다(코드 가중치·하루 상한 없음)
 */

/** 혼자 놀기가 시작되고 이만큼 뒤(자세가 잡힌 때) — 그때도 같은 놀이일 때만. 일(세션 활동)은 안 찍는다 */
const SNAP_ACT_MS = 3000;
const SOLO = new Set<string>(SOLO_KEYS);
/** 날기 시작 뒤(탈것을 다 편 때) */
const SNAP_FLY_MS = 900;
/** 개발자 칸 '지금 찍기': 고르지 않고 바로 선물함에 */
export const DEV_SNAP = "지금 찍기";

/** 폴라로이드: 흰 인화지(아래 여백이 넓다) + 사진. 바닥 y = 0, 가운데 x = 0. 사진 긴 변은 액자 그림(pictureShape)과 같은 18칸 */
export function polaroidShape(src: string, w: number, h: number): GiftShape {
  const a = w > 0 && h > 0 ? w / h : 1, iw = a >= 1 ? 18 : 18 * a, ih = a >= 1 ? 18 / a : 18;
  const fw = iw + 3, fh = ih + 8;
  return validateShape({
    v: 1,
    parts: [{ t: "rrect", x: 0, y: -fh / 2, w: fw, h: fh, rad: 0.6, rot: 0, c: "white" }],
    img: { x: 0, y: -fh + 1.5 + ih / 2, w: iw, h: ih, src },
  });
}

/** 순간 하나를 폴라로이드로 선물함에. back = 뒷면 한 줄(선물 설명) */
export async function keepPhoto(m: Moment, back: string): Promise<void> {
  const id = `photo-${m.at.toString(36)}`;
  if (useNekoGifts.getState().gifts.some((g) => g.id === id)) return;
  const pic = await shrinkPicture(m.png, { opaque: true }); // 배경까지 꽉 찬 사진: PNG 가 예산을 넘으면 크기를 줄이기 전에 JPEG 로
  primeShapeImage(pic.url, pic.canvas); // 선물함·무대가 읽기를 안 기다리고 바로 그린다
  useNekoGifts.getState().add({
    id, title: pictureTitle(m.what), body: back, shape: polaroidShape(pic.url, pic.w, pic.h), size: "small", frame: true,
  });
}

/** 네코가 고른 것(restThink)을 차례로 넣는다. 하나가 안 되어도 나머지는 넣는다 */
export async function keepPhotos(picks: { m: Moment; back: string }[]): Promise<void> {
  for (const p of picks) await keepPhoto(p.m, p.back).catch(() => {});
}

/**
 * 엔진(방·거실은 엔진, 마당은 화면 창 엔진의 대리 — 찍기는 neko-cmd 로 가고 사진은 neko-evt 로 온다)의 순간을 찍어 둔다.
 * 감독이 컨트롤러마다 한 번 부르고 끝낼 때 돌려준 함수를 부른다
 */
export function watchMoments(ctrl: NekoController): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, tag: string, still: () => boolean = () => true) => {
    const t = setTimeout(() => { timers.delete(t); if (still()) ctrl.snap(tag); }, ms);
    timers.add(t);
  };
  const offs = [
    ctrl.on("activity", (a) => { if (a && SOLO.has(a)) later(SNAP_ACT_MS, ACT_LABEL[a] ?? a, () => ctrl.activity === a); }),
    ctrl.on("fly", (f) => later(SNAP_FLY_MS, `날기 · ${RIDE_LABEL[f.ride] ?? f.ride}`)),
    ctrl.on("moment", ({ tag, png }) => {
      const m = { at: Date.now(), what: tag, where: PLACE_NAME[useNekoStore.getState().stage.placement], png };
      if (tag === DEV_SNAP) void keepPhoto({ ...m, id: "dev" }, "").catch(() => {});
      else addMoment(m);
    }),
  ];
  return () => { offs.forEach((off) => off()); timers.forEach(clearTimeout); };
}

/** 네코가 남긴 폴라로이드인가(keepPhoto 의 id). 선물함의 사진첩 탭에만 보인다 — 저장 꼴은 선물 그대로라 옛 폴라로이드·다른 기기도 같은 기준 */
export const isPhoto = (g: { id: string }) => g.id.startsWith("photo-");
