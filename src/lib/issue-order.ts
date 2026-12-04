import type { Prisma } from "@prisma/client";

import { buildWhere, parseFilter, type SearchParams } from "@/lib/issue-filter";
import { prisma } from "@/lib/prisma";

/**
 * 목록의 **차례** — `?sort=updated&dir=asc` (2026-11-17 · 목록 화면에서 꺼냄).
 *
 * ★ 목록과 «이전/다음»(`D-131`)이 **같은 차례**를 써야 한다. 갈라 두면 목록에서 바로 아래 있던 이슈와
 *   `다음 ›` 이 데려가는 이슈가 달라진다 — 필터를 `buildWhere` 한 곳에 둔 것과 같은 이유다.
 *
 * ★ **아는 키만 받는다.** 화이트리스트가 아니면 `?sort=;drop` 같은 값이 그대로
 *   `orderBy` 로 가고, Prisma 가 던지면 목록 전체가 500 이 된다 (재현율과 같은 이유).
 * ⚠️ `pri` 는 코드가 아니라 **`sortOrder`** 로 정렬한다. 코드(`P1`·`CRIT`)는
 *   프로젝트마다 다르고, 사람이 기대하는 건 *"급한 것부터"* 다.
 */
export const SORTS: Record<string, (d: "asc" | "desc") => Prisma.IssueOrderByWithRelationInput> = {
  seq: (d) => ({ seq: d }),
  pri: (d) => ({ priority: { sortOrder: d === "desc" ? "asc" : "desc" } }),
  title: (d) => ({ title: d }),
  created: (d) => ({ createdAt: d }),
  updated: (d) => ({ updatedAt: d }),
  reported: (d) => ({ reportedAt: d }),
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** 정렬은 필터가 아니다 — `FILTER_KEYS` 에 넣지 않는다 (`page` 와 같은 취급) */
export function parseSort(sp: SearchParams): { sort: string; dir: "asc" | "desc" } {
  const s = one(sp.sort);
  return { sort: s && SORTS[s] ? s : "seq", dir: one(sp.dir) === "asc" ? "asc" : "desc" };
}

/**
 * ★ 같은 값이 여럿이면 차례가 흔들린다 — 번호를 **두 번째 기준**으로 고정한다.
 *   (수정일이 같은 두 건이 쪽을 넘길 때마다 자리를 바꾸면 훑기가 안 된다)
 */
export function orderByFor(sort: string, dir: "asc" | "desc"): Prisma.IssueOrderByWithRelationInput[] {
  return sort === "seq" ? [SORTS.seq(dir)] : [SORTS[sort](dir), { seq: "desc" }];
}

/** 목록 하나를 끝까지 훑을 때의 상한 — 번호만 뽑으므로 가볍다 */
const SCAN_MAX = 5000;

export type Neighbors = {
  prev: number | null;
  next: number | null;
  /** 목록에서 몇 번째(1부터) · 몇 건 중. 목록에 없으면 null — 번호 차례로 대신 갔다 */
  index: number | null;
  total: number | null;
};

/**
 * «이전/다음» — **보던 목록**(필터 · 검색) 안에서 **등록 순서**로 (2026-11-17 · `D-131` · 2026-11-26 정정 `D-131-1`).
 *
 * ★★ 2026-11-26 · 사용자 결정 — **오른쪽(다음) = 더 최근에 등록한 이슈.** 예전엔 «목록에서 아래 줄» 이라
 *   기본 정렬(번호 내림)에서 오른쪽을 누르면 번호가 **작아졌다.** 이제 정렬과 상관없이 등록 순서(번호 오름)로 움직이고,
 *   가운데 «n / 전체» 도 **오래된 순으로 몇 번째**라 오른쪽을 누르면 번호와 함께 커진다.
 * ★ 이 이슈가 그 목록에 없으면(필터에 안 걸림 · 새 탭으로 열림) 프로젝트 전체에서 번호 차례 — 같은 방향(다음 = 번호 큰 쪽).
 *   숨긴 이슈는 어느 쪽이든 건너뛴다.
 */
export async function neighborsOf(projectId: number, seq: number, sp: SearchParams): Promise<Neighbors> {
  const f = parseFilter(sp);
  const rows = await prisma.issue.findMany({
    where: buildWhere(projectId, f),
    orderBy: { seq: "asc" },                 // 등록 순서 — 목록의 정렬(sort · dir)은 따르지 않는다
    select: { seq: true },
    take: SCAN_MAX,
  });
  const i = rows.findIndex((r) => r.seq === seq);
  if (i !== -1) {
    return {
      prev: i > 0 ? rows[i - 1].seq : null,                   // 더 오래된
      next: i < rows.length - 1 ? rows[i + 1].seq : null,     // 더 최근
      index: i + 1, total: rows.length,
    };
  }
  const base = { projectId };
  const [older, newer] = await Promise.all([
    prisma.issue.findFirst({ where: { ...base, seq: { lt: seq } }, orderBy: { seq: "desc" }, select: { seq: true } }),
    prisma.issue.findFirst({ where: { ...base, seq: { gt: seq } }, orderBy: { seq: "asc" }, select: { seq: true } }),
  ]);
  return { prev: older?.seq ?? null, next: newer?.seq ?? null, index: null, total: null };
}
