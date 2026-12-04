/**
 * 11단계 — 알림 거르기 · 읽음 토글 · 벨 창 (2026-11-23 · 앱 의견 FB-016 · 사용자 지시).
 * 규칙 번호는 `docs/11` 의 `M-101`~`M-106`. 앞 단계(이슈 · 코멘트 · MCP)가 윤개발에게 남긴 알림을 쓴다.
 */
import { expect, test, type Page } from "@playwright/test";

import { DEV, loginAs, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

const num = async (p: Page, tab: string) =>
  Number(await p.locator(".nf-tabs .nf-tab", { hasText: tab }).locator(".nf-tn").innerText());

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, DEV.loginId);
});

test("M-101 · M-103 · 종류 탭은 그 종류만 · 번호는 프로젝트 접두어와 함께", async ({ page }) => {
  await page.goto("/notifications");
  await expect(page.locator(".nf-tabs .nf-tab")).toHaveText([/^전체/, /^멘션/, /^상태 변경/, /^코멘트/, /^담당 배정/]);
  for (const seq of await page.locator(".notif-list .nf-seq").allInnerTexts()) expect(seq).toMatch(/^[A-Z]+-\d+$/);
  await page.locator(".nf-tabs .nf-tab", { hasText: "멘션" }).click();
  await expect(page).toHaveURL(/kind=mention/);
  const kinds = await page.locator(".notif-list .nb-k").allInnerTexts();
  expect(kinds.length).toBeGreaterThan(0);
  expect(new Set(kinds)).toEqual(new Set(["멘션"]));
  await page.goto("/notifications?kind=status");
  for (const k of await page.locator(".notif-list .nb-k").allInnerTexts()) expect(["상태 변경", "종결"]).toContain(k);
  // 프로젝트 — 고르면 그 프로젝트만
  await page.goto("/notifications");
  await page.locator("select.nf-proj").selectOption(P1.key);
  await expect(page).toHaveURL(new RegExp(`p=${P1.key}`));
  for (const seq of await page.locator(".notif-list .nf-seq").allInnerTexts()) expect(seq.startsWith(`${P1.prefix}-`)).toBe(true);
});

test("M-102 · M-105 · 안 읽음만 · 왼쪽 점으로 읽음 ↔ 안 읽음 · 안 읽음은 초록 바탕, 읽음은 흐리게", async ({ page }) => {
  await page.goto("/notifications");
  const before = await num(page, "전체");
  expect(before).toBeGreaterThan(0);
  // 안 읽은 줄 하나를 골라 그 줄을 따라간다 (줄 번호 + 제목으로 — 순서는 바뀌지 않는다)
  const pick = page.locator(".notif-list li.unread").first();
  expect(await pick.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");   // 사이드바 고른 칸 색
  const idx = await pick.evaluate((el) => [...el.parentElement!.children].indexOf(el));
  const row = page.locator(".notif-list li").nth(idx);
  await row.locator(".nf-dotbtn").click();
  await expect(page.locator(".nf-tabs .nf-tab", { hasText: "전체" }).locator(".nf-tn")).toHaveText(String(before - 1));
  await expect(row).toHaveClass(/\bread\b/);
  await page.mouse.move(5, 5);   // 마우스를 올려 둔 줄은 또렷하게 돌아온다 — 치우고 잰다
  await row.locator(".nf-dotbtn").blur();
  await expect.poll(async () => Number(await row.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1);
  await row.locator(".nf-dotbtn").click();
  await expect(page.locator(".nf-tabs .nf-tab", { hasText: "전체" }).locator(".nf-tn")).toHaveText(String(before));
  await expect(row).toHaveClass(/\bunread\b/);
  // 안 읽음만 — 읽은 줄이 없다
  await page.locator("a.nf-sw").click();
  await expect(page).toHaveURL(/unread=1/);
  await expect(page.locator(".notif-list li.read")).toHaveCount(0);
});

test("M-106 · 벨 창 — 탭으로 거르고, 점으로 읽음을 바꿔도 탭이 그대로 · 전부 보기는 그 탭으로", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues`);
  await page.locator(".nb > summary").click();
  await page.locator(".nb-tabs .nf-tab", { hasText: "멘션" }).click();
  await expect(page.locator(".nb-tabs .nf-tab.on")).toContainText("멘션");
  await expect.poll(async () => new Set(await page.locator(".nb-list .nb-k").allInnerTexts())).toEqual(new Set(["멘션"]));
  const badge = Number(await page.locator(".nb-badge").innerText());
  await page.locator(".nb-list li.unread .nf-dotbtn").first().click();
  await expect(page.locator(".nb-badge")).toHaveText(String(badge - 1));
  await expect(page.locator(".nb-tabs .nf-tab.on")).toContainText("멘션");
  await page.locator(".nb-list li.read .nf-dotbtn").first().click();
  await expect(page.locator(".nb-badge")).toHaveText(String(badge));
  await expect(page.locator(".nb-menu a.nb-more")).toHaveAttribute("href", /kind=mention/);
});

test("M-106-1 · 벨 창 — 열자마자 탭을 눌러도 늦게 온 «전체» 가 그 탭을 덮어쓰지 않는다", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues`);
  // «전체»(kind 없음) 응답만 일부러 늦춘다 — 실제로는 서버가 바쁠 때 생기는 순서
  await page.route(/\/api\/notifications\/list(\?(?!.*kind=)[^#]*)?$/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.locator(".nb > summary").click();
  await page.locator(".nb-tabs .nf-tab", { hasText: "멘션" }).click();
  await page.waitForTimeout(2500);   // 늦춘 «전체» 가 돌아온 뒤에도
  await expect(page.locator(".nb-tabs .nf-tab.on")).toContainText("멘션");
  expect(new Set(await page.locator(".nb-list .nb-k").allInnerTexts())).toEqual(new Set(["멘션"]));
  await page.unroute(/\/api\/notifications\/list/);
});

test("M-104 · 이 목록 모두 읽음은 지금 탭만 — 다른 종류는 그대로", async ({ page }) => {
  await page.goto("/notifications?kind=mention");
  const status = await num(page, "상태 변경");
  const mention = await num(page, "멘션");
  expect(mention).toBeGreaterThan(0);
  await page.getByRole("button", { name: new RegExp(`멘션 ${mention}건 모두 읽음`) }).click();
  await expect(page.locator(".nf-tabs .nf-tab", { hasText: "멘션" }).locator(".nf-tn")).toHaveText("0");
  expect(await num(page, "상태 변경")).toBe(status);
});

test("M-107 · 긴 코멘트 알림은 문장을 넉넉히 담고, 화면은 두 줄에서 «…»", async ({ page, browser }) => {
  // QA 가 윤개발이 담당한 W-1 에 긴 코멘트를 단다
  const qa = await browser.newPage();
  await loginAs(qa, QA.loginId);
  await qa.goto(`/p/${P1.key}/issues/1`);
  const long = "[원인] 새 기기 판정이 브라우저 계열(예: Chrome · macOS)과 IP만 비교했습니다. ".repeat(4).trim();
  await qa.locator("textarea[name=body]").first().fill(long);
  await qa.getByRole("button", { name: "코멘트 등록" }).click();
  await expect(qa.locator(".cmt-list, main").getByText(long.slice(0, 30)).first()).toBeVisible();
  await qa.close();

  await page.goto("/notifications?kind=comment");
  const t = page.locator(".notif-list .nf-t").first();
  const text = (await t.textContent()) ?? "";
  expect(text.length).toBeGreaterThan(150);            // 예전엔 60자에서 잘려 저장됐다
  expect(text.endsWith("…")).toBe(true);               // 200자를 넘어 «…»
  const box = await t.evaluate((el) => ({ clamp: getComputedStyle(el).webkitLineClamp, over: el.scrollHeight > el.clientHeight + 1 }));
  expect(box.clamp).toBe("2");
  expect(box.over).toBe(true);                          // 두 줄을 넘는 부분은 가려진다(말줄임)
});

test("M-108 · 알림을 누르면 여는 방식을 따른다 — 사이드탭이면 패널, 전체화면이면 상세 페이지", async ({ page }) => {
  // 사이드탭 (기본)
  await page.goto(`/p/${P1.key}/issues`);
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "panel"));
  await page.goto(`/p/${P1.key}/issues`);
  await page.locator(".nb > summary").click();
  await page.locator(".nb-list li", { hasNotText: "일괄" }).first().locator(".nf-open button").click();
  await expect(page).toHaveURL(/\/issues\?peek=\d+$/);
  await expect(page.locator(".peek")).toBeVisible();
  // 벨 창에서 탭을 바꿔 다시 그린 뒤에도 (숨은 입력칸 값이 지워지던 것)
  await page.goto(`/p/${P1.key}/issues`);
  await page.locator(".nb > summary").click();
  await page.locator(".nb-tabs .nf-tab", { hasText: "상태 변경" }).click();
  await expect(page.locator(".nb-tabs .nf-tab.on")).toContainText("상태 변경");
  // 일괄 알림(«N건 일괄 변경»)은 그 목록으로 가는 게 맞다 — 이슈 하나짜리를 누른다
  await page.locator(".nb-list li", { hasNotText: "일괄" }).first().locator(".nf-open button").click();
  await expect(page).toHaveURL(/\/issues\?peek=\d+$/);
  // 알림 화면에서도 같다
  await page.goto("/notifications");
  await page.locator(".notif-list li", { hasNotText: "일괄" }).first().locator(".nf-open button").click();
  await expect(page).toHaveURL(/\/issues\?peek=\d+$/);
  // 전체화면으로 바꾸면 상세 페이지
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "page"));
  await page.goto(`/p/${P1.key}/issues`);
  await page.locator(".nb > summary").click();
  await page.locator(".nb-list li", { hasNotText: "일괄" }).first().locator(".nf-open button").click();
  await expect(page).toHaveURL(/\/issues\/\d+$/);
  await page.evaluate(() => localStorage.removeItem("pt-issue-view"));
});

test("M-108-1 · 같은 프로젝트 목록에서 알림을 열면 필터 · 정렬은 그대로, 목록에 없으면 «목록 밖» · 뒤로가기는 보던 목록", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues`);
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "panel"));
  const list = `/p/${P1.key}/issues?priority=MINOR&sort=created&dir=asc`;
  await page.goto(list);
  await page.locator(".nb > summary").click();
  await page.locator(".nb-list li", { hasNotText: "일괄" }).first().locator(".nf-open button").click();
  await expect(page).toHaveURL(/peek=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("priority")).toBe("MINOR");
  expect(url.searchParams.get("sort")).toBe("created");
  await expect(page.locator(".peek")).toBeVisible();
  await expect(page.locator(".tb-filters .ddbox.on", { hasText: "우선순위" })).toBeVisible();
  // 열린 이슈가 이 필터에 없으면 «목록 밖», 있으면 «n / 전체»
  await expect(page.locator(".peek .inav-pos")).toHaveText(/^(목록 밖|\d+ \/ \d+)$/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${list.replace(/[?]/g, "\\?")}$`));
  await expect(page.locator(".peek")).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("pt-issue-view"));
});
