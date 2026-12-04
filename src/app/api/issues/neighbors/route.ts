import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import type { SearchParams } from "@/lib/issue-filter";
import { neighborsOf } from "@/lib/issue-order";
import { prisma } from "@/lib/prisma";

/**
 * 전체 화면 상세의 «이전/다음» (2026-11-17 · 앱 의견 · `D-131`).
 *
 *     GET /api/issues/neighbors?p=WEB&seq=12&list=status%3Dall%26sort%3Dupdated
 *
 * ★ `list` 는 **보던 목록의 쿼리** 그대로다 — 목록이 `sessionStorage` 에 적어 둔 것(`ListMemo`).
 *   줄 링크에 싣지 않는 이유는 `I-74` (주소는 언제나 `/p/{키}/issues/{번호}`).
 * ★ 사이드 패널은 이 라우트를 안 쓴다 — 목록 페이지가 서버에서 바로 계산한다.
 */
export async function GET(req: Request) {
  await requireUser();
  const url = new URL(req.url);
  const key = url.searchParams.get("p")?.toUpperCase() ?? "";
  const seq = Number(url.searchParams.get("seq"));
  const project = key ? await prisma.project.findUnique({ where: { key }, select: { id: true } }) : null;
  if (!project || !Number.isInteger(seq) || seq < 1) {
    return NextResponse.json({ error: "잘못된 요청입니다" }, { status: 400 });
  }
  const sp: SearchParams = Object.fromEntries(new URLSearchParams(url.searchParams.get("list") ?? "").entries());
  return NextResponse.json(await neighborsOf(project.id, seq, sp));
}
