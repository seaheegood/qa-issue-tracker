import "server-only";

import { prisma } from "./prisma";
import { deleteFile } from "./storage";

/**
 * 이슈 **실제 삭제** — 한 건(상세의 `삭제`) · 여러 건(목록의 `일괄`)이 **이 함수 하나**를 쓴다 (2026-11-17 · `D-117` 뒤집힘).
 *
 * ★★ 숨기기(`deleted_at`)를 그만두고 **행을 지운다** (사용자 지시 — *"삭제의 경우 실제 삭제로"*).
 *   딸린 것은 DB 가 같이 지운다(`onDelete: Cascade`) — 코멘트 · 답글 · 첨부 기록 · 변경 이력 · 알림 · 구독 ·
 *   연결 · 플랫폼. 대량등록 원본 행은 `issue_id` 만 비워진다(`SetNull` — 원본은 남는다 · `IM-61`).
 * ⚠️ **첨부 실물은 DB 가 모른다** (`D-102-4` 와 같은 함정). 지우기 **전에** 이슈 본문과 그 코멘트들의
 *   `stored_path` 를 모아 두고, DB 삭제가 **끝난 뒤에** 실물을 지운다 — 반대로 하면 DB 가 실패했을 때
 *   기록은 남고 파일만 사라진다.
 * ⚠️ 이슈번호는 **돌아오지 않는다** — `projects.issue_seq` 를 되돌리지 않는다 (`D-117-1`).
 * ⚠️ 지라로 보낸 티켓은 **지라에 그대로 남는다** — 우리 → 지라 한 방향이다 (`docs/21`).
 *
 * 누가 지울 수 있는지는 **부르는 쪽**이 거른다(작성자 + 관리자 · `D-118`). 여기는 받은 것을 지울 뿐이다.
 */
export async function deleteIssues(issueIds: number[]): Promise<number> {
  const ids = [...new Set(issueIds)];
  if (!ids.length) return 0;

  const files = await prisma.attachment.findMany({
    where: { OR: [{ issueId: { in: ids } }, { comment: { issueId: { in: ids } } }] },
    select: { storedPath: true },
  });

  const { count } = await prisma.issue.deleteMany({ where: { id: { in: ids } } });

  for (const f of files) await deleteFile(f.storedPath);   // 없는 파일은 deleteFile 이 넘어간다
  return count;
}
