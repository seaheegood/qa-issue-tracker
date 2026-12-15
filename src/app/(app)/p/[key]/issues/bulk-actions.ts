"use server";


import { requireUser } from "@/lib/auth";
import { deleteIssues } from "@/lib/issue-delete";
import {
  bulkEditOp, bulkStatusOp, previewBulkStatusOp, type BulkStatusPlan, type BulkStatusState,
} from "@/lib/ops/bulk";
import { prisma } from "@/lib/prisma";
import { revalidateIssue } from "@/lib/revalidate";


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

/** 한 번에 바꿀 수 있는 최대 건수 = 한 페이지. 실수로 1,704건을 바꾸는 사고를 막는다. */
// 한 쪽(최대 100건 · `PAGE_SIZES`)을 «전체 선택» 으로 고를 수 있어야 한다 (U-06 정정 · U-15 · 2026-11-16)
const MAX = 100;

export type BulkState = { error?: string; done?: string };

/**
 * 여러 건 한꺼번에 바꾸기 (요구사항서 09 · 주말 7번).
 *
 * ~~★ **상태는 여기 없다**~~ → ★★ **2026-11-17 뒤집힘 — 아래 `bulkStatus`** (`U-07` 정정).
 *   아래는 그때의 이유다 — 지금도 사실이라 미리보기로 «막히는 것»을 보여 준다.
 * (원문) ★ **상태는 여기 없다** (`docs/05` §16.6, 2026-08-23 재확인).
 *   담당자·차수·우선순위·플랫폼 넷은 전이 규칙도 Reason 도 반영 버전도 안 걸려서
 *   10건이든 100건이든 똑같이 동작한다. 상태를 넣는 순간 고른 것들이 서로 다른
 *   상태라 "8건은 되고 4건은 막힘" 이 필연이 되고, 전이마다 다른 Reason 을 받아야 한다.
 *   **상태는 한 건씩 바꿔야 할 이유가 있어서 그렇게 만든 것이다.**
 *
 * ★ 일괄이라고 이력을 아끼지 않는다. 이슈마다 한 줄씩 남긴다 —
 *   "누가 언제 무엇을" 이 이 프로젝트의 근간이다 (P6).
 *
 * ★ 안 바뀌는 건 건너뛴다. 이미 그 담당자면 이력도 알림도 안 남긴다 (`setField` 와 같은 규칙).
 */
export async function bulkEdit(_p: BulkState, fd: FormData): Promise<BulkState> {
  const user = await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  // ★ 규칙은 `bulkEditOp`(`src/lib/ops/bulk.ts`) 한 벌 — Claude(MCP)도 같은 함수다 (MC-40)
  return bulkEditOp({ id: user.id, role: user.role }, project, [...fd.getAll("seq")].map((v) => Number(v)),
    String(fd.get("field") ?? ""), String(fd.get("value") ?? ""), fd.getAll("platform").map(String).filter(Boolean));
}

// ═══════════════════════════════════════════════════════════
// 일괄 상태 변경  ★ 2026-11-17 (앱 의견 · `FB-015` · `U-07` 뒤집음 · `U-17`~`U-20`)
//
// ★★ 위의 *"상태는 여기 없다"* 를 **뒤집었다** (사용자 결정 — «되는 것만 바꾼다»).
//   그때 막은 이유(«8건은 되고 4건은 막힘»)는 그대로 사실이다. 그래서 숨기지 않고 **보여 준다** —
//   먼저 미리보기로 «N건 바뀜 · M건 막힘(번호 · 이유)» 와 받아야 할 칸을 보이고,
//   사유 · 반영 버전 · 종결 사유는 **한 번 적어 바뀌는 것 전부에** 같이 적는다.
// ★ 판정은 한 건 바꾸기와 **같은 함수**(`judgeStatusChange`) — 갈라 두면 규칙이 어긋난다.
// ★ 바뀌는 것끼리는 **한 트랜잭션**(U-12) — 이력은 이슈마다, 알림은 받는 사람마다 한 통(U-13).
// ⚠️ 종결 사유 `중복` 은 일괄로 못 한다 — 이슈마다 원본이 다르다.
// ═══════════════════════════════════════════════════════════

export type { BulkStatusPlan, BulkStatusState } from "@/lib/ops/bulk";

/** 미리보기 — 무엇이 바뀌고 무엇이 막히는지, 무엇을 받아야 하는지 (아무것도 안 바꾼다) */
export async function previewBulkStatus(fd: FormData): Promise<BulkStatusPlan> {
  await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  return previewBulkStatusOp(project, [...fd.getAll("seq")].map((v) => Number(v)), Number(fd.get("statusId")));
}

/** 저장 — 다시 판정하고(그사이 바뀌었을 수 있다) 되는 것만 한 트랜잭션에서 바꾼다 (`bulkStatusOp`) */
export async function bulkStatus(_p: BulkStatusState, fd: FormData): Promise<BulkStatusState> {
  const user = await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  return bulkStatusOp({ id: user.id, role: user.role }, project, [...fd.getAll("seq")].map((v) => Number(v)), Number(fd.get("statusId")), {
    note: String(fd.get("note") ?? ""), closeReason: String(fd.get("closeReason") ?? ""), fixedVersion: String(fd.get("fixedVersion") ?? ""),
  });
}

/**
 * 고른 이슈를 한꺼번에 **삭제** — 실제로 지운다, 되돌릴 수 없다 (2026-11-17 · 사용자 지시 · `U-21`~`U-26`).
 *
 * ★ 한 건 삭제(`deleteIssue` · `D-117`~`D-124`)와 **같은 규칙 · 같은 함수**(`deleteIssues`)다 —
 *   갈라 두면 일괄로는 남의 이슈가 지워지거나, 첨부 실물이 한쪽에서만 지워진다.
 *   - **작성자 본인 + 관리자만** (`D-118`). 남의 이슈는 **건너뛰고 몇 건인지 말한다** — 통째로 거절하면
 *     내 것 9건 · 남의 것 1건을 고른 사람이 아무것도 못 지운다
 *   - 코멘트 · 첨부 · 변경 이력이 함께 사라진다. 번호는 돌아오지 않는다
 * ★ 일괄 편집과 같은 폼(`#bulk`)으로 온다 — 고른 번호가 같은 길(`seq`)로 실린다(다른 쪽에서 고른 것 · `U-16` 포함). 상한도 같다(`MAX`).
 * ★ 알림은 보내지 않는다 — 알릴 이슈가 없어진다(알림 행도 Cascade 로 같이 지워진다).
 */
export async function bulkDelete(_p: BulkState, fd: FormData): Promise<BulkState> {
  const user = await requireUser();
  const project = await projectOf(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };

  const seqs = [...new Set(
    fd.getAll("seq").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0),
  )];
  if (seqs.length === 0) return { error: "먼저 이슈를 고르세요." };
  if (seqs.length > MAX) return { error: `한 번에 ${MAX}건까지 삭제할 수 있습니다.` };

  // 이 프로젝트의 이슈로 좁힌다 (U-11 과 같은 이유)
  const issues = await prisma.issue.findMany({
    where: { projectId: project.id, seq: { in: seqs } },
    select: { id: true, seq: true, reporterId: true },
  });
  if (issues.length === 0) return { error: "고른 이슈를 찾을 수 없습니다. 이미 삭제됐을 수 있습니다." };

  const admin = user.systemRole === "ADMIN";
  const mine = issues.filter((i) => admin || i.reporterId === user.id);
  const notMine = issues.length - mine.length;
  if (mine.length === 0) {
    return { error: `고른 ${issues.length}건 모두 다른 사람이 올린 이슈입니다 — 작성자나 관리자만 삭제할 수 있습니다.` };
  }

  const count = await deleteIssues(mine.map((i) => i.id));

  revalidateIssue(project.key);
  return {
    done: `${count}건을 삭제했습니다.`
      + (notMine > 0 ? ` (${notMine}건은 다른 사람이 올린 이슈라 건너뛰었습니다)` : ""),
  };
}
