// 제목줄과 테마·확대(App.tsx 에서 옮김)
import { useRef, useEffect, useState } from "react";
import { DropdownMenu } from "radix-ui";
import { IS_PHONE } from "../lib/platform";
import { useStandby } from "../lib/standby";
import { Sun, Moon, Monitor, Menu, PanelRightClose, PanelRightOpen } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { TypingDots } from "./sidebar/SessionMark";
import { useMenuGroups, type MenuPick } from "./MenuModal";
import { systemDarkQuery, useThemePref, windowTheme, type ThemePref } from "../lib/theme";
import { applyThemeColors } from "../theme-colors";

/** CSS 색(oklch 등)을 0–1 RGB 로(캔버스가 풀어 준다) */
function cssRgb(color: string): [number, number, number] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const x = c.getContext("2d");
  if (!x) return [0, 0, 0];
  x.fillStyle = color.trim() || "#000";
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

export function useTheme() {
  const pref = useThemePref((s) => s.pref);
  const setPref = useThemePref((s) => s.setPref);
  // macOS 값은 웹뷰(matchMedia)가 아니라 창에 묻는다. 창 설정의 "theme": "Dark" 로 켜진 웹뷰는
  // setTheme(null) 뒤에도 다크라고 답해서, 라이트 맥에서 시스템으로 둬도 다크로 켜졌다.
  // 첫 값은 깜빡임을 줄이려는 어림값이고, 아래 theme() 가 곧 바로잡는다.
  const [systemDark, setSystemDark] = useState(() => systemDarkQuery().matches);
  const prefRef = useRef(pref);
  prefRef.current = pref;
  useEffect(() => {
    if (IS_PHONE) {
      // 폰: 창 테마(Tauri)는 iOS 에서 오지 않는다 — 웹 표준으로 읽는다. 밝게·어둡게로 박아 둔 동안엔 창에 건 값(phone_theme)이
      // 오니 시스템 값으로 받지 않는다. 낮밤 자동 전환은 앱을 쓰는 중이면 바로, 뒤에 있었으면 앞으로 올 때 맞춘다
      const q = systemDarkQuery();
      const on = () => { if (prefRef.current === "system" && !document.hidden) setSystemDark(q.matches); };
      q.addEventListener("change", on);
      document.addEventListener("visibilitychange", on);
      return () => { q.removeEventListener("change", on); document.removeEventListener("visibilitychange", on); };
    }
    // macOS 설정이 바뀌면 온다. 라이트·다크로 박아 둔 동안엔 그 값이 오지만 그땐 쓰지 않는다.
    const off = getCurrentWindow().onThemeChanged(({ payload }) => setSystemDark(payload === "dark"));
    return () => void off.then((f) => f()).catch(() => {});
  }, []);
  const isDark = pref === "system" ? systemDark : pref === "dark";

  useEffect(() => {
    if (IS_PHONE) return;
    // 다음 부팅에 창을 보이기 전 바탕·틀을 이 설정으로 칠하도록 적어 둔다(Rust window_theme) — 지금 창 바탕도 같이 맞춘다
    if (getCurrentWindow().label === "main") void invoke("save_window_theme", { pref }).catch(() => {});
    const w = getCurrentWindow();
    w.setTheme(windowTheme(pref))
      .then(() => (pref === "system" ? w.theme() : null))
      .then((t) => { if (t) setSystemDark(t === "dark"); })
      .catch(() => {});
  }, [pref]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("theme-transitioning");
    root.classList.toggle("light", !isDark);
    applyThemeColors(isDark);
    const t = setTimeout(() => root.classList.remove("theme-transitioning"), 250);
    return () => clearTimeout(t);
  }, [isDark]);

  // 폰: 고른 테마를 창에 건다 — 상태 막대 글자·키보드 색이 따라오고, 웹뷰·창 바탕을 앱 바탕색으로 칠해 바뀌는 사이
  // 흰 바탕이 비치지 않게 한다. 시스템이면 창은 iOS 를 따른다. 답은 iOS 자체 값(창에 건 값과 상관없음) — 시스템으로 돌아갈 때 맞는 값이 있게 늘 받는다
  // 가로 화면은 거실 벽 색으로 칠한다 — iOS 가 화면 그림을 버린 순간 보이는 바탕이 하얗게 튀지 않게(벽과 같은 색)
  const standby = useStandby();
  useEffect(() => {
    if (!IS_PHONE) return;
    const style = pref === "system" ? 0 : pref === "dark" ? 2 : 1;
    const wall = standby ? document.querySelector(".neko-slot--dock .neko-room__wall") : null;
    const bg = wall ? getComputedStyle(wall).fill : getComputedStyle(document.documentElement).getPropertyValue("--bg-base");
    invoke<boolean>("phone_theme", { style, bg: cssRgb(bg) })
      .then(setSystemDark)
      .catch(() => {});
  }, [pref, isDark, standby]);

  return { isDark, pref, cycle: () => setPref(THEME_NEXT[pref]) };
}

/** 제목 표시줄 테마 버튼. 아이콘은 지금 상태, 누르면 다음 것으로 넘어간다. */
export const THEME_NEXT: Record<ThemePref, ThemePref> = { light: "dark", dark: "system", system: "light" };
export const THEME_LABEL: Record<ThemePref, string> = { light: "라이트", dark: "다크", system: "시스템" };
const THEME_ICON: Record<ThemePref, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

const ZOOM_KEY = "nekodesk_zoom";
const ZOOM_STEP = 0.1;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.0;

function applyZoom(factor: number) {
  document.documentElement.style.zoom = String(factor);
  localStorage.setItem(ZOOM_KEY, String(factor));
}

export function useZoom() {
  const zoomRef = useRef<number>(1);

  useEffect(() => {
    const saved = parseFloat(localStorage.getItem(ZOOM_KEY) ?? "1");
    const initial = isNaN(saved) ? 1 : saved;
    zoomRef.current = initial;
    applyZoom(initial);

    function onKeyDown(e: KeyboardEvent) {
      if (!e.metaKey) return;
      const cur = zoomRef.current;
      let next: number | null = null;
      if (e.key === "=" || e.key === "+") next = Math.min(ZOOM_MAX, Math.round((cur + ZOOM_STEP) * 10) / 10);
      else if (e.key === "-")             next = Math.max(ZOOM_MIN, Math.round((cur - ZOOM_STEP) * 10) / 10);
      else if (e.key === "0")             next = 1;
      if (next === null) return;
      e.preventDefault();
      zoomRef.current = next;
      applyZoom(next);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function TitleBar({
  sessionTitle,
  onMenu,
  themePref,
  onThemeToggle,
  rightPanelVisible,
  onToggleRightPanel,
  onSessions,
  busyElsewhere = false,
}: {
  /** 폰: 제목을 누르면 대화 목록이 열린다(사이드바가 따로 없다). */
  onSessions?: () => void;
  /** 폰: 열린 대화 말고 다른 대화가 답하는 중 — 서랍 버튼에 작은 점 셋 */
  busyElsewhere?: boolean;
  sessionTitle: string;
  /** 버거 메뉴에서 고른 곳(docs/neko-menu.md §2): 묶음이면 설정 장을 그 묶음으로, 선물함·가계부면 창을. 폰은 null — 장의 첫 쪽(메뉴)을 연다 */
  onMenu: (to: MenuPick | null) => void;
  themePref: ThemePref;
  onThemeToggle: () => void;
  rightPanelVisible: boolean;
  onToggleRightPanel: () => void;
}) {
  const ThemeIcon = THEME_ICON[themePref];
  const menuGroups = useMenuGroups(); // '네코' 줄은 고양이 이름으로
  return (
    <header
      className="titlebar"
      // 끌기·두 번 눌러 확대는 macOS 에 맡긴다(Tauri start_dragging). 27.2 에서 이게 고장 나
      // JS 가 매 프레임 setPosition 으로 직접 옮겼는데, 배율 다른 화면 경계에서 위치가 튀어
      // 창이 두 화면을 오가며 깜빡이고 MenuBarAgent 가 CPU 를 먹었다. 27.3 에서 기본 끌기가 다시 된다.
      data-tauri-drag-region="deep"
    >
      <span className="titlebar__name">NekoDesk</span>
      <span className="titlebar__sep">/</span>
      {onSessions ? (
        <button type="button" className="titlebar__session titlebar__session--btn" onClick={onSessions}>
          <span className="titlebar__session-text">{sessionTitle || "대화 목록"}</span> ▾{busyElsewhere && <TypingDots small />}
        </button>
      ) : (
        <span className="titlebar__session">{sessionTitle}</span>
      )}
      <button className="titlebar__settings" onClick={onThemeToggle}
        title={`테마: ${THEME_LABEL[themePref]} — 누르면 ${THEME_LABEL[THEME_NEXT[themePref]]}`}>
        <ThemeIcon size={14} />
      </button>
      {IS_PHONE ? (
        <button className="titlebar__settings" onClick={() => onMenu(null)} title="메뉴" aria-label="메뉴">
          <Menu size={14} />
        </button>
      ) : (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button className="titlebar__settings" title="메뉴" aria-label="메뉴">
              <Menu size={14} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="titlebar-menu" align="end" sideOffset={4}>
              {menuGroups.map(({ id, label, Icon }) => (
                <DropdownMenu.Item key={id} className="titlebar-menu__item" onSelect={() => onMenu(id)}>
                  <Icon size={14} aria-hidden="true" />
                  {label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
      <button
        className={`titlebar__panel-toggle ${rightPanelVisible ? "titlebar__panel-toggle--active" : ""}`}
        onClick={onToggleRightPanel}
        title={rightPanelVisible ? "오른쪽 패널 접기" : "오른쪽 패널 펼치기"}
      >
        {rightPanelVisible ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
      </button>
    </header>
  );
}
