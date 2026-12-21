import { expect, test } from "vitest";
import { RIDE_LABEL } from "./actLabels";
import { RIDES } from "./engine/fly-rig.js";

test("날기 탈것마다 한국어 이름이 있다 — 없으면 개발자 칸·최근 한 일에 영어 키가 뜨고 자기소개에서 빠진다", () => {
  expect(Object.keys(RIDES).filter((k) => !RIDE_LABEL[k])).toEqual([]);
});
