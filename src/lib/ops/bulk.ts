import "server-only";

import type { Prisma, Project } from "@prisma/client";

import { findMentions, notifyBulkOps, recipients, watchOps } from "@/lib/notify";
import { people } from "@/lib/people";
import type { Actor } from "@/lib/ops/write";
import { prisma } from "@/lib/prisma";
import { revalidateIssue } from "@/lib/revalidate";
import { judgeStatusChange } from "@/lib/status-rules";
import { asksCloseReason, CLOSE_REASON_LABEL } from "@/lib/ui";

/**
 * 일괄 편집 · 일괄 상태의 **핵심** — 웹(서버 액션)과 Claude(MCP)가 같이 부른다 (2026-11-17 · MCP 4단계 · `MC-40`).
 *
 * ★ 서버 액션(`issues/bulk-actions.ts`)에 있던 코드를 **그대로** 옮겼다. 그 파일은 `"use server"` 라
 *   «이 사용자로 실행» 같은 함수를 내보내면 **브라우저가 아무 사용자로나 부를 수 있는 액션**이 된다 —
 *   그래서 핵심은 여기(서버 전용 · 액션 아님)에 둔다.
 * ★ 곁가지로 막은 것: 차수 · 우선순위를 id 로 찾을 때 **이 프로젝트의 것인지** 보지 않았다(웹 `setField` 와 같은 빈틈).
 */
/** 한 번에 바꿀 수 있는 최대 건수 = 한 쪽 (U-06) */
export const BULK_MAX = 100;
const MAX = BULK_MAX;

export type BulkState = { error?: string; done?: string };

export type BulkStatusPlan = {
  error?: string;
  movable?: number[];
  blocked?: { seq: number; reason: string }[];
  same?: number[];
  to?: { id: number; name: string };
  needs?: { note: string | null; fixedVersion: boolean; closeReason: boolean };
};

export type BulkStatusState = { error?: string; done?: string; blocked?: { seq: number; reason: string }[] };

/**
 * 담당자 · 차수 · 우선순위 · 플랫폼 한꺼번에. `raw` 는 id(문자열) · `__none`(비우기) · `""`(안 고름),
 * 플랫폼은 `platformCodes`.
 */
export async function bulkEditOp(
  actor: Actor, project: Project, seqIn: number[], field: string, raw: string, platformCodes: string[],
): Promise<BulkState> {
  const seqs = [...new Set(seqIn.filter((n) => Number.isInteger(n) && n > 0))];
  if (seqs.length === 0) return { error: "먼저 이슈를 고르세요." };
  if (seqs.length > MAX) return { error: `한 번에 ${MAX}건까지 바꿀 수 있습니다.` };

  // ★ 넘어온 번호를 그대로 믿지 않는다. 이 프로젝트의 이슈로 한 번 더 좁힌다.
  //   화면에 없던 번호를 끼워 넣어도 여기서 걸러진다.
  const issues = await prisma.issue.findMany({
    // ⚠️ 숨긴 이슈는 일괄 편집에서도 빠진다 — 화면에 안 보이는 것을 고치면 안 된다
    where: { projectId: project.id, seq: { in: seqs } },
    select: {
      id: true, seq: true, assigneeId: true, roundId: true, priorityId: true,
      platforms: { select: { platform: { select: { code: true } } } },
    },
  });
  if (issues.length === 0) return { error: "고른 이슈를 찾을 수 없습니다." };

  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const changed: { id: number; seq: number }[] = [];
  let label = "";
  let kind: "ASSIGNED" | "STATUS" = "STATUS";
  let extra: number[] = [];

  if (field === "platform") {
    // 플랫폼만 여러 값이다. 고른 것으로 **통째로 갈아끼운다** — 더하기가 아니다.
    const codes = [...new Set(platformCodes)];
    if (codes.length === 0) return { error: "플랫폼을 하나 이상 고르세요." };
    const master = await prisma.platform.findMany({
      where: { projectId: project.id, code: { in: codes }, isActive: true },
    });
    if (master.length !== codes.length) return { error: "플랫폼을 확인하세요." };
    const names = master.map((m) => m.name).join(" · ");
    label = `플랫폼 ${names}`;

    for (const i of issues) {
      const before = i.platforms.map((x) => x.platform.code).sort().join(",");
      if (before === [...codes].sort().join(",")) continue;   // 안 바뀌면 건너뛴다
      changed.push({ id: i.id, seq: i.seq });
      ops.push(
        prisma.issuePlatform.deleteMany({ where: { issueId: i.id } }),
        prisma.issuePlatform.createMany({
          data: master.map((m) => ({ issueId: i.id, platformId: m.id })),
        }),
        prisma.issueHistory.create({
          data: {
            issueId: i.id, field: "platform",
            oldValue: i.platforms.map((x) => x.platform.code).join(" · ") || null,
            newValue: names, changedById: actor.id, changedByRole: actor.role, ...(actor.via ? { source: actor.via } : {}),
          },
        }),
      );
    }
  } else {
    // 담당자·차수·우선순위 — 한 컬럼짜리. setField 와 같은 표를 쓴다.
    const specs = {
      assignee: { column: "assigneeId", cur: (i: (typeof issues)[number]) => i.assigneeId, nullable: true },
      round:    { column: "roundId",    cur: (i: (typeof issues)[number]) => i.roundId,    nullable: true },
      priority: { column: "priorityId", cur: (i: (typeof issues)[number]) => i.priorityId, nullable: false },
    } as const;
    const spec = specs[field as keyof typeof specs];
    if (!spec) return { error: "바꿀 항목을 고르세요." };

    // ★ 빈 문자열은 "아직 안 골랐다" 이고, `__none` 이 "일부러 비운다" 이다.
    //   둘을 같은 값으로 두면 아무것도 안 고르고 누른 사람이 12건을 통째로 비운다.
    if (raw === "") return { error: "바꿀 값을 고르세요." };
    const id = raw === "__none" ? null : Number(raw);
    if (id === null && !spec.nullable) return { error: "이 항목은 비울 수 없습니다." };
    if (id !== null && !Number.isInteger(id)) return { error: "값을 확인하세요." };

    // 표시용 이름. 이력에는 id 가 아니라 이름을 남긴다 (마스터가 바뀌어도 읽히게).
    let name: string | null = "미지정";
    if (id !== null) {
      if (field === "assignee") {
        // ★ **활성 계정만** 담당자가 된다 (2026-09-11 — 멤버 폐지).
        //   예전엔 멤버인지로 걸렀는데 그 표가 없어졌다. 퇴사자·봇 계정이
        //   폼으로 들어오는 것을 여기서 막는다.
        name = (await prisma.user.findFirst({ where: { id, isActive: true } }))?.name ?? null;
        kind = "ASSIGNED";
        extra = [id];
      } else if (field === "round") {
        name = (await prisma.round.findFirst({ where: { id, projectId: project.id } }))?.name ?? null;
      } else {
        name = (await prisma.priority.findFirst({ where: { id, projectId: project.id } }))?.name ?? null;
      }
      if (!name) return { error: "고른 값을 찾을 수 없습니다." };
    } else if (field === "round") {
      name = "미분류";
    }
    const FIELD_LABEL: Record<string, string> = {
      assignee: "담당자", round: "차수", priority: "우선순위",
    };
    label = `${FIELD_LABEL[field]} ${name}`;

    for (const i of issues) {
      if (spec.cur(i) === id) continue;                      // 안 바뀌면 건너뛴다
      changed.push({ id: i.id, seq: i.seq });
      ops.push(
        prisma.issue.update({ where: { id: i.id }, data: { [spec.column]: id } }),
        prisma.issueHistory.create({
          data: {
            issueId: i.id, field,
            oldValue: null,          // 일괄에서는 '무엇이 되었나' 만 남긴다
            newValue: name,
            changedById: actor.id, changedByRole: actor.role, ...(actor.via ? { source: actor.via } : {}),
          },
        }),
      );
      // 담당이 된 사람은 그 이슈를 지켜보게 된다 (5번과 같은 규칙)
      if (field === "assignee" && id !== null) ops.push(...watchOps(i.id, [id]));
    }
  }

  if (changed.length === 0) {
    return { done: "이미 그 값이라 바뀐 게 없습니다." };
  }

  // ── ★ 알림은 **받는 사람마다 한 통**으로 묶는다.
  //   건마다 보내면 벨에 같은 말이 12줄로 쌓이고, 그때부터 아무도 안 읽는다.
  const to = [...new Set(
    (await Promise.all(changed.map((c) => recipients(c.id, actor.id, extra)))).flat(),
  )];
  ops.push(
    ...notifyBulkOps({
      issueId: changed[0].id,
      actorId: actor.id,
      kind,
      title: `${label} — ${changed.length}건 일괄 변경`,
      seqs: changed.map((c) => c.seq),
      projectKey: project.key,
      to,
    }),
  );

  // 절반만 바뀌는 상태를 만들지 않는다.
  await prisma.$transaction(ops);

  revalidateIssue(project.key);
  for (const c of changed) revalidateIssue(project.key, c.seq);
  const skipped = issues.length - changed.length;
  return {
    done: `${changed.length}건을 바꿨습니다.` + (skipped > 0 ? ` (${skipped}건은 이미 같은 값)` : ""),
  };
}

async function loadBulkStatus(project: Project, seqIn: number[], statusId: number) {
  const seqs = [...new Set(seqIn.filter((n) => Number.isInteger(n) && n > 0))];
  if (seqs.length === 0) return { error: "먼저 이슈를 고르세요." } as const;
  if (seqs.length > MAX) return { error: `한 번에 ${MAX}건까지 바꿀 수 있습니다.` } as const;
  const to = Number.isInteger(statusId)
    ? await prisma.issueStatus.findFirst({ where: { id: statusId, projectId: project.id } })
    : null;
  if (!to) return { error: "바꿀 상태를 고르세요." } as const;
  if (!to.isActive) return { error: `'${to.name}' 는 더 이상 쓰지 않는 상태입니다.` } as const;

  const [issues, statuses, transitions] = await Promise.all([
    prisma.issue.findMany({
      where: { projectId: project.id, seq: { in: seqs } },
      select: { id: true, seq: true, statusId: true, fixedVersion: true, resolvedAt: true },
      orderBy: { seq: "desc" },
    }),
    prisma.issueStatus.findMany({ where: { projectId: project.id } }),
    prisma.statusTransition.findMany({
      where: { projectId: project.id, toStatusId: to.id },
      select: { fromStatusId: true, isActive: true, requireNote: true, noteLabel: true },
    }),
  ]);
  if (issues.length === 0) return { error: "고른 이슈를 찾을 수 없습니다." } as const;
  const statusOf = new Map(statuses.map((s) => [s.id, s]));
  const transOf = new Map(transitions.map((t) => [t.fromStatusId, t]));
  return { project, to, issues, statusOf, transOf };
}

/** 미리보기 — 무엇이 바뀌고 무엇이 막히는지, 무엇을 받아야 하는지 (아무것도 안 바꾼다) */
export async function previewBulkStatusOp(project: Project, seqs: number[], statusId: number): Promise<BulkStatusPlan> {
  const L = await loadBulkStatus(project, seqs, statusId);
  if ("error" in L) return { error: L.error };
  const { to, issues, statusOf, transOf } = L;
  const movable: number[] = [], same: number[] = [];
  const blocked: { seq: number; reason: string }[] = [];
  const notes = new Set<string>();
  let fixedVersion = false;
  for (const i of issues) {
    if (i.statusId === to.id) { same.push(i.seq); continue; }
    const t = transOf.get(i.statusId);
    if (!t?.isActive) {
      blocked.push({ seq: i.seq, reason: `${statusOf.get(i.statusId)?.name ?? "?"} 에서는 못 갑니다 (전이 규칙)` });
      continue;
    }
    movable.push(i.seq);
    if (t.requireNote) notes.add(t.noteLabel ?? "사유");
    if (to.code === "FIXED" && to.category === "RESOLVED" && !i.fixedVersion) fixedVersion = true;
  }
  return {
    movable, blocked, same, to: { id: to.id, name: to.name },
    needs: { note: notes.size ? [...notes].join(" · ") : null, fixedVersion, closeReason: asksCloseReason(to) },
  };
}

/** 저장 — 다시 판정하고(그사이 바뀌었을 수 있다) 되는 것만 한 트랜잭션에서 바꾼다 */
export async function bulkStatusOp(
  actor: Actor, project: Project, seqs: number[], statusId: number,
  raw: { note?: string; closeReason?: string; fixedVersion?: string },
): Promise<BulkStatusState> {
  const L = await loadBulkStatus(project, seqs, statusId);
  if ("error" in L) return { error: L.error };
  const { to, issues, statusOf, transOf } = L;
  const input = {
    note: (raw.note ?? "").trim(),
    closeReason: (raw.closeReason ?? "").trim(),
    fixedVersion: (raw.fixedVersion ?? "").trim().slice(0, 50),
  };
  if (input.closeReason === "DUPLICATE") return { error: "‘중복’ 은 이슈마다 원본이 달라 한 건씩 닫아 주세요." };

  const now = new Date();
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const changed: { id: number; seq: number }[] = [];
  const blocked: { seq: number; reason: string }[] = [];
  let skipped = 0;
  for (const i of issues) {
    if (i.statusId === to.id) { skipped++; continue; }
    const from = statusOf.get(i.statusId) ?? null;
    const v = judgeStatusChange({
      from, to, transition: transOf.get(i.statusId) ?? null,
      currentFixedVersion: i.fixedVersion, input,
    });
    if (!v.ok) { blocked.push({ seq: i.seq, reason: v.error }); continue; }
    changed.push({ id: i.id, seq: i.seq });
    ops.push(
      ...watchOps(i.id, [actor.id]),
      prisma.issue.update({
        where: { id: i.id },
        data: {
          statusId: to.id,
          statusChangedAt: now,
          closeReason: to.category === "CLOSED" ? v.close : null,
          ...(v.nextFixedVersion !== undefined ? { fixedVersion: v.nextFixedVersion } : {}),
          ...(to.category === "RESOLVED" && !i.resolvedAt ? { resolvedAt: now } : {}),
          ...(to.code === "ANSWERED" ? { answeredById: actor.id, answeredByRole: actor.role, answeredAt: now } : {}),
        },
      }),
      prisma.issueHistory.create({
        data: {
          issueId: i.id, field: "status",
          oldValue: from?.name ?? null,
          newValue: v.close ? `${to.name} (${CLOSE_REASON_LABEL[v.close]})` : to.name,
          changedById: actor.id, changedByRole: actor.role, ...(actor.via ? { source: actor.via } : {}),
          note: input.note || null, changedAt: now,
        },
      }),
    );
  }

  if (changed.length === 0) {
    return blocked.length
      ? { error: "바꿀 수 있는 이슈가 없습니다.", blocked }
      : { done: "이미 그 상태라 바뀐 게 없습니다." };
  }

  // ★ 사유의 `@이름` (D-136-2) — 사람마다 **한 통**(누르면 바뀐 N건). 불린 사람은 «상태» 대신 «멘션» 만
  const mentioned = input.note ? findMentions(input.note, await people()).filter((id) => id !== actor.id) : [];
  for (const c of changed) ops.push(...watchOps(c.id, mentioned));
  const to_ = [...new Set((await Promise.all(changed.map((c) => recipients(c.id, actor.id)))).flat())]
    .filter((id) => !mentioned.includes(id));
  ops.push(...notifyBulkOps({
    issueId: changed[0].id, actorId: actor.id,
    kind: to.category === "CLOSED" ? "CLOSED" : "STATUS",
    title: `상태 ${to.name} — ${changed.length}건 일괄 변경`,
    seqs: changed.map((c) => c.seq), projectKey: project.key, to: to_,
  }), ...notifyBulkOps({
    issueId: changed[0].id, actorId: actor.id, kind: "MENTION",
    title: `상태 ${to.name} 일괄 변경 사유에서 이름을 불렀습니다 — ${changed.length}건`,
    seqs: changed.map((c) => c.seq), projectKey: project.key, to: mentioned,
  }));
  await prisma.$transaction(ops);

  revalidateIssue(project.key);
  for (const c of changed) revalidateIssue(project.key, c.seq);
  return {
    done: `${changed.length}건을 ${to.name} 로 바꿨습니다.`
      + (skipped ? ` (${skipped}건은 이미 ${to.name})` : "")
      + (blocked.length ? ` · ${blocked.length}건은 못 바꿨습니다` : ""),
    blocked,
  };
}
