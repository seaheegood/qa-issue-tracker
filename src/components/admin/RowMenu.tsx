/**
 * 줄 끝의 ⋯ 메뉴 (2026-12-03 · `C-76`) — 비밀번호 초기화 · 비활성 · 삭제처럼 **가끔 쓰는 동작**을 숨긴다.
 * `<details class="dd">` 라 Esc · 바깥 클릭으로 닫힌다(`PopupClose`). 안의 폼은 그대로 서버 액션이다.
 */
export function RowMenu({ children, label = "더 보기" }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="dd rowmenu">
      <summary aria-label={label} title={label}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </summary>
      <div className="rowmenu-pop">{children}</div>
    </details>
  );
}
