"use server";

/**
 * 지라로 보내는 서버 액션 (`J-13`~`J-24`).
 *
 * ★ 왜 `actions.ts` 에 안 붙였나. 지라는 **없어도 이 앱이 완전히 돈다** —
 *   연동을 걷어내는 날 이 파일과 `lib/jira*.ts`, 설정 탭 하나만 지우면 된다.
 *   기능(IA) 축을 지울 때 **여섯 표와 스크립트 넷이 여기저기 박혀 있어** 하루가 걸렸다.
 *
 * ★ `redirect()` 로 끝내지 않는다 — 사이드 패널에서 눌러도 목록이 사라지지 않게
 *   (`actions.ts` 머리 주석과 같은 규칙).
 */

import { requireUser } from "@/lib/auth";
import { sendIssueToJira } from "@/lib/jira-send";
import { setJiraKeyOp } from "@/lib/ops/extra";
import { projectFromForm } from "@/lib/project";
import { revalidateIssue } from "@/lib/revalidate";

export type JiraState = {
  error?: string;
  ok?: string;
  /** 토큰이 없을 때 **보냈을 내용**. 화면이 그대로 펼쳐 보여준다 (`J-24`) */
  preview?: string;
};

/**
 * 지라로 보낸다 — **지금 누른 사람의 토큰으로** (2026-10-19 · `J-33`). 실제 일은 `sendIssueToJira` 가 한다
 * (등록 직후 자동 전송과 같은 함수 · `J-36`).
 * ★ 토큰이 없으면 보내지 않고 보낼 내용을 돌려준다 — 고장이 아니라 미리보기다.
 */
export async function sendToJira(_p: JiraState, fd: FormData): Promise<JiraState> {
  const me = await requireUser();
  const project = await projectFromForm(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  const seq = Number(fd.get("seq"));
  if (!Number.isInteger(seq)) return { error: "이슈 번호가 올바르지 않습니다." };

  const res = await sendIssueToJira(project, seq, { id: me.id, role: me.role });
  if (!res.ok) return { error: res.error, preview: res.preview };
  revalidateIssue(project.key, seq);
  return { ok: `${res.key} 로 넘어갔습니다.${res.note ? ` ${res.note}` : ""}` };
}

/**
 * 지라 키를 **손으로 적어 둔다** (0단계 · `J-23`).
 *
 * ★ 이미 지라에 있는 건은 **보내는 게 아니라 잇는 것**이다. API·토큰이 필요 없다.
 * ★ 비우면 연결을 끊는다 — 오타를 고칠 길이 있어야 한다. 이력에 남는다.
 * ⚠️ `jiraSentAt` 은 **건드리지 않는다.** «보낸 것» 과 «적어 둔 것» 을 구분하는 유일한 표시다.
 */
export async function setJiraKey(_p: JiraState, fd: FormData): Promise<JiraState> {
  const me = await requireUser();
  const project = await projectFromForm(fd);
  if (!project) return { error: "프로젝트를 찾을 수 없습니다." };
  const seq = Number(fd.get("seq"));
  if (!Number.isInteger(seq)) return { error: "이슈 번호가 올바르지 않습니다." };
  // ★ 규칙(키 모양 · 보낸 티켓은 못 바꿈 J-30 · 이력)은 `setJiraKeyOp` 한 벌 — Claude(MCP)도 같은 함수다 (MC-42)
  const r = await setJiraKeyOp({ id: me.id, role: me.role }, project, seq, String(fd.get("jiraKey") ?? ""));
  return r.ok ? { ok: r.message } : { error: r.error };
}
