/**
 * ⌘E: macOS 이모지 창(문자 뷰어). 고른 글자는 커서가 있는 칸에 들어가므로,
 * 글 쓰는 칸에 커서가 없으면 채팅 입력칸에 먼저 놓고 띄운다.
 * `fields` 는 글 쓰는 칸의 선택자(main.tsx 의 TEXT_FIELDS).
 */
export function emojiKey(e: KeyboardEvent, fields: string, open: () => void): void {
  if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "e") return;
  e.preventDefault();
  if (!document.activeElement?.closest(`${fields}, [contenteditable]`)) {
    document.querySelector<HTMLElement>(".composer__input")?.focus();
  }
  open();
}
