"use client";

import { useActionState, useRef, useState } from "react";

import { AddButtons } from "@/components/admin/AdminSection";
import { toast } from "@/components/Toast";
import { TEAM_PALETTE, TEAM_ROLE_LABEL, TEAM_ROLES } from "@/lib/ui";

import { createTeam, toggleTeamActive, updateTeam, type AdminState } from "../actions";
import { useKeepOnError } from "@/components/useKeepOnError";

/**
 * 팀 색 — 동그라미를 누르면 팔레트가 뜬다 (2026-12-03 · `C-76`).
 * 예전엔 줄마다 팔레트 열 개 + 색 코드 칸이 늘 펼쳐져 있었다. 고르면 `onPick`(줄에서는 바로 저장).
 */
function ColorDot({ name, value, onPick }: { name: string; value: string; onPick?: () => void }) {
  const [color, setColor] = useState(value);
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details className="dd tcolor" ref={box}>
      <summary aria-label="팀 색" title="팀 색 바꾸기"><i style={{ background: color }} /></summary>
      <input type="hidden" name={name} value={color} />
      <div className="tcolor-pop">
        {TEAM_PALETTE.map((c) => (
          <button key={c} type="button" style={{ background: c }} aria-label={c} title={c}
            className={c.toLowerCase() === color.toLowerCase() ? "on" : undefined}
            onClick={() => { setColor(c); box.current?.removeAttribute("open"); setTimeout(() => onPick?.(), 0); }} />
        ))}
      </div>
    </details>
  );
}

function RoleSelect({ value, onChange }: { value: string | null; onChange?: () => void }) {
  return (
    <select name="role" defaultValue={value ?? ""} aria-label="직군" onChange={onChange} suppressHydrationWarning>
      <option value="">직군 없음</option>
      {TEAM_ROLES.map((r) => <option key={r} value={r}>{TEAM_ROLE_LABEL[r]}</option>)}
    </select>
  );
}

export function CreateTeamForm() {
  const [state, action, pending] = useActionState<AdminState, FormData>(createTeam, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  return (
    <form onSubmit={keepOnError} action={action}>
      <ColorDot name="color" value={TEAM_PALETTE[0]} />
      <input name="name" required placeholder="팀 이름 (예: 개발3팀)" aria-label="팀 이름" autoFocus suppressHydrationWarning />
      <input name="description" placeholder="설명 (선택)" aria-label="설명" className="grow" suppressHydrationWarning />
      <RoleSelect value={null} />
      <AddButtons pending={pending} />
      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}
    </form>
  );
}

/** 팀 한 줄 — 이름 · 설명은 칸을 떠나면, 색 · 직군은 고르면 바로 저장 */
export function TeamRow({ team }: {
  team: { id: number; name: string; color: string; description: string | null; isActive: boolean; role: string | null };
}) {
  const ref = useRef<HTMLFormElement>(null);
  const save = () => { ref.current?.requestSubmit(); };
  return (
    <form ref={ref} className="trow" action={async (fd) => { await updateTeam(fd); toast("팀을 저장했습니다"); }}>
      <input type="hidden" name="id" value={team.id} />
      <ColorDot name="color" value={team.color} onPick={save} />
      <input className="rin tname" name="name" defaultValue={team.name} required aria-label="팀 이름" onBlur={(e) => e.currentTarget.value !== team.name && save()} suppressHydrationWarning />
      <input className="rin tdesc" name="description" defaultValue={team.description ?? ""} placeholder="설명 없음" aria-label="설명"
        onBlur={(e) => e.currentTarget.value !== (team.description ?? "") && save()} suppressHydrationWarning />
      <RoleSelect value={team.role} onChange={save} />
    </form>
  );
}

export function ToggleTeamForm({ id, isActive }: { id: number; isActive: boolean }) {
  return (
    <form action={toggleTeamActive}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={isActive ? "danger" : undefined}>{isActive ? "비활성으로" : "다시 활성"}</button>
    </form>
  );
}
