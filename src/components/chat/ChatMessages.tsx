// 대화 창의 말 목록(App.tsx 에서 옮김)
import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from "react";
import { IS_PHONE } from "../../lib/platform";
import ReactMarkdown from "react-markdown";
import { ExternalLink, MD_PLUGINS, MD_SAFE } from "../../lib/chat/markdown";
import { PROGRAM_HREF, ProgramLink, ProgramLinkId } from "../../neko/program/ProgramLink";
import { tableWheel } from "../../lib/chat/tableWheel";
import { ScrollBottomButton } from "./ScrollBottomButton";
import { Copy, Check, Gift } from "lucide-react";
import { AgentStepAccordion } from "./AgentStepAccordion";
import LatticeLoader from "../LatticeLoader";
import { Attachments } from "./Attachments";
import { PlanChecklist } from "./PlanChecklist";
import { ChatEmptyState } from "./ChatEmptyState";
import { smoothToggle, useHeightTween } from "../ui";
import { splitMarkdownBlocks } from "../../lib/chat/markdownBlocks";
import { addPictureGift, drawnHow } from "../../neko/pictureGift";
import { watchImageLoads } from "../../lib/chat/imageStick";
import { planJump, useChatJump } from "../../lib/chat/chatJump";
import { WALK_HREF, openWalkLog } from "../../neko/walk/walkLogOpen";
import { modelSwitches } from "../../hooks/useAgentLoop";
import { openViewer, imageName, nowStamp } from "../viewer/Viewer";
import { splitSvg, svgDataUrl } from "../../lib/chat/svgBlocks";
import { maskHome } from "../../lib/home";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { josa } from "../../lib/hangul";
import { stripPetState, stripThink } from "../../lib/replyTags";
import type { ChatMessage } from "../../hooks/useAgentLoop";

/** 처음에 그리는 말풍선 수, 그리고 위로 올릴 때마다 더 붙이는 수. 폰은 30(메모리 — docs/neko-perf.md §5.5) */
const MESSAGE_PAGE = IS_PHONE ? 30 : 60;

/** 표: 넓으면 옆으로 민다(App.css). 휠·트랙패드는 표 위에서도 세로는 대화 목록으로(lib/tableWheel — 맥 WebKit 이 손짓을 표에 묶었다) */
function MdTable({ children }: { children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? tableWheel(ref.current) : undefined), []);
  return <div ref={ref} className="table-wrapper"><table>{children}</table></div>;
}

const MD_COMPONENTS: React.ComponentProps<typeof ReactMarkdown>["components"] = {
  table: ({ children }) => <MdTable>{children}</MdTable>,
  // 칸 안을 한 겹 감싼다: 폰은 이 겹에 칸의 최소·최대 폭을 준다(표 칸 자체의 max-width 는 브라우저마다 안 먹는다, App.css)
  th: ({ node: _n, children, ...rest }) => <th {...rest}><div className="md-cell">{children}</div></th>,
  td: ({ node: _n, children, ...rest }) => <td {...rest}><div className="md-cell">{children}</div></td>,
  // 링크는 기본 브라우저로, 밖의 그림은 불러오지 않는다(lib/markdown MD_SAFE — 요약·업데이트 노트와 같은 것)
  ...MD_SAFE,
  // 산책 일지의 (#program) 링크는 그 메시지의 프로그램 실행 창을 연다(맥만, neko/ProgramLink). 나머지는 기본 브라우저로
  // 산책 기록 링크(#walk:<id> — walk.log 도구 결과에 실려 온다)는 산책 기록 페이지를 그 산책으로 연다. 없어진 기록이면 아무 일도 없다
  a: ({ href, children }) => href === PROGRAM_HREF ? <ProgramLink>{children}</ProgramLink>
    : href?.startsWith(WALK_HREF) ? <a href={href} onClick={(e) => { e.preventDefault(); void openWalkLog(href.slice(WALK_HREF.length)); }}>{children}</a>
    : <ExternalLink href={href}>{children}</ExternalLink>,
};

/** 마크다운 한 덩이. 글이 같으면 다시 해석하지 않는다 */
const MdBlock = React.memo(function MdBlock({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={MD_PLUGINS} components={MD_COMPONENTS}>{text}</ReactMarkdown>;
});

/** 답에 글로 적힌 SVG 를 그림으로(lib/svgBlocks). 누르면 크게 본다 */
const SvgPicture = React.memo(function SvgPicture({ svg }: { svg: string }) {
  const url = useMemo(() => svgDataUrl(svg), [svg]);
  const nekoName = useSettingsStore(nekoNameOf);
  return (
    <div className="message__pic">
      <img src={url} alt="그림" className="message__image message__image--svg" onClick={() => openViewer({ name: `${nekoName} 그림 ${nowStamp()}.svg`, dataUrl: url })} />
    </div>
  );
});

function MessageMarkdown({ text, streaming }: { text: string; streaming: boolean }) {
  const pieces = useMemo(() => splitSvg(text), [text]);
  return (
    <>
      {pieces.map((p, i) => "svg" in p ? <SvgPicture key={i} svg={p.svg} />
        : streaming ? splitMarkdownBlocks(p.md).map((b, j) => <MdBlock key={`${i}.${j}`} text={b} />)
        : <MdBlock key={i} text={p.md} />)}
    </>
  );
}

/**
 * 말풍선 하나. 메모라서 답이 흘러나오는 동안엔 그 말풍선만 다시 그린다 — 예전엔 글자 하나마다
 * 대화 전체의 마크다운을 다시 해석해서 대화가 길수록 느려졌다. 메시지 저장소는 바뀐 메시지만
 * 새 객체로 바꾸므로 나머지는 그대로 건너뛴다.
 */
const MessageItem = React.memo(function MessageItem({
  m,
  running,
  expanded,
  onToggle,
  enter,
}: {
  m: ChatMessage;
  running: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
  /** 등장 움직임(한 번 정하면 안 바뀐다 — arrive): fresh 떠오른다 · carried 목록이 실어 올려 나타나기만 · still 움직임 없음 */
  enter?: Enter;
}) {
  const nekoName = useSettingsStore(nekoNameOf);
  // 사용자 말 더보기·접기: 짧은 글 ↔ 전문이 바뀔 때 높이를 잇는다
  const rawRef = useRef<HTMLParagraphElement>(null);
  useHeightTween(rawRef, expanded);
  if (m.compacted) {
    return (
      <details className="message-compacted">
        <summary onClick={smoothToggle}>여기까지 요약했어 — {josa(nekoName, "은/는")} 이 위 대화를 요약으로 기억해</summary>
        <div className="message-compacted__body">
          <ReactMarkdown remarkPlugins={MD_PLUGINS} components={MD_SAFE}>{maskHome(m.content)}</ReactMarkdown>
        </div>
      </details>
    );
  }
  return (
    <div className={`message message--${m.role}${enter === "still" ? " message--still" : enter ? ` message--fresh${enter === "carried" ? " message--carried" : ""}` : ""}`}>
      {m.role === "assistant" && <PlanChecklist steps={m.plan ?? []} open={!!m.isStreaming} />}

      {m.role === "assistant" && m.steps && m.steps.length > 0 && (
        <AgentStepAccordion
          steps={m.steps}
          isRunning={running}
        />
      )}

      {(m.content || m.isStreaming || (m.attachments && m.attachments.length > 0) || (m.images && m.images.length > 0)) && (
        <div className="message__bubble">
          {m.label && <span className="message__label">{m.label}</span>}
          {m.thinking && (
            // 생각 텍스트는 접어둔다. 길게 흘러 화면을 밀어내서, 로더·타이머만 보이고 펼쳐야 읽힌다.
            <details className="message__thinking">
              <summary onClick={smoothToggle}>
                {/* 타이머는 생각하는 동안만. 끝난 뒤 다시 마운트되면 마지막 값을 몰라 0.0s 로 보인다.
                    도는 동안은 since 로 답 칸을 연 시각부터 세서, 대화를 오가도 이어진다. */}
                <LatticeLoader
                  since={m.startedAt}
                  label="생각하는 중"
                  doneLabel="생각 과정"
                  status={m.isStreaming && !m.content ? "working" : "done"}
                  showTimer={!!m.isStreaming && !m.content}
                  fontSize={12}
                  cellSize={3}
                  gap={1}
                  doneColor="var(--accent)"
                />
              </summary>
              {m.thinking}
            </details>
          )}
          {m.content && (m.role === "user" ? (
            // 사용자 말은 글자 그대로(사용자 2026-12-10: 2*3*3 의 별 사이가 기울임이 됐다) — 마크다운으로 읽지 않고 줄바꿈만 살린다
            <p ref={rawRef} className="message__raw">{maskHome(expanded && m.prompt ? m.prompt : m.content)}</p>
          ) : (
            <ProgramLinkId.Provider value={m.program}>
              <MessageMarkdown text={maskHome(stripPetState(stripThink(m.content)))} streaming={!!m.isStreaming} />
            </ProgramLinkId.Provider>
          ))}
          {m.role === "user" && m.prompt && (
            <button type="button" className="message__more" onClick={() => onToggle(m.id)}>
              {expanded ? "접기" : "더보기"}
            </button>
          )}
          {m.images && m.images.length > 0 && (
            <div className="message__images">
              {m.images.map((url, i) => !url ? (
                // 동기화가 큰 그림 본문을 빼고 넘겼다(docs/neko-sync.md §4.2): 자리만 알린다
                <div key={i} className="message__pic message__pic--away">그림은 만든 기기에서 볼 수 있습니다.</div>
              ) : (
                <div key={i} className="message__pic">
                  <img
                    src={url}
                    alt="생성된 이미지"
                    className="message__image"
                    onClick={() => openViewer({ name: imageName(`${nekoName} 그림 ${nowStamp()}${m.images!.length > 1 ? ` ${i + 1}` : ""}`, url), dataUrl: url })}
                  />
                  {m.role === "assistant" && !m.isStreaming && <PictureGiftButton src={url} title={m.imageTitles?.[i]} how={drawnHow(m.steps, i, url)} />}
                </div>
              ))}
            </div>
          )}
          {m.attachments && m.attachments.length > 0 && (
            <Attachments files={m.attachments} />
          )}
          {/* 생각 토큰을 안 내는 모델도 있다. 그땐 첫 글자가 올 때까지 로더만 띄운다. */}
          {m.isStreaming && !m.content && !m.thinking && (
            <LatticeLoader since={m.startedAt} label="생각하는 중" fontSize={12} cellSize={3} gap={1} color="var(--text-secondary)" />
          )}
          {m.isStreaming && m.content && <span className="message__cursor" />}
        </div>
      )}

      <span className="message__meta">
        {m.time}
        {/* 이미 저장된 터무니없는 값(조각이 몰려와 잘못 잰 것 — llm-client genMeasure)은 안 보인다 */}
        {m.tokensPerSecond !== undefined && m.tokensPerSecond <= 1000 && <span className="message__meta-part">{m.tokensPerSecond.toFixed(1)} tok/s</span>}
        {m.notice && <span className="message__meta-part">{m.notice}</span>}
        {m.role === "assistant" && m.content && !m.isStreaming && (
          <CopyButton text={maskHome(stripPetState(stripThink(m.content)).trim())} />
        )}
      </span>
    </div>
  );
});

export type Enter = "fresh" | "carried" | "still";
/**
 * 새로 보이는 말들의 등장 움직임(사용자 2026-12-15 — 필요할 때만 움직이게). prev: 바로 앞에 그린 말들의 id.
 * - 앞 말이 남아 있는데 붙었거나, 빈 대화에 답을 쓰는 중인 말이 왔다 = 지금 막 생긴 말: fresh(목록이 미끄러져 실어 올릴 땐 carried — 두 번 안 움직인다)
 * - 빈 목록에 한꺼번에 들어왔다 = 대화를 열어 DB 에서 읽은 것: 따로 없음(여는 순간의 옅은 나타남만)
 * - 앞 말이 하나도 안 남고 통째로 바뀌었다 = 다른 기기 동기화 등으로 다시 읽은 것(id 가 새로 매겨진다): still — 같은 말이 다시 움직이지 않는다
 */
export function arrive(prev: ReadonlySet<string>, messages: readonly ChatMessage[], glides: boolean): Map<string, Enter> {
  const out = new Map<string, Enter>(), added = messages.filter((m) => !prev.has(m.id));
  if (!added.length) return out;
  const kept = added.length < messages.length;
  const how: Enter | null = kept || (!prev.size && added.some((m) => m.isStreaming)) ? (glides ? "carried" : "fresh") : prev.size ? "still" : null;
  if (how) for (const m of added) out.set(m.id, how);
  return out;
}

/**
 * 폰 가로 화면 동안 메시지 목록을 내려놓았다(lib/standby) 다시 그릴 때 보던 자리. 위로 올려 읽던 세션만(바닥이면 바닥으로 간다).
 * 가로 동안엔 목록이 가려져(display:none) 내려놓는 순간 위치를 못 읽으니, 굴릴 때마다 적어 둔 값을 쓴다
 */
const keptScroll = new Map<string, { top: number; from: number }>();

export function ChatMessages({
  messages,
  isRunning,
  onPickSuggestion,
  keepId,
}: {
  messages: ChatMessage[];
  isRunning: boolean;
  onPickSuggestion?: (text: string) => void;
  /** 다시 그릴 때 보던 자리를 되찾을 세션 */
  keepId?: string;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  // 긴 선택문을 줄여 보인 말풍선 중 원문을 펼친 것.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // 말풍선(MessageItem)이 메모라서 함수가 매번 새로 생기면 다 다시 그린다.
  const toggleExpanded = useCallback((id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    }), []);
  const containerRef = useRef<HTMLDivElement>(null);
  // 등장 움직임은 말이 처음 보일 때 한 번만 정하고 그대로 둔다(arrive) — 다시 그려도 클래스가 안 바뀌어 애니메이션이 다시 돌지 않는다.
  // 이 목록은 세션마다 새로 그린다(App 의 key): 연 순간 있던 말은 움직임이 없다
  const seenIds = useRef<ReadonlySet<string> | null>(null);
  const enters = useRef(new Map<string, Enter>());

  // 긴 대화는 최근 것만 그리고, 맨 위에 닿으면 앞을 더 붙인다. 수백 개를 한 번에 그리면
  // 세션을 열 때 마크다운 해석만으로 멈칫한다. `from` 이 null 이면 "끝에서 PAGE 개" 를 따라간다.
  const [from, setFrom] = useState<number | null>(() => (keepId && keptScroll.get(keepId)?.from) || null);
  const start = from === null || from > messages.length ? Math.max(0, messages.length - MESSAGE_PAGE) : from;
  const shown = start > 0 ? messages.slice(start) : messages;
  // 잘라 그려도 앞 답과 비교해야 하니 전체에서 찾는다.
  const switches = useMemo(() => modelSwitches(messages), [messages]);
  const topRef = useRef<HTMLDivElement>(null);
  /** 앞을 붙이기 직전의 높이·위치. 붙인 뒤 보던 자리를 그대로 두는 데 쓴다. */
  const prepend = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    const top = topRef.current;
    if (!el || !top) return;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      prepend.current = { height: el.scrollHeight, top: el.scrollTop };
      setFrom(Math.max(0, start - MESSAGE_PAGE));
    }, { root: el, rootMargin: "400px 0px 0px 0px" });
    io.observe(top);
    return () => io.disconnect();
  }, [start]);

  // 앞에 붙인 만큼 내려서, 보던 말풍선이 제자리에 있게 한다(WebKit 은 스크롤 고정을 안 해 준다).
  useLayoutEffect(() => {
    const el = containerRef.current;
    const p = prepend.current;
    if (!el || !p) return;
    prepend.current = null;
    el.scrollTop = p.top + (el.scrollHeight - p.height);
  }, [start]);
  const isUserScrolledUp = useRef(false);
  if (seenIds.current && messages.some((x) => !seenIds.current!.has(x.id))) {
    // 따라가는 중이고 이미 넘쳐 굴리는 목록이면 새 말은 목록이 미끄러지며 실어 올린다(아래 바닥 따라가기)
    const c = containerRef.current, glides = !!c && !isUserScrolledUp.current && c.scrollHeight > c.clientHeight + 1;
    for (const [id, how] of arrive(seenIds.current, messages, glides)) enters.current.set(id, how);
  }
  if (!seenIds.current || seenIds.current.size !== messages.length || messages.some((x) => !seenIds.current!.has(x.id))) seenIds.current = new Set(messages.map((x) => x.id));
  // 맨 아래로 버튼 보이기(ScrollBottomButton 이 건다). 상태로 두지 않는다 — 바뀔 때 목록·앱이 다시 그려져 스크롤이 버벅였다
  const showBtn = useRef<(show: boolean) => void>(() => {});
  // 보던 자리 지키기(keptScroll): 그릴 때 되찾고, 내려놓을 때 적는다
  const lastTop = useRef(0);
  const startRef = useRef(start);
  startRef.current = start;
  useLayoutEffect(() => {
    const k = keepId && keptScroll.get(keepId);
    const el = containerRef.current;
    if (k && el) {
      el.scrollTop = k.top;
      lastTop.current = k.top;
      isUserScrolledUp.current = true;
      showBtn.current(true);
    }
    return () => {
      if (!keepId) return;
      if (isUserScrolledUp.current) keptScroll.set(keepId, { top: lastTop.current, from: startRef.current });
      else keptScroll.delete(keepId);
    };
  }, [keepId]);

  /** 바닥에서 이만큼 이상 떨어져 있으면 "따라가지 않는 중" 으로 본다. */
  const BOTTOM_SLACK = 80;

  const distanceFromBottom = () => {
    const el = containerRef.current;
    return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0;
  };

  const scrollToBottom = useCallback(() => {
    isUserScrolledUp.current = false;
    showBtn.current(false);
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  /**
   * 따라갈지 말지는 **사용자 입력에서만** 바꾼다.
   *
   * `scroll` 이벤트는 사람이 굴렸든 scrollIntoView 가 움직였든 똑같이 발생한다.
   * 예전에는 그걸로 판단해서, 사용자가 위로 올려도 진행 중이던 부드러운 스크롤이
   * 바닥에 닿는 순간 "다시 바닥이네" 하고 따라가기를 되켰다 — 올려도 도로 내려가는
   * 이유가 이것이었다. wheel·touchmove 는 사람이 움직일 때만 오므로 헷갈릴 일이 없다.
   *
   * 브라우저가 스크롤을 적용한 뒤 위치를 읽어야 해서 다음 프레임에 잰다.
   */
  const handleUserScroll = useCallback(() => {
    requestAnimationFrame(() => {
      if (!containerRef.current) return;
      isUserScrolledUp.current = distanceFromBottom() > BOTTOM_SLACK;
      showBtn.current(isUserScrolledUp.current);
    });
  }, []);

  /** 버튼 표시만 담당한다. 여기서 따라가기 상태를 건드리면 위 문제가 되살아난다. */
  const handleScroll = useCallback(() => {
    if (containerRef.current) lastTop.current = containerRef.current.scrollTop;
    showBtn.current(distanceFromBottom() > BOTTOM_SLACK);
  }, []);

  // 대화 검색에서 고른 메시지로 간다(lib/chatJump): 그 메시지가 아직 안 그려진 앞쪽이면 거기까지 그리고, 화면 가운데로 굴려 잠깐
  // 표시한다. 바닥 따라가기는 멈춘다(읽으러 온 자리다). 메시지는 세션을 연 뒤 늦게 불리기도 해서 길이가 닿을 때까지 기다린다
  const jump = useChatJump((j) => j.to);
  useLayoutEffect(() => {
    const plan = planJump(jump, { sessionId: keepId, length: messages.length, start });
    if (plan === "wait") return;
    if ("grow" in plan) { setFrom(plan.grow); return; } // 다시 그려진 뒤 이어서
    const el = containerRef.current?.querySelectorAll(":scope > .message, :scope > .message-compacted")[plan.at];
    useChatJump.setState({ to: null });
    if (!(el instanceof HTMLElement)) return;
    isUserScrolledUp.current = true;
    showBtn.current(true);
    el.scrollIntoView({ block: "center" });
    el.classList.remove("message--found");
    void el.offsetWidth; // 같은 메시지를 다시 골라도 표시가 다시 돈다
    el.classList.add("message--found");
  }, [jump, messages.length, start]);

  // 그림이 늦게 불려 목록이 길어져도 자리를 지킨다: 따라가는 중이면 바닥에 머물고, 위로 올려 읽는 중이면 보던 글이 제자리에(lib/imageStick).
  // 예전엔 세션을 열 때 바닥으로 내린 뒤 그림이 불려, 그림 높이만큼 위(중간)에서 열렸다
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    return watchImageLoads(el, { following: () => !isUserScrolledUp.current, toBottom: () => bottomRef.current?.scrollIntoView({ behavior: "auto" }) });
  }, []);

  // 메시지 변경 시 따라가는 중이면 바닥으로.
  //
  // 스트리밍은 토큰마다 여기를 지난다. behavior:"smooth" 를 쓰면 매 토큰이 애니메이션을
  // 새로 시작해서 사용자가 휠을 굴리는 내내 화면과 씨름하게 된다. 그래서 한 번에 뛰던 것을(말풍선이 툭 올라갔다 — 사용자
  // 2026-12-14 "부드럽고 쫀득하게") 미끄러지듯 따라가는 고리 하나로 바꿨다: 매 프레임 바닥(목표)을 다시 재고 남은 거리의 일정 비율만큼
  // 다가간다. 토큰이 와도 고리를 새로 시작하지 않고 목표만 늘어난다. 사람이 굴리면(isUserScrolledUp) 바로 멈춘다.
  // 대화를 연 첫 그림·움직임 줄이기는 지금처럼 한 번에
  const glide = useRef(0);
  const firstFollow = useRef(true);
  useEffect(() => () => cancelAnimationFrame(glide.current), []);
  useEffect(() => {
    if (isUserScrolledUp.current) return;
    const el = containerRef.current;
    if (firstFollow.current || !el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      firstFollow.current = false;
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }
    if (glide.current) return;
    let last = performance.now();
    const step = (now: number) => {
      const c = containerRef.current;
      if (!c || isUserScrolledUp.current) { glide.current = 0; return; }
      const gap = c.scrollHeight - c.clientHeight - c.scrollTop;
      if (gap <= 1) { glide.current = 0; return; }
      // 시간 상수 90ms 의 지수 접근(프레임 빠르기와 상관없다). 한 프레임에 1px 은 움직여 끝에서 멈칫대지 않게
      const k = 1 - Math.exp(-(now - last) / 90);
      last = now;
      c.scrollTop += Math.max(gap * k, Math.min(gap, 1));
      glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  }, [messages]);

  return (<>
    <div
      className="chat-messages"
      ref={containerRef}
      onScroll={handleScroll}
      onWheel={handleUserScroll}
      onTouchMove={handleUserScroll}
    >
      {messages.length === 0 && onPickSuggestion && (
        <ChatEmptyState onPick={onPickSuggestion} />
      )}
      {start > 0 && <div ref={topRef} className="chat-messages__more" aria-hidden="true" />}
      {shown.map((m) => (
        <React.Fragment key={m.id}>
          {switches.has(m.id) && <div className="message-model-switch">여기부터 {switches.get(m.id)}</div>}
          <MessageItem
            m={m}
            running={isRunning && !!m.isStreaming}
            expanded={expanded.has(m.id)}
            onToggle={toggleExpanded}
            enter={enters.current.get(m.id)}
          />
        </React.Fragment>
      ))}
      <div ref={bottomRef} />
    </div>
    {/* 메시지 위에 떠 있어야 뒤가 비쳐 블러가 보인다(목록 밖, 같은 칸 안 absolute) */}
    <ScrollBottomButton bind={showBtn} onClick={scrollToBottom} />
  </>);
}

/** 채팅 낙서를 액자에 넣어 선물함에(neko/pictureGift). 제목이 없으면 네코가 짓는다(how = 그린 코드). 누르면 잠깐 결과를 보여 주고 원래 글자로 돌아간다 */
function PictureGiftButton({ src, title, how }: { src: string; title?: string; how: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function put() {
    setBusy(true);
    let msg: string;
    try {
      msg = (await addPictureGift(src, { title, how })).added ? "선물함에 넣었어" : "이미 선물함에 있어";
    } catch (e) {
      msg = e instanceof Error && e.message ? e.message : "못 넣었어";
    }
    setBusy(false);
    setNote(msg);
    setTimeout(() => setNote(null), 2000);
  }
  return (
    <button type="button" className="message__more message__gift" disabled={busy} onClick={put}>
      <Gift size={12} />
      {busy ? "넣는 중…" : note ?? "선물함에 넣기"}
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <button className="message__copy" onClick={copy} title={copied ? "복사됨" : "복사"} aria-label={copied ? "복사됨" : "복사"}>
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}
