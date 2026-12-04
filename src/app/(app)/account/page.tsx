import { PageHeader } from "@/components/PageHeader";
import { Shell } from "@/components/Shell";
import { requireUser } from "@/lib/auth";
import { envOn, appEnv } from "@/lib/db-url";
import { contextProjectKey } from "@/lib/project";

import { prisma } from "@/lib/prisma";
import { formatFull } from "@/lib/ui";

import { headers } from "next/headers";

import { JiraTokenForm } from "./JiraTokenForm";
import { McpTokenForm } from "./McpTokenForm";
import { PasswordForm } from "./PasswordForm";

export const metadata = { title: "내 계정 · IssueTracker" };

/** 내 계정 — 비밀번호 변경 (`docs/11` 2-1 · `L-10`~`L-19`) · 지라 연결 (`J-33` · 2026-10-19) · Claude 연결 (`MC-03` · 2026-11-17). */
export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ from?: string; changed?: string; ended?: string; must?: string }>;
}) {
  const user = await requireUser("/account");
  const sp = await searchParams;
  const key = await contextProjectKey(sp.from);
  const demo = envOn(appEnv("DEMO"));
  const ended = Number(sp.ended ?? 0) || 0;
  const [cred, settings, tokens] = await Promise.all([
    prisma.userJiraCredential.findUnique({ where: { userId: user.id } }),
    prisma.jiraSetting.findMany({ select: { baseUrl: true } }),
    prisma.apiToken.findMany({ where: { userId: user.id, revokedAt: null }, orderBy: { id: "desc" } }),
  ]);
  // MCP 주소 — `IT_BASE_URL` 이 있으면 그것(동료에게 안내하는 주소), 없으면 지금 들어온 주소
  const h = await headers();
  const base = (appEnv("BASE_URL") || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`).replace(/\/+$/, "");
  const sites = [...new Set(settings.map((s) => s.baseUrl.replace(/\/+$/, "")))];

  return (
    <Shell projectKey={key}>
      <PageHeader title="내 계정" />
      <main className="account">
        <p className="account-who">
          <b>{user.name}</b> <span className="dim">· {user.loginId}</span>
        </p>

        <h2 className="account-h">비밀번호 변경</h2>

        {/* ★ 임시 비밀번호 — 바꾸기 전에는 다른 화면으로 못 간다 (2026-10-21 · L-20) */}
        {user.mustChangePassword && (
          <p className="account-must" role="alert">
            <b>관리자가 준 초기 비밀번호로 로그인했습니다.</b> 내 비밀번호로 바꿔야 다른 화면을 쓸 수 있습니다.
            현재 비밀번호 칸에 초기 비밀번호를 넣으세요.
          </p>
        )}

        {sp.changed === "1" && (
          <p className="account-ok" role="status">
            ✓ 비밀번호를 바꿨습니다.
            {ended > 0
              ? ` 다른 기기에서 로그인돼 있던 ${ended}곳은 로그아웃됐습니다.`
              : " 이 화면의 로그인은 그대로 유지됩니다."}
          </p>
        )}
        {demo && (
          <p className="account-note">체험용 데모는 모두가 같은 계정을 써서 비밀번호를 바꿀 수 없습니다.</p>
        )}

        <PasswordForm disabled={demo} />

        <p className="account-note">
          바꾸면 <b>다른 기기의 로그인은 모두 끊기고</b> 지금 이 화면만 남습니다.
          비밀번호를 잊었으면 관리자에게 초기화를 부탁하세요.
        </p>

        {/* ★ 지라 연결 (2026-10-19 · J-33) — 이슈를 등록하면 **내 지라 계정으로** 티켓이 만들어진다 */}
        <h2 className="account-h" id="jira">지라 연결</h2>
        <p className="account-note">
          연결해 두면 <b>이슈를 등록할 때 내 이름으로 지라 티켓이 만들어집니다</b> (프로젝트 설정에서 지라 연동이 켜진 프로젝트만).
          담당자로 지정될 때도 이 연결이 있어야 지라 담당자로 들어갑니다.
          <br />
          토큰은 <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">Atlassian 계정 › 보안 › API 토큰</a> 에서 만듭니다.
          <b> 서버에는 잠근 채로만 저장되고 다시 보여 주지 않습니다.</b>
        </p>
        {sites.length === 0 && (
          <p className="account-note">아직 지라 주소가 없습니다 — 관리자가 프로젝트 설정 › 지라 연동을 먼저 채워야 연결할 수 있습니다.</p>
        )}
        <JiraTokenForm
          sites={sites}
          linked={cred && {
            email: cred.email, displayName: cred.displayName, last4: cred.tokenLast4,
            siteUrl: cred.siteUrl, verifiedAt: formatFull(cred.verifiedAt),
          }}
        />

        {/* ★ Claude 연결 (2026-11-17 · MC-03) — 내 Claude Code 에서 이슈를 읽고 쓰게 한다 */}
        <h2 className="account-h" id="mcp">Claude 연결 (MCP)</h2>
        <p className="account-note">
          토큰을 만들어 <b>내 Claude Code</b> 에 등록하면, Claude 에게 말로 이슈를 찾고 읽게 할 수 있습니다
          (예: <i>«WEB 프로젝트에서 내 담당 이슈 보여줘»</i> · <i>«W-12 상세 읽어줘»</i>).
          Claude 는 <b>내 권한으로</b> 움직이고, 한 일은 내 이름으로 남습니다.
          <br />
          사내망에서만 됩니다. 토큰은 비밀번호처럼 다루세요 — 잃어버렸거나 기기를 바꾸면 <b>끊고</b> 새로 만드세요.
          비밀번호가 초기화되거나 계정이 꺼지면 토큰도 모두 끊깁니다.
        </p>
        <McpTokenForm
          endpoint={`${base}/api/mcp`}
          tokens={tokens.map((t) => ({
            id: t.id, name: t.name, last4: t.last4,
            createdAt: formatFull(t.createdAt), lastUsedAt: t.lastUsedAt ? formatFull(t.lastUsedAt) : null,
          }))}
        />
      </main>
    </Shell>
  );
}
