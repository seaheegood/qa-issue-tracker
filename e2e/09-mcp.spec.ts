/**
 * 9단계 — Claude(MCP) 통신구 (`docs/11` 15절 · 2026-11-17).
 *
 * 화면에서 토큰을 만들고(`MC-03`), **쿠키 없는** 요청으로 `/api/mcp` 에 JSON-RPC 를 보낸다.
 * ★ 결과를 **웹 화면과 견준다** — 같은 조건이면 같은 건수 · 같은 제목이어야 한다(`MC-11`).
 * ★ 토큰 원문은 이 테스트 안에서만 쓴다 — 출력하지 않는다.
 */
import { expect, request, test, type APIRequestContext } from "@playwright/test";

import mariadb from "mariadb";

import { poolConfig } from "../src/lib/db-url";
import { e2eDatabaseUrl } from "./db";
import { loginAs, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

const BASE = `http://localhost:${process.env.IT_E2E_PORT || 3002}`;
let token = "";
let api: APIRequestContext;

/** JSON-RPC 한 번 — 응답 본문(JSON)을 돌려준다 */
async function rpc(method: string, params: object = {}, auth = token) {
  const res = await api.post("/api/mcp", {
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    data: { jsonrpc: "2.0", id: Math.floor(Math.random() * 1e6), method, params },
  });
  return { status: res.status(), body: await res.json().catch(() => null) };
}
async function call(name: string, args: object) {
  const { body } = await rpc("tools/call", { name, arguments: args });
  const r = body.result;
  return { isError: !!r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
}

test.beforeAll(async () => { api = await request.newContext({ baseURL: BASE }); });
test.afterAll(async () => { await api.dispose(); });

test("MC-02 · 토큰이 없으면 JSON 401 — 로그인 화면으로 돌리지 않는다 · 옆 경로는 열리지 않는다", async () => {
  const none = await rpc("tools/list", {}, "");
  expect(none.status).toBe(401);
  expect(none.body.error).toContain("토큰");
  expect((await rpc("tools/list", {}, "itk_wrong")).status).toBe(401);
  // `startsWith` 로 열던 시절의 구멍 — `/api/mcpx` 는 여전히 로그인이 필요하다
  const res = await api.get("/api/mcpx", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toContain("/login");
});

test("MC-03 · 내 계정에서 토큰을 만들면 등록 명령이 한 번 보이고, 목록에는 끝 4자리만", async ({ page }) => {
  await loginAs(page, QA.loginId);
  await page.goto("/account");
  await expect(page.locator("#mcp .acc-pill")).toHaveText("연결 안 됨");                // MC-03-2 — 아직 안 불렀다
  await page.locator("#mcp .mcp-token input[name=name]").fill("E2E 맥북");
  await page.getByRole("button", { name: "토큰 만들기" }).click();
  const cmd = await page.getByTestId("mcp-cmd").innerText();
  expect(cmd).toContain("claude mcp add -s user --transport http issuetracker");   // MC-03-1 — 모든 폴더에서
  expect(cmd).toContain("/api/mcp");
  token = /Bearer (itk_[A-Za-z0-9_-]+)/.exec(cmd)![1];
  await expect(page.getByTestId("mcp-list")).toContainText("E2E 맥북");
  await expect(page.getByTestId("mcp-list")).toContainText(`…${token.slice(-4)}`);
  // 다시 열면 원문은 없다
  await page.reload();
  await expect(page.getByTestId("mcp-cmd")).toHaveCount(0);
});

test("MC-10 · initialize → tools/list — 읽기 넷 · 등록/수정 셋 · 코멘트/상태 셋", async () => {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" },
  });
  expect(init.status).toBe(200);
  expect(init.body.result.serverInfo.name).toBe("issuetracker");
  expect(init.body.result.instructions).toContain(QA.loginId);
  const { body } = await rpc("tools/list");
  const names = body.result.tools.map((t: { name: string }) => t.name);
  expect(names).toEqual(expect.arrayContaining([
    "list_projects", "project_options", "list_issues", "list_issue_titles", "get_issue",
    "create_issue", "update_issue_text", "set_fields",
    "add_comment", "edit_comment", "change_status",
    "bulk_update", "bulk_change_status", "upload_attachment", "send_to_jira", "set_jira_key",
    "list_saved_filters", "list_notifications", "mark_notifications_read", "get_attachment", "attach_file",
  ]));
  // 삭제 · 관리 설정 도구는 없다 (MC-24)
  expect(names.filter((n: string) => /delete|remove|admin/.test(n))).toEqual([]);
});

test("MC-03-2 · L-21 · 연결 가이드 — Claude 가 한 번 부르면 «연결됨» · 단계에 ✓ · 지라 칸은 자동 채움을 막는다", async ({ page }) => {
  await loginAs(page, QA.loginId);   // 위 MC-10 이 이 토큰으로 이미 불렀다
  await page.goto("/account");
  await expect(page.locator("#mcp .acc-pill")).toHaveText("✓ 연결됨");
  await expect(page.locator(".acc-nav a[href='#mcp'] .acc-pill")).toHaveText("✓ 연결됨");
  await expect(page.getByTestId("mcp-connected")).toContainText("E2E 맥북");
  await expect(page.locator("#mcp .mg-step.done")).toHaveCount(4);
  // 예문은 지금 프로젝트로 · 복사 버튼
  await page.goto(`/account?from=${P1.key}`);
  await expect(page.locator("#mcp .mg-ex").first()).toContainText(`${P1.key} 에서 내 담당`);
  // 지라 칸 — 브라우저가 앱 비밀번호를 채우지 않게 (지라 연동은 4단계에서 켰다)
  await expect(page.locator(".jira-token input[name=token]")).toHaveAttribute("autocomplete", "new-password");
});

test("MC-15 · list_issue_titles — 거르지 않고 한 줄씩 · 서버 안내문에 «등록 전 중복 확인» 순서", async () => {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" },
  });
  expect(init.body.result.instructions).toContain("list_issue_titles");
  expect(init.body.result.instructions).toContain("중복");
  const all = await call("list_issue_titles", { project: P1.key });
  expect(all.isError).toBe(false);
  const listed = await call("list_issues", { project: P1.key, perPage: 1 });
  expect(all.data.total).toBe(listed.data.total);          // 종결 포함 전부 = 웹 목록 전체
  expect(all.data.lines.length).toBe(all.data.total);
  expect(all.data.lines[0]).toMatch(new RegExp(`^${P1.prefix}-\\d+ \\[[^\\]]+\\] \\S+ \\| .+`));
  const open = await call("list_issue_titles", { project: P1.key, unresolvedOnly: true });
  const openList = await call("list_issues", { project: P1.key, unresolvedOnly: true, perPage: 1 });
  expect(open.data.total).toBe(openList.data.total);
  const few = await call("list_issue_titles", { project: P1.key, limit: 2 });
  expect(few.data.shown).toBe(2);
});

test("MC-11 · MC-12 · 목록 · 상세가 웹 화면과 같다", async ({ page }) => {
  const projects = await call("list_projects", {});
  expect(projects.data.map((p: { key: string }) => p.key)).toContain(P1.key);

  const opts = await call("project_options", { project: P1.key });
  expect(opts.data.statuses.map((s: { code: string }) => s.code)).toContain("OPEN");
  expect(opts.data.people.map((p: { loginId: string }) => p.loginId)).toContain(QA.loginId);

  // 기본 목록(종결 제외) — 웹의 건수와 같다
  const list = await call("list_issues", { project: P1.key });
  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues`);
  const shown = await page.locator(".rows .row").count();
  expect(list.data.total).toBe(shown);
  expect(list.data.issues[0].no).toBe((await page.locator(".rows .c-no").first().innerText()).trim());

  // 종결까지 · 검색 — 같은 함수(buildWhere)라 같은 결과
  const all = await call("list_issues", { project: P1.key, includeClosed: true, q: "첨부" });
  await page.goto(`/p/${P1.key}/issues?closed=1&q=${encodeURIComponent("첨부")}`);
  expect(all.data.total).toBe(await page.locator(".rows .row").count());

  // 상세 — 제목 · 상태 · 갈 수 있는 상태
  const seq = list.data.issues[0].seq;
  const one = await call("get_issue", { project: P1.key, seq, history: true });
  await page.goto(`/p/${P1.key}/issues/${seq}`);
  await expect(page.locator("h1.dtitle")).toHaveText(one.data.title);
  await expect(page.locator(".dmeta")).toContainText(one.data.status.name);
  expect(Array.isArray(one.data.nextStatuses)).toBe(true);
  expect(Array.isArray(one.data.history)).toBe(true);

  // 없는 번호 · 없는 프로젝트 — 사람 말로 거절
  expect((await call("get_issue", { project: P1.key, seq: 99999 })).isError).toBe(true);
  expect((await call("list_issues", { project: "NOPE" })).data).toContain("list_projects");
});

// ── 2단계 · 등록 · 수정 (MC-21~MC-25) ─────────────────────────────────────────
const MCP_TITLE = "MCP 로 올린 이슈 — 결제 버튼이 두 번 눌린다";
let createdSeq = 0;

test("MC-21 · create_issue — 필수가 비면 웹과 같은 말로 거절, 채우면 등록 · 같은 네 칸이면 막는다", async ({ page }) => {
  const opts = (await call("project_options", { project: P1.key })).data;
  const base = {
    project: P1.key, title: MCP_TITLE, content: "결제 버튼을 빠르게 두 번 누르면 주문이 둘 생긴다",
    testAction: "1. 장바구니\n2. 결제 버튼 두 번", expected: "주문은 하나만 생긴다", reproPct: 50,
    priority: opts.priorities[0].name, environment: opts.environments[0].code, platforms: [opts.platforms[0].code],
  };
  // 웹과 같은 함수라 같은 말로 거절한다
  const noExpected = await call("create_issue", { ...base, expected: "" });
  expect(noExpected.isError).toBe(true);
  expect(noExpected.data).toContain("기대 결과");

  const made = await call("create_issue", base);
  expect(made.isError).toBe(false);
  createdSeq = made.data.seq;
  expect(made.data.created).toBe(`${P1.prefix}-${createdSeq}`);

  // 웹 목록 · 상세에 그대로 보인다 — 작성자는 토큰 주인
  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}`);
  await expect(page.locator("h1.dtitle")).toHaveText(MCP_TITLE);

  // 같은 네 칸 — 웹과 같이 막는다(N-78)
  const again = await call("create_issue", base);
  expect(again.isError).toBe(true);
  expect(again.data).toContain(`${P1.prefix}-${createdSeq}`);
});

test("MC-22 · update_issue_text — 바꾼 칸만 · 읽은 뒤 바뀌었으면 거절", async ({ page }) => {
  const before = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
  const r = await call("update_issue_text", {
    project: P1.key, seq: createdSeq, version: before.version,
    changes: { content: "결제 버튼을 빠르게 두 번 누르면 주문이 둘 생긴다 (iOS 에서도)", fixedVersion: "v1.4.2" },
  });
  expect(r.isError, JSON.stringify(r.data)).toBe(false);
  expect(r.data.changedFields).toBe(2);

  // 같은 version 으로 한 번 더 — 이제 본문이 바뀌어 거절
  const stale = await call("update_issue_text", {
    project: P1.key, seq: createdSeq, version: before.version, changes: { content: "덮어쓰기" },
  });
  expect(stale.isError).toBe(true);
  expect(stale.data).toContain("다시 읽고");

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}?history=1`);
  await expect(page.locator(".dread")).toContainText("(iOS 에서도)");
  await expect(page.locator(".hist li", { hasText: "문제 현상" })).toBeVisible();
  await expect(page.locator(".via-tag")).toHaveCount(0);                    // MC-20-1 — 화면에는 표시가 없다
});

test("MC-23 · set_fields — 이름 · loginId 로 바꾸고, 이 프로젝트에 없는 값은 거절", async ({ page }) => {
  const opts = (await call("project_options", { project: P1.key })).data;
  const pri = opts.priorities[opts.priorities.length - 1];
  const r = await call("set_fields", {
    project: P1.key, seq: createdSeq, priority: pri.name, assignee: "dev.yoon",
    reproPct: 100, platforms: opts.platforms.slice(0, 2).map((p: { code: string }) => p.code),
  });
  expect(r.isError).toBe(false);
  expect(r.data.changed).toEqual(expect.arrayContaining(["priority", "assignee", "repro", "platforms"]));

  const bad = await call("set_fields", { project: P1.key, seq: createdSeq, priority: "없는우선순위" });
  expect(bad.isError).toBe(true);
  expect(bad.data).toContain("project_options");

  const one = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
  expect(one.priority).toBe(pri.name);
  expect(one.assignee).toContain("dev.yoon");
  expect(one.reproPct).toBe(100);

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}?history=1`);
  await expect(page.locator(".hist li", { hasText: "담당자" }).first()).toBeVisible();
});

// ── 3단계 · 코멘트 · 상태 (MC-30~MC-33) ──────────────────────────────────────

test("MC-30 · MC-31 · add_comment · edit_comment — 멘션 · 답글 규칙은 웹과 같다", async ({ page }) => {
  const c = await call("add_comment", {
    project: P1.key, seq: createdSeq,
    body: "원인: 결제 버튼 중복 클릭 방지 누락. 수정: 버튼 비활성화 + 서버 멱등 키. @윤개발 확인 부탁드립니다",
  });
  expect(c.isError).toBe(false);
  const parentId = c.data.commentId;

  const reply = await call("add_comment", { project: P1.key, seq: createdSeq, body: "PR #42", replyTo: parentId });
  expect(reply.isError).toBe(false);
  const deep = await call("add_comment", { project: P1.key, seq: createdSeq, body: "x", replyTo: reply.data.commentId });
  expect(deep.isError).toBe(true);
  expect(deep.data).toContain("답글에는 다시 답글을");

  const edited = await call("edit_comment", { project: P1.key, commentId: reply.data.commentId, body: "PR #42 (머지됨)" });
  expect(edited.data.changed).toBe(true);

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}`);
  const cmt = page.locator(".cmt-thread", { hasText: "멱등 키" }).first();
  await expect(cmt).toBeVisible();
  await expect(cmt.locator(".via-tag")).toHaveCount(0);                    // MC-20-1
  await expect(page.getByText("PR #42 (머지됨)")).toBeVisible();
});

test("MC-32 · MC-33 · change_status — 전이 규칙에 막힌 길은 거절, 열린 길은 사유와 함께", async ({ page }) => {
  const before = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
  const opts = (await call("project_options", { project: P1.key })).data;
  const open = new Set(before.nextStatuses.map((x: { code: string }) => x.code));
  const blocked = opts.statuses.find((x: { code: string }) => x.code !== before.status.code && !open.has(x.code));
  if (blocked) {
    const no = await call("change_status", { project: P1.key, seq: createdSeq, status: blocked.code });
    expect(no.isError).toBe(true);
    expect(no.data).toContain("바꿀 수 없습니다");
  }
  // 기본 규칙에서 Open → Fixed 는 막혀 있다(In Progress 를 거친다) — get_issue 가 말해 준 길로 간다
  type Next = { code: string; requireNote: boolean };
  const go = async (code: string, extra: object = {}) => {
    const cur = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
    const step = cur.nextStatuses.find((x: Next) => x.code === code) as Next | undefined;
    expect(step, `${cur.status.code} → ${code}`).toBeTruthy();
    return { step: step!, cur };
  };
  // 기본 규칙: Open → In Progress → Merge Pending → Fixed(Developer Reason) — `prisma/masters.ts`
  for (const code of ["IN_PROGRESS", "MERGE_PENDING"]) {
    const { step } = await go(code);
    const moved = await call("change_status", {
      project: P1.key, seq: createdSeq, status: code, ...(step.requireNote ? { note: "진행" } : {}),
    });
    expect(moved.isError, JSON.stringify(moved.data)).toBe(false);
  }
  const { step: fixed } = await go("FIXED");
  // 사유가 필요한 길에 사유가 없으면 웹과 같은 말로 거절
  if (fixed.requireNote) {
    const noNote = await call("change_status", { project: P1.key, seq: createdSeq, status: "FIXED", fixedVersion: "v1.4.2" });
    expect(noNote.isError).toBe(true);
    expect(noNote.data).toContain("필요합니다");
  }
  const r = await call("change_status", {
    project: P1.key, seq: createdSeq, status: "Fixed", fixedVersion: "v1.4.2",
    ...(fixed.requireNote ? { note: "버튼 비활성화 + 멱등 키로 수정" } : {}),
  });
  expect(r.isError).toBe(false);
  expect(r.data.to).toBe("Fixed");

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}?history=1`);
  await expect(page.locator(".dmeta")).toContainText("Fixed");
  await expect(page.locator(".hist li", { hasText: "Fixed" }).first()).toBeVisible();
});

// ── 4단계 · 일괄 · 첨부 · 지라 · 필터 · 알림 (MC-40~MC-44) ────────────────────

test("MC-40 · bulk_update · bulk_change_status — 미리보기로 막힌 것을 보이고, apply 해야 바뀐다", async () => {
  const opts = (await call("project_options", { project: P1.key })).data;
  const pri = opts.priorities[0];
  const up = await call("bulk_update", { project: P1.key, seqs: [createdSeq], field: "priority", value: pri.name });
  expect(up.isError, JSON.stringify(up.data)).toBe(false);
  expect((await call("get_issue", { project: P1.key, seq: createdSeq })).data.priority).toBe(pri.name);

  // W-1 은 Closed — Monitoring 으로 못 간다. 방금 Fixed 로 만든 이슈는 간다(QA Reason)
  const plan = await call("bulk_change_status", { project: P1.key, seqs: [createdSeq, 1], status: "MONITORING" });
  expect(plan.data.preview).toBe(true);
  expect(plan.data.willChange).toEqual([`${P1.prefix}-${createdSeq}`]);
  expect(plan.data.blocked.map((b: { issue: string }) => b.issue)).toContain(`${P1.prefix}-1`);
  expect((await call("get_issue", { project: P1.key, seq: createdSeq })).data.status.code).toBe("FIXED");   // 미리보기는 안 바꾼다

  const done = await call("bulk_change_status", {
    project: P1.key, seqs: [createdSeq, 1], status: "MONITORING", apply: true, note: "다음 버전에서 다시 확인",
  });
  expect(done.isError, JSON.stringify(done.data)).toBe(false);
  expect(done.data.result).toContain("1건");
  expect((await call("get_issue", { project: P1.key, seq: createdSeq })).data.status.code).toBe("MONITORING");
});

test("MC-41 · upload_attachment — 웹과 같은 형식 검사 · 상세에 보인다", async ({ page }) => {
  // 1×1 PNG
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const ok = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "claude-증거.png", contentBase64: png });
  expect(ok.isError, JSON.stringify(ok.data)).toBe(false);
  const bad = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "run.exe", contentBase64: png });
  expect(bad.isError).toBe(true);
  expect(bad.data).toContain("올릴 수 없는 형식");

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}`);
  await expect(page.locator(".sec--att")).toContainText("claude-증거.png");
});

test("MC-45 · get_attachment — 이미지는 이미지로, 로그는 글자로, 다른 프로젝트 것은 못 연다", async () => {
  // 한글 로그 하나 더 올린다 (UTF-8)
  const log = Buffer.from("2026-11-17 10:00:01 ERROR 결제 중복 요청 — orderId=42\n", "utf8").toString("base64");
  const up = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "server.log", contentBase64: log });
  expect(up.isError, JSON.stringify(up.data)).toBe(false);

  const atts = (await call("get_issue", { project: P1.key, seq: createdSeq })).data.attachments as { id: number; name: string }[];
  const png = atts.find((x) => x.name === "claude-증거.png")!;
  const txt = atts.find((x) => x.name === "server.log")!;

  const img = (await rpc("tools/call", { name: "get_attachment", arguments: { project: P1.key, attachmentId: png.id } })).body.result;
  expect(img.isError).toBeFalsy();
  expect(img.content[1].type).toBe("image");
  expect(img.content[1].mimeType).toBe("image/png");

  const t = (await rpc("tools/call", { name: "get_attachment", arguments: { project: P1.key, attachmentId: txt.id } })).body.result;
  expect(t.content[1].text).toContain("결제 중복 요청");

  // 다른 프로젝트 키로는 못 연다
  const other = (await call("list_projects", {})).data.find((p: { key: string }) => p.key !== P1.key);
  if (other) {
    const no = await call("get_attachment", { project: other.key, attachmentId: png.id });
    expect(no.isError).toBe(true);
  }
});

test("MC-42 · MC-43 · MC-44 · 지라 키 · 저장된 필터 · 알림", async () => {
  // 지라 키 — 이 앱에서 보낸 티켓이면 못 바꾸고(J-30), 아니면 이어 둔다
  const one = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
  const jk = await call("set_jira_key", { project: P1.key, seq: createdSeq, jiraKey: "EXT-777" });
  if (one.jiraKey) expect(jk.data).toContain("이 앱에서 보낸 티켓");
  else expect(jk.data.result).toContain("EXT-777");

  const filters = await call("list_saved_filters", { project: P1.key });
  expect(Array.isArray(filters.data.filters)).toBe(true);
  const noFilter = await call("list_issues", { project: P1.key, savedFilter: "없는 필터" });
  expect(noFilter.isError).toBe(true);
  expect(noFilter.data).toContain("list_saved_filters");

  const n = await call("list_notifications", { limit: 5 });
  expect(typeof n.data.unread).toBe("number");
  await call("mark_notifications_read", {});
  expect((await call("list_notifications", { unreadOnly: true })).data.unread).toBe(0);
});

test("MC-46 · attach_file — 1회용 주소로 큰 파일이 Claude 를 거치지 않고 붙는다 · 한 번만", async ({ page }) => {
  const r = await call("attach_file", { project: P1.key, seq: createdSeq, path: "/tmp/큰 스크린샷.png" });
  expect(r.isError, JSON.stringify(r.data)).toBe(false);
  expect(r.data.run).toContain("curl -sS -F \"file=@\"'/tmp/큰 스크린샷.png'");
  // 600KB PNG 흉내 — base64 로는 못 보내던 크기
  const big = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(600 * 1024, 7)]);
  const up = await api.post(r.data.uploadUrl, { multipart: { file: { name: "큰 스크린샷.png", mimeType: "image/png", buffer: big } } });
  expect(up.status()).toBe(200);
  expect(await up.text()).toContain("OK");
  // 같은 주소는 두 번 못 쓴다
  const again = await api.post(r.data.uploadUrl, { multipart: { file: { name: "x.png", mimeType: "image/png", buffer: big } } });
  expect(again.status()).toBe(410);

  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}?history=1`);
  await expect(page.locator(".sec--att")).toContainText("큰 스크린샷.png");
  await expect(page.locator(".hist li", { hasText: "큰 스크린샷.png" }).first()).toBeVisible();
});

test("MC-47 · D-48-1 · md · html — upload_attachment(형식 없이) · attach_file 로 붙고, get_attachment 로 원문을 읽는다", async () => {
  // ① upload_attachment — mimeType 을 안 줘도 확장자로
  const md = "# 재현 메모\n- 결제 버튼 두 번 → 주문 2건\n- 기대: 1건";
  const upMd = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "재현메모.md", contentBase64: Buffer.from(md).toString("base64") });
  expect(upMd.isError, JSON.stringify(upMd.data)).toBe(false);
  // ② attach_file(1회용 주소 · curl) — html
  const tk = await call("attach_file", { project: P1.key, seq: createdSeq, path: "/tmp/보고서.html" });
  expect(tk.isError, JSON.stringify(tk.data)).toBe(false);
  const html = "<!doctype html><h1>QA 보고서</h1><p>재현율 100%</p><script>alert(1)</script>";
  const up = await api.post(tk.data.uploadUrl, { multipart: { file: { name: "보고서.html", mimeType: "text/html", buffer: Buffer.from(html) } } });
  expect(up.status(), await up.text()).toBe(200);

  const atts = (await call("get_issue", { project: P1.key, seq: createdSeq })).data.attachments as { id: number; name: string }[];
  const a = atts.find((x) => x.name === "재현메모.md")!;
  const b = atts.find((x) => x.name === "보고서.html")!;
  expect(a && b).toBeTruthy();
  const rm = (await rpc("tools/call", { name: "get_attachment", arguments: { project: P1.key, attachmentId: a.id } })).body.result;
  expect(rm.isError).toBeFalsy();
  expect(rm.content[1].type).toBe("text");
  expect(rm.content[1].text).toBe(md);                       // 원문 그대로
  const rh = (await rpc("tools/call", { name: "get_attachment", arguments: { project: P1.key, attachmentId: b.id } })).body.result;
  expect(rh.content[1].text).toContain("<h1>QA 보고서</h1>");  // html 도 원문 글자로 (실행하지 않는다)
  expect(JSON.parse(rm.content[0].text).mimeType ?? JSON.parse(rm.content[0].text).type ?? "").toBeDefined();
  // 다른 형식은 MCP 로도 거절
  const bad = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "실행.exe", contentBase64: Buffer.from("MZ").toString("base64") });
  expect(bad.isError).toBe(true);
});

test("MC-48 · 코멘트에 붙이기 — add_comment 의 commentId 를 attach_file · upload_attachment 에 넣으면 이슈 본문이 아니라 그 코멘트에 붙는다", async ({ page }) => {
  const c = await call("add_comment", { project: P1.key, seq: createdSeq, body: "재현 화면 첨부합니다" });
  expect(c.isError, JSON.stringify(c.data)).toBe(false);
  const commentId = c.data.commentId as number;

  // ① attach_file(1회용 주소) — 코멘트로
  const tk = await call("attach_file", { project: P1.key, seq: createdSeq, path: "/tmp/코멘트화면.png", commentId });
  expect(tk.isError, JSON.stringify(tk.data)).toBe(false);
  expect(tk.data.target).toContain(`#${commentId}`);
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  const up = await api.post(tk.data.uploadUrl, { multipart: { file: { name: "코멘트화면.png", mimeType: "image/png", buffer: png } } });
  expect(up.status(), await up.text()).toBe(200);
  expect(await up.text()).toContain("코멘트");
  // ② upload_attachment(작은 파일) — 코멘트로
  const small = await call("upload_attachment", { project: P1.key, seq: createdSeq, fileName: "코멘트로그.txt", contentBase64: Buffer.from("err").toString("base64"), commentId });
  expect(small.isError, JSON.stringify(small.data)).toBe(false);

  const issue = (await call("get_issue", { project: P1.key, seq: createdSeq })).data;
  const names = (xs: { name: string }[]) => xs.map((x) => x.name);
  expect(names(issue.attachments)).not.toContain("코멘트화면.png");                 // 이슈 본문에는 없다
  expect(names(issue.attachments)).not.toContain("코멘트로그.txt");
  const mine = (issue.comments as { id: number; attachments: { name: string }[] }[]).find((x) => x.id === commentId)!;
  expect(names(mine.attachments)).toEqual(expect.arrayContaining(["코멘트화면.png", "코멘트로그.txt"]));

  // 다른 이슈의 코멘트 번호는 거절 — 표를 주기 전에
  const wrong = await call("attach_file", { project: P1.key, seq: createdSeq, path: "/tmp/x.png", commentId: 999999 });
  expect(wrong.isError).toBe(true);
  expect(wrong.data).toContain("commentId");

  // 화면 — 코멘트 칸 안에 사진이 있다
  await loginAs(page, QA.loginId);
  await page.goto(`/p/${P1.key}/issues/${createdSeq}`);
  const card = page.locator(".cmt-thread", { hasText: "재현 화면 첨부합니다" });
  await expect(card.locator('img[alt="코멘트화면.png"]')).toBeVisible();
  await expect(card).toContainText("코멘트로그.txt");
  await expect(page.locator(".sec--att")).not.toContainText("코멘트화면.png");
});

test("MC-20-1 · 화면에는 «Claude 로» 표시가 없지만, 어디서 했는지는 DB 에 남는다", async () => {
  const { host, port, user, password, database } = poolConfig(e2eDatabaseUrl());
  const conn = await mariadb.createConnection({ host, port, user, password, database });
  try {
    const [h] = await conn.query("SELECT COUNT(*) AS n FROM issue_histories WHERE source = 'mcp'");
    const [c] = await conn.query("SELECT COUNT(*) AS n FROM comments WHERE source = 'mcp'");
    expect(Number(h.n)).toBeGreaterThan(0);
    expect(Number(c.n)).toBeGreaterThan(0);
  } finally {
    await conn.end();
  }
});

test("MC-04 · 끊으면 바로 못 쓴다", async ({ page }) => {
  await loginAs(page, QA.loginId);
  await page.goto("/account");
  await page.getByTestId("mcp-list").locator("li", { hasText: "E2E 맥북" }).getByRole("button", { name: "끊기" }).click();
  await expect(page.getByTestId("mcp-list")).toHaveCount(0);
  expect((await rpc("tools/list")).status).toBe(401);
});
