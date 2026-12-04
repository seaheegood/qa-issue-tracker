"use client";

import { usePathname, useRouter } from "next/navigation";

import Link from "@/components/Link";
import { useProjectKey } from "@/components/useProjectKey";
import { readViewMode } from "@/app/(app)/p/[key]/issues/PeekLinks";

/**
 * 새 이슈 링크의 클릭 — **이슈 목록에서 여는 방식이 «사이드탭» 이면 사이드탭으로** (`N-01-8`).
 * 걸어 둔 필터는 그대로 `?new=1` 만 더한다. ⌘클릭 · 좁은 화면 · 다른 화면 · 전체화면 설정이면 링크 그대로(등록 화면).
 * ★ 둥근 [+](`C-77`)와 목록 툴바의 «새 이슈» 가 **같은 판정**을 쓴다(같은 날 사용자 지시).
 */
function useNewIssueClick(key: string | null) {
  const path = usePathname();
  const router = useRouter();
  return (e: React.MouseEvent) => {
    const list = `/p/${key}/issues`;
    if (!key || path !== list || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (readViewMode() !== "panel" || window.innerWidth <= 980) return;
    e.preventDefault();
    const sp = new URLSearchParams(window.location.search);
    sp.delete("peek"); sp.delete("history");
    sp.set("new", "1");
    router.push(`${list}?${sp}`, { scroll: false });
  };
}

/** 목록 툴바의 «새 이슈» 버튼 */
export function NewIssueButton({ projectKey }: { projectKey: string }) {
  const onClick = useNewIssueClick(projectKey);
  return (
    <Link href={`/p/${projectKey}/issues/new`} className="btn-new" onClick={onClick}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M12 5v14M5 12h14" />
      </svg>
      새 이슈
    </Link>
  );
}

/**
 * 오른쪽 아래 둥근 [+] — 어느 화면에서든 **새 이슈** (2026-12-03 · 사용자 지시 · `C-77`). 등록 화면에서는 숨긴다.
 */
export function NewIssueFab({ fallbackKey }: { fallbackKey: string | null }) {
  const key = useProjectKey(fallbackKey);
  const path = usePathname();
  const onClick = useNewIssueClick(key);
  if (!key || path.endsWith("/issues/new")) return null;
  return (
    <Link href={`/p/${key}/issues/new`} className="fab" aria-label="새 이슈" title="새 이슈" onClick={onClick}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </Link>
  );
}
