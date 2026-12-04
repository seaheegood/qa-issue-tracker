import "server-only";

import { historyRow } from "@/lib/history";
import {
  buildPayload, createJiraIssue, jiraAuthFor, ourBaseUrl, siteKey, type JiraConfig, type JiraSource,
} from "@/lib/jira";
import { prisma } from "@/lib/prisma";
import { issueNo } from "@/lib/ui";

/**
 * 이슈 하나를 지라로 보낸다 — **버튼(상세)과 등록 직후 자동 전송이 같은 함수**를 쓴다 (2026-10-19 · `J-36`).
 *
 * ★★ **두 번 만들지 않는다** (`J-16` 정정). 예전엔 «키가 있나» 를 잠금 없이 읽고 보냈다 —
 *   둘이 동시에 누르면 지라에 티켓이 둘 생기고 뒤 키가 앞 키를 덮었다. 이제 **이슈 행을 잠근 채**
 *   키 확인 → 지라 전송 → 키 저장을 한 트랜잭션에서 한다. 뒤에 온 쪽은 잠금이 풀린 뒤 키를 보고 멈춘다.
 *   (지라 응답을 기다리는 동안 DB 연결 하나를 잡고 있다 — 길어야 15초 · 7명 규모에서 문제없다)
 * ⚠️ 지라는 만들었는데 우리 저장이 실패하면 — 그 사실과 키를 그대로 돌려준다. 사람이 손으로 적어 둔다.
 */

export type SendOutcome =
  | { ok: true; key: string; note?: string }
  | { ok: false; error: string; preview?: string };

type Me = { id: number; role: Parameters<typeof historyRow>[4]["role"] };

export async function loadForJira(projectId: number, seq: number) {
  return prisma.issue.findUnique({
    where: { projectId_seq: { projectId, seq } },
    include: {
      environment: { select: { name: true } },
      platforms: { include: { platform: { select: { name: true } } } },
      reporter: { select: { name: true } },
      assignee: { select: { name: true, jiraCredential: { select: { accountId: true, siteUrl: true } } } },
    },
  });
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadForJira>>>;

export function toSource(issue: Loaded, prefix: string | null, cfg: JiraConfig): JiraSource {
  const cred = issue.assignee?.jiraCredential;
  return {
    seq: issue.seq,
    no: issueNo(prefix, issue.seq),
    title: issue.title,
    content: issue.content,
    precondition: issue.precondition,
    testPath: issue.testPath,
    expected: issue.expected,
    priorityId: issue.priorityId,
    environmentName: issue.environment.name,
    platformNames: issue.platforms.map((p) => p.platform.name),
    reproPct: issue.reproPct,
    foundVersion: issue.foundVersion,
    reporterName: issue.reporter.name,
    reportedAt: issue.reportedAt,
    // 담당자가 **같은 지라 사이트**를 연결했을 때만 (J-35)
    assigneeAccountId: cred && siteKey(cred.siteUrl) === siteKey(cfg.baseUrl) ? cred.accountId : null,
  };
}

/** 담당자가 있는데 지라에 못 넣은 이유 — 화면에 한 줄로 */
function assigneeNote(issue: Loaded, src: JiraSource) {
  if (!issue.assignee || src.assigneeAccountId) return undefined;
  return `담당자 ${issue.assignee.name} 님은 지라를 연결하지 않아 지라 담당자는 비워 두었습니다.`;
}

export async function sendIssueToJira(
  project: { id: number; key: string; issuePrefix: string | null },
  seq: number,
  me: Me,
): Promise<SendOutcome> {
  const cfg = await prisma.jiraSetting.findUnique({ where: { projectId: project.id } });
  if (!cfg) return { ok: false, error: "지라 설정이 없습니다. 프로젝트 설정 › 지라 연동에서 먼저 채우세요." };
  if (!cfg.isActive) return { ok: false, error: "지라 연동이 꺼져 있습니다." };

  const issue = await loadForJira(project.id, seq);
  if (!issue) return { ok: false, error: "이슈를 찾을 수 없습니다." };
  if (issue.jiraKey) return { ok: false, error: `이미 ${issue.jiraKey} 로 넘어간 이슈입니다. 다시 보내지 않습니다.` };

  const src = toSource(issue, project.issuePrefix, cfg);
  const base = ourBaseUrl();
  const payload = buildPayload(src, cfg, { ourUrl: base ? `${base}/p/${project.key}/issues/${seq}` : null });

  // 토큰이 없으면 **보내지 않고 보낼 내용을 보여준다** (J-24 — 미리보기도 같은 함수)
  const auth = await jiraAuthFor(me.id, cfg.baseUrl);
  if ("problem" in auth) return { ok: false, error: auth.problem, preview: JSON.stringify(payload, null, 2) };

  let created: string | null = null;
  try {
    const out = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ jira_key: string | null }[]>`
        SELECT jira_key FROM issues WHERE id = ${issue.id} FOR UPDATE`;
      if (rows[0]?.jira_key) return { ok: false as const, error: `이미 ${rows[0].jira_key} 로 넘어간 이슈입니다. 다시 보내지 않습니다.` };
      const res = await createJiraIssue(payload, cfg, auth);
      if (!res.ok) return { ok: false as const, error: `지라가 거부했습니다 — ${res.message}` };
      created = res.key;
      await tx.issue.update({ where: { id: issue.id }, data: { jiraKey: res.key, jiraSentAt: new Date(), jiraSentById: me.id } });
      await tx.issueHistory.createMany({ data: [historyRow(issue.id, "jira", null, res.key, me)] });
      return { ok: true as const, key: res.key };
    }, { maxWait: 10_000, timeout: 30_000 });
    return out.ok ? { ...out, note: assigneeNote(issue, src) } : out;
  } catch (e) {
    if (created) {
      return { ok: false, error: `지라 티켓 ${created} 는 만들어졌지만 여기 저장하지 못했습니다 (${e instanceof Error ? e.message.slice(0, 120) : e}). 아래 «이미 지라에 있습니다» 에 ${created} 를 적어 두세요.` };
    }
    throw e;
  }
}
