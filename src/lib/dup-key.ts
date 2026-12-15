import "server-only";

import { createHash } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { issueNo } from "@/lib/ui";

/**
 * 중복 지문 — **같은 이슈인가** 를 정하는 유일한 곳 (2026-10-29 · FB-014 · `N-75`~`N-78`).
 *
 * ★ 네 칸이 모두 같으면 같은 이슈다 — 이슈타이틀 · Precondition · Test Action · 기대 결과.
 *   사용자 지시: *"제목 확인과 TC 붙여넣기로 들어가는 부분이 일치하는 거"*.
 *   TC 붙여넣기가 채우는 세 칸 + 제목이다. 문제 현상 · 플랫폼 · 차수는 보지 않는다.
 *
 * ★ 왜 한 곳인가 — `buildWhere` 와 같은 이유. 등록 화면 · 대량등록 · 본문 수정 · «비슷한 이슈» API 가
 *   **서로 다르게 다듬으면** 같은 글이 한쪽에서만 걸린다. 화면은 *"이미 있다"* 고 하는데 서버는 통과시키는 식이다.
 *
 * ★ 왜 지문(해시)인가 — 긴 본문 네 칸(최대 7,200자)을 등록마다 프로젝트 전건과 견주지 않고,
 *   **인덱스 걸린 64글자 한 줄**을 견준다 (`issues_project_id_dup_key_idx`).
 */

/**
 * 한 칸을 다듬는다 — **빈칸 · 줄바꿈 차이만** 지운다 (`N-76`).
 *
 * - `\r\n`(브라우저가 보낸 줄바꿈) · 줄바꿈 · 탭 · 연달아 쓴 빈칸 → 빈칸 하나. 앞뒤 빈칸은 뗀다
 * - **NFC** 로 맞춘다 — 맥에서 복사한 한글은 자모가 풀린 NFD 로 올 때가 있다. 눈에는 같은데 바이트가 다르다
 * - ⚠️ 대소문자 · 문장부호는 **그대로 둔다.** `로그인 실패.` 와 `로그인 실패` 는 다른 이슈다 — 막는 기준은 좁을수록 오탐이 없다 (`R1`)
 * - 비어 있으면 `""` — 빈 Precondition 과 NULL 은 같다
 */
export function normalizeForDup(value: string | null | undefined): string {
  return (value ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
}

export type DupFields = {
  title: string | null | undefined;
  precondition: string | null | undefined;
  testPath: string | null | undefined;
  expected: string | null | undefined;
};

/**
 * 네 칸 → SHA-256(16진 64자).
 *
 * ⚠️ 칸 사이를 **단위 구분자(U+001F)** 로 잇는다. 빈칸으로 이으면 `제목 A` + `B` 와 `제목` + `A B` 가 같은 지문이 된다.
 *   U+001F 는 `\s` 가 아니라서 다듬기에서 지워지지 않고, 사람이 칠 일도 없다.
 * ⚠️ 이 함수의 모양(칸 순서 · 구분자 · 다듬기)을 바꾸면 **이미 저장된 지문이 전부 어긋난다.**
 *   바꿔야 하면 마이그레이션으로 다시 채우거나 NULL 로 비운다.
 */
export function dupKeyOf(f: DupFields): string {
  const joined = [f.title, f.precondition, f.testPath, f.expected].map(normalizeForDup).join("\u001f");
  return createHash("sha256").update(joined, "utf8").digest("hex");
}

export type DupHit = { seq: number; title: string; status: string; closed: boolean };

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * 같은 프로젝트에서 지문이 같은 이슈 — 없으면 `null`.
 *
 * - 지운 이슈는 행째로 없으니 당연히 빠진다 (`N-77` · 2026-11-17 — 예전엔 숨긴 이슈를 따로 뺐다)
 * - 여럿이면 **열린 것을 먼저** 돌려준다 — 안내할 원본은 지금 살아 있는 쪽이다. 다 닫혔으면 가장 최근 것 (`N-79`)
 * - 등록 · 대량등록은 **채번 잠금(`FOR UPDATE`) 안에서** `tx` 로 부른다 → 둘이 동시에 눌러도 한 건만 들어간다 (`N-80`)
 */
export async function findDuplicate(db: Db, projectId: number, dupKey: string): Promise<DupHit | null> {
  const rows = await db.issue.findMany({
    where: { projectId, dupKey },
    select: { seq: true, title: true, status: { select: { name: true, category: true } } },
    orderBy: { seq: "desc" },
    take: 20,
  });
  const pick = rows.find((r) => r.status.category !== "CLOSED") ?? rows[0];
  if (!pick) return null;
  return { seq: pick.seq, title: pick.title, status: pick.status.name, closed: pick.status.category === "CLOSED" };
}

/**
 * 막을 때 보여 줄 말 — 등록 화면과 대량등록이 **같은 문장**을 쓴다 (`N-79` · `IM-73`).
 * 원본이 닫혔으면 *"새로 올리지 말고 Reopen"* 을 덧붙인다 (사용자 결정).
 */
export function dupMessage(prefix: string | null, hit: DupHit): string {
  // ⚠️ 번호 뒤에 조사를 붙이지 않는다 — `SHOP-12와` / `SHOP-10과` 처럼 끝소리에 따라 틀린다 (`D-55-1`)
  // 번호는 화면과 같은 모양으로 — 약자가 있으면 `W-3`, 없으면 `3` (`issueNo`)
  const ref = `${issueNo(prefix, hit.seq)} (${hit.status})`;
  return hit.closed
    ? `닫힌 이슈와 같습니다 — 이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같은 이슈: ${ref}. 다시 생긴 문제라면 새로 올리지 말고 원본을 Reopen 하세요.`
    : `이미 등록된 이슈입니다 — 이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같은 이슈: ${ref}`;
}

/**
 * 대량등록 — 만들 행들에서 **중복 행을 덜어 낸다** (2026-10-29 · FB-014 · `IM-72`~`IM-74`).
 *
 * - 이미 있는 이슈와 같으면 → 그 행만 뺀다. 이유는 등록 화면과 같은 문장(`dupMessage`)
 * - **파일 안에서** 겹치면 → 먼저 나온 행만 남긴다. 둘 다 아직 DB 에 없으니 DB 만 봐서는 못 잡는다
 *
 * ★ 미리보기(매핑 화면의 *"지금 등록하면 N건"*)와 실제 등록(`commitImport`)이 **이 함수 하나**를 쓴다.
 *   갈라 두면 화면은 *"5건"* 이라 하고 2건이 만들어진다 — 화면의 숫자 = 결과 (`B-01-1` 과 같은 약속).
 * ⚠️ 실제 등록은 **채번 잠금 안에서** `tx` 로 부른다 — 같은 순간 등록 화면에서 들어온 같은 이슈를 보려면.
 */
export async function splitDuplicates<T extends { dupKey: string; rowNo: number }>(
  db: Db, projectId: number, prefix: string | null, rows: readonly T[],
): Promise<{ kept: T[]; dups: { row: T; error: string }[] }> {
  const hits = new Map<string, DupHit>();
  const keys = [...new Set(rows.map((r) => r.dupKey))];
  for (let i = 0; i < keys.length; i += 500) {
    const found = await db.issue.findMany({
      where: { projectId, dupKey: { in: keys.slice(i, i + 500) } },
      select: { seq: true, title: true, dupKey: true, status: { select: { name: true, category: true } } },
      orderBy: { seq: "desc" },
    });
    for (const f of found) {
      const hit = { seq: f.seq, title: f.title, status: f.status.name, closed: f.status.category === "CLOSED" };
      const had = hits.get(f.dupKey!);
      // 열린 원본을 먼저 — `findDuplicate` 와 같은 고르기
      if (!had || (had.closed && !hit.closed)) hits.set(f.dupKey!, hit);
    }
  }

  const firstRow = new Map<string, number>();
  const kept: T[] = [];
  const dups: { row: T; error: string }[] = [];
  for (const r of rows) {
    const hit = hits.get(r.dupKey);
    const earlier = firstRow.get(r.dupKey);
    if (hit) dups.push({ row: r, error: `중복 — ${dupMessage(prefix, hit)}` });
    else if (earlier !== undefined) {
      dups.push({
        row: r,
        error: `중복 — 이 파일의 ${earlier}줄과 이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같습니다. 먼저 나온 줄만 만듭니다.`,
      });
    } else {
      firstRow.set(r.dupKey, r.rowNo);
      kept.push(r);
    }
  }
  return { kept, dups };
}
