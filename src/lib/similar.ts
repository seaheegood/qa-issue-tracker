import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * «비슷한 이슈» — 등록 화면이 제목 아래에 띄우는 후보 (2026-10-29 · FB-014 · `N-81`~`N-83` · `docs/29` v2).
 *
 * ★ **알리기만 한다. 막지 않는다.** 막는 건 네 칸 완전 일치(`dup-key.ts`)뿐이다.
 *   비슷한 것까지 막으면 `결제 버튼 무반응 (iOS)` 와 `(AOS)` 처럼 **따로 고쳐야 하는 이슈**가 못 들어온다 (`R1`).
 *
 * 두 단계 — DB 가 넓게 거르고, 앱이 좁게 매긴다.
 *   ① 후보: FULLTEXT(ngram) `MATCH(title, test_path) AGAINST(…)` 상위 20 — 인덱스로 찾아 수 ms
 *   ② 점수: 글자 2개 단위 **Dice 유사도** — 제목 0.7 + Test Action 0.3 (Test Action 을 아직 안 적었으면 제목만)
 *   → `MIN_SCORE` 이상 · 상위 `LIMIT` 건
 *
 * ⚠️ 범위: **같은 프로젝트 · 숨김 제외 · 상태 무관**. 닫힌 것도 보인다 — 재발이면 Reopen 할 대상이라 알아야 한다.
 *   에픽 · 시스템 · 화면으로 좁히지 않는다 — 시스템 · 화면은 선택 칸이라 비운 이슈끼리 서로 못 찾는다.
 */

/** ★ 근거 있는 값이 아니라 **출발점**이다. 실제 이슈가 쌓이면 맞춘다 (`docs/29` 2-2) */
export const MIN_SCORE = 0.3;
export const LIMIT = 5;
const CANDIDATES = 20;

export type SimilarItem = { seq: number; title: string; status: string; closed: boolean; score: number };

/** 글자 2개씩 — 빈칸 · 문장부호를 빼고 소문자로. `로그인버튼이` 와 `로그인 버튼` 이 겹치게 */
function bigrams(s: string | null | undefined): Set<string> {
  const t = (s ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** Dice = 2·|A∩B| / (|A|+|B|). 0(안 겹침) ~ 1(같음) */
function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return (2 * both) / (a.size + b.size);
}

/**
 * 후보 id 를 뽑는다. FULLTEXT 가 없는 DB(공개 데모의 TiDB)에서는 `LIKE` 로 대신한다 (`docs/29` v1 ②).
 *
 * ⚠️ `$queryRaw` 의 `${}` 는 **자리표시자**로 들어간다 — 사람이 친 글자가 SQL 로 이어 붙지 않는다.
 */
async function candidateIds(projectId: number, query: string, title: string): Promise<number[]> {
  try {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      SELECT id FROM issues
       WHERE project_id = ${projectId}
         AND MATCH(title, test_path) AGAINST(${query} IN NATURAL LANGUAGE MODE)
       LIMIT ${CANDIDATES}
    `;
    return rows.map((r) => Number(r.id));
  } catch {
    // 제목에서 두 글자 이상인 낱말 셋까지 — 하나라도 들어간 제목
    const words = title.split(/\s+/).filter((w) => w.length >= 2).slice(0, 3);
    if (words.length === 0) return [];
    const rows = await prisma.issue.findMany({
      where: { projectId, OR: words.map((w) => ({ title: { contains: w } })) },
      select: { id: true },
      orderBy: { seq: "desc" },
      take: 200,
    });
    return rows.map((r) => r.id);
  }
}

export async function findSimilar(
  projectId: number,
  input: { title: string; testPath: string },
): Promise<SimilarItem[]> {
  const title = input.title.trim();
  if (title.length < 2) return [];
  const testPath = input.testPath.trim();

  // 검색어가 길면 FULLTEXT 가 느려진다 — 제목 전부 + Test Action 앞부분이면 충분하다
  const query = `${title} ${testPath.slice(0, 300)}`.trim();
  const ids = await candidateIds(projectId, query, title);
  if (ids.length === 0) return [];

  const rows = await prisma.issue.findMany({
    where: { id: { in: ids } },
    select: { seq: true, title: true, testPath: true, status: { select: { name: true, category: true } } },
  });

  const qt = bigrams(title);
  const qp = bigrams(testPath);
  return rows
    .map((r) => {
      const t = dice(qt, bigrams(r.title));
      const score = qp.size > 0 ? 0.7 * t + 0.3 * dice(qp, bigrams(r.testPath)) : t;
      return {
        seq: r.seq, title: r.title, status: r.status.name,
        closed: r.status.category === "CLOSED", score: Math.round(score * 100) / 100,
      };
    })
    .filter((r) => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || b.seq - a.seq)
    .slice(0, LIMIT);
}
