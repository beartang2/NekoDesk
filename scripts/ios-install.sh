#!/bin/sh
# 아이폰에 NekoDesk 를 빌드해 설치한다(덮어 설치 — 폰의 데이터는 남는다). docs/neko-sync.md §12
#   scripts/ios-install.sh               연결된 아이폰 전부에
#   scripts/ios-install.sh --no-build    마지막으로 만든 것을 다시 설치만
#   scripts/ios-install.sh --days        폰에 설치한 앱의 서명이 며칠 남았는지(설치할 때 적어 둔 것, 모르면 음수)
#   scripts/ios-install.sh --days <ipa>  그 ipa 의 서명이 며칠 남았는지
# 설치가 끝나면 서명 만료를 보여 주고 내장 디스크에 적는다(ios-expiry) — 자동 재설치(ios-reinstall.sh)가 이걸로 남은 날을 안다.
# 준비: Xcode 에서 gen/apple/nekodesk.xcodeproj › Signing & Capabilities › Team 을 한 번 고르고,
#       그 팀 ID(10글자)를 src-tauri/gen/apple/.team 에 적는다(git 에 안 올라간다). 무료 계정은 7일마다 다시 설치한다.
set -eu
cd "$(dirname "$0")/.."
APPLE="src-tauri/gen/apple"
IPA="$APPLE/build/arm64/NekoDesk.ipa"
STATE="$HOME/Library/Application Support/NekoDesk"

# 서명 프로파일(.mobileprovision, 표준 입력)이 끝나는 시각(초). 못 읽으면 0
profile_end() {
  exp=$(security cms -D 2>/dev/null | plutil -extract ExpirationDate raw - 2>/dev/null) || { echo 0; return; }
  date -j -u -f "%Y-%m-%dT%H:%M:%SZ" "$exp" +%s 2>/dev/null || echo 0
}
ipa_end() { unzip -p "$1" 'Payload/*.app/embedded.mobileprovision' 2>/dev/null | profile_end; }
days() { echo $(( ($1 - $(date +%s)) / 86400 )); }

# 3일 안에 끝나는 이 앱의 서명 프로파일(Xcode 가 받아 둔 것)을 지운다. 안 끝난 프로파일이 있으면 Xcode 가 그걸 다시 써서,
# 새로 설치해도 만료일이 그대로다(0.1.46, 2026-12-04: 1주 전에 받은 프로파일로 서명돼 깐 지 몇 시간 만에 끝났다). 지우면 새로(7일) 받는다
fresh_profile() {
  for f in "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"/*.mobileprovision "$HOME/Library/MobileDevice/Provisioning Profiles"/*.mobileprovision; do
    [ -f "$f" ] || continue
    security cms -D -i "$f" 2>/dev/null | grep -q '\.com\.nekodesk\.desktop</string>' || continue
    [ "$(days "$(profile_end < "$f")")" -gt 3 ] || rm -f "$f"
  done
}

if [ "${1:-}" = "--days" ]; then
  if [ -n "${2:-}" ]; then days "$(ipa_end "$2")"; else days "$(cat "$STATE/ios-expiry" 2>/dev/null || echo 0)"; fi
  exit 0
fi

if [ "${1:-}" != "--no-build" ]; then
  APPLE_DEVELOPMENT_TEAM="${APPLE_DEVELOPMENT_TEAM:-$(cat "$APPLE/.team" 2>/dev/null || true)}"
  [ -n "$APPLE_DEVELOPMENT_TEAM" ] || { echo "팀 ID 가 없어. $APPLE/.team 에 적어줘(위 '준비')." >&2; exit 1; }
  export APPLE_DEVELOPMENT_TEAM
  fresh_profile
  # Xcode 27: swift-rs 가 Swift 쪽 심볼을 되살리는 데 llvm-objcopy 를 쓴다. 없으면 링크가 "Undefined symbols" 로 실패한다.
  rustup component list --installed | grep -q '^llvm-tools' || rustup component add llvm-tools
  # 지난 산출물이 남아 있으면 tauri 가 옮기다 실패한다("Directory not empty")
  rm -rf "$APPLE/build/arm64" "$APPLE/build/nekodesk_iOS.xcarchive"
  npx tauri ios build --ci
  # 빌드가 Xcode 프로젝트에 팀 ID 를 적어 넣는다. 계정마다 다른 값이라 커밋에 섞이지 않게 되돌린다
  git checkout -- "$APPLE/nekodesk.xcodeproj" 2>/dev/null || true
  # 어느 코드로 만든 것인지(자동 재설치가 같은 release 면 빌드 없이 설치만 한다)
  git rev-parse --short HEAD > "$IPA.from"
fi

[ -f "$IPA" ] || { echo "$IPA 가 없어. --no-build 없이 다시 돌려줘." >&2; exit 1; }
END=$(ipa_end "$IPA")
if [ "$(days "$END")" -le 3 ]; then
  echo "새 서명을 못 받았어: 이 빌드의 서명은 $(days "$END")일 남았다. 끝나 가는 서명을 깔면 곧 안 열린다." >&2
  echo "Xcode › 설정 › 계정에 로그인돼 있는지 보고 --no-build 없이 다시 돌려줘." >&2
  exit 1
fi
# 맥이 아는 아이폰. Wi-Fi 로 붙은 폰은 쉬는 동안 "available (paired)" 로만 보여도 설치하면 그때 붙는다 —
# "connected" 만 찾으면 같은 Wi-Fi 에 있어도 못 찾았다. 아이패드·시뮬레이터는 뺀다
DEVICES=$(xcrun devicectl list devices 2>/dev/null | awk '/iPhone/ && /physical/ && (/connected/ || /available/) { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-F]+-[0-9A-F]+$/) print $i }')
[ -n "$DEVICES" ] || { echo "연결된 아이폰이 없어. 케이블로 연결하고 잠금을 풀어줘." >&2; exit 1; }
for d in $DEVICES; do
  echo "설치: $d"
  xcrun devicectl device install app --device "$d" "$IPA"
done
mkdir -p "$STATE"
echo "$END" > "$STATE/ios-expiry"
echo "설치했어. 서명 만료: $(date -r "$END" '+%Y-%m-%d %H:%M') ($(days "$END")일 남음)"
