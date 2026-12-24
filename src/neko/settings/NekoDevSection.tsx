import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Select, SwitchRow } from "../../components/ui";
import { NekoNeedsDev } from "./NekoNeedsDev";
import { NekoDevPlay } from "./NekoDevPlay";
import { NekoDevVoxel } from "./NekoDevVoxel";
import { IS_PHONE } from "../../lib/platform";
import { useDevTools } from "../devTools";
import { FEELING_TEXT } from "../feeling";
import type { NekoFeeling } from "../engine/neko-engine";

const FEELING_OPTIONS = [{ value: "", label: "끔(게이지로 계산)" }, ...Object.entries(FEELING_TEXT).map(([value, t]) => ({ value, label: `${value} · ${t}` }))];

/**
 * 설정 › 고양이 맨 아래 '개발자' 칸. 개발 빌드(import.meta.env.DEV)에서만 그린다 — 배포 빌드엔 칸 자체가 없다.
 * 콘솔로 다루던 개발용 훅을 여기 스위치·버튼으로 옮겼다. 표시는 모두 기본 꺼짐.
 */
export function NekoDevSection() {
  const perchDebug = useDevTools((s) => s.perchDebug);
  const walk = useDevTools((s) => s.walk);
  const director = useDevTools((s) => s.director);
  const voxel = useDevTools((s) => s.voxel);
  const forceFeeling = useDevTools((s) => s.forceFeeling);
  const [walkSays, setWalkSays] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const [probe, setProbe] = useState<string | null>(null);
  // 프로그램 상자 점검(docs/neko-program-gift.md §13.1, 맥만) — 눌렀을 때만 불러온다. 무거운 것은 앱 웹뷰가 죽을 수 있어 따로
  const runProbe = (what: "basic" | "heavy") => {
    if (IS_PHONE) return;
    setProbe("점검 중…");
    import("../../lib/sandbox/progProbe")
      .then((m) => m.runProgramProbe(what).then(m.formatReport))
      .then(setProbe, (e) => setProbe(`오류: ${String(e)}`));
  };

  const setPerchDebug = (on: boolean) => {
    useDevTools.setState({ perchDebug: on });
    void invoke("neko_screen_perch_debug", { on }).catch(() => {});
  };
  const sendWalk = () => {
    if (!walk) return;
    setWalkSays("…");
    walk().then(setWalkSays, (e) => setWalkSays(`오류: ${String(e)}`));
  };
  const showLog = () => {
    if (!director) return;
    const t0 = performance.now();
    const lines = director.log().slice(-15).map((e) => `${((e.t - t0) / 1000).toFixed(1)}s ${e.what}`);
    setLog([`지금 층: ${director.layer() ?? "-"}`, ...lines].join("\n"));
  };

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">개발자</h3>
      <p className="settings-section__desc">개발 빌드에서만 보입니다.</p>

      <SwitchRow label="캣타워 표시" checked={perchDebug} onChange={setPerchDebug} />
      <p className="settings-section__desc">마당에서 창마다 발판(초록)·벽(파랑)과 빠진 이유를 화면에 표시합니다.</p>

      {!IS_PHONE && <SwitchRow label="복셀 방·거실" checked={voxel} onChange={(on) => useDevTools.setState({ voxel: on })} />}
      {!IS_PHONE && <p className="settings-section__desc">방과 거실을 블록으로 그립니다. 활동 소품과 모자·목도리는 아직 안 보입니다.</p>}

      <div className="ui-switch-row">
        <span>산책</span>
        <button type="button" className="settings-btn" disabled={!walk} onClick={sendWalk}>바로 보내기</button>
      </div>
      {walkSays && <p className="settings-section__desc">{walkSays}</p>}

      <div className="ui-switch-row">
        <span>감독 기록</span>
        <button type="button" className="settings-btn" disabled={!director} onClick={showLog}>보기</button>
      </div>
      {log && <pre className="settings-section__desc" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{log}</pre>}

      <div className="ui-switch-row">
        <span>기분 강제</span>
        <Select value={forceFeeling ?? ""} onChange={(v) => useDevTools.setState({ forceFeeling: (v || null) as NekoFeeling | null })} options={FEELING_OPTIONS} />
      </div>
      <p className="settings-section__desc">기분 몸짓과 neko.self 의 기분 줄을 확인할 때만. 앱을 다시 켜면 꺼집니다.</p>

      {!IS_PHONE && (
        <div className="ui-switch-row">
          <span>프로그램 상자</span>
          <span>
            <button type="button" className="settings-btn" disabled={probe === "점검 중…"} onClick={() => runProbe("basic")}>점검</button>{" "}
            <button type="button" className="settings-btn" disabled={probe === "점검 중…"} onClick={() => runProbe("heavy")}>무거운 것</button>
          </span>
        </div>
      )}
      {probe && <pre className="settings-section__desc" style={{ whiteSpace: "pre-wrap", margin: 0, userSelect: "text", WebkitUserSelect: "text" }}>{probe}</pre>}

      <NekoNeedsDev />
      <NekoDevPlay />
      <NekoDevVoxel />
    </section>
  );
}
