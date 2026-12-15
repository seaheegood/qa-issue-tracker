#!/usr/bin/env bash
#
# DB 에 닿는 길 — 스크립트들이 같이 쓴다.  `source scripts/lib/db.sh`
#
# ★ 왜 생겼나 (2026-10-02).
#   스크립트 아홉 개가 저마다 `docker exec qait-mysql mysql …` 을 적고 있었다. DB 가 Docker
#   컨테이너라는 전제였는데, **Docker 없이 MySQL 을 맥에 직접 깐 곳**(brew install mysql@8.4)에서는
#   백업·복구·배포가 전부 첫 줄에서 멈췄다. 닿는 길을 한 곳에 모으고 두 환경을 다 받는다.
#
#   | 환경 | 언제 | 어떻게 닿나 |
#   |---|---|---|
#   | Docker | 컨테이너(`IT_DB_CONTAINER` · 기본 `qait-mysql`)가 떠 있다 | 그 안의 mysql — 예전과 한 글자도 다르지 않다 |
#   | 직접 설치 | 컨테이너가 없다 | `.env` 의 `DATABASE_URL` 주소로 이 맥의 mysql |
#
#   ⚠️ 컨테이너가 떠 있으면 **컨테이너가 이긴다.** 둘 다 있는 맥에서 헷갈리면 `DB_WHERE` 를 찍어 본다.
#
# 쓰는 법
#   db_load_env  || die "$DB_ERR"     # .env → DB_USER · DB_PASS · DB_NAME · DB_HOST · DB_PORT
#   db_require   || die "$DB_ERR"     # 닿는지 확인 → DB_MODE(docker|native) · DB_WHERE(사람이 읽을 말)
#   db_q -e "SELECT …"                # 값만 (-N -B · 오류는 삼킨다)
#   db_mysql <db이름> < 덤프.sql       # 그대로 (복구할 때)
#   db_dump <db이름> > 덤프.sql

DB_CONTAINER="${IT_DB_CONTAINER:-qait-mysql}"
DB_MODE=""
DB_WHERE=""
DB_ERR=""

# URL 인코딩된 비밀번호를 되돌린다 (%40 → @ 등)
_db_urldecode() { printf '%b' "${1//%/\\x}"; }

# mysql · mysqldump 를 찾는다. brew 의 mysql@8.4 는 keg-only 라 PATH 에 없을 수 있고,
# pm2·cron 은 로그인 셸의 PATH 를 모른다 — 그래서 자리를 직접 본다.
_db_bin() {
  local name="$1" p
  for p in "$(command -v "$name" 2>/dev/null || true)" \
           "/opt/homebrew/opt/mysql@8.4/bin/$name" "/usr/local/opt/mysql@8.4/bin/$name" \
           "/opt/homebrew/bin/$name" "/usr/local/bin/$name"; do
    [[ -n "$p" && -x "$p" ]] && { echo "$p"; return 0; }
  done
  return 1
}

db_load_env() {
  local url u rest hp
  [[ -f .env ]] || { DB_ERR=".env 가 없습니다.  cp .env.example .env"; return 1; }
  url="$(grep -E '^DATABASE_URL=' .env | head -1 | sed 's/^DATABASE_URL=//; s/^"//; s/"$//')"
  [[ -n "$url" ]] || { DB_ERR=".env 에 DATABASE_URL 이 없습니다."; return 1; }
  u="${url#mysql://}"
  DB_USER="$(_db_urldecode "${u%%:*}")"
  rest="${u#*:}"
  DB_PASS="$(_db_urldecode "${rest%%@*}")"
  hp="${rest#*@}"; hp="${hp%%/*}"
  DB_HOST="${hp%%:*}"
  DB_PORT="3306"; [[ "$hp" == *:* ]] && DB_PORT="${hp##*:}"
  DB_NAME="${u##*/}"; DB_NAME="${DB_NAME%%\?*}"
}

db_require() {
  if command -v docker >/dev/null 2>&1 \
     && docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null | grep -q true; then
    DB_MODE="docker"; DB_WHERE="$DB_CONTAINER"
    return 0
  fi
  DB_MYSQL_BIN="$(_db_bin mysql || true)"
  DB_DUMP_BIN="$(_db_bin mysqldump || true)"
  if [[ -z "$DB_MYSQL_BIN" || -z "$DB_DUMP_BIN" ]]; then
    DB_ERR="DB 에 닿을 길이 없습니다 — 컨테이너 '$DB_CONTAINER' 도 없고 mysql 도 없습니다.  docker compose up -d  또는  brew install mysql@8.4  (docs/26 1-4)"
    return 1
  fi
  if ! MYSQL_PWD="$DB_PASS" "$DB_MYSQL_BIN" -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" -N -e 'SELECT 1' >/dev/null 2>&1; then
    DB_ERR="DB($DB_HOST:$DB_PORT)에 붙지 못했습니다.  brew services start mysql@8.4  (Docker 를 쓰면 docker compose up -d)"
    return 1
  fi
  DB_MODE="native"; DB_WHERE="$DB_HOST:$DB_PORT"
}

db_mysql() {
  if [[ "$DB_MODE" == "docker" ]]; then
    docker exec -e MYSQL_PWD="$DB_PASS" -i "$DB_CONTAINER" \
      mysql -u"$DB_USER" --default-character-set=utf8mb4 "$@"
  else
    MYSQL_PWD="$DB_PASS" "$DB_MYSQL_BIN" -h"$DB_HOST" -P"$DB_PORT" \
      -u"$DB_USER" --default-character-set=utf8mb4 "$@"
  fi
}

db_q() { db_mysql -N -B "$@" 2>/dev/null; }

db_dump() {
  local opts=(--single-transaction --routines --triggers --events --no-tablespaces
              --default-character-set=utf8mb4 --hex-blob)
  if [[ "$DB_MODE" == "docker" ]]; then
    docker exec -e MYSQL_PWD="$DB_PASS" "$DB_CONTAINER" mysqldump -u"$DB_USER" "${opts[@]}" "$@"
  else
    MYSQL_PWD="$DB_PASS" "$DB_DUMP_BIN" -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" "${opts[@]}" "$@"
  fi
}
