import { EXP_SANDBOX, expUrl } from "../lib/expView";

/**
 * 네코가 만든 HTML 실험 한 장(lib/expView). 앱과 다른 출처의 sandbox 틀 — 스크립트만 돈다. 같은 출처·팝업·폼·위 창 이동은 없고,
 * 앱 CSP 의 frame-src 가 nekoexp: 만 허락해 틀이 바깥 주소로 옮겨 가지도 못한다. 카메라·마이크 따위 권한(allow)도 주지 않는다
 */
export function ExpFrame({ token, name, className }: { token: string; name: string; className?: string }) {
  return <iframe className={className} src={expUrl(token)} sandbox={EXP_SANDBOX} referrerPolicy="no-referrer" title={name} />;
}
