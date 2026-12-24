import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { IS_PHONE } from "../lib/platform";
import { openNekoPanel } from "./panel";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AlertDialog } from "radix-ui";
import { Trash2 } from "lucide-react";
import { drawShape, edgeBlur, onShapeImage, shapeBounds, type GiftShape } from "./engine/gift-shape";
import { SCALE_MAX, SCALE_MIN } from "./engine/decor-draw";
import { PLACE_NAME, scaleCapped, useNekoGifts, type NekoGift } from "./gifts";
import type { NekoPlacement } from "./nekoStore";
import { PlacePicker, type PlaceAsk } from "./PlacePicker";
import { GiftLab } from "./GiftLab";
import { josa } from "../lib/hangul";
import { Segmented } from "../components/ui";
import { FurnitureTab, dropFurniture } from "./FurnitureTab";
import { ProgramTab } from "./ProgramTab";
import { PAGE_ROWS, Pager, useGridCols, usePaged } from "./Paged";
import { putOn, takeOff, useWorn } from "./look/wear";
import { isWearSlot } from "./look/wearSlots";
import { WearThumb } from "./look/WearThumb";
import { isPhoto } from "./nekoPhotos";
import "./look/NekoCustomizeModal.css";
import "../components/Update.css"; // 확인 창은 새 버전 창과 같은 모양
import { Swap, useLeaving } from "../components/Fold";
import "./NekoGiftBox.css";

/** 선물 그림을 size 칸 가운데에(칸의 78%). 무대와 같은 그리기 함수(drawShape)라 그림체가 같다 */
function drawThumb(ctx: CanvasRenderingContext2D, shape: GiftShape, size: number) {
  const b = shapeBounds(shape), u = (size * 0.78) / Math.max(b.w, b.h);
  drawShape(ctx, shape, size / 2 - ((b.x0 + b.x1) / 2) * u, size / 2 + (b.h * u) / 2, u, edgeBlur(ctx, Math.max(b.w, b.h) * u));
}

/** 선물을 끌 때 커서에 붙는 그림(PNG data URL, 1배 — 끄는 잠깐이라 레티나 선명함은 뺐다) */
function giftPng(shape: GiftShape, size = 72): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) drawThumb(ctx, shape, size);
  return c.toDataURL("image/png");
}

/** 선물 그림. */
export function GiftThumb({ shape, size = 56 }: { shape: GiftShape; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // 낙서 그림(shape.img)은 처음 그릴 땐 아직 못 읽어 매트만 보인다 — 다 읽으면 다시 그린다
  const [loaded, setLoaded] = useState(0);
  useEffect(() => (shape.img ? onShapeImage(() => setLoaded((n) => n + 1)) : undefined), [shape.img]);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    drawThumb(ctx, shape, size);
  }, [shape, size, dpr, loaded]);
  return <canvas ref={ref} width={size * dpr} height={size * dpr} style={{ width: size, height: size }} aria-hidden />;
}

/**
 * 상세 카드(선물·가구·실험이 같이 쓴다): 큰 그림, 이름, 설명 전체, 한 줄 정보, 버리기·닫기. 바깥을 누르거나 Esc 로도 닫힌다.
 * onDrop 이 없으면(기본 가구) 버리기가 없다. 버릴지는 부른 쪽이 다시 묻는다.
 * 실험(프로그램)은 그림이 없고(art 없음), 설명 아래에 제 글(children)을 넣고, 맥에서만 실행(onRun)이 붙는다
 */
export function GiftInfo({ title, body, meta, art, children, onDrop, onRun, onClose, leaving }: { title: string; body?: string; meta: string; art?: ReactNode; children?: ReactNode; onDrop?: () => void; onRun?: () => void; onClose: () => void; /** 닫히는 중(useLeaving): 옅어지며 나간다 */ leaving?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className={`gift-info${leaving ? " ui-leaving" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gift-info__card" role="dialog" aria-label={title}>
        {art}
        <h3 className="gift-info__title">{title}</h3>
        {body && <p className="gift-info__body">{body}</p>}
        {children}
        <p className="gift-info__meta">{meta}</p>
        <div className="gift-info__actions">
          {onDrop && <button type="button" className="update-dialog__btn update-dialog__btn--danger" onClick={onDrop}>버리기</button>}
          <button type="button" className="update-dialog__btn" onClick={onClose}>닫기</button>
          {onRun && <button type="button" className="update-dialog__btn update-dialog__btn--primary" onClick={onRun}>실행</button>}
        </div>
      </div>
    </div>
  );
}

export const DAY = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" });

/** 선물을 놓을 수 있는 자리: 맥은 방·거실·마당, 폰은 마당(화면 모드)이 없다 */
const GIFT_PLACES: NekoPlacement[] = IS_PHONE ? ["sidebar", "dock"] : ["sidebar", "dock", "screen"];

/** 놓기(액자는 걸기)·옮기기 → '어디에 놓을까요?'. 지금 놓인 자리는 흐리게. 크기로 자리를 막지 않는다 */
function askPlace(g: NekoGift): PlaceAsk {
  return {
    title: g.title,
    question: g.placed ? "어디로 옮길까요?" : g.frame ? "어디에 걸까요?" : "어디에 놓을까요?",
    choices: GIFT_PLACES.map((at) => (g.placed?.at === at ? { at, note: "놓여 있음", off: true } : { at })),
    pick: (at) => useNekoGifts.getState().place(g.id, "auto", at),
  };
}

/**
 * 배율 슬라이더: 0.5 ~ 3배(기본 크기를 2배로 키운 뒤의 범위 — 0.5배가 예전 기본). 가운데가 1배이고 양쪽이 저마다 로그 눈금이다:
 * 슬라이더 값 t ∈ [-1, 1] 에서 왼쪽은 0.5^-t, 오른쪽은 3^t. 끝이 비대칭이어도 1배가 가운데에 오고 작은 쪽·큰 쪽이 다 세밀하다
 */
const toScale = (t: number) => (t < 0 ? SCALE_MIN ** -t : SCALE_MAX ** t);
const toT = (s: number) => Math.max(-1, Math.min(1, s < 1 ? -Math.log(s) / Math.log(SCALE_MIN) : Math.log(s) / Math.log(SCALE_MAX)));
const fmtScale = (s: number) => `×${+s.toFixed(s >= 1 ? 1 : 2)}`;

/**
 * 놓인 선물 크기(gifts resize). 끄는 동안엔 프레임마다 한 번만 메모리만 바꿔 무대가 바로 따라오고(windowSync),
 * 놓을 때 한 번 저장한다 — 동기화 기록이 쏟아지지 않게. 그 자리 상한에 걸리면 위에 작게 알린다(어림이라 몇 % 다를 수 있다)
 */
function GiftScale({ g, at }: { g: NekoGift; at: NekoPlacement }) {
  const [drag, setDrag] = useState<number | null>(null);
  const last = useRef(1), raf = useRef(0), dirty = useRef(false);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const s = drag ?? g.scale ?? 1, t = toT(s);
  const resize = (v: number, save: boolean) => useNekoGifts.getState().resize(g.id, v, save);
  const live = (v: number) => {
    last.current = v; dirty.current = true; setDrag(v);
    if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; resize(last.current, false); });
  };
  const commit = (v = last.current) => {
    cancelAnimationFrame(raf.current); raf.current = 0;
    dirty.current = false; setDrag(null);
    resize(v, true);
  };
  return (
    <div className="neko-gifts__scale">
      {scaleCapped({ ...g, scale: s }, at) && <span className="neko-gifts__cap">{PLACE_NAME[at]}에서는 이보다 크게 보이지 않습니다.</span>}
      <div className="neko-gifts__scale-row">
        <span>{fmtScale(s)}</span>
        {s !== 1 && <button type="button" className="neko-gifts__reset" onClick={() => commit(1)}>원래 크기</button>}
      </div>
      <input
        type="range"
        min={-1}
        max={1}
        step={0.025}
        value={t}
        // 놓을 때 한 번 저장. 누름이 취소돼도(pointercancel — 폰에서 스크롤로 넘어감 등) 그때 값으로 저장한다 — 안 그러면 메모리에만 남아 되돌아갔다
        onPointerDown={() => { const end = () => { window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); if (dirty.current) commit(); }; window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end); }}
        onBlur={() => { if (dirty.current) commit(); }}
        onKeyUp={() => { if (dirty.current) commit(); }}
        onChange={(e) => live(Math.round(toScale(Number(e.target.value)) * 100) / 100)}
        style={{ "--fill": `${((t + 1) / 2) * 100}%` } as CSSProperties}
        aria-label={`${g.title} 크기`}
      />
    </div>
  );
}

/** 이만큼(px) 움직여야 끌기다(그냥 누르기·조금 흔들림은 아님) */
const DRAG_SLOP = 5;

/**
 * 맥: 칸을 눌러 끌면 선물을 방·거실·마당 어디든 놓은 자리에 둔다(사용자, 0.1.26). 끌기는 Rust 가 연다(neko_gift_drag) — 커서에
 * 선물 그림이 붙어 앱 창 밖에서도 보이고, 놓은 자리는 메인 창(giftDrop)이 정한다. 칸의 버튼·크기 슬라이더에서 누른 건 끌기가
 * 아니다. 끝나면(neko-gift-drag false) 칸을 다시 진하게
 */
function useGiftDrag() {
  const from = useRef<{ g: NekoGift; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  useEffect(() => {
    if (IS_PHONE) return;
    const off = listen<boolean>("neko-gift-drag", ({ payload }) => { if (!payload) setDragging(null); });
    return () => void off.then((f) => f()).catch(() => {});
  }, []);
  const props = (g: NekoGift) => (IS_PHONE ? {} : {
    onPointerDown: (e: ReactPointerEvent) => {
      from.current = null;
      if (e.button !== 0 || (e.target as Element).closest("button, input")) return;
      from.current = { g, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const f = from.current;
      if (!f || !(e.buttons & 1) || Math.hypot(e.clientX - f.x, e.clientY - f.y) < DRAG_SLOP) return;
      from.current = null;
      setDragging(f.g.id);
      void invoke("neko_gift_drag", { id: f.g.id, png: giftPng(f.g.shape) }).catch(() => setDragging(null));
    },
    onPointerUp: () => { from.current = null; },
  });
  return { dragging, props };
}

/**
 * 선물함 창(panel_open "neko-gifts")을 채운다. 제목은 창 틀에. 메인 창과 선물은 windowSync 로 맞춘다 —
 * 칸 버튼으로 놓기·옮기기(자리는 PlacePicker 에서 고른다, 네코가 어디 있든)·치우기.
 */
/** 선물함 탭(선물·가구·실험 — 사용자가 정한 순서, docs/neko-menu.md §3.3). 마지막으로 본 탭은 이 기기에만(이름으로 기억해 순서가 바뀌어도 맞다) */
export type GiftTab = "gifts" | "photos" | "programs" | "furniture";
/** 사진첩(사용자 2026-12-23): 네코가 남긴 폴라로이드만 모은다 — 선물 탭에서는 빠진다. 놓기·크기·치우기·뒷면 보기는 선물과 같다 */
const TABS: { value: GiftTab; label: string }[] = [{ value: "gifts", label: "선물" }, { value: "photos", label: "사진첩" }, { value: "furniture", label: "가구" }, { value: "programs", label: "실험" }];
const TAB_KEY = "nekodesk_giftbox_tab";
const loadTab = (): GiftTab => { try { return TABS.find((t) => t.value === localStorage.getItem(TAB_KEY))?.value ?? "gifts"; } catch { return "gifts"; } };

/**
 * 선물함을 그 탭으로 연다(산책 기록의 '가져온 것' 칸이 부른다). 탭은 저장소에 적어 넘긴다 — 맥의 선물함은 따로 뜬 창이라 같은 상태를
 * 못 쓴다. 이미 떠 있는 창은 저장소가 바뀐 것을 듣고 따라온다(NekoGiftPanel)
 */
export function openGiftBoxAt(tab: GiftTab): void {
  try { localStorage.setItem(TAB_KEY, tab); } catch { /* 못 적으면 보던 탭으로 열린다 */ }
  openNekoPanel("neko-gifts");
}

/** 선물 그림 한 칸: 입을 것은 입었을 때 모양으로(WearThumb — 옷은 본대로 고양이 몸 위에 입혀 그린다) */
function Thumb({ g, size }: { g: NekoGift; size: number }) {
  return g.wear && isWearSlot(g.wear.slot) ? <WearThumb slot={g.wear.slot} shape={g.shape} cut={(g.wear as { cut?: unknown }).cut} size={size} /> : <GiftThumb shape={g.shape} size={size} />;
}
/** 칸에 올려 두면 뜨는 글 · 폰 설명 카드의 한 줄: 받은 날과 지금 상태(놓여 있음·입고 있음) */
const metaOf = (g: NekoGift, on: boolean) => `${DAY.format(new Date(g.at))}에 받음${g.placed ? ` · ${PLACE_NAME[g.placed.at]}에 놓여 있음` : ""}${on ? " · 입고 있음" : ""}`;

/** 선물·사진첩 탭의 격자 한 쪽(paged — 쪽은 탭마다 따로, 패널이 들고 있어 탭을 오가도 남는다) */
function GiftGrid({ list, noun, paged, gridRef, drag, wearing, onAsk, onDrop: askDrop, onInfo }: {
  list: NekoGift[]; noun: "선물" | "사진"; paged: ReturnType<typeof usePaged<NekoGift>>; gridRef: ReturnType<typeof useGridCols>[0];
  drag: ReturnType<typeof useGiftDrag>; wearing: (g: NekoGift) => boolean;
  onAsk: (a: PlaceAsk) => void; onDrop: (g: NekoGift) => void; onInfo: (g: NekoGift) => void;
}) {
  return (<>
        <p className="settings-section__desc">
          {noun} {list.length}{noun === "사진" ? "장" : "개"}. 놓기를 누르면 놓을 자리를 고릅니다. 놓인 선물은 칸에서 크기를 바꾸고, 그 자리에서 끌어 옮길 수 있습니다.
          {IS_PHONE ? " 꾹 누르면 치울 수 있습니다." : " 우클릭하면 치울 수 있습니다. 칸을 끌어 방·거실 무대나 앱 창 밖(마당)에 바로 놓을 수도 있습니다."}
        </p>
        <ul className="neko-gifts__grid" ref={gridRef}>
          {paged.shown.map((g) => (
            <li
              key={g.id}
              className={`neko-gifts__item${g.placed || wearing(g) ? " neko-gifts__item--placed" : ""}${IS_PHONE || g.wear ? "" : " neko-gifts__item--drag"}${drag.dragging === g.id ? " neko-gifts__item--dragging" : ""}`}
              // 입을 것은 무대에 놓는 물건이 아니다: 끌어 놓기가 없고, 단추는 입히기·벗기기 하나다
              {...(g.wear ? {} : drag.props(g))}
              title={`${g.body || g.title}\n${metaOf(g, wearing(g))}`}
            >
              <button type="button" className="neko-gifts__drop" aria-label={`${g.title} 버리기`} title="버리기" onClick={() => askDrop(g)}>
                <Trash2 size={12} />
              </button>
              {IS_PHONE ? (
                <button type="button" className="neko-gifts__peek" onClick={() => onInfo(g)} aria-label={`${g.title} 설명 보기`}>
                  <Thumb g={g} size={64} />
                  <span className="neko-gifts__title">{g.title}</span>
                </button>
              ) : (
                <>
                  <Thumb g={g} size={64} />
                  <span className="neko-gifts__title">{g.title}</span>
                </>
              )}
              {g.placed && <GiftScale g={g} at={g.placed.at} />}
              <div className="neko-gifts__btns">
                {g.wear ? (
                  <button type="button" className="settings-btn neko-gifts__btn" onClick={() => (wearing(g) ? takeOff(g.wear!.slot) : putOn(g.id))}>
                    {wearing(g) ? "벗기기" : "입히기"}
                  </button>
                ) : (
                  <button type="button" className="settings-btn neko-gifts__btn" onClick={() => onAsk(askPlace(g))}>
                    {g.placed ? "옮기기" : g.frame ? "걸기" : "놓기"}
                  </button>
                )}
                {g.placed && (
                  <button type="button" className="settings-btn neko-gifts__btn" onClick={() => useNekoGifts.getState().place(g.id, null)}>치우기</button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <Pager {...paged} />
  </>);
}

export function NekoGiftPanel() {
  const all = useNekoGifts((s) => s.gifts);
  /** 선물 탭의 것: 프로그램은 실험 탭에만(무대에 놓이지 않는다), 폴라로이드는 사진첩 탭에만 보인다 */
  const gifts = useMemo(() => all.filter((g) => !g.program && !isPhoto(g)), [all]);
  const photos = useMemo(() => all.filter((g) => !g.program && isPhoto(g)), [all]);
  const [ask, setAsk] = useState<PlaceAsk | null>(null);
  /** 지금 입은 것(자리마다 하나 — neko/wear.ts) */
  const worn = useWorn();
  const wearing = (g: NekoGift) => !!g.wear && worn[g.wear.slot]?.id === g.id;
  const [tab, setTabState] = useState<GiftTab>(loadTab);
  const setTab = (t: GiftTab) => { setTabState(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* 저장 못 해도 지금은 바뀐다 */ } };
  // 다른 창(메인 창의 산책 기록)이 탭을 골라 열었다: 떠 있던 창도 그 탭으로(storage 는 다른 창에서 바꿨을 때만 온다)
  useEffect(() => {
    const onStore = (e: StorageEvent) => { if (e.key === TAB_KEY) setTabState(loadTab()); };
    window.addEventListener("storage", onStore);
    return () => window.removeEventListener("storage", onStore);
  }, []);
  /** 버릴지 묻는 중인 것(선물 또는 물어온 가구): 제목과 버리기 */
  const [drop, setDrop] = useState<{ title: string; run: () => void } | null>(null);
  const askDrop = (g: NekoGift) => setDrop({ title: g.title, run: () => useNekoGifts.getState().remove(g.id) });
  const drag = useGiftDrag();
  /** 폰: 설명을 펼친 선물. 맥은 칸에 올려 두면 툴팁으로 보지만 폰엔 '올려 둠'이 없다 */
  const [info, setInfo] = useState<NekoGift | null>(null);
  const [shownInfo, infoLeaving] = useLeaving(info);
  useEffect(() => { void useNekoGifts.getState().load(); }, []);
  // 최신순으로 한 쪽씩(격자 열 수 × PAGE_ROWS 줄 — Paged.tsx). 열 수를 재기 전엔 가장 좁은 폭(3열)으로. 쪽은 선물·사진첩 따로
  const [gridRef, cols] = useGridCols();
  const per = (cols || 3) * PAGE_ROWS;
  const pagedGifts = usePaged(useMemo(() => [...gifts].reverse(), [gifts]), per);
  const pagedPhotos = usePaged(useMemo(() => [...photos].reverse(), [photos]), per);

  return (
    <div className="neko-cz neko-cz--window">
      <div className="neko-cz__body neko-gifts__panel">
        <div className="neko-gifts__tabs">
          <Segmented<GiftTab> value={tab} onChange={setTab} options={TABS} />
        </div>
        {/* 탭을 바꾸면 그 탭 내용이 살짝 떠오르며 들어온다 */}
        <Swap id={tab} className="neko-gifts__swap">
        {tab === "furniture" ? (
          <FurnitureTab onDrop={(f) => setDrop({ title: f.title || "가구", run: () => void dropFurniture(f) })} onAsk={setAsk} />
        ) : tab === "programs" ? (
          <ProgramTab onDrop={askDrop} />
        ) : (<>
        {tab === "gifts" && import.meta.env.DEV && <GiftLab />}
        <GiftGrid
          list={tab === "photos" ? photos : gifts}
          noun={tab === "photos" ? "사진" : "선물"}
          paged={tab === "photos" ? pagedPhotos : pagedGifts}
          gridRef={gridRef}
          drag={drag}
          wearing={wearing}
          onAsk={setAsk}
          onDrop={askDrop}
          onInfo={setInfo}
        />
        </>)}
        </Swap>
      </div>
      {/* 폰: 선물 설명 카드(가구 탭은 맥·폰 다 제 탭 안에서 띄운다). 선물함 장 안에 그려 왼쪽 끝 손짓으로 장을 닫을 때 같이 움직인다 */}
      {shownInfo && (
        <GiftInfo
          leaving={infoLeaving}
          title={shownInfo.title}
          body={shownInfo.body}
          meta={metaOf(shownInfo, wearing(shownInfo))}
          art={<Thumb g={shownInfo} size={96} />}
          onDrop={() => { askDrop(shownInfo); setInfo(null); }}
          onClose={() => setInfo(null)}
        />
      )}
      <PlacePicker ask={ask} onClose={() => setAsk(null)} />
      {/* 버리기 확인. 처음 포커스는 취소, Esc 도 취소(Radix 가 Esc 를 먹어 창은 안 닫힌다). 버리면 windowSync 로 방·거실·마당에서도 빠진다 */}
      <AlertDialog.Root open={!!drop} onOpenChange={(open) => { if (!open) setDrop(null); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="update-overlay">
            <AlertDialog.Content className="update-dialog">
              <AlertDialog.Title className="update-dialog__title">
                {drop && `'${drop.title}'${josa(drop.title, "을/를").slice(drop.title.length)} 버리시겠습니까?`}
              </AlertDialog.Title>
              <AlertDialog.Description className="update-dialog__sub">되돌릴 수 없습니다.</AlertDialog.Description>
              <div className="update-dialog__actions">
                <AlertDialog.Cancel className="update-dialog__btn">취소</AlertDialog.Cancel>
                <AlertDialog.Action className="update-dialog__btn update-dialog__btn--danger" onClick={() => drop?.run()}>
                  버리기
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Overlay>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
