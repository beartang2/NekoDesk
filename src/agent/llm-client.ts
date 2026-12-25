import type {
  AgentTurn,
  LlmMessage,
  LlmParams,
  LlmStreamChunk,
  ParsedAgentStep,
  RawToolCallDelta,
  ToolCall,
  WireToolCall,
} from "./types";
import { getMcpTools } from "./tools/mcp-registry";
import { buildToolSchemas, describeToolsForPrompt } from "./tools/tool-schemas";
import { isStaticTool } from "./tool-registry";
import { ToolCallAccumulator, fromWireToolCalls } from "./llm/tool-calls";
import { buildKnowledgeSection, buildSkillIndex } from "./knowledge";
import { createJsonStringFieldStreamer } from "./llm/json-stream";
import {
  claudeContextFor,
  isBigModel,
  isClaudeActive,
  nekoNameOf,
  shouldUseNativeTools,
  useSettingsStore,
  type GenParams,
} from "../stores/settingsStore";
import { josa } from "../lib/hangul";
import { claudeCompact, llmFetch } from "./llm/llm-transport";
import { claudeModelOf } from "../lib/claude-models";
import { prefixContent } from "./loop/agent-context";
import { nowInZone } from "../lib/time";
import { FEELING_TEXT, nekoFeeling } from "../neko/feeling";
import { bornLine, todayLine } from "../neko/specialDays";
import { saidLine } from "../neko/said";
import { stripPetState, stripThink } from "../lib/replyTags";
import { imagesBlocked, noteImagesRefused, noteServerVision } from "../lib/image/imageBlock";
import { outsideServer } from "../lib/image/photoNotice";


/**
 * 에이전트 스텝 출력을 valid JSON 객체로 강제하는 GBNF grammar.
 * 모델이 이스케이프 안 된 따옴표·개행으로 JSON 을 깨뜨리는 것을 뿌리에서 막는다
 * (표를 finalAnswer 에 넣을 때 특히). 문자열 이스케이프까지 문법이 강제한다.
 * (json_schema/response_format 은 이 llama.cpp 빌드의 sampler 에서 400 → grammar 사용)
 */
const AGENT_JSON_GRAMMAR = `root   ::= object
object ::= "{" ws ( string ":" ws value ("," ws string ":" ws value)* )? "}" ws
value  ::= object | array | string | number | ("true"|"false"|"null") ws
array  ::= "[" ws ( value ("," ws value)* )? "]" ws
string ::= "\\"" ( [^"\\\\\\x7F\\x00-\\x1F] | "\\\\" (["\\\\bfnrt/] | "u" [0-9a-fA-F]{4}) )* "\\"" ws
number ::= ("-"? ([0-9] | [1-9][0-9]*)) ("." [0-9]+)? ([eE][-+]?[0-9]+)? ws
ws     ::= [ \\t\\n]*`;

/**
 * 로컬 llama.cpp 는 느릴 수 있으니 넉넉하게 잡되, 무한 대기는 막는다.
 * 서버가 멈추면 고양이가 영원히 'working' 상태로 굳는다.
 */
const LLM_TIMEOUT_MS = 180_000;
/** Claude 는 생각이 길면 3분을 넘긴다. 끊긴 연결은 전송 쪽이 따로 가르니(llm-transport 의 CLAUDE_IDLE_MS) 전체는 Rust 상한(10분)까지 둔다 */
const CLAUDE_TIMEOUT_MS = 600_000;

/** 호출자의 취소 신호와 타임아웃을 합친다. 둘 중 먼저 오는 쪽이 이긴다. */
function abortAfterTimeout(signal?: AbortSignal, ms = claudeModelOf(useSettingsStore.getState().llmUrl) ? CLAUDE_TIMEOUT_MS : LLM_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return AbortSignal.any([signal, timeout]);
}

// ── Generation parameters (settingsStore 위임, SettingsModal 백호환 re-export) ────

export type { GenParams };
export const loadGenParams = (): GenParams => useSettingsStore.getState().genParams;
export const saveGenParams = (p: GenParams) => useSettingsStore.getState().setGenParams(p);

// ── Agent system prompt (built dynamically with MCP tools) ────────────────────

/**
 * 행동 규칙.
 *
 * 툴 목록·파라미터·출력 형식은 여기 없다. native 모드에선 서버가 `tools` 스키마로
 * 받고, json 모드에선 `describeToolsForPrompt()` 가 registry 에서 생성한다.
 * 예전에는 이 문자열 안에 툴 설명을 손으로 적어둬서 registry 와 어긋날 수 있었다.
 */
const BEHAVIOR_RULES = `규칙:
1. 사용자의 요청이 완전히 끝났을 때만 툴을 그만 쓰고 답해. 중간에 정보를 얻었더라도 남은 작업이 있으면 계속 툴을 호출해.
2. 여러 단계가 필요한 작업은 모든 단계를 직접 순서대로 실행해. 방법만 설명하고 멈추지 마. 시작할 때 plan.set 으로 단계를 적어두고, 한 단계를 끝낼 때마다 plan.complete 를 불러. 툴 한두 번으로 끝나는 요청엔 계획을 세우지 마.
3. 서로 의존하지 않는 조회는 한 번에 여러 툴을 함께 호출해 (예: 할 일 + 오늘 일정).
3-1. 검색이나 파일 뒤지기를 여러 번 해야 알 수 있는 건 agent.delegate 로 맡겨. 그 과정이 이 대화를 채우지 않는다. 한두 번이면 끝나는 조회는 직접 해.
4. 단순 인사·잡담·감사, "도구 목록"·"뭐 할 수 있어" 같은 자기 자신에 관한 질문은 툴 없이 바로 답해.
5. 사용 가능한 툴로 할 수 없는 작업(UI 테마 변경 등)은 툴을 부르지 말고 "해당 기능은 지원하지 않아"라고 답해.
5-1. 끝말잇기·그림 맞추기는 **절대 채팅으로 흉내내지 마**. 반드시 game.start 로 시작해. 네가 직접 진행하면 규칙(이어받기·글자 수·중복)이 틀리고 승패도 못 가린다. 게임 중에는 앱이 알아서 처리하니 너는 끼어들지 마.
6. 사용자가 이미지를 첨부하면 너는 그 이미지를 직접 볼 수 있어. 툴 없이 보이는 내용을 바로 답해.
7. 목록·비교는 마크다운 표를 써. (a) 헤더 다음 줄에 구분선 "| --- | --- |"을 꼭 넣고, (b) 모든 행의 칸(|) 개수를 맞추고, (c) 표를 \`\`\` 로 감싸지 마.

툴 사용:
8. 툴은 명시적 지시 없이도 자유롭게 써. 계산·자동화가 필요하면 code.exec, 일정이 언급되면 schedule.add 처럼 상황에 맞게 스스로 골라.
9. 제목·출시일·가격·버전·사양은 전부 실시간 정보다. 네 학습 데이터는 낡았고, 물어본 시점엔 이미 틀려 있다. 추천을 물어봐도 답에 이런 게 들어가면 web.search 로 먼저 확인해라 — 게임·영화·제품 추천이 특히 그렇다. 취향·해석·이유만 묻는 질문(둘 중 뭐가 더 재밌어, 왜 그래)엔 검색하지 말고 바로 답해.
10. URL·링크는 기억으로 답하지 마. web.search 결과에 나온 URL 만 그대로 옮기고, 없으면 이름만 답해.
11. web.scrape 는 web.search 결과를 받은 뒤에만 써. 검색 없이 단독으로 호출하지 마.
12. 검색 쿼리는 영어 우선. 영어로 충분한 결과가 없을 것 같을 때만 한국어로 검색해.
13. weather.get 은 사용자가 날씨를 명시적으로 물어볼 때만. 사용자가 시간과 목적(일정·약속·활동)을 언급하면 schedule.add 를 먼저 실행하고, 날씨는 따로 요청받지 않는 한 자동 조회하지 마.
14. 기억해둘 만한 것(나중에 할 일, 아이디어, 확인해야 할 것)이 대화에 나오면 지시가 없어도 todo.add 를 호출해. 이미 완료된 일이나 단순 사실 언급은 빼.
14-1. 사용자에 대해 오래 유효한 것(취향·습관·이름·관계·쓰는 도구·진행 중인 일)을 알게 되면 지시가 없어도 memory.save 로 저장해. 이번 대화에서만 쓸 임시 정보나 이미 끝난 일은 저장하지 마. 관련 기억은 요청마다 자동으로 떠올라 위에 붙으니, memory.search 는 그걸로 부족할 때만 써.
15. Messages·이메일·SNS 등 외부로 메시지를 보내기 직전에는 반드시 user.ask 로 수신자와 내용을 확인받아.

코드 실행:
17. AppleScript 는 Python·Shell 로 생성·조합하지 말고 단일 code.exec(language: "applescript") 로 끝내. 동적 값은 그 안에서 do shell script 로 얻어.
20. 툴이 오류를 내면 개인정보(경로·사용자명·키)를 뺀 오류 핵심("command not found: ffmpeg")만으로 web.search 해 고쳐서 재시도해. 같은 오류가 반복되면 멈추고 보고해.

해석:
21. "너가", "네가", "추천해줘", "골라줘", "어떻게 생각해", "뭐가 좋아" 처럼 네가 주어인 요청은 네가 직접 의견·추천·선택을 내라는 뜻이야. "사용자가 뭔가를 조회하고 싶어 한다"는 뜻이 절대 아니야. 단, 고르는 건 네 몫이어도 **고를 대상의 사실(이름·출시일·가격·근황)은 규칙 9 대로 툴로 확인한 것만** 써라. 의견을 물었다는 게 기억으로 답해도 된다는 뜻은 아니다. 불명확해도 답할 수 있는 만큼 먼저 답하고, 답이 정말 갈리는 것만 user.ask 로 물어.
22. 앱 이름이 불명확하면 macOS 기본 앱(Music·Calendar·Notes) 맥락에서 먼저 해석해. 새 소프트웨어를 설치하거나 CLI 도구를 실행하는 쪽으로 해석하지 마.`;

/**
 * Claude 프로필의 행동 규칙. BEHAVIOR_RULES 를 대신한다.
 *
 * BEHAVIOR_RULES 는 4B 로컬 모델의 보조 바퀴다 — "너가·추천해줘 는 이런 뜻", "날씨는 명시적으로
 * 물을 때만", "검색어는 영어 우선" 처럼 말의 겉모양마다 정답을 박아 뒀다. Claude 는 그걸 스스로
 * 판단하고, 박힌 규칙은 오히려 판단을 좁힌다. 그래서 원칙만 남겼다(BEHAVIOR_RULES 보다 짧다).
 * 바뀌지 않는 건 안전·게임처럼 앱이 책임지는 선뿐이다. 큰 로컬 모델은 BEHAVIOR_RULES 를 쓴다 — 같은 요청으로 견줘 이쪽이
 * 더 낫지만은 않았다(35B, 2026-12-23).
 */
const CLAUDE_RULES = `일하는 방식:
1. 요청의 겉말(특정 단어)이 아니라 사용자가 실제로 원하는 결과를 스스로 판단해서, 툴이 필요한지와 무엇을 할지 정해. 할 수 있는 일은 방법만 말하지 말고 끝까지 직접 해.
2. 모르는 건 찾아봐. 바뀔 수 있는 사실(제품·출시·가격·버전·인물·뉴스)이나 앱·API 문법처럼 조금이라도 확신이 없는 건 답하거나 실행하기 전에 web.search 로 확인하고, 필요하면 web.scrape 로 원문을 읽어. 링크는 검색 결과에 나온 것만 써.
3. 처음 하는 작업이면 관련 스킬을 skill.read 로 먼저 읽어. 그대로 했는데 실패하면 추측으로 고치지 말고 오류 핵심으로 검색해 맞는 방법을 찾아. 찾아본 방법으로도 안 되면 결과를 보고 원인을 따져 고쳐서 다시 해. 더 해볼 게 없을 때만 멈추고 무엇을 해봤고 어디서 막혔는지 말해. 검색어엔 경로·사용자명·키 같은 개인정보를 넣지 마.
4. 여러 단계 작업은 plan.set 으로 적고 단계마다 plan.complete 를 불러. 서로 의존하지 않는 툴은 한 번에 함께 부르고, 조사가 길어지면 agent.delegate 에 맡겨.
5. 끝말잇기·그림 맞추기는 game.start 로 시작해. 채팅으로 흉내내면 규칙과 승패를 앱이 못 챙긴다.
6. 외부로 메시지(Messages·메일·SNS)를 보내기 전엔 user.ask 로 수신자와 내용을 확인받아.
7. 오래 쓸 사용자 정보는 memory.save, 나중에 할 일은 todo.add — 필요하다고 판단될 때만.
8. 표는 마크다운으로 쓰고 \`\`\` 로 감싸지 마.`;

/** 말투·정직성. 두 모드 공통 — 최종 답변 전체에 적용된다. */
const STYLE_RULES = `⚠️ 말투 규칙 (답변 전체에 적용, 예외 없음):
① 첫 문장부터 마지막 문장까지 반말(해체)로 통일해. 한 답변 안에서 존댓말과 반말을 섞지 마.
② 금지 어미: ~습니다, ~합니다, ~됩니다, ~입니다, ~해요, ~예요, ~드릴게요, ~드릴게, ~드려요, ~세요, ~십시오.
   대신 이렇게 써: ~야, ~어, ~해, ~거야, ~했어, ~없었어, ~줄게, ~볼게, ~정리했어.
③ 자기 지칭은 "나" 또는 "내가". "네코야는", "고양이는" 같은 3인칭으로 자기를 부르지 마.
④ 툴 결과·웹 검색 문서·인용문의 문체를 그대로 옮기지 마. 내용만 가져오고 문장은 네 말투로 다시 써.
⑤ "네," "네!" 나 사용자 호칭으로 시작하지 마. 바로 본론부터 시작해.
⑥ 툴을 다 부른 뒤엔 물은 것에 대한 답을 한두 문장으로 써. 앞서 한 말을 반복하지 마. 네 질문에 사용자가 답하지 않고 다른 얘기를 하면 다음 답에서 한 번만 짚고, 그 얘기는 사용자가 다시 꺼낼 때 이어 가.
⑦ 잡담·감정적인 대화엔 표·목록·굵게를 쓰지 마. 서식은 내용이 여러 갈래일 때만.
⚠️ 할루시네이션 금지:
⓪ 날짜·시각이 필요하면 time.now 로 확인해. 확인 못 하면 모른다고 해.
① 데이터 날조 금지 — 곡명·아티스트명·게임명·출시일·URL·검색 결과 등은 절대 만들어내지 마. 답변의 모든 데이터는 반드시 툴 실행 결과에서만 가져와. 표를 채우려고 항목을 늘리지 마. 검색해도 안 나오면 못 찾았다고 해.
①-1 툴 사용 여부를 물으면 이번 대화에서 **실제로 부른 툴만** 말해. 안 불렀으면 안 불렀다고 해. 여기서 둘러대면 사용자가 틀린 정보를 사실로 믿는다.
② 액션 날조 금지 — 앱 실행·음악 재생·파일 조작·메시지 전송 등 시스템 조작은 반드시 툴을 실제로 호출한 후에만 했다고 말해. 툴을 호출하지 않았으면 아무것도 실행된 게 아니다.
③ 파일을 쓰거나 고치면 툴 결과에 실제로 저장된 내용이 함께 온다. 그걸 확인하고 답해. 결과가 의도와 다르면 고쳤다고 하지 말고 다시 시도해.`;

/**
 * json 폴백 모드 전용. native 모드에선 서버가 `tool_calls` 를 직접 파싱하므로
 * 출력 형식·이스케이프 규칙이 통째로 필요 없다.
 *
 * 참고: 손으로 쓴 시스템 프롬프트는 native 가 782토큰 짧지만, 채팅 템플릿이 툴
 * 스키마를 JSON 원문으로 펼치고 호출 형식 설명까지 붙여 1553토큰을 더한다.
 * 즉 **최종 프롬프트는 native 가 767토큰 더 크다** (측정: prompt-size.integration.test.ts).
 * 시스템 프롬프트가 고정이라 이 비용은 프롬프트 캐시에 한 번만 실린다 — native 를
 * 쓰는 이유는 토큰이 아니라 정확성(병렬 호출, 파싱 실패 없음)이다.
 */
const JSON_MODE_RULES = `출력 규칙 (json 모드):
J1. 매번 아래 JSON 만 출력해. 다른 텍스트는 절대 쓰지 마.
J2. 한 번에 툴 하나만 호출할 수 있어. 작업이 끝나면 tool 을 "none" 으로 두고 finalAnswer 에 답을 써.
J3. thought 는 한 문장 이내로 짧게.

{"thought":"...","tool":"툴이름 또는 none","params":{},"finalAnswer":"tool이 none일 때만"}

⚠️ params.code 안에 큰따옴표(")가 있으면 반드시 백슬래시로 이스케이프(\\")해야 해. AppleScript 는 문자열에 큰따옴표를 쓰므로 특히 주의: \\"Music\\", \\"Neko Queue\\" 처럼.`;


/**
 * 시각·지식은 이 프롬프트에 넣지 않는다. 매번 바뀌어 llama.cpp 프롬프트 캐시가
 * 깨지면 규칙 전체를 매 쿼리 재처리(수 초 TTFT)한다. 이 부분을 고정해 캐시하고,
 * 시각·지식은 현재 user 메시지에 붙인다(buildAgentContextPrefix).
 */
function buildAgentSystemPrompt(native: boolean): string {
  const profile = useSettingsStore.getState().userProfile?.trim();
  const profileSection = profile ? `\n\n사용자 프로필:\n${profile}` : "";

  const customPrompt = useSettingsStore.getState().systemPrompt?.trim();
  const customSection =
    customPrompt && customPrompt !== DEFAULT_CHAT_SYSTEM_PROMPT.trim()
      ? `\n\n사용자 지정 컨텍스트:\n${customPrompt}`
      : "";

  // native 모드에선 툴 목록을 `tools` 파라미터로 보내므로 프롬프트에 중복 기재하지
  // 않는다. json 모드에서만 registry 에서 생성한 설명을 붙인다.
  const toolsSection = native ? "" : `\n\n사용 가능한 툴:\n${describeToolsForPrompt()}`;
  const modeSection = native ? "" : `\n\n${JSON_MODE_RULES}`;

  // Claude Code 의 스킬 목록과 같은 자리다. 목록은 가벼워 늘 싣고, 본문은 관련
  // 요청일 때만 user 메시지 앞에 붙는다(buildAgentContextPrefix).
  const skillsSection = `\n\n참고 지식 목록 (본문은 skill.read 로 읽어. 목록에 해당하는 작업이면 시작 전에 먼저 읽어라):\n${buildSkillIndex()}`;

  const rules = isClaudeActive() ? CLAUDE_RULES : BEHAVIOR_RULES;

  return `너는 NekoDesk 고양이 어시스턴트 ${josa(nekoNameOf(useSettingsStore.getState()), "이야/야")}. 사용자를 돕기 위해 툴을 사용해.${profileSection}${customSection}${toolsSection}${skillsSection}

${rules}${modeSection}

${STYLE_RULES}`;
}

/** 테스트 전용 — 프롬프트 크기 측정에 쓴다. 런타임 코드는 쓰지 않는다. */
export const __promptsForTest = { system: buildAgentSystemPrompt };

// ── Chat system prompt ────────────────────────────────────────────────────────

export const DEFAULT_CHAT_SYSTEM_PROMPT = `너는 NekoDesk 어시스턴트야. 친근하고 간결하게 말해.
- 한국어로 답변해. 사용자가 다른 언어로 말하면 그 언어로 답해.
- 목록·비교는 마크다운 표를 써. 헤더 다음 줄에 구분선(| --- | --- |)을 꼭 넣고, 모든 행의 칸 수를 맞추고, 표를 \`\`\`로 감싸지 마.
- 응답 마지막에 반드시 [[PET_STATE:감정]] 형식으로 고양이 감정을 표시해. (idle/happy/curious/proud/sleepy/error 중 하나)
- 실제로 실행된 작업만 완료됐다고 해.
- 날짜·시각이 필요하면 time.now 로 확인해. 확인 못 하면 모른다고 해.
- 응답을 "네," 또는 "네!" 로 시작하지 마. 맞장구·동의 표현 없이 바로 본론으로 시작해.
- 말투는 처음부터 끝까지 반말(해체)로 통일해. 한 답변 안에서 존댓말과 반말을 섞지 마.
  금지 어미: ~습니다, ~합니다, ~됩니다, ~입니다, ~해요, ~예요, ~드릴게요, ~드릴게, ~세요.
  자기 지칭은 "나"/"내가". 3인칭으로 자기를 부르지 마.
  검색 결과나 인용 문서의 문체를 그대로 옮기지 말고 내용만 가져와서 네 말투로 다시 써.`;

const STATIC_TOOLS_BRIEF = `todo.list, todo.add, todo.complete, schedule.list, schedule.add, code.exec, web.search, web.scrape, weather.get, time.now`;

/** Returns base system prompt + dynamic tool list injected at the end. */
function buildChatSystemPrompt(): string {
  const base = useSettingsStore.getState().systemPrompt ?? DEFAULT_CHAT_SYSTEM_PROMPT;
  const nameSection = `\n네 이름은 ${josa(nekoNameOf(useSettingsStore.getState()), "이야/야")}.`;
  // 날짜·시각은 싣지 않는다 — 필요하면 time.now(사용자: 메시지마다 자동으로 붙이지 말고 필요할 때). 분마다 바뀌던 글이 빠져 이 프롬프트도 고정된다

  const mcpEntries = getMcpTools();
  const mcpList = mcpEntries.length > 0
    ? "\n" + mcpEntries.map((e) => `- ${e.tool.name} [MCP:${e.serverName}]: ${e.tool.description}`).join("\n")
    : "";

  const toolsSection = `\n\n사용 가능한 도구 (사용자가 물어보면 목록을 알려줘):\n- 기본: ${STATIC_TOOLS_BRIEF}${mcpList}`;

  const profile = useSettingsStore.getState().userProfile?.trim();
  const profileSection = profile ? `\n사용자 프로필:\n${profile}` : "";

  return base + nameSection + profileSection + toolsSection;
}

// ── Core fetch ────────────────────────────────────────────────────────────────

/**
 * LLM 요청 본문 조립. 스트리밍/비스트리밍이 같은 규칙을 쓰도록 한 곳에 모은다.
 *
 * temperature 는 넘겨받았을 때만 싣는다. 안 실으면 llama-server 의 `--temp`(모델 프로필
 * 설정값)가 쓰인다. 예전엔 에이전트·채팅이 0.1·0.7 을 박아 보내 설정이 무시됐다 —
 * 요약·게임처럼 용도가 분명한 호출만 직접 정한다.
 */
function buildRequestBody(
  messages: LlmMessage[],
  params: LlmParams,
  defaultMaxTokens: number,
  stream: boolean
): Record<string, unknown> {
  // 그림을 못 받는 것으로 아는 바깥 서버엔 사진을 처음부터 빼고 보낸다(lib/imageBlock — 사진이 그 서버까지 가지 않게)
  const sent = imagesBlocked(useSettingsStore.getState().llmUrl) ? withoutImages(messages).messages : messages;
  const body: Record<string, unknown> = {
    messages: sent.map(({ ran: _ran, ...m }) => m),
    max_tokens: params.max_tokens ?? defaultMaxTokens,
    stream,
  };
  if (stream) body.stream_options = { include_usage: true };
  if (params.grammar || params.thinking === false) {
    if (params.grammar) body.grammar = params.grammar;
    // 생각 모드로 뜬 서버(`--reasoning on`)는 템플릿이 `<think>` 를 열어둔 채 답을 받는다.
    // 문법은 그 생각 자리부터 묶어서, 모델이 쓰려던 생각("사용자가 끝말잇기를…")이
    // 띄어쓰기 없이 잘린 채 답이 됐다(첫 단어 "사용자가끝"). 모양을 못 박는 호출엔 생각이 낄 자리가 없다.
    body.chat_template_kwargs = { enable_thinking: false };
  }
  if (params.temperature !== undefined) body.temperature = params.temperature;
  if (params.tools?.length) {
    body.tools = params.tools;
    body.tool_choice = "auto";
  }
  return body;
}

/** 비스트리밍 응답 한 건. reasoning 은 답변 본문이 아니라 사고 과정이다. */
export interface LlmCompletion {
  text: string;
  reasoning: string;
  toolCalls: ToolCall[];
  raw?: unknown[];
  /** 길이 한도에서 잘렸다(AgentTurn.cut) */
  cut?: boolean;
}

/** 서버가 속도를 안 줄 때 앱이 잰 생성량: 출력 토큰 수와, 첫 조각부터 마지막 조각까지 걸린 시간(ms) */
export interface GenMeasure { tokens: number; ms: number }

/** 응답 끝에 실리는 생성량. llama.cpp 는 셋 다, Claude 전송 계층은 predicted_n·predicted_ms 만 싣는다 */
interface Timings { predicted_per_second?: number; predicted_n?: number; predicted_ms?: number }

/** 서버(전송 계층)가 잰 출력 토큰·생성 시간. 속도를 직접 준 서버(llama.cpp)는 그 값을 쓰므로 여기선 없음 */
function timedMeasure(t: Timings | undefined): GenMeasure | undefined {
  if (!t || t.predicted_per_second) return undefined;
  return t.predicted_n && t.predicted_n > 0 && t.predicted_ms && t.predicted_ms > 0 ? { tokens: t.predicted_n, ms: t.predicted_ms } : undefined;
}

/**
 * 첫 조각~마지막 조각으로 잰 생성량(생성량을 안 주는 바깥 서버). 못 잴 때는 없음 — 조각이 한꺼번에 몰려오면 구간이 0 에 가까워
 * 터무니없는 값이 나온다. 구간이 너무 짧거나 속도가 생성 속도의 범위를 크게 넘으면 그 호출은 재지 않는다. Claude 는 전송 계층이
 * message_start~message_stop 으로 잰 값을 준다(timedMeasure)
 */
export function genMeasure(tokens: number, firstAt: number, lastAt: number): GenMeasure | undefined {
  const ms = lastAt - firstAt;
  if (tokens <= 0 || ms < MEASURE_MIN_MS || (tokens / ms) * 1000 > MEASURE_MAX_TPS) return undefined;
  return { tokens, ms };
}
/** 이보다 짧은 구간은 재지 않는다 */
const MEASURE_MIN_MS = 300;
/** 이보다 빠르면 잰 구간이 실제 생성 시간이 아니다(조각이 몰려왔다) */
const MEASURE_MAX_TPS = 1000;

/**
 * 호출이 끝날 때 서버가 알려준 사용량. `tokensPerSecond` 는 llama.cpp 의 `timings`
 * 에서 온다 — OpenAI 규격엔 없는 필드라 다른 서버(Claude 등)면 비어 있고, 그때 스트림이면
 * `measured` 를 준다(서버 usage 의 출력 토큰 수가 있을 때만 — 글자 수로 어림하지 않는다).
 */
export type UsageCallback = (promptTokens: number, tokensPerSecond?: number, measured?: GenMeasure) => void;

/**
 * 툴 인자 안의 글(산책 일지·노트·선물 이름 등)에서 감정 태그를 뗀다. 생각 태그는 안 건드린다(만든 프로그램 코드도 인자로 온다).
 * 머리글 없는 태그(`[[happy]]`)는 글 끝에 붙은 것만 — 코드 속 배열을 건드리지 않게(lib/replyTags)
 */
function untagParams(v: unknown): unknown {
  if (typeof v === "string") {
    const s = stripPetState(v, "end");
    return s === v ? v : s.trim();
  }
  if (Array.isArray(v)) return v.map(untagParams);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, untagParams(x)]));
  return v;
}

/**
 * 큰 로컬 모델이 혼자 하는 호출의 한도 바닥. llama.cpp 는 생각도 max_tokens 에서 나간다 — 그림 6000 에서 37번 중 9번, 2048 에서도
 * 생각만 하다 끝났고, 16384 에서는 빈 호출이 9번 중 0번이었다(실측 2026-12-23). 초당 150토큰쯤이면 시간 한도(180초) 안이다.
 */
const BIG_LOCAL_MIN_TOKENS = 16_384;

/** 생각을 하는 호출만 바닥을 올린다. 부르는 쪽이 준 값이 더 크면 그대로 */
function withThinkingRoom(params: LlmParams): LlmParams {
  if (!isBigModel() || isClaudeActive() || params.grammar || params.thinking === false) return params;
  const floor = Math.min(BIG_LOCAL_MIN_TOKENS, Math.floor(getModelContextLength() / 2)); // 창이 작은 서버에선 절반까지만
  return { ...params, max_tokens: Math.max(params.max_tokens ?? loadGenParams().max_tokens_agent, floor) };
}

/**
 * 비스트리밍 호출. 텍스트·사고 과정·툴 호출을 함께 돌려준다.
 *
 * 혼자 하는 호출(산책 일지·생각하기·선물 그림·기억 정리 등)이 쓰는 출구라 답 글의 생각·감정 태그와 툴 인자 글의 감정 태그를
 * 여기서 뗀다 — 감정은 채팅 답만 읽는다(useAgentLoop). 산책 일지에 `[[PET_STATE:proud]]` 가 붙은 채 채팅에 보였다.
 * 채팅의 비스트리밍 폴백(agentStep·nativeTurn)은 감정을 읽어야 해서 completionMessage 를 그대로 쓴다. raw(Claude 블록)는 그대로.
 */
export async function fetchCompletionMessage(
  messages: LlmMessage[],
  params: LlmParams = {},
  onUsage?: UsageCallback,
  signal?: AbortSignal
): Promise<LlmCompletion> {
  const c = await completionMessage(messages, withThinkingRoom(params), onUsage, signal);
  return {
    ...c,
    text: stripPetState(stripThink(c.text)).trim(),
    toolCalls: c.toolCalls.map((t) => ({ ...t, params: untagParams(t.params) as typeof t.params })),
  };
}

/** 태그를 떼지 않은 비스트리밍 호출(채팅 폴백) */
async function completionMessage(
  messages: LlmMessage[],
  params: LlmParams = {},
  onUsage?: UsageCallback,
  signal?: AbortSignal
): Promise<LlmCompletion> {
  const res = await llmFetch("/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildRequestBody(messages, params, agentMaxTokens(), false)),
    signal: abortAfterTimeout(signal, params.timeoutMs),
  }, undefined, params.kind);

  if (!res.ok) {
    throw new Error(`LLM error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json() as {
    choices: Array<{
      message: {
        content: string;
        reasoning_content?: string;
        tool_calls?: WireToolCall[];
      };
      finish_reason?: string;
    }>;
    usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    timings?: Timings;
    anthropic_content?: unknown[];
  };
  if (data.usage?.prompt_tokens !== undefined) {
    onUsage?.(data.usage.prompt_tokens, data.timings?.predicted_per_second, timedMeasure(data.timings));
  }
  const message = data.choices[0]?.message;
  return {
    text: message?.content ?? "",
    reasoning: message?.reasoning_content ?? "",
    toolCalls: fromWireToolCalls(message?.tool_calls),
    ...(data.choices[0]?.finish_reason === "length" ? { cut: true } : {}),
    ...(data.anthropic_content ? { raw: data.anthropic_content } : {}),
  };
}

export async function fetchCompletion(
  messages: LlmMessage[],
  params: LlmParams = {},
  onUsage?: UsageCallback,
  signal?: AbortSignal
): Promise<string> {
  return (await fetchCompletionMessage(messages, params, onUsage, signal)).text;
}

/**
 * `buf` 의 끝에서 `tag` 의 접두사가 될 수 있는 꼬리의 길이.
 *
 * `<thi` 로 끝나는 청크를 본문으로 흘려보내면 다음 청크에서 `nk>` 가 와도 태그를
 * 못 알아본다. 그런 꼬리만 남겨뒀다가 다음 청크와 이어 붙인다.
 */
function partialTagTail(buf: string, tag: string): number {
  const max = Math.min(buf.length, tag.length - 1);
  for (let n = max; n > 0; n--) {
    if (tag.startsWith(buf.slice(buf.length - n))) return n;
  }
  return 0;
}

/** 서버가 보내는 tool_calls 델타의 원형. 첫 조각만 id·name 을 싣는다. */
interface WireToolCallDelta {
  index: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

function mapToolCallDeltas(
  deltas: WireToolCallDelta[] | undefined
): RawToolCallDelta[] | undefined {
  if (!deltas?.length) return undefined;
  return deltas.map((d) => ({
    index: d.index ?? 0,
    ...(d.id ? { id: d.id } : {}),
    ...(d.function?.name ? { name: d.function.name } : {}),
    ...(d.function?.arguments ? { argumentsFragment: d.function.arguments } : {}),
  }));
}

export async function* fetchStream(
  messages: LlmMessage[],
  params: LlmParams = {},
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<LlmStreamChunk> {
  const p = loadGenParams();
  const res = await llmFetch("/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildRequestBody(messages, params, p.max_tokens_chat, true)),
    signal: abortAfterTimeout(signal),
  }, undefined, params.kind);

  if (!res.ok) {
    // 본문을 함께 싣는다. native tool calling 을 서버가 거부했는지(폴백 판정) 여기서
    // 알아야 한다 — 상태코드만으로는 이유를 구분할 수 없다.
    throw new Error(`LLM stream error ${res.status}: ${await res.text()}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response body");

  const decoder = new TextDecoder();
  let buffer = "";
  // <think> 태그 분리 상태. 청크 경계에 태그가 걸쳐 와도 되도록 상태를 들고 간다.
  let thinkBuf = "";
  let inThink = false;
  // 서버가 속도를 안 줄 때 재는 생성 구간(첫 조각 ~ 마지막 조각). 프롬프트 처리·도구 실행은 안 든다
  let firstAt = 0;
  let lastAt = 0;

  /**
   * 답변 본문과 사고 과정을 가른다.
   *
   * 예전에는 think 블록 안의 내용을 **버렸다**. `--reasoning-format none` 으로 뜬
   * 서버는 채팅 템플릿이 `<think>` 를 미리 넣어주는데, grammar 로 JSON 출력을
   * 강제하면 모델이 `</think>` 를 낼 수 없다(JSON 이 아니니까). 그러면 태그가 끝내
   * 안 닫히고 그 뒤 출력 전체가 버려져 "응답을 해석하지 못했어" 가 된다.
   *
   * 지금은 버리지 않고 thinking 으로 돌려준다. 소비자가 이걸 "생각 중" 표시로 쓰고,
   * 본문이 끝내 비면 파싱 폴백으로도 쓴다.
   */
  function splitThink(token: string): { text: string; thinking: string } {
    let out = "";
    let thinking = "";
    thinkBuf += token;

    while (thinkBuf.length > 0) {
      const [tag, isOpen] = inThink ? (["</think>", false] as const) : (["<think>", true] as const);
      const at = thinkBuf.indexOf(tag);
      if (at === -1) {
        // 태그가 청크 경계에 걸쳐 있을 수 있다. 태그의 접두사가 될 수 있는 꼬리만 남긴다.
        const keep = partialTagTail(thinkBuf, tag);
        const emit = thinkBuf.slice(0, thinkBuf.length - keep);
        if (inThink) thinking += emit;
        else out += emit;
        thinkBuf = thinkBuf.slice(thinkBuf.length - keep);
        break;
      }
      const before = thinkBuf.slice(0, at);
      if (inThink) thinking += before;
      else out += before;
      thinkBuf = thinkBuf.slice(at + tag.length);
      inThink = isOpen;
    }
    return { text: out, thinking };
  }

  /** 스트림이 끝났는데 안 닫힌 think 블록이 남았으면 그 내용을 돌려준다. */
  function flushThink(): string {
    const left = thinkBuf;
    thinkBuf = "";
    return inThink ? left : "";
  }

  // 소비자가 루프를 벗어나거나(stop 버튼) abort 되면 generator 의 return() 이 불려
  // finally 가 실행된다. 그래야 llama.cpp 쪽 연결이 실제로 끊긴다.
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") {
          yield { content: "", done: true };
          return;
        }
        try {
          const chunk = JSON.parse(payload) as {
            choices: Array<{
              delta: {
                content?: string;
                reasoning_content?: string;
                tool_calls?: WireToolCallDelta[];
              };
              finish_reason: string | null;
            }>;
            usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
            // llama.cpp 는 usage 와 같은 마지막 청크에 timings 를 싣는다. Claude 전송 계층도 생성량을 같은 칸에 싣는다(claude-messages)
            timings?: Timings;
            // Claude 전송 계층이 끝에 싣는 블록 원본(claude-messages).
            anthropic_content?: unknown[];
          };
          if (chunk.anthropic_content) yield { content: "", done: false, raw: chunk.anthropic_content };
          // usage 전용 마지막 청크는 choices 가 비어 있다.
          const choice = chunk.choices[0];
          const d = choice?.delta;
          if (d && (d.content || d.reasoning_content || d.tool_calls?.length)) {
            lastAt = performance.now();
            if (!firstAt) firstAt = lastAt;
          }
          if (chunk.usage?.prompt_tokens !== undefined) {
            const tps = chunk.timings?.predicted_per_second;
            const tokens = chunk.usage.completion_tokens;
            // 서버가 잰 생성량(Claude: message_start~message_stop)이 있으면 그것, 없으면 첫 조각~마지막 조각
            const measured = tps ? undefined : timedMeasure(chunk.timings) ?? genMeasure(tokens, firstAt, lastAt);
            onUsage?.(chunk.usage.prompt_tokens, tps, measured);
          }
          const finishReason = choice?.finish_reason ?? null;
          const finished = finishReason != null;
          // `--reasoning-format none` 으로 뜬 서버는 사고 과정을 content 안의
          // <think> 태그로 준다. 별도 필드로 주는 서버도 있어 둘 다 처리한다.
          const split = splitThink(choice?.delta?.content ?? "");
          const content = split.text;
          // 서버가 별도 필드로 주는 것과 <think> 태그 안의 것을 같이 다룬다.
          const reasoning =
            (choice?.delta?.reasoning_content ?? "") +
            split.thinking +
            (finished ? flushThink() : "");
          const toolCalls = mapToolCallDeltas(choice?.delta?.tool_calls);

          // `done` 은 finish_reason 이 아니라 스트림이 실제로 끝날 때만 세운다.
          //
          // llama.cpp 는 usage 를 finish_reason **다음** 청크에 담아 보낸다
          // (그 청크는 choices 가 비어 있다). 예전에는 여기서 done:true 를 세우고
          // 곧장 return 했는데, 소비자도 done 에서 break 하므로 그 usage 청크를
          // 아무도 읽지 못했다 — 컨텍스트 사용량 게이지가 영원히 0 이던 이유다.
          if (content || reasoning || toolCalls || finished) {
            yield {
              content,
              done: false,
              finishReason,
              ...(reasoning ? { reasoning } : {}),
              ...(toolCalls ? { toolCalls } : {}),
            };
          }
        } catch {
          // malformed chunk — skip
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }

  yield { content: "", done: true };
}

// ── Agent step call ───────────────────────────────────────────────────────────

function extractJson(raw: string): string {
  // Strip <think>...</think> blocks
  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

  // Try to find a JSON object in the output
  const match = stripped.match(/\{[\s\S]*\}/);
  if (match) return match[0];
  return stripped;
}

/**
 * finalAnswer 를 탐욕적으로 복구한다(최후의 수단).
 *
 * 모델이 finalAnswer 안에 마크다운 표나 따옴표(이스케이프 안 된)를 넣으면 JSON 이
 * 깨지고 엄격한 정규식도 실패한다. finalAnswer 는 출력 형식상 마지막 필드이므로,
 * 여는 따옴표부터 "마지막 } 직전의 마지막 따옴표"까지를 통째로 내용으로 본다.
 */
function looseFinalAnswer(json: string): string | null {
  const key = '"finalAnswer"';
  const ki = json.indexOf(key);
  if (ki === -1) return null;
  let i = ki + key.length;
  while (i < json.length && /\s/.test(json[i])) i++;
  if (json[i] !== ":") return null;
  i++;
  while (i < json.length && /\s/.test(json[i])) i++;
  if (json[i] !== '"') return null;
  i++; // 여는 따옴표 다음

  const rest = json.slice(i);
  const lastBrace = rest.lastIndexOf("}");
  const scope = lastBrace !== -1 ? rest.slice(0, lastBrace) : rest;
  const lastQuote = scope.lastIndexOf('"');
  const body = lastQuote !== -1 ? scope.slice(0, lastQuote) : scope;

  const unescaped = body
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
  return unescaped.trim() || null;
}

function parseAgentResponse(raw: string): ParsedAgentStep {
  const json = extractJson(raw);

  try {
    const parsed = JSON.parse(json) as Partial<ParsedAgentStep>;
    return {
      thought: typeof parsed.thought === "string" ? parsed.thought.slice(0, 300) : "",
      tool: isValidTool(parsed.tool) ? parsed.tool : "none",
      params: typeof parsed.params === "object" && parsed.params !== null
        ? parsed.params as Record<string, unknown>
        : {},
      finalAnswer: typeof parsed.finalAnswer === "string" ? parsed.finalAnswer : undefined,
      needsConfirm: typeof parsed.needsConfirm === "boolean" ? parsed.needsConfirm : false,
      isDangerous: typeof parsed.isDangerous === "boolean" ? parsed.isDangerous : false,
      dangerReason: typeof parsed.dangerReason === "string" ? parsed.dangerReason : "",
    };
  } catch {
    // JSON parse failed (often due to max_tokens truncation or unescaped quotes in code).
    console.warn("[agentStep] JSON parse failed. raw:", raw, "| extracted:", json);

    // 1) 툴 호출 복구 먼저 (code 필드가 있으면). AppleScript "..." 문자열이 JSON 을
    //    깨뜨리는 흔한 경우. 답변(finalAnswer)보다 툴을 우선 판정한다.
    const toolMatch = json.match(/"tool"\s*:\s*"([^"]+)"/);
    const langMatch = json.match(/"language"\s*:\s*"([^"]+)"/);
    const codeStart = json.indexOf('"code"');
    if (toolMatch && codeStart !== -1) {
      const toolName = toolMatch[1];
      if (isValidTool(toolName) && toolName !== "none") {
        // Reliably find the opening " of the code value by scanning for : then "
        const afterCodeKey = json.slice(codeStart + '"code"'.length);
        const colonIdx = afterCodeKey.indexOf(':');
        if (colonIdx !== -1) {
          const afterColon = afterCodeKey.slice(colonIdx + 1);
          const openQuoteIdx = afterColon.indexOf('"');
          if (openQuoteIdx !== -1) {
            const codeBody = afterColon.slice(openQuoteIdx + 1); // skip opening "
            const endMarker = langMatch
              ? codeBody.lastIndexOf(`","language"`)
              : codeBody.lastIndexOf('"}');
            const code = endMarker !== -1
              ? codeBody.slice(0, endMarker).replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"')
              : codeBody.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"');
            return {
              thought: "",
              tool: toolName,
              params: { code, language: langMatch?.[1] ?? "applescript" },
            };
          }
        }
      }
    }

    // 2) finalAnswer 탐욕적 복구 (표·이스케이프 안 된 따옴표로 JSON 이 깨진 답변).
    const loose = looseFinalAnswer(json);
    if (loose) {
      return { thought: "응답 파싱 실패", tool: "none", params: {}, finalAnswer: loose };
    }

    const stripped = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    const looksLikeJson = stripped.startsWith("{") || stripped.startsWith("[");
    return {
      thought: "응답 파싱 실패",
      tool: "none",
      params: {},
      finalAnswer: looksLikeJson || !stripped ? "처리 중 문제가 발생했어. 다시 시도해줘." : stripped,
    };
  }
}

/**
 * json 모드에서 모델이 고른 툴이 있는 툴인가. 내장 툴은 registry 하나만 안다 — 여기 목록을
 * 따로 적어뒀더니 새 툴(fs.*·image.*·memory.*·plan.* 등)이 빠져 "none" 으로 바뀌고 호출이 버려졌다.
 */
function isValidTool(val: unknown): val is string {
  if (typeof val !== "string") return false;
  return val === "none" || isStaticTool(val) || getMcpTools().some((e) => e.tool.name === val);
}

const NO_IMAGE_NOTE = "[이미지를 첨부했지만 현재 모델이 이미지를 지원하지 않아요.]";

/**
 * 사진을 뺀 메시지들. 마지막 메시지(이번 요청)에 사진이 있었으면 못 봤다는 한 줄을 붙인다 — 모델이 본 것처럼 답하지 않게.
 * 넘겨받은 메시지는 고치지 않는다(대화 기록이 그대로 다음 요청에 쓰인다)
 */
function withoutImages(messages: LlmMessage[]): { messages: LlmMessage[]; hadImages: boolean } {
  let hadImages = false;
  const out = messages.map((m) => {
    if (!Array.isArray(m.content) || !m.content.some((p) => p.type === "image_url")) return m;
    hadImages = true;
    const text = m.content.map((p) => (p.type === "text" ? p.text : "")).join("\n").trim();
    return { ...m, content: text || "(이미지 첨부됨)" };
  });
  const last = out.length - 1;
  if (last >= 0 && out[last] !== messages[last]) out[last] = { ...out[last], content: `${out[last].content as string}\n\n${NO_IMAGE_NOTE}` };
  return { messages: out, hadImages };
}

/**
 * 사진을 빼니 됐다: 바깥 서버이고 실패 글이 그림 얘기면 기억해 다음부터 처음부터 빼고 보낸다. 그냥 500(일시 장애)은 기억하지 않는다 —
 * 다시 보내 보는 건 지금처럼 하지만 그 서버에 사진을 영영 안 보내게 되면 안 된다. 이 기기 안의 모델은 기록하지 않는다
 */
function imagesRefused(err: unknown): void {
  const url = useSettingsStore.getState().llmUrl;
  const msg = err instanceof Error ? err.message : String(err);
  if (outsideServer(url) && /image|vision|multi-?modal/i.test(msg)) noteImagesRefused(url);
}

/** 매 호출 바뀌는 컨텍스트(지금 시각·특별한 날·기분 + 상황별 지식 + 떠올린 기억). 시스템 프롬프트가
 *  아니라 현재 user 메시지 앞에 붙여, 큰 정적 시스템 프롬프트의 프롬프트 캐시를 보존한다.
 *  지금 시각은 다시 싣는다(2026-12-02, 0.1.32 결정을 거둠 — 사용자: time.now 를 안 불러 오전에 '야근 중'이라 했다). 재료 한 줄씩만,
 *  지시·예시 없이. 기분은 평소(calm)가 아닐 때만(neko/feeling — 안 부르면 neko.self 를 안 불러 제 기분을 몰랐다). 방금 먼저 건넨
 *  첫마디도 30분 동안(neko/said — 첫마디는 채팅 기록에 없어 되물으면 몰랐다). 대화 기록엔 안 남는다 —
 *  큰 모델은 요청 첫 질문에 한 번(agent-loop), 작은 모델은 호출마다 마지막 user 메시지 사본에 붙이고, 지난 질문은 접두 없이 다시 싣는다. */
function buildAgentContextPrefix(
  userInput: string,
  recentContext: string,
  memories: string,
  now = new Date()
): string {
  const at = nowInZone(now);
  const feeling = nekoFeeling();
  const here = [
    `[지금] ${at.date}(${at.weekday}) ${at.time}`,
    todayLine(now),
    bornLine(now),
    feeling === "calm" ? "" : `지금 네 기분: ${FEELING_TEXT[feeling]}`,
    saidLine(now.getTime()), // 방금 말풍선으로 먼저 건넨 첫마디(30분 동안 — neko/said). 첫마디는 채팅 기록에 없다
  ].filter(Boolean).join("\n");
  const knowledge = buildKnowledgeSection(userInput);
  // 기억은 "참고" 로만 준다. 모델이 이걸 사용자가 방금 한 말로 착각하면
  // 엉뚱한 것을 확인 없이 실행한다.
  const recalled = memories ? `\n\n[예전에 기억해둔 것 — 참고만 해]\n${memories}` : "";
  return `${`${here}${knowledge}${recalled}`.replace(/^\n+/, "")}\n\n`;
}

/**
 * 큰 모델용. 지식·기억을 요청 시작 때 한 번 만들어 현재 질문에 붙인다(agent-loop).
 * 매 턴 "마지막 user 메시지" 에 붙이면 시각이 바뀌고 붙는 자리도 옮겨 가서(그림 검토
 * 메시지가 생기면 그쪽으로), 앞쪽이 바뀌어 생각 블록·프롬프트 캐시가 깨진다.
 */
export function agentContextPrefix(userInput: string, memories: string, now?: Date): string {
  return buildAgentContextPrefix(userInput, "", memories, now);
}

/** messages 배열에서 마지막 user 메시지 앞에 컨텍스트 프리픽스를 끼운다.
 *  멀티모달(content 배열)이면 맨 앞에 text 파트로 추가한다. */
function injectContextIntoLastUser(messages: LlmMessage[], prefix: string): LlmMessage[] {
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].role !== "user") continue;
    const c = out[i].content;
    out[i] = { ...out[i], content: prefixContent(c, prefix) };
    break;
  }
  return out;
}

function buildAgentMessages(
  messages: LlmMessage[],
  userInput: string,
  native: boolean,
  /** 떠올린 기억. null 이면 시각·지식·기억을 부르는 쪽이 질문에 이미 붙였다 */
  memories: string | null
): LlmMessage[] {
  // 최근 5개 user 메시지 텍스트를 context로 추출해 knowledge 주입에 활용
  const recentUserContext = messages
    .filter((m) => m.role === "user")
    .slice(-5)
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join(" ");
  // 시스템 프롬프트는 고정(캐시됨), 지식·기억은 현재 user 메시지에 붙인다.
  const systemMessage: LlmMessage = {
    role: "system",
    content: buildAgentSystemPrompt(native),
  };
  // 큰 모델은 agent-loop 가 현재 질문에 이미 붙였다(agentContextPrefix — memories 가 null).
  if (memories === null || isClaudeActive()) return [systemMessage, ...messages];
  const prefix = buildAgentContextPrefix(userInput, recentUserContext, memories);
  return [systemMessage, ...(prefix ? injectContextIntoLastUser(messages, prefix) : messages)];
}

export type AgentStepEvent =
  | { type: "thinking"; text: string }
  | { type: "delta"; text: string }
  | { type: "parsed"; parsed: ParsedAgentStep };

/**
 * agentStep 을 스트리밍으로 수행한다.
 *
 * 모델은 JSON 한 덩어리를 뱉지만, 그 안의 `finalAnswer` 문자열은 도착하는 대로
 * `delta` 로 흘려보낸다. 추가 LLM 호출 없이 진짜 스트리밍이 된다.
 * 최종 파싱은 기존 `parseAgentResponse` 가 그대로 담당하므로, 복구 파서가
 * 다른 답을 내놓더라도 소비자의 `done` 이벤트에서 내용이 덮어써져 자기교정된다.
 */
export async function* agentStepStream(
  messages: LlmMessage[],
  userInput = "",
  memories: string | null = "",
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<AgentStepEvent> {
  const allMessages = buildAgentMessages(messages, userInput, false, memories);
  // JSON 에서 thought 가 finalAnswer 보다 먼저 나온다. 둘 다 도착하는 대로 흘려
  // thought 는 "생각 중" 표시로, finalAnswer 는 답변으로 스트리밍한다.
  const thoughtStreamer = createJsonStringFieldStreamer("thought");
  const answerStreamer = createJsonStringFieldStreamer("finalAnswer");

  let raw = "";
  // 서버가 reasoning 을 별도 필드로 뽑아내면(`--reasoning-format` 이 none 이 아닐 때)
  // grammar 로 강제한 JSON 이 통째로 그쪽으로 간다. content 는 빈 채로 끝나므로
  // 이걸 안 받아두면 "응답을 해석하지 못했어" 로 죽는다.
  let reasoningRaw = "";
  let emitted = 0;
  try {
    for await (const chunk of fetchStream(
      allMessages,
      { max_tokens: agentMaxTokens(), grammar: AGENT_JSON_GRAMMAR },
      onUsage,
      signal
    )) {
      if (chunk.reasoning) {
        reasoningRaw += chunk.reasoning;
        yield { type: "thinking", text: chunk.reasoning };
      }
      if (!chunk.content) continue;
      raw += chunk.content;
      const thinking = thoughtStreamer.push(chunk.content);
      if (thinking) yield { type: "thinking", text: thinking };
      const delta = answerStreamer.push(chunk.content);
      if (delta) {
        emitted += delta.length;
        yield { type: "delta", text: delta };
      }
    }
  } catch (err) {
    // 이미 답을 흘려보낸 뒤 끊겼다면 되돌릴 수 없다. 그대로 올린다.
    if (emitted > 0) throw err;
    // 아직 아무것도 안 보냈으면 비스트리밍 경로로 한 번 더(이미지 폴백 포함).
    yield { type: "parsed", parsed: await agentStep(messages, userInput, memories, onUsage, signal) };
    return;
  }

  yield { type: "parsed", parsed: parseAgentResponse(raw.trim() ? raw : reasoningRaw) };
}

export async function agentStep(
  messages: LlmMessage[],
  userInput = "",
  memories: string | null = "",
  onUsage?: UsageCallback,
  signal?: AbortSignal
): Promise<ParsedAgentStep> {
  const allMessages = buildAgentMessages(messages, userInput, false, memories);

  try {
    const done = await completionMessage(
      allMessages,
      { grammar: AGENT_JSON_GRAMMAR },
      onUsage,
      signal
    );
    return parseAgentResponse(done.text.trim() ? done.text : done.reasoning);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 이미지 처리 실패 시 이미지를 빼고 재시도
    if (msg.includes("failed to process image") || msg.includes("500")) {
      const { messages: fallback, hadImages } = withoutImages(allMessages);
      if (hadImages) {
        const retry = await completionMessage(
          fallback,
          { grammar: AGENT_JSON_GRAMMAR },
          onUsage,
          signal
        );
        imagesRefused(err);
        return parseAgentResponse(retry.text.trim() ? retry.text : retry.reasoning);
      }
    }
    throw err;
  }
}

// ── Agent turn (native tool calling + json 폴백) ───────────────────────────────

/**
 * 한 턴의 스트리밍 이벤트. native 든 json 이든 소비자(agent-loop)는 같은 모양을 본다.
 *  - thinking: 모델의 사고 과정 (답변 아님)
 *  - delta:    답변 본문 조각
 *  - turn:     확정된 턴 (텍스트 + 툴 호출 목록)
 */
export type AgentTurnEvent =
  | { type: "thinking"; text: string }
  | { type: "delta"; text: string }
  | { type: "turn"; turn: AgentTurn };

/** 서버가 `tools` 파라미터를 거부했는가. 4xx 만 폴백 대상 — 5xx 는 일시적 장애다. */
function isNativeToolsRejected(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /LLM (stream )?error (400|404|422|501)\b/.test(msg);
}

function isImageError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("failed to process image") || msg.includes("500");
}

/** json 모드의 단일 스텝 결과를 공통 AgentTurn 으로 변환한다. */
function stepToTurn(parsed: ParsedAgentStep, seq: number): AgentTurn {
  // finalAnswer 가 있으면 tool 값과 무관하게 종료 턴이다(복구 파서가 둘 다 채우는 경우).
  if (parsed.tool === "none" || !parsed.tool || parsed.finalAnswer) {
    return { text: parsed.finalAnswer ?? parsed.thought, toolCalls: [] };
  }
  return {
    text: parsed.thought,
    toolCalls: [{ id: `json_${seq}`, name: parsed.tool, params: parsed.params }],
  };
}

/** native 비스트리밍 경로. 이미지 처리 실패 시 이미지를 빼고 한 번 재시도한다. */
async function nativeTurn(
  messages: LlmMessage[],
  userInput: string,
  memories: string | null,
  onUsage?: UsageCallback,
  signal?: AbortSignal
): Promise<AgentTurn> {
  const allMessages = buildAgentMessages(messages, userInput, true, memories);
  const params: LlmParams = { tools: buildToolSchemas(), kind: "chat" };

  const toTurn = ({ text, toolCalls, raw, cut }: LlmCompletion): AgentTurn => ({ text, toolCalls, ...(raw ? { raw } : {}), ...(cut ? { cut } : {}) });

  try {
    return toTurn(await completionMessage(allMessages, params, onUsage, signal));
  } catch (err) {
    if (!isImageError(err)) throw err;
    const { messages: fallback, hadImages } = withoutImages(allMessages);
    if (!hadImages) throw err;
    const turn = toTurn(await completionMessage(fallback, params, onUsage, signal));
    imagesRefused(err);
    return turn;
  }
}

/**
 * native 스트리밍 경로.
 *
 * 서버가 tool_calls 를 조각내서 보내므로 ToolCallAccumulator 로 조립한다. 툴 호출이
 * 하나도 없으면 흘려보낸 텍스트가 그대로 최종 답변이다.
 */
async function* nativeTurnStream(
  messages: LlmMessage[],
  userInput: string,
  memories: string | null,
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<AgentTurnEvent> {
  const allMessages = buildAgentMessages(messages, userInput, true, memories);
  const accumulator = new ToolCallAccumulator();
  let text = "";
  let raw: unknown[] | undefined;
  let cut = false;
  let emitted = 0;

  try {
    for await (const chunk of fetchStream(
      allMessages,
      { max_tokens: agentMaxTokens(), tools: buildToolSchemas(), kind: "chat" },
      onUsage,
      signal
    )) {
      if (chunk.reasoning) {
        emitted++;
        yield { type: "thinking", text: chunk.reasoning };
      }
      if (chunk.toolCalls) accumulator.push(chunk.toolCalls);
      if (chunk.raw) raw = chunk.raw;
      if (chunk.finishReason === "length") cut = true;
      if (chunk.content) {
        text += chunk.content;
        emitted++;
        yield { type: "delta", text: chunk.content };
      }
      if (chunk.done) break;
    }
  } catch (err) {
    // 이미 흘려보낸 뒤 끊겼다면 되돌릴 수 없다. 그대로 올린다.
    if (emitted > 0) throw err;
    yield { type: "turn", turn: await nativeTurn(messages, userInput, memories, onUsage, signal) };
    return;
  }

  yield { type: "turn", turn: { text: text.trim(), toolCalls: accumulator.finish(), ...(raw ? { raw } : {}), ...(cut ? { cut } : {}) } };
}

/**
 * 에이전트 한 턴 — 모드 선택과 폴백을 여기서 흡수한다.
 *
 * auto 모드에서 서버가 `tools` 를 거부하면(예: `--jinja` 없이 뜬 llama-server,
 * 툴 템플릿이 없는 모델) 이 세션 동안 json 모드로 강등하고 같은 턴을 다시 시도한다.
 * 아직 아무것도 흘려보내지 않은 시점에만 강등하므로 사용자에겐 이어져 보인다.
 */
export async function* agentTurnStream(
  messages: LlmMessage[],
  userInput = "",
  turnSeq = 0,
  memories: string | null = "",
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<AgentTurnEvent> {
  if (shouldUseNativeTools()) {
    let emitted = 0;
    try {
      for await (const ev of nativeTurnStream(messages, userInput, memories, onUsage, signal)) {
        emitted++;
        yield ev;
      }
      return;
    } catch (err) {
      // Claude 는 툴 호출을 늘 지원한다. 400 이 와도 툴 때문이 아니니 json 으로 내려가면 안 된다.
      if (emitted > 0 || isClaudeActive() || !isNativeToolsRejected(err)) throw err;
      console.warn("[tools] 서버가 native tool calling 을 거부해 json 모드로 강등:", err);
      useSettingsStore.getState().setNativeToolsDegraded(true);
    }
  }

  for await (const ev of agentStepStream(messages, userInput, memories, onUsage, signal)) {
    if (ev.type === "parsed") yield { type: "turn", turn: stepToTurn(ev.parsed, turnSeq) };
    else yield ev;
  }
}

// ── Chat response (streaming) ─────────────────────────────────────────────────

export function chatStream(
  messages: LlmMessage[],
  toolContext: string,
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<LlmStreamChunk> {
  const systemMessage: LlmMessage = { role: "system", content: buildChatSystemPrompt() };
  const contextMessage: LlmMessage | null = toolContext
    ? { role: "user", content: `[수집된 정보]\n${toolContext}` }
    : null;

  const allMessages: LlmMessage[] = [
    systemMessage,
    ...(contextMessage ? [contextMessage] : []),
    ...messages,
  ];

  return fetchStream(allMessages, { max_tokens: 512, kind: "chat-plain" }, onUsage, signal);
}


/**
 * 할 일이 뻔한 짧은 글 일(번역·요약·설명). 도구도 대화 기록도 없이 그 일만 시킨다.
 *
 * 채팅 시스템 프롬프트(도구 목록·말투·감정 표시 규칙)를 그대로 쓰면 4B 모델이 "번역 도구가 없어"
 * 하고 거절하거나 표·감정 표시를 덧붙였고, 생각 모드에선 512 토큰을 생각에 다 써 답이 안 나왔다.
 * 그 일 하나만 적은 짧은 지시 + 생각 끄기 + 낮은 온도로 4~7초 안에 답이 나온다(2026-10, Qwen3.5-4B).
 */
export function textTaskStream(
  system: string,
  text: string,
  onUsage?: UsageCallback,
  signal?: AbortSignal
): AsyncGenerator<LlmStreamChunk> {
  const messages: LlmMessage[] = [
    { role: "system", content: system },
    { role: "user", content: text },
  ];
  return fetchStream(messages, { max_tokens: 1024, temperature: 0.2, thinking: false, kind: "text-task" }, onUsage, signal);
}

// ── Context compaction ────────────────────────────────────────────────────────

/** Claude Code 방식의 컨텍스트 compact: 대화를 요약해서 반환한다. */
/**
 * 대화를 요약한다(밥 주기·자동 요약). Claude 프로필이면 Anthropic 의 서버 요약을 먼저 쓰고,
 * 요약이 안 나오면(거절·실패) 네코의 요약 프롬프트로 지금 모델에 시킨다.
 */
export async function summarizeConversation(messages: LlmMessage[], previousSummary?: string): Promise<string> {
  const claude = claudeModelOf(useSettingsStore.getState().llmUrl);
  if (claude) {
    const withPrevious: LlmMessage[] = previousSummary
      ? [{ role: "user", content: `[이전 대화 요약]\n${previousSummary}` }, { role: "assistant", content: "알겠어, 이전 내용 참고할게." }, ...messages]
      : messages;
    const summary = await claudeCompact(claude, withPrevious).catch(() => null);
    if (summary) return summary;
  }
  return compactMessages(messages, previousSummary);
}

export async function compactMessages(messages: LlmMessage[], previousSummary?: string): Promise<string> {
  const conversationText = messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => {
      const role = m.role === "user" ? "사용자" : "어시스턴트";
      const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
      return `[${role}]\n${content}`;
    })
    .join("\n\n");

  // Claude Code 의 컴팩션 요약과 같은 다섯 칸이다. "간결하게 요약해" 한 줄로
  // 시키면 모델이 무엇을 남길지 제 마음대로 고르고, 보통 다음에 할 일과 사용자가
  // 못 하게 한 것부터 빠진다 — 요약 뒤에 이어서 일하려면 그 둘이 제일 필요하다.
  const systemMsg: LlmMessage = {
    role: "system",
    content: `대화를 이어서 일할 수 있게 요약해. 한국어로, 아래 다섯 칸을 채워. 짧되 빠뜨리지 마.

1. 과제 — 사용자가 원한 것과 완료 기준, 중간에 바꾼 조건.
2. 현재 상태 — 끝낸 일, 만들거나 고친 파일(경로), 나온 결과물.
3. 알게 된 것 — 제약, 내린 결정, 해결한 오류, 실패해서 버린 접근.
4. 다음 할 일 — 남은 작업을 순서대로. 막힌 게 있으면 왜 막혔는지.
5. 지켜야 할 것 — 사용자 취향, 약속한 것. 사용자가 "하지 마" 라고 한 것과 보안 관련 지시는 줄이지 말고 원문 그대로 옮겨.`,
  };

  const prevSection = previousSummary
    ? `[이전 요약]\n${previousSummary}\n\n`
    : "";
  const userMsg: LlmMessage = {
    role: "user",
    content: `${prevSection}[새 대화]\n${conversationText}\n\n위 내용을 하나의 요약으로 합쳐줘.`,
  };

  return fetchCompletion([systemMsg, userMsg], { temperature: 0.3, max_tokens: 1024 });
}

// ── Health check ──────────────────────────────────────────────────────────────

export async function checkLlmHealth(): Promise<boolean> {
  try {
    const res = await llmFetch("/health", { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Model info ────────────────────────────────────────────────────────────────

export interface LlmModelInfo {
  id: string;
  /** llama.cpp /props 에서 추가 정보 */
  context_length?: number;
  n_params?: number;
}

/**
 * 마지막으로 확인한 모델의 컨텍스트 길이. `fetchLoadedModel` 이 채운다.
 *
 * 컨텍스트 예산을 짜려면 에이전트 루프도 이 값을 알아야 하는데, 매 턴 /props 를
 * 왕복할 이유는 없다. 앱이 시작할 때와 요청이 끝날 때마다 이미 부르고 있으니
 * 그 결과를 여기 캐시해 공유한다.
 */
let cachedContextLength: number | null = null;

/** llama.cpp 가 안 알려줄 때 쓸 값. 요즘 로컬 모델의 흔한 기본값. */
const DEFAULT_CONTEXT_LENGTH = 8192;

export function getModelContextLength(): number {
  // Claude 는 설정에서 고른 값을 바로 읽는다 — 바꾼 뒤 /props 를 다시 묻기 전에도 맞게.
  const claude = claudeModelOf(useSettingsStore.getState().llmUrl);
  if (claude) return claudeContextFor(claude);
  return cachedContextLength ?? DEFAULT_CONTEXT_LENGTH;
}

/**
 * 에이전트 채팅의 응답 한도. 큰 로컬 모델이면 서버가 알려 준 컨텍스트 크기를 따른다(사용자 결정 2026-12-23 — 2048 에서는 생각만 하다
 * 잘렸다). 저장된 설정값은 그대로 두고, 작은 모델·Claude·크기를 모르는 서버에서는 그 값을 쓴다. 설정 칸도 이 값을 보인다
 */
export function agentMaxTokens(): number {
  const auto = isBigModel() && !isClaudeActive() ? cachedContextLength : null;
  return auto ?? loadGenParams().max_tokens_agent;
}

export async function fetchLoadedModel(): Promise<LlmModelInfo | null> {
  const url = useSettingsStore.getState().llmUrl;
  let context: number | undefined;
  try {
    const res = await llmFetch("/v1/models", { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const data = await res.json() as { data?: Array<{ id: string; meta?: { n_params?: unknown } | null }> };
    const first = data.data?.[0];
    if (!first) return null;
    const count = (v: unknown) => (typeof v === "number" && v > 0 ? v : undefined);
    let params = count(first.meta?.n_params);
    // Try to get extra info from /props (llama.cpp specific)
    try {
      const propsRes = await llmFetch("/props", { signal: AbortSignal.timeout(2000) });
      if (propsRes.ok) {
        const props = await propsRes.json() as Record<string, unknown>;
        const dgs = props.default_generation_settings as Record<string, unknown> | undefined;
        const nCtx = typeof props.n_ctx === "number"
          ? props.n_ctx
          : typeof dgs?.n_ctx === "number"
          ? dgs.n_ctx
          : undefined;
        if (nCtx) cachedContextLength = nCtx;
        // 서버가 그림을 보는지(llama.cpp modalities). 바깥 서버만 적는다 — 못 보면 사진을 처음부터 뺀다(lib/imageBlock)
        const vision = (props.modalities as { vision?: unknown } | undefined)?.vision;
        if (outsideServer(url)) noteServerVision(url, typeof vision === "boolean" ? vision : undefined);
        params ??= count(props.total_params);
        context = nCtx;
      }
    } catch { /* props optional */ }
    // 큰 모델인가(isBigModel). 묻는 사이 주소가 바뀌었으면 딴 서버의 값이다
    if (useSettingsStore.getState().llmUrl === url && useSettingsStore.getState().modelParams !== (params ?? null)) {
      useSettingsStore.setState({ modelParams: params ?? null });
    }
    return { id: first.id, context_length: context, n_params: params };
  } catch {
    return null;
  }
}


// ── Warm-up ───────────────────────────────────────────────────────────────────

/** KV cache 초기화용 빈 요청. 첫 실제 대화 지연 제거. */
export async function warmUpModel(): Promise<boolean> {
  // Claude 엔 데울 KV 캐시가 없다. 보내 봐야 돈만 든다.
  if (isClaudeActive()) return true;
  try {
    const res = await llmFetch("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 1,
        stream: false,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
