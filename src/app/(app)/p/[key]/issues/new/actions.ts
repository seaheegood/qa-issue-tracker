"use server";

import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import type { DupHit } from "@/lib/dup-key";
import { createIssueOp } from "@/lib/ops/write";
import { prisma } from "@/lib/prisma";
import { pickFiles } from "@/lib/storage";


/**
 * 폼이 실어 보낸 프로젝트.
 *
 * ★ 서버 액션은 라우트의 `[key]` 를 못 본다. 폼마다 `projectKey` 를 숨겨 보낸다.
 * ★ **기본값을 두지 않는다.** `"SP"` 로 기본값을 두면 폼 하나를 빠뜨렸을 때
 *   **엉뚱한 프로젝트에 이슈가 생기고, 그건 아무도 못 알아챈다.**
 */
async function projectOf(fd: FormData) {
  const key = String(fd.get("projectKey") ?? "").toUpperCase();
  if (!key) return null;
  return prisma.project.findUnique({ where: { key } });
}

/**
 * 등록 실패 시 **적었던 값을 돌려준다.**
 *
 * ★ 이게 없으면 서버 검증에 걸릴 때마다 폼이 비워진다.
 *   React 19 는 `<form action={서버액션}>` 이 끝나면 폼을 초기화하는데,
 *   그동안 서버 오류가 `content` 하나뿐이었고 그건 브라우저 `required` 가 먼저 막아서
 *   이 경로를 탈 일이 없었다. 필수값을 9개로 늘리면서 드러났다.
 *
 *   길게 적은 재현 경로를 다시 치게 하면 아무도 이슈를 안 올린다 (P-3).
 */
export type NewIssueValues = {
  title: string; content: string; precondition: string; testPath: string; expected: string; foundVersion: string;
  screen: string; externalRef: string; repro: string;
  round: string; priority: string; environment: string; system: string; assignee: string;
  platforms: string[];
};

/**
 * ★ `dup` — 네 칸이 모두 같은 이슈가 있어 **등록하지 않았다** (2026-10-29 · FB-014 · `N-79`).
 *   화면이 그 이슈로 가는 링크를 그린다. `error` 에는 같은 내용의 문장이 들어 있다.
 */
export type NewIssueState = { error?: string; values?: NewIssueValues; dup?: DupHit };

export async function createIssue(_p: NewIssueState, fd: FormData): Promise<NewIssueState> {
  const user = await requireUser();

  /**
   * 필수값 9개 (요구사항서 02 · docs/05 §16.1).
   *
   * 화면에서도 `required` 로 막지만 **서버에서 한 번 더** 본다.
   * 화면만 믿으면 JS 를 끈 브라우저나 직접 POST 로 빈 값이 들어온다.
   *
   * 왜 강제하나: 지금까지 전부 자유 입력이라 "뒤에서 취합할 때 비는 칸을 채우러
   * 다시 물어보는" 일이 생겼다. 시트에는 상태 미입력만 58건 있었다.
   */
  // 오류로 돌려보낼 때 함께 실어 보낼 값. 어디서 걸리든 같은 것을 돌려준다.
  const keep = (): NewIssueValues => ({
    title: String(fd.get("title") ?? ""),
    content: String(fd.get("content") ?? ""),
    precondition: String(fd.get("precondition") ?? ""),
    testPath: String(fd.get("testPath") ?? ""),
    expected: String(fd.get("expected") ?? ""),
    foundVersion: String(fd.get("foundVersion") ?? ""),
    screen: String(fd.get("screen") ?? ""),
    externalRef: String(fd.get("externalRef") ?? ""),
    repro: String(fd.get("repro") ?? ""),
    round: String(fd.get("round") ?? ""),
    priority: String(fd.get("priority") ?? ""),
    environment: String(fd.get("environment") ?? ""),
    system: String(fd.get("system") ?? ""),
    assignee: String(fd.get("assignee") ?? ""),
    platforms: fd.getAll("platform").map(String),
  });
  const fail = (error: string): NewIssueState => ({ error, values: keep() });

  const project = await projectOf(fd);
  if (!project) return fail("프로젝트를 찾을 수 없습니다.");

  // 파일은 이슈를 만들기 **전에** 검사한다 — 이슈를 만들고 나서 파일이 거부되면 반쪽짜리 이슈가 남는다
  const picked = pickFiles(fd);
  if ("error" in picked) return fail(picked.error ?? "첨부를 확인하세요.");

  /**
   * ★★ 규칙은 `createIssueOp`(`src/lib/ops/write.ts`) 한 벌 — Claude(MCP)도 같은 함수로 등록한다 (2026-11-17 · `MC-21`).
   *   필수 8칸 · 끈 값 거부(A-70) · 중복 차단(N-78) · 채번 · 구독/알림 · 첨부 · 지라 자동 전송(J-36) 이 전부 거기 있다.
   *   여기는 폼을 읽고, 실패하면 **적었던 값을 돌려주고**(A-121), 성공하면 상세로 보낸다.
   */
  const assigneeRaw = String(fd.get("assignee") ?? "");
  const r = await createIssueOp({ id: user.id, role: user.role }, project, {
    title: fd.get("title"), content: fd.get("content"), precondition: fd.get("precondition"),
    testPath: fd.get("testPath"), expected: fd.get("expected"), foundVersion: fd.get("foundVersion"),
    screen: fd.get("screen"), externalRef: fd.get("externalRef"), repro: fd.get("repro"),
    priority: String(fd.get("priority") ?? ""), environment: String(fd.get("environment") ?? ""),
    system: String(fd.get("system") ?? ""), round: String(fd.get("round") ?? ""),
    platforms: fd.getAll("platform").map(String).filter(Boolean),
    assigneeId: assigneeRaw ? Number(assigneeRaw) : null,
  }, picked.files);
  if (!r.ok) return r.dup ? { error: r.error, values: keep(), dup: r.dup } : fail(r.error);
  const created = r;
  const jiraNote = r.jira;

  // 사이드탭에서 등록했으면 보던 목록의 그 이슈 패널로 (N-01-8) — 그 프로젝트 목록 주소만 받는다
  const back = String(fd.get("back") ?? "");
  if (back.startsWith(`/p/${project.key}/issues`) && !back.startsWith("//")) {
    const u = new URL(back, "http://x");
    u.searchParams.delete("new"); u.searchParams.delete("ntpl");
    u.searchParams.set("peek", String(created.seq));
    if (jiraNote) u.searchParams.set("jira", jiraNote.slice(0, 400));
    redirect(`${u.pathname}?${u.searchParams}`);
  }
  redirect(`/p/${project.key}/issues/${created.seq}${jiraNote ? `?jira=${encodeURIComponent(jiraNote.slice(0, 400))}` : ""}`);
}
