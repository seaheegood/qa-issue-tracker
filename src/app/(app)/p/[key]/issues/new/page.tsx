import { screenTitle } from "@/lib/page-title";
import { requireProject } from "@/lib/project";

import { NewIssueBody } from "./NewIssueBody";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  return { title: screenTitle("새 이슈", decodeURIComponent((await params).key)) };   // C-74
}

export default async function NewIssuePage({
  params, searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const templateId = Number(Array.isArray(sp.template) ? sp.template[0] : sp.template) || 0;
  const project = await requireProject(params);
  return <NewIssueBody project={project} templateId={templateId} />;
}

