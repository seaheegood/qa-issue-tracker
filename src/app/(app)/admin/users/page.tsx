import { GlobalAdminFrame } from "../GlobalAdminFrame";
import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Avatar, formatFull } from "@/lib/ui";

import { ActiveToggleForm, CreateUserForm, ResetPasswordForm } from "./UserForms";
import { RoleSelect, TeamSelect, UserSearch } from "./UserRow";

export const metadata = { title: "사용자 관리 · IssueTracker" };

const ROLE: Record<string, string> = { QA: "QA", DEV: "개발", PLANNER: "기획" };

/**
 * 사용자 — **팀별로 묶어서** (2026-12-03 · 사용자 지시 · `A-131`).
 * 팀 머리(색 · 직군 · 인원) 아래에 그 팀 사람. 미배정 · 비활성은 맨 아래 묶음.
 * 가끔 쓰는 동작(비밀번호 초기화 · 비활성)은 줄 끝 ⋯ 메뉴로 (`C-76`).
 */
export default async function UsersPage({ searchParams }: {
  /** ★ 걸치고 있는 프로젝트 — 프로젝트 설정에서 건너올 때 따라온다 (A-87) */
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const me = await requireAdmin();

  const [users, teams] = await Promise.all([
    prisma.user.findMany({
      where: { loginId: { not: "_migration" } },
      orderBy: [{ name: "asc" }],
      include: {
        team: { select: { id: true, name: true, color: true } },
        _count: { select: { reportedIssues: true, assignedIssues: true } },
      },
    }),
    prisma.team.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  const active = users.filter((u) => u.isActive);
  const groups = [
    ...teams.map((t) => ({ key: `t${t.id}`, name: t.name, color: t.color, role: t.role ? ROLE[t.role] : null, off: !t.isActive, rows: active.filter((u) => u.teamId === t.id) })),
    { key: "none", name: "팀 미배정", color: "#9ca3af", role: null, off: false, rows: active.filter((u) => !u.teamId) },
    { key: "inactive", name: "비활성", color: "#9ca3af", role: null, off: true, rows: users.filter((u) => !u.isActive) },
  ].filter((g) => g.rows.length > 0);

  return (
    <GlobalAdminFrame from={from}>
    <main className="admin">
      <AdminSection
        title="사용자" count={active.length}
        sub="팀 · 권한은 고르면 바로 저장됩니다 · 나간 사람은 ⋯ 에서 비활성으로"
        info="추가하면 임시(또는 초기) 비밀번호가 한 번 뜹니다. 본인에게 전하고 첫 로그인 뒤 내 계정에서 바꾸게 하세요. 비활성 계정은 지우지 않습니다 — 쓴 이슈 · 코멘트가 그 이름으로 남습니다."
        tools={<UserSearch />}
        addLabel="사용자 추가" add={<CreateUserForm teams={teams} />}
      >
        <div className="ugroups" id="ugroups">
          {groups.map((g) => (
            <div key={g.key} className={`ugroup${g.off ? " off" : ""}`}>
              <div className="ugroup-h">
                <i style={{ background: g.color }} />
                <b>{g.name}</b>
                {g.role && <span className="ugroup-role">{g.role}</span>}
                <span className="ugroup-n">{g.rows.length}</span>
              </div>
              <table className="admin-table utable">
                <tbody>
                  {g.rows.map((u) => (
                    <tr key={u.id} className={u.isActive ? "" : "off"} data-q={`${u.name} ${u.loginId}`.toLowerCase()}>
                      <td className="u-name">
                        <span className="uname">
                          <Avatar name={u.name} color={u.team?.color} />
                          {u.name}
                          {u.id === me.id && <span className="me-tag">나</span>}
                          {u.systemRole === "ADMIN" && <span className="u-admin">관리자</span>}
                        </span>
                      </td>
                      <td className="mono u-id">{u.loginId}</td>
                      <td className="u-team"><TeamSelect userId={u.id} teamId={u.teamId} teams={teams} /></td>
                      <td className="u-role"><RoleSelect userId={u.id} systemRole={u.systemRole} isMe={u.id === me.id} /></td>
                      <td className="dim u-stat" title="등록한 이슈 · 담당 이슈">작성 {u._count.reportedIssues} · 담당 {u._count.assignedIssues}</td>
                      <td className="dim u-login">
                        {u.passwordHash ? (u.lastLoginAt ? formatFull(u.lastLoginAt) : "미접속") : <span className="soon">비밀번호 없음</span>}
                      </td>
                      <td className="u-more">
                        <RowMenu>
                          {u.isActive && <ResetPasswordForm userId={u.id} name={u.name} hasPassword={!!u.passwordHash} />}
                          <ActiveToggleForm userId={u.id} name={u.name} isActive={u.isActive} isMe={u.id === me.id} />
                          {u.id === me.id && <span className="rm-note">본인은 비활성으로 돌릴 수 없습니다</span>}
                        </RowMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </AdminSection>
    </main>
    </GlobalAdminFrame>
  );
}
