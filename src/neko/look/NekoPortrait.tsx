import { useEffect, useRef, useState } from "react";
import { coatColors, hex2rgb } from "../engine/coat-colors";
import { createNeko, type NekoAppearance } from "../engine/neko-engine";
import { useNekoStore } from "../nekoStore";
import { useNekoRim } from "./nekoRim";

/**
 * 사이드바 밖에서 네코를 보여 주는 두 가지.
 *
 * - NekoPortrait: 엔진으로 서 있는 옆모습을 한 번 그려 정지 그림(PNG)으로 쓴다. 빈 대화·빠른 질문·산책 지도처럼
 *   작은 자리. 네코는 앱에 하나라(nekoHost) 여기에 엔진을 하나 더 띄워 두지 않는다.
 * - NekoBootCat: 부팅 화면에서 잠깐 깨어나 기지개를 켜는 엔진. 화면이 걷히면 없앤다.
 *
 * 외형이 같으면 같은 그림이라, 외형별로 한 번만 그리고 localStorage 에 둔다 — 빠른 질문 창(따로 뜬 창)도
 * 같은 저장소를 읽어서 다시 그릴 일이 없다.
 */

const CACHE_PREFIX = "neko_portrait:";
/** 헤드폰을 낀 그림(음악을 듣다 산책 나감). 따로 두어 서로 지우지 않게 */
const MUSIC_PREFIX = "neko_portrait_music:";
/** 엔진 그림이 바뀌면 올린다: 외형이 같아도 다시 그린다(옛 것은 cached 가 지운다) */
const ART = "4:";
/** 그릴 때 무대 크기(css px). 이 높이로 고양이 크기가 정해진다(scaleMode "height"). */
const STAGE = { w: 240, h: 200 };
/** 첫 프레임들이 그려질 시간. 자세는 바꾸지 않는다 — 앉는 동작 중간이 찍히면 어정쩡하다. */
const SETTLE_MS = 300;

const memo = new Map<string, Promise<string>>();

/** 외형별로 한 번만 만든다: 메모리 → localStorage → make. 같은 머리말의 옛 것은 지운다(외형을 바꿀 때마다 쌓이지 않게) */
function cached(prefix: string, a: NekoAppearance, make: () => Promise<string>): Promise<string> {
  const key = prefix + ART + JSON.stringify(a);
  const hit = memo.get(key);
  if (hit) return hit;
  let stored: string | null = null;
  try { stored = localStorage.getItem(key); } catch { /* 저장소를 못 쓰면 매번 그린다 */ }
  const job = stored ? Promise.resolve(stored) : make().then((v) => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(prefix) && k !== key) localStorage.removeItem(k);
      localStorage.setItem(key, v);
    } catch { /* 가득 찼으면 메모리에만 */ }
    return v;
  });
  memo.set(key, job);
  job.catch(() => memo.delete(key));
  return job;
}

/** 엔진으로 서 있는 네코를 그려, 몸과 발밑 그림자만 남게 잘라 PNG data URL 로 돌려준다. */
export function nekoSnapshot(a: NekoAppearance, o: { music?: boolean } = {}): Promise<string> {
  return cached(o.music ? MUSIC_PREFIX : CACHE_PREFIX, a, () => draw(a, STAGE, !!o.music, (cv) => crop(cv)));
}

const LOOK_PREFIX = "neko_look:";
/** 엔진이 그릴 수 있는 가장 큰 크기로(배율 상한 1.4 = 무대 높이 350쯤) — 눈·줄무늬가 뭉개지지 않게 */
const LOOK_STAGE = { w: 420, h: 350 };
/** 모델은 그림을 28px 칸으로 세니(칸 하나 = 1토큰) 딱 떨어지게: 16×16칸 = 256토큰 */
export const LOOK_PX = 448;
/** 네코가 제 모습을 그릴 때 보는 그림(프로필 사진처럼 기본 자세 한 장, neko/selfPortrait). 외형이 키라 꾸미기를 바꾸기 전엔 다시 굽지 않는다 */
export function nekoLookImage(a: NekoAppearance): Promise<string> {
  // 비친 바탕은 모델에게 어떻게 보일지 모른다: 털과 갈리는 바탕을 깐다(밝은 털은 어둡게, 어두운 털은 밝게)
  const [r, g, b] = hex2rgb(coatColors(a).body), bg = 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#5f6470" : "#f4f1ea";
  return cached(LOOK_PREFIX, a, () => draw(a, LOOK_STAGE, false, (cv) => crop(cv, LOOK_PX, bg)));
}

/** 네코 실루엣: 모양(알파)만 남긴 PNG 와 그 안의 머리 원(그림 px). 머릿속 그림(NekoBrain)이 단색으로 칠해 쓴다 */
export interface NekoShape { url: string; w: number; h: number; head: { x: number; y: number; r: number } }
const SHAPE_PREFIX = "neko_shape:";
/** 실루엣은 크게 보여 줘서(폭 320) 엔진이 그릴 수 있는 가장 큰 크기로(배율 상한 1.4 = 무대 높이 350쯤), 폰(DPR 3)도 그대로 */
const SHAPE_STAGE = { w: 420, h: 350, dpr: 3, whiskers: false };
/** 서 있는 옆모습의 실루엣(외형이 키 — 한 번 그리고 캐시). 엔진은 찍고 바로 없앤다 */
export function nekoShape(a: NekoAppearance): Promise<NekoShape> {
  return cached(SHAPE_PREFIX, a, () => draw(a, SHAPE_STAGE, false, (cv, head) => shape(cv, head, cv.width / SHAPE_STAGE.w))).then((v) => JSON.parse(v) as NekoShape);
}

async function draw(a: NekoAppearance, stage: { w: number; h: number; dpr?: number; whiskers?: boolean }, music: boolean, take: (cv: HTMLCanvasElement, head: NekoShape["head"]) => string): Promise<string> {
  // 엔진은 캔버스의 화면 크기로 무대를 잡는다 — 화면 밖에 붙여 크기를 준다.
  const cv = document.createElement("canvas");
  Object.assign(cv.style, { position: "fixed", left: "-10000px", top: "0", width: `${stage.w}px`, height: `${stage.h}px`, pointerEvents: "none" });
  document.body.appendChild(cv);
  const neko = createNeko(cv, { transparent: true, scaleMode: "height", wander: false, maxDpr: stage.dpr ?? 2, appearance: a, still: true, whiskers: stage.whiskers });
  try {
    if (music) neko.mix("music"); // 헤드폰을 낀 채(뿅 하고 씌워지는 동안 더 기다린다)
    await new Promise((r) => setTimeout(r, music ? SETTLE_MS + 500 : SETTLE_MS));
    // 창이 가려져 있으면 엔진이 그리지 않는다(document.hidden) — 한 번이라도 그려질 때까지 조금 더 기다린다.
    for (let i = 0; i < 30; i++) {
      neko.pause();
      try { return take(cv, neko.head); } catch { neko.resume(); }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("네코를 그리지 못했다");
  } finally {
    neko.destroy();
    cv.remove();
  }
}

/** 진한 픽셀(알파 > 160 — 발밑 그림자·가장자리 옅은 그림자는 그보다 옅다)의 테두리 상자 */
function solidBox(px: Uint8ClampedArray, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (px[(y * w + x) * 4 + 3] > 160) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) throw new Error("빈 그림");
  return { x0, y0, x1, y1 };
}

/** 투명한 여백을 잘라 낸다(몸과 발밑 그림자만 남는다). px = 이 크기의 정사각으로 맞춘다, bg = 바탕색 */
function crop(cv: HTMLCanvasElement, px?: number, bg?: string): string {
  const g = cv.getContext("2d")!;
  const { width: w, height: h } = cv;
  const { x0, y0, x1, y1 } = solidBox(g.getImageData(0, 0, w, h).data, w, h);
  // 정사각형으로 — 작은 칸에 넣을 때 가로세로 비가 늘 같게
  const side = Math.max(x1 - x0, y1 - y0) + (px ? 40 : 4); // 모델이 볼 그림은 수염·그림자 끝이 안 잘리게 넉넉히
  const out = document.createElement("canvas");
  const size = out.width = out.height = px ?? side, og = out.getContext("2d")!;
  if (bg) { og.fillStyle = bg; og.fillRect(0, 0, size, size); }
  og.imageSmoothingQuality = "high";
  og.drawImage(cv, x0 - (side - (x1 - x0)) / 2, y0 - (side - (y1 - y0)) / 2, side, side, 0, 0, size, size);
  return out.toDataURL("image/png");
}

/**
 * 모양만 남긴다: 색은 버리고 알파만, 몸에 딱 맞게 자른다. 엔진이 몸 둘레에 까는 옅은 그림자와 발밑 그림자(겹쳐도 알파 100 안쪽)는
 * 0 이 되고 그 위의 몫만 펴서 몸은 255, 가장자리는 부드럽다.
 * 머리 원 = 엔진이 아는 머리 가운데(head, 무대 px × k)에서 실루엣 밖으로 나가지 않는 가장 큰 원 — 귀·털 길이·몸집이 달라도 머리 안이다
 */
function shape(cv: HTMLCanvasElement, head: NekoShape["head"], k: number): string {
  const g = cv.getContext("2d")!;
  const { width: w, height: h } = cv;
  const src = g.getImageData(0, 0, w, h).data;
  const { x0, y0, x1, y1 } = solidBox(src, w, h);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const out = document.createElement("canvas");
  out.width = bw; out.height = bh;
  const og = out.getContext("2d")!, img = og.createImageData(bw, bh);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++)
      img.data[(y * bw + x) * 4 + 3] = Math.max(0, Math.min(255, (src[((y + y0) * w + x + x0) * 4 + 3] - 120) * 1.9));
  og.putImageData(img, 0, 0);
  const hx = head.x * k, hy = head.y * k;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(Math.round(y) * w + Math.round(x)) * 4 + 3] > 160;
  let r = head.r * k;
  for (let i = 0; i < 48; i++) {
    const c = Math.cos((i / 48) * Math.PI * 2), s = Math.sin((i / 48) * Math.PI * 2);
    let d = 0;
    while (d < r && solid(hx + c * d, hy + s * d)) d++;
    r = Math.min(r, d);
  }
  if (r < 4) throw new Error("머리를 못 찾았다");
  return JSON.stringify({ url: out.toDataURL("image/png"), w: bw, h: bh, head: { x: hx - x0, y: hy - y0, r } });
}

/** 지금 외형의 네코 그림. 그리는 동안(외형별 처음 한 번, 1초 안)은 빈 자리. */
export function NekoPortrait({ size, className }: { size: number; className?: string }) {
  const appearance = useNekoStore((s) => s.appearance);
  const rim = useNekoRim(appearance, size); // 바탕에 묻히는 털 색(다크 + 까망 등)이면 옅은 테두리
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    nekoSnapshot(appearance).then((u) => alive && setSrc(u)).catch(() => {});
    return () => { alive = false; };
  }, [appearance]);
  return src
    ? <img className={className} src={src} width={size} height={size} alt="" aria-hidden="true" draggable={false} style={rim ? { filter: rim } : undefined} />
    : <span className={className} style={{ display: "inline-block", width: size, height: size }} aria-hidden="true" />;
}

/**
 * 부팅 화면의 네코: 졸다가 기지개를 켜고, 그 뒤엔 깨어 앉은 채(꼬리·눈 깜빡임) 부팅 화면이 걷힐 때까지 움직인다.
 * onDone 을 주면 durationMs 뒤 한 번 부른다(폰). 엔진을 못 띄우면(예외) 바로 onDone — 부팅이 고양이 때문에 멈추면 안 된다.
 */
export function NekoBootCat({ size, durationMs, onDone }: { size: number; durationMs: number; onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rim = useNekoRim(useNekoStore((s) => s.appearance), size); // 다크 모드 + 까망·라이트 + 하양이면 옅은 테두리(바탕은 모드 그대로)
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let neko: ReturnType<typeof createNeko> | null = null;
    try {
      neko = createNeko(cv, { transparent: true, scaleMode: "height", wander: false, appearance: useNekoStore.getState().appearance });
      neko.setPose("sit");
      neko.setMood("sleepy");
    } catch {
      done.current?.();
      return;
    }
    const wake = setTimeout(() => { neko?.setMood("idle"); neko?.act("stretch"); }, 250);
    const end = setTimeout(() => done.current?.(), durationMs);
    return () => {
      clearTimeout(wake);
      clearTimeout(end);
      neko?.destroy();
    };
  }, [durationMs]);
  return <canvas ref={ref} style={{ width: size * 1.4, height: size, ...(rim ? { filter: rim } : {}) }} aria-hidden="true" />;
}
