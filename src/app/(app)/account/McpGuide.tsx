"use client";

import { useRouter } from "next/navigation";
import { useActionState, useRef, useState } from "react";

import { copyText, selectAll } from "@/lib/copy";

import { createMcpToken, revokeMcpToken, type McpTokenState } from "./mcp-actions";

export type McpTokenRow = { id: number; name: string; last4: string; createdAt: string; lastUsedAt: string | null };

/**
 * 내 계정 › Claude 연결 — **화면 안의 연결 가이드** (2026-12-09 · 사용자 지시 · `MC-03-2`).
 * 예전엔 설명 한 문단 + 토큰 칸뿐이라, 새 사람에게는 관리자가 메신저로 순서를 따로 적어 보냈다.
 *
 * ★ 단계가 **지금 어디까지 왔는지** 스스로 말한다 — 서버는 «토큰이 있나» 와 «Claude 가 한 번이라도 불렀나»
 *   (`api_tokens.last_used_at` · Claude Code 의 `/mcp` 연결도 한 번 부른다)를 알고 있다.
 * ★ 토큰 원문은 **만든 직후 한 번만** 보인다 (`MC-03`). 복사할 것은 토큰이 아니라 **명령 한 줄**이다.
 */
export function McpGuide({ endpoint, tokens, sample }: {
  endpoint: string;
  tokens: McpTokenRow[];
  /** 예문에 넣을 프로젝트 키와 이슈 번호 (지금 보던 프로젝트) */
  sample: { key: string; no: string };
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<McpTokenState, FormData>(createMcpToken, {});
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const pre = useRef<HTMLPreElement>(null);
  const command = state.token
    // ★ `-s user` — 내 PC 의 **모든 폴더**에서 쓰이게 (2026-11-18 · MC-03-1). 빼면 그 명령을 실행한 폴더에서만 잡힌다
    ? `claude mcp add -s user --transport http issuetracker ${endpoint} --header "Authorization: Bearer ${state.token}"`
    : "";

  const used = tokens.filter((t) => t.lastUsedAt);
  const connected = used.length > 0;
  const has = tokens.length > 0 || !!state.token;
  // 단계 상태 — done · now · later
  const s1 = has ? "done" : "now";
  const s2 = state.token ? "now" : connected ? "done" : has ? "now" : "later";
  const s3 = connected && !state.token ? "done" : has && !state.token ? "now" : "later";

  return (
    <div className="mcp-token mg">
      <div className="mg-main">
        <ol className="mg-steps">
          <li className="mg-step done">
            <span className="mg-num" aria-hidden="true">✓</span>
            <div>
              <h4>준비</h4>
              <p>Claude Code 가 깔려 있어야 합니다 — 터미널에서 <code>claude --version</code>. <b>사내 Wi-Fi</b> 에서만 연결됩니다.</p>
            </div>
          </li>

          <li className={`mg-step ${s1}`}>
            <span className="mg-num" aria-hidden="true">{s1 === "done" ? "✓" : "1"}</span>
            <div>
              <h4>토큰 만들기</h4>
              <p>{has ? "다른 기기에서도 쓰려면 기기마다 하나씩 만드세요." : "어느 기기에서 쓸지 이름을 적으세요."}</p>
              <form action={action} className="mg-form">
                <input name="name" maxLength={60} required autoComplete="off" placeholder="예: 회사 맥북"
                  aria-label="토큰 이름" suppressHydrationWarning />
                <button type="submit" className={has ? "btn-ghost" : "btn-primary"} disabled={pending}>
                  {pending ? "만드는 중…" : "토큰 만들기"}
                </button>
              </form>
              {state.error && <p className="login-error">{state.error}</p>}
            </div>
          </li>

          <li className={`mg-step ${s2}`}>
            <span className="mg-num" aria-hidden="true">{s2 === "done" ? "✓" : "2"}</span>
            <div>
              <h4>명령을 터미널에 붙여 넣기</h4>
              {state.token ? (
                <div className="mcp-new" role="status" data-testid="mcp-new">
                  <p>✓ <b>{state.name}</b> 토큰을 만들었습니다. 아래 명령을 복사해 <b>터미널에 붙이고 Enter</b> — 어느 폴더에서 해도 됩니다.</p>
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
                  <p className="mg-warn">⚠️ 이 명령은 <b>지금 한 번만</b> 보입니다 · 비밀번호처럼 다루세요 — 채팅 · 메신저에 붙이지 마세요</p>
                </div>
              ) : connected ? (
                <p>등록을 마쳤습니다.</p>
              ) : has ? (
                <p>토큰을 만든 직후에 나온 명령을 터미널에 붙였나요? 명령은 그때 한 번만 보입니다 —
                  놓쳤으면 오른쪽 <b>내 토큰</b>에서 끊고 새로 만드세요.</p>
              ) : (
                <p>토큰을 만들면 여기에 붙여 넣을 명령 한 줄이 나옵니다.</p>
              )}
            </div>
          </li>

          <li className={`mg-step ${s3}`}>
            <span className="mg-num" aria-hidden="true">{s3 === "done" ? "✓" : "3"}</span>
            <div>
              <h4>Claude Code 에서 확인</h4>
              <p>Claude Code 를 열고(이미 켜져 있으면 다시 시작) <code>/mcp</code> 를 입력하세요.</p>
              <div className="mg-term" aria-label="화면 예시"><span className="d">&gt;</span> /mcp<br />&nbsp;&nbsp;issuetracker&nbsp;&nbsp;<span className="g">✔ connected</span></div>
              {connected ? (
                <p className="mg-ok" data-testid="mcp-connected">
                  ✓ 연결됐습니다 — {used.map((t) => `${t.name} · 마지막 사용 ${t.lastUsedAt}`).join(" / ")}
                </p>
              ) : has && !state.token ? (
                <button type="button" className="btn-ghost sm" onClick={() => router.refresh()}>연결됐는지 다시 확인</button>
              ) : null}
            </div>
          </li>
        </ol>

        <details className="mg-faq">
          <summary>안 될 때</summary>
          <dl>
            <dt><code>/mcp</code> 에 issuetracker 가 없다</dt>
            <dd>Claude Code 를 껐다 켜세요. 그래도 없으면 ② 의 명령을 다시 실행하세요 (명령이 안 보이면 토큰을 끊고 새로 만들기).</dd>
            <dt>failed · 연결 안 됨</dt>
            <dd>사내 Wi-Fi 인지 확인하세요. 비밀번호가 초기화됐거나 토큰을 끊었으면 새로 만들어야 합니다.</dd>
            <dt>어떤 폴더에서만 보인다</dt>
            <dd>예전 명령으로 등록한 경우입니다 — 터미널에서 <code>claude mcp remove issuetracker</code> 후 새 명령을 붙이세요.</dd>
            <dt>기기를 바꿨다 · 토큰을 잃어버렸다</dt>
            <dd>내 토큰에서 <b>끊기</b> 후 새로 만드세요. 비밀번호를 바꾸거나 계정이 꺼지면 토큰은 모두 끊깁니다.</dd>
          </dl>
        </details>
      </div>

      <aside className="mg-side">
        <h4>이렇게 시켜 보세요</h4>
        <Examples title="찾기 · 읽기 — 첨부 스크린샷 · 로그도 Claude 가 직접 봅니다" items={[
          `${sample.key} 에서 내 담당 미해결 이슈 보여줘`,
          `${sample.no} 스크린샷 보고 어느 화면 문제인지 알려줘`,
        ]} />
        <Examples title="올리기 · 고치기" items={[
          `방금 재현한 거 ${sample.key} 에 이슈로 올려줘 — 비슷한 이슈 있으면 먼저 알려줘`,
          `${sample.no} 우선순위 Major 로, 담당은 나로`,
        ]} />
        <Examples title="코멘트 · 상태" items={[`${sample.no} 에 «수정 배포했습니다» 코멘트 달고 Fixed 로`]} />
        <Examples title="여러 건 한꺼번에 — 먼저 미리보기를 보여 주고 확인받습니다" items={[
          `${sample.key} Open 중 내 담당 전부 In Progress 로`,
        ]} />
        <p className="mg-nope">이슈 삭제 · 설정 변경은 Claude 로 할 수 없습니다. 한 일은 <b>내 이름으로</b> 이력에 남습니다.</p>

        <h4>내 토큰</h4>
        {tokens.length > 0 ? (
          <ul className="mcp-list" data-testid="mcp-list">
            {tokens.map((t) => (
              <li key={t.id}>
                <span className={`mg-dot${t.lastUsedAt ? " on" : ""}`} aria-hidden="true" />
                <span className="mg-tok">
                  <b>{t.name}</b>
                  <span className="dim"> · …{t.last4} · {t.lastUsedAt ? `마지막 사용 ${t.lastUsedAt}` : "아직 안 씀"}</span>
                </span>
                <form action={revokeMcpToken}>
                  <input type="hidden" name="id" value={t.id} />
                  <button type="submit" className="btn-ghost danger sm">끊기</button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mg-empty">아직 없습니다</p>
        )}
      </aside>
    </div>
  );
}

function Examples({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="mg-ex">
      <small>{title}</small>
      {items.map((t) => <ExampleLine key={t} text={t} />)}
    </div>
  );
}

function ExampleLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <i>{text}</i>
      <button type="button" className="mg-cp" onClick={async () => { if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1500); } }}>
        {done ? "복사됨" : "복사"}
      </button>
    </div>
  );
}
