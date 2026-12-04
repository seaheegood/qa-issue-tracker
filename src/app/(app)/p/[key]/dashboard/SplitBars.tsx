import Link from "@/components/Link";
import { themedText } from "@/lib/color";

/**
 * 항목별 진행 막대 — 우선순위 · 시스템 · 차수.
 *
 * ★★ **채워진 부분 = 처리된 것, 빈 칸 = 미해결** (2026-10-20 · 사용자 지시 · `B-10` 정정).
 *   예전엔 옅은 막대(전체) 위에 **진한 색 = 남은 것**을 겹쳤다. 색이 칠해진 쪽이 «남은 것» 이라
 *   보통의 진행 막대(채워질수록 끝나 감)와 거꾸로 읽혔고, 오른쪽 `남은 것` 이란 말도 애매했다.
 * ★ 막대 **길이 = 전체 건수**(가장 많은 항목 기준)는 그대로 — 어디에 몰려 있나도 같이 읽힌다.
 * ★ 숫자는 `처리 / 전체` — `/ 전체` 가 링크(종결 포함 목록). 빈 칸을 누르면 미해결 목록(`?open=1`) (`B-11` 정정).
 */
export type SplitRow = {
  label: string;
  color: string;
  total: number;
  open: number;
  href: string;
  openHref: string;
};

export function SplitBars({ rows, showDot = true }: { rows: SplitRow[]; showDot?: boolean }) {
  const max = Math.max(...rows.map((r) => r.total), 1);

  return (
    <ul className="xbars">
      {rows.map((r) => {
        const done = r.total - r.open;
        return (
          <li key={r.label}>
            <Link href={r.href} className="xb-label">
              {showDot && <span className="xb-dot" style={{ background: r.color }} />}
              {r.label}
            </Link>

            <span className="xb-track">
              <span
                className="xb-all" style={{ width: `max(var(--bar-min), ${(r.total / max) * 100}%)`, borderColor: r.color }}
                title={`${r.label} · 처리 ${done.toLocaleString()} / 전체 ${r.total.toLocaleString()}`}
              >
                {done > 0 && <span className="xb-done" style={{ flexBasis: `${(done / r.total) * 100}%`, background: r.color }} />}
                {/* 빈 칸 = 아직 처리 안 된 것 — 누르면 그 목록 (`?open=1`) */}
                {r.open > 0 && (
                  <Link href={r.openHref} className="xb-rest" title={`${r.label} · 아직 처리 안 된 것 ${r.open.toLocaleString()}건 — 눌러서 보기`}>
                    <span className="sr">미해결 {r.open}</span>
                  </Link>
                )}
              </span>
            </span>

            {/* ★ `처리 / 전체` (2026-10-20 · 사용자 지시 — 10개 중 3개 완료면 3/10). «미해결» 이란 말은 뺐다 */}
            <span className="xb-nums">
              <span className="xb-done-n" style={themedText(r.color)}>{done.toLocaleString()}</span>
              <Link href={r.href} className="xb-tot">/ {r.total.toLocaleString()}</Link>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
