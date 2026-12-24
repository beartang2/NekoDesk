import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { EXP_SANDBOX, expUrl } from "../../lib/expView";
import { IS_PHONE } from "../../lib/platform";
import { useLeaving } from "../Fold";
import "./ExpFrame.css";

/** 저장할 수 있는 크기(Rust exp_save::SAVE_MAX 와 같다) */
const SAVE_MAX = 20 * 1024 * 1024;
/**
 * 저장 하나 뒤에 쉬는 시간. 웹뷰는 한 번 누른 것을 5초 동안 '눌렀다'(navigator.userActivation)로 친다 — 그보다 길게 쉬어
 * 한 번 누른 것으로 두 개가 저장되지 않게 한다
 */
const SAVE_REST_MS = 5500;
/** 웹뷰가 눌렀다고 치는 이벤트 */
const OWN_INPUT = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;
const NOTICE_MS = 6000;
const SAVED = "다운로드 폴더에 저장됨";

interface Notice { text: string; path?: string }

const toBase64 = (bytes: ArrayBuffer) => new Promise<string>((done, fail) => {
  const r = new FileReader();
  r.onload = () => done(String(r.result).split(",")[1] ?? "");
  r.onerror = () => fail(r.error);
  r.readAsDataURL(new Blob([bytes]));
});

/**
 * 네코가 만든 HTML 실험 한 장(lib/expView). 앱과 다른 출처의 sandbox 틀 — 스크립트만 돈다. 같은 출처·팝업·폼·위 창 이동은 없고,
 * 앱 CSP 의 frame-src 가 nekoexp: 만 허락해 틀이 바깥 주소로 옮겨 가지도 못한다. 카메라·마이크 따위 권한(allow)도 주지 않는다.
 *
 * 저장 버튼(<a download>): 틀 안의 다리(src-tauri/src/exp_save.js)가 이름과 본문을 보내면 맥은 다운로드 폴더, 폰은 공유 창으로.
 * 보낸 것은 믿지 않는다 — 이 틀이 보냈는지, 사용자가 방금 눌렀는지(이 화면의 userActivation 은 웹뷰가 적어 틀이 못 꾸민다),
 * 연달아 오는지를 여기서 보고, 이름·형식·본문은 Rust(exp_save)가 본다. 무엇을 눌렀는지까지는 알 수 없다
 */
export function ExpFrame({ token, name, className }: { token: string; name: string; className?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [shown, leaving] = useLeaving(notice, 200);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    // 쉬기 시작한 때: 앞 저장, 또는 앱 화면을 누른 때 — 앱 쪽을 누른 것(실험 열기, 'Finder에서 보기')도 userActivation 을 켜서,
    // 그것으로 실험이 저장하지 못하게 한다. 틀 안을 누른 것은 이 문서에 이벤트로 오지 않는다
    let last = navigator.userActivation?.isActive ? performance.now() : -Infinity;
    const own = () => { last = performance.now(); };
    let busy = false;
    let more = false; // 저장하는 사이에 또 왔다
    // 같은 글이면 그대로 둔다 — 틀이 끝없이 보내도 다시 그리지 않는다
    const say = (text: string) => setNotice((n) => (n?.text === text ? n : { text }));
    // 저장된 자리를 보여 주는 중이면 그 링크는 남긴다
    const wait = () => setNotice((n) => {
      const text = n?.path ? `${SAVED}. 다음 저장은 5초 뒤에 할 수 있습니다.` : "지금은 저장할 수 없습니다. 5초 뒤에 다시 눌러 주세요.";
      return n?.text === text ? n : { ...n, text };
    });
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = (e.data && typeof e.data === "object" ? e.data : {}) as Record<string, unknown>;
      if (m.kind !== "neko-exp-save") return;
      if (busy) { more = true; return; }
      if (performance.now() - last < SAVE_REST_MS) return wait();
      if (!navigator.userActivation?.isActive) return say("누르지 않은 저장을 막았습니다.");
      if (typeof m.size === "number" && m.size > SAVE_MAX) return say("저장하지 못했습니다: 20MB가 넘습니다.");
      const bytes = m.bytes;
      if (!(bytes instanceof ArrayBuffer)) return say("저장하지 못했습니다: 내용을 읽을 수 없습니다.");
      if (bytes.byteLength > SAVE_MAX) return say("저장하지 못했습니다: 20MB가 넘습니다.");
      last = performance.now();
      busy = true;
      more = false;
      // 이름을 안 적은 저장은 실험 이름으로(확장자는 Rust 가 mime 으로)
      const given = typeof m.name === "string" ? m.name.slice(-1000) : "";
      const args = {
        name: given.trim() ? given : name.replace(/\.html?$/i, "").replace(/[./\\]/g, "-"),
        mime: typeof m.mime === "string" ? m.mime.slice(0, 200) : "",
      };
      void (async () => {
        try {
          const data = await toBase64(bytes);
          if (IS_PHONE) await invoke<boolean>("exp_share", { ...args, data });
          else setNotice({ text: SAVED, path: await invoke<string>("exp_save", { ...args, data }) });
          if (more) wait();
        } catch (err) {
          setNotice({ text: `저장하지 못했습니다: ${err}` });
        } finally {
          busy = false;
        }
      })();
    };
    window.addEventListener("message", onMessage);
    for (const t of OWN_INPUT) window.addEventListener(t, own, true);
    return () => {
      window.removeEventListener("message", onMessage);
      for (const t of OWN_INPUT) window.removeEventListener(t, own, true);
    };
  }, [name]);

  return (
    <>
      <iframe ref={frame} className={className} src={expUrl(token)} sandbox={EXP_SANDBOX} referrerPolicy="no-referrer" title={name} />
      {shown && (
        <div className={`exp-notice${leaving ? " exp-notice--out" : ""}`} role="status">
          <span>{shown.text}</span>
          {shown.path && <button type="button" onClick={() => void invoke("reveal_in_finder", { path: shown.path })}>Finder에서 보기</button>}
        </div>
      )}
    </>
  );
}
