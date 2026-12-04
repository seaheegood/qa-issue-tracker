"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth";
import { appEnv, envOn } from "@/lib/db-url";
import { sealToken, siteKey, verifyJiraAccount } from "@/lib/jira";
import { prisma } from "@/lib/prisma";
import { hasSecretKey } from "@/lib/secret";

export type JiraTokenState = { error?: string; ok?: string };

/**
 * 내 지라 토큰 등록 (2026-10-19 · `J-33`).
 *
 * ★ **저장하기 전에 지라에 확인한다** (`/myself`). 틀린 토큰을 저장해 두면 보낼 때 가서야 401 을 맞는다.
 *   확인하면서 받은 지라 계정 ID 로 **담당자 지정**도 한다(`J-35`).
 * ★ 토큰은 암호문으로만 저장하고 화면엔 끝 4자리만 — 다시 보여 주지 않는다 (`src/lib/secret.ts`).
 * ★ 지라 주소는 관리자가 프로젝트 설정에 적은 것을 쓴다 — 사람마다 주소를 적게 하면 오타가 생긴다.
 */
export async function saveJiraToken(_p: JiraTokenState, fd: FormData): Promise<JiraTokenState> {
  const me = await requireUser("/account");
  if (envOn(appEnv("DEMO"))) return { error: "체험용 데모에서는 지라를 연결할 수 없습니다." };
  if (!hasSecretKey()) return { error: "서버에 토큰을 잠글 열쇠(IT_SECRET_KEY)가 없습니다. 관리자에게 알려 주세요 (npm run secret-key)." };

  const email = String(fd.get("email") ?? "").trim().slice(0, 120);
  const token = String(fd.get("token") ?? "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "지라에 로그인하는 이메일을 적어 주세요." };
  if (token.length < 10) return { error: "API 토큰을 붙여 넣어 주세요." };

  const sites = [...new Set(
    (await prisma.jiraSetting.findMany({ select: { baseUrl: true } })).map((s) => s.baseUrl.replace(/\/+$/, "")),
  )];
  const picked = String(fd.get("site") ?? "");
  const site = sites.length === 1 ? sites[0] : sites.find((s) => siteKey(s) === siteKey(picked));
  if (!site) {
    return { error: sites.length === 0
      ? "아직 지라 주소가 없습니다. 관리자가 프로젝트 설정 › 지라 연동에서 먼저 저장해야 합니다."
      : "연결할 지라 주소를 고르세요." };
  }

  const v = await verifyJiraAccount(site, email, token);
  if (!v.ok) return { error: v.message };

  const data = {
    email, siteUrl: site, accountId: v.accountId, displayName: v.displayName,
    verifiedAt: new Date(), ...sealToken(token),
  };
  await prisma.userJiraCredential.upsert({ where: { userId: me.id }, update: data, create: { userId: me.id, ...data } });
  revalidatePath("/account");
  revalidatePath("/p/[key]/issues/[seq]", "page");
  return { ok: `연결했습니다 — 지라 계정 ${v.displayName ?? email}` };
}

/** 연결 끊기 — 암호문까지 지운다. 이미 보낸 티켓은 그대로다 */
export async function deleteJiraToken(): Promise<void> {
  const me = await requireUser("/account");
  await prisma.userJiraCredential.deleteMany({ where: { userId: me.id } });
  revalidatePath("/account");
  revalidatePath("/p/[key]/issues/[seq]", "page");
}
