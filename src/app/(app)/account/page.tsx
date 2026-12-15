import { PageHeader } from "@/components/PageHeader";
import { Shell } from "@/components/Shell";
import { requireUser } from "@/lib/auth";
import { envOn, appEnv } from "@/lib/db-url";
import { contextProjectKey } from "@/lib/project";

import { prisma } from "@/lib/prisma";
import { Avatar, formatFull } from "@/lib/ui";

import { headers } from "next/headers";

import { JiraTokenForm } from "./JiraTokenForm";
import { McpGuide } from "./McpGuide";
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

  const [me, proj] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { team: { select: { name: true, color: true } } } }),
    key ? prisma.project.findUnique({ where: { key }, select: { key: true, issuePrefix: true } }) : null,
  ]);
  const connected = tokens.some((t) => t.lastUsedAt);
  const sampleKey = proj?.key ?? "WEB";
  const sampleNo = `${proj?.issuePrefix || sampleKey}-12`;

  /**
   * ★ 화면 정리 (2026-12-09 · 사용자 지시 · `L-21`) — 420px 한 줄에 세 덩어리가 붙어 있던 것을
   *   **카드 셋**(비밀번호 · 지라 · Claude)으로. 위에 바로가기와 **연결 상태**(지라 · Claude)를 둔다.
   *   주소의 `#jira` · `#mcp` 는 그대로 — 안내 메시지 · 다른 화면이 이 주소로 보낸다.
   */
  return (
    <Shell projectKey={key}>
      <PageHeader title="내 계정" />
      <main className="acc">
        <header className="acc-who">
          <Avatar name={user.name} color={me?.team?.color} size={36} />
          <div>
            <b>{user.name}</b>
            <span className="dim"> {user.loginId}{me?.team ? ` · ${me.team.name}` : ""}{user.systemRole === "ADMIN" ? " · 관리자" : ""}</span>
          </div>
          <nav className="acc-nav" aria-label="내 계정 바로가기">
            <a href="#pw">비밀번호</a>
            <a href="#jira">지라 연결 <Pill on={!!cred} off={sites.length ? "연결 안 됨" : "연동 전"} /></a>
            <a href="#mcp">Claude 연결 <Pill on={connected} off="연결 안 됨" /></a>
          </nav>
        </header>

        {/* ★ 임시 비밀번호 — 바꾸기 전에는 다른 화면으로 못 간다 (2026-10-21 · L-20) */}
        {user.mustChangePassword && (
          <p className="account-must" role="alert">
            <b>관리자가 준 초기 비밀번호로 로그인했습니다.</b> 내 비밀번호로 바꿔야 다른 화면을 쓸 수 있습니다.
            현재 비밀번호 칸에 초기 비밀번호를 넣으세요. 바꾼 뒤에는 아래 <b>Claude 연결</b> 도 따라 해 보세요.
          </p>
        )}

        <section className="acc-card" id="pw">
          <div className="acc-head"><h2>비밀번호 변경</h2></div>
          <div className="acc-2col">
            <div>
              {sp.changed === "1" && (
                <p className="account-ok" role="status">
                  ✓ 비밀번호를 바꿨습니다.
                  {ended > 0
                    ? ` 다른 기기에서 로그인돼 있던 ${ended}곳은 로그아웃됐습니다.`
                    : " 이 화면의 로그인은 그대로 유지됩니다."}
                </p>
              )}
              {demo && <p className="account-note">체험용 데모는 모두가 같은 계정을 써서 비밀번호를 바꿀 수 없습니다.</p>}
              <PasswordForm disabled={demo} />
            </div>
            <ul className="acc-aside">
              <li>바꾸면 <b>다른 기기의 로그인은 모두 끊기고</b> 지금 이 화면만 남습니다.</li>
              <li>Claude 연결 토큰도 <b>모두 끊깁니다</b> — 아래에서 새로 만드세요.</li>
              <li>비밀번호를 잊었으면 관리자에게 초기화를 부탁하세요.</li>
            </ul>
          </div>
        </section>

        {/* ★ 지라 연결 (2026-10-19 · J-33) — 이슈를 등록하면 **내 지라 계정으로** 티켓이 만들어진다 */}
        <section className="acc-card" id="jira">
          <div className="acc-head"><h2>지라 연결</h2><Pill on={!!cred} off={sites.length ? "연결 안 됨" : "연동 전"} /></div>
          <div className="acc-2col">
            <div>
              {sites.length === 0 ? (
                <p className="acc-empty">아직 지라 주소가 없습니다 — 관리자가 <b>프로젝트 설정 › 지라 연동</b>을 켜면 여기서 연결합니다.</p>
              ) : (
                <JiraTokenForm
                  sites={sites}
                  linked={cred && {
                    email: cred.email, displayName: cred.displayName, last4: cred.tokenLast4,
                    siteUrl: cred.siteUrl, verifiedAt: formatFull(cred.verifiedAt),
                  }}
                />
              )}
            </div>
            <ul className="acc-aside">
              <li>연결해 두면 <b>이슈를 등록할 때 내 이름으로 지라 티켓</b>이 만들어집니다 (지라 연동이 켜진 프로젝트만).</li>
              <li>담당자로 지정될 때도 이 연결이 있어야 지라 담당자로 들어갑니다.</li>
              <li>토큰은 <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">Atlassian 계정 › 보안 › API 토큰</a> 에서 만듭니다. <b>서버에는 잠근 채로만 저장</b>되고 다시 보여 주지 않습니다.</li>
            </ul>
          </div>
        </section>

        {/* ★ Claude 연결 (2026-11-17 · MC-03) — 화면 안 연결 가이드 (2026-12-09 · MC-03-2) */}
        <section className="acc-card" id="mcp">
          <div className="acc-head">
            <h2>Claude 연결 (MCP)</h2><Pill on={connected} off="연결 안 됨" />
          </div>
          <p className="acc-lead">
            내 <b>Claude Code</b> 에서 말로 이슈를 찾고 · 올리고 · 상태를 바꿉니다.
            Claude 는 <b>내 권한으로</b> 움직이고, 한 일은 <b>내 이름으로</b> 이력에 남습니다.
          </p>
          <McpGuide
            endpoint={`${base}/api/mcp`}
            sample={{ key: sampleKey, no: sampleNo }}
            tokens={tokens.map((t) => ({
              id: t.id, name: t.name, last4: t.last4,
              createdAt: formatFull(t.createdAt), lastUsedAt: t.lastUsedAt ? formatFull(t.lastUsedAt) : null,
            }))}
          />
        </section>
      </main>
    </Shell>
  );
}

/** 연결 상태 알약 — 연결됨(초록) · 아니면 회색 */
function Pill({ on, off }: { on: boolean; off: string }) {
  return <span className={`acc-pill${on ? " on" : ""}`}>{on ? "✓ 연결됨" : off}</span>;
}
