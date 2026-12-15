"use client";

import { useActionState, useEffect, useRef } from "react";

import { ProjectField } from "@/components/ProjectField";
import { toast } from "@/components/Toast";

import { createSystem, updateSystem, type AdminState } from "../actions";
import { useKeepOnError } from "@/components/useKeepOnError";
import { AddButtons } from "@/components/admin/AdminSection";

/**
 * 새 시스템.
 *
 * ★ 받는 것은 **이름 · 설명(선택)** 둘뿐이다 (2026-12-03 · `A-62-1` — 코드는 서버가 매긴다).
 *   (예전엔 이름 · 코드 · 설명 셋 — A-68)
 *   `쓰는 사람`(운영자/셀러/고객)과 `어디서 도나`(웹/앱/API), `주소` 는 첫 프로젝트 IA 에서
 *   나온 축인데 **프로젝트마다 뜻이 다르고, 앱 어디서도 읽지 않았다.**
 *   컬럼과 첫 프로젝트의 기존 값은 그대로 남는다 (A-69).
 */
export function CreateSystemForm() {
  const [state, action, pending] = useActionState<AdminState, FormData>(createSystem, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  return (
    <form onSubmit={keepOnError} action={action}>
      <ProjectField />
      <input name="name" required placeholder="이름 (예: 관리자 웹)" maxLength={50} aria-label="이름" autoFocus suppressHydrationWarning />
      <input name="description" maxLength={500} placeholder="설명 (선택)" aria-label="설명" className="grow" suppressHydrationWarning />
      <AddButtons pending={pending} />
      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}
    </form>
  );
}

/**
 * 기존 시스템 한 줄. 고치면 바로 저장된다.
 *
 * ★ 차수와 **같은 모양**이다 — `<td>` 를 셋 돌려주고, 폼은 첫 칸에 한 번만 둔 뒤
 *   나머지 칸을 `form={id}` 로 붙인다(HTML 표준). 합친 칸 안에서 grid 로 열을
 *   흉내내면 값이 머리글 아래에 오지 않는다 (2026-08-24 에 겪었다).
 */
export function SystemRow({ id, name, description }: {
  id: number; name: string; description: string;
}) {
  const formId = `system-${id}`;
  const [state, action, pending] = useActionState<AdminState, FormData>(updateSystem, {});

  // 저장됐다는 말 (C-25). `ok` 문구는 매번 같아서 값으로는 "방금 됐다"를 알 수 없다 —
  // `pending` 이 참 → 거짓으로 떨어지는 순간을 본다 (차수와 같은 방식).
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) {
      if (state.error) toast(state.error, "error");
      else toast("시스템을 저장했습니다");
    }
    wasPending.current = pending;
  }, [pending, state.error]);

  const save = (e: { currentTarget: { form: HTMLFormElement | null } }) =>
    e.currentTarget.form?.requestSubmit();

  return (
    <>
      <td>
        <form id={formId} action={action} className="rowform">
          <ProjectField />
          <input type="hidden" name="id" value={id} />
        </form>
        <input
          form={formId} name="name" className="rin" defaultValue={name} maxLength={50}
          aria-label="시스템 이름" aria-busy={pending} onBlur={save} suppressHydrationWarning
        />
      </td>
      <td>
        <input
          form={formId} name="description" className="rin" defaultValue={description} maxLength={500}
          aria-label="설명" placeholder="비워둬도 됩니다" onBlur={save} suppressHydrationWarning
        />
      </td>
    </>
  );
}
