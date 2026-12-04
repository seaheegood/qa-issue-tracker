import { screenTitle } from "@/lib/page-title";
import Link from "@/components/Link";

import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";

import { Donut, DonutLegend, type Slice } from "./Donut";
import { PersonBars, type PersonRow } from "./PersonBars";
import { SplitBars, type SplitRow } from "./SplitBars";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  return { title: screenTitle("대시보드", decodeURIComponent((await params).key)) };   // C-74
}


/** 미해결 = OPEN · PENDING. 상태 이름이 프로젝트마다 달라도 분류는 4종 고정이다 (docs/03 D8). */
const OPEN_CATEGORIES = ["OPEN", "PENDING"] as const;

/**
 * 대시보드.
 *
 * ★ 주인공은 **쓰는 사람**이다 (docs/10 v2). 임원은 계정이 없다 — 보고는 문서로 나간다.
 * ★ 이 화면은 종착지가 아니라 **입구**다. 모든 숫자는 눌러서 목록으로 갈 수 있다.
 *   못 누르게 하면 사람들은 결국 목록으로 가서 다시 찾고, 대시보드를 거치는 게 손해가 된다.
 */
export default async function DashboardPage({ params }: { params: Promise<{ key: string }> }) {
  const me = await requireUser();
  const project = await requireProject(params);

  // ★ 대시보드의 모든 숫자는 링크다. 프로젝트가 주소에 들어가므로 여기 한 번만 정한다.
  const base = `/p/${project.key}`;
  /** 마스터 표(상태·우선순위·시스템·차수)를 고르는 조건. **이슈 조건이 아니다** */
  const where = { projectId: project.id };
  /** 이슈를 세는 조건 — 아래 `groupBy`·`count` 열넷 전부에 걸린다 (2026-11-17 — 숨긴 이슈가 없어져 마스터 조건과 같다) */
  const iw = { ...where };
  const openWhere = { ...iw, status: { category: { in: [...OPEN_CATEGORIES] } } };

  const [
    statuses, priorities, systems, rounds, users,
    byStatus, byPriority, byPriorityOpen, bySystem, bySystemOpen,
    byReporterStatus, byAssigneeStatus, byRound, byRoundOpen,
    byReporter, byReporterOpen, byAssignee, byAssigneeOpen,
    unassigned, bothCount, total, myOpen,
  ] = await Promise.all([
    prisma.issueStatus.findMany({ where: { ...where, isActive: true }, orderBy: { sortOrder: "asc" } }),
    // ★ 여기는 `isActive` 로 거르지 않는다 (A-72). 꺼진 것에도 이슈가 달려 있고,
    //   막대의 링크는 `?system=CODE` 인데 목록 쪽 buildWhere() 는 isActive 를 안 본다.
    //   여기서만 거르면 "막대는 없는데 눌러 보면 12건" 이 되어
    //   **화면의 숫자 = 링크 결과 건수** 가 깨진다 (docs/10).
    //   이슈 0건인 것은 아래 split() 의 `.filter((r) => r.total > 0)` 가 이미 숨긴다.
    prisma.priority.findMany({ where, orderBy: { sortOrder: "asc" } }),
    prisma.system.findMany({ where, orderBy: { sortOrder: "asc" } }),
    prisma.round.findMany({ where, orderBy: { sortOrder: "asc" } }),
    prisma.user.findMany({ select: { id: true, loginId: true, name: true, team: { select: { color: true } } } }),

    prisma.issue.groupBy({ by: ["statusId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["priorityId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["priorityId"], where: openWhere, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["systemId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["systemId"], where: openWhere, _count: { _all: true } }),
    // ★ 사람 × 상태. 막대를 상태 색으로 나눠 칠하려면 교차 집계가 있어야 한다.
    prisma.issue.groupBy({ by: ["reporterId", "statusId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["assigneeId", "statusId"], where: iw, _count: { _all: true } }),
    // 차수별 — 회귀 범위를 정할 때 본다
    prisma.issue.groupBy({ by: ["roundId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["roundId"], where: openWhere, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["reporterId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["reporterId"], where: openWhere, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["assigneeId"], where: iw, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ["assigneeId"], where: openWhere, _count: { _all: true } }),

    prisma.issue.count({ where: { ...iw, assigneeId: null } }),
    // 작성자==담당자. 0건이라는 전제로 두 축을 따로 그리므로 **매번 확인한다**.
    prisma.issue.count({
      where: { ...iw, assigneeId: { not: null, equals: prisma.issue.fields.reporterId } },
    }),
    prisma.issue.count({ where: iw }),
    // ★ 나와 관련된 미해결 — **한 번에** 센다 (2026-10-20 · `B-01-3`). 예전엔 작성 미해결 + 담당 미해결을
    //   더해서, 내가 올리고 내가 맡은 이슈를 **두 번** 셌다. 링크(`?person=&open=1`)는 같은 조건이라 한 번이다.
    prisma.issue.count({ where: { ...openWhere, OR: [{ reporterId: me.id }, { assigneeId: me.id }] } }),
  ]);
  // ★ 등록 vs 종결 추이는 **뺐다** (2026-10-20 · 사용자 지시 · `B-13` 은퇴)

  const userById = new Map(users.map((u) => [u.id, u]));
  const n = (rows: { _count: { _all: number } }[], id: number | null, key: string) =>
    (rows as unknown as Record<string, unknown>[])
      .find((r) => r[key] === id)?.["_count"] as { _all: number } | undefined;

  // ── 상태별 (도넛)
  const cntStatus = new Map(byStatus.map((r) => [r.statusId, r._count._all]));
  const slices: Slice[] = statuses.map((s) => ({
    label: s.name, value: cntStatus.get(s.id) ?? 0, color: s.color,
    href: `${base}/issues?status=${s.code}`,
  }));
  const closed = statuses.filter((s) => s.category === "CLOSED")
    .reduce((a, s) => a + (cntStatus.get(s.id) ?? 0), 0);
  const pct = total ? (closed / total) * 100 : 0;

  // ── 우선순위 · 시스템 (겹친 막대)
  const split = <T extends { id: number; name: string }>(
    master: T[], all: { _count: { _all: number } }[], open: { _count: { _all: number } }[],
    key: string, param: string, code: (m: T) => string, color: (m: T) => string,
  ): SplitRow[] =>
    master.map((m) => ({
      label: m.name,
      color: color(m),
      total: n(all, m.id, key)?._all ?? 0,
      open: n(open, m.id, key)?._all ?? 0,
      // ★ `closed=1` — 이 막대는 **종결까지 센** 숫자다 (2026-09-16).
      //   목록의 기본이 '종결 제외' 로 바뀌었으므로 안 붙이면 눌렀을 때 덜 나온다.
      href: `${base}/issues?${param}=${code(m)}&closed=1`,
      openHref: `${base}/issues?${param}=${code(m)}&open=1`,
    })).filter((r) => r.total > 0);

  const priorityRows = split(priorities, byPriority, byPriorityOpen, "priorityId", "priority",
    (p) => p.code, (p) => p.color);
  // 시스템은 색이 없다. 채운 칸이 «처리됨» 이라(2026-10-20 · B-10 정정) 끝나 감을 말하는 녹색으로.
  // ⚠️ 예전엔 «진한 = 남은 것» 이라 일부러 주황을 썼다
  const systemRows = split(systems, bySystem, bySystemOpen, "systemId", "system",
    (s) => s.code, () => "#16a34a");

  // ★ 이름 · 코드 · 숫자를 **같은 우선순위**에서 (2026-10-20 · `B-01-4`). 예전엔 숫자만 `priorityRows[0]` 에서
  //   가져왔는데 거기엔 0건 우선순위가 빠져 있어, Critical 이 0건이면 **Major 숫자가 Critical 이름으로** 나왔다.
  const top = priorities[0];
  const criticalOpen = top ? n(byPriorityOpen, top.id, "priorityId")?._all ?? 0 : 0;
  const criticalCode = top?.code ?? "";

  // ── 사람별
  //
  // ★ 링크가 바뀌었다 — 정정 기록 (docs/10 §4, docs/11 B-07)
  //   예전에는 작성자 막대도 담당자 막대도 똑같이 `?person=`(작성 또는 담당) 으로 갔다.
  //   "역할을 몰라도 동작한다" 는 게 이유였는데, 그 대가로 **막대 길이와 결과 건수가
  //   달랐다.** QA-A 작성 40건 막대를 눌러 46건이 나오는 화면은 숫자를 못 믿게 만든다.
  //   이제 작성자축은 `?reporter=`, 담당자축은 `?assignee=` 로 간다. 화면의 모든 숫자가
  //   자기 링크와 정확히 일치한다.

  const people = (
    all: { _count: { _all: number } }[], open: { _count: { _all: number } }[],
    cross: { _count: { _all: number } }[], key: string, param: "reporter" | "assignee",
  ): PersonRow[] => {
    // 사람 → 상태 → 건수
    const seg = new Map<number, Map<number, number>>();
    for (const r of cross as unknown as Record<string, unknown>[]) {
      const uid = r[key] as number | null;
      if (uid === null) continue;
      const m = seg.get(uid) ?? new Map<number, number>();
      m.set(r["statusId"] as number, (r["_count"] as { _all: number })._all);
      seg.set(uid, m);
    }

    return (all as unknown as Record<string, unknown>[])
      .map((r) => ({ id: r[key] as number | null, cnt: (r["_count"] as { _all: number })._all }))
      .filter((r) => r.id !== null)
      .map((r) => {
        const u = userById.get(r.id!);
        // ★ `closed=1` — 사람 막대도 종결까지 센 숫자다 (2026-09-16).
        //   ⚠️ 상태 조각(`${who}&status=…`)은 상태를 콕 집으므로 그쪽이 이긴다.
        const who = u
          ? `${base}/issues?${param}=${encodeURIComponent(u.loginId)}&closed=1`
          : `${base}/issues?closed=1`;
        const m = seg.get(r.id!) ?? new Map<number, number>();
        return {
          loginId: u?.loginId ?? null,
          name: u?.name ?? "(알 수 없음)",
          teamColor: u?.team?.color ?? null,
          total: r.cnt,
          open: n(open, r.id, key)?._all ?? 0,
          href: who,
          openHref: u ? `${base}/issues?${param}=${encodeURIComponent(u.loginId)}&open=1` : `${base}/issues?open=1`,
          // ★ 처리된 상태 먼저(채움) → 미해결 상태(빈 칸) (2026-10-20 · `B-18-1`). 그 안에서는 상태 순서 —
          //   막대 색 배열이 사람마다 같아야 눈으로 비교된다
          segments: [...statuses]
            .filter((st) => (m.get(st.id) ?? 0) > 0)
            .map((st) => ({
              code: st.code, name: st.name, color: st.color, count: m.get(st.id)!,
              href: `${who}&status=${st.code}`,
              done: !(OPEN_CATEGORIES as readonly string[]).includes(st.category),
            }))
            .sort((a, b) => Number(b.done) - Number(a.done)),
        };
      })
      .filter((r) => r.loginId !== "_migration")
      .sort((a, b) => b.total - a.total);   // 정렬 고정 — 바꿀 수 있게 하면 순위표가 된다
  };

  const reporterRows = people(byReporter, byReporterOpen, byReporterStatus, "reporterId", "reporter");
  const assigneeRows = people(byAssignee, byAssigneeOpen, byAssigneeStatus, "assigneeId", "assignee");

  // ── 내 이슈 상태별 — 작성 · 담당을 **나눠서** 본다.
  //   합치면 "내 것 12건" 이 되는데, 내가 **올린** 12건과 내가 **고쳐야 할** 12건은
  //   할 일이 전혀 다르다. 한 줄로 만들면 그 차이가 사라진다.
  const mine = (rows: PersonRow[], label: string, hint: string) => {
    const r = rows.find((x) => x.loginId === me.loginId);
    return { label, hint, row: r ?? null };
  };
  const myAxes = [
    mine(reporterRows, "내가 올린 것", "내가 등록한 이슈가 지금 어느 단계에 있나"),
    mine(assigneeRows, "내가 맡은 것", "나에게 배정된 이슈. 여기가 오늘 할 일이다"),
  ];
  const myTotal = myAxes.reduce((a, x) => a + (x.row?.total ?? 0), 0);

  // ── 차수별 — 회귀 범위를 정할 때 본다
  const roundRows = split(rounds, byRound, byRoundOpen, "roundId", "round",
    (r) => r.code, () => "#7c3aed");
  // ★ 차수가 없는 이슈를 숨기지 않는다 — 다만 **막대로는 그리지 않는다.**
  //   지금 1,719건이 차수 미지정(엑셀에서 옮겨온 것)이라, 막대에 넣으면 척도를 혼자
  //   다 먹어 1차·2차가 선 하나가 된다. 비교가 목적인 패널에서 비교가 불가능해진다.
  //   그래서 아래에 각주 줄로 내린다. 빼는 게 아니라 자리를 옮기는 것이다.
  const noRoundCnt = (rows: unknown[]): number =>
    ((rows as Record<string, unknown>[]).find((r) => r["roundId"] === null)?.["_count"] as
      { _all: number } | undefined)?._all ?? 0;
  const noRound = noRoundCnt(byRound);
  const noRoundOpen = noRoundCnt(byRoundOpen);


  return (
    <>
      <PageHeader title="대시보드" sub={project.name} />

      <main className="dash">
        {/* ① 나부터. 이 화면을 여는 이유가 "오늘 뭘 하지" 이기 때문이다 */}
        <section className="dash-cards">
          <Link href={`/p/${project.key}/issues?person=${encodeURIComponent(me.loginId)}&open=1`} className="card lead">
            <span className="c-k">나와 관련된 미해결</span>
            <span className="c-v">{myOpen.toLocaleString()}</span>
            <span className="c-h">내가 올렸거나 맡은 것 →</span>
          </Link>

          <Link
            href={`/p/${project.key}/issues?priority=${criticalCode}&open=1`}
            className={`card${criticalOpen > 0 ? " alert" : ""}`}
          >
            <span className="c-k">{priorities[0]?.name ?? "Critical"} 미해결</span>
            <span className="c-v">{criticalOpen.toLocaleString()}</span>
            <span className="c-h">가장 먼저 볼 숫자 →</span>
          </Link>

          <Link href={`/p/${project.key}/issues?assignee=none&closed=1`} className="card">
            <span className="c-k">담당자 없는 이슈</span>
            <span className="c-v">{unassigned.toLocaleString()}</span>
            <span className="c-h">아무도 안 잡은 것 →</span>
          </Link>

          <div className="card flat">
            <span className="c-k">전체 진행</span>
            <span className="c-v">{pct.toFixed(1)}%</span>
            <span className="c-bar"><i style={{ width: `${pct}%` }} /></span>
            <span className="c-h">종결 {closed.toLocaleString()} / 전체 {total.toLocaleString()}</span>
          </div>
        </section>

        {/* ①-b 내 이슈가 지금 어느 단계에 있나 — 작성 · 담당을 나눠서 */}
        <section className="panel">
          <h2>내 이슈 상태별</h2>
          <p className="p-hint">처리 / 전체 · 색 조각 = 처리된 상태 · 빈 칸을 누르면 아직 처리 안 된 목록</p>
          {myTotal === 0 ? (
            <p className="dash-none">
              아직 내가 올리거나 맡은 이슈가 없습니다.{" "}
              <Link href={`${base}/issues/new`}>이슈 등록 →</Link>
            </p>
          ) : (
            <PersonBars
              showAvatar={false}
              emptyText=""
              rows={myAxes
                .filter((x) => x.row)
                .map((x) => ({ ...x.row!, name: x.label }))}
            />
          )}
          {myAxes.some((x) => !x.row) && (
            <p className="p-note">
              아직 0건 — {myAxes.filter((x) => !x.row).map((x) => x.label).join(" · ")}
            </p>
          )}
        </section>

        {/* ② 상태 | 우선순위 */}
        <div className="dash-grid">
          <section className="panel">
            <h2>상태별 진행도</h2>
            <p className="p-hint">조각이나 이름을 누르면 그 상태 목록</p>
            <div className="donut-row">
              <Donut slices={slices} centerValue={`${pct.toFixed(1)}%`} centerLabel="종결" />
              <DonutLegend slices={slices} total={total} />
            </div>
          </section>

          <section className="panel">
            <h2>우선순위별</h2>
            <p className="p-hint">처리 / 전체 · 빈 칸을 누르면 아직 처리 안 된 목록</p>
            <SplitBars rows={priorityRows} />
          </section>
        </div>

        {/* ③ 사람별 — 두 축을 따로 */}
        <div className="dash-grid">
          <section className="panel">
            <h2>작성자별</h2>
            <p className="p-hint">처리 / 전체 · 색 조각 = 처리된 상태 · 빈 칸을 누르면 아직 처리 안 된 목록</p>
            <PersonBars rows={reporterRows} emptyText="아직 등록된 이슈가 없습니다." />
          </section>

          <section className="panel">
            <h2>담당자별</h2>
            <p className="p-hint">
              처리 / 전체 · 색 조각 = 처리된 상태 · 빈 칸을 누르면 아직 처리 안 된 목록
              {/* ★ 겹침은 세는 값으로 (B-16) — 0건이면 말하지 않는다 */}
              {bothCount > 0 && ` · 작성자 = 담당자 ${bothCount.toLocaleString()}건은 양쪽에 셈`}
            </p>
            <PersonBars rows={assigneeRows} emptyText="아직 담당자가 지정된 이슈가 없습니다." />
            {unassigned > 0 && (
              <Link href={`/p/${project.key}/issues?assignee=none&closed=1`} className="p-warn">
                담당자 없는 이슈 <b>{unassigned.toLocaleString()}건</b> →
              </Link>
            )}
          </section>
        </div>

        {/* ④ 어디에 몰려 있나 — 차수 · 시스템 */}
        <div className="dash-grid">
          <section className="panel">
            <h2>차수별</h2>
            <p className="p-hint">처리 / 전체 · 빈 칸을 누르면 아직 처리 안 된 목록{noRound > 0 && " · 차수 없는 이슈는 아래에 따로"}</p>
            <SplitBars rows={roundRows} showDot={false} />
            {noRound > 0 && (
              <Link href={`${base}/issues?round=none&closed=1`} className="p-warn">
                차수 없음 <b>{noRound.toLocaleString()}건</b>
                {noRoundOpen > 0 && ` (미해결 ${noRoundOpen.toLocaleString()})`} →
              </Link>
            )}
          </section>

          <section className="panel">
            <h2>시스템별</h2>
            <p className="p-hint">처리 / 전체 · 빈 칸을 누르면 아직 처리 안 된 목록</p>
            <SplitBars rows={systemRows} showDot={false} />
          </section>
        </div>

        <p className="dash-foot">처리 소요일 · 재수정률은 아직 없습니다 (docs/10 §7)</p>
      </main>
    </>
  );
}
