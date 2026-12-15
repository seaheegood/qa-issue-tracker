#!/usr/bin/env bash
#
# 맥에 로그인하면 서버가 뜨게 한다 — **sudo 없이.**
#
#     bash scripts/autostart.sh          # 켜기
#     bash scripts/autostart.sh --off    # 끄기
#
# ★ 왜 `pm2 startup` 이 아닌가 (2026-10-02).
#   `pm2 startup` 은 **sudo 명령**을 찍어 주고 그걸 돌리라고 한다. 관리자 권한이 없는 맥
#   (회사가 관리하는 기기)에서는 거기서 막힌다. 하는 일은 결국 *"로그인할 때 `pm2 resurrect`"* 하나라,
#   **내 계정의 LaunchAgent** 로 직접 적는다. `~/Library/LaunchAgents` 는 내 것이라 sudo 가 필요 없다.
#
# 하는 일
#   로그인 → launchd 가 이 항목을 실행 → pm2 에 앱이 없으면 `pm2 resurrect`
#   → pm2 가 `pm2 save` 때 적어 둔 목록(= `npm run deploy` 가 등록한 앱)을 되살린다.
#
# ⚠️ 로그인 직후에는 **앱이 DB 보다 먼저 뜰 수 있다.** 그래서 `serve.sh` 가 DB 를 1분까지 기다린다.
# ⚠️ **로그인해야** 뜬다. 맥을 켜기만 하고 로그인 화면에 두면 안 뜬다 (sudo 없이 되는 범위가 여기까지다).

set -euo pipefail

LABEL="com.issuetracker.pm2"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="${IT_PM2_NAME:-pt}"

die() { echo "❌ $*" >&2; exit 1; }

if [[ "${1:-}" == "--off" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "✅ 껐습니다. 이제 로그인해도 서버가 저절로 뜨지 않습니다.  (지금 떠 있는 서버는 그대로 — 끄려면 pm2 stop $APP)"
  exit 0
fi

PM2="$(command -v pm2 || true)"
NODE="$(command -v node || true)"
[[ -n "$PM2" ]]  || die "pm2 가 없습니다.  npm install -g --prefix ~/.local pm2   (docs/26 1-5)"
[[ -n "$NODE" ]] || die "node 가 없습니다."
[[ -f "$HOME/.pm2/dump.pm2" ]] \
  || die "pm2 에 저장된 앱이 없습니다. 먼저 운영 폴더에서  npm run deploy  (끝에 pm2 save 까지 한다)"

# launchd 는 로그인 셸의 PATH 를 모른다 — node · pm2 · mysql 자리를 적어 준다
PATHS="$(dirname "$PM2"):$(dirname "$NODE"):/opt/homebrew/opt/mysql@8.4/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

mkdir -p "$(dirname "$PLIST")" "$HOME/.pm2"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-c</string>
    <string>pm2 describe $APP &gt;/dev/null 2&gt;&amp;1 || pm2 resurrect</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PATHS</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>$HOME/.pm2/autostart.log</string>
  <key>StandardErrorPath</key><string>$HOME/.pm2/autostart.log</string>
</dict>
</plist>
EOF

# 이미 올라가 있으면 내렸다가 다시 — 고친 내용이 먹게
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST" || die "launchd 에 올리지 못했습니다.  $PLIST"

echo "✅ 로그인하면 서버가 뜹니다.  ($PLIST)"
echo "   확인:  맥을 다시 켜고 로그인 → 1~2분 뒤  pm2 ls  에 '$APP' 이 online"
echo "   끄기:  bash scripts/autostart.sh --off"
