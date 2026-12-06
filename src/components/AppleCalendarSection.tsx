import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IS_PHONE } from "../lib/platform";
import { appleCalApi, loadAppleCalSettings, loadAppleTarget, saveAppleCalSettings, saveAppleTarget, type AppleAccess, type AppleCalendar } from "../lib/appleCal";
import { loadAppleRemSettings, saveAppleRemSettings } from "../lib/appleReminders";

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

/** 연결 스위치 하나 + (허용했으면) 계정별 캘린더·목록 고르기 + 새로 넣을 곳 + 안내 한 줄 */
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
  const pane = reminders ? "Privacy_Reminders" : "Privacy_Calendars";

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">{title}</h3>
      <label className="settings-section__desc">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
        {" "}연결
      </label>
      {blocked && (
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
      )}
      {on && access === "full" && (
        <>
          {accounts.map((account) => (
            <div key={account}>
              {account && <p className="settings-section__desc">{account}</p>}
              {cals.filter((c) => c.account === account).map((c) => (
                <label key={c.id} className="settings-section__desc" style={{ display: "block" }}>
                  <input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => pick(c.id, e.target.checked)} />
                  {" "}<span aria-hidden style={{ color: c.color || undefined }}>●</span> {c.title}
                </label>
              ))}
            </div>
          ))}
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
        </>
      )}
    </section>
  );
}
