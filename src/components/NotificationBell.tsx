import { NotifPanel, type PanelRow } from "@/components/NotifPanel";
import { NotifWatch } from "@/components/NotifWatch";

import { requireUser } from "@/lib/auth";
import { listNotifs, unreadByTab } from "@/lib/notif-query";
import { prisma } from "@/lib/prisma";
import { issueNo } from "@/lib/ui";

/**
 * 상단바의 알림 벨 (요구사항서 07 · docs/05 §16.5).
 *
 * ★ `<details>` 무JS 드롭다운. 목록 툴바·저장된 필터와 같은 방식이라 새로 배울 게 없다.
 * ★ 상단바가 두 곳이다 — `PageHeader` 와 `admin/AdminTabs`. 둘 다 이걸 쓴다.
 *   안 그러면 설정 화면에서 벨이 사라져서 "알림이 없어졌다" 로 읽힌다.
 *
 * 메일은 없다 (`docs/13` D-11). 서버가 개인 맥이라 꺼져 있는 동안의 알림이 사라진다.
 */
export async function NotificationBell({ projectKey }: {
  /** 프로젝트 밖 화면(전역 설정)에서 쓸 기본 프로젝트 — `전부 보기` 가 데려간다 (A-87) */
  projectKey?: string | null;
} = {}) {
  const user = await requireUser();

  // ★ 2026-11-23 — 창 안쪽(탭 · 안 읽음만 · ✓/●)은 `NotifPanel`(클라이언트). 처음 그림은 여기서 넘긴다 (M-106)
  const [unread, rows, counts] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    listNotifs(user.id, {}, 30),
    unreadByTab(user.id),
  ]);
  const initial: PanelRow[] = rows.map((n) => ({
    id: n.id, kind: n.kind, title: n.title, read: !!n.readAt, at: n.createdAt.toISOString(),
    no: issueNo(n.issue.project.issuePrefix, n.issue.seq), actor: n.actor.name, color: n.actor.team?.color ?? null,
  }));

  return (
    <details className="dd nb">
      {/* ★ 열어둔 화면에서도 새 알림이 도착하게 한다 (2026-09-11).
          아무것도 그리지 않는다 — 숫자만 지켜보다 달라지면 벨을 다시 받는다. */}
      <NotifWatch unread={unread} />
      <summary title={unread > 0 ? `안 읽은 알림 ${unread}건` : "알림"} aria-label="알림">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" />
        </svg>
        {unread > 0 && <span className="nb-badge">{unread > 99 ? "99+" : unread}</span>}
      </summary>

      {/* ★ 새 알림이 오면(가장 최근 id 가 바뀌면) 창을 새로 그린다 — 열어 둔 화면도 새 알림이 보이게(M-46).
          읽음을 바꾼 것만으로는 다시 그리지 않는다 — 고른 탭이 «전체» 로 돌아가지 않게 */}
      <NotifPanel key={initial[0]?.id ?? 0} initial={initial} counts={counts} fallbackKey={projectKey} />
    </details>
  );
}
