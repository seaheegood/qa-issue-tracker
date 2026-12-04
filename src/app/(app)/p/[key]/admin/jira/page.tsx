import { ProjectField } from "@/components/ProjectField";
import { ourBaseUrl, parsePriorityMap, siteKey } from "@/lib/jira";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project";
import { hasSecretKey } from "@/lib/secret";

import { toggleJiraActive } from "../actions";
import { JiraForm } from "./JiraForm";

export const metadata = { title: "지라 연동 설정 · IssueTracker" };

/**
 * 설정 — 지라 연동 (`J-01`~`J-12` · 2026-10-19 개정 `J-32`~`J-36`).
 *
 * ★ **한 방향뿐이다** — 우리 이슈를 지라 티켓으로 **보낸다.** 받아오기는 만들지 않았다 (`docs/21` ❷).
 * ★ 2026-10-19 — **토큰은 사람마다** 내 계정에서 넣는다. 이 화면은 누가 연결했는지만 말한다.
 */
export default async function JiraSettingsPage({ params }: { params: Promise<{ key: string }> }) {
  const project = await requireProject(params);

  const [setting, priorities, sentCount, creds] = await Promise.all([
    prisma.jiraSetting.findUnique({ where: { projectId: project.id } }),
    prisma.priority.findMany({
      where: { projectId: project.id },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, name: true, isActive: true },
    }),
    prisma.issue.count({ where: { projectId: project.id, jiraKey: { not: null } } }),
    prisma.userJiraCredential.findMany({
      where: { user: { isActive: true } },
      select: { siteUrl: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);

  const linked = setting ? creds.filter((c) => siteKey(c.siteUrl) === siteKey(setting.baseUrl)) : [];
  const baseUrl = ourBaseUrl();
  const keyOk = hasSecretKey();

  return (
    <main className="admin">
      <section className="adm">
        <header className="adm-head">
          <h2>지라 연동</h2>
          <span className="adm-info" title="방향은 하나입니다 — 지라에서 고친 내용은 돌아오지 않습니다. 한 번 보낸 이슈는 다시 보내지 않습니다.">i</span>
        </header>
        <p className="adm-sub">켜져 있으면 등록할 때 작성자의 지라 계정으로 아래 에픽에 티켓이 만들어집니다 · 지금까지 보낸 이슈 {sentCount.toLocaleString()}건</p>

        <div className="jira-state">
          <span className={`jira-dot${setting?.isActive ? " on" : ""}`} />
          <b>{setting?.isActive ? "켜져 있습니다" : "꺼져 있습니다"}</b>
          <span className="admin-hint">{setting ? (setting.isActive ? "" : "설정은 저장돼 있고 보내기만 멈춰 있습니다") : "아래를 채워 저장하면 켤 수 있습니다"}</span>
          {setting && (
            <form action={toggleJiraActive}>
              <ProjectField />
              <button type="submit" className="btn-ghost">{setting.isActive ? "끄기" : "켜기"}</button>
            </form>
          )}
        </div>
        <div className="jira-state">
          <span className={`jira-dot${linked.length ? " on" : ""}`} />
          <b>지라를 연결한 사람 {linked.length}명</b>
          <span className="admin-hint" title="각자 내 계정 › 지라 연결 에서 API 토큰을 넣습니다. 연결 안 한 사람이 등록한 이슈는 자동으로 보내지 않습니다.">
            {linked.length ? linked.map((c) => c.user.name).join(" · ") : "각자 내 계정 › 지라 연결에서 토큰을 넣습니다"}
          </span>
        </div>
        {!keyOk && (
          <p className="login-error">서버에 토큰을 잠글 열쇠(IT_SECRET_KEY)가 없어 아무도 연결할 수 없습니다 — 서버 폴더에서 <code>npm run secret-key</code> 후 서버를 다시 띄우세요.</p>
        )}
      </section>

      <section className="adm">
        <header className="adm-head">
          <h2>어디로 보내나</h2>
          <span className="adm-info" title="이슈 타입 · 커스텀 필드는 이름이 아니라 ID 입니다. 지라 프로젝트마다 다르니 붙일 때마다 확인하세요.">i</span>
        </header>
        <JiraForm
          setting={setting && {
            baseUrl: setting.baseUrl,
            jiraProjectKey: setting.jiraProjectKey,
            issueTypeId: setting.issueTypeId,
            labels: setting.labels,
            categoryFieldId: setting.categoryFieldId,
            categoryValue: setting.categoryValue,
            defaultParentKey: setting.defaultParentKey,
            startDateFieldId: setting.startDateFieldId,
            endDateFieldId: setting.endDateFieldId,
          }}
          priorities={priorities}
          priorityMap={Object.fromEntries(parsePriorityMap(setting?.priorityMap))}
        />
      </section>

      <details className="adm-more">
        <summary>지라에 어떻게 적히나</summary>
        <p className="adm-sub">제목은 이슈 제목 그대로 · 보고자는 보낸 사람 · 담당자는 이슈의 담당자 · 기한은 발생일</p>
        <pre className="cmd">
{`1. 테스트 환경 :
   ◦ 테스트 서버/버전(일자) : {검출 버전} · {환경} ({발생일})
   ◦ 플랫폼 : {플랫폼}
2. Precondition :        ← Precondition 칸
3. Test Action :         ← Test Action 칸
4. 문제 현상 :
5. 기대 결과 :
6. 발생빈도 : {재현율}%

IssueTracker ${project.issuePrefix ? `${project.issuePrefix}-123` : "123"} · 등록 {작성자}`}
        </pre>
        <p className="adm-sub">마지막 줄 번호는 {baseUrl ? <>우리 이슈로 가는 링크입니다 (<code>{baseUrl}</code>)</> : <>서버에 <code>IT_BASE_URL</code> 이 없어 번호만 적힙니다</>}</p>
      </details>
    </main>
  );
}
