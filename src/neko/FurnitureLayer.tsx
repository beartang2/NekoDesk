import { useEffect, useRef, useState } from "react";
import { drawFurniture, furnitureBox, furnitureDirty } from "./engine/furniture-art";
import { furnitureSlots, hitDecorAt, motionLoop } from "./engine/decor-draw";
import { hasMotion, motionNow, setGlowSink } from "./engine/gift-shape";
import { stageS } from "./engine/stage-scale";
import { holdTops, placedAt, useNekoFurniture } from "./furniture";
import { decorItems, useNekoGifts } from "./gifts";
import { useAccent, useFurnitureHeld } from "./furnitureHost";
import { useSkyLight } from "./Wallpaper";
import { useDrawerShown, useShown } from "../lib/useShown";
import { usePixel } from "./usePixel";
import { dropLayerDot, layerDot, stageGrid, type LayerSlot } from "./engine/pixel-layer";

/** 꾹 누르기('치우기' 메뉴): 이만큼(ms) 이 거리(px) 안에서 누르고 있으면. 선물 '정리'와 같다 */
const HOLD_MS = 500, HOLD_SLOP = 8;

/**
 * 방·거실에 놓인 가구의 정지 그림 층(docs/neko-furniture.md §12): 고양이 무대 밑, 벽·창문 위. 놓거나 치울 때·조명이 바뀔 때·
 * 창밖 빛이 바뀔 때(1분)만 다시 그린다 — 가만히 있을 땐 프레임 비용이 없다. 활동 중 엔진이 직접 그리는 가구(도는 캣휠 등)는 뺀다.
 * 움직이는 도형(shape 의 mv)이 있는 자유 가구가 놓여 있을 때만 그 가구 칸만 1초 20장쯤 다시 그린다(나머지는 정지 그림 그대로 — 폰 배터리).
 * 움직임 줄이기면 멈춘 그림.
 * 도트 렌더(개발자 스위치, engine/pixel-layer): 가구를 낮은 해상도 버퍼에 그려 도트로 바꿔 내보낸다 — 그림이 바뀔 때만(위와 같은 주기). 선명이면
 * 조명의 빛 웅덩이는 도트로 안 바꾸고 따로 부드러운 캔버스에 깐다(빛은 번져야 하니까 — 몸만 도트).
 * 켜진 조명은 둘레에 따뜻한 빛 웅덩이(밤일수록 진하게, §8).
 * 상자·캣휠도 두 겹 다 그린다(고양이 뒤) — 고양이가 들어가 있을 때만 엔진이 앞 겹을 고양이 위에 한 번 더 그린다.
 * still(고양이가 이 자리에 없는 빈 방): 가구를 꾹 누르거나 우클릭하면 onMenu(그 가구 오른쪽 위) —
 * 고양이가 있으면 엔진이 furnitureMenu 로 알린다. 선물 위면 선물 몫이다
 */
export function FurnitureLayer({ place, still = false, onMenu }: {
  place: "sidebar" | "dock";
  still?: boolean;
  onMenu?: (m: { id: string; x: number; y: number }) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null), lightRef = useRef<HTMLCanvasElement>(null);
  const slot = useRef<LayerSlot>({});
  const pixel = usePixel(), smooth = !!pixel?.p.sharp; // 선명: 빛 웅덩이는 부드러운 캔버스에 따로
  const [size, setSize] = useState({ w: 0, h: 0 });
  const items = useNekoFurniture((s) => s.items);
  const held = useFurnitureHeld(), sky = useSkyLight(), accent = useAccent();
  useShown(); // 다시 보이면 다시 그린다(아래 그리기는 그릴 때마다 돈다) — iOS 가 뒤에 있는 동안 캔버스를 비울 수 있다
  // 폰: 방(사이드바)은 대화 목록 장 안이라 장이 닫히면 안 보인다 — 그동안은 계속 그리지 않는다. 거실(dock)은 늘 보인다
  const seen = useDrawerShown() || place !== "sidebar";
  useEffect(() => { void useNekoFurniture.getState().load(); }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 그린 자리(칸 가운데·바닥, 칸 맞춤 크기). 누르기 판정과 '치우기' 버튼 자리에도 쓴다
  const { w, h } = size, floorY = h - 6, S = w && h ? stageS(w, floorY, place) : 1;
  const slots = furnitureSlots(place, w);
  const placed = placedAt(items, place).flatMap((f) => { // 자유 가구는 제 모양(shape)으로
    const slot = slots[f.place!.slot];
    if (!slot) return [];
    const b = furnitureBox(f.kind, S, slot.w, f.shape);
    if (!b.w) return [];
    return [{ f, x: slot.x, slotW: slot.w, u: b.u, box: { x: slot.x - b.w / 2, y: floorY - b.h, w: b.w, h: b.h } }];
  });

  useEffect(() => {
    const cv = ref.current;
    if (!cv || !w || !h) return;
    // 도트 렌더면 그리는 곳은 낮은 해상도 버퍼(dd.ctx)이고 칸 수는 무대와 같다. 아니면 예전 그대로
    const dd = pixel ? layerDot(slot.current, cv, pixel.p) : null;
    if (!pixel) dropLayerDot(slot.current);
    const g = dd ? dd.ctx : cv.getContext("2d");
    if (!g) return;
    const dpr = pixel ? (pixel.p.sharp ? 2 : 1) / pixel.dot : Math.min(window.devicePixelRatio || 1, 2);
    if (dd) { const gr = stageGrid(w, h, pixel!.dot); dd.size(gr.nx, gr.ny); }
    else if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const lcv = lightRef.current, lg = smooth && lcv ? lcv.getContext("2d") : null; // 빛 웅덩이 전용(부드럽게)
    if (lcv && !lg && lcv.width) { lcv.width = 0; lcv.height = 0; }
    if (lcv && lg) { const ld = Math.min(window.devicePixelRatio || 1, 2); if (lcv.width !== Math.round(w * ld) || lcv.height !== Math.round(h * ld)) { lcv.width = Math.round(w * ld); lcv.height = Math.round(h * ld); } }
    const dark = !document.documentElement.classList.contains("light");
    /** 다 그린다. only = 그 칸들만 지우고 다시 그린다(움직이는 가구 — 겹친 이웃·빛 웅덩이도 그 칸 안에서 같이) */
    const paint = (t: number | null, only?: { x: number; y: number; w: number; h: number }[]) => {
      dd?.begin(!!only); // 일부만 다시 그리는 때는 버퍼의 나머지를 그대로 둔다
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.save();
      if (only) { g.beginPath(); for (const b of only) g.rect(b.x, b.y, b.w, b.h); g.clip(); }
      g.clearRect(0, 0, w, h);
      // 선명 도트: 빛(웅덩이·스스로 빛나는 가구의 빛무리)은 도트로 안 바꾸고 부드러운 빛 캔버스에 — 일부만 다시 그릴 땐 그 칸만 지우고 다시 얹는다
      const pool = lg ?? g, ld = Math.min(window.devicePixelRatio || 1, 2);
      if (lg) {
        lg.save(); lg.setTransform(ld, 0, 0, ld, 0, 0);
        if (only) { lg.beginPath(); for (const b of only) lg.rect(b.x, b.y, b.w, b.h); lg.clip(); }
        lg.clearRect(0, 0, w, h);
        const k = pixel!.dot / (pixel!.p.sharp ? 2 : 1) * ld; // 도트 버퍼 px → 빛 캔버스 px
        setGlowSink((m, cx, cy, r, rgb) => {
          lg.save(); lg.setTransform(k * m.a, k * m.b, k * m.c, k * m.d, k * m.e, k * m.f);
          const gr = lg.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
          gr.addColorStop(0, `rgba(${rgb},0.5)`); gr.addColorStop(0.55, `rgba(${rgb},0.2)`); gr.addColorStop(1, `rgba(${rgb},0)`);
          lg.fillStyle = gr; lg.beginPath(); lg.arc(cx, cy, r, 0, Math.PI * 2); lg.fill(); lg.restore();
        });
      }
      for (const p of placed) {
        if (p.f.kind !== "lamp" || !p.f.lamp || held.has(p.f.id)) continue;
        const a = Math.min(0.32, 0.06 + (1 - sky.light) * 0.26 + sky.glow * 0.14), r = 160 * S, cy = floorY - 140 * S;
        const gr = pool.createRadialGradient(p.x, cy, 0, p.x, cy, r);
        gr.addColorStop(0, `rgba(255,217,143,${a})`); gr.addColorStop(1, "rgba(255,217,143,0)");
        pool.fillStyle = gr; pool.fillRect(p.x - r, cy - r, r * 2, r * 2);
      }
      try {
        for (const p of placed) {
          if (held.has(p.f.id)) continue;
          drawFurniture(g, p.f.kind, p.x, floorY, S, {
            slotW: p.slotW, on: !!p.f.lamp, accent, shape: p.f.shape, t,
            layer: "all", shadow: dark ? "rgba(0, 0, 0, 0.32)" : "rgba(20, 14, 24, 0.18)",
          });
        }
      } finally { if (lg) { setGlowSink(null); lg.restore(); } }
      g.restore();
      dd?.end();
    };
    paint(motionNow());
    // 움직이는 가구(엔진이 맡은 것은 엔진이 그린다): 그 칸(흔들림·그림자·움직이는 빛무리 몫만큼 넉넉히)만 계속 다시 그린다
    const moving = placed.filter((p) => !held.has(p.f.id) && hasMotion(p.f.shape)).map((p) => furnitureDirty(p.box, p.x, floorY, p.u, p.f.shape));
    if (moving.length && seen) return motionLoop((t) => paint(t, moving));
  });

  // 빈 방: 가구를 꾹 누르거나 우클릭하면 '치우기'. 선물 그림(RoomGifts)이 위에 있어 화면 전체의 눌림에서 고른다(선물 위면 건너뛴다)
  const live = useRef({ placed, onMenu, w, floorY, S });
  live.current = { placed, onMenu, w, floorY, S };
  useEffect(() => {
    if (!still) return;
    let hold: { t: number; x: number; y: number; id: string } | null = null;
    const at = (e: MouseEvent) => {
      const r = ref.current?.getBoundingClientRect();
      if (!r?.width) return null;
      const x = e.clientX - r.left, y = e.clientY - r.top, L = live.current;
      const p = [...L.placed].reverse().find((q) => x >= q.box.x && x <= q.box.x + q.box.w && y >= q.box.y && y <= q.box.y + q.box.h);
      if (!p) return null;
      // 선물이 먼저(가구 위에 얹힌 것도 — 그 면 자리로 잰다)
      const tops = holdTops(useNekoFurniture.getState().items, place, L.w, L.floorY, L.S);
      if (hitDecorAt(decorItems(useNekoGifts.getState().gifts, place), { W: L.w, floorY: L.floorY, scale: L.S, tops }, x, y) !== null) return null;
      return { p, x, y };
    };
    const open = (id: string) => {
      const p = live.current.placed.find((q) => q.f.id === id);
      if (p) live.current.onMenu?.({ id, x: p.box.x + p.box.w, y: p.box.y });
    };
    const onContext = (e: MouseEvent) => { const hit = at(e); if (hit) { e.preventDefault(); open(hit.p.f.id); } };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return; // 마우스는 우클릭만
      const hit = at(e);
      if (!hit) return;
      hold = { t: window.setTimeout(() => { if (hold) { open(hold.id); hold = null; } }, HOLD_MS), x: e.clientX, y: e.clientY, id: hit.p.f.id };
    };
    const cancel = () => { if (hold) { clearTimeout(hold.t); hold = null; } };
    const onMove = (e: PointerEvent) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) cancel(); };
    window.addEventListener("contextmenu", onContext, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", cancel, true);
    window.addEventListener("pointercancel", cancel, true);
    return () => {
      cancel();
      window.removeEventListener("contextmenu", onContext, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", cancel, true);
      window.removeEventListener("pointercancel", cancel, true);
    };
  }, [still, place]);

  return (
    <>
      <canvas ref={lightRef} className="neko-furniture" aria-hidden="true" style={smooth ? undefined : { display: "none" }} />
      <canvas ref={ref} className="neko-furniture" aria-hidden="true" />
    </>
  );
}
