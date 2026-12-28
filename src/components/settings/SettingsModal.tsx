import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { IS_PHONE } from "../../lib/platform";
import { APPLE_CAL_SUPPORTED } from "../../lib/apple/appleCal";
import { AppleCalendarSection } from "./AppleCalendarSection";
import { invoke } from "@tauri-apps/api/core";
import { settingsApi } from "../../api/tauri";
import { X, Trash2, Settings, MapPin, Loader2, ChevronLeft, ChevronRight, ArrowUpRight, Brain as BrainIcon, Map as MapIcon, NotebookPen, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { openPhonePanel } from "../../neko/panel";
import { Collapse, IconButton, SavedLabel, Segmented, listItem } from "../ui";
import { DayCloseSetting } from "./DayCloseSetting";
import { WalkLogPage } from "../../neko/walk/WalkLogPage";
import { DiaryPage, useDiaryPage } from "../../neko/diary/DiaryPage";
import { openWalkLog, useWalkLogPage } from "../../neko/walk/walkLogOpen";
import { SyncedText } from "./SyncedText";
import { DEFAULT_CHAT_SYSTEM_PROMPT } from "../../agent/llm-client";
import { getStoredAccent, saveAccentHex, setAccentVars } from "../../theme-colors";
import { useThemePref } from "../../lib/theme";
import { NekoSettingsSection } from "../../neko/settings/NekoSettingsSection";
import { NekoDevSection } from "../../neko/settings/NekoDevSection";
import { DEFAULT_NEKO_NAME, nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { josa } from "../../lib/hangul";
import { forgetAlwaysRule, listAlwaysRules, loadPermissionRules, ruleLabel } from "../../agent/loop/permissions";
import { UpdateSection } from "../Update";
import { useBackdropClose } from "../../lib/backdrop";
import "./SettingsModal.css";
import { SecretInput } from "./SecretInput";
import { ModelProfilesSection, GenParamsSection, ToolModeSection } from "./ModelSections";
import { NekoAboutPage } from "./MemorySections";
import { SyncSection } from "./SyncSection";
import { NewsSection, ImageGenSection, PhonePermSection, McpSection, ToolsSection } from "./Integrations";
// 밖에서 SettingsModal 로 찾던 것(시험·메뉴·폰 장)은 그대로 여기서 내보낸다
export type { McpServer } from "./Integrations";
export { MemoriesSection, MindNotesSection, NekoAboutPage } from "./MemorySections";
export { ModelProfilesSection } from "./ModelSections";
export { pawFade, SyncSection } from "./SyncSection";

function MemorySection() {
  const autoCompact = useSettingsStore((s) => s.autoCompact);
  const setAutoCompact = useSettingsStore((s) => s.setAutoCompact);
  const name = useSettingsStore(nekoNameOf);
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">자동 요약</h3>
      <p className="settings-section__desc">
        대화가 길어지면 {josa(name, "이/가")} 앞부분을 요약해 기억합니다. 끄면 오래된 내용은 잊습니다.
        화면의 대화는 어느 쪽이든 남습니다. Claude 는 요약 한 번에 요청 한 번 정도 비용이 듭니다.
      </p>
      <Segmented
        value={autoCompact ? "on" : "off"}
        onChange={(v) => setAutoCompact(v === "on")}
        options={[{ value: "on", label: "켬" }, { value: "off", label: "끔" }]}
      />
    </section>
  );
}

function SessionRetentionSection() {
  const days = useSettingsStore((s) => s.sessionRetention);
  const setDays = useSettingsStore((s) => s.setSessionRetention);
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">오래된 대화 지우기</h3>
      <p className="settings-section__desc">
        이 기간 동안 쓰지 않은 대화를 앱을 켤 때 지웁니다. 열린 대화와 기억은 남습니다. 지운 대화는 되살릴 수 없습니다.
        처음 켠 날부터 이 기간 동안은 지우지 않습니다.
      </p>
      <Segmented
        value={String(days)}
        onChange={(v) => setDays(v === "0" ? 0 : v === "90" ? 90 : 30)}
        options={[{ value: "0", label: "끔" }, { value: "30", label: "30일" }, { value: "90", label: "90일" }]}
      />
    </section>
  );
}

// ── User profile section ──────────────────────────────────────────────────────

const DEFAULT_USER_PROFILE = `이름:
직업:
GitHub: https://github.com/
관심사:
사용 언어/기술:
기타: `;

function UserProfileSection() {
  const name = useSettingsStore(nekoNameOf);
  const stored = useSettingsStore((s) => s.userProfile);
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">사용자 프로필</h3>
      <p className="settings-section__desc">
        {josa(name, "이/가")} 대화할 때 참고하는 내 정보입니다.
      </p>
      <SyncedText stored={stored} fallback={DEFAULT_USER_PROFILE} onSave={(v) => useSettingsStore.getState().setUserProfile(v)} />
    </section>
  );
}

// ── Weather section ───────────────────────────────────────────────────────────

function WeatherSection() {
  const location = useSettingsStore((s) => s.weatherLocation);
  const setLocation = useSettingsStore((s) => s.setWeatherLocation);
  const name = useSettingsStore(nekoNameOf);
  // 글자마다 저장하면 칠 때마다 날씨를 새로 찾는다. 다 치고 나서 쓴다.
  const [draft, setDraft] = useState(location);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 위치 서비스에 묻는다. 처음 한 번은 권한 창이 뜬다.
  async function fillCurrentLocation() {
    setLocating(true);
    setError(null);
    try {
      const here = await invoke<string>("location_current");
      setDraft(here);
      setLocation(here);
    } catch (e) {
      setError(String(e));
    } finally {
      setLocating(false);
    }
  }

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">날씨와 위치</h3>
      <p className="settings-section__desc">
        {name} 방 액자에 날씨를 표시합니다. 최근에 앱을 연 기기의 동네를 먼저 쓰고, 어느 기기도 위치를 모르면
        이 지역을 씁니다(산책 지도의 집도 같습니다). 둘 다 없으면 표시하지 않습니다.
      </p>
      <div className="settings-row">
        <input
          className="settings-input"
          value={draft}
          placeholder="예: Seoul, 부산"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setLocation(draft.trim())}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
        <button className="settings-btn settings-btn--ghost" onClick={fillCurrentLocation} disabled={locating}>
          {locating ? <Loader2 size={12} className="ui-spin" /> : <MapPin size={12} />}
          {locating ? "찾는 중" : "현재 위치"}
        </button>
      </div>
      <Collapse open={!!error}>
        <div className="server-error" onClick={() => setError(null)}>{error}</div>
      </Collapse>
    </section>
  );
}

// ── Tool approval rules section ───────────────────────────────────────────────

const WRITE_ROOTS_KEY = "fs_write_roots";

/**
 * "항상 허용" 해둔 툴 규칙과 파일 쓰기 루트를 보여주고 지운다.
 *
 * 승인은 쌓이면 잊힌다. 무엇을 열어뒀는지 한 곳에서 볼 수 없으면 "항상 허용" 은
 * 안전한 선택지가 아니다.
 */
function ToolRulesSection() {
  const [rules, setRules] = useState<string[]>([]);
  const [roots, setRoots] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    await loadPermissionRules();
    setRules(listAlwaysRules());
    try {
      const raw = await settingsApi.get(WRITE_ROOTS_KEY);
      setRoots(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setRoots([]);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function removeRule(key: string) {
    await forgetAlwaysRule(key);
    setRules(listAlwaysRules());
  }

  async function removeRoot(dir: string) {
    const next = roots.filter((r) => r !== dir);
    await settingsApi.set(WRITE_ROOTS_KEY, JSON.stringify(next));
    setRoots(next);
  }

  const empty = rules.length === 0 && roots.length === 0;

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">항상 허용한 작업</h3>
      <p className="settings-section__desc">
        확인 창에서 "항상" 을 고른 작업입니다. 지우면 다음부터 다시 묻습니다.
        위험한 명령(rm -rf, sudo 등)은 매번 확인합니다.
      </p>
      {empty ? (
        <div className="settings-empty">없습니다.</div>
      ) : (
        <div className="rule-list">
          <AnimatePresence mode="popLayout" initial={false}>
            {rules.map((key) => (
              <motion.div className="rule-row" key={key} {...listItem}>
                <code className="rule-row__key">{key.startsWith("mcp:") ? `MCP: ${ruleLabel(key)}` : key}</code>
                <IconButton label="지우기" danger onClick={() => removeRule(key)}><Trash2 size={12} /></IconButton>
              </motion.div>
            ))}
            {roots.map((dir) => (
              <motion.div className="rule-row" key={`root:${dir}`} {...listItem}>
                <code className="rule-row__key">쓰기 허용: {dir}</code>
                <IconButton label="지우기" danger onClick={() => removeRoot(dir)}><Trash2 size={12} /></IconButton>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

// ── Settings modal ────────────────────────────────────────────────────────────

/** 네코 묶음의 쪽들(사용자 2026-12-08: 네코 안을 목록으로). 이름은 고양이 이름을 따라간다 */
type NekoPageId = "about" | "diary" | "walks" | "settings";
const NEKO_PAGES: { id: NekoPageId; label: (name: string) => string; Icon: LucideIcon }[] = [
  { id: "about", label: (name) => `${name}에 대해`, Icon: BrainIcon },
  { id: "diary", label: (name) => `${name} 일기`, Icon: NotebookPen },
  { id: "walks", label: () => "산책 기록", Icon: MapIcon },
  { id: "settings", label: (name) => `${name} 설정`, Icon: SlidersHorizontal },
];

/**
 * "{이름} 설정" 페이지: 네코 프로필(이름·성격 글), 고양이(생김새·자리·벽지), 하루 마무리, 개발자(개발 빌드만).
 * 맥은 설정 장 안의 하위 페이지, 폰은 전체 화면 한 장(PhonePanel)이 이것을 그린다
 */
export function NekoSettingsPage({ onClose }: { onClose?: () => void }) {
  // 이름은 칠 때마다 저장해서 화면 곳곳이 바로 따라 바뀐다.
  const nekoNameRaw = useSettingsStore((s) => s.nekoName);
  const setNekoName = useSettingsStore((s) => s.setNekoName);
  const nekoName = useSettingsStore(nekoNameOf);
  // 네코 프로필(neko_persona, 맥·폰 같이). neko.persona 로 유르미도 고친다 — 칸은 저장된 글을 따라간다(SyncedText)
  const systemPrompt = useSettingsStore((s) => s.systemPrompt);
  return (
    <>
              {/* ── 네코 프로필: 이름 + 시스템 프롬프트 ─────────────────── */}
              <section className="settings-section">
                <h3 className="settings-section__title">네코 프로필</h3>
                <div className="settings-field">
                  <span className="settings-field__label">이름</span>
                  <input className="settings-input" value={nekoNameRaw} placeholder={DEFAULT_NEKO_NAME}
                    onChange={(e) => setNekoName(e.target.value)} />
                </div>
                <p className="settings-section__desc">
                  {nekoName}의 성격과 말투를 직접 정할 수 있습니다.
                </p>
                <SyncedText stored={systemPrompt} fallback={DEFAULT_CHAT_SYSTEM_PROMPT} onSave={(v) => useSettingsStore.getState().setSystemPrompt(v)} />
              </section>

              {/* ── 고양이(네코): 외형·자리 ─────────────────────────── */}
              <NekoSettingsSection />

              {/* ── 하루 마무리: 켬·끔과 시각(docs/neko-day-close.md §8) ── */}
              <DayCloseSetting />

              {/* ── 개발자(개발 빌드에서만 — 배포 빌드엔 칸이 없다) ──────── */}
              {import.meta.env.DEV && <NekoDevSection />}
    </>
  );
}

export type SettingsTab = "general" | "neko" | "model" | "tools" | "connect" | "perm";

interface SettingsModalProps {
  onClose: () => void;
  isDark: boolean;
  /** true일 때 backdrop/헤더 없이 body 내용만 렌더링 (MenuModal 탭 내 임베딩용) */
  asTab?: boolean;
  /** 보여줄 묶음(일반·네코) 또는 시스템의 탭(모델·도구·연동·권한). 머리와 탭 버튼은 MenuModal 이 그린다. */
  tab?: SettingsTab;
  /** 이 쪽 맨 아래에 덧붙일 것(도구 탭의 실행 이력 — MenuModal 이 넘긴다) */
  after?: React.ReactNode;
}

export function SettingsModal({ onClose, isDark, asTab, tab = "general", after }: SettingsModalProps) {
  // Accent color (full hex — hue + saturation + lightness 모두 반영)
  const themePref = useThemePref((s) => s.pref);
  const setThemePref = useThemePref((s) => s.setPref);
  const [accentHex, setAccentHex] = useState(() => getStoredAccent());
  const accentInputRef = useRef<HTMLInputElement | null>(null);

  function handleAccentChange(hex: string) {
    setAccentHex(hex);
    saveAccentHex(hex);
    setAccentVars(hex, isDark);
  }

  function resetAccent() {
    const defaultHex = "#75a7ce";
    saveAccentHex(defaultHex);
    setAccentVars(defaultHex, isDark);
    setAccentHex(defaultHex);
  }

  const nekoName = useSettingsStore(nekoNameOf);

  // Brave Search API key — 키체인에(SecretInput). 저장되면 잠깐 "저장됨".
  const [braveSearchSaved, setBraveSearchSaved] = useState(false);
  function onBraveSaved() {
    setBraveSearchSaved(true);
    setTimeout(() => setBraveSearchSaved(false), 1500);
  }

  // 바탕을 눌러 닫기(누른 곳·뗀 곳 둘 다 바탕일 때만).
  const backdrop = useBackdropClose(onClose);

  // "{이름}에 대해": 맥은 이 창 안의 하위 페이지(뒤로 가기), 폰은 전체 화면 한 장(PhonePanel). 열면 맨 위부터, 돌아오면 보던 자리로
  const [sub, setSub] = useState<null | NekoPageId>(null);
  // 네코 목록 ↔ 하위 쪽(소개·일기·산책·설정)이 바뀌면 새 쪽이 살짝 떠오르며 들어온다(처음 그릴 땐 그대로 — 탭은 TAB_SLIDE 가 민다)
  const subSeen = useRef<{ sub: typeof sub; swapped: boolean }>({ sub, swapped: false });
  if (subSeen.current.sub !== sub) subSeen.current = { sub, swapped: true };
  const subIn = subSeen.current.swapped && tab === "neko" ? " settings-modal__body--swap" : "";
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const backTo = useRef(0);
  const scroller = () => {
    for (let el: HTMLElement | null = bodyRef.current; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    return null;
  };
  const openSub = (to: NekoPageId) => {
    backTo.current = scroller()?.scrollTop ?? 0;
    setSub(to);
  };
  // 네코 묶음의 한 줄을 눌렀다: 폰은 전체 화면 한 장(PhonePanel), 맥은 이 장 안의 하위 페이지
  const openNekoPage = (to: NekoPageId) => {
    if (!IS_PHONE) { openSub(to); return; }
    if (to === "walks") void openWalkLog();
    else openPhonePanel(to === "about" ? "neko-about" : to === "diary" ? "neko-diary" : "neko-settings");
  };
  // 산책 기록(docs/neko-menu.md §5): 맥은 이 장 안의 하위 페이지, 폰은 한 장. 지도 버튼·명령 팔레트·대화 링크가 부탁하면(openWalkLog)
  // App 이 이 장을 네코 묶음으로 열고, 여기서 하위 페이지로 들어간다(부탁은 페이지가 읽고 비운다)
  const walkAsk = useWalkLogPage((s) => s.ask);
  useEffect(() => { if (walkAsk && tab === "neko" && !IS_PHONE && sub !== "walks") openSub("walks"); }, [walkAsk, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = scroller() ?? bodyRef.current?.parentElement;
    if (el) el.scrollTop = sub ? 0 : backTo.current;
  }, [sub]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = (
        <div className={`settings-modal__body${subIn}`} ref={bodyRef}>
          {tab === "neko" && sub && (
            <>
              <div className="settings-subpage">
                {/* 일기를 읽는 중이면 날짜 목록으로, 그 밖엔 네코 목록으로 */}
                <button type="button" className="settings-btn settings-btn--ghost settings-subpage__back" aria-label="뒤로"
                  onClick={() => { if (sub === "diary" && useDiaryPage.getState().day) useDiaryPage.setState({ day: null }); else setSub(null); }}>
                  <ChevronLeft size={13} />
                </button>
                <h2 className="settings-subpage__title">{NEKO_PAGES.find((p) => p.id === sub)!.label(nekoName)}</h2>
              </div>
              {sub === "about" ? <NekoAboutPage /> : sub === "diary" ? <DiaryPage /> : sub === "walks" ? <WalkLogPage isDark={isDark} /> : <NekoSettingsPage onClose={onClose} />}
            </>
          )}
          {/* 묶음은 docs/neko-menu.md §3: 일반(앱 기본) / 네코 / 시스템(모델·도구·연동·권한). 머리와 탭은 MenuModal 이 그린다 */}
          {tab === "general" && (
            <>
              {/* ── 테마 ─────────────────────────────────────────────── */}
              <section className="settings-section">
                <div className="settings-section__header">
                  <h3 className="settings-section__title">테마</h3>
                  <Segmented
                    value={themePref}
                    onChange={setThemePref}
                    options={[
                      { value: "light", label: "라이트" },
                      { value: "dark", label: "다크" },
                      { value: "system", label: "시스템" },
                    ]}
                  />
                </div>
              </section>

              {/* ── 포인트 색상 ──────────────────────────────────────── */}
              <section className="settings-section">
                <div className="settings-section__header">
                  <h3 className="settings-section__title">포인트 색상</h3>
                  <div className="settings-inline">
                    <div className="color-row__swatch"
                      style={{ background: accentHex }}
                      onClick={() => accentInputRef.current?.click()}
                    >
                      <input
                        ref={accentInputRef}
                        type="color"
                        value={accentHex}
                        onChange={(e) => handleAccentChange(e.target.value)}
                        className="color-row__input"
                      />
                    </div>
                    <button className="settings-btn settings-btn--ghost" onClick={resetAccent}>초기화</button>
                  </div>
                </div>
              </section>

              {/* ── 사용자 프로필 ────────────────────────────────────── */}
              <UserProfileSection />

              {/* ── 날씨와 위치 ──────────────────────────────────────── */}
              <WeatherSection />

              {/* ── 오래된 대화 지우기 ───────────────────────────────── */}
              <SessionRetentionSection />
            </>
          )}
          {/* 네코 묶음의 첫 쪽: 목록 네 줄(사용자 2026-12-08). 맥은 이 장 안의 하위 페이지로, 폰은 한 장으로 연다 */}
          {tab === "neko" && !sub && (
            <nav className="menu-list menu-list--page" aria-label="네코">
              {NEKO_PAGES.map(({ id, label, Icon }) => (
                <button key={id} type="button" className="menu-list__row" onClick={() => openNekoPage(id)}>
                  <Icon size={IS_PHONE ? 18 : 15} aria-hidden="true" />
                  <span>{label(nekoName)}</span>
                  <ChevronRight size={IS_PHONE ? 15 : 13} aria-hidden="true" />
                </button>
              ))}
            </nav>
          )}
          {tab === "model" && (
            <>
              {/* ── 모델 프로필 ──────────────────────────────────────── */}
              <ModelProfilesSection />

              {/* ── 생성 파라미터 ─────────────────────────────────────── */}
              <GenParamsSection />

              {/* ── 툴 호출 방식 ──────────────────────────────────────── */}
              <ToolModeSection />
              <MemorySection />
            </>
          )}
          {tab === "connect" && (
            <>
              {/* ── 이미지 생성 ──────────────────────────────────────── */}
              <ImageGenSection />

              {/* ── Brave Search API ─────────────────────────────────── */}
              <section className="settings-section">
                <h3 className="settings-section__title">Brave Search API</h3>
                <p className="settings-section__desc">
                  DuckDuckGo 결과가 없을 때 대신 사용합니다. api.search.brave.com 에서 무료로 받을 수 있습니다(월 2,000회).
                </p>
                <div className="settings-row">
                  <SecretInput secretKey="brave_search_key" placeholder="BSA..." onSaved={onBraveSaved} />
                  {braveSearchSaved && <SavedLabel saved />}
                </div>
              </section>

              {/* ── 뉴스 쓰기 ─────────────────────────────────────────── */}
              <NewsSection />

              {/* ── 애플 캘린더(맥, docs/neko-apple-calendar.md) ───────────────── */}
              {APPLE_CAL_SUPPORTED && <AppleCalendarSection />}

              {/* ── 기기 간 동기화 ───────────────────────────────────── */}
              <SyncSection />
            </>
          )}
          {tab === "tools" && (
            <>
              <ToolsSection />

              {/* ── MCP 서버 (폰은 stdio 서버를 못 띄운다) ──────────────── */}
              {!IS_PHONE && <McpSection />}

              {/* ── 항상 허용한 작업 ──────────────────────────────────── */}
              <ToolRulesSection />
            </>
          )}
          {tab === "perm" && (
            <>
              {/* ── 업데이트(사용자 2026-12-08: 일반에서 시스템으로) ─────── */}
              <UpdateSection />

              {/* ── 권한 설정 ─────────────────────────────────────────── */}
              {IS_PHONE ? <PhonePermSection /> : <section className="settings-section">
                <h3 className="settings-section__title">권한 설정</h3>
                <p className="settings-section__desc">
                  앱에 필요한 macOS 권한입니다. 누르면 시스템 설정이 열립니다.
                </p>
                <div className="perm-grid">
                  {[
                    {
                      label: "손쉬운 사용",
                      desc: "다른 앱 제어",
                      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
                    },
                    {
                      label: "전체 디스크 접근",
                      desc: "보호된 파일/폴더 읽기·쓰기",
                      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
                    },
                    {
                      label: "화면 녹화",
                      desc: "스크린샷·화면 캡처 접근",
                      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
                    },
                    {
                      label: "위치 서비스",
                      desc: "현재 위치(날씨·산책 지도의 집)",
                      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices",
                    },
                  ].map(({ label, desc, url }) => (
                    <button
                      key={label}
                      className="perm-btn"
                      onClick={() => invoke("open_url", { url })}
                    >
                      <span className="perm-btn__label">{label}</span>
                      <span className="perm-btn__desc">{desc}</span>
                      <ArrowUpRight size={12} className="perm-btn__arrow" />
                    </button>
                  ))}
                </div>
              </section>}
            </>
          )}
          {after}
        </div>
  );

  if (asTab) return body;

  return (
    <div className="settings-backdrop" {...backdrop}>
      <div className="settings-modal">
        <div className="settings-modal__header">
          <span className="settings-modal__title"><Settings size={13} strokeWidth={2} /> 설정</span>
          <button className="settings-modal__close" onClick={onClose}><X size={13} /></button>
        </div>
        {body}
      </div>
    </div>
  );
}
