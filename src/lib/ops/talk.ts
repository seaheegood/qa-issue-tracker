import "server-only";

import type { Project } from "@prisma/client";

import { historyRow } from "@/lib/history";
import { findMentions, notifyOps, recipients, watchOps } from "@/lib/notify";
import type { Actor } from "@/lib/ops/write";
import { people } from "@/lib/people";
import { prisma } from "@/lib/prisma";
import { revalidateIssue } from "@/lib/revalidate";
import { judgeStatusChange } from "@/lib/status-rules";
import { saveFile } from "@/lib/storage";
import { CLOSE_REASON_LABEL } from "@/lib/ui";

/**
 * 코멘트 · 상태 변경의 **핵심** — 웹(서버 액션)과 Claude(MCP)가 같이 부른다 (2026-11-17 · MCP 3단계 · `MC-30`~`MC-33`).
 *
 * ★ 서버 액션에 있던 규칙을 **그대로** 옮겼다 — 답글 대상 확인 · 멘션 알림 · 자기 코멘트만 수정 ·
 *   전이 규칙 · 사유 · 반영 버전 · 종결 사유 · 중복 원본 · 알림. 웹은 이제 이 함수의 얇은 껍질이다.
 * ★ `actor.via === "mcp"` 면 코멘트와 이력에 `source=mcp` 가 남는다(화면 표시는 뺐다 · MC-20-1).
 */
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** 알림에 담는 글 앞부분 — 200자(넘으면 «…») · 코멘트와 같은 길이 (M-107) */
function previewOf(text: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 200 ? `${flat.slice(0, 200)}…` : flat;
}

/**
 * 코멘트 유형은 **작성자의 직군에서 자동 결정**한다 (FR-302).
 * LEAD 는 과거 기록에만 남는 값이라 QA 로 떨어진다.
 */
const ROLE_TO_TYPE: Record<string, "DEV" | "PLAN" | "QA"> = { DEV: "DEV", PLANNER: "PLAN", QA: "QA", LEAD: "QA" };

// ═══════════════════════════════════════════════════════════
// 코멘트
// ═══════════════════════════════════════════════════════════

/**
 * 코멘트 · 답글 달기. `files` 는 부르는 쪽이 **미리 검사한** 것만(`pickFiles`).
 * 글 없이 파일만도 된다(웹). 멘션된 사람은 구독과 무관하게 받는다.
 */
export async function addCommentOp(
  actor: Actor, project: Project, seq: number, body: string, parentId: number | null, files: File[] = [],
): Promise<R<{ commentId: number }>> {
  const text = body.trim();
  if (!text && files.length === 0) return { ok: false, error: "내용을 입력하거나 파일을 첨부하세요." };
  if (text.length > 20000) return { ok: false, error: "너무 깁니다 (2만자 이하)." };

  // project_id 로 먼저 좁힌다 (docs/03 6장)
  const issue = await prisma.issue.findUnique({
    where: { projectId_seq: { projectId: project.id, seq } }, select: { id: true },
  });
  if (!issue) return { ok: false, error: "이슈를 찾을 수 없습니다." };

  // 답글이라면 그 부모가 정말 이 이슈의 최상위 코멘트인지 — 안 보면 남의 이슈 코멘트에 답글이 붙는다
  if (parentId) {
    const parent = await prisma.comment.findUnique({ where: { id: parentId }, select: { issueId: true, parentId: true } });
    if (!parent || parent.issueId !== issue.id) return { ok: false, error: "잘못된 답글 대상입니다." };
    if (parent.parentId) return { ok: false, error: "답글에는 다시 답글을 달 수 없습니다." };
  }

  // 멘션 — `@이름` 으로 부른다 · 후보는 활성 사용자 전원(`people()`)
  const mentioned = findMentions(text, await people()).filter((id) => id !== actor.id);
  const who = parentId ? "답글" : "코멘트";
  /**
   * ★ 알림에 담는 코멘트 앞부분 — 200자(넘으면 «…») (2026-11-24 · 사용자 제보 · M-107).
   *   예전엔 60자에서 **말없이** 잘라 저장해, 화면이 두 줄을 줄 수 있어도 문장이 중간에 끊겨 보였다.
   *   줄 수는 화면이 정한다(CSS 두 줄 + 말줄임) — 저장은 넉넉히. 제목 칸은 255자.
   */
  const flat = text.replace(/\s+/g, " ").trim();
  const preview = (flat.length > 200 ? `${flat.slice(0, 200)}…` : flat) || "(파일만)";
  const commentTo = (await recipients(issue.id, actor.id)).filter((id) => !mentioned.includes(id));

  // 코멘트 · 구독 · 알림은 한 덩어리. 파일은 디스크 I/O 라 그다음에
  const [comment] = await prisma.$transaction([
    prisma.comment.create({
      data: {
        issueId: issue.id, parentId, authorId: actor.id,
        type: ROLE_TO_TYPE[actor.role ?? "QA"] ?? "QA",
        body: text,
        ...(actor.via ? { source: actor.via } : {}),
      },
    }),
    ...watchOps(issue.id, [actor.id, ...mentioned]),
    ...notifyOps({ issueId: issue.id, actorId: actor.id, kind: "COMMENT", title: `${who} — ${preview}`, to: commentTo }),
    ...notifyOps({ issueId: issue.id, actorId: actor.id, kind: "MENTION", title: `${who}에서 이름을 불렀습니다 — ${preview}`, to: mentioned }),
  ]);

  for (const f of files) {
    const storedPath = await saveFile(project.key, f);
    await prisma.attachment.create({
      data: {
        commentId: comment.id, fileName: f.name.slice(0, 255), storedPath,
        mimeType: f.type, sizeBytes: f.size, uploadedById: actor.id,
      },
    });
  }
  revalidateIssue(project.key, seq);
  return { ok: true, commentId: comment.id };
}

/**
 * 코멘트 고치기 (`D-100`) — **자기가 쓴 것만.** 고치기 전 글을 이력에 남긴다(2026-09-17). 알림은 안 보낸다.
 */
export async function editCommentOp(actor: Actor, project: Project, commentId: number, body: string): Promise<R<{ seq: number; changed: boolean }>> {
  const text = body.trim();
  if (!text) return { ok: false, error: "내용을 입력하세요. (지우려면 웹에서 하세요)" };
  if (text.length > 20000) return { ok: false, error: "너무 깁니다 (2만자 이하)." };
  // project_id 로 먼저 좁힌다 — 주소만 바꿔 남의 프로젝트 코멘트를 만지지 못하게
  const c = await prisma.comment.findFirst({
    where: { id: commentId, issue: { projectId: project.id } },
    select: { id: true, authorId: true, body: true, issue: { select: { id: true, seq: true } } },
  });
  if (!c) return { ok: false, error: "코멘트를 찾을 수 없습니다." };
  if (c.authorId !== actor.id) return { ok: false, error: "자기가 쓴 코멘트만 고칠 수 있습니다." };
  if (c.body === text) return { ok: true, seq: c.issue.seq, changed: false };

  await prisma.$transaction([
    prisma.comment.update({ where: { id: c.id }, data: { body: text, isEdited: true } }),
    prisma.issueHistory.create({ data: historyRow(c.issue.id, "comment", c.body, text, actor) }),
  ]);
  revalidateIssue(project.key, c.issue.seq);
  return { ok: true, seq: c.issue.seq, changed: true };
}

/**
 * 상태 사유 고치기 (2026-12-01 · 사용자 지시 · `D-136-1`).
 *
 * ★ **이력은 고치지 않는다(append-only).** 원래 «상태 변경» 줄의 `note` 는 그대로 두고,
 *   `status_note` 줄을 새로 써서 `ref_id` 로 그 줄을 가리킨다. 화면(활동)은 가장 최근 고친 글을 보여 준다.
 * ★ **상태를 바꾼 사람만** — 코멘트 수정(`editCommentOp`)과 같은 기준.
 * ★ **이미 적힌 사유만** 고친다 · 비울 수 없다(사유가 필수였던 전이일 수 있다). 안 바뀌면 아무것도 안 남긴다.
 * ★ 고치며 **새로 부른 사람**에게만 멘션 알림 (2026-12-09 · 사용자 결정 · `D-136-2`) — 원래 글에 있던 이름은 이미 받았다.
 */
export async function editStatusNoteOp(actor: Actor, project: Project, historyId: number, note: string): Promise<R<{ seq: number; changed: boolean }>> {
  const text = note.trim();
  if (!text) return { ok: false, error: "사유를 비울 수는 없습니다." };
  if (text.length > 20000) return { ok: false, error: "너무 깁니다 (2만자 이하)." };
  const h = await prisma.issueHistory.findFirst({
    where: { id: historyId, field: "status", issue: { projectId: project.id } },
    select: { id: true, note: true, changedById: true, issue: { select: { id: true, seq: true } } },
  });
  if (!h || !h.note) return { ok: false, error: "고칠 사유를 찾을 수 없습니다." };
  if (h.changedById !== actor.id) return { ok: false, error: "상태를 바꾼 사람만 사유를 고칠 수 있습니다." };
  const last = await prisma.issueHistory.findFirst({
    where: { issueId: h.issue.id, field: "status_note", refId: h.id }, orderBy: { id: "desc" }, select: { newValue: true },
  });
  const current = last?.newValue ?? h.note;
  if (current === text) return { ok: true, seq: h.issue.seq, changed: false };
  const everyone = await people();
  const before = new Set(findMentions(current, everyone));
  const added = findMentions(text, everyone).filter((id) => id !== actor.id && !before.has(id));
  await prisma.$transaction([
    prisma.issueHistory.create({ data: { ...historyRow(h.issue.id, "status_note", current, text, actor), refId: h.id } }),
    ...watchOps(h.issue.id, added),
    ...notifyOps({ issueId: h.issue.id, actorId: actor.id, kind: "MENTION", title: `상태 사유에서 이름을 불렀습니다 — ${previewOf(text)}`, to: added }),
  ]);
  revalidateIssue(project.key, h.issue.seq);
  return { ok: true, seq: h.issue.seq, changed: true };
}

// ═══════════════════════════════════════════════════════════
// 상태 변경
// ═══════════════════════════════════════════════════════════

export type StatusInput = {
  statusId: number;
  note?: string; closeReason?: string; dupOf?: number; fixedVersion?: string;
};

/**
 * 상태 바꾸기 — 전이 규칙 · Reason · 반영 버전 · 종결 사유는 `judgeStatusChange`(일괄과 같은 판정),
 * 중복이면 원본을 **링크로** 잇는다(같은 트랜잭션). 같은 상태면 아무것도 안 한다.
 */
export async function changeStatusOp(
  actor: Actor, project: Project,
  issue: { id: number; seq: number; statusId: number; fixedVersion: string | null; resolvedAt: Date | null },
  input: StatusInput,
): Promise<R<{ changed: boolean; from?: string; to?: string }>> {
  const note = (input.note ?? "").trim();
  const closeReason = (input.closeReason ?? "").trim();
  const dupOf = input.dupOf ?? 0;
  const fixedVersion = (input.fixedVersion ?? "").trim().slice(0, 50);
  const statusId = input.statusId;

  if (issue.statusId === statusId) return { ok: true, changed: false };

  const [from, to] = await Promise.all([
    prisma.issueStatus.findUnique({ where: { id: issue.statusId } }),
    prisma.issueStatus.findUnique({ where: { id: statusId } }),
  ]);
  if (!to || to.projectId !== project.id) return { ok: false, error: "잘못된 상태입니다." };
  if (!to.isActive) return { ok: false, error: `'${to.name}' 는 더 이상 쓰지 않는 상태입니다.` };

  const allowed = await prisma.statusTransition.findUnique({
    where: { projectId_fromStatusId_toStatusId: { projectId: project.id, fromStatusId: issue.statusId, toStatusId: statusId } },
    select: { isActive: true, requireNote: true, noteLabel: true },
  });
  const verdict = judgeStatusChange({
    from, to, transition: allowed, currentFixedVersion: issue.fixedVersion,
    input: { note, closeReason, fixedVersion },
  });
  if (!verdict.ok) return { ok: false, error: verdict.error };
  const close = verdict.close;
  const nextFixedVersion = verdict.nextFixedVersion;

  // ★ 중복이면 원본을 번호가 아니라 링크로 — DB 를 봐야 해서 판정 함수 밖에 둔다
  let dupOriginId: number | null = null;
  if (close === "DUPLICATE") {
    if (!dupOf) return { ok: false, error: "중복이라면 원본 이슈 번호를 적어주세요." };
    if (dupOf === issue.seq) return { ok: false, error: "자기 자신을 원본으로 지정할 수 없습니다." };
    const origin = await prisma.issue.findUnique({
      where: { projectId_seq: { projectId: project.id, seq: dupOf } }, select: { id: true },
    });
    if (!origin) return { ok: false, error: `${dupOf}번 이슈가 없습니다.` };
    dupOriginId = origin.id;
  }

  const now = new Date();
  // ★ 여기까지 왔다 = 정말 바뀐다. 알림은 조기 반환들보다 반드시 뒤에
  const change = close ? `${to.name} (${CLOSE_REASON_LABEL[close]})` : `${from?.name ?? "?"} → ${to.name}`;
  /**
   * ★ 사유의 `@이름` — 코멘트와 같은 멘션 알림 (2026-12-09 · 사용자 문의 · `D-136-2`).
   *   불린 사람은 «상태 변경» 대신 «멘션» 한 통만 받는다(둘 다 보내면 같은 일로 벨이 두 번 울린다).
   */
  const mentioned = note ? findMentions(note, await people()).filter((id) => id !== actor.id) : [];
  const notifs = [
    ...notifyOps({
      issueId: issue.id, actorId: actor.id,
      kind: to.category === "CLOSED" ? "CLOSED" : "STATUS",
      title: change,
      to: (await recipients(issue.id, actor.id)).filter((id) => !mentioned.includes(id)),
    }),
    ...notifyOps({
      issueId: issue.id, actorId: actor.id, kind: "MENTION",
      title: `상태 변경 사유에서 이름을 불렀습니다 — ${change} · ${previewOf(note)}`, to: mentioned,
    }),
  ];
  const dupOps = dupOriginId
    ? [
        prisma.issueRelation.upsert({
          where: { fromIssueId_toIssueId_type: { fromIssueId: issue.id, toIssueId: dupOriginId, type: "DUPLICATE" as const } },
          create: { fromIssueId: issue.id, toIssueId: dupOriginId, type: "DUPLICATE" as const, createdById: actor.id },
          update: {},
        }),
        prisma.issueHistory.create({ data: historyRow(issue.id, "relation", null, `${dupOf}번의 중복`, actor) }),
      ]
    : [];

  await prisma.$transaction([
    ...dupOps,
    ...notifs,
    ...watchOps(issue.id, [actor.id, ...mentioned]),
    prisma.issue.update({
      where: { id: issue.id },
      data: {
        statusId, statusChangedAt: now,
        // 종결에서 빠져나오면 사유를 비운다
        closeReason: to.category === "CLOSED" ? close : null,
        ...(nextFixedVersion !== undefined ? { fixedVersion: nextFixedVersion } : {}),
        ...(to.category === "RESOLVED" && !issue.resolvedAt ? { resolvedAt: now } : {}),
        // Answered 는 '누가 답했는지'를 자동으로 찍는다 (FR-208)
        ...(to.code === "ANSWERED" ? { answeredById: actor.id, answeredByRole: actor.role, answeredAt: now } : {}),
      },
    }),
    prisma.issueHistory.create({
      data: {
        ...historyRow(issue.id, "status", from?.name ?? null, close ? `${to.name} (${CLOSE_REASON_LABEL[close]})` : to.name, actor, note || null),
        changedAt: now,
      },
    }),
  ]);

  revalidateIssue(project.key, issue.seq);
  return { ok: true, changed: true, from: from?.name, to: close ? `${to.name} (${CLOSE_REASON_LABEL[close]})` : to.name };
}
