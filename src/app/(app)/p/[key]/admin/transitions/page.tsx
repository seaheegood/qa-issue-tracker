import { ProjectField } from "@/components/ProjectField";

import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";
import { StatusDot } from "@/lib/ui";

import { setTransitionReason, toggleTransition } from "../actions";

export const metadata = { title: "전이 규칙 · IssueTracker" };


/**
 * 상태 전이 규칙 매트릭스 (docs/03 3.2 · docs/13 D-01).
 *
 * 세로가 '지금 상태', 가로가 '갈 수 있는 곳'이다.
 * 체크를 끄면 그 길이 막히고, 이슈 화면의 드롭다운에서 즉시 사라진다.
 *
 * 이 화면을 만든 이유는 규칙이 DB 에만 있으면 아무도 못 보기 때문이다.
 * 되돌릴 조건(docs/13 §7)이 왔을 때 여기서 체크 한 번으로 되돌린다.
 */
export default async function TransitionsPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const [statuses, transitions] = await Promise.all([
    prisma.issueStatus.findMany({
      where: { projectId: project.id, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.statusTransition.findMany({
      where: { projectId: project.id },
      include: { from: true, to: true },
      orderBy: [{ from: { sortOrder: "asc" } }, { to: { sortOrder: "asc" } }],
    }),
  ]);

  // (from,to) → 켜져 있나. 행이 없으면 꺼진 것으로 본다.
  const on = new Map(transitions.map((t) => [`${t.fromStatusId}-${t.toStatusId}`, t.isActive]));
  const isOn = (f: number, t: number) => on.get(`${f}-${t}`) === true;


  // 사유 편집은 **켜진 전이만** 보여준다. 막아 둔 길에 문구를 적게 하면 표가 두 배가 된다.
  const active = transitions.filter((t) => t.isActive);
  const reasonOn = active.filter((t) => t.requireNote).length;

  const openCount = statuses.reduce(
    (n, f) => n + statuses.filter((t) => t.id !== f.id && isOn(f.id, t.id)).length,
    0
  );

  return (
    <main className="admin">
      <section className="adm">
        <header className="adm-head">
          <h2>전이 규칙<span className="adm-n">{openCount}</span></h2>
          <span className="adm-info" title="한 상태에서 나가는 길을 전부 끄면 그 상태의 이슈가 갇힙니다. Closed 로 가는 길은 열어 두는 게 좋습니다.">i</span>
        </header>
        <p className="adm-sub">세로 = 지금 상태 · 가로 = 갈 수 있는 곳 · 끄면 이슈 화면에서 그 상태가 사라집니다</p>

        <div className="tablewrap">
          <table className="admin-table matrix">
            <thead>
              <tr>
                <th className="corner">
                  <span className="mx-from">지금</span>
                  <span className="mx-to">→ 갈 수 있는 곳</span>
                </th>
                {statuses.map((t) => (
                  <th key={t.id} className="mx-head">
                    <span>
                      <StatusDot color={t.color} />
                      {t.name}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {statuses.map((f) => (
                <tr key={f.id}>
                  <th scope="row" className="mx-row">
                    <span className="uname">
                      <StatusDot color={f.color} />
                      {f.name}
                    </span>
                  </th>
                  {statuses.map((t) => {
                    if (f.id === t.id) {
                      return <td key={t.id} className="mx-self" aria-hidden="true" />;
                    }
                    const active = isOn(f.id, t.id);
                    return (
                      <td key={t.id} className="mx-cell">
                        <form action={toggleTransition}>
      <ProjectField />
                          <input type="hidden" name="fromId" value={f.id} />
                          <input type="hidden" name="toId" value={t.id} />
                          <button
                            type="submit"
                            className={`mx-btn${active ? " on" : ""}`}
                            title={
                              active
                                ? `${f.name} → ${t.name} 막기`
                                : `${f.name} → ${t.name} 허용하기`
                            }
                            aria-label={`${f.name}에서 ${t.name}로 ${active ? "막기" : "허용하기"}`}
                          >
                            {active ? "✓" : ""}
                          </button>
                        </form>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </section>

      {/* ── Reason 5종 (docs/13 §5 · D-06) ───────────────────────────
          요구사항서가 *"한 가지만 고른다면 Reason"* 이라고 한 항목이다. */}
      <section className="adm">
        <header className="adm-head">
          <h2>사유가 필요한 전이<span className="adm-n">{reasonOn}</span></h2>
          <span className="adm-info" title="같은 Fixed 라도 어디서 왔느냐에 따라 적을 것이 다릅니다. 안내 문구를 비우면 «확인함» 같은 사유만 들어옵니다.">i</span>
        </header>
        <p className="adm-sub">전이마다 사유 칸 이름과 «무엇을 적나» 안내를 정합니다</p>

        <div className="tablewrap">
          <table className="admin-table reasons">
            <thead>
              <tr>
                <th>전이</th>
                <th>필수</th>
                <th>사유 칸 이름</th>
                <th>무엇을 적나 (안내 문구)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {active.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="uname rs-path">
                      <StatusDot color={t.from.color} />
                      {t.from.name}
                      <span className="rs-arrow">→</span>
                      <StatusDot color={t.to.color} />
                      {t.to.name}
                    </span>
                  </td>
                  {/* 한 행이 폼 하나다. 세 칸을 따로 저장하면 "켰는데 문구가 없는" 중간 상태가 생긴다 */}
                  <td>
                    <input type="hidden" name="id" value={t.id} form={`rs${t.id}`} />
                    <input
                      type="checkbox" name="require" value="1"
                      defaultChecked={t.requireNote} form={`rs${t.id}`}
                      aria-label={`${t.from.name}에서 ${t.to.name}로 갈 때 사유 필수`}
                      suppressHydrationWarning
                    />
                  </td>
                  <td>
                    <input
                      name="label" defaultValue={t.noteLabel ?? ""} maxLength={30}
                      placeholder="예: QA Reason" form={`rs${t.id}`}
                      className="rs-label" suppressHydrationWarning
                    />
                  </td>
                  <td>
                    <input
                      name="hint" defaultValue={t.noteHint ?? ""} maxLength={255}
                      placeholder="예: 확인한 환경·버전과 확인한 케이스를 적습니다."
                      form={`rs${t.id}`} className="rs-hint" suppressHydrationWarning
                    />
                  </td>
                  <td>
                    <form action={setTransitionReason} id={`rs${t.id}`}>
      <ProjectField />
                      <button type="submit" className="btn-ghost sm">저장</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

</section>

    </main>
  );
}
