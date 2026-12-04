"use client";

import { useEffect, useRef } from "react";

/**
 * **거절된 폼의 값을 되살린다** (2026-10-14 · C-66 · 전 화면 점검).
 *
 * ★ 왜. React 19 는 `<form action={…}>` 의 액션이 끝나면 폼을 **비운다** — 성공이든 실패든.
 *   그래서 *"코드 형식이 틀립니다"* 같은 말과 함께 **방금 친 이름·코드가 통째로 사라졌다.**
 *   설정 추가 폼 일곱 곳(우선순위 · 환경 · 플랫폼 · 시스템 · 차수 · 팀 · 사용자)이 전부 그랬다.
 *   로그인(L-20)·새 프로젝트(A-121)는 칸을 state 로 붙잡아 고쳤는데, 폼마다 그러면
 *   칸 하나를 늘릴 때마다 또 빠뜨린다. 그래서 **한 곳**에서 한다.
 *
 * ★ 어떻게. 제출 순간의 값을 적어 두고, 액션이 **오류**를 돌려준 뒤(= 폼이 이미 비워진 뒤)
 *   그 값을 다시 넣는다. 성공하면 아무것도 안 한다 — 비워지는 게 맞다(다음 것을 추가한다).
 *
 *     const keepOnError = useKeepOnError(state);
 *     <form onSubmit={keepOnError} action={action}>
 *
 * ⚠️ `state` 는 **객체째** 넘긴다. 같은 오류 문구가 두 번 연달아 와도 객체는 매번 새것이라
 *   두 번째에도 되살린다 — 문자열을 넘기면 두 번째 거절에서 값이 사라진다.
 * ⚠️ 비밀번호 칸은 되살리지 않는다. 틀린 값을 남겨 둘 이유가 없다.
 */
export function useKeepOnError(state: { error?: string } | null | undefined) {
  // 폼은 제출 이벤트에서 잡는다 — ref 를 렌더에 넘기지 않는다 (react-hooks/refs)
  const ref = useRef<HTMLFormElement | null>(null);
  const saved = useRef<[string, string][]>([]);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    ref.current = form;
    saved.current = [...new FormData(form).entries()]
      .filter((e): e is [string, string] => typeof e[1] === "string");
  };

  useEffect(() => {
    const form = ref.current;
    if (!state?.error || !form) return;
    const byName = new Map<string, string[]>();
    for (const [k, v] of saved.current) byName.set(k, [...(byName.get(k) ?? []), v]);
    const used = new Map<string, number>();
    for (const el of Array.from(form.elements)) {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
      const vals = byName.get(el.name);
      if (!el.name || !vals) continue;
      if (el instanceof HTMLInputElement) {
        if (["hidden", "file", "password", "submit", "button"].includes(el.type)) continue;
        if (el.type === "checkbox" || el.type === "radio") { el.checked = vals.includes(el.value); continue; }
      }
      // 같은 이름이 여러 칸이면 순서대로
      const i = used.get(el.name) ?? 0;
      used.set(el.name, i + 1);
      if (vals[i] !== undefined) el.value = vals[i];
    }
  }, [state]);

  return onSubmit;
}
