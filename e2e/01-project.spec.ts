/**
 * ① 프로젝트 생성 · 세팅 — 관리자 한 명뿐인 빈 DB 에서 시작한다.
 *
 * 규칙 번호는 `docs/11-기능명세서.md` 다. 실패하면 그 번호부터 본다.
 */
import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, adminCreds, collectErrors, login, P1, P2, settle, openAdd, admCount, rowMenuButton } from "./helpers";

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

const rowOf = (p: Page, name: string) => p.locator("tr", { has: p.locator(`input[value="${name}"]`) });

test("프로젝트가 0개면 로그인 뒤 팀 설정으로 간다", async () => {
  await expect(page).toHaveURL(/\/admin\/teams/);
});

test("A-120 · 첫 프로젝트는 복제할 원본 없이 «기본 설정» 으로 만든다", async () => {
  await page.goto("/admin/projects");
  await expect(admCount(page)).toHaveText("0");
  await expect(page.locator(".adm-addline")).toBeVisible();   // 0개면 추가 줄이 처음부터 열려 있다
  const copyFrom = page.locator("select[name=copyFrom]");
  await expect(copyFrom.locator("option")).toHaveCount(1);
  await expect(copyFrom).toHaveValue("0");

  await page.fill("input[name=name]", P1.name);
  await page.fill("input[name=key]", P1.key);
  await page.fill("input[name=issuePrefix]", P1.prefix);
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${P1.key}/issues`));
});

test("식별자가 겹치거나 모양이 틀리면 거절한다", async () => {
  await page.goto("/admin/projects");
  await openAdd(page, "새 프로젝트");
  await page.fill("input[name=name]", "중복");
  await page.fill("input[name=key]", P1.key);
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(page.getByText(`식별자 '${P1.key}' 는 이미 있습니다.`)).toBeVisible();
  // A-121 · 거절돼도 쓰던 이름은 남는다
  await expect(page.locator("input[name=name]")).toHaveValue("중복");

  await page.fill("input[name=key]", "1AB");
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(page.getByText(/영문 대문자로 시작하는 2~10자/)).toBeVisible();
});

test("기본 설정 — 상태 10종(D-130 Cancelled) · 전이 규칙 · 차수 1차 · 우선순위 4 · 환경 2 · 플랫폼 4", async () => {
  await page.goto(`/p/${P1.key}/admin/statuses`);
  await expect(admCount(page)).toHaveText("10");
  await expect(page.locator('tr[data-status="CANCELLED"]')).toContainText("종결");

  await page.goto(`/p/${P1.key}/admin/transitions`);
  await expect(admCount(page, "전이 규칙")).toHaveText(/^\d+$/);

  await page.goto(`/p/${P1.key}/admin/rounds`);
  await expect(rowOf(page, "1차")).toHaveCount(1);

  for (const [tab, n] of [["priorities", 4], ["environments", 2], ["platforms", 4]] as const) {
    await page.goto(`/p/${P1.key}/admin/${tab}`);
    await expect(page.locator("main tbody tr")).toHaveCount(n);
  }
});

test("프로젝트 설정 — 이름을 바꾼다", async () => {
  await page.goto(`/p/${P1.key}/admin/project`);
  await page.fill("input[name=name]", `${P1.name} (수정)`);
  await page.getByRole("button", { name: /저장/ }).click();
  await settle(page);
  await page.reload();
  await expect(page.locator("input[name=name]")).toHaveValue(`${P1.name} (수정)`);

  await page.fill("input[name=name]", P1.name);
  await page.getByRole("button", { name: /저장/ }).click();
  await settle(page);
});

test("N-01-4 · 시스템이 없어도 등록 화면이 막히지 않는다", async () => {
  await page.goto(`/p/${P1.key}/admin/systems`);
  await expect(page.locator(".adm-sub").first()).toContainText("선택값이라 없어도 이슈는 등록");
  await page.goto(`/p/${P1.key}/issues/new`);
  await expect(page.getByText("등록할 수 없습니다")).toHaveCount(0);
  await expect(page.locator("select[name=system]")).toHaveValue("");
});

test("A-62-1 · 시스템을 추가한다 — 이름 · 설명만(코드 칸 없음) · 같은 이름은 막는다", async () => {
  await page.goto(`/p/${P1.key}/admin/systems`);
  const f = await openAdd(page, "시스템 추가");
  await expect(f.locator("input[name=code]")).toHaveCount(0);
  for (const name of ["사용자 웹", "관리자 콘솔", "안 쓸 시스템"]) {
    await f.locator("input[name=name]").fill(name);
    await f.locator("button[type=submit]").click();
    await expect(rowOf(page, name)).toHaveCount(1);
  }
  await expect(page.locator("main thead")).not.toContainText("코드");   // 목록에도 코드 칸이 없다
  await f.locator("input[name=name]").fill(" 사용자 웹 ");
  await f.locator("button[type=submit]").click();
  await expect(page.locator(".login-error")).toContainText("이미 있습니다");
  await expect(rowOf(page, "사용자 웹")).toHaveCount(1);
});

test("A-115 · 쓰는 이슈가 없는 시스템은 지운다", async () => {
  await page.goto(`/p/${P1.key}/admin/systems`);
  await (await rowMenuButton(rowOf(page, "안 쓸 시스템"), "삭제")).click();
  await expect(rowOf(page, "안 쓸 시스템")).toHaveCount(0);
  await expect(rowOf(page, "사용자 웹")).toHaveCount(1);
});

test("차수를 추가한다 — 2차", async () => {
  await page.goto(`/p/${P1.key}/admin/rounds`);
  const f = await openAdd(page, "차수 추가");
  await f.locator("input[name=name]").fill("2차");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(rowOf(page, "2차")).toHaveCount(1);
});

test("A-117 · 켜진 차수가 하나뿐이면 끄지도 지우지도 못한다", async () => {
  await page.goto(`/p/${P1.key}/admin/rounds`);
  // 2차를 끄면 1차만 켜져 있다
  await rowOf(page, "2차").locator("button.toggle").click();
  await expect(rowOf(page, "2차")).toHaveClass(/off/);
  await expect(rowOf(page, "1차").locator("button.toggle")).toBeDisabled();
  await expect(await rowMenuButton(rowOf(page, "1차"), "삭제")).toBeDisabled();
  await page.keyboard.press("Escape");
  await rowOf(page, "2차").locator("button.toggle").click();
  await expect(rowOf(page, "2차")).not.toHaveClass(/off/);
});

test("플랫폼 — 안 쓰는 POS 를 지운다", async () => {
  await page.goto(`/p/${P1.key}/admin/platforms`);
  await (await rowMenuButton(rowOf(page, "POS"), "삭제")).click();
  await expect(rowOf(page, "POS")).toHaveCount(0);
  await expect(page.locator("main tbody tr")).toHaveCount(3);
});

test("A-119-2 · 템플릿을 만든다 — 차수 · 시스템 · 재현 경로 · 목록은 한 줄 · 누르면 편집기", async () => {
  await page.goto(`/p/${P1.key}/admin/templates`);
  const card = (await openAdd(page, "템플릿 추가")).locator(".tpl-card");
  await card.locator("input[name=name]").fill("웹 회귀");
  await card.locator("select[name=roundId]").selectOption({ label: "2차" });
  await card.locator("select[name=systemId]").selectOption({ label: "사용자 웹" });
  await card.locator("textarea[name=testPath]").fill("1. 메인 진입\n2. 로그인");
  await card.locator("button[type=submit]").first().click();
  await expect(admCount(page)).toHaveText("1");
  // A-119-2 · 목록은 한 줄 — 이름 · 채워질 값 칩 · Test Action 첫 줄. 누르면 그 자리에서 편집기
  const row = page.locator(".tpl-row", { hasText: "웹 회귀" });
  await expect(row.locator(".tpl-chips")).toContainText("2차");
  await expect(row.locator(".tpl-chips")).toContainText("사용자 웹");
  await expect(row.locator(".tpl-first")).toContainText("메인 진입");
  await row.locator(".tpl-open").click();
  await expect(page.locator(".te input[name=name]")).toHaveValue("웹 회귀");
  await page.locator(".te").getByRole("button", { name: "취소" }).click();
  await expect(page.locator(".te")).toHaveCount(0);
});

test("A-119 · 템플릿은 언제든 지운다", async () => {
  await page.goto(`/p/${P1.key}/admin/templates`);
  const card = (await openAdd(page, "템플릿 추가")).locator(".tpl-card");
  await card.locator("input[name=name]").fill("지울 템플릿");
  await card.locator("button[type=submit]").first().click();
  await expect(admCount(page)).toHaveText("2");
  await (await rowMenuButton(page.locator(".tpl-row", { hasText: "지울 템플릿" }), "삭제")).click();
  await expect(admCount(page)).toHaveText("1");
});

test("A-82 · 두 번째 프로젝트는 첫 프로젝트를 복제한다 — 시스템·템플릿은 안 따라온다", async () => {
  await page.goto("/admin/projects");
  await openAdd(page, "새 프로젝트");
  const copyFrom = page.locator("select[name=copyFrom]");
  await expect(copyFrom.locator("option")).toHaveCount(2);
  await page.fill("input[name=name]", P2.name);
  await page.fill("input[name=key]", P2.key);
  await page.fill("input[name=issuePrefix]", P2.prefix);
  await copyFrom.selectOption({ label: `${P1.name} 설정 복제` });
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${P2.key}/issues`));

  await page.goto(`/p/${P2.key}/admin/platforms`);
  await expect(page.locator("main tbody tr")).toHaveCount(3); // POS 를 지운 그대로
  await page.goto(`/p/${P2.key}/admin/systems`);
  await expect(page.getByText("아직 시스템이 없습니다")).toBeVisible();
  await page.goto(`/p/${P2.key}/admin/rounds`);
  await expect(rowOf(page, "2차")).toHaveCount(0);
  await expect(rowOf(page, "1차")).toHaveCount(1);
  await page.goto(`/p/${P2.key}/admin/templates`);
  await expect(admCount(page)).toHaveText("0");
});

test("A-123 · A-125 · A-126 · A-127 · 상태를 추가하면 전이 규칙에 바로 생기고, 길을 켜야 고를 수 있다", async () => {
  await page.goto(`/p/${P1.key}/admin/statuses`);
  const f = await openAdd(page, "상태 추가");
  await f.locator("input[name=name]").fill("Pending Review");
  await f.locator("select[name=category]").selectOption("PENDING");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByText("'Pending Review' 을 더했습니다")).toBeVisible();
  await expect(admCount(page)).toHaveText("11");
  const row = page.locator('tr[data-status="PENDING_REVIEW"]');
  await expect(row).toContainText("대기");
  // 갈 길이 없다는 안내 (A-125)
  await expect(page.locator(".admin-warn")).toContainText("Pending Review");

  // 전이 규칙 표에 행 · 열이 생겼다 → Open → Pending Review 를 켠다
  await page.goto(`/p/${P1.key}/admin/transitions`);
  // C-76-1 · 상태가 11개면 표가 화면보다 넓다 — 사람이 가로로 굴려 맨 오른쪽 열까지 갈 수 있어야 한다
  //   (Playwright 의 click 은 잘린 칸도 알아서 굴려 누르므로 그것만으로는 못 잡는다)
  const wrap = page.locator(".adm .tablewrap").first();
  const sc = await wrap.evaluate((el) => {
    const before = el.scrollLeft;
    el.scrollLeft = el.scrollWidth;
    return { wider: el.scrollWidth > el.clientWidth, overflowX: getComputedStyle(el).overflowX, moved: el.scrollLeft > before };
  });
  expect(sc).toEqual({ wider: true, overflowX: "auto", moved: true });
  await page.getByRole("button", { name: "Open에서 Pending Review로 허용하기" }).click();
  await expect(page.getByRole("button", { name: "Open에서 Pending Review로 막기" })).toBeVisible();
  await page.goto(`/p/${P1.key}/admin/statuses`);
  await expect(page.locator(".admin-warn")).toHaveCount(0);

  // 이름 바꾸기 (A-126) · 순서 (A-127) — 맨 끝에서 한 칸 위로
  await row.locator("input[aria-label='상태 이름']").fill("In Review");
  await row.locator("input[aria-label='상태 이름']").blur();
  await expect(page.getByText("상태를 저장했습니다")).toBeVisible();
  await page.reload();
  await expect(row.locator("input[aria-label='상태 이름']")).toHaveValue("In Review");
  const before = await page.locator("tbody tr").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-status")));
  await row.getByRole("button", { name: "In Review 위로" }).click();
  await expect.poll(async () => page.locator("tbody tr").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-status"))))
    .toEqual([...before.slice(0, -2), "PENDING_REVIEW", before[before.length - 2]]);
});

test("A-129 · A-130 · 등록 시 기본 상태는 못 지우고, 이슈 없는 상태는 바로 지운다", async () => {
  await page.goto(`/p/${P1.key}/admin/statuses`);
  await expect(page.locator('tr[data-status="OPEN"]').getByRole("button", { name: "삭제" })).toBeDisabled();
  const row = page.locator('tr[data-status="PENDING_REVIEW"]');
  await row.getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog", { name: "In Review 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(admCount(page)).toHaveText("10");
  await expect(page.locator('tr[data-status="PENDING_REVIEW"]')).toHaveCount(0);
  // 전이 규칙의 그 행 · 열도 사라졌다 (Cascade)
  await page.goto(`/p/${P1.key}/admin/transitions`);
  await expect(page.getByRole("button", { name: /Pending Review|In Review/ })).toHaveCount(0);
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
