/**
 * 계정 관리 CLI. 관리자 화면(② 단계)이 생기기 전까지 쓰는 임시 도구다.
 *
 *   npm run user -- list
 *   npm run user -- create <아이디> <이름> [--admin]   # 비밀번호는 프롬프트로 묻는다
 *   npm run user -- password <아이디>
 *   npm run user -- admin <아이디>            # 관리자로 승격
 *   npm run user -- rename <옛아이디> <새아이디>  # 로그인 아이디 변경
 *
 * 비밀번호는 bcrypt 해시로만 저장된다. 평문은 DB 어디에도 남지 않는다.
 *
 * ★ 비밀번호를 **명령줄에 적지 않는다** (2026-10-08). 명령은 셸 기록과 AI 대화에 그대로 남는다.
 *   인자로 주면 예전처럼 받지만, 빼면 화면에 안 보이게 두 번 묻는다.
 */
import "dotenv/config";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import readline from "node:readline";

import { passwordProblem } from "../src/lib/password-rule";

const prisma = new PrismaClient({
  adapter: new PrismaMariaDb(process.env.DATABASE_URL!),
});

const hash = (p: string) => bcrypt.hash(p, 12);

function checkPassword(pw: string) {
  const problem = passwordProblem(pw); // 내 계정 화면과 같은 규칙 (src/lib/password-rule.ts)
  if (problem) throw new Error(problem);
}

/** 입력을 화면에 찍지 않고 한 줄 받는다. 터미널이 아니면(파이프) 그냥 한 줄 읽는다 */
function askHidden(label: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    const r = rl as unknown as { _writeToOutput: (s: string) => void };
    let muted = false;
    const write = r._writeToOutput.bind(rl);
    r._writeToOutput = (s) => { if (!muted) write(s); };
    rl.question(label, (answer) => { rl.close(); if (process.stdin.isTTY) process.stdout.write("\n"); resolve(answer); });
    muted = true;
  });
}

/** 인자로 받은 비밀번호가 없으면 두 번 묻는다 */
async function passwordFrom(given: string | undefined): Promise<string> {
  if (given) return given;
  const pw = await askHidden("새 비밀번호: ");
  if (process.stdin.isTTY && (await askHidden("한 번 더: ")) !== pw) throw new Error("두 번 입력한 비밀번호가 다릅니다.");
  return pw;
}

async function list() {
  const users = await prisma.user.findMany({
    orderBy: [{ systemRole: "asc" }, { loginId: "asc" }],
    select: {
      loginId: true, name: true, systemRole: true,
      isActive: true, passwordHash: true, lastLoginAt: true,
      _count: { select: { reportedIssues: true, assignedIssues: true } },
    },
  });

  console.log("\n아이디        이름        권한     비밀번호  작성   담당   최근 로그인");
  console.log("─".repeat(76));
  for (const u of users) {
    const pw = u.passwordHash ? "설정됨  " : "없음    ";
    const role = u.systemRole === "ADMIN" ? "관리자  " : "일반    ";
    const last = u.lastLoginAt ? u.lastLoginAt.toISOString().slice(0, 10) : "—";
    const active = u.isActive ? "" : " (비활성)";
    console.log(
      `${u.loginId.padEnd(13)}${(u.name + active).padEnd(12)}${role}${pw}` +
      `${String(u._count.reportedIssues).padStart(5)}${String(u._count.assignedIssues).padStart(7)}   ${last}`
    );
  }
  console.log(`\n총 ${users.length}명 / 비밀번호 미설정 ${users.filter((u) => !u.passwordHash).length}명\n`);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);

  switch (cmd) {
    case "list":
      await list();
      break;

    case "create": {
      const [loginId, name, given] = args.filter((a) => !a.startsWith("--"));
      if (!loginId || !name) {
        throw new Error("사용법: npm run user -- create <아이디> <이름> [--admin]");
      }
      const password = await passwordFrom(given);
      checkPassword(password);
      const isAdmin = args.includes("--admin");
      const user = await prisma.user.create({
        data: {
          loginId, name,
          passwordHash: await hash(password),
          systemRole: isAdmin ? "ADMIN" : "MEMBER",
        },
      });
      console.log(`✅ 생성: ${user.loginId} (${user.name}) ${isAdmin ? "· 관리자" : ""}`);
      break;
    }

    case "password": {
      const [loginId, given] = args;
      if (!loginId) {
        throw new Error("사용법: npm run user -- password <아이디>");
      }
      const password = await passwordFrom(given);
      checkPassword(password);
      await prisma.user.update({
        where: { loginId },
        // 터미널에서 직접 친 값이라 임시 비밀번호가 아니다 (L-20) — 화면에서 초기화한 표시도 푼다
        data: { passwordHash: await hash(password), mustChangePassword: false },
      });
      // 비밀번호를 바꾸면 기존 세션을 전부 끊는다.
      // 비밀번호가 샜을 때 바꾸는 것인데 기존 로그인이 살아있으면 의미가 없다.
      const { count } = await prisma.session.deleteMany({ where: { user: { loginId } } });
      console.log(`✅ ${loginId} 비밀번호 변경 (기존 세션 ${count}개 종료)`);
      break;
    }

    case "rename": {
      const [from, to] = args;
      if (!from || !to) throw new Error("사용법: npm run user -- rename <옛아이디> <새아이디>");
      if (!/^[a-z0-9._-]{2,50}$/.test(to)) {
        throw new Error("새 아이디는 영문 소문자·숫자·. _ - 로만 2~50자여야 합니다.");
      }
      if (await prisma.user.findUnique({ where: { loginId: to } })) {
        throw new Error(`'${to}' 는 이미 쓰이고 있습니다.`);
      }
      const u = await prisma.user.update({
        where: { loginId: from },
        data: { loginId: to },
      });
      // 아이디를 바꾸면 기존 세션을 끊는다. 예전 아이디로 로그인해 둔 창이 남아 있으면 헷갈린다.
      const { count } = await prisma.session.deleteMany({ where: { userId: u.id } });
      console.log(`✅ ${from} → ${to} (${u.name}) · 기존 세션 ${count}개 종료`);
      break;
    }

    case "admin": {
      const [loginId] = args;
      if (!loginId) throw new Error("사용법: npm run user -- admin <아이디>");
      await prisma.user.update({ where: { loginId }, data: { systemRole: "ADMIN" } });
      console.log(`✅ ${loginId} → 관리자`);
      break;
    }

    default:
      console.log(`
계정 관리

  npm run user -- list
  npm run user -- create <아이디> <이름> [--admin]   (비밀번호는 묻는다)
  npm run user -- password <아이디>
  npm run user -- admin <아이디>
  npm run user -- rename <옛아이디> <새아이디>
`);
  }
}

main()
  .catch((e) => {
    console.error("❌", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
