import { useState } from "react";
import { SavedLabel } from "../ui";

/**
 * 줄 단위 3-way 합치기: 고치기 시작할 때 저장돼 있던 글(base)이 그사이 theirs 로 바뀌었으면(유르미가 고침·다른 기기) 그 바뀐 줄을
 * 사용자 글(mine)에 얹는다. 저쪽이 고친 줄을 사용자가 그대로 두었으면 그 자리를 저쪽 줄로, 저쪽이 더한 줄은 끝에 붙인다.
 * 같은 줄을 둘 다 고쳤으면 둘 다 남는다 — 어느 쪽 글도 말없이 잃지 않는다.
 */
export function mergeLines(base: string, mine: string, theirs: string): string {
  if (base === theirs) return mine;
  const b = base.split("\n"), t = theirs.split("\n");
  const gone = new Set(b.filter((l) => l.trim() && !t.includes(l)));
  const added = t.filter((l) => l.trim() && !b.includes(l));
  const out: string[] = [];
  for (const l of mine.split("\n")) {
    if (!gone.has(l)) { out.push(l); continue; }
    const swap = t[b.indexOf(l)]; // 같은 자리에 저쪽이 새로 쓴 줄 = 고친 줄
    if (swap !== undefined && added.includes(swap)) { out.push(swap); added.splice(added.indexOf(swap), 1); }
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  for (const l of added) if (!out.includes(l)) out.push(l);
  return out.join("\n");
}

/**
 * 맥·폰이 같이 쓰는 긴 글 칸(설정의 네코 프로필·사용자 프로필) + 초기화·저장.
 * 예전엔 창을 열 때 한 번만 읽어, 열어 둔 사이 저장된 글이 바뀌면(neko.persona 로 유르미가 고침·다른 기기) 칸에 옛 글이 남았고
 * 저장을 누르면 새 글을 옛 글로 덮었다. 이제 손대지 않은 칸은 저장된 글을 그대로 따라가고, 고치는 중이면 사용자 글을 두었다가
 * 저장할 때 그사이 바뀐 줄을 얹는다(mergeLines). 저장된 글이 없으면(null) 기본 글(fallback)을 보이고, 비우거나 기본 글 그대로
 * 저장하면 다시 null(기본)이다.
 */
export function SyncedText({ stored, fallback, onSave }: { stored: string | null; fallback: string; onSave: (v: string | null) => void }) {
  /** 손대는 중인 글과, 손대기 시작할 때 저장돼 있던 값. null 이면 저장된 글을 그대로 보인다 */
  const [edit, setEdit] = useState<{ base: string | null; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const value = edit ? edit.text : stored ?? fallback;

  function done(v: string | null) {
    setEdit(null);
    onSave(v);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function save() {
    // 쳤다가 되돌려 처음 글 그대로면 손대지 않은 것 — 지금 저장된 글을 둔다
    const mine = edit && edit.text !== (edit.base ?? fallback) ? edit : null;
    const text = (mine ? mergeLines(mine.base ?? "", mine.text, stored ?? "") : stored ?? fallback).trim();
    done(text && text !== fallback.trim() ? text : null);
  }

  return (
    <>
      <textarea
        className="settings-textarea"
        value={value}
        onChange={(e) => { const text = e.target.value; setEdit((p) => ({ base: p ? p.base : stored, text })); }}
        rows={6}
        spellCheck={false}
      />
      <div className="settings-row settings-row--right">
        <button className="settings-btn settings-btn--ghost" onClick={() => done(null)}>초기화</button>
        <button className="settings-btn" onClick={save}>
          <SavedLabel saved={saved} />
        </button>
      </div>
    </>
  );
}
