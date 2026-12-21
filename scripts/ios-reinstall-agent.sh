#!/bin/sh
# 아이폰 앱 자동 재설치를 맥에 등록·해제한다(launchd 사용자 에이전트). docs/neko-sync.md §12.2
#   scripts/ios-reinstall-agent.sh install     디스크가 붙을 때와 3시간마다 scripts/ios-reinstall.sh --auto 를 돌린다
#   scripts/ios-reinstall-agent.sh uninstall   등록을 풀고 만든 파일을 지운다
#   scripts/ios-reinstall-agent.sh status      등록 상태, 남은 날, 최근 기록
# 만드는 것(내장 디스크): ~/Library/LaunchAgents/com.nekodesk.ios-reinstall.plist,
#                         ~/Library/Application Support/NekoDesk/ios-reinstall-agent.sh·ios-reinstall-note.sh·NekoDeskPhoneReinstall.app
# 예전엔 날마다 04:30 에만 돌았는데, 밤에는 외장 디스크를 빼 두어(2026-11-30~12-05 로그: 19~02시에 빼고 08~09시에 꽂음) 한 번도
# 스크립트까지 가지 못했다. 디스크가 붙는 때(StartOnMount)와 3시간마다 돌고, 남은 날이 넉넉하면 바로 끝난다.
# 처음 돌 때 macOS 가 "NekoDeskPhoneReinstall 이(가) 이동식 볼륨의 파일에 접근하려고 합니다"를 묻는다 — 허용해야 한다.
# launchd 가 /bin/sh 로 외장 디스크의 스크립트를 바로 부르면 macOS 가 묻지도 않고 막는다(Operation not permitted).
# 권한을 받을 수 있게 작은 실행 앱으로 감싼다.
# 서명이 3일 넘게 남은 날은 아무것도 안 한다. 실제 빌드는 4일에 한 번쯤이고 낮은 우선순위(nice)로 돈다.
# 다시 install 하면 작은 앱이 새로 서명돼 macOS 가 이동식 볼륨 접근을 또 묻는다 — 허용해야 한다.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
LABEL="com.nekodesk.ios-reinstall"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
STATE="$HOME/Library/Application Support/NekoDesk"
RUNNER="$STATE/ios-reinstall-agent.sh"
APP="$STATE/NekoDeskPhoneReinstall.app"
DOMAIN="gui/$(id -u)"

case "${1:-}" in
  install)
    mkdir -p "$STATE" "$HOME/Library/LaunchAgents"
    # launchd 는 PATH 가 거의 비어 있다. 지금 셸의 PATH(node·cargo·brew)를 적어 둔다.
    # 이 파일들은 내장 디스크에 둔다: 외장 디스크가 빠져 있으면 저장소의 스크립트는 아예 못 찾는다 — 그래도 기록·알림은 남게
    cp "$ROOT/scripts/ios-reinstall-note.sh" "$STATE/ios-reinstall-note.sh"
    VOL=$(echo "$ROOT" | sed -n 's#^\(/Volumes/[^/]*\).*#\1#p')
    { printf '#!/bin/sh\n# NekoDesk 아이폰 앱 자동 재설치 — %s/scripts/ios-reinstall-agent.sh install 이 만든 파일이다. 고치지 말고 다시 install 한다.\n' "$ROOT"
      printf "export PATH='%s'\nROOT='%s'\nVOL='%s'\n" "$PATH" "$ROOT" "$VOL"
      cat <<'EOF'
SCRIPT="$ROOT/scripts/ios-reinstall.sh"
# 끝 코드는 버린다: 못 했으면 ios-reinstall.sh 가 기록하고 알린다(note). 실행 앱의 do shell script 는 0 이 아닌 끝 코드를 오류로 보고
# macOS 가 "The command exited with a non-zero status" 창을 매번(디스크가 붙을 때·3시간마다) 띄웠다 — Xcode 로그인이 풀린 며칠 내내(2026-12-18)
if [ -x "$SCRIPT" ]; then nice -n 15 "$SCRIPT" --auto || true; exit 0; fi
# 외장 디스크의 스크립트를 못 부른다: 남은 날이 3일 안이면 까닭을 갈라 기록하고 알린다
end=$(cat "$HOME/Library/Application Support/NekoDesk/ios-expiry" 2>/dev/null || echo 0)
left=$(( (end - $(date +%s)) / 86400 ))
[ "$left" -le 3 ] || exit 0
. "$HOME/Library/Application Support/NekoDesk/ios-reinstall-note.sh"
if [ -n "$VOL" ] && ! /sbin/mount | grep -q " on $VOL ("; then
  note disk "$left" "외장 디스크가 없어 폰 앱을 다시 설치하지 못했어요. 서명이 ${left}일 남았어요."
elif ! ls "$ROOT" >/dev/null 2>&1; then
  note access "$left" "NekoDeskPhoneReinstall 이 외장 디스크를 못 읽어요. 시스템 설정 › 개인정보 보호 및 보안 › 파일 및 폴더에서 이동식 볼륨을 켜 주세요." alert
else
  note missing "$left" "폰 앱 재설치 스크립트를 못 찾았어요. 저장소를 옮겼으면 scripts/ios-reinstall-agent.sh install 을 다시 해 주세요." alert
fi
exit 0
EOF
    } > "$RUNNER"
    chmod +x "$RUNNER"
    # 실행 앱: 위 파일을 부르기만 한다. 화면·Dock 에 안 나오게(LSUIElement) 하고, Info.plist 를 고쳤으니 다시 서명한다
    rm -rf "$APP"
    # try: 어떤 까닭으로 실패해도 오류 창이 뜨지 않게(기록·알림은 위 파일이 한다)
    osacompile -o "$APP" -e "try" -e "do shell script \"/bin/sh \" & quoted form of \"$RUNNER\"" -e "end try"
    /usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$APP/Contents/Info.plist"
    # macOS 가 허용을 이 이름으로 기억한다(없으면 경로로만 알아본다)
    /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string $LABEL" "$APP/Contents/Info.plist"
    codesign --force --sign - "$APP" 2>/dev/null
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>$APP/Contents/MacOS/applet</string>
	</array>
	<key>StartOnMount</key>
	<true/>
	<key>StartInterval</key>
	<integer>10800</integer>
	<key>ProcessType</key>
	<string>Background</string>
	<key>LowPriorityIO</key>
	<true/>
	<key>StandardOutPath</key>
	<string>/dev/null</string>
	<key>StandardErrorPath</key>
	<string>$HOME/Library/Logs/nekodesk-ios-reinstall.err</string>
</dict>
</plist>
EOF
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "등록했어: 디스크가 붙을 때와 3시간마다. 기록은 ~/Library/Logs/nekodesk-ios-reinstall.log"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST" "$RUNNER" "$STATE/ios-reinstall-note.sh" "$HOME/Library/Logs/nekodesk-ios-reinstall.err"
    rm -rf "$APP"
    echo "등록을 풀었어."
    ;;
  status)
    launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E 'state =|last exit code|runs =' || echo "등록돼 있지 않아."
    echo "서명 남은 날: $("$ROOT/scripts/ios-install.sh" --days)"
    tail -n 5 "$HOME/Library/Logs/nekodesk-ios-reinstall.log" 2>/dev/null || true
    ;;
  *) echo "쓰는 법: $0 install | uninstall | status" >&2; exit 2 ;;
esac
