import "server-only";
import { createHash } from "node:crypto";

import type { Prisma, Project } from "@prisma/client";
import { revalidatePath } from "next/cache";

import type { SessionUser } from "@/lib/auth";
import { dupKeyOf, dupMessage, findDuplicate, type DupHit } from "@/lib/dup-key";
import { changed, type HistoryField, historyRow, rows } from "@/lib/history";
import { ISSUE_TEXT_FIELDS, normalizeIssueText, type IssueText } from "@/lib/issue-text";
import { sendIssueToJira } from "@/lib/jira-send";
import { notifyOps, recipients, watchOps } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import { revalidateIssue } from "@/lib/revalidate";
import { saveFile } from "@/lib/storage";
import { parseReproPct, reproLabel } from "@/lib/ui";

/**
 * 쓰기의 **핵심** — 웹(서버 액션)과 Claude(MCP)가 같이 부른다 (2026-11-17 · MCP 2단계 · `MC-20`~`MC-25`).
 *
 * ★ 여기에는 FormData · redirect · 쿠키가 없다. 바깥 껍질(서버 액션 · MCP 도구)이 값을 읽어 넘기고,
 *   결과를 자기 방식으로 돌려준다. **규칙은 이 파일 한 벌** — 갈라 두면 MCP 로 필수값 · 중복 검사를 건너뛰는 길이 생긴다.
 * ★ `actor.via === "mcp"` 면 이력에 `source=mcp` 가 남는다(`MC-20` · 화면 표시는 뺐다 `MC-20-1`).
 * ★ 마스터 값(우선순위 · 환경 · 시스템 · 차수 · 플랫폼)은 **코드 또는 이름**으로 받고, **이 프로젝트 안에서만** 찾는다.
 *   (예전 `setField` 는 id 를 프로젝트 확인 없이 받아 — 다른 프로젝트의 값이 들어갈 수 있었다. 같이 막았다)
 */
export type Actor = Pick<SessionUser, "id" | "role"> & { via?: "mcp" };

const clip = (v: unknown, max: number) => {
  const s = String(v ?? "").trim().slice(0, max);
  return s || null;
};

/** 코드 또는 이름 — 이 프로젝트 안에서 */
const codeOrName = (projectId: number, v: string) => ({ projectId, OR: [{ code: v }, { name: v }] });

// ═══════════════════════════════════════════════════════════
// 등록
// ═══════════════════════════════════════════════════════════

export type CreateInput = {
  title?: unknown; content?: unknown; precondition?: unknown; testPath?: unknown; expected?: unknown;
  foundVersion?: unknown; screen?: unknown; externalRef?: unknown;
  repro?: unknown;
  priority?: string; environment?: string; system?: string; round?: string;
  platforms?: string[];
  assigneeId?: number | null;
};

export type CreateResult =
  | { ok: true; seq: number; id: number; jira: string }
  | { ok: false; error: string; dup?: DupHit };

/**
 * 이슈 등록 — 필수 8칸 · 중복 차단 · 채번 · 구독/알림 · 첨부 · 지라 자동 전송.
 * 첨부(`files`)는 부르는 쪽이 **미리 검사한** 것만 넘긴다(`pickFiles`).
 */
export async function createIssueOp(actor: Actor, project: Project, input: CreateInput, files: File[] = []): Promise<CreateResult> {
  const fail = (error: string): CreateResult => ({ ok: false, error });

  // ★ **제목이 1번이다** (2026-09-16). 목록·알림·엑셀이 이 한 줄로 이슈를 부른다.
  const title = clip(input.title, 200);
  if (!title) return fail("이슈타이틀을 입력하세요. 목록에서 이 이슈를 부르는 이름입니다.");
  const content = clip(input.content, 5000);
  if (!content) return fail("문제 현상을 입력하세요.");
  const testPath = clip(input.testPath, 2000);
  if (!testPath) return fail("Test Action 을 적어주세요. 메뉴 진입부터 적으면 개발이 그대로 따라할 수 있습니다.");
  // ★ Precondition 은 선택이다 (2026-10-20 · N-01-5)
  const precondition = clip(input.precondition, 2000);
  const expected = clip(input.expected, 3000);
  if (!expected) return fail("기대 결과를 적어주세요.");
  // ★ 검출 버전은 선택이다 (N-01-6)
  const foundVersion = clip(input.foundVersion, 50);

  // 재현율(%) — 필수 · 기본값 없음 (FB-008 · N-59 · U-05 와 같은 이유)
  const reproPct = parseReproPct(String(input.repro ?? ""));
  if (!reproPct) return fail("재현율을 1~100 사이 숫자(%)로 적어주세요. 개발이 재현을 몇 번 시도해야 하는지가 여기서 갈립니다.");

  const roundCode = String(input.round ?? "").trim();
  const systemCode = String(input.system ?? "").trim();
  // ★ `사용`을 끈 값으로는 새 이슈를 만들 수 없다 (A-70)
  const [priority, environment, system, initialStatus, round] = await Promise.all([
    prisma.priority.findFirst({ where: { ...codeOrName(project.id, String(input.priority ?? "")), isActive: true } }),
    prisma.environment.findFirst({ where: { ...codeOrName(project.id, String(input.environment ?? "")), isActive: true } }),
    systemCode ? prisma.system.findFirst({ where: { ...codeOrName(project.id, systemCode), isActive: true } }) : Promise.resolve(null),
    prisma.issueStatus.findFirst({ where: { projectId: project.id, isInitial: true } }),
    roundCode ? prisma.round.findFirst({ where: { ...codeOrName(project.id, roundCode), isActive: true } }) : Promise.resolve(null),
  ]);
  if (!priority || !environment) return fail("우선순위·환경을 확인하세요.");
  if (systemCode && !system) return fail("시스템을 다시 골라주세요.");
  if (!initialStatus) return fail("초기 상태가 설정되어 있지 않습니다.");
  if (roundCode && !round) return fail("차수를 다시 골라주세요.");

  const platformCodes = (input.platforms ?? []).map(String).map((x) => x.trim()).filter(Boolean);
  const platforms = platformCodes.length
    ? await prisma.platform.findMany({
        where: { projectId: project.id, isActive: true, OR: [{ code: { in: platformCodes } }, { name: { in: platformCodes } }] },
        select: { id: true },
      })
    : [];
  if (platformCodes.length !== platforms.length) return fail("플랫폼을 확인하세요.");
  if (platforms.length === 0) return fail("재현된 플랫폼을 최소 하나 골라주세요.");

  // 담당자 — 선택. **활성 계정만** (2026-09-11 — 멤버 폐지)
  const assigneeId = input.assigneeId ?? null;
  if (assigneeId !== null) {
    const ok = await prisma.user.findFirst({ where: { id: assigneeId, isActive: true }, select: { id: true } });
    if (!ok) return fail("담당자를 다시 골라주세요.");
  }

  const now = new Date();
  const dupKey = dupKeyOf({ title, precondition, testPath, expected });

  // 채번 — 프로젝트 행을 잠그고 올린다. 중복은 **이 잠금 안에서** 본다 (N-78 · N-80)
  const created = await prisma.$transaction(async (tx) => {
    const r = await tx.$queryRaw<{ next: bigint | number }[]>`
      SELECT issue_seq + 1 AS next FROM projects WHERE id = ${project.id} FOR UPDATE
    `;
    const dup = await findDuplicate(tx, project.id, dupKey);
    if (dup) return { dup };
    const next = Number(r[0].next);
    await tx.project.update({ where: { id: project.id }, data: { issueSeq: next } });
    return tx.issue.create({
      data: {
        projectId: project.id, seq: next,
        priorityId: priority.id, environmentId: environment.id, systemId: system?.id ?? null,
        legacyScreenName: clip(input.screen, 200),
        title, precondition, testPath, content, expected, dupKey,
        externalRef: clip(input.externalRef, 50),
        reproPct, roundId: round?.id ?? null, foundVersion,
        platforms: { create: platforms.map((pf) => ({ platformId: pf.id })) },
        reporterId: actor.id, reportedAt: now,
        statusId: initialStatus.id, assigneeId, statusChangedAt: now,
      },
      select: { id: true, seq: true },
    });
  });
  if ("dup" in created) return { ok: false, error: dupMessage(project.issuePrefix, created.dup), dup: created.dup };

  // 구독과 알림 — 작성자 · 담당자가 지켜본다. 작성자에게는 알림이 안 간다
  await prisma.$transaction([
    ...watchOps(created.id, [actor.id, assigneeId]),
    ...notifyOps({
      issueId: created.id, actorId: actor.id, kind: "ASSIGNED",
      title: "새 이슈의 담당자가 되었습니다",
      to: assigneeId && assigneeId !== actor.id ? [assigneeId] : [],
    }),
  ]);

  // 등록과 함께 올린 첨부 — 처음부터 있던 것이라 이력은 안 남긴다
  for (const f of files) {
    const storedPath = await saveFile(project.key, f);
    await prisma.attachment.create({
      data: {
        issueId: created.id, fileName: f.name.slice(0, 255), storedPath,
        mimeType: f.type, sizeBytes: f.size, uploadedById: actor.id,
      },
    });
  }
  revalidatePath(`/p/${project.key}/issues`);

  // ★★ 등록하면 지라 티켓도 (J-36) — 연동이 꺼졌거나 작성자가 지라를 안 이었으면 조용히 건너뛴다
  let jira = "";
  const jiraCfg = await prisma.jiraSetting.findUnique({ where: { projectId: project.id }, select: { isActive: true } });
  const hasCred = jiraCfg?.isActive ? await prisma.userJiraCredential.count({ where: { userId: actor.id } }) : 0;
  if (hasCred) {
    const r = await sendIssueToJira(project, created.seq, { id: actor.id, role: actor.role })
      .catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    jira = r.ok ? `ok:${r.key}${r.note ? ` · ${r.note}` : ""}` : `fail:${r.error}`;
  }
  return { ok: true, seq: created.seq, id: created.id, jira };
}

// ═══════════════════════════════════════════════════════════
// 본문 (긴 글 · 화면명 · QAI# · 버전)
// ═══════════════════════════════════════════════════════════

/** 본문의 판본 — 아홉 칸을 다듬은 값의 지문. MCP 는 읽을 때 받고 고칠 때 돌려준다 (`MC-22`) */
export function textVersion(t: IssueText) {
  const h = createHash("sha256");
  for (const f of ISSUE_TEXT_FIELDS) h.update(`${f.key}\u0000${t[f.key] ?? ""}\u0001`);
  return h.digest("hex").slice(0, 16);
}

/** DB 의 지금 본문 — 화면과 같은 함수로 다듬는다 */
export function currentText(issue: {
  title: string | null; content: string | null; precondition: string | null; testPath: string | null; expected: string | null;
  legacyScreenName: string | null; externalRef: string | null; foundVersion: string | null; fixedVersion: string | null;
}): IssueText {
  return normalizeIssueText(issue);
}

const DUP_FIELDS = new Set<string>(["title", "precondition", "testPath", "expected"]);

/**
 * 본문 저장 — `mine`(고친 뒤) · `base`(고치기 시작할 때) 로 **바뀐 칸만** 쓴다 (`D-127`).
 * 잠근 행과 견줘서 그 사이 남이 고친 칸이 겹치면 **전부 거절**한다 (`D-128`).
 */
export async function applyIssueTextOp(
  actor: Actor, project: Project, issueId: number, seq: number, mine: IssueText, base: IssueText,
): Promise<{ ok: true; changed: number } | { ok: false; error: string; clash?: string[] }> {
  const touched = ISSUE_TEXT_FIELDS.filter((f) => mine[f.key] !== base[f.key]);
  if (touched.length === 0) return { ok: true, changed: 0 };
  // ★ 제목은 비울 수 없다 — 비면 목록에서 그 이슈를 부를 이름이 없어진다
  const title = mine.title;
  if (!title) return { ok: false, error: "이슈타이틀은 비울 수 없습니다." };

  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{
      title: string | null; content: string | null; precondition: string | null; test_path: string | null;
      expected: string | null; legacy_screen_name: string | null;
      external_ref: string | null; found_version: string | null; fixed_version: string | null;
    }[]>`
      SELECT title, content, precondition, test_path, expected, legacy_screen_name,
             external_ref, found_version, fixed_version
        FROM issues WHERE id = ${issueId} FOR UPDATE
    `;
    const row = locked[0];
    if (!row) return { clash: ["?"] };
    const now = normalizeIssueText({
      title: row.title, content: row.content, precondition: row.precondition, testPath: row.test_path, expected: row.expected,
      legacyScreenName: row.legacy_screen_name, externalRef: row.external_ref,
      foundVersion: row.found_version, fixedVersion: row.fixed_version,
    });
    const todo = touched.filter((f) => mine[f.key] !== now[f.key]);
    const clashed = todo.filter((f) => now[f.key] !== base[f.key]);
    if (clashed.length > 0) return { clash: clashed.map((f) => f.label) };
    if (todo.length === 0) return { changed: 0 };

    const data: Prisma.IssueUncheckedUpdateInput = {};
    for (const f of todo) {
      if (f.key === "title") data.title = title;
      else data[f.key] = mine[f.key];
    }
    // ★ 중복 지문을 다시 만든다 (N-84) — 네 칸 중 하나라도 바뀌었으면
    if (todo.some((f) => DUP_FIELDS.has(f.key))) {
      const after = (k: "title" | "precondition" | "testPath" | "expected") =>
        todo.some((f) => f.key === k) ? mine[k] : now[k];
      data.dupKey = dupKeyOf({
        title: after("title"), precondition: after("precondition"),
        testPath: after("testPath"), expected: after("expected"),
      });
    }
    // ★★ 긴 글도 전문을 남긴다 (2026-09-17)
    const histRows = rows(todo.map((f) => changed(issueId, f.history as HistoryField, now[f.key], mine[f.key], actor)));
    await tx.issue.update({ where: { id: issueId }, data });
    if (histRows.length > 0) await tx.issueHistory.createMany({ data: histRows });
    return { changed: todo.length };
  });

  // 거절해도 화면은 다시 그린다 — 무엇으로 바뀌었는지 보여 줘야 고를 수 있다 (D-129)
  revalidateIssue(project.key, seq);
  if (result.clash) {
    return {
      ok: false, clash: result.clash,
      error: `그 사이 다른 사람이 ${result.clash.map((l) => `«${l}»`).join(" · ")} 을(를) 고쳤습니다. 저장하지 않았습니다.`,
    };
  }
  return { ok: true, changed: result.changed ?? 0 };
}

// ═══════════════════════════════════════════════════════════
// 속성 한 칸 (담당자 · 우선순위 · 환경 · 시스템 · 차수 · 재현율)
// ═══════════════════════════════════════════════════════════

export const FIELD_KEYS = ["assignee", "priority", "environment", "system", "round", "repro"] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];
type Value = number | null;

/**
 * 한 칸 바꾸기. `value` 는 **이미 풀린 값** — 사람 · 마스터는 id(비우기는 null), 재현율은 1~100.
 * ★ 마스터는 **이 프로젝트의 것**인지 본다 · 담당자는 활성 계정만 · 꺼진 값도 받는다(A-71 — 이미 그 값인 이슈를 지키려고).
 */
export async function setFieldOp(
  actor: Actor, project: Project,
  issue: { id: number; seq: number; assigneeId: number | null; priorityId: number; environmentId: number; systemId: number | null; roundId: number | null; reproPct: number | null },
  field: FieldKey, value: Value,
): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const pid = project.id;
  type Spec = { current: Value; nullable: boolean; data: (v: Value) => Prisma.IssueUncheckedUpdateInput; name: (v: Value) => Promise<string | null> };
  const specs: Record<FieldKey, Spec> = {
    assignee: {
      current: issue.assigneeId, nullable: true, data: (v) => ({ assigneeId: v }),
      name: async (v) => (v ? (await prisma.user.findFirst({ where: { id: v, isActive: true } }))?.name ?? null : "미지정"),
    },
    priority: {
      current: issue.priorityId, nullable: false, data: (v) => ({ priorityId: v! }),
      name: async (v) => (v ? (await prisma.priority.findFirst({ where: { id: v, projectId: pid } }))?.name ?? null : null),
    },
    environment: {
      current: issue.environmentId, nullable: false, data: (v) => ({ environmentId: v! }),
      name: async (v) => (v ? (await prisma.environment.findFirst({ where: { id: v, projectId: pid } }))?.name ?? null : null),
    },
    system: {
      current: issue.systemId, nullable: true, data: (v) => ({ systemId: v }),
      name: async (v) => (v ? (await prisma.system.findFirst({ where: { id: v, projectId: pid } }))?.name ?? null : "없음"),
    },
    round: {
      current: issue.roundId, nullable: true, data: (v) => ({ roundId: v }),
      name: async (v) => (v ? (await prisma.round.findFirst({ where: { id: v, projectId: pid } }))?.name ?? null : "미분류"),
    },
    // 재현율 — 비울 수 없다(한 번 적은 값을 지우는 건 정보를 없애는 일)
    repro: {
      current: issue.reproPct, nullable: false, data: (v) => ({ reproPct: v! }),
      name: async (v) => reproLabel(v),
    },
  };
  const spec = specs[field];
  if (!spec) return { ok: false, error: "고칠 수 없는 항목입니다." };
  if (spec.current === value) return { ok: true, changed: false };
  if (!spec.nullable && value === null) return { ok: false, error: "이 항목은 비울 수 없습니다." };

  const [oldName, newName] = await Promise.all([spec.name(spec.current), spec.name(value)]);
  if (value !== null && newName === null) return { ok: false, error: "고른 값을 찾을 수 없습니다. 다시 골라주세요." };

  // 담당 배정만 알림 — 새 담당자에게는 구독과 무관하게 간다
  const newAssigneeId = field === "assignee" ? value : null;
  const assignNotifs = newAssigneeId !== null
    ? notifyOps({
        issueId: issue.id, actorId: actor.id, kind: "ASSIGNED",
        title: `담당자 ${newName ?? "?"}`,
        to: await recipients(issue.id, actor.id, [newAssigneeId]),
      })
    : [];

  await prisma.$transaction([
    ...assignNotifs,
    ...(field === "assignee" ? watchOps(issue.id, [newAssigneeId]) : []),
    prisma.issue.update({ where: { id: issue.id }, data: spec.data(value) }),
    prisma.issueHistory.create({ data: historyRow(issue.id, field as HistoryField, oldName, newName, actor) }),
  ]);
  revalidateIssue(project.key, issue.seq);
  return { ok: true, changed: true };
}

/**
 * 플랫폼 (N:M) — 고른 것으로 **통째로** 바꾼다. 켜진 것 + 이 이슈가 이미 물고 있는 것만 받는다(A-73).
 * `codes` 는 코드 또는 이름.
 */
export async function setPlatformsOp(
  actor: Actor, project: Project, issue: { id: number; seq: number }, codes: string[],
): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const want = codes.map((c) => c.trim()).filter(Boolean);
  const all = await prisma.platform.findMany({
    where: { projectId: project.id, OR: [{ isActive: true }, { issues: { some: { issueId: issue.id } } }] },
    orderBy: { sortOrder: "asc" },
  });
  const picked = all.filter((p) => want.includes(p.code) || want.includes(p.name));
  if (picked.length !== new Set(want).size) return { ok: false, error: "플랫폼을 확인하세요." };

  const before = await prisma.issuePlatform.findMany({ where: { issueId: issue.id }, include: { platform: true } });
  const label = (xs: { name: string; sortOrder: number }[]) =>
    xs.length ? [...xs].sort((a, b) => a.sortOrder - b.sortOrder).map((r) => r.name).join(" · ") : "없음";
  const oldLabel = label(before.map((b) => b.platform));
  const newLabel = label(picked);
  if (oldLabel === newLabel) return { ok: true, changed: false };

  await prisma.$transaction([
    prisma.issuePlatform.deleteMany({ where: { issueId: issue.id } }),
    prisma.issuePlatform.createMany({ data: picked.map((p) => ({ issueId: issue.id, platformId: p.id })) }),
    prisma.issueHistory.create({ data: historyRow(issue.id, "platform", oldLabel, newLabel, actor) }),
  ]);
  revalidateIssue(project.key, issue.seq);
  return { ok: true, changed: true };
}
