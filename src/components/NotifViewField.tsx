"use client";

import { useEffect, useRef } from "react";

/**
 * 알림을 누를 때 **지금 고른 여는 방식**을 같이 보낸다 (2026-11-26 · 사용자 지시 · M-108).
 *
 * ★ 여는 방식(사이드탭 / 전체화면)은 브라우저에만 있다(`<html data-issue-view>` · `localStorage["pt-issue-view"]`) —
 *   서버 액션은 못 읽는다. 그래서 **누르기 직전** 값을 읽어 폼에 싣는다(그려 둔 뒤 스위치를 바꿔도 지금 값이 가게).
 * ★ 좁은 화면(≤980px)은 사이드탭을 쓰지 않는다 — 목록의 줄 클릭(`PeekLinks`)과 같은 규칙.
 * ★ JS 가 없으면 값이 비고, 서버는 예전처럼 전체 화면으로 보낸다.
 */
export function NotifViewField() {
  const ref = useRef<HTMLInputElement>(null);
  const from = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const fill = () => {
      if (!ref.current) return;
      const panel = document.documentElement.dataset.issueView !== "page" && window.innerWidth > 980;
      ref.current.value = panel ? "panel" : "page";
      // ★ 지금 보는 주소 — 같은 프로젝트 목록이면 서버가 그 필터 · 정렬을 그대로 두고 패널만 연다 (M-108-1)
      if (from.current) from.current.value = window.location.pathname + window.location.search;
    };
    /**
     * ⚠️ `submit` 에서 채우면 늦다 (2026-11-26 · 개발 서버에서 재현) — React 가 폼 데이터를 먼저 만들어
     *   `view` 가 빈 채로 갔다. 그래서 **누르기 직전**(마우스 누름 · 포커스 · 키)에 채우고, 처음 그릴 때도 한 번 채운다.
     */
    fill();
    const evs = ["pointerdown", "focusin", "keydown"] as const;
    evs.forEach((e) => form.addEventListener(e, fill, true));
    return () => evs.forEach((e) => form.removeEventListener(e, fill, true));
  }, []);
  // ⚠️ `value` · `defaultValue` 를 주지 않는다 — 숨은 입력칸은 다시 그릴 때마다 React 가 그 값으로 **덮어써**
  //   벨 창(탭을 누르면 다시 그린다)에서 채워 둔 값이 지워졌다 (2026-11-26 · 개발 서버에서 재현)
  return (
    <>
      <input ref={ref} type="hidden" name="view" />
      <input ref={from} type="hidden" name="from" />
    </>
  );
}
