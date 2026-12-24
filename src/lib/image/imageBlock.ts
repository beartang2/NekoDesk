import { isClaudeUrl } from "../claude-models";

/**
 * 그림을 못 받는 것으로 이미 아는 모델 서버엔 사진을 처음부터 빼고 보낸다(사용자: 사진 속 카드·계좌 번호가 바깥으로 나가는 게 걱정 —
 * 예전엔 먼저 그대로 보내고 서버가 못 받는다고 답한 뒤에야 빼고 다시 보냈다). '이미 안다'는 두 가지, 이름으로 짐작하지 않는다:
 * - 서버가 알려 준 값: llama.cpp 의 /props `modalities.vision` 이 false(agent/llm-client fetchLoadedModel 이 채운다 — 이 앱 실행 동안)
 * - 거절당한 기록: 사진 때문에 실패했다가 사진을 빼니 된 바깥 서버 주소(이 기기에 남긴다 — 다음에 켜도). 주소가 바뀌면 새 서버로 본다
 * Claude 는 늘 그림을 본다. 이 기기 안에서 도는 모델은 기록하지 않는다(사진이 기기 밖으로 안 나간다 — 지금처럼 보내 보고 뺀다).
 */

/** 지금 연결된 모델 주소(stores/settingsStore 의 K.llmUrl 과 같은 키) — 따로 뜬 창도 같은 저장소라 지금 값을 읽는다 */
const URL_KEY = "nekodesk_llm_url";
/** 거절당한 서버 주소 목록 */
const KEY = "nekodesk_no_image_servers";
const KEEP = 20;

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const refused = (): string[] => {
  try {
    const v = JSON.parse(read(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
};
const norm = (url: string) => url.trim().replace(/\/+$/, "");

/** 서버가 알려 준 그림 보기(주소마다). 모르면 없다 */
const reported = new Map<string, boolean>();

export function noteServerVision(url: string, vision: boolean | undefined): void {
  if (vision === undefined) reported.delete(norm(url));
  else reported.set(norm(url), vision);
}

/** 사진을 빼니 된 바깥 서버(부르는 쪽이 이 기기 밖인지 본다) */
export function noteImagesRefused(url: string): void {
  const u = norm(url);
  if (!u || isClaudeUrl(u)) return;
  const list = refused().filter((x) => x !== u);
  try { localStorage.setItem(KEY, JSON.stringify([...list, u].slice(-KEEP))); } catch { /* 못 적으면 다음에 한 번 더 보내 보고 뺀다 */ }
}

/** 그림을 본다고 서버가 알려 줬고 거절당한 적도 없는가(Claude 는 부르는 쪽이 가른다) */
export function serverSeesImages(url: string): boolean {
  return reported.get(norm(url)) === true && !imagesBlocked(url);
}

/** 이 주소엔 사진을 빼고 보내는가 */
export function imagesBlocked(url: string | null = read(URL_KEY)): boolean {
  if (!url?.trim() || isClaudeUrl(url)) return false;
  const u = norm(url);
  return reported.get(u) === false || refused().includes(u);
}
