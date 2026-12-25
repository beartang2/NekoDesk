import { useEffect, useRef, useState, type ReactNode } from "react";
import { conversationApi } from "../../api/tauri";
import { dayOf, sessionTitle, type ChatHit } from "../../agent/tools/chatSearch";
import "./SessionSearch.css";

/** 치는 동안 매 글자마다 찾지 않게 기다리는 시간 */
const WAIT_MS = 180;

/**
 * 세션 목록 위의 대화 검색 칸. 세션을 가리지 않고 낱말로 찾아(agent/chatSearch — 기기 안의 암호화된 DB 에서만) 맞은 곳의 조각을
 * 목록으로 보인다. 칸이 비어 있으면 `children`(평소의 세션 목록)을 그대로 그리고, 찾는 동안에는 그 자리에 결과를 그린다 —
 * 붙이는 쪽은 목록을 이것으로 감싸기만 하면 된다. 결과를 누르면 `onPick(세션 id, 그 세션에서 몇 번째 메시지)`.
 * 글자·버튼을 늘리지 않는다: 칸 하나(지우기는 Esc 나 글자를 지워서), 결과 줄에는 제목·날짜·조각만. 보관한 대화도 찾고(꺼낼 수 있게)
 * '보관' 표시를 단다 — 네코의 대화 찾기 도구는 보관한 대화를 못 본다.
 */
export function SessionSearch({ onPick, children }: { onPick: (sessionId: string, index: number) => void; children?: ReactNode }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ChatHit[] | null>(null);
  const asked = useRef(0);
  const q = query.trim();

  useEffect(() => {
    const mine = ++asked.current;
    if (!q) {
      setHits(null);
      return;
    }
    const timer = setTimeout(() => {
      conversationApi
        .search(q, undefined, true)
        // 늦게 온 앞 검색의 답은 버린다
        .then((found) => { if (asked.current === mine) setHits(found); })
        .catch(() => { if (asked.current === mine) setHits([]); });
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <>
      <input
        className="session-search__input"
        type="search"
        placeholder="대화 검색"
        aria-label="대화 검색"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
      />
      {!q ? children : (
        <div className="session-search__results" role="list">
          {hits?.length === 0 && <div className="session-search__none">찾은 대화가 없습니다</div>}
          {hits?.map((h) => (
            <button key={`${h.session_id}:${h.index}`} type="button" role="listitem" className="session-search__hit" onClick={() => onPick(h.session_id, h.index)}>
              <span className="session-search__head">
                <span className="session-search__title">{sessionTitle(h.session_id)}</span>
                {h.archived && <span className="session-search__mark">보관</span>}
                <span className="session-search__date">{dayOf(h.created_at).slice(5)}</span>
              </span>
              <span className="session-search__snippet">{h.snippet}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
