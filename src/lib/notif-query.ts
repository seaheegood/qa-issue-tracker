import "server-only";

import { prisma } from "@/lib/prisma";
import { notifTab, NOTIF_TABS, type NotifKind } from "@/lib/notif-kinds";

/**
 * 알림 고르기 — 알림 화면 · 벨 창(API) · 읽음 처리 · MCP 가 **같은 조건**을 쓴다 (2026-11-23 · `M-101`~`M-106`).
 * ★ 조건을 화면마다 따로 만들면 «멘션 3건 모두 읽음» 이 다른 종류까지 지우는 식으로 어긋난다 — `buildWhere` 를 한 곳에 둔 것과 같은 이유.
 */
export type NotifFilter = { tab?: string | null; unreadOnly?: boolean; project?: string | null };

export function notifWhere(userId: number, f: NotifFilter) {
  const kinds = notifTab(f.tab).kinds;
  return {
    userId,
    ...(kinds ? { kind: { in: kinds } } : {}),
    ...(f.unreadOnly ? { readAt: null } : {}),
    ...(f.project ? { issue: { project: { key: f.project } } } : {}),
  };
}

/** 줄에 필요한 것 — 번호는 프로젝트 접두어와 함께(`SHOP-63` · `M-103`) */
export async function listNotifs(userId: number, f: NotifFilter, take: number) {
  return prisma.notification.findMany({
    where: notifWhere(userId, f),
    orderBy: { id: "desc" },
    take,
    include: {
      issue: { select: { seq: true, title: true, project: { select: { key: true, issuePrefix: true } } } },
      actor: { select: { name: true, team: { select: { color: true } } } },
    },
  });
}

/** 탭마다 안 읽은 수(프로젝트 필터 반영) — 탭 옆 숫자 */
export async function unreadByTab(userId: number, project?: string | null) {
  const rows = await prisma.notification.groupBy({
    by: ["kind"],
    where: notifWhere(userId, { unreadOnly: true, project }),
    _count: { _all: true },
  });
  const byKind = new Map(rows.map((r) => [r.kind as NotifKind, r._count._all]));
  const all = [...byKind.values()].reduce((n, c) => n + c, 0);
  return Object.fromEntries(NOTIF_TABS.map((t) => [
    t.key,
    t.kinds ? t.kinds.reduce((n, k) => n + (byKind.get(k) ?? 0), 0) : all,
  ])) as Record<string, number>;
}

/** 지금 조건의 안 읽은 것만 읽음 — 다른 종류 · 다른 프로젝트는 그대로 (`M-104`) */
export async function readAllIn(userId: number, f: NotifFilter) {
  const { count } = await prisma.notification.updateMany({
    where: { ...notifWhere(userId, f), readAt: null },
    data: { readAt: new Date() },
  });
  return count;
}

/** 한 건 읽음 / 안 읽음 — 내 알림만 (남의 id 는 0건으로 끝난다 · `M-105`) */
export async function setNotifRead(userId: number, id: number, read: boolean) {
  const { count } = await prisma.notification.updateMany({
    where: { id, userId },
    data: { readAt: read ? new Date() : null },
  });
  return count;
}
