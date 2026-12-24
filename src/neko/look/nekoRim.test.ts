import { describe, expect, test } from "vitest";
import { coatColors } from "../engine/coat-colors";
import { auraStrength, contrast, luminance, rimFilter, rimFor } from "./nekoRim";

/** 앱 바탕(App.css --bg-base): 다크 oklch(0.165 …) ≈ #0e0e12, 라이트 oklch(0.958 …) ≈ #f3f1ed */
const DARK = luminance("#0e0e12"), LIGHT = luminance("#f3f1ed");
const look = (coat: string, patterns: string[] = [], color?: string) => coatColors({ coat, color, patterns, eye: "yellow" } as never);

describe("바탕에 묻히는 네코만 옅은 테두리(사용자 2026-12-15: 까망으로 다크 모드 부팅하면 안 보인다)", () => {
  test("대비가 낮은 조합에서만 켠다: 다크 + 까망 → 밝은 테두리, 라이트 + 하양 → 어두운 테두리", () => {
    expect(rimFor(look("black"), DARK)).toBe("light");
    expect(rimFor(look("white"), LIGHT)).toBe("dark");
  });

  test("대비가 넉넉하면 지금과 똑같이(테두리 없음)", () => {
    expect(rimFor(look("black"), LIGHT)).toBeNull();
    expect(rimFor(look("white"), DARK)).toBeNull();
    for (const coat of ["cheese", "gray"]) for (const bg of [DARK, LIGHT]) expect(rimFor(look(coat), bg)).toBeNull();
    expect(contrast(luminance("#ead2ac"), LIGHT)).toBeGreaterThan(1.25); // 크림 + 라이트(1.30)는 옅어도 보인다
    expect(rimFor(look("cream"), LIGHT)).toBeNull();
  });

  test("무늬·직접 고른 색도 센다: 흰 털 조금으로는 실루엣이 안 살고, 삼색처럼 보이는 털이 반을 넘으면 끈다", () => {
    expect(rimFor(look("black", ["white"]), DARK)).toBe("light"); // 턱시도: 흰 털 30%
    expect(rimFor(look("black", ["calico"]), DARK)).toBeNull(); // 까망 35% · 치즈 30% · 흰 털 35%
    expect(rimFor(look("black", ["tabby"]), DARK)).toBeNull(); // 줄무늬 바탕은 갈색(#8a7a6c)
    expect(rimFor(look("custom", [], "#121016"), DARK)).toBe("light");
    expect(rimFor(look("custom", [], "#f6f4f0"), LIGHT)).toBe("dark");
    expect(rimFor(look("custom", [], "#c86432"), DARK)).toBeNull();
  });

  test("테두리는 그림 크기에 맞춘 drop-shadow, 끌 땐 빈 값", () => {
    expect(rimFilter(null, 170)).toBe("");
    expect(rimFilter("light", 170)).toMatch(/^drop-shadow\(.*rgba\(255, 255, 255/);
    expect(rimFilter("dark", 34)).toMatch(/rgba\(40, 28, 48/);
    expect(rimFilter("light", 34)).toContain("0.8px"); // 작은 그림은 얇게
  });
});

/** 방·거실 벽(NekoRoom.css .neko-room__wall: bg-surface 와 섞은 색 근사) */
const WALL_L = luminance("#ece4d8"), WALL_D = luminance("#2a2730");

describe("방·거실·폰 아우라 세기(사용자 2026-12-15: 단색 네코가 벽과 비슷하면 경계가 안 갈린다)", () => {
  test("벽에 묻히는 털만 켜고, 묻힐수록 세다", () => {
    expect(auraStrength(look("black"), WALL_D)).toBeGreaterThan(0.9);
    expect(auraStrength(look("white"), WALL_L)).toBeGreaterThan(0.9);
    const mid = auraStrength(look("custom", [], "#c9b9a6"), WALL_L); // 벽보다 조금 진한 베이지: 옅게
    expect(mid).toBeGreaterThan(0.05);
    expect(mid).toBeLessThan(0.6);
  });

  test("잘 보이는 털은 0 — filter 를 안 건다(폰 발열)", () => {
    expect(auraStrength(look("black"), WALL_L)).toBe(0);
    expect(auraStrength(look("white"), WALL_D)).toBe(0);
    expect(auraStrength(look("cheese"), WALL_D)).toBe(0);
    expect(auraStrength(look("black", ["calico"]), WALL_D)).toBeLessThan(0.3); // 삼색: 치즈·흰 털이 경계를 낸다
  });
});
