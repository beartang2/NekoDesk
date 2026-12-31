// 모델의 `<think>` 블록·감정 태그 떼기는 lib/replyTags 한 곳(선물 설명도 같이 쓴다)
import React, { useRef, useEffect, useState, useCallback, useMemo, useSyncExternalStore } from "react";
import { Cat, Cpu, Gift, MapIcon, MessageSquare, Monitor, Moon, PanelRight, Plug, Receipt, ShieldCheck, SlidersHorizontal, SquarePen, Sun, Trash2, Wrench } from "lucide-react";
import { weatherPlace } from "./neko/weather/weatherNow";
import { PhonePanel } from "./neko/PhonePanel";
import { AlertDialog } from "radix-ui";
import { PairLinkPrompt } from "./components/PairLink";
import { bindPanels, dismissKeyboard, drawer, type Panels } from "./lib/phone";
import { IS_PHONE } from "./lib/platform";
import { useStandby } from "./lib/standby";
import { useTauriEvent } from "./hooks/useTauriEvent";
import { invoke } from "@tauri-apps/api/core";
import { runningElsewhere } from "./components/sidebar/SessionMark";
import { NekoSlot } from "./neko/room/NekoSlot";
import { serveRooms } from "./neko/room/openRooms";
import { addWalkRecord, listWalkLog, takeWalkOffer, walkBubble, walkChat, walkRecord, WALK_LOG_GATE } from "./neko/walk/walkLog";
import { growFromWalk } from "./agent/mind/knowledge-grow";
import { useNekoDirector } from "./neko/useNekoDirector";
import { nekoWrites, useNekoApp, useNekoSessions } from "./neko/director/stores";
import { watchWalkIdle } from "./neko/walk/walkWatch";
import { restThink, takeGreeting } from "./agent/mind/neko-mind";
import { reportBigState, setGone, watchPresence } from "./neko/presence";
import { watchPlace } from "./neko/place";
import { watchDreams } from "./neko/dream";
import { useNekoNeeds } from "./neko/director/needsStore";
import { SLEEPY_MS } from "./neko/director/derive";
import { useNekoStore } from "./neko/nekoStore";
import { RightPanel, parseEventDate } from "./components/rightpanel/RightPanel";
import { MenuModal, type MenuAt, type MenuPick, type SystemTab } from "./components/MenuModal";
import { openNekoPanel } from "./neko/panel";
import { openWalkLog, useWalkLogPage } from "./neko/walk/walkLogOpen";
import { openLedger } from "./components/Ledger";
import { CommandPalette, type Command } from "./components/CommandPalette";
import { useDrawingGame } from "./hooks/useDrawingGame";
import { useWordChainGame, type WordChainResult } from "./hooks/useWordChainGame";
import { OFFER_TTL_MS, parseOffer, pendingOffer, repliesTo, type WordchainOffer } from "./lib/wordchainOffer";
import { useAgentPool, makeInitialMessages, contextTokensOf, parseMeta, serializeMeta, splitAttachmentSection, summaryText, WALK_LOG } from "./hooks/useAgentLoop";
import { useMessageStore } from "./stores/messageStore";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { UpdatePrompt } from "./components/Update";
import { PhoneViewer } from "./components/viewer/PhoneViewer";
import { useCatRpg } from "./hooks/useCatRpg";
import { todosApi, scheduleApi, settingsApi, conversationApi, migrateLegacySecrets, securityApi, mapApi, SYNC_CHANGED, type SyncChanged, syncApi } from "./api/tauri";
import { appEvents, resolveWordchainFirstWord } from "./lib/events";
import { relistSessions, removeSession, useSessionStore, makeSession } from "./stores/sessionStore";
import { isBigModel, isClaudeActive, nekoNameOf, refreshNews, useSettingsStore } from "./stores/settingsStore";
import { autoBlockReason } from "./stores/claudeBudget";
import { startWalkBrain, type WalkBefore, type WalkBrain } from "./agent/walk/walk";
import { useNekoController } from "./neko/nekoHost";
import { buildPath, fallbackLegs, hurryHome, lastWalkWith, walkingElsewhere, walkGate, walkWish, positionAt, toLatLon, toMeters, walkEnd, walkStart, WALK_MS, type SharedWalk, type Walk } from "./lib/walk/walk";
import { watchHere } from "./lib/walk/here";
import { syncAlerts } from "./lib/eventAlerts";
import { planWalk, prepareWalk } from "./lib/walk/walkPlan";
import { watchWindowMin } from "./lib/windowMin";
import { DEFAULT_SIDEBAR_W, useLayout } from "./hooks/useLayout";
import { initMcpFromStorage } from "./agent/tools/mcp-registry";
import { loadPermissionRules } from "./agent/loop/permissions";
import { reloadUserSkills } from "./agent/knowledge";
import { detectGameIntent } from "./lib/game-intent";
import { josa, roParticle } from "./lib/hangul";
import { accentNow, auroraStill, auroraTints, onAccentChange, wave } from "./lib/aurora";
import type { ChatMessage, AttachedFile } from "./hooks/useAgentLoop";
import type { CatEmotion, LlmMessage, ScheduleEvent, Todo } from "./agent/types";
import { fetchLoadedModel, summarizeConversation } from "./agent/llm-client";
import { activateProfile, isClaudeProfile, loadProfiles, probe, profileUrl, saveProfiles } from "./stores/modelProfiles";
import { listen } from "@tauri-apps/api/event";
import { useNekoScreen } from "./neko/remoteNeko";
import { useWalkDoor } from "./neko/walk/useWalkDoor";
import { useDevTools } from "./neko/devTools";
import { buildQuickPrompt, QUICK_ASK_EVENT, type QuickAskPayload } from "./lib/quick-ask";
import { clock, parseDbTime } from "./lib/time";
import "./App.css";
import { ChatMessages } from "./components/chat/ChatMessages";
import { ConfirmBanner, ClarifyBanner, ErrorBanner, CompactSummaryBar } from "./components/chat/ChatBanners";
import { FoldSlot } from "./components/ui";
import { parseAttachments, Composer } from "./components/chat/Composer";
import { useTheme, THEME_NEXT, THEME_LABEL, useZoom, TitleBar } from "./components/TitleBar";
import { BootSplash, Sidebar } from "./components/sidebar/Sidebar";

export { ChatMessages } from "./components/chat/ChatMessages";

// ── Session types ─────────────────────────────────────────────────────────────

/** 산책 기록(lib/walk 의 Walk). 다녀온 뒤에도 남겨 다음 산책(쿨타임·오늘 나간 횟수)을 잰다. */
const WALK_KEY = "neko_walk";
/** 다른 기기에 보이는 산책(동기화되는 설정, Rust db::SYNCED_SETTINGS). 내용은 WALK_KEY 와 같다 */
const WALK_VIEW_KEY = "neko_walk_view";
/** 다녀온 지난 산책의 시작·끝(다음 산책 정하기용). 아직 안 다녀왔거나 기록이 없으면 null */
const lastWalkOf = (w: Walk | null) => (w?.done ? { start: walkStart(w), end: walkEnd(w) } : null);
/** 네코가 할 일이 있다: 답·밥·게임·글쓰기·네코가 고른 활동(neko.act·심부름) — 산책은 할 게 없을 때만 나간다 */
const nekoBusy = () => {
  const a = useNekoApp.getState();
  return !!a.feeding || !!a.game || a.writing > 0 || (!!a.chosen && performance.now() < a.chosen.until)
    || Object.values(useNekoSessions.getState().sessions).some((x) => x.phase !== "idle" && x.phase !== "result");
};

// 세션 상태는 sessionStore 가 소유한다(Session/makeSession 도 거기서 재노출).

/** 채팅 위 오로라 빛 다섯 덩이의 가운데 자리(가로·세로 0~1). 사이 덩이는 조금 위에 둔다. */
const AURORA_AT: [x: number, y: number][] = [
  [0.14, 0.3],
  [0.3, 0.18],
  [0.46, 0.26],
  [0.66, 0.18],
  [0.86, 0.34],
];

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  const standby = useStandby(); // 폰 가로 화면: 가려진 무거운 화면은 그리지 않는다
  // ── Session list ──────────────────────────────────────────────────────────
  // 세션 상태는 sessionStore 소유. 이름은 그대로라 아래 44개 사용처는 무변경.
  const sessions = useSessionStore((s) => s.sessions);
  const activeId = useSessionStore((s) => s.activeId);
  const setSessions = useSessionStore((s) => s.setSessions);
  const setActiveId = useSessionStore((s) => s.setActiveId);

  // ── Neko ──────────────────────────────────────────────────────────────────
  // 네코 외형·자리는 nekoStore 가 소유한다(NekoSlot·엔진이 구독, SettingsModal 이 변경). 시작 때 DB 값을 읽는다.
  useEffect(() => { void useNekoStore.getState().load(); }, []);
  const nekoName = useSettingsStore(nekoNameOf);

  // ── Model context length (from llama.cpp /props) ─────────────────────────
  const [modelContextLength, setModelContextLength] = useState<number | null>(null);
  /** 시작할 때 활성 프로필에 못 붙었다. 세션 오류와 별개라 따로 들고 있는다. */
  const [connectError, setConnectError] = useState<string | null>(null);
  // 관리형 프로필은 앱이 켜질 때 llama-server 를 띄우는데, 모델을 올리는 동안엔
  // /v1/models 가 503 이다. 한 번만 물으면 "--" 로 굳고 에이전트도 기본값(8192)으로
  // 예산을 짠다. 서버가 답할 때까지 다시 묻고, 주소가 바뀌면(프로필 전환) 처음부터.
  const llmUrl = useSettingsStore((s) => s.llmUrl);
  // Claude 컨텍스트를 설정에서 바꿔도 게이지의 분모가 따라가게.
  const claudeContext = useSettingsStore((s) => s.claudeContext);
  useEffect(() => {
    setModelContextLength(null);
    let alive = true;
    let timer: number | undefined;
    const poll = () => fetchLoadedModel().then((info) => {
      if (!alive) return;
      if (info === null) timer = window.setTimeout(poll, 2000);
      else if (info.context_length) setModelContextLength(info.context_length);
    });
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [llmUrl, claudeContext]);
  useEffect(() => {
    return appEvents.on("agentDone", () => {
      fetchLoadedModel().then((info) => {
        if (info?.context_length) setModelContextLength(info.context_length);
      }).catch(() => {});
    });
  }, []);

  // ── Per-session messages: Record<sessionId, ChatMessage[]> ────────────────
  // 메시지 상태는 messageStore 소유. 이름은 그대로 두어 아래 사용처는 무변경.
  const allMessages = useMessageStore((s) => s.messages);
  const setAllMessages = useMessageStore((s) => s.setAll);

  // ── Per-session compact summaries (상단 접이식 요약 바) ──────────────────────
  // 요약은 세션 목록(sessionStore, DB)에 있다 — 다른 기기에서 한 요약도 여기로 온다
  const compactSummaries = useMemo(
    () => Object.fromEntries(sessions.flatMap((s) => (s.summary ? [[s.id, s.summary]] : []))) as Record<string, string>,
    [sessions],
  );
  const [summaryExpanded, setSummaryExpanded] = useState(false);

  // Track which sessions have had messages loaded from DB
  const loadedSessionsRef = useRef<Set<string>>(new Set());

  /** fresh: 다른 기기에서 바뀌어 다시 읽는다 — 비었으면(요약·지움) 화면도 비운다 */
  async function loadSessionMessages(sessionId: string, fresh = false) {
    if (loadedSessionsRef.current.has(sessionId)) return;
    loadedSessionsRef.current.add(sessionId);
    try {
      const msgs = await conversationApi.load(sessionId);
      if (msgs.length === 0) {
        if (fresh) {
          setAllMessages((prev) => (prev[sessionId]?.some((m) => m.isStreaming) ? prev : { ...prev, [sessionId]: makeInitialMessages() }));
          pool.clearContextTokens(sessionId); // 다른 기기에서 밥을 줬다(요약): 밥 게이지도 다시 찬다
        }
        return;
      }
      // 밥 게이지(남은 컨텍스트)를 맥·폰이 같게: 마지막 답에 적힌 토큰 수로 맞춘다(없으면 — 옛 답 — 이 기기 값 그대로)
      const lastTokens = contextTokensOf(msgs.map((m) => m.meta));
      if (lastTokens !== null) pool.adoptContextTokens(sessionId, lastTokens);
      const chatMessages: ChatMessage[] = msgs.map((m) => {
        const meta = parseMeta(m.meta);
        // 예전 저장분은 본문 뒤에 "첨부 파일:" 목록이 붙어 있다. 보낸 모습으로 되돌린다.
        const { content, files } = splitAttachmentSection(m.content, parseAttachments(m.attachments));
        return {
          id: crypto.randomUUID(),
          role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
          content,
          attachments: files,
          time: clock(parseDbTime(m.created_at)),
          steps: meta.steps ?? [],
          thinking: meta.thinking,
          images: meta.images,
          imageTitles: meta.imageTitles,
          tokensPerSecond: meta.tokensPerSecond,
          notice: meta.notice,
          label: meta.label,
          prompt: meta.prompt,
          compacted: meta.compacted,
          model: meta.model,
          offer: parseOffer(meta.offer),
          program: typeof meta.program === "string" ? meta.program : undefined,
          byApp: meta.byApp,
          isStreaming: false,
        };
      });
      setAllMessages((prev) => {
        // DB 를 읽는 사이에 이 대화로 질문이 나갔으면, 화면에는 진행 중인 답(생각·도구
        // 로그)이 있고 DB 에는 방금 저장된 질문만 있다. 여기서 덮어쓰면 그 답 칸이
        // 사라져 끝난 답이 갈 곳이 없어진다 — ⌃⇧N 으로 물었을 때 실제로 그랬다.
        if (prev[sessionId]?.some((m) => m.isStreaming)) return prev;
        return { ...prev, [sessionId]: chatMessages };
      });
    } catch {
      // ignore — DB may be empty for this session
    }
  }

  // ── 일정 알림 (60초마다 체크, 15분 이내 시작 일정) ──────────────────────────
  useEffect(() => {
    const NOTIF_KEY = () => `nekodesk_notified_${new Date().toLocaleDateString("ko-KR")}`;

    function getNotified(): Set<number> {
      try { return new Set(JSON.parse(localStorage.getItem(NOTIF_KEY()) ?? "[]")); }
      catch { return new Set(); }
    }
    function saveNotified(set: Set<number>) {
      localStorage.setItem(NOTIF_KEY(), JSON.stringify([...set]));
    }

    async function checkUpcoming() {
      try {
        const events = await scheduleApi.list("today");
        const now = Date.now();
        const notified = getNotified();
        let changed = false;
        // 폰: 앱이 꺼져도 오게 iOS 에 예약해 둔다(lib/eventAlerts) — 예약한 것은 여기서 건너뛰고, 때가 지난 예약은 알린 것으로 친다
        let booked = new Set<number>();
        if (IS_PHONE) {
          const a = await syncAlerts(await scheduleApi.list("week"), now);
          booked = a.pending;
          for (const id of a.delivered) if (!notified.has(id)) { notified.add(id); changed = true; }
        }
        for (const ev of events) {
          if (notified.has(ev.id) || ev.all_day || booked.has(ev.id)) continue;
          const start = parseEventDate(ev.start_at).getTime();
          const diff = start - now;
          if (diff > 0 && diff <= 15 * 60 * 1000) {
            const mins = Math.round(diff / 60000);
            const msg = mins <= 1 ? `곧 시작합니다` : `${mins}분 후 시작합니다`;
            // ev.title 은 LLM(schedule_add)이 쓸 수 있는 값이므로 절대 스크립트 소스로 넘기지 않는다.
            await invoke("notify_user", {
              title: `📅 ${ev.title}`,
              body: msg,
              sound: true,
            }).catch(() => {});
            // 알림 배너는 놓치기 쉽다. 커서가 있는 화면 테두리도 잠깐 빛낸다.
            invoke("glow_alert").catch(() => {});
            notified.add(ev.id);
            changed = true;
          }
        }
        if (changed) saveNotified(notified);
      } catch {}
    }

    checkUpcoming();
    const id = window.setInterval(checkUpcoming, 60_000);
    // 폰은 뒤로 가는 순간 예약을 최신으로(그 뒤로는 JS 가 멈춘다)
    const onHide = () => { if (IS_PHONE && document.hidden) void checkUpcoming(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", onHide); };
  }, []);

  // ── 데일리 브리핑 (하루 첫 실행 시 오늘 날씨+일정+TODO 메시지 삽입) ────────
  const briefingDoneRef = useRef(false);
  useEffect(() => {
    if (briefingDoneRef.current) return;
    briefingDoneRef.current = true;

    const today = new Date().toLocaleDateString("ko-KR");
    if (localStorage.getItem("nekodesk_briefing_date") === today) return;

    async function runBriefing() {
      try {
        const [weatherRaw, todayEvents, openTodos, security] = await Promise.all([
          invoke<string>("weather_get", { location: weatherPlace() || "서울" }).catch(() => null),
          scheduleApi.list("today").catch(() => [] as ScheduleEvent[]),
          todosApi.list().catch(() => [] as Todo[]),
          securityApi.check(true).catch(() => null),
        ]);

        const weatherLine = weatherRaw
          ? weatherRaw.split("\n").slice(0, 2).join(" · ")
          : null;

        const eventLines = todayEvents.length === 0
          ? "없음"
          : todayEvents.map((e) => {
              const time = e.all_day ? "종일" : parseEventDate(e.start_at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
              return `${time} ${e.title}`;
            }).join(", ");

        const todoLines = openTodos.length === 0
          ? "없음"
          : openTodos.slice(0, 5).map((t) => t.content).join(", ");

        const lines: string[] = ["☀️ **오늘의 브리핑**\n"];
        if (weatherLine) lines.push(`🌤 **날씨** ${weatherLine}`);
        lines.push(`📅 **오늘 일정** (${todayEvents.length}개) ${eventLines}`);
        lines.push(`✓ **할 일** (${openTodos.length}개) ${todoLines}`);
        if (security) {
          // 괜찮은 건 한 줄로 끝낸다. 매일 아침 항목을 다 늘어놓으면 이상이 생겨도 눈에 안 띈다.
          const issues = security.checks.filter((c) => !c.ok).map((c) => c.summary);
          if (security.new_autostart.length) {
            issues.push(`새 자동 실행 항목 ${security.new_autostart.map((p) => p.split("/").pop()).join(", ")}`);
          }
          lines.push(issues.length
            ? `🛡 **보안** ${issues.join(" · ")} — "보안 점검해줘" 하면 자세히 알려줄게`
            : "🛡 **보안** 이상 없음");
        }
        lines.push("\n좋은 하루 되세요! 🐱");

        const briefingMsg = {
          id: crypto.randomUUID(),
          role: "assistant" as const,
          content: lines.join("\n"),
          time: clock(),
          steps: [],
          isStreaming: false,
          byApp: "아침 브리핑", // 모델에게만 출처를 붙인다(useAgentLoop buildHistory)
        };

        setAllMessages((prev) => {
          const cur = prev[activeId] ?? [];
          return { ...prev, [activeId]: [briefingMsg, ...cur] };
        });
        void nekoWrites();
        localStorage.setItem("nekodesk_briefing_date", today);
      } catch {}
    }

    // DB 세션 로드 후 삽입되도록 짧게 지연
    const id = window.setTimeout(runBriefing, 800);
    return () => window.clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Active session's messages
  const activeMessages = allMessages[activeId] ?? [];

  // ↑ 로 되살릴 입력 기록. 따로 저장하지 않는다 — 보낸 메시지가 이미 기록이고,
  // 세션을 바꾸면 그 세션의 기록으로 같이 바뀐다.
  const userHistory = useMemo(
    () => activeMessages.filter((m) => m.role === "user" && m.content).map((m) => m.content),
    [activeMessages]
  );

  // ── Agent pool (parallel per-session processing) ──────────────────────
  const pool = useAgentPool();
  const { state: rpgState, dayCount, canFeed, feed, playAction, pet, reward } = useCatRpg();

  const isRunning = pool.isRunning(activeId);
  const error = pool.error(activeId);

  // 네코 감독의 '앱을 쓰는 중'(5분 무활동이면 졸림). 키 입력·클릭·스크롤은 useNekoDirector 가 직접 센다
  const markUserActivity = useCallback(() => { useNekoApp.getState().markActive(); }, []);

  // 에이전트 루프 완료 시 play +5
  const prevIsRunning = useRef(isRunning);
  useEffect(() => {
    if (prevIsRunning.current && !isRunning) {
      reward(5);
    }
    prevIsRunning.current = isRunning;
  }, [isRunning, reward]);

  // 쓰다듬기: 네코를 탭하거나(엔진) 몸 위에서 왔다 갔다 문지르면(NekoSlot·useTrackpadPet) 부른다.
  // 가속도계는 M4에서 root 데몬이 필요해 폐기했다. 상자에서 나오기(3번)는 감독이 센다.
  const handlePet = useCallback(() => {
    pet();
    useNekoApp.getState().notePet();
  }, [pet]);

  // 게임 훅이 주는 감정(예전 triggerActionEmotion) → 네코 감독의 게임 층(표 5.1)
  const nekoGameEmotion = useCallback((emotion: CatEmotion, durationMs?: number) => {
    useNekoApp.getState().setGameEmotion(emotion, durationMs);
  }, []);

  const promptTokens = pool.contextTokens(activeId);
  const pendingConfirm = pool.pendingConfirm(activeId), pendingClarify = pool.pendingClarify(activeId);
  const displayHunger =
    promptTokens === 0 || modelContextLength == null
      ? 100
      : Math.max(0, Math.round(100 - (promptTokens / modelContextLength) * 100));

  // ── 밥 주기 = 컨텍스트 compact ───────────────────────────────────────────────
  const [isCompacting, setIsCompacting] = useState(false);

  const handleFeed = useCallback(async () => {
    if (isCompacting) return;
    const neko = useNekoApp.getState();

    const msgs = (allMessages[activeId] ?? []).filter(
      (m) => m.role === "user" || m.role === "assistant"
    );

    if (msgs.length < 2) {
      // 요약할 대화 없음 → 그냥 hunger 회복. 네코는 간식 한 번(끝나면 떨기)
      feed();
      neko.setFeeding(true);
      window.setTimeout(() => useNekoApp.getState().setFeeding(false), 1500);
      return;
    }

    setIsCompacting(true);
    neko.setFeeding(true); // 네코: 요약이 끝날 때까지 간식을 먹는다
    try {
      // 도구를 쓴 답은 무엇을 했고 무엇이 실패했는지 한 줄을 붙여 요약에 넘긴다 — 글만 넘기면 "올릴게" 뒤에 실패한 것이 요약에서 사라진다
      const llmMessages: LlmMessage[] = msgs.map((m) => ({
        role: m.role as "user" | "assistant",
        content: summaryText(m),
      }));

      const previousSummary = compactSummaries[activeId] || undefined;
      const summary = await summarizeConversation(llmMessages, previousSummary);

      // 요약은 챗버블이 아닌 상단 요약 바에 표시. DB 에 적고 그 세션 메시지를 지운다(다른 기기도 같이)
      await useSessionStore.getState().compact(activeId, summary);
      setSummaryExpanded(false);

      // 대화 메시지는 초기화 (새 시작)
      setAllMessages((prev) => ({ ...prev, [activeId]: makeInitialMessages() }));
      loadedSessionsRef.current.delete(activeId); // 재로드 방지

      pool.clearContextTokens(activeId);
      feed();
    } catch {
      // compact 실패해도 무음 처리
    } finally {
      setIsCompacting(false);
      useNekoApp.getState().setFeeding(false); // 다 먹으면 떨기 + 행복
    }
  }, [isCompacting, allMessages, activeId, feed, setAllMessages, setSummaryExpanded, pool]);

  const wordChain = useWordChainGame(nekoGameEmotion);

  useEffect(() => {
    return appEvents.on("wordchainVerdict", ({ exists }) => {
      // 있는 단어면 이의가 기각된 것뿐이라 게임은 그대로 이어진다.
      if (exists) return;
      reward(Math.min(20, Math.floor(wordChain.turnCount / 2)));
      wordChain.endGame();
    });
  }, [wordChain.endGame, wordChain.turnCount, reward]);

  /** 이번 차례에 대기 중인 산책 선물 낱말(handleSend 가 정하고 게임 시작이 쓴다 — lib/wordchainOffer). 답이 끝나면 비운다 */
  const offerTurnRef = useRef<WordchainOffer | null>(null);
  useEffect(() => appEvents.on("agentDone", () => { offerTurnRef.current = null; }), []);

  const injectMessage = useCallback((role: "user" | "assistant", content: string) => {
    const msg = {
      id: crypto.randomUUID(),
      role,
      content,
      time: clock(),
      steps: [] as [],
      isStreaming: false,
      // 끝말잇기 판정·낱말은 앱이 쓴 말이다 — 모델에게만 출처를 붙인다(useAgentLoop buildHistory)
      ...(role === "assistant" ? { byApp: "끝말잇기" } : {}),
    };
    setAllMessages(prev => ({ ...prev, [activeId]: [...(prev[activeId] ?? []), msg] }));
  }, [activeId, setAllMessages]);

  const handleSend = useCallback(async (text: string, files: AttachedFile[]) => {
    useNekoApp.getState().callHome(); // 채팅을 보내면 앱을 쓰는 중이고, 산책 중이면 부른 것이다(서둘러 온다)

    // 네코가 일하는 중이면 줄 세운다(pool 이 한다). 게임 시작 같은 지름길은 건너뛴다 —
    // 답하는 도중에 게임이 열리면 안 된다.
    if (pool.isRunning(activeId)) {
      void pool.sendMessage(activeId, text, files, undefined, compactSummaries[activeId] || undefined);
      return;
    }

    // 끝말잇기 결과를 채팅에 보인다(게임 중 차례·산책 선물 낱말에 이어 답한 차례 같이)
    const showWordChainResult = (result: WordChainResult) => {
      if (result.type === "invalid_word" || result.type === "invalid_start" || result.type === "duplicate") {
        injectMessage("assistant", `앗! ${result.error} 😸`);
      } else if (result.type === "cat_failed") {
        injectMessage("assistant", `"${result.neededChar}"${roParticle(result.neededChar)} 시작하는 단어가 생각이 안 나... 항복! 유저 승리 🏆 (${wordChain.turnCount}턴)`);
        reward(Math.min(20, Math.floor(wordChain.turnCount / 2)));
      } else if (result.type === "cat_word") {
        injectMessage("assistant", `${result.catWord} 😸`);
      } else {
        injectMessage("assistant", `앗, 뭔가 잘못됐어. 게임을 다시 시작해줘! 😿`);
      }
    };

    // 산책 선물로 꺼낸 끝말잇기 첫 낱말(lib/wordchainOffer, 사용자: 선물 낱말에 바로 답하면 게임이 이어지게). 그 낱말에 이어 답하면 그
    // 낱말을 네코의 첫 수로 놓고 판정한다. 다른 말이면 이번 차례에 게임을 시작할 때(game.start·게임 말 알아듣기) 새 낱말 대신 그
    // 낱말로 연다 — 그 차례가 끝나면 대기는 조용히 끝난다(그 뒤엔 사용자 말이 있어 pendingOffer 가 없다)
    const gameIdle = (game.phase === "idle" || game.phase === "done") && (wordChain.phase === "idle" || wordChain.phase === "done");
    // 대화에 일지를 안 붙이면(WALK_LOG_GATE) 첫 낱말은 산책 기록에 있다 — 돌아와서 처음 보내는 말 한 번에만(neko/walkLog takeWalkOffer)
    const offer = gameIdle
      ? pendingOffer(useMessageStore.getState().get(activeId), Date.now()) ?? (WALK_LOG_GATE.chatless ? await takeWalkOffer(Date.now(), OFFER_TTL_MS) : null)
      : null;
    offerTurnRef.current = offer;
    if (offer && files.length === 0 && repliesTo(offer, text)) {
      offerTurnRef.current = null;
      const word = text.trim();
      injectMessage("user", word);
      showWordChainResult(await wordChain.submitWord(word, wordChain.continueFrom(offer.word)));
      return;
    }

    // 게임 시작은 모델을 거치지 않는다.
    //
    // game.start 툴이 있는데도 작은 모델은 채팅으로 게임을 흉내내는 쪽으로 샜고,
    // 흉내낸 게임은 규칙부터 틀렸다("'강'으로 끝나는 단어를 대라" 같은 식으로).
    // 규칙은 코드가 아는데 모델의 판단을 끼워 넣을 이유가 없다.
    // "진행 중" 이 아니면 시작할 수 있다. 끝난 게임은 phase 가 "done" 으로 남는데,
    // 예전에는 "idle" 만 봐서 "끝말잇기 더 하자" 가 모델로 새어나갔다 — 그리고 모델은
    // 또 채팅으로 흉내냈다.
    const midGame =
      (game.phase !== "idle" && game.phase !== "done") ||
      (wordChain.phase !== "idle" && wordChain.phase !== "done");
    // 큰 모델은 말의 겉모양으로 가르지 않는다 — 하자는 건지 묻는 건지 스스로 보고 game.start 를 부른다.
    // 키워드 표는 작은 모델이 게임을 채팅으로 흉내내서 생긴 보조 바퀴다.
    if (!midGame && !isBigModel()) {
      const intent = detectGameIntent(text);
      if (intent) {
        injectMessage("user", text.trim());
        MINI_GAMES.find((g) => g.id === intent)?.launch();
        return;
      }
    }

    // 끝말잇기 게임 중: 한국어 단어 하나만 게임으로 처리, 그 외는 일반 채팅
    if (wordChain.phase === "user_turn") {
      const trimmed = text.trim();
      const isSingleWord = /^[가-힣]{2,10}$/.test(trimmed);

      if (isSingleWord) {
        injectMessage("user", trimmed);
        showWordChainResult(await wordChain.submitWord(trimmed));
      } else {
        injectMessage("user", trimmed);
        injectMessage("assistant", `끝말잇기 중이야! 한글 단어만 입력해줘 😺\n"${wordChain.lastChar}"${roParticle(wordChain.lastChar)} 시작하는 단어를 입력해봐!`);
      }
      return;
    }

    void pool.sendMessage(activeId, text, files, undefined, compactSummaries[activeId] || undefined);
  // game 은 이 콜백보다 아래에서 선언돼 의존성 배열에 못 넣는다(TDZ). 본문에서만 읽는다 —
  // wordChain 이 바뀔 때마다 콜백이 새로 만들어져 실제로 뒤처지는 창은 좁고, 뒤처져도
  // 최악이 "그림 게임 중에 끝말잇기가 시작됨" 정도다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markUserActivity, pool, activeId, wordChain, injectMessage, compactSummaries]);

  // 세션/activeId 영속화는 sessionStore 액션 안에서 처리한다(예전 useEffect 대체).

  // ── 다른 기기에서 온 메시지·요약·지움 ─────────────────────────────────────
  // 바뀐 세션은 캐시를 버리고, 열린 세션이면 다시 읽는다. 답을 쓰는 중인 세션은 건드리지 않는다
  useEffect(() => {
    const un = listen<SyncChanged>(SYNC_CHANGED, ({ payload }) => {
      const active = useSessionStore.getState().activeId;
      for (const id of payload.sessions) {
        if (useMessageStore.getState().messages[id]?.some((m) => m.isStreaming)) continue;
        loadedSessionsRef.current.delete(id);
        if (id === active) void loadSessionMessages(id, true);
        else setAllMessages((prev) => { const { [id]: _, ...rest } = prev; return rest; });
      }
    });
    return () => { un.then((f) => f()); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 폰 메모리 경고(lib.rs ios_memory_warning) ──────────────────────────────
  // 지금 보는 대화와 답을 쓰는 중인 대화만 남기고 다른 대화의 메시지를 메모리에서 뺀다(사용자 결정 2026-12-10, docs/neko-perf.md §5.5).
  // 원본은 DB 라 다시 열면 지금처럼 읽는다. 다른 기기에서 온 메시지도 DB 에 먼저 들어온다(위 SYNC_CHANGED)
  useEffect(() => {
    const un = listen("memory-warning", () => {
      for (const id of useMessageStore.getState().shed(useSessionStore.getState().activeId)) loadedSessionsRef.current.delete(id);
    });
    return () => { un.then((f) => f()); };
  }, []);

  // ── Load messages for active session on mount & on session switch ─────────
  useEffect(() => {
    void loadSessionMessages(activeId);
    setSummaryExpanded(false); // 세션 전환 시 요약 접힘
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // ── Auto-title: use first user message as session title ───────────────────
  useEffect(() => {
    const firstUser = activeMessages.find((m) => m.role === "user");
    if (!firstUser) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeId && s.title === "새 대화"
          ? { ...s, title: firstUser.content.slice(0, 24) }
          : s
      )
    );
  }, [activeMessages, activeId]);

  // ── New session ───────────────────────────────────────────────────────────
  function handleNew() {
    const session = makeSession();
    setSessions((prev) => [session, ...prev]);
    setAllMessages((prev) => ({ ...prev, [session.id]: makeInitialMessages() }));
    setActiveId(session.id);
    appEvents.emit("nekoHint", { kind: "newChat" });
  }

  // ── Delete session ────────────────────────────────────────────────────────
  function handleDelete(id: string) {
    // DB 에서 지운다(메시지·요약까지, 다른 기기에서도). 목록에서 빼는 것만으론 DB 를 안 지운다
    removeSession(id).catch(() => {});
    loadedSessionsRef.current.delete(id);
    localStorage.removeItem(`nekodesk_compact_${id}`);

    const remaining = sessions.filter((s) => s.id !== id);

    if (remaining.length === 0) {
      // Last session deleted → create a fresh replacement
      const fresh = makeSession();
      setSessions([fresh]);
      setAllMessages((prev) => {
        const { [id]: _, ...rest } = prev;
        return { ...rest, [fresh.id]: makeInitialMessages() };
      });
      setActiveId(fresh.id);
      return;
    }

    setSessions(remaining);
    setAllMessages((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (id === activeId) {
      setActiveId(remaining[0].id);
    }
  }

  // Init MCP servers on mount
  useEffect(() => { initMcpFromStorage(); }, []);
  // 앱이 앞으로 올 때 위치를 묻고 다른 기기의 동네를 받는다(지도·날씨, lib/here)
  // 폰은 앞에 올 때마다 위치를 물은 뒤 산책 길을 미리 정해 둔다(lib/walkPlan — 산책은 앱이 뒤에 있을 때 떠나는 일이 많다)
  useEffect(() => watchHere(IS_PHONE ? () => void prepareWalk() : undefined), []);
  // 맥 창 최소 높이: 위쪽 칸이 안 잘리는 높이 + 거실(lib/windowMin). 폰은 창이 화면이다
  useEffect(() => (IS_PHONE ? undefined : watchWindowMin()), []);
  // 네코의 큰 상태(깨어 있음·자는 중·산책·밥)를 맥·폰이 맞춘다: 가장 최근에 쓴 기기를 따른다(neko/presence)
  useEffect(() => watchPresence(), []);
  // 네코 자리(방·거실·마당)도 맥·폰이 맞춘다: 나중에 옮긴 쪽을 따른다(neko/place)
  useEffect(() => watchPlace(), []);
  // 저장해둔 "항상 허용" 규칙을 메모리에 올린다. 이게 없으면 첫 요청은
  // 이미 승인한 명령에도 확인 창이 뜬다.
  useEffect(() => { loadPermissionRules(); }, []);
  // 사용자가 ~/.nekodesk/skills/ 에 넣어둔 지식을 읽어둔다.
  useEffect(() => { reloadUserSkills(); }, []);

  // ⌃⇧N 빠른 질문 — 입력은 빠른 질문 창이 받고, 여기서 보낸다. 물을 때마다 새 대화를 연다 —
  // 예전엔 한 "빠른 질문" 대화에 쌓아서, 상관없는 앞 질문들이 맥락으로 따라붙었다.
  // 제목은 질문 앞부분이라 사이드바에서 서로 구별된다. 리스너는 한 번만 붙인다(useTauriEvent) — pool 은 렌더마다 새로 와서
  // deps 에 두면 렌더마다 다시 붙었고, 끊는 중인 리스너가 겹쳐 질문 하나에 대화가 여럿 생겼다
  useTauriEvent<QuickAskPayload>(QUICK_ASK_EVENT, ({ payload }) => {
    const { userText, displayText, task } = buildQuickPrompt(payload);
    const head = (displayText ?? userText).replace(/\s+/g, " ").trim().slice(0, 22);
    const session = { ...makeSession(), title: `⚡ ${head || "빠른 질문"}` };
    const quickId = session.id;
    // 갓 만든 대화라 DB 에 읽을 게 없다 — 전환하며 도는 불러오기가 보낸 질문과 엇갈리지 않게 건너뛴다.
    loadedSessionsRef.current.add(quickId);
    setSessions((prev) => [session, ...prev]);
    setAllMessages((prev) => ({ ...prev, [session.id]: makeInitialMessages() }));
    // 창을 열었을 때 답이 바로 보이게. 사용자는 지금 다른 앱에 있다.
    setActiveId(quickId);
    const files: AttachedFile[] = payload.image
      ? [{ name: "화면 캡처.jpg", content: "", dataUrl: payload.image, size: payload.image.length, type: "image/jpeg" }]
      : [];
    void pool.sendMessage(quickId, userText, files, displayText, undefined, undefined, task);
  });

  // 앱을 켜면 목록 맨 위 프로필(설정에서 꾹 눌러 끌어 정한다)로 연결한다. 로컬 모델이면
  // 서버를 띄우고, 외부 서버면 주소를 맞춘 뒤 살아 있는지 확인한다 — 꺼져 있다는 걸
  // 첫 질문을 던지고 나서야 알게 되면 늦다.
  useEffect(() => {
    const state = loadProfiles();
    const active = state.profiles[0];
    if (!active) return;
    if (state.activeId !== active.id) saveProfiles({ ...state, activeId: active.id });
    activateProfile(active)
      .then(async () => {
        // 관리형은 llama_start 가 즉시 죽었는지 이미 확인했다. 모델 로딩엔 수십 초가
        // 걸리므로 여기서 또 찔러보면 멀쩡한 서버를 죽었다고 오해한다.
        if (active.config) return;
        if ((await probe(profileUrl(active), 3000)) === null) {
          setConnectError(isClaudeProfile(active)
            ? `'${active.name}' 를 쓰려면 Claude API 키가 필요해. 메뉴 → 시스템 → 모델 프로필에서 넣어줘.`
            : `'${active.name}' 서버에 연결되지 않았어. 메뉴 → 시스템 → 모델 프로필에서 확인해줘.`);
        }
      })
      .catch((e) => setConnectError(String(e)));
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  // 설정을 닫을 때 연결 안내가 떠 있으면 다시 확인한다 — 설정에서 키를 넣었거나(폰은 기기 연결 코드로 키가 온다) 서버를 켰으면 안내를 거둔다.
  useEffect(() => {
    if (menuOpen || !connectError) return;
    const active = loadProfiles().profiles[0];
    if (active && !active.config) void probe(profileUrl(active), 3000).then((alive) => { if (alive !== null) setConnectError(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen]);
  // 닫혀도 퇴장 애니메이션이 끝날 때까지 붙여둔다.
  const [menuMounted, setMenuMounted] = useState(false);
  if (menuOpen && !menuMounted) setMenuMounted(true);
  // 설정 장이 보이는 곳: 묶음(일반·네코·시스템)과 시스템의 탭. 버거 메뉴·명령 팔레트·⌘, 가 같이 쓴다. ⌘, 는 마지막으로 본 곳으로 연다.
  // 폰은 장의 첫 쪽이 메뉴(group null)다 — 버거와 오른쪽 끝 밀기가 그 쪽으로 연다
  const [menuAt, setMenuAt] = useState<MenuAt>({ group: IS_PHONE ? null : "general", tab: "model" });
  const openMenu = useCallback((to: MenuPick | null, tab?: SystemTab) => {
    if (to === "gifts") { openNekoPanel("neko-gifts"); return; }
    if (to === "ledger") { openLedger(); return; }
    setMenuAt((at) => ({ group: to, tab: tab ?? at.tab }));
    setMenuOpen(true);
  }, []);
  // 선물함에서 가구를 놓으면 그 복셀 방에서 바로 자리를 잡는다(neko/room/openRooms). 설정이 방을 가리고 있으면 닫는다
  useEffect(() => serveRooms(() => setMenuOpen(false)), []);
  // 산책 기록을 열어 달라는 부탁(지도 버튼·명령 팔레트·대화 링크 — neko/walkLogOpen): 맥은 설정 장을 네코 묶음으로 연다. 그 안에서
  // SettingsModal 이 하위 페이지로 들어간다. 폰은 한 장이 따로 뜬다
  const walkAsk = useWalkLogPage((s) => s.ask);
  useEffect(() => { if (walkAsk && !IS_PHONE) openMenu("neko"); }, [walkAsk, openMenu]);
  const [gameSpeech, setGameSpeech] = useState<string | null>(null);
  const game = useDrawingGame(nekoGameEmotion, setGameSpeech, () => reward(10));

  useEffect(() => {
    if (game.phase !== "idle") {
      setSidebarW(400);
    } else {
      setSidebarW(DEFAULT_SIDEBAR_W);
    }
  }, [game.phase]);

  // ── Mini-game registry — 새 게임 추가 시 여기에만 항목 추가 ─────────────────
  const MINI_GAMES = [
    {
      id: "drawing",
      launch: () => { game.startSetup(); },
    },
    {
      id: "wordchain",
      launch: (requestId?: number) => {
        // 산책 선물로 꺼낸 첫 낱말이 대기 중이면(이번 차례 — handleSend) 새로 떠올리지 않고 그 낱말로 연다
        const offered = offerTurnRef.current;
        offerTurnRef.current = null;
        (offered ? Promise.resolve(wordChain.continueFrom(offered.word) && offered.word) : wordChain.startGame()).then((firstWord) => {
          // 에이전트 요청이면 첫 단어를 그쪽으로 돌려준다. 직접 시작이면 직접 메시지.
          const delivered = resolveWordchainFirstWord(requestId, firstWord);
          if (!delivered) {
            if (firstWord) {
              const next = firstWord[firstWord.length - 1];
              injectMessage("assistant", `끝말잇기 시작! 내가 먼저 할게. "${firstWord}" 😸\n"${next}"${roParticle(next)} 시작하는 단어를 입력해봐!`);
            } else {
              injectMessage("assistant", "앗, 단어를 못 떠올렸어. 다시 시작해줘!");
            }
          }
        });
      },
    },
  ] as const;

  function launchRandomGame() {
    if (game.phase !== "idle" || wordChain.phase !== "idle") return;
    const pick = MINI_GAMES[Math.floor(Math.random() * MINI_GAMES.length)];
    pick.launch();
  }

  // 타이머가 끝나면 네코가 말풍선으로 알린다(소리 나는 macOS 알림은 카드가 띄운다).
  useEffect(() => {
    return appEvents.on("timerDone", (text) => {
      setGameSpeech(text);
      nekoGameEmotion("happy", 6000);
      // 그사이 그림 게임이 말풍선을 바꿨으면 그건 지우지 않는다.
      setTimeout(() => setGameSpeech((cur) => (cur === text ? null : cur)), 6000);
    });
  }, [nekoGameEmotion]);

  // game.start 도구 이벤트 처리 (MINI_GAMES 정의 이후에 위치)
  useEffect(() => {
    return appEvents.on("startGame", (payload) => {
      if (payload.type === "wordchain") {
        MINI_GAMES[1].launch(payload.requestId);
      } else {
        MINI_GAMES[0].launch();
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 산책 ──────────────────────────────────────────────────────────────────
  // 오래 자리를 비우면 네코가 동네를 한 바퀴 돌고 와서 본 것을 들려준다(큰 모델에서만 — isBigModel).
  // 경로는 떠날 때 다 정해 저장한다 — 자리는 시각만으로 나와서 껐다 켜도 이어 걷는다(lib/walk).
  const [walk, setWalk] = useState<Walk | null>(null);
  const [away, setAway] = useState(false);
  // 기기들이 같이 보는 마지막 산책(동기화). 다른 기기가 나가 있으면 여기 네코도 자리에 없고, 이 기기는 안 나간다
  const [shared, setShared] = useState<SharedWalk | null>(null);
  const [elsewhere, setElsewhere] = useState(false);
  // 다른 기기가 나간 산책의 길(neko_walk_view). 그 기기가 나가고 서둘러 오고 돌아올 때마다 적는다
  const [viewWalk, setViewWalk] = useState<Walk | null>(null);
  useEffect(() => {
    const read = () => void syncApi.walkShared().then(setShared).catch(() => {});
    const readView = () => void settingsApi.get(WALK_VIEW_KEY).then((raw) => {
      try { const w = raw ? (JSON.parse(raw) as Walk) : null; setViewWalk(w?.path?.length ? w : null); } catch { /* 깨진 값 */ }
    }).catch(() => {});
    read();
    readView();
    return appEvents.on("syncChanged", ({ colls }) => {
      if (colls.includes("walk")) read();
      if (colls.includes("setting")) readView();
    });
  }, []);
  useEffect(() => {
    const on = walkingElsewhere(shared, Date.now());
    setElsewhere(on);
    if (!on || !shared) return;
    const id = window.setTimeout(() => setElsewhere(false), shared.end - Date.now());
    return () => window.clearTimeout(id);
  }, [shared]);
  /** 자리에 없다: 이 기기가 산책 중이거나 다른 기기에서 산책 중 */
  const gone = away || elsewhere;
  /** 화면에서도 없다: 나갈 때는 고양이 문으로 다 나간 뒤부터 */
  const outside = useWalkDoor(gone, away && walk ? walkStart(walk) : shared?.start ?? null);
  /**
   * 지도에 그릴 산책: 이 기기가 걷는 중이면 그것, 다른 기기가 걷는 중이면 그 기기가 적어 둔 길(아직 안 왔으면 없음),
   * 아니면 둘 중 늦게 나간 것(지난 산책 지도). 다른 기기의 산책은 그리기만 한다.
   */
  const otherWalk = viewWalk && (!walk || walkStart(viewWalk) > walkStart(walk) + 1000) ? viewWalk : null;
  const shownWalk = away ? walk : elsewhere ? (otherWalk && shared && Math.abs(walkStart(otherWalk) - shared.start) < 2000 ? otherWalk : null) : (otherWalk ?? walk);
  // 모니터 화면 자리면 화면 창을 띄운다(산책 중엔 숨긴다)
  useNekoScreen(outside, !!walk?.music);
  const brainRef = useRef<WalkBrain | null>(null);
  // 쉬는지는 네코 감독의 '앱을 쓰는 중'(useNekoApp.lastActiveAt: 입력·클릭·스크롤·밥·놀이)으로 본다.
  // 감독이 재우는 때(SLEEPY_MS)부터 졸고, 다시 쓰면 깬다. 산책 중엔 부를 때(callHome)만 서둘러 온다(neko/walkWatch).
  // 구독으로 봐서 App 은 졸기 시작·깰 때만 다시 그린다.
  const [idle, setIdle] = useState(false);
  const hurryHomeRef = useRef(() => {});
  useEffect(() => watchWalkIdle({
    sleepyMs: SLEEPY_MS,
    onIdle: (on) => {
      // 네코의 마음(docs/neko-mind.md §6.2·6.3): 졸기 시작하면 돌아올 사용자에게 건넬 말과 요즘 기울기를 생각해 두고(2시간에 한 번),
      // 깨면 말풍선으로
      if (on) void restThink({ greet: true }).catch(() => {});
      else void takeGreeting().then((t) => { if (t) { appEvents.emit("nekoSays", t); void nekoWrites(); } }).catch(() => {});
      setIdle(on);
    },
    onCall: () => hurryHomeRef.current(),
  }), []);

  const saveWalk = useCallback((w: Walk) => {
    setWalk(w);
    const raw = JSON.stringify(w);
    settingsApi.set(WALK_KEY, raw).catch(() => {});
    // 다른 기기가 이 산책을 지도에 그리게(neko_walk_view, 동기화되는 설정 — 암호화돼 올라간다). 다른 기기는 그리기만 하고
    // 일지는 이 기기만 쓴다(WALK_KEY 는 이 기기에만)
    settingsApi.set(WALK_VIEW_KEY, raw).catch(() => {});
  }, []);

  // 산책 중에 껐다 켰으면 이어 걷는다. 머리(조사하던 것)는 사라졌으니 새로 붙인다.
  useEffect(() => {
    settingsApi.get(WALK_KEY).then((raw) => {
      const w = raw ? (JSON.parse(raw) as Walk) : null;
      if (!w?.path?.length) return;
      setWalk(w);
      if (w.done) return;
      brainRef.current = startWalkBrain({ places: w.places, here: w.home });
      setAway(Date.now() < walkEnd(w));
    }).catch(() => {});
  }, []);

  // 산책이 출발 전 네코 상태를 가지고 나간다(walk.ts WalkBefore). 졸 땐 활동이 없으니 마지막으로 한 활동을 기억해 둔다
  const nekoCtrl = useNekoController();
  // 꿈(0.1.25): 길게 깊이 잘 때 하루 한두 번 — 무엇을 꿀지는 네코의 마음이 고른다(neko/dream). 산책 중엔 안 꾼다
  const awayRef = useRef(away);
  awayRef.current = away;
  useEffect(() => (nekoCtrl ? watchDreams(nekoCtrl, () => awayRef.current) : undefined), [nekoCtrl]);
  const lastActRef = useRef<string | null>(null);
  useEffect(() => nekoCtrl?.on("activity", (a) => { if (a) lastActRef.current = a; }), [nekoCtrl]);
  const beforeWalk = async (): Promise<WalkBefore> => {
    const music = useNekoApp.getState().outside.music || nekoCtrl?.side === "music" || nekoCtrl?.activity === "music";
    // 곡 제목은 느낌 한 줄로만 바뀌어 쓰인다(검색·보고엔 안 들어간다). osascript 를 띄우니 출발할 때 한 번만
    const track = music ? await invoke<{ title: string; artist: string } | null>("ambient_track").catch(() => null) : null;
    return { activity: nekoCtrl?.activity ?? lastActRef.current, music, track, sleepy: idle, hunger: displayHunger, play: rpgState.play, at: Date.now() };
  };

  // 나갔으면 "출발", 아니면 왜 안 나갔는지 — 개발 빌드 '개발자' 칸의 '바로 보내기' 옆에 그대로 보여 준다.
  const departRef = useRef(async (): Promise<string> => "");
  /** 위치·길을 찾는 중(15초까지) — 그사이 또 불러도 한 번만 나간다 */
  const departingRef = useRef(false);
  const depart = async (): Promise<string> => {
    const midGame =
      (game.phase !== "idle" && game.phase !== "done") ||
      (wordChain.phase !== "idle" && wordChain.phase !== "done");
    if (away) return "이미 산책 중";
    if (elsewhere) return "다른 기기에서 산책 중";
    if (midGame) return "게임 중";
    // 밥 먹는 중(대화 요약·쉴 때 기억 정리): 다 먹고 나서 나간다(아래 효과가 feeding 이 풀리면 다시 잰다)
    if (useNekoApp.getState().feeding) return "밥 먹는 중";
    if (!isBigModel()) return "큰 모델이 아님";
    // 산책은 네코가 스스로 나가는 일이다 — 월 지출 한도 멈춤·예산 85% 에서 새로 나가지 않는다(나간 산책은 끝까지 간다)
    const blocked = isClaudeActive() ? autoBlockReason() : null;
    if (blocked) return blocked;
    if (walk && !walk.done) return "지난 산책 보고를 기다리는 중";
    // 낮 7–21시·오늘 남은 횟수(맥·폰 합쳐서)·지난 산책 끝나고 1시간(lib/walk walkGate)
    const gate = await walkGateNow();
    if (!gate.ok) return gate.why;
    const before = await beforeWalk(); // 나가기 전 상태(위치를 묻는 사이 바뀌지 않게 먼저)
    // 집·근처 장소·걷기 길(lib/walkPlan): 폰은 앱이 앞에 있을 때 미리 정해 둔 길을 쓴다. 장소가 없으면 집 둘레를 길로 잇고,
    // 그것도 못 하면 대체 경로(동심원 위)
    const { home, plan: way } = await planWalk();
    const legs = way.legs;
    // 위치·길을 묻는 사이(위치만 15초까지 걸린다) 할 일이 생겼으면(답·밥·게임·네코가 고른 활동) 나가지 않는다
    if (nekoBusy()) return "위치·길을 찾는 사이 할 일이 생김";
    const route = legs ?? fallbackLegs();
    const dwell = route.slice(1).map(() => (2 + Math.random() * 3) * 60_000);
    const w: Walk = { home, onMap: !!legs, places: legs ? way.stops : way.found, path: buildPath(route, Date.now(), WALK_MS, dwell), ...(before.music ? { music: true as const } : {}) };
    // 나가기 직전에 서버에 선점한다: 다른 기기가 방금 나갔으면 이 기기는 안 나간다(동기화를 안 쓰거나 오프라인이면 혼자 나간다)
    const claim = await syncApi.walkClaim(walkStart(w), walkEnd(w)).catch(() => null);
    if (claim?.walk) setShared(claim.walk);
    if (claim && !claim.ok) return "다른 기기가 먼저 나감";
    saveWalk(w);
    setAway(true);
    brainRef.current = startWalkBrain({ places: w.places, here: home, before });
    return !legs ? "출발(지도 없이 대체 경로)" : way.how === "둘레 길" ? "출발(집 둘레 길)" : "출발";
  };
  departRef.current = async () => {
    if (departingRef.current) return "출발 준비 중";
    departingRef.current = true;
    try { return await depart(); } finally { departingRef.current = false; }
  };

  /** 오늘 나간 산책(산책 기록 — 다른 기기 것 포함 — 과 이 기기·같이 보는 산책)으로 지금 나갈 수 있는지 잰다 */
  const walkGateNow = async () => {
    const starts = [...(await listWalkLog()).map((r) => r.start), ...(walk ? [walkStart(walk)] : []), ...(shared ? [shared.start] : [])];
    return walkGate({ now: Date.now(), lastWalk: lastWalkWith(lastWalkOf(walk), shared), starts });
  };
  // 감독이 깨어 있고 할 게 없을 때 묻는다(lib/walk walkWish): 나갈 수 있으면 남은 횟수·남은 낮으로 잰 확률로 산책을 고르고 출발을 건다
  const wishRef = useRef(async (): Promise<boolean> => false);
  wishRef.current = async () => {
    if (away || elsewhere || eating || (walk && !walk.done) || !isBigModel() || (isClaudeActive() && autoBlockReason())) return false;
    const gate = await walkGateNow();
    if (!gate.ok || Math.random() >= gate.chance) return false;
    void departRef.current();
    return true;
  };
  useEffect(() => {
    walkWish.ask = () => wishRef.current();
    return () => { walkWish.ask = null; };
  }, []);

  // 개발 빌드에서만: 설정 › 고양이 › 개발자 '산책 바로 보내기' — 안 그러면 확인에 15–45분 걸린다
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    useDevTools.setState({ walk: () => departRef.current() });
    return () => useDevTools.setState({ walk: null });
  }, []);

  const eating = useNekoApp((s) => !!s.feeding);
  const napping = useNekoApp((s) => !!s.nap); // 앞에 있어도 자는 낮잠(director/rhythm)
  // 이 기기의 큰 상태. 이 기기가 가장 최근에 쓰였으면 다른 기기가 따른다(바뀔 때만 적는다)
  useEffect(() => { reportBigState(away ? "walk" : eating ? "eat" : idle || napping ? "sleep" : "awake"); }, [away, eating, idle, napping]);
  // 자리에 없다(gone)는 것을 네코가 제 상태를 말할 때도 쓰게 알린다(neko.self·neko.act·neko.look — 화면과 같은 조건)
  useEffect(() => { setGone(gone); }, [gone]);

  // 산책 중에 사용자가 부르면(채팅 보내기 — 0.1.24 부터 이것뿐) 남은 길을 버리고 1–2분 안에 곧장 온다.
  // 머리도 그때까지 알아낸 것으로 정리한다. 다른 기기에서 나간 산책은 이 기기에 away 가 없어 그대로 둔다.
  const hurryingRef = useRef(false);
  hurryHomeRef.current = () => {
    // 이미 2분 안에 오는 중이면(서두르는 중 포함) 그대로 둔다 — 채팅을 보낼 때마다 불린다.
    if (!away || !walk || hurryingRef.current || walkEnd(walk) - Date.now() <= 2 * 60_000) return;
    hurryingRef.current = true;
    brainRef.current?.abort();
    const w = walk;
    const home = w.onMap ? w.home : null;
    // 길 찾기가 금방 답하면 길로, 아니면 직선으로.
    const quick = home
      ? Promise.race([
          mapApi
            .walkRoute({ from: toLatLon(home, positionAt(w.path, Date.now())), to: [home.lat, home.lon] })
            .then((r) => r.map(([lat, lon]) => toMeters(home, lat, lon))),
          new Promise<undefined>((resolve) => setTimeout(resolve, 3000)),
        ]).catch(() => undefined)
      : Promise.resolve(undefined);
    void quick.then((route) => {
      const sooner = { ...w, path: hurryHome(w.path, Date.now(), route) };
      saveWalk(sooner);
      void syncApi.walkEnd(walkStart(sooner), walkEnd(sooner)).catch(() => {}); // 다른 기기도 일찍 돌아온 줄 알게
      hurryingRef.current = false;
    });
  };

  // 다녀오면 산책 일지를 지금 대화에 남긴다. prompt 는 이 대화에서만 쓰는 단기기억이라
  // 답 칸의 prompt 로 넣는다(buildHistory) — 사용자 말로 넣으면 시킨 일로 읽힌다.
  const arrivingRef = useRef<Walk | null>(null);
  useEffect(() => {
    // 보고를 기다리는 중에 다시 걸면 일지가 두 번 붙는다.
    if (!walk || walk.done || arrivingRef.current === walk) return;
    const w = walk;
    const id = window.setTimeout(async () => {
      arrivingRef.current = w;
      setAway(false);
      useNekoNeeds.getState().walked(); // 숨은 게이지: 호기심 가득, 조금 꼬질·지침
      void restThink({ greet: false }).catch(() => {}); // 다녀와서 요즘 기울기(2시간에 한 번, docs/neko-mind.md §6.3)
      const brain = brainRef.current ?? startWalkBrain({ places: w.places, here: w.home });
      brainRef.current = null;
      const report = await nekoWrites(brain.result); // 일지를 쓰는 동안 타이핑(0.1.28)
      const sid = useSessionStore.getState().activeId;
      // 대화에 붙일 것(neko/walkLog walkChat): 스위치(WALK_LOG_GATE.chatless)가 꺼져 있으면 지금처럼 일지 전부. 켜면 대화엔 아무것도 안 붙이고
      // 네코의 한 마디와 놀이 선물을 말풍선으로(사용자 2026-12-06) — 일지는 산책 기록에만
      const chat = walkChat(report);
      if (WALK_LOG_GATE.chatless) appEvents.emit("nekoSays", walkBubble({ back: report.back }));
      if (chat) {
        const prompt = chat.prompt || undefined;
        // 만든 프로그램이면 그 선물 id — 일지 글의 링크가 맥에서 실행 창을 연다(neko/ProgramLink)
        const program = report.program?.id;
        useMessageStore.getState().patch(sid, (prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "assistant", content: chat.content, prompt, time: clock(), steps: [], isStreaming: false, byApp: WALK_LOG, ...(program ? { program } : {}) },
        ]);
        conversationApi.save(sid, "assistant", chat.content, undefined, serializeMeta({ prompt, program, byApp: WALK_LOG })).then(relistSessions).catch(() => {});
      }
      saveWalk({ ...w, done: true, pin: report.gift?.place });
      // 산책 기록에도 쌓는다(neko/walkLog — 맥·폰이 같이 본다). 대화에서 일지를 빼는 것은 기록 페이지와 같이(WALK_LOG_GATE)
      // 알게 된 것은 그 주제의 지식 노트로도(agent/knowledge-grow — 풀려던 궁금한 것은 목록에서 빠진다)
      const rec = walkRecord(w, report.record, report.gift);
      void addWalkRecord(rec).then(() => growFromWalk(rec, report.know)).catch(() => {});
      void syncApi.walkEnd(walkStart(w), walkEnd(w)).catch(() => {});
      playAction();
      nekoGameEmotion("happy", 5000); // 감독의 게임 층: 행복 + 꼬리 떨기
    }, Math.max(0, walkEnd(w) - Date.now()));
    return () => window.clearTimeout(id);
  }, [walk, saveWalk, playAction, nekoGameEmotion]);

  /**
   * 입력창(과 확인 배너)은 메시지 위에 떠서 뒤를 흐리게 비춘다. 줄바꿈·첨부로 높이가
   * 바뀌므로 재서 `--dock-h` 로 넘긴다 — 메시지 아래 여백과 스크롤 버튼 위치가 쓴다.
   */
  const dockRef = useCallback((dock: HTMLDivElement | null) => {
    const main = dock?.parentElement;
    if (!dock || !main) return;
    const ro = new ResizeObserver(() => main.style.setProperty("--dock-h", `${dock.offsetHeight}px`));
    ro.observe(dock);
    return () => ro.disconnect();
  }, []);
  const { isDark, pref: themePref, cycle: cycleTheme } = useTheme();
  // 네코 감독(설계 docs/neko-p2-director.md): 세션 상태·앱 상황 → 계획 → 스케줄러 → 엔진. 자리는 NekoSlot 두 곳 중 설정에 맞는 곳
  useNekoDirector({ activeId, isDark, needs: { hunger: displayHunger, play: rpgState.play }, onPet: handlePet, onWandBite: () => reward(5) }); // 낚싯대를 한 번 물 때 놀이 +5(사용자, 0.1.33)
  useZoom();
  const activeSession = sessions.find((s) => s.id === activeId);

  // ── Panel visibility & resize ─────────────────────────────────────────────
  const {
    sidebarVisible,
    rightPanelVisible,
    setRightPanelVisible,
    setSidebarW,
    isDragging,
    startDrag,
    appStyle,
  } = useLayout();

  // 폰: 대화 목록(사이드바)은 제목을 눌러 여닫는 덮개다. 대화를 고르면 닫힌다.
  useEffect(() => { if (IS_PHONE) drawer.set(false); }, [activeId]);
  // 폰: 왼쪽 끝에서 밀면 대화 목록, 오른쪽 끝에서 밀면 설정. 장이 손가락을 따라 움직이고 놓을 때 정해진다(lib/phone.ts).
  // 폰: 설정을 열면 키보드를 내린다(키보드가 떠 있으면 설정의 아래쪽이 가리고, 대화 목록 손짓도 막혀 있다)
  useEffect(() => { if (IS_PHONE && menuOpen) dismissKeyboard(); }, [menuOpen]);
  // 폰: 지우기 전에 묻는 대화(id)
  const [askDelete, setAskDelete] = useState<string | null>(null);
  // 폰의 오른쪽 끝 밀기: 메뉴 쪽으로 연다(닫는 것은 그대로)
  const setSheet = useCallback((open: boolean) => {
    if (open && !menuOpenRef.current) setMenuAt((at) => ({ ...at, group: null }));
    setMenuOpen(open);
  }, []);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const panelsRef = useRef<Panels>({ sheetOpen: false, setSheet });
  panelsRef.current = { sheetOpen: menuOpen, setSheet };
  useEffect(() => (IS_PHONE ? bindPanels(() => panelsRef.current) : undefined), []);

  // 예전 버전이 화면 저장소에 남긴 API 키를 키체인으로 옮긴다(한 번이면 끝).
  useEffect(() => {
    migrateLegacySecrets().catch(console.warn);
    // 뉴스 도구는 사이트 주소·토큰이 있을 때만 보인다(isNewsReady). 토큰 값은 안 오고 넣어 뒀는지만
    void refreshNews();
  }, []);

  // 채팅 위 오로라 빛 다섯 덩이. 캡처 막 가장자리 빛과 같은 방식으로 정한다(lib/aurora.ts): 색은 포인트
  // 색에서 채도·색상을 자리마다 부드럽게 바꾸고, 일렁이는 빠르기·박자도 자리를 따라 물결치듯 달라
  // 이웃끼리는 비슷하고 띠 전체로는 들쭉날쭉하다. 켤 때마다 새로 정한다. CSS 는 .chat-aurora__lobe.
  const auroraSpec = useMemo(() => {
    const tint = auroraTints();
    const pace = wave();
    const lag = wave();
    return AURORA_AT.map(([x, y]) => ({ x, y, ...tint(x), dur: 3.6 + pace(x) * 3.6, lag: lag(x), swell: 1.15 + lag(x) * 0.2 }));
  }, []);
  const auroraLobes = useMemo(() => auroraSpec.map(({ x, y, chroma, hue, dur, lag, swell }) => ({
    "--x": x,
    "--y": y,
    "--k": chroma,
    "--h": hue,
    "--dur": `${dur.toFixed(2)}s`,
    // 음수로 줘서 처음부터 제각각 다른 박자에 있다.
    "--delay": `${(-lag * dur).toFixed(2)}s`,
    "--swell": swell.toFixed(2),
  } as React.CSSProperties)), [auroraSpec]);
  // 폰은 멈춘 띠(사용자 결정 2026-12-10, 폰 발열): 같은 덩이를 일렁임의 가운데 모습으로 한 장에 구워 배경으로 깐다(lib/aurora auroraStill).
  // 덩이도 CSS 흐림·마스크도 없다 — 한 번만 그려진다. 포인트 색이 바뀌면 다시 굽는다
  const accent = useSyncExternalStore(onAccentChange, accentNow);
  const auroraStillStyle = useMemo(() => {
    const svg = IS_PHONE ? auroraStill(auroraSpec, accent) : "";
    return svg ? ({ "--aurora-still": `url("data:image/svg+xml,${encodeURIComponent(svg)}")` } as React.CSSProperties) : undefined;
  }, [auroraSpec, accent]);

  // ── ⌘K 커맨드 팔레트 · ⌘N 새 대화 · ⌘, 설정 ─────────────────────────────────
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (k === "n") {
        e.preventDefault();
        handleNew();
      } else if (e.key === ",") {
        // ⌘, : 설정(macOS 앱 관례). 열려 있으면 닫는다
        e.preventDefault();
        setMenuOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ESC: 설정 창이 열려 있으면 닫고, 아니면 일하는 중인 네코를 멈춘다.
  // 명령 팔레트처럼 ESC 를 직접 처리하는 곳은 preventDefault 를 하므로 여기서 건너뛴다.
  // 한글 조합 중의 ESC 는 조합 취소라 건드리지 않는다.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (menuOpen) {
        e.preventDefault();
        setMenuOpen(false);
      } else if (isRunning) {
        e.preventDefault();
        pool.stop(activeId);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, isRunning, activeId, pool]);

  const paletteName = useSettingsStore(nekoNameOf); // 메뉴의 '네코' 줄 이름 = 고양이 이름
  const paletteCommands = useMemo<Command[]>(() => {
    const base: Command[] = [
      { id: "new", icon: SquarePen, label: "새 대화", hint: "⌘N", keywords: "new chat 새대화", run: handleNew },
      // 설정은 묶음별로(docs/neko-menu.md §2.3). 옮긴 칸을 이름으로 찾으면 그 칸이 든 묶음이 나온다
      { id: "menu-general", icon: SlidersHorizontal, label: "일반", keywords: "settings 설정 환경설정 테마 포인트 색상 사용자 프로필 날씨 위치 오래된 대화 지우기", run: () => openMenu("general") },
      { id: "menu-neko", icon: Cat, label: paletteName, keywords: "settings 설정 네코 프로필 이름 성격 꾸미기 자리 방 거실 마당 벽지 하루 마무리 일기 기억 생각 머릿속", run: () => openMenu("neko") },
      { id: "menu-walks", icon: MapIcon, label: "산책 기록", keywords: "walk 산책 기록 지도 일지 다녀온 곳 알아온 것", run: () => void openWalkLog() },
      { id: "menu-gifts", icon: Gift, label: "선물함", keywords: "gift 선물 가구 실험", run: () => openMenu("gifts") },
      // 가계부(docs/neko-ledger.md §7·§9): 맥은 창, 폰은 한 장. 메뉴의 '가계부' 줄·가계부 도구 단계 칸도 같은 곳을 연다
      { id: "ledger", icon: Receipt, label: "가계부", keywords: "ledger 가계부 지출 수입 예산 고정지출 분류 돈", run: openLedger },
      { id: "menu-model", icon: Cpu, label: "시스템 › 모델", keywords: "settings 설정 시스템 모델 프로필 claude 최대 응답 토큰 도구 사용 방식 자동 요약", run: () => openMenu("system", "model") },
      { id: "menu-tools", icon: Wrench, label: "시스템 › 도구", keywords: "settings 설정 시스템 도구 mcp 서버 항상 허용한 작업 실행 이력", run: () => openMenu("system", "tools") },
      { id: "menu-connect", icon: Plug, label: "시스템 › 연동", keywords: "settings 설정 시스템 연동 이미지 생성 brave 검색 뉴스 캘린더 동기화", run: () => openMenu("system", "connect") },
      { id: "menu-perm", icon: ShieldCheck, label: "시스템 › 권한·업데이트", keywords: "settings 설정 시스템 권한 손쉬운 사용 디스크 화면 녹화 위치 업데이트 새 버전", run: () => openMenu("system", "perm") },
      {
        id: "theme",
        icon: { light: Sun, dark: Moon, system: Monitor }[themePref],
        label: `테마: ${THEME_LABEL[themePref]} → ${THEME_LABEL[THEME_NEXT[themePref]]}`,
        keywords: "theme dark light system 테마 다크 라이트 시스템",
        run: cycleTheme,
      },
      {
        id: "rightpanel",
        icon: PanelRight,
        label: rightPanelVisible ? "오른쪽 패널 숨기기" : "오른쪽 패널 보기",
        keywords: "panel 패널 오른쪽 할 일 캘린더 메모 고양이",
        run: () => setRightPanelVisible((v) => !v),
      },
      { id: "delete", icon: Trash2, label: "현재 대화 삭제", keywords: "delete 삭제 지우기", run: () => setAskDelete(activeId) },
    ];
    const go: Command[] = sessions
      .filter((s) => s.id !== activeId)
      .slice(0, 20)
      .map((s) => ({
        id: `go-${s.id}`,
        icon: MessageSquare,
        label: `이동: ${s.title}`,
        hint: s.date,
        keywords: `session 세션 이동 ${s.title}`,
        run: () => setActiveId(s.id),
      }));
    return [...base, ...go];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themePref, rightPanelVisible, sessions, activeId, paletteName]);

  return (
    <div className={`app${isDragging ? " app--resizing" : ""}`} style={appStyle}>
      <BootSplash />
      <TitleBar
        sessionTitle={activeSession?.title ?? ""}
        onMenu={openMenu}
        themePref={themePref}
        onThemeToggle={cycleTheme}
        rightPanelVisible={rightPanelVisible}
        onToggleRightPanel={() => setRightPanelVisible((v) => !v)}
        onSessions={IS_PHONE ? drawer.toggle : undefined}
        busyElsewhere={IS_PHONE && runningElsewhere(sessions.map((s) => s.id), activeId, pool.isRunning)}
      />
      {menuMounted && (
        <MenuModal
          onClose={() => setMenuOpen(false)}
          isDark={isDark}
          at={menuAt}
          onAt={setMenuAt}
          onGifts={() => openNekoPanel("neko-gifts")}
          leaving={!menuOpen}
          onClosed={() => setMenuMounted(false)}
        />
      )}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={paletteCommands}
      />
      {!IS_PHONE && <UpdatePrompt />}
      {/* 지우기 전에 묻는다(맥·폰 같이, 0.1.33): 지운 대화는 서버에서도 못 되돌린다. 처음 초점은 취소(Radix 기본) — Enter 가 바로 지우지 않는다 */}
      <AlertDialog.Root open={!!askDelete} onOpenChange={(open) => { if (!open) setAskDelete(null); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="update-overlay">
            <AlertDialog.Content className="update-dialog">
              <AlertDialog.Title className="update-dialog__title">이 대화를 지울까요?</AlertDialog.Title>
              <AlertDialog.Description className="update-dialog__sub">
                "{sessions.find((s) => s.id === askDelete)?.title ?? ""}" 대화가 다른 기기에서도 지워집니다.
              </AlertDialog.Description>
              <div className="update-dialog__actions">
                <AlertDialog.Cancel className="update-dialog__btn">취소</AlertDialog.Cancel>
                <AlertDialog.Action className="update-dialog__btn update-dialog__btn--danger" onClick={() => { if (askDelete) handleDelete(askDelete); }}>
                  지우기
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Overlay>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      {IS_PHONE && <PairLinkPrompt />}
      {IS_PHONE && <PhonePanel />}
      {IS_PHONE && <PhoneViewer />}

      {IS_PHONE && <div className="drawer-scrim" onClick={() => drawer.set(false)} aria-hidden="true" />}
      <ErrorBoundary label="사이드바">
      <Sidebar
        onNew={handleNew}
        // 지우기 전에 묻는다(맥·폰 같이 — 사용자가 맥에서 실수로 바로 지웠다). 명령 팔레트 "현재 대화 삭제"도 같은 창
        onDelete={setAskDelete}
        isRunning={pool.isRunning}
        gameSpeech={gameSpeech}
        rpg={{
          dayCount,
          hunger: displayHunger,
          play: rpgState.play,
          canFeed,
          feedCountToday: rpgState.feedCountToday,
          isCompacting,
          onFeed: () => { void handleFeed(); },
          onPlay: () => { useNekoApp.getState().play(); launchRandomGame(); }, // 털실·나비 6초 → 게임이 이어받음
          onPet: handlePet,
        }}
        onResizeStart={sidebarVisible ? (e) => startDrag("sidebar", e) : undefined}
        isResizing={isDragging === "sidebar"}
        contextTokens={promptTokens}
        modelContextLength={modelContextLength}
        gameMode={game.phase !== "idle" ? game : null}
        away={outside}
        walk={shownWalk}
        isDark={isDark}
      />
      </ErrorBoundary>

      <main className="main">

        <div className="chat-area">
          {/* 위에서 비껴 드는 빛. reactbits 의 LightRays 를 WebGL 없이 옮긴 것. */}
          <div className="chat-aurora" aria-hidden="true" style={auroraStillStyle}>
            {!IS_PHONE && auroraLobes.map((style, i) => (
              <div key={i} className="chat-aurora__lobe" style={style} />
            ))}
          </div>
          {/* 안내는 채팅 칸 위에 떠 있고, 오로라가 그 위에 비친다. 흐름에 두면 채팅 칸이 밀려 오로라도 같이 내려갔다. */}
          <div className="chat-banners">
            {/* 띠는 생기고 없어질 때 높이째 열리고 닫힌다(FoldSlot) — 채팅·입력창이 툭 밀리지 않게 */}
            <FoldSlot value={connectError}>
              {(m) => <ErrorBanner message={m} onDismiss={() => setConnectError(null)} />}
            </FoldSlot>

            <FoldSlot value={error}>
              {(m) => <ErrorBanner message={m} onDismiss={() => pool.clearError(activeId)} />}
            </FoldSlot>

            <FoldSlot value={wordChain.phase !== "idle"}>
              {() => (
              <div className="wordchain-banner">
                <span className="wordchain-banner__status">
                  {wordChain.phase === "user_turn"
                    ? `끝말잇기 — "${wordChain.lastChar}"로 시작하는 단어를 입력하세요`
                    : wordChain.phase === "cat_turn"
                    ? `${josa(nekoName, "이/가")} 생각 중...`
                    : "게임 종료"}
                </span>
                <span className="wordchain-banner__turns">{wordChain.turnCount}턴</span>
                {wordChain.phase === "user_turn" && (
                  <button
                    className="wordchain-banner__dispute"
                    onClick={() => {
                      void pool.sendMessage(activeId, wordChain.disputeContext(), [], "이의 제기!", undefined, "game.judge");
                    }}
                    title="방금 나온 단어 검증 요청"
                  >이의 제기</button>
                )}
                <button className="wordchain-banner__close" onClick={() => { wordChain.reset(); }}>✕</button>
              </div>
              )}
            </FoldSlot>
          </div>
          {compactSummaries[activeId] && (
            <CompactSummaryBar
              summary={compactSummaries[activeId]}
              expanded={summaryExpanded}
              onToggle={() => setSummaryExpanded((v) => !v)}
            />
          )}

          <ErrorBoundary label="채팅">
            {/* 폰 가로 화면 동안은 내려놓는다(lib/standby) — 그림이 든 말풍선까지 쥐고 있지 않게. 돌아오면 보던 자리로 */}
            {!standby && (
              <ChatMessages
                key={activeId}
                keepId={activeId}
                messages={activeMessages}
                isRunning={isRunning}
                onPickSuggestion={(text) => handleSend(text, [])}
              />
            )}
          </ErrorBoundary>

        </div>

        <div className="chat-dock" ref={dockRef}>
          {/* 지금 세션이 기다리는 확인·되묻기만(세션마다 따로 든다 — 다른 세션 것은 그 세션으로 가면 보인다) */}
          <FoldSlot value={pendingConfirm}>{(c) => <ConfirmBanner confirm={c} onResolve={(d) => pool.confirmResolve(activeId, d)} />}</FoldSlot>

          <FoldSlot value={pendingClarify}>{(c) => <ClarifyBanner clarify={c} onAnswer={(a) => pool.clarifyResolve(activeId, a)} />}</FoldSlot>

          <Composer
            onSend={handleSend}
            onStop={() => pool.stop(activeId)}
            onActivity={markUserActivity}
            isRunning={isRunning}
            locked={wordChain.phase === "cat_turn"}
            queued={pool.queued(activeId)}
            onCancelQueued={(id) => pool.cancelQueued(activeId, id)}
            history={userHistory}
          />
        </div>
      </main>

      {/* 폰은 오른쪽 패널(할 일·일정·뽀모도로·메모·보관함)을 보이지 않는다 — 가려 둔 채 그리지도 않는다 */}
      {!IS_PHONE && (
        <ErrorBoundary label="패널">
          <RightPanel
            onResizeStart={rightPanelVisible ? (e) => startDrag("right", e) : undefined}
            isResizing={isDragging === "right"}
          />
        </ErrorBoundary>
      )}

      {/* '채팅 바 아래' 네코 자리: 창 맨 아래 한 줄, 사이드바부터 오른쪽 패널 끝까지(.app 셋째 줄).
          채팅 칸 안(.chat-dock)에 두면 대화 폭만큼만 생겼다. --dock-h 는 이제 입력창만 잰다. */}
      <NekoSlot placement="dock" onRubPet={handlePet} away={outside} walk={shownWalk} isDark={isDark} />
    </div>
  );
}
