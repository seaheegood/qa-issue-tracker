"use server";

/**
 * 이슈 상세의 서버 액션.
 *
 * ★★ **여기의 액션은 `redirect()` 로 끝내지 않는다. `revalidateIssue()` 로 끝낸다.**
 *   상세는 두 곳에서 그려진다 — 전체 페이지(`/p/{키}/issues/{번호}`)와
 *   목록 옆 **사이드 패널**(`/p/{키}/issues?peek={번호}`). 액션은 **지금 주소로**
 *   POST 되므로, 어느 쪽에서 눌렀든 그 경로의 RSC 가 다시 내려와 그대로 반영된다.
 *   여기서 상세 주소로 `redirect()` 를 걸면 패널에서 버튼 하나를 누를 때마다
 *   **목록이 사라진다** — 패널로 여는 의미가 통째로 없어진다.
 *   (새 이슈 등록처럼 "만들고 나면 갈 곳이 정해진" 액션은 이 파일에 두지 않는다)
 */

import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { deleteIssues } from "@/lib/issue-delete";
import { prisma } from "@/lib/prisma";
import { historyRow } from "@/lib/history";
import {
  ISSUE_TEXT_FIELDS, type IssueText, normalizeText, parseIssueTextBase,
} from "@/lib/issue-text";
import { revalidateIssue } from "@/lib/revalidate";
import { applyIssueTextOp, FIELD_KEYS, type FieldKey, setFieldOp, setPlatformsOp } from "@/lib/ops/write";
import { addCommentOp, changeStatusOp, editCommentOp, editStatusNoteOp } from "@/lib/ops/talk";
import { uploadAttachmentsOp } from "@/lib/ops/extra";
import { deleteFile, pickFiles, saveFile } from "@/lib/storage";
import { parseReproPct } from "@/lib/ui";
import { typeOf } from "@/lib/file-types";


/**
 * 폼이 실어 보낸 프로젝트.
 *
 * ★ 서버 액션은 라우트의 `[key]` 를 못 본다. 폼마다 `projectKey` 를 숨겨 보낸다.
 * ★ **기본값을 두지 않는다.** `"SP"` 로 기본값을 두면 폼 하나를 빠뜨렸을 때
 *   **엉뚱한 프로젝트에 이슈가 생기고, 그건 아무도 못 알아챈다.**
 */
async function projectOf(fd: FormData) {
  const key = String(fd.get("projectKey") ?? "").toUpperCase();
  if (!key) return null;
  return prisma.project.findUnique({ where: { key } });
}

export type CommentState = { error?: string; ok?: number };

// 코멘트 유형(직군에서 자동 · FR-302)은 `src/lib/ops/talk.ts` 의 `ROLE_TO_TYPE` 으로 옮겼다 (2026-11-17)

/**
 * 코멘트 고치기 (`D-100` · 2026-09-11 · 파일럿 제보).
 *
 * ★ **자기가 쓴 것만** 고친다. 남의 말을 고칠 수 있으면 기록이 기록이 아니게 된다.
 * ★ **고쳤다는 사실을 남긴다** (`is_edited`). 컬럼은 처음부터 있었는데
 *   고치는 길이 없어서 늘 `false` 였다 — *"코멘트 단거 왜 수정이 안돼?"*
 * ★ **지우지는 않는다.** 이슈·기능과 같은 원칙이다 (`10. 아직 없는 기능`).
 *
 * ⚠️ 이력에는 남기지 않는다 — 코멘트 자체가 이미 기록이다 (`D-62` 와 같은 이유).
 * ⚠️ 알림도 보내지 않는다. 오타를 고칠 때마다 관계자 전원에게 알림이 가면
 *   아무도 알림을 안 보게 된다.
 */
export async function editComment(_prev: CommentState, fd: FormData): Promise<CommentState> {
  const user = await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  // ★ 규칙(자기 것만 · 안 바뀌면 «수정됨» 도 안 붙임 · 고치기 전 글을 이력에)은 `editCommentOp` 한 벌 (MC-31)
  const r = await editCommentOp({ id: user.id, role: user.role }, project, Number(fd.get("commentId")), String(fd.get("body") ?? ""));
  return r.ok ? { ok: Date.now() } : { error: r.error.replace("(지우려면 웹에서 하세요)", "(지우려면 관리자에게 문의하세요)") };
}

/** 상태 사유 고치기 (`D-136-1`) — 규칙은 `editStatusNoteOp` 한 벌 */
export async function editStatusNote(_prev: CommentState, fd: FormData): Promise<CommentState> {
  const user = await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  const r = await editStatusNoteOp({ id: user.id, role: user.role }, project, Number(fd.get("historyId")), String(fd.get("note") ?? ""));
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

/**
 * 코멘트 지우기 (`D-102` · 2026-09-11 · 파일럿 제보).
 *
 * ⚠️⚠️ **하루 전 판단을 뒤집는다.** 어제 `D-100-3` 에 *"지우는 버튼은 없다 —
 *   이슈·기능과 같은 원칙"* 이라고 적었다. 조용히 고치지 않고 여기 근거를 남긴다.
 *
 *   **이슈·기능은 기록의 뼈대**라 지우면 이력이 끊긴다. **코멘트는 대화**다 —
 *   잘못 쓴 말은 쓴 사람이 거둘 수 있어야 한다. 게다가 어제 **수정**을 열어 준 이상
 *   *"본문을 통째로 지우고 다시 쓰기"* 가 이미 가능했다. 그럴 바엔 삭제를 정식으로
 *   두고 **무엇이 함께 사라지는지 말해 주는 쪽**이 정직하다.
 *
 * ★ **자기가 쓴 것만.** 수정(`editComment`)과 같은 기준이다.
 *
 * ⚠️ **답글은 DB 가 알아서 지운다** — `Comment.parent` 가 `onDelete: Cascade`
 *   (`schema.prisma`). 코드에서 답글을 따로 돌 필요가 없다.
 *
 * ⚠️⚠️ **그런데 디스크 파일은 안 지워진다.** `attachments` **행**은 Cascade 로
 *   사라지지만 실제 파일은 남아 고아가 된다. 그래서 **지우기 전에**
 *   `storedPath` 를 모아 두고, DB 를 지운 **뒤에** 파일을 지운다
 *   (`deleteAttachment` 와 같은 순서 — 반대로 하면 파일만 사라지고 기록이 남는다).
 *
 * ⚠️ **알림에는 남는다.** `notifications.title` 에 본문 미리보기가 문장으로 박제돼
 *   있고 `comment_id` 가 없다. 지운 코멘트의 일부가 알림 목록에 계속 보인다 —
 *   지금 구조에서는 고칠 수 없어 그대로 둔다 (`docs/11` D-102-3).
 */
export async function deleteComment(fd: FormData) {
  const user = await requireUser();

  const id = Number(fd.get("commentId"));
  const project = await projectOf(fd);
  if (!project) return;

  // project_id 로 먼저 좁힌다 — 주소만 바꿔 남의 프로젝트 코멘트를 지우지 못하게
  const c = await prisma.comment.findFirst({
    where: { id, issue: { projectId: project.id } },
    select: {
      id: true, authorId: true, body: true,
      issue: { select: { id: true, seq: true } },
      attachments: { select: { storedPath: true } },
      _count: { select: { replies: true } },
    },
  });
  if (!c) return;
  if (c.authorId !== user.id) return;          // 남의 말은 못 지운다

  // ★★ **답글이 달렸으면 못 지운다** (2026-09-16 제보).
  //   Cascade 가 답글을 같이 끌고 내려가므로, 지우는 순간 **남이 쓴 글을 내가
  //   지우는** 셈이 된다. 화면에서도 버튼이 안 나오지만 **여기서 다시 막는다** —
  //   화면만 감추면 액션 직접 호출로 뚫린다 (`C-09`).
  if (c._count.replies > 0) return;

  // 지우기 **전에** 파일 경로를 모은다. 지운 뒤에는 어디 있었는지 알 수 없다.
  // (답글이 없는 것이 확정이므로 본인 첨부만 본다)
  const paths = c.attachments.map((a) => a.storedPath);

  /**
   * ★★ **지우기 «전에» 이력을 남긴다** (2026-09-17 · 사용자 지시).
   *
   *   예전에는 흔적이 **0** 이었다 — 행을 통째로 지우므로 누가 무엇을 지웠는지
   *   아무 데도 없었다. 순서가 중요하다: **먼저 기록하고 그다음 지운다.**
   *   같은 트랜잭션이라 한쪽만 남는 순간이 없다.
   * ⚠️ `deleteFile` 은 트랜잭션 **밖**이다 — 파일 시스템은 되돌릴 수 없어서
   *   DB 가 확정된 뒤에 지운다 (원래 있던 순서 그대로).
   */
  await prisma.$transaction([
    prisma.issueHistory.create({
      data: historyRow(c.issue.id, "comment_deleted", c.body, null, user),
    }),
    prisma.comment.delete({ where: { id } }),       // 첨부 행은 Cascade
  ]);
  for (const path of paths) await deleteFile(path);

  revalidateIssue(project.key, c.issue.seq);
}

export async function addComment(_prev: CommentState, fd: FormData): Promise<CommentState> {
  const user = await requireUser();
  const parentRaw = String(fd.get("parentId") ?? "");

  const picked = pickFiles(fd);
  if ("error" in picked) return { error: picked.error };

  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };

  /**
   * ★ 규칙(답글 대상 확인 · `@이름` 멘션 알림 · 구독 · 첨부)은 `addCommentOp`(`src/lib/ops/talk.ts`) 한 벌 —
   *   Claude(MCP)도 같은 함수로 코멘트를 단다 (2026-11-17 · `MC-30`).
   */
  const r = await addCommentOp(
    { id: user.id, role: user.role }, project, Number(fd.get("seq")),
    String(fd.get("body") ?? ""), parentRaw ? Number(parentRaw) : null, picked.files,
  );
  // 값이 매번 달라져야 화면에서 '방금 성공했다'를 알 수 있다(입력칸 비우기용)
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

// ═══════════════════════════════════════════════════════════
// 이슈 수정 · 상태 변경
//
// ★ 전이 규칙(status_transitions)이 있다. 정해진 경로로만 갈 수 있다.
//   한 번 "만들지 않겠다"고 정했다가 현업 요구로 뒤집었다 (docs/03 v6 → v8) —
//   "자유롭게 아무 값이나 고를 수 있으면 지금 시트와 다를 게 없습니다."
//
//   대신 '종결'로 가는 길은 모든 상태에 열려 있다. QA 가 스스로 취소하고
//   개발이 보류하는 흐름을 막으면 사람들이 엑셀로 돌아간다 (R1).
//   막는 것은 처리 경로뿐이고, 빠져나가는 문은 어디서든 열려 있다.
//
// ★ 이력은 항상 액션 안에서 같은 트랜잭션으로 쓴다. 화면이 따로 부르지 않는다.
//   호출을 빠뜨리면 이력이 비고, 그러면 대시보드가 성립하지 않는다.
// ═══════════════════════════════════════════════════════════

export type EditState = { error?: string; ok?: number };

/** 이슈 하나 + 그 프로젝트. **폼이 실어 보낸 프로젝트 안에서만** 찾는다. */
async function loadIssue(fd: FormData, seq: number) {
  const project = await projectOf(fd);
  if (!project) return null;
  const issue = await prisma.issue.findUnique({
    where: { projectId_seq: { projectId: project.id, seq } },
  });
  return issue ? { project, issue } : null;
}

// ═══════════════════════════════════════════════════════════
// 이슈 삭제  ★ 2026-09-17 숨기기로 시작 → ★★ 2026-11-17 실제 삭제 (사용자 지시)
// ═══════════════════════════════════════════════════════════

/**
 * **지운다 — 되돌릴 수 없다** (`D-117` · `D-117-2` · `D-120` · `D-121` 뒤집힘).
 *
 * ★★ 정정 (2026-11-17 · 사용자 지시 — *"삭제의 경우 실제 삭제로 이루어지게끔"*).
 *   2026-09-17 에는 *"지우지 않고 숨긴다 — `deleted_at` 만 찍는다"* 였다(`hideIssue` · `restoreIssue`).
 *   되살리기 · «숨긴 이슈» 보기와 함께 걷어냈다. 지우는 일은 `deleteIssues()` 한 곳이 한다 — 일괄 삭제도 같은 함수다.
 *
 * ★ **누가** — 작성자 본인과 관리자 (`D-118` 그대로). 화면에 버튼이 없어도 요청은 보낼 수 있으니 여기서 다시 확인한다 (`C-44`).
 * ★ 끝나면 **목록으로** 보낸다 — 이 파일의 «`redirect()` 로 끝내지 않는다» 규칙의 예외다. 그 규칙은
 *   패널에서 **상세 주소로** 넘어가 목록이 사라지는 것을 막으려던 것이다. 여기서는 갈 상세가 없고,
 *   화면이 실어 보낸 `back`(패널이면 `?peek` 만 뺀 목록 주소)으로 가므로 **보던 목록이 그대로 남는다.**
 */
export async function deleteIssue(fd: FormData) {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const found = await loadIssue(fd, seq);
  if (!found) return;
  const { project, issue } = found;

  const mine = issue.reporterId === user.id;
  if (!mine && user.systemRole !== "ADMIN") return; // 남의 이슈는 관리자만

  await deleteIssues([issue.id]);
  revalidateIssue(project.key);

  // 다른 프로젝트 · 바깥 주소로는 보내지 않는다
  const back = String(fd.get("back") ?? "");
  const list = `/p/${project.key}/issues`;
  redirect(back === list || back.startsWith(`${list}?`) ? back : list);
}

/** 상태 변경. 드롭다운을 바꾸면 바로 호출된다. */
export async function changeStatus(_p: EditState, fd: FormData): Promise<EditState> {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const loaded = await loadIssue(fd, seq);
  if (!loaded) return { error: "이슈를 찾을 수 없습니다." };

  /**
   * ★ 전이 규칙 · Reason · 반영 버전 · 종결 사유 · 중복 원본 · 알림 · 이력은 `changeStatusOp`(`src/lib/ops/talk.ts`) 한 벌 —
   *   판정은 일괄(`bulkStatus`)과도 같은 `judgeStatusChange`. Claude(MCP)도 같은 함수다 (2026-11-17 · `MC-32`).
   */
  const r = await changeStatusOp({ id: user.id, role: user.role }, loaded.project, loaded.issue, {
    statusId: Number(fd.get("statusId")),
    note: String(fd.get("note") ?? ""),
    closeReason: String(fd.get("closeReason") ?? ""),
    dupOf: Number(fd.get("dupOf") ?? 0) || 0,   // 중복일 때 가리킬 원본 이슈 번호
    fixedVersion: String(fd.get("fixedVersion") ?? ""),
  });
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

/** 담당자·우선순위·환경·시스템. 드롭다운을 바꾸면 바로 호출된다. */
/**
 * 드롭다운 한 칸을 바꾼다. 고르는 즉시 호출된다.
 *
 * ★ 예전에는 아무것도 돌려주지 않았다(`Promise<void>`). 그래서 저장이 조용히
 *   실패해도 **화면은 아무 말도 하지 않았고**, 성공했는지도 알 수 없었다.
 *   `useActionState` 가 받을 수 있게 `EditState` 를 돌려준다 — 실패는 그 자리에 뜨고,
 *   성공은 `ok` 가 매번 달라져서 화면이 "방금 됐다"를 알 수 있다.
 */
export async function setField(_p: EditState, fd: FormData): Promise<EditState> {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const field = String(fd.get("field"));
  const raw = String(fd.get("value") ?? "");

  const loaded = await loadIssue(fd, seq);
  if (!loaded) return { error: "이슈를 찾을 수 없습니다." };
  const { project, issue } = loaded;
  if (!(FIELD_KEYS as readonly string[]).includes(field)) return { error: "고칠 수 없는 항목입니다." };

  /**
   * ★ 폼 값 읽기만 여기서 — 담당자 · 마스터는 id(빈 값 = 비우기), 재현율은 1~100.
   *   규칙(같은 값이면 안 남김 · 비울 수 있나 · **이 프로젝트의 값인가** · 알림 · 이력)은
   *   `setFieldOp`(`src/lib/ops/write.ts`) 한 벌 — Claude(MCP)도 같은 함수다 (2026-11-17 · `MC-23`).
   */
  let value: number | null | undefined;
  if (field === "repro") value = parseReproPct(raw);
  else if (raw === "") value = null;
  else { const n = Number(raw); value = Number.isInteger(n) && n > 0 ? n : undefined; }
  if (value === undefined) return { error: "고른 값을 알아볼 수 없습니다. 다시 골라주세요." };

  const r = await setFieldOp({ id: user.id, role: user.role }, project, issue, field as FieldKey, value);
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

/**
 * 플랫폼 (N:M).
 *
 * `setField` 는 "이슈의 어느 **컬럼**인가"를 전제로 만들어져 있어 여기에 못 쓴다.
 * 플랫폼은 컬럼이 아니라 별도 테이블의 행 여러 개다.
 *
 * 이력은 **스냅샷**으로 남긴다 — `PC` → `PC · 모바일` 한 줄.
 * 첨부처럼 추가/삭제를 한 줄씩 남길 수도 있지만, 플랫폼은 "지금 무엇에서 나는가"가
 * 한 덩어리로 읽혀야 의미가 있다.
 */
export async function setPlatforms(_p: EditState, fd: FormData): Promise<EditState> {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const loaded = await loadIssue(fd, seq);
  if (!loaded) return { error: "이슈를 찾을 수 없습니다." };
  // 규칙(켜진 것 + 이미 물고 있는 것 · 스냅숏 이력)은 `setPlatformsOp` 한 벌 (A-73 · MC-23)
  const r = await setPlatformsOp({ id: user.id, role: user.role }, loaded.project, loaded.issue, fd.getAll("platform").map(String).filter(Boolean));
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

/** 긴 글과 화면명·QAI#. 저장 버튼을 눌러야 반영된다. */
export async function updateIssueText(_p: EditState, fd: FormData): Promise<EditState> {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));

  const loaded = await loadIssue(fd, seq);
  if (!loaded) return { error: "이슈를 찾을 수 없습니다." };
  const { project, issue } = loaded;

  // 다듬는 규칙은 `lib/issue-text` 한 곳 — 화면도 같은 함수로 다듬는다 (`D-128-2`)
  const mine = {} as IssueText;
  for (const f of ISSUE_TEXT_FIELDS) mine[f.key] = normalizeText(fd.get(f.form), f.max);

  /**
   * ★★ **고치기 시작한 값(base)을 같이 받는다** (`D-127`~`D-129`) — 바뀐 칸만 쓰고,
   *   그 사이 남이 같은 칸을 고쳤으면 전부 거절한다. 견주기 · 잠금 · 지문 · 이력은
   *   `applyIssueTextOp`(`src/lib/ops/write.ts`) 한 벌 — Claude(MCP)도 같은 함수다 (2026-11-17 · `MC-22`).
   */
  const base = parseIssueTextBase(fd.get("base"));
  if (!base) {
    return { error: "화면이 오래됐습니다. 쓰던 글을 복사해 두고 새로고침한 뒤 다시 저장하세요." };
  }
  const r = await applyIssueTextOp({ id: user.id, role: user.role }, project, issue.id, seq, mine, base);
  if (r.ok) return { ok: Date.now() };
  return { error: r.clash ? `${r.error.replace(/ 저장하지 않았습니다\.$/, "")} 저장하지 않았습니다 — 폼 위의 안내에서 어느 글을 남길지 고르세요.` : r.error };
}

// ═══════════════════════════════════════════════════════════
// 첨부파일
// ═══════════════════════════════════════════════════════════

export type UploadState = { error?: string; ok?: number };

export async function uploadAttachments(_p: UploadState, fd: FormData): Promise<UploadState> {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const project = await projectOf(fd);
  if (!project) return { error: "이슈를 찾을 수 없습니다." };
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  // ★ 형식 · 크기 · 첨부 행 · 이력은 `uploadAttachmentsOp` 한 벌 — Claude(MCP)도 같은 함수다 (MC-41)
  const r = await uploadAttachmentsOp({ id: user.id, role: user.role }, project, seq,
    files.map((f) => {
      // 형식은 확장자로 한 번 더 본다 (D-48-1) — MCP 업로드와 같은 `typeOf`
      const type = typeOf(f.name, f.type);
      return { name: f.name, type, size: f.size, store: (k: string) => saveFile(k, type === f.type ? f : new File([f], f.name, { type })) };
    }));
  return r.ok ? { ok: Date.now() } : { error: r.error };
}

export async function deleteAttachment(fd: FormData) {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  const id = Number(fd.get("id"));

  const loaded = await loadIssue(fd, seq);
  if (!loaded) return;
  const { project, issue } = loaded;

  const att = await prisma.attachment.findUnique({ where: { id } });
  // 다른 이슈의 첨부를 지우지 못하게 한다. id 만 믿으면 안 된다.
  if (!att || att.issueId !== issue.id) return;

  await prisma.$transaction([
    prisma.attachment.delete({ where: { id } }),
    prisma.issueHistory.create({
      data: {
        issueId: issue.id,
        field: "attachment",
        oldValue: att.fileName,
        newValue: null,
        changedById: user.id,
        changedByRole: user.role,
      },
    }),
  ]);

  // DB 를 먼저 지우고 파일을 지운다. 순서가 반대면 파일만 사라지고 기록이 남는다.
  await deleteFile(att.storedPath);

  revalidateIssue(project.key, seq);
}
