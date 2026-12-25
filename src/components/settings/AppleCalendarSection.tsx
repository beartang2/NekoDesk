import { useEffect, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronRight } from "lucide-react";
import { Collapse, Switch } from "../ui";
import { Fold } from "../Fold";
import { IS_PHONE } from "../../lib/platform";
import { appleCalApi, loadAppleCalSettings, loadAppleTarget, saveAppleCalSettings, saveAppleTarget, type AppleAccess, type AppleCalendar } from "../../lib/apple/appleCal";
import { loadAppleRemSettings, saveAppleRemSettings } from "../../lib/apple/appleReminders";
import { movableCount, movedInfo, moveToApple, NEKO_CAL, undoMove, type MoveKind } from "../../lib/apple/appleMove";
import "./AppleCalendarSection.css";

/** 계정별 펼침(이 기기에만). 펼친 계정만 든다 — 없는 계정은 접혀 있다. 캘린더·미리 알림 목록마다 하나만 펼친다(사용자 결정 2026-12-11) */
const OPEN_KEY = "nekodesk_apple_open";
function loadOpen(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** 색으로 채운 칩 위의 글자색: 밝은 색엔 어두운 글자, 어두운 색엔 흰 글자(둘 중 대비가 큰 쪽). 색을 못 읽으면 CSS 기본(강조색 칩) */
export function chipInk(hex: string): string | undefined {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return undefined;
  const n = parseInt(m[1], 16);
  const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const light = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return light > 0.179 ? "#111" : "#fff";
}

/**
 * 설정 › 연동 › 애플 캘린더·미리 알림(docs/neko-apple-calendar.md §2). 켜면 그때 처음 권한을 묻고, 고른 캘린더·목록만 화면·네코에게 간다.
 * 처음엔 아무것도 안 고른다. 이 기기 설정이다(동기화 안 함). 메뉴 개편(docs/neko-menu.md)에선 시스템 › 연동으로 옮긴다
 */
export function AppleCalendarSection() {
  return (
    <>
      <Linker
        reminders={false}
        title="애플 캘린더"
        targetLabel="새 일정은"
        note="고른 캘린더의 제목·시간·메모가 네코에게 갑니다."
        load={async () => ({ ...(await loadAppleCalSettings()), target: await loadAppleTarget() })}
        save={async (on, ids, target) => {
          await saveAppleCalSettings(on, ids);
          if (target !== undefined) await saveAppleTarget(target);
        }}
      />
      <Linker
        reminders
        title="미리 알림"
        targetLabel="새 할 일은"
        note="고른 목록의 내용·마감·메모가 네코에게 갑니다."
        load={loadAppleRemSettings}
        save={saveAppleRemSettings}
      />
    </>
  );
}

/** 연결 스위치 하나 + (허용했으면) 계정별로 접고 펴는 캘린더·목록 색 칩 + 새로 넣을 곳 + 안내 한 줄 */
function Linker({ reminders, title, targetLabel, note, load, save }: {
  reminders: boolean;
  title: string;
  targetLabel: string;
  note: string;
  load: () => Promise<{ on: boolean; ids: string[]; target: string | null }>;
  save: (on: boolean, ids: string[], target?: string | null) => Promise<void>;
}) {
  const [on, setOn] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [access, setAccess] = useState<AppleAccess | null>(null);
  const [cals, setCals] = useState<AppleCalendar[]>([]);
  const [busy, setBusy] = useState(false);
  /** 네코가 새로 넣을 곳(비면 시스템 기본) */
  const [target, setTarget] = useState("");
  /** 펼친 계정(foldKey → 펼쳤는가). 적어 둔 것이 없는 계정은 접혀 있다 — 머리줄의 고른 개수/전체만 보인다 */
  const [open, setOpen] = useState(loadOpen);
  const kind = reminders ? "rem:" : "cal:";
  const foldKey = (account: string) => `${kind}${account}`;

  /** 그 계정을 펴고 이 목록의 다른 계정은 접는다(펼친 것이면 접는다) */
  function fold(account: string) {
    const next = Object.fromEntries(Object.entries(loadOpen()).filter(([k, v]) => v && !k.startsWith(kind)));
    if (account !== openAccount) next[foldKey(account)] = true;
    setOpen(next);
    localStorage.setItem(OPEN_KEY, JSON.stringify(next));
  }

  useEffect(() => {
    void (async () => {
      const s = await load();
      setOn(s.on);
      setIds(s.ids);
      setTarget(s.target ?? "");
      const a = await appleCalApi.status(reminders).catch(() => null);
      setAccess(a);
      if (s.on && a === "full") setCals(await appleCalApi.calendars(reminders).catch(() => []));
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      if (!next) {
        setOn(false);
        await save(false, ids);
        return;
      }
      const a = await appleCalApi.request(reminders).catch(() => null);
      setAccess(a);
      if (a !== "full") return;
      setCals(await appleCalApi.calendars(reminders).catch(() => []));
      setOn(true);
      await save(true, ids);
    } finally {
      setBusy(false);
    }
  }

  function pick(id: string, checked: boolean) {
    const next = checked ? [...ids, id] : ids.filter((x) => x !== id);
    setIds(next);
    void save(on, next);
  }

  const blocked = access === "denied" || access === "restricted" || access === "write_only";
  // 새로 넣을 곳: 고른 것 중 쓸 수 있는 것(넣은 것이 화면에 보이게)
  const targets = cals.filter((c) => c.writable && ids.includes(c.id));
  const accounts = [...new Set(cals.map((c) => c.account))];
  // 펼친 계정 하나. 옛 버전이 여럿을 펼쳐 두었으면 가장 위의 것
  const openAccount = accounts.find((a) => a && open[foldKey(a)] === true);
  const pane = reminders ? "Privacy_Reminders" : "Privacy_Calendars";

  return (
    <section className="settings-section">
      <div className="settings-section__header">
        <h3 className="settings-section__title">{title}</h3>
        <Switch checked={on} onChange={(v) => void toggle(v)} label={`${title} 연결`} />
      </div>
      <Collapse open={blocked}>
        <div className="settings-row">
          <span className="settings-section__desc">시스템 설정에서 접근을 허용해 주세요.</span>
          <button
            className="settings-btn settings-btn--ghost"
            // 폰은 이 앱의 설정 화면, 맥은 개인정보 보호 › 캘린더·미리 알림
            onClick={() => void (IS_PHONE ? invoke("phone_open_settings") : invoke("open_url", { url: `x-apple.systempreferences:com.apple.preference.security?${pane}` })).catch(() => {})}
          >
            시스템 설정
          </button>
        </div>
      </Collapse>
      {/* 켜면 계정 묶음이 높이째 열리고, 끄면 접힌다 */}
      <Collapse open={on && access === "full"}>
          {accounts.map((account) => {
            const list = cals.filter((c) => c.account === account);
            // 계정 이름이 없는 묶음은 머리줄 없이 늘 편다
            const shown = !account || account === openAccount;
            return (
              <div key={account} className="apple-acct">
                {account && (
                  <button type="button" className="apple-acct__head" aria-expanded={shown} onClick={() => fold(account)}>
                    <ChevronRight size={12} aria-hidden />
                    <span className="apple-acct__name">{account}</span>
                    <span className="apple-acct__count">{list.filter((c) => ids.includes(c.id)).length}/{list.length}</span>
                  </button>
                )}
                {/* 계정 줄을 누르면 칩이 높이째 열리고 닫힌다(이름 없는 묶음은 늘 펼침) */}
                {(() => {
                  const chips = (
                  <div className={`apple-chips${account ? " apple-chips--under" : ""}`}>
                    {list.map((c) => {
                      const picked = ids.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          className="apple-chip"
                          aria-pressed={picked}
                          title={c.title}
                          style={{ "--chip": c.color || undefined, "--chip-ink": chipInk(c.color) } as CSSProperties}
                          onClick={() => pick(c.id, !picked)}
                        >
                          <span>{c.title}</span>
                        </button>
                      );
                    })}
                  </div>
                  );
                  return account ? <Fold open={shown}>{chips}</Fold> : chips;
                })()}
              </div>
            );
          })}
          {targets.length > 0 && (
            <div className="settings-row">
              <span className="settings-section__desc">{targetLabel}</span>
              <select
                className="settings-input"
                value={targets.some((c) => c.id === target) ? target : ""}
                onChange={(e) => { setTarget(e.target.value); void save(on, ids, e.target.value || null); }}
              >
                <option value="">기본</option>
                {targets.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </div>
          )}
          <p className="settings-section__desc">{note}</p>
          {!IS_PHONE && <MoveRow kind={reminders ? "todo" : "event"} />}
      </Collapse>
    </section>
  );
}

/**
 * 원본 하나로(문서 §5.2, 맥에서만): 앱의 일정·할 일을 '네코' 캘린더·목록으로 옮기는 버튼(옮길 것이 있을 때만)과, 옮긴 뒤 30일 동안의
 * 되돌리기. 누르면 한 번 더 묻는다(창 없이 그 자리에서)
 */
function MoveRow({ kind }: { kind: MoveKind }) {
  const [count, setCount] = useState(0);
  const [moved, setMoved] = useState({ n: 0, daysLeft: 0 });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const what = kind === "event" ? "일정" : "할 일";
  const refresh = async () => { setCount(await movableCount(kind)); setMoved(await movedInfo(kind)); };
  useEffect(() => { void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(f: () => Promise<string>) {
    setBusy(true);
    setAsking(false);
    try { setDone(await f()); } catch (e) { setDone(String(e)); } finally { setBusy(false); void refresh(); }
  }

  return (
    <>
      {/* 단추 ↔ 확인 줄: 하나가 접히며 다른 것이 열린다 */}
      <Collapse open={count > 0 && !asking}>
        <button className="settings-btn settings-btn--ghost" disabled={busy} onClick={() => setAsking(true)}>
          앱의 {what} {count}개를 '{NEKO_CAL}'{kind === "event" ? " 캘린더" : " 목록"}로 옮기기
        </button>
      </Collapse>
      <Collapse open={asking}>
        <div className="settings-row">
          <span className="settings-section__desc">옮기면 앱 목록에선 숨고, 30일 동안 되돌릴 수 있습니다.</span>
          <button className="settings-btn" disabled={busy} onClick={() => void run(async () => { const r = await moveToApple(kind); return `${r.moved}개 옮겼어요${r.failed ? ` (${r.failed}개 못 옮김)` : ""}.`; })}>옮기기</button>
          <button className="settings-btn settings-btn--ghost" onClick={() => setAsking(false)}>취소</button>
        </div>
      </Collapse>
      {moved.n > 0 && (
        <button className="settings-btn settings-btn--ghost" disabled={busy} onClick={() => void run(async () => { const r = await undoMove(kind); return `${r.undone}개 되돌렸어요${r.kept ? ` (그사이 고쳤거나 옮긴 ${r.kept}개는 ${kind === "event" ? "캘린더" : "미리 알림"}에 그대로 남겼어요)` : ""}.`; })}>
          옮긴 {what} 되돌리기({moved.daysLeft}일 남음)
        </button>
      )}
      {done && <p className="settings-section__desc">{done}</p>}
    </>
  );
}
