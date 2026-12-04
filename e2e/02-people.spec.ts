/**
 * ② 사용자 생성 · 세팅 — 팀(직군)을 만들고 사람을 넣는다.
 *
 * ★ 새 사람은 **`.env` 의 초기 비밀번호**(`IT_INITIAL_PASSWORD`)로 만들어진다 (A-122 · 2026-11-16).
 *   화면에는 값이 안 뜬다 — 테스트는 `e2e/reset.ts` 가 만든 값을 `.state/` 에서 읽는다.
 *   다음 단계(③ 이슈)가 그 사람들로 로그인한다.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, adminCreds, collectErrors, DEV, initialPassword, login, logout, P1, passwordOf, pickAndSave, QA, savePassword, TEAMS, TEMP, openAdd, admCount, rowMenuButton } from "./helpers";

test.describe.configure({ mode: "serial" });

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

const userRow = (p: Page, loginId: string) =>
  p.locator("tr", { has: p.locator("td.mono", { hasText: new RegExp(`^${loginId}$`) }) });

/** 사용자 추가 → 초기 비밀번호로 만들어졌다는 안내가 뜨고, **값은 화면에 없다** (A-122) */
async function addUser(p: Page, u: { loginId: string; name: string }, team: string, role = "MEMBER") {
  await p.goto("/admin/users");
  const f = await openAdd(p, "사용자 추가");
  await f.locator("input[name=name]").fill(u.name);
  await f.locator("input[name=loginId]").fill(u.loginId);
  await f.locator("select[name=teamId]").selectOption({ label: team });
  await f.locator("select[name=systemRole]").selectOption(role);
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(p.locator(".temp-pw-fixed")).toBeVisible();
  await expect(p.locator(".temp-pw code")).toHaveCount(0);
  await expect(p.locator("main")).not.toContainText(initialPassword());
}

test("팀을 만든다 — 직군이 QA 인 팀 · 개발인 팀", async () => {
  await page.goto("/admin/teams");
  for (const [name, role] of [[TEAMS.qa, "QA"], [TEAMS.dev, "DEV"]]) {
    const f = await openAdd(page, "팀 추가");
    await f.locator("input[name=name]").fill(name);
    await f.locator("select[name=role]").selectOption(role);
    await f.getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.getByText(`'${name}' 추가됨`)).toBeVisible();
  }
  await expect(admCount(page)).toHaveText("2");
});

test("A-105 · A-106 · A-122 · 사용자를 추가하면 초기 비밀번호로 만들어지고, 값은 화면에 안 뜬다", async () => {
  for (const [u, team] of [[QA, TEAMS.qa], [DEV, TEAMS.dev], [TEMP, TEAMS.qa]] as const) {
    await addUser(page, u, team);
    savePassword(u.loginId, initialPassword());
  }
  // 다시 들어오면 안내도 없다
  await page.goto("/admin/users");
  await expect(page.locator(".temp-pw")).toHaveCount(0);
  await expect(admCount(page)).toHaveText("4");
});

test("아이디가 겹치거나 모양이 틀리면 거절한다", async () => {
  await page.goto("/admin/users");
  const f = await openAdd(page, "사용자 추가");
  await f.locator("input[name=name]").fill("중복");
  await f.locator("input[name=loginId]").fill(QA.loginId);
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByText(`'${QA.loginId}' 는 이미 있는 아이디입니다.`)).toBeVisible();

  await f.locator("input[name=name]").fill("대문자");
  await f.locator("input[name=loginId]").fill("Bad ID");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByText(/아이디는 영문 소문자/)).toBeVisible();
});

test("팀과 권한은 고르는 즉시 저장된다", async () => {
  await page.goto("/admin/users");
  await pickAndSave(page, userRow(page, TEMP.loginId).locator("select[name=teamId]"), { label: TEAMS.dev });
  await pickAndSave(page, userRow(page, TEMP.loginId).locator("select[name=systemRole]"), "ADMIN");
  await page.reload();
  await expect(userRow(page, TEMP.loginId).locator("select[name=teamId] option:checked")).toHaveText(TEAMS.dev);
  await expect(userRow(page, TEMP.loginId).locator("select[name=systemRole]")).toHaveValue("ADMIN");

  await pickAndSave(page, userRow(page, TEMP.loginId).locator("select[name=systemRole]"), "MEMBER");
});

test("A-111 · 관리자 본인은 비활성 버튼이 없다", async () => {
  await page.goto("/admin/users");
  await expect(userRow(page, "admin").getByRole("button", { name: /비활성/ })).toHaveCount(0);
});

test("L-20 · 새 사용자는 초기 비밀번호로 로그인하면 내 계정에서 바꿔야 다른 화면으로 간다", async () => {
  await logout(page);
  const temp = passwordOf(QA.loginId);
  await login(page, { loginId: QA.loginId, password: temp });

  // ★ L-20 · 초기 비밀번호면 내 계정으로 가고, 다른 화면으로도 못 나간다
  await expect(page).toHaveURL(/\/account\?must=1/);
  await expect(page.locator(".account-must")).toBeVisible();
  await page.goto(`/p/${P1.key}/issues`);
  await expect(page).toHaveURL(/\/account\?must=1/);

  // A-122 · 초기 비밀번호를 그대로 «새 비밀번호» 로 둘 수는 없다 — 모두가 아는 값이 남는다
  await page.goto("/account");
  await page.fill("input[name=current]", temp);
  await page.fill("input[name=next]", temp);
  await page.fill("input[name=confirm]", temp);
  await page.locator("form", { has: page.locator("input[name=confirm]") }).locator("button[type=submit]").click();
  await expect(page.getByText("지금과 다른 비밀번호를 입력하세요.")).toBeVisible();

  const next = `${temp}x9`;
  await page.goto("/account");
  await page.fill("input[name=current]", temp);
  await page.fill("input[name=next]", next);
  await page.fill("input[name=confirm]", next);
  await page.locator("form", { has: page.locator("input[name=confirm]") }).locator("button[type=submit]").click();
  await expect(page.getByText("비밀번호를 바꿨습니다")).toBeVisible();
  savePassword(QA.loginId, next);

  await logout(page);
  await page.goto("/login");
  await page.fill("input[name=loginId]", QA.loginId);
  await page.fill("input[name=password]", temp);
  await page.click("button[type=submit]");
  await expect(page.getByText("아이디 또는 비밀번호가 올바르지 않습니다.")).toBeVisible();
  await login(page, { loginId: QA.loginId, password: next });
});

test("일반 사용자는 관리자 설정에 못 들어간다", async () => {
  await page.goto("/admin/users");
  await expect(page).not.toHaveURL(/\/admin\/users/);
  await expect(page.getByRole("button", { name: "사용자 추가" })).toHaveCount(0);
});

test("A-110 · A-112 · 비활성으로 돌린 사람은 로그인하지 못한다", async () => {
  await logout(page);
  await login(page, adminCreds());
  await page.goto("/admin/users");
  await (await rowMenuButton(userRow(page, TEMP.loginId), "비활성으로")).click();
  await expect(userRow(page, TEMP.loginId)).toHaveClass(/off/);

  await logout(page);
  await page.goto("/login");
  await page.fill("input[name=loginId]", TEMP.loginId);
  await page.fill("input[name=password]", passwordOf(TEMP.loginId));
  await page.click("button[type=submit]");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator(".login-error")).toBeVisible();
});

test("A-108 · A-122 · 비밀번호 초기화 — 초기 비밀번호로 돌아가고, 바꿨던 비밀번호는 안 된다", async () => {
  // 먼저 개발이 자기 비밀번호로 바꿔 둔다 — 초기화가 그걸 무르는지 보려고
  const own = `${initialPassword()}d1`;
  await login(page, { loginId: DEV.loginId, password: passwordOf(DEV.loginId) });
  await expect(page).toHaveURL(/\/account\?must=1/);
  await page.fill("input[name=current]", passwordOf(DEV.loginId));
  await page.fill("input[name=next]", own);
  await page.fill("input[name=confirm]", own);
  await page.locator("form", { has: page.locator("input[name=confirm]") }).locator("button[type=submit]").click();
  await expect(page.getByText("비밀번호를 바꿨습니다")).toBeVisible();
  savePassword(DEV.loginId, own);
  await logout(page);

  await login(page, adminCreds());
  await page.goto("/admin/users");
  await (await rowMenuButton(userRow(page, DEV.loginId), "비밀번호 초기화")).click();
  await expect(userRow(page, DEV.loginId).locator(".temp-pw-fixed")).toBeVisible();
  await expect(userRow(page, DEV.loginId).locator(".temp-pw code")).toHaveCount(0);
  const temp = initialPassword();
  savePassword(DEV.loginId, temp);

  await logout(page);
  // 바꿨던 비밀번호는 더 이상 안 된다
  await page.goto("/login");
  await page.fill("input[name=loginId]", DEV.loginId);
  await page.fill("input[name=password]", own);
  await page.click("button[type=submit]");
  await expect(page.getByText("아이디 또는 비밀번호가 올바르지 않습니다.")).toBeVisible();

  await login(page, { loginId: DEV.loginId, password: temp });
  // ★ 초기화한 비밀번호도 임시다 — 바꿔야 다음 단계(③)에서 개발로 일할 수 있다 (L-20)
  await expect(page).toHaveURL(/\/account\?must=1/);
  const next = `${temp}y7`;
  await page.fill("input[name=current]", temp);
  await page.fill("input[name=next]", next);
  await page.fill("input[name=confirm]", next);
  await page.locator("form", { has: page.locator("input[name=confirm]") }).locator("button[type=submit]").click();
  await expect(page.getByText("비밀번호를 바꿨습니다")).toBeVisible();
  savePassword(DEV.loginId, next);
  await page.goto(`/p/${P1.key}/issues`);
  await expect(page).toHaveURL(new RegExp(`/p/${P1.key}/issues`));
  await logout(page);
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
