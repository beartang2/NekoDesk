import { describe, expect, it } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/**
 * 폰 발열(측정 2026-12-10: 가만히 둔 채팅 화면이 계속 그려졌다) — 화면 쪽 규칙을 소스에서 본다(App 은 통째로 띄우기 무겁다).
 * 폰 오로라는 멈춘 한 장, 서랍 흐림 막은 닫혀 있으면 없다, 닫힌 서랍 속 방은 안 그린다. 맥은 그대로
 */
const css = readFileSync("src/App.css", "utf8") as string;
const app = readFileSync("src/App.tsx", "utf8") as string;
/** 선택자가 꼭 이것인 규칙의 본문 */
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("폰 오로라는 멈춘 띠", () => {
  it("폰: CSS 흐림·마스크를 떼고 구운 한 장(--aurora-still)만 깐다", () => {
    const phone = rule("html.phone .chat-aurora");
    expect(phone).toMatch(/filter: none;/);
    expect(phone).toMatch(/mask-image: none;/);
    expect(phone).toMatch(/background: var\(--aurora-still, none\) 0 0 \/ 100% 100% no-repeat;/);
  });

  it("폰: 덩이를 아예 안 만든다(애니메이션이 없다). 구운 그림은 포인트 색이 바뀌면 다시 굽는다", () => {
    expect(app).toContain('<div className="chat-aurora" aria-hidden="true" style={auroraStillStyle}>');
    expect(app).toContain("{!IS_PHONE && auroraLobes.map((style, i) => (");
    expect(app).toContain("const svg = IS_PHONE ? auroraStill(auroraSpec, accent) : \"\";");
    expect(app).toContain("const accent = useSyncExternalStore(onAccentChange, accentNow);");
    expect(app).toContain("}, [auroraSpec, accent]);");
  });

  it("맥: 덩이는 전처럼 일렁이고 흐림·마스크도 그대로다", () => {
    expect(rule(".chat-aurora")).toMatch(/filter: blur\(20px\) saturate\(1\.2\);[\s\S]*mask-image: linear-gradient/);
    expect(rule(".chat-aurora__lobe")).toMatch(/animation: aurora-sway var\(--dur\) ease-in-out var\(--delay\) infinite alternate;/);
    // 폰 쪽 규칙이 덩이 애니메이션을 따로 건드리지 않는다(덩이가 없다)
    expect(css).not.toMatch(/html\.phone[^{]*\.chat-aurora__lobe/);
  });
});

describe("서랍 흐림 막", () => {
  it("닫혀 있고 끄는 중도 아니면 없다: visibility hidden, 뒤 흐림(backdrop-filter)·will-change 가 기본 규칙에 없다", () => {
    const base = rule(".drawer-scrim");
    expect(base).toMatch(/opacity: 0;\s*visibility: hidden;\s*pointer-events: none;/);
    expect(base.replace(/transition:[^;]*;/, "")).not.toMatch(/backdrop-filter|will-change/);
    expect(css).not.toMatch(/html\.phone \.drawer-scrim \{ will-change/);
  });

  it("열려 있거나 끄는 동안만 보이고 뒤를 흐린다", () => {
    const on = rule("html[data-drawer] .drawer-scrim, html.phone.drag-drawer .drawer-scrim");
    expect(on).toMatch(/visibility: visible;/);
    expect(on).toMatch(/-webkit-backdrop-filter: blur\(10px\);\s*backdrop-filter: blur\(10px\);/);
    expect(on).toMatch(/transition-delay: 0s;/);
    expect(css).toContain("html[data-drawer] .drawer-scrim { opacity: 1; pointer-events: auto; }");
  });

  it("여닫는 모습은 그대로: 투명도는 0.36s 로 바뀌고, 닫힐 때 막과 뒤 흐림은 그동안 남았다가 떼진다. 끄는 동안은 전환이 없다", () => {
    expect(rule(".drawer-scrim")).toMatch(/transition: opacity 0\.36s ease, visibility 0s 0\.36s, -webkit-backdrop-filter 0s 0\.36s, backdrop-filter 0s 0\.36s;/);
    expect(css).toContain("html.phone.drag-drawer .drawer-scrim { transition: none; }");
    // 뒤의 규칙이 이긴다: 기본 → 열림·끌기 → 끄는 동안 전환 없음
    const order = [".drawer-scrim {", "html[data-drawer] .drawer-scrim, html.phone.drag-drawer .drawer-scrim {", "html.phone.drag-drawer .drawer-scrim { transition: none; }"].map((x) => css.indexOf(`\n${x}`));
    expect(order.every((x) => x > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe("닫힌 서랍 속 방", () => {
  it("움직이는 가구: 방(sidebar)은 장이 보일 때만 계속 그린다. 거실(dock)은 늘", () => {
    const layer = readFileSync("src/neko/furniture/FurnitureLayer.tsx", "utf8") as string;
    expect(layer).toContain('const seen = useDrawerShown() || place !== "sidebar";');
    expect(layer).toContain("if (moving.length && seen) return motionLoop((t) => paint(t, moving));");
  });

  it("움직이는 선물: 장이 안 보이면 계속 그리기를 안 건다(보이기가 바뀌면 다시 정한다)", () => {
    const room = readFileSync("src/neko/room/NekoRoom.tsx", "utf8") as string;
    expect(room).toContain("if (!seen || (!moving && !items.some(isRunner))) return;");
    expect(room).toContain("}, [items, view, isDark, drag, loaded, shown, seen, ref, w, h, accent, pixel]);"); // pixel: 픽셀 모드(설정 › 고양이)가 바뀔 때만 — 꺼져 있으면 그대로. accent: 포인트 색이 바뀔 때만 다시 그린다(크리스마스 트리·상자 색) — 보이기(seen)·움직임 조건은 그대로
  });
});

describe("사용자 말풍선의 표 규칙", () => {
  it("사용자 말은 글자 그대로라(575bfb9) 말풍선 안에 표가 없다 — 표 규칙을 지웠다", () => {
    expect(css).not.toMatch(/\.message--user \.message__bubble:has\(\.table-wrapper\)/);
    expect(css).not.toMatch(/\.message--user \.message__bubble \{ --nt-bg/);
  });
});
