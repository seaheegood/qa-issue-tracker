/**
 * E2E 가 쓰는 DB — **매번 지우고 새로 만드는 전용 DB** 다.
 *
 * ★ 왜 전용 DB 인가.
 *   옛 스위트 셋(회귀 · 전수 · 브라우저 — 2026-10-14 삭제)은 **개발 DB 의 데이터**(프로젝트 `SP` · 검증용 계정)를
 *   전제했다. 개발하던 맥을 떠나 빈 DB 로 시작하자 첫 줄부터 못 돌았다 (2026-10-02).
 *   이 스위트는 반대로 **관리자 한 명만 있는 빈 DB** 에서 시작해 필요한 것을 화면으로 직접 만든다.
 *   그러면 어느 맥에서든, 몇 번을 돌려도 같은 출발점이다.
 *
 * ★ 주소는 `.env` 의 `DATABASE_URL` 에서 **DB 이름만** 바꿔 만든다. 계정·비밀번호는 그대로 쓰고,
 *   이 파일 밖으로 내보내지 않는다 (절대규칙 8 — 비밀값은 스크립트가 직접 읽는다).
 *
 * ⚠️ 이름이 `_e2e` 로 끝나지 않으면 멈춘다. `IT_E2E_DB` 를 잘못 줘서 개발·운영 DB 를 지우는 일을 막는다.
 */
import "dotenv/config";

import mariadb from "mariadb";

import { cleanEnv, poolConfig } from "../src/lib/db-url";

export const E2E_DB = process.env.IT_E2E_DB || "issuetracker_e2e";

function assertSafe(name: string) {
  if (!/^[A-Za-z0-9_]+_e2e$/.test(name)) {
    throw new Error(`E2E DB 이름은 '_e2e' 로 끝나야 합니다: ${name}`);
  }
}

/** `.env` 의 주소에서 DB 이름만 E2E 용으로 바꾼다 */
export function e2eDatabaseUrl(): string {
  assertSafe(E2E_DB);
  const url = cleanEnv(process.env.DATABASE_URL);
  if (!url) throw new Error("DATABASE_URL 이 없습니다 (.env)");
  // mysql://user:pass@host:port/<db>?opts  →  <db> 만 갈아 끼운다
  return url.replace(/\/[^/?]+(\?|$)/, `/${E2E_DB}$1`);
}

/** E2E DB 를 지우고 빈 채로 다시 만든다 */
export async function recreateDatabase() {
  assertSafe(E2E_DB);
  const { host, port, user, password } = poolConfig(e2eDatabaseUrl());
  const conn = await mariadb.createConnection({ host, port, user, password });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${E2E_DB}\``);
    await conn.query(
      `CREATE DATABASE \`${E2E_DB}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await conn.end();
  }
}
