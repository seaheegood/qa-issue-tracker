import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { dupKeyOf, findDuplicate } from "@/lib/dup-key";
import { prisma } from "@/lib/prisma";
import { findSimilar } from "@/lib/similar";

/**
 * 등록 화면의 «비슷한 이슈» · «이미 있는 이슈» (2026-10-29 · FB-014 · `N-81` · `docs/29` v2).
 *
 * ★ **POST 다** (GET 이 아니라). 네 칸(최대 7,200자)을 실어 보내야 해서 주소에 넣으면 길이 한도에 걸린다.
 *   읽기만 하고 아무것도 바꾸지 않는다.
 * ★ `getCurrentUser` + 401 — 세션이 끊겼을 때 리다이렉트 HTML 을 `fetch` 가 JSON 으로 읽다 깨지지 않게
 *   (`/api/notifications/unread` 와 같은 이유).
 * ★ 여기서 «이미 있다» 고 해도 **판정은 등록 액션이 다시 한다** — 이 응답은 누르기 전의 1차 경고일 뿐이다 (`N-80`).
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const s = (k: string, max: number) => (typeof body?.[k] === "string" ? (body[k] as string).slice(0, max) : "");
  const key = s("p", 20).toUpperCase();
  const title = s("title", 200);
  const precondition = s("precondition", 2000);
  const testPath = s("testPath", 2000);
  const expected = s("expected", 3000);

  const project = key ? await prisma.project.findUnique({ where: { key }, select: { id: true } }) : null;
  if (!project) return NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });

  // ★ 완전 일치는 **필수 셋(제목 · Test Action · 기대 결과)이 다 적혔을 때만** 본다.
  //   쓰는 도중의 반쪽 글로 지문을 만들면 우연히 빈 칸끼리 같아 «이미 있다» 가 번쩍인다
  const ready = title.trim() && testPath.trim() && expected.trim();
  const [items, exact] = await Promise.all([
    findSimilar(project.id, { title, testPath }),
    ready ? findDuplicate(prisma, project.id, dupKeyOf({ title, precondition, testPath, expected })) : null,
  ]);

  // 완전 일치가 후보 5건 밖이면 맨 위에 끼워 넣는다 — 빨간 박스가 가리키는 이슈가 목록에 없으면 이상하다
  if (exact && !items.some((i) => i.seq === exact.seq)) {
    items.unshift({ ...exact, score: 1 });
    items.splice(5);
  }

  return NextResponse.json({ items, exact });
}
