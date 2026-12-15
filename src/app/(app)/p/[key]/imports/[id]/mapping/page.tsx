import Link from "@/components/Link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/auth";
import { dupKeyOf, splitDuplicates } from "@/lib/dup-key";
import { buildIssue, toMapped, whyCannotCommit, type BuildCtx } from "@/lib/import-build";
import { attachKey, FIELDS, isMasterField, readPlan } from "@/lib/import-map";
import {
  cellsOf, distinctValues, initialStatusOf, loadList, masterChoices,
} from "@/lib/imports";
import { people } from "@/lib/people";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";
import { formatBytes } from "@/lib/format";
import { formatFull, reproLabel } from "@/lib/ui";

import { CommitForm } from "./CommitForm";
import { ImportFiles } from "./ImportFiles";
import { MappingEditor, type EditorColumn } from "./MappingEditor";
import { TargetForm } from "./TargetForm";

export const metadata = { title: "이슈 대량등록 · IssueTracker" };

/** 미리보기로 보여줄 줄 수. 표를 읽는 게 목적이지 전부 보는 게 목적이 아니다. */
const PREVIEW = 8;

/**
 * 이슈 대량등록 — 가져온 원본을 **진짜 이슈로** 만든다 (2026-09-16 · 팀장 지시).
 *
 * 한 화면에 세 걸음을 세로로 둔다. 페이지를 나누지 않은 이유는
 * **셋이 서로를 본다**는 것이다 — 대상 프로젝트가 바뀌면 고를 수 있는 우선순위가
 * 바뀌고, 매핑이 바뀌면 미리보기의 건수가 바뀐다. 화면이 갈라지면
 * *"아까 고른 게 지금 것과 같은가"* 를 사람이 외워야 한다.
 *
 * ★ **원본은 그대로 남는다.** 이슈를 만든 뒤에도 `imported_rows` 는 안 지운다 —
 *   잘못 들어갔을 때 대조할 길이 있어야 한다 (사용자 확정).
 */
export default async function MappingPage({
  params,
}: {
  params: Promise<{ key: string; id: string }>;
}) {
  const user = await requireUser();
  const project = await requireProject(params);
  const { id } = await params;

  const list = await loadList(project.id, Number(id));
  if (!list) notFound();

  // ★ **활성 프로젝트 전부**에서 고른다 (팀장 지시). 파일은 여기서 열었지만
  //   이슈는 저기로 들어가는 일이 실제로 있다.
  const projects = await prisma.project.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true, key: true, name: true, issuePrefix: true,
      rounds: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true },
      },
    },
    orderBy: { id: "asc" },
  });

  const target = projects.find((p) => p.id === list.targetProjectId) ?? null;
  const [masters, status, ppl] = await Promise.all([
    target ? masterChoices(target.id) : Promise.resolve(null),
    target ? initialStatusOf(target.id) : Promise.resolve(null),
    people(),
  ]);

  const rows = await prisma.importedRow.findMany({
    where: { listId: list.id },
    orderBy: { rowNo: "asc" },
    select: { id: true, rowNo: true, cells: true, issueId: true, importError: true },
  });

  // 열마다 **실제로 들어 있는 값**. 이름만 보고는 무엇을 고를지 정할 수 없다 (`IM-26`).
  const values = distinctValues(rows, list.columns);
  const columns: EditorColumn[] = list.columns.map((c, i) => ({
    id: c.id,
    label: c.label,
    sourceHeader: c.sourceHeader,
    sourceIndex: c.sourceIndex,
    isSelected: c.isSelected,
    targetField: c.targetField,
    valueMap: (c.valueMap ?? null) as Record<string, string> | null,
    values: values[i]?.values ?? [],
    tooMany: values[i]?.tooMany ?? false,
  }));

  const plan = readPlan(list.defaults);
  const cols = toMapped(list.columns);
  const blocked = whyCannotCommit(cols, plan, !!target);

  // ── 미리보기. **등록과 같은 함수**를 쓴다 — 여기서 236건이라 했으면 거기서도 236건이다.
  const done = rows.filter((r) => r.issueId !== null).length;
  const todo = rows.filter((r) => r.issueId === null);

  let willCreate = 0;
  let willFail = 0;
  let willDup = 0;
  const preview: { rowNo: number; title: string; cells: string[]; error?: string; attach?: string }[] = [];

  // ── 첨부 (IM-82~IM-87) — 올려 둔 파일과 행이 적은 이름을 **이름으로** 맞춘다
  const staged = await prisma.importedFile.findMany({ where: { listId: list.id }, orderBy: { fileName: "asc" } });
  const stagedNames = new Set(staged.map((f) => attachKey(f.fileName)));
  const wantedNames = new Map<string, string>();   // 열쇠(attachKey) → 처음 적힌 모양

  if (!blocked && target && masters) {
    const ctx: BuildCtx = {
      cols, plan, masters, people: ppl, uploaderId: user.id, now: new Date(),
    };

    const okRows: { rowNo: number; dupKey: string }[] = [];
    for (const r of todo) {
      const built = buildIssue(cellsOf(r.cells), ctx);
      if (built.ok) {
        willCreate++;
        okRows.push({ rowNo: r.rowNo, dupKey: dupKeyOf(built.issue) });
        for (const n of built.issue.attachmentNames) if (!wantedNames.has(attachKey(n))) wantedNames.set(attachKey(n), n);
      } else willFail++;
      if (preview.length < PREVIEW) {
        preview.push(
          built.ok
            ? {
                rowNo: r.rowNo,
                title: built.issue.title,
                cells: [
                  masters.priority.find((m) => m.id === built.issue.priorityId)?.name ?? "—",
                  masters.environment.find((m) => m.id === built.issue.environmentId)?.name ?? "—",
                  masters.system.find((m) => m.id === built.issue.systemId)?.name ?? "—",
                  reproLabel(built.issue.reproPct) ?? "—",
                  ppl.find((p) => p.id === built.issue.reporterId)?.name ?? "—",
                  formatFull(built.issue.reportedAt),
                ],
                attach: built.issue.attachmentNames.length
                  ? (() => {
                      const miss = built.issue.attachmentNames.filter((n) => !stagedNames.has(attachKey(n)));
                      const n = built.issue.attachmentNames.length;
                      return `${n - miss.length}/${n}${miss.length ? ` (${miss.join(", ")} 없음)` : ""}`;
                    })()
                  : "—",
              }
            : { rowNo: r.rowNo, title: "", cells: [], error: built.error },
        );
      }
    }

    // ★ 중복 행 — 등록할 때와 **같은 함수**로 센다 (`IM-74`). 안 그러면 *"5건"* 이라 해 놓고 2건이 만들어진다
    const { dups } = await splitDuplicates(prisma, target.id, target.issuePrefix, okRows);
    willDup = dups.length;
    willCreate -= willDup;
    const dupErr = new Map(dups.map((d) => [d.row.rowNo, d.error]));
    for (const p of preview) {
      const e = dupErr.get(p.rowNo);
      if (e) Object.assign(p, { title: "", cells: [], error: e });
    }
  }

  const failedRows = rows.filter((r) => r.issueId === null && r.importError);

  // ── 단계 표시 (2026-11-17 개편 · IM-89) — 대상 → 칸 잇기 → 첨부 → 등록
  const roundName = target?.rounds.find((r) => r.id === list.targetRoundId)?.name ?? null;
  const mappedFields = new Set(cols.map((c) => c.targetField).filter(Boolean));
  const chips = FIELDS.map((f) => {
    const on = mappedFields.has(f.key)
      || (isMasterField(f.key) && !!plan.defaults[f.key])
      || (f.key === "reproRate" && !!plan.repro);
    return { key: f.key, label: f.label, required: !!f.required, on };
  });
  const missingReq = chips.filter((c) => c.required && !c.on);
  const matchedNames = [...wantedNames.keys()].filter((k) => stagedNames.has(k)).length;
  const allDone = done > 0 && todo.length === 0;
  const steps = [
    { label: "대상", done: !!target, text: target ? `${target.name}${roundName ? ` · ${roundName}` : " · 차수 없음"}` : "프로젝트를 고르세요" },
    { label: "칸 잇기", done: !!target && !blocked, text: !target ? "—" : missingReq.length ? `필수 ${missingReq.length}칸 빠짐` : `${chips.filter((c) => c.on).length}칸 연결` },
    { label: "첨부", done: !!target && !blocked && matchedNames === wantedNames.size, text: wantedNames.size || staged.length ? `${matchedNames}/${wantedNames.size} 짝` : "없음 (선택)" },
    { label: "등록", done: allDone, text: allDone ? `${done.toLocaleString()}건 등록됨` : blocked ? "—" : `${willCreate.toLocaleString()}건 예정` },
  ];
  const cur = steps.findIndex((x) => !x.done);

  return (
    <>
      <PageHeader title="이슈 대량등록" sub={list.sourceFile} />
      <main className="admin">
        <section className="admin-sec imp-reg">
          <p className="backlink">
            <Link href={`/p/${project.key}/imports`}>← 이슈 대량등록</Link>
          </p>
          <div className="imp-reg-head">
            <h2>{list.sourceFile}</h2>
            <span className="imp-dim">{list.sheetName} · {list.rowCount.toLocaleString()}행</span>
            <Link className="imp-dim imp-reg-src" href={`/p/${project.key}/imports/${list.id}`}>원본 보기 ›</Link>
          </div>
          <p className="admin-hint">
            상태는 받지 않습니다 — 만든 이슈는 전부 <b>{status?.name ?? "첫 상태"}</b>로 들어갑니다. 이미 만든 행은 다시 눌러도 건너뜁니다.
          </p>

          {/* ★ 4단계 — 어디까지 왔는지 한 줄로 (IM-89) */}
          <ol className="imp-steps">
            {steps.map((x, i) => (
              <li key={x.label} className={x.done ? "done" : i === cur ? "cur" : undefined}>
                <b>{x.label}</b>
                <span>{x.text}</span>
              </li>
            ))}
          </ol>

          <div className="imp-panel">
            <h4>대상</h4>
            <TargetForm
              projectKey={project.key}
              listId={list.id}
              projects={projects.map((p) => ({ key: p.key, name: p.name, rounds: p.rounds }))}
              targetKey={target?.key ?? ""}
              roundId={list.targetRoundId}
              committedAt={list.committedAt ? formatFull(list.committedAt) : null}
            />
          </div>

          {/* ★ 칸 잇기는 **접힌 요약**이 기본 (IM-89) — 템플릿이면 이미 다 이어져 있다.
              필수가 빠졌으면 펼쳐진 채로 시작한다 */}
          {!target || !masters ? (
            <div className="imp-panel"><h4>칸 잇기</h4><p className="imp-dim">프로젝트를 먼저 고르고 저장하세요 — 고를 수 있는 값이 프로젝트마다 다릅니다.</p></div>
          ) : (
            <details className="imp-panel imp-map-panel" open={!!blocked}>
              <summary>
                <span className="imp-panel-h">
                  <b>칸 잇기</b>
                  <span className="imp-toggle">펼쳐서 바꾸기</span>
                </span>
                <span className="imp-chips">
                  {chips.filter((c) => c.on || c.required).map((c) => (
                    <span key={c.key} className={`imp-chip${c.on ? "" : " miss"}`}>{c.label}{c.required ? " *" : ""}{c.on ? "" : " — 빠짐"}</span>
                  ))}
                </span>
                <span className={blocked ? "imp-bad imp-panel-note" : "imp-dim imp-panel-note"}>
                  {blocked ?? "필수 칸이 모두 이어졌습니다."}
                </span>
              </summary>
              <MappingEditor
                projectKey={project.key}
                listId={list.id}
                columns={columns}
                masters={masters}
                people={ppl.map((p) => ({ id: p.id, name: p.name, loginId: p.loginId }))}
                defaults={plan.defaults}
                repro={plan.repro}
              />
            </details>
          )}

          {target && !blocked && (
            <ImportFiles
              projectKey={project.key}
              listId={list.id}
              mapped={cols.some((c) => c.targetField === "attachments")}
              wanted={wantedNames.size}
              wantedKeys={[...wantedNames.keys()]}
              missing={[...wantedNames].filter(([k]) => !stagedNames.has(k)).map(([, v]) => v)}
              files={staged.map((f) => ({
                id: f.id, name: f.fileName, size: formatBytes(f.sizeBytes),
                used: wantedNames.has(attachKey(f.fileName)),
              }))}
            />
          )}

          {target && !blocked && (
            <div className="imp-panel">
              <h4>미리보기 · 등록</h4>
              <p className="admin-hint">
                지금 등록하면 <b>{willCreate.toLocaleString()}건</b>이 만들어집니다.
                {willFail > 0 && <> <b className="imp-bad">{willFail.toLocaleString()}건</b>은 값을 못 정해 실패합니다.</>}
                {willDup > 0 && <> <b className="imp-bad">{willDup.toLocaleString()}건</b>은 중복이라 빠집니다 — 이미 있는 이슈나 파일 안의 앞 줄과 네 칸이 같습니다.</>}
                {done > 0 && <> 이미 만든 <b>{done.toLocaleString()}건</b>은 건너뜁니다.</>}
              </p>
              {preview.length > 0 && (
                <div className="tablewrap imp-table" style={{ marginTop: 8 }}>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th className="imp-rn">줄</th>
                        <th>이슈타이틀</th>
                        <th>우선순위</th>
                        <th>환경</th>
                        <th>시스템</th>
                        <th>재현율</th>
                        <th>작성자</th>
                        <th>발생일</th>
                        <th>첨부</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((p) => (
                        <tr key={p.rowNo}>
                          <td className="imp-rn">{p.rowNo}</td>
                          {p.error ? (
                            <td colSpan={8} className="imp-bad">{p.error}</td>
                          ) : (
                            <>
                              <td className="imp-cell"><span className="imp-clamp">{p.title}</span></td>
                              {p.cells.map((c, i) => <td key={i}>{c}</td>)}
                              <td className={p.attach?.includes("없음") ? "imp-bad" : undefined}>{p.attach}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <CommitForm
                projectKey={project.key}
                listId={list.id}
                targetKey={target.key}
                willCreate={willCreate}
                willFail={willFail + willDup}
              />
            </div>
          )}

          {failedRows.length > 0 && (
            <div className="imp-fails">
              <h4>지난번에 실패한 행 {failedRows.length.toLocaleString()}개</h4>
              <ul>
                {failedRows.slice(0, 20).map((r) => (
                  <li key={r.id}><b>{r.rowNo}줄</b> — {r.importError}</li>
                ))}
              </ul>
              {failedRows.length > 20 && <p className="imp-dim">…그 밖에 {failedRows.length - 20}개</p>}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
