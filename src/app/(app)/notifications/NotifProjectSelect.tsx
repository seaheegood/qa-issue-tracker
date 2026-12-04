"use client";

import { useRouter } from "next/navigation";

/**
 * 알림 화면의 프로젝트 고르기 (2026-11-23 · `M-103`) — 고르면 그 주소로 간다.
 * ★ 주소는 서버가 만들어 넘긴다(다른 조건을 지키는 규칙이 한 곳) — 여기서는 옮겨 가기만.
 */
export function NotifProjectSelect({ value, options, allHref }: {
  value: string;
  options: { value: string; label: string; href: string }[];
  allHref: string;
}) {
  const router = useRouter();
  return (
    <select className="nf-proj" value={value} aria-label="프로젝트"
      onChange={(e) => router.push(options.find((o) => o.value === e.target.value)?.href ?? allHref)}>
      <option value="">프로젝트 전체</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
