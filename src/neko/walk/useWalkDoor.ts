import { useEffect, useRef, useState } from "react";
import { backFromWalk, leaveForWalk, walkedOff } from "../doorTrip";
import { useNekoStore } from "../nekoStore";

/** 앱을 켠 지 이만큼(ms) 안에 산책 중인 것을 알았으면 전부터 나가 있던 것이다: 문으로 나가는 모습 없이 바로 */
export const BOOT_MS = 10_000;

/**
 * 화면에서 네코가 없는가. 산책 중(gone)이 되면 고양이 문으로 다 나간 뒤에 참이 되고, 돌아오면 바로 거짓이 되며 문으로 들어온다(사용자 2026-12-31).
 * 산책의 시각·기록은 gone 그대로 따로 흐른다 — 여기는 보이는 것만
 */
export function useWalkDoor(gone: boolean): boolean {
  const [out, setOut] = useState(gone), was = useRef(gone);
  useEffect(() => {
    if (was.current === gone) return;
    was.current = gone;
    const at = () => useNekoStore.getState().stage.placement;
    if (!gone) { backFromWalk(at()); setOut(false); return; }
    let live = true;
    void (performance.now() < BOOT_MS ? Promise.resolve() : leaveForWalk(at())).then(() => { if (live) { walkedOff(); setOut(true); } });
    return () => { live = false; };
  }, [gone]);
  return out;
}
