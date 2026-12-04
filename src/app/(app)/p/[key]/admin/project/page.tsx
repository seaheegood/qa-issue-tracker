
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";
import { AdminSection } from "@/components/admin/AdminSection";

import { ProjectForm } from "./ProjectForm";

export const metadata = { title: "프로젝트 설정 · IssueTracker" };


export default async function ProjectSettingsPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const lastSeq = await prisma.issue.findFirst({
    where: { projectId: project.id },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });

  return (
    <main className="admin">
      <AdminSection title="프로젝트" sub={<>식별자 <b className="mono">{project.key}</b> · 이슈 {(lastSeq?.seq ?? 0).toLocaleString()}건 · 다음 번호 {(project.issueSeq + 1).toLocaleString()}</>}
        info="이슈번호 약자는 화면에 그릴 때만 붙습니다 — 바꾸거나 지워도 기존 이슈는 그대로입니다. 식별자는 주소에 쓰여 바꾸지 않습니다.">
        <ProjectForm
          projectKey={project.key}
          name={project.name}
          issuePrefix={project.issuePrefix}
          lastSeq={lastSeq?.seq ?? 1}
        />
      </AdminSection>
    </main>
  );
}
