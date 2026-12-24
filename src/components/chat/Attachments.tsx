import { useEffect, useState, type CSSProperties } from "react";
import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
  Presentation,
  X,
  type LucideIcon,
} from "lucide-react";
import type { AttachedFile } from "../../hooks/useAgentLoop";
import "./Attachments.css";
import { openViewer } from "../viewer/Viewer";
import { docApi } from "../../api/tauri";
import { IS_PHONE } from "../../lib/platform";
import { dragDocOut, openDoc, openMade } from "../viewer/docOpen";

/**
 * 첨부 파일 표시 — 채팅 말풍선과 입력창이 같은 모양을 쓴다.
 *
 * 이미지는 이름만 보여줘도 무엇인지 알 수 없다. 첨부한 사람도 모델도 그림을 보고
 * 말하므로 대화에도 그림이 남아야 한다. 이미지가 아닌 파일은 종류를 알려주는
 * 아이콘과 크기를 붙인 카드로 보여준다.
 */

const ICON_BY_EXT: Array<[RegExp, LucideIcon]> = [
  [/^(txt|md|markdown|rtf|log|pdf|doc|docx|hwp|hwpx|pages)$/, FileText],
  [/^(ppt|pptx|key)$/, Presentation],
  [/^(ts|tsx|js|jsx|py|rs|go|java|c|h|cpp|swift|sh|zsh|json|toml|yaml|yml|html|css|sql)$/, FileCode],
  [/^(csv|tsv|xls|xlsx|numbers)$/, FileSpreadsheet],
  [/^(zip|tar|gz|tgz|rar|7z)$/, FileArchive],
  [/^(mp3|wav|m4a|aac|flac|aiff)$/, FileAudio],
  [/^(mp4|mov|avi|mkv|webm)$/, FileVideo],
  [/^(png|jpg|jpeg|gif|webp|heic|svg|bmp|tiff)$/, FileImage],
];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function iconFor(name: string, type: string): LucideIcon {
  if (type.startsWith("image/")) return FileImage;
  if (type.startsWith("audio/")) return FileAudio;
  if (type.startsWith("video/")) return FileVideo;
  const ext = extensionOf(name);
  return ICON_BY_EXT.find(([re]) => re.test(ext))?.[1] ?? File;
}

/** 사람이 읽는 크기. 0 은 크기를 모르는 경우(예: 지난 대화에서 복원)라 숨긴다. */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function isImage(f: AttachedFile): boolean {
  return !!f.dataUrl || f.type.startsWith("image/");
}

/** 입력창 칩(hooks/useAttach): reading 이 있으면 아직 읽는 중 — true 는 얼마나 읽었는지 모름, 숫자는 0–1(PDF 쪽) */
export type ChipFile = AttachedFile & { reading?: true | number };

interface Props {
  files: ChipFile[];
  /** 주면 카드마다 지우기 버튼이 붙는다(입력창에서만). */
  onRemove?: (index: number) => void;
  /** 입력창은 더 작게. 말풍선에서는 그림이 커도 된다. */
  compact?: boolean;
}

export function Attachments({ files, onRemove, compact = false }: Props) {
  if (files.length === 0) return null;

  return (
    <div className={`atts ${compact ? "atts--compact" : ""}`}>
      {files.map((f, i) => {
        const Icon = iconFor(f.name, f.type);
        const size = formatBytes(f.size);
        const ext = extensionOf(f.name);
        return f.reading !== undefined ? (
          // 읽는 중: 아이콘 자리가 돌고, 쪽 수를 아는 PDF 는 읽은 만큼 막대가 찬다. ✕ 는 늘 보인다(취소)
          <div key={i} className="att att--file att--reading" title={f.name} aria-busy="true">
            <span className="att__icon"><Loader2 size={compact ? 13 : 15} strokeWidth={1.75} className="att__spin" /></span>
            <span className="att__meta">
              <span className="att__name">{f.name}</span>
              <span className="att__sub">읽는 중</span>
            </span>
            {typeof f.reading === "number" && <span className="att__bar" style={{ "--p": `${Math.round(f.reading * 100)}%` } as CSSProperties} />}
            {onRemove && <RemoveButton onClick={() => onRemove(i)} />}
          </div>
        ) : isImage(f) && f.dataUrl ? (
          <figure key={i} className="att att--image" title={f.name} onClick={() => openViewer({ name: f.name, dataUrl: f.dataUrl })}>
            <img className="att__preview" src={f.dataUrl} alt={f.name} />
            {onRemove && <RemoveButton onClick={() => onRemove(i)} />}
          </figure>
        ) : f.doc ? (
          <DocCard key={i} file={f} compact={compact} onRemove={onRemove && (() => onRemove(i))} />
        ) : f.data !== undefined ? (
          <MadeCard key={i} file={f} compact={compact} />
        ) : (
          <div key={i} className="att att--file" title={f.docError ? `${f.name} — 못 읽음: ${f.docError}` : f.name} onClick={() => openViewer({ name: f.name, text: f.content || undefined })}>
            <span className="att__icon"><Icon size={compact ? 13 : 15} strokeWidth={1.75} /></span>
            <span className="att__meta">
              <span className="att__name">{f.name}</span>
              {/* 붙일 때 못 읽은 문서: 크기 대신 까닭(네코도 같은 한 줄을 받는다) */}
              {f.docError
                ? <span className="att__sub att__sub--bad">못 읽음 · {f.docError}</span>
                : <span className="att__sub">{[ext.toUpperCase(), size].filter(Boolean).join(" · ")}</span>}
            </span>
            {onRemove && <RemoveButton onClick={() => onRemove(i)} />}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 오피스 문서 카드(docs/neko-office-docs.md — 사용자 첨부와, 네코가 고쳐 돌려준 "이름 (네코 수정).확장자" 결과 파일이 같은 카드다).
 * 모양은 파일 카드 그대로이고 글자·단추를 더하지 않는다. 누르면 기기 훑어보기(저장·공유는 그 창에서), 맥에서는 끌어내면 원본 파일.
 * 원본이 이 기기에 없으면(다른 기기에서 온 대화) 그림처럼 자리만 표시하고 누를 수 없다
 */
function DocCard({ file: f, compact, onRemove }: { file: AttachedFile; compact: boolean; onRemove?: () => void }) {
  const doc = f.doc!;
  // 원본이 이 기기에 있나. 알기 전에는 있는 것으로 그린다(대부분 있다 — 없다고 나오면 그때 자리 표시로)
  const [here, setHere] = useState(true);
  useEffect(() => {
    let on = true;
    void docApi.has(doc.hash).then((v) => { if (on) setHere(v); }).catch(() => { if (on) setHere(false); });
    return () => { on = false; };
  }, [doc.hash]);
  const Icon = iconFor(f.name, f.type);
  const sub = here ? [extensionOf(f.name).toUpperCase(), formatBytes(f.size)].filter(Boolean).join(" · ") : "만든 기기에서 볼 수 있습니다";
  const out = here && !IS_PHONE;
  return (
    <div
      className={`att att--file${here ? "" : " att--away"}`}
      title={f.name}
      onClick={here ? () => void openDoc(f.name, doc) : undefined}
      draggable={out || undefined}
      // HTML 끌기 대신 macOS 끌기로 원본 파일을 넘긴다(임시 보관함과 같은 길)
      onDragStart={out ? (e) => { e.preventDefault(); void dragDocOut(doc); } : undefined}
    >
      <span className="att__icon"><Icon size={compact ? 13 : 15} strokeWidth={1.75} /></span>
      <span className="att__meta">
        <span className="att__name">{f.name}</span>
        <span className="att__sub">{sub}</span>
      </span>
      {onRemove && <RemoveButton onClick={onRemove} />}
    </div>
  );
}

/**
 * 네코가 코드로 만든 파일 카드(docs/neko-chat-files.md) — 문서 카드와 같은 모양. 본문(data)이 대화에 실려 있어 맥·폰 어디서든 누르면
 * 기기 훑어보기로 연다. 동기화가 크기 때문에 본문을 비웠으면 자리만 표시한다
 */
function MadeCard({ file: f, compact }: { file: AttachedFile; compact: boolean }) {
  const here = !!f.data;
  const Icon = iconFor(f.name, f.type);
  const sub = here ? [extensionOf(f.name).toUpperCase(), formatBytes(f.size)].filter(Boolean).join(" · ") : "만든 기기에서 볼 수 있습니다";
  return (
    <div className={`att att--file${here ? "" : " att--away"}`} title={f.name} onClick={here ? () => void openMade(f.name, f.data!) : undefined}>
      <span className="att__icon"><Icon size={compact ? 13 : 15} strokeWidth={1.75} /></span>
      <span className="att__meta">
        <span className="att__name">{f.name}</span>
        <span className="att__sub">{sub}</span>
      </span>
    </div>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="att__remove"
      // 카드를 누르면 뷰어가 열린다. 지우기만 하고 뷰어는 안 열리게.
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title="제거"
      aria-label="첨부 제거"
    >
      <X size={11} strokeWidth={2.5} />
    </button>
  );
}
