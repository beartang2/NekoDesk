import { skillsApi } from "../../api/tauri";
import systemKnowledge      from "./applescript/system.md?raw";
import musicKnowledge       from "./applescript/music.md?raw";
import finderKnowledge      from "./applescript/finder.md?raw";
import browserKnowledge     from "./applescript/browser.md?raw";
import uiKnowledge          from "./applescript/ui.md?raw";
import appsKnowledge        from "./applescript/apps.md?raw";
import mailCalendarKnowledge from "./applescript/mail-calendar.md?raw";
import messagesKnowledge     from "./applescript/messages.md?raw";
import drawingKnowledge      from "./drawing.md?raw";
import drawingProKnowledge   from "./drawing-pro.md?raw";
import newsKnowledge         from "./news.md?raw";
import { canSeeImages, isBigModel, isNewsReady } from "../../stores/settingsStore";
import { IS_PHONE } from "../../lib/platform";
import { appleCalLinked } from "../../lib/apple/appleCal";
import { useNekoStore } from "../../neko/nekoStore";
import { lookText } from "../../neko/look/summarize";

interface KnowledgeEntry {
  name: string;
  /** 한 줄 요약. 스킬 목록(프롬프트)에 이름 옆에 실린다 — 짧게. */
  description: string;
  content: string;
  /**
   * 큰 모델(isBigModel)이 읽을 본문. 없으면 content.
   * 작은 모델용 본문은 실패에서 배운 제약(필터·마스크 금지, 짧은 path)이라 큰 모델에겐 족쇄다.
   */
  strongContent?: string;
}

function bodyOf(e: KnowledgeEntry): string {
  let text = fillNekoLook((isBigModel() && e.strongContent) || e.content);
  // 애플 캘린더를 연결했으면 AppleScript 캘린더 길은 빼고 준다 — 일정 도구(고른 캘린더만, 고치기·지우기는 확인)를 건너뛰지 않게
  // (docs/neko-apple-calendar.md §1.4). Mail·Messages 는 그대로
  if (appleCalLinked && e.content === mailCalendarKnowledge) text = withoutCalendar(text);
  // 폰엔 fs.read 가 없다: 그린 코드(.py)는 같은 파이썬 안에서 연다(lib/pyBox 가 지난 그림·코드를 남겨 둔다)
  // 폰엔 image.trace 도 없다: 밑그림은 직접 보고 뜬다
  return IS_PHONE ? text.split("fs.read 로 읽어").join("open() 으로 읽어").replace(/`image\.trace`/g, "(폰에는 없는 image.trace — 그림을 직접 보고 자세·비율을 잡는다)") : text;
}

/**
 * `{{NEKO_LOOK}}` 를 네코가 제 모습을 아는 길로 바꾼다. 그림을 볼 수 있는 모델(canSeeImages)은 제 모습 그림을 보러 가고(neko.self portrait —
 * 제 모습을 그릴 때만 부르니 다른 그림엔 그림 토큰이 안 든다), 그 밖엔 글로 쓴 지금 모습(nekoStore, 꾸미기 창에서 고른 것)이다.
 * 읽을 때마다 바꿔서 꾸미기에서 바꾸면 다음 그림부터 따른다. 시스템 프롬프트가 아니라 이 지식을 읽을 때만 실린다.
 */
export function fillNekoLook(text: string): string {
  if (!text.includes("{{NEKO_LOOK}}")) return text;
  const look = canSeeImages()
    ? "그리기 전에 `neko.self` 를 `portrait: true` 로 불러 네 모습 그림을 보고, 같이 온 색값을 쓴다."
    : `지금 모습은 ${lookText(useNekoStore.getState().appearance)}.`;
  return text.split("{{NEKO_LOOK}}").join(`${look} 외곽선은 #212121.`);
}

/** `## Calendar` 절(다음 `## ` 전까지)을 뺀다 */
export function withoutCalendar(text: string): string {
  return text.replace(/^## Calendar[^\n]*\n[\s\S]*?(?=^## )/m, "");
}

/** 뉴스 도구가 보일 때만 목록에 싣는다(isNewsReady) — 안 쓰는 사용자의 시스템 프롬프트가 늘지 않게 */
const NEWS_SKILL = "뉴스쓰기";

const KNOWLEDGE_MAP: KnowledgeEntry[] = [
  {
    name: "그림그리기",
    description: "SVG 로 그림·아이콘·캐릭터 그리기",
    content: drawingKnowledge,
    strongContent: drawingProKnowledge,
  },
  {
    name: NEWS_SKILL,
    description: "사이트 글 섹션에 올릴 기사 조사·쓰기",
    content: newsKnowledge,
  },
  {
    name: "AppleScript/시스템",
    description: "볼륨·밝기·다크모드·스크린샷·배터리·클립보드",
    content: systemKnowledge,
  },
  {
    name: "AppleScript/Music",
    description: "Music 앱 재생·플레이리스트·추천",
    content: musicKnowledge,
  },
  {
    name: "AppleScript/Finder",
    description: "파일·폴더 복사·이동·삭제",
    content: finderKnowledge,
  },
  {
    name: "AppleScript/브라우저",
    description: "Safari·Chrome 탭·URL·페이지",
    content: browserKnowledge,
  },
  {
    name: "AppleScript/UI자동화",
    description: "키보드·마우스·메뉴·대화상자 조작, TTS",
    content: uiKnowledge,
  },
  {
    name: "AppleScript/앱제어",
    description: "앱 실행·종료·숨기기",
    content: appsKnowledge,
  },
  {
    name: "AppleScript/메일·캘린더",
    description: "Mail·Calendar 읽기·쓰기",
    content: mailCalendarKnowledge,
  },
  {
    name: "AppleScript/Messages",
    description: "iMessage·SMS 보내기",
    content: messagesKnowledge,
  },
];

/**
 * 사용자가 `~/.nekodesk/skills/*.md` 에 넣어둔 지식.
 *
 * 내장 지식은 빌드에 박혀 있어 못 고친다. 이건 앱 시작 때 한 번 읽어 같은 목록에
 * 합류시킨다. 파일을 고쳤으면 `reloadUserSkills()` 로 다시 읽는다.
 */
let userSkills: KnowledgeEntry[] = [];

export async function reloadUserSkills(): Promise<number> {
  try {
    const loaded = await skillsApi.load();
    // IPC 경계다. 배열이 아닌 게 오면 buildKnowledgeSection 의 전개가 터지고,
    // 그건 요청마다 지나는 길이라 대화 전체가 "LLM 연결 실패" 로 죽는다.
    userSkills = Array.isArray(loaded) ? loaded : [];
  } catch {
    userSkills = []; // 지식은 부가 기능이다. 못 읽어도 대화는 계속돼야 한다.
  }
  return userSkills.length;
}

/** "/이름 ..." 으로 시작하면 그 이름. Claude Code 의 슬래시 스킬 호출과 같다. */
function slashSkillName(userInput: string): string | null {
  return /^\s*\/(\S+)/.exec(userInput)?.[1] ?? null;
}

/** 이름으로 지식 하나를 찾는다. 대소문자·앞뒤 공백·선행 슬래시를 무시한다. */
function findKnowledge(name: string): KnowledgeEntry | undefined {
  const q = name.trim().toLowerCase().replace(/^\//, "");
  if (!q) return undefined;
  const all = [...userSkills, ...KNOWLEDGE_MAP];
  // 정확히 맞는 게 우선. 없으면 부분 일치 — 모델이 "AppleScript" 만 적기도 한다.
  return all.find((e) => e.name.toLowerCase() === q) ?? all.find((e) => e.name.toLowerCase().includes(q));
}

/**
 * `skill.read` 툴이 쓴다. 모델이 목록을 보고 필요하다고 판단했을 때만 불린다.
 */
export function readKnowledge(name: string): { name: string; content: string } | null {
  const hit = findKnowledge(name);
  return hit ? { name: hit.name, content: bodyOf(hit).trim() } : null;
}

/**
 * 사용자가 "/이름" 으로 직접 부른 지식만 프롬프트에 붙인다.
 *
 * 예전에는 엔트리마다 키워드 표를 달아 사용자 말과 맞춰보고 자동으로 붙였다.
 * 표에 없는 말로 물으면 안 걸리고("자화상 그려줘" 는 걸리는데 "네 모습 보여줘" 는
 * 안 걸림), 엉뚱하게 걸리면 컨텍스트만 먹었다. 지금은 시스템 프롬프트의 목록을
 * 보고 모델이 `skill.read` 로 직접 읽는다 — 언제 필요한지는 모델이 판단한다.
 * 이 함수는 사용자가 명시적으로 부르는 경로만 남긴 것이다.
 */
export function buildKnowledgeSection(userInput: string): string {
  const name = slashSkillName(userInput);
  if (!name) return "";
  const entry = findKnowledge(name);
  if (!entry) return "";
  return `\n\n## 참고 지식 (사용자가 /${entry.name} 으로 직접 불렀어)\n### ${entry.name}\n${bodyOf(entry).trim()}`;
}

/**
 * 시스템 프롬프트에 실을 스킬 목록 — 이름과 한 줄 요약만.
 *
 * Claude Code 가 스킬을 다루는 방식이다: 목록(가벼움)은 늘 보이고, 본문(무거움)은
 * 모델이 `skill.read` 로 부를 때만 온다. 목록이 있어야 모델이 "이런 건 할 줄 안다"
 * 고 답할 수 있고, 사용자도 무엇을 "/이름" 으로 부를 수 있는지 안다.
 */
export function buildSkillIndex(): string {
  // 폰엔 AppleScript 가 없다(code.exec 는 Python 만): 목록에서 뺀다
  const news = isNewsReady();
  return [...userSkills, ...KNOWLEDGE_MAP.filter((e) => !(IS_PHONE && e.name.startsWith("AppleScript/")) && (news || e.name !== NEWS_SKILL))]
    .map(({ name, description }) => (description ? `- ${name}: ${description}` : `- ${name}`))
    .join("\n");
}
