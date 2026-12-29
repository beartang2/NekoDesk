/**
 * 하루 리듬과 낮잠(docs/neko-activity-mix.md §2.12). 순수 함수만 — 시각을 인자로 받는다. 언제 물을지·깨우기는 감독(useNekoDirector).
 *
 * 고양이는 새벽·해질녘에 뛰놀고 한낮·깊은 밤에 늘어진다. 시각마다 값 둘을 둔다:
 * - lively(활발함): 혼자 놀 거리 점수에 곱한다. 1 보다 크면 뛰노는 놀이, 작으면 쉬는 놀이 쪽으로 기운다
 * - drowsy(졸림, 0~1): 사용자가 앞에 있어도 낮잠을 고를 확률에 곱한다. 지칠수록(기운이 낮을수록) 더 잘 잔다
 * 사이는 곧게 잇는다 — 정각에 갑자기 달라지지 않게.
 *
 * 기운만으로 재우지 않는다: 뛰노는 놀이가 기운을 많이 써서, '기운 25 아래면 잔다'로 하루를 흉내 내면 가장 활발해야 할 저녁에
 * 한낮보다 더 잤다. 그래서 시간대가 먼저고 기운은 거든다.
 */

/** [시, 활발함, 졸림] — 하루를 한 바퀴 돈다 */
const DAY: readonly (readonly [hour: number, lively: number, drowsy: number])[] = [
  [3, 0.7, 1],
  [6.5, 1.4, 0.1], // 새벽 사냥
  [10, 0.9, 0.4],
  [14, 0.5, 1], // 한낮
  [16, 0.6, 0.8],
  [18.5, 1.3, 0.1], // 해질녘
  [20.5, 1.1, 0.25],
  [23.5, 0.7, 0.9],
];

export interface Rhythm { lively: number; drowsy: number }

/** 그 시각(0~24, 소수는 분)의 리듬 */
export function rhythmAt(hour: number): Rhythm {
  const h = ((hour % 24) + 24) % 24;
  let i = DAY.length - 1;
  while (i > 0 && h < DAY[i][0]) i--;
  const wrapped = h < DAY[0][0]; // 자정을 넘긴 밤: 마지막 점과 다음 날 첫 점 사이
  const a = wrapped ? DAY[DAY.length - 1] : DAY[i], b = wrapped ? DAY[0] : DAY[(i + 1) % DAY.length];
  const from = wrapped ? a[0] - 24 : a[0], to = b[0] <= from ? b[0] + 24 : b[0];
  const t = (h - from) / (to - from);
  return { lively: a[1] + (b[1] - a[1]) * t, drowsy: a[2] + (b[2] - a[2]) * t };
}

/** 기운을 이만큼 쓰거나 채우는 놀이면 기울기를 온전히 받는다. 그보다 약하면 그만큼만 */
const FULL_TILT = 15;
/** 혼자 놀 거리 점수에 곱할 값: 활발한 때는 기운 쓰는 놀이가, 늘어지는 때는 기운 채우는 놀이가 오른다. 기운과 상관없는 놀이는 1 */
export const rhythmTilt = (energyFill = 0, lively = 1): number =>
  lively ** Math.max(-1, Math.min(1, -energyFill / FULL_TILT));

/** 혼자 놀 거리를 고르는 순간마다(깨어서 쉬는 동안 4~5분에 한 번꼴) 낮잠을 고를 바탕 확률: 가장 졸린 때, 기운이 반일 때 */
const NAP_P = 0.12;
/** 놀 거리 대신 낮잠을 고를 확률. 기운이 바닥이면 두 배, 가득이면 0 */
export const napChance = (hour: number, energy: number): number =>
  NAP_P * rhythmAt(hour).drowsy * (100 - Math.max(0, Math.min(100, energy))) / 50;

const NAP_MIN_MS = 20 * 60_000, NAP_MAX_MS = 40 * 60_000;
/** 낮잠 한 번의 길이 */
export const napMs = (r = Math.random()): number => NAP_MIN_MS + r * (NAP_MAX_MS - NAP_MIN_MS);
/** 같이 있던 때(말 걸기·쓰다듬기·놀아 주기·앱을 열었다)와 저절로 깬 때부터 이만큼은 낮잠을 안 잔다 */
export const NAP_QUIET_MS = 5 * 60_000;
