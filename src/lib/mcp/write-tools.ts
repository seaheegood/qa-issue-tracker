import "server-only";

import type { SessionUser } from "@/lib/auth";
import { appEnv } from "@/lib/db-url";
import { ISSUE_TEXT_FIELDS, normalizeText, type IssueText, type IssueTextKey } from "@/lib/issue-text";
import { OpError, projectByKey } from "@/lib/ops/read";
import {
  applyIssueTextOp, createIssueOp, currentText, type FieldKey, setFieldOp, setPlatformsOp, textVersion,
} from "@/lib/ops/write";
import { sendIssueToJira } from "@/lib/jira-send";
import { bulkEditOp, bulkStatusOp, previewBulkStatusOp } from "@/lib/ops/bulk";
import { checkCommentTarget, myNotifications, readNotifications, savedFilters, setJiraKeyOp, uploadAttachmentsOp } from "@/lib/ops/extra";
import { prisma } from "@/lib/prisma";
import { saveBytes } from "@/lib/storage";
import { typeOf } from "@/lib/file-types";
import { issueTicket } from "@/lib/upload-ticket";
import { addCommentOp, changeStatusOp, editCommentOp } from "@/lib/ops/talk";
import { CLOSE_REASON_LABEL, CLOSE_REASONS, issueNo } from "@/lib/ui";

/**
 * MCP 2단계 — 등록 · 본문 수정 · 속성 변경의 **바깥 껍질** (2026-11-17 · `MC-21`~`MC-25`).
 *
 * ★ 규칙은 `src/lib/ops/write.ts` 에 있다(웹과 한 벌). 여기는 **사람이 읽는 값 → 그 함수가 받는 값** 으로 풀기만 한다:
 *   사람은 loginId → id, 마스터는 코드 또는 이름 → id(이 프로젝트 안에서), 칸 이름은 get_issue 에서 쓰는 이름 → DB 칸.
 * ★ 이력에는 `source=mcp`(`via: "mcp"`)가 남는다 — 화면에는 안 보인다(MC-20-1).
 */
const actorOf = (u: SessionUser) => ({ id: u.id, role: u.role, via: "mcp" as const });
const linkTo = (key: string, seq: number) => {
  const base = appEnv("BASE_URL")?.replace(/\/+$/, "");
  return `${base ?? ""}/p/${key}/issues/${seq}`;
};

/** loginId → 활성 사용자 id. `none` · 빈 값은 비우기(null) */
async function personId(loginId: string | undefined): Promise<number | null | undefined> {
  if (loginId === undefined) return undefined;
  const v = loginId.trim();
  if (!v || v === "none") return null;
  const u = await prisma.user.findFirst({ where: { loginId: v, isActive: true }, select: { id: true } });
  if (!u) throw new OpError(`'${v}' 사용자를 찾을 수 없습니다 (비활성이거나 없는 loginId). project_options 의 people 에서 고르세요.`);
  return u.id;
}

// ── 등록 ──────────────────────────────────────────────────

export type CreateArgs = {
  project: string; title: string; content: string; testAction: string; expected: string;
  precondition?: string; reproPct: number; priority: string; environment: string; platforms: string[];
  system?: string; round?: string; assignee?: string; foundVersion?: string; screen?: string; qai?: string;
};

export async function createIssueTool(user: SessionUser, a: CreateArgs) {
  const project = await projectByKey(a.project);
  const assigneeId = await personId(a.assignee);
  const r = await createIssueOp(actorOf(user), project, {
    title: a.title, content: a.content, testPath: a.testAction, expected: a.expected, precondition: a.precondition,
    repro: a.reproPct, priority: a.priority, environment: a.environment, platforms: a.platforms,
    system: a.system, round: a.round, assigneeId: assigneeId ?? null,
    foundVersion: a.foundVersion, screen: a.screen, externalRef: a.qai,
  });
  if (!r.ok) throw new OpError(r.error);
  return {
    created: issueNo(project.issuePrefix, r.seq), seq: r.seq, url: linkTo(project.key, r.seq),
    jira: r.jira.startsWith("ok:") ? `지라에도 만들었습니다 (${r.jira.slice(3)})`
      : r.jira.startsWith("fail:") ? `지라 전송은 실패했습니다 — ${r.jira.slice(5)} (이슈는 등록됨 · 웹에서 다시 보낼 수 있습니다)`
      : null,
  };
}

// ── 본문 수정 ─────────────────────────────────────────────

/** get_issue 에서 쓰는 이름 → 본문 칸 */
export const TEXT_ARG: Record<string, IssueTextKey> = {
  title: "title", precondition: "precondition", testAction: "testPath", content: "content", expected: "expected",
  screen: "legacyScreenName", qai: "externalRef", foundVersion: "foundVersion", fixedVersion: "fixedVersion",
};

async function loadIssue(projectKey: string, seq: number) {
  const project = await projectByKey(projectKey);
  const issue = await prisma.issue.findUnique({ where: { projectId_seq: { projectId: project.id, seq } } });
  if (!issue) throw new OpError(`${issueNo(project.issuePrefix, seq)} 이슈가 없습니다.`);
  return { project, issue };
}

export async function updateIssueTextTool(
  user: SessionUser, a: { project: string; seq: number; version: string; changes: Partial<Record<keyof typeof TEXT_ARG, string | null>> },
) {
  const { project, issue } = await loadIssue(a.project, a.seq);
  const base = currentText(issue);
  // ★ 판본이 다르면 — 읽은 뒤에 누가 본문을 고쳤다. 덮어쓰지 않는다 (웹의 D-128 과 같은 뜻 · MC-22)
  if (textVersion(base) !== a.version) {
    throw new OpError("읽은 뒤에 이 이슈의 본문이 바뀌었습니다. get_issue 로 다시 읽고, 바뀐 내용을 확인한 뒤 고치세요.");
  }
  const mine: IssueText = { ...base };
  const keys = Object.keys(a.changes);
  if (keys.length === 0) throw new OpError("고칠 칸이 없습니다.");
  for (const k of keys) {
    const col = TEXT_ARG[k];
    if (!col) throw new OpError(`'${k}' 는 고칠 수 없는 칸입니다.`);
    const f = ISSUE_TEXT_FIELDS.find((x) => x.key === col)!;
    mine[col] = normalizeText(a.changes[k as keyof typeof TEXT_ARG] ?? "", f.max);
  }
  const r = await applyIssueTextOp(actorOf(user), project, issue.id, issue.seq, mine, base);
  if (!r.ok) throw new OpError(r.error);
  return { issue: issueNo(project.issuePrefix, issue.seq), changedFields: r.changed, url: linkTo(project.key, issue.seq) };
}

// ── 속성 ──────────────────────────────────────────────────

export type FieldArgs = {
  project: string; seq: number;
  priority?: string; environment?: string; system?: string; round?: string;
  assignee?: string; reproPct?: number; platforms?: string[];
};

/** 마스터 값 — 코드 또는 이름, **이 프로젝트 안에서**. `none` · 빈 값은 비우기 */
async function masterId(kind: "priority" | "environment" | "system" | "round", projectId: number, v: string) {
  const val = v.trim();
  if (!val || val === "none") return null;
  const where = { projectId, OR: [{ code: val }, { name: val }] };
  const row = kind === "priority" ? await prisma.priority.findFirst({ where })
    : kind === "environment" ? await prisma.environment.findFirst({ where })
    : kind === "system" ? await prisma.system.findFirst({ where })
    : await prisma.round.findFirst({ where });
  if (!row) throw new OpError(`${kind} '${val}' 를 이 프로젝트에서 찾을 수 없습니다. project_options 에서 고르세요.`);
  return row.id;
}

export async function setFieldsTool(user: SessionUser, a: FieldArgs) {
  const { project, issue } = await loadIssue(a.project, a.seq);
  const actor = actorOf(user);
  const done: string[] = [];
  const order: [FieldKey, () => Promise<number | null | undefined>][] = [
    ["priority", async () => (a.priority === undefined ? undefined : masterId("priority", project.id, a.priority))],
    ["environment", async () => (a.environment === undefined ? undefined : masterId("environment", project.id, a.environment))],
    ["system", async () => (a.system === undefined ? undefined : masterId("system", project.id, a.system))],
    ["round", async () => (a.round === undefined ? undefined : masterId("round", project.id, a.round))],
    ["assignee", async () => personId(a.assignee)],
    ["repro", async () => (a.reproPct === undefined ? undefined : a.reproPct)],
  ];
  // 한 칸씩 — 칸마다 이력 한 줄(웹과 같다). 앞 칸이 바뀐 뒤의 이슈를 다시 읽어 견준다
  let cur = issue;
  for (const [field, get] of order) {
    const v = await get();
    if (v === undefined) continue;
    const r = await setFieldOp(actor, project, cur, field, v);
    if (!r.ok) throw new OpError(`${field}: ${r.error}${done.length ? ` (그 전에 바꾼 것: ${done.join(", ")})` : ""}`);
    if (r.changed) done.push(field);
    cur = (await prisma.issue.findUnique({ where: { id: issue.id } }))!;
  }
  if (a.platforms !== undefined) {
    const r = await setPlatformsOp(actor, project, cur, a.platforms);
    if (!r.ok) throw new OpError(`platforms: ${r.error}${done.length ? ` (그 전에 바꾼 것: ${done.join(", ")})` : ""}`);
    if (r.changed) done.push("platforms");
  }
  return {
    issue: issueNo(project.issuePrefix, issue.seq),
    changed: done, unchanged: done.length === 0 ? "모두 이미 그 값이라 바뀐 게 없습니다" : undefined,
    url: linkTo(project.key, issue.seq),
  };
}

// ── 3단계 · 코멘트 · 상태 (2026-11-17 · MC-30~MC-33) ──────────────────────

export async function addCommentTool(user: SessionUser, a: { project: string; seq: number; body: string; replyTo?: number }) {
  const project = await projectByKey(a.project);
  const r = await addCommentOp(actorOf(user), project, a.seq, a.body, a.replyTo ?? null);
  if (!r.ok) throw new OpError(r.error);
  return { issue: issueNo(project.issuePrefix, a.seq), commentId: r.commentId, url: linkTo(project.key, a.seq) };
}

export async function editCommentTool(user: SessionUser, a: { project: string; commentId: number; body: string }) {
  const project = await projectByKey(a.project);
  const r = await editCommentOp(actorOf(user), project, a.commentId, a.body);
  if (!r.ok) throw new OpError(r.error);
  return { issue: issueNo(project.issuePrefix, r.seq), commentId: a.commentId, changed: r.changed };
}

export async function changeStatusTool(user: SessionUser, a: {
  project: string; seq: number; status: string; note?: string; closeReason?: string; duplicateOf?: number; fixedVersion?: string;
}) {
  const { project, issue } = await loadIssue(a.project, a.seq);
  const v = a.status.trim();
  const to = await prisma.issueStatus.findFirst({ where: { projectId: project.id, OR: [{ code: v }, { name: v }] } });
  if (!to) throw new OpError(`상태 '${v}' 를 이 프로젝트에서 찾을 수 없습니다. get_issue 의 nextStatuses 에서 고르세요.`);
  // 종결 사유 — 코드(QA_CONFIRMED …) 또는 이름(QA확인완료 …)
  let close = a.closeReason?.trim() ?? "";
  if (close) {
    const hit = CLOSE_REASONS.find((c) => c === close || CLOSE_REASON_LABEL[c] === close);
    if (!hit) throw new OpError(`종결 사유 '${close}' 를 모릅니다. ${CLOSE_REASONS.map((c) => `${c}(${CLOSE_REASON_LABEL[c]})`).join(" · ")}`);
    close = hit;
  }
  const r = await changeStatusOp(actorOf(user), project, issue, {
    statusId: to.id, note: a.note, closeReason: close, dupOf: a.duplicateOf, fixedVersion: a.fixedVersion,
  });
  if (!r.ok) throw new OpError(r.error);
  return r.changed
    ? { issue: issueNo(project.issuePrefix, issue.seq), from: r.from, to: r.to, url: linkTo(project.key, issue.seq) }
    : { issue: issueNo(project.issuePrefix, issue.seq), unchanged: `이미 ${to.name} 입니다` };
}

// ── 4단계 · 일괄 · 첨부 · 지라 · 저장된 필터 · 알림 (2026-11-17 · MC-40~MC-44) ─────────

/** 일괄 편집 — 값은 사람이 읽는 것으로 받아 웹 폼과 같은 모양(id · `__none`)으로 푼다 */
export async function bulkUpdateTool(user: SessionUser, a: {
  project: string; seqs: number[]; field: "assignee" | "round" | "priority" | "platform"; value?: string; platforms?: string[];
}) {
  const project = await projectByKey(a.project);
  let raw = "";
  let codes: string[] = [];
  if (a.field === "platform") {
    const want = (a.platforms ?? []).map((x) => x.trim()).filter(Boolean);
    const rows = await prisma.platform.findMany({ where: { projectId: project.id, isActive: true, OR: [{ code: { in: want } }, { name: { in: want } }] } });
    if (rows.length !== new Set(want).size || want.length === 0) throw new OpError("플랫폼을 확인하세요 (project_options 의 코드나 이름).");
    codes = rows.map((r) => r.code);
  } else {
    const v = (a.value ?? "").trim();
    if (!v) throw new OpError("바꿀 값을 넣으세요 (비우려면 none).");
    if (v === "none") raw = "__none";
    else if (a.field === "assignee") raw = String(await personId(v));
    else raw = String(await masterId(a.field, project.id, v));
  }
  const r = await bulkEditOp(actorOf(user), project, a.seqs, a.field, raw, codes);
  if (r.error) throw new OpError(r.error);
  return { project: project.key, result: r.done };
}

/** 일괄 상태 — apply 가 없으면 **미리보기만** (아무것도 안 바꾼다) */
export async function bulkStatusTool(user: SessionUser, a: {
  project: string; seqs: number[]; status: string; apply?: boolean; note?: string; closeReason?: string; fixedVersion?: string;
}) {
  const project = await projectByKey(a.project);
  const v = a.status.trim();
  const to = await prisma.issueStatus.findFirst({ where: { projectId: project.id, OR: [{ code: v }, { name: v }] } });
  if (!to) throw new OpError(`상태 '${v}' 를 이 프로젝트에서 찾을 수 없습니다.`);
  const no = (n: number) => issueNo(project.issuePrefix, n);
  if (!a.apply) {
    const plan = await previewBulkStatusOp(project, a.seqs, to.id);
    if (plan.error) throw new OpError(plan.error);
    return {
      preview: true, to: plan.to!.name,
      willChange: plan.movable!.map(no), alreadyThere: plan.same!.map(no),
      blocked: plan.blocked!.map((b) => ({ issue: no(b.seq), reason: b.reason })),
      needs: plan.needs, next: "바꾸려면 같은 값에 apply=true 와 필요한 칸(note · fixedVersion · closeReason)을 넣어 다시 부르세요.",
    };
  }
  let close = a.closeReason?.trim() ?? "";
  if (close) {
    const hit = CLOSE_REASONS.find((c) => c === close || CLOSE_REASON_LABEL[c] === close);
    if (!hit) throw new OpError(`종결 사유 '${close}' 를 모릅니다.`);
    close = hit;
  }
  const r = await bulkStatusOp(actorOf(user), project, a.seqs, to.id, { note: a.note, closeReason: close, fixedVersion: a.fixedVersion });
  if (r.error && !r.blocked?.length) throw new OpError(r.error);
  return { result: r.done ?? r.error, blocked: (r.blocked ?? []).map((b) => ({ issue: no(b.seq), reason: b.reason })) };
}

/** MCP 로 올리는 첨부 상한 — 본문에 base64(약 1.33배)로 실려 와서 서버 요청 상한(10MB)보다 작게 */
export const MCP_UPLOAD_MAX = 5 * 1024 * 1024;

export async function uploadAttachmentTool(user: SessionUser, a: { project: string; seq: number; fileName: string; contentBase64: string; mimeType?: string; commentId?: number }) {
  const project = await projectByKey(a.project);
  const buf = Buffer.from(a.contentBase64, "base64");
  if (buf.length === 0) throw new OpError("파일 내용이 비었습니다 (base64).");
  const type = typeOf(a.fileName, a.mimeType ?? "");
  const r = await uploadAttachmentsOp(actorOf(user), project, a.seq, [
    { name: a.fileName, type, size: buf.length, store: (k) => saveBytes(k, buf, type) },
  ], MCP_UPLOAD_MAX, a.commentId ?? null);
  if (!r.ok) throw new OpError(r.error);
  return { issue: issueNo(project.issuePrefix, a.seq), ...(a.commentId ? { commentId: a.commentId } : {}), uploaded: r.names, url: linkTo(project.key, a.seq) };
}

export async function sendToJiraTool(user: SessionUser, a: { project: string; seq: number }) {
  const project = await projectByKey(a.project);
  const r = await sendIssueToJira(project, a.seq, { id: user.id, role: user.role });
  if (!r.ok) throw new OpError(r.preview ? `${r.error}\n\n(보냈을 내용)\n${r.preview}` : r.error);
  return { issue: issueNo(project.issuePrefix, a.seq), jira: r.key, note: r.note ?? null };
}

export async function setJiraKeyTool(user: SessionUser, a: { project: string; seq: number; jiraKey: string }) {
  const project = await projectByKey(a.project);
  const r = await setJiraKeyOp(actorOf(user), project, a.seq, a.jiraKey);
  if (!r.ok) throw new OpError(r.error);
  return { issue: issueNo(project.issuePrefix, a.seq), result: r.message };
}

export async function savedFiltersTool(user: SessionUser, a: { project: string }) {
  const project = await projectByKey(a.project);
  return { project: project.key, filters: await savedFilters(user.id, project) };
}

/** 저장된 필터 이름 → 그 쿼리 (내 것 + 공유) */
export async function savedFilterQuery(user: SessionUser, projectKey: string, name: string) {
  const project = await projectByKey(projectKey);
  const f = (await savedFilters(user.id, project)).find((x) => x.name === name.trim());
  if (!f) throw new OpError(`저장된 필터 '${name}' 가 없습니다. list_saved_filters 로 이름을 확인하세요.`);
  return f.query;
}

export async function notificationsTool(user: SessionUser, a: { unreadOnly?: boolean; limit?: number; kind?: string }) {
  return myNotifications(user.id, a);
}

export async function readNotificationsTool(user: SessionUser, a: { ids?: number[] }) {
  return readNotifications(user.id, a.ids);
}

/**
 * 큰 파일(스크린샷 등) 붙이기 — 1회용 업로드 주소와 **그대로 실행할 curl 명령**을 준다 (2026-11-18 · MC-46).
 * 파일은 Claude 를 거치지 않고 Claude Code 의 터미널에서 서버로 바로 간다.
 */
export async function attachFileTool(user: SessionUser, a: { project: string; seq: number; path: string; commentId?: number; serverUrl?: string }) {
  const { project, issue } = await loadIssue(a.project, a.seq);
  // 코멘트에 붙일 거면 표를 주기 전에 확인한다 — curl 까지 가서 실패하면 Claude 가 이유를 늦게 안다 (MC-48)
  if (a.commentId) {
    const err = await checkCommentTarget(actorOf(user), issue.id, a.commentId);
    if (err) throw new OpError(err);
  }
  const base = (appEnv("BASE_URL") || a.serverUrl || "").replace(/\/+$/, "");
  if (!base) throw new OpError("서버 주소를 몰라 업로드 주소를 만들 수 없습니다 — 관리자에게 IT_BASE_URL 설정을 부탁하세요.");
  const t = issueTicket({ userId: user.id, projectId: project.id, projectKey: project.key, seq: issue.seq, commentId: a.commentId ?? null });
  const url = `${base}/api/mcp/upload/${t.id}`;
  // 경로는 작은따옴표로 감싼다(띄어쓰기 · 한글 파일명). 안의 작은따옴표는 '\'' 로 — 셸이 이어 붙인다
  const quoted = `'${a.path.replace(/'/g, "'\\''")}'`;
  return {
    issue: issueNo(project.issuePrefix, issue.seq),
    target: a.commentId ? `코멘트 #${a.commentId}` : "이슈 본문",
    run: `curl -sS -F "file=@"${quoted} ${url}`,
    uploadUrl: url,
    expiresInMinutes: 10,
    note: "이 명령을 터미널(Bash)에서 그대로 실행하세요. 결과 한 줄이 'OK — …' 면 붙었습니다. 주소는 한 번만 · 10분 동안만 쓸 수 있습니다. 파일 여럿이면 -F \"file=@경로\" 를 여러 번 넣어도 됩니다.",
  };
}
