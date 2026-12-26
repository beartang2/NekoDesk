import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { roomWindows } from "../engine/room-window";
import { stageS } from "../engine/stage-scale";
import { hitDecorAt } from "../engine/decor-draw";
import { useWeatherNow } from "./weatherNow";
import { useNekoController } from "../nekoHost";
import { pixelOf, useNekoStore } from "../nekoStore";
import { decorItems, useNekoGifts } from "../gifts";
import { holdTops, useNekoFurniture } from "../furniture/furniture";
import { drawerShown } from "../../lib/useShown";
import { STORM_FLASH_S, WINDOW_PAD, WINDOW_SILL, drawWindow, skyAt, weatherKind, type WeatherKind, type WindowState } from "./weatherWindowDraw";
import { paintPixelWindow, pixelState, pixelWindow } from "./weatherWindowPixel";
import "./WeatherWindow.css";
import { boxOf } from "../engine/local-box";

/** 날씨 움직임 프레임 간격(약 15fps) */
const FRAME_MS = 66;
/** 커튼이 다 열리는(닫히는) 시간, 날씨가 바뀔 때 겹쳐 바뀌는 시간 */
const CURTAIN_S = 1.4;
const FADE_S = 2;

const reduceMq = typeof window !== "undefined" ? window.matchMedia?.("(prefers-reduced-motion: reduce)") : undefined;

/** 창문을 눌렀을 때 뜨는 말풍선: 이만큼(ms) 뒤 사라진다. 누르기로 치는 움직임·시간 한도 */
const BUBBLE_MS = 3000, TAP_SLOP = 8, TAP_MS = 500;
/** 말풍선의 날씨 이름(창밖 그림 6가지와 같다) */
const KIND_NAME: Record<WeatherKind, string> = { clear: "맑음", cloud: "구름", rain: "비", snow: "눈", storm: "천둥", fog: "안개" };

/**
 * 방·거실 벽의 날씨 창문(자리는 engine/room-window — 엔진도 같은 자리를 읽는다). 네코 자리를 채우는 상자 안에 두면
 * 스스로 크기를 재서 창을 놓는다.
 *
 * - 창밖: 맑음·구름·비·눈·천둥·안개, 하늘색은 해 뜨고 지는 때를 따른다. 날씨가 바뀌면 겹쳐 바뀐다.
 * - 커튼: 날씨가 없으면(위치 없음·권한 없음·못 받음) 닫혀 있고, 날씨가 오면 한 번 열린 뒤 창밖이 움직인다.
 * - CPU: 약 15fps. 창이 비활성이거나 안 보이면(html[data-idle], main.tsx) 멈추고, 동작 줄이기면 멈춘 그림.
 *   멈춰 있을 땐 1분마다 한 번 다시 그려 하늘색만 따라간다.
 * - 폰의 방(sidebar)은 대화 목록 장 안이다: 장이 닫혀 안 보이는 동안은 그리지도 타이머를 걸지도 않고, 열거나 끌기 시작하면
 *   곧바로 지금 모습으로 그린다(폰 발열 측정 2026-12-10). 거실(dock)은 보이는 동안 그대로.
 */
export function WeatherWindow({ place }: { place: "sidebar" | "dock" }) {
  const boxRef = useRef<HTMLDivElement>(null);
  // 창마다 캔버스 하나(거실은 둘 — 멀리 떨어져 있어 하나로 덮으면 빈 벽까지 다시 그린다)
  const cvRefs = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const [size, setSize] = useState({ w: 0, h: 0 });
  const weather = useWeatherNow();
  const rects = roomWindows(place, size.w, size.h);
  // 픽셀 모드: 창도 네코·가구와 같은 도트로(weatherWindowPixel). 끄면 null — 원래 그림 그대로
  const pixel = useNekoStore((s) => pixelOf(s.appearance));
  const dpr = Math.min(window.devicePixelRatio || 1, 2), floorY = size.h - 6;
  const dots = pixel ? rects.map((r) => pixelWindow(r, stageS(size.w, floorY, place), dpr, pixel, floorY)) : null;
  const rect = rects[0];
  const ctrl = useNekoController();
  const catHere = useNekoStore((s) => s.stage.placement === place);
  // 말풍선: 누른 창의 화면 자리(뷰포트 px)와 누른 때(다시 누르면 처음부터)
  const [bubble, setBubble] = useState<{ x: number; y: number; at: number } | null>(null);
  useEffect(() => {
    if (!bubble) return;
    const t = setTimeout(() => setBubble(null), BUBBLE_MS);
    return () => clearTimeout(t);
  }, [bubble]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 그리기 상태는 ref 로(매 프레임 React 를 거치지 않는다)
  const live = useRef({ kind: "clear" as WeatherKind, prev: null as WeatherKind | null, fadeAt: 0, open: 0, t: 0, weather, rects, size, pixel: null as string | null, drawn: "", wake: () => {} });
  live.current.weather = weather;
  live.current.rects = rects;
  live.current.size = size;
  live.current.pixel = pixel;

  // 날씨가 바뀌면 겹쳐 바꾼다(처음 받은 날씨는 그냥 — 커튼이 열리며 보인다)
  const kind = weather ? weatherKind(weather.code) : null;
  useEffect(() => {
    const L = live.current;
    if (kind && kind !== L.kind) {
      if (L.open > 0) { L.prev = L.kind; L.fadeAt = performance.now(); }
      L.kind = kind;
    }
    L.wake();
  }, [kind, weather, rect?.x, rect?.w, rect?.h, pixel]);

  // 창문 누르기(맥 클릭·폰 탭). 창문은 고양이 무대·선물 그림 밑이라 직접 못 받는다 — 화면 전체의 눌림 중
  // 이 창 위에서 거의 움직이지 않고 짧게 뗀 것만 고른다. 고양이·선물 위면 그쪽 몫, 위에 뜬 버튼·창이면 그쪽 몫
  const hitRef = useRef({ ctrl, catHere });
  hitRef.current = { ctrl, catHere };
  useEffect(() => {
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      const box = boxRef.current && boxOf(boxRef.current);
      if (!d || !box?.w || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP || e.timeStamp - d.t > TAP_MS) return;
      const x = (e.clientX - box.left) / box.z, y = (e.clientY - box.top) / box.z;
      const r = live.current.rects.find((q) => x >= q.x - 2 && x <= q.x + q.w + 2 && y >= q.y - 4 && y <= q.y + q.h + WINDOW_SILL);
      if (!r) return;
      const top = document.elementFromPoint(e.clientX, e.clientY);
      if (!top?.closest(".cat-room, .neko-slot") || top.closest("button, a, input, textarea, [role='dialog']")) return;
      const { ctrl: c, catHere: here } = hitRef.current;
      if (here && c && (c.hit(x, y) || c.hitDecor(x, y) !== null)) return;
      if (!here && place === "sidebar") { // 빈 방: 정지 그림(RoomGifts)의 선물 위
        const W = box.w, floorY = box.h - 6, scale = stageS(W, floorY, "sidebar");
        const tops = holdTops(useNekoFurniture.getState().items, "sidebar", W, floorY, scale); // 가구 위 선물은 그 면 자리
        if (hitDecorAt(decorItems(useNekoGifts.getState().gifts, "sidebar"), { W, floorY, scale, tops }, x, y) !== null) return;
      }
      if (!live.current.weather) return; // 커튼이 닫혀 있으면(날씨 모름) 아무것도 안 띄운다(사용자)
      setBubble({ x: box.left / box.z + r.x + r.w / 2, y: box.top / box.z + r.y + r.h * 0.4, at: e.timeStamp });
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("pointerup", onUp, true); };
  }, [place]);

  useEffect(() => {
    const cvs = cvRefs.map((r) => r.current).filter((c): c is HTMLCanvasElement => !!c);
    if (!cvs.length) return;
    const L = live.current, root = document.documentElement;
    let timer = 0, last = performance.now();
    const running = () => !root.hasAttribute("data-idle") && !reduceMq?.matches;
    const seen = () => place !== "sidebar" || drawerShown(root);

    const draw = () => {
      const rs = L.rects, w = L.weather;
      if (!rs.length) return;
      const now = performance.now(), dt = Math.min(0.5, (now - last) / 1000), run = running();
      last = now;
      const target = w ? 1 : 0;
      // 멈춰 있으면 커튼·겹침은 바로 끝으로, 날씨 시계는 그대로
      if (!run) { L.open = target; L.prev = null; }
      else if (L.open !== target) L.open = target ? Math.min(1, L.open + dt / CURTAIN_S) : Math.max(0, L.open - dt / CURTAIN_S);
      else if (L.open === 1) {
        const t0 = L.t;
        L.t += dt; // 다 열린 뒤에만 창밖이 움직인다
        // 천둥이 번쩍였다: 고양이가 이 방에 있으면 엔진에 알린다(천둥에 숨기 — 같은 때 쏙 숨는다)
        const { ctrl: c, catHere: here } = hitRef.current;
        if (L.kind === "storm" && here && Math.floor(L.t / STORM_FLASH_S) > Math.floor(t0 / STORM_FLASH_S)) c?.lightning?.();
      }
      const fade = L.prev ? Math.min(1, (now - L.fadeAt) / 1000 / FADE_S) : 1;
      if (fade >= 1) L.prev = null;

      const d = Math.min(window.devicePixelRatio || 1, 2);
      const sky = skyAt(Date.now() / 1000, w?.sunrise ?? null, w?.sunset ?? null, w?.is_day ?? true);
      const st: WindowState = { kind: L.kind, prev: L.prev, fade, ...sky, t: L.t, open: L.open, dark: !root.classList.contains("light"), wide: place === "dock" };
      // 창이 여럿이면 한 풍경을 나눠 본다(같은 구름이 두 번 보이지 않게). 사이 벽은 건너뛰고 창끼리 붙인 풍경 —
      // 벽 뒤로 해가 숨지 않게
      const span = rs.reduce((a, r) => a + r.w, 0);
      const px = L.pixel, view = (i: number) => (rs.length > 1 ? { x: rs.slice(0, i).reduce((a, q) => a + q.w, 0), w: span } : undefined);
      if (px) { // 도트로: 모습이 바뀌었을 때만 다시 만든다(그대로면 지난번 그림이 남아 있다)
        const floorY = L.size.h - 6, S = stageS(L.size.w, floorY, place), p = pixelState(st), key = `${p.key}|${px}|${d}|${JSON.stringify(rs)}`;
        if (key === L.drawn) return;
        L.drawn = key;
        rs.forEach((r, i) => { if (cvs[i]) paintPixelWindow(cvs[i], r, pixelWindow(r, S, d, px, floorY), d, floorY, p.st, view(i)); });
        return;
      }
      rs.forEach((r, i) => {
        const cv = cvs[i], g = cv?.getContext("2d");
        if (!cv || !g) return;
        const W = r.w + 2 * WINDOW_PAD, H = r.h + 2 * WINDOW_PAD + WINDOW_SILL;
        if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
        g.setTransform(d, 0, 0, d, 0, 0);
        g.clearRect(0, 0, W, H);
        drawWindow(g, r.w, r.h, st, view(i));
      });
    };
    const loop = () => {
      timer = 0;
      if (!seen()) return; // 닫힌 장 속: 다음 것도 안 건다 — 열리면 아래 wake 가 다시 그린다
      draw();
      // 커튼이 움직이는 중이거나 창밖이 움직이면 다음 프레임. 멈췄으면 1분 뒤(하늘색)
      const moving = running() && L.rects.length > 0 && (L.open !== (L.weather ? 1 : 0) || L.prev || L.open === 1);
      timer = window.setTimeout(loop, moving ? FRAME_MS : 60_000);
    };
    const wake = () => { if (timer) clearTimeout(timer); last = performance.now(); L.drawn = ""; loop(); };
    L.wake = wake;
    loop();
    // 창이 비활성 → 활성, 테마 바뀜, 동작 줄이기 바뀜, 대화 목록 장 여닫힘: 다시 그리고 흐름을 다시 정한다
    const mo = new MutationObserver(wake);
    mo.observe(root, { attributes: true, attributeFilter: ["data-idle", "data-drawer", "class"] });
    reduceMq?.addEventListener?.("change", wake);
    return () => {
      if (timer) clearTimeout(timer);
      L.wake = () => {};
      mo.disconnect();
      reduceMq?.removeEventListener?.("change", wake);
    };
  }, [place]);

  return (
    <div ref={boxRef} className="weather-window" aria-hidden="true">
      {/* 캔버스는 늘 둘 다 둔다(그리기 흐름이 처음 한 번만 붙는다). 그 자리에 창이 없으면 숨긴다 */}
      {cvRefs.map((ref, i) => {
        const r = rects[i];
        return (
          <canvas
            key={i}
            ref={ref}
            className="weather-window__cv"
            style={r
              ? (dots?.[i] ? { left: dots[i].left, top: dots[i].top, width: dots[i].width, height: dots[i].height } : { left: r.x - WINDOW_PAD, top: r.y - WINDOW_PAD, width: r.w + 2 * WINDOW_PAD, height: r.h + 2 * WINDOW_PAD + WINDOW_SILL })
              : { display: "none" }}
          />
        );
      })}
      {/* 기온은 창을 눌렀을 때 말풍선으로만 본다(창틀 아래 숫자는 뺐다, 사용자). 고양이가 창 앞에 앉아 있어도 가리지 않게 맨 위(body)에 띄운다 */}
      {bubble && weather && createPortal(
        <div key={bubble.at} className="weather-bubble" role="status" style={{ left: bubble.x, top: bubble.y }}>
          {weather && `${Math.round(weather.temp)}° ${KIND_NAME[weatherKind(weather.code)]}`}
        </div>,
        document.body,
      )}
    </div>
  );
}
