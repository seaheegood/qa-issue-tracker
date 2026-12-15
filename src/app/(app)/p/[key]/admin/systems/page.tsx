import { ProjectField } from "@/components/ProjectField";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";

import { toggleSystemActive } from "../actions";
import { CreateSystemForm, SystemRow } from "./SystemForms";
import { DeleteButton } from "../DeleteButton";
import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";

export const metadata = { title: "시스템 설정 · IssueTracker" };

/**
 * 시스템 설정.
 *
 * ★ **이 화면이 없어서 새 프로젝트가 막혀 있었다** (2026-09-04).
 *   (당시) 시스템은 이슈 등록의 필수값인데, `create-project.ts` 는 시스템을 복제하지 않는다
 *   (당연하다 — `SV`·`SL` 은 첫 프로젝트의 것이다). 그래서 새로 만든 프로젝트는
 *   시스템이 0개고 **이슈를 아예 등록할 수 없었다.** `MALL`·`DW` 가 그 상태였다.
 *   ★ **2026-10-13 — 시스템은 선택값이 됐다** (`N-01-4`). 0개여도 등록은 된다.
 *
 *   차수에 화면을 준 것과 같은 이유다 — **프로젝트마다 다르고, 계속 늘어난다** (P-2).
 */
export default async function SystemsPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const systems = await prisma.system.findMany({
    where: { projectId: project.id },
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { issues: true } } },
  });
  // 마지막 켜진 하나를 끄지 못하게 하려면 몇 개가 켜져 있는지 알아야 한다 (A-83)

  return (
    <main className="admin">
      <AdminSection title="시스템" count={systems.filter((s) => s.isActive).length}
        sub="이 프로젝트가 담당하는 서비스 (예: 고객 앱 · 관리자 웹) · 선택값이라 없어도 이슈는 등록됩니다"
        info="쓰는 이슈가 없는 시스템만 지울 수 있습니다 — 아니면 사용을 끄세요(선택지에서만 빠집니다)."
        addLabel="시스템 추가" add={<CreateSystemForm />}>
        {systems.length === 0 ? (
          /* 시스템은 선택값이라 없어도 등록은 된다 (N-01-4) */
          <p className="adm-empty">아직 시스템이 없습니다. 이슈를 시스템별로 나눠 보고 싶을 때 만들어 주세요.</p>
        ) : (
          <div className="tablewrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>설명</th>
                  <th style={{ width: 70, textAlign: "right" }}>이슈</th>
                  <th style={{ width: 64 }}>사용</th>
                  <th style={{ width: 48 }} />
                </tr>
              </thead>
              <tbody>
                {systems.map((s) => (
                  <tr key={s.id} className={s.isActive ? undefined : "off"}>
                    <SystemRow id={s.id} name={s.name} description={s.description ?? ""} />
                    <td className="num">{s._count.issues.toLocaleString()}</td>
                    <td>
                      <form action={toggleSystemActive}>
                        <ProjectField />
                        <input type="hidden" name="id" value={s.id} />
                        {/* 마지막 하나도 끌 수 있다 — 시스템은 선택값이다 (A-83-1) */}
                        <button type="submit" className={`toggle${s.isActive ? " on" : ""}`}
                          title={s.isActive ? "그만 쓰기" : "다시 쓰기"}>
                          <span className="knob" />
                        </button>
                      </form>
                    </td>
                    <td className="rowtools">
                      <RowMenu>
                        <DeleteButton kind="system" id={s.id} name={s.name} used={s._count.issues} inMenu />
                      </RowMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminSection>
    </main>
  );
}
