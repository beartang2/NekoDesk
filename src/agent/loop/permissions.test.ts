import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../api/tauri", () => ({
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
}));

import {
  execRuleKey,
  mcpRuleKey,
  ruleLabel,
  parentDir,
  writeRuleKey,
  isAllowed,
  remember,
  clearSessionRules,
  listAlwaysRules,
  forgetAlwaysRule,
  loadPermissionRules,
} from "./permissions";

beforeEach(() => clearSessionRules());

describe("execRuleKey", () => {
  it.each([
    ["ls", "ls"],
    ["  ls\t-la /tmp \n", "ls"],
    ["cat -n a.txt", "cat"],
    ["head -n 5 a.txt", "head"],
    ["head -20 a.txt", "head"],
    ["tail -n +3 a.txt", "tail"],
    ["wc -l a.txt", "wc"],
    ['grep -rn --include="*.md" -A3 "a b" .', "grep"],
    ["du -sh -d 1 .", "du"],
    ["df -h", "df"],
    ["stat -f %z a.txt", "stat"],
  ])("읽기만 하는 셸 명령은 이름으로 묶는다: %s", (code, name) => {
    expect(execRuleKey(code, "shell")).toBe(`code.exec:shell:${name}`);
    expect(execRuleKey(code, "bash")).toBe(`code.exec:shell:${name}`);
  });

  it.each([
    ["모르는 짧은 옵션", "ls -Z"],
    ["모르는 긴 옵션", "grep --unknown a b"],
    ["아는 것과 붙여 쓴 모르는 옵션", "ls -lZ"],
    ["따옴표 친 모르는 옵션", 'ls "-Z"'],
    ["이스케이프한 모르는 옵션", "ls \\-Z"],
    ["잇기 ;", "ls; pwd"],
    ["잇기 &&", "ls && pwd"],
    ["파이프", "cat a.txt | grep x"],
    ["뒤로 돌리기", "ls & pwd"],
    ["리다이렉트", "ls > a.txt"],
    ["입력 리다이렉트", "cat < a.txt"],
    ["여러 줄", "ls\npwd"],
    ["CR 로 나눈 줄", "ls\rpwd"],
    ["주석 뒤 명령", "# 설명\n\nls -la"],
    ["치환 $( )", "ls $(pwd)"],
    ["치환 백틱", "ls `pwd`"],
    ["변수", "ls $HOME"],
    ["묶음", "{ ls }"],
    ["대입", "FOO=1 ls"],
    ["경로", "/bin/ls"],
    ["따옴표 친 이름", "'ls' a"],
    ["대문자 이름", "LS a"],
  ])("읽기 명령이라도 %s — 코드 전체에 묶는다", (_, code) => {
    expect(execRuleKey(code, "shell")).toBe(`code.exec:shell:exact:${code}`);
  });

  it.each([
    "git status", "git clone a", "git config a b", "git submodule update", "git diff",
    "docker run a", "docker exec a b", "kubectl exec a", "npm exec a", "npm run build", "npx a", "cargo run",
    "brew install a", "python3 a.py", "env ls", "find . -name a", "sort a.txt", "sed -n 1p a.txt", "tar -tf a.tar",
    "curl https://example.com", "make", "constructor",
  ])("목록에 없는 셸 명령은 코드 전체에 묶는다: %s", (code) => {
    expect(execRuleKey(code, "shell")).toBe(`code.exec:shell:exact:${code}`);
  });

  it.each(["ls -la", "ls && pwd"])("작업 폴더가 다르면 키도 다르다: %s", (code) => {
    const at = (dir?: string) => execRuleKey(code, "shell", dir);
    expect(new Set([at("/a"), at("/b"), at()]).size).toBe(3);
    expect(at(" ")).toBe(at());
  });

  it("코드 전체 키는 글자 하나만 달라도 다른 키다", () => {
    expect(execRuleKey("ls && pwd", "shell")).not.toBe(execRuleKey("ls && pwd x", "shell"));
  });

  it("AppleScript 는 조종하는 앱으로 묶는다", () => {
    expect(execRuleKey('tell application "Music" to play', "applescript")).toBe(
      "code.exec:applescript:Music"
    );
  });

  it("AppleScript 는 여러 줄이어도 앱이 하나면 그 앱이다", () => {
    expect(
      execRuleKey('tell application "Music"\n  play\nend tell\ntell app "Music" to pause', "osascript")
    ).toBe("code.exec:applescript:Music");
  });

  it.each([
    ["앱이 둘", 'tell application "Music" to play\ntell application "Notes" to activate'],
    ["줄여 쓴 둘째 앱", 'tell application "Music" to play\ntell app "Notes" to activate'],
    ["글자 그대로가 아닌 앱", 'set x to "Notes"\ntell application x to activate'],
    ["id 로 부른 앱", 'tell application id "com.apple.Notes" to activate'],
    ["셸", 'tell application "Music" to play\ndo shell script "date"'],
    ["띄어 쓴 셸", 'do  shell\tscript "date"'],
    ["다른 스크립트", 'tell application "Music" to play\nrun script "1"'],
    ["앱 안의 JavaScript", 'tell application "Safari" to do JavaScript "1" in document 1'],
    ["System Events", 'tell application "System Events" to get name of every process'],
    ["앱을 안 부르는 것", "beep"],
    ["대신 돌리는 앱", 'tell application "Finder" to activate'],
    ["여는 말", 'tell application "Music" to open x'],
    ["경로로 부른 앱", 'tell application "/Applications/Music.app" to play'],
    ["클립보드", 'tell application "Music" to set x to the clipboard'],
    ["주소 열기", 'tell application "Music" to play\nopen location "https://example.com"'],
    ["줄 잇기", 'do ¬\nshell ¬\nscript "date"'],
  ])("AppleScript %s — 코드 전체에 묶는다", (_, code) => {
    expect(execRuleKey(code, "applescript")).toBe(`code.exec:applescript:exact:${code}`);
  });

  it("빈 코드도 키가 있다", () => {
    expect(execRuleKey(" ", "shell")).toBe("code.exec:shell");
    expect(execRuleKey(" ", "applescript")).toBe("code.exec:applescript");
  });

  it("Python 은 늘 코드 전체에 묶는다 — 하나를 허용했다고 다른 코드가 지나가지 않는다", () => {
    expect(execRuleKey("print(1)", "python")).toBe("code.exec:python:exact:print(1)");
    expect(execRuleKey("print(1)", "python3")).toBe(execRuleKey(" print(1)\n", "python"));
    expect(execRuleKey("print(1)", "python", "/a")).not.toBe(execRuleKey("print(1)", "python"));
    expect(ruleLabel(execRuleKey("a = {1: 2}\nprint(a)", "python", "/a"))).toBe("a = {1: 2}\nprint(a)");
  });

  it("폰의 Python 은 격리돼 있어 언어로 묶는다", async () => {
    vi.resetModules();
    vi.doMock("../../lib/platform", () => ({ IS_PHONE: true }));
    const phone = await import("./permissions");
    expect(phone.execRuleKey("print(1)", "python")).toBe("code.exec:python");
    vi.doUnmock("../../lib/platform");
    vi.resetModules();
  });
});

describe("mcpRuleKey", () => {
  const key = mcpRuleKey("메모", "note.add", "npx -y memo --key s3cret");

  it("서버·도구·명령 중 하나만 달라도 다른 키다", () => {
    expect(new Set([
      key,
      mcpRuleKey("메모2", "note.add", "npx -y memo --key s3cret"),
      mcpRuleKey("메모", "note.delete", "npx -y memo --key s3cret"),
      mcpRuleKey("메모", "note.add", "npx -y other"),
    ]).size).toBe(4);
    expect(mcpRuleKey("메모", "note.add", "npx -y memo --key s3cret")).toBe(key);
  });

  it("이름을 이어 붙여 남의 키를 흉내 낼 수 없다", () => {
    expect(mcpRuleKey('a","b', "c", "w")).not.toBe(mcpRuleKey("a", 'b","c', "w"));
  });

  it("보이는 이름은 서버와 도구다. 명령(열쇠가 들어 있을 수 있다)은 키에 안 남는다", () => {
    expect(ruleLabel(key)).toBe("메모 › note.add");
    expect(key).not.toContain("s3cret");
    expect(ruleLabel("mcp:깨진 값")).toBe("mcp:깨진 값");
  });
});

describe("ruleLabel", () => {
  it("마지막 조각을, 코드 전체 키는 코드를 처음부터 보인다", () => {
    expect(ruleLabel("code.exec:shell:git status")).toBe("git status");
    expect(ruleLabel("code.exec:shell:npx foo:bar")).toBe("npx foo:bar");
    expect(ruleLabel("fs.write:/tmp/neko")).toBe("/tmp/neko");
    expect(ruleLabel("ledger.recurring:add:a")).toBe("a");
    expect(ruleLabel("code.exec:applescript")).toBe("applescript");
    expect(ruleLabel("code.exec:python")).toBe("python");
    expect(ruleLabel(execRuleKey("ls a:b && pwd", "shell"))).toBe("ls a:b && pwd");
  });
});

describe("ruleLabel — 이름을 자르지 않는다", () => {
  it.each([
    ["ls -la", "shell", undefined, "ls"],
    ["ls -la", "shell", '/a":b', "ls"],
    ["npx foo:bar x", "shell", undefined, "npx foo:bar x"],
    ['tell application "Music" to play', "applescript", undefined, "Music"],
    ["ls a:b && pwd", "shell", undefined, "ls a:b && pwd"],
    ["ls a:b && pwd", "shell", "/a:b", "ls a:b && pwd"],
  ])("%s (%s, %s)", (code, lang, dir, label) => {
    expect(ruleLabel(execRuleKey(code, lang, dir))).toBe(label);
  });
});

describe("writeRuleKey", () => {
  it("파일이 아니라 부모 디렉토리로 묶는다", () => {
    expect(writeRuleKey("/Users/kim/notes/a.md")).toBe("fs.write:/Users/kim/notes");
    expect(writeRuleKey("/Users/kim/notes/b.md")).toBe(writeRuleKey("/Users/kim/notes/a.md"));
  });

  it("루트 직하도 다룬다", () => {
    expect(parentDir("/a.txt")).toBe("/");
  });
});

describe("승인 기억", () => {
  it("allow_once 는 아무것도 남기지 않는다", async () => {
    await remember("code.exec:shell:ls", "allow_once");
    expect(isAllowed("code.exec:shell:ls")).toBe(false);
  });

  it("allow_session 은 세션 동안만 유효하다", async () => {
    await remember("code.exec:shell:ls", "allow_session");
    expect(isAllowed("code.exec:shell:ls")).toBe(true);
    clearSessionRules();
    expect(isAllowed("code.exec:shell:ls")).toBe(false);
  });

  it("allow_always 는 세션 초기화에도 살아남고 목록에 나온다", async () => {
    await remember("code.exec:shell:git status", "allow_always");
    clearSessionRules();
    expect(isAllowed("code.exec:shell:git status")).toBe(true);
    expect(listAlwaysRules()).toContain("code.exec:shell:git status");

    await forgetAlwaysRule("code.exec:shell:git status");
    expect(isAllowed("code.exec:shell:git status")).toBe(false);
  });

  it("예전에 남긴 '모든 Python' 은 불러올 때 버린다", async () => {
    const { settingsApi } = await import("../../api/tauri");
    vi.mocked(settingsApi.get).mockResolvedValueOnce(JSON.stringify(["code.exec:python", "code.exec:shell:ls"]));
    await loadPermissionRules();
    expect(listAlwaysRules()).toEqual(["code.exec:shell:ls"]);
    expect(isAllowed(execRuleKey("print(1)", "python"))).toBe(false);
    await forgetAlwaysRule("code.exec:shell:ls");
  });

  it("deny 는 승인으로 기록되지 않는다", async () => {
    await remember("code.exec:shell:rm", "deny");
    expect(isAllowed("code.exec:shell:rm")).toBe(false);
  });
});
