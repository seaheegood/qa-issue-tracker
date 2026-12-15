#!/usr/bin/env bash
#
# DB 에 넣는 비밀값(사용자별 지라 토큰)을 잠글 열쇠를 .env 에 만든다 — `npm run secret-key`
#
# ★ 값을 **출력하지 않는다** (절대규칙 8). 있으면 아무것도 안 하고, 없으면 무작위 32바이트를 덧붙인다.
# ★ 운영 폴더 · 개발 폴더 **각자** 한 번. 서로 다른 열쇠여도 된다 — DB 도 다르다.
# ⚠️ 이미 있는 열쇠를 바꾸지 않는다. 바꾸면 저장된 토큰을 못 푼다(사람들이 다시 등록해야 한다).
#    정말 바꿔야 하면 .env 에서 그 줄을 지우고 다시 실행한다.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -f .env ]] || { echo "❌ .env 가 없습니다 — 이 폴더가 서버 폴더인지 확인하세요."; exit 1; }

if grep -qE '^(IT|PT)_SECRET_KEY=.+' .env; then
  echo "✅ 열쇠가 이미 있습니다 — 바꾸지 않았습니다."
  exit 0
fi

KEY="$(openssl rand -base64 32)"
{ echo ""; echo "# DB 에 넣는 비밀값(지라 토큰)을 잠그는 열쇠 — 잃으면 토큰을 다시 등록해야 한다 (docs/16 9-9)"; echo "IT_SECRET_KEY=$KEY"; } >> .env
unset KEY
echo "✅ 열쇠를 만들었습니다 (.env · IT_SECRET_KEY). 서버를 다시 띄우면 적용됩니다."
