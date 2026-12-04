import Link from "@/components/Link";
import { StatusCardsToggle } from "./StatusCardsToggle";

export type CardChip = { code: string; name: string; color: string; count: number; on: boolean; href: string };
export type CardGroup = { cat: string; label: string; total: number; state: "on" | "part" | ""; href: string; chips: CardChip[] };

/**
 * 목록 위 **상태 카드 넷** — 미해결 · 대기 · 처리됨 · 종결 (2026-11-19 · 사용자 지시 · I-104).
 *
 * ★ 칩 = 그 상태 넣고 빼기(여러 개) · 카드 빈 곳 = 그 묶음 통째로 넣고 빼기.
 *   사이드바 · 필터 바 `상태` 와 **같은 주소(`?status=`)** 를 쓴다 — 어디서 바꿔도 셋이 같이 바뀐다.
 * ★ 숫자는 **지금 걸린 다른 필터 기준**(상태만 뺀 `buildWhere`) — 칩 하나만 누르면 그 숫자만큼 나온다
 *   (대시보드의 «화면의 숫자 = 링크 결과 건수»). 사이드바 숫자는 프로젝트 전체라 다를 수 있다.
 * ★ 전부 링크라 JS 없이도 된다. 카드 빈 곳은 카드 전체를 덮는 링크(`.st-hit`)가 받고, 칩은 그 위에 선다 —
 *   링크 안에 링크를 넣을 수 없어서다.
 * ★ 툴바 **위**에 둔다 — 툴바(sticky) 안에 넣으면 붙어 다니는 높이가 늘어 표가 늘 그만큼 줄어든다.
 */
export function StatusCards({ groups, neg }: { groups: CardGroup[]; neg: boolean }) {
  if (groups.length === 0) return null;
  return (
    <section className={`st-cards-wrap${neg ? " neg" : ""}`} aria-label="상태 카드">
      <div className="st-cards">
        {groups.map((g) => (
          <div key={g.cat} className={`st-card${g.state ? ` ${g.state}` : ""}`} data-cat={g.cat}>
            <Link className="st-hit" href={g.href} aria-label={`${g.label} 전체 넣고 빼기`}
              title={`빈 곳을 누르면 ${g.label} 전체를 넣고 뺍니다`} />
            <div className="st-head">
              <span className="st-name">{g.label}</span>
              <b className="st-total">{g.total.toLocaleString()}</b>
            </div>
            <div className="st-chips">
              {g.chips.map((c) => (
                <Link key={c.code} href={c.href}
                  className={`st-chip${c.on ? " on" : ""}${c.count === 0 ? " zero" : ""}`}
                  aria-pressed={c.on} title={`${c.name} 넣고 빼기`}>
                  <span className="st-dot" style={{ background: c.on ? "#fff" : c.color }} />
                  {c.name}
                  <span className="st-n">{c.count.toLocaleString()}</span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="st-foot"><StatusCardsToggle /></div>
    </section>
  );
}
