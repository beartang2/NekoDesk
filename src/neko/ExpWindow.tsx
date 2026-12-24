import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ExpFrame } from "../components/viewer/ExpFrame";
import { EXP_OPEN_EVENT, EXP_OPEN_KEY, parseExpOpen, type ExpOpen } from "../lib/expView";
import "./ExpWindow.css";

const read = (): ExpOpen | null => { try { return parseExpOpen(JSON.parse(localStorage.getItem(EXP_OPEN_KEY) ?? "null")); } catch { return null; } };

/**
 * 맥의 HTML 실험 보기 창(panel_open "neko-exp", lib/expView): 창 하나에 틀 하나. 따로 뜬 창이라 실험이 무한 반복으로 멈춰도 이 창만
 * 멈춘다(닫으면 끝난다). 떠 있으면 다른 실험이 오면 바꿔 단다. 제목은 실험 이름
 */
export function ExpWindow() {
  const [open, setOpen] = useState<ExpOpen | null>(read);
  useEffect(() => {
    const un = listen(EXP_OPEN_EVENT, (e) => { const o = parseExpOpen(e.payload); if (o) setOpen(o); });
    return () => { void un.then((f) => f()).catch(() => {}); };
  }, []);
  useEffect(() => { if (open?.name) void getCurrentWindow().setTitle(open.name).catch(() => {}); }, [open?.name]);
  if (!open) return null;
  return <ExpFrame key={open.token} token={open.token} name={open.name} className="exp-window" />;
}
