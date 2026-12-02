import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyThemeColors } from "../theme-colors";
import { loadThemePref, resolveDark, THEME_PREF_EVENT, windowTheme, type ThemePref } from "./theme";

function paint(isDark: boolean) {
  document.documentElement.classList.toggle("light", !isDark);
  applyThemeColors(isDark);
}

/**
 * 따로 뜬 창(빠른 질문·캡처 막·뷰어·빛 알림·네코 창)을 메인 창과 같은 테마로. 같은 origin 이라 localStorage 를 같이 쓴다.
 * 열려 있는 동안 바뀌는 것은 followWindowTheme 이 듣는다.
 * `nativeTitle` 은 macOS 창 틀(제목 표시줄)까지 맞출 때 — 투명한 캡처 막엔 틀이 없다.
 */
export function syncWindowTheme(nativeTitle = true, pref: ThemePref = loadThemePref()) {
  paint(resolveDark(pref));
  if (!nativeTitle) return;
  // 시스템이면 창 테마를 풀고 나서 창에 다시 묻는다 — 웹뷰의 matchMedia 는 늦거나 틀린다(App 의 useTheme).
  const w = getCurrentWindow();
  w.setTheme(windowTheme(pref))
    .then(() => (pref === "system" ? w.theme() : null))
    .then((t) => { if (t) paint(t === "dark"); })
    .catch(() => {});
}

/**
 * 창이 열려 있는 동안 테마를 따라간다(사용자: 다크 모드로 바꿔도 따로 뜬 창은 안 바뀐다). 메인 창이 설정을 바꾸면 다시 칠하고
 * (틀도), 설정이 '시스템'이면 macOS 다크 모드가 바뀔 때 창이 받는 onThemeChanged 를 따른다. 돌려준 함수로 푼다(창을 닫을 때).
 * 폰엔 따로 뜨는 창이 없어 쓰는 곳이 없다.
 */
export function followWindowTheme(nativeTitle = true): () => void {
  let pref = loadThemePref();
  const offs = [
    listen<ThemePref>(THEME_PREF_EVENT, ({ payload }) => { pref = payload; syncWindowTheme(nativeTitle, pref); }),
    getCurrentWindow().onThemeChanged(({ payload }) => { if (pref === "system") paint(payload === "dark"); }),
  ];
  return () => { for (const off of offs) void off.then((f) => f()).catch(() => {}); };
}
