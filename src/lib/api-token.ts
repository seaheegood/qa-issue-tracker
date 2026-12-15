import "server-only";
import { createHash, randomBytes } from "node:crypto";

import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * Claude(MCP) 연결용 **개인 접근 토큰** (2026-11-17 · `docs/11` 15절 `MC-01`~`MC-06`).
 *
 * ★ 세션과 같은 방식 — 원문은 `randomBytes(32)`, DB 에는 **sha256 만**(`api_tokens.token_hash`).
 *   원문은 만들 때 **한 번만** 돌려준다. 잃어버리면 새로 만든다.
 * ★ 앞에 `itk_` 를 붙인다 — 어딘가에 붙여 넣어졌을 때 *"이게 이슈트래커 토큰"* 이라는 걸 사람도 · 비밀 검사기도 알아본다.
 * ★ 끊어도 행을 지우지 않는다(`revoked_at`) — 언제 무엇이 끊겼는지 남긴다.
 */
const PREFIX = "itk_";
/** 한 사람이 동시에 살려 둘 수 있는 토큰 수 — 기기마다 하나씩이면 충분하다 */
export const MAX_ACTIVE_TOKENS = 10;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createApiToken(userId: number, name: string) {
  const token = PREFIX + randomBytes(32).toString("base64url");
  const row = await prisma.apiToken.create({
    data: { userId, name: name.slice(0, 60), tokenHash: sha256(token), last4: token.slice(-4) },
    select: { id: true, name: true, last4: true, createdAt: true },
  });
  return { token, row };
}

/** 내 토큰 하나 끊기 — 남의 것은 못 끊는다(행이 없으면 0) */
export async function revokeApiToken(userId: number, id: number) {
  const { count } = await prisma.apiToken.updateMany({
    where: { id, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

/** 비밀번호 초기화 · 계정 비활성 때 — 그 사람의 토큰을 전부 끊는다 (`MC-05`) */
export async function revokeAllApiTokens(userId: number) {
  const { count } = await prisma.apiToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

/**
 * `Authorization: Bearer itk_…` → 사용자. 못 쓰면 **null** — 부르는 쪽이 JSON 401 을 낸다.
 *
 * ★ `requireUser()` 를 쓰지 않는다 — 그건 `/login` 으로 redirect 한다. MCP 는 브라우저가 아니다.
 * 거절: 토큰 없음 · 모름 · 끊김 · 계정 비활성 · **임시 비밀번호 그대로**(`L-20` — 웹에서 먼저 바꿔야 한다).
 */
export async function userFromBearer(req: Request): Promise<SessionUser | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m || !m[1].startsWith(PREFIX)) return null;
  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: sha256(m[1]) },
    include: { user: { include: { team: { select: { role: true } } } } },
  });
  if (!row || row.revokedAt || !row.user.isActive || row.user.mustChangePassword) return null;

  // 마지막 사용 — 화면의 토큰 목록에 보인다. 1분 안에 다시 쓰면 안 적는다(호출마다 쓰기를 늘리지 않게)
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  }
  const u = row.user;
  return {
    id: u.id, loginId: u.loginId, name: u.name,
    systemRole: u.systemRole, role: u.team?.role ?? null,
    mustChangePassword: u.mustChangePassword,
  };
}
