import Link from "@/components/Link";

import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/auth";
import { requireProject } from "@/lib/project";

import { ImportWizard } from "./ImportWizard";

export const metadata = { title: "새로 등록 · 이슈 대량등록 · IssueTracker" };

/**
 * 이슈 대량등록 ① — 엑셀 올리기 (FR-907 · `docs/피드백` FB-009).
 *
 * ★ 이 화면이 필요한 이유는 **고객사 엑셀의 열이 우리와 다르기 때문**이다.
 *   열을 코드에 박으면 고객사가 늘 때마다 코드를 고쳐야 한다 —
 *   이 프로젝트가 상태·우선순위를 테이블로 둔 것과 같은 판단이다
 *   (*"상태는 코드가 아니라 데이터다"*).
 */
export default async function NewImportPage({ params }: { params: Promise<{ key: string }> }) {
  await requireUser();
  const project = await requireProject(params);

  return (
    <>
      <PageHeader title="이슈 대량등록" sub="새로 등록" />
      <main className="admin">
        <section className="admin-sec">
          <p className="backlink">
            <Link href={`/p/${project.key}/imports`}>← 이슈 대량등록</Link>
          </p>
          <div className="imp-head">
            <h2>새로 등록</h2>
            <a className="btn-ghost imp-btn" href={`/api/imports/template?p=${project.key}`}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" /></svg>
              템플릿 다운로드
            </a>
          </div>
          <ImportWizard projectKey={project.key} />
        </section>
      </main>
    </>
  );
}
