import Link from "@/components/Link";

import { GlobalAdminFrame } from "../GlobalAdminFrame";
import { AdminSection } from "@/components/admin/AdminSection";
import { FEEDBACK_STATUS, kindLabel, safeInternalPath, statusLabel } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { Avatar, formatFull } from "@/lib/ui";

import { setFeedbackStatus } from "../actions";

export const metadata = { title: "의견 · IssueTracker" };

const TABS = [
  { v: "NEW", label: "새 의견" }, { v: "DOING", label: "처리 중" },
  { v: "DONE", label: "반영됨" }, { v: "HOLD", label: "보류" }, { v: "ALL", label: "전체" },
] as const;

/**
 * 받은 의견 (`docs/11` `F-06`~ · 2026-12-03 정리 `F-11`) — **처리 상태로 나눠 본다.**
 * 의견마다 상태 버튼(받음 · 처리 중 · 반영됨 · 보류). 보낸 사람은 «의견 보내기» 화면에서 그 상태를 본다.
 */
export default async function FeedbackAdminPage({ searchParams }: {
  searchParams: Promise<{ from?: string; tab?: string }>;
}) {
  const { from, tab: rawTab } = await searchParams;
  const tab = TABS.some((t) => t.v === rawTab) ? rawTab! : "NEW";
  const [rows, counts] = await Promise.all([
    prisma.feedback.findMany({
      where: tab === "ALL" ? {} : { status: tab },
      orderBy: { id: "desc" }, take: 300,
      include: { user: { select: { name: true, loginId: true, team: { select: { name: true, color: true } } } } },
    }),
    prisma.feedback.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const n = (v: string) => v === "ALL" ? counts.reduce((a, c) => a + c._count._all, 0) : counts.find((c) => c.status === v)?._count._all ?? 0;
  const q = (t: string) => `/admin/feedback?${new URLSearchParams({ ...(from ? { from } : {}), tab: t })}`;

  return (
    <GlobalAdminFrame from={from}>
      <main className="admin">
        <AdminSection title="받은 의견" count={n("ALL")} sub="사이드바의 «의견 보내기» 로 들어온 것 · 보낸 사람은 처리 상태를 볼 수 있습니다">
          <nav className="fb-tabs">
            {TABS.map((t) => (
              <Link key={t.v} href={q(t.v)} className={t.v === tab ? "on" : undefined}>
                {t.label} <span>{n(t.v)}</span>
              </Link>
            ))}
          </nav>
          {rows.length === 0 ? (
            <p className="adm-empty">여기에 있는 의견이 없습니다.</p>
          ) : (
            <ul className="fb-list">
              {rows.map((r) => {
                const page = safeInternalPath(r.page);
                return (
                  <li key={r.id} className={r.status === "NEW" ? "" : "read"}>
                    <div className="fb-meta">
                      <Avatar name={r.user.name} color={r.user.team?.color} size={20} />
                      <b>{r.user.name}</b>
                      <span className="fb-dim">{formatFull(r.createdAt)}</span>
                      {kindLabel(r.kind) && <span className="fb-kind">{kindLabel(r.kind)}</span>}
                      {page && <Link href={page} className="fb-page" title="보내던 순간 보고 있던 화면">{page}</Link>}
                      <span className="spacer" />
                      <form action={setFeedbackStatus} className="fb-stbtns">
                        <input type="hidden" name="id" value={r.id} />
                        {FEEDBACK_STATUS.map((s) => (
                          <button key={s.v} type="submit" name="status" value={s.v}
                            className={s.v === r.status ? `on st-${s.v}` : undefined} aria-pressed={s.v === r.status}>
                            {statusLabel(s.v)}
                          </button>
                        ))}
                      </form>
                    </div>
                    <p className="fb-body">{r.body}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </AdminSection>
      </main>
    </GlobalAdminFrame>
  );
}
