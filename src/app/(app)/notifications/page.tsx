import { PageHeader } from "@/components/PageHeader";
import { Shell } from "@/components/Shell";
import { requireUser } from "@/lib/auth";
import { contextProjectKey } from "@/lib/project";
import Link from "@/components/Link";
import { NotifEnvelope } from "@/components/NotifEnvelope";
import { NotifViewField } from "@/components/NotifViewField";
import { KIND_LABEL, NOTIF_TABS, notifTab, type NotifKind } from "@/lib/notif-kinds";
import { listNotifs, unreadByTab } from "@/lib/notif-query";
import { prisma } from "@/lib/prisma";
import { Avatar, formatDateTime, issueNo } from "@/lib/ui";

import { openNotification, readAllNotifications, toggleNotificationRead } from "./actions";
import { NotifProjectSelect } from "./NotifProjectSelect";

export const metadata = { title: "알림 · IssueTracker" };

/**
 * 알림 전체 목록.
 *
 * 벨 드롭다운은 최근 10건만 보여준다. 그걸 넘어가면 볼 곳이 필요하다 —
 * 없으면 사람들은 넘친 알림을 "사라졌다" 로 받아들인다.
 */
export default async function NotificationsPage({ searchParams }: {
  /** ★ 걸치고 있는 프로젝트 — 벨의 `전부 보기` 가 데려온다 (A-87) · 거르기 조건 kind · unread · p (M-101~M-104) */
  searchParams: Promise<{ from?: string; kind?: string; unread?: string; p?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const key = await contextProjectKey(sp.from);

  const tab = notifTab(sp.kind);
  const unreadOnly = sp.unread === "1";
  const projects = await prisma.project.findMany({
    where: { status: "ACTIVE" }, select: { key: true, name: true }, orderBy: { id: "asc" },
  });
  // 모르는 프로젝트 키는 버린다 — 0건 화면에 이상한 조건이 남지 않게
  const project = projects.some((x) => x.key === sp.p) ? sp.p! : null;
  const f = { tab: tab.key, unreadOnly, project };

  /**
   * ★ **안 읽음 수는 따로 센다** (2026-09-11 · M-44) — 가져온 200건 안에서 세면 벨 배지와 숫자가 달라진다.
   *   ★ 2026-11-23 — 탭마다(프로젝트 필터 반영) 센다. 머리의 «안 읽음 N건» 은 여전히 **전체** 기준(벨과 같은 수).
   */
  const [rows, counts, unread] = await Promise.all([
    listNotifs(user.id, f, 200),
    unreadByTab(user.id, project),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);

  /** 조건 하나만 바꾼 주소 — 목록 필터와 같은 방식(주소가 곧 화면) */
  const url = (patch: { kind?: string | null; unread?: boolean; p?: string | null }) => {
    const q = new URLSearchParams();
    const k = patch.kind !== undefined ? patch.kind : tab.key;
    const u = patch.unread !== undefined ? patch.unread : unreadOnly;
    const pp = patch.p !== undefined ? patch.p : project;
    if (sp.from) q.set("from", sp.from);
    if (k && k !== "all") q.set("kind", k);
    if (u) q.set("unread", "1");
    if (pp) q.set("p", pp);
    const s = q.toString();
    return s ? `/notifications?${s}` : "/notifications";
  };
  const inView = counts[tab.key] ?? 0;
  const scope = [project, tab.key !== "all" ? tab.label : null].filter(Boolean).join(" · ");

  return (
    <Shell projectKey={key}>
      <PageHeader title="알림" sub={unread > 0 ? `안 읽음 ${unread}건` : undefined} />

      <main className="notif">
        <p className="notif-hint">
          <b>지켜보는 이슈</b>에 생긴 일이 여기 뜹니다 — 상태 변경 · 종결 · 코멘트 · 담당 배정 · 멘션.
          받고 싶지 않으면 <b>이슈 화면에서 구독을 해제</b>하세요. 해제하면 코멘트를 달아도 다시 붙지 않습니다.
          <span className="dim"> 메일은 아직 없습니다 — 사내 서버로 옮기면 붙습니다.</span>
        </p>

        {/* ★ 종류 탭 (2026-11-23 · 앱 의견 · M-101) — 숫자는 그 종류의 안 읽음(프로젝트 필터 반영) */}
        <nav className="nf-tabs" aria-label="알림 종류">
          {NOTIF_TABS.map((t) => (
            <Link key={t.key} href={url({ kind: t.key })}
              className={`nf-tab${t.key === tab.key ? " on" : ""}`} aria-current={t.key === tab.key ? "page" : undefined}>
              {t.label}
              <span className={`nf-tn${counts[t.key] ? "" : " z"}`}>{counts[t.key] ?? 0}</span>
            </Link>
          ))}
        </nav>

        <div className="nf-bar">
          {/* ★ 프로젝트 (M-103) — 고르면 그 프로젝트의 알림만 */}
          <NotifProjectSelect value={project ?? ""}
            options={projects.map((x) => ({ value: x.key, label: `${x.key} · ${x.name}`, href: url({ p: x.key }) }))}
            allHref={url({ p: null })} />
          {/* ★ 안 읽음만 (M-102) — NOT · 사이드탭과 같은 스위치 */}
          <Link href={url({ unread: !unreadOnly })} className={`nf-sw${unreadOnly ? " on" : ""}`}
            role="switch" aria-checked={unreadOnly}>
            안 읽음만
            <span className="nf-sw-tr"><span className="nf-sw-kn" /></span>
          </Link>
          <span className="nf-sp" />
          {/* ★ 이 목록 모두 읽음 (M-104) — 지금 탭 · 프로젝트의 안 읽은 것만. 다른 종류는 그대로 */}
          <form action={readAllNotifications}>
            <input type="hidden" name="kind" value={tab.key} />
            <input type="hidden" name="p" value={project ?? ""} />
            <button type="submit" className="btn-ghost sm" disabled={inView === 0}>
              {inView > 0 ? `${scope ? `${scope} ` : ""}${inView}건 모두 읽음` : "모두 읽음"}
            </button>
          </form>
        </div>

        {rows.length === 0 ? (
          <p className="empty">{unreadOnly ? "안 읽은 알림이 없습니다." : "알림이 없습니다."}</p>
        ) : (
          <ul className="notif-list">
            {rows.map((n) => (
              <li key={n.id} className={n.readAt ? "read" : "unread"}>
                {/* ★ 왼쪽 점 = 읽음 ↔ 안 읽음 (2026-11-23 · 사용자 지시 · M-105 정정) — 예전엔 줄 끝 ✓/● 버튼이었다 */}
                <form action={toggleNotificationRead} className="nf-mark">
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="read" value={n.readAt ? "0" : "1"} />
                  <button type="submit" className="nf-dotbtn"
                    title={n.readAt ? "안 읽음으로 되돌리기" : "읽음으로 표시"}
                    aria-label={n.readAt ? "안 읽음으로 되돌리기" : "읽음으로 표시"}>
                    <NotifEnvelope read={!!n.readAt} />
                  </button>
                </form>
                <form action={openNotification} className="nf-open">
                  <input type="hidden" name="id" value={n.id} />
                  <NotifViewField />
                  <button type="submit">
                    {/* ★ 번호는 프로젝트 접두어와 함께 (M-103) — 숫자만으로는 어느 프로젝트 이슈인지 모른다 */}
                    <span className="nf-seq">{issueNo(n.issue.project.issuePrefix, n.issue.seq)}</span>
                    <span className="nf-body">
                      <span className="nf-t">{n.title}</span>
                      <span className="nf-issue">{n.issue.title}</span>
                    </span>
                    <span className="nf-meta">
                      <span className={`nb-k k-${n.kind}`}>{KIND_LABEL[n.kind as NotifKind]}</span>
                      <Avatar name={n.actor.name} color={n.actor.team?.color} size={17} />
                      {n.actor.name}
                      <span className="nf-time">{formatDateTime(n.createdAt)}</span>
                    </span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}

        {/* ★ 잘렸으면 잘렸다고 말한다 (M-45) — 이제 지금 조건의 결과 기준 */}
        {rows.length >= 200 && (
          <p className="notif-hint" style={{ marginTop: 12, textAlign: "center" }}>
            최근 <b>200건</b>만 보여줍니다. 지난 것은 이슈 화면에 그대로 남아 있습니다.
          </p>
        )}
      </main>
    </Shell>
  );
}
