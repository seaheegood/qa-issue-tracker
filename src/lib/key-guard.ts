/**
 * 방향키로 이슈를 넘겨도 되는 순간인가 (2026-12-01 · `D-131-2`).
 *
 * ★ 방향키는 원래 주인이 많다 — 입력칸의 커서, `<select>` 의 값, 패널 폭 손잡이, 메뉴.
 *   그 주인이 있는 동안에는 **넘기지 않는다.** Esc 로 패널 닫기(`PopupClose`)와 같은 생각이다.
 * ★ ⌘ · Ctrl · Alt · Shift 와 같이 누르면 손대지 않는다 — Alt+← 는 브라우저의 뒤로가기다.
 */
export function navKeyBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return true;
  const a = document.activeElement as HTMLElement | null;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
  if (a?.closest(".peek-handle, [role=separator], [role=menu], [role=listbox]")) return true;
  // 떠 있는 것 · 쓰는 중인 것 — 넘기면 날아가거나 엉뚱한 곳이 바뀐다
  if (document.querySelector(
    ".qs-menu, .qs-pop, [role=dialog], .modal-back, .notebox.popover, " +
    "details.dd[open], details.proj[open], details.edit-wrap[open], details.ddel[open]",
  )) return true;
  return false;
}
