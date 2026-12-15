import Link from "@/components/Link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { people } from "@/lib/people";
import type { ProjectRef } from "@/lib/project";
import type { SessionUser } from "@/lib/auth";
import { stepsOf, type StepGroup } from "@/lib/test-steps";
import { jiraBoxData } from "@/lib/jira";
import { ListNav, NavArrows } from "./IssueNav";
import { CopyRef } from "./CopyRef";
import { themedText } from "@/lib/color";
import { asksCloseReason, Avatar, CLOSE_REASON_LABEL, formatFull, issueNo } from "@/lib/ui";
import { ProjectField } from "@/components/ProjectField";

import { deleteIssue } from "./actions";
import { Attachments } from "./Attachments";
import { CommentForm } from "./CommentForm";
import { ActivityList, type StatusChange } from "./CommentList";
import { HistoryList } from "./HistoryList";
import { IssueEditor } from "./IssueEditor";
import { JiraBox } from "./JiraBox";
import { PropertyPanel, StatusField } from "./PropertyPanel";
import { SideDetails } from "./SideDetails";
import { Lightbox } from "./Lightbox";
import { AttachmentDownloads } from "./AttachmentDownloads";
import { WatchBox } from "./WatchBox";

/**
 * 이슈 상세의 **내용물**. 전체 페이지(`[seq]/page.tsx`)와 목록 옆 사이드 패널이
 * 이 한 컴포넌트를 함께 쓴다.
 *
 * ★ **왜 뺐나.** 상세를 두 곳에서 그리게 되면서, 복제하면 곧바로
 *   *"전체 화면에서는 되는데 패널에서는 안 되는 것"* 이 생긴다.
 *   `buildWhere()` 를 `issue-filter.ts` 한 곳에 둔 것과 같은 이유다 — **원본은 하나여야 한다.**
 *
 * ⚠️ **`me` · `project` 를 인자로 받는다.** `requireUser()`·`requireProject()` 는
 *   React `cache()` 로 감싸여 있지 않아, 여기서 다시 부르면 렌더마다 세션·프로젝트
 *   조회가 한 번씩 더 붙는다. 부르는 쪽이 이미 가진 값을 그대로 넘긴다.
 *
 * ⚠️⚠️ **`compact` 에서는 절대 `notFound()` 를 부르지 않는다.**
 *   패널은 목록 **안에** 그려지므로, 지워진 번호를 가리키는 옛 링크 하나에
 *   **목록이 통째로 404** 가 된다. 패널은 "찾을 수 없습니다 + 닫기" 를 그리고,
 *   `notFound()` 는 전체 페이지에만 남긴다.
 *
 * ⚠️ **여기서 부르는 서버 액션이 `redirect()` 로 끝나면 안 된다.**
 *   패널은 `…/issues?peek=1702` 에서 도는데, 액션이 `/p/{키}/issues/{번호}` 로
 *   보내버리면 **목록이 사라진다** — 패널로 여는 의미가 없어진다.
 *   `[seq]/actions.ts` 의 액션은 전부 `revalidateIssue()` 로 끝난다 (그 파일 머리 주석 참조).
 */

/** 주소 조각 → 이슈 번호. `PT-1702` 처럼 약자가 붙어 와도 숫자만 남긴다. */
export function parseSeq(raw: string): number | null {
  const n = Number(decodeURIComponent(raw).replace(/^\D+-?/, ""));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

/**
 * **필요할 때만** 도는 조회 둘.
 *
 * ★ 조건이 서로 다르다 — 이력은 `?history=1` 일 때만, 화면명 목록은 전체 페이지일 때만.
 *   예전엔 둘을 `compact` 하나로 묶었는데, 이력을 주소로 열게 되면서 갈라졌다.
 */
async function fullOnly(
  projectId: number,
  issueId: number,
  want: { history: boolean; screens: boolean },
) {
  const [histories, screenRows] = await Promise.all([
    want.history
      ? prisma.issueHistory.findMany({
      where: { issueId },
      orderBy: { id: "desc" },
      include: {
        changedBy: { select: { name: true, team: { select: { name: true, color: true } } } },
      },
    })
      : Promise.resolve([]),
    // 프로젝트 **전건** groupBy 다. 수정 폼의 `<datalist>` 를 채우는 데만 쓴다 —
    // 패널에서까지 돌릴 이유가 없다.
    want.screens
      ? prisma.issue.groupBy({
          by: ["legacyScreenName"],
          where: { projectId, legacyScreenName: { not: null } },
          _count: { _all: true },
          orderBy: { _count: { legacyScreenName: "desc" } },
        })
      : Promise.resolve([] as { legacyScreenName: string | null }[]),
  ]);
  return {
    histories,
    screens: screenRows.map((r) => r.legacyScreenName!).filter(Boolean),
  };
}

export async function IssueDetailBody({
  me,
  project,
  seq,
  compact = false,
  closeHref,
  showHistory = false,
  historyHref,
  nav,
  jiraNotice,
}: {
  /** 등록 직후 자동 전송 결과 (`?jira=ok:KEY` · `fail:이유`) — 전체 페이지에서만 (`J-36`) */
  jiraNotice?: string | null;
  me: SessionUser;
  project: ProjectRef;
  seq: number;
  /** 목록 옆 사이드 패널로 그리는가 */
  compact?: boolean;
  /** `compact` 일 때 우상단 닫기 링크 (목록 주소에서 `?peek` 만 뺀 것) */
  closeHref?: string;
  /**
   * 변경 이력을 펼쳤나 (`?history=1`).
   *
   * ★★ **주소가 정한다** (2026-09-17 · 사용자 지시 — *"변경이력을 윗부분에 버튼으로 분리"*).
   *   그래서 **사이드 패널에서도 같은 방식으로 열린다** — 예전엔 패널이 이력을
   *   아예 안 불러오고 *"N건의 변경 기록이 있습니다"* 만 보여줬다.
   * ★ 안 켜면 질의가 **안 나간다.** 이력은 상한이 없는 목록이라 오래된 이슈일수록 길다.
   * ⚠️ `?history` 는 **필터가 아니다** — `buildWhere()` 가 모르는 값이라
   *   엑셀·저장된 필터가 흔들리지 않는다 (`I-75` 와 같은 규칙).
   */
  showHistory?: boolean;
  /** 이력을 열고 닫는 주소. 안 주면 버튼을 안 그린다 */
  historyHref?: { open: string; close: string };
  /** `compact` 일 때 패널 머리의 ‹ › — 목록 페이지가 같은 필터 · 정렬로 계산해 준다 (D-131) */
  nav?: { prev?: string; next?: string; pos?: string };
}) {
  // project_id 로 먼저 좁힌다. 번호만으로 찾으면 다른 프로젝트 이슈가 열린다.
  const issue = await prisma.issue.findUnique({
    where: { projectId_seq: { projectId: project.id, seq } },
    include: {
      status: true,
      priority: true,
      environment: true,
      system: true,
      round: true,
      platforms: { include: { platform: true } },
      relationsFrom: { include: { toIssue: { select: { seq: true, title: true } } } },
      relationsTo: { include: { fromIssue: { select: { seq: true, title: true } } } },
      reporter: { select: { name: true, team: { select: { name: true, color: true } } } },
      assignee: { select: { name: true, team: { select: { name: true, color: true } } } },
      // 누가 지라로 보냈나 (`J-14`). 지라 쪽 등록자가 아니라 **버튼을 누른 사람**이다
      jiraSentBy: { select: { name: true } },
      // 변경 이력은 **건수만** 여기서 센다. 목록 자체는 전체 페이지에서만 가져온다
      // (상한이 없어서 오래된 이슈는 수십 줄이 된다).
      _count: { select: { histories: true } },
      // ★ 상태 변경만은 **늘 가져온다** — 활동에 사유와 함께 보인다 (2026-11-27 · `D-135`).
      //   이력 전체와 달리 한 이슈에 몇 건 안 된다(상태가 바뀐 횟수).
      histories: {
        // 상태 사유를 고친 줄(`status_note` · D-136-1)도 같이 — 활동에는 가장 최근 글을 보인다
        where: { field: { in: ["status", "status_note"] } },
        orderBy: { id: "desc" },
        select: {
          id: true, field: true, refId: true, changedById: true,
          oldValue: true, newValue: true, note: true, changedAt: true,
          changedBy: { select: { name: true, team: { select: { name: true, color: true } } } },
        },
      },
      attachments: {
        orderBy: { id: "asc" },
        include: { uploadedBy: { select: { name: true } } },
      },
      comments: {
        // 최신 코멘트가 위로. 답글은 부모 아래에 시간순으로 붙는다.
        where: { parentId: null },
        orderBy: { id: "desc" },
        include: {
          author: { select: { id: true, name: true, loginId: true, team: { select: { name: true, color: true } } } },
          legacyLastAuthor: { select: { name: true, team: { select: { name: true, color: true } } } },
          attachments: { orderBy: { id: "asc" } },
          replies: {
            orderBy: { id: "asc" },
            include: {
              author: { select: { id: true, name: true, loginId: true, team: { select: { name: true, color: true } } } },
              legacyLastAuthor: { select: { name: true, team: { select: { name: true, color: true } } } },
              attachments: { orderBy: { id: "asc" } },
            },
          },
        },
      },
    },
  });

  // ★★ 없는 번호. 패널은 **목록을 죽이지 않고** 자기 자리에서만 말한다.
  //   `notFound()` 는 `compact` 가 아닐 때만 — 즉 전체 페이지에서만 난다.
  if (!issue) {
    if (compact) return <PeekMissing seq={seq} project={project} closeHref={closeHref} />;
    notFound();
  }

  const steps = stepsOf(issue.precondition, issue.testPath);

  const [myTeam, statuses, transitions, priorities, environments, systems,
         rounds, platforms, persons, watcherRows, extra, jira, reasonLabels] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: me.id },
        select: { team: { select: { name: true, color: true } } },
      }),
      prisma.issueStatus.findMany({
        where: { projectId: project.id, isActive: true },
        orderBy: { sortOrder: "asc" },
      }),
      // 지금 상태에서 갈 수 있는 곳 (docs/13 D-01).
      // 목록 전체를 그린 뒤 화면에서 거르지 않는다 — 못 가는 곳은 애초에 안 내려보낸다.
      prisma.statusTransition.findMany({
        where: { projectId: project.id, fromStatusId: issue.statusId, isActive: true },
        select: { toStatusId: true, requireNote: true, noteLabel: true, noteHint: true },
      }),
      // ★ 상세는 **선택지 + 현재값 표시**를 겸한다 (A-71).
      //   고를 수 있는 것 = 켜진 것 + 이 이슈가 이미 들고 있는 값.
      //   현재값을 빼면 PropertyPanel 의 제어 `<select value={shown}>` 이 그 값을 못 찾아
      //   **첫 항목을 고른 것처럼 그린다** — 화면이 이슈의 값을 거짓말하게 된다.
      prisma.priority.findMany({
        where: { projectId: project.id, OR: [{ isActive: true }, { id: issue.priorityId }] },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.environment.findMany({
        where: { projectId: project.id, OR: [{ isActive: true }, { id: issue.environmentId }] },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.system.findMany({
        where: {
          projectId: project.id,
          OR: [{ isActive: true }, ...(issue.systemId ? [{ id: issue.systemId }] : [])],
        },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.round.findMany({
        where: {
          projectId: project.id,
          OR: [{ isActive: true }, ...(issue.roundId ? [{ id: issue.roundId }] : [])],
        },
        orderBy: { sortOrder: "asc" },
      }),
      // ★ 플랫폼은 더 위험하다 (A-73). 체크박스라 목록에서 빠지면 "안 고른 것"이 되고,
      //   다른 플랫폼을 하나 누르는 순간 setPlatforms 의 deleteMany 가
      //   **손댄 적 없는 연결까지 지운다.** 이 이슈가 물고 있는 것은 반드시 남긴다.
      prisma.platform.findMany({
        where: {
          projectId: project.id,
          OR: [{ isActive: true }, { issues: { some: { issueId: issue.id } } }],
        },
        orderBy: { sortOrder: "asc" },
      }),
      // ★ **담당자 후보 = 활성 사용자 전원** (2026-09-11 — 멤버 폐지).
      //   ★ 멘션 후보도 **같은 목록**이다. 예전엔 `people()` 을 두 번 불렀는데
      //     같은 질의를 두 번 돌린 것뿐이었다 — 한 번으로 줄였다.
      people(),
      // 구독자 (요구사항서 05).
      // ★ muted 까지 다 가져온다. 목록에서는 빼지만, **내 상태는 세 가지**라
      //   "껐다" 와 "한 번도 안 건드렸다" 를 구분해야 화면이 거짓말을 안 한다.
      prisma.issueWatcher.findMany({
        where: { issueId: issue.id },
        include: { user: { select: { id: true, name: true, team: { select: { color: true } } } } },
        orderBy: { id: "asc" },
      }),
      // ★ 이력은 **펼쳤을 때만** 가져온다 (2026-09-17). 화면명 목록은 수정 폼의
      //   `<datalist>` 용이라 전체 페이지에서만 — 두 조건이 다르므로 따로 넘긴다.
      fullOnly(project.id, issue.id, { history: showHistory, screens: !compact }),
      // ★ 지라 설정 한 벌 (2026-09-21). 조회는 `lib/jira.ts` 가 갖는다 —
      //   상세가 두 곳에서 그려지므로 화면이 직접 DB 를 보면 곧 한쪽만 고치게 된다.
      jiraBoxData(project.id, issue.jiraKey, me.id),
      // 활동의 사유 칸 이름(Developer Reason · QA Reason …) — 이력에는 이름이 안 남아 전이 규칙에서 찾는다 (`D-136`)
      prisma.statusTransition.findMany({
        where: { projectId: project.id, noteLabel: { not: null } },
        select: { fromStatusId: true, toStatusId: true, noteLabel: true },
      }),
    ]);

  // 상태를 화면이 쓰기 쉬운 모양으로 바꾼다.
  // category 는 DB 의 분류이고, 화면이 알아야 할 건 "닫는 상태인가" 하나뿐이다.
  //
  // ★ 사유 필수는 **상태가 아니라 전이**가 정한다 (docs/13 §5).
  //   `Fixed` 하나만 봐서는 "원인·조치를 적어라"(Merge Pending 에서 왔을 때)와
  //   "확인한 케이스를 적어라"(Fixed→Closed)를 구분할 수 없다.
  //   그래서 지금 상태에서 나가는 전이를 도착지 기준으로 펴서 붙인다.
  const rule = new Map(transitions.map((t) => [t.toStatusId, t]));
  const statusOpts = statuses.map((s) => ({
    id: s.id, name: s.name, color: s.color,
    // 종결 사유를 묻는 곳은 `Closed` 하나다 — `Cancelled` 는 Cancel Reason 만 받는다 (D-130)
    asksCloseReason: asksCloseReason(s),
    requireNote: rule.get(s.id)?.requireNote ?? false,
    noteLabel: rule.get(s.id)?.noteLabel ?? null,
    noteHint: rule.get(s.id)?.noteHint ?? null,
    // ★ 반영 버전은 상태를 바꾸는 **그 자리에서** 받는다.
    //   본문 폼에만 두면 취소 → 위로 올라가 저장 → 다시 상태 변경 이 된다. 그러면 안 쓴다 (P-3).
    needsVersion: s.code === "FIXED" && !issue.fixedVersion,
  }));

  // ★ 상태 변경 → 활동 칸 (`D-136`). 이력에는 **이름**이 들어 있다 — 종결이면 `Closed (QA확인완료)` 처럼 사유 코드가 붙는다.
  //   색은 지금 상태 목록에서 이름으로 찾고, 없으면(이름이 바뀌었거나 지운 상태) 회색.
  const closeSuffix = new RegExp(` \\((${Object.values(CLOSE_REASON_LABEL).join("|")})\\)$`);
  const bare = (v: string) => v.replace(closeSuffix, "");
  const colorOf = (v: string) => statuses.find((s) => s.name === bare(v))?.color ?? "#9ca3af";
  const nameOf = new Map(statuses.map((s) => [s.id, s.name]));
  const labelOf = new Map(reasonLabels.map((t) => [`${nameOf.get(t.fromStatusId)}→${nameOf.get(t.toStatusId)}`, t.noteLabel]));
  // 고친 사유 — 최신이 먼저 오므로 처음 본 것이 그 줄의 지금 글이다
  const latestNote = new Map<number, string>();
  for (const h of issue.histories) {
    if (h.field === "status_note" && h.refId && !latestNote.has(h.refId) && h.newValue) latestNote.set(h.refId, h.newValue);
  }
  const statusChanges: StatusChange[] = issue.histories
    .filter((h) => h.field === "status" && h.newValue)
    .map((h) => ({
      id: h.id,
      at: h.changedAt,
      from: h.oldValue ? { name: h.oldValue, color: colorOf(h.oldValue) } : null,
      to: { name: h.newValue!, color: colorOf(h.newValue!) },
      note: latestNote.get(h.id) ?? h.note,
      edited: latestNote.has(h.id),
      byId: h.changedById,
      label: h.oldValue ? labelOf.get(`${bare(h.oldValue)}→${bare(h.newValue!)}`) ?? null : null,
      by: h.changedBy,
    }));

  // 접힌 «세부사항» 한 줄에 보일 값 — 테스트 환경 · 플랫폼 · 담당자 · 차수 (`D-138`)
  const detailSummary = [
    issue.environment.name,
    issue.platforms.map((x) => x.platform.name).join(", ") || null,
    issue.assignee?.name ?? "담당자 없음",
    issue.round?.name ?? null,
  ].filter(Boolean).join(" · ");

  const hasMigrated = issue.comments.some(
    (c) => c.author.loginId === "_migration" || c.replies.some((r) => r.author.loginId === "_migration")
  );

  const peopleNames = persons.map((x) => x.name);
  const fullHref = `/p/${project.key}/issues/${issue.seq}`;

  return (
    <>
    {compact && (
      // 패널 머리 — 번호 · 제목 · 전체 화면으로 · 닫기.
      // 목록으로 돌아가는 `.backlink` 는 여기서 의미가 없다(목록이 이미 왼쪽에 있다).
      // ★ **굴려도 붙어 있다** (2026-11-17 의견 · `D-110-1`). 그래서 `.detail-wrap` **밖**에 둔다 —
      //   안(`.detail-main`)에 두면 sticky 의 기준이 본문 칸이라, 속성 칸으로 내려가는 순간 같이 사라진다.
      <div className="peek-head">
        <span className="peek-title" title={issue.title}>
          <span className="id">{issueNo(project.issuePrefix, issue.seq)}</span>
          {issue.title}
        </span>
        {nav && <NavArrows prev={nav.prev} next={nav.next} pos={nav.pos} scroll={false} rows />}
        <Link className="backlink" href={fullHref} title="전체 화면으로">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 3h6v6M10 14L21 3M21 14v7H3V3h7" />
          </svg>
          전체 화면으로
        </Link>
        {closeHref && (
          <Link className="peek-x" href={closeHref} scroll={false} aria-label="패널 닫기" title="패널 닫기">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </Link>
        )}
      </div>
    )}
    {/* 첨부 사진을 그 자리에서 크게 (D-49-1) — 이슈 첨부 · 코멘트 이미지의 «그냥 클릭» 을 받는다 */}
    <Lightbox />
    {/* 첨부 내려받기는 화면이 직접 받아 저장한다 (D-51-2 — 쿠키 없이 다시 요청해 로그인 화면이 저장되던 것) */}
    <AttachmentDownloads />
    <div className="detail-wrap">
      <main className="detail-main">
        {/* 보던 목록으로 · 이전/다음 — 목록이 적어 둔 쿼리를 읽는다 (I-100 · D-131) */}
        {!compact && <ListNav projectKey={project.key} seq={issue.seq} />}

        <div className="dmeta">
          <span className="id">{issueNo(project.issuePrefix, issue.seq)}</span>
          {/* ★★ 상태 배지가 곧 상태 변경 버튼 (2026-11-27 · `D-134`) — 패널에서도 맨 위라 바로 바꾼다 */}
          <StatusField
            seq={issue.seq}
            statuses={statusOpts}
            current={statusOpts.find((s) => s.id === issue.statusId) ?? statusOpts[0]}
            allowed={transitions.map((t) => t.toStatusId)}
            people={peopleNames}
          />
          {/* 우선순위는 **버튼이 아니라 표시**다 — 목록의 우선순위 칸과 같은 모양(점 + 색 글자 · 테두리 없음)
              (2026-11-27 사용자 지시 — *"버튼이 아닌데 버튼같이 생겼잖아"*). 바꾸는 곳은 오른쪽 속성 칸 */}
          <span className="dpri" style={themedText(issue.priority.color, 5.5)} title="우선순위">
            <span className="pdot" style={{ background: issue.priority.color }} />
            {issue.priority.name}
          </span>
          {/* TC 의 QA Comment 에 붙일 `[번호] 제목` (D-133) */}
          <CopyRef text={`[${issueNo(project.issuePrefix, issue.seq)}] ${issue.title}`} />

          {/* ★★ **변경 이력은 여기서 연다** (2026-09-17 · 사용자 지시 —
              *"변경이력을 이슈 상세 윗부분에 버튼으로 분리"*).
              ★ 주소로 열기 때문에 **사이드 패널에서도 똑같이** 열린다. 안 열면 질의가
                아예 안 나간다 — 이력은 상한이 없는 목록이다.
              ⚠️ `scroll={false}` — 이력을 펴고 접을 때마다 화면이 맨 위로 튀면 성가시다. */}

          {historyHref && (
            <Link
              className={showHistory ? "dhist on" : "dhist"}
              href={showHistory ? historyHref.close : historyHref.open}
              scroll={false}
              title={showHistory ? "변경 이력 접기" : "무엇이 언제 어떻게 바뀌었는지 본다"}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
                <path d="M12 7v5l3 2" />
              </svg>
              변경 이력
              {issue._count.histories > 0 && <span className="cnt">{issue._count.histories}</span>}
            </Link>
          )}
        </div>

        {/* ★★ **변경 이력은 팝업으로 본다** (2026-09-17 · 사용자 지시).
            원래 여기 본문 위에 펼쳐졌는데 두 가지가 아쉬웠다 —
            ① 펴면 코멘트가 아래로 밀려 **보던 자리를 잃는다**
            ② 사이드 패널은 폭이 500px 남짓이라 전/후 글이 욱여넣어진다

            ★ **이력은 본문의 일부가 아니라 «잠깐 딴 데 보는 것»** 이다.
              딤 처리된 팝업이 그 성격을 말해 준다 — 열면 «지금은 이것만»,
              닫으면 원래 자리 그대로.

            ★ **여는 것도 닫는 것도 그냥 링크다.** 서버가 `?history=1` 을 보고 그려
              내려보내므로 **자바스크립트가 없어도 동작한다** (`S-04` 와 같은 생각).
              Esc 로 닫는 것만 `PopupClose` 가 맡는다 (`S-05`). */}
        {showHistory && historyHref && (
          <div className="modal-back">
            {/* 딤 자체가 닫기 버튼이다. 내용보다 **뒤에** 둔다 — 안에서 누르면 안 닫히게 */}
            <Link className="modal-scrim" href={historyHref.close} scroll={false} aria-label="닫기" />
            <div className="modal" role="dialog" aria-modal="true" aria-label="변경 이력">
              <header className="modal-head">
                <h2>
                  변경 이력
                  {issue._count.histories > 0 && <span className="cnt">{issue._count.histories}</span>}
                </h2>
                <span className="modal-sub">{issueNo(project.issuePrefix, issue.seq)}</span>
                <Link className="modal-x" href={historyHref.close} scroll={false} aria-label="닫기" title="닫기 (Esc)">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </Link>
              </header>
              <div className="modal-body">
                <HistoryList rows={extra.histories} />
              </div>
            </div>
          </div>
        )}

        {/* ★ 읽는 자리에서 그대로 고친다 (2026-08-24 피드백 4번).
            `수정` 을 열면 `.dread` 가 통째로 숨고 그 자리에 폼이 온다 —
            같은 내용이 위아래로 두 벌 보이던 것을 없앤다. 버튼은 `.dedit` 의
            오른쪽 위에 고정이라 열고 닫아도 자리가 안 바뀐다. `docs/05` §14 (v6) */}
        <div className="dedit">
          {/* ★★ **삭제** (2026-09-17 · 사용자 지시 — *"수정 버튼 옆에 삭제 만들고 빨간 색으로"*).
              작성자와 관리자에게만 보인다.

              ★★ 2026-11-17 — **실제로 지운다**(되돌릴 수 없다 · D-117 뒤집힘). 예전엔 이름만 «삭제» 이고 하는 일은 «숨기기» 였다.
              ⚠️ 한 번에 안 지워진다 — 누르면 먼저 무슨 일이 일어나는지 말한다.
                코멘트 삭제(`D-102`)와 같은 단계다. 목록에서 사라지면 어디로 갔는지
                알기 어려우므로 더더욱 한 단계가 필요하다.
              ⚠️ 화면에서 감추는 것만으로는 부족하다 — **서버가 다시 확인한다** (`C-44`).
              ★ `.dedit` 안에 둔다 — `수정` 버튼과 **같은 기준 상자**라야 둘이 나란히 선다. */}
          {(issue.reporterId === me.id || me.systemRole === "ADMIN") && (
            <details className="ddel">
              <summary className="btn-ghost danger ddel-btn">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                </svg>
                삭제
              </summary>
              <div className="ddel-pop">
                {/* ★★ 2026-11-17 — 숨기기가 아니라 **실제 삭제**다 (D-117 뒤집힘). 무엇이 함께 사라지는지 먼저 말한다 (D-102-2 와 같은 생각) */}
                <p>
                  <b>완전히 지웁니다 — 되돌릴 수 없습니다.</b> 코멘트·답글·첨부·변경 이력이 <b>함께 사라집니다.</b>
                  <br />
                  ⚠️ 이슈번호 <b>{issueNo(project.issuePrefix, issue.seq)}</b> 는 돌아오지 않습니다.
                </p>
                <form action={deleteIssue}>
                  <ProjectField />
                  <input type="hidden" name="seq" value={issue.seq} />
                  {/* 지운 뒤 갈 곳 — 패널이면 보던 목록(`?peek` 만 뺀 것), 전체 페이지면 목록 */}
                  <input type="hidden" name="back" value={compact && closeHref ? closeHref : `/p/${project.key}/issues`} />
                  <button type="submit" className="btn-ghost danger">삭제합니다</button>
                </form>
              </div>
            </details>
          )}

          {/* ⚠️ 패널에서는 화면명 `<datalist>` 가 비어 있다 (`screens: []`).
              자동완성만 없을 뿐 입력은 그대로 된다 — 프로젝트 전건 groupBy 한 번을
              패널을 열 때마다 돌릴 값어치가 없다. */}
          <IssueEditor
            issue={{
              seq: issue.seq,
              title: issue.title,
              content: issue.content,
              precondition: issue.precondition,
              testPath: issue.testPath,
              expected: issue.expected,
              legacyScreenName: issue.legacyScreenName,
              externalRef: issue.externalRef,
              foundVersion: issue.foundVersion,
              fixedVersion: issue.fixedVersion,
            }}
            screens={extra.screens}
          />

          <div className="dread">
            <div className="dtitle-row">
              <h1 className="dtitle">{issue.title}</h1>
            </div>

            {/* ★★ **지라 티켓과 같은 차례·같은 이름으로 보인다** (2026-10-19 · D-01-4 · 사용자 지시).
                Precondition → Test Action → 문제 현상 → 기대 결과. 2026-10-20 부터 Precondition 은 **따로 받은 칸**이고,
                옛 모양(한 칸에 머리말)으로 남은 글은 머리말로 나눠 읽는다 (`stepsOf` — 지라로 보낼 때와 **같은 함수**).
                ★ 문제 현상(본문)은 여기서만 보인다 (2026-09-16 · 목록은 제목만). */}
            {steps.pre.length > 0 && (
              <section className="sec">
                <h2>Precondition</h2>
                <div className="prose"><StepList groups={steps.preGroups} /></div>
              </section>
            )}

            <section className="sec">
              <h2>Test Action</h2>
              {steps.action.length > 0
                ? <div className="prose"><StepList groups={steps.actionGroups} /></div>
                : <div className="prose none">기록 없음</div>}
            </section>

            <section className="sec">
              <h2>문제 현상</h2>
              <div className={`prose${issue.content ? "" : " none"}`}>
                {issue.content || "기록 없음"}
              </div>
            </section>

            <section className="sec">
              <h2>기대 결과</h2>
              <div className={`prose${issue.expected ? "" : " none"}`}>
                {issue.expected ?? "기록 없음"}
              </div>
            </section>
          </div>
        </div>

        {/* ⚠️ 예전 0건 표시 `empty` 는 뺐다 — 늘 보이게 되면서(D-44-1) 앱 공용 `.empty`(가운데 정렬 · 큰 여백)를 물려받았다 */}
        <section className="sec sec--att">
          <h2>
            첨부 {issue.attachments.length > 0 && `${issue.attachments.length}건`}
            <span className="h2-sub">이슈에 직접 붙은 것. 코멘트 첨부는 각 코멘트 아래에</span>
          </h2>
          <Attachments seq={issue.seq} rows={issue.attachments} />
        </section>

        {/* 수정 중일 때만 보이는 저장 줄의 자리 — `IssueEditor` 가 포털로 채운다 (`D-16-4`) */}
        <div className="ie-foot-slot" id={`ie-foot-${issue.seq}`} />

      </main>

      <SideDetails summary={detailSummary}>
        <PropertyPanel
          seq={issue.seq}
          statuses={statusOpts}
          currentStatus={statusOpts.find((s) => s.id === issue.statusId) ?? statusOpts[0]}
          allowedStatusIds={transitions.map((t) => t.toStatusId)}
          priorities={priorities}
          environments={environments}
          systems={systems}
          rounds={rounds}
          platforms={platforms}
          members={persons}
          current={{
            priorityId: issue.priorityId,
            environmentId: issue.environmentId,
            systemId: issue.systemId,
            assigneeId: issue.assigneeId,
            roundId: issue.roundId,
            platformCodes: issue.platforms.map((x) => x.platform.code),
            reproPct: issue.reproPct,
          }}
        />

        <div className="side-sep" />

        <WatchBox
          seq={issue.seq}
          // 구독 중 / 내가 껐다 / 아직 안 건드렸다 — 세 가지다 (docs/13 미결 4)
          mine={(() => {
            const row = watcherRows.find((w) => w.userId === me.id);
            return !row ? "none" : row.muted ? "muted" : "on";
          })()}
          watchers={watcherRows
            .filter((w) => !w.muted)
            .map((w) => ({
              id: w.user.id, name: w.user.name, teamColor: w.user.team?.color ?? null,
            }))}
        />

        <div className="side-sep" />

        <dl className="props">
          <div>
            <dt>작성자</dt>
            <dd>
              <Avatar name={issue.reporter.name} color={issue.reporter.team?.color} />
              {issue.reporter.name}
              {issue.reporter.team && <span className="team-tag">{issue.reporter.team.name}</span>}
            </dd>
          </div>
          <div>
            <dt>화면</dt>
            <dd>{issue.legacyScreenName ?? "—"}</dd>
          </div>
          <div>
            <dt>발생일</dt>
            <dd>{formatFull(issue.reportedAt)}</dd>
          </div>
          <div>
            <dt>작업일</dt>
            <dd>{formatFull(issue.resolvedAt)}</dd>
          </div>
          <div>
            <dt>QAI #</dt>
            <dd>{issue.externalRef ?? "—"}</dd>
          </div>
          <div>
            <dt>검출 버전</dt>
            <dd>{issue.foundVersion ?? "—"}</dd>
          </div>
          <div>
            <dt>반영 버전</dt>
            <dd>{issue.fixedVersion ?? "—"}</dd>
          </div>
        </dl>

        {/* ★ 지라 (2026-09-21 · `J-13`). **설정이 없으면 아무것도 안 그린다** —
            연동을 안 붙인 프로젝트에 빈 절이 생기면 «고장난 것» 처럼 보인다. */}
        {jira && (
          <JiraBox
            seq={issue.seq}
            jiraKey={issue.jiraKey}
            sentAt={issue.jiraSentAt ? formatFull(issue.jiraSentAt) : null}
            sentBy={issue.jiraSentBy?.name ?? null}
            url={jira.url}
            active={jira.active}
            hasToken={jira.hasToken}
            epicKey={jira.epicKey}
            notice={jiraNotice ?? null}
          />
        )}

        {/* 관련 이슈. 양쪽에서 보인다 —
            "이건 저것의 중복이다"와 "이걸 중복이라고 한 게 있다"가 둘 다 필요하다. */}
        {(issue.relationsFrom.length > 0 || issue.relationsTo.length > 0) && (
          <>
            <div className="side-sep" />
            <h2 className="side-h">관련 이슈</h2>
            <ul className="rel-list">
              {issue.relationsFrom.map((r) => (
                <li key={`f${r.id}`}>
                  <span className="rel-k">이 이슈는</span>
                  <Link href={`/p/${project.key}/issues/${r.toIssue.seq}`}>
                    {issueNo(project.issuePrefix, r.toIssue.seq)}
                  </Link>
                  <span className="rel-k">의 중복</span>
                  <span className="rel-t" title={r.toIssue.title}>{r.toIssue.title}</span>
                </li>
              ))}
              {issue.relationsTo.map((r) => (
                <li key={`t${r.id}`}>
                  {/* 조사를 붙이지 않는다 — `SHOP-30가` 처럼 번호 끝소리에 따라 틀린다 (2026-10-14 · D-55-1) */}
                  <span className="rel-k">중복본</span>
                  <Link href={`/p/${project.key}/issues/${r.fromIssue.seq}`}>
                    {issueNo(project.issuePrefix, r.fromIssue.seq)}
                  </Link>
                  <span className="rel-t" title={r.fromIssue.title}>{r.fromIssue.title}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {/* «기록» 안내 문단은 뺐다 (2026-11-18 · 사용자 지시 · D-132) — 변경 이력은 머리의 `변경 이력` 버튼에 그대로 */}
      </SideDetails>
      {/* ★★ **활동은 본문 칸 밖, 격자의 셋째 칸이다** (2026-11-27 · 사용자 지시 · `D-138`).
          본문(main) · 세부사항(aside) · 활동 — 넓으면 세부사항이 오른쪽에서 두 줄에 걸치고,
          좁으면 **본문 → 세부사항(접힘) → 활동** 차례로 쌓인다. 활동이 본문 안에 있으면 세부사항을 그 사이에 끼울 수 없었다. */}
      <div className="detail-talk">
        {/* ★ **여기부터 '대화' 다** (2026-09-16 제보 — *"이슈 본문 내용이랑 코멘트
            영역이 좀더 구분됐으면"*). 코멘트와 변경 이력을 하나로 묶고 바닥을
            가라앉힌다. 위쪽 굵은 선 + 회색 배경이 경계가 된다.
            ★ 구조는 안 바꾼다 — 안의 `.sec` 들은 그대로다. 감싸는 것만 더한다. */}
        <div className="talk">
        {/* ★★ **활동** (2026-11-27 · 앱 의견 · `D-135`) — 코멘트와 상태 변경(사유 포함)을 시간순으로.
            예전엔 «코멘트 N건» 이었고, 상태를 바꾸며 적은 사유는 `변경 이력` 팝업에 들어가야만 보였다. */}
        <section className="sec">
          <h2>활동</h2>
          <ActivityList
            comments={issue.comments}
            changes={statusChanges}
            seq={issue.seq}
            people={peopleNames}
            meId={me.id}
            form={
              <>
                <CommentForm
                  seq={issue.seq}
                  authorName={me.name}
                  teamName={myTeam?.team?.name ?? null}
                  teamColor={myTeam?.team?.color ?? null}
                  people={peopleNames}
                />
                {hasMigrated && (
                  <div className="note">
                    <span className="ico">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 16v-5M12 8h.01" />
                      </svg>
                    </span>
                    <span>
                      아래 <b>엑셀 이관</b> 표시가 붙은 코멘트는 작성 시각이 없습니다. 엑셀에는
                      작성자·시각 칸이 없었고, 본문에 <b>{"7/29 14:57 이름)"}</b> 을 손으로 적었기
                      때문입니다(전체의 <b>95%</b>). 지금부터 다는 코멘트는 작성자와 시각이
                      <b> 자동으로</b> 기록됩니다.
                    </span>
                  </div>
                )}
              </>
            }
          />
        </section>

        {/* ★★ 변경 이력은 **머리의 버튼**이 연다 (2026-09-17 · 사용자 지시).
            예전엔 여기 본문·코멘트 **아래**에 통째로 펼쳐져 있었다 — 오래된 이슈일수록
            길어져서 **코멘트를 보려면 이력을 지나쳐야** 했다. 위 `dhist` 참고. */}
        </div>
      </div>
    </div>
    </>
  );
}

/**
 * 패널이 가리키는 번호가 없을 때.
 *
 * ★★ 여기서 `notFound()` 를 부르면 **목록 전체가 404** 가 된다.
 *   지워진 번호를 가리키는 옛 링크 하나에 화면이 통째로 죽는 것이라,
 *   전체 페이지와 달리 패널은 반드시 자기 자리에서만 말해야 한다.
 */
function PeekMissing({
  seq, project, closeHref,
}: {
  seq: number; project: ProjectRef; closeHref?: string;
}) {
  return (
    <div className="peek-missing">
      <h3>{issueNo(project.issuePrefix, seq)} 이슈를 찾을 수 없습니다</h3>
      <p>지워졌거나, 다른 프로젝트의 번호일 수 있습니다.</p>
      {closeHref && <Link href={closeHref} scroll={false} className="btn-primary sm">닫기</Link>}
    </div>
  );
}

/**
 * 단계 목록 — 빈 줄로 나눈 묶음마다 번호를 1부터, 묶음 첫 줄이 번호 없는 글이면 소제목 (2026-12-02 · `D-01-6`).
 * 묶음이 하나고 소제목이 없으면 예전과 같은 번호 목록 하나다.
 */
function StepList({ groups }: { groups: StepGroup[] }) {
  return (
    <>
      {groups.map((g, i) => (
        <div className="step-grp" key={i}>
          {g.title && <p className="steps-h">{g.title}</p>}
          <ol className="steps">{g.items.map((s, j) => <li key={j}>{s}</li>)}</ol>
        </div>
      ))}
    </>
  );
}
