import type { MessagesUsage } from "./claude-messages";

/**
 * Claude 프롬프트 캐시 측정(docs/claude-cache.md §2). 호출 종류별로 usage 의 네 칸(캐시 안 된 입력·캐시 쓰기·캐시 읽기·출력)을
 * 날마다 더해 둔다 — 적중률이 어디서 새는지 실제 사용에서 보려는 것이다.
 *
 * 내용은 남기지 않는다: 저장하는 것은 날짜·호출 종류·모델·횟수·토큰 수뿐이다. 요청의 생김새(chatShape)는 이 실행 동안만
 * 해시로 들고 있다가 다음 요청과 견주고, 저장하지 않는다. 이 기기 것만 센다(동기화하지 않는다).
 * 읽는 법: 설정의 사용량 칸 아랫줄을 누르면 표가 클립보드에 복사된다(cacheReport).
 */

type Json = Record<string, unknown>;

/** [횟수, 캐시 안 된 입력, 캐시 쓰기, 캐시 읽기, 출력, 캐시를 읽은 요청 수] — 마지막 칸은 뒤에 더했다(없는 옛 줄은 0) */
type Row = [number, number, number, number, number, number];
const ZERO = (): Row => [0, 0, 0, 0, 0, 0];
/** 날짜(YYYY-MM-DD) → "종류|모델" → 합 */
type Stats = Record<string, Record<string, Row>>;

const KEY = "nekodesk_cache_stats";
/** 이만큼의 날만 둔다. 하루에 종류 수십 줄이라 다 차도 수십 KB 다 */
const KEEP_DAYS = 21;

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function load(): Stats {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Stats) : {};
  } catch {
    return {};
  }
}

/** 응답 하나가 끝날 때(멈췄어도 받은 만큼) 부른다. 측정이 요청을 막지 않게, 저장이 안 돼도 던지지 않는다 */
export function noteCache(kind: string, model: string, u: MessagesUsage, now = new Date()): void {
  if (u.input + u.cacheWrite + u.cacheRead + u.output === 0) return;
  try {
    const stats = load();
    const day = (stats[dayOf(now)] ??= {});
    const row = (day[`${kind}|${model}`] ??= ZERO());
    row[0] += 1;
    row[1] += u.input;
    row[2] += u.cacheWrite;
    row[3] += u.cacheRead;
    row[4] += u.output;
    row[5] = (row[5] ?? 0) + (u.cacheRead > 0 ? 1 : 0);
    for (const old of Object.keys(stats).sort().slice(0, -KEEP_DAYS)) delete stats[old];
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // 저장소가 막혔거나 찼다 — 측정만 빠진다
  }
}

// ── 채팅 요청의 생김새 ────────────────────────────────────────────────────────

/** 앞 요청의 지문: 도구 목록·system 의 해시와, 메시지 블록마다의 해시. 글은 들고 있지 않는다 */
interface Print {
  at: number;
  tools: number;
  sys: number;
  blocks: number[];
}

/** 이 실행에서 보낸 최근 채팅 요청들(대화 몇 개를 오가도 제 앞 요청을 찾게) */
const recent: Print[] = [];
const RECENT = 6;

/** FNV-1a 32비트. 견주기만 하면 되므로 빠른 것으로 */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function common(a: number[], b: number[]): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

const gapOf = (ms: number) => (ms < 5 * 60_000 ? "5m" : ms < 60 * 60_000 ? "1h" : "1h+");

/**
 * 채팅 요청(Messages 모양 본문)이 앞 요청과 어떤 사이인가 — `자리.사이.간격`. 캐시는 앞 요청이 지점을 찍은 자리까지 글자가
 * 같아야 읽히므로, 앞 요청이 이번 요청의 접두인지를 블록 단위로 본다(서버의 캐시 진단이 하는 견줌을 이쪽에서 한다).
 *
 * - 자리: `first` 질문의 첫 요청, `loop` 도구 결과를 싣고 다시 부른 요청
 * - 사이: `ap` 앞 요청에 덧붙이기만 했다(캐시가 살아 있으면 전부 읽힌다) / `mid` 앞 요청과 중간부터 갈렸다 /
 *   `head` 첫 메시지부터 갈렸다(대화는 이어지는데) / `new` 새 대화 / `sys` system 이 바뀌었다 / `tools` 도구 목록이 바뀌었다 /
 *   `cold` 앱을 켜고 처음이라 견줄 앞 요청이 없다
 * - 간격: 견준 앞 요청을 보낸 지 `5m` 5분 안, `1h` 1시간 안, `1h+` 그 뒤(캐시 수명 5분·1시간과 견준다), `-` 앞 요청 없음
 */
export function chatShape(body: Json, now = Date.now()): string {
  const messages = (Array.isArray(body.messages) ? body.messages : []) as { role?: string; content?: unknown }[];
  const blocksOf = (m: { content?: unknown }) => (Array.isArray(m.content) ? (m.content as Json[]) : []);
  const isResult = (m: { content?: unknown }) => blocksOf(m).some((b) => b?.type === "tool_result");
  // 캐시 지점 표시는 내용이 아니다 — 같은 블록이 다음 요청에서 표시 없이 와도 같은 블록으로 본다.
  // 문서 블록(PDF 원본, 수십 MB 일 수 있다)은 통째로 훑지 않고 길이와 앞뒤 조각으로 알아본다
  const print1 = (b: Json) => {
    const data = b?.type === "document" ? (b.source as { data?: unknown } | undefined)?.data : undefined;
    return typeof data === "string" ? `document:${data.length}:${data.slice(0, 256)}:${data.slice(-256)}` : JSON.stringify({ ...b, cache_control: undefined });
  };
  const blocks = messages.flatMap((m) => blocksOf(m).map((b) => hash(`${m.role}\n${print1(b)}`)));
  const print: Print = { at: now, tools: hash(`${String(body.model)}\n${JSON.stringify(body.tools ?? [])}`), sys: hash(JSON.stringify(body.system ?? "")), blocks };
  const last = messages[messages.length - 1];
  const place = last && isResult(last) ? "loop" : "first";

  let rel = "cold";
  let base: Print | undefined;
  if (recent.length) {
    const same = recent.filter((p) => p.tools === print.tools && p.sys === print.sys);
    if (!same.length) {
      rel = recent.some((p) => p.tools === print.tools) ? "sys" : "tools";
    } else {
      // 가장 길게 겹치는 앞 요청과 견준다(같으면 더 최근 것)
      let kept = -1;
      for (const p of same) {
        const k = common(p.blocks, blocks);
        if (k >= kept) [kept, base] = [k, p];
      }
      const users = messages.filter((m) => m.role === "user" && !isResult(m)).length;
      rel = kept === base!.blocks.length ? "ap" : kept > 0 ? "mid" : users <= 1 ? "new" : "head";
      if (kept === 0) base = undefined;
    }
  }
  const from = base ?? recent[recent.length - 1];
  recent.push(print);
  if (recent.length > RECENT) recent.shift();
  return `${place}.${rel}.${from ? gapOf(now - from.at) : "-"}`;
}

/** 테스트용: 들고 있던 지문을 비운다 */
export function resetChatShapes(): void {
  recent.length = 0;
}

// ── 읽기 ──────────────────────────────────────────────────────────────────────

const pct = (r: Row) => {
  const prompt = r[1] + r[2] + r[3];
  return prompt ? `${Math.round((r[3] / prompt) * 100)}%` : "-";
};
const add = (a: Row, b: Row): Row => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4], (a[5] ?? 0) + (b[5] ?? 0)];
/** Console 의 '캐시 읽기 비율': 캐시 읽기 ÷ (캐시 읽기 + 캐시 안 된 입력). 캐시 쓰기는 분모에 안 든다(사용자의 Console 화면 숫자로 확인, 2026-12-06) */
const consolePct = (r: Row) => (r[1] + r[3] ? `${Math.round((r[3] / (r[1] + r[3])) * 100)}%` : "-");
/** 캐시를 조금이라도 읽은 요청의 몫 */
const reqPct = (r: Row) => (r[0] ? `${Math.round(((r[5] ?? 0) / r[0]) * 100)}%` : "-");

/**
 * 최근 `days` 일의 표(글). 줄마다: 종류, 모델, 횟수, 캐시 안 된 입력, 캐시 쓰기, 캐시 읽기, 출력, 읽기 비율, 읽은 요청.
 * 읽기 비율 = 캐시 읽기 ÷ (캐시 안 된 입력 + 캐시 쓰기 + 캐시 읽기) — 입력 토큰 가운데 캐시에서 읽은 몫이다.
 * 읽은 요청 = 캐시를 조금이라도 읽은 요청 ÷ 요청.
 * Console 비율 = 캐시 읽기 ÷ (캐시 읽기 + 캐시 안 된 입력) — Console 화면의 '캐시 읽기 비율'과 같은 식이다(쓰기는 분모에 안 든다).
 * 읽기 비율은 쓰기까지 분모에 넣어 값(돈)에 더 가깝다: 쓰기는 1.25배·2배 값이라, Console 비율이 높아도 쓰기가 많으면 싸지 않다.
 */
export function cacheReport(days = 7, now = new Date()): string {
  const stats = load();
  const since = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)));
  const picked = Object.keys(stats).filter((d) => d >= since).sort();
  const byKey = new Map<string, Row>();
  const byDay: string[] = [];
  let all = ZERO();
  let chat = ZERO();
  for (const d of picked) {
    let sum = ZERO();
    for (const [key, row] of Object.entries(stats[d])) {
      byKey.set(key, add(byKey.get(key) ?? ZERO(), row));
      sum = add(sum, row);
      if (key.startsWith("chat.")) chat = add(chat, row);
    }
    all = add(all, sum);
    byDay.push(`${d.slice(5)} ${pct(sum)}(${sum[0]})`);
  }
  const line = (name: string, r: Row) => `${name}\t${r[0]}\t${r[1]}\t${r[2]}\t${r[3]}\t${r[4]}\t${pct(r)}\t${reqPct(r)}\t${consolePct(r)}`;
  const rows = [...byKey.entries()]
    .sort((a, b) => b[1][1] + b[1][2] + b[1][3] - (a[1][1] + a[1][2] + a[1][3]))
    .map(([key, r]) => line(key.replace("|", "\t"), r));
  return [
    `NekoDesk Claude 캐시 (${since} ~ ${dayOf(now)}, 이 기기)`,
    "종류\t모델\t횟수\t입력(캐시 안 됨)\t캐시 쓰기\t캐시 읽기\t출력\t읽기 비율\t읽은 요청\tConsole 비율",
    ...rows,
    line("합계\t", all),
    line("채팅 합계\t", chat),
    `날짜별 읽기 비율(횟수): ${byDay.join(", ") || "없음"}`,
  ].join("\n");
}
