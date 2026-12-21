/** 혼자 놀기 이름(사람이 읽는 말). 기울기 재료(agent/neko-mind)·네코가 직접 고르는 도구(neko/nekoAct)·제 상태 보기가 같이 쓴다 */
export const ACT_LABEL: Partial<Record<string, string>> = {
  draw: "그림 그리기", music: "음악 듣기", butterfly: "나비 쫓기", snack: "간식", stretch: "기지개", reading: "신문 읽기", groom: "세수",
  knead: "꾹꾹이", yarn: "털실 공놀이", giftplay: "선물 갖고 놀기", box: "상자", window: "창밖 구경", dig: "상자 뒤지기", climb: "벽 타기",
  tower: "창 탐험", gaze: "쳐다보기", lamp: "조명 켜고 끄기", cattower: "캣타워", wheel: "캣휠", sofa: "소파에서 쉬기", table: "탁자에서 놀기",
  magic: "마법 놀이", vacuum: "로봇청소기 타기",
  bubbles: "비눗방울",
  fperch: "가구 위에 올라앉기", fhide: "가구 안에 숨기", fscratch: "가구 긁기", fbat: "가구에 매달린 것 치기",
  snowcatch: "눈송이 잡기", snowman: "눈사람 만들기", raindrop: "빗방울 톡톡", leafbrella: "나뭇잎 우산", leafchase: "낙엽 쫓기", thunder: "천둥에 숨기",
};

/** neko.act 의 갈 곳·선물 다루기 키(도구 표·nekoAct 가 같이 쓴다 — 도구 표가 nekoAct 를 바로 부르면 고리가 생긴다) */
export const PLACE_KEYS = ["room", "living", "yard"] as const;
export const GIFT_HOWS = ["sniff", "bat", "roll", "sit_on", "bite", "bring"] as const;

/** 날기(엔진 fly — 저절로만 한다, neko.act 에는 없다): 탈것 이름(fly-rig RIDES 키) */
export const RIDE_LABEL: Record<string, string> = { chute: "낙하산", wings: "날개", jet: "제트팩", balloons: "풍선", magic: "마법", swing: "털실 줄 타기", boots: "로켓 부츠", bubble: "비눗방울", star: "별", plane: "종이비행기" };
/** 날기 상황: 언제 저절로 나는지(when — neko.self)·기억에 남는 한 일(did — 최근 한 일) */
export const FLY_WHY: Record<"down" | "up" | "back", { when: string; did: string }> = {
  down: { when: "높은 데서 떨어질 때", did: "높은 데서 떨어지다 펴고 내려옴" },
  back: { when: "세게 던져졌을 때", did: "세게 던져졌다가 날아 돌아옴" },
  up: { when: "마당에서 못 닿는 높은 창 위로 갈 때", did: "못 닿는 높은 창 위로 날아 오름" },
};
