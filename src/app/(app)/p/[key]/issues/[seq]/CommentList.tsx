import { formatBytes } from "@/lib/format";
import { Avatar, Badge, Caret, formatDateTime, StatusDot } from "@/lib/ui";

import { ActivityTabs } from "./ActivityTabs";
import { StatusNoteEdit } from "./StatusNoteEdit";

import { CommentBodyEdit } from "./CommentBodyEdit";
import { ReplyForm } from "./CommentForm";

type Person = { name: string; team: { name: string; color: string } | null } | null;

export type CommentNode = {
  id: number;
  type: string;
  body: string;
  createdAt: Date;
  author: { id: number; name: string; loginId: string; team: { name: string; color: string } | null };
  isEdited?: boolean;
  /** `mcp` 면 Claude 로 쓴 것 (MC-30) */
  source?: string | null;
  legacyLastAuthor: Person;
  attachments: {
    id: number; fileName: string; mimeType: string; sizeBytes: number;
  }[];
  replies?: CommentNode[];
};

/**
 * 누가 썼는지 정한다.
 *
 * 엑셀에서 옮긴 코멘트는 작성자 칸이 없어서 이관 계정이 작성자로 들어가 있다.
 * 대신 본문 서명에서 뽑아낸 이름(legacyLastAuthor)이 있으면 그 사람을 보여준다.
 * 앞으로 새로 달리는 코멘트는 로그인한 사람이 그대로 작성자다.
 */
function resolveAuthor(c: CommentNode) {
  const migrated = c.author.loginId === "_migration";
  if (migrated && c.legacyLastAuthor) {
    return { person: c.legacyLastAuthor, migrated: true, unknown: false };
  }
  if (migrated) {
    return { person: null, migrated: true, unknown: true };
  }
  return { person: c.author, migrated: false, unknown: false };
}

function CommentBody({ c, seq, isReply, people, meId }: {
  c: CommentNode; seq: number; isReply: boolean; people: string[]; meId: number;
}) {
  const { person, migrated, unknown } = resolveAuthor(c);

  return (
    <article className={`cmt-item${isReply ? " reply" : ""}`}>
      <div className="cmt-head">
        <Avatar name={person?.name ?? "?"} color={person?.team?.color} size={22} />
        <span className="cmt-name">
          {unknown ? "작성자 미상" : person!.name}
          {person?.team && <span className="team-tag">{person.team.name}</span>}
        </span>
        {/*
          ★ **오른쪽 끝은 시각이다** (`D-97` · FB-011 6번).
            예전엔 여기에 **코멘트 유형 배지**(개발/기획/QA)가 있었는데,
            왼쪽 팀 배지와 **같은 말이 두 번** 뜨는 일이 잦았다 — 유형은 고르는 게
            아니라 직군에서 자동으로 정해지기 때문이다. 게다가 직군이 없으면
            `QA` 로 떨어져서 **틀린 말이 되기도** 했다.
            `comments.type` 열과 기록은 그대로 둔다 — 되살릴 수 있게.

          ★ 이관된 코멘트는 작성 시각이 없다 — 지어내지 않고 그렇다고 말한다.
        */}
        <span className="cmt-time">
          {/* 고친 코멘트는 그렇다고 말한다 — 기록이 조용히 바뀌면 기록이 아니다 (D-100) */}
          {/* «Claude 로» 표시는 뺐다 (2026-11-19 · 사용자 지시 · MC-20-1) — 기록(`comments.source`)은 그대로 남는다 */}
          {c.isEdited && <span className="cmt-edited">수정됨</span>}
          {migrated ? "엑셀 이관 · 작성 시각 없음" : formatDateTime(c.createdAt)}
        </span>
      </div>

      {/* 본문·첨부·액션은 한 조각이 그린다 — 편집이 **본문 자리에서** 열려야 해서
          상태가 필요하고, 서버 컴포넌트는 상태를 못 가진다 (D-100 개정)

          ★ **답글 첨부는 안 센다** (2026-09-16). 답글이 있으면 삭제 자체가 막히므로
            *"답글 첨부까지 같이 지워진다"* 는 경우가 **더는 생기지 않는다.**
            `otherReplyAuthors` 도 같은 이유로 없앴다 — 쓰이지 않는 계산이 남아 있으면
            다음 사람이 *"답글도 같이 지워지는구나"* 로 읽는다. */}
      <CommentBodyEdit
        seq={seq}
        commentId={c.id}
        body={c.body}
        people={people}
        canEdit={c.author.id === meId && !migrated}
        replyCount={c.replies?.length ?? 0}
        attachmentCount={c.attachments.length}
        reply={!isReply ? <ReplyForm seq={seq} parentId={c.id} people={people} /> : null}
        attachments={c.attachments.length > 0 && (
        <div className="cmt-att">
          {c.attachments.map((a) =>
            a.mimeType.startsWith("image/") ? (
              <a key={a.id} href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" title={a.fileName}
                data-lb={`c${c.id}`} data-name={a.fileName} data-sub={`${formatBytes(a.sizeBytes)} · ${person?.name ?? "작성자 미상"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/attachments/${a.id}`} alt={a.fileName} loading="lazy" />
              </a>
            ) : (
              <a key={a.id} href={`/api/attachments/${a.id}`} className="cmt-file" title={a.fileName} data-dl data-name={a.fileName}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6" />
                </svg>
                {a.fileName}
                <span>{formatBytes(a.sizeBytes)}</span>
              </a>
            )
          )}
        </div>
        )}
      />
    </article>
  );
}

/**
 * 상태 변경 한 건 — 활동에서 코멘트와 섞여 보인다 (`D-136`).
 * 기록은 `issue_histories`(field=status) 그대로다 — 코멘트로 복사하지 않는다(코멘트 수 · 알림이 두 번 생긴다).
 */
export type StatusChange = {
  id: number;
  at: Date;
  from: { name: string; color: string } | null;
  to: { name: string; color: string };
  note: string | null;
  /** 사유 칸 이름 — 그 전이의 `note_label`(Developer Reason · QA Reason …). 못 찾으면 «사유» */
  label: string | null;
  /** 사유를 고친 적이 있나 (`D-136-1`) — `note` 는 이미 최신 글이다 */
  edited: boolean;
  /** 바꾼 사람 — 그 사람만 사유를 고친다 */
  byId: number;
  by: { name: string; team: { name: string; color: string } | null };
};

function StatusCard({ c, seq, meId, people }: { c: StatusChange; seq: number; meId: number; people: string[] }) {
  return (
    <article className={`cmt-item stc${c.note ? "" : " slim"}`}>
      <div className="cmt-head">
        <Avatar name={c.by.name} color={c.by.team?.color} size={22} />
        <span className="cmt-name">
          {c.by.name}
          {c.by.team && <span className="team-tag">{c.by.team.name}</span>}
        </span>
        <span className="stc-k">상태 변경</span>
        <span className="stc-chg">
          {c.from && <Badge color={c.from.color}><StatusDot color={c.from.color} />{c.from.name}</Badge>}
          {c.from && <span className="stc-arrow" aria-label="에서">→</span>}
          <Badge color={c.to.color}><StatusDot color={c.to.color} />{c.to.name}</Badge>
        </span>
        <span className="cmt-time">{formatDateTime(c.at)}</span>
      </div>
      {/* ★ 사유는 **같은 칸 안에** (2026-11-27 · 사용자 지시). 답글은 없다 — 사유에 대화가 달리지 않는다 */}
      {/* 사유는 바꾼 사람이 그 자리에서 고친다 (D-136-1) */}
      {c.note && (
        <StatusNoteEdit seq={seq} historyId={c.id} label={c.label ?? "사유"} note={c.note}
          edited={c.edited} canEdit={c.byId === meId} people={people} />
      )}
    </article>
  );
}

/**
 * ★★ **활동** — 코멘트와 상태 변경을 시간순으로 한 줄기에 (2026-11-27 · 앱 의견 · `D-135`).
 *   *"상태 변경 시 작성한 사유를 이슈에서 확인할 수 있는 방법이 없을까요? 변경 기록에 들어가야 보여서 이력 추적이 어렵습니다"*
 *   지라의 «Activity» 처럼 `전체 · 코멘트 · 상태 변경` 으로 거른다(`ActivityTabs` · 화면 안에서만 · 서버를 다시 안 부른다).
 *   담당자 · 우선순위 · 본문 수정 같은 나머지 변경은 지금처럼 `변경 이력` 에서만 — 섞으면 대화가 묻힌다.
 */
export function ActivityList({ comments, changes, seq, people, meId, form }: {
  comments: CommentNode[];
  changes: StatusChange[];
  seq: number;
  /** 멘션 강조 대상 — 프로젝트 전원의 이름 */
  people: string[];
  /** 지금 로그인한 사람 — **자기 코멘트만** 고칠 수 있다 (D-100) */
  meId: number;
  /** 코멘트 입력칸 — «상태 변경» 탭에서는 숨긴다 */
  form: React.ReactNode;
}) {
  // 최신이 위 — 코멘트와 같은 방향. 같은 시각이면 상태 변경을 위에(보통 바꾸고 나서 설명을 단다 → 설명이 더 늦다)
  const items = [
    ...comments.map((c) => ({ kind: "c" as const, at: c.createdAt.getTime(), c })),
    ...changes.map((s) => ({ kind: "s" as const, at: s.at.getTime(), s })),
  ].sort((a, b) => b.at - a.at);
  const commentCount = comments.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);

  return (
    <ActivityTabs counts={{ c: commentCount, s: changes.length }} form={form}>
      {items.length > 0 && (
        <div className="cmt-list">
          {items.map((it) =>
            it.kind === "s" ? (
              <div className="act-item" data-kind="s" key={`s${it.s.id}`}><StatusCard c={it.s} seq={seq} meId={meId} people={people} /></div>
            ) : (
              <div className="cmt-thread act-item" data-kind="c" key={`c${it.c.id}`}>
                <CommentThread c={it.c} seq={seq} people={people} meId={meId} />
              </div>
            )
          )}
        </div>
      )}
    </ActivityTabs>
  );
}

function CommentThread({ c, seq, people, meId }: {
  c: CommentNode; seq: number; people: string[]; meId: number;
}) {
  return (
    <>
      <CommentBody c={c} seq={seq} isReply={false} people={people} meId={meId} />
      {/* ★ **답글은 접었다 펼 수 있다** (2026-09-16 제보).
          `<details>` 라 **자바스크립트 없이** 접힌다 — 상태 그룹 머리와 같은 방식.
          기본은 **펼침**이다 (사용자 결정) — 지금 보이던 게 갑자기 사라지지 않게. */}
      {c.replies && c.replies.length > 0 && (
        <details className="cmt-replies" open>
          <summary>
            <Caret />
            답글 {c.replies.length}개
          </summary>
          {c.replies.map((r) => (
            <CommentBody key={r.id} c={r} seq={seq} isReply people={people} meId={meId} />
          ))}
        </details>
      )}
    </>
  );
}
