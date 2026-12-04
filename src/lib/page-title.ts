import "server-only";

import { prisma } from "@/lib/prisma";
import { issueNo } from "@/lib/ui";

/**
 * 브라우저 탭 제목 (2026-11-19 · 사용자 지시 · `C-74`).
 *
 * ★ 이슈는 **`[CRM-691] 이슈타이틀`** — 번호를 대괄호로 감싸 앞에 둔다(`번호·제목 복사` 와 같은 모양 · 2026-11-19 사용자 지시). 탭이 좁으면 브라우저가 뒤를 자르니 번호는 늘 보이고,
 *   넓으면 무슨 이슈인지까지 보인다. 탭을 여러 개 열어 두고 찾기 쉽게.
 * ★ 화면은 **`이슈리스트 · CRM`** 처럼 «화면 · 프로젝트 키».
 * ⚠️ 권한 확인을 하지 않는다 — 이 함수는 제목만 만든다. 로그인은 `proxy.ts` 가, 화면은 각 페이지가 지킨다.
 */
const MAX = 80;

export async function issueTabTitle(projectKey: string, seqRaw: string | number | undefined): Promise<string | null> {
  const seq = Number(seqRaw);
  if (!Number.isInteger(seq) || seq < 1) return null;
  const issue = await prisma.issue.findFirst({
    where: { seq, project: { key: projectKey.toUpperCase() } },
    select: { title: true, project: { select: { issuePrefix: true } } },
  });
  if (!issue) return null;
  const t = `[${issueNo(issue.project.issuePrefix, seq)}] ${issue.title}`;
  return t.length > MAX ? `${t.slice(0, MAX - 1)}…` : t;
}

export const screenTitle = (screen: string, projectKey: string) => `${screen} · ${projectKey.toUpperCase()}`;
