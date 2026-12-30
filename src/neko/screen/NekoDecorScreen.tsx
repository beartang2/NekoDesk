import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { decorBoxes, dragDecor, drawDecor, fallStep, glideStep, hangStep, HANG_SLOP, hitDecorAt, isRunner, motionLoop, movingBoxes, normRot, rollStep, runHop, runKick, spotOf, throwVel, RUN_REST, THROW_MAX, THROW_MIN, THROW_STILL, type DecorDrag, type DecorItem, type HangState } from "../engine/decor-draw";
import { otherAt, reaches, slipStep } from "../engine/carry";
import { isGrabPress } from "../engine/press";
import { hasMotion, onShapeImage, setShapeAccent } from "../engine/gift-shape";
import { onStir, stir } from "../engine/stir";
import { isXmasId } from "../xmasDay";
import { snowLayer, type SnowView } from "../engine/snowman";
import type { NekoDecorSpot } from "../engine/neko-engine";
import { useKeepInside } from "../keepInside";
import { carryOut, type CarryMsg, type Other } from "./carryOut";
import { useLeaving } from "../../components/Fold";
import "./NekoScreen.css";

/**
 * 마당 선물 창(`neko-decor-<모니터 UUID>`, docs/neko-screen-mode.md §8-1): 모니터 하나를 덮고 그 모니터에 놓인 선물을
 * 그린다. 고양이가 어디 있든 같다 — 고양이 창은 한 층 위에 고양이만, 갖고 노는 동안 잡은 선물만 그린다.
 *
 * - 그림은 메인 창이 바뀔 때만 보낸다(`neko-decor-items`). 받을 때·끄는 동안만 그린다. 움직이는 물건(shape 의 mv)이 놓여 있을 때만
 *   그 물건 칸만 1초 20장쯤 다시 그린다(motionLoop·movingBoxes) — 없으면 계속 도는 그리기는 없다.
 * - 혼자 달리는 물건(shape.run, 바닥에 놓인 것): 쉬다가 가끔 이 모니터 바닥을 짧게 달리다 선다(모니터 끝에서 튕긴다 — 넘지 않는다).
 *   선 자리는 던진 것처럼 저장하고(`neko-decor-move`) 고양이가 보면 쫓게 알린다(`neko-decor-thrown` self). 움직임 줄이기면 안 달린다.
 * - 클릭: 그린 선물 칸을 Rust 에 알려 두면(`neko_decor_boxes`) 커서가 그 안일 때만 이 창이 받는다. 나머지는 뒤로 흘린다.
 * - 끌어 옮기기 → 메인 창 `neko-decor-move`. 끄는 중 다른 모니터에 걸치면 그 모니터 선물 창이
 *   걸친 만큼 같이 그리고(`neko-decor-carry`·`neko-snowman-carry`, carryOut), 거기서 놓으면 `neko-screen-put-on` 으로 그 모니터로. 우클릭 '정리' → `neko-screen-put`(선물함으로).
 * - 액자만 건다(0.1.32, 사용자: 마당에선 물건이 다 액자처럼 공중에 걸렸다): 액자 아닌 걸 공중에 놓으면 방처럼 이 모니터 바닥(Dock 위)으로
 *   떨어지고(fallStep), 빨리 놓으면 날아가 구르다(rollStep, 모니터 양끝에서 튕김 — 모니터를 넘지 않는다) 선 자리·각도를 저장한다.
 *   서면 메인 창에 `neko-decor-thrown` — 고양이가 이 모니터 가까이 있으면 쫓아가 친다. 액자는 떨어지지 않는다(사용자): 공중에 놓으면
 *   그 자리에 걸고, 던지면 중력 없이 미끄러지다(glideStep) 선 자리에 건다 — 떨어지는 건 고양이가 쳤을 때만. 겹치면 나중에 놓은 액자가 위. 선물함·다른 모니터에서 공중에 놓은 것은 메인 창이
 *   바닥 자리로 저장하고 `neko-decor-fall`(놓은 점)을 보낸다 — 여기서 거기부터 떨어지는 모습만 보인다. 창 윗면엔 안 얹는다(창은 움직이고 닫힌다)
 */
interface DecorFrame { items: DecorItem[]; others?: Other[]; W: number; H: number; floorY: number; scale: number; dark: boolean; screen: string; accent?: string; pixel?: "small" | "normal" | "large" | null }
/** 다른 모니터에서 끌려 와 여기 걸친 물건(이 창 px) */
interface Guest { item: DecorItem; x: number; bottom: number; ring: number }
interface SnowGuest { view: SnowView; from: [number, number]; to: [number, number] }
type Box = [number, number, number, number];

/** '정리' 버튼이 저절로 닫히는 때(화면 창과 같다) */
const MENU_MS = 6000;
/** 여기에 놓인 물건이 이만큼 안 오면(메인 창이 못 옮겼다) 들려 있던 그림을 치운다 */
const STAY_MS = 1000;
/** 선물 칸 둘레 여유(누르기 판정, hitDecorAt 과 비슷하게) */
const PAD = 4;

export function NekoDecorScreen() {
  const ref = useRef<HTMLCanvasElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const snowRef = useRef<HTMLCanvasElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [shownMenu, menuLeaving] = useLeaving(menu); // 닫힐 땐 잠깐 붙들어 옅어지며 나간다
  useKeepInside(menuRef, menu); // 화면 가장자리에서 열어도 창 안에 다 보이게
  // 메뉴 버튼 칸도 Rust 에 알려야 누를 수 있다(렌더 뒤에 잰다)
  const menuBox = useRef<Box | null>(null);
  const sendBoxes = useRef<() => void>(() => {});
  const putAway = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    const r = menuRef.current?.getBoundingClientRect();
    menuBox.current = r ? [r.left, r.top, r.width, r.height] : null;
    sendBoxes.current();
    if (!menu) return;
    const t = setTimeout(() => setMenu(null), MENU_MS);
    return () => clearTimeout(t);
  }, [menu]);

  useEffect(() => {
    let f: DecorFrame | null = null;
    // 남은 눈사람(neko/snowman): 선물 아래 캔버스 하나. 누르면 부서지고 메인 창에 알린다
    const snow = snowRef.current ? snowLayer(snowRef.current, { onChange: () => send(), still: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches }) : null;
    // 끄는 중: 끄는 물건, 누른 자리와 물건 바닥 가운데의 차이, 지금 자리(이 창 px)와 크기, 놓을 자리(움직였을 때만 — on 모니터의 자리),
    // on = 커서가 올라간 다른 모니터(없으면 이 모니터), slip = 모니터를 건너며 튄 만큼(미끄러져 없어진다)
    let drag: { item: DecorItem; dx: number; dy: number; x: number; bottom: number; spot: NekoDecorSpot | null; vx: number; vy: number; mt: number; sx: number; sy: number; started: boolean; hang: HangState | null; pid: number; w: number; h: number; on: Other | null; slip: [number, number] } | null = null;
    let hangTick = 0, slideRaf = 0;
    const carry = carryOut<Guest>("neko-decor-carry"), carrySnow = carryOut<SnowGuest>("neko-snowman-carry");
    let guest: Guest | null = null, guestN = 0, guestStay = 0, snowN = 0, snowStay = 0;
    let snowView: SnowView | null = null;
    // 눈사람 끌기(사용자 2026-12-21): 눌렀다(started 전) → 8px 넘게 끌면 집어 들고(started) 손을 따라온다. 안 끌고 떼면 예전처럼 부서진다
    let sdrag: { pid: number; sx: number; sy: number; started: boolean; on: Other | null } | null = null;
    // 떨어지거나 굴러가는 중인 것(이 창이 그린다): 지금 자리·각도, 다 서면 끝(done)
    let fly: { id: string; x: number; bottom: number; rot: number; done: () => void } | null = null, flyRaf = 0;
    // 메인 창이 알린 '여기서 떨어진다'(neko-decor-fall) — 그 선물이 이 창 목록에 오면 보인다
    let fallHint: { id: string; x: number; y: number; at: number } | null = null;
    let sent = "";
    /** 커서가 올라간 다른 모니터 */
    const under = (e: PointerEvent): Other | null => f?.others?.[otherAt(f.others.map((o) => o.rect), e.clientX, e.clientY)] ?? null;
    const geom = (fr: DecorFrame) => ({ W: fr.W, floorY: fr.floorY, scale: fr.scale });
    let stopMotion: (() => void) | null = null;
    let ranAt = -Infinity; // 혼자 달리는 물건이 마지막으로 달린 때(performance.now)
    let kicked: { id: string; until: number } | null = null; // 톡 건드린 것 — 고양이가 아직 잡고 있으면(목록에서 빠짐) 돌아온 뒤에 달린다
    const sOf = (fr: DecorFrame) => Math.min(1.4, Math.max(0.35, fr.scale)); // decor-draw geomOf 와 같은 묶음
    // 끄는 사이 고양이가 그 선물을 잡아(decorHeld) 목록에서 빠져도 놓을 때까지 손에 둔다
    const shown = (fr: DecorFrame) => [drag?.item, guest?.item].reduce<DecorItem[]>((all, it) => (it && !all.some((d) => d.id === it.id) ? [...all, it] : all), fr.items);

    const send = () => {
      if (!f || drag || sdrag?.started) return; // 끄는 동안은 Rust 가 놓을 때까지 받는다
      const still = fly ? f.items.filter((d) => d.id !== fly?.id) : f.items; // 움직이는 건 칸이 없다(서면 다시 알린다)
      const boxes: Box[] = decorBoxes(still, geom(f)).map((b) => [b.x - PAD, b.y - PAD, b.w + 2 * PAD, b.h + 2 * PAD]);
      if (menuBox.current) boxes.push(menuBox.current);
      if (snow) boxes.push(...snow.boxes());
      const key = JSON.stringify(boxes);
      if (key === sent) return;
      sent = key;
      void invoke("neko_decor_boxes", { boxes }).catch(() => {});
    };
    sendBoxes.current = send;
    const draw = () => {
      if (!f || !ref.current) return;
      const lifts: DecorDrag[] = guest ? [{ id: guest.item.id, x: guest.x, bottom: guest.bottom, ring: guest.ring, free: true }] : [];
      if (drag) {
        const { item, w, h, started, slip } = drag, x = drag.x + slip[0], bottom = drag.bottom + slip[1], ring = drag.hang?.p ?? 0;
        lifts.push({ id: item.id, x, bottom, ring, free: true });
        carry.show(started ? (f.others ?? []).filter((o) => reaches(o.rect, x, bottom, w, h)) : [], (o) => ({ item, x: x - o.rect[0], bottom: bottom - o.rect[1], ring }));
      } else {
        carry.end();
        if (fly) lifts.push({ id: fly.id, x: fly.x, bottom: fly.bottom, fly: true, rot: fly.rot });
      }
      drawDecor(ref.current, shown(f), { ...f, dpr: window.devicePixelRatio || 1, drag: lifts });
      send();
      // 건드려서 움직이는 물건이 있는 동안만 그 칸을 다시 그린다(engine/stir. 끄거나 날아가는 동안은 위 그리기가 매 프레임 돈다)
      stopMotion ??= motionLoop(() => (f?.items ?? []).filter((d) => hasMotion(d.shape)).map((d) => d.id), () => {
        if (!f || !ref.current || drag || fly || guest) return;
        const dirty = movingBoxes(f.items, geom(f));
        if (dirty.length) drawDecor(ref.current, f.items, { ...f, dpr: window.devicePixelRatio || 1, dirty });
      });
      tryRun();
    };
    /** 톡 건드린 혼자 달리는 물건(shape.run)을 달리게 한다. 내가 눌렀든 고양이가 쳤든(고양이 창이 알린다 — neko/stirSync) 같다 */
    const tryRun = () => {
      const k = kicked, now = performance.now(), d = k && f?.items.find((q) => q.id === k.id);
      if (!k || now > k.until) { kicked = null; return; }
      if (!f || !d || drag || fly) return;
      kicked = null;
      const b = decorBoxes([d], geom(f))[0];
      if (!b || !isRunner(d) || now - ranAt < RUN_REST * 1000 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      ranAt = now;
      fall(d, b.x + b.w / 2, f.floorY, runKick(b.x + b.w / 2, { W: f.W, S: sOf(f) }), 0, true, true, true);
    };
    const offStir = onStir((id, { kick }) => { if (kick) { kicked = { id, until: performance.now() + 2000 }; tryRun(); } });
    /** 메인 창이 다시 보내기 전에 바로 그려 둔다(놓은 자리로·치운 건 빼고) */
    const edit = (id: string, spot: NekoDecorSpot | null) => {
      if (!f) return;
      f = { ...f, items: spot ? f.items.map((d) => (d.id === id ? { ...d, rot: 0, ...spot } : d)) : f.items.filter((d) => d.id !== id) }; // 각도 없는 자리 = 똑바로
    };
    /**
     * item 을 (x, bottom) 에서 (vx, vy) 로 떨어뜨린다 — roll 이면 내려앉은 뒤 굴러가다 선다. save 면 선 자리(바닥 u·굴러 돈 각도)를
     * 메인 창에 저장하고, 던진 것이면 고양이가 쫓게 알린다. save 가 아니면(neko-decor-fall) 이미 저장된 바닥 자리로 떨어지는 모습만.
     * run = 혼자 달리기(shape.run): 구르지 않고(각도 그대로) 통통 뛰며 간다
     */
    const fall = (item: DecorItem, x: number, bottom: number, vx: number, vy: number, roll: boolean, save: boolean, run = false) => {
      if (!f) return;
      settleFly();
      const fr = f, S = sOf(fr), g = { W: fr.W, floorY: fr.floorY, S }, h = decorBoxes([item], geom(fr))[0]?.h ?? 0;
      const st = { x, bottom, vx, vy };
      let rolling: { x: number; vx: number; rot: number } | null = null, last = performance.now();
      const done = () => {
        cancelAnimationFrame(flyRaf);
        const at = fly;
        fly = null;
        if (at && save && f) {
          const r = Math.round(at.rot * 100) / 100;
          const spot: NekoDecorSpot = { surface: "floor", u: spotOf(at.x, f.floorY, h, g).u, ...(r ? { rot: r } : {}) };
          void emitTo("main", "neko-decor-move", { id: item.id, screen: f.screen, ...spot }).catch(() => {});
          if (roll) void emitTo("main", "neko-decor-thrown", { id: item.id, screen: f.screen, from: x, ...(run ? { self: true } : {}) }).catch(() => {}); // from: 손을 놓은 x
          edit(item.id, spot);
        }
        draw();
      };
      const rot0 = run ? normRot((item as { rot?: number }).rot) : 0;
      fly = { id: item.id, x, bottom, rot: rot0, done };
      const tick = (now: number) => {
        const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); // 첫 장은 rAF 시각이 시작 시각보다 이를 수 있다 — 뒤로 가지 않게
        last = now;
        if (!fly) return;
        if (rolling) {
          const stop = rollStep(rolling, dt, g, h);
          if (run) rolling.rot = rot0;
          fly = { ...fly, x: rolling.x, bottom: g.floorY - (run && !stop ? runHop(rolling.x, S) : 0), rot: rolling.rot };
          if (stop) { done(); return; }
        } else if (fallStep(st, dt, g)) {
          fly = { ...fly, x: st.x, bottom: st.bottom };
          if (!roll || Math.abs(st.vx) <= 8 * S) { done(); return; }
          rolling = { x: st.x, vx: st.vx, rot: rot0 };
        } else fly = { ...fly, x: st.x, bottom: st.bottom };
        draw();
        flyRaf = requestAnimationFrame(tick);
      };
      flyRaf = requestAnimationFrame(tick);
    };
    /**
     * 던진 액자: 중력 없이 미끄러지다 선 자리에 건다(사용자: 던진 액자는 멈춘 자리에 걸린다 — 떨어지는 건 고양이가 쳤을 때만).
     * 선 자리를 끌기와 같은 규칙으로 읽어(dragDecor — 바닥 가까이면 바닥, 높으면 공중에 건다) 메인 창에 저장한다. 고양이는 쫓지 않는다
     */
    const glide = (item: DecorItem, x: number, bottom: number, vx: number, vy: number) => {
      if (!f) return;
      settleFly();
      const fr = f, S = sOf(fr), g = { W: fr.W, floorY: fr.floorY, S }, h = decorBoxes([item], geom(fr))[0]?.h ?? 0;
      const st = { x, bottom, vx, vy };
      let last = performance.now();
      const done = () => {
        cancelAnimationFrame(flyRaf);
        const at = fly;
        fly = null;
        const spot = at && f ? dragDecor(shown(f), geom(f), item.id, at.x, at.bottom)?.spot : null;
        if (spot && f) {
          void emitTo("main", "neko-decor-move", { id: item.id, screen: f.screen, ...spot }).catch(() => {});
          edit(item.id, spot);
        }
        draw();
      };
      fly = { id: item.id, x, bottom, rot: 0, done };
      const tick = (now: number) => {
        const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
        last = now;
        if (!fly) return;
        const stop = glideStep(st, dt, g, h);
        fly = { ...fly, x: st.x, bottom: st.bottom };
        if (stop) { done(); return; }
        draw();
        flyRaf = requestAnimationFrame(tick);
      };
      flyRaf = requestAnimationFrame(tick);
    };
    /** 움직이던 것을 지금 자리에 세운다(다른 걸 누르거나 창이 닫힐 때) */
    const settleFly = () => { fly?.done(); };
    /** 메인 창이 알린 떨어질 점: 그 선물이 바닥 자리로 목록에 오면 거기서부터 떨어뜨린다(2초 안에 안 오면 버린다) */
    const tryFallHint = () => {
      const hint = fallHint, item = hint && f?.items.find((d) => d.id === hint.id);
      if (!hint || Date.now() - hint.at > 2000) { fallHint = null; return; }
      if (!item || item.surface !== "floor" || !f) return;
      fallHint = null;
      const h = decorBoxes([item], geom(f))[0]?.h ?? 0;
      fall(item, hint.x, Math.min(f.floorY, hint.y + h / 2), 0, 0, false, false);
    };
    putAway.current = (id) => {
      void emitTo("main", "neko-screen-put", id).catch(() => {});
      edit(id, null);
      draw();
    };

    // 액자 창(벽에 건 것만, 앱 창 아래 층): 끄는 동안만 앱 창 위로 올린다(neko_wall_lift — 사용자: 끄는 동안은 맨 위여도 된다)
    const wallWin = getCurrentWindow().label.startsWith("neko-wall-");
    const lift = (on: boolean) => { if (wallWin) void invoke("neko_wall_lift", { on }).catch(() => {}); };
    /** 모니터를 건너며 튄 만큼을 미끄러져 없앤다 */
    const slide = () => {
      cancelAnimationFrame(slideRaf);
      let last = performance.now();
      const tick = (now: number) => {
        if (!drag) return;
        const more = slipStep(drag.slip, Math.max(0, Math.min(0.05, (now - last) / 1000)));
        last = now; draw();
        if (more) slideRaf = requestAnimationFrame(tick);
      };
      slideRaf = requestAnimationFrame(tick);
    };
    /** 든 것을 그 모니터에 놓았다: 저장은 메인 창이 한다. 그 모니터 선물 창은 놓인 물건이 올 때까지 들려 있던 그림을 둔다 */
    const leaveTo = (on: Other, id: string, send: () => void) => { send(); carry.end(on.id); edit(id, null); draw(); };
    const onDown = (e: PointerEvent) => {
      if (!f || !isGrabPress(e) || (e.target as Element | null)?.closest?.("button")) return;
      const id = hitDecorAt(f.items, geom(f), e.clientX, e.clientY);
      if (id !== null && id === fly?.id) return; // 날아가는 것의 옛 칸(그림은 이미 떠났다)
      settleFly(); // 다른 걸 잡으면 날던 건 그 자리에 선다(그리는 손이 하나다)
      const b = id === null ? undefined : decorBoxes(f.items, geom(f)).find((o) => o.id === id);
      const item = f.items.find((d) => d.id === id);
      if (!b || !item) {
        // 선물이 아니면 눈사람을 눌렀나: 안 끌고 떼면 부서지고(onUp), 끌면 집어 들어 옮긴다(이 모니터 안이나 다른 모니터로 — 선물과 같다)
        if (snow?.grab(e.clientX, e.clientY)) {
          sdrag = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, started: false, on: null };
          setMenu(null);
          try { ref.current?.setPointerCapture(e.pointerId); } catch { /* 없어도 Rust 가 놓을 때까지 받는다 */ }
        }
        return;
      }
      stir(item.id); // 움직이는 물건은 건드리면 움직인다
      const x = b.x + b.w / 2, bottom = b.y + b.h;
      drag = { item, dx: e.clientX - x, dy: e.clientY - bottom, x, bottom, spot: null, vx: 0, vy: 0, mt: performance.now(), sx: e.clientX, sy: e.clientY, started: false, hang: null, pid: e.pointerId, w: b.w, h: b.h, on: null, slip: [0, 0] };
      // 벽에 걸기(방·거실과 같은 규칙 — decor-draw hangStep): 끌기 시작한 뒤 공중의 한 자리에 가만히 있으면 링이 차고, 다 차면 그 자리에 건다
      // (마당엔 벽이 없어 바닥에서 WALL_GAP 넘게 뜬 곳이 다 걸 자리다 — 압정으로 공중에). 가만히 있으면 포인터 사건이 안 오니 틈틈이 본다
      clearInterval(hangTick);
      hangTick = window.setInterval(() => {
        const d = drag;
        if (!d || !f) { clearInterval(hangTick); return; }
        const was = d.hang?.p ?? 0;
        d.hang = hangStep(d.hang, { x: d.x, bottom: d.bottom, wall: !isXmasId(d.item.id) && d.spot?.surface === "wall", started: d.started }, performance.now()); // 크리스마스 꾸밈은 안 건다(바닥에만 선다)
        const ring = d.hang?.p ?? 0;
        if (ring >= 1 && d.spot) {
          clearInterval(hangTick); drag = null; lift(false);
          try { ref.current?.releasePointerCapture(d.pid); } catch { /* 이미 끝난 포인터 */ }
          const { on, spot, item: { id } } = d, tell = (screen: string) => void emitTo("main", "neko-decor-move", { id, screen, ...spot }).catch(() => {});
          if (on) leaveTo(on, id, () => tell(on.id));
          else { tell(f.screen); edit(id, spot); draw(); }
        } else if (ring !== was) draw();
      }, 40);
      lift(true);
      setMenu(null);
      try { ref.current?.setPointerCapture(e.pointerId); } catch { /* 없어도 Rust 가 놓을 때까지 받는다 */ }
      draw();
    };
    const onMove = (e: PointerEvent) => {
      if (sdrag && snow) {
        if (!sdrag.started && Math.hypot(e.clientX - sdrag.sx, e.clientY - sdrag.sy) > HANG_SLOP) sdrag.started = true;
        if (!sdrag.started) return;
        const on = (sdrag.on = under(e)), S = f ? sOf(f) : 1;
        snow.move(e.clientX, e.clientY, on?.rect);
        const h = snow.holding();
        if (h && snowView) carrySnow.show((f?.others ?? []).filter((o) => o === on || reaches(o.rect, ...h.from, 130 * S, 220 * S)), ({ rect: [ox, oy, W, H, ground] }) =>
          ({ view: { ...snowView!, W, H, floorY: ground - oy }, from: [h.from[0] - ox, h.from[1] - oy], to: [h.to[0] - ox, h.to[1] - oy] }));
        return;
      }
      if (!drag || !f) return;
      if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > HANG_SLOP) drag.started = true; // 끌기 시작
      // 커서가 있는 모니터 안으로 묶는다. 다른 모니터로 건너는 순간 자리가 튀는 만큼은 미끄러진다
      const on = under(e), [ox, oy, W, , ground] = on?.rect ?? [0, 0, f.W, f.H, f.floorY];
      const at = dragDecor(shown(f), { W, floorY: ground - oy, scale: f.scale }, drag.item.id, e.clientX - drag.dx - ox, e.clientY - drag.dy - oy);
      const r = at && { ...at, x: at.x + ox, bottom: at.bottom + oy };
      if (r && on?.id !== drag.on?.id) { drag = { ...drag, on, x: r.x, bottom: r.bottom, slip: [drag.slip[0] + drag.x - r.x, drag.slip[1] + drag.bottom - r.bottom] }; slide(); }
      if (r) {
        const now = performance.now(), ds = Math.max(0.008, (now - drag.mt) / 1000); // 놓을 때 던지는 빠르기
        drag = { ...drag, x: r.x, bottom: r.bottom, w: r.w, h: r.h, spot: r.spot, vx: (drag.vx + (r.x - drag.x) / ds) / 2, vy: (drag.vy + (r.bottom - drag.bottom) / ds) / 2, mt: now };
      }
      draw();
    };
    const onUp = (e: PointerEvent) => {
      if (sdrag) { // 눈사람을 눌렀다 뗐다
        const sd = sdrag;
        sdrag = null;
        try { ref.current?.releasePointerCapture(sd.pid); } catch { /* 이미 끝난 포인터 */ }
        if (!sd.started) { // 안 끌었다: 눌러서 부순다
          const broke = snow?.hit(sd.sx, sd.sy);
          if (broke) void emitTo("main", "neko-snowman-broke", { id: broke }).catch(() => {});
        } else {
          const held = snow?.holding();
          if (sd.on && held) { // 다른 모니터 위에서 놓았다: 그 모니터로 옮긴다(잡은 점도 알려 놓은 높이부터 떨어지게)
            const { id: screen, rect: [ox, oy] } = sd.on;
            void emitTo("main", "neko-screen-put-on", { id: held.id, screen, x: e.clientX - ox, y: e.clientY - oy, gx: held.gx, gy: held.gy }).catch(() => {});
            carrySnow.end(screen);
            snow?.leave();
          } else {
            const r = snow?.release(); // 이 모니터 안: 바닥으로 내려앉고 그 자리를 저장한다
            if (r) void emitTo("main", "neko-snowman-move", { id: r.id, u: r.u, ...(f ? { screen: f.screen } : {}) }).catch(() => {});
          }
        }
        carrySnow.end();
        send();
        return;
      }
      if (!drag) return;
      const { item: it, item: { id } } = drag, d = drag;
      clearInterval(hangTick);
      if (d.on) { // 다른 모니터 위에서 놓았다: 물건 가운데가 있던 자리로
        const { on } = d, [ox, oy] = on.rect;
        lift(false); drag = null;
        leaveTo(on, id, () => void emitTo("main", "neko-screen-put-on", { id, screen: on.id, x: d.x - ox, y: d.bottom - oy - d.h / 2 }).catch(() => {}));
        return;
      }
      if (isXmasId(id)) { // 크리스마스 꾸밈: 선물처럼 모니터에 붙는다(사용자 2026-12-21) — 끌어서 이 모니터 안이나 다른 모니터로 옮긴다. 던지지 않고 바닥에 내려앉는다. 안 끌고 뗐으면 눌러 보기(상자 열기)
        lift(false); drag = null;
        if (!d.started) { void emitTo("main", "neko-decor-tap", id).catch(() => {}); draw(); return; }
        if (d.spot && f) {
          if (f.floorY - d.bottom > 1) fall(it, d.x, d.bottom, 0, 0, false, true); // 공중에서 놓았다: 내려앉아 선 자리를 저장한다
          else { const sp = { surface: "floor" as const, u: d.spot.u }; void emitTo("main", "neko-decor-move", { id, screen: f.screen, ...sp }).catch(() => {}); edit(id, sp); draw(); }
        } else draw();
        return;
      }
      // 끌지 않고 뗀 것(걸린 것을 누르기만 한 것 포함)은 옮긴 게 아니다
      const moved = d.started ? d.spot : null;
      if (!d.started && e.type === "pointerup") queueMicrotask(() => stir(id, { kick: true })); // 톡 눌렀다: 혼자 달리는 물건이 달린다(아래가 다 놓은 뒤에)
      lift(false);
      // 기운 물건은 집으면 똑바로(사용자) — 옮기지 않고 떼도 그 자리를 각도 없이 저장한다
      const spot = moved ?? (it.surface === "floor" && it.rot ? { surface: "floor" as const, u: it.u } : null);
      drag = null;
      // 빨리 놓으면 던지기, 공중에서 걸기 링이 차기 전에 놓으면 떨어진다(방과 같다). 액자는 아래에서 따로 — 떨어지지 않는다.
      // 놓기 전 잠깐 멈춰 있었으면 빠르기 0
      const still = performance.now() - d.mt >= THROW_STILL, vx = still ? 0 : d.vx, vy = still ? 0 : d.vy;
      const S = f ? sOf(f) : 1, fast = Math.hypot(vx, vy) > THROW_MIN * S;
      // 액자: 던지면 미끄러지다 선 자리에, 공중에 놓으면 그 자리에 바로 건다(링이 다 차기 전이어도 — 떨어지는 건 고양이가 쳤을 때만)
      if (f && moved && e.type === "pointerup" && it.frame && (fast || moved.surface === "wall")) {
        if (fast) {
          const lim = THROW_MAX * S, sp = Math.hypot(vx, vy), k = sp > lim ? lim / sp : 1;
          glide(it, d.x, d.bottom, vx * k, vy * k);
        } else {
          void emitTo("main", "neko-decor-move", { id, screen: f.screen, ...moved }).catch(() => {});
          edit(id, moved);
          draw();
        }
        return;
      }
      if (f && moved && e.type === "pointerup" && (fast || moved.surface === "wall")) {
        const g = { W: f.W, floorY: f.floorY, S }, h = decorBoxes([it], geom(f))[0]?.h ?? 0, lim = 900 * S;
        const [tvx, tvy] = fast ? throwVel(vx, vy, d.bottom, h, g) : [Math.max(-lim, Math.min(lim, vx)), Math.max(-lim, Math.min(lim, vy))];
        fall(it, d.x, d.bottom, tvx, tvy, fast, true);
        return;
      }
      if (spot && f) {
        void emitTo("main", "neko-decor-move", { id, screen: f.screen, ...spot }).catch(() => {});
        edit(id, spot);
      }
      draw();
    };
    const onContext = (e: MouseEvent) => {
      e.preventDefault(); // 이 창은 선물 위에서만 클릭을 받는다 — 웹뷰 기본 메뉴는 늘 막는다
      if (!f || drag) return;
      const id = hitDecorAt(f.items, geom(f), e.clientX, e.clientY);
      const b = id === null ? undefined : decorBoxes(f.items, geom(f)).find((o) => o.id === id);
      if (b && !isXmasId(b.id)) setMenu({ id: b.id, x: b.x + b.w, y: b.y });
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("contextmenu", onContext);

    const dropGuest = () => { clearTimeout(guestStay); guestStay = 0; guest = null; };
    // 이 창 앞으로 온 것만 듣는다. 그냥 listen 은 대상이 Any 라 다른 창(다른 모니터 선물 창) 앞 이벤트까지 받는다
    const me = getCurrentWindow();
    const offs = [
      me.listen<DecorFrame>("neko-decor-items", ({ payload }) => {
        f = payload;
        if (f.accent) setShapeAccent(f.accent); // 포인트 색을 쓰는 물건(크리스마스 트리·상자)
        if (guestStay) dropGuest(); // 여기에 놓은 물건이 왔다
        setMenu((m) => (m && f?.items.some((d) => d.id === m.id) ? m : null));
        draw();
        tryFallHint();
      }),
      me.listen<{ id: string; x: number; y: number }>("neko-decor-fall", ({ payload }) => { fallHint = { ...payload, at: Date.now() }; tryFallHint(); }),
      me.listen<CarryMsg<Guest>>("neko-decor-carry", ({ payload }) => {
        if (payload.n < guestN) return;
        guestN = payload.n;
        clearTimeout(guestStay); guestStay = 0;
        if ("item" in payload) guest = payload;
        else if (payload.stay) guestStay = window.setTimeout(() => { dropGuest(); draw(); }, STAY_MS);
        else guest = null;
        draw();
      }),
      me.listen<CarryMsg<SnowGuest>>("neko-snowman-carry", ({ payload }) => {
        if (payload.n < snowN) return;
        snowN = payload.n;
        clearTimeout(snowStay);
        if ("view" in payload) snow?.visit(payload.view, payload);
        else if (payload.stay) snowStay = window.setTimeout(() => snow?.unvisit(), STAY_MS);
        else snow?.unvisit();
      }),
      me.listen<SnowView | null>("neko-snowman", ({ payload }) => { snowView = payload; snow?.set(payload); }),
      me.listen<{ id: string; x: number; lift: number }>("neko-snowman-drop", ({ payload }) => snow?.hint(payload)), // 다른 모니터에서 끌려 온 눈사람이 떨어질 자리
      me.listen("neko-screen-press-out", () => setMenu(null)), // 다른 데를 눌렀다
    ];
    // 다른 배율 모니터로 옮겨지면 선명하게 다시
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", draw);
    // 그림 칸(shape.img, 채팅 낙서)은 처음 볼 때 읽는다 — 다 읽으면 다시 그린다(그 전엔 매트만)
    const offImg = onShapeImage(draw);
    void Promise.all(offs).then(() => emitTo("main", "neko-decor-ready")).catch(() => {});
    // 첫 화면을 그렸다 — 투명도 0 으로 만든 창을 보인다(그리기 전 한 프레임이 모니터를 덮지 않게, 안 부르면 Rust 가 조금 뒤 보인다)
    requestAnimationFrame(() => requestAnimationFrame(() => void invoke("neko_screen_reveal").catch(() => {})));
    return () => {
      settleFly();
      clearInterval(hangTick); cancelAnimationFrame(slideRaf); clearTimeout(guestStay); clearTimeout(snowStay);
      carry.end(); carrySnow.end();
      stopMotion?.(); offStir();
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("contextmenu", onContext);
      offs.forEach((p) => void p.then((off) => off()).catch(() => {}));
      mq.removeEventListener("change", draw);
      offImg();
      snow?.destroy();
    };
  }, []);

  return (
    <>
      <canvas ref={snowRef} className="neko-decor-screen" aria-hidden="true" />
      <canvas ref={ref} className="neko-decor-screen" aria-hidden="true" />
      {shownMenu && (
        <button
          ref={menuRef}
          type="button"
          className={`neko-screen__tidy${menuLeaving ? " ui-leaving" : ""}`}
          style={{ left: shownMenu.x + 2, top: Math.max(2, shownMenu.y - 4) }}
          onClick={() => { putAway.current(shownMenu.id); setMenu(null); }}
        >
          정리
        </button>
      )}
    </>
  );
}
