import "server-only";

import { buildWhere, parseFilter, type SearchParams } from "@/lib/issue-filter";
import { orderByFor, parseSort } from "@/lib/issue-order";
import { people } from "@/lib/people";
import { prisma } from "@/lib/prisma";
import { CLOSE_REASON_LABEL, CLOSE_REASONS, issueNo } from "@/lib/ui";
import { currentText, textVersion } from "@/lib/ops/write";

/**
 * 읽기 — **웹 화면과 같은 규칙**으로 (2026-11-17 · MCP 1단계 · `docs/11` 15절 `MC-10`~`MC-14`).
 *
 * ★ 목록은 웹 목록과 **같은 함수**(`parseFilter` → `buildWhere` → `orderByFor`)를 쓴다.
 *   같은 조건이면 웹 화면의 건수와 MCP 의 건수가 같아야 한다 — 갈라 두면 *"화면엔 21건인데 Claude 는 30건"* 이 된다.
 * ★ 값은 **사람이 읽는 식별자**로 낸다 — 상태 · 우선순위 · 플랫폼은 코드와 이름, 사람은 `loginId` 와 이름.
 *   DB id 는 내보내지 않는다(MCP 쪽 입력도 코드 · loginId 로 받는다).
 * ★ 사람은 프로젝트에 속하지 않는다(`C-41`) — 로그인한 누구나 모든 프로젝트를 읽는다. 웹과 같다.
 */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export class OpError extends Error {}

export async function projectByKey(key: string) {
  const project = await prisma.project.findUnique({ where: { key: key.trim().toUpperCase() } });
  if (!project) throw new OpError(`프로젝트 '${key}' 가 없습니다. list_projects 로 키를 확인하세요.`);
  return project;
}

/** 프로젝트 목록 */
export async function listProjects() {
  const rows = await prisma.project.findMany({
    orderBy: { key: "asc" },
    select: { key: true, name: true, issuePrefix: true, status: true, _count: { select: { issues: true } } },
  });
  return rows.map((p) => ({ key: p.key, name: p.name, issuePrefix: p.issuePrefix, status: p.status, issueCount: p._count.issues }));
}

/** 이 프로젝트에서 쓸 수 있는 값 — 필터 · 등록 · 수정에 넣을 코드는 여기서 고른다 */
export async function projectOptions(key: string) {
  const project = await projectByKey(key);
  const where = { projectId: project.id };
  const active = { ...where, isActive: true };
  const [statuses, transitions, priorities, environments, systems, platforms, rounds, persons] = await Promise.all([
    prisma.issueStatus.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    prisma.statusTransition.findMany({ where: { ...where, isActive: true } }),
    prisma.priority.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    prisma.environment.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    prisma.system.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    prisma.platform.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    prisma.round.findMany({ where: active, orderBy: { sortOrder: "asc" } }),
    people(),
  ]);
  // 전이 규칙은 상태 id 로만 잇는다 — 코드로 풀어 준다. 끈 상태로 가는 길은 뺀다
  const codeOf = new Map(statuses.map((s) => [s.id, s.code]));
  return {
    project: { key: project.key, name: project.name, issuePrefix: project.issuePrefix },
    statuses: statuses.map((s) => ({ code: s.code, name: s.name, category: s.category, isInitial: s.isInitial })),
    transitions: transitions.filter((t) => codeOf.has(t.fromStatusId) && codeOf.has(t.toStatusId)).map((t) => ({
      from: codeOf.get(t.fromStatusId)!, to: codeOf.get(t.toStatusId)!,
      requireNote: t.requireNote, noteLabel: t.noteLabel, noteHint: t.noteHint,
    })),
    priorities: priorities.map((x) => ({ code: x.code, name: x.name })),
    environments: environments.map((x) => ({ code: x.code, name: x.name })),
    systems: systems.map((x) => ({ code: x.code, name: x.name })),
    platforms: platforms.map((x) => ({ code: x.code, name: x.name })),
    rounds: rounds.map((x) => ({ code: x.code, name: x.name })),
    people: persons.map((p) => ({ loginId: p.loginId, name: p.name, team: p.team?.name ?? null })),
    closeReasons: CLOSE_REASONS.map((c) => ({ code: c, name: CLOSE_REASON_LABEL[c] })),
  };
}

export type ListArgs = {
  project: string;
  /** 웹 목록 주소와 같은 필터 — 값은 코드 · loginId (여럿이면 배열) */
  status?: string[]; priority?: string[]; environment?: string[]; system?: string[];
  platform?: string[]; round?: string[]; assignee?: string[]; reporter?: string[];
  q?: string; includeClosed?: boolean; seq?: number[];
  /** 미해결(OPEN · PENDING 분류)만 — 웹의 `?open=1` */
  unresolvedOnly?: boolean;
  /** 걸린 조건을 하나하나 뒤집기 — 웹의 NOT 스위치 (I-101) */
  not?: boolean;
  sort?: string; dir?: "asc" | "desc"; page?: number; perPage?: number;
  /** 저장된 필터의 쿼리 — 먼저 깔고, 위의 값이 있으면 덮는다 (MC-43) */
  baseQuery?: string;
};

/** 이슈 목록 — 웹 목록과 같은 조건 · 같은 차례 */
export async function listIssues(a: ListArgs) {
  const project = await projectByKey(a.project);
  const sp: SearchParams = Object.fromEntries(new URLSearchParams(a.baseQuery ?? "").entries());
  const put = (k: string, v?: (string | number)[]) => { if (v?.length) sp[k] = v.map(String).join(","); };
  put("status", a.status); put("priority", a.priority); put("environment", a.environment); put("system", a.system);
  put("platform", a.platform); put("round", a.round); put("assignee", a.assignee); put("reporter", a.reporter);
  put("seq", a.seq);
  if (a.q) sp.q = a.q;
  if (a.includeClosed) sp.closed = "1";   // 2026-11-18 부터 기본이 전부라 의미 없음(옛 인자)
  if (a.unresolvedOnly) sp.open = "1";
  if (a.not) sp.not = "1";
  if (a.sort) sp.sort = a.sort;
  if (a.dir) sp.dir = a.dir;

  const where = buildWhere(project.id, parseFilter(sp));
  const { sort, dir } = parseSort(sp);
  const perPage = Math.min(Math.max(a.perPage ?? 50, 1), 100);
  const page = Math.max(a.page ?? 1, 1);
  const [total, rows] = await Promise.all([
    prisma.issue.count({ where }),
    prisma.issue.findMany({
      where, orderBy: orderByFor(sort, dir), skip: (page - 1) * perPage, take: perPage,
      include: {
        status: { select: { code: true, name: true } },
        priority: { select: { code: true, name: true } },
        environment: { select: { code: true } },
        round: { select: { name: true } },
        platforms: { select: { platform: { select: { code: true } } } },
        reporter: { select: { loginId: true, name: true } },
        assignee: { select: { loginId: true, name: true } },
        _count: { select: { comments: true, attachments: true } },
      },
    }),
  ]);
  return {
    project: project.key, total, page, perPage, pages: Math.max(1, Math.ceil(total / perPage)),
    issues: rows.map((i) => ({
      no: issueNo(project.issuePrefix, i.seq), seq: i.seq, title: i.title,
      status: i.status.name, statusCode: i.status.code, priority: i.priority.name,
      environment: i.environment.code, round: i.round?.name ?? null,
      platforms: i.platforms.map((p) => p.platform.code),
      reporter: `${i.reporter.name}(${i.reporter.loginId})`,
      assignee: i.assignee ? `${i.assignee.name}(${i.assignee.loginId})` : null,
      comments: i._count.comments, attachments: i._count.attachments,
      createdAt: iso(i.createdAt), updatedAt: iso(i.updatedAt),
    })),
  };
}

/**
 * ★ 제목 목록 — **중복 확인용** (2026-11-19 · 사용자 지시 · `MC-15`).
 *   글자 유사도(`similar.ts`)는 «다른 말로 쓴 같은 문제» 를 놓치고 «플랫폼만 다른 별개 이슈» 를 잡는다.
 *   그래서 서버는 **거르지 않고 넓게** 준다 — 한 줄에 `W-12 [Open] PC,AOS | 제목` — 뜻으로 고르는 건 사용자의 Claude 가 한다.
 *   서버는 AI 를 부르지 않는다(키 · 비용 · 이슈가 밖으로 나가는 일 없음). 막는 건 여전히 네 칸 완전 일치(`dup-key.ts`)뿐.
 *   한 줄 ~15 토큰 — 700건이면 1만 토큰 안팎. 많으면 `unresolvedOnly` · `closedWithinDays` 로 줄인다.
 */
export async function listIssueTitles(a: { project: string; unresolvedOnly?: boolean; closedWithinDays?: number; limit?: number }) {
  const project = await projectByKey(a.project);
  const limit = Math.min(Math.max(a.limit ?? 3000, 1), 5000);
  const since = a.closedWithinDays ? new Date(Date.now() - a.closedWithinDays * 86_400_000) : null;
  const OPEN_CATS = ["OPEN", "PENDING"] as const;
  const where = {
    projectId: project.id,
    ...(a.unresolvedOnly
      ? { status: { category: { in: [...OPEN_CATS] } } }
      : since
        // 미해결 · 처리됨은 전부, 종결은 최근 N일 안에 바뀐 것만
        ? { OR: [{ status: { category: { not: "CLOSED" as const } } }, { updatedAt: { gte: since } }] }
        : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.issue.count({ where }),
    prisma.issue.findMany({
      where, orderBy: { seq: "desc" }, take: limit,
      select: {
        seq: true, title: true,
        status: { select: { name: true } },
        platforms: { select: { platform: { select: { code: true } } } },
      },
    }),
  ]);
  return {
    project: project.key, total, shown: rows.length,
    format: "번호 [상태] 플랫폼 | 이슈타이틀",
    lines: rows.map((i) =>
      `${issueNo(project.issuePrefix, i.seq)} [${i.status.name}] ${i.platforms.map((p) => p.platform.code).join(",") || "-"} | ${i.title}`),
  };
}

/** 이슈 하나 — 본문 · 속성 · 코멘트 · 첨부 목록 · 갈 수 있는 상태 (원하면 변경 이력) */
export async function getIssue(a: { project: string; seq: number; history?: boolean }) {
  const project = await projectByKey(a.project);
  const user = { select: { loginId: true, name: true } };
  const issue = await prisma.issue.findUnique({
    where: { projectId_seq: { projectId: project.id, seq: a.seq } },
    include: {
      status: true, priority: true, environment: true, system: true, round: true,
      platforms: { include: { platform: true } },
      reporter: user, assignee: user, answeredBy: user,
      attachments: { where: { commentId: null }, orderBy: { id: "asc" } },
      relationsFrom: { include: { toIssue: { select: { seq: true, title: true } } } },
      relationsTo: { include: { fromIssue: { select: { seq: true, title: true } } } },
      comments: {
        where: { parentId: null }, orderBy: { createdAt: "asc" },
        include: {
          author: user, attachments: true,
          replies: { orderBy: { createdAt: "asc" }, include: { author: user, attachments: true } },
        },
      },
    },
  });
  if (!issue) throw new OpError(`${issueNo(project.issuePrefix, a.seq)} 이슈가 없습니다.`);

  const [trans, statuses, histories] = await Promise.all([
    prisma.statusTransition.findMany({ where: { projectId: project.id, fromStatusId: issue.statusId, isActive: true } }),
    prisma.issueStatus.findMany({ where: { projectId: project.id, isActive: true }, orderBy: { sortOrder: "asc" } }),
    a.history
      ? prisma.issueHistory.findMany({ where: { issueId: issue.id }, orderBy: { changedAt: "asc" }, include: { changedBy: user } })
      : Promise.resolve(null),
  ]);
  const byId = new Map(trans.map((t) => [t.toStatusId, t]));
  const next = statuses.filter((s) => byId.has(s.id)).map((s) => ({ s, t: byId.get(s.id)! }));
  const who = (u: { loginId: string; name: string } | null) => (u ? `${u.name}(${u.loginId})` : null);
  const att = (x: { id: number; fileName: string; mimeType: string; sizeBytes: number }) =>
    ({ id: x.id, name: x.fileName, type: x.mimeType, bytes: x.sizeBytes });
  type C = (typeof issue.comments)[number];
  const comment = (c: C | C["replies"][number]) => ({
    id: c.id, author: who(c.author), body: c.body, edited: c.isEdited, createdAt: iso(c.createdAt),
    attachments: c.attachments.map(att),
  });

  return {
    no: issueNo(project.issuePrefix, issue.seq), seq: issue.seq, project: project.key,
    // ★ 본문의 판본 — 본문을 고칠 때(update_issue_text) 같이 보낸다. 읽은 뒤 누가 본문을 고쳤으면 거절된다(MC-22).
    //   `updatedAt` 이 아니다 — 그건 담당자 · 상태만 바뀌어도 달라져 본문 수정이 괜히 막힌다(D-128 과 같은 이유)
    version: textVersion(currentText(issue)),
    title: issue.title, precondition: issue.precondition, testAction: issue.testPath,
    content: issue.content, expected: issue.expected,
    status: { code: issue.status.code, name: issue.status.name, category: issue.status.category },
    closeReason: issue.closeReason ? CLOSE_REASON_LABEL[issue.closeReason] : null,
    priority: issue.priority.name, environment: issue.environment.name, system: issue.system?.name ?? null,
    round: issue.round?.name ?? null, platforms: issue.platforms.map((p) => p.platform.code),
    reproPct: issue.reproPct, screen: issue.legacyScreenName, qai: issue.externalRef,
    foundVersion: issue.foundVersion, fixedVersion: issue.fixedVersion, jiraKey: issue.jiraKey,
    reporter: who(issue.reporter), assignee: who(issue.assignee), answeredBy: who(issue.answeredBy),
    reportedAt: iso(issue.reportedAt), createdAt: iso(issue.createdAt), updatedAt: iso(issue.updatedAt),
    statusChangedAt: iso(issue.statusChangedAt), resolvedAt: iso(issue.resolvedAt),
    nextStatuses: next.map(({ s, t }) => ({ code: s.code, name: s.name, requireNote: t.requireNote, noteLabel: t.noteLabel })),
    relations: [
      ...issue.relationsFrom.map((r) => ({ type: r.type, issue: issueNo(project.issuePrefix, r.toIssue.seq), title: r.toIssue.title })),
      ...issue.relationsTo.map((r) => ({ type: `${r.type}_OF`, issue: issueNo(project.issuePrefix, r.fromIssue.seq), title: r.fromIssue.title })),
    ],
    attachments: issue.attachments.map(att),
    comments: issue.comments.map((c) => ({ ...comment(c), replies: c.replies.map(comment) })),
    ...(histories
      ? { history: histories.map((h) => ({ field: h.field, from: h.oldValue, to: h.newValue, note: h.note, by: who(h.changedBy), at: iso(h.changedAt) })) }
      : {}),
  };
}
