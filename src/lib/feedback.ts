/**
 * 의견에 붙는 «보던 화면» 주소를 **우리 사이트 안의 경로로만** 받는다.
 *
 * ★ 이 값은 관리자 화면에서 **링크로** 그려진다. `javascript:…` 나 `//다른사이트` 가 들어오면
 *   관리자가 누르는 순간 남의 코드가 돈다. 로그인의 `next` 와 같은 규칙이다 (`C-02`).
 */
export function safeInternalPath(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().slice(0, 500) : "";
  if (!s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\")) return null;
  return s;
}

/** 의견 종류 (2026-12-03 · `F-10`) — 보내는 사람이 고른다(안 골라도 된다) */
export const FEEDBACK_KINDS = [
  { v: "INCONVENIENT", label: "불편해요" },
  { v: "WISH", label: "있었으면 해요" },
  { v: "BUG", label: "오류 같아요" },
] as const;
export const kindLabel = (v: string | null | undefined) => FEEDBACK_KINDS.find((k) => k.v === v)?.label ?? null;

/** 처리 상태 (2026-12-03 · `F-11`) — 관리자가 바꾸고, 보낸 사람이 «내가 보낸 의견» 에서 본다 */
export const FEEDBACK_STATUS = [
  { v: "NEW", label: "받음" },
  { v: "DOING", label: "처리 중" },
  { v: "DONE", label: "반영됨" },
  { v: "HOLD", label: "보류" },
] as const;
export const statusLabel = (v: string) => FEEDBACK_STATUS.find((s) => s.v === v)?.label ?? v;
