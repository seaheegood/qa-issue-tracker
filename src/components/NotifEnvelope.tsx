/**
 * 알림 읽음 표시 — 안 읽음 = **닫힌 편지봉투**, 읽음 = **열린 편지봉투** (2026-11-24 · 사용자 지시 · M-105 정정).
 * 점보다 뜻이 바로 읽힌다. 색 · 크기는 CSS(`.nf-env`)가 정한다 — 알림 화면과 벨 창이 같이 쓴다.
 */
export function NotifEnvelope({ read }: { read: boolean }) {
  return read ? (
    <svg className="nf-env open" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 4l9 6.5V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="m3 10.5 9 6 9-6" />
    </svg>
  ) : (
    <svg className="nf-env" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5.5" width="18" height="13" rx="1.5" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </svg>
  );
}
