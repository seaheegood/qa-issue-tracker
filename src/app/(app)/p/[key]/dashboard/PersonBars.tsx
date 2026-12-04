import Link from "@/components/Link";

import { Avatar } from "@/lib/ui";

/**
 * 사람별 진행도 — **상태 색으로 칠한 막대**.
 *
 * ★ 작성자축과 담당자축을 **따로** 그린다.
 *   지금 데이터에서 작성자==담당자인 이슈는 0건이다. QA는 올리기만 하고 개발은 받기만 한다.
 *   한 막대에 섞으면 거짓말이 된다 (docs/10 §3).
 *
 * ★ 순위표로 만들지 않는다.
 *   등수를 매기는 순간 성과 평가 도구로 오해되고, 그러면 사람들이 이슈를 안 올린다.
 *   정렬은 건수 내림차순으로 **고정**이고 바꿀 수 없다.
 *
 * ★ **조각마다 링크가 다르다.** 예전에는 막대가 통째로 하나의 링크였고,
 *   그나마 `?person=`(작성 또는 담당)으로 가서 **막대 길이와 결과 건수가 달랐다.**
 *   이제 조각을 누르면 `?reporter=X&status=Y` 로 가고 **숫자가 정확히 맞는다.**
 *
 * ★★ **채운 조각 = 처리된 상태, 나머지 빈 칸 = 아직 처리 안 된 것** (2026-10-20 · 사용자 지시 · `B-18-1`).
 *   우선순위 막대(`SplitBars`)와 같은 읽기 — 채워질수록 끝나 간다. 처리된 조각이 먼저(왼쪽), 빈 칸이 뒤.
 *   ⚠️ 같은 날 한 번 뒤집혔다 — 처음엔 미해결도 상태별 테두리 조각으로 나눴는데 *"너무 별로"* → **빈 칸 한 덩어리**.
 */
export type PersonRow = {
  loginId: string | null;
  name: string;
  teamColor: string | null;
  total: number;
  open: number;
  /** 이름을 눌렀을 때 — 그 사람의 그 축 전부 */
  href: string;
  /** 오른쪽 `미해결 N` — 그 사람의 그 축 미해결 (`?open=1`) */
  openHref: string;
  /** 상태별 조각. 그리는 것은 처리된 것(`done`)뿐 — 미해결은 빈 칸 한 덩어리(`openHref`) */
  segments: { code: string; name: string; color: string; count: number; href: string; done: boolean }[];
};

export function PersonBars({
  rows, emptyText, showAvatar = true,
}: {
  rows: PersonRow[];
  emptyText: string;
  /** 내 이슈 패널처럼 사람이 하나뿐이면 얼굴을 반복해 봐야 읽을 게 없다 */
  showAvatar?: boolean;
}) {
  if (rows.length === 0) return <p className="dash-none">{emptyText}</p>;
  const max = Math.max(...rows.map((r) => r.total), 1);

  return (
    <ul className="bars">
      {rows.map((r) => (
        // ⚠️ 키는 사람이 아니라 **링크**다. `내 이슈 상태별` 은 한 사람이 두 줄(올린 것 · 맡은 것)이라
        //   `loginId` 로 두면 키가 겹친다 (2026-09-22). 링크는 줄마다 반드시 다르다
        <li key={r.href}>
          <Link href={r.href} className="bar-who">
            {showAvatar && <Avatar name={r.name} color={r.teamColor} size={19} />}
            <span className="bar-name">{r.name}</span>
          </Link>

          {/* 막대 전체 길이 = 건수(최소 길이 있음 — 1건짜리도 보이게 · B-29). 처리된 상태만 상태 색으로 채우고,
              ★ 미해결은 **한 덩어리 빈 칸**이다 (2026-10-20 · 사용자 지시 — 상태별로 테두리 조각을 나눴더니 *"너무 별로"*) */}
          <span className="bar-track" style={{ width: `max(var(--bar-min), ${(r.total / max) * 100}%)` }}>
            {r.segments.filter((sg) => sg.done).map((sg) => (
              <Link
                key={sg.code}
                href={sg.href}
                className="bar-seg"
                style={{ flexBasis: `${(sg.count / r.total) * 100}%`, background: sg.color }}
                title={`${r.name} · ${sg.name} ${sg.count.toLocaleString()}건 — 눌러서 보기`}
              >
                <span className="sr">{sg.name} {sg.count}</span>
              </Link>
            ))}
            {r.open > 0 && (
              <Link href={r.openHref} className="bar-rest" title={`${r.name} · 아직 처리 안 된 것 ${r.open.toLocaleString()}건 — 눌러서 보기`}>
                <span className="sr">미해결 {r.open}</span>
              </Link>
            )}
          </span>

          {/* ★ `처리 / 전체` (2026-10-20 · 사용자 지시 — «미해결» 이란 말을 빼고 10개 중 3개 완료면 3/10) */}
          <span className="xb-nums">
            <span className="xb-done-n">{(r.total - r.open).toLocaleString()}</span>
            <Link href={r.href} className="xb-tot">/ {r.total.toLocaleString()}</Link>
          </span>
        </li>
      ))}
    </ul>
  );
}
