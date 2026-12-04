"use client";

import { useActionState } from "react";

import { ProjectField } from "@/components/ProjectField";
import { JIRA_PRIORITIES } from "@/lib/jira-const";

import { saveJiraSettings, type AdminState } from "../actions";
import { useKeepOnError } from "@/components/useKeepOnError";

type Setting = {
  baseUrl: string;
  jiraProjectKey: string;
  issueTypeId: string;
  labels: string | null;
  categoryFieldId: string | null;
  categoryValue: string | null;
  defaultParentKey: string | null;
  startDateFieldId: string | null;
  endDateFieldId: string | null;
};

/**
 * 지라 설정 폼 (`J-02`~`J-09`).
 *
 * ⚠️ **토큰 칸이 없다.** 토큰은 사람마다 **내 계정 › 지라 연결** 에서 넣는다 (2026-10-19 · `J-33`) — 보낸 사람이 지라 보고자가 된다.
 */
export function JiraForm({
  setting, priorities, priorityMap,
}: {
  setting: Setting | null;
  priorities: { id: number; name: string; isActive: boolean }[];
  priorityMap: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<AdminState, FormData>(saveJiraSettings, {});
  const keepOnError = useKeepOnError(state);   // 거절돼도 쓰던 값이 남는다 (C-66)

  return (
    <form onSubmit={keepOnError} action={action} className="team-new">
      <ProjectField />

      <div className="row-fields">
        <label className="field grow">
          <span>지라 주소</span>
          <input
            name="baseUrl" defaultValue={setting?.baseUrl ?? ""}
            placeholder="https://회사이름.atlassian.net" required suppressHydrationWarning
          />
        </label>
        <label className="field">
          <span>지라 프로젝트 키</span>
          <input
            name="jiraProjectKey" defaultValue={setting?.jiraProjectKey ?? ""}
            placeholder="PROJ" maxLength={20} required suppressHydrationWarning
          />
        </label>
        <label className="field">
          <span>이슈 타입 ID</span>
          <input
            name="issueTypeId" defaultValue={setting?.issueTypeId ?? ""}
            placeholder="10355" maxLength={20} required suppressHydrationWarning
          />
        </label>
      </div>

      <div className="row-fields">
        <label className="field">
          <span>라벨 (쉼표로 여럿)</span>
          <input
            name="labels" defaultValue={setting?.labels ?? ""}
            placeholder="이슈" maxLength={200} suppressHydrationWarning
          />
        </label>
        <label className="field">
          <span>에픽 — 이 아래에 티켓을 만듭니다</span>
          <input
            name="defaultParentKey" defaultValue={setting?.defaultParentKey ?? ""}
            placeholder="PROJ-123" maxLength={30} suppressHydrationWarning
          />
        </label>
      </div>

      <div className="row-fields">
        <label className="field">
          <span>커스텀 필드 ID</span>
          <input
            name="categoryFieldId" defaultValue={setting?.categoryFieldId ?? ""}
            placeholder="customfield_10100" maxLength={40} suppressHydrationWarning
          />
        </label>
        <label className="field">
          <span>그 필드에 넣을 값</span>
          <input
            name="categoryValue" defaultValue={setting?.categoryValue ?? ""}
            placeholder="QA" maxLength={100} suppressHydrationWarning
          />
        </label>
      </div>
      <p className="adm-hintline">단일 선택 필드 하나(예: Category) — 둘 다 적거나 둘 다 비우세요</p>

      <div className="row-fields">
        <label className="field">
          <span>«시작 날짜» 필드 ID</span>
          <input
            name="startDateFieldId" defaultValue={setting?.startDateFieldId ?? ""}
            placeholder="customfield_10015" maxLength={40} suppressHydrationWarning
          />
        </label>
        <label className="field">
          <span>«End date» 필드 ID</span>
          <input
            name="endDateFieldId" defaultValue={setting?.endDateFieldId ?? ""}
            placeholder="customfield_10050" maxLength={40} suppressHydrationWarning
          />
        </label>
      </div>
      <p className="adm-hintline">기한 · 시작 날짜 · End date 에 발생일이 들어갑니다 · 비우면 그 칸은 안 보냅니다</p>

      <div className="jira-pri">
        <span className="field-label">우선순위 짝짓기</span>
        <p className="adm-hintline">비워 두면 우선순위를 보내지 않습니다(지라 기본값)</p>
        <div className="jira-pri-rows">
          {priorities.map((p) => (
            <label key={p.id} className="field">
              <span>{p.name}{p.isActive ? "" : " (안 씀)"}</span>
              <select
                name={`jiraPri_${p.id}`}
                defaultValue={priorityMap[String(p.id)] ?? ""}
                suppressHydrationWarning
              >
                <option value="">— 안 보냄</option>
                {JIRA_PRIORITIES.map((j) => (
                  <option key={j} value={j}>{j}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      {state.error && <p className="login-error">{state.error}</p>}
      {state.ok && <p className="ok-msg">{state.ok}</p>}

      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
