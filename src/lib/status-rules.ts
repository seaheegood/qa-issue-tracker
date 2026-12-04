import { asksCloseReason, CLOSE_NEEDS_NOTE, CLOSE_REASON_LABEL, CLOSE_REASONS, type CloseReason } from "@/lib/ui";

/**
 * 상태를 바꿔도 되는가 — **한 건 바꾸기(`changeStatus`)와 일괄(`bulkStatus`)이 같이 쓰는 판정** (2026-11-17 · `U-17`).
 *
 * ★ 갈라 두면 단건과 일괄의 규칙이 어긋난다 — 한쪽에서만 반영 버전을 안 묻는 날이 온다.
 * ★ DB 를 안 본다(순수 함수). 전이 규칙 행 · 두 상태 · 이슈의 지금 반영 버전을 받아 판정만 한다.
 *   중복의 «원본 번호» 처럼 DB 를 봐야 하는 것은 부르는 쪽이 따로 본다.
 */
export type StatusLite = { name: string; code: string; category: string };
export type TransitionLite = { isActive: boolean; requireNote: boolean; noteLabel: string | null } | null;
export type StatusInput = { note: string; closeReason: string; fixedVersion: string };

export type Verdict =
  | { ok: false; error: string }
  | { ok: true; close: CloseReason | null; nextFixedVersion: string | undefined };

export function judgeStatusChange(args: {
  from: StatusLite | null;
  to: StatusLite;
  transition: TransitionLite;
  currentFixedVersion: string | null;
  input: StatusInput;
}): Verdict {
  const { from, to, transition, currentFixedVersion, input } = args;
  const fromName = from?.name ?? "현재 상태";

  // ── 전이 규칙 (docs/13 D-01) — 화면에서도 막지만 서버에서 한 번 더 본다
  if (!transition?.isActive) return { ok: false, error: `'${fromName}' 에서 '${to.name}' 로는 바꿀 수 없습니다.` };

  // ── 반영 버전 (요구사항서 03 "Fixed — 반영 버전 필수") — 이미 있으면 다시 안 묻는다
  let nextFixedVersion: string | undefined;
  if (to.category === "RESOLVED" && to.code === "FIXED") {
    if (!input.fixedVersion && !currentFixedVersion) return { ok: false, error: "어느 버전에 반영됐는지 적어주세요." };
    if (input.fixedVersion) nextFixedVersion = input.fixedVersion;
  }

  // ── 종결 사유 (docs/13 §4) — `Closed` 로 갈 때만 (`D-130`)
  let close: CloseReason | null = null;
  if (asksCloseReason(to)) {
    if (!(CLOSE_REASONS as readonly string[]).includes(input.closeReason)) return { ok: false, error: "종결 사유를 골라주세요." };
    close = input.closeReason as CloseReason;
    if (CLOSE_NEEDS_NOTE[close] && !input.note) {
      return { ok: false, error: `'${CLOSE_REASON_LABEL[close]}' 로 닫으려면 사유가 필요합니다.` };
    }
  }

  // ── Reason (docs/13 D-06) — 도착 상태가 아니라 **전이**가 정한다
  if (transition.requireNote && !input.note) {
    return { ok: false, error: `'${fromName}' → '${to.name}' 은 ${transition.noteLabel ?? "사유"} 가 필요합니다.` };
  }

  return { ok: true, close, nextFixedVersion };
}
