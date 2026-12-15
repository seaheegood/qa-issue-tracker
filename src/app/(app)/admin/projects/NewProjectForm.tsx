"use client";

import { useActionState, useState } from "react";

import { AddButtons } from "@/components/admin/AdminSection";

import { addProject, type NewProjectState } from "./actions";

/** 새 프로젝트. 식별자는 만든 뒤 못 바꾸므로 미리보기로 보여준다. */
export function NewProjectForm({ projects }: { projects: { id: number; key: string; name: string }[] }) {
  const [state, action, pending] = useActionState<NewProjectState, FormData>(addProject, {});
  // ★ 칸을 전부 state 로 붙잡는다 (2026-10-14 · A-121). React 19 는 액션이 끝나면 폼을
  //   비우는데, 거절당해도 비운다 — 식별자가 겹쳤다는 말과 함께 **이름까지 지워졌다.**
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [prefix, setPrefix] = useState("");

  return (
    <form action={action}>
      <input name="name" required maxLength={100} placeholder="프로젝트 이름" aria-label="프로젝트 이름" className="grow"
        value={name} onChange={(e) => setName(e.target.value)} autoFocus suppressHydrationWarning />
      <input name="key" required maxLength={10} placeholder="식별자 (예: MALL)" aria-label="식별자" style={{ width: 130 }}
        title="주소에 들어갑니다 · 만든 뒤 못 바꿉니다"
        value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} suppressHydrationWarning />
      <input name="issuePrefix" maxLength={10} placeholder="번호 약자 (선택)" aria-label="이슈번호 약자" style={{ width: 130 }}
        title="비우면 이슈번호가 숫자만"
        value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} suppressHydrationWarning />
      {/* ★ 맨 끝의 `기본 설정` 은 복제할 원본이 없을 때의 길이다 (A-120). 0개면 이것 하나뿐이고 저절로 골라진다 */}
      <select name="copyFrom" defaultValue={projects[0]?.id ?? 0} required aria-label="설정 복제" title="상태 · 전이 규칙 · 우선순위 · 환경 · 플랫폼을 가져옵니다" suppressHydrationWarning>
        {projects.map((x) => <option key={x.id} value={x.id}>{x.name} 설정 복제</option>)}
        <option value={0}>기본 설정으로</option>
      </select>
      <AddButtons pending={pending} label="프로젝트 만들기" />
      <p className="adm-hintline">
        주소 <code>/p/{key || "MALL"}</code> · 이슈번호 <code>{prefix ? `${prefix}-1` : "1"}</code>
      </p>
      {state.error && <p className="login-error">{state.error}</p>}
    </form>
  );
}
