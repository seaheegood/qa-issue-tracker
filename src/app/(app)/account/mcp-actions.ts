"use server";

import { revalidatePath } from "next/cache";

import { createApiToken, MAX_ACTIVE_TOKENS, revokeApiToken } from "@/lib/api-token";
import { requireUser } from "@/lib/auth";
import { appEnv, envOn } from "@/lib/db-url";
import { prisma } from "@/lib/prisma";

export type McpTokenState = { error?: string; token?: string; name?: string };

/**
 * Claude(MCP) 토큰 만들기 (`MC-03`). 원문은 **이 응답에서 한 번만** 화면에 간다 — 다시 볼 길이 없다.
 * ★ 원문을 서버 로그 · DB 에 남기지 않는다 (해시만 · `src/lib/api-token.ts`).
 */
export async function createMcpToken(_p: McpTokenState, fd: FormData): Promise<McpTokenState> {
  const me = await requireUser("/account");
  if (envOn(appEnv("DEMO"))) return { error: "체험용 데모에서는 만들 수 없습니다." };
  const name = String(fd.get("name") ?? "").trim();
  if (!name) return { error: "어느 기기에서 쓸지 이름을 붙여 주세요 (예: 회사 맥북)." };
  const alive = await prisma.apiToken.count({ where: { userId: me.id, revokedAt: null } });
  if (alive >= MAX_ACTIVE_TOKENS) return { error: `토큰은 ${MAX_ACTIVE_TOKENS}개까지입니다. 안 쓰는 것을 먼저 끊으세요.` };
  const { token } = await createApiToken(me.id, name);
  revalidatePath("/account");
  return { token, name };
}

/** 내 토큰 끊기 (`MC-04`) — 남의 것은 못 끊는다 */
export async function revokeMcpToken(fd: FormData) {
  const me = await requireUser("/account");
  const id = Number(fd.get("id"));
  if (Number.isInteger(id)) await revokeApiToken(me.id, id);
  revalidatePath("/account");
}
