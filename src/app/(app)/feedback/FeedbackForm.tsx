"use client";

import { useActionState, useState } from "react";

import { FEEDBACK_KINDS } from "@/lib/feedback";

import { sendFeedback, type FeedbackState } from "./actions";
import { useKeepOnError } from "@/components/useKeepOnError";

/**
 * 의견 한 건 (2026-12-03 정정 · `F-10`) — 종류는 **골라도 되고 안 골라도 된다.**
 * 예전엔 칸 하나만 두었다(고르다 안 보낼까 봐). 종류를 넣되 **필수로 하지 않는다** — 그 걱정은 그대로 지킨다.
 */
export function FeedbackForm({ page, from }: { page: string | null; from: string | null }) {
  const [state, action, pending] = useActionState<FeedbackState, FormData>(sendFeedback, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)
  const [kind, setKind] = useState("");
  return (
    <form onSubmit={keepOnError} action={action} className="fbf">
      <input type="hidden" name="page" value={page ?? ""} />
      <input type="hidden" name="from" value={from ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      <div className="fbf-kinds" role="radiogroup" aria-label="종류 (선택)">
        {FEEDBACK_KINDS.map((k) => (
          <button key={k.v} type="button" role="radio" aria-checked={kind === k.v}
            className={kind === k.v ? "on" : undefined} onClick={() => setKind(kind === k.v ? "" : k.v)}>
            {k.label}
          </button>
        ))}
      </div>
      <textarea
        name="body" required rows={7} maxLength={5000} autoFocus aria-label="의견"
        placeholder={"예) 담당자로 거를 때 매번 이름을 찾아야 해서 느려요"}
        suppressHydrationWarning
      />
      {state.error && <p className="login-error" role="alert">{state.error}</p>}
      <div className="fbf-foot">
        <span>보던 화면이 함께 전달됩니다</span>
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? "보내는 중…" : "보내기"}</button>
      </div>
    </form>
  );
}
