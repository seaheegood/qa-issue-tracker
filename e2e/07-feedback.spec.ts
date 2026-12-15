/**
 * 7단계 — 앱 «의견 보내기» 로 들어온 것 (`docs/피드백` FB-015 · 2026-11-17).
 * 앞 단계(03 · 06)가 만든 이슈를 그대로 쓴다.
 */
import { expect, test } from "@playwright/test";

import { adminCreds, collectErrors, login, loginAs, logout, openAdd, P1, P2, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, QA.loginId);
});

test("I-99 · 검색어와 맞는 곳을 목록 제목에서 강조한다 — 대소문자 무시 · 글자 그대로", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues?q=${encodeURIComponent("첨부")}`);
  const marks = page.locator(".rows .c-title mark.hl");
  await expect(marks.first()).toHaveText("첨부");
  expect(await marks.count()).toBe(await page.locator(".rows .c-title").count());   // 걸린 줄마다 강조가 있다
  // 숫자만 치면 번호 칸
  await page.goto(`/p/${P1.key}/issues?q=3`);
  await expect(page.locator(".rows .c-no mark.hl")).toHaveText(`${P1.prefix}-3`);
});

test("D-110-1 · 패널 머리는 굴려도 붙어 있다 — 번호 · 제목 · 닫기", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues`);
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "panel"));
  await page.goto(`/p/${P1.key}/issues?peek=3`);
  const head = page.locator(".peek-head");
  await expect(head.locator(".peek-title")).toContainText(`${P1.prefix}-3`);
  const scroller = page.locator(".peek-scroll");
  await scroller.evaluate((el) => el.scrollTo(0, 800));
  expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);   // 정말 굴렀다
  await expect(head.locator(".peek-x")).toBeInViewport();
  // 머리의 윗변 = 패널 스크롤 칸의 윗변 (붙어 있다). 패널 위치는 툴바 높이를 잰 뒤 움직이므로 절대값으로 안 본다
  const [h, sc] = await Promise.all([head.boundingBox(), scroller.boundingBox()]);
  expect(Math.abs(h!.y - sc!.y)).toBeLessThan(2);
  await page.evaluate(() => localStorage.removeItem("pt-issue-view"));
});

test("C-52-2 · 입력칸 안내 글자는 입력값보다 옅은 전용 회색이다", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`/p/${P1.key}/issues/new`);
  const title = page.locator("input[name=title]");
  const [ph, typed] = await title.evaluate((el) => [
    getComputedStyle(el, "::placeholder").color, getComputedStyle(el).color,
  ]);
  expect(ph).toBe("rgb(107, 107, 107)");   // --placeholder (라이트)
  expect(ph).not.toBe(typed);
  expect(errors).toEqual([]);
});

test("I-100 · D-131 · D-131-1 · 상세에서 «이슈 목록» 은 보던 목록으로, › 는 그 목록에서 더 최근에 등록한 이슈로", async ({ page }) => {
  const list = `/p/${P1.key}/issues?q=${encodeURIComponent("첨부")}`;   // W-11 · W-10 (목록은 번호 내림차순)
  await page.goto(list);
  await expect(page.locator(".rows .c-no")).toHaveText([`${P1.prefix}-11`, `${P1.prefix}-10`]);
  await page.goto(`/p/${P1.key}/issues/10`);
  const nav = page.locator(".dnav");
  await expect(nav.locator(".inav-pos")).toHaveText("1 / 2");             // 등록 순서로 첫째
  await expect(nav.locator(".inav-b.off")).toHaveCount(1);                 // 가장 먼저 등록돼 ‹ 는 없다
  await nav.getByRole("link", { name: "다음 이슈" }).click();
  await expect(page).toHaveURL(new RegExp(`/issues/11$`));                 // › = 더 최근 · 번호도 커진다
  await expect(nav.locator(".inav-pos")).toHaveText("2 / 2");
  await nav.getByRole("link", { name: "이슈 목록" }).click();
  await expect(page).toHaveURL(/q=%EC%B2%A8%EB%B6%80|q=첨부/);
  // 패널 — 목록이 다른 정렬이어도 › 는 등록 순서
  await page.goto(`${list}&sort=title&dir=asc&peek=10`);
  const head = page.locator(".peek-head");
  await expect(head.locator(".inav-pos")).toHaveText("1 / 2");
  await head.getByRole("link", { name: "다음 이슈" }).click();
  await expect(page).toHaveURL(/peek=11/);
  await expect(head.locator(".peek-title")).toContainText(`${P1.prefix}-11`);
  await expect(head.locator(".inav-pos")).toHaveText("2 / 2");
});

test("D-131-2 · 방향키 — 사이드탭은 ↑↓ 목록 줄 · ←→ 등록 순서, 전체 화면은 ←→ 만 · 입력 중에는 안 넘긴다", async ({ page }) => {
  const list = `/p/${P1.key}/issues?q=${encodeURIComponent("첨부")}`;   // 목록 차례: W-11 · W-10
  // 화면이 막 그려졌을 때는 듣는 쪽이 아직 없을 수 있다 — 될 때까지 누른다(목록이 두 줄뿐이라 넘쳐도 끝에서 멈춘다)
  const pressUntil = async (key: string, url: RegExp) =>
    expect(async () => { await page.keyboard.press(key); await expect(page).toHaveURL(url, { timeout: 1500 }); }).toPass();

  await page.goto(`${list}&peek=11`);
  await pressUntil("ArrowDown", /peek=10/);                                  // ↓ = 목록에서 아래 줄
  await expect(page.locator(".rows > .row-wrap--peek")).toContainText(`${P1.prefix}-10`);
  await expect(page).toHaveURL(/q=/);                                       // 걸어 둔 검색은 그대로
  await pressUntil("ArrowRight", /peek=11/);                                 // → = 더 최근에 등록
  await pressUntil("ArrowUp", /peek=11/);                                    // 맨 윗줄에서 ↑ 는 그대로
  // 코멘트를 쓰는 중에는 안 넘긴다
  await page.locator(".peek .act textarea").first().click();
  await page.keyboard.press("ArrowDown");
  await expect(page).toHaveURL(/peek=11/);

  // 전체 화면 — ←→ 만
  await page.goto(`/p/${P1.key}/issues/10`);
  await expect(page.locator(".dnav .inav-pos")).toHaveText("1 / 2");
  await page.keyboard.press("ArrowDown");
  await expect(page).toHaveURL(/\/issues\/10$/);
  await pressUntil("ArrowRight", /\/issues\/11$/);
});

test("I-20-2 · 검색창의 × 를 누르면 바로 검색이 풀린다 — 다른 조건은 그대로 · 글자를 지워 비우면 그대로", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues?open=1&q=${encodeURIComponent("첨부")}`);
  const box = page.locator(".searchwrap input[name=q]");
  await expect(box).toHaveValue("첨부");
  await box.fill("");                                                       // 지워 비우기만 — 안 바뀐다
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/q=%EC%B2%A8%EB%B6%80|q=첨부/);
  // × = 브라우저가 글자를 비우고 `search` 이벤트를 쏜다(Enter 가 아닌)
  await box.evaluate((el: HTMLInputElement) => { el.value = ""; el.dispatchEvent(new Event("search")); });
  await expect(page).toHaveURL(/open=1/);
  await expect(page).not.toHaveURL(/q=%EC|q=첨부/);
});

test("C-75 · 색 테마 — 스틸 블루를 고르면 강조색이 바뀌고 새로고침해도 남는다 · 초록으로 되돌린다", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues`);
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent-fill").trim());
  expect(await accent()).toBe("#166534");
  await page.locator(".acc-dd > summary").first().click();
  await page.locator('.acc-opt[data-v="blue"]').first().click();
  expect(await accent()).toBe("#30597e");
  await page.reload();
  expect(await accent()).toBe("#30597e");
  await page.locator(".acc-dd > summary").first().click();
  await expect(page.locator('.acc-opt[data-v="blue"] .ck').first()).toBeVisible();
  await page.locator('.acc-opt[data-v="green"]').first().click();
  expect(await accent()).toBe("#166534");
});

test("U-16 · 쪽을 넘겨도 고른 것이 남고, 필터를 바꾸면 풀린다", async ({ page }) => {
  const base = `/p/${P1.key}/issues`;
  await page.goto(base);
  const first = page.locator("input.row-check").first();
  const seq = await first.getAttribute("value");
  await first.check();
  await expect(page.locator(".bk-n")).toHaveText("1");
  // 다른 쪽(빈 2쪽)으로 — 고른 번호는 숨은 칸으로 일괄 폼에 실린다
  await page.goto(`${base}?page=2`);
  await expect(page.locator(`input.sel-off[value="${seq}"]`)).toHaveCount(1);
  await expect(page.locator(".bk-n")).toHaveText("1");
  // 돌아오면 다시 체크돼 있다
  await page.goto(base);
  await expect(page.locator(`input.row-check[value="${seq}"]`)).toBeChecked();
  // 필터를 바꾸면 풀린다
  await page.goto(`${base}?priority=MINOR`);
  await expect(page.locator("input.sel-off")).toHaveCount(0);
  await expect(page.locator(".bk-n")).toHaveCount(0);
  await page.goto(base);
  await expect(page.locator(`input.row-check[value="${seq}"]`)).not.toBeChecked();
});

test("U-17 · U-18 · U-19 · 일괄 상태 — 미리보기로 막힌 것을 보이고, 되는 것만 바꾼다", async ({ page }) => {
  // W-1(Closed) · W-3(Open) → Cancelled. Closed 에서는 못 간다(D-130) — W-3 만 바뀌어야 한다
  await page.goto(`/p/${P1.key}/issues?seq=1,3&closed=1`);
  const rows = page.locator("input.row-check");
  await expect(rows).toHaveCount(2);
  await page.locator("input.row-check-all").check();
  await page.locator("details.bulk > summary").click();
  await page.locator("form#bulk select[name=field]").selectOption("status");
  await page.locator("form#bulk select[name=statusId]").selectOption({ label: "Cancelled" });
  await page.getByRole("button", { name: "미리보기" }).click();
  const plan = page.getByTestId("bulk-plan");
  await expect(plan).toContainText("1건 이 Cancelled 로 바뀝니다");
  await expect(plan.getByTestId("bulk-blocked")).toContainText("#1");
  // 전이의 사유 칸 이름(Cancel Reason)을 그대로 묻고, 비우면 브라우저가 막는다
  await expect(plan).toContainText("Cancel Reason");
  await plan.locator("textarea[name=note]").fill("기획에서 빠짐");
  await plan.getByRole("button", { name: "1건 바꾸기" }).click();
  await expect(page.locator(".bk-done")).toContainText("1건을 Cancelled 로 바꿨습니다");

  await page.goto(`/p/${P1.key}/issues/3`);
  await expect(page.locator(".dmeta")).toContainText("Cancelled");
  await page.goto(`/p/${P1.key}/issues/1`);
  await expect(page.locator(".dmeta")).toContainText("Closed");             // 막힌 것은 그대로
});

test("I-10-1 · 목록의 작성자 · 담당자는 아이콘 옆에 이름이 보인다 — 없으면 «미지정»", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues?closed=1`);
  const reporters = page.locator(".rows .c-reporter .who-nm");
  await expect(reporters.first()).toBeVisible();
  expect(await reporters.allInnerTexts()).toContain(QA.name);
  await expect(page.locator(".rows .c-assignee .who-nm.none").first()).toHaveText("미지정");
});

test("F-10 · F-11 · F-12 · 의견 — 종류를 골라 보내고, 관리자가 «반영됨» 으로 바꾸면 보낸 사람이 그 상태를 본다", async ({ page }) => {
  await page.goto(`/feedback?page=${encodeURIComponent(`/p/${P1.key}/issues`)}`);
  await page.getByRole("radio", { name: "있었으면 해요" }).click();
  await page.locator("textarea[name=body]").fill("E2E 의견 — 담당자 필터를 기억해 주세요");
  await page.getByRole("button", { name: "보내기" }).click();
  await expect(page).toHaveURL(/sent=1/);
  const mine = page.locator(".fbp-mine li").first();
  await expect(mine).toContainText("담당자 필터");
  await expect(mine.locator(".fb-st")).toHaveText("받음");
  await expect(mine.locator(".fb-kind")).toHaveText("있었으면 해요");

  await logout(page);
  await login(page, adminCreds());
  await page.goto("/admin/feedback");
  const item = page.locator(".fb-list li", { hasText: "담당자 필터" });
  await expect(item).toContainText("있었으면 해요");
  await item.getByRole("button", { name: "반영됨" }).click();
  await expect(page.locator(".fb-list li", { hasText: "담당자 필터" })).toHaveCount(0);   // «새 의견» 탭에서 빠진다
  await page.locator(".fb-tabs a", { hasText: "반영됨" }).click();
  await expect(page.locator(".fb-list li", { hasText: "담당자 필터" })).toBeVisible();

  await logout(page);
  await loginAs(page, QA.loginId);
  await page.goto("/feedback");
  await expect(page.locator(".fbp-mine li", { hasText: "담당자 필터" }).locator(".fb-st")).toHaveText("반영됨");
});

test("S-09-1 · 탭 아이콘은 색 없는 한 모양 — 밝으면 검정 · 어두우면 흰색 · 고정 아이콘은 회색", async ({ page }) => {
  await page.goto("/login");
  const href = await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute("href");
  const svg = await (await page.request.get(href!)).text();
  expect(svg).toContain("prefers-color-scheme:dark");
  expect(svg).not.toContain("#166534");                     // 초록 네모가 아니다
  // 실제로 바뀌는지 — 밝은 · 어두운 브라우저로 그 아이콘을 열어 선 색을 읽는다
  for (const [scheme, color] of [["light", "rgb(31, 35, 40)"], ["dark", "rgb(255, 255, 255)"]] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(href!);
    expect(await page.locator("circle").evaluate((el) => getComputedStyle(el).stroke)).toBe(color);
  }
  await page.emulateMedia({ colorScheme: "light" });
  const ico = await page.request.get("/favicon.ico");
  expect(ico.status()).toBe(200);
});

test("C-77 · 오른쪽 아래 둥근 [+] 는 어느 화면에서든 새 이슈로 — 등록 화면에서는 없고, 사이드탭이 열리면 비켜 선다", async ({ page }) => {
  await page.goto(`/p/${P1.key}/dashboard`);
  await page.locator("a.fab").click();
  await expect(page).toHaveURL(new RegExp(`/p/${P1.key}/issues/new$`));
  await expect(page.locator("a.fab")).toHaveCount(0);
  await page.goto(`/p/${P1.key}/issues?peek=3`);
  const [fab, peek] = [await page.locator("a.fab").boundingBox(), await page.locator("aside.peek").boundingBox()];
  expect(fab!.x + fab!.width).toBeLessThanOrEqual(peek!.x);
});

test("N-01-8 · 이슈 목록에서 여는 방식이 사이드탭이면 둥근 [+] 가 새 이슈를 사이드탭으로 — 필터는 그대로, 등록하면 그 이슈 패널로", async ({ page }) => {
  await page.goto(`/p/${P1.key}/issues?open=1`);
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "panel"));
  await page.locator("a.fab").click();
  await expect(page).toHaveURL(/open=1/);
  await expect(page).toHaveURL(/new=1/);
  const f = page.locator(".peek--new form.newissue");
  await expect(f).toBeVisible();
  await expect(page.locator("a.fab")).toBeHidden();
  await f.locator("input[name=title]").fill("사이드탭에서 등록한 이슈");
  await page.keyboard.press("Escape");                               // 쓰던 글이 있으면 Esc 로 안 닫힌다
  await expect(page.locator(".peek--new")).toBeVisible();
  await f.locator("textarea[name=content]").fill("패널 등록");
  await f.locator("textarea[name=testPath]").fill("1. 진입");
  await f.locator("textarea[name=expected]").fill("정상");
  await f.locator("input[name=repro]").fill("100");
  if (!(await f.locator("input[name=platform]:checked").count())) await f.locator("input[name=platform]").first().check();
  await f.getByRole("button", { name: /^등록/ }).click();
  await expect(page).toHaveURL(/peek=\d+/);
  await expect(page).toHaveURL(/open=1/);
  await expect(page.locator("aside.peek .peek-title")).toContainText("사이드탭에서 등록한 이슈");
  // 툴바의 «새 이슈» 도 같다 — 패널이 툴바 오른쪽을 덮고 있으니 먼저 닫는다(D-110-3)
  await page.locator("aside.peek .peek-x").click();
  await expect(page.locator("aside.peek")).toHaveCount(0);
  await page.locator(".btn-new").click();
  await expect(page).toHaveURL(/new=1/);
  await expect(page.locator(".peek--new form.newissue")).toBeVisible();
});

test("A-131 · C-76 · 사용자는 팀별 묶음 · 찾기 · ⋯ 메뉴, 우선순위는 이름만으로 추가(코드 자동)", async ({ page }) => {
  await logout(page);
  await login(page, adminCreds());
  await page.goto("/admin/users");
  const groups = page.locator(".ugroup");
  expect(await groups.count()).toBeGreaterThan(1);
  const qaGroup = groups.filter({ has: page.locator(`tr[data-q*="${QA.loginId}"]`) });
  await expect(qaGroup.locator(".ugroup-h")).not.toContainText("미배정");
  await page.locator(".adm-search").fill(QA.loginId);
  await expect(page.locator("tr[data-q]:visible")).toHaveCount(1);
  await page.locator(".adm-search").fill("");

  await page.goto(`/p/${P2.key}/admin/priorities`);
  await expect(page.locator("main thead")).not.toContainText("코드");
  const f = await openAdd(page, "우선순위 추가");
  await expect(f.locator("input[name=code]")).toHaveCount(0);
  await f.locator("input[name=name]").fill("Blocker");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.locator('input[value="Blocker"]')).toHaveCount(1);
  // 같은 이름은 막는다
  await f.locator("input[name=name]").fill("blocker");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(f.locator(".login-error")).toContainText("이미 있습니다");
});

