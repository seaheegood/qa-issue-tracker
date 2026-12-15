"use client";

import { useActionState, useEffect, useRef } from "react";

import { AddButtons } from "@/components/admin/AdminSection";
import { ProjectField } from "@/components/ProjectField";
import { toast } from "@/components/Toast";

import { createMaster, moveMaster, updateMaster, type AdminState, type MasterKind } from "./actions";
import { useKeepOnError } from "@/components/useKeepOnError";

/**
 * 우선순위 · 환경 · 플랫폼 — **한 벌로 만든다** (A-74).
 * ★ 2026-12-03 (`C-76` · `A-77-1`) — 코드 칸 · 순서 숫자 칸을 뺐다. 코드는 서버가 이름에서 만들고, 순서는 ▲▼.
 * ★ 표의 칸을 그대로 쓴다 — `<td>` 를 돌려주고 입력은 `form={id}` 로 첫 칸의 폼에 붙인다(A-57).
 */
const LABEL: Record<MasterKind, string> = { priority: "우선순위", environment: "환경", platform: "플랫폼" };
const PLACEHOLDER: Record<MasterKind, string> = { priority: "이름 (예: Blocker)", environment: "이름 (예: 운영)", platform: "이름 (예: 태블릿)" };

export function CreateMasterForm({ kind }: { kind: MasterKind }) {
  const [state, action, pending] = useActionState<AdminState, FormData>(createMaster, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  return (
    <form onSubmit={keepOnError} action={action}>
      <ProjectField />
      <input type="hidden" name="kind" value={kind} />
      <input name="name" required placeholder={PLACEHOLDER[kind]} maxLength={50} aria-label="이름" className="grow" autoFocus suppressHydrationWarning />
      {kind === "priority" && <input name="color" type="color" defaultValue="#94a3b8" aria-label="색" title="색" suppressHydrationWarning />}
      <AddButtons pending={pending} />
      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}
    </form>
  );
}

export function MasterRow({ kind, id, name, color }: { kind: MasterKind; id: number; name: string; color?: string }) {
  const formId = `master-${kind}-${id}`;
  const [state, action, pending] = useActionState<AdminState, FormData>(updateMaster, {});
  const label = LABEL[kind];
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) {
      if (state.error) toast(state.error, "error");
      else toast(`${label}을 저장했습니다`);
    }
    wasPending.current = pending;
  }, [pending, state.error, label]);
  const save = (e: { currentTarget: { form: HTMLFormElement | null } }) => e.currentTarget.form?.requestSubmit();

  return (
    <>
      <td>
        <form id={formId} action={action} className="rowform">
          <ProjectField />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
        </form>
        <span className="mname">
          {kind === "priority" && (
            <input form={formId} name="color" type="color" className="mcolor" defaultValue={color ?? "#94a3b8"}
              aria-label="색" title="색 바꾸기" onChange={save} suppressHydrationWarning />
          )}
          <input form={formId} name="name" className="rin" defaultValue={name} maxLength={50}
            aria-label={`${label} 이름`} aria-busy={pending}
            onBlur={(e) => e.currentTarget.value !== name && save(e)} suppressHydrationWarning />
        </span>
      </td>
    </>
  );
}

/** ▲▼ — 이웃과 자리를 바꾼다 */
export function MoveButtons({ kind, id, first, last, action = moveMaster }: {
  kind?: string; id: number; first: boolean; last: boolean; action?: (fd: FormData) => Promise<void>;
}) {
  return (
    <form action={action} className="mmove">
      <ProjectField />
      {kind && <input type="hidden" name="kind" value={kind} />}
      <input type="hidden" name="id" value={id} />
      <button type="submit" name="dir" value="up" disabled={first} aria-label="위로" title="위로">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg>
      </button>
      <button type="submit" name="dir" value="down" disabled={last} aria-label="아래로" title="아래로">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
    </form>
  );
}
