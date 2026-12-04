"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ProjectField } from "@/components/ProjectField";
import { toast } from "@/components/Toast";
import { useKeepOnError } from "@/components/useKeepOnError";
import { AddButtons } from "@/components/admin/AdminSection";

import { createStatus, deleteStatus, moveStatus, updateStatus, type AdminState } from "../actions";

/**
 * 상태 설정의 폼들 (2026-11-17 · A-123~A-130). 차수 · 시스템 · 우선순위 설정과 **같은 모양**이다 —
 * 한 줄이 폼 하나이고, 이름 칸을 벗어나거나 색을 고르는 즉시 저장된다.
 */
const CATEGORIES = [
  { value: "OPEN", label: "미해결" },
  { value: "PENDING", label: "대기" },
  { value: "RESOLVED", label: "처리됨" },
  { value: "CLOSED", label: "종결" },
] as const;

export function CreateStatusForm() {
  const [state, action, pending] = useActionState<AdminState, FormData>(createStatus, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  return (
    <form onSubmit={keepOnError} action={action}>
      <ProjectField />
      <input name="color" type="color" defaultValue="#94a3b8" aria-label="색" title="색" suppressHydrationWarning />
      <input name="name" required maxLength={50} placeholder="이름 (예: Pending Review)" aria-label="이름" className="grow" autoFocus suppressHydrationWarning />
      <select name="category" defaultValue="OPEN" aria-label="분류" title="분류 — 만든 뒤 못 바꿉니다" suppressHydrationWarning>
        {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
      <AddButtons pending={pending} />
      <p className="adm-hintline">새 상태는 가는 길이 꺼진 채 생깁니다 — 전이 규칙에서 켜야 고를 수 있습니다</p>
      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}
    </form>
  );
}

/** 이름 · 색 — 칸을 벗어나거나 색을 고르면 바로 저장 (A-126) */
export function StatusNameCells({ id, name, color }: { id: number; name: string; color: string }) {
  const formId = `status-${id}`;
  const [state, action, pending] = useActionState<AdminState, FormData>(updateStatus, {});
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) toast(state.error ?? "상태를 저장했습니다", state.error ? "error" : undefined);
    wasPending.current = pending;
  }, [pending, state.error]);
  const save = (e: { currentTarget: { form: HTMLFormElement | null } }) => e.currentTarget.form?.requestSubmit();
  return (
    <>
      <td>
        <form id={formId} action={action} className="rowform">
          <ProjectField />
          <input type="hidden" name="id" value={id} />
        </form>
        <span className="mname">
          <input form={formId} name="color" type="color" className="mcolor" defaultValue={color}
            aria-label="상태 색" title="색 바꾸기" onChange={save} suppressHydrationWarning />
          <input form={formId} name="name" className="rin" defaultValue={name} maxLength={50}
            aria-label="상태 이름" aria-busy={pending} onBlur={save} suppressHydrationWarning />
        </span>
      </td>
    </>
  );
}

/** 순서 한 칸 위 · 아래 (A-127) */
export function StatusMove({ id, name, first, last }: { id: number; name: string; first: boolean; last: boolean }) {
  return (
    <span className="export-move smove">
      {(["up", "down"] as const).map((dir) => (
        <form key={dir} action={moveStatus}>
          <ProjectField />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="dir" value={dir} />
          <button type="submit" aria-label={`${name} ${dir === "up" ? "위로" : "아래로"}`} title={dir === "up" ? "위로" : "아래로"}
            disabled={dir === "up" ? first : last}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d={dir === "up" ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
            </svg>
          </button>
        </form>
      ))}
    </span>
  );
}

/**
 * 삭제 (A-128 · A-129 · A-130).
 * ★ 이슈가 있으면 **옮길 상태를 골라야** 지운다. 없으면 확인 한 번.
 * ★ 코드에 동작이 붙은 상태(Fixed · Closed · Answered)는 그 동작도 사라진다고 미리 말한다.
 */
export function StatusDelete({ id, name, code, issues, initial, others, lastClosed }: {
  id: number; name: string; code: string; issues: number; initial: boolean;
  others: { id: number; name: string }[];
  /** 남은 종결 분류 상태가 이것 하나인가 */
  lastClosed: boolean;
}) {
  const [state, action, pending] = useActionState<AdminState, FormData>(deleteStatus, {});
  const [open, setOpen] = useState(false);
  useEffect(() => { if (state.error) toast(state.error, "error"); }, [state]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  if (initial) {
    return <button type="button" className="btn-ghost sm danger" disabled title="등록 시 기본 상태는 지울 수 없습니다 — 새 이슈가 시작할 곳이 없어집니다">삭제</button>;
  }
  const special = code === "FIXED" ? "반영 버전을 받는 동작"
    : code === "CLOSED" ? "종결 사유(QA확인완료 등)를 묻는 동작"
    : code === "ANSWERED" ? "답변한 사람을 기록하는 동작" : null;
  const warn = [
    special && `이 상태에 붙은 ${special}도 함께 사라집니다.`,
    lastClosed && "이 프로젝트에 «종결» 분류 상태가 하나도 남지 않습니다.",
    "이 상태로 오가는 전이 규칙도 같이 지워집니다.",
  ].filter(Boolean) as string[];

  return (
    <span className="status-del">
      <button type="button" className="btn-ghost sm danger" onClick={() => setOpen((v) => !v)} aria-expanded={open}>삭제</button>
      {/* ★ 표(`.tablewrap`)는 가로 스크롤 상자라 안에 띄운 창이 잘린다 — `<body>` 에 가운데 창으로 */}
      {open && createPortal(
        <div className="modal-back">
          <button type="button" className="modal-scrim" aria-label="닫기" onClick={() => setOpen(false)} />
          <form action={action} className="modal status-del-modal" role="dialog" aria-modal="true" aria-label={`${name} 삭제`}
            onSubmit={(e) => { if (issues === 0 && !confirm(`'${name}' 을(를) 지울까요?\n되돌릴 수 없습니다.`)) e.preventDefault(); }}>
            <ProjectField />
            <input type="hidden" name="id" value={id} />
            <header className="modal-head">
              <h2>상태 &apos;{name}&apos; 삭제</h2>
              <button type="button" className="modal-x" aria-label="닫기" title="닫기 (Esc)" onClick={() => setOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </header>
            <div className="modal-body status-del-body">
              {issues > 0 ? (
                <label className="field">
                  <span>이슈 {issues.toLocaleString()}건을 옮길 상태</span>
                  <select name="moveTo" required defaultValue="" suppressHydrationWarning>
                    <option value="" disabled>— 고르세요</option>
                    {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </label>
              ) : <p className="dim">이 상태의 이슈는 없습니다.</p>}
              <ul>{warn.map((w) => <li key={w}>{w}</li>)}</ul>
              {issues > 0 && <p className="dim">옮긴 이슈마다 변경 이력이 남고, 알림은 보내지 않습니다.</p>}
            </div>
            <footer className="export-foot">
              <span />
              <span className="status-del-btns">
                <button type="button" className="btn-ghost sm" onClick={() => setOpen(false)}>취소</button>
                <button type="submit" className="btn-primary sm danger-fill" disabled={pending}>{pending ? "지우는 중…" : issues > 0 ? "옮기고 삭제" : "삭제"}</button>
              </span>
            </footer>
          </form>
        </div>,
        document.body,
      )}
    </span>
  );
}
