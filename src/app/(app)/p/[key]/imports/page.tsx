import Link from "@/components/Link";
import { formatFull } from "@/lib/ui";

import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";


export const metadata = { title: "이슈 대량등록 · IssueTracker" };

// 날짜 포맷은 `@/lib/ui` 한 곳에서만 만든다 (C-40) — 여기 있던 같은 구현을 지웠다
const when = (d: Date) => formatFull(d);

/**
 * 이슈 대량등록 — 올려 둔 원본 목록들.
 *
 * ★ **원본은 원본대로 남는다.** 이슈를 만든 뒤에도 이 표는 그대로다 —
 *   잘못 들어갔을 때 대조할 길이 있어야 한다 (사용자 확정).
 *   그래서 `등록` 칸은 *"몇 행에서 몇 건이 이슈가 됐나"* 를 말한다.
 */
export default async function ImportsPage({ params }: { params: Promise<{ key: string }> }) {
  await requireUser();
  const project = await requireProject(params);

  const lists = await prisma.importedList.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    include: {
      createdBy: { select: { name: true } },
      _count: {
        select: {
          columns: true,
          // ★ 이미 이슈가 된 행. `imported_rows.issue_id` 가 정본이라
          //   `committed_at` 만 보고 "다 됐다"고 말하지 않는다 — 일부만 됐을 수 있다.
          rows: { where: { issueId: { not: null } } },
        },
      },
      columns: { where: { isSelected: true }, select: { id: true } },
    },
  });

  // ★ `target_project_id` · `target_round_id` 는 **FK 관계가 아니라 그냥 숫자 칸**이다
  //   (`prisma/schema.prisma`). 그래서 `include` 로 못 딸려 온다 — 한 번에 읽어 이름만 붙인다.
  const ids = [...new Set(lists.map((l) => l.targetProjectId).filter((v): v is number => !!v))];
  const roundIds = [...new Set(lists.map((l) => l.targetRoundId).filter((v): v is number => !!v))];
  const [targets, rounds] = await Promise.all([
    ids.length
      ? prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    roundIds.length
      ? prisma.round.findMany({ where: { id: { in: roundIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const targetName = new Map(targets.map((t) => [t.id, t.name]));
  const roundName = new Map(rounds.map((r) => [r.id, r.name]));

  return (
    <>
      <PageHeader title="이슈 대량등록" sub={`${lists.length}개`} />
      <main className="admin">
        <section className="admin-sec">
          {/* ★ 버튼 둘을 원래 자리(제목 오른쪽)에 나란히 (2026-11-17 · 사용자 지시 · IM-88 정정) —
              템플릿 다운로드 = 흰 버튼, 등록하기 = 채운 강조 버튼 */}
          <div className="imp-head">
            <h2>올려 둔 목록 {lists.length}개</h2>
            <span className="imp-head-btns">
              <a className="btn-ghost imp-btn" href={`/api/imports/template?p=${project.key}`}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" /></svg>
                템플릿 다운로드
              </a>
              <Link className="btn-primary imp-btn" href={`/p/${project.key}/imports/new`}>＋ 등록하기</Link>
            </span>
          </div>
          <p className="admin-hint">엑셀로 이슈를 한꺼번에 만듭니다. 템플릿의 진한 칸(필수 8칸)만 채우면 됩니다.</p>

          {lists.length === 0 && (
            <p className="empty">아직 올린 목록이 없습니다. <b>템플릿 다운로드</b> 로 양식을 받아 채운 뒤 <b>등록하기</b> 를 누르세요.</p>
          )}

          {lists.length > 0 && (
            <div className="tablewrap" style={{ marginTop: 6 }}>
              <table className="admin-table imp-lists">
                <thead>
                  <tr>
                    <th>올려 둔 목록</th>
                    <th style={{ width: 300 }}>결과</th>
                    <th style={{ width: 190 }}>올린 사람 · 날짜</th>
                    <th style={{ width: 140 }} />
                  </tr>
                </thead>
                <tbody>
                  {lists.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <Link className="link" href={`/p/${project.key}/imports/${l.id}/mapping`}><b>{l.sourceFile}</b></Link>
                        <span className="imp-dim"> · {l.sheetName} · {l.rowCount.toLocaleString()}행</span>
                      </td>
                      <td className="imp-src">
                        {l._count.rows > 0 ? (
                          <span className={l._count.rows < l.rowCount ? "imp-warn" : "imp-ok"}>
                            {l._count.rows < l.rowCount
                              ? `${l.rowCount.toLocaleString()}행 중 ${l._count.rows.toLocaleString()}건 등록`
                              : `${l._count.rows.toLocaleString()}건 등록`}
                            {l.targetProjectId && targetName.has(l.targetProjectId) && (
                              <span className="imp-dim">
                                {" "}→ {targetName.get(l.targetProjectId)}
                                {l.targetRoundId && roundName.has(l.targetRoundId) ? ` · ${roundName.get(l.targetRoundId)}` : ""}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="imp-dim">아직 등록 안 함</span>
                        )}
                      </td>
                      <td className="imp-dim">{l.createdBy.name} · {when(l.createdAt)}</td>
                      <td className="imp-row-links">
                        <Link href={`/p/${project.key}/imports/${l.id}/mapping`}>{l._count.rows > 0 ? "열기" : "등록하기"} ›</Link>
                        {/* 원본 표 보기 · 열 설정 · 원본 엑셀 내보내기는 여기 (IM-18 · IM-24) */}
                        <Link className="imp-dim" href={`/p/${project.key}/imports/${l.id}`}>원본</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
