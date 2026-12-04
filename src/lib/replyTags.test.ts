import { describe, it, expect } from "vitest";
import { cleanShownText, petStateOf, stripPetState, stripThink } from "./replyTags";

describe("모델 답 태그 떼기(채팅·선물·가구 같은 함수)", () => {
  it("감정·생각 태그를 떼고 끝 빈칸·줄바꿈을 다듬는다", () => {
    const body = "동그라미 하나에 곡선 몇 줄, 풀린 실 한 가닥 그렸어. 액자에 넣어서 줄게! [[PET_STATE:happy]]";
    expect(cleanShownText(body)).toBe("동그라미 하나에 곡선 몇 줄, 풀린 실 한 가닥 그렸어. 액자에 넣어서 줄게!");
    expect(cleanShownText("<think>뭘 줄까</think>\n털실 공이야  \n[[PET_STATE:proud]]\n")).toBe("털실 공이야");
    expect(cleanShownText("반쯤 <think>아직 생각 중")).toBe("반쯤");
    expect(cleanShownText("그냥 글")).toBe("그냥 글");
  });
  it("채팅 쪽 조각도 같다", () => {
    expect(petStateOf("끝 [[PET_STATE:curious]]")).toBe("curious");
    expect(stripPetState("a[[PET_STATE:idle]]b[[PET_STATE:happy]]")).toBe("ab");
    expect(stripThink("<think>x</think>답")).toBe("답");
  });

  it("꼴이 흐트러진 감정 태그도 — 앞뒤 빈 줄, 소문자, 빈칸, 괄호 하나, 닫는 괄호 잘림, 낯선 이름", () => {
    expect(cleanShownText("\n\n[[PET_STATE:proud]]\n\n알아왔어\n\n")).toBe("알아왔어");
    expect(cleanShownText("알아왔어 [[pet_state:proud]]")).toBe("알아왔어");
    expect(cleanShownText("알아왔어 [[ PET_STATE : proud ]]")).toBe("알아왔어");
    expect(cleanShownText("알아왔어 [PET_STATE:proud]")).toBe("알아왔어");
    expect(cleanShownText("알아왔어\n[[PET_STATE:proud]")).toBe("알아왔어");
    expect(cleanShownText("알아왔어\n[[PET_STATE:proud")).toBe("알아왔어");
    expect(cleanShownText("알아왔어 [[PET_STATE:뿌듯]]")).toBe("알아왔어");
    // 닫는 괄호가 없어도 뒤 글은 안 먹는다
    expect(cleanShownText("[[PET_STATE:proud 그리고 이어진 말")).toBe("그리고 이어진 말");
    // 감정 이름은 소문자로
    expect(petStateOf("다 했어 [[pet_state: Proud]")).toBe("proud");
    expect(petStateOf("태그 없음")).toBeNull();
  });

  it("흘러나오는 중 끝에 걸린 태그 앞머리는 숨긴다 — 다른 [[ 글은 그대로", () => {
    for (const cut of ["[", "[[", "[[P", "[[PET_ST", "[[PET_STATE", "[[PET_STATE:", "[[PET_STATE:pro"]) {
      expect(stripPetState(`알아왔어\n${cut}`).trim(), cut).toBe(cut === "[" ? "알아왔어\n[" : "알아왔어");
    }
    expect(stripPetState("링크 [[문서]]")).toBe("링크 [[문서]]");
    expect(stripPetState("배열 [[1, 2]")).toBe("배열 [[1, 2]");
  });

  it("생각: 템플릿이 미리 열어 둬 닫는 태그만 온 앞머리도 뗀다", () => {
    expect(stripThink("일지를 짧게 써야지\n</think>\n\n알아왔어")).toBe("알아왔어");
    expect(stripThink("<think>a</think>답 </think> 뒤")).toBe("답 </think> 뒤");
  });
});
