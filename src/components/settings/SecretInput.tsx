// 키체인에 두는 비밀 입력칸(SettingsModal 에서 옮김)
import { useState, useEffect } from "react";
import { secretsApi } from "../../api/tauri";
import { Copy } from "lucide-react";
import { IconButton } from "../ui";

/** dev 빌드 전용. 키는 화면에 안 오니 누를 때 키체인에서 꺼내 복사한다(빌드한 앱에선 꺼내 주지 않는다). */
function DevCopy({ secretKey }: { secretKey: string }) {
  if (!import.meta.env.DEV) return null;
  const copy = () =>
    secretsApi.devGet(secretKey).then((v) => (v ? navigator.clipboard.writeText(v) : undefined)).catch(console.warn);
  return <IconButton label="복사" onClick={copy}><Copy size={12} /></IconButton>;
}

/** 진행 중인 키 저장들. 테스트처럼 곧바로 키를 쓰는 일은 이걸 기다린다 — 칸을 벗어나며 저장하는
 *  것과 경주하지 않게. */
const pendingSecretSaves = new Set<Promise<unknown>>();
export const flushSecretSaves = () => Promise.allSettled([...pendingSecretSaves]);

/**
 * 키체인에 두는 API 키 입력 칸. 저장된 키는 다시 보여 주지 않는다 — "저장됨" 만 뜨고, 새로 적으면
 * 바꾸고, 지우기로 없앤다. 칸을 벗어나거나 엔터를 치면 저장한다.
 */
export function SecretInput({ secretKey, placeholder, onSaved, onChange }: {
  secretKey: string;
  placeholder?: string;
  onSaved?: () => void;
  /** 넣거나 지운 뒤(있는지가 바뀌었을 때) */
  onChange?: () => void;
}) {
  const [has, setHas] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    secretsApi.has(secretKey).then(setHas).catch(() => setHas(false));
  }, [secretKey]);

  function save() {
    const value = draft.trim();
    if (!value) return;
    const saving = secretsApi.set(secretKey, value).then(() => {
      setDraft("");
      setHas(true);
      onSaved?.();
      onChange?.();
    });
    pendingSecretSaves.add(saving);
    saving.catch(console.warn).finally(() => pendingSecretSaves.delete(saving));
  }

  function clear() {
    secretsApi.set(secretKey, "").then(() => { setHas(false); onChange?.(); }).catch(console.warn);
  }

  return (
    <>
      <input className="settings-input" type="password" value={draft}
        placeholder={has ? "저장됨 · 바꾸려면 새로 입력" : placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
      {has && <DevCopy secretKey={secretKey} />}
      {has && <button className="settings-btn settings-btn--ghost" onClick={clear}>지우기</button>}
    </>
  );
}
