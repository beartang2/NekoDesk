import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { appEvents } from "../../lib/events";
import type { Walk } from "../../lib/walk/walk";
import { WalkMap } from "../../components/WalkMap";
import { FurnitureThumb } from "../FurnitureTab";
import { useNekoFurniture } from "../furniture/furniture";
import { useNekoGifts } from "../gifts";
import { GiftThumb, openGiftBoxAt, type GiftTab } from "../NekoGiftBox";
import { Pager, usePaged } from "../Paged";
import { listWalkLog, type WalkRecord } from "./walkLog";
import { markWalkSeen, useWalkLogPage } from "./walkLogOpen";
import "./WalkLogPage.css";

const WHEN = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
const isHttp = (url: string) => /^https?:\/\//i.test(url);
const openUrl = (url: string) => void invoke("open_external_url", { url }).catch(() => {});
const host = (url: string) => { try { return new URL(url).host || url; } catch { return url; } };

/** 바깥 링크: 기본 브라우저로(http·https 만, Rust 가 다시 확인한다). 그 밖의 주소는 글자로만 */
function Out({ url, children }: { url: string; children: string }) {
  if (!isHttp(url)) return <>{children}</>;
  return <a href={url} onClick={(e) => { e.preventDefault(); openUrl(url); }}>{children}</a>;
}

/** 기록의 지도 칸은 Walk 와 같은 이름이다 — 다녀온 산책으로 넘기면 WalkMap 이 그 산책의 집을 가운데로 길과 선물 핀을 그린다 */
const walkOf = (r: WalkRecord): Walk => ({ home: r.home, onMap: r.onMap, places: r.places, path: r.path, done: true, ...(r.pin ? { pin: r.pin } : {}) });

/**
 * 가져온 것 한 칸: 작은 그림(선물함·가구에 아직 있으면), 이름, 네코가 적은 글. 들어간 곳이 있으면 칸을 누르면 선물함이 그 탭으로 열린다
 * (주운 것·기념품 → 선물, 가구 → 가구, 만든 프로그램 → 실험). 읽을거리는 이름이 링크다. 그림·쪽지·놀이처럼 들어간 곳이 없거나
 * 이미 버린 선물은 이름과 글만 보이고 눌러도 아무 일이 없다
 */
function Gift({ gift }: { gift: NonNullable<WalkRecord["gift"]> }) {
  const kept = useNekoGifts((s) => (gift.ref ? s.gifts.find((g) => g.id === gift.ref) : undefined));
  const furniture = useNekoFurniture((s) => (gift.ref ? s.items.find((f) => f.id === gift.ref) : undefined));
  const tab: GiftTab | null = furniture ? "furniture" : kept ? (kept.program ? "programs" : "gifts") : null;
  const art = furniture ? <FurnitureThumb item={furniture} size={48} /> : kept && !kept.program ? <GiftThumb shape={kept.shape} size={48} /> : null;
  const text = (
    <span className="walk-log__gift-text">
      <b>{gift.url ? <Out url={gift.url}>{gift.title}</Out> : gift.title}</b>
      {gift.body && <span>{gift.body}</span>}
    </span>
  );
  return tab
    ? <button type="button" className="walk-log__gift walk-log__gift--open" onClick={() => openGiftBoxAt(tab)}>{art}{text}</button>
    : <div className="walk-log__gift">{art}{text}</div>;
}

/**
 * 산책 기록 페이지(docs/neko-menu.md §5.3): 한 쪽 = 산책 한 번. 위에서 아래로 날짜와 쪽 넘기기, 지도, 일지, 다녀온 곳, 가져온 것, 알아온 것.
 * 글은 모두 글자 그대로 그린다(마크다운·HTML 아님). 내부 값(출발 전 상태 등)은 기록에 있어도 그리지 않는다.
 * 쪽 넘기기는 맨 위 날짜 옆에 둔다 — 산책마다 글 길이가 달라 아래에 두면 넘길 때마다 버튼 자리가 움직인다
 */
export function WalkLogPage({ isDark = !document.documentElement.classList.contains("light") }: { isDark?: boolean }) {
  const [list, setList] = useState<WalkRecord[] | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => void listWalkLog().then((l) => { if (on) setList(l); }).catch(() => { if (on) setList([]); });
    load();
    void useNekoGifts.getState().load();
    void useNekoFurniture.getState().load();
    // 다른 기기에서 온 기록(맞추는 설정)
    const off = appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) load(); });
    return () => { on = false; off(); };
  }, []);
  const paged = usePaged(list ?? [], 1); // 새 산책이 들어오면 첫 쪽(가장 최근)으로 간다
  // 열어 달라는 부탁: 그 산책으로(없으면 가장 최근). 읽고 비운다
  const ask = useWalkLogPage((s) => s.ask);
  useEffect(() => {
    if (!ask || !list) return;
    paged.setPage(Math.max(0, ask.id ? list.findIndex((r) => r.id === ask.id) : 0));
    useWalkLogPage.setState({ ask: null });
  }, [ask, list]); // eslint-disable-line react-hooks/exhaustive-deps
  // 페이지를 열면 가장 최근 산책까지 본 것이다(지도 버튼의 점이 꺼진다)
  useEffect(() => { if (list?.[0]) markWalkSeen(list[0].start); }, [list]);

  const r = paged.shown[0];
  if (!list) return null;
  if (!r) return <p className="settings-section__desc">아직 산책 기록이 없습니다.</p>;
  const names = [...new Set(r.places.map((p) => p.name).filter(Boolean))];
  return (
    <div className="walk-log">
      <div className="walk-log__head">
        <span className="walk-log__when">{WHEN.format(new Date(r.start))} · {Math.max(1, Math.round((r.end - r.start) / 60_000))}분</span>
        <Pager {...paged} />
      </div>
      <WalkMap className="walk-log__map" walk={walkOf(r)} isDark={isDark} />
      {r.note && <p className="walk-log__note">{r.note}</p>}
      {names.length > 0 && (
        <section>
          <h3 className="walk-log__label">다녀온 곳</h3>
          <ul className="walk-log__places">{names.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      {r.gift && (
        <section>
          <h3 className="walk-log__label">가져온 것</h3>
          <Gift gift={r.gift} />
        </section>
      )}
      {r.learned.length > 0 && (
        <section>
          <h3 className="walk-log__label">알아온 것</h3>
          <ul className="walk-log__learned">{r.learned.map((t, i) => <li key={i}>{t}</li>)}</ul>
          {r.sources.length > 0 && (
            <ul className="walk-log__sources">{r.sources.map((s, i) => <li key={i}><Out url={s.url}>{s.title || host(s.url)}</Out></li>)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
