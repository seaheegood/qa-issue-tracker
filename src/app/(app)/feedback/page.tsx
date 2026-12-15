import Link from "@/components/Link";

import { PageHeader } from "@/components/PageHeader";
import { Shell } from "@/components/Shell";
import { requireUser } from "@/lib/auth";
import { kindLabel, safeInternalPath, statusLabel } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { contextProjectKey } from "@/lib/project";
import { formatFull } from "@/lib/ui";

import { FeedbackForm } from "./FeedbackForm";

export const metadata = { title: "의견 보내기 · IssueTracker" };

/**
 * 의견 보내기 (`docs/11` 2-2 · `F-01`~ · 2026-12-03 정리 `F-10` · `F-12`).
 * 가운데 한 칸 + 종류(선택) · 아래에 **내가 보낸 의견과 처리 상태** — 보내고 나서 어떻게 됐는지 알 수 있게.
 */
export default async function FeedbackPage({ searchParams }: {
  searchParams: Promise<{ from?: string; page?: string; sent?: string; back?: string }>;
}) {
  const sp = await searchParams;
  const me = await requireUser("/feedback");
  const key = await contextProjectKey(sp.from);
  const page = safeInternalPath(sp.page);
  const back = safeInternalPath(sp.back);
  const mine = await prisma.feedback.findMany({
    where: { userId: me.id }, orderBy: { id: "desc" }, take: 30,
    select: { id: true, body: true, kind: true, status: true, page: true, createdAt: true },
  });

  return (
    <Shell projectKey={key}>
      <PageHeader title="의견 보내기" />
      <main className="fbp">
        <h2>의견 보내기</h2>
        <p className="fbp-sub">불편한 점, 있었으면 하는 것 — 한 줄이어도 괜찮습니다.</p>
        {sp.sent === "1" && (
          <p className="fbp-ok" role="status">
            ✓ 보냈습니다. 고맙습니다.
            {back && <> · <Link href={back}>보던 화면으로</Link></>}
          </p>
        )}
        <FeedbackForm page={page} from={key} />

        {mine.length > 0 && (
          <section className="fbp-mine">
            <h3>내가 보낸 의견 <span>{mine.length}</span></h3>
            <ul>
              {mine.map((f) => (
                <li key={f.id}>
                  <div className="fbp-meta">
                    <span className={`fb-st st-${f.status}`}>{statusLabel(f.status)}</span>
                    {kindLabel(f.kind) && <span className="fb-kind">{kindLabel(f.kind)}</span>}
                    <span>{formatFull(f.createdAt)}</span>
                  </div>
                  <p>{f.body}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </Shell>
  );
}
