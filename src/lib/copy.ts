/**
 * 글을 클립보드에 넣는다 — **사내망 HTTP 에서도** (2026-11-18 · `C-72`).
 *
 * ★ `navigator.clipboard` 는 **보안 맥락(HTTPS · localhost)에서만** 있다. 운영은 `http://192.168.130.212` 라
 *   그 객체가 아예 없었다 — 개발(localhost)에서는 돼서 아무도 몰랐고, 운영의 `복사` 버튼은 죽어 있었다.
 * ★ 없으면 옛 방법 — 화면 밖 textarea 를 잠깐 만들어 고르고 `execCommand("copy")`. 비보안 맥락에서도 사람이 누른
 *   클릭 안이면 된다. 둘 다 실패하면 false — 화면이 «직접 선택해 복사» 로 안내한다.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* 권한 거절 등 — 아래 방법으로 */ }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 복사에 실패했을 때 — 그 요소의 글을 통째로 골라 둔다(사람이 ⌘C 만 누르면 되게) */
export function selectAll(el: Element | null) {
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
