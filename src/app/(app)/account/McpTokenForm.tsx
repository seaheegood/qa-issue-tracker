"use client";

import { useActionState, useRef, useState } from "react";

import { copyText, selectAll } from "@/lib/copy";

import { createMcpToken, revokeMcpToken, type McpTokenState } from "./mcp-actions";

/**
 * 내 계정 › Claude 연결 (`MC-03` · `MC-04`).
 * ★ 토큰 원문은 **만든 직후 한 번만** 보인다. 화면을 떠나면 다시 볼 수 없다 — 잃어버리면 끊고 새로 만든다.
 * ★ 복사할 것은 토큰이 아니라 **명령 한 줄**이다 — 터미널에 붙이면 Claude Code 에 등록된다.
 */
export function McpTokenForm({ endpoint, tokens }: {
  endpoint: string;
  tokens: { id: number; name: string; last4: string; createdAt: string; lastUsedAt: string | null }[];
}) {
  const [state, action, pending] = useActionState<McpTokenState, FormData>(createMcpToken, {});
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const pre = useRef<HTMLPreElement>(null);
  const command = state.token
    // ★ `-s user` — 내 PC 의 **모든 폴더**에서 쓰이게 (2026-11-18 · MC-03-1). 빼면 그 명령을 실행한 폴더에서만 잡힌다
    ? `claude mcp add -s user --transport http issuetracker ${endpoint} --header "Authorization: Bearer ${state.token}"`
    : "";

  return (
    <div className="mcp-token">
      {state.token && (
        <div className="mcp-new" role="status" data-testid="mcp-new">
          <p>
            ✓ <b>{state.name}</b> 토큰을 만들었습니다. <b>이 화면에서 한 번만 보입니다</b> — 지금 아래 명령을 복사해
            터미널에 붙여 넣으세요(어느 폴더에서 실행해도 내 PC 의 모든 폴더에서 쓰입니다). 다른 사람에게 보내거나 채팅에 붙이지 마세요.
          </p>
          <pre className="mcp-cmd" data-testid="mcp-cmd" ref={pre}>{command}</pre>
          <button
            type="button" className="btn-primary sm"
            onClick={async () => {
              // ★ 사내망 HTTP 에는 `navigator.clipboard` 가 없다 — `copyText` 가 옛 방법으로 (C-72)
              const ok = await copyText(command);
              if (!ok) selectAll(pre.current);
              setCopied(ok ? "ok" : "fail");
            }}
          >
            {copied === "ok" ? "복사했습니다" : copied === "fail" ? "명령을 골라 두었습니다 — ⌘C 로 복사하세요" : "명령 복사"}
          </button>
        </div>
      )}

      {tokens.length > 0 && (
        <ul className="mcp-list" data-testid="mcp-list">
          {tokens.map((t) => (
            <li key={t.id}>
              <span>
                <b>{t.name}</b>
                <span className="dim"> · …{t.last4} · 만든 날 {t.createdAt} · {t.lastUsedAt ? `마지막 사용 ${t.lastUsedAt}` : "아직 안 씀"}</span>
              </span>
              <form action={revokeMcpToken}>
                <input type="hidden" name="id" value={t.id} />
                <button type="submit" className="btn-ghost danger sm">끊기</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <form action={action} className="login-form">
        <label className="field">
          <span>어디서 쓸 토큰인가요?</span>
          <input name="name" maxLength={60} required autoComplete="off" placeholder="예: 회사 맥북" suppressHydrationWarning />
        </label>
        {state.error && <p className="login-error">{state.error}</p>}
        <button type="submit" disabled={pending}>{pending ? "만드는 중…" : "토큰 만들기"}</button>
      </form>
    </div>
  );
}
