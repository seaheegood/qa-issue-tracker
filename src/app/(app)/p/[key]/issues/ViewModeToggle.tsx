"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";

/** 스위치의 켜짐 값(aria-checked)을 그리기 위한 작은 저장소 — 원본은 `<html data-issue-view>` */
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const isPanel = () => document.documentElement.dataset.issueView !== "page";

/**
 * 이슈를 **어떻게 열 것인가** — 전체화면 / 사이드탭.
 *
 * ★ 라벨은 `전체화면` · `사이드탭` 이다 (2026-09-17 사용자 지시).
 *   ⚠️ 안쪽 이름(`panel` · `.vm-panel` · `pt-issue-view`)은 **그대로 둔다** —
 *     CSS·blocking 스크립트·저장된 값이 전부 그 이름을 쓴다. 라벨만 바꾼다.
 *
 * ★ **상태를 들고 있지 않는다.** 원본은 `localStorage["pt-issue-view"]` 이고,
 *   `<html data-issue-view>` 가 그 사본이다. 어느 쪽이 켜졌는지는 **CSS 가 그린다**
 *   (`:root[data-issue-view="panel"] .vm-panel`). 그래서 서버 렌더와 어긋날 일이 없다 —
 *   `ThemeToggle` 과 똑같은 방식이다 (C-12).
 *
 * ★ 이 선택은 **쿠키가 아니다.** 서버가 알 필요가 없는 개인 취향이고,
 *   쿠키로 두면 요청마다 실려 가면서 캐시 키까지 흔든다. 열린 패널이 무엇인지는
 *   주소(`?peek=`)가 말하고, 취향만 브라우저가 기억한다.
 *
 * ★ **사이드탭을 보다가 `전체화면` 을 누르면 보던 이슈를 그대로 전체화면으로 연다.**
 *   그냥 패널만 닫으면 방금 읽던 것이 사라진다.
 */
export function ViewModeToggle() {
  const router = useRouter();

  const set = (mode: "page" | "panel") => {
    document.documentElement.dataset.issueView = mode;
    listeners.forEach((fn) => fn());
    try {
      localStorage.setItem("pt-issue-view", mode);
    } catch {
      // 시크릿 모드 등. 이번 세션 동안은 동작하고 기억만 안 된다.
    }
    const open = new URLSearchParams(window.location.search).get("peek");
    if (mode === "page" && open) {
      router.push(`${window.location.pathname}/${open}`);
    }
  };

  /**
   * ★ 스위치 하나 (2026-11-19 · 사용자 지시 · I-72-1) — 예전엔 `전체화면 | 사이드탭` 두 버튼이었다.
   *   켜짐 = 사이드탭(기본). 지금 값은 클릭 시점에 `<html data-issue-view>` 에서 읽는다(상태를 안 든다).
   */
  const on = useSyncExternalStore(subscribe, isPanel, () => true);
  const flip = () => set(document.documentElement.dataset.issueView === "page" ? "panel" : "page");

  return (
    <button type="button" className="vmode" role="switch" aria-checked={on} onClick={flip}
      aria-label="사이드탭으로 열기"
      title="켜면 줄을 누를 때 목록 옆 사이드탭에 열고, 끄면 상세 페이지로 이동합니다">
      사이드탭
      <span className="vm-track"><span className="vm-knob" /></span>
    </button>
  );
}
