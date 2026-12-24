import { useLeaving } from "../components/Fold";
import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Trash2 } from "lucide-react";
import { IS_PHONE } from "../lib/platform";
import { programGifts, useNekoGifts, type NekoGift } from "./gifts";
import { DAY, GiftInfo } from "./NekoGiftBox";
import { PAGE_ROWS, Pager, useGridCols, usePaged } from "./Paged";
import { openProgram } from "./program/programWindow";

/** 칸의 가장 좁은 폭(px). CSS(.neko-progs)의 minmax 와 같아야 열 수가 맞는다 — 기본 창 3열, 폰 2열 */
const CELL_MIN = 150;

/** 주소의 호스트(출처 이름이 비었을 때 보인다). 못 읽으면 주소 그대로 */
const host = (url: string) => { try { return new URL(url).host || url; } catch { return url; } };

/** 출처 링크: 기본 브라우저로(http·https 만, Rust 가 다시 확인한다). 그 밖의 주소는 글자로만 */
function Source({ url, title }: { url: string; title: string }) {
  const name = title || host(url);
  if (!/^https?:\/\//i.test(url)) return <>{name}</>;
  return <a href={url} onClick={(e) => { e.preventDefault(); void invoke("open_external_url", { url }).catch(() => {}); }}>{name}</a>;
}

/**
 * 선물함의 실험 탭(docs/neko-program-gift.md §8.1): 네코가 산책에서 공부해 만든 프로그램. 그림은 없다 — 칸은 이름과 글뿐이고,
 * 칸을 누르면 상세(무엇인지·조작·무엇을 공부했는지·출처)가 뜬다. 글은 모두 글자로만 그린다(마크다운·HTML 아님).
 * 상자 실험의 실행은 맥의 상세에서만(폰은 보기만 — 사용자 결정). 채팅에서 만든 HTML 실험은 맥·폰 둘 다 격리 보기로 연다(사용자 결정
 * 2026-12-10, lib/expView). 쪽 넘기기는 선물 탭과 같다(Paged.tsx: 열 수 × PAGE_ROWS 줄, 최신순)
 */
export function ProgramTab({ onDrop }: { onDrop: (g: NekoGift) => void }) {
  const gifts = useNekoGifts((s) => s.gifts);
  const items = useMemo(() => programGifts(gifts), [gifts]);
  const [gridRef, cols] = useGridCols(CELL_MIN);
  const paged = usePaged(items, (cols || 2) * PAGE_ROWS);
  /** 상세 카드를 띄운 프로그램. id 로 들어서 다른 기기에서 지우면 카드도 같이 사라진다 */
  const [infoId, setInfoId] = useState<string | null>(null);
  // 닫히는 동안은 마지막에 보던 것을 붙든다(옅어지며 나간다)
  const [info, infoLeaving] = useLeaving(items.find((g) => g.id === infoId)), p = info?.program;

  return (
    <>
      <ul className="neko-gifts__grid neko-progs" ref={gridRef}>
        {paged.shown.map((g) => (
          <li key={g.id} className="neko-gifts__item neko-progs__item">
            <button type="button" className="neko-gifts__drop" aria-label={`${g.title} 버리기`} title="버리기" onClick={() => onDrop(g)}>
              <Trash2 size={12} />
            </button>
            <button type="button" className="neko-progs__open" onClick={() => setInfoId(g.id)}>
              <span className="neko-progs__title">{g.title}</span>
              <span className="neko-progs__body">{g.body || g.program?.about}</span>
            </button>
          </li>
        ))}
      </ul>
      <Pager {...paged} />
      {info && p && (
        <GiftInfo
          leaving={infoLeaving}
          title={info.title}
          body={info.body}
          meta={`${DAY.format(new Date(info.at))}에 받음`}
          onDrop={() => { onDrop(info); setInfoId(null); }}
          onRun={IS_PHONE && !p.html ? undefined : () => openProgram(info.id)}
          onClose={() => setInfoId(null)}
        >
          <div className="prog-info">
            {p.about && p.about !== info.body && <p>{p.about}</p>}
            {/* 조작법은 실행할 수 있는 기기에서만(HTML 실험은 폰도) */}
            {(!IS_PHONE || p.html) && p.how && <p className="prog-info__how">{p.how}</p>}
            {p.study && (<><h4>공부한 것</h4><p>{p.study}</p></>)}
            {p.sources.length > 0 && (<>
              <h4>출처</h4>
              <ul>{p.sources.map((s, i) => <li key={i}><Source {...s} /></li>)}</ul>
            </>)}
          </div>
        </GiftInfo>
      )}
    </>
  );
}
