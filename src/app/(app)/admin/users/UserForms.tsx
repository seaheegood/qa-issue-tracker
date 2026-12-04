"use client";

import { useActionState, useRef, useState } from "react";

import { copyText, selectAll } from "@/lib/copy";

import { createUser, resetUserPassword, toggleUserActive, type UserState } from "../actions";
import { useKeepOnError } from "@/components/useKeepOnError";
import { AddButtons } from "@/components/admin/AdminSection";

type Team = { id: number; name: string; isActive: boolean };

/**
 * 임시 비밀번호를 **한 번만** 보여 준다.
 *
 * ★ DB 에는 해시만 있어서 **다시 볼 방법이 없다.** 그래서 복사 버튼을 붙이고,
 *   놓쳤으면 초기화를 한 번 더 하라고 말한다. 다시 보여 주려면 평문을 저장해야 하는데
 *   그건 비밀번호를 해시로 두는 이유를 통째로 버리는 일이다.
 */
function TempPassword({ value }: { value: string }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const code = useRef<HTMLElement>(null);
  return (
    <div className="temp-pw" role="status">
      <span>임시 비밀번호</span>
      <code ref={code}>{value}</code>
      <button
        type="button"
        className="btn-ghost"
        onClick={async () => {
          // ★ 사내망 HTTP 에서도 되게 (`copyText` · C-72). 안 되면 글을 골라 두고 ⌘C 를 안내한다
          const ok = await copyText(value);
          if (!ok) selectAll(code.current);
          setCopied(ok ? "ok" : "fail");
        }}
      >
        {copied === "ok" ? "복사됨" : copied === "fail" ? "⌘C 로 복사" : "복사"}
      </button>
      <small>지금만 보입니다. 본인에게 전하고, 첫 로그인 뒤 <b>내 계정</b>에서 바꾸라고 알려 주세요.</small>
    </div>
  );
}

/**
 * `.env` 에 정해 둔 **초기 비밀번호**로 넣었을 때 (`A-122`). 값은 보여 주지 않는다 —
 * 관리자는 이미 알고 있고, 화면에 띄우면 캡처 · 어깨너머로 샌다.
 */
function FixedPassword() {
  return (
    <div className="temp-pw temp-pw-fixed" role="status">
      <span>초기 비밀번호로 설정했습니다</span>
      <small>본인에게 아이디와 초기 비밀번호를 전하세요. 첫 로그인 때 <b>내 계정</b>에서 바꿔야 다른 화면을 쓸 수 있습니다.</small>
    </div>
  );
}

export function CreateUserForm({ teams }: { teams: Team[] }) {
  const [state, action, pending] = useActionState<UserState, FormData>(createUser, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  return (
    <form onSubmit={keepOnError} action={action}>
      <input name="name" required maxLength={50} placeholder="이름" aria-label="이름" autoFocus suppressHydrationWarning />
      <input name="loginId" required maxLength={30} placeholder="아이디 (영문 소문자·숫자·점)" aria-label="아이디"
             autoCapitalize="none" spellCheck={false} className="grow" suppressHydrationWarning />
      <select name="teamId" defaultValue="" aria-label="팀" suppressHydrationWarning>
        <option value="">팀 미배정</option>
        {teams.filter((t) => t.isActive).map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      <select name="systemRole" defaultValue="MEMBER" aria-label="권한" suppressHydrationWarning>
        <option value="MEMBER">일반</option>
        <option value="ADMIN">관리자</option>
      </select>
      <AddButtons pending={pending} />
      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}
      {state.temp && <TempPassword value={state.temp} />}
      {state.fixed && <FixedPassword />}
    </form>
  );
}

/** 한 줄의 `비밀번호 초기화` — 비밀번호가 없는 계정이면 `비밀번호 발급` 으로 읽힌다. */
export function ResetPasswordForm({ userId, name, hasPassword }: {
  userId: number; name: string; hasPassword: boolean;
}) {
  const [state, action, pending] = useActionState<UserState, FormData>(resetUserPassword, {});
  const label = hasPassword ? "비밀번호 초기화" : "비밀번호 발급";
  return (
    <form
      action={action}
      className="user-reset"
      onSubmit={(e) => {
        // 초기화는 그 사람의 로그인을 전부 끊는다 — 잘못 누르면 일하던 사람이 튕긴다
        if (hasPassword && !confirm(`${name} 님의 비밀번호를 초기화할까요?\n지금 로그인된 곳은 모두 로그아웃됩니다.`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending}>{pending ? "…" : label}</button>
      {state.error && <span className="login-error">{state.error}</span>}
      {state.temp && <TempPassword value={state.temp} />}
      {state.fixed && <FixedPassword />}
    </form>
  );
}

export function ActiveToggleForm({ userId, name, isActive, isMe }: {
  userId: number; name: string; isActive: boolean; isMe: boolean;
}) {
  if (isMe) return null; // 자기 자신은 못 끈다 (A-111)
  return (
    <form
      action={toggleUserActive}
      onSubmit={(e) => {
        if (isActive && !confirm(`${name} 님을 비활성으로 돌릴까요?\n로그인할 수 없게 되고, 담당자·멘션 후보에서 빠집니다.\n쓴 이슈와 코멘트는 그대로 남습니다.`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" className={isActive ? "danger" : undefined}>{isActive ? "비활성으로" : "다시 활성"}</button>
    </form>
  );
}
