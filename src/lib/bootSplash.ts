/**
 * 부팅 화면을 걷어도 되는 때(Sidebar.tsx BootSplash, 맥). 창은 작게 뜨고, 메인 창 페이지가 다 뜨면 Rust 가 고양이 기지개를
 * 잠깐 보인 뒤 창을 키우고 "boot-grown" 으로 알린다(lib.rs boot_page_load — 화면의 타이머·호출은 안 기다린다). 그 알림에
 * 걷는다 — 작은 창에 앱 화면이 보이지 않게. 끝없이 기다리지는 않는다.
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

/** 창이 다 커졌다는 소식을 이만큼 기다리고 그만둔다(Rust 의 대비 규칙 setup 뒤 5초 + 키우기보다 길게) */
export const BOOT_GIVE_UP_MS = 15000;

export type BootEnd = "창 다 커짐" | "창 없음" | "너무 오래 걸림";

export interface BootDeps {
  /** Rust 가 창을 다 키웠다고 알리면("boot-grown") cb 를 부른다. 돌려주는 것은 듣기 끄기 */
  onGrown: (cb: () => void) => Promise<() => void>;
  /** 이미 다 키웠나(boot_grown). 듣기 전에 알림이 지나갔을 수 있어 듣기 시작한 뒤 묻는다 */
  grown: () => Promise<boolean>;
  /** 단계 이름을 로그에 남긴다(화면에는 안 보인다) */
  step: (name: string) => void;
}

export function waitBootGrown(d: BootDeps): Promise<BootEnd> {
  return new Promise((resolve) => {
    let over = false;
    let off: (() => void) | undefined;
    // 기다리는 동안 창이 가려지고 다시 보이는 것도 남긴다 — 가려진 창은 macOS 가 웹뷰 타이머를 늦출 수 있다
    const seen = () => d.step(document.hidden ? "창이 가려졌다" : "창이 다시 보인다");
    const end = (why: BootEnd) => {
      if (over) return;
      over = true;
      clearTimeout(giveUp);
      off?.();
      document.removeEventListener("visibilitychange", seen);
      d.step(`부팅 화면 걷음: ${why}`);
      resolve(why);
    };
    const giveUp = setTimeout(() => end("너무 오래 걸림"), BOOT_GIVE_UP_MS);
    document.addEventListener("visibilitychange", seen);
    d.onGrown(() => { d.step("창 다 커짐 알림 받음"); end("창 다 커짐"); }).then(
      (stop) => {
        if (over) return stop();
        off = stop;
        return d.grown().then(
          (yes) => { if (yes) { d.step("이미 다 커져 있었다"); end("창 다 커짐"); } },
          // 창이 없다(브라우저로 vite 만 띄움) — 기다릴 것이 없다
          (e) => { d.step(`물어보기 오류: ${String(e)}`); end("창 없음"); },
        );
      },
      (e) => { d.step(`알림 듣기 오류: ${String(e)}`); end("창 없음"); },
    );
  });
}
