import { useCallback, useEffect, useRef, useState } from "react";
import type { AttachedFile } from "./useAgentLoop";
import type { ChipFile } from "../components/Attachments";
import { storeFile, removeFile } from "../agent/file-store";
import { resizeImageForLlm, splitTall } from "../lib/image";
import { docApi } from "../api/tauri";
import { docKindOf } from "../lib/docs";
import { takeDocNotice, takePhotoNotice } from "../lib/photoNotice";
import { appEvents } from "../lib/events";

/**
 * 입력창 첨부(사용자 2026-12-09: "용량이 좀 크면 올라가는 과정이 안 보여서 계속 새로 첨부하게 된다"). 고르기·붙여넣기·끌어다 놓기·폰 첨부가 다 add 한 길.
 * 받는 순간 칩이 생기고 읽는 동안 '읽는 중'(PDF 는 읽은 쪽만큼 막대), 다 읽으면 그 자리에서 평소 칩으로, 못 읽으면 '못 읽음 · 까닭'.
 * 입력창에 이미 있는 같은 파일(이름·크기·수정 시각)은 다시 읽지 않는다. 읽는 중에 ✕ 면 취소 — 늦게 온 결과는 버린다(Rust 쪽 읽기는 끝까지 돈다).
 * 읽는 중에 보내기를 누르면(wait) 다 읽은 뒤 onReady 로 다시 부른다 — 반쯤 읽은 파일이 빠진 채 가지 않는다
 */

/** 입력창 칩 하나: id 는 이 칩, sig 는 같은 파일 알아보기 */
type Slot = ChipFile & { id: number; sig: string };

let seq = 0;

/** 파일 하나를 보낼 첨부로 읽는다. 못 읽으면 docError(칩 '못 읽음 · 까닭', 네코에게도 이름과 까닭 한 줄). warning 은 읽었지만 알릴 것 */
export async function readAttachment(file: File, onProgress: (done: number) => void): Promise<{ got: AttachedFile; warning?: string }> {
  const base = { name: file.name, content: "", size: file.size, type: file.type };
  if (file.type.startsWith("image/")) {
    // 세로로 긴 캡처는 Claude 에 보낼 조각도 같이 만든다(lib/image splitTall) — 화면·저장은 지금처럼 한 장
    const [dataUrl, pieces] = await Promise.all([resizeImageForLlm(file), splitTall(file)]);
    return { got: { ...base, dataUrl, ...(pieces ? { pieces } : {}) } };
  }
  // 오피스 문서·PDF·한글(docs/neko-office-docs.md §1): 원본은 이 기기에 두고 글(마크다운)로 바꿔 싣는다
  if (docKindOf(file.name)) {
    try {
      const r = await docApi.attach(file, onProgress);
      return { got: { ...base, content: r.text, doc: r.ref }, warning: r.warnings[0] };
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : typeof e === "string" && e ? e : "문서를 못 읽었어.";
      return { got: { ...base, docError: why } };
    }
  }
  return { got: { ...base, content: isTextFile(file) ? await readFileAsText(file) : "" } };
}

export function useAttach({ onNote, onReady }: {
  /** 읽고 나서 띄울 안내 한 줄(문서 경고, 사진·문서 첫 안내 — lib/photoNotice) */
  onNote: (note: string) => void;
  /** wait 로 기다리던 보내기 — 다 읽으면 그때의 것을 부른다 */
  onReady: () => void;
}) {
  const [files, setFiles] = useState<Slot[]>([]);
  const [armed, setArmed] = useState(false);
  // 입력창에 있는 칩(id → sig). 렌더를 기다리지 않고 바로 본다 — 끌어 놓기 처리기는 예전 렌더의 add 를 쥐고 있고, 연달아 놓은 것도 걸러야 한다
  const live = useRef(new Map<number, string>());
  const noteRef = useRef(onNote);
  noteRef.current = onNote;
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  const reading = files.some((f) => f.reading !== undefined);

  const add = useCallback((selected: File[]) => {
    const patch = (id: number, next: (f: Slot) => Slot) => setFiles((prev) => prev.map((f) => (f.id === id ? next(f) : f)));
    let added = false;
    for (const file of selected) {
      const sig = `${file.name}\0${file.size}\0${file.lastModified}`;
      if ([...live.current.values()].includes(sig)) continue;
      const id = ++seq;
      live.current.set(id, sig);
      storeFile(file); // file.upload 도구가 이름으로 꺼낸다
      added = true;
      setFiles((prev) => [...prev, { id, sig, name: file.name, content: "", size: file.size, type: file.type, reading: true }]);
      // 진행 이벤트는 결과보다 늦게 올 수 있다 — 다 읽은 칩은 그대로
      void readAttachment(file, (p) => patch(id, (f) => (f.reading === undefined ? f : { ...f, reading: p }))).then(({ got, warning }) => {
        if (!live.current.has(id)) return; // 그새 ✕
        patch(id, () => ({ ...got, id, sig }));
        const note = warning ?? (got.doc ? takeDocNotice() : null) ?? (got.dataUrl ? takePhotoNotice() : null);
        if (note) noteRef.current(note);
      });
    }
    if (added) appEvents.emit("nekoHint", { kind: "attach" });
  }, []);

  /** ✕ — 읽는 중이면 취소 */
  const remove = (index: number) => {
    const f = files[index];
    if (!f) return;
    live.current.delete(f.id);
    removeFile(f.name);
    setFiles((prev) => prev.filter((x) => x.id !== f.id));
  };

  /** 보낼 첨부(칩 표시를 뺀 것)를 꺼내고 입력창을 비운다 */
  const take = (): AttachedFile[] => {
    live.current.clear();
    setFiles([]);
    setArmed(false);
    return files.map(({ id: _id, sig: _sig, reading: _r, ...f }) => f);
  };

  /** 읽는 중이면 보내기를 걸어 두고 true(다 읽으면 onReady) */
  const wait = () => {
    if (reading) setArmed(true);
    return reading;
  };

  useEffect(() => {
    if (!armed || reading) return;
    setArmed(false);
    readyRef.current();
  }, [armed, reading]);

  return { files, reading, armed, add, remove, take, wait, disarm: () => setArmed(false) };
}

function isTextFile(file: File): boolean {
  return (
    file.type.startsWith("text/") ||
    /\.(js|ts|tsx|jsx|json|md|markdown|yaml|yml|toml|rs|py|go|java|c|cpp|h|css|html|xml|sh|bash|zsh|fish|env|gitignore|log|csv|sql|txt)$/i.test(file.name)
  );
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve((e.target?.result as string) ?? "");
    reader.onerror = () => resolve("");
    reader.readAsText(file);
  });
}
