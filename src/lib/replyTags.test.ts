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

  it("머리글이 빠진 감정 태그([[happy]])도 감정으로 읽고 뗀다 — 감정 이름일 때만", () => {
    expect(petStateOf("찾아볼게 [[curious]]")).toBe("curious");
    expect(petStateOf("다 했어 [[ Happy ]]")).toBe("happy");
    expect(cleanShownText("찾아볼게 [[curious]]")).toBe("찾아볼게");
    expect(cleanShownText("첫 문단 [[happy]]\n\n둘째 문단\n[[proud]]\n")).toBe("첫 문단\n\n둘째 문단");
    // 머리글 있는 태그가 먼저다
    expect(petStateOf("[[happy]] 끝 [[PET_STATE:proud]]")).toBe("proud");
    // 감정 이름이 아니거나 괄호가 하나면 글이다
    for (const text of ["링크 [[문서]]", "배열 [[1, 2]]", "위키 [[happiness]]", "표시 [happy]", "[[happy] 반쪽"]) {
      expect(stripPetState(text), text).toBe(text);
      expect(petStateOf(text), text).toBeNull();
    }
  });

  it("머리글 없는 태그도 흘러나오는 중 앞머리를 숨긴다", () => {
    for (const cut of ["[[h", "[[hap", "[[happy", "[[happy]", "[[ happy ]"]) expect(stripPetState(`알아왔어\n${cut}`).trim(), cut).toBe("알아왔어");
    // 감정 이름의 앞머리가 아니면 그대로
    for (const cut of ["[[hat", "[[happyx", "[[hap ", "[[문"]) expect(stripPetState(`알아왔어 ${cut}`), cut).toBe(`알아왔어 ${cut}`);
  });

  it("툴 인자(end): 머리글 없는 태그는 글 끝의 것만 뗀다 — 코드 속 배열은 그대로", () => {
    expect(stripPetState("오늘은 강가를 걸었어 [[proud]]\n", "end")).toBe("오늘은 강가를 걸었어");
    expect(stripPetState("const m = [[error]];\nreturn m;", "end")).toBe("const m = [[error]];\nreturn m;");
    expect(stripPetState("끝에 걸린 [[hap", "end")).toBe("끝에 걸린 [[hap");
    expect(stripPetState("일지 [[PET_STATE:proud]] 뒤", "end")).toBe("일지  뒤");
  });

  it("생각: 템플릿이 미리 열어 둬 닫는 태그만 온 앞머리도 뗀다", () => {
    expect(stripThink("일지를 짧게 써야지\n</think>\n\n알아왔어")).toBe("알아왔어");
    expect(stripThink("<think>a</think>답 </think> 뒤")).toBe("답 </think> 뒤");
  });
});
