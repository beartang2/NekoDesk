import { nekoLookImage } from "./look/NekoPortrait";
import { useNekoStore } from "./nekoStore";
import { colorsText, lookText } from "./look/summarize";

/**
 * 네코가 제 모습을 그릴 때 보는 것(내부 도구 neko.self 의 portrait — 사용자: 꾸미기 값을 글로 주는 대신 제 모습 그림을 보고 그리게).
 * 기본 자세 그림 한 장과 색값만 — 귀·꼬리·무늬 모양은 그림에 있고, 색만은 눈대중으로 뽑으면 어긋나 엔진 값을 같이 준다.
 * 그림을 못 구우면(창이 가려져 엔진이 안 그림, 캔버스 없음) 글로 쓴 모습으로 떨어진다. look = 루프가 그림을 못 실을 때 쓸 그 글
 */
export async function selfPortrait(): Promise<{ text: string; look: string; page_images?: string[] }> {
  const a = useNekoStore.getState().appearance, look = `모습: ${lookText(a)}`;
  try {
    return { text: `네 모습 그림(기본 자세) 1장. 색값: ${colorsText(a)}`, look, page_images: [await nekoLookImage(a)] };
  } catch {
    return { text: look, look };
  }
}
