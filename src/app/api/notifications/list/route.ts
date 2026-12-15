import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { listNotifs, unreadByTab } from "@/lib/notif-query";
import { issueNo } from "@/lib/ui";

/**
 * 벨 창의 목록 — 종류 탭 · 안 읽음만 (2026-11-23 · `M-106`).
 * ★ 벨은 레이아웃에 있어서 탭을 누를 때 화면을 옮기면 안 된다 → 창이 여기서 받아 다시 그린다.
 *   조건은 알림 화면과 같은 `notif-query.ts` 다.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const f = { tab: q.get("kind"), unreadOnly: q.get("unread") === "1" };
  const [rows, counts] = await Promise.all([listNotifs(user.id, f, 30), unreadByTab(user.id)]);
  return NextResponse.json({
    counts,
    rows: rows.map((n) => ({
      id: n.id, kind: n.kind, title: n.title, read: !!n.readAt, at: n.createdAt.toISOString(),
      no: issueNo(n.issue.project.issuePrefix, n.issue.seq),
      actor: n.actor.name, color: n.actor.team?.color ?? null,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
