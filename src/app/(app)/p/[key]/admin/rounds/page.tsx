import { ProjectField } from "@/components/ProjectField";

import { formatFull } from "@/lib/ui";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";

import { toggleRoundActive } from "../actions";
import { CreateRoundForm, RoundRow } from "./RoundForms";
import { DeleteButton } from "../DeleteButton";
import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";

export const metadata = { title: "차수 설정 · IssueTracker" };

// ★ 로컬 기준으로 자른다 — `toISOString()` 은 UTC 라 KST 새벽 값이 전날로 찍힌다 (C-40)
const ymd = (d: Date | null) => (d ? formatFull(d) : "");

/**
 * 차수 설정.
 *
 * 우선순위·환경·시스템은 seed 로만 만들어지는데 차수만 화면을 둔 이유는
 * **프로젝트가 돌면서 계속 늘어나기 때문**이다. 3차가 시작될 때마다
 * 개발자를 부를 수는 없다 (P-2 — 차이는 설정으로).
 */
export default async function RoundsPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const [rounds, unrounded] = await Promise.all([
    prisma.round.findMany({
      where: { projectId: project.id },
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { issues: true } } },
    }),
    prisma.issue.count({ where: { projectId: project.id, roundId: null } }),
  ]);
  // 마지막 켜진 하나를 끄지 못하게 하려면 몇 개가 켜져 있는지 알아야 한다 (A-83)
  const activeRounds = rounds.filter((r) => r.isActive).length;

  return (
    <main className="admin">
      <AdminSection title="차수" count={activeRounds} sub="테스트 회차 · 기간은 비워둬도 됩니다"
        info="쓰는 이슈가 없는 차수만 지울 수 있습니다 — 아니면 사용을 끄세요(선택지에서만 빠집니다). 마지막 하나는 끄거나 지울 수 없습니다."
        addLabel="차수 추가" add={<CreateRoundForm />}>
        <div className="tablewrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>이름</th>
                <th style={{ width: 160 }}>시작</th>
                <th style={{ width: 160 }}>종료</th>
                <th style={{ width: 80, textAlign: "right" }}>이슈</th>
                <th style={{ width: 64 }}>사용</th>
                <th style={{ width: 48 }} />
              </tr>
            </thead>
            <tbody>
              {rounds.map((r) => {
                const last = r.isActive && activeRounds <= 1;
                return (
                  <tr key={r.id} className={r.isActive ? undefined : "off"}>
                    <RoundRow id={r.id} name={r.name} startedOn={ymd(r.startedOn)} endedOn={ymd(r.endedOn)} />
                    <td className="num">{r._count.issues.toLocaleString()}</td>
                    <td>
                      <form action={toggleRoundActive}>
                        <ProjectField />
                        <input type="hidden" name="id" value={r.id} />
                        {/* ★ 마지막 켜진 하나는 끌 수 없다 (A-83) */}
                        <button type="submit" className={`toggle${r.isActive ? " on" : ""}`} disabled={last}
                          title={last ? "마지막 하나는 끌 수 없습니다" : r.isActive ? "그만 쓰기" : "다시 쓰기"}>
                          <span className="knob" />
                        </button>
                      </form>
                    </td>
                    <td className="rowtools">
                      <RowMenu>
                        <DeleteButton kind="round" id={r.id} name={r.name} used={r._count.issues} lastActive={last} inMenu />
                      </RowMenu>
                    </td>
                  </tr>
                );
              })}
              {unrounded > 0 && (
                <tr className="off">
                  <td className="dim">미분류</td>
                  <td colSpan={2} />
                  <td className="num">{unrounded.toLocaleString()}</td>
                  <td /><td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </AdminSection>
    </main>
  );
}
