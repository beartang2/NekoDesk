import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Control, ProgramRun, ProgramTheme, Stop } from "../../lib/sandbox/progBox";
import { IS_PHONE } from "../../lib/platform";
import { followWindowTheme, syncWindowTheme } from "../../lib/window-theme";
import { useNekoGifts } from "../gifts";
import { PROGRAM_OPEN_EVENT, PROGRAM_OPEN_KEY } from "./programWindow";
import { startNekoWindowSync } from "../windowSync";
import "./ProgramRunner.css";

const close = () => void getCurrentWindow().close();

/** 멈춘 까닭(닫은 것 말고). 오류는 상자가 준 글을 아래에 붙인다 */
const STOPPED: Record<Exclude<Stop["kind"], "closed">, string> = {
  hang: "멈췄어",
  error: "오류가 났어",
  nogl: "이 기기에선 3D 그리기를 못 써",
  gpu: "그래픽 처리가 멈췄어",
  heavy: "너무 무거워서 멈췄어",
};

/** CSS 색 → #rrggbb. 프로그램이 WebGL 에 넣으려면 숫자로 읽을 수 있어야 한다 — 앱 변수는 oklch 글이다. 못 그리면(시험) 그대로 */
function hex(css: string): string {
  const x = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!x || !css) return css;
  x.fillStyle = css;
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** 프로그램에 넘길 앱 테마 색(app.theme). 시작할 때 한 번 — 도는 동안 바뀐 테마는 창 틀·조작 칸만 따른다 */
function readTheme(): ProgramTheme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => hex(css.getPropertyValue(name).trim());
  return { dark: !document.documentElement.classList.contains("light"), fg: v("--text-primary"), bg: v("--bg-base"), accent: v("--accent") };
}

const size = (el: HTMLElement) => ({ w: Math.max(1, Math.round(el.clientWidth)), h: Math.max(1, Math.round(el.clientHeight)) });
const dpr = () => window.devicePixelRatio || 1;
/** 키를 프로그램에 넘기지 않는 곳: 글 칸·고르기에 치는 것 */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select");

type Value = number | boolean | string;

/** 프로그램이 달라는 조작 칸 하나(app.controls). 글은 글자로만 */
function ControlView({ c, value, set }: { c: Control; value: Value; set: (v: Value) => void }) {
  switch (c.kind) {
    case "button":
      return <button className="settings-btn settings-btn--ghost" onClick={() => set(true)}>{c.label}</button>;
    case "slider":
      return <label className="prog__ctl">{c.label}<input type="range" min={c.min} max={c.max} step={c.step} value={Number(value)} onChange={(e) => set(Number(e.target.value))} /></label>;
    case "toggle":
      return <label className="prog__ctl"><input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />{c.label}</label>;
    case "select":
      return (
        <label className="prog__ctl">{c.label}
          <select value={String(value)} onChange={(e) => set(e.target.value)}>{c.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
        </label>
      );
    case "text":
      return <label className="prog__ctl">{c.label}<input type="text" value={String(value)} onChange={(e) => set(e.target.value)} spellCheck={false} /></label>;
  }
}

/**
 * 네코가 만든 프로그램의 맥 실행 창(panel_open "neko-program", docs/neko-program-gift.md §8.2). 코드는 상자(lib/progBox)의 숨은 틀 안
 * 워커에서만 돌고, 이 창은 그 그림(ImageBitmap)을 캔버스에 옮기고 조작 칸·글 칸·설명·출처를 그린다. 열 선물은 openProgram 이
 * 넘긴다(새 창은 localStorage, 떠 있던 창은 알림). 숨으면(가림·내림) 프레임을 멈추고, 닫으면 틀째 없앤다. 테마는 메인 창을 따른다.
 */
export function ProgramRunner() {
  const [id, setId] = useState(() => localStorage.getItem(PROGRAM_OPEN_KEY));
  const loaded = useNekoGifts((s) => s.loaded);
  const gift = useNekoGifts((s) => s.gifts.find((g) => g.id === id));
  const p = gift?.program;

  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<ProgramRun | null>(null);
  const [controls, setControls] = useState<Control[]>([]);
  /** 사용자가 바꾼 조작 값. 프로그램이 칸을 다시 주면 그 값으로 돌아간다 */
  const [values, setValues] = useState<Record<string, Value>>({});
  const [text, setText] = useState("");
  const [stop, setStop] = useState<Stop | null>(null);
  /** [다시 시작]마다 늘려 상자를 새로 띄운다 */
  const [tries, setTries] = useState(0);

  // 창: 테마·선물 맞추기, 다른 프로그램 열기 알림, 가림, 닫기(Esc·창 닫힘)
  useEffect(() => {
    syncWindowTheme();
    const unfollow = followWindowTheme();
    startNekoWindowSync();
    void useNekoGifts.getState().load();
    let on = true;
    const un = listen<string>(PROGRAM_OPEN_EVENT, ({ payload }) => { if (on && typeof payload === "string") setId(payload); });
    const onVis = () => run.current?.visible(!document.hidden);
    const onHide = () => run.current?.stop();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { if (e.type === "keydown" && !e.defaultPrevented && !e.isComposing) close(); return; }
      if (typing(e.target) || e.metaKey || e.isComposing) return;
      run.current?.key({ type: e.type === "keydown" ? "down" : "up", key: e.key });
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      on = false;
      unfollow();
      void un.then((f) => f()).catch(() => {});
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  // 지워졌거나(다른 창·기기) 프로그램이 아니면 창을 닫는다
  useEffect(() => { if (loaded && !p) close(); }, [loaded, p]);
  useEffect(() => { if (gift?.title) void getCurrentWindow().setTitle(gift.title).catch(() => {}); }, [gift?.title]);

  // 상자: 프로그램(코드)이 바뀌거나 [다시 시작]이면 새로 띄우고, 앞의 것은 틀째 없앤다
  const code = p?.code;
  useEffect(() => {
    if (!code || IS_PHONE) return;
    let alive = true;
    let r: ProgramRun | null = null;
    setControls([]);
    setValues({});
    setText("");
    setStop(null);
    // 상자는 폰 번들 경로에 안 들어가게 여기서만 불러온다(집사)
    import("../../lib/sandbox/progBox")
      .then(({ startProgram }) => {
        const el = stage.current;
        if (!alive || !el) return;
        r = startProgram(code, { ...size(el), dpr: dpr(), theme: readTheme() });
        run.current = r;
        const ctx = canvas.current?.getContext("bitmaprenderer");
        r.onFrame((b) => {
          const c = canvas.current;
          if (!alive || !c || !ctx) return b.close();
          // 크기를 다시 적으면 그림이 지워지니 바뀔 때만
          if (c.width !== b.width) c.width = b.width;
          if (c.height !== b.height) c.height = b.height;
          ctx.transferFromImageBitmap(b);
        });
        r.onControls((c) => { if (alive) { setControls(c); setValues({}); } });
        r.onText((s) => { if (alive) setText(s); });
        r.onStop((s) => { if (alive && s.kind !== "closed") setStop(s); });
        if (document.hidden) r.visible(false);
      })
      .catch((e: unknown) => { if (alive) setStop({ kind: "error", message: String(e) }); });
    return () => {
      alive = false;
      r?.stop();
      if (run.current === r) run.current = null;
    };
  }, [code, tries]);

  // 창 크기가 바뀌면 그리는 크기도(상자가 긴 변·배율을 자른다)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const { w, h } = size(el); run.current?.resize(w, h, dpr()); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pointer = (type: "down" | "move" | "up") => (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (type === "down") e.currentTarget.setPointerCapture?.(e.pointerId);
    run.current?.pointer({ type, x: e.clientX - box.left, y: e.clientY - box.top });
  };
  const setControl = (cid: string, v: Value) => {
    setValues((o) => ({ ...o, [cid]: v }));
    run.current?.control(cid, v);
  };

  return (
    <div className="prog">
      <div className="prog__stage" ref={stage}>
        <canvas ref={canvas} onPointerDown={pointer("down")} onPointerMove={pointer("move")} onPointerUp={pointer("up")} onPointerCancel={pointer("up")} />
        {stop && stop.kind !== "closed" && (
          <div className="prog__stop" role="status">
            <p>{STOPPED[stop.kind]}</p>
            {stop.message && <p className="prog__why">{stop.message.slice(0, 300)}{stop.line ? ` (${stop.line}줄)` : ""}</p>}
          </div>
        )}
      </div>
      {p && (
        <div className="prog__bar">
          {controls.length > 0 && (
            <div className="prog__ctls">
              {controls.map((c) => (
                <ControlView key={c.id} c={c} value={values[c.id] ?? ("value" in c ? c.value : true)} set={(v) => setControl(c.id, v)} />
              ))}
            </div>
          )}
          {text && <div className="prog__text">{text}</div>}
          {(p.about || p.how) && <p className="prog__about">{[p.about, p.how].filter(Boolean).join(" ")}</p>}
          <div className="prog__foot">
            <span className="prog__sources">
              {p.sources.map((s) => (
                <a key={s.url} href={s.url} onClick={(e) => { e.preventDefault(); void invoke("open_external_url", { url: s.url }).catch(() => {}); }}>
                  {s.title || s.url}
                </a>
              ))}
            </span>
            <button className="settings-btn settings-btn--ghost" onClick={() => setTries((n) => n + 1)}>다시 시작</button>
          </div>
        </div>
      )}
    </div>
  );
}
