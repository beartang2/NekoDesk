# 아이폰 앱 자동 재설치의 기록과 알림(sh 로 읽어 쓴다). ios-reinstall.sh 와, 외장 디스크의 스크립트를 못 부를 때의
# 감싸는 스크립트(ios-reinstall-agent.sh install 이 이 파일을 내장 디스크에 복사한다)가 같이 쓴다. docs/neko-sync.md §12.2
#   note <이유> <남은 날> <알릴 말> [alert]
# 기록: 한 번에 한 줄(시각·이유·남은 날·macOS 버전 — Xcode 로그인이 풀린 날을 OS 업데이트 날과 견줄 수 있게). 내장 디스크라
# 외장 디스크가 없어도 남는다. 알림: 같은 날 같은 이유는 한 번만. alert 면 누를 때까지 떠 있는 창(사용자가 손봐야 할 때, 하루 남았을 때) —
# 밤에는 집중 모드가 배너를 숨겨 새벽 알림 한 번으로는 놓쳤다.
NOTE_LOG="$HOME/Library/Logs/nekodesk-ios-reinstall.log"
NOTE_TOLD="$HOME/Library/Application Support/NekoDesk/ios-reinstall-told"

note() {
  mkdir -p "$(dirname "$NOTE_LOG")" "$(dirname "$NOTE_TOLD")"
  printf '%s  %-8s 서명 %s일  macOS %s(%s)\n' "$(date '+%Y-%m-%d %H:%M')" "$1" "$2" "$(sw_vers -productVersion)" "$(sw_vers -buildVersion)" >> "$NOTE_LOG"
  tail -n 300 "$NOTE_LOG" > "$NOTE_LOG.tmp" && mv "$NOTE_LOG.tmp" "$NOTE_LOG"
  key="$(date +%F) $1"
  [ "$(cat "$NOTE_TOLD" 2>/dev/null)" != "$key" ] || return 0
  echo "$key" > "$NOTE_TOLD"
  if [ "${4:-}" = alert ] || [ "$2" -le 1 ]; then
    osascript -e 'on run a' -e 'display alert "NekoDesk 아이폰 앱" message (item 1 of a) giving up after 43200' -e 'end run' "$3" >/dev/null 2>&1 || true
  else
    osascript -e 'on run a' -e 'display notification (item 1 of a) with title "NekoDesk 아이폰 앱"' -e 'end run' "$3" >/dev/null 2>&1 || true
  fi
}
