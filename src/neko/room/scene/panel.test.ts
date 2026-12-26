// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { framed } from "../../../agent/walk/neko-drawing";
import { validateShape } from "../../engine/gift-shape";
import { polaroidShape } from "../../nekoPhotos";
import { pictureShape } from "../../pictureGift";
import { MeshBuilder, STRIDE } from "../../voxel/voxel-mesh";
import { windowOf } from "./panel";

const SRC = "data:image/png;base64,iVBORw0KGgo=";
describe("그림이 든 물건의 블록 판", () => {
  it("원래 그림을 붙일 자리: 액자는 틀 안쪽 속지, 사진은 인화지 안의 사진, 그림이 없으면 없다", () => {
    const ball = validateShape({ v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] });
    const art = framed(ball), mat = art.parts[1] as { w: number; h: number; y: number };
    expect(windowOf(art)).toEqual({ x: -mat.w / 2, y: mat.y - mat.h / 2, w: mat.w, h: mat.h, deep: true });
    const doodle = pictureShape(SRC, 300, 200), photo = polaroidShape(SRC, 300, 200);
    expect(windowOf(doodle)).toMatchObject({ w: doodle.img!.w + 4, h: doodle.img!.h + 4, deep: true });
    expect(windowOf(photo)).toMatchObject({ w: photo.img!.w, h: photo.img!.h, deep: false });
    expect(windowOf(ball)).toBeNull();
  });
  it("그림 한 장은 네모 하나, 위가 그림의 위다", () => {
    const m = new MeshBuilder().picture([[0, 0, 1], [2, 0, 1], [2, 3, 1], [0, 3, 1]], {} as HTMLCanvasElement);
    expect([m.i.length, m.v.length / STRIDE, m.sheer]).toEqual([6, 4, false]); expect(m.pic).toBeTruthy();
    expect([0, 3].map((q) => [m.v[q * STRIDE + 1], m.v[q * STRIDE + 7]])).toEqual([[0, 1], [3, 0]]);
  });
});
