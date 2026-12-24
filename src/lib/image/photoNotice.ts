import { isClaudeUrl } from "../claude-models";
import { imagesBlocked } from "./imageBlock";

/**
 * 사진 첨부 안내(사용자: 일단 claude 서버로 전송되니까 민감한 정보가 담긴 사진은 조심하라고 안내를 작게). 글자는 밖으로 나가기 전에 앱이
 * 검사해 가리지만 그림 속 글자(카드·계좌 번호 등)는 못 가린다 — 붙인 사진은 그대로 모델 서버로 가고, 그 대화가 이어지는 동안 다시 실린다.
 * 사진을 처음 붙일 때 이 기기에서 한 번만 한 줄을 보인다(매번 뜨면 안 읽게 된다). 다시 보는 곳은 설정 › 모델 프로필의 설명이다.
 */

/** 지금 연결된 모델 주소(stores/settingsStore 의 K.llmUrl 과 같은 키). 따로 뜬 창(빠른 질문)도 같은 저장소라 지금 값을 읽는다 */
const URL_KEY = "nekodesk_llm_url";
/** 이 기기에서 안내를 봤다. 기기마다 한 번씩 — 맥과 폰은 프로필도 화면도 다르다 */
const SEEN_KEY = "nekodesk_photo_notice_seen";
/** 문서 첨부로 안내를 봤다 — 사진 안내를 이미 본 사람도 문서를 처음 붙일 때 한 번 더 본다(docs/neko-office-docs.md §5.3) */
const DOC_SEEN_KEY = "nekodesk_doc_notice_seen";

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

/**
 * 첨부가 가는 바깥 서버의 이름. 이 기기 안에서 도는 모델(로컬 프로필은 늘 루프백 주소다, 외부 프로필이라도 주소가 이 기기면 같다)이면 null.
 * 주소를 못 읽으면 밖으로 나가는 것으로 본다(안내가 빠지는 쪽보다 한 번 더 뜨는 쪽이 낫다). 주소가 비었으면 기본값(이 기기)이다.
 * 그림을 못 본다고 아직 모르는 서버엔 사진이 한 번은 간다 — 먼저 그대로 보내고, 서버가 못 받는다고 답한 뒤에야 빼고 다시 보낸다(llm-client).
 * 못 보는 것으로 이미 아는 서버(lib/imageBlock)엔 처음부터 빼고 보내니 안내하지 않는다(takePhotoNotice)
 */
export function outsideServer(url: string | null = read(URL_KEY)): string | null {
  if (isClaudeUrl(url)) return "Claude 서버";
  if (!url?.trim()) return null;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return "모델 서버"; }
  const here = host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "0.0.0.0" || /^127\.\d+\.\d+\.\d+$/.test(host);
  return here ? null : "모델 서버";
}

export const photoNoticeText = (server: string) => `사진과 문서는 ${server}로 가. 민감한 정보는 가리고 보내.`;

/**
 * 사진을 붙였을 때 부른다: 밖으로 나가는 프로필이고 이 기기에서 처음이면 안내 글을 주고 봤다고 적는다. 아니면 null.
 * 사진을 빼고 보내는 서버면 안 띄우고 봤다고도 안 적는다 — 그림을 보는 서버로 바꾸면 그때 한 번 뜬다
 */
export function takePhotoNotice(url: string | null = read(URL_KEY)): string | null {
  const server = outsideServer(url);
  if (!server || read(SEEN_KEY) || imagesBlocked(url)) return null;
  try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* 못 적으면 다음에 한 번 더 보인다 */ }
  return photoNoticeText(server);
}

/**
 * 문서를 붙였을 때 부른다(docs/neko-office-docs.md §5.3): 밖으로 나가는 프로필이고 이 기기에서 문서로는 처음이면 같은 안내 글. 문서는 글로
 * 가니(PDF 는 Claude 에 원본 그대로) 그림을 못 보는 서버여도 간다 — 사진처럼 빼지 않는다. 고치기(doc.make)의 실행 칸 사본 얘기는 그 확인 창이 한다
 */
export function takeDocNotice(url: string | null = read(URL_KEY)): string | null {
  const server = outsideServer(url);
  if (!server || read(DOC_SEEN_KEY)) return null;
  try { localStorage.setItem(DOC_SEEN_KEY, "1"); } catch { /* 못 적으면 다음에 한 번 더 보인다 */ }
  return photoNoticeText(server);
}
