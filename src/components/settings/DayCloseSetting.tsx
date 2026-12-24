import { useEffect, useState } from "react";
import { appEvents } from "../../lib/events";
import { DEFAULT_SETTING, loadDayClose, saveDayClose, type DayCloseSetting as Setting } from "../../neko/diary/dayClose";
import { Segmented } from "../ui";

/**
 * 설정 › 네코: 일기(docs/neko-day-close.md §8) — 켬·끔과 시각 하나. 맥·폰이 같은 값(맞추는 키 day_close)이라 다른 기기에서
 * 바꾼 것이 오면 다시 읽는다. 설명 글은 없다(사용자: 칸·글자를 늘리지 않게)
 */
export function DayCloseSetting() {
  const [v, setV] = useState<Setting>(DEFAULT_SETTING);
  useEffect(() => {
    const read = () => void loadDayClose().then(setV);
    read();
    return appEvents.on("syncChanged", read);
  }, []);
  const save = (next: Setting) => {
    setV(next);
    void saveDayClose(next).catch(() => {});
  };
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">일기</h3>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Segmented value={v.on ? "on" : "off"} onChange={(o) => save({ ...v, on: o === "on" })} options={[{ value: "on", label: "켬" }, { value: "off", label: "끔" }]} />
        <input className="gen-param__input" type="time" aria-label="일기 쓰는 시각" value={v.at} disabled={!v.on}
          onChange={(e) => { if (e.target.value) save({ ...v, at: e.target.value }); }} />
      </div>
    </section>
  );
}
