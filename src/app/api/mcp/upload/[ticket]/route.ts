import { prisma } from "@/lib/prisma";
import { uploadAttachmentsOp } from "@/lib/ops/extra";
import { saveFile } from "@/lib/storage";
import { typeOf } from "@/lib/file-types";
import { issueNo } from "@/lib/ui";
import { takeTicket } from "@/lib/upload-ticket";

/**
 * Claude(MCP)가 받은 1회용 주소로 파일을 보낸다 — `POST /api/mcp/upload/<표>` (2026-11-18 · `MC-46`).
 *
 *     curl -sS -F "file=@/Users/<나>/Desktop/screen.png" http://<서버>/api/mcp/upload/<표>
 *
 * ★ 쿠키 · 토큰이 없다 — **표가 곧 허락**이다(10분 · 한 번 · 그 사람 · 그 이슈 · `src/lib/upload-ticket.ts`).
 *   `proxy.ts` 는 `/api/mcp/…` 를 통과시키고, 문은 여기서 지킨다.
 * ★ 형식 · 크기(10MB) · 첨부 행 · 이력은 웹과 같은 함수(`uploadAttachmentsOp`). 이력에는 «Claude 로».
 * ★ 답은 사람이(그리고 Claude 가) 읽는 **한 줄 글자** — curl 출력이 곧 결과다.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const text = (msg: string, status = 200) =>
  new Response(msg + "\n", { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function POST(req: Request, { params }: { params: Promise<{ ticket: string }> }) {
  const t = takeTicket((await params).ticket);
  if (!t) return text("업로드 주소가 없거나 지났습니다(10분 · 한 번만). attach_file 로 다시 받으세요.", 410);

  const user = await prisma.user.findFirst({
    where: { id: t.userId, isActive: true },
    select: { id: true, team: { select: { role: true } } },
  });
  if (!user) return text("계정을 쓸 수 없습니다.", 403);

  let form: FormData;
  try { form = await req.formData(); } catch { return text("파일을 multipart 로 보내세요 — curl -F \"file=@경로\"", 400); }
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return text("파일이 비었습니다 — curl -F \"file=@경로\" 의 경로를 확인하세요.", 400);

  const r = await uploadAttachmentsOp(
    { id: user.id, role: user.team?.role ?? null, via: "mcp" },
    { id: t.projectId, key: t.projectKey }, t.seq,
    files.map((f) => {
      const type = typeOf(f.name, f.type);
      return { name: f.name, type, size: f.size, store: (k: string) => saveFile(k, new File([f], f.name, { type })) };
    }),
    undefined, t.commentId ?? null,
  );
  if (!r.ok) return text(r.error, 400);
  const project = await prisma.project.findUnique({ where: { id: t.projectId }, select: { issuePrefix: true } });
  const where = t.commentId ? `${issueNo(project?.issuePrefix ?? null, t.seq)} 의 코멘트(#${t.commentId})` : issueNo(project?.issuePrefix ?? null, t.seq);
  return text(`OK — ${where} 에 첨부했습니다: ${r.names.join(", ")}`);
}
