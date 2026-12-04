import { GlobalAdminFrame } from "../GlobalAdminFrame";
import { prisma } from "@/lib/prisma";
import { Avatar } from "@/lib/ui";

import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";
import Link from "@/components/Link";

import { CreateTeamForm, TeamRow, ToggleTeamForm } from "./TeamForms";

export const metadata = { title: "팀 관리 · IssueTracker" };

export default async function TeamsPage({ searchParams }: {
  /** ★ 걸치고 있는 프로젝트 — 프로젝트 설정에서 건너올 때 따라온다 (A-87) */
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const teams = await prisma.team.findMany({
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }],
    include: {
      users: {
        where: { isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      },
    },
  });

  const unassigned = await prisma.user.count({
    where: { teamId: null, isActive: true },
  });
  // 직군을 안 정한 팀은 말해 준다 — 안 그러면 왜 코멘트가 전부 QA 로 적히는지 알 수 없다
  const noRole = teams.filter((t) => t.isActive && !t.role);

  const active = teams.filter((t) => t.isActive).length;
  return (
    <GlobalAdminFrame from={from}>
    <main className="admin">
      <AdminSection
        title="팀" count={active}
        sub="팀 색은 구성원의 프로필 색 · 직군은 코멘트 유형(QA · 개발 · 기획)과 답변 주체를 정합니다"
        info="팀은 지우지 않고 비활성으로만 돌립니다 — 소속 기록이 남아야 합니다. 직군을 안 정한 팀 사람의 코멘트는 QA 로 적힙니다."
        addLabel="팀 추가" add={<CreateTeamForm />}
      >
        <div className="tlist">
          {teams.map((t) => (
            <div key={t.id} className={`tline${t.isActive ? "" : " off"}`}>
              <TeamRow team={t} />
              <div className="tmembers" title={t.users.map((u) => u.name).join(", ")}>
                {t.users.slice(0, 6).map((u) => <Avatar key={u.id} name={u.name} color={t.color} size={20} />)}
                <span>{t.users.length}명</span>
              </div>
              <RowMenu>
                <ToggleTeamForm id={t.id} isActive={t.isActive} />
              </RowMenu>
            </div>
          ))}
        </div>
        {(noRole.length > 0 || unassigned > 0) && (
          <p className="adm-foot">
            {noRole.length > 0 && <>직군 없음: <b>{noRole.map((t) => t.name).join(" · ")}</b>{unassigned > 0 && " · "}</>}
            {unassigned > 0 && <>팀 미배정 <b>{unassigned}명</b> — <Link href={`/admin/users${from ? `?from=${from}` : ""}`}>사용자</Link>에서 배정</>}
          </p>
        )}
      </AdminSection>
    </main>
    </GlobalAdminFrame>
  );
}
