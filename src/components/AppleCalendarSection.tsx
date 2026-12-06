import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IS_PHONE } from "../lib/platform";
import { appleCalApi, loadAppleCalSettings, loadAppleTarget, saveAppleCalSettings, saveAppleTarget, type AppleAccess, type AppleCalendar } from "../lib/appleCal";

/**
 * 설정 › 연동 › 애플 캘린더(docs/neko-apple-calendar.md §2). 켜면 그때 처음 권한을 묻고, 고른 캘린더만 일정 카드·네코에게 간다.
 * 처음엔 아무것도 안 고른다. 이 기기 설정이다(동기화 안 함). 메뉴 개편(docs/neko-menu.md)에선 시스템 › 연동으로 옮긴다
 */
export function AppleCalendarSection() {
  const [on, setOn] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [access, setAccess] = useState<AppleAccess | null>(null);
  const [cals, setCals] = useState<AppleCalendar[]>([]);
  const [busy, setBusy] = useState(false);
  /** 네코가 새 일정을 넣을 캘린더(비면 시스템 기본) */
  const [target, setTarget] = useState("");

  useEffect(() => {
    void (async () => {
      const s = await loadAppleCalSettings();
      setOn(s.on);
      setIds(s.ids);
      setTarget((await loadAppleTarget()) ?? "");
      const a = await appleCalApi.status().catch(() => null);
      setAccess(a);
      if (s.on && a === "full") setCals(await appleCalApi.calendars().catch(() => []));
    })();
  }, []);

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      if (!next) {
        setOn(false);
        await saveAppleCalSettings(false, ids);
        return;
      }
      const a = await appleCalApi.request().catch(() => null);
      setAccess(a);
      if (a !== "full") return;
      setCals(await appleCalApi.calendars().catch(() => []));
      setOn(true);
      await saveAppleCalSettings(true, ids);
    } finally {
      setBusy(false);
    }
  }

  function pick(id: string, checked: boolean) {
    const next = checked ? [...ids, id] : ids.filter((x) => x !== id);
    setIds(next);
    void saveAppleCalSettings(on, next);
  }

  const blocked = access === "denied" || access === "restricted" || access === "write_only";
  // 새 일정을 넣을 곳: 고른 캘린더 중 쓸 수 있는 것(넣은 일정이 카드에 보이게)
  const targets = cals.filter((c) => c.writable && ids.includes(c.id));
  const accounts = [...new Set(cals.map((c) => c.account))];

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">애플 캘린더</h3>
      <label className="settings-section__desc">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
        {" "}연결
      </label>
      {blocked && (
        <div className="settings-row">
          <span className="settings-section__desc">시스템 설정에서 캘린더 접근을 허용해 주세요.</span>
          <button
            className="settings-btn settings-btn--ghost"
            // 폰은 이 앱의 설정 화면(캘린더 칸이 거기 있다), 맥은 개인정보 보호 › 캘린더
            onClick={() => void (IS_PHONE ? invoke("phone_open_settings") : invoke("open_url", { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars" })).catch(() => {})}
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
              <span className="settings-section__desc">새 일정은</span>
              <select
                className="settings-input"
                value={targets.some((c) => c.id === target) ? target : ""}
                onChange={(e) => { setTarget(e.target.value); void saveAppleTarget(e.target.value || null); }}
              >
                <option value="">기본 캘린더</option>
                {targets.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </div>
          )}
          <p className="settings-section__desc">고른 캘린더의 제목·시간·메모가 네코에게 갑니다.</p>
        </>
      )}
    </section>
  );
}
