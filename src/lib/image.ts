/**
 * 모델에 보낼 이미지를 긴 변 maxPx 로 줄여 data URL 로.
 *
 * 비전 모델은 이미지 크기만큼 토큰을 먹는다. 첨부 사진은 768 이면 충분하지만, 글씨가
 * 많은 화면 캡처는 그보다 크게 넘겨야 읽힌다(호출부가 정한다). 못 읽으면 원본 그대로.
 */
export function resizeImageForLlm(
  file: Blob,
  maxPx = 768,
  /** 정하지 않으면 PNG 는 PNG, 나머지는 JPEG(0.82). 화면 캡처는 JPEG 0.9 로 받는다. */
  out?: { type: "image/png" | "image/jpeg"; quality?: number }
): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve("");
    reader.onload = (e) => {
      const src = e.target?.result as string;
      const img = new Image();
      img.onerror = () => resolve(src); // fallback: return original
      img.onload = () => {
        const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
        // SVG 도 PNG 로: JPEG 는 비치는 바탕을 검게 칠한다
        const mime = out?.type ?? (file.type === "image/png" || file.type === "image/svg+xml" ? "image/png" : "image/jpeg");
        const quality = mime === "image/jpeg" ? out?.quality ?? 0.82 : undefined;
        resolve(canvas.toDataURL(mime, quality));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 툴이 만든 그림(SVG·PNG·JPEG data URL)을 모델이 받는 PNG 로 굽는다. 긴 변 maxPx.
 *
 * Claude 는 SVG 를 이미지로 받지 않는다. 웹뷰가 SVG 를 그릴 줄 아니 캔버스에 한 번
 * 그려 PNG 로 뽑는다. 못 읽거나(깨진 SVG) 캔버스가 막히면 null — 그 그림은 안 보여 주면 된다.
 */
export function rasterizeForLlm(dataUrl: string, maxPx = 768): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    // 깨진 SVG 는 onerror 없이 영영 안 끝나기도 한다. 기다리다 루프가 멈추면 안 된다.
    const timer = setTimeout(() => resolve(null), 3000);
    const done = (v: string | null) => { clearTimeout(timer); resolve(v); };
    img.onerror = () => done(null);
    img.onload = () => {
      // 크기 없는 SVG(width/height 빠짐)는 0 으로 온다. viewBox 비율을 모르니 정사각으로 본다.
      const w0 = img.naturalWidth || maxPx;
      const h0 = img.naturalHeight || maxPx;
      const scale = Math.min(1, maxPx / Math.max(w0, h0));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w0 * scale));
      canvas.height = Math.max(1, Math.round(h0 * scale));
      try {
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL("image/png"));
      } catch {
        done(null);
      }
    };
    img.src = dataUrl;
  });
}

/**
 * 세로로 긴 그림(폰 스크롤 캡처)을 Claude 에 보낼 조각으로 나누는 값. 한 장을 통째로 보내면 앱이 긴 변 768 로 줄여(첨부 미리보기 사본)
 * 1170×10000 캡처는 폭 90px 남짓이 돼 글자가 안 보였다. Claude 4.7 이후·5 계열은 한 장을 긴 변 2576px·4784 시각 토큰까지 그대로 보고
 * (그보다 크면 줄인다), 비용은 ⌈w/28⌉×⌈h/28⌉ 토큰이다(platform.claude.com/docs …/vision-coordinates). 20장 넘는 요청은 각 변 3000px 이하.
 * - ratio: 높이가 폭의 이만큼 넘어야 '세로로 긴' 그림이다. 폰 화면 한 장(약 2.2)은 지금처럼 한 장으로 간다
 * - width: 조각 폭(글자가 읽히게). 원본이 더 좁으면 그 폭
 * - height: 조각 높이 — 1000×2576 이 3312 토큰이라 Claude 가 다시 안 줄인다
 * - overlap: 이웃 조각이 겹치는 높이(경계의 한 줄이 잘리지 않게, 폰 글자 두 줄쯤)
 * - max: 한 그림의 조각 상한. 더 길면 폭을 줄여 이 안에 넣는다 — 한 그림 최대 6 × 3312 = 19,872 토큰
 */
export const TALL = { ratio: 2.5, width: 1000, height: 2576, overlap: 96, max: 6 } as const;

/** Claude 가 한 그림에 매기는 시각 토큰 */
export const imageTokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);

export interface TallPlan {
  /** 조각 폭과, 그 폭으로 줄인 그림 전체 높이 */
  width: number;
  height: number;
  /** 위에서부터 조각마다 시작 높이와 높이(줄인 그림 기준) */
  cuts: { y: number; h: number }[];
}

/** 자를 계획(크기만). 세로로 길지 않거나 조각 하나에 들어가면 null — 지금처럼 한 장 */
export function planTall(w: number, h: number): TallPlan | null {
  if (w <= 0 || h < w * TALL.ratio) return null;
  const step = TALL.height - TALL.overlap;
  const cover = TALL.max * step + TALL.overlap;
  let width = Math.min(w, TALL.width);
  let height = Math.round((h * width) / w);
  if (height <= TALL.height) return null;
  if (height > cover) {
    width = Math.max(1, Math.floor((width * cover) / height));
    height = Math.min(cover, Math.round((h * width) / w));
  }
  const cuts: TallPlan["cuts"] = [];
  for (let y = 0; ; y += step) {
    const ch = Math.min(TALL.height, height - y);
    cuts.push({ y, h: ch });
    if (y + ch >= height) break;
  }
  return { width, height, cuts };
}

/**
 * 세로로 긴 그림을 planTall 대로 잘라 JPEG 조각들(data URL)로. 세로로 길지 않거나 못 읽으면 null.
 * 조각은 보낼 때만 쓴다 — 채팅 화면·저장·동기화는 지금처럼 resizeImageForLlm 한 장이다
 */
export function splitTall(file: Blob): Promise<string[] | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        const plan = planTall(img.width, img.height);
        if (!plan) return resolve(null);
        const sy = img.height / plan.height;
        try {
          resolve(
            plan.cuts.map(({ y, h }) => {
              const c = document.createElement("canvas");
              c.width = plan.width;
              c.height = h;
              const g = c.getContext("2d")!;
              g.fillStyle = "#fff"; // JPEG 는 비치는 바탕을 검게 칠한다
              g.fillRect(0, 0, c.width, c.height);
              g.drawImage(img, 0, y * sy, img.width, h * sy, 0, 0, plan.width, h);
              return c.toDataURL("image/jpeg", 0.85);
            })
          );
        } catch {
          resolve(null);
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}
