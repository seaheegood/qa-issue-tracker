"use client";

import { useSyncExternalStore } from "react";

/**
 * 상태 카드의 **칩 접기 · 펼치기** (2026-11-19 · I-104).
 *
 * ★ 원본은 `localStorage["pt-status-cards"]`, 화면은 `<html data-stcards>` 를 보고 CSS 가 감춘다 —
 *   사이드바 접기(`SidebarToggle`)와 같은 방식이라 첫 페인트 전에 정해져 **깜빡이지 않는다.**
 */
const KEY = "pt-status-cards";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
const snapshot = () => document.documentElement.dataset.stcards !== "0";

export function StatusCardsToggle() {
  const open = useSyncExternalStore(subscribe, snapshot, () => true);
  const flip = () => {
    // ★ React 상태가 아니라 **클릭 시점의 원본**을 읽는다 (SidebarToggle 의 첫 클릭 버그와 같은 이유)
    const next = !snapshot();
    document.documentElement.dataset.stcards = next ? "1" : "0";
    try { localStorage.setItem(KEY, next ? "1" : "0"); } catch { /* 저장이 막혀도 접기는 된다 */ }
    listeners.forEach((fn) => fn());
  };
  return (
    <button type="button" className="st-tog" onClick={flip} aria-expanded={open}>
      {open ? "상태 칩 접기 ▴" : "상태 칩 펼치기 ▾"}
    </button>
  );
}

export const statusCardsInitScript = `
(function(){
  try {
    document.documentElement.dataset.stcards = localStorage.getItem('${KEY}') === '0' ? '0' : '1';
  } catch (e) { document.documentElement.dataset.stcards = '1'; }
})();
`;
