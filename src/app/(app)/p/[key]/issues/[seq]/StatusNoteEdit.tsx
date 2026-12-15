"use client";

import { useActionState, useRef, useState } from "react";

import { ProjectField } from "@/components/ProjectField";

import { markMentions } from "@/lib/MentionText";

import { editStatusNote, type CommentState } from "./actions";
import { useMentions } from "./CommentForm";

/**
 * 활동의 상태 사유 — **그 자리에서 고친다** (2026-12-01 · 사용자 지시 · `D-136-1`).
 * 코멘트 수정(`CommentBodyEdit`)과 같은 모양 · 같은 버튼. 상태를 바꾼 사람에게만 `수정` 이 보인다.
 */
export function StatusNoteEdit({ seq, historyId, label, note, edited, canEdit, people }: {
  seq: number; historyId: number; label: string; note: string; edited: boolean; canEdit: boolean;
  /** `@` 로 부를 사람 · 사유의 `@이름` 강조 (D-136-2) */
  people: string[];
}) {
  const [editing, setEditing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // 코멘트 수정과 같은 훅 — Enter 저장 · Shift+Enter 줄바꿈 · Esc 취소 · `@` 목록이 떠 있으면 그 키가 먼저
  const mention = useMentions(people, { form: formRef, onEscape: () => setEditing(false) });
  const [state, action, pending] = useActionState<CommentState, FormData>(editStatusNote, {});
  // 저장이 끝나면 닫는다 — 새 결과가 왔을 때 한 번만 (effect 대신 «이전 결과와 비교»)
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.ok) setEditing(false);
  }

  return (
    <div className="stc-note">
      <span className="stc-lbl">
        {label}
        {edited && <span className="cmt-edited">수정됨</span>}
      </span>
      {editing ? (
        <form ref={formRef} action={action} className="cmt-form cmt-inline stc-form">
          <ProjectField />
          <input type="hidden" name="seq" value={seq} />
          <input type="hidden" name="historyId" value={historyId} />
          <div className="cmt-input">
            <textarea name="note" rows={3} defaultValue={note} required autoFocus {...mention.bind} suppressHydrationWarning />
            {mention.mirror}
            {mention.list}
          </div>
          {mention.summary}
          {state.error && <p className="login-error">{state.error}</p>}
          <div className="cmt-form-foot">
            <span className="cmt-hint">Enter 저장 · Shift+Enter 줄바꿈 · Esc 취소 · @ 로 사람 부르기</span>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>취소</button>
            <button type="submit" className="btn-primary" disabled={pending}>{pending ? "저장 중…" : "저장"}</button>
          </div>
        </form>
      ) : (
        <div className="stc-body">{markMentions(note, people)}</div>
      )}
      {canEdit && !editing && (
        <div className="stc-actions">
          <button type="button" className="reply-btn" onClick={() => setEditing(true)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
            수정
          </button>
        </div>
      )}
    </div>
  );
}
