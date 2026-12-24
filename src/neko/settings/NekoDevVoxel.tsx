import { useEffect, useRef, useState } from "react";
import type { DrawnVoxel } from "../../agent/walk/voxel-draw";
import { useNekoStore } from "../nekoStore";
import type { PropKind } from "../voxel/voxel-prop";
import { VoxelStage } from "../voxel/VoxelStage";

/**
 * 개발자 칸(NekoDevSection)의 '복셀로 그려 보기'(사용자 2026-12-24): 물건 이름을 적으면 모델이 블록으로 쌓고(agent/walk/voxel-draw), 지금 꾸민
 * 네코 옆에 세워 크기와 그림체를 본다. 보고 고치기 전과 뒤를 견준다. 저장하지 않는다. 모델을 두 번 부른다
 */
export function NekoDevVoxel() {
  const cat = useNekoStore((s) => s.appearance);
  const [name, setName] = useState(""), [about, setAbout] = useState(""), [kind, setKind] = useState<PropKind>("gift");
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [before, setBefore] = useState(false), [copied, setCopied] = useState(false);
  const [out, setOut] = useState<{ title: string; kind: PropKind; d: DrawnVoxel; sec: number } | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []); // 설정을 닫으면 그만둔다

  const run = async () => {
    const title = name.trim();
    if (!title || busy) return;
    const ctl = (stop.current = new AbortController()), t0 = performance.now();
    let last = ""; const say = (t: string) => { last = t; if (!ctl.signal.aborted) setSaid(t); };
    setBusy(true); setCopied(false);
    const d = await import("../../agent/walk/voxel-draw").then((m) => m.drawVoxel(title, about.trim(), { kind, signal: ctl.signal, say })).catch((e) => { say(`오류: ${String(e)}`); return null; });
    setBusy(false);
    if (ctl.signal.aborted) { setSaid("그만뒀어요"); return; }
    if (!d) return;
    setOut({ title, kind, d, sec: (performance.now() - t0) / 1000 }); setBefore(false);
    if (last.endsWith("중")) setSaid("");
  };
  const fixed = !!out && out.d.first !== out.d.shape, shape = out && (before ? out.d.first : out.d.shape);

  return (
    <details>
      <summary className="settings-section__desc" style={{ cursor: "pointer" }}>복셀로 그려 보기</summary>
      <form style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }} onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <input className="settings-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="그려 볼 물건" aria-label="그려 볼 물건" />
        <input className="settings-input" value={about} onChange={(e) => setAbout(e.target.value)} placeholder="설명(없어도 돼요)" aria-label="설명" />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
          {([["gift", "선물"], ["furniture", "가구"]] as const).map(([k, t]) => <button key={k} type="button" className="settings-btn" aria-pressed={kind === k} style={kind === k ? { outline: "2px solid currentColor", outlineOffset: -2 } : undefined} disabled={busy} onClick={() => setKind(k)}>{t}</button>)}
          <span style={{ flex: 1 }} />
          {busy ? <button type="button" className="settings-btn" onClick={() => stop.current?.abort()}>그만두기</button> : <button type="submit" className="settings-btn" disabled={!name.trim()}>그려 보기</button>}
        </div>
      </form>
      <p className="settings-section__desc" role="status">{said}</p>
      {out && shape && (
        <>
          <VoxelStage shape={shape} kind={out.kind} cat={cat} label={`블록으로 쌓은 ${out.title}와 네코`} />
          <p className="settings-section__desc">{out.title} · 도형 {shape.parts.length}개 · {out.sec.toFixed(1)}초 · {fixed ? "보고 고쳤어요" : "처음 그림 그대로예요"}. 끌면 돌아가요.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {fixed && <button type="button" className="settings-btn" aria-pressed={before} onClick={() => setBefore(!before)}>{before ? "고친 뒤 보기" : "고치기 전 보기"}</button>}
            <button type="button" className="settings-btn" onClick={() => void navigator.clipboard.writeText(JSON.stringify({ title: out.title, kind: out.kind, ...out.d })).then(() => setCopied(true), () => setSaid("복사하지 못했어요"))}>{copied ? "복사했어요" : "값 복사"}</button>
          </div>
        </>
      )}
    </details>
  );
}
