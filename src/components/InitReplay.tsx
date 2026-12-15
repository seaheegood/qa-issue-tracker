"use client";

import { useEffect } from "react";

/**
 * 첫 화면 초기화 스크립트를 **한 번 더** 돌린다 — 그 스크립트들이 안 돈 경우에만 (2026-10-14 · C-11-1).
 *
 * ★ 왜. 루트 레이아웃의 인라인 `<script>` 다섯(테마 · 패널 · 사이드바 · 칸 · 칸 폭)은 서버가 그린
 *   HTML 에서만 실행된다. 그런데 **앱 안에서 `notFound()` 로 가는 404**(없는 이슈 번호 등)는 Next 가
 *   루트 레이아웃을 **클라이언트에서 다시 그리고**, 그때 React 는 `<script>` 를 실행하지 않는다
 *   (*"Encountered a script tag while rendering React component"*). 그래서 다크 테마 사용자에게
 *   **밝은 404** 가 떴다 — 개발 서버와 프로덕션 빌드 둘 다.
 *
 * ★ 표시: 테마 스크립트는 **언제나** `data-theme` 를 찍는다. 그게 비어 있으면 아무것도 안 돈 것이다.
 *   평소에는 이미 찍혀 있어서 이 컴포넌트는 아무 일도 하지 않는다.
 */
export function InitReplay({ scripts }: { scripts: string[] }) {
  useEffect(() => {
    if (document.documentElement.dataset.theme) return;
    // 우리가 만든 상수 문자열만 받는다 (layout.tsx) — 사용자 입력이 아니다
    for (const s of scripts) new Function(s)();
  }, [scripts]);
  return null;
}
