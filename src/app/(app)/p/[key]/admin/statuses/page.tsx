import Link from "@/components/Link";
import { AdminSection } from "@/components/admin/AdminSection";

import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";

import { CreateStatusForm, StatusDelete, StatusMove, StatusNameCells } from "./StatusForms";


export const metadata = { title: "상태 설정 · IssueTracker" };


const CATEGORY_LABEL: Record<string, string> = {
  OPEN: "미해결", PENDING: "대기", RESOLVED: "처리됨", CLOSED: "종결",
};

export default async function StatusesPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const statuses = await prisma.issueStatus.findMany({
    where: { projectId: project.id },
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { issues: true } } },
  });

  // ★ ~~**상태는 8종 고정이다** (2026-08-24).~~ → 9종(2026-08-30 Monitoring) → **10종 (2026-11-16 Cancelled · D-130)**.
  //   «고정» 이 막으려던 건 늘리는 일이 아니라 **안 쓰는 것을 남기는 일**이었다 (아래).
  //   예전에는 안 쓰기로 한 둘을 비활성으로 남겨 뒀는데, 그것 때문에 화면마다
  //   "이건 왜 아직 있지?" 라는 질문을 받았다. 남겨두는 것 자체가 혼란이었다 — 지웠다.
  const active = statuses.filter((s) => s.isActive);
  // 새로 만든 상태처럼 **갈 길이 하나도 없는** 상태 (A-125) — 들어올 수 없으니 화면에서 알린다
  const incoming = new Set((await prisma.statusTransition.findMany({
    where: { projectId: project.id, isActive: true }, select: { toStatusId: true },
  })).map((t) => t.toStatusId));
  const closedCount = active.filter((s) => s.category === "CLOSED").length;
  const unreachable = active.filter((s) => !s.isInitial && !incoming.has(s.id));

  return (
    <main className="admin">
      <AdminSection title="상태" count={active.length}
        sub={<>이름 · 색은 그 자리에서 고치고 순서는 ▲▼ — 사유가 필요한 길은 <Link href={`/p/${project.key}/admin/transitions`} className="admin-link">전이 규칙</Link>에서 정합니다</>}
        info="분류(미해결 · 대기 · 처리됨 · 종결)는 만든 뒤 바꿀 수 없습니다. 이슈가 있는 상태는 옮길 상태를 골라야 지워집니다. 등록 시 기본 상태와 마지막 종결 상태는 지울 수 없습니다."
        addLabel="상태 추가" add={<CreateStatusForm />}>
        {unreachable.length > 0 && (
          <p className="admin-warn">
            <b>{unreachable.map((s) => s.name).join(" · ")}</b> 로 가는 길이 없습니다 — 이슈를 이 상태로 바꿀 수 없습니다.{" "}
            <Link href={`/p/${project.key}/admin/transitions`} className="admin-link">전이 규칙에서 길 켜기 →</Link>
          </p>
        )}
        <div className="tablewrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>상태</th>
                <th style={{ width: 170 }}>분류</th>
                <th style={{ width: 70, textAlign: "right" }}>이슈</th>
                <th style={{ width: 120 }} />
              </tr>
            </thead>
            <tbody>
              {active.map((s, i) => (
                <tr key={s.id} data-status={s.code}>
                  <StatusNameCells id={s.id} name={s.name} color={s.color} />
                  <td className="dim">
                    {CATEGORY_LABEL[s.category] ?? s.category}
                    {s.isInitial && <span className="me-tag">등록 시 기본</span>}
                  </td>
                  <td className="num">{s._count.issues.toLocaleString()}</td>
                  <td className="rowtools">
                    <StatusMove id={s.id} name={s.name} first={i === 0} last={i === active.length - 1} />
                    <StatusDelete id={s.id} name={s.name} code={s.code} issues={s._count.issues} initial={s.isInitial}
                      lastClosed={s.category === "CLOSED" && closedCount <= 1}
                      others={active.filter((o) => o.id !== s.id).map((o) => ({ id: o.id, name: o.name }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AdminSection>
    </main>
  );
}
