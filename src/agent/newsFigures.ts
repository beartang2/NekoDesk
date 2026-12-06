import { IS_PHONE } from "../lib/platform";
import { FIGURE, bakeFigure, checkFigure, pngBytes, type FigureKind } from "../lib/newsFigure";

/**
 * 뉴스 그림(docs/neko-news.md §12): news.figure 로 구운 그림을 이번 요청 동안 들고 있다가, news.publish 의 본문·썸네일이
 * 번호로 가리킨 것만 검사·검토·올리기에 넘긴다. 모델은 그림 주소를 못 쓴다 — 이름(해시·크기)은 Rust 가 구운 바이트로 만든다.
 */

/**
 * 그림 기능을 여는 조건.
 * - confirmShowsFigures: 올리기 확인 창이 그림을 보여 주는가. 보여 준다(components/ConfirmPreview, §12.7) — 사용자 결정으로 켰다
 *   (2026-12-04). 사용자가 그림을 못 본 채 공개하게 되면 안 되므로 확인 창이 그림을 그릴 때까지 닫아 뒀던 스위치다.
 *   false 면 news.figure 가 모델에게 안 보이고 불려도 굽지 않으며, 구운 그림이 없으니 그림 든 글도 못 올린다.
 * - 폰은 썸네일만 굽는다(사용자 결정 2026-12-06 — 썸네일은 웬만하면 있었으면 한다). 본문 그림은 맥만이다. 폰 웹뷰에서 한글이
 *   제대로 구워지는지 아직 못 봤다. 썸네일을 못 구우면 어느 기기에서든 멈추지 않고 썸네일 없이 글을 올린다(BROKEN_THUMB).
 */
export const FIGURE_GATE = { confirmShowsFigures: true };
/** 이 기기에서 굽는 그림: full 썸네일 + 본문 그림(맥), thumb 썸네일만(폰), off 없음 */
export type FigureScope = "full" | "thumb" | "off";
export const figureScope = (phone = IS_PHONE): FigureScope => (!FIGURE_GATE.confirmShowsFigures ? "off" : phone ? "thumb" : "full");

/** 한 요청에서 굽는 횟수(다시 굽기 포함). 장마다 출력 토큰이 든다 */
export const MAX_BAKES = 8;
/** 본문 그림 수(사용자 결정 2026-12-04: 썸네일 1 + 본문 0~2). 사이트는 12장까지 받는다 */
export const MAX_BODY_FIGURES = 2;

export interface BakedFigure {
  n: number;
  kind: FigureKind;
  w: number;
  h: number;
  /** PNG data 주소 */
  png: string;
  /** 그림에 적힌 글자(검토에 싣는다) */
  text: string[];
}

/** 글이 가리킨 그림 하나. caption 은 본문의 그림 설명(썸네일은 없다) */
export interface PickedFigure extends BakedFigure {
  caption: string;
}

/** Rust 로 넘기는 그림: 바이트(base64)와 번호뿐. 이름은 Rust 가 만든다(http/news.rs) */
export interface FigurePayload {
  thumbnail: string | null;
  images: { n: number; data: string }[];
  /** 미리 확인(?dry=1)이 정한 이름(번호 → 주소). 실제 올리기가 같은 이름을 쓴다 */
  names?: Record<string, string>;
}

/** 이번 요청의 그림들. 루프가 요청마다 하나 만든다 */
export interface NewsFigures {
  baked: Map<number, BakedFigure>;
  /** 굽기를 시도한 횟수 */
  bakes: number;
  /** 이 기기에서 굽기 자체가 안 됐다(캔버스·불러오기 실패). 이번 요청에서는 더 굽지 않는다. 글을 올릴지는 무엇을 못 구웠느냐에 달렸다(brokenBody) */
  broken: boolean;
  /** 굽지 못한 것이 본문 그림이었다 — 이때만 글을 올리지 않는다(본문이 그 그림을 가리킨다). 썸네일을 못 구운 것은 썸네일 없이 올린다 */
  brokenBody?: boolean;
  /** 방금 검증(검사·검토·미리 확인)을 넘은 글의 그림. 루프가 실행에 넘긴다 */
  vetted?: FigurePayload;
}

export const newFigures = (): NewsFigures => ({ baked: new Map(), bakes: 0, broken: false });

/** 굽기가 안 된 요청은 멈춘다 — 글만 올리지 않는다(사용자 결정 2026-12-04 의 2·6). 다음 요청은 처음부터 다시 한다 */
const BROKEN = "그림을 굽지 못했다(이 기기에서 그림이 안 그려진다). 이번 요청에서는 글을 올리지 않는다 — 다시 굽거나 news.publish 를 부르지 말고, 그림을 굽지 못해 글을 올리지 못했다고 사용자에게 말해.";

/** 썸네일을 못 구우면 글은 그대로 올린다(사용자 결정 2026-12-06 — 폰 먼저, 같은 날 맥도). 썸네일은 본문이 가리키지 않아 없어도 글이 온전하다. 더 굽지는 않는다 */
const BROKEN_THUMB = "썸네일을 굽지 못했다(이 기기에서 그림이 안 그려진다). 다시 굽지 말고 thumbnail 없이 news.publish 로 글을 올린 뒤, 썸네일을 못 붙였다고 사용자에게 말해.";

const PNG_HEAD = "data:image/png;base64,";

const kindName = (k: FigureKind) => (k === "thumbnail" ? "썸네일" : "본문 그림");

/**
 * news.figure 실행: 검사 → 굽기 → 번호. 구운 그림은 결과의 image_data_url 로 나가 루프가 스텝의 그림 칸으로 옮긴다
 * (채팅에 보이고, 다음 차례에 모델에게 한 번 보인다 — 글자 폭을 못 재는 모델이 넘침·겹침을 고치게). 결과 글·요약·오류에는 바이트가 없다.
 * `__figures` 는 루프가 붙인다(모델이 채운 __ 칸은 루프가 버린다).
 */
export async function drawFigure(p: Record<string, unknown>, bake = bakeFigure): Promise<Record<string, unknown>> {
  const store = p["__figures"] as NewsFigures | undefined;
  const scope = figureScope();
  if (scope === "off" || !store) throw new Error("지금은 기사 그림을 구울 수 없다. 그림 없이 쓴다.");
  const kind = p["kind"];
  if (kind !== "thumbnail" && kind !== "body") throw new Error("kind 는 thumbnail 또는 body 다.");
  if (scope === "thumb" && kind === "body") throw new Error("이 기기에서는 썸네일만 굽는다. 본문 그림 없이 쓴다.");
  // 본문 그림을 못 구웠으면 멈춘다(BROKEN). 썸네일을 못 구웠으면 더 굽지 않고 썸네일 없이 올리게 한다
  if (store.broken) throw new Error(store.brokenBody ? BROKEN : BROKEN_THUMB);
  const broken = kind === "body" ? BROKEN : BROKEN_THUMB;
  if (store.bakes >= MAX_BAKES) throw new Error(`이번 요청에서 그림을 ${MAX_BAKES}번 구웠다. 더 굽지 않는다 — 지금까지 구운 것으로 쓴다.`);
  const checked = checkFigure(typeof p["svg"] === "string" ? p["svg"] : "", kind);
  if (!checked.ok) throw new Error(`굽지 않았다(앱 검사):\n- ${checked.problems.join("\n- ")}`);
  store.bakes++;
  const png = await bake(checked.svg, checked.w, checked.h);
  if (!png?.startsWith(PNG_HEAD)) {
    store.broken = true;
    store.brokenBody = kind === "body";
    // 까닭(불러오기·시간·캔버스)을 스텝에 남긴다 — 어디서 막혔는지 사용자가 알려 줄 수 있게
    throw new Error(png ? `${broken} (까닭: ${png})` : broken);
  }
  const kb = Math.round(pngBytes(png) / 1024);
  if (pngBytes(png) > FIGURE.pngMax) throw new Error(`구운 그림이 너무 크다(${kb}KB, 상한 ${Math.round(FIGURE.pngMax / 1024)}KB). 겹치는 도형·그라디언트를 줄여 단순하게 그린다.`);
  const n = store.baked.size + 1;
  store.baked.set(n, { n, kind, w: checked.w, h: checked.h, png, text: checked.text });
  return { n, kind, width: checked.w, height: checked.h, kb, image_data_url: png };
}

export function summarizeFigure(r: unknown): string {
  // 굽는 픽셀 크기는 요약에 안 적는다 — 본문 그림은 좌표계(가로 1200)보다 크게 구워 모델이 좌표를 헷갈린다
  const o = (r ?? {}) as { n?: number; kind?: FigureKind };
  const how = o.kind === "thumbnail"
    ? `news.publish 의 thumbnail 에 ${o.n} 을 준다`
    : `본문에서 앞뒤를 빈 줄로 띄운 한 줄 ![그림 설명](#${o.n}) 로 가리킨다`;
  return `그림 ${o.n} 을 구웠다(${kindName(o.kind ?? "body")}). ${how}. 구운 모습을 보고 글자가 넘치거나 겹치면 고쳐서 다시 굽는다(새 번호).`;
}

/** 그림만 있는 줄: `![그림 설명](#번호)`. 확인 창도 같은 식으로 그림 자리를 찾는다 */
export const FIGURE_LINE = /^!\[([^\]\n]*)\]\(#(\d+)\)$/;
/** 이미지 문법(각주 `[^n]` 앞의 ! 는 아니다) */
const IMAGE = /!\[(?!\^)[^\]\n]*\]\(/;

/** 본문이 가리킨 그림 줄들(코드를 가린 본문에서) */
function figureLines(prose: string): { at: number; caption: string; n: number }[] {
  return prose.split("\n").flatMap((line, at) => {
    const m = FIGURE_LINE.exec(line.trim());
    return m ? [{ at, caption: m[1].trim(), n: Number(m[2]) }] : [];
  });
}

/**
 * 본문의 그림 자리와 썸네일 검사(§12.5, 모델 호출 없음). `prose` 는 코드를 가린 본문이다.
 * 그림 기능이 닫혀 있으면 지금까지처럼 이미지 문법을 통째로 돌려보낸다.
 */
export function checkFigureRefs(body: string, prose: string, thumbnail: unknown, figures: NewsFigures | undefined): string[] {
  const scope = figureScope();
  if (scope === "off" || !figures) return IMAGE.test(prose) ? ["본문에 이미지를 넣지 않는다"] : [];
  if (scope === "thumb") return [...(IMAGE.test(prose) ? ["본문에 이미지를 넣지 않는다(이 기기에서는 썸네일만 붙인다)"] : []), ...thumbProblems(thumbnail, figures)];
  if (figures.brokenBody) return [BROKEN];
  const problems: string[] = [];
  const lines = prose.split("\n");
  const refs = figureLines(prose);
  const refAt = new Set(refs.map((r) => r.at));
  if (lines.some((l, i) => !refAt.has(i) && IMAGE.test(l))) {
    problems.push("본문의 이미지는 news.figure 로 구운 그림을 가리키는 한 줄 `![그림 설명](#번호)` 로만 쓴다. 주소는 쓰지 않는다(앱이 붙인다)");
  }
  // Rust 가 `](#번호)` 를 글자 그대로 주소로 바꾼다 — 그림 줄 말고는 본문 어디에도(코드 속 포함) 그 꼴이 없어야 한다
  if ((body.match(/\]\(#\d+\)/g) ?? []).length !== refs.length) problems.push("그림 줄 말고는 본문(코드 포함)에 `](#숫자)` 꼴을 쓰지 않는다");
  // 가정(사이트 답 전): "그림만 있는 줄"은 앞뒤가 빈 줄인 줄로 본다 — 마크다운에서 글 줄에 붙은 그림은 그 문단 안의 그림이 된다
  if (refs.some((r) => (lines[r.at - 1] ?? "").trim() || (lines[r.at + 1] ?? "").trim())) problems.push("그림 줄의 앞뒤는 빈 줄로 띄운다");
  if (refs.some((r) => !r.caption)) problems.push("그림 설명을 적는다(독자에게 캡션으로 보인다)");
  if (new Set(refs.map((r) => r.n)).size !== refs.length) problems.push("같은 그림을 두 번 넣지 않는다");
  if (refs.length > MAX_BODY_FIGURES) problems.push(`본문 그림은 ${MAX_BODY_FIGURES}장까지다`);
  const wrong = refs.filter((r) => figures.baked.get(r.n)?.kind !== "body").map((r) => r.n);
  if (wrong.length) problems.push(`이번 요청에서 news.figure 로 구운 본문 그림(kind: body)의 번호가 아니다: ${wrong.join(", ")}`);

  return [...problems, ...thumbProblems(thumbnail, figures)];
}

/**
 * 썸네일 검사. 썸네일은 늘 붙인다(사용자 결정 2026-12-04 — 목록이 고르게 보이게).
 * 굽기가 안 됐거나 더 구울 수 없을 때만 썸네일 없이 받는다(사용자 결정 2026-12-06, 맥·폰 같음) — 모델이 그냥 안 붙인 것은 돌려보낸다
 */
function thumbProblems(thumbnail: unknown, figures: NewsFigures): string[] {
  const none = thumbnail === undefined || thumbnail === null;
  if (!none) {
    return figures.baked.get(Number(thumbnail))?.kind === "thumbnail"
      ? []
      : [`thumbnail 은 이번 요청에서 news.figure 로 구운 썸네일(kind: thumbnail)의 번호여야 한다: ${String(thumbnail)}`];
  }
  if (figures.broken || figures.bakes >= MAX_BAKES) return [];
  return ["썸네일을 붙인다: news.figure 로 kind: thumbnail 그림을 굽고 그 번호를 thumbnail 에 준다"];
}

/** 글이 가리킨 그림(썸네일 먼저, 본문 그림은 본문 순서대로). checkFigureRefs 를 넘은 글에만 쓴다 */
export function pickFigures(prose: string, thumbnail: unknown, figures: NewsFigures | undefined): PickedFigure[] {
  const scope = figureScope();
  if (scope === "off" || !figures) return [];
  const thumb = thumbnail === undefined || thumbnail === null ? undefined : figures.baked.get(Number(thumbnail));
  const body = scope !== "full" ? [] : figureLines(prose).flatMap((r) => {
    const f = figures.baked.get(r.n);
    return f ? [{ ...f, caption: r.caption }] : [];
  });
  return [...(thumb ? [{ ...thumb, caption: "" }] : []), ...body];
}

const base64Of = (png: string) => png.slice(png.indexOf(",") + 1);

/** Rust 로 넘길 꼴. 그림이 없으면 undefined — 그림 없는 글은 지금까지와 똑같이 올라간다 */
export function payloadOf(picked: PickedFigure[]): FigurePayload | undefined {
  if (!picked.length) return undefined;
  const thumb = picked.find((f) => f.kind === "thumbnail");
  return {
    thumbnail: thumb ? base64Of(thumb.png) : null,
    images: picked.filter((f) => f.kind === "body").map((f) => ({ n: f.n, data: base64Of(f.png) })),
  };
}

const attr = (s: string) => s.replace(/[<>"]/g, " ");

/** 검토 입력에 싣는 그림 덩이: 번호·종류·그림 설명·그림에 적힌 글자. 구운 그림은 따로 붙인다(figureImages) */
export function figureBlocks(picked: PickedFigure[]): string[] {
  return picked.map((f) => {
    const caption = f.kind === "body" ? ` caption="${attr(f.caption)}"` : "";
    return `<figure n="${f.n}" kind="${kindName(f.kind)}"${caption}>\n${f.text.join("\n")}\n</figure>`;
  });
}

export const figureImages = (picked: PickedFigure[]): string[] => picked.map((f) => f.png);

/**
 * 그림이 있을 때 검토 지시에 덧붙이는 줄(재료와 볼 것만 — 예시 없음). 지시의 마지막 줄(결과 적는 법) 앞에 끼운다.
 * 썸네일이 내용을 알리는지도 여기서 본다(사용자: 썸네일만 보고 어느 내용인지 알아야 한다) — 구운 그림을 보는 곳이 여기뿐이다.
 * 수치 도표는 1단계에서 받지 않는다(사용자 결정 2026-12-04): 모델이 좌표를 틀리면 그림이 숫자와 어긋난다. 코드로는 못 가려
 * 지식 문서의 원칙과 이 항목으로 막는다
 */
export function withFigureReview(system: string): string {
  const lines = system.split("\n");
  const last = lines.pop() ?? "";
  return [
    ...lines,
    "초안의 <figure> 는 글에 붙는 그림이다(썸네일, 본문 그림). 안의 글은 그림에 적힌 글자이고 caption 은 독자에게 보이는 그림 설명이다. 구운 그림이 <figure> 순서대로 붙어 있다. 위 항목은 그림 글자와 그림 설명에도 똑같이 본다.",
    "11. 그림이 본문·출처와 어긋나는가(관계·방향·차례). 장면을 보이려고 그린 사물·사람·장소의 생김새는 본문과 어긋나지 않으면 고칠 곳이 아니다. 썸네일만 보고 이 글이 무슨 내용인지 짐작할 수 있는가 — 글 내용과 상관없는 그림이거나 무엇을 그렸는지 알 수 없으면 고칠 곳이다. 수치의 크기를 길이·넓이·높이·위치로 나타냈는가(수치 도표는 받지 않는다 — 수치는 본문 글이나 표로 쓴다). 남의 로고·상표·실제 사람의 얼굴·남이 만든 도표를 옮겨 그렸는가. 글자가 넘치거나 겹쳐 읽히지 않는가. 고칠 곳의 sentence 에는 그림 번호와 걸린 글자를 적는다",
    last,
  ].join("\n");
}
