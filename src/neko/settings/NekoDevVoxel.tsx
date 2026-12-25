import { useEffect, useMemo, useRef, useState } from "react";
import type { DrawnVoxel } from "../../agent/walk/voxel-draw";
import type { DrawnWear } from "../../agent/walk/wear-draw";
import { WEAR_CUT_LABEL } from "../look/wearSlots";
import { WearThumb } from "../look/WearThumb";
import { useNekoStore } from "../nekoStore";
import { VoxelStage } from "../voxel/VoxelStage";
import { clothOf } from "../voxel/voxel-wear";

type Kind = "gift" | "furniture" | "top" | "bottom";
const KINDS: [Kind, string][] = [["gift", "선물"], ["furniture", "가구"], ["top", "윗옷"], ["bottom", "아랫옷"]];
type Out = { title: string; sec: number } & ({ kind: "gift" | "furniture"; d: DrawnVoxel } | { kind: "top" | "bottom"; d: DrawnWear });
const isWear = (o: Out): o is Out & { d: DrawnWear } => o.kind === "top" || o.kind === "bottom";

/**
 * 개발자 칸(NekoDevSection)의 '복셀로 그려 보기'(사용자 2026-12-24): 이름을 적으면 모델이 그리고, 지금 꾸민 네코 옆에 세우거나 입혀 크기와 그림체를
 * 본다. 물건은 블록으로 쌓고(agent/walk/voxel-draw), 옷은 산책과 같은 길(wear-draw)로 옷감과 옷 본을 받아 몸에 입힌다 — 왼쪽 위 작은 그림이 마당에서
 * 보일 2D 옷이다. 보고 고치기 전과 뒤를 견준다. 저장하지 않는다. 모델을 두 번 부른다
 */
export function NekoDevVoxel() {
  const cat = useNekoStore((s) => s.appearance);
  const [name, setName] = useState(""), [about, setAbout] = useState(""), [kind, setKind] = useState<Kind>("gift");
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [before, setBefore] = useState(false), [copied, setCopied] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []); // 설정을 닫으면 그만둔다

  const run = async () => {
    const title = name.trim();
    if (!title || busy) return;
    const ctl = (stop.current = new AbortController()), t0 = performance.now(), signal = ctl.signal;
    let last = ""; const say = (t: string) => { last = t; if (!signal.aborted) setSaid(t); };
    const draw = async (): Promise<Out | null> => {
      const sec = () => (performance.now() - t0) / 1000;
      if (kind === "gift" || kind === "furniture") { const d = await (await import("../../agent/walk/voxel-draw")).drawVoxel(title, about.trim(), { kind, signal, say }); return d && { title, kind, d, sec: sec() }; }
      say("옷을 그리는 중");
      const d = await (await import("../../agent/walk/wear-draw")).drawWear(title, kind, about.trim(), signal);
      if (!d) say("모델이 옷을 그리지 못했습니다. 모델 설정을 확인해 주세요");
      return d && { title, kind, d, sec: sec() };
    };
    setBusy(true); setCopied(false);
    const o = await draw().catch((e) => { say(`오류: ${String(e)}`); return null; });
    setBusy(false);
    if (signal.aborted) { setSaid("중지했습니다"); return; }
    if (!o) return;
    setOut(o); setBefore(false);
    if (last.endsWith("중")) setSaid("");
  };
  const fixed = !!out && out.d.first !== out.d.shape, now = out && (before ? out.d.first : out.d.shape);
  const wear = useMemo(() => { if (!out || !isWear(out)) return undefined; const c = clothOf(before ? out.d.first : out.d.shape, out.d.wearCut, out.d.slot); return c ? [c] : []; }, [out, before]);

  return (
    <details>
      <summary className="settings-section__desc" style={{ cursor: "pointer" }}>복셀로 그려 보기</summary>
      <form style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }} onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <input className="settings-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="그려 볼 것" aria-label="그려 볼 것" />
        <input className="settings-input" value={about} onChange={(e) => setAbout(e.target.value)} placeholder="설명(없어도 돼요)" aria-label="설명" />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
          {KINDS.map(([k, t]) => <button key={k} type="button" className="settings-btn" aria-pressed={kind === k} style={kind === k ? { outline: "2px solid currentColor", outlineOffset: -2 } : undefined} disabled={busy} onClick={() => setKind(k)}>{t}</button>)}
          <span style={{ flex: 1 }} />
          {busy ? <button type="button" className="settings-btn" onClick={() => stop.current?.abort()}>그만두기</button> : <button type="submit" className="settings-btn" disabled={!name.trim()}>그려 보기</button>}
        </div>
      </form>
      <p className="settings-section__desc" role="status">{said}</p>
      {out && now && (
        <>
          <div style={{ position: "relative" }}>
            {isWear(out)
              ? <VoxelStage wear={wear} cat={cat} label={`${out.title} 입은 네코`} />
              : <VoxelStage shape={before ? out.d.first : out.d.shape} kind={out.kind} cat={cat} label={`블록으로 쌓은 ${out.title}, 옆에 네코`} />}
            {isWear(out) && <div style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}><WearThumb slot={out.d.slot} shape={before ? out.d.first : out.d.shape} cut={out.d.wearCut} size={72} /></div>}
          </div>
          <p className="settings-section__desc">{out.title} · {isWear(out) && out.d.wearCut ? `${WEAR_CUT_LABEL[out.d.wearCut]} · ` : ""}도형 {now.parts.length}개 · {out.sec.toFixed(1)}초 · {fixed ? "보고 고친 그림" : "처음 그린 그림"}. 끌면 돌아갑니다.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {fixed && <button type="button" className="settings-btn" aria-pressed={before} onClick={() => setBefore(!before)}>{before ? "고친 뒤 보기" : "고치기 전 보기"}</button>}
            <button type="button" className="settings-btn" onClick={() => void navigator.clipboard.writeText(JSON.stringify({ title: out.title, kind: out.kind, ...out.d })).then(() => setCopied(true), () => setSaid("복사하지 못했습니다"))}>{copied ? "복사했습니다" : "값 복사"}</button>
          </div>
        </>
      )}
    </details>
  );
}
