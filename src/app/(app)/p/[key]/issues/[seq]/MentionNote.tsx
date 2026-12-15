"use client";

import { useMentions } from "./CommentForm";

/**
 * 상태 사유 칸 — **`@` 로 사람을 부른다** (2026-12-09 · 사용자 문의 · `D-136-2`).
 * 코멘트와 **같은 훅**(`useMentions`)이다 — 후보 목록 · ↑↓ · Enter/Tab 으로 고르기 · «부른 사람» 줄 · 한글 조합.
 * 서버(`changeStatusOp` · `bulkStatusOp`)가 같은 규칙(`findMentions`)으로 «멘션» 알림을 보낸다.
 *
 * ★ Enter 는 **줄바꿈 그대로** — 사유 창은 버튼(`확인`)으로 저장한다. 목록이 떠 있을 때만 Enter 가 사람을 고른다.
 * ★ 거울(입력 중 `@이름` 칠하기)은 코멘트 칸에만 있다 — 사유 칸은 «부른 사람» 줄로 확인한다.
 */
export function MentionNote({ people, className, ...ta }: {
  people: string[];
} & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const m = useMentions(people);
  return (
    <div className="mnote">
      <div className="cmt-input">
        <textarea
          {...ta}
          {...m.bind}
          // 훅의 `live`(거울용 투명 글자)는 쓰지 않는다 — 여기엔 거울이 없다
          className={className}
          placeholder={ta.placeholder ?? "@ 로 사람을 부를 수 있습니다"}
          suppressHydrationWarning
        />
        {m.list}
      </div>
      {m.summary}
    </div>
  );
}
