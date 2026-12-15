/**
 * 10단계 — 목록 필터: 기본 «전체» · NOT 스위치 · 드롭다운 전체 선택/해제 · 복사 버튼 (2026-11-18 · 사용자 지시).
 * 규칙 번호는 `docs/11` 의 `I-101`~`I-103` · `C-72` · `I-104`(상태 카드) · `I-20-1` · `I-10-2` · `I-88-6` · `I-72-1` · `D-110-3`.
 */
import { expect, test, type Page } from "@playwright/test";

import { loginAs, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

const LIST = `/p/${P1.key}/issues`;
const rows = (p: Page) => p.locator(".rows .row-wrap");
async function count(p: Page, query = "") {
  await p.goto(`${LIST}${query ? `?${query}` : ""}`);
  await p.locator(".tb-filters").waitFor();
  return rows(p).count();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, QA.loginId);
});

test("I-102 · 기본은 전체 — 종결(Closed)까지 보이고, 사이드바 «전체» 가 켜져 있다", async ({ page }) => {
  const all = await count(page);
  expect(all).toBe(await count(page, "closed=1"));   // 옛 링크도 같은 뜻
  expect(all).toBeGreaterThan(await count(page, "open=1"));
  await page.goto(LIST);
  await expect(page.locator(".rows .row", { hasText: "Closed" }).first()).toBeVisible();
  const allItem = page.locator(".subnav a.subitem").filter({ has: page.locator(".sn", { hasText: /^전체$/ }) });
  await expect(allItem).toHaveClass(/\bon\b/);
});

test("I-101 · NOT — 조건마다 뒤집는다: 맞는 것 + 아닌 것 = 전부 · 비어 있는 값도 «아닌 것» 에 든다", async ({ page }) => {
  const all = await count(page);
  // 우선순위 (늘 값이 있는 칸)
  const pri = await count(page, "priority=MINOR");
  const notPri = await count(page, "priority=MINOR&not=1");
  expect(pri).toBeGreaterThan(0);
  expect(pri + notPri).toBe(all);
  await expect(page.locator(".ddbox.on", { hasText: "우선순위" })).toContainText("≠");
  // 담당자 (비어 있을 수 있는 칸 — 미지정 이슈가 «≠ 윤개발» 에 들어가야 한다)
  const dev = await count(page, "assignee=dev.yoon");
  const notDev = await count(page, "assignee=dev.yoon&not=1");
  expect(dev + notDev).toBe(all);
  // 검색어 (Precondition 이 빈 이슈도 «CSV 안 들어감» 에 든다)
  const q = await count(page, `q=${encodeURIComponent("첨부")}`);
  const notQ = await count(page, `q=${encodeURIComponent("첨부")}&not=1`);
  expect(q).toBeGreaterThan(0);
  expect(q + notQ).toBe(all);
  await expect(page.locator(".chip", { hasText: "검색 제외" })).toBeVisible();
});

test("I-101 · NOT 스위치 — 누르면 not=1 이 붙고 다른 조건은 그대로 · 엑셀도 같은 결과", async ({ page }) => {
  await page.goto(`${LIST}?priority=MINOR`);
  await page.locator("a.not-sw").click();
  await expect(page).toHaveURL(/not=1/);
  await expect(page).toHaveURL(/priority=MINOR/);
  await expect(page.locator("a.not-sw")).toHaveAttribute("aria-checked", "true");
  const shown = await rows(page).count();
  const res = await page.request.get(`/api/issues/export?p=${P1.key}&priority=MINOR&not=1`);
  expect(res.status()).toBe(200);
  // 엑셀 행 = 화면 건수 (머리글 한 줄 · X-02)
  const { openXlsx } = await import("../src/lib/xlsx-read");
  const wb = openXlsx(Buffer.from(await res.body()));
  expect(wb.readSheet(wb.sheets[0].name).rowCount - 1).toBe(shown);
  await page.locator("a.not-sw").click();
  await expect(page).not.toHaveURL(/not=1/);
});

// 드롭다운은 고른 뒤에도 열려 있다(같은 화면 안 이동) — 닫혀 있을 때만 연다
const open = async (box: ReturnType<Page["locator"]>) => {
  if (!(await box.locator("details").evaluate((d) => (d as HTMLDetailsElement).open))) await box.locator("summary").click();
};

test("I-103 · 드롭다운 맨 위 «전체 선택 / 해제»", async ({ page }) => {
  await page.goto(LIST);
  const box = page.locator(".ddbox", { hasText: "우선순위" });
  await open(box);
  await box.locator("a.dd-all").click();                       // 전체 선택
  await expect(page).toHaveURL(/priority=/);
  await open(box);
  await expect(box.locator("a.dd-all")).toHaveText(/전체 해제/);
  await box.locator("a.dd-all").click();                       // 전체 해제 → 필터 풀림
  await expect(page).not.toHaveURL(/priority=/);
  // 상태 — 기본(전체)에서 «전체 해제» 는 0건
  await page.goto(LIST);
  const st = page.locator(".ddbox", { hasText: "상태" }).first();
  await open(st);
  await st.locator("a.dd-all").click();
  await expect(page).toHaveURL(/status=__none__/);
  await expect(rows(page)).toHaveCount(0);
});

test("I-103-1 · 상태 «전체 해제» 뒤 하나만 고르면 «2종» 이 아니라 그 이름 — 예전 주소도 바로잡힌다", async ({ page }) => {
  const st = page.locator(".ddbox", { hasText: "상태" }).first();
  await page.goto(LIST);
  const codes = await st.locator(".dd-menu a:not(.dd-all)").count();
  await open(st);
  await st.locator("a.dd-all").click();
  await expect(page).toHaveURL(/status=__none__/);
  await open(st);
  await st.locator(".dd-menu a", { hasText: /Open/ }).click();
  await expect(page).toHaveURL(/status=OPEN(&|$)/);              // 표시값이 주소에 안 남는다
  await expect(st.locator(".dd-v")).toHaveText("Open");
  // 마지막 하나를 빼면 다시 «없음»
  await open(st);
  await st.locator(".dd-menu a", { hasText: /Open/ }).click();
  await expect(page).toHaveURL(/status=__none__(&|$)/);
  await expect(st.locator(".dd-v")).toHaveText("없음");

  // 이미 저장된 필터 · 보낸 링크 — 표시값이 섞여 있어도 고른 것만 센다
  await page.goto(`${LIST}?status=__none__,OPEN`);
  await expect(st.locator(".dd-v")).toHaveText("Open");
  // 하나 빼고 다 골랐으면 «전체 선택» 이다 (표시값까지 세면 개수가 맞아 «전체 해제» 로 보였다)
  const nine = await st.locator(".dd-menu a:not(.dd-all)").evaluateAll((as) =>
    as.map((a) => new URL((a as HTMLAnchorElement).href).searchParams.get("status") ?? "")
      .flatMap((v) => v.split(",")).filter((c, i, all) => c && c !== "__none__" && all.indexOf(c) === i));
  expect(nine.length).toBe(codes);
  await page.goto(`${LIST}?status=__none__,${nine.slice(1).join(",")}`);
  await expect(st.locator(".dd-v")).toHaveText(`${codes - 1}종`);
  await open(st);
  await expect(st.locator("a.dd-all")).toHaveText(/전체 선택/);
});

test("C-72 · 복사 버튼은 사내망 HTTP(clipboard API 없음)에서도 된다", async ({ page }) => {
  // 운영처럼 «보안 맥락이 아닌» 브라우저를 흉내 — clipboard 를 없애고 execCommand 를 기록한다
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    (window as unknown as { __copied: string[] }).__copied = [];
    document.execCommand = ((cmd: string) => {
      const sel = document.activeElement as HTMLTextAreaElement | null;
      if (cmd === "copy") (window as unknown as { __copied: string[] }).__copied.push(sel?.value ?? "");
      return true;
    }) as typeof document.execCommand;
  });
  await page.goto("/account");
  await page.locator(".mcp-token input[name=name]").fill("복사 시험");
  await page.getByRole("button", { name: "토큰 만들기" }).click();
  const cmd = await page.getByTestId("mcp-cmd").innerText();
  await page.getByRole("button", { name: "명령 복사" }).click();
  await expect(page.getByRole("button", { name: "복사했습니다" })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual([cmd]);
  // 정리 — 시험 토큰은 끊는다
  await page.getByTestId("mcp-list").locator("li", { hasText: "복사 시험" }).getByRole("button", { name: "끊기" }).click();
});

test("D-133 · 상세의 «번호·제목 복사» 는 [번호] 제목 을 복사한다", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    (window as unknown as { __copied: string[] }).__copied = [];
    document.execCommand = ((cmd: string) => {
      const sel = document.activeElement as HTMLTextAreaElement | null;
      if (cmd === "copy") (window as unknown as { __copied: string[] }).__copied.push(sel?.value ?? "");
      return true;
    }) as typeof document.execCommand;
  });
  await page.goto(`${LIST}/3`);
  const title = (await page.locator("h1.dtitle").innerText()).trim();
  await page.getByRole("button", { name: "번호·제목 복사" }).click();
  await expect(page.getByRole("button", { name: "복사했습니다" })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual([`[${P1.prefix}-3] ${title}`]);
});


test("N-82-1 · 비슷한 이슈 상자의 제목은 전문이 보이고, 여러 줄이어도 번호 · 상태 · % 는 첫 줄에 맞는다", async ({ page }) => {
  for (const width of [1440, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${LIST}/new`);
    const box = page.getByTestId("similar");
    // 화면이 막 그려졌을 때는 입력을 듣는 쪽이 아직 붙기 전일 수 있다 — 보일 때까지 다시 친다
    await expect(async () => {
      await page.fill("input[name=title]", "");
      await page.fill("input[name=title]", "검색 결과 화면이 비어 보임");
      await expect(box).toBeVisible({ timeout: 2500 });
    }).toPass({ timeout: 20000 });
    // 긴 제목으로 바꿔 끼운다(화면만) — 띄어쓰기 없는 긴 글도 섞는다
    const long = "검색 결과 화면이 비어 보이는데 새로고침하면 잠깐 나왔다가 다시 사라지고 필터를 바꾸면 이전 결과가 섞여서 보이는 문제 "
      + "https://example.com/very/long/path/without/any/spaces/that/should/still/wrap/inside/the/box";
    await box.locator(".dupsim-t").first().evaluate((el, t) => { el.textContent = t; }, long);
    const t = box.locator(".dupsim-t").first();
    await expect(t).toHaveText(long);                                         // 잘리지 않는다
    expect(await t.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("normal");
    const row = box.locator("a").first();
    const [tb, rb, cb, pb] = await Promise.all([t.boundingBox(), row.boundingBox(), row.locator("code").boundingBox(), row.locator(".dupsim-pct").boundingBox()]);
    expect(tb!.height).toBeGreaterThan(30);                                    // 여러 줄로 늘었다
    expect(tb!.x + tb!.width).toBeLessThanOrEqual(rb!.x + rb!.width + 1);      // 상자 밖으로 안 나간다
    expect(pb!.x + pb!.width).toBeLessThanOrEqual(rb!.x + rb!.width + 1);      // % 가 밀려나지 않는다
    expect(Math.abs(cb!.y - tb!.y)).toBeLessThan(8);                           // 번호는 첫 줄 높이
    expect(Math.abs(pb!.y - tb!.y)).toBeLessThan(8);                           // % 도 첫 줄 높이
    await box.screenshot({ path: `/tmp/shots6/similar-${width}.png` });
  }
});

test("I-84-1 · 머리글 정렬은 내림 → 오름 → 처음(정렬 없음)으로 돈다", async ({ page }) => {
  await page.goto(LIST);
  const head = () => page.locator(".row-head a.sortable", { hasText: "수정일" });
  await head().click();
  await expect(page).toHaveURL(/sort=updated/);
  await expect(page).not.toHaveURL(/dir=/);
  await expect(head().locator(".sarrow")).toHaveText("▼");
  await head().click();
  await expect(page).toHaveURL(/sort=updated&dir=asc|dir=asc.*sort=updated/);
  await expect(head().locator(".sarrow")).toHaveText("▲");
  await head().click();
  await expect(page).not.toHaveURL(/sort=|dir=/);
  await expect(head().locator(".sarrow")).toHaveText("");
});

test("C-74 · 탭 제목 — 상세 · 패널은 «번호 제목», 목록 · 대시보드 · 등록은 «화면 · 키»", async ({ page }) => {
  await page.goto(`${LIST}/3`);
  const t3 = (await page.locator("h1.dtitle").innerText()).trim();
  await expect(page).toHaveTitle(`[${P1.prefix}-3] ${t3}`);
  await page.goto(LIST);
  await expect(page).toHaveTitle(`이슈리스트 · ${P1.key}`);
  // 패널 — 목록 안에서 열고 닫아도 탭이 따라간다
  await page.evaluate(() => localStorage.setItem("pt-issue-view", "panel"));
  await page.goto(LIST);
  await page.locator(".rows a.row", { hasText: `${P1.prefix}-3` }).click();
  await expect(page).toHaveURL(/peek=3/);
  await expect(page).toHaveTitle(`[${P1.prefix}-3] ${t3}`);
  await page.locator(".peek-x").click();
  await expect(page).toHaveTitle(`이슈리스트 · ${P1.key}`);
  await page.evaluate(() => localStorage.removeItem("pt-issue-view"));
  await page.goto(`/p/${P1.key}/dashboard`);
  await expect(page).toHaveTitle(`대시보드 · ${P1.key}`);
  await page.goto(`${LIST}/new`);
  await expect(page).toHaveTitle(`새 이슈 · ${P1.key}`);
});

test("I-88-5 · 사이드바 상태 묶음 머리에 그 묶음의 합계", async ({ page }) => {
  await page.goto(LIST);
  const groups = page.locator(".subnav .subgroup").filter({ has: page.locator(".subcat-n") });
  expect(await groups.count()).toBe(4);   // 미해결 · 대기 · 처리됨 · 종결
  let all = 0;
  for (const g of await groups.all()) {
    const head = Number((await g.locator(".subcat-n").innerText()).replace(/,/g, ""));
    const sum = (await g.locator("a.subitem .sc").allInnerTexts()).reduce((n, t) => n + Number(t.replace(/,/g, "")), 0);
    expect(head).toBe(sum);
    all += head;
  }
  const total = Number((await page.locator(".subnav a.subitem", { has: page.locator(".sn", { hasText: /^전체$/ }) }).locator(".sc").innerText()).replace(/,/g, ""));
  expect(all).toBe(total);   // 네 묶음 합 = 전체
  await page.locator(".subnav").screenshot({ path: "/tmp/shots6/sidebar-sum.png" });
});

test("I-104 · 상태 카드 — 칩 = 넣고 빼기 · 카드 빈 곳 = 묶음 · 숫자 = 다른 필터 기준(누르면 그만큼) · 접기 기억", async ({ page }) => {
  await page.goto(`${LIST}?priority=MINOR`);
  const card = (cat: string) => page.locator(`.st-card[data-cat="${cat}"]`);
  const chip = (name: string) => page.locator(".st-chip", { hasText: new RegExp(`^${name}`) });
  await expect(page.locator(".st-card")).toHaveCount(4);
  // 칩 숫자 = 그 칩 하나만 눌렀을 때 결과 (우선순위 MINOR 는 그대로)
  const n = Number((await chip("Open").locator(".st-n").innerText()).replace(/,/g, ""));
  await chip("Open").click();
  await expect(page).toHaveURL(/status=OPEN(&|$)/);
  await expect(page).toHaveURL(/priority=MINOR/);
  await expect(rows(page)).toHaveCount(n);
  await expect(chip("Open")).toHaveClass(/\bon\b/);
  await expect(card("OPEN")).toHaveClass(/\bpart\b/);
  // 사이드바도 같이 켜진다 (같은 주소)
  await expect(page.locator(".subnav a.subitem.on", { hasText: "Open" })).toHaveCount(1);
  // 카드 빈 곳 = 묶음 통째로
  await card("CLOSED").locator(".st-hit").click({ position: { x: 8, y: 8 } });
  await expect(page).toHaveURL(/CLOSED%2CCANCELLED/);
  await expect(card("CLOSED")).toHaveClass(/\bon\b/);
  await card("CLOSED").locator(".st-hit").click({ position: { x: 8, y: 8 } });
  await expect(page).not.toHaveURL(/CLOSED/);
  await chip("Open").click();                                 // 다시 빼면 상태 필터가 풀린다
  await expect(page).not.toHaveURL(/status=/);
  // 접기 — 새로고침해도 기억
  await page.locator("button.st-tog").click();
  await expect(page.locator(".st-chips").first()).toBeHidden();
  await page.reload();
  await expect(page.locator(".st-chips").first()).toBeHidden();
  await page.locator("button.st-tog").click();
  await expect(page.locator(".st-chips").first()).toBeVisible();
});

test("I-20-1 · 필터가 걸리면 빨간 «모두 지우기» — 누르면 전체", async ({ page }) => {
  await page.goto(LIST);
  await expect(page.locator("a.chip-clear")).toHaveCount(0);
  await page.goto(`${LIST}?priority=MINOR&status=OPEN`);
  const clear = page.locator("a.chip-clear");
  await expect(clear).toBeVisible();
  expect(await clear.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(167, 37, 37)");   // --neg
  await clear.click();
  await expect(page).toHaveURL(new RegExp(`${LIST}$`));
});

test("I-10-2 · 목록 컬럼은 번호가 맨 앞 — 번호 · 우선순위 · 이슈 타이틀 …", async ({ page }) => {
  await page.goto(LIST);
  const heads = await page.locator(".row-head .hc:visible").evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith("c-"))));
  expect(heads.slice(0, 3)).toEqual(["c-no", "c-pri", "c-title"]);
  const first = rows(page).first().locator(".row > span:visible");
  expect(await first.first().getAttribute("class")).toContain("c-no");
});

test("I-72-1 · D-110-3 · 여는 방식은 스위치 — 기본은 사이드탭 · 패널은 상단바 아래부터 끝까지", async ({ page }) => {
  await page.evaluate(() => localStorage.removeItem("pt-issue-view"));
  await page.goto(LIST);
  const sw = page.locator("button.vmode");
  await expect(sw).toHaveAttribute("aria-checked", "true");          // 처음 온 사람 = 사이드탭
  await rows(page).first().locator("a.row").click();
  await expect(page).toHaveURL(/peek=/);
  const peek = await page.locator(".peek").boundingBox();
  const vh = page.viewportSize()!.height;
  expect(Math.round(peek!.y)).toBe(46);                              // --h-topbar 바로 아래
  expect(Math.round(peek!.y + peek!.height)).toBe(vh);               // 화면 끝까지
  // 굴려도 같은 자리
  await page.mouse.move(400, 600);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(200);
  expect(Math.round((await page.locator(".peek").boundingBox())!.y)).toBe(46);
  // 끄면 상세 페이지로 · 다시 켜 둔다
  await page.goto(LIST);
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await rows(page).first().locator("a.row").click();
  await expect(page).toHaveURL(new RegExp(`${LIST}/\\d+$`));
  await page.goto(LIST);
  await page.locator("button.vmode").click();
  await expect(page.locator("button.vmode")).toHaveAttribute("aria-checked", "true");
});
