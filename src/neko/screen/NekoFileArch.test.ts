import { describe, it, expect } from "vitest";
import { ARCH_MAX, FACE_K, STILL_PX, archLayout, archOrigin, archSpots, faceHold, shortName } from "./NekoFileArch";

describe("파일 아치", () => {
  it("머리 위 반원에 왼쪽부터, 5개 넘으면 바깥 띠(두 겹), 12개까지", () => {
    const s5 = archSpots(5);
    expect(s5).toHaveLength(5);
    expect(s5.every((p) => p.y < 0)).toBe(true); // 다 기준점 위
    expect(s5[0].x).toBeLessThan(0);
    expect(s5[4].x).toBeGreaterThan(0);
    const s12 = archSpots(20);
    expect(s12).toHaveLength(ARCH_MAX);
    const r = (p: { x: number; y: number }) => Math.round(Math.hypot(p.x, p.y) / 10); // 좌표 반올림 오차는 무시
    expect(new Set(s12.map(r)).size).toBe(2); // 두 띠
    // 이름 알약(64px)이 같은 띠에서 안 겹친다
    for (const band of [s12.slice(0, 5), s12.slice(5)]) {
      for (let i = 1; i < band.length; i++) expect(Math.hypot(band[i].x - band[i - 1].x, band[i].y - band[i - 1].y)).toBeGreaterThanOrEqual(64);
    }
  });
  it("긴 이름은 가운데를 줄이고 확장자는 남긴다", () => {
    expect(shortName("보고서.pdf")).toBe("보고서.pdf");
    const s = shortName("2026-11-20 회의록 최종 수정본.docx");
    expect(s).toBe("2026-…docx".replace("…docx", "…") + ".docx");
    expect(shortName("스크린샷 2026-11-20 오후 3.12.04.png")).toBe("스크린…png".replace("…png", "…") + ".png");
    expect(shortName("아주아주긴폴더이름입니다")).toBe("아주아주긴…");
  });
  it("기준점은 머리 위, 화면 가장자리에서 열려도 창 안에 다 든다", () => {
    const sp = archSpots(12), view = { w: 1440, h: 900 };
    expect(archOrigin({ x: 700, y: 800, r: 30 }, sp, view)).toEqual({ x: 700, y: 758 }); // 머리 위 30 + 12
    const left = archOrigin({ x: 20, y: 800, r: 30 }, sp, view), top = archOrigin({ x: 700, y: 60, r: 30 }, sp, view);
    expect(left.x + Math.min(...sp.map((p) => p.x)) - 32).toBeGreaterThanOrEqual(8);
    expect(top.y + Math.min(...sp.map((p) => p.y)) - 24).toBeGreaterThanOrEqual(8);
  });
});

describe("아치 열기(사용자 2026-12-08: 얼굴 안에 가만히 있을 때만)", () => {
  const head = { x: 100, y: 100, r: 40 };
  it("얼굴(머리 원의 FACE_K 배) 안에 STILL_PX 안으로 가만히 600ms 있으면 연다", () => {
    let r = faceHold(null, 0, 100, 100, head, 600);
    expect(r).toEqual({ hold: { t: 0, x: 100, y: 100 }, open: false });
    r = faceHold(r.hold, 300, 100 + STILL_PX, 100, head, 600);
    expect(r.open).toBe(false);
    expect(faceHold(r.hold, 600, 102, 101, head, 600)).toEqual({ hold: null, open: true });
  });
  it("문지르면(움직이면) 그 자리부터 다시 세고, 얼굴 밖(머리 둘레)이면 안 센다", () => {
    const moved = faceHold({ t: 0, x: 100, y: 100 }, 700, 100 + STILL_PX + 1, 100, head, 600);
    expect(moved).toEqual({ hold: { t: 700, x: 107, y: 100 }, open: false });
    const rim = head.r * FACE_K + 1;
    expect(faceHold({ t: 0, x: 100 + rim, y: 100 }, 700, 100 + rim, 100, head, 600)).toEqual({ hold: null, open: false });
    expect(faceHold(null, 0, 100, 100, undefined, 600)).toEqual({ hold: null, open: false });
  });
});

describe("아치 모양(사용자 2026-12-09: 천장·벽에 밀리면 통째로 밀지 않고 모양이 바뀐다)", () => {
  const view = { w: 1440, h: 900 }, r = 30;
  type P = { x: number; y: number };
  /** 칸: 아이콘(44, 가운데 위 24·아래 20)과 이름 알약(폭 64, 아이콘 밑 23~40) — NekoFileArch.css */
  const icon = (p: P) => [p.x - 22, p.y - 24, p.x + 22, p.y + 20];
  const pill = (p: P) => [p.x - 32, p.y + 23, p.x + 32, p.y + 40];
  const hit = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  /** 지킬 것: 창 안(가장자리 8), 얼굴(머리 원) 밖, 칸끼리 안 겹침(아이콘끼리·알약끼리, 가운데 64 넘게) */
  function check(head: { x: number; y: number; r: number }, L: P[]) {
    for (const p of L) {
      const ax = head.x + p.x, ay = head.y + p.y;
      expect(ax - 32).toBeGreaterThanOrEqual(8);
      expect(ax + 32).toBeLessThanOrEqual(view.w - 8);
      expect(ay - 24).toBeGreaterThanOrEqual(8);
      expect(ay + 46).toBeLessThanOrEqual(view.h - 8);
      const nx = Math.min(Math.max(0, p.x - 32), p.x + 32), ny = Math.min(Math.max(0, p.y - 24), p.y + 46);
      expect(Math.hypot(nx, ny)).toBeGreaterThan(head.r);
    }
    L.forEach((a, i) => L.slice(i + 1).forEach((b) => {
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(64);
      expect(hit(icon(a), icon(b))).toBe(false);
      expect(hit(pill(a), pill(b))).toBe(false);
    }));
  }
  const above = (L: P[]) => L.filter((p) => Math.abs(p.x) < 64 && p.y < 0); // 머리 바로 위 칸

  it.each([12, 5, 1])("가운데에선 지금 모양 그대로(%i칸)", (n) => {
    const head = { x: 700, y: 700, r };
    expect(archLayout(head, n, view)).toEqual(archSpots(n).map((p) => ({ x: p.x, y: p.y - r - 12 })));
  });

  it.each([
    ["천장 가까이", { x: 700, y: 200 }], ["천장 더 가까이", { x: 700, y: 120 }], ["천장에 붙음", { x: 700, y: 40 }],
    ["왼벽", { x: 40, y: 700 }], ["오른벽", { x: 1400, y: 700 }], ["왼쪽 위 모서리", { x: 40, y: 40 }], ["오른쪽 위 모서리", { x: 1400, y: 40 }],
    ["왼쪽 아래 모서리", { x: 40, y: 860 }], ["큰 머리가 천장에", { x: 700, y: 70, r: 60 }],
  ] as const)("%s: 칸이 창 안·얼굴 밖·안 겹침(12칸·1칸)", (_, at) => {
    const head = { r, ...at };
    for (const n of [12, 1]) {
      const L = archLayout(head, n, view);
      expect(L).toHaveLength(n);
      check(head, L);
    }
  });

  it("천장: 위로 못 솟으면 바깥 띠부터 위가 비며 양옆으로 퍼지고, 더 눌리면 머리 양옆으로 내려오고, 붙으면 머리 아래로", () => {
    const near = archLayout({ x: 700, y: 200, r }, 12, view);
    expect(near.slice(0, 5)).toEqual(archSpots(5).map((p) => ({ x: p.x, y: p.y - r - 12 }))); // 안쪽 띠는 그대로
    expect(above(near.slice(5))).toEqual([]); // 바깥 띠는 위가 빈다
    expect(Math.max(...near.slice(5).map((p) => Math.abs(p.x)))).toBeGreaterThan(184); // 옆으로 더 퍼진다
    const closer = archLayout({ x: 700, y: 120, r }, 12, view);
    expect(above(closer)).toEqual([]);
    expect(closer.filter((p) => p.x < 0).length).toBeGreaterThanOrEqual(5); // 양옆으로 갈라진다
    expect(closer.filter((p) => p.x > 0).length).toBeGreaterThanOrEqual(5);
    const stuck = archLayout({ x: 700, y: 40, r }, 12, view);
    expect(stuck.filter((p) => p.y > 0).length).toBeGreaterThanOrEqual(6); // 반 넘게 머리 아래쪽
  });

  it("벽: 반대쪽으로 기운 부채꼴, 모서리: 열린 쪽으로만", () => {
    expect(archLayout({ x: 40, y: 700, r }, 12, view).every((p) => p.x >= 0)).toBe(true);
    expect(archLayout({ x: 1400, y: 700, r }, 12, view).every((p) => p.x <= 0)).toBe(true);
    // 벽에서 칸 하나를 몸 밑으로 떨구지 않고 통째로 기운다: 머리보다 한참 아래(띠 반지름의 반)로 간 칸 없음
    expect(archLayout({ x: 40, y: 700, r }, 5, view).every((p) => p.y < 118 / 2)).toBe(true);
    expect(archLayout({ x: 40, y: 40, r }, 12, view).every((p) => p.x >= 0 && p.y >= -8 - 24 + 8)).toBe(true);
    expect(archLayout({ x: 1400, y: 40, r }, 12, view).every((p) => p.x <= 0)).toBe(true);
  });

  it("벽에 다가갈수록 조금씩 접힌다(걸어가면 서서히)", () => {
    const tilt = (x: number) => archLayout({ x, y: 700, r }, 12, view).reduce((s, p) => s + p.x, 0) / 12; // 칸 가운데의 치우침
    const xs = [400, 300, 250, 200, 150, 100, 60].map(tilt);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1] - 1);
    expect(xs[0]).toBe(0);
    expect(xs[xs.length - 1]).toBeGreaterThan(60);
  });
});
