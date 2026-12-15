"use client";

import { useEffect } from "react";

/**
 * 열린 팝업을 **Esc** 로 닫는다. 바깥을 눌러도 닫힌다.
 *
 * ★ 이 앱의 팝업은 전부 `<details>` 다 — 자바스크립트가 없어도 열리라고 그렇게 만들었다.
 *   그 대가로 **닫는 방법이 "그 버튼을 다시 누르기" 하나뿐**이었다. 필터를 고르고
 *   다른 데를 누르면 메뉴가 그대로 떠 있어서 뒤를 가린다.
 *
 * ★ 여기서 여는 방법은 손대지 않는다. **닫는 방법만 더한다.**
 *   그래서 JS 가 없어도 예전과 똑같이 동작한다 — 닫기가 불편할 뿐이다.
 *
 * ★ 대상은 `.dd`(툴바 드롭다운 · 저장된 필터 · 일괄 · 알림 벨)와 `.proj`(프로젝트 전환)
 *   **뿐이다.** 이슈 수정(`.edit-wrap`)과 답글(`.reply-wrap`)은 폼이지 팝업이 아니다 —
 *   Esc 로 닫으면 **쓰던 글이 날아간다.** 상태 묶음(`.group`)도 접는 장치라 제외한다.
 */
const POPUP = "details.dd[open], details.proj[open]";

/**
 * ★ **사이드탭(이슈 패널)도 Esc 로 닫는다** (2026-11-30 · 사용자 지시 · `D-110-6`).
 *   닫을 게 더 작은 것부터 — 팝업 · 메뉴가 떠 있으면 그것이 먼저 닫히고, 패널은 **마지막**이다.
 *   패널을 닫는 것도 링크(`.peek-x` — `?peek` 만 뺀 목록 주소)를 누르는 것이다. 닫는 길이 하나라야 어긋나지 않는다.
 *
 * ⚠️ **쓰던 글을 날리지 않는다** — 입력칸에 초점이 있거나(코멘트 · 검색 · 사유) 본문 수정 폼이 열려 있으면 닫지 않는다.
 *   입력칸의 Esc 는 그 칸의 것이다(멘션 목록 닫기 · 코멘트 수정 취소).
 * ★ 상태 사유 팝오버(`.notebox.popover`)가 떠 있으면 Esc 는 그 «취소» 다 — 패널은 그대로.
 */
function closePeek(e: KeyboardEvent) {
  if (e.defaultPrevented) return;                       // 다른 곳(멘션 목록 · 메뉴)이 이미 이 Esc 를 썼다
  const peek = document.querySelector(".peek");
  const x = peek?.querySelector<HTMLElement>(".peek-x");
  if (!peek || !x) return;
  // 다른 떠 있는 것 — 목록의 상태 메뉴 · 사유 창 · 엑셀 열 고르기 등은 각자 닫힌다
  if (document.querySelector(".qs-menu, .qs-pop, [role=dialog]")) return;
  const a = document.activeElement as HTMLElement | null;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) {
    // 사유 팝오버 안이면 그 팝오버만 취소한다
    const box = a.closest(".notebox.popover");
    if (box) { e.preventDefault(); box.querySelector<HTMLElement>(".notebtns .btn-ghost")?.click(); }
    return;
  }
  const pop = peek.querySelector(".notebox.popover");
  if (pop) { e.preventDefault(); pop.querySelector<HTMLElement>(".notebtns .btn-ghost")?.click(); return; }
  if (peek.querySelector("details.edit-wrap[open]")) return;
  // 새 이슈 패널에 적은 글이 있으면 닫지 않는다 — Esc 한 번에 쓰던 이슈가 날아가면 안 된다 (N-01-8)
  if (peek.classList.contains("peek--new") &&
      Array.from(peek.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("form.newissue textarea, form.newissue input[name=title]")).some((x) => x.value.trim())) return;
  e.preventDefault();
  x.click();
}

export function PopupClose() {
  useEffect(() => {
    const close = (d: Element) => {
      d.removeAttribute("open");
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      /**
       * ★★ **팝업이 먼저다** (2026-09-17). 변경 이력 팝업은 `<details>` 가 아니라
       *   주소로 여닫는다(`?history=1`) — 그래서 닫는 것도 **링크를 누르는 것**이다.
       *
       * ★ 닫는 법을 여기 모으는 이유 — 팝업이 생기면서 «닫는 방식»이 둘이 됐다.
       *   각자 Esc 를 달면 **하나만 고쳐도 다른 하나가 어긋난다** (`S-05`~`S-08` 과 같은 생각).
       * ⚠️ 팝업이 떠 있으면 아래 `<details>` 는 건드리지 않는다 — 한 번에 하나만 닫는다.
       */
      const modalX = document.querySelector<HTMLElement>(".modal-back .modal-x");
      if (modalX) {
        e.preventDefault();
        modalX.click();
        return;
      }

      const open = document.querySelectorAll(POPUP);
      if (open.length === 0) {
        closePeek(e);
        return;
      }
      // 브라우저 기본 Esc(입력 되돌리기 등)를 가로채지 않도록, 실제로 닫을 게
      // 있을 때만 막는다.
      e.preventDefault();
      open.forEach((d) => {
        close(d);
        // 닫은 뒤 초점을 그 버튼으로 돌려준다. 안 그러면 키보드 사용자가
        // 문서 맨 위로 튕긴다.
        (d.querySelector("summary") as HTMLElement | null)?.focus();
      });
    };

    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      document.querySelectorAll(POPUP).forEach((d) => {
        if (!d.contains(t)) close(d);
      });
    };

    document.addEventListener("keydown", onKey);
    // 캡처 단계에서 듣는다. 메뉴 안의 링크가 자기 자신을 지우며 사라지면
    // 버블 단계에서는 `contains` 가 이미 false 가 되어 엉뚱하게 닫힌 것처럼 보인다.
    document.addEventListener("mousedown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, []);

  return null;
}
