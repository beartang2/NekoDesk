// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { outsideServer, photoNoticeText, takeDocNotice, takePhotoNotice } from "./photoNotice";

beforeEach(() => localStorage.clear());

describe("사진 첨부 안내", () => {
  it("밖으로 나가는 프로필만: Claude 는 Claude 서버, 다른 기기의 주소는 모델 서버, 이 기기 안이면 없다", () => {
    expect(outsideServer("claude://claude-sonnet-5-5")).toBe("Claude 서버");
    expect(outsideServer("https://llm.example.com/v1")).toBe("모델 서버");
    expect(outsideServer("http://192.168.0.12:8080")).toBe("모델 서버"); // 같은 집 안의 다른 기기도 이 기기 밖이다
    for (const here of ["http://127.0.0.1:8803", "http://localhost:11434", "http://[::1]:8080", "http://0.0.0.0:8803", "http://LOCALHOST:1"]) expect(outsideServer(here)).toBeNull();
    expect(outsideServer("")).toBeNull(); // 주소가 비면 기본값(이 기기)
    expect(outsideServer(null)).toBeNull();
    expect(outsideServer("주소가 아닌 글")).toBe("모델 서버"); // 못 읽으면 나가는 것으로 본다
  });

  it("지금 연결된 주소는 저장소에서 읽는다(따로 뜬 빠른 질문 창도 같은 값)", () => {
    localStorage.setItem("nekodesk_llm_url", "claude://claude-opus-5-5");
    expect(outsideServer()).toBe("Claude 서버");
    localStorage.setItem("nekodesk_llm_url", "http://127.0.0.1:8803");
    expect(outsideServer()).toBeNull();
  });

  it("이 기기에서 처음 한 번만 글을 준다. 서버 이름은 프로필에 맞춘다", () => {
    expect(takePhotoNotice("claude://claude-sonnet-5-5")).toBe("사진과 문서는 Claude 서버로 가. 민감한 정보는 가리고 보내.");
    expect(takePhotoNotice("claude://claude-sonnet-5-5")).toBeNull();
    expect(takePhotoNotice("https://llm.example.com")).toBeNull(); // 프로필을 바꿔도 다시 안 뜬다
    expect(photoNoticeText("모델 서버")).toBe("사진과 문서는 모델 서버로 가. 민감한 정보는 가리고 보내.");
  });

  it("사진을 빼고 보내는 서버(그림을 못 보는 것으로 아는 곳)면 안 띄우고 봤다고도 안 적는다", () => {
    localStorage.setItem("nekodesk_no_image_servers", JSON.stringify(["https://llm.example.com"]));
    expect(takePhotoNotice("https://llm.example.com")).toBeNull();
    expect(takePhotoNotice("claude://claude-sonnet-5-5")).not.toBeNull();
  });

  it("기기 안 모델에서 붙인 사진은 '봤다'로 치지 않는다 — 나중에 밖으로 나가는 프로필에서 처음 붙일 때 뜬다", () => {
    expect(takePhotoNotice("http://127.0.0.1:8803")).toBeNull();
    expect(takePhotoNotice("claude://claude-sonnet-5-5")).not.toBeNull();
  });

  it("문서는 따로 처음 한 번 — 사진 안내를 본 사람도 문서를 처음 붙일 때 한 번 더. 그림을 못 보는 서버여도 문서는 글로 가니 띄운다", () => {
    expect(takePhotoNotice("claude://claude-sonnet-5-5")).not.toBeNull();
    expect(takeDocNotice("claude://claude-sonnet-5-5")).toBe("사진과 문서는 Claude 서버로 가. 민감한 정보는 가리고 보내.");
    expect(takeDocNotice("claude://claude-sonnet-5-5")).toBeNull();
    localStorage.clear();
    localStorage.setItem("nekodesk_no_image_servers", JSON.stringify(["https://llm.example.com"]));
    expect(takeDocNotice("https://llm.example.com")).toBe("사진과 문서는 모델 서버로 가. 민감한 정보는 가리고 보내.");
    expect(takeDocNotice("http://127.0.0.1:8803")).toBeNull();
  });
});
