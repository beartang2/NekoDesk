import { useState, useEffect, useMemo, useRef } from "react";
import { execHistoryApi } from "../api/tauri";
import { appEvents } from "../lib/events";
import { useBackdropClose } from "../lib/backdrop";
import { Cat, ChevronLeft, ChevronRight, Gift, Receipt, Settings, SlidersHorizontal, X, type LucideIcon } from "lucide-react";
import { IS_PHONE } from "../lib/platform";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import { Tabs } from "radix-ui";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { EASE_FAST } from "./ui";
import { Fold } from "./Fold";
import { SettingsModal, type SettingsTab } from "./settings/SettingsModal";
import { openLedger } from "./Ledger";
import { ErrorBoundary } from "./ErrorBoundary";
import type { ExecHistoryItem } from "../agent/types";
import { parseDbTime } from "../lib/time";
import "./MenuModal.css";

// ── Exec History Panel (탭 내 임베딩용) ──────────────────────────────────────

function relativeTime(dateStr: string): string {
  const d = parseDbTime(dateStr);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return "방금";
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  return `${Math.floor(diff / 86400)}일 전`;
}

const LANG_LABEL: Record<string, string> = {
  python: "py", python3: "py", shell: "sh", sh: "sh", bash: "sh",
  applescript: "as", osascript: "as",
};
const LANG_COLOR: Record<string, string> = {
  py: "#44aa88", sh: "#4477ff", as: "#ff9900",
};

function ExecHistoryPanel() {
  const [items, setItems] = useState<ExecHistoryItem[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  async function load() {
    try {
      const result = await execHistoryApi.list();
      setItems(result);
    } catch {}
  }

  useEffect(() => {
    load();
    return appEvents.on("coderun", () => load());
  }, []);

  async function clearAll() {
    try {
      await execHistoryApi.clear();
      setItems([]);
      setExpandedId(null);
    } catch {}
  }

  if (items.length === 0) {
    return (
      <div className="menu-empty">
        <span>실행 이력이 없습니다.</span>
        <span className="menu-empty__sub">코드 실행을 요청하면 여기에 기록됩니다.</span>
      </div>
    );
  }

  return (
    <div className="menu-hist">
      <ul className="menu-hist__list">
        {items.map((item) => {
          const langKey = LANG_LABEL[item.language] ?? item.language.slice(0, 2);
          const langColor = LANG_COLOR[langKey] ?? "var(--text-muted)";
          const isExpanded = expandedId === item.id;
          const firstLine = item.code.split("\n")[0].slice(0, 48);
          return (
            <li
              key={item.id}
              className={`menu-hist__item ${isExpanded ? "menu-hist__item--open" : ""}`}
              onClick={() => setExpandedId(isExpanded ? null : item.id)}
            >
              <div className="menu-hist__row">
                <span className="menu-hist__lang" style={{ color: langColor }}>{langKey}</span>
                <span className="menu-hist__code">{firstLine}{item.code.length > 48 ? "…" : ""}</span>
                <span className={`menu-hist__exit ${item.exit_code === 0 ? "menu-hist__exit--ok" : "menu-hist__exit--err"}`}>
                  {item.exit_code === 0 ? "✓" : `✕ ${item.exit_code}`}
                </span>
                <span className="menu-hist__time">{relativeTime(item.executed_at)}</span>
              </div>
              <Fold open={isExpanded}>
                <div className="menu-hist__detail">
                  <pre className="menu-hist__pre menu-hist__pre--code">{item.code}</pre>
                  {item.stdout && <pre className="menu-hist__pre">{item.stdout}</pre>}
                  {item.stderr && <pre className="menu-hist__pre menu-hist__pre--err">{item.stderr}</pre>}
                </div>
              </Fold>
            </li>
          );
        })}
      </ul>
      <div className="menu-hist__footer">
        <button className="menu-hist__clear" onClick={clearAll}>이력 지우기</button>
      </div>
    </div>
  );
}

// ── Menu Modal ────────────────────────────────────────────────────────────────

/**
 * 메뉴의 묶음(docs/neko-menu.md §2·§3). 제목 줄의 버거 메뉴가 고른다 — 일반·네코·시스템은 이 장을 그 묶음으로 열고, 선물함·가계부는
 * 창을 연다(폰은 한 장).
 * 시스템만 안에 탭 넷을 둔다. 폰은 작은 메뉴가 없어 이 장의 첫 쪽이 메뉴다(group 이 null)
 */
export type MenuGroup = "general" | "neko" | "system";
export type SystemTab = "model" | "tools" | "connect" | "perm";
/** 메뉴 줄 하나가 고르는 것: 묶음, 또는 따로 여는 선물함·가계부 */
export type MenuPick = MenuGroup | "gifts" | "ledger";
export interface MenuAt {
  /** null = 메뉴 목록(폰의 첫 쪽) */
  group: MenuGroup | null;
  /** 시스템 묶음에서 보던 탭 */
  tab: SystemTab;
}
export const MENU_GROUPS: { id: MenuPick; label: string; Icon: LucideIcon }[] = [
  { id: "general", label: "일반", Icon: SlidersHorizontal },
  { id: "neko", label: "네코", Icon: Cat },
  { id: "gifts", label: "선물함", Icon: Gift },
  { id: "ledger", label: "가계부", Icon: Receipt },
  { id: "system", label: "시스템", Icon: Settings },
];
/**
 * 메뉴 줄들. '네코' 줄의 이름은 사용자가 정한 고양이 이름이다(사용자 2026-12-08 — 이름을 바꾸면 따라간다). 버거 메뉴(App)와
 * 폰의 메뉴 쪽, 설정 장의 머리가 같이 쓴다
 */
export function useMenuGroups() {
  const name = useSettingsStore(nekoNameOf);
  return useMemo(() => MENU_GROUPS.map((g) => (g.id === "neko" ? { ...g, label: name } : g)), [name]);
}
const SYSTEM_TABS: [SystemTab, string][] = [["model", "모델"], ["tools", "도구"], ["connect", "연동"], ["perm", "권한·업데이트"]];
/** 쪽의 차례(넘어갈 때 어느 쪽에서 들어올지) */
const ORDER = ["list", "general", "neko", "model", "tools", "connect", "perm"];
const pageOf = (at: MenuAt): SettingsTab | "list" => (at.group === null ? "list" : at.group === "system" ? at.tab : at.group);

interface MenuModalProps {
  onClose: () => void;
  isDark: boolean;
  /** 지금 보는 곳과 옮기기. App 이 든다 — 버거 메뉴·명령 팔레트·⌘, 가 같은 값을 바꾼다 */
  at: MenuAt;
  onAt: (at: MenuAt) => void;
  /** 선물함 열기(폰의 메뉴 쪽에서 — 맥은 버거 메뉴가 바로 연다) */
  onGifts: () => void;
  /** 닫히는 중. 퇴장 애니메이션을 틀고, 끝나면 onClosed 로 알린다. */
  leaving?: boolean;
  onClosed?: () => void;
}

export function MenuModal({ onClose, isDark, at, onAt, onGifts, leaving, onClosed }: MenuModalProps) {
  const page = pageOf(at);
  const groups = useMenuGroups();
  // 오른쪽 쪽으로 가면 내용이 오른쪽에서 들어온다. 어디로 움직였는지 몸으로 읽힌다.
  const last = useRef(page);
  const dir = Math.sign(ORDER.indexOf(page) - ORDER.indexOf(last.current));
  const dirRef = useRef(0);
  if (last.current !== page) { dirRef.current = dir; last.current = page; }
  const bodyRef = useRef<HTMLDivElement>(null);

  const backdrop = useBackdropClose(onClose);
  const pick = (id: MenuPick) => (id === "gifts" ? onGifts() : id === "ledger" ? openLedger() : onAt({ ...at, group: id }));

  return (
    <MotionConfig reducedMotion="user">
      <div className="menu-backdrop" data-leaving={leaving ? "" : undefined} {...backdrop}>
        <Tabs.Root asChild value={at.tab} onValueChange={(v) => onAt({ ...at, tab: v as SystemTab })}>
          <div
            className="menu-modal"
            // 안쪽 요소의 애니메이션도 여기로 올라온다. 퇴장 애니메이션일 때만 뗀다.
            onAnimationEnd={(e) => { if (e.animationName === "menu-slide-out") onClosed?.(); }}
          >
            <div className="menu-modal__header">
              {/* 폰: 묶음 쪽에서 메뉴로 돌아간다. 맥은 제목 줄의 버거가 늘 보여 뒤로가 없다 */}
              {IS_PHONE && at.group !== null && (
                <button type="button" className="menu-modal__back" onClick={() => onAt({ ...at, group: null })} aria-label="메뉴로">
                  <ChevronLeft size={16} />
                </button>
              )}
              <h2 className="menu-modal__title">{at.group === null ? "메뉴" : groups.find((g) => g.id === at.group)?.label}</h2>
              <button className="menu-modal__close" onClick={onClose} aria-label="닫기"><X size={13} /></button>
            </div>
            {/* 시스템 탭 줄은 높이째 열리고 닫힌다 — 미끄러지는 패널 위로 툭 붙지 않게 */}
            <Fold open={at.group === "system"}>
              <Tabs.List className="menu-modal__tabs" aria-label="시스템">
                {SYSTEM_TABS.map(([id, label]) => (
                  <Tabs.Trigger key={id} value={id} className="menu-tab">
                    {at.tab === id && (
                      <motion.span layoutId="menu-tab-indicator" className="menu-tab__indicator" transition={EASE_FAST} />
                    )}
                    {label}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
            </Fold>

            {/* 경계를 본문에만 둔다. 패널 전체를 감싸면 오류 화면이 퇴장 애니메이션 없이 떠서
                닫아도 animationend 가 안 와 화면에 남는다. 여기면 틀·닫기 버튼이 살아 있다. */}
            <div className="menu-modal__body" ref={bodyRef}>
              <AnimatePresence
                mode="wait"
                initial={false}
                custom={dirRef.current}
                // 나간 쪽의 스크롤 위치를 새 쪽이 물려받지 않게.
                onExitComplete={() => bodyRef.current?.scrollTo({ top: 0 })}
              >
                <motion.div
                  key={page}
                  custom={dirRef.current}
                  variants={TAB_SLIDE}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="menu-modal__panel"
                >
                  <ErrorBoundary label="설정">
                    {page === "list" ? (
                      <nav className="menu-list" aria-label="메뉴">
                        {groups.map(({ id, label, Icon }) => (
                          <button key={id} type="button" className="menu-list__row" onClick={() => pick(id)}>
                            <Icon size={18} aria-hidden="true" />
                            <span>{label}</span>
                            <ChevronRight size={15} aria-hidden="true" />
                          </button>
                        ))}
                      </nav>
                    ) : (
                      <SettingsModal
                        asTab
                        tab={page}
                        onClose={onClose}
                        isDark={isDark}
                        // 실행 이력은 도구 탭 맨 아래(코드 실행 도구의 기록 — 탭 하나를 줄였다)
                        after={page === "tools" ? (
                          <section className="settings-section menu-hist-section">
                            <h3 className="settings-section__title">실행 이력</h3>
                            <ExecHistoryPanel />
                          </section>
                        ) : undefined}
                      />
                    )}
                  </ErrorBoundary>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </Tabs.Root>
      </div>
    </MotionConfig>
  );
}

// 나갈 땐 짧게, 들어올 땐 조금 길게. 둘 다 길면 쪽 하나 넘기는 데 굼뜨다.
const TAB_SLIDE = {
  enter: (d: number) => ({ opacity: 0, x: d * 14 }),
  center: { opacity: 1, x: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const } },
  exit: (d: number) => ({ opacity: 0, x: d * -10, transition: { duration: 0.1, ease: "easeIn" as const } }),
};
