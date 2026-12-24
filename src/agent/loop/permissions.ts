import { settingsApi } from "../../api/tauri";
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
    alwaysRules = new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    alwaysRules = new Set();
  }
  loaded = true;
}

export function isLoaded(): boolean {
  return loaded;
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
 * (메시지·메일 전송 등). 웹페이지에 숨은 지시에 모델이 조종당해도 되돌릴 수 없는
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
 * 단순한 코드는 **무엇을 실행하는지**로 묶는다. `git status` 를 승인했다고
 * `git push --force` 까지 열리면 안 되므로 shell 은 첫 두 토큰까지 본다
 * (`git status`, `brew install`). AppleScript 는 어느 앱을 조종하는지가 핵심이다.
 *
 * 이름 하나로 하는 일을 다 말할 수 없는 코드는 **코드 전체**에 묶는다(`…:exact:<코드>`).
 * 그 승인은 똑같은 코드에만 통한다. 애매하면 이쪽이다.
 */
export function execRuleKey(code: string, language: string): string {
  const lang = language.toLowerCase();
  const src = code.trim();
  if (lang === "applescript" || lang === "osascript") {
    if (!src) return "code.exec:applescript";
    const app = soleApp(src);
    if (app === null) return `code.exec:applescript${EXACT}${src}`;
    return app ? `code.exec:applescript:${app}` : "code.exec:applescript";
  }
  if (lang === "shell" || lang === "sh" || lang === "bash") {
    if (!src) return "code.exec:shell";
    return `code.exec:shell${simpleCommand(src) ?? `${EXACT}${src}`}`;
  }
  return `code.exec:${lang}`;
}

const EXACT = ":exact:";

/** 규칙 키에서 사람이 읽을 부분. `code.exec:shell:git status` → `git status`, 코드 전체 키는 그 코드. */
export function ruleLabel(ruleKey: string): string {
  const exact = /^code\.exec:(?:shell|applescript):exact:/.exec(ruleKey);
  if (exact) return ruleKey.slice(exact[0].length);
  return ruleKey.split(":").pop() || ruleKey;
}

/** 서브명령이 있는 도구는 두 토큰을 묶어야 의미가 산다. */
const SUBCOMMAND_TOOLS = new Set([
  "git", "brew", "npm", "npx", "pnpm", "yarn", "cargo", "docker", "kubectl", "gh", "pip", "pip3",
]);

/** 뒤에 받은 것을 대신 실행하는 명령. 이름만으로는 무엇이 도는지 알 수 없다. */
const RUNS_ANOTHER =
  /^(?:env|command|builtin|exec|eval|source|\.|time|timeout|nohup|nice|caffeinate|arch|xargs|script|ssh|sh|bash|zsh|dash|ksh|csh|tcsh|fish|osascript|swift|node|deno|bun|php|tclsh|expect|(?:python|perl|ruby|lua)[\d.]*)$/;

/** 단순한 한 줄 명령이면 `:<명령>`, 아니면 null. */
function simpleCommand(src: string): string | null {
  // 줄바꿈(스페이스·탭이 아닌 공백 전부), 잇기, 리다이렉트, 치환, 묶음
  if (/[^\S \t]|[;&|<>`$(){}]/.test(src)) return null;

  const tokens = src.split(/[ \t]+/);
  const head = tokens[0];
  // 이름이 글자 그대로가 아닌 것 — 대입, 경로, 따옴표, 이스케이프, 주석. 대문자도(맥은 이름의 대소문자를 안 가린다)
  if (!/^[a-z0-9_.+-]+$/.test(head) || RUNS_ANOTHER.test(head)) return null;
  if (head === "find" && /\s-(?:exec|ok|delete)/.test(src)) return null;
  if (!SUBCOMMAND_TOOLS.has(head) || tokens.length === 1) return `:${head}`;

  const sub = tokens[1];
  // 플래그가 앞서면 진짜 서브명령이 뒤에 숨는다. 플래그 하나뿐(`npm --version`)일 때만 이름으로 묶는다.
  if (sub.startsWith("-")) return tokens.length === 2 ? `:${head}` : null;
  return `:${head} ${sub}`;
}

/** 조종하는 앱이 하나면 그 이름, 앱을 안 부르면 "", 하나로 말할 수 없으면 null. */
function soleApp(src: string): string | null {
  // 다른 코드를 돌리거나 파일에 쓰는 말, 다른 앱을 대신 조종하는 앱, 낱말을 쪼개거나 가리는 표기
  if (/\b(?:script|javascript|write)\b|System Events|[¬«]|\(\*/i.test(src)) return null;

  const refs = src.match(/\b(?:application|app)\b/gi) ?? [];
  const names = [...src.matchAll(/\b(?:application|app)\s+"([^"\\\r\n]+)"/gi)].map((m) => m[1]);
  if (refs.length !== names.length || new Set(names).size > 1) return null;
  return names[0] ?? "";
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
