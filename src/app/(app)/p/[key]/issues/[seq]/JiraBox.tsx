"use client";

import { useActionState } from "react";

import Link from "@/components/Link";
import { ProjectField } from "@/components/ProjectField";

import { sendToJira, setJiraKey, type JiraState } from "./jira-actions";

/**
 * 이슈 상세의 지라 상자 (`J-13`~`J-24` · 2026-10-19 개정 `J-33`~`J-36`).
 *
 * ★ **세 가지 얼굴 중 하나**만 보인다.
 *   ① 키가 있다 → 눌러서 지라로 간다. **버튼은 없다** (다시 안 보낸다)
 *   ② 연동이 켜져 있고 키가 없다 → `지라로 보내기` (내 토큰이 없으면 `보낼 내용 보기`)
 *   ③ 연동이 꺼져 있다 → **키를 적어 두는 칸만** (0단계는 토큰 없이도 된다)
 * ★ 2026-10-19 — 에픽은 **프로젝트 설정 하나**다(사용자 결정). 이슈마다 고르는 칸을 없앴다.
 * ★ `notice` — 등록하면서 자동으로 보낸 결과(`?jira=`). 실패면 이유와 함께 ② 를 그대로 보여 준다.
 */
export function JiraBox({
  seq, jiraKey, sentAt, sentBy, url, active, hasToken, epicKey, notice,
}: {
  seq: number;
  jiraKey: string | null;
  /** 보낸 것인가(시각 있음) 손으로 적어 둔 것인가(없음) */
  sentAt: string | null;
  sentBy: string | null;
  url: string | null;
  active: boolean;
  /** **내가** 이 프로젝트의 지라 사이트를 연결했나 */
  hasToken: boolean;
  epicKey: string | null;
  notice: string | null;
}) {
  const [sendState, send, sending] = useActionState<JiraState, FormData>(sendToJira, {});
  const [linkState, link, linking] = useActionState<JiraState, FormData>(setJiraKey, {});
  const autoOk = notice?.startsWith("ok:") ? notice.slice(3) : null;
  const autoFail = notice?.startsWith("fail:") ? notice.slice(5) : null;

  return (
    <>
      <div className="side-sep" />
      <h2 className="side-h">지라</h2>

      {jiraKey ? (
        <div className="jira-linked">
          {url
            ? <a href={url} target="_blank" rel="noreferrer" className="jira-key">{jiraKey} ↗</a>
            : <span className="jira-key">{jiraKey}</span>}
          <span className="side-note">
            {sentAt
              ? <>이 화면에서 보냈습니다 · {sentAt}{sentBy ? ` · ${sentBy}` : ""}</>
              : <>손으로 적어 둔 키입니다</>}
          </span>
          {autoOk && <p className="ok-msg">등록하면서 지라에 만들었습니다 — {autoOk}</p>}
          {/* ★ 보낸 것은 못 지운다 — 기록이다. 적어 둔 것만 고칠 수 있다 (`J-30`) */}
          {!sentAt && (
            <details className="jira-relink">
              <summary className="btn-ghost">고치기</summary>
              <form action={link}>
                <ProjectField />
                <input type="hidden" name="seq" value={seq} />
                <input name="jiraKey" defaultValue={jiraKey} placeholder="PROJ-123" maxLength={30} suppressHydrationWarning />
                <button type="submit" className="btn-ghost" disabled={linking}>{linking ? "저장 중…" : "저장"}</button>
                <p className="side-note">비우면 연결이 끊어집니다. 이력에 남습니다.</p>
              </form>
            </details>
          )}
          {linkState.error && <p className="login-error">{linkState.error}</p>}
          {linkState.ok && <p className="ok-msg">{linkState.ok}</p>}
        </div>
      ) : active ? (
        <div className="jira-send">
          {autoFail && <p className="login-error">등록하면서 지라로 보내지 못했습니다 — {autoFail}</p>}
          <form action={send}>
            <ProjectField />
            <input type="hidden" name="seq" value={seq} />
            <button type="submit" className="btn-primary" disabled={sending}>
              {sending ? "보내는 중…" : hasToken ? "지라로 보내기" : "보낼 내용 보기"}
            </button>
          </form>
          <p className="side-note">
            {epicKey ? <>에픽 <b>{epicKey}</b> 아래에 만듭니다. </> : <>에픽 없이 만듭니다. </>}
            {hasToken
              ? <><b>내 지라 계정</b>이 보고자가 되고, 담당자도 함께 넣습니다. 한 번 보내면 다시 보낼 수 없습니다.</>
              : <><b>내 지라 토큰이 없습니다</b> — 지금은 보낼 내용만 봅니다. <Link href="/account#jira">내 계정에서 연결하기 →</Link></>}
          </p>

          {sendState.error && <p className="login-error">{sendState.error}</p>}
          {sendState.ok && <p className="ok-msg">{sendState.ok}</p>}
          {sendState.preview && (
            <details className="jira-preview" open>
              <summary>보낼 내용 (JSON)</summary>
              <pre>{sendState.preview}</pre>
            </details>
          )}

          <details className="jira-relink">
            <summary className="btn-ghost">이미 지라에 있습니다</summary>
            <form action={link}>
              <ProjectField />
              <input type="hidden" name="seq" value={seq} />
              <input name="jiraKey" placeholder="PROJ-123" maxLength={30} suppressHydrationWarning />
              <button type="submit" className="btn-ghost" disabled={linking}>{linking ? "저장 중…" : "적어 두기"}</button>
              <p className="side-note">키만 적어 둡니다. 지라에는 아무것도 만들지 않습니다.</p>
            </form>
          </details>
          {linkState.error && <p className="login-error">{linkState.error}</p>}
        </div>
      ) : (
        <div className="jira-send">
          <form action={link}>
            <ProjectField />
            <input type="hidden" name="seq" value={seq} />
            <input name="jiraKey" placeholder="PROJ-123" maxLength={30} suppressHydrationWarning />
            <button type="submit" className="btn-ghost" disabled={linking}>{linking ? "저장 중…" : "적어 두기"}</button>
          </form>
          <p className="side-note">지라 연동이 꺼져 있습니다. 키를 적어 두면 <b>눌러서 갈 수</b> 있습니다.</p>
          {linkState.error && <p className="login-error">{linkState.error}</p>}
          {linkState.ok && <p className="ok-msg">{linkState.ok}</p>}
        </div>
      )}
    </>
  );
}
