/**
 * 폰(iOS) 화면 준비: 배치·키보드·터치. main.tsx 가 폰 빌드에서만 부른다(맥 화면은 이 파일을 안 탄다).
 * 배치 규칙은 App.css 의 `html.phone`.
 */

import { invoke } from "@tauri-apps/api/core";
import { REPAINT } from "./useShown";
import { setStandby } from "./standby";
import { savedPlacement, useNekoStore, type NekoPlacement } from "../neko/nekoStore";
import { usePhonePanel } from "../neko/panel";

const KBD_KEY = "nekodesk_phone_kbd_h";

/** 키보드가 올라와 있나(120px 넘게 가렸나) — 이때는 끝에서 미는 손짓을 받지 않는다 */
let kbdUp = false;

const isField = (t: EventTarget | null): boolean =>
  t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !/^(checkbox|radio|range|button|color|file)$/.test(t.type));

/** 치고 있던 칸을 놓아 키보드를 내린다(대화 목록·설정·선물함을 열 때) */
export function dismissKeyboard(): void {
  const el = document.activeElement;
  if (isField(el)) (el as HTMLElement).blur();
}

/**
 * 채팅 바가 키보드를 따라 transform 으로 움직이는 동안 그 안의 입력 커서를 숨긴다. iOS 는 커서를 웹 화면이 아니라 앱 쪽에
 * 따로 그려서, transform 전환(합성 층)을 따라오지 않고 움직이기 전 자리에 남았다가 늦게 따라왔다. 다 움직이면 선택 범위를 한 번
 * 다시 적어 커서가 지금 자리로 오게 하고(웹킷이 커서 자리를 다시 보낸다) 보이게 한다. 움직임은 그대로 transform 이라 버벅이지 않는다.
 */
let caretTimer = 0;
function hideCaretWhileLifting(): void {
  const dock = document.querySelector<HTMLElement>(".chat-dock");
  const field = document.activeElement;
  if (!dock || !(field instanceof HTMLTextAreaElement) || !dock.contains(field)) return;
  field.style.caretColor = "transparent";
  clearTimeout(caretTimer);
  let done = false;
  const show = () => {
    if (done) return;
    done = true;
    dock.removeEventListener("transitionend", onEnd);
    clearTimeout(caretTimer);
    // 한 프레임 뒤(움직인 층이 화면에 올라간 뒤) 커서 자리를 다시 맞춘다
    requestAnimationFrame(() => {
      if (document.activeElement === field) {
        const { selectionStart: a, selectionEnd: b, selectionDirection: d } = field;
        field.setSelectionRange(a, b, d ?? undefined);
      }
      field.style.removeProperty("caret-color");
    });
  };
  const onEnd = (e: TransitionEvent) => { if (e.target === dock && e.propertyName === "transform") show(); };
  dock.addEventListener("transitionend", onEnd);
  // 전환이 안 일어나거나(같은 자리) 끝 알림을 놓쳐도 커서가 숨은 채 남지 않게
  caretTimer = window.setTimeout(show, 400);
}

/**
 * 키보드: 높이 하나(--kbd, 대화 칸 .main 에)로만 반영한다. 채팅 바는 그만큼 transform 으로 올라가고(합성 층에서만, 전환이
 * 키보드와 같이 간다) 대화 목록은 아래 여백이 한 번 바뀐다 — 화면 높이를 줄이며 매 프레임 다시 배치하던 때는 올라오며 버벅였다.
 * 맨 아래를 보고 있었으면 맨 아래에 다시 맞춘다(안 그러면 최근 답이 키보드 뒤에 가렸다). 위쪽을 보고 있었으면 그 자리 그대로.
 * 키보드는 입력 칸을 잡고 있을 때만 떠 있다: 칸을 놓으면 0 이다. 웹킷이 키보드가 내려간 뒤 보이는 높이를 늦게·덜 알려,
 * 그 값으로 여백을 다시 키워 대화가 아래를 비운 채 떠 있었다.
 * 위에 뜬 장(설정·선물함)은 보이는 높이(--vvh)까지만 쓴다 — 그 안의 입력 칸이 키보드에 깔리지 않게.
 * 키보드가 올라오는 걸 기다리지 않고 지난번 높이로 먼저 올려 채팅 바가 키보드와 같이 올라간다.
 */
let pinTimer = 0, touchedAt = 0;
/** 맨 아래에 맞춘다. 여백이 바뀐 배치가 늦게 끝나도(채팅 바 전환 0.28s) 맨 아래에 남게 끝날 때 한 번 더 — 그사이 손가락으로 굴렸으면 그대로 둔다 */
function pinBottom(sc: HTMLElement): void {
  const at = Date.now();
  sc.scrollTop = sc.scrollHeight;
  clearTimeout(pinTimer);
  pinTimer = window.setTimeout(() => { if (touchedAt < at) sc.scrollTop = sc.scrollHeight; }, 320);
}

function fitKeyboard(root: HTMLElement): void {
  document.addEventListener("touchstart", () => { touchedAt = Date.now(); }, { capture: true, passive: true });
  const vv = window.visualViewport;
  if (!vv) return;
  // 지금까지 본 가장 큰 높이 = 키보드가 없을 때. innerHeight 는 iOS 버전에 따라 같이 줄어 못 믿는다
  let tallest = 0, last = -1;
  const apply = (k: number) => {
    k = Math.max(0, Math.round(k));
    if (k === last) return;
    last = k;
    kbdUp = k > 120;
    const sc = document.querySelector<HTMLElement>(".chat-messages");
    const atBottom = !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
    hideCaretWhileLifting();
    document.querySelector<HTMLElement>(".main")?.style.setProperty("--kbd", `${k}px`);
    if (sc && atBottom) pinBottom(sc);
    // 내려간 뒤 문서가 밀린 채 남지 않게(웹킷이 키보드를 피하려 민 것)
    if (!k) window.scrollTo(0, 0);
    // 문서 맨 위에 변수를 바꾸면 화면 전체가 다시 계산된다 — 위에 뜬 장이 있을 때만
    if (k && document.querySelector(".menu-backdrop, .phone-panel")) root.style.setProperty("--vvh", `${tallest - k}px`);
    else root.style.removeProperty("--vvh");
  };
  // 위에 뜬 장 안의 칸이면, 장이 줄어든 뒤 그 칸이 보이는 자리로 올린다
  let reveal = 0;
  const showField = () => {
    clearTimeout(reveal);
    reveal = window.setTimeout(() => {
      const el = document.activeElement;
      if (isField(el) && (el as HTMLElement).closest(".menu-backdrop, .phone-panel")) (el as HTMLElement).scrollIntoView({ block: "center", behavior: "smooth" });
    }, 280);
  };
  const fit = () => {
    tallest = Math.max(tallest, vv.height);
    const k = isField(document.activeElement) ? tallest - vv.height : 0;
    apply(k);
    if (k > 120) { localStorage.setItem(KBD_KEY, String(Math.round(k))); showField(); }
  };
  let settle = 0;
  const guess = (open: boolean) => {
    const h = Number(localStorage.getItem(KBD_KEY));
    if (open && h > 120) apply(h);
    else if (!open) apply(0);
    // 짐작이 틀렸으면(외장 키보드 등) 실제 높이로 되돌린다
    clearTimeout(settle);
    settle = window.setTimeout(fit, 700);
  };
  document.addEventListener("focusin", (e) => { if (isField(e.target)) { guess(true); showField(); } });
  document.addEventListener("focusout", (e) => { if (isField(e.target) && !isField((e as FocusEvent).relatedTarget)) guess(false); });
  window.addEventListener("orientationchange", () => { tallest = 0; });
  vv.addEventListener("resize", fit);
  fit();
}

/**
 * 손가락엔 '올려 둠'이 없다. iOS 는 누른 자리에 :hover 를 남겨, 손을 뗀 뒤에도 버튼이 눌린 듯 떠 있었다.
 * ponytail: 스타일시트를 돌며 :hover 규칙을 죽인다. 규칙이 늦게 붙는 시트(코드 분할)가 생기면 그때 한 번 더 돈다.
 */
function dropHover(): void {
  const walk = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSStyleRule && r.selectorText.includes(":hover")) r.selectorText = r.selectorText.replace(/:hover/g, ":not(*)");
      if ("cssRules" in r) walk((r as CSSGroupingRule).cssRules);
    }
  };
  const run = () => {
    for (const sheet of Array.from(document.styleSheets)) {
      try { walk(sheet.cssRules); } catch { /* 다른 출처 시트는 못 읽는다 */ }
    }
  };
  run();
  window.addEventListener("load", run);
  new MutationObserver(run).observe(document.head, { childList: true });
}

/**
 * 대화 목록(폰의 왼쪽 장)이 열려 있나. React 상태가 아니라 html 의 `data-drawer` 하나다 — App 상태로 두면 여닫을 때마다
 * App 전체가 다시 그려져(대화가 길면 수십 ms) 미는 움직임이 버벅였고, 끌다 놓으면 다시 그리는 동안 장이 잠깐 거꾸로 갔다.
 */
export const drawer = {
  isOpen: () => document.documentElement.hasAttribute("data-drawer"),
  set: (open: boolean) => {
    if (open) dismissKeyboard();
    document.documentElement.toggleAttribute("data-drawer", open);
  },
  toggle: () => drawer.set(!drawer.isOpen()),
};

/** 손짓으로 여닫는 두 장: 대화 목록(왼쪽에서, 위의 `drawer`)과 설정(오른쪽에서, 열림 상태는 App 이 갖는다). */
export interface Panels {
  sheetOpen: boolean;
  setSheet(open: boolean): void;
}
let panels: (() => Panels) | null = null;
export function bindPanels(get: () => Panels): () => void {
  panels = get;
  return () => { if (panels === get) panels = null; };
}
/** 메뉴(설정 장)를 닫는다 — 네코 장의 닫기(X)가 장과 메뉴를 함께 닫을 때(PhonePanel) */
export function closeSheet(): void {
  panels?.().setSheet(false);
}

/**
 * 끝에서 미는 손짓: 장이 손가락을 따라 움직이고, 손을 뗄 때 정해진다(절반 못 미쳐도 빠르게 밀면 넘어간다).
 *   왼쪽 끝 → 오른쪽: 맨 위에 뜬 장(선물함·꾸미기, 그다음 설정)을 닫는다. 아무것도 없으면 대화 목록을 연다 — 아이폰의 뒤로 가기 손짓.
 *   오른쪽 끝(또는 대화 목록 옆 가림막) → 왼쪽: 대화 목록이 열려 있으면 닫고, 아무것도 없으면 설정을 연다.
 * 키보드가 올라와 있거나, 무대에서 물건을 잡고 있으면(html[data-holding]) 받지 않는다.
 * 끄는 동안은 움직이는 장 하나에 transform(가림막은 opacity)만 바로 적는다 — 문서 맨 위의 변수로 그리면 프레임마다 화면 전체가
 * 다시 계산돼 버벅였다. html 의 drag-* 는 끄는 동안 전환을 끄고, 놓으면 떼어 남은 거리를 전환이 마저 간다.
 */
export function watchEdgeDrags(root: HTMLElement): void {
  const EDGE = 28, LOCK = 10, FLICK = 0.4; // px, px, px/ms
  type Kind = "drawer" | "sheet" | "panel";
  type Drag = { kind: Kind; opening: boolean; dir: 1 | -1; w: number; x0: number; y0: number; locked: boolean; open: number; lastX: number; lastT: number; v: number };
  let drag: Drag | null = null;
  // 놓은 뒤 치울 것. 다음 손짓이 먼저 시작되면 그때 바로 치운다(타이머만 지우면 자리 값이 남아 장이 반쯤 나온 채 멈췄다)
  let cleanup = 0;
  let pending: (() => void) | null = null;
  const later = (ms: number, fn: () => void) => {
    pending = fn;
    cleanup = window.setTimeout(() => { pending?.(); pending = null; }, ms);
  };
  const flush = () => { clearTimeout(cleanup); pending?.(); pending = null; };
  // 대화 목록의 보이는 폭(App.css 의 --panel-w 와 같은 식). 설정·선물함은 화면 폭 전체다
  const drawerWidth = () => Math.min(window.innerWidth * 0.86, 340);
  const el = (sel: string) => document.querySelector<HTMLElement>(sel);
  const SOFT = "transform var(--soft-dur) var(--soft)";
  // 새 장이 뜨면 손짓이 적어 둔 자리를 지운다. 닫힌 장은 나가는 동안 같은 요소로 남아 있어(PhonePanel useLeaving), 자리가 남으면 새 장이 화면 밖에 뜬다
  usePhonePanel.subscribe((s, was) => {
    if (!s.kind || s.kind === was.kind) return;
    const panel = el(".phone-panel");
    panel?.style.removeProperty("transform"); panel?.style.removeProperty("transition");
  });

  const paint = (d: Drag) => {
    const p = d.open / d.w;
    if (d.kind === "drawer") {
      const side = el(".sidebar"), scrim = el(".drawer-scrim");
      if (side) side.style.transform = `translateX(${d.open - d.w}px)`;
      if (scrim) scrim.style.opacity = String(p);
    } else if (d.kind === "sheet") {
      const modal = el(".menu-modal");
      if (modal) {
        modal.style.transform = `translateX(${d.w - d.open}px)`;
        el(".menu-backdrop")?.style.setProperty("--sheet-p", String(p));
      } else {
        // 막 여는 중이라 아직 안 그려졌다: 그려질 때 이 자리에서 나오게 한 번만 맨 위에 적는다
        root.style.setProperty("--sheet-x", `${d.w - d.open}px`);
        root.style.setProperty("--sheet-p", String(p));
      }
    } else {
      const panel = el(".phone-panel");
      if (panel) panel.style.transform = `translateX(${d.w - d.open}px)`;
    }
  };
  const unpaint = (kind: Kind) => {
    if (kind === "drawer") {
      el(".sidebar")?.style.removeProperty("transform");
      el(".drawer-scrim")?.style.removeProperty("opacity");
    } else if (kind === "sheet") {
      el(".menu-modal")?.style.removeProperty("transform");
      el(".menu-backdrop")?.style.removeProperty("--sheet-p");
      root.style.removeProperty("--sheet-x");
      root.style.removeProperty("--sheet-p");
    }
  };

  document.addEventListener("touchstart", (e) => {
    drag = null;
    const p = panels?.();
    if (!p || e.touches.length !== 1 || kbdUp || root.classList.contains("standby") || root.hasAttribute("data-holding")) return;
    if (document.querySelector(".phone-viewer")) return; // 그림·파일을 크게 보는 중(PhoneViewer): 밀기는 그림을 옮기는 것이다
    const t = e.touches[0];
    const target = e.target as Element | null;
    const onScrim = target?.classList?.contains("drawer-scrim");
    // 버튼·입력 칸에서 시작한 건 누르기다. 설정 버튼이 오른쪽 끝에 있어, 누르다 손가락이 조금 밀리면 끌기로 잡혔다
    if (!onScrim && target?.closest?.("button, a, input, textarea, select, [role='tab'], .table-wrapper")) return; // 표는 옆으로 민다(App.css)
    const side = t.clientX <= EDGE ? "left" : t.clientX >= window.innerWidth - EDGE || onScrim ? "right" : null;
    if (!side) return;
    const pick: { kind: Kind; opening: boolean } | null = el(".phone-panel")
      ? (side === "left" ? { kind: "panel", opening: false } : null)
      : side === "left"
        ? (p.sheetOpen ? { kind: "sheet", opening: false } : !drawer.isOpen() ? { kind: "drawer", opening: true } : null)
        : (drawer.isOpen() ? { kind: "drawer", opening: false } : !p.sheetOpen ? { kind: "sheet", opening: true } : null);
    if (!pick) return;
    const w = pick.kind === "drawer" ? drawerWidth() : window.innerWidth;
    drag = { ...pick, dir: side === "left" ? 1 : -1, w, x0: t.clientX, y0: t.clientY, locked: false, open: pick.opening ? 0 : w, lastX: t.clientX, lastT: e.timeStamp, v: 0 };
  }, { passive: true, capture: true });

  document.addEventListener("touchmove", (e) => {
    const d = drag;
    if (!d || root.dataset.holding) { drag = null; return; } // 네코 무대에서 고양이·선물을 잡은 동안(neko/holding)은 손짓이 아니다
    const t = e.touches[0], dx = (t.clientX - d.x0) * d.dir, dy = t.clientY - d.y0;
    if (!d.locked) {
      if (Math.abs(dy) > LOCK && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // 세로로 민다 = 스크롤
      if (dx < LOCK) return;
      d.locked = true;
      flush();
      if (d.kind !== "panel") root.classList.add(`drag-${d.kind}`);
      else el(".phone-panel")?.style.removeProperty("transition");
      if (d.kind === "drawer" && d.opening) dismissKeyboard();
      // 설정은 열려야 화면에 있다. 손가락 자리에서 시작하게 먼저 그리고 연다
      if (d.kind === "sheet" && d.opening) { paint(d); panels?.().setSheet(true); }
    }
    if (e.cancelable) e.preventDefault();
    // 여는 손짓은 민 만큼 열리고, 닫는 손짓은 민 만큼 닫힌다
    d.open = Math.max(0, Math.min(d.w, d.opening ? dx : d.w - dx));
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.v = ((t.clientX - d.lastX) * d.dir) / dt;
    d.lastX = t.clientX; d.lastT = e.timeStamp;
    paint(d);
  }, { passive: false, capture: true });

  const end = () => {
    const d = drag;
    drag = null;
    if (!d?.locked) return;
    const p = panels?.();
    // 놓는 순간: 빠르게 밀었으면 그쪽으로, 아니면 더 가까운 쪽으로
    const forward = d.v > FLICK || (d.v > -FLICK && (d.opening ? d.open > d.w * 0.4 : d.open < d.w * 0.6));
    const open = d.opening ? forward : !forward;
    if (d.kind === "drawer") {
      // 적어 둔 자리를 지우고 클래스를 떼면, 전환이 지금 자리에서 열림·닫힘 자리까지 간다
      unpaint("drawer");
      root.classList.remove("drag-drawer");
      drawer.set(open);
      return;
    }
    if (d.kind === "panel") {
      const panel = el(".phone-panel");
      if (!panel) return;
      // 닫힘은 놓는 순간 바로 적는다(사용자 2026-12-26: 뒤로 갔다가 바로 메뉴를 고르면 꼬였다 — 전엔 다 밀려 나간 뒤에 적어, 그 사이에 고른 장이
      // 화면 밖에 뜨거나 무시됐다). 남은 거리는 나가는 애니메이션(phone-panel--out)이 지금 자리에서 간다
      if (!open) { usePhonePanel.getState().close(); return; }
      panel.style.transition = SOFT;
      panel.style.transform = "";
      later(460, () => panel.style.removeProperty("transition"));
      return;
    }
    if (open) { // 남은 거리를 전환이 간다
      unpaint("sheet");
      root.classList.remove("drag-sheet");
      p?.setSheet(true);
    } else { // 닫힘: 지금 자리에서 나가는 애니메이션(MenuModal.css menu-slide-out 의 --menu-from). 다 나갈 때까지 자리를 붙들어 둔다
      el(".menu-modal")?.style.setProperty("--menu-from", `${d.w - d.open}px`);
      p?.setSheet(false);
      later(400, () => {
        root.classList.remove("drag-sheet");
        unpaint("sheet");
      });
    }
  };
  document.addEventListener("touchend", end, { capture: true });
  document.addEventListener("touchcancel", end, { capture: true });
}

/**
 * 가로로 돌리면 네코만 보는 화면(아이폰의 스탠바이처럼): 제목 줄·대화를 걷고 거실이 화면을 채운다. 네코가 방에 있었으면
 * 그동안만 거실로 나온다(저장하지 않는다 — 세로로 돌리면 있던 자리로 돌아간다). 켜 둔 동안 화면이 꺼지지 않게 해 본다.
 *
 * 가로 동안 네코 자리는 늘 거실이어야 한다: 저장된 자리(방)를 다시 읽으면(켤 때·동기화로 설정이 올 때의 nekoStore.load) 거실
 * 자리가 사라져 화면 전체가 비었다(흰 화면 — 돌려야 돌아왔다). 누가 바꾸든 여기서 거실로 되돌리고, 그 값은 돌아갈 자리로만 기억한다.
 */
export function watchStandby(root: HTMLElement): void {
  const landscape = window.matchMedia("(orientation: landscape)");
  let before: NekoPlacement | null = null;
  let awake: { release(): Promise<void> } | null = null;
  const apply = () => {
    const on = landscape.matches;
    root.classList.toggle("standby", on);
    // 가로에서만 홈 막대 첫 쓸기를 앱이 받는다(바닥이 화면 끝까지). 세로는 한 번에 홈으로. 막대는 숨기지 않는다(lib.rs phone_edge_guard)
    void invoke("phone_edge_guard", { on }).catch(() => {});
    const stage = useNekoStore.getState().stage;
    setStandby(on); // 가려진 화면은 그리지 않는다(lib/standby)
    if (on) {
      before ??= stage.placement;
      if (stage.placement !== "dock") useNekoStore.setState({ stage: { ...stage, placement: "dock" } });
      drawer.set(false);
      // ponytail: 웹뷰가 Wake Lock 을 안 주면 그냥 자동 잠금 시간에 꺼진다
      const lock = (navigator as Navigator & { wakeLock?: { request(kind: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (!awake) void lock?.request("screen").then((l) => { if (landscape.matches) awake = l; else void l.release(); }).catch(() => {});
    } else {
      // 돌아갈 자리는 저장된 자리 — 가로 동안 다른 기기를 따라 옮긴 자리(neko/place)는 저장만 됐다
      const back = savedPlacement() ?? before;
      if (back && back !== stage.placement) useNekoStore.setState({ stage: { ...stage, placement: back } });
      before = null;
      void awake?.release().catch(() => {});
      awake = null;
    }
  };
  landscape.addEventListener("change", apply);
  apply();
  useNekoStore.subscribe((s) => {
    if (!landscape.matches || s.stage.placement === "dock") return;
    before = s.stage.placement;
    useNekoStore.setState({ stage: { ...s.stage, placement: "dock" } });
  });
}

/**
 * iOS 가 화면 그림(GPU)을 버리면(가로 화면을 오래 띄워 둠 등) 흰 화면만 남고, 돌려서 크기가 바뀌어야 다시 그렸다. 엔진이 알아채면
 * (REPAINT, neko/nekoHost) 가로 화면이면 앱 칸의 높이를 1px 줄였다가 두 프레임 뒤 되돌려 모든 층(벽·가구·창문·고양이)이 다시
 * 그리게 한다. 세로는 아래 여백(안전 영역)이 1px 로 튀니 흔들지 않는다 — 정지 그림 층은 useShown 이 다시 그린다
 */
function watchRepaint(root: HTMLElement): void {
  let busy = false;
  window.addEventListener(REPAINT, () => {
    const app = root.querySelector<HTMLElement>(".app");
    if (!app || busy || !root.classList.contains("standby")) return;
    busy = true;
    app.style.setProperty("padding-bottom", "1px");
    requestAnimationFrame(() => requestAnimationFrame(() => { app.style.removeProperty("padding-bottom"); busy = false; }));
  });
}

export function startPhone(): void {
  const root = document.documentElement;
  root.classList.add("phone");
  // 입력 칸을 누를 때 iOS 가 화면을 확대하지 않게(글자를 16px 로 키우는 대신)
  document.querySelector('meta[name="viewport"]')?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
  fitKeyboard(root);
  dropHover();
  watchEdgeDrags(root);
  watchStandby(root);
  watchRepaint(root);
}
