#!/bin/sh
# 아이폰 앱 다시 설치. 무료 Apple 계정으로 서명한 앱은 7일 뒤 안 열린다(데이터는 남는다) — 그 전에 덮어 설치한다.
# release 브랜치의 최신 코드로 빌드한다: 맥을 배포한 뒤 다음 재설치 때 폰도 같은 버전이 된다. docs/neko-sync.md §6.5·§12
#   scripts/ios-reinstall.sh           폰 앱 서명이 3일 넘게 남았으면 아무것도 안 한다
#   scripts/ios-reinstall.sh --force   남은 날과 상관없이 다시 설치
#   scripts/ios-reinstall.sh --days    남은 날만 알려 준다(마지막으로 설치할 때 적어 둔 것)
#   scripts/ios-reinstall.sh --auto    launchd 가 부른다(scripts/ios-reinstall-agent.sh): 3일 넘게 남았으면 조용히 끝.
#                                      해 봤으면 한 줄 기록하고 알린다 — 못 했으면 까닭(Xcode 로그인·기기 등록·폰·빌드)을 갈라서
# 폰은 케이블이나 같은 Wi-Fi 로 맥에 보여야 하고 잠금이 풀려 있어야 한다.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# release 를 받아 빌드하는 작업 폴더(git worktree). 이 일만 쓴다 — 예전엔 NekoDesk-ios-release 를 같이 썼는데, 거기는 배포 병합을
# 하는 곳이라 병합 중에 돌면 checkout 이 하던 병합을 날릴 수 있었다
WORK="${NEKO_IOS_REINSTALL_DIR:-$(dirname "$ROOT")/NekoDesk-ios-reinstall}"
IPA_REL="src-tauri/gen/apple/build/arm64/NekoDesk.ipa"
# 마지막으로 해 본 빌드·설치의 출력(덮어쓴다, 내장 디스크). 한 줄 기록은 ios-reinstall-note.sh
LAST="$HOME/Library/Logs/nekodesk-ios-reinstall-last.log"
. "$ROOT/scripts/ios-reinstall-note.sh"

reinstall() {
  git -C "$ROOT" fetch --quiet origin release
  git -C "$ROOT" cat-file -e origin/release:src-tauri/gen/apple/project.yml 2>/dev/null || {
    echo "release 브랜치에 아직 아이폰 빌드 설정이 없어(0.1.16 부터). 그 전에는 scripts/ios-install.sh 로 이 폴더의 코드를 설치해." >&2
    return 1
  }
  if [ -d "$WORK" ]; then
    git -C "$WORK" checkout --quiet -- src-tauri/gen/apple/nekodesk.xcodeproj 2>/dev/null || true
    git -C "$WORK" checkout --quiet --detach origin/release
  else
    git -C "$ROOT" worktree add --quiet --detach "$WORK" origin/release
  fi
  # 서명 팀 ID 는 git 밖에 있다
  [ -f "$WORK/src-tauri/gen/apple/.team" ] || cp "$ROOT/src-tauri/gen/apple/.team" "$WORK/src-tauri/gen/apple/.team"
  cd "$WORK"
  # 의존성은 잠금 파일이 바뀌었을 때만 다시 받는다
  cmp -s package-lock.json node_modules/.neko-lock 2>/dev/null || { npm ci --no-audit --no-fund && cp package-lock.json node_modules/.neko-lock; }
  rev=$(git rev-parse --short HEAD)
  # 빌드 산출물은 이 폴더(외장 디스크)의 것을 같이 써서 처음부터 다시 빌드하지 않는다
  export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/src-tauri/target}"
  # 이 release 로 이미 빌드했고 그 서명이 넉넉하면 설치만(폰이 안 보여 못 깐 다음 번)
  if [ "$(cat "$IPA_REL.from" 2>/dev/null)" = "$rev" ] && [ "$(scripts/ios-install.sh --days "$IPA_REL")" -gt 3 ]; then
    echo "release $rev 로 만든 것을 연결된 아이폰에 설치한다."
    scripts/ios-install.sh --no-build
  else
    echo "release $rev 를 빌드해 연결된 아이폰에 설치한다."
    scripts/ios-install.sh
  fi
}

# 못 한 까닭(마지막 출력에서). 문구는 xcodebuild·devicectl·ios-install.sh 가 내는 것
reason_of() {
  if grep -q "No Accounts" "$1"; then echo xcode
  elif grep -qE "has no devices|no devices from which" "$1"; then echo device
  elif grep -q "새 서명을 못 받았어" "$1"; then echo stale
  elif grep -qE "연결된 아이폰이 없어|^설치: " "$1"; then echo phone
  else echo build
  fi
}

LEFT=$("$ROOT/scripts/ios-install.sh" --days)
case "${1:-}" in
  --days) echo "$LEFT"; exit 0 ;;
  --force) reinstall ;;
  "")
    [ "$LEFT" -le 3 ] || { echo "서명이 ${LEFT}일 남았어. 아직 다시 설치하지 않아도 돼(--force 로 지금)."; exit 0; }
    reinstall ;;
  --auto)
    [ "$LEFT" -le 3 ] || exit 0
    # set -e 는 if 조건 안에서 꺼지니, 실패를 놓치지 않게 따로 돌려 끝 코드를 본다
    mkdir -p "$(dirname "$LAST")"
    set +e
    (set -e; reinstall) > "$LAST" 2>&1
    done_=$?
    set -e
    tail -n 300 "$LAST" > "$LAST.tmp" 2>/dev/null && mv "$LAST.tmp" "$LAST"
    if [ "$done_" -eq 0 ]; then
      now=$("$ROOT/scripts/ios-install.sh" --days)
      note ok "$now" "폰 앱을 다시 설치했어요. 서명이 ${now}일 남았어요."
      exit 0
    fi
    if [ "$LEFT" -le 0 ]; then when="서명이 끝났어요"; else when="서명이 ${LEFT}일 남았어요"; fi
    case $(reason_of "$LAST") in
      xcode) note xcode "$LEFT" "Xcode 로그인이 풀려 폰 앱을 다시 설치하지 못했어요($when). Xcode › 설정 › 계정에서 다시 로그인해 주세요." alert ;;
      device) note device "$LEFT" "개발자 팀에 이 폰이 등록돼 있지 않아 서명을 받지 못했어요($when). 폰을 연결하고 Xcode 에서 등록해 주세요." alert ;;
      stale) note stale "$LEFT" "Xcode 가 끝나 가는 서명을 다시 줘서 설치하지 않았어요($when)." alert ;;
      phone) note phone "$LEFT" "폰이 안 보여 다시 설치하지 못했어요($when). 맥과 같은 Wi-Fi 에 두고 잠금을 풀어 주세요." ;;
      *) note build "$LEFT" "폰 앱을 빌드하지 못했어요($when). 기록: ~/Library/Logs/nekodesk-ios-reinstall-last.log" alert ;;
    esac
    exit 1 ;;
  *) echo "모르는 옵션: $1" >&2; exit 2 ;;
esac
