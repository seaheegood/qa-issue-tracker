import "server-only";

import { historyRow } from "@/lib/history";
import { JIRA_KEY_RE, normalizeJiraKey } from "@/lib/jira";
import type { Actor } from "@/lib/ops/write";
import { notifWhere } from "@/lib/notif-query";
import { prisma } from "@/lib/prisma";
import { revalidateIssue } from "@/lib/revalidate";
import { ALLOWED_TYPES, formatBytes, MAX_BYTES, openStored } from "@/lib/storage";

/**
 * 4단계 — 첨부 · 지라 키 · 저장된 필터 · 알림의 **핵심** (2026-11-17 · `MC-41`~`MC-44`).
 * 웹과 같은 규칙을 한 곳에 둔다. 첨부와 지라 키는 웹 서버 액션도 이걸 부른다.
 */
/** 이 파일의 함수는 프로젝트의 id · key 만 쓴다 */
type Project = { id: number; key: string };
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ── 첨부 ──────────────────────────────────────────────────

/** 올릴 파일 하나 — 저장 방법(`store`)은 부르는 쪽이 정한다(웹은 File, MCP 는 바이트) */
export type Upload = { name: string; type: string; size: number; store: (projectKey: string) => Promise<string> };

/**
 * 이슈 본문 첨부 올리기 — 형식 · 크기를 **전부 먼저** 보고(하나라도 안 되면 하나도 안 올린다),
 * 파일마다 첨부 행 + 변경 이력 한 줄. `maxBytes` 는 부르는 쪽 상한(MCP 는 본문에 base64 로 실려 오므로 더 작다).
 */
export async function uploadAttachmentsOp(
  actor: Actor, project: Project, seq: number, files: Upload[], maxBytes = MAX_BYTES,
  /** ★ 코멘트에 붙일 때 (2026-12-01 · 사용자 제보 · `MC-48`) — 그 이슈의 코멘트 · **내가 쓴 것**만. 없으면 이슈 본문 첨부 */
  commentId?: number | null,
): Promise<R<{ names: string[] }>> {
  const issue = await prisma.issue.findUnique({ where: { projectId_seq: { projectId: project.id, seq } }, select: { id: true } });
  if (!issue) return { ok: false, error: "이슈를 찾을 수 없습니다." };
  if (commentId) {
    const err = await checkCommentTarget(actor, issue.id, commentId);
    if (err) return { ok: false, error: err };
  }
  if (files.length === 0) return { ok: false, error: "파일을 선택하세요." };
  for (const f of files) {
    if (f.size > maxBytes) return { ok: false, error: `${f.name} — 파일이 너무 큽니다 (최대 ${formatBytes(maxBytes)})` };
    if (!ALLOWED_TYPES.has(f.type)) return { ok: false, error: `${f.name} — 올릴 수 없는 형식입니다 (${f.type || "알 수 없음"})` };
  }
  for (const f of files) {
    const storedPath = await f.store(project.key);
    const name = f.name.slice(0, 255);
    // 코멘트 첨부는 웹과 같다 — 첨부 행만(코멘트 자체가 기록이라 이력 줄은 안 쓴다 · `addCommentOp`)
    if (commentId) {
      await prisma.attachment.create({
        data: { commentId, fileName: name, storedPath, mimeType: f.type, sizeBytes: f.size, uploadedById: actor.id },
      });
      continue;
    }
    await prisma.$transaction([
      prisma.attachment.create({
        data: { issueId: issue.id, fileName: name, storedPath, mimeType: f.type, sizeBytes: f.size, uploadedById: actor.id },
      }),
      // 첨부도 이슈의 변경이다
      prisma.issueHistory.create({ data: historyRow(issue.id, "attachment", null, name, actor) }),
    ]);
  }
  revalidateIssue(project.key, seq);
  return { ok: true, names: files.map((f) => f.name) };
}

/** 코멘트에 붙여도 되나 — 그 이슈의 코멘트이고 내가 쓴 것. 안 되면 이유 */
export async function checkCommentTarget(actor: Actor, issueId: number, commentId: number): Promise<string | null> {
  const c = await prisma.comment.findUnique({ where: { id: commentId }, select: { issueId: true, authorId: true } });
  if (!c || c.issueId !== issueId) return "그 이슈의 코멘트가 아닙니다 — add_comment 가 돌려준 commentId 를 넣으세요.";
  if (c.authorId !== actor.id) return "내가 쓴 코멘트에만 파일을 붙일 수 있습니다.";
  return null;
}

// ── 지라 키 적어 두기 (0단계 · J-23) ─────────────────────────

/**
 * 이미 지라에 있는 건을 **잇기만** 한다(토큰 불필요). 비우면 끊는다.
 * ★ 이 앱에서 **보낸** 티켓은 비우는 것도 바꾸는 것도 막는다(`J-30`).
 */
export async function setJiraKeyOp(actor: Actor, project: Project, seq: number, rawKey: string): Promise<R<{ message: string }>> {
  const raw = normalizeJiraKey(rawKey);
  if (raw && !JIRA_KEY_RE.test(raw)) return { ok: false, error: "지라 키 모양이 아닙니다 (예: PROJ-123)." };
  const issue = await prisma.issue.findUnique({
    where: { projectId_seq: { projectId: project.id, seq } },
    select: { id: true, seq: true, jiraKey: true, jiraSentAt: true },
  });
  if (!issue) return { ok: false, error: "이슈를 찾을 수 없습니다." };
  if (issue.jiraSentAt) return { ok: false, error: "이 앱에서 보낸 티켓입니다. 고칠 일이 있으면 코멘트에 적어 주세요." };
  if ((issue.jiraKey ?? "") === raw) return { ok: true, message: "바뀐 것이 없습니다" };
  await prisma.$transaction([
    prisma.issue.update({ where: { id: issue.id }, data: { jiraKey: raw || null } }),
    prisma.issueHistory.createMany({ data: [historyRow(issue.id, "jira", issue.jiraKey, raw || null, actor)] }),
  ]);
  revalidateIssue(project.key, issue.seq);
  return { ok: true, message: raw ? `${raw} 로 이어 두었습니다` : "연결을 끊었습니다" };
}

// ── 저장된 필터 ───────────────────────────────────────────

/** 내 것 + 공유된 것 — 웹 목록의 «저장된 필터» 와 같은 범위 */
export async function savedFilters(userId: number, project: Project) {
  const rows = await prisma.savedFilter.findMany({
    where: { projectId: project.id, OR: [{ ownerId: userId }, { isShared: true }] },
    include: { owner: { select: { name: true, loginId: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((f) => ({
    name: f.name, query: f.query, shared: f.isShared,
    owner: `${f.owner.name}(${f.owner.loginId})`, mine: f.ownerId === userId,
  }));
}

// ── 알림 ──────────────────────────────────────────────────

export async function myNotifications(userId: number, opts: { unreadOnly?: boolean; limit?: number; kind?: string }) {
  const rows = await prisma.notification.findMany({
    // ★ 종류 탭은 웹(알림 화면 · 벨 창)과 같은 묶음 — `notif-query.ts` (2026-11-23 · M-101)
    where: notifWhere(userId, { tab: opts.kind, unreadOnly: opts.unreadOnly }),
    orderBy: { id: "desc" },
    take: Math.min(Math.max(opts.limit ?? 30, 1), 100),
    include: {
      actor: { select: { name: true, loginId: true } },
      issue: { select: { seq: true, title: true, project: { select: { key: true, issuePrefix: true } } } },
    },
  });
  const unread = await prisma.notification.count({ where: { userId, readAt: null } });
  return {
    unread,
    items: rows.map((n) => ({
      id: n.id, kind: n.kind, title: n.title, read: !!n.readAt, at: n.createdAt.toISOString(),
      by: `${n.actor.name}(${n.actor.loginId})`,
      project: n.issue.project.key,
      issue: `${n.issue.project.issuePrefix ? `${n.issue.project.issuePrefix}-` : ""}${n.issue.seq}`,
      issueTitle: n.issue.title,
      // 일괄 알림은 이슈 하나가 아니라 «그 N건의 목록» 을 가리킨다
      link: n.href ?? `/p/${n.issue.project.key}/issues/${n.issue.seq}`,
    })),
  };
}

/** 읽음 — 내 알림만. `ids` 가 없으면 전부 */
export async function readNotifications(userId: number, ids?: number[]) {
  const { count } = await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  return { marked: count };
}

// ── 첨부 내용 (MCP · 2026-11-17 · MC-45) ─────────────────────

/** Claude 가 이미지로 볼 수 있는 형식 — AVIF 는 받지 않는다 */
const VIEWABLE_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const TEXT_TYPES = new Set(["text/plain", "text/csv", "text/markdown", "text/html"]);   // md · html 은 원문 글자로 (D-48-1)
export const ATTACH_IMAGE_MAX = 5 * 1024 * 1024;
export const ATTACH_TEXT_MAX = 200 * 1024;

export type AttachmentView =
  | { kind: "image"; meta: AttachmentMeta; base64: string; mimeType: string }
  | { kind: "text"; meta: AttachmentMeta; text: string; truncated: boolean }
  | { kind: "info"; meta: AttachmentMeta; reason: string };
type AttachmentMeta = { id: number; name: string; type: string; bytes: number; issue: number; on: "issue" | "comment" };

/**
 * 첨부 하나의 **내용** — 이미지는 그대로, 글(로그 · CSV)은 글자로, 나머지는 정보만.
 * ★ 그 프로젝트의 이슈(또는 그 이슈의 코멘트)에 붙은 것만 연다 — 번호만 바꿔 다른 프로젝트 첨부를 못 연다.
 * ★ 글은 UTF-8 로 읽고, 깨지면(옛 엑셀 로그 등) EUC-KR 로 한 번 더 읽는다.
 */
export async function readAttachment(project: Project, attachmentId: number): Promise<AttachmentView | null> {
  const att = await prisma.attachment.findFirst({
    where: {
      id: attachmentId,
      OR: [{ issue: { projectId: project.id } }, { comment: { issue: { projectId: project.id } } }],
    },
    include: { issue: { select: { seq: true } }, comment: { select: { issue: { select: { seq: true } } } } },
  });
  if (!att) return null;
  const meta: AttachmentMeta = {
    id: att.id, name: att.fileName, type: att.mimeType, bytes: att.sizeBytes,
    issue: att.issue?.seq ?? att.comment?.issue.seq ?? 0, on: att.issue ? "issue" : "comment",
  };
  const web = `웹에서 여세요 — /p/${project.key}/issues/${meta.issue}`;

  if (VIEWABLE_IMAGES.has(att.mimeType)) {
    if (att.sizeBytes > ATTACH_IMAGE_MAX) return { kind: "info", meta, reason: `이미지가 ${formatBytes(ATTACH_IMAGE_MAX)} 보다 큽니다. ${web}` };
    const buf = await openStored(att.storedPath);
    if (!buf) return { kind: "info", meta, reason: "파일 실물이 없습니다(지워졌거나 옮겨짐)." };
    return { kind: "image", meta, base64: buf.toString("base64"), mimeType: att.mimeType };
  }
  if (TEXT_TYPES.has(att.mimeType)) {
    const buf = await openStored(att.storedPath);
    if (!buf) return { kind: "info", meta, reason: "파일 실물이 없습니다(지워졌거나 옮겨짐)." };
    const head = buf.subarray(0, ATTACH_TEXT_MAX);
    let text = new TextDecoder("utf-8").decode(head).replace(/^﻿/, "");
    const broken = (text.match(/�/g) ?? []).length;
    if (broken > 0 && broken > text.length / 200) text = new TextDecoder("euc-kr").decode(head);
    return { kind: "text", meta, text, truncated: buf.length > ATTACH_TEXT_MAX };
  }
  return {
    kind: "info", meta,
    reason: `${att.mimeType || "이 형식"} 은 아직 Claude 로 내용을 못 넘깁니다(이미지 · 텍스트 · 로그 · CSV 만). ${web}`,
  };
}
