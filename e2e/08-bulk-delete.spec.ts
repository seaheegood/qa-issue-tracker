/**
 * ⑧ 이슈 일괄 삭제 — **실제 삭제** · 2026-11-17 · `U-21`~`U-26`.
 *
 * ⑥ 이 대량등록으로 만든 이슈(QA 가 올림)를 쓴다 — `하위 폴더 안의 증거` · `폴더째 넣은 증거`.
 * 앞 단계가 이어 쓰는 W-1 · W-3 은 건드리지 않는다.
 */
import { expect, test, type Page } from "@playwright/test";

import { adminCreds, collectErrors, DEV, login, loginAs, logout, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

let page: Page;
let errors: string[];
const LIST = `/p/${P1.key}/issues?q=${encodeURIComponent("폴더")}`;
const A = "하위 폴더 안의 증거";
const B = "폴더째 넣은 증거";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  errors = collectErrors(page);
});
test.afterAll(async () => {
  await page.close();
});

async function pickAllAndOpen() {
  await page.goto(LIST);
  await expect(page.getByText(A)).toBeVisible();
  await expect(page.getByText(B)).toBeVisible();
  await page.locator("input.row-check-all").check();
  await expect(page.locator(".bk-n")).toHaveText("2");
}

test("U-22 · 남이 올린 이슈만 골랐으면 하나도 안 지우고 이유를 말한다", async () => {
  await loginAs(page, DEV.loginId);
  await pickAllAndOpen();
  await page.locator(".bdel > .bdel-btn").click();
  await page.getByRole("button", { name: "2건 삭제합니다" }).click();
  await expect(page.locator(".bdel")).toContainText("모두 다른 사람이 올린 이슈");
  await page.goto(LIST);
  await expect(page.getByText(A)).toBeVisible();
  await logout(page);
});

test("U-21 · U-23 · U-24 · U-25 · 한 번 더 묻고, 고른 것을 실제로 지운다 — 관리자에게도 없다", async () => {
  await loginAs(page, QA.loginId);
  await pickAllAndOpen();

  // 고르면 컬럼 왼쪽에 빨간 «삭제 2» — 누르면 확인 상자가 열리고, 취소하면 접힌다 (U-21 · U-23)
  const btn = page.locator(".bdel > .bdel-btn");
  await expect(btn).toHaveText(/삭제\s*2/);
  await expect(page.locator(".tb-actions .bdel + details.cols")).toHaveCount(1);   // 바로 오른쪽이 «컬럼»
  await btn.click();
  const ask = page.getByRole("group", { name: "일괄 삭제 확인" });
  await expect(ask).toContainText("되돌릴 수 없습니다");
  await expect(ask).toContainText("내가 올린 이슈만");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(ask).toHaveCount(0);

  // 일괄 편집의 «바꿀 값» 을 안 골라도 삭제는 나간다 (formNoValidate · U-21)
  await btn.click();
  await ask.getByRole("button", { name: "2건 삭제합니다" }).click();
  await expect(page.locator(".bdel-msg")).toContainText("2건을 삭제했습니다");
  await expect(page.getByText(A)).toHaveCount(0);
  await expect(page.getByText(B)).toHaveCount(0);
  await expect(page.locator(".bk-n")).toHaveCount(0);   // 지운 줄은 고른 개수에서도 빠진다 (U-25)
  await expect(page.locator(".bdel-btn")).toHaveCount(0);   // 고른 게 없으면 버튼도 없다
  await logout(page);

  // 숨긴 게 아니다 — 관리자가 종결까지 다 봐도 없다 (U-24)
  await login(page, adminCreds());
  await page.goto(`${LIST}&closed=1`);
  await expect(page.getByText(A)).toHaveCount(0);
  await expect(page.getByText(B)).toHaveCount(0);
  await logout(page);
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
