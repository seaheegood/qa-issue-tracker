import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { ATTACH_ZIP_MAX, attachmentSummary } from "@/lib/export-attachments";
import { buildWhere, parseFilter, type SearchParams } from "@/lib/issue-filter";
import { prisma } from "@/lib/prisma";
import { issueNo } from "@/lib/ui";

/**
 * 엑셀 창 오른쪽 목록 — 지금 필터의 이슈 중 **본문 첨부가 있는 것** (X-31 · X-32).
 * ★ 엑셀 내보내기와 **같은 `buildWhere()`** — 창이 보여 준 이슈와 파일에 들어가는 이슈가 같아야 한다.
 */
export async function GET(req: Request) {
  await requireUser();
  const url = new URL(req.url);
  const key = url.searchParams.get("p")?.toUpperCase() ?? "";
  const project = key ? await prisma.project.findUnique({ where: { key } }) : null;
  if (!project) return NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });

  const sp: SearchParams = Object.fromEntries(url.searchParams.entries());
  const items = await attachmentSummary(buildWhere(project.id, parseFilter(sp)));
  return NextResponse.json({
    max: ATTACH_ZIP_MAX,
    items: items.map((i) => ({ ...i, label: issueNo(project.issuePrefix, i.seq) })),
  }, { headers: { "Cache-Control": "no-store" } });
}
