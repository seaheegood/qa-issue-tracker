import { ProjectField } from "@/components/ProjectField";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";

import { toggleMasterActive, type MasterKind } from "./actions";
import { CreateMasterForm, MasterRow, MoveButtons } from "./MasterForms";
import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";
import { DeleteButton } from "./DeleteButton";

/**
 * 우선순위 · 환경 · 플랫폼 설정 — 셋이 함께 쓰는 화면 (A-74).
 *
 * ★ **이 화면들이 없어서 새 프로젝트가 첫 프로젝트을 물고 태어났다.**
 *   `create-project.ts` 는 이 셋을 원본 프로젝트에서 복제하는데 고칠 방법이 없었다.
 *   그래서 WEB 는 쓰지도 않는 `POS` 를 이슈 등록 화면에 계속 띄웠고 끌 수 없었다
 *   (docs/피드백 FB-010). 시스템에 화면을 준 것과 같은 이유다 — P-2, 차이는 설정으로.
 *
 * ★ 라우트를 `admin/masters/[kind]` 하나로 합치지 않은 이유:
 *   `docs/11` 0절 화면 목록과 `scripts/doc_audit.py` 의 route_exists() 가 주소를 못 찾아
 *   **거짓 경보**가 난다. 탭 라벨과 주소가 1:1 인 편이 문서와도 맞는다.
 */
const COPY: Record<MasterKind, { title: string; sub: string; info: string }> = {
  priority: {
    title: "우선순위", sub: "등록할 때 고르는 등급 · 위에서부터 차례 · 두 번째가 기본값",
    info: "쓰는 이슈가 있어 지울 수 없습니다 — 안 쓰면 사용을 끄세요(선택지에서만 빠집니다). 마지막 하나는 끌 수 없습니다.",
  },
  environment: {
    title: "환경", sub: "이슈가 난 환경 · 등록할 때 고릅니다",
    info: "지우지 않고 사용을 끕니다(선택지에서만 빠집니다). 마지막 하나는 끌 수 없습니다.",
  },
  platform: {
    title: "플랫폼", sub: "이슈가 난 판 · 등록할 때 하나 이상 고릅니다",
    info: "쓰는 이슈가 없는 플랫폼만 지울 수 있습니다 — 아니면 사용을 끄세요. 마지막 하나는 끌 수 없습니다.",
  },
};

export async function MasterPage({
  params, kind,
}: {
  params: Promise<{ key: string }>;
  kind: MasterKind;
}) {
  const project = await requireProject(params);
  const copy = COPY[kind];

  // 세 델리게이트의 공통 모양으로 읽는다 (actions.ts 의 master() 와 같은 이유).
  const table = kind === "priority" ? prisma.priority
    : kind === "environment" ? prisma.environment
    : prisma.platform;

  const rows = await (table as typeof prisma.environment).findMany({
    where: { projectId: project.id },
    // 순서가 겹쳐도 줄이 흔들리지 않게 id 로 한 번 더 정렬한다
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { _count: { select: { issues: true } } },
  });
  const colors = kind === "priority"
    ? new Map((await prisma.priority.findMany({
        where: { projectId: project.id }, select: { id: true, color: true },
      })).map((p) => [p.id, p.color]))
    : null;

  const activeCount = rows.filter((r) => r.isActive).length;

  return (
    <main className="admin">
      <AdminSection title={copy.title} count={activeCount} sub={copy.sub} info={copy.info}
        addLabel={`${copy.title} 추가`} add={<CreateMasterForm kind={kind} />}>
        <div className="tablewrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>이름</th>
                <th style={{ width: 80, textAlign: "right" }}>이슈</th>
                <th style={{ width: 64 }}>사용</th>
                <th style={{ width: 96 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                // ★ 마지막 켜진 하나는 끌 수 없다 (A-80). 0개가 되면 아무도 이슈를 못 올린다.
                const isLastActive = r.isActive && activeCount <= 1;
                return (
                  <tr key={r.id} className={r.isActive ? undefined : "off"}>
                    <MasterRow kind={kind} id={r.id} name={r.name} color={colors?.get(r.id)} />
                    <td className="num">{r._count.issues.toLocaleString()}</td>
                    <td>
                      <form action={toggleMasterActive}>
                        <ProjectField />
                        <input type="hidden" name="kind" value={kind} />
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className={`toggle${r.isActive ? " on" : ""}`} disabled={isLastActive}
                          title={isLastActive ? "마지막 하나는 끌 수 없습니다" : r.isActive ? "그만 쓰기" : "다시 쓰기"}>
                          <span className="knob" />
                        </button>
                      </form>
                    </td>
                    <td className="rowtools">
                      <MoveButtons kind={kind} id={r.id} first={i === 0} last={i === rows.length - 1} />
                      {/* 삭제는 플랫폼만 (A-115) */}
                      {kind === "platform" && (
                        <RowMenu>
                          <DeleteButton kind="platform" id={r.id} name={r.name} used={r._count.issues} lastActive={isLastActive} inMenu />
                        </RowMenu>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </AdminSection>
    </main>
  );
}
