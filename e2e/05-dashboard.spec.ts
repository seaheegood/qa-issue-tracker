/**
 * ⑤ 대시보드 — 앞 단계(①~④)가 만든 이슈로 본다.
 *
 * ★ 대시보드의 약속은 하나다 — **화면의 숫자 = 그 링크를 눌러 나온 목록의 건수** (`docs/10` §4 · `B-01-1`).
 *   그래서 숫자가 붙은 링크를 **전부** 눌러 목록 건수와 견준다. 고른 몇 개만 보면 아는 것만 통과한다 (`C-50-1`).
 */
import { expect, test, type Page } from "@playwright/test";

import { collectErrors, loginAs, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

let page: Page;
let errors: string[];
const DASH = `/p/${P1.key}/dashboard`;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  errors = collectErrors(page);
  await loginAs(page, QA.loginId);
});
test.afterAll(async () => {
  await page.close();
});

test("B-13 은퇴 · B-27 · 등록 vs 종결 추이가 없고, 설명은 옅은 한 줄이다", async () => {
  await page.goto(DASH);
  await expect(page.getByRole("heading", { name: "우선순위별" })).toBeVisible();
  await expect(page.getByText("등록 vs 종결")).toHaveCount(0);
  // 본문(막대 이름)보다 작고, 한 줄이다
  const size = (sel: string) => page.locator(sel).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const hint = page.locator(".p-hint").first();
  const lines = await hint.evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
  expect(lines).toBe(1);
  expect(await size(".p-hint")).toBeLessThan(await size(".xb-label"));
});

test("B-10-1 · B-18-1 · B-29 · 채운 칸 = 처리됨, 빈 칸 = 나머지 · 숫자는 처리 / 전체", async () => {
  await page.goto(DASH);
  const rows = page.locator(".xbars li");
  expect(await rows.count()).toBeGreaterThan(0);
  for (const li of await rows.all()) {
    const nums = await li.locator(".xb-nums").innerText();
    expect(nums).not.toContain("미해결");
    const [done, total] = nums.replace(/,/g, "").match(/\d+/g)!.map(Number);
    const ratio = await li.locator(".xb-all").evaluate((all) => {
      const d = all.querySelector(".xb-done") as HTMLElement | null;
      return d ? d.getBoundingClientRect().width / all.clientWidth : 0;
    });
    // 최소 크기(6px) 때문에 아주 작은 값은 조금 커질 수 있다
    expect(Math.abs(ratio - done / total)).toBeLessThan(0.08);
  }
  // 사람별 — 색 조각은 처리된 상태뿐이고, 나머지는 빈 칸 하나
  for (const track of await page.locator(".bar-track").all()) {
    expect(await track.locator(".bar-rest").count()).toBeLessThanOrEqual(1);
    // 최소 길이 — 1건짜리 막대도 보인다
    expect(await track.evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(60);
  }
});

test("B-01-1 · B-01-3 · B-01-4 · 숫자가 붙은 링크를 전부 눌러 목록 건수와 견준다", async () => {
  await page.goto(DASH);
  const links = await page.evaluate(() => {
    const num = (t: string) => Number((t.replace(/,/g, "").match(/\d+/) ?? ["NaN"])[0]);
    const out: { what: string; n: number; href: string }[] = [];
    document.querySelectorAll<HTMLAnchorElement>(".dash .card[href]").forEach((a) =>
      out.push({ what: a.querySelector(".c-k")!.textContent!, n: num(a.querySelector(".c-v")!.textContent!), href: a.getAttribute("href")! }));
    document.querySelectorAll<HTMLAnchorElement>(".dash a.xb-tot, .dash a.bar-seg, .dash a.xb-rest, .dash a.bar-rest").forEach((a) =>
      out.push({
        what: `${a.className} ${a.closest("li")?.querySelector(".xb-label, .bar-name")?.textContent ?? ""}`,
        n: num(a.querySelector(".sr")?.textContent ?? a.textContent!),
        href: a.getAttribute("href")!,
      }));
    return out;
  });
  expect(links.length).toBeGreaterThan(5);
  const wrong: string[] = [];
  for (const l of links) {
    await page.goto(l.href);
    const m = (await page.locator("body").innerText()).match(/(\d[\d,]*)건\s*\/\s*[\d,]+/);
    const got = m ? Number(m[1].replace(/,/g, "")) : null;
    if (got !== l.n) wrong.push(`${l.what}: 화면 ${l.n} · 목록 ${got} (${l.href})`);
  }
  expect(wrong).toEqual([]);
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
