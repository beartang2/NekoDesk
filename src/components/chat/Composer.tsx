// 입력창(App.tsx 에서 옮김)
import React, { useRef, useEffect, useState } from "react";
import { IS_PHONE } from "../../lib/platform";
import { createPortal } from "react-dom";
import { Paperclip, ArrowUp, Loader2, Zap, X } from "lucide-react";
import { historyStep, type HistoryPos } from "../../lib/chat/input-history";
import { Attachments } from "./Attachments";
import { FoldSlot } from "../ui";
import { EffortPicker } from "./EffortPicker";
import { type QueuedMessage } from "../../hooks/useAgentLoop";
import { isAutoApprove, setAutoApprove } from "../../agent/loop/permissions";
import { useAttach } from "../../hooks/useAttach";
import type { AttachedFile } from "../../hooks/useAgentLoop";

/** 저장해둔 첨부 JSON 을 되살린다. 깨져 있으면 첨부 없이 글만 보여준다. */
export function parseAttachments(raw: string | null | undefined): AttachedFile[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as AttachedFile[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function Composer({
  onSend,
  onStop,
  onActivity,
  isRunning,
  locked,
  queued,
  onCancelQueued,
  history,
}: {
  onSend: (text: string, files: AttachedFile[]) => void;
  onStop: () => void;
  onActivity: () => void;
  /** 네코가 일하는 중. 입력은 받는다 — 보낸 말은 줄 서 있다가 도구 사이에 읽힌다. */
  isRunning: boolean;
  /** 입력 자체를 막는다(끝말잇기에서 고양이 차례). */
  locked: boolean;
  /** 일하는 사이 보낸, 아직 네코가 못 읽은 말. */
  queued: QueuedMessage[];
  onCancelQueued: (id: string) => void;
  /** 이 세션에서 보냈던 메시지, 오래된 것부터. ↑ 로 되살린다. */
  history: string[];
}) {
  const [value, setValue] = useState("");
  /** 사진·문서를 처음 붙였을 때 한 번 보이는 안내(lib/photoNotice)나 문서 경고. 그 첨부를 보내거나 빼면 사라진다 */
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  // 첨부 칩: 받는 순간 생기고 읽는 동안 '읽는 중'. 읽는 중에 보내면 다 읽은 뒤 submit 이 다시 불린다(그동안 글은 못 고친다)
  const att = useAttach({ onNote: setPhotoNote, onReady: () => submit() });
  const files = att.files;
  const [autoMode, setAutoMode] = useState(isAutoApprove);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // ↑/↓ 로 보던 기록의 위치와, 그전에 쓰고 있던 초안.
  const [histPos, setHistPos] = useState<HistoryPos>(null);
  const draftRef = useRef("");

  function submit() {
    const text = value.trim();
    if ((!text && files.length === 0) || locked) return att.disarm();
    onActivity();
    if (att.wait()) return;
    onSend(text, att.take());
    setValue("");
    setPhotoNote(null);
    setHistPos(null);
    draftRef.current = "";
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }

  /**
   * 코드로 값을 바꾼다. 높이와 캐럿은 React 가 DOM 에 반영한 뒤에 잡아야 해서
   * 다음 프레임에 손본다. 캐럿을 끝으로 옮기지 않으면 되살린 문장 한가운데에
   * 커서가 남아 다음 ↓ 가 안 먹는다.
   */
  function replaceValue(next: string) {
    setValue(next);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
      el.selectionStart = el.selectionEnd = el.value.length;
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // 맥은 Enter 로 보낸다(Shift+Enter 줄바꿈). 폰은 키보드 return 이 줄바꿈만 하고 보내기는 전송 버튼으로만(사용자) — 가로채지 않으니
    // 한글 조합 중 return 도 웹뷰가 조합을 끝내고 줄을 바꾼다. 줄이 늘면 handleInput 이 입력창을 키운다
    if (e.key === "Enter" && !e.shiftKey && !IS_PHONE) {
      e.preventDefault();
      submit();
      return;
    }

    // 터미널처럼 ↑/↓ 로 보냈던 메시지를 되살린다. 다만 여러 줄을 쓸 때 커서
    // 이동까지 뺏으면 안 되므로, ↑ 는 캐럿 앞에 줄바꿈이 없을 때(첫 줄)만,
    // ↓ 는 뒤에 없을 때(마지막 줄)만 가로챈다.
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    if (e.shiftKey || e.metaKey || e.altKey || e.ctrlKey) return;
    const el = e.currentTarget;
    const dir = e.key === "ArrowUp" ? -1 : 1;
    const inWay =
      dir === -1
        ? el.value.slice(0, el.selectionStart).includes("\n")
        : el.value.slice(el.selectionEnd).includes("\n");
    if (inWay) return;

    const step = historyStep(history, histPos, dir, draftRef.current);
    if (!step) return; // 되살릴 게 없다 — 평소대로 커서가 움직인다
    // 기록을 처음 열 때만 초안을 넣어둔다(뒤지는 중엔 덮어쓰면 안 된다).
    if (histPos === null) draftRef.current = value;
    e.preventDefault();
    setHistPos(step.pos);
    replaceValue(step.text);
  }

  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    onActivity();
    setValue(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    att.add(selected);
  }

  // 창 어디에 떨어뜨려도 첨부한다. 첨부 버튼과 같은 File 이라 처리도 같다.
  // 받지 않은 드롭은 웹뷰가 그 파일로 이동해 버리므로 막는다(tauri.conf 의
  // dragDropEnabled:false 가 있어야 파일이 웹뷰까지 온다).
  const [dragging, setDragging] = useState(false);
  // 임시 보관함 위에서는 보관함이 받는다. 그동안은 "첨부" 안내를 거둔다.
  const [overShelf, setOverShelf] = useState(false);
  useEffect(() => {
    let depth = 0; // dragenter/leave 는 안쪽 요소를 지날 때마다 와서 깊이로 센다
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const onShelf = e.target instanceof Element && !!e.target.closest("[data-shelf]");
      setOverShelf(onShelf);
      e.dataTransfer!.dropEffect = locked && !onShelf ? "none" : "copy";
    };
    // 보관함이 받은 드롭은 여기(bubble)까지 안 온다. 끌기 상태는 capture 에서 먼저 푼다.
    const onDropCapture = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = 0;
      setDragging(false);
      setOverShelf(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (locked) return;
      // 폴더는 읽을 내용이 없는 빈 파일로 들어온다. 뺀다.
      const dropped = Array.from(e.dataTransfer!.items)
        .filter((item) => item.kind === "file" && !item.webkitGetAsEntry()?.isDirectory)
        .map((item) => item.getAsFile())
        .filter((file): file is File => !!file);
      if (dropped.length) {
        onActivity();
        att.add(dropped);
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDropCapture, true);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("drop", onDropCapture, true);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
    // att.add 는 그대로이고 onActivity 는 매번 새로 만들어지지만 상태는 setter 로만 바꾼다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  return (
    <div className="composer">
      {/* 입력창은 backdrop-filter 가 있어 fixed 가 그 안에 갇힌다. body 로 내보낸다. */}
      {dragging && !locked && !overShelf &&
        createPortal(<div className="drop-overlay" aria-hidden="true">놓으면 첨부돼</div>, document.body)}
      {/* 대기 줄·첨부 칩·사진 안내는 높이째 열리고 닫힌다(FoldSlot) — 입력창이 툭 커지지 않게 */}
      <FoldSlot value={queued.length > 0 && queued} className="composer__fold">
        {(list) => (
        <ul className="composer__queue">
          {list.map((q) => (
            <li key={q.id} className="composer__queued">
              <span className="composer__queued-label">대기 중</span>
              <span className="composer__queued-text">
                {(q.displayText ?? q.userText) || `파일 ${q.files.length}개`}
              </span>
              <button onClick={() => onCancelQueued(q.id)} title="보내지 않기" aria-label="보내지 않기">
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
        )}
      </FoldSlot>
      <FoldSlot value={files.length > 0 && files} className="composer__fold">
        {(shown) => (
        <div className="composer__files">
          <Attachments files={shown} onRemove={att.remove} compact />
        </div>
        )}
      </FoldSlot>
      <FoldSlot value={!!photoNote && files.some((f) => f.dataUrl || f.doc) && photoNote} className="composer__fold">
        {(note) => <p className="composer__note">{note}</p>}
      </FoldSlot>
      <div className="composer__row">
        <textarea
          ref={textareaRef}
          className="composer__input"
          placeholder={isRunning ? "덧붙일 말 입력…" : IS_PHONE ? "메시지 입력…" : "메시지 입력… (Shift+Enter로 줄바꿈)"}
          value={value}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          enterKeyHint={IS_PHONE ? "enter" : undefined} /* 폰 키보드 return 키는 줄바꿈 모양(보내기는 버튼) */
          onPaste={(e) => {
            // Finder 에서 복사한 파일과 클립보드 이미지는 files 로 온다. 글만 있으면 그대로 붙인다.
            const pasted = Array.from(e.clipboardData.files);
            if (!pasted.length) return;
            e.preventDefault();
            onActivity();
            att.add(pasted);
          }}
          onFocus={onActivity}
          rows={1}
          disabled={locked}
          readOnly={att.armed}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        <EffortPicker />
        {/* 켜져 있는 동안은 번개를 채운다. 색만으로 구분하면 놓친다. */}
        <button
          className={`composer__auto ${autoMode ? "composer__auto--on" : ""}`}
          onClick={() => { setAutoApprove(!autoMode); setAutoMode(!autoMode); }}
          aria-pressed={autoMode}
          title={
            autoMode
              ? "오토모드 켜짐 — 확인 없이 실행해. 위험한 명령, 메시지·메일·파일 보내기, 처음 쓰는 MCP 도구는 그래도 물어봐. 앱을 끄면 꺼져."
              : "오토모드 — 코드 실행·파일 쓰기를 확인 없이 해"
          }
        >
          <Zap size={14} strokeWidth={2.25} fill={autoMode ? "currentColor" : "none"} />
        </button>
        <button
          className="composer__attach"
          onClick={() => fileInputRef.current?.click()}
          disabled={locked}
          title="파일 첨부"
        >
          <Paperclip size={14} />
        </button>
        {/* 일하는 중에도 쓴 글이 있으면 보내기가 먼저다. 비어 있을 때만 중단을 보인다. */}
        {locked || (isRunning && !value.trim() && files.length === 0) ? (
          <button className="composer__stop" onClick={onStop} onPointerDown={keepFocus} onMouseDown={keepFocus}>
            ■ 중단
          </button>
        ) : (
          <button
            className="composer__send"
            // 읽는 중에 누르면 다 읽은 뒤 보낸다. 기다리는 동안은 돌고, 또 누르면 안 보낸다
            onClick={att.armed ? att.disarm : submit}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            disabled={!value.trim() && files.length === 0}
            title={att.armed ? "다 읽으면 보내 — 누르면 취소" : att.reading ? "다 읽으면 보내" : "보내기"}
          >
            {att.armed ? <Loader2 size={16} strokeWidth={2.5} className="att__spin" /> : <ArrowUp size={16} strokeWidth={2.5} />}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * 보내기·중단을 눌러도 입력 칸이 포커스를 잃지 않게 한다. 폰에서는 누르는 순간 입력 칸이 놓여 키보드가 내려가고 화면이
 * 움직여, 손을 뗄 때 누른 자리에 버튼이 없어 안 보내졌다. 보낸 뒤에도 키보드가 그대로 있어 이어 칠 수 있다.
 */
const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();
