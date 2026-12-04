"use client";

import { useEffect, useState } from "react";

const KEY = "pt-details";

/**
 * 상세의 속성 칸 — **넓으면 오른쪽 칸, 좁으면 «세부사항» 으로 접힌다** (2026-11-27 · 사용자 지시 · `D-138`).
 *
 * ★ 넓은지 좁은지는 **CSS 가 정한다** (패널은 컨테이너 폭 · 전체 화면은 화면 폭). 여기는 접힘 상태만 든다 —
 *   넓을 때는 CSS 가 머리 버튼을 숨기고 내용을 늘 보이게 하므로 이 상태와 무관하다.
 * ★ 펼침 여부는 기억한다(`localStorage["pt-details"]`) — 늘 펼쳐 보는 사람이 이슈마다 다시 누르지 않게.
 * ⚠️ 접혀도 안의 폼은 **그대로 마운트**돼 있다(감추기만) — 고르던 값 · 사유 팝오버 상태가 날아가지 않는다.
 */
export function SideDetails({ summary, children }: { summary: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소는 하이드레이션 뒤에만 읽는다 (서버 그림과 어긋나지 않게)
    if (localStorage.getItem(KEY) === "1") setOpen(true);
  }, []);
  const toggle = () => {
    setOpen((v) => {
      localStorage.setItem(KEY, v ? "0" : "1");
      return !v;
    });
  };

  return (
    <aside className={`detail-side${open ? " open" : ""}`}>
      <button type="button" className="side-toggle" aria-expanded={open} onClick={toggle}>
        <svg className="side-car" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
        <b>세부사항</b>
        {!open && <span className="side-sum">{summary}</span>}
      </button>
      <div className="side-body">{children}</div>
    </aside>
  );
}
