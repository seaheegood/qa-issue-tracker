"use client";

import { useActionState } from "react";

import { deleteJiraToken, saveJiraToken, type JiraTokenState } from "./jira-actions";

/**
 * 내 계정 › 지라 연결 (`J-33`).
 * ★ 토큰 칸은 **비밀번호 칸**이고, 저장해도 다시 채워 보여 주지 않는다 — 끝 4자리만 말한다.
 * ⚠️ 브라우저가 **이 앱의 로그인 아이디 · 비밀번호를 여기에 자동으로 채웠다** (2026-12-09 제보 화면 · `L-21`) —
 *   이메일 칸 다음에 비밀번호 칸이 오면 «로그인 폼» 으로 본다. 토큰 칸을 `new-password` 로 두면 저장된 값을 안 넣는다.
 */
export function JiraTokenForm({ linked, sites }: {
  linked: { email: string; displayName: string | null; last4: string; siteUrl: string; verifiedAt: string } | null;
  sites: string[];
}) {
  const [state, action, pending] = useActionState<JiraTokenState, FormData>(saveJiraToken, {});

  return (
    <div className="jira-token">
      {linked && (
        <div className="jira-token-on">
          <p>
            ✓ <b>{linked.displayName ?? linked.email}</b> 로 연결돼 있습니다
            <span className="dim"> · {linked.email} · 토큰 …{linked.last4} · {linked.siteUrl} · 확인 {linked.verifiedAt}</span>
          </p>
          <form action={deleteJiraToken}>
            <button type="submit" className="btn-ghost danger">연결 끊기</button>
          </form>
        </div>
      )}

      <form action={action} className="login-form">
        {sites.length > 1 && (
          <label className="field">
            <span>지라 주소</span>
            <select name="site" defaultValue={linked?.siteUrl ?? sites[0]} suppressHydrationWarning>
              {sites.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span>지라 로그인 이메일</span>
          <input name="email" type="email" autoComplete="off" data-1p-ignore data-lpignore="true" required defaultValue={linked?.email ?? ""} suppressHydrationWarning />
        </label>
        <label className="field">
          <span>API 토큰 {linked && <em>바꿀 때만 다시 넣으세요</em>}</span>
          <input name="token" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" required placeholder="id.atlassian.com 에서 만든 토큰" suppressHydrationWarning />
        </label>
        {state.error && <p className="login-error">{state.error}</p>}
        {state.ok && <p className="account-ok" role="status">✓ {state.ok}</p>}
        <button type="submit" disabled={pending || sites.length === 0}>
          {pending ? "지라에 확인하는 중…" : linked ? "다시 확인하고 저장" : "확인하고 저장"}
        </button>
      </form>
    </div>
  );
}
