"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * 머리줄의 **전체 선택** (2026-11-16 · 사용자 지시 · `U-15`).
 *
 * ★ **이 쪽(지금 보이는 줄)만** 고른다. 필터 결과 전체는 고르지 않는다 —
 *   실수로 수백 건을 바꾸는 사고를 막는 게 먼저다 (`U-06`). 한 쪽은 최대 100건이고
 *   일괄 편집 상한도 100이라 *"골랐는데 거절"* 이 생기지 않는다.
 * ★ 줄 체크박스는 서버가 그린 평범한 `<input>` 이다(`U-02` — JS 없이 동작). 그래서 여기서는
 *   DOM 의 `input.row-check` 를 직접 바꾸고 **`change` 이벤트를 보낸다** — 고른 개수 배지(`BulkBar`)가
 *   document 의 `change` 를 듣고 세기 때문이다. 이벤트 없이 `checked` 만 바꾸면 배지가 0 으로 남는다.
 * ★ 모양 셋 — 전부 고름(체크) · 일부(`-` · indeterminate) · 없음(빈칸).
 *   쪽 · 필터가 바뀌면 줄이 새로 그려지므로(`useSearchParams`) 다시 센다.
 */
export function SelectAllCheck() {
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"none" | "some" | "all">("none");
  const params = useSearchParams();

  useEffect(() => {
    const rows = () => Array.from(document.querySelectorAll<HTMLInputElement>("input.row-check"));
    const sync = () => {
      const all = rows();
      const on = all.filter((c) => c.checked).length;
      setState(on === 0 || all.length === 0 ? "none" : on === all.length ? "all" : "some");
    };
    sync();
    document.addEventListener("change", sync);
    document.addEventListener("it-sel", sync);   // 쪽을 넘겨 다시 체크된 것 (U-16)
    return () => {
      document.removeEventListener("change", sync);
      document.removeEventListener("it-sel", sync);
    };
  }, [params]);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);

  const toggle = () => {
    const next = state !== "all";   // 일부만 골랐으면 «전부» 로 — 흔한 체크박스 약속
    for (const c of document.querySelectorAll<HTMLInputElement>("input.row-check")) {
      if (c.checked !== next) {
        c.checked = next;
        c.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  };

  return (
    <input
      ref={ref}
      type="checkbox"
      className="row-check-all"
      checked={state === "all"}
      onChange={toggle}
      aria-label="이 쪽 이슈 전부 고르기"
      title="이 쪽 이슈 전부 고르기"
      suppressHydrationWarning
    />
  );
}
