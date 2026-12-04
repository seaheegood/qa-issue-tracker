import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * 엑셀 + 첨부 묶음 (2026-11-17 · 사용자 지시 · `X-31`~`X-36`).
 *
 * ★ **이슈 본문 첨부만** — 코멘트에 단 첨부는 넣지 않는다 (사용자 결정 · `X-32`).
 * ★ 어떤 이슈가 들어가는지는 엑셀과 **같은 조건**(`buildWhere`)이 정한다 — 창의 목록과 파일이 같은 이슈를 본다.
 */

/** 묶음 하나의 상한. zip 을 메모리에 통째로 만들기 때문이다 (`src/lib/zip.ts`) — 넘으면 범위를 줄이라고 한다 (X-35) */
export const ATTACH_ZIP_MAX = 300 * 1024 * 1024;

/** 본문 첨부 — `issueId` 가 있고 코멘트에 매이지 않은 것 */
export const BODY_ATTACHMENT = { commentId: null } as const;

export type AttachSummary = { seq: number; count: number; bytes: number };

/** 조건에 맞는 이슈 중 **본문 첨부가 있는 것만** — 번호 · 개수 · 크기 (번호 차례) */
export async function attachmentSummary(where: Prisma.IssueWhereInput): Promise<AttachSummary[]> {
  const issues = await prisma.issue.findMany({
    where: { ...where, attachments: { some: BODY_ATTACHMENT } },
    orderBy: { seq: "asc" },
    select: { seq: true, attachments: { where: BODY_ATTACHMENT, select: { sizeBytes: true } } },
  });
  return issues.map((i) => ({
    seq: i.seq,
    count: i.attachments.length,
    bytes: i.attachments.reduce((n, a) => n + a.sizeBytes, 0),
  }));
}

/**
 * zip 안의 파일 이름 — 폴더 밖으로 못 나가게 다듬고, 같은 이름이면 `(2)` 를 붙인다 (X-36).
 * `used` 는 폴더마다 하나씩 넘긴다.
 */
export function safeEntryName(raw: string, used: Set<string>): string {
  let name = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").trim() || "첨부";
  if (name.length > 120) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
    name = name.slice(0, 120 - ext.length) + ext;
  }
  if (!used.has(name.toLowerCase())) { used.add(name.toLowerCase()); return name; }
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 2; ; n++) {
    const cand = `${base}(${n})${ext}`;
    if (!used.has(cand.toLowerCase())) { used.add(cand.toLowerCase()); return cand; }
  }
}

/** 이미 압축된 형식은 다시 압축하지 않는다 (`zip` 의 store) */
export const isCompressed = (mime: string, name: string) =>
  /^(image\/(png|jpe?g|gif|webp)|video\/|audio\/|application\/(zip|gzip|x-7z|pdf))/.test(mime) ||
  /\.(png|jpe?g|gif|webp|zip|gz|7z|mp4|mov|pdf|xlsx|docx|pptx)$/i.test(name);
