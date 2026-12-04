/**
 * E2E 출발점 만들기 — **표만 있고 관리자 한 명뿐인 DB.**
 *
 *     npm run test:e2e   # 이 파일 → playwright test 순으로 돈다
 *
 * ① E2E 전용 DB 를 지우고 다시 만든다 (`e2e/db.ts`)
 * ② 마이그레이션을 전부 적용한다 — **빈 DB 에서 마이그레이션 체인이 도는지**도 여기서 같이 확인된다
 * ③ 관리자 한 명. 비밀번호는 **매번 무작위**로 만들어 `e2e/.state/admin.json` 에만 적는다
 * ④ 사용자 추가 · 초기화에 쓸 **초기 비밀번호**(`IT_INITIAL_PASSWORD` · `A-122`)도 매번 무작위로 —
 *    `e2e/.state/initial.json`. `playwright.config.ts` 가 읽어 테스트 서버에 넘긴다
 *    (`.gitignore` · 화면에도 로그에도 안 찍는다 — 절대규칙 8)
 *
 * 프로젝트 · 팀 · 사용자 · 이슈는 **하나도 만들지 않는다.** 그건 테스트가 화면으로 만든다.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import { E2E_DB, e2eDatabaseUrl, recreateDatabase } from "./db";

export const STATE_DIR = join(__dirname, ".state");

async function main() {
  const url = e2eDatabaseUrl();

  console.log(`▸ ${E2E_DB} 를 비우고 다시 만든다`);
  await recreateDatabase();

  console.log("▸ 마이그레이션");
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: ["ignore", "ignore", "inherit"],
  });

  console.log("▸ 관리자 한 명");
  const prisma = new PrismaClient({ adapter: new PrismaMariaDb(url) });
  // 정책(`password-rule.ts`)을 넘는 길이 — 영문·숫자를 섞는다
  const password = `E2e${randomBytes(9).toString("base64url")}9`;
  try {
    await prisma.user.create({
      data: {
        loginId: "admin",
        name: "관리자",
        systemRole: "ADMIN",
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
  } finally {
    await prisma.$disconnect();
  }

  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(join(STATE_DIR, "admin.json"), JSON.stringify({ loginId: "admin", password }));
  writeFileSync(join(STATE_DIR, "initial.json"), JSON.stringify({ password: `Init${randomBytes(6).toString("base64url")}7` }));
  console.log("✅ 출발점 — 관리자 1명 · 프로젝트 0개\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
