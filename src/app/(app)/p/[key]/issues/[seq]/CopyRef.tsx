"use client";

import { useState } from "react";

import { copyText } from "@/lib/copy";

/**
 * `번호·제목 복사` — `[CRM-100] 이슈타이틀` 을 클립보드로 (2026-11-18 · 사용자 지시 · `D-133`).
 *
 * ★ TC 의 «QA Comment» 에 이슈가 난 케이스를 적을 때 이 형식으로 붙여 넣는다 — 번호와 제목을 따로 고르던 일을 한 번에.
 * ★ 사내망 HTTP 에서도 된다 (`copyText` · C-72). 마우스를 올리면 복사될 글이 그대로 보인다.
 */
export function CopyRef({ text }: { text: string }) {
  const [done, setDone] = useState<"" | "ok" | "fail">("");
  return (
    <button
      type="button"
      className="btn-ghost sm copy-ref"
      title={`복사: ${text}`}
      onClick={async () => {
        const ok = await copyText(text);
        setDone(ok ? "ok" : "fail");
        setTimeout(() => setDone(""), 1800);
      }}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="9" width="12" height="12" rx="2" />
        <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
      </svg>
      {done === "ok" ? "복사했습니다" : done === "fail" ? "복사 못 함" : "번호·제목 복사"}
    </button>
  );
}
