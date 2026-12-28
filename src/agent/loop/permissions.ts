import { settingsApi } from "../../api/tauri";
import { IS_PHONE } from "../../lib/platform";
import type { PermissionDecision } from "../types";

/**
 * 툴 실행 승인 규칙.
 *
 * 예전에는 `code.exec` 를 부를 때마다 확인 다이얼로그가 떴다. 같은 명령을 하루에
 * 스무 번 승인하게 만들면 사용자는 내용을 안 읽고 누르게 되고, 그러면 확인 창이
 * 방어 수단이 아니라 장식이 된다. 그래서 "이 세션 동안" / "항상" 을 둔다.
 *
 * 다만 `danger-patterns.ts` 에 걸린 코드는 어떤 규칙으로도 건너뛸 수 없다. 규칙을
 * 만드는 주체가 사용자가 아니라 프롬프트 인젝션일 수 있기 때문이다.
 */

export type { PermissionDecision };

const RULES_KEY = "permission_rules";
const WRITE_ROOTS_KEY = "fs_write_roots";

/** 앱을 껐다 켜면 사라지는 승인. */
const sessionRules = new Set<string>();

/** 영속 승인. DB 가 원본이고 이건 읽기 캐시다(hot path 에서 IPC 를 안 타려고). */
let alwaysRules = new Set<string>();
let loaded = false;

export async function loadPermissionRules(): Promise<void> {
  try {
    const raw = await settingsApi.get(RULES_KEY);
    const saved = raw ? (JSON.parse(raw) as string[]) : [];
    // 예전에 남긴 "모든 Python" 은 맥에서 이제 아무것도 허용하지 않는다(execRuleKey) — 목록에 보이면 켜져 있는 줄 안다
    alwaysRules = new Set(IS_PHONE ? saved : saved.filter((k) => !/^code\.exec:python3?$/.test(k)));
  } catch {
    alwaysRules = new Set();
  }
  loaded = true;
}

/** 이 규칙 키가 이미 승인돼 있는가. */
export function isAllowed(ruleKey: string): boolean {
  return sessionRules.has(ruleKey) || alwaysRules.has(ruleKey);
}

/** 사용자의 선택을 기록한다. allow_once 는 아무것도 남기지 않는다. */
export async function remember(ruleKey: string, decision: PermissionDecision): Promise<void> {
  if (decision === "allow_session") {
    sessionRules.add(ruleKey);
    return;
  }
  if (decision !== "allow_always") return;

  alwaysRules.add(ruleKey);
  await settingsApi.set(RULES_KEY, JSON.stringify([...alwaysRules])).catch(() => {});
}

/** 테스트·설정 화면용. */
export function listAlwaysRules(): string[] {
  return [...alwaysRules].sort();
}

export async function forgetAlwaysRule(ruleKey: string): Promise<void> {
  alwaysRules.delete(ruleKey);
  await settingsApi.set(RULES_KEY, JSON.stringify([...alwaysRules])).catch(() => {});
}

export function clearSessionRules(): void {
  sessionRules.clear();
}

/**
 * 오토모드 — 확인 창 없이 실행한다.
 *
 * 그래도 건너뛰지 않는 것: 위험 패턴(`danger-patterns.ts`)과 밖으로 내보내는 동작
 * (메시지·메일·파일 전송 등), 아직 허용한 적 없는 MCP 도구(무엇을 하는지 앱이 모른다). 웹페이지에 숨은 지시에 모델이 조종당해도 되돌릴 수 없는
 * 일은 일어나지 않게 하려는 것이다. 자격증명 경로는 백엔드가 막으니 여기와 무관하다.
 *
 * 저장하지 않는다. 앱을 끄면 꺼진다 — 켜둔 걸 잊는 게 가장 위험해서.
 */
let autoApprove = false;

export function isAutoApprove(): boolean {
  return autoApprove;
}

export function setAutoApprove(on: boolean): void {
  autoApprove = on;
}

// ── 규칙 키 ───────────────────────────────────────────────────────────────────

/**
 * code.exec 의 규칙 키.
 *
 * 기본은 **코드 전체**다(`…:exact:<코드>`). 그 승인은 똑같은 코드에만 통한다.
 * 이름으로 묶는 것은 이름이 하는 일을 다 말해 주는 코드뿐이다 — 셸은 읽기만 하는 명령
 * 몇 개(`SHELL_READS`), AppleScript 는 앱 하나만 조종하는 것. 셸은 작업 폴더를 정해 줬으면
 * 폴더도 같아야 한다. Python 은 이름으로 묶을 것이 없어 늘 코드 전체다 — 언어로 묶으면 한 번의 "항상" 이 파일을 읽어
 * 밖으로 보내는 코드까지 허용한다(사용자 결정 2026-12-28).
 */
export function execRuleKey(code: string, language: string, workDir?: string | null): string {
  const lang = language.toLowerCase();
  const src = code.trim();
  const dir = workDir?.trim();
  const at = dir ? `@${JSON.stringify(dir)}` : "";
  const exact = `:exact${at}:${src}`;
  if (lang === "applescript" || lang === "osascript") {
    if (!src) return "code.exec:applescript";
    const app = soleApp(src);
    return `code.exec:applescript${app ? `:${app}` : exact}`;
  }
  if (lang === "shell" || lang === "sh" || lang === "bash") {
    if (!src) return "code.exec:shell";
    const name = readCommand(src);
    return `code.exec:shell${name ? `${at}:${name}` : exact}`;
  }
  const name = lang === "python3" ? "python" : lang;
  // 폰의 Python 은 앱 안의 격리된 곳에서 돈다(네트워크·기기 파일 없음, lib/sandbox/pyBox). 언어로 묶어도 나갈 길이 없다
  if (!src || (IS_PHONE && name === "python")) return `code.exec:${name}`;
  return `code.exec:${name}${exact}`;
}

/** 규칙 키에서 사람이 읽을 부분. `code.exec:shell:ls` → `ls`, 코드 전체 키는 그 코드. */
export function ruleLabel(ruleKey: string): string {
  if (ruleKey.startsWith(MCP_RULE)) {
    try {
      const [server, tool] = JSON.parse(ruleKey.slice(MCP_RULE.length)) as string[];
      return `${server} › ${tool}`;
    } catch {
      return ruleKey;
    }
  }
  // 이름에도 `:` 가 들 수 있으니 앞머리만 뗀다
  const head = /^code\.exec:(?:shell|applescript|python)(?::exact)?(?:@"(?:[^"\\]|\\.)*")?:/.exec(ruleKey);
  if (head) return ruleKey.slice(head[0].length);
  return ruleKey.split(":").pop() || ruleKey;
}

/**
 * 이름으로 묶는 셸 명령과 아는 옵션. 인자로 다른 프로그램을 돌릴 수도, 파일을 쓸 수도 없는
 * 명령만 넣는다. 애매하면 넣지 않는다.
 */
const SHELL_READS = new Map<string, RegExp>([
  ["ls", /^-[1AFGRSTacdhilnoprstu]+$/],
  ["cat", /^-[benstuv]+$/],
  ["head", /^-(?:\d+|[cn]\d*)$/],
  ["tail", /^-(?:\d+|[cn]\d*|[Ffqr])$/],
  ["wc", /^-[Lclmw]+$/],
  ["grep", /^-(?:[EFHILRchilnoqrsvwx]+|[ABCm]\d*|e|-(?:include|exclude|exclude-dir|color)(?:=.*)?)$/],
  ["du", /^-(?:[HLacghkmsx]+|d\d*)$/],
  ["df", /^-[Hghiklm]+$/],
  ["stat", /^-(?:[Llrsx]+|f)$/],
]);

/** 아는 옵션만 붙은 한 줄짜리 읽기 명령이면 그 이름, 아니면 null. */
function readCommand(src: string): string | null {
  // 줄바꿈(스페이스·탭이 아닌 공백 전부), 잇기, 리다이렉트, 치환, 묶음
  if (/[^\S \t]|[;&|<>`$(){}]/.test(src)) return null;

  const name = src.split(/[ \t]/, 1)[0];
  const known = SHELL_READS.get(name);
  if (!known) return null;
  // 셸이 벗겨 낼 따옴표·이스케이프를 걷고 본다
  const options = src.replace(/["'\\]/g, "").split(/[ \t]+/).filter((t) => t.startsWith("-"));
  return options.every((o) => known.test(o)) ? name : null;
}

/** 다른 앱이나 코드를 대신 돌리는 앱. 이름이 하는 일을 말해 주지 않는다. */
const PROXY_APPS = /^(?:System Events|Finder|Terminal|iTerm2?|Script Editor|Shortcuts(?: Events)?|Automator)(?:\.app)?$/i;

/** 조종하는 앱이 딱 하나고 하는 일이 그 앱 안에 머물면 그 이름, 아니면 null. */
function soleApp(src: string): string | null {
  // 다른 코드를 돌리거나 파일·클립보드·주소를 건드리는 말, 다른 앱을 대신 조종하는 앱, 낱말을 쪼개거나 가리는 표기
  if (/\b(?:script|javascript|write|read|access|eof|clipboard|mount|location|open|launch|run)\b|System Events|[¬«]|\(\*/i.test(src)) return null;

  const refs = src.match(/\b(?:application|app)\b/gi) ?? [];
  const names = [...src.matchAll(/\b(?:application|app)\s+"([^"\\\r\n]+)"/gi)].map((m) => m[1]);
  if (refs.length !== names.length || new Set(names).size > 1) return null;
  // 경로·주소로 가리킨 앱은 이름을 견줄 수 없다
  if (!names[0] || /[/:]/.test(names[0]) || PROXY_APPS.test(names[0])) return null;
  return names[0];
}

/**
 * MCP 도구의 규칙 키: 서버 이름·도구 이름·그 서버가 무엇인지(명령이나 주소)의 지문. 명령·주소를 바꾸면 다른 서버라 다시
 * 묻는다. 명령엔 열쇠가 들어 있을 수 있어 그대로 적지 않고 지문만 둔다 — 키는 확인 창과 설정 화면에 보인다.
 */
export function mcpRuleKey(server: string, tool: string, where: string): string {
  return `${MCP_RULE}${JSON.stringify([server, tool, fingerprint(where)])}`;
}
const MCP_RULE = "mcp:";

function fingerprint(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/**
 * 파일 쓰기의 규칙 키는 **부모 디렉토리**다. 파일 하나를 승인했다고 그 파일만
 * 열어두면 규칙이 수백 개로 늘어 아무 의미가 없다.
 */
export function writeRuleKey(path: string): string {
  return `fs.write:${parentDir(path)}`;
}

export function parentDir(path: string): string {
  const idx = path.lastIndexOf("/");
  if (idx <= 0) return "/";
  return path.slice(0, idx);
}

/**
 * "항상 허용" 된 쓰기 경로는 Rust 쪽 승인 루트로도 넘어가야 한다. 그래야 다음부터
 * 백엔드가 `approved` 없이도 통과시킨다.
 */
export async function addWriteRoot(dir: string): Promise<void> {
  try {
    const raw = await settingsApi.get(WRITE_ROOTS_KEY);
    const roots = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    roots.add(dir);
    await settingsApi.set(WRITE_ROOTS_KEY, JSON.stringify([...roots]));
  } catch {
    // 실패해도 치명적이지 않다 — 다음번에 다시 확인을 물을 뿐이다.
  }
}
