/**
 * ④ 지라 보내기 — **가짜 지라**(`e2e/fake-jira.ts` · 3099)에 보낸다. 진짜 지라에는 아무것도 안 만든다.
 *
 * 관리자가 연동을 설정하고 → 사람마다 자기 토큰을 넣고 → 이슈를 등록하면 **작성자의 지라 계정으로**
 * 설정한 에픽 아래에 티켓이 생긴다 (`J-32`~`J-36` · 2026-10-19).
 *
 * ★ 토큰은 지어낸 값이다 — 가짜 지라는 `good-` 으로 시작하는 토큰만 받는다.
 */
import { expect, test, type Page } from "@playwright/test";
import mariadb from "mariadb";

import { poolConfig } from "../src/lib/db-url";
import { e2eDatabaseUrl } from "./db";
import {
  acceptDialogs, adminCreds, collectErrors, DEV, login, loginAs, logout, P1, QA,
} from "./helpers";

test.describe.configure({ mode: "serial" });

const FAKE = "http://127.0.0.1:3099";
const BASE = `/p/${P1.key}/issues`;
const T1 = "로그인 버튼이 두 번 눌린다";          // ③ 에서 만든 W-1 — 아직 지라 키가 없다
const T_AUTO = "장바구니 수량이 0 으로 바뀐다";
const T_REJECT = "[거부] 우선순위가 안 맞는 이슈";
const QA_TOKEN = "good-qa-token-7731";
const DEV_TOKEN = "good-dev-token-5520";

type Sent = { auth: string; key: string; fields: Record<string, unknown> };

let page: Page;
let errors: string[];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  acceptDialogs(page);
  errors = collectErrors(page);
  await login(page, adminCreds());
});
test.afterAll(async () => {
  await page.close();
});

async function sent(p: Page): Promise<Sent[]> {
  return (await p.request.get(`${FAKE}/__sent`)).json();
}

/** 내 계정 › 지라 연결 */
async function linkToken(p: Page, email: string, token: string) {
  await p.goto("/account#jira");
  const form = p.locator(".jira-token form.login-form");
  await form.locator("input[name=email]").fill(email);
  await form.locator("input[name=token]").fill(token);
  await form.locator("button[type=submit]").click();
}

/** 등록 화면 — 필수값 + Precondition · Test Action 두 칸 (J-32 · N-01-5) */
async function register(p: Page, title: string, opts: { assignee?: string } = {}) {
  await p.goto(`${BASE}/new`);
  await p.fill("input[name=title]", title);
  await p.fill("textarea[name=content]", "수량 칸에 1 을 넣으면 0 이 된다");
  await p.fill("textarea[name=precondition]", "1. 로그인한 상태\n2. 장바구니에 상품 1개");
  await p.fill("textarea[name=testPath]", "1. 수량에 1 입력\n2. 바깥을 누른다");
  await p.fill("textarea[name=expected]", "수량이 1 로 남는다");
  await p.fill("input[name=foundVersion]", "1.0.2");
  await p.fill("input[name=repro]", "30");
  await p.locator("input[name=platform][value=PC]").check();
  if (opts.assignee) await p.locator("select[name=assignee]").selectOption({ label: opts.assignee });
  await p.getByRole("button", { name: /^등록/ }).click();
  await expect(p).toHaveURL(new RegExp(`${BASE}/\\d+`));
}

test("J-02 · 관리자가 지라 연동을 설정하고 켠다", async () => {
  await page.goto(`/p/${P1.key}/admin/jira`);
  await expect(page.getByText("지라를 연결한 사람 0명")).toBeVisible();
  await page.fill("input[name=baseUrl]", FAKE);
  await page.fill("input[name=jiraProjectKey]", "WEB");
  await page.fill("input[name=issueTypeId]", "10001");
  await page.fill("input[name=labels]", "이슈");
  await page.fill("input[name=defaultParentKey]", "WEB-1");
  await page.fill("input[name=startDateFieldId]", "customfield_10015");
  await page.locator(".jira-pri-rows label", { hasText: "Critical" }).locator("select").selectOption("Highest");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator(".ok-msg")).toBeVisible();

  await page.getByRole("button", { name: "켜기" }).click();
  await expect(page.getByText("켜져 있습니다")).toBeVisible();
});

test("J-24 · 토큰이 없는 사람은 보내지 않고 보낼 내용만 본다 — 내 계정으로 가는 길", async () => {
  await page.goto(`${BASE}/1`);
  const box = page.locator(".jira-send");
  await expect(box.getByRole("link", { name: /내 계정에서 연결하기/ })).toBeVisible();
  await box.getByRole("button", { name: "보낼 내용 보기" }).click();
  await expect(box.getByText("지라 토큰을 먼저 등록하세요")).toBeVisible();
  const pre = box.locator(".jira-preview pre");
  await expect(pre).toContainText(`"summary": "${T1}"`);
  await expect(pre).toContainText(`"key": "WEB-1"`);
  expect(await sent(page)).toEqual([]);
});

test("J-33 · 틀린 토큰은 저장하지 않는다 → 맞는 토큰은 끝 4자리만 보인다", async () => {
  await logout(page);
  await loginAs(page, QA.loginId);

  await linkToken(page, `${QA.loginId}@example.com`, "bad-token-0000");
  await expect(page.locator(".jira-token .login-error")).toBeVisible();
  await expect(page.locator(".jira-token-on")).toHaveCount(0);

  await linkToken(page, `${QA.loginId}@example.com`, QA_TOKEN);
  await expect(page.locator(".jira-token .account-ok")).toContainText(`지라 ${QA.loginId}`);
  await page.reload();
  const on = page.locator(".jira-token-on");
  await expect(on).toContainText("…7731");
  // 토큰 칸은 비워서 다시 그린다 — 값을 되돌려 보여 주지 않는다
  await expect(page.locator(".jira-token input[name=token]")).toHaveValue("");
  await expect(page.locator("body")).not.toContainText(QA_TOKEN);
});

test("J-33 · 개발도 자기 토큰을 넣는다", async () => {
  await logout(page);
  await loginAs(page, DEV.loginId);
  await linkToken(page, `${DEV.loginId}@example.com`, DEV_TOKEN);
  await expect(page.locator(".jira-token .account-ok")).toBeVisible();
});

test("J-36 · J-32 · J-34 · J-35 · 등록하면 작성자의 계정으로 에픽 아래에 만들어진다", async () => {
  await logout(page);
  await loginAs(page, QA.loginId);
  await register(page, T_AUTO, { assignee: DEV.name });

  const box = page.locator(".jira-linked");
  await expect(box.getByText(/등록하면서 지라에 만들었습니다/)).toBeVisible();
  const key = (await box.locator(".jira-key").textContent())!.replace(/\s*↗$/, "").trim();
  expect(key).toMatch(/^WEB-\d+$/);
  await expect(box.getByText(/이 화면에서 보냈습니다/)).toBeVisible();
  await expect(page.locator(".jira-send button")).toHaveCount(0);

  const t = (await sent(page)).find((s) => s.key === key)!;
  expect(t.auth).toBe(`${QA.loginId}@example.com`);      // 보고자 = 작성자 (J-22)
  const f = t.fields as Record<string, unknown> & { description: unknown; duedate: string };
  expect(f.summary).toBe(T_AUTO);                         // 제목 그대로 (J-32)
  expect(f.parent).toEqual({ key: "WEB-1" });
  expect(f.assignee).toEqual({ accountId: `acc-${DEV.loginId}` });
  expect(f.duedate).toMatch(/^\d{4}-\d{2}-\d{2}$/);       // 발생일 (J-34)
  expect(f.customfield_10015).toBe(f.duedate);
  expect(f.labels).toEqual(["이슈"]);

  // 본문 — 팀 틀의 차례. Precondition / Test Action 은 칸 그대로
  const doc = JSON.stringify(f.description);
  const order = ["테스트 환경 :", "Precondition :", "로그인한 상태", "Test Action :", "수량에 1 입력", "문제 현상", "기대 결과", "발생빈도 : "];
  const at = order.map((s) => doc.indexOf(s));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  expect(doc).toContain("30%");
  expect(doc).not.toContain("[사전조건]");
});

test("J-16 · 두 화면에서 동시에 눌러도 티켓은 하나다", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: await page.context().storageState() });
  const [a, b] = [await ctx.newPage(), await ctx.newPage()];
  await Promise.all([a.goto(`${BASE}/1`), b.goto(`${BASE}/1`)]);
  await Promise.all([
    a.locator(".jira-send").getByRole("button", { name: "지라로 보내기" }).click(),
    b.locator(".jira-send").getByRole("button", { name: "지라로 보내기" }).click(),
  ]);
  // 한쪽은 키를, 한쪽은 «이미 … 넘어간 이슈» 를 본다
  await expect(a.locator(".jira-key").or(a.getByText(/이미 WEB-\d+ 로 넘어간/))).toBeVisible();
  await expect(b.locator(".jira-key").or(b.getByText(/이미 WEB-\d+ 로 넘어간/))).toBeVisible();
  await ctx.close();

  const mine = (await sent(page)).filter((s) => s.fields.summary === T1);
  expect(mine).toHaveLength(1);
  await page.goto(`${BASE}/1`);
  await expect(page.locator(".jira-key")).toContainText(mine[0].key);
});

test("J-36 · 지라가 거부하면 등록은 남고, 이유와 보내기 버튼이 보인다", async () => {
  const before = (await sent(page)).length;
  await register(page, T_REJECT);
  await expect(page.getByText(/등록하면서 지라로 보내지 못했습니다 — 지라가 거부했습니다/)).toBeVisible();
  await expect(page.getByText(/priority/)).toBeVisible();
  await expect(page.locator(".jira-send").getByRole("button", { name: "지라로 보내기" })).toBeVisible();
  expect((await sent(page)).length).toBe(before);
});

test("J-33 · DB 에는 토큰이 잠긴 채로만 있다", async () => {
  const { host, port, user, password, database } = poolConfig(e2eDatabaseUrl());
  const conn = await mariadb.createConnection({ host, port, user, password, database });
  try {
    const rows: { token_sealed: string; token_last4: string }[] =
      await conn.query("SELECT token_sealed, token_last4 FROM user_jira_credentials");
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.token_sealed).toMatch(/^v1:/);
      expect(r.token_sealed).not.toContain("good-");
      expect(Buffer.from(r.token_sealed.slice(3), "base64").toString("latin1")).not.toContain("good-");
    }
    expect(rows.map((r) => r.token_last4).sort()).toEqual(["5520", "7731"]);
  } finally {
    await conn.end();
  }
});

test("관리자 화면 — 연결한 사람 2명", async () => {
  await logout(page);
  await login(page, adminCreds());
  await page.goto(`/p/${P1.key}/admin/jira`);
  await expect(page.getByText("지라를 연결한 사람 2명")).toBeVisible();
});

test("C-68 · 관리자 화면의 드롭다운이 전부 앱 모양이다 (브라우저 기본 화살표 없음)", async () => {
  for (const path of ["/admin/projects", "/admin/teams", "/admin/users", `/p/${P1.key}/admin/jira`, "/account"]) {
    await page.goto(path);
    const native = await page.locator("select").evaluateAll((ss) => ss
      .filter((s) => s.getBoundingClientRect().width > 0 && getComputedStyle(s).appearance !== "none")
      .map((s) => s.getAttribute("name")));
    expect(native, path).toEqual([]);
  }
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
