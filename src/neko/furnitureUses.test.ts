import { describe, expect, it } from "vitest";
import { CAT_U, checkFurniture, oldFurnitureAsFree, scaleFurniture, seatIfNone } from "./furnitureUses";

/** 자유 가구 쓰임새 검사·보정(docs/neko-furniture-free.md §6). 고양이 키 = 12칸 */
const c = "brown";
const rr = (x: number, y: number, w: number, h: number) => ({ t: "rrect", x, y, w, h, rad: 0, rot: 0, c });
// 탁자 꼴: 상판(윗면 y −11, 가로 ±12)과 다리 둘
const TABLE = { parts: [rr(0, -10, 24, 2), rr(-10, -4.5, 2, 9), rr(10, -4.5, 2, 9)] };

describe("올라앉기(perch)", () => {
  it("대충 짚은 면을 윗선의 평평한 구간에 붙인다 — 높이는 윗선, 가로는 구간 끝에서 반 칸 안쪽", () => {
    const r = checkFurniture(TABLE, [{ u: "perch", y: -13, x0: -6, x1: 9, soft: true }])!;
    expect(r.uses).toEqual([{ u: "perch", y: -11, x0: -11.5, x1: 11.5, soft: true }]);
  });
  it("지붕 아래(칸막이 안 바닥)·뛰어오를 수 없는 높이·평평한 데가 없는 자리는 버린다", () => {
    // 위가 낮게 막힌 칸: 밑판 윗면 −4, 지붕 아랫변 −9(틈 0.42 고양이 — 앉은 고양이 키 0.75 안)
    const cubby = { parts: [rr(0, -3, 24, 2), rr(0, -10, 24, 2), rr(-11, -5.5, 2, 11), rr(11, -5.5, 2, 11)] };
    expect(checkFurniture(cubby, [{ u: "perch", y: -4, x0: -8, x1: 8 }])!.uses).toEqual([]);
    const tall = { parts: [rr(0, -21, 20, 2), rr(0, -10, 2, 20)] }; // 윗면 22칸 = 고양이 1.8배
    expect(checkFurniture(tall, [{ u: "perch", y: -22, x0: -9, x1: 9 }])!.uses).toEqual([]);
    expect(checkFurniture(TABLE, [{ u: "perch", y: -5, x0: -6, x1: 6 }])!.uses).toEqual([]); // 상판 아래 허공
  });
  it("높이가 다른 면은 여럿, 같은 면을 두 번 짚으면 하나", () => {
    const steps = { parts: [rr(-6, -4, 12, 8), rr(6, -8, 12, 16)] };
    const r = checkFurniture(steps, [{ u: "perch", y: -8, x0: -11, x1: -1 }, { u: "perch", y: -16, x0: 1, x1: 11 }, { u: "perch", y: -16, x0: 2, x1: 10 }])!;
    expect(r.uses.map((u) => u.u === "perch" && u.y)).toEqual([-8, -16]);
  });
});

describe("안쪽 자리(0.1.36, 사용자: 물어온 나무 의자에 못 올라앉는다)", () => {
  // 앞에서 본 의자: 0 좌판(윗면 −7, 가로 ±6), 1 등받이(좌판에 닿아 −16 까지, 가로 ±5), 2·3 다리
  const CHAIR = { parts: [rr(0, -6.5, 12, 1), rr(0, -11.5, 10, 9), rr(-5, -3, 1.5, 6), rr(5, -3, 1.5, 6)] };
  it("앞에서 본 의자: 등받이가 좌판 위를 덮어도 좌판 높이로 짚은 자리를 받는다(위의 등받이는 뒤)", () => {
    expect(checkFurniture(CHAIR, [{ u: "perch", y: -7, x0: -5, x1: 5 }])!.uses).toEqual([{ u: "perch", y: -7, x0: -5.5, x1: 5.5 }]);
    // 맨 윗선(등받이 끝)을 짚으면 지금처럼 거기
    expect(checkFurniture(CHAIR, [{ u: "perch", y: -16, x0: -4, x1: 4 }])!.uses).toEqual([{ u: "perch", y: -16, x0: -4.5, x1: 4.5 }]);
    // 좌판과 등받이 끝 둘 다(높이가 달라 캣타워처럼 아래를 밟고 위로)
    expect(checkFurniture(CHAIR, [{ u: "perch", y: -7, x0: -5, x1: 5 }, { u: "perch", y: -16, x0: -4, x1: 4 }])!.uses.map((u) => u.u === "perch" && u.y)).toEqual([-7, -16]);
  });
  it("엉뚱한 안쪽 자리는 버린다: 몸통 속 선(서랍 앞판), 지붕이 낮게 덮은 칸, 바닥에 붙은 면", () => {
    const chest = { parts: [rr(0, -7, 20, 14), rr(0, -5, 16, 4)] }; // 1 = 몸통 안의 서랍 앞판(윗변 −7)
    expect(checkFurniture(chest, [{ u: "perch", y: -7, x0: -6, x1: 6 }])!.uses).toEqual([]);
    const shelf = { parts: [rr(0, -5.5, 20, 1), rr(0, -10.5, 20, 1), rr(-9.5, -5.5, 1, 11), rr(9.5, -5.5, 1, 11)] }; // 선반 윗면 −6, 지붕 아랫변 −10
    expect(checkFurniture(shelf, [{ u: "perch", y: -6, x0: -6, x1: 6 }])!.uses).toEqual([]);
    const low = { parts: [rr(0, -0.5, 20, 1), rr(0, -8, 4, 16)] }; // 바닥 판자(윗면 −1)
    expect(checkFurniture(low, [{ u: "perch", y: -1, x0: -8, x1: 8 }])!.uses).toEqual([]);
  });
  // 사용자의 나무 의자(저장된 값의 치수): 좌판이 등받이(기둥 ±7.36·가로대 ±5.6)보다 양옆으로 넓고, 가로대 둘이 좌판 위에 떠 있다
  const WOOD = { parts: [
    rr(0, -9.9, 18.4, 2.4), rr(0, -8.14, 16, 1.44), // 좌판(윗변 −11.1, ±9.2)·밑판
    rr(-6.4, -17.1, 1.92, 12.8), rr(6.4, -17.1, 1.92, 12.8), // 등받이 기둥(아랫변 −10.7)
    rr(0, -17.9, 11.2, 1.6), rr(0, -14.3, 11.2, 1.6), rr(0, -22.3, 16, 2.56), // 가로대 둘, 꼭대기 판(윗변 −23.58)
    rr(-6.8, -3.9, 2.08, 8.8), rr(6.8, -3.9, 2.08, 8.8), rr(0, -2.7, 12, 1), // 다리 둘, 다리 사이 가로대
  ] };
  it("좌판이 위의 등받이보다 양옆으로 나와 있으면 떠 있는 가로대는 지붕이 아니라 뒤다 — 좌판을 자리로 받고, 자리 없이 저장된 것엔 붙인다", () => {
    const seat = [{ u: "perch", y: -11, x0: -8.5, x1: 8.5 }];
    expect(checkFurniture(WOOD, [{ u: "perch", y: -11, x0: -7, x1: 7 }])!.uses).toEqual(seat);
    expect(seatIfNone(checkFurniture(WOOD, []))!.uses).toEqual(seat); // 좌판 하나만: 밑판·가로대·다리 가로대는 아니고, 꼭대기 판은 1.6 고양이보다 높다
    expect(checkFurniture(WOOD, [{ u: "perch", y: -15, x0: -5, x1: 5 }])!.uses).toEqual([]); // 가로대는 자리가 아니다
  });
  it("안 나와 있으면 그대로 지붕 아래 칸: 옆판 안의 선반, 위 판과 폭이 같은 선반(기둥이 안쪽이어도), 한쪽만 나온 면", () => {
    const shelf = { parts: [rr(0, -5.5, 20, 1), rr(0, -10.5, 20, 1), rr(-9.5, -5.5, 1, 11), rr(9.5, -5.5, 1, 11)] };
    expect(seatIfNone(checkFurniture(shelf, []))!.uses.map((u) => u.u === "perch" && u.y)).toEqual([-11]); // 맨 윗판만
    const rack = { parts: [rr(0, -5.5, 20, 1), rr(0, -10.5, 20, 1), rr(-7, -5.5, 1, 11), rr(7, -5.5, 1, 11)] }; // 판이 기둥보다 넓지만 위 판도 같은 폭
    expect(checkFurniture(rack, [{ u: "perch", y: -6, x0: -6, x1: 6 }])!.uses).toEqual([]);
    const lopsided = { parts: [rr(2, -5.5, 16, 1), rr(-5, -12.5, 2, 13), rr(0, -10.5, 12, 1)] }; // 왼쪽은 기둥과 끝이 같다
    expect(checkFurniture(lopsided, [{ u: "perch", y: -6, x0: -4, x1: 8 }])!.uses).toEqual([]);
  });
  it("자리 없는 가구엔 읽을 때 코드가 자리를 붙인다 — 안쪽 기준에 맞는 윗변 중 가장 낮은 것과 가장 높은 것, 같은 모양이면 늘 같은 값", () => {
    const bare = checkFurniture(CHAIR, [])!;
    expect(bare.uses).toEqual([]);
    const seated = seatIfNone(bare)!;
    expect(seated.uses).toEqual([{ u: "perch", y: -7, x0: -5.5, x1: 5.5 }, { u: "perch", y: -16, x0: -4.5, x1: 4.5 }]);
    expect(seatIfNone(checkFurniture(CHAIR, []))).toEqual(seated); // 맥·폰 같은 값
    // 붙인 값을 다시 검사해도 그대로(읽을 때마다 같은 길)
    expect(checkFurniture(seated.shape, seated.uses)!.uses).toEqual(seated.uses);
    // 이미 자리가 있으면 건드리지 않는다, 붙일 데가 없으면 그대로
    const one = checkFurniture(CHAIR, [{ u: "perch", y: -16, x0: -4, x1: 4 }])!;
    expect(seatIfNone(one)).toBe(one);
    const pole = checkFurniture({ parts: [rr(0, -8, 2, 16)] }, [])!;
    expect(seatIfNone(pole)!.uses).toEqual([]);
  });
});

describe("들어가 숨기(inside)", () => {
  const BOX = { parts: [rr(0, -6, 18, 12), rr(0, -4, 18, 8)] }; // 0 = 뒤 벽(테두리 −12), 1 = 앞벽(테두리 −8)
  it("앞 겹 윗선으로 테두리를, 테두리 아래 줄의 앞벽 끝으로 입구 폭을 맞춘다 — 없는 도형 번호·겹친 번호는 뺀다", () => {
    const r = checkFurniture(BOX, [{ u: "inside", x0: -7, x1: 7, rim: -10, front: [1, 1, 9] }])!;
    expect(r.uses).toEqual([{ u: "inside", x0: -9, x1: 9, rim: -8, front: [1] }]);
  });
  it("앞 겹이 없거나 입구 아래를 덜 덮거나 입구가 좁으면 버린다", () => {
    expect(checkFurniture(BOX, [{ u: "inside", x0: -7, x1: 7, rim: -8, front: [] }])!.uses).toEqual([]);
    const thin = { parts: [rr(0, -6, 18, 12), rr(-8, -4, 2, 8), rr(8, -4, 2, 8)] }; // 앞은 기둥 둘뿐
    expect(checkFurniture(thin, [{ u: "inside", x0: -8, x1: 8, rim: -8, front: [1, 2] }])!.uses).toEqual([]);
    const narrow = { parts: [rr(0, -6, 6, 12), rr(0, -4, 6, 8)] }; // 입구 폭 고양이 0.5배
    expect(checkFurniture(narrow, [{ u: "inside", x0: -3, x1: 3, rim: -8, front: [1] }])!.uses).toEqual([]);
  });
});

describe("발톱 긁기·매달린 것 치기", () => {
  const POST = { parts: [rr(-6, -8, 4, 16), rr(2, -1, 16, 2), { t: "line", pts: [[8, -16], [8, -12]], w: 0.6, c }, { t: "circle", x: 8, y: -11, r: 1.2, c: "red" }, rr(2, -16, 16, 2)] };
  it("바닥부터 이어진 옆면에서 긁고, 매달린 점은 가까운 칠한 점으로 옮긴다", () => {
    const r = checkFurniture(POST, [{ u: "scratch", side: "left" }, { u: "bat", x: 8.6, y: -10.6 }])!;
    expect(r.uses[0]).toMatchObject({ u: "scratch", side: "left", x: -8 });
    expect((r.uses[0] as { top: number }).top).toBeLessThanOrEqual(-0.4 * CAT_U);
    expect(r.uses[1]).toMatchObject({ u: "bat" });
    const b = r.uses[1] as { x: number; y: number };
    expect(Math.hypot(b.x - 8.6, b.y + 10.6)).toBeLessThan(1.8);
  });
  it("바닥에 안 닿는 옆면·칠하지 않은 곳·몸통 속 점은 버린다", () => {
    const pole = { parts: [rr(0, -1.5, 20, 3), rr(-8, -12, 2, 18)] }; // 낮은 받침 + 왼쪽 기둥: 오른쪽 옆면은 받침 높이(3칸)뿐
    expect(checkFurniture(pole, [{ u: "scratch", side: "right" }])!.uses).toEqual([]);
    expect(checkFurniture(pole, [{ u: "scratch", side: "left" }])!.uses).toHaveLength(1); // 왼쪽은 받침 → 기둥으로 이어진다
    expect(checkFurniture(POST, [{ u: "bat", x: 0, y: -10 }])!.uses).toEqual([]); // 허공(2칸 안에 칠한 데 없음)
    const block = { parts: [rr(0, -8, 16, 16)] };
    expect(checkFurniture(block, [{ u: "bat", x: 0, y: -10 }])!.uses).toEqual([]); // 덩어리 속: 아래에 설 자리가 없다
  });
});

describe("모양", () => {
  it("바닥에서 뜬 모양은 내리고, 고양이 2배보다 높으면 줄인다(쓰임새도 같이)", () => {
    const floating = { parts: [rr(0, -14, 24, 2), rr(-10, -9, 2, 8), rr(10, -9, 2, 8)] }; // 맨 아래 −5
    const r = checkFurniture(floating, [{ u: "perch", y: -15, x0: -10, x1: 10 }])!;
    expect(r.uses).toEqual([{ u: "perch", y: -10, x0: -11.5, x1: 11.5 }]);
    const tall = { parts: [rr(0, -15, 6, 30), rr(0, -29, 20, 2)] }; // 키 30칸
    const t = checkFurniture(tall, [])!;
    const ys = t.shape.parts.map((p) => (p as { y: number; h: number }).y - (p as { h: number }).h / 2);
    expect(Math.min(...ys)).toBeCloseTo(-24, 0);
  });
  it("너무 낮거나 쓸 도형이 없으면 가구가 아니다", () => {
    expect(checkFurniture({ parts: [rr(0, -1.5, 20, 3)] }, [])).toBeNull();
    expect(checkFurniture({ parts: [] }, [])).toBeNull();
    expect(checkFurniture("엉망", [])).toBeNull();
  });
  it("같은 입력이면 같은 값, 고친 값을 다시 넣어도 그대로(읽을 때 또 돌린다)", () => {
    const raw = [{ u: "perch", y: -13, x0: -6, x1: 9 }, { u: "scratch", side: "right" }, { u: "bat", x: 3, y: -3 }, { u: "dance" }];
    const a = checkFurniture(TABLE, raw)!, b = checkFurniture(TABLE, raw)!;
    expect(a).toEqual(b);
    expect(checkFurniture(a.shape, a.uses)).toEqual(a);
  });
});

describe("이미 물어온 가구(결정 A)", () => {
  it("kind 기준 크기로 옮기고 가장 넓은 평평한 면 하나만 올라앉기로 — 면이 없으면 쓰임새 없음", () => {
    // 32칸에 꽉 찬 소파 그림(폭 30칸 → 소파 폭 2.2 고양이 = 26.4칸)
    const sofa = { parts: [rr(0, -12, 30, 8), rr(0, -5, 30, 6), rr(-14, -1, 2, 2), rr(14, -1, 2, 2)] };
    const s = oldFurnitureAsFree(sofa as never, "sofa")!;
    expect(s.uses).toHaveLength(1);
    expect(s.uses[0].u).toBe("perch");
    const lamp = { parts: [rr(0, -14, 1.5, 28), { t: "poly", pts: [[-6, -24], [6, -24], [3, -32], [-3, -32]], round: 0, c }] };
    expect(oldFurnitureAsFree(lamp as never, "lamp")!.uses).toEqual([]);
  });
});

describe("움직이는 도형(mv)이 있는 가구", () => {
  const mv = <T extends object>(p: T, kind: string, ax?: number, ay?: number) => ({ ...p, mv: kind, ...(ax === undefined ? {} : { ax, ay }) });
  it("가구 모양에서도 움직임을 받는다: 잘못된 값은 버리고 도형은 남긴다. 내리고 줄일 땐 축도 같이 옮긴다", () => {
    const r = checkFurniture({ parts: [...TABLE.parts, mv(rr(6, -15, 6, 1), "spin", 6, -15), mv(rr(-6, -13, 4, 2), "fly")] }, [])!;
    expect(r.shape.parts[3]).toMatchObject({ mv: "spin", ax: 6, ay: -15 });
    expect(r.shape.parts[4]).not.toHaveProperty("mv");
    expect(r.shape.parts).toHaveLength(5);
    // 바닥에서 2칸 뜬 채 고양이 2배(24칸)를 넘는 모양(높이 30): 0.8배로 줄이고 내린다 — 축도 같은 비율·같은 만큼
    const tall = checkFurniture({ parts: [rr(0, -17, 4, 30), mv(rr(0, -31, 10, 2), "spin", 0, -31)] }, [])!;
    const [post, fan] = tall.shape.parts as { y: number; h: number; ax?: number; ay?: number }[];
    expect(post.h).toBeCloseTo(24, 1);
    expect(fan.y).not.toBe(-31);
    expect(fan.ax).toBe(0);
    expect(fan.ay).toBeCloseTo(fan.y, 5); // 축이 도형 가운데 그대로
    expect(checkFurniture(tall.shape, [])!.shape).toEqual(tall.shape); // 다시 넣어도 그대로
  });
  it("올라앉는 면은 안 움직이는 도형에만: 움직이는 판 위는 버리고, 그 밑의 가만한 면도 판이 지붕처럼 덮으면 버린다. 딴 데서 움직이면 그대로", () => {
    // 상판 위에 통통 뛰는 판(윗면 −13)이 얹혀 있다
    const lid = { parts: [...TABLE.parts, mv(rr(0, -12, 24, 2), "bob")] };
    expect(checkFurniture(lid, [{ u: "perch", y: -13, x0: -8, x1: 8 }])!.uses).toEqual([]);
    expect(checkFurniture(lid, [{ u: "perch", y: -11, x0: -8, x1: 8 }])!.uses).toEqual([]);
    // 움직이는 것이 옆 기둥 끝에 매달려 있으면 상판은 그대로 자리다
    const side = { parts: [...TABLE.parts, rr(14, -9, 1, 18), mv({ t: "circle", x: 14, y: -19, r: 1.5, c }, "swing", 14, -18)] };
    expect(checkFurniture(side, [{ u: "perch", y: -11, x0: -8, x1: 8 }])!.uses).toMatchObject([{ u: "perch", y: -11 }]);
    // 자리를 못 받은 가구에 코드가 붙일 때도(seatIfNone) 움직이는 판의 윗변은 안 쓴다
    const only = seatIfNone(checkFurniture({ parts: [rr(-10, -6, 2, 12), rr(10, -6, 2, 12), mv(rr(0, -12.5, 24, 1), "bob")] }, []));
    expect(only!.uses.every((u) => u.u !== "perch" || u.y !== -13)).toBe(true);
  });
  it("숨는 입구의 앞 겹에서 움직이는 도형은 뺀다 — 앞 겹이 다 움직이면 숨기를 버린다. 긁는 옆면도 안 움직이는 도형에서만", () => {
    const box = { parts: [rr(0, -6, 18, 12), rr(0, -4, 18, 8), mv(rr(0, -8.5, 4, 1), "bob")] };
    expect(checkFurniture(box, [{ u: "inside", x0: -7, x1: 7, rim: -8, front: [1, 2] }])!.uses).toEqual([{ u: "inside", x0: -9, x1: 9, rim: -8, front: [1] }]);
    const flap = { parts: [rr(0, -6, 18, 12), mv(rr(0, -4, 18, 8), "swing", 0, -8)] };
    expect(checkFurniture(flap, [{ u: "inside", x0: -7, x1: 7, rim: -8, front: [1] }])!.uses).toEqual([]);
    // 흔들리는 기둥은 긁지 않는다(옆의 낮은 받침뿐이라 옆면이 없다)
    const post = { parts: [rr(2, -1, 16, 2), mv(rr(-6, -8, 4, 16), "swing", -6, 0)] };
    expect(checkFurniture(post, [{ u: "scratch", side: "left" }])!.uses).toEqual([]);
    expect(checkFurniture({ parts: [rr(2, -1, 16, 2), rr(-6, -8, 4, 16)] }, [{ u: "scratch", side: "left" }])!.uses).toMatchObject([{ u: "scratch" }]);
  });
  it("매달려 흔들리는 도형은 치기(bat)와 맞는다 — 그대로 받는다", () => {
    const toy = { parts: [rr(-6, -8, 4, 16), rr(2, -1, 16, 2), rr(2, -16, 16, 2), mv({ t: "line", pts: [[8, -16], [8, -12]], w: 0.6, c }, "swing", 8, -16), mv({ t: "circle", x: 8, y: -11, r: 1.2, c: "red" }, "swing", 8, -16)] };
    const r = checkFurniture(toy, [{ u: "bat", x: 8, y: -11 }])!;
    expect(r.uses).toMatchObject([{ u: "bat" }]);
    expect(r.shape.parts[4]).toMatchObject({ mv: "swing", ax: 8, ay: -16 });
  });
});


describe("비치는 도형(a)이 있는 가구", () => {
  // 다리 둘 위에 비치는 윗판
  const GLASS = { parts: [rr(-10, -5, 2, 10), rr(10, -5, 2, 10), { ...rr(0, -11, 24, 2), a: 0.4 }] };
  it("모델이 짚은 자리는 비치는 도형이어도 받는다(무엇을 그렸는지 안다). 비침 칸은 검사·내리기·줄이기를 거쳐도 남는다", () => {
    const c = checkFurniture(GLASS, [{ u: "perch", y: -12, x0: -8, x1: 8 }])!;
    expect(c.uses).toMatchObject([{ u: "perch", y: -12 }]);
    expect(c.shape.parts[2]).toMatchObject({ a: 0.4 });
    const tall = checkFurniture({ parts: [rr(0, -15, 4, 30), { ...rr(0, -31, 20, 2), a: 0.6 }] }, [])!; // 높이 32 → 24 로 줄인다
    expect(tall.shape.parts[1]).toMatchObject({ a: 0.6, w: 15 });
  });
  it("자리를 못 받은 가구에 코드가 자리를 붙일 때(seatIfNone)는 비치는 도형의 윗변을 안 쓴다(유리판인지 빛인지 코드는 모른다)", () => {
    expect(seatIfNone(checkFurniture(GLASS, []))!.uses).toEqual([]);
    const solid = { parts: GLASS.parts.map(({ a: _a, ...p }: { a?: number } & Record<string, unknown>) => p) };
    expect(seatIfNone(checkFurniture(solid, []))!.uses).toMatchObject([{ u: "perch", y: -12 }]); // 안 비치는 같은 모양이면 붙인다
  });
});

describe("크기만 바꾸기(scaleFurniture, 고치기 단계)", () => {
  it("도형 수·종류·색·순서·움직임·비침은 그대로, 좌표와 쓰임새 자리만 배율대로(바닥 가운데 기준)", () => {
    const shape = checkFurniture({ parts: [...TABLE.parts, { ...rr(6, -13, 4, 4), mv: "swing", ax: 6, ay: -15, a: 0.5 }] }, [])!.shape;
    const uses = [{ u: "perch", y: -11, x0: -8, x1: 8, soft: true }, { u: "bat", x: 6, y: -13 }, { u: "scratch", side: "left" }];
    const s = scaleFurniture(shape, uses, 0.5);
    expect(s.k).toBe(0.5);
    expect(s.shape.parts.map((p) => [p.t, p.c])).toEqual(shape.parts.map((p) => [p.t, p.c]));
    expect(s.shape.parts[0]).toMatchObject({ x: 0, y: -5, w: 12, h: 1 });
    expect(s.shape.parts[3]).toMatchObject({ mv: "swing", ax: 3, ay: -7.5, a: 0.5, w: 2 });
    expect(s.uses).toEqual([{ u: "perch", y: -5.5, x0: -4, x1: 4, soft: true }, { u: "bat", x: 3, y: -6.5 }, { u: "scratch", side: "left", x0: undefined, x1: undefined, x: undefined, y: undefined, rim: undefined }]);
  });
  it("배율 1·이상한 값은 그대로, 판(가로 ±16)을 넘게 키우지 않는다", () => {
    const shape = checkFurniture(TABLE, [])!.shape;
    expect(scaleFurniture(shape, [], 1)).toEqual({ shape, uses: [], k: 1 });
    expect(scaleFurniture(shape, [], NaN).shape).toBe(shape);
    const big = scaleFurniture(shape, [], 2.5); // 폭 24(±12) → ±16 까지만
    expect(big.k).toBeCloseTo(16 / 12, 2);
    expect(scaleFurniture(shape, [], 0.01).k).toBe(0.4);
  });
});
