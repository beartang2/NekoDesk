/**
 * 부팅 화면을 걷어도 되는 때(App.tsx BootSplash). 창은 작게 뜨고, 네코 애니메이션이 끝나면 화면이 Rust 에 창을 키워 달라
 * 한다(window_boot_done — 다 커진 뒤 돌아온다). 그 호출이 안 닿거나 늦으면 Rust 가 대신 키우고(BOOT_GRACE) "boot-grown"
 * 으로 알린다. 둘 중 먼저 온 것에 걷는다 — 작은 창에 앱 화면이 보이지 않게. 끝없이 기다리지는 않는다.
 */

import { invoke } from "@tauri-apps/api/core";
import { IS_PHONE } from "./platform";

/**
 * 부팅 단계를 Rust 로그에 남긴다(맥·데스크톱, boot_step). 화면에는 안 보인다. 창이 가려져 있었으면 그것도 적는다 —
 * 화면이 창 키우기를 아예 안 부른 실행이 있었다(2026-12-14 — 대비 규칙이 키움). 어디서 멈췄는지 다음 로그로 본다
 */
export function bootStep(step: string): void {
  if (IS_PHONE) return;
  const hidden = typeof document !== "undefined" && document.hidden;
  void invoke("boot_step", { step: hidden ? `${step}(창 가려짐)` : step, at: Math.round(performance.now()) }).catch(() => {});
}

/** 글꼴 준비를 이만큼만 기다린다. 앱은 시스템 글꼴만 써서 보통 바로 끝난다 — 안 끝난다고 창 키우기를 미루지 않는다 */
export const FONTS_WAIT_MS = 1500;
/** 창이 다 커졌다는 소식을 이만큼 기다리고 그만둔다(Rust 의 대비 규칙 8초 + 키우기보다 길게) */
export const BOOT_GIVE_UP_MS = 15000;

export type BootEnd = "창 다 커짐" | "창 키우기 오류" | "너무 오래 걸림";

export interface BootDeps {
  fontsReady: Promise<unknown>;
  /** window_boot_done: 창이 다 커진 뒤 돌아온다 */
  grow: () => Promise<unknown>;
  /** Rust 가 창을 다 키웠다고 알리면("boot-grown") cb 를 부른다. 돌려주는 것은 듣기 끄기 */
  onGrown: (cb: () => void) => Promise<() => void>;
  /** 단계 이름을 로그에 남긴다(화면에는 안 보인다) */
  step: (name: string) => void;
}

export function waitBootGrown(d: BootDeps): Promise<BootEnd> {
  return new Promise((resolve) => {
    let over = false;
    let off: (() => void) | undefined;
    const end = (why: BootEnd) => {
      if (over) return;
      over = true;
      clearTimeout(giveUp);
      off?.();
      d.step(`부팅 화면 걷음: ${why}`);
      resolve(why);
    };
    const giveUp = setTimeout(() => end("너무 오래 걸림"), BOOT_GIVE_UP_MS);
    d.onGrown(() => { d.step("창 다 커짐 알림 받음"); end("창 다 커짐"); }).then(
      (stop) => { if (over) stop(); else off = stop; },
      (e) => d.step(`알림 듣기 오류: ${String(e)}`),
    );
    let fontsTimer: ReturnType<typeof setTimeout>;
    const fonts = Promise.race([
      d.fontsReady.then(() => "fonts.ready", (e) => `fonts.ready 오류: ${String(e)}`),
      new Promise<string>((r) => { fontsTimer = setTimeout(() => r("fonts.ready 가 늦어 기다리지 않음"), FONTS_WAIT_MS); }),
    ]);
    void fonts
      .then((what) => {
        clearTimeout(fontsTimer);
        d.step(what);
        d.step("invoke 시작");
        return d.grow();
      })
      .then(
        () => { d.step("invoke 끝"); end("창 다 커짐"); },
        // 못 키웠어도 Rust 가 최소 크기를 걸었다. 브라우저(vite 만 띄운 경우)엔 창이 없어 여기로 온다
        (e) => { d.step(`invoke 오류: ${String(e)}`); end("창 키우기 오류"); },
      );
  });
}
