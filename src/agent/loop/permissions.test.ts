import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../api/tauri", () => ({
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
}));

import {
  execRuleKey,
  ruleLabel,
  parentDir,
  writeRuleKey,
  isAllowed,
  remember,
  clearSessionRules,
  listAlwaysRules,
  forgetAlwaysRule,
} from "./permissions";

beforeEach(() => clearSessionRules());

describe("execRuleKey", () => {
  it("셸은 도구+서브명령까지 묶는다 — status 승인이 push 를 열면 안 된다", () => {
    expect(execRuleKey("git status", "shell")).toBe("code.exec:shell:git status");
    expect(execRuleKey("git push --force", "shell")).toBe("code.exec:shell:git push");
    expect(execRuleKey("git status", "shell")).not.toBe(execRuleKey("git push", "shell"));
  });

  it("서브명령이 없는 도구는 이름만", () => {
    expect(execRuleKey("ls -la /tmp", "shell")).toBe("code.exec:shell:ls");
    expect(execRuleKey("  ls\t-la \n", "bash")).toBe("code.exec:shell:ls");
  });

  it.each([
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
    ["대입", "FOO=1 BAR=2 npm run build"],
    ["경로", "/usr/bin/curl https://x"],
    ["상대 경로", "./ls"],
    ["따옴표 친 이름", "'ls' a"],
    ["이스케이프한 이름", "l\\s a"],
    ["다른 명령을 돌리는 명령", "env ls"],
    ["대문자 이름", "ENV ls"],
    ["인터프리터", "python3.12 a.py"],
    ["find 의 실행", "find . -name a -exec ls +"],
    ["따옴표 섞인 find 옵션", 'find . -"exec" ls +'],
    ["이스케이프 섞인 find 옵션", "find . -e\\xec ls +"],
    ["모르는 find 옵션", "find . -fprint a"],
    ["다른 프로그램을 부르는 옵션", "git grep -Oless x"],
    ["줄여 쓴 옵션", "git grep --open=less x"],
    ["파일로 쓰는 옵션", "git diff --output=a"],
    ["서브명령 앞 플래그", "git -C x status"],
    ["따옴표 친 플래그", "git '-C' x status"],
    ["이스케이프한 플래그", "git \\-C x status"],
    ["따옴표 친 서브명령", 'git "status"'],
  ])("셸 %s — 코드 전체에 묶는다", (_, code) => {
    expect(execRuleKey(code, "shell")).toBe(`code.exec:shell:exact:${code}`);
  });

  it("찾기만 하는 find 와 평범한 옵션은 이름으로 묶는다", () => {
    expect(execRuleKey('find . -type f -name "*.md"', "shell")).toBe("code.exec:shell:find");
    expect(execRuleKey('git commit -m "a b"', "shell")).toBe("code.exec:shell:git commit");
  });

  it("작업 폴더가 다르면 코드 전체 키도 다르다. 단순 명령의 키는 그대로다", () => {
    const at = (dir?: string) => execRuleKey("ls && pwd", "shell", dir);
    expect(at("/a")).not.toBe(at("/b"));
    expect(at("/a")).not.toBe(at());
    expect(ruleLabel(at('/a":b'))).toBe("ls && pwd");
    expect(execRuleKey("git status", "shell", "/a")).toBe("code.exec:shell:git status");
  });

  it("코드 전체 키는 글자 하나만 달라도 다른 키다", () => {
    expect(execRuleKey("ls && pwd", "shell")).not.toBe(execRuleKey("ls && pwd x", "shell"));
  });

  it("플래그가 오는 서브명령 자리는 묶지 않는다", () => {
    expect(execRuleKey("npm --version", "shell")).toBe("code.exec:shell:npm");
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

  it("Python 은 코드가 매번 달라 언어 단위로만 묶는다", () => {
    expect(execRuleKey("print(1)", "python")).toBe("code.exec:python");
  });
});

describe("ruleLabel", () => {
  it("마지막 조각을, 코드 전체 키는 코드를 처음부터 보인다", () => {
    expect(ruleLabel("code.exec:shell:git status")).toBe("git status");
    expect(ruleLabel("fs.write:/tmp/neko")).toBe("/tmp/neko");
    expect(ruleLabel("ledger.recurring:add:a")).toBe("a");
    expect(ruleLabel("code.exec:applescript")).toBe("applescript");
    expect(ruleLabel("code.exec:python")).toBe("python");
    expect(ruleLabel(execRuleKey("ls a:b && pwd", "shell"))).toBe("ls a:b && pwd");
  });
});

describe("ruleLabel — 이름을 자르지 않는다", () => {
  it.each([
    ["npx foo:bar x", "shell", undefined, "npx foo:bar"],
    ["npm run build:prod", "shell", undefined, "npm run"],
    ["yarn build:prod", "shell", undefined, "yarn build:prod"],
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

  it("deny 는 승인으로 기록되지 않는다", async () => {
    await remember("code.exec:shell:rm", "deny");
    expect(isAllowed("code.exec:shell:rm")).toBe(false);
  });
});
