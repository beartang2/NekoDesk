import { useState } from "react";
import { drawGift, type DrawnGift } from "../agent/walk/gift-draw";
import { drawFurniture } from "../agent/walk/furniture-draw";
import { useNekoFurniture } from "./furniture/furniture";
import type { FurnUse } from "./furniture/furnitureUses";
import { GiftThumb } from "./NekoGiftBox";
import { useNekoGifts } from "./gifts";

/** 무대에서 크기별 배율(엔진 decorDims 와 같은 값) */
const SCALE = { small: 0.6, medium: 1, large: 1.45 } as const;

/**
 * 선물 그림 시험(개발 빌드의 선물함 창). 물건 이름을 적으면 산책과 같은 길(gift-draw.ts)로 그려 보여 준다 —
 * 처음 그림과 보고 고친 그림(모델이 그대로 두기로 했으면 "그대로"), 밝은·어두운 바탕, 무대에 놓였을 때 크기. 모델을 두 번 부른다.
 * "가구로"를 켜면 자유 가구 길(furniture-draw.ts)로 그리고 검사를 거친 쓰임새를 보인다(docs/neko-furniture-free.md §13) — 가구 고치기는
 * 모양을 안 바꾸고 크기·자리만 바꿔서 그림은 하나만 보이고 바뀐 배율을 글로 적는다. 상한에 걸려 버려진 도형이 있으면 그 수도 적는다
 */
const USE_NAME: Record<FurnUse["u"], string> = { perch: "올라앉기", inside: "들어가 숨기", scratch: "발톱 긁기", bat: "매달린 것 치기" };
const useText = (u: FurnUse) =>
  u.u === "perch" ? `${USE_NAME.perch} 높이 ${-u.y}칸 ${u.x0}~${u.x1}${u.soft ? " 푹신" : ""}`
  : u.u === "inside" ? `${USE_NAME.inside} 입구 ${u.x0}~${u.x1}·테두리 ${-u.rim}칸·앞 겹 ${u.front.join(",")}`
  : u.u === "scratch" ? `${USE_NAME.scratch} ${u.side === "left" ? "왼" : "오른"}쪽`
  : `${USE_NAME.bat} (${u.x}, ${-u.y})`;
export function GiftLab() {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ title: string; d: DrawnGift | null; sec: number; uses?: FurnUse[]; scale?: number } | null>(null);
  const [asFurniture, setAsFurniture] = useState(false);

  const run = async () => {
    const title = name.trim();
    if (!title || busy) return;
    setBusy(true);
    const t0 = performance.now();
    if (asFurniture) {
      const f = await drawFurniture(title).catch(() => null);
      setOut({ title, d: f && { shape: f.shape, first: f.shape, cut: f.cut }, uses: f?.uses ?? [], scale: f?.scale, sec: (performance.now() - t0) / 1000 });
    } else {
      const d = await drawGift(title).catch(() => null);
      setOut({ title, d, sec: (performance.now() - t0) / 1000 });
    }
    setBusy(false);
  };
  const d = out?.d;
  const size = (d?.size && d.size in SCALE ? d.size : "medium") as keyof typeof SCALE;

  return (
    <section className="gift-lab">
      <form className="gift-lab__form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <input
          className="settings-input" value={name} onChange={(e) => setName(e.target.value)}
          placeholder="그려 볼 물건" aria-label="그려 볼 물건"
        />
        <label className="settings-section__desc gift-lab__as"><input type="checkbox" checked={asFurniture} onChange={(e) => setAsFurniture(e.target.checked)} /> 가구로</label>
        <button type="submit" className="settings-btn" disabled={busy || !name.trim()}>{busy ? "그리는 중" : "그려 보기"}</button>
      </form>
      {out && !d && <p className="settings-section__desc">'{out.title}'을(를) 못 그렸어. 모델이 도형을 내지 않았거나 가구라기엔 너무 낮아(프로필·예산을 확인해 줘).</p>}
      {out?.uses && d && <p className="settings-section__desc">쓰임새(검사 뒤): {out.uses.length ? out.uses.map(useText).join(" · ") : "없음(장식 가구)"}</p>}
      {out && d && (
        <>
          <div className="gift-lab__row">
            {((out.uses ? [["그림", d.shape]] : [["처음 그림", d.first], ["고친 그림", d.shape]]) as [string, DrawnGift["shape"]][]).map(([label, shape]) => (
              <figure key={label} className="gift-lab__fig">
                <div className="gift-lab__tiles">
                  <span className="gift-lab__tile gift-lab__tile--light"><GiftThumb shape={shape} size={112} /></span>
                  <span className="gift-lab__tile gift-lab__tile--dark"><GiftThumb shape={shape} size={112} /></span>
                </div>
                <figcaption>
                  {label}{label === "고친 그림" && d.first === d.shape ? " (그대로)" : ""} · 도형 {shape.parts.length}개
                  {label !== "처음 그림" && d.cut > 0 ? ` · 상한에 걸려 ${d.cut}개 버림` : ""}
                  {out.uses ? ` · 고치기: 크기 ${out.scale && out.scale !== 1 ? `×${out.scale}` : "그대로"}` : ""}
                </figcaption>
              </figure>
            ))}
            <figure className="gift-lab__fig">
              <div className="gift-lab__tiles gift-lab__tiles--real">
                {(Object.keys(SCALE) as (keyof typeof SCALE)[]).map((k) => (
                  <span key={k} className={`gift-lab__real${k === size ? " is-picked" : ""}`}>
                    <GiftThumb shape={d.shape} size={Math.round(44 * SCALE[k])} />
                    <small>{k}</small>
                  </span>
                ))}
              </div>
              <figcaption>무대 크기 · 모델이 고른 건 {size}{d.play ? ` · 놀이 ${d.play}` : ""}</figcaption>
            </figure>
          </div>
          <div className="gift-lab__foot">
            <span className="settings-section__desc">{out.title} · {out.sec.toFixed(1)}초</span>
            <button type="button" className="settings-btn" onClick={() => void run()} disabled={busy}>다시 그리기</button>
            {out.uses ? (
              <button
                type="button" className="settings-btn"
                onClick={() => void useNekoFurniture.getState().add({ kind: "free", title: out.title, body: "시험으로 그린 가구", shape: d.shape, uses: out.uses })}
              >가구 탭에 넣기</button>
            ) : (
              <button
                type="button" className="settings-btn"
                onClick={() => useNekoGifts.getState().add({ title: out.title, body: "시험으로 그린 선물", shape: d.shape, play: d.play, size: d.size })}
              >선물함에 넣기</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
