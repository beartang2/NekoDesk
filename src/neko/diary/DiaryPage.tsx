import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import ReactMarkdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../../lib/chat/markdown";
import { appEvents } from "../../lib/events";
import { IS_PHONE } from "../../lib/platform";
import { GiftThumb } from "../NekoGiftBox";
import { listDiary, type DiaryPage as Entry, type DiaryWeather } from "./nekoDiary";
import { scene, weatherKind, type WeatherKind } from "../weather/weatherWindowDraw";
import { Pager, usePaged } from "../Paged";
import "../../components/Fold.css";
import "./DiaryPage.css";

/**
 * 지금 펼쳐 읽는 날(없으면 날짜 목록). 페이지 밖의 '뒤로'(맥 설정 장의 하위 페이지 머리, 폰 한 장의 머리)가 같이 쓴다 —
 * 읽는 중이면 목록으로, 목록이면 페이지를 나간다. 페이지를 떠나면 비운다
 */
export const useDiaryPage = create<{ day: string | null }>(() => ({ day: null }));

/** 목록 한 쪽의 줄 수 */
const ROWS = 8;
const DAY = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" });
const YEAR_DAY = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long" });
/** "YYYY-MM-DD" 를 그 날짜로(시간대에 밀리지 않게 낮 12시로 읽는다). 올해가 아니면 해도 적는다 */
export function dayLabel(day: string, now = new Date()): string {
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return day;
  return (d.getFullYear() === now.getFullYear() ? DAY : YEAR_DAY).format(d);
}
/** 날짜에서 뽑은 작은 수(같은 날은 늘 같다) — 종이 기울기·테이프 색을 날마다 조금 다르게 */
const seedOf = (day: string): number => [...day].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);
export const tiltOf = (day: string): string => ["a", "b", "c"][seedOf(day) % 3];
export const tapeOf = (day: string): string => ["a", "b", "c", "d"][seedOf(day) % 4];

/** 한 줄에서 마크다운 기호를 뗀다 — 목록의 한 줄과 쪽 제목은 글자만 보인다(줄 머리의 제목·인용·목록 표시, 링크·그림의 주소, 굵게·기울임·취소선·코드 표시) */
export const plainLine = (s: string): string => s
  .replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)*(?:\[[ xX]\]\s+)?/, "")
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/\*\*|__|~~|`/g, "")
  .replace(/(^|[\s(])[*_](?=\S)/g, "$1")
  .replace(/(\S)[*_](?![A-Za-z0-9])/g, "$1") // 닫는 표시 뒤에 조사가 붙어도 뗀다(*눈*이). snake_case 는 그대로
  .trim();

/** 목록에 보일 한 줄: 네코가 붙인 제목, 없으면 글의 첫 줄(기호만 있는 줄은 건너뛴다) */
export const headline = (e: Entry): string =>
  plainLine(e.title) || (e.text.split("\n").map(plainLine).find((l) => /[^\s\-*_=#>`~]/.test(l)) ?? "");

/** 그릴 본문: 맨 앞 줄이 쪽 제목과 같은 마크다운 제목이면 뺀다(제목이 두 번 보이지 않게) */
export function bodyOf(e: Entry): string {
  const text = e.text.trim(), first = text.split("\n", 1)[0];
  return /^#{1,6}\s/.test(first) && plainLine(first) === plainLine(e.title) ? text.slice(first.length).trim() : text;
}

/** 글 안의 제목은 크기 하나(손글씨 글꼴은 굵기가 하나다) — 쪽 제목처럼 형광펜 줄을 긋는다. 쪽 제목(h3) 아래라 h4 */
const Heading = ({ children }: { children?: React.ReactNode }) => <h4 className="diary__h"><span>{children}</span></h4>;
/**
 * 일기 글의 마크다운(사용자 2026-12-09: 기호가 그대로 보였다). 제목·굵게·기울임·목록·인용 들은 그리고, 링크·그림은 그리지 않는다 —
 * 링크는 글자만, 그림은 설명 글만(주소로 요청이 안 나간다). HTML 은 react-markdown 이 요소로 만들지 않고 글자로 둔다
 */
const DIARY_MD: Components = {
  h1: Heading, h2: Heading, h3: Heading, h4: Heading, h5: Heading, h6: Heading,
  a: ({ children }) => <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
  input: ({ checked }) => <>{checked ? "☑" : "☐"}</>,
};

/** 날씨 그림의 크기(CSS px)와 멈춘 때(구름·빗줄기 자리 — 늘 같은 그림) */
const PIC_W = 104, PIC_H = 68, PIC_T = 7;
const KIND_LABEL: Record<WeatherKind, string> = { clear: "맑음", cloud: "구름", rain: "비", snow: "눈", storm: "천둥", fog: "안개" };
/**
 * 쪽 위의 날씨 그림(사용자 2026-12-09: 쓴 때의 날씨를 그림으로): 날씨 창(WeatherWindow)의 창밖 장면을 그대로, 멈춘 한 장으로 그린다 —
 * 같은 그림체·같은 하늘(쓴 때가 밤이면 밤하늘). 글자는 더하지 않는다(읽기 도구에는 날씨 이름)
 */
function WeatherPic({ weather }: { weather: DiaryWeather }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(window.devicePixelRatio || 1, 2), kind = weatherKind(weather.code);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene(g, PIC_W, PIC_H, kind, weather.light, weather.glow, PIC_T);
  }, [kind, weather.light, weather.glow, dpr]);
  return (
    <span className="diary__weather">
      <canvas ref={ref} role="img" aria-label={KIND_LABEL[kind]} width={PIC_W * dpr} height={PIC_H * dpr} style={{ width: PIC_W, height: PIC_H }} />
    </span>
  );
}

/**
 * '{이름} 일기' 페이지(사용자 2026-12-08): 네코가 날마다 쓰는 1인칭 일기. 날짜 목록 → 한 쪽 읽기. 대화에는 안 붙고 여기에만 쌓인다
 * (자료는 neko/nekoDiary — 하루 한 쪽, 맥·폰이 같은 일기). 글의 마크다운은 일기장 꾸밈 안에서 그린다(DIARY_MD — 줄바꿈은 그대로 살린다). 군글자·버튼 없이:
 * 목록은 날짜와 한 줄, 읽는 쪽은 날짜·(쓴 때의 날씨 그림)·제목·글(·그날의 낙서들)과 앞뒤 날로 넘기기. 쪽 넘기기는 산책 기록처럼 맨 위에 둔다(글 길이가 달라도 자리가 안 움직인다)
 */
export function DiaryPage() {
  const [list, setList] = useState<Entry[] | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => void listDiary().then((l) => { if (on) setList(l); }).catch(() => { if (on) setList([]); });
    load();
    // 이 기기에서 새로 썼거나(diaryChanged) 다른 기기에서 왔다(맞추는 설정)
    const offs = [appEvents.on("diaryChanged", load), appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) load(); })];
    return () => { on = false; offs.forEach((f) => f()); useDiaryPage.setState({ day: null }); };
  }, []);
  const day = useDiaryPage((s) => s.day);
  const paged = usePaged(list ?? [], ROWS);

  // 목록 ↔ 한 쪽: 바뀐 쪽이 살짝 떠오르며 들어온다(처음 그릴 땐 움직임 없이). 앞뒤 날로 넘길 땐 그대로
  const at = day && list ? list.findIndex((e) => e.day === day) : -1;
  const mode = at < 0 ? "list" : "page";
  const seen = useRef({ mode, swapped: false });
  if (seen.current.mode !== mode) seen.current = { mode, swapped: true };
  const cls = `diary${seen.current.swapped ? " ui-swap__in" : ""}`;

  if (!list) return null;
  if (!list.length) return <p className="settings-section__desc">아직 일기가 없습니다.</p>;

  if (at < 0) {
    return (
      <div key="list" className={cls}>
        {paged.last > 0 && <div className="diary__head"><span /><Pager {...paged} /></div>}
        <ul className="diary__list">
          {paged.shown.map((e) => (
            <li key={e.day}>
              <button type="button" className="diary__row" onClick={() => useDiaryPage.setState({ day: e.day })}>
                <span className="diary__day">{dayLabel(e.day)}</span>
                <span className="diary__line">{headline(e)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const e = list[at];
  const [doodle, ...more] = e.doodles ?? [];
  return (
    <div key="page" className={cls}>
      <div className="diary__head">
        <span className="diary__day">{dayLabel(e.day)}</span>
        {/* 앞뒤 날로: 다음 쪽 = 더 예전 일기(목록 차례 그대로) */}
        <Pager page={at} last={list.length - 1} setPage={(p) => useDiaryPage.setState({ day: list[Math.max(0, Math.min(list.length - 1, p))].day })} />
      </div>
      {/* 일기장 한 쪽(사용자: 손으로 쓴 일기장처럼, 글만 있지 않고 꾸밈이 있게): 줄 쳐진 종이·여백 줄·테이프·발자국 도장은 전부 CSS 다.
          글자·버튼은 더하지 않는다. 날마다 종이가 조금씩 다르게 기울고 테이프 색이 바뀐다(그날 날짜로 정해 다시 열어도 같다) */}
      <article className={`diary__paper${doodle ? " diary__paper--doodle" : ""}`} data-tilt={tiltOf(e.day)} data-tape={tapeOf(e.day)}>
        {/* 네코가 그날 그린 낙서(그릴지·몇 개 그릴지는 네코 마음 — 없는 날도 있다): 선물과 같은 그리기 함수라 네코 그림체 그대로.
            첫 낙서는 오른쪽 위에서 글이 옆으로 돌아 흐르고, 더 그린 것은 글 아래 한 줄에 붙인다(글과 안 겹친다).
            낙서가 있는 날은 발자국 도장을 뺀다 */}
        {doodle && <span className="diary__doodle" aria-hidden="true"><GiftThumb shape={doodle} size={IS_PHONE ? 92 : 104} /></span>}
        {e.weather && <WeatherPic weather={e.weather} />}
        {plainLine(e.title) && <h3 className="diary__title">{plainLine(e.title)}</h3>}
        <div className="diary__text"><ReactMarkdown remarkPlugins={MD_PLUGINS} components={DIARY_MD}>{bodyOf(e)}</ReactMarkdown></div>
        {more.length > 0 && (
          <div className="diary__doodles" aria-hidden="true">
            {more.map((d, i) => <span key={i}><GiftThumb shape={d} size={IS_PHONE ? 68 : 72} /></span>)}
          </div>
        )}
      </article>
    </div>
  );
}
