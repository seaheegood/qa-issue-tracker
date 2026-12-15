/**
 * ③ 이슈 등록 · 세팅 — ①의 프로젝트에 ②의 사람들이 이슈를 올리고 처리한다.
 *
 * QA(한큐에이)가 등록하고 개발(윤개발)에게 맡긴다 → 상태를 Closed 까지 돌린다.
 */
import { stepsOf } from "../src/lib/test-steps";
import { filterToQuery, parseFilter, rangeDates } from "../src/lib/issue-filter";
import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import {
  acceptDialogs, adminCreds, collectErrors, DEV, login, loginAs, logout, P1, pickAndSave, QA, openAdd, rowMenuButton,
} from "./helpers";
import { openXlsx } from "../src/lib/xlsx-read";

test.describe.configure({ mode: "serial" });

let page: Page;
let errors: string[];
const BASE = `/p/${P1.key}/issues`;
const T1 = "로그인 버튼이 두 번 눌린다";
const T2 = "푸터 링크가 깨진다";
const T3 = "검색 결과가 비어 보인다";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  acceptDialogs(page);
  errors = collectErrors(page);
  await loginAs(page, QA.loginId);
});
test.afterAll(async () => {
  await page.close();
});

/** 등록 화면의 필수값을 채운다 (N-01). 플랫폼은 따로 */
async function fillRequired(p: Page, title: string) {
  await p.fill("input[name=title]", title);
  await p.fill("textarea[name=content]", `${title} — 본문`);
  await p.fill("textarea[name=testPath]", "1. 메인 진입\n2. 로그인");
  await p.fill("textarea[name=expected]", "한 번만 처리된다");
  await p.fill("input[name=foundVersion]", "1.0.0");
  await p.fill("input[name=repro]", "100");   // 재현율(%) — 2026-10-19 백분율로 (N-59)
}

/** 템플릿을 고른다 — 폼이 새로 그려진 뒤에 돌아온다 (N-02-1). 그 전에 치면 지워진다 */
async function pickTemplate(p: Page, name: string) {
  await p.getByRole("link", { name }).click();
  await expect(p.getByText(`${name} 템플릿으로 채웠습니다`)).toBeVisible();
}

/** 상태를 바꾼다 — 사유를 주면 팝업(`.notebox`)에 채운다 */
async function changeStatus(p: Page, to: string, opts: { note?: string; version?: string; reason?: string } = {}) {
  const select = p.locator(".dmeta select[name=statusId]");
  // D-70 · 사유가 안 걸린 전이는 팝업 없이 바로 저장된다
  if (!opts.note && !opts.version && !opts.reason) {
    await pickAndSave(p, select, { label: to });
    await expect(p.locator(".dmeta select[name=statusId] option:checked")).toHaveText(to);
    return;
  }
  await select.selectOption({ label: to });
  const box = p.locator(".notebox");
  await expect(box).toBeVisible();
  if (opts.reason) await box.locator("select[name=closeReason]").selectOption(opts.reason);
  if (opts.version) await box.locator("input[name=fixedVersion]").fill(opts.version);
  if (opts.note) await box.locator("textarea[name=note]").fill(opts.note);
  await box.getByRole("button", { name: "확인" }).click();
  await expect(box).toHaveCount(0);
  await expect(p.locator(".dmeta select[name=statusId] option:checked")).toHaveText(to);
}

test("QA 로 로그인하면 첫 프로젝트의 이슈 목록이다 — 이슈 0건", async () => {
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  await expect(page.getByText("0건")).toBeVisible();
});

test("N-30 · 플랫폼을 하나도 안 고르면 서버가 거절한다", async () => {
  await page.goto(`${BASE}/new`);
  await fillRequired(page, "플랫폼 없는 이슈");
  await page.getByRole("button", { name: /^등록/ }).click();
  await expect(page.getByText("재현된 플랫폼을 최소 하나 골라주세요.")).toBeVisible();
  // 거절돼도 쓰던 글은 남는다
  await expect(page.locator("input[name=title]")).toHaveValue("플랫폼 없는 이슈");
});

test("N-02 · 템플릿을 고르면 차수 · 시스템 · 재현 경로가 채워진다", async () => {
  await page.goto(`${BASE}/new`);
  await pickTemplate(page, "웹 회귀");
  await expect(page.locator("select[name=round] option:checked")).toHaveText("2차");
  await expect(page.locator("select[name=system] option:checked")).toHaveText("사용자 웹");
  await expect(page.locator("textarea[name=testPath]")).toHaveValue("1. 메인 진입\n2. 로그인");
});

test("N-09 · 담당자를 정해 등록하면 상세로 간다 — 번호 W-1", async () => {
  await page.goto(`${BASE}/new`);
  await pickTemplate(page, "웹 회귀");
  await fillRequired(page, T1);
  await page.locator("input[name=platform][value=PC]").check();
  await page.locator("select[name=assignee]").selectOption({ label: DEV.name });
  await page.getByRole("button", { name: /^등록/ }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/1$`));
  await expect(page.getByText(`${P1.prefix}-1`).first()).toBeVisible();
  await expect(page.locator("select[aria-label=시스템] option:checked")).toHaveText("사용자 웹");
  await expect(page.locator("select[aria-label=차수] option:checked")).toHaveText("2차");
});

test("N-01-4 · 시스템 없이도 등록된다 — W-2", async () => {
  await page.goto(`${BASE}/new`);
  await fillRequired(page, T2);
  await page.locator("input[name=platform][value=AOS]").check();
  await page.locator("input[name=platform][value=IOS]").check();
  // N-02 · 직전에 등록한 값이 채워져 있다 → 직접 비운다
  await expect(page.locator("select[name=system] option:checked")).toHaveText("사용자 웹");   // 코드는 서버가 매긴다 (A-62-1)
  await page.locator("select[name=system]").selectOption("");
  await page.getByRole("button", { name: /^등록/ }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/2$`));
  await expect(page.locator("select[aria-label=시스템]")).toHaveValue("");
});

test("N-01-7 · 등록 화면 머리에 생성일(오늘)이 보인다", async () => {
  await page.goto(`${BASE}/new`);
  const d = new Date();
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await expect(page.locator(".topbar .page-meta")).toHaveText(`생성일 ${ymd}`);
});

test("N-18 · N-01-5 · N-01-6 · TC 세 칸이 세 칸에 하나씩 · 차수·검출 버전 없이 등록된다 — W-3", async () => {
  await page.goto(`${BASE}/new`);
  // 붙여넣기 — 브라우저의 클립보드 대신 같은 이벤트를 만들어 쏜다 (탭으로 나뉜 세 칸).
  // ⚠️ 화면이 살아나기(hydration) 전에 쏘면 아무도 안 받는다 — «채웠습니다» 가 뜰 때까지 다시 쏜다
  await expect(async () => {
    await page.locator(".tcpaste textarea").evaluate((el) => {
      const dt = new DataTransfer();
      // 엑셀은 여러 줄짜리 셀을 큰따옴표로 감싸 복사한다
      // ★ 한 줄짜리 셀은 안 감싼다 — `"가방"` 처럼 따옴표로 시작해도 원문 그대로 온다 (N-21-1)
      dt.setData("text/plain", "로그인한 상태\t\"1. 검색창에 '가방' 입력\n2. 엔터\"\t\"가방\" 결과 목록이 보인다");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(page.locator(".tc-ok")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator("textarea[name=precondition]")).toHaveValue("로그인한 상태");
  await expect(page.locator("textarea[name=testPath]")).toHaveValue("1. 검색창에 '가방' 입력\n2. 엔터");
  await expect(page.locator("textarea[name=expected]")).toHaveValue('"가방" 결과 목록이 보인다');

  await page.fill("input[name=title]", T3);
  await page.fill("textarea[name=content]", "빈 화면");
  await page.fill("input[name=repro]", "50");
  await page.locator("input[name=platform][value=PC]").check();
  await page.locator("select[name=round]").selectOption("");
  await page.fill("input[name=foundVersion]", "");
  await page.locator("select[name=system]").selectOption("");
  await page.getByRole("button", { name: /^등록/ }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/3$`));

  // 상세 — 칸 그대로 · 머리에 생성 시각까지 (D-01-5)
  await expect(page.locator(".topbar .page-meta")).toHaveText(/^생성일 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(page.locator(".sec", { hasText: "Precondition" }).locator("li")).toHaveText(["로그인한 상태"]);
  await expect(page.locator(".sec", { hasText: "Test Action" }).locator("li")).toHaveText(["검색창에 '가방' 입력", "엔터"]);
  await expect(page.locator("select[aria-label=차수]")).toHaveValue("");
});

test("C-69 · 붙여넣는 자리 둘(TC · 첨부)은 굵은 점선으로 입력칸과 구분된다", async () => {
  await page.goto(`${BASE}/new`);
  for (const sel of [".tcpaste textarea", ".newissue .dropzone"]) {
    const st = await page.locator(sel).first().evaluate((e) => getComputedStyle(e));
    expect(st.borderTopStyle, sel).toBe("dashed");
    expect(st.borderTopWidth, sel).toBe("2px");
  }
});

test("목록 — 두 건이 보이고 검색으로 좁혀진다", async () => {
  await page.goto(BASE);
  await expect(page.getByText(T1)).toBeVisible();
  await expect(page.getByText(T2)).toBeVisible();
  await page.goto(`${BASE}?q=${encodeURIComponent("푸터")}`);
  await expect(page.getByText(T2)).toBeVisible();
  await expect(page.getByText(T1)).toHaveCount(0);
});

test("오른쪽 칸은 고르는 즉시 저장되고 변경 이력에 남는다", async () => {
  await page.goto(`${BASE}/1`);
  await pickAndSave(page, page.locator("select[aria-label=우선순위]"), { label: "Critical" });
  await page.goto(`${BASE}/1?history=1`);
  await expect(page.locator("select[aria-label=우선순위] option:checked")).toHaveText("Critical");
  // 이력 한 줄 — 누가(팀까지) · 무엇을 · 어떻게
  const line = page.locator("ul.hist .hline", { hasText: "Critical" });
  await expect(line).toBeVisible();
  await expect(line.locator(".team-tag")).toHaveText("품질팀");
});

test("코멘트에 @ 로 개발을 부른다 — 작성자의 팀이 함께 찍힌다", async () => {
  await page.goto(`${BASE}/1`);
  const box = page.locator("textarea[name=body]").first();
  await box.click();
  await box.pressSequentially("확인 부탁드립니다 @윤");
  await expect(page.locator(".mention-pop [role=option]", { hasText: DEV.name })).toBeVisible();
  await box.press("Enter");          // 목록이 떠 있으면 Enter 는 사람을 고른다
  await expect(box).toHaveValue(new RegExp(`@${DEV.name}`));
  await page.getByRole("button", { name: "코멘트 등록" }).click();
  await expect(page.locator(".cmt-list, main").getByText("확인 부탁드립니다")).toBeVisible();
});

test("상태 — Open → In Progress → Merge Pending (사유 없이 지나간다)", async () => {
  await page.goto(`${BASE}/1`);
  await changeStatus(page, "In Progress");
  await changeStatus(page, "Merge Pending");
});

test("D-50 · D-64 · Merge Pending → Fixed 는 반영 버전과 Developer Reason 이 있어야 한다", async () => {
  await page.locator(".dmeta select[name=statusId]").selectOption({ label: "Fixed" });
  const box = page.locator(".notebox");
  await expect(box.getByText("Developer Reason")).toBeVisible();
  // 비워 두고 확인 — 브라우저가 막는다
  await box.getByRole("button", { name: "확인" }).click();
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "취소" }).click();

  await changeStatus(page, "Fixed", { version: "1.0.1", note: "더블 클릭 방지 추가" });
});

test("D-46 · D-66 · D-136-2 · D-136-3 · Fixed → Closed 는 사유 코드와 QA Reason — 고르면 사유 칸에 커서 · @ 로 사람을 부른다", async () => {
  await page.locator(".dmeta select[name=statusId]").selectOption({ label: "Closed" });
  const box = page.locator(".notebox");
  const ta = box.locator("textarea[name=note]");
  await expect(ta).toBeFocused();                                   // D-136-3 — Closed 도 사유 칸이 먼저
  await page.keyboard.type("1.0.1 · Chrome 에서 확인 @윤");
  await expect(box.locator(".mention-pop li")).toHaveText([DEV.name]);
  await page.keyboard.press("Enter");                               // 목록이 떠 있으면 Enter 는 사람을 고른다
  await expect(ta).toHaveValue(`1.0.1 · Chrome 에서 확인 @${DEV.name} `);
  await expect(box.locator(".cmt-called")).toContainText(DEV.name);
  await box.getByRole("button", { name: "확인" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.locator(".dmeta select[name=statusId] option:checked")).toHaveText("Closed");
  await page.goto(`${BASE}?status=CLOSED`);
  await expect(page.getByText(T1)).toBeVisible();
  await expect(page.getByText(T2)).toHaveCount(0);
});

test("D-134 · D-134-1 · D-137 · 상태는 머리 버튼과 세부사항 버튼 두 곳에서 같은 값 · 우선순위는 버튼이 아니라 점 + 글자", async () => {
  await page.goto(`${BASE}/1`);   // W-1 은 방금 Closed
  await expect(page.locator(".dmeta .qs-btn.st-pick")).toContainText("Closed");
  await expect(page.locator(".detail-side dl.props dt", { hasText: /^상태$/ })).toHaveCount(1);
  await expect(page.locator(".detail-side .qs-btn.st-pick")).toContainText("Closed");
  // 우선순위 — 테두리 배지가 아니라 목록 칸과 같은 점 + 색 글자
  await expect(page.locator(".dmeta .dpri .pdot")).toHaveCount(1);
  await expect(page.locator(".dmeta .badge")).toHaveCount(0);
});

test("D-135 · D-136 · 활동 — 상태 변경이 사유와 한 칸으로 코멘트와 섞이고, 탭으로 거른다", async () => {
  await page.goto(`${BASE}/1`);
  const act = page.locator(".act");
  // W-1: Open → In Progress → Merge Pending → Fixed → Closed (네 번)
  await expect(act.locator(".act-tabs button", { hasText: "상태 변경" })).toContainText("4");
  const fixed = act.locator(".stc", { hasText: "Merge Pending" }).filter({ hasText: "Fixed" });
  await expect(fixed.locator(".stc-lbl")).toHaveText("Developer Reason");
  await expect(fixed.locator(".stc-body")).toHaveText("더블 클릭 방지 추가");
  const closed = act.locator(".stc", { hasText: "Closed (QA확인완료)" });
  await expect(closed.locator(".stc-body")).toHaveText(`1.0.1 · Chrome 에서 확인 @${DEV.name}`);
  await expect(closed.locator(".stc-body .mention")).toHaveText(`@${DEV.name}`);   // D-136-2 — 코멘트처럼 강조
  await expect(act.locator(".stc").getByRole("button", { name: /답글/ })).toHaveCount(0);   // 사유엔 답글이 없다
  await expect(act.locator(".stc.slim")).toHaveCount(2);                                      // 사유 없던 두 번은 한 줄

  await act.locator(".act-tabs button", { hasText: "상태 변경" }).click();
  await expect(act.locator(".act-item[data-kind=c]:visible")).toHaveCount(0);
  await expect(act.locator(".act-form")).toBeHidden();
  await act.locator(".act-tabs button", { hasText: "코멘트" }).click();
  await expect(act.locator(".stc:visible")).toHaveCount(0);
  await expect(act.locator(".act-form")).toBeVisible();
});

test("D-136-1 · 상태 사유는 바꾼 사람이 활동에서 고친다 — «수정됨» · 비울 수 없다 · 원래 글은 변경 이력에", async () => {
  await page.goto(`${BASE}/1`);
  const card = page.locator(".act .stc", { hasText: "Developer Reason" });
  await card.getByRole("button", { name: "수정" }).click();
  const ta = card.locator("textarea[name=note]");
  await ta.fill(" ");
  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.locator(".login-error")).toContainText("비울 수는 없습니다");
  await ta.fill("더블 클릭 방지 추가 · 결제 버튼에도 같은 처리");
  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.locator("textarea")).toHaveCount(0);
  await expect(card.locator(".stc-body")).toHaveText("더블 클릭 방지 추가 · 결제 버튼에도 같은 처리");
  await expect(card.locator(".stc-lbl")).toContainText("수정됨");
  // 두 번째로 고쳐도 저장하면 닫힌다 — 결과가 또 «성공» 이어도 (2026-12-04 · lint 정리로 닫는 방식을 바꿨다)
  await card.getByRole("button", { name: "수정" }).click();
  await ta.fill(`더블 클릭 방지 추가 · 결제 버튼에도 같은 처리 · 재확인 @${DEV.name}`);   // D-136-2 — 고치며 새로 부른다
  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.locator("textarea")).toHaveCount(0);
  await expect(card.locator(".stc-body")).toHaveText(`더블 클릭 방지 추가 · 결제 버튼에도 같은 처리 · 재확인 @${DEV.name}`);
  // 원래 «상태 변경» 줄은 그대로 · 고친 기록이 고칠 때마다 따로 남는다
  await page.goto(`${BASE}/1?history=1`);
  const row = page.locator("ul.hist li", { hasText: "상태 사유 수정" });
  await expect(row).toHaveCount(2);
  await row.first().locator("summary").click();
  await expect(row.first()).toContainText("더블 클릭 방지 추가");
  await expect(page.locator("ul.hist .hnote", { hasText: /^더블 클릭 방지 추가$/ })).toHaveCount(1);
});

test("D-01-6 · Test Action 을 적은 모양대로 읽는다 — 빈 줄 = 묶음(번호 1부터) · 번호 없는 첫 줄 = 소제목 · 예전 글은 그대로", async () => {
  const ta = "[케이스 1 — 음수]\n1. 진입\n2. '-1' 입력\n3. 저장\n\n[케이스 2 — 소수점]\n1. 진입\n2. '1.5' 입력";
  expect(stepsOf(null, ta).actionGroups).toEqual([
    { title: "[케이스 1 — 음수]", items: ["진입", "'-1' 입력", "저장"] },
    { title: "[케이스 2 — 소수점]", items: ["진입", "'1.5' 입력"] },
  ]);
  // 빈 줄 없이 이어 적어도 «번호 없는 줄 + 번호 줄» 에서 나뉜다
  expect(stepsOf(null, "[A]\n1. a\n2. b\n[B]\n1. c").actionGroups).toEqual([{ title: "[A]", items: ["a", "b"] }, { title: "[B]", items: ["c"] }]);
  // 예전 글 — 번호 없는 두 줄 · 번호 두 줄 · 머리말 한 칸 — 는 예전과 같다
  expect(stepsOf(null, "판매자 센터 > 반품 접수\n수거 완료 처리").actionGroups).toEqual([{ items: ["판매자 센터 > 반품 접수", "수거 완료 처리"] }]);
  expect(stepsOf(null, "1. 메인 진입\n2. 로그인").actionGroups).toEqual([{ items: ["메인 진입", "로그인"] }]);
  const old = stepsOf(null, "[사전조건]\n1. 로그인\n[수행]\n1. 메뉴\n2. 클릭");
  expect(old.preGroups).toEqual([{ items: ["로그인"] }]);
  expect(old.actionGroups).toEqual([{ items: ["메뉴", "클릭"] }]);
});

test("D-138 · 속성 칸 — 넓으면 오른쪽, 좁으면 «세부사항» 한 줄로 접히고 펼친다 (전체 화면 · 패널)", async () => {
  await page.goto(`${BASE}/1`);
  await page.evaluate(() => localStorage.removeItem("pt-details"));
  await expect(page.locator(".side-toggle")).toBeHidden();               // 1280px — 오른쪽 칸
  await expect(page.locator(".detail-side dl.props.editable")).toBeVisible();

  await page.setViewportSize({ width: 900, height: 720 });
  await page.reload();
  await expect(page.locator(".side-toggle")).toBeVisible();
  await expect(page.locator(".side-sum")).toHaveText(/\S/);
  await expect(page.locator(".detail-side dl.props.editable")).toBeHidden();
  await page.locator(".side-toggle").click();
  await expect(page.locator(".detail-side dl.props.editable")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => localStorage.removeItem("pt-details"));

  // 패널 — 기본 폭(520)이면 접히고, 넓히면(820↑) 오른쪽 칸
  await page.goto(`${BASE}?peek=1`);
  await expect(page.locator(".peek .side-toggle")).toBeVisible();
  await expect(page.locator(".peek .detail-side dl.props.editable")).toBeHidden();
  await page.evaluate(() => document.documentElement.style.setProperty("--peek-w", "880px"));
  await expect(page.locator(".peek .side-toggle")).toBeHidden();
  await expect(page.locator(".peek .detail-side dl.props.editable")).toBeVisible();
  await page.evaluate(() => document.documentElement.style.removeProperty("--peek-w"));
});

test("엑셀로 내려받는다", async () => {
  const res = await page.request.get(`/api/issues/export?p=${P1.key}&closed=1`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("spreadsheetml");
  expect((await res.body()).length).toBeGreaterThan(1000);
});

test("D-117 · D-120 · D-121 · 등록한 사람은 자기 이슈를 삭제할 수 있다 — 실제로 지워지고 번호 주소는 없는 이슈가 된다", async () => {
  await page.goto(`${BASE}/2`);
  await page.locator("summary.ddel-btn").click();
  await expect(page.locator(".ddel-pop")).toContainText("되돌릴 수 없습니다");
  await page.getByRole("button", { name: "삭제합니다" }).click();
  // ★ 2026-11-17 — 숨기기가 아니라 실제 삭제. 지우면 목록으로 간다 (D-120)
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  await page.goto(`${BASE}/2`);
  await expect(page.getByRole("heading", { name: "이 주소에는 아무것도 없습니다" })).toBeVisible();
  await page.goto(`${BASE}?closed=1`);   // 종결 포함 (목록 기본은 종결 제외)
  await expect(page.getByText(T1)).toBeVisible();
  await expect(page.getByText(T2)).toHaveCount(0);
});

// ── 중복 확인 (2026-10-29 · FB-014 · docs/29 v2) ───────────────────────────
// 여기까지 오면 W-1(T1) 은 Closed, W-2(T2) 는 지워졌고, W-3(T3) 은 Open 이다.

/** W-3 의 네 칸 — 위 N-18 테스트가 TC 붙여넣기로 넣은 값 */
const W3 = {
  title: T3, precondition: "로그인한 상태",
  testPath: "1. 검색창에 '가방' 입력\n2. 엔터", expected: '"가방" 결과 목록이 보인다',
};

/** 네 칸 + 나머지 필수값을 채운다. 등록은 누르지 않는다 */
async function fillFour(p: Page, f: { title: string; precondition: string; testPath: string; expected: string }) {
  await p.goto(`${BASE}/new`);
  await p.fill("input[name=title]", f.title);
  await p.fill("textarea[name=precondition]", f.precondition);
  await p.fill("textarea[name=testPath]", f.testPath);
  await p.fill("textarea[name=expected]", f.expected);
  await p.fill("textarea[name=content]", "중복 확인 — 본문은 견주지 않는다");
  await p.fill("input[name=repro]", "100");
  await p.locator("input[name=platform][value=PC]").check();
}

test("N-81 · N-82 · 제목을 치면 비슷한 이슈가 제목 아래에 뜬다 — 새 탭 링크 · 지운 이슈는 안 뜬다", async () => {
  await page.goto(`${BASE}/new`);
  await page.fill("input[name=title]", "검색 결과 화면이 비어 보임");
  const box = page.getByTestId("similar");
  await expect(box).toBeVisible();
  const row = box.locator("a", { hasText: `${P1.prefix}-3` });
  await expect(row).toContainText(T3);
  await expect(row).toHaveAttribute("target", "_blank");
  // 아직 네 칸이 같지 않다 — 빨간 박스는 없다
  await expect(page.getByTestId("dupbox")).toHaveCount(0);

  // 지운 W-2(T2) 와 거의 같은 제목 — 후보에 안 나온다 (N-77)
  await page.fill("input[name=title]", "푸터 링크가 깨짐");
  await expect(page.getByTestId("similar")).toHaveCount(0);
});

test("N-76 · N-78 · N-79 · N-83 · 네 칸이 같으면 누르기 전에 알리고, 눌러도 등록되지 않는다 — 적은 값은 남는다", async () => {
  // 빈칸 · 줄바꿈 차이만 다르게 — 같은 이슈로 본다 (N-76)
  await fillFour(page, { ...W3, title: `  ${T3}  `, testPath: "1. 검색창에 '가방' 입력\n\n2.  엔터  " });
  const box = page.getByTestId("dupbox");
  await expect(box).toContainText("등록하면 거절됩니다");
  await expect(box).toContainText(`${P1.prefix}-3`);
  await expect(page.getByTestId("similar").locator("a", { hasText: `${P1.prefix}-3` })).toContainText("완전 일치");

  await page.getByRole("button", { name: /^등록/ }).click();
  await expect(box).toContainText("등록하지 않았습니다");
  await expect(page).toHaveURL(new RegExp(`${BASE}/new`));
  await expect(page.locator("input[name=title]")).toHaveValue(`  ${T3}  `);
  await expect(page.locator("textarea[name=expected]")).toHaveValue(W3.expected);

  // 한 칸이라도 다르면 경고가 사라진다 — 문장부호 하나도 다른 이슈다
  await page.fill("textarea[name=expected]", `${W3.expected}.`);
  await expect(box).toHaveCount(0);
});

test("N-79 · 원본이 닫혔으면 Reopen 을 안내하며 막는다", async () => {
  // W-1 — 템플릿(Precondition 없음) + fillRequired 의 값 · 지금 Closed
  await fillFour(page, { title: T1, precondition: "", testPath: "1. 메인 진입\n2. 로그인", expected: "한 번만 처리된다" });
  await page.getByRole("button", { name: /^등록/ }).click();
  const box = page.getByTestId("dupbox");
  await expect(box).toContainText("등록하지 않았습니다");
  await expect(box).toContainText("닫힌 이슈와 같습니다");
  await expect(box).toContainText("Reopen");
  await expect(box.getByRole("link", { name: `${P1.prefix}-1 열기 ↗` })).toHaveAttribute("href", `${BASE}/1`);
});

test("N-77 · N-78 · 지운 이슈와 같으면 등록된다 — 막힌 등록은 번호를 쓰지 않는다 (W-4)", async () => {
  // W-2(T2) 의 네 칸 — 지웠으므로 비교 대상이 아니다. 번호 2 는 돌아오지 않는다 (D-117-1)
  await fillFour(page, { title: T2, precondition: "", testPath: "1. 메인 진입\n2. 로그인", expected: "한 번만 처리된다" });
  await expect(page.getByTestId("dupbox")).toHaveCount(0);
  await page.getByRole("button", { name: /^등록/ }).click();
  // 앞에서 두 번 막혔지만 번호는 3 다음인 4 다 — 막힌 등록은 채번 전에 돌아간다 (N-78)
  await expect(page).toHaveURL(new RegExp(`${BASE}/4$`));
});

test("N-84 · D-16-4 · 본문을 고치면 지문도 바뀐다 — 고친 뒤의 네 칸으로 막는다 · 저장 줄은 첨부 칸 아래", async () => {
  // W-4 의 기대 결과를 고친다 → 옛 네 칸으로는 이제 안 막히고, 새 네 칸으로 막힌다
  await page.goto(`${BASE}/4`);
  await expect(page.locator(".ie-foot-slot")).toBeHidden();               // 읽는 중엔 저장 줄이 없다
  await page.locator("summary.edit-btn").click();
  await page.locator(".edit-wrap textarea[name=expected]").fill("푸터 링크가 열린다");
  // D-16-4 — 저장 버튼은 폼 밖, 첨부 칸 **아래**의 자리에 있다(포털 · `form=`)
  const save = page.locator(".ie-foot-slot button[type=submit]");
  await expect(save).toBeVisible();
  // 문서 순서로 본다 — 화면 위치는 sticky 라 첨부 칸보다 위(화면 바닥)에 붙어 있을 수 있다
  const after = await page.evaluate(() => {
    const att = document.querySelector(".sec--att")!, slot = document.querySelector(".ie-foot-slot")!;
    return !!(att.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(after).toBe(true);
  const box = await save.boundingBox();                                    // 그리고 화면 안에 보인다
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await save.click();
  await expect(page.locator(".dread")).toContainText("푸터 링크가 열린다");

  await fillFour(page, { title: T2, precondition: "", testPath: "1. 메인 진입\n2. 로그인", expected: "푸터 링크가 열린다" });
  await expect(page.getByTestId("dupbox")).toContainText(`${P1.prefix}-4`);
});

// ── Cancelled (2026-11-16 · D-130) · 전체 선택 (U-15) ─────────────────────────
// 여기까지 오면 W-1 Closed · W-2 지움 · W-3 Open · W-4 Open(제목 T2). W-4 를 쓴다 — 뒤 단계(04~06)는 W-1 · W-3 만 쓴다.

test("D-130 · Cancelled 는 종결 사유 없이 Cancel Reason 만 받고, 종결로 셈하고, Reopened 로 돌아온다", async () => {
  await page.goto(`${BASE}/4`);
  await page.locator(".dmeta select[name=statusId]").selectOption({ label: "Cancelled" });
  const box = page.locator(".notebox");
  await expect(box.getByText("Cancel Reason")).toBeVisible();
  await expect(box.locator("select[name=closeReason]")).toHaveCount(0);   // «Cancelled + QA확인완료» 는 없다
  await box.getByRole("button", { name: "확인" }).click();                // 비워 두면 브라우저가 막는다
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "취소" }).click();

  await changeStatus(page, "Cancelled", { note: "기획에서 요구 철회 — PM 결정" });

  // 미해결 목록에서는 빠지고, 상태 필터 · 사이드바 «종결» 아래에 나온다 (기본은 이제 전체라 `open=1` 로 · I-102)
  await page.goto(`${BASE}?open=1`);
  await expect(page.getByText(T2)).toHaveCount(0);
  await page.goto(`${BASE}?status=CANCELLED`);
  await expect(page.getByText(T2)).toBeVisible();
  await expect(page.locator(".subnav a", { hasText: "Cancelled" })).toContainText("1");

  // 되살리기 — Cancelled → Reopened (QA Reason)
  await page.goto(`${BASE}/4`);
  await changeStatus(page, "Reopened", { note: "다음 차수 범위로 다시 들어옴" });
});

test("D-130 · Closed 에서는 Cancelled 로 갈 수 없다", async () => {
  await page.goto(`${BASE}/1`);   // W-1 은 Closed
  await expect(page.locator(".dmeta select[name=statusId] option", { hasText: "Cancelled" })).toHaveCount(0);
});

test("U-15 · U-06 · 머리줄 체크로 이 쪽 전부 고르고, 일괄로 한꺼번에 바꾼다", async () => {
  await page.goto(`${BASE}?open=1`);   // 미해결 — W-3(Open) · W-4(Reopened) (기본은 이제 전체 · I-102)
  const rows = page.locator("input.row-check");
  const all = page.locator("input.row-check-all");
  await expect(rows).toHaveCount(2);

  await all.check();
  await expect(page.locator(".bk-n")).toHaveText("2");
  for (const c of await rows.all()) await expect(c).toBeChecked();

  // 하나 풀면 «일부» 표시(-)
  await rows.first().uncheck();
  await expect(page.locator(".bk-n")).toHaveText("1");
  expect(await all.evaluate((e) => (e as HTMLInputElement).indeterminate)).toBe(true);

  // 다시 누르면 전부 — 그대로 일괄 편집
  await all.check();
  await expect(page.locator(".bk-n")).toHaveText("2");
  await page.locator("details.bulk > summary").click();
  await page.locator("form#bulk select[name=field]").selectOption("priority");
  await page.locator("form#bulk select[name=value]").selectOption({ label: "Minor" });
  await page.getByRole("button", { name: "2건 바꾸기" }).click();
  await expect(page.locator(".bk-done")).toBeVisible();

  await page.goto(`${BASE}?open=1`);
  await expect(page.locator(".row .pri", { hasText: "Minor" })).toHaveCount(2);
  await expect(page.locator("input.row-check-all")).not.toBeChecked();   // 새로 그린 쪽은 아무것도 안 골랐다
});

// ── 기간 필터 (I-92~I-94) · 사이드탭 (I-73 · I-73-2) — 2026-11-16 ────────────────────
const kst = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
const TODAY = kst(new Date());
const TOMORROW = kst(new Date(Date.now() + 86_400_000));

/** 엑셀로 내려받아 행 수를 센다 (머리글 포함) */
async function exportRows(p: Page, query: string) {
  const res = await p.request.get(`/api/issues/export?p=${P1.key}&${query}`);
  expect(res.status()).toBe(200);
  const wb = openXlsx(Buffer.from(await res.body()));
  return wb.readSheet(wb.sheets[0].name).rowCount;
}

test("I-92 · I-93 · 기간(등록일 · 수정일)으로 걸러지고, 엑셀도 같은 기간이다", async () => {
  await page.goto(`${BASE}?open=1&from=${TODAY}`);               // 미해결 — W-3 · W-4 둘 다 오늘 등록
  await expect(page.locator("input.row-check")).toHaveCount(2);
  await expect(page.locator(".ddbox.on", { hasText: "기간" })).toContainText("등록일");

  await page.goto(`${BASE}?open=1&from=${TOMORROW}`);
  await expect(page.locator("input.row-check")).toHaveCount(0);

  await page.goto(`${BASE}?open=1&date=updated&from=${TODAY}&to=${TODAY}`);
  await expect(page.locator("input.row-check")).toHaveCount(2);
  await expect(page.locator(".ddbox.on", { hasText: "기간" })).toContainText("수정일");

  // 엑셀 — 화면과 같은 조건 (X-02). 오늘 2건 · 내일 0건 → 행 수 차이가 2
  const today = await exportRows(page, `open=1&from=${TODAY}`);
  const none = await exportRows(page, `open=1&from=${TOMORROW}`);
  expect(today - none).toBe(2);
});

test("I-94 · 기간 메뉴로 걸면 다른 필터는 그대로 남고, × 로 풀린다", async () => {
  await page.goto(`${BASE}?priority=MINOR`);
  const box = page.locator(".ddbox", { hasText: "기간" });
  await box.locator("summary").click();
  await box.locator("input[name=from]").fill(TODAY);
  await box.locator("input[name=to]").fill(TODAY);
  await box.getByRole("button", { name: "적용" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${TODAY}`));
  await expect(page).toHaveURL(/priority=MINOR/);
  await expect(page.locator("input.row-check")).toHaveCount(2);

  await page.locator(".ddbox.on", { hasText: "기간" }).locator(".dd-x").click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(page).toHaveURL(/priority=MINOR/);
});

test("I-94-1 · 빠른 선택은 날짜가 아니라 «오늘» 을 남긴다 — 저장된 필터를 다음 날 열어도 그날 기준", async () => {
  await page.goto(`${BASE}?priority=MINOR`);
  const box = page.locator(".ddbox", { hasText: "기간" });
  await box.locator("summary").click();
  await box.getByRole("link", { name: "오늘", exact: true }).click();
  await expect(page).toHaveURL(/range=today/);
  await expect(page).not.toHaveURL(/from=|to=/);                 // 날짜를 박지 않는다
  await expect(page.locator(".ddbox.on", { hasText: "기간" })).toContainText("등록일 오늘");
  await expect(page.locator("input.row-check")).toHaveCount(2);  // 오늘 등록한 Minor 2건 — 날짜로 건 I-94 와 같다

  // 저장된 필터에도 «오늘» 이 그대로 — 날짜로 바뀌어 저장되지 않는다
  const saved = filterToQuery(parseFilter(Object.fromEntries(new URL(page.url()).searchParams)));
  expect(saved).toContain("range=today");
  expect(saved).not.toMatch(/from=|to=/);

  // «다음 날» 에 연 것처럼 — 같은 주소의 날짜는 연 날로 다시 센다 (어제 등록한 이슈는 없으니 내일 기준이면 0건)
  const tomorrow = new Date(Date.now() + 86_400_000);
  expect(rangeDates("today", tomorrow)).toEqual({ from: TOMORROW, to: TOMORROW });
  expect(rangeDates("7d", new Date("2026-12-07T01:00:00+09:00"))).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  expect(rangeDates("month", new Date("2026-12-07T01:00:00+09:00"))).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  expect(rangeDates("today", new Date("2026-12-06T23:30:00+09:00"))).toEqual({ from: "2026-12-06", to: "2026-12-06" });   // 한국 시각 자정 전

  // 엑셀도 같은 «오늘»
  expect(await exportRows(page, "priority=MINOR&range=today")).toBe(await exportRows(page, `priority=MINOR&from=${TODAY}&to=${TODAY}`));
  // 날짜 칸을 직접 고쳐 적용하면 그때부터 고정 기간
  // (링크로 옮겨 와도 메뉴가 열린 채 남을 수 있다 — 닫혀 있을 때만 연다)
  const on = page.locator(".ddbox.on", { hasText: "기간" });
  await expect(on.locator("a.on", { hasText: "오늘" })).toHaveCount(1);   // 메뉴에서 고른 것이 표시된다
  if (!(await on.locator("details").evaluate((d) => (d as HTMLDetailsElement).open))) await on.locator("summary").click();
  await expect(on.locator("input[name=from]")).toHaveValue(TODAY);         // 날짜 칸엔 지금 센 날짜
  await on.getByRole("button", { name: "적용" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${TODAY}`));
  await expect(page).not.toHaveURL(/range=/);
});

test("I-73 · I-73-2 · 사이드탭은 목록 위에 뜨고 목록 폭은 그대로 · 열린 줄에 표시", async () => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(BASE);
  const headW = await page.locator(".row-head").evaluate((e) => e.getBoundingClientRect().width);

  await page.goto(`${BASE}?peek=3`);
  await expect(page.locator("aside.peek")).toBeVisible();
  expect(await page.locator("aside.peek").evaluate((e) => getComputedStyle(e).position)).toBe("fixed");
  expect(await page.locator(".row-head").evaluate((e) => e.getBoundingClientRect().width)).toBe(headW);
  await expect(page.locator(".row-wrap--peek")).toHaveCount(1);
  await expect(page.locator(".row-wrap--peek")).toContainText(`${P1.prefix}-3`);

  // 다른 줄을 열면 표시가 옮겨 간다
  await page.goto(`${BASE}?peek=4`);
  await expect(page.locator(".row-wrap--peek")).toContainText(`${P1.prefix}-4`);
  await expect(page.locator(".row-wrap--peek")).toHaveCount(1);
});

test("D-110-7 · 사이드탭을 내려 둔 채 다른 이슈를 고르면 맨 위부터 보인다", async () => {
  await page.setViewportSize({ width: 1400, height: 600 });     // 내용이 패널보다 길게
  await page.goto(`${BASE}?peek=3`);
  const sc = page.locator("aside.peek .peek-scroll");
  await expect(sc).toContainText(`${P1.prefix}-3`);
  await sc.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  expect(await sc.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
  // 목록의 다른 줄을 눌러 연다 (사람이 하는 그대로)
  await page.locator(".row-wrap", { hasText: `${P1.prefix}-4` }).locator("a").first().click();
  await expect(page).toHaveURL(/peek=4/);
  await expect(sc).toContainText(`${P1.prefix}-4`);
  await expect.poll(() => sc.evaluate((el) => el.scrollTop)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("D-110-6 · Esc 로 사이드탭을 닫는다 — 필터는 남고, 글을 쓰는 중이나 사유 창이 떠 있으면 그것이 먼저", async () => {
  await page.goto(`${BASE}?open=1&peek=3`);
  await expect(page.locator("aside.peek")).toBeVisible();
  // 코멘트를 쓰는 중이면 닫지 않는다
  const ta = page.locator(".peek .act textarea").first();
  await ta.fill("쓰는 중");
  await ta.press("Escape");
  await expect(page.locator("aside.peek")).toBeVisible();
  await expect(ta).toHaveValue("쓰는 중");
  await ta.fill("");
  // 사유 창이 떠 있으면 Esc 는 그 창의 취소
  await page.locator(".peek .dmeta select[name=statusId]").selectOption({ label: "Demand" });
  await expect(page.locator(".peek .notebox.popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".peek .notebox.popover")).toHaveCount(0);
  await expect(page.locator("aside.peek")).toBeVisible();
  // 이제 Esc — 패널만 닫히고 걸어 둔 조건은 그대로
  await page.locator(".peek .dtitle").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("aside.peek")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${BASE}\\?open=1$`));
});

test("X-28 · X-29 · cols 로 고른 열 · 순서대로 나오고, 없거나 모르는 이름이면 기본 25열", async () => {
  const head = async (q: string) => {
    const res = await page.request.get(`/api/issues/export?p=${P1.key}&${q}`);
    const wb = openXlsx(Buffer.from(await res.body()));
    return wb.readSheet(wb.sheets[0].name).rows[0].filter(Boolean);
  };
  expect(await head("cols=title,seq,status")).toEqual(["이슈타이틀", "No.", "이슈현황"]);
  expect(await head("cols=nope,title,title")).toEqual(["이슈타이틀"]);
  expect((await head("cols=nope")).length).toBe(25);
  expect((await head("closed=1")).length).toBe(25);
});

test("X-27 · X-30 · 엑셀을 누르면 열 고르기 창 — 고르고 순서를 바꿔 받고, 다음에 그대로 열린다", async () => {
  await page.goto(BASE);
  await page.locator("a.btn-export").click();
  const dlg = page.getByRole("dialog", { name: "엑셀로 받을 열" });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator("li input[type=checkbox]")).toHaveCount(25);

  await dlg.getByRole("button", { name: "모두 해제" }).click();
  await expect(dlg.getByRole("button", { name: "내려받기" })).toBeDisabled();
  await dlg.locator('li[data-key="seq"] input').check();
  await dlg.locator('li[data-key="title"] input').check();
  // 이슈타이틀을 맨 위로 — ↑ 를 일곱 번 (8번째 → 1번째)
  for (let k = 0; k < 7; k++) await dlg.getByRole("button", { name: "이슈타이틀 위로" }).click();
  await expect(dlg.locator("li").first()).toHaveAttribute("data-key", "title");

  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    dlg.getByRole("button", { name: "내려받기" }).click(),
  ]);
  const wb = openXlsx(readFileSync((await dl.path())!));
  expect(wb.readSheet(wb.sheets[0].name).rows[0].filter(Boolean)).toEqual(["이슈타이틀", "No."]);
  await expect(dlg).toHaveCount(0);

  // 다시 열면 지난번 고른 그대로 — 2개 켜짐 · 이슈타이틀이 맨 위
  await page.locator("a.btn-export").click();
  await expect(dlg.locator("li input:checked")).toHaveCount(2);
  await expect(dlg.locator("li").first()).toHaveAttribute("data-key", "title");
  await dlg.getByRole("button", { name: "기본값으로" }).click();
  await expect(dlg.locator("li input:checked")).toHaveCount(25);
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
});

test("I-88-4 · I-88-6 · 사이드바 — 클릭 = 그것만 · ⌘/Ctrl+클릭 = 더하기 · 묶음 이름 · 전체 = 상태만 해제", async () => {
  await page.goto(`${BASE}?priority=MINOR`);
  const all = page.locator(".subnav a.subitem").filter({ has: page.locator(".sn", { hasText: /^전체$/ }) });
  const onStatus = page.locator(".subnav .subgroup a.subitem.on");
  const item = (name: string) => page.locator(".subnav a.subitem", { hasText: name }).first();

  // ★ 2026-11-19 — 상태를 안 골랐으면 «전체» 만 켜지고 상태 줄은 아무것도 강조하지 않는다
  await expect(all).toHaveClass(/\bon\b/);
  await expect(onStatus).toHaveCount(0);

  await item("Open").click();                           // 클릭 = 그것만 · 다른 필터는 그대로
  await expect(page).toHaveURL(/status=OPEN(&|$)/);
  await expect(page).toHaveURL(/priority=MINOR/);
  await expect(onStatus).toHaveCount(1);
  await expect(all).not.toHaveClass(/\bon\b/);

  await item("Reopened").click({ modifiers: ["Meta"] });   // ⌘ = 더하기
  await expect(page).toHaveURL(/status=OPEN%2CREOPENED|status=OPEN,REOPENED/);
  await expect(onStatus).toHaveCount(2);
  await item("Reopened").click({ modifiers: ["Control"] }); // Ctrl = 빼기 (맥에선 오른쪽 클릭으로 오는 것도 받는다)
  await expect(onStatus).toHaveCount(1);

  await item("Open").click();                           // 그것만인 걸 한 번 더 = 전체
  await expect(page).not.toHaveURL(/status=/);
  await expect(all).toHaveClass(/\bon\b/);

  // 묶음 이름 — 클릭 = 그 묶음만 · ⌘ = 묶음 더하기 · 빼기
  await page.locator(".subnav a.subcat-link", { hasText: "미해결" }).click();
  await expect(page).toHaveURL(/status=OPEN%2CIN_PROGRESS%2CMERGE_PENDING%2CREOPENED/);
  await page.locator(".subnav a.subcat-link", { hasText: "종결" }).click({ modifiers: ["Meta"] });
  await expect(page).toHaveURL(/CLOSED%2CCANCELLED/);
  await page.locator(".subnav a.subcat-link", { hasText: "종결" }).click({ modifiers: ["Meta"] });
  await expect(page).not.toHaveURL(/CLOSED/);

  await all.click();                                    // 전체 = 상태만 푼다 (다른 필터는 남는다)
  await expect(page).not.toHaveURL(/status=/);
  await expect(page).toHaveURL(/priority=MINOR/);
});

test("I-95 · I-96 · I-97 · I-98 · 목록의 상태 칸을 눌러 그 자리에서 바꾼다 — 사유가 필요하면 작은 창", async () => {
  await page.goto(BASE);
  // 상태 칸 켜기 (꺼져 있으면)
  const btn = page.locator(".row-wrap", { hasText: T2 }).locator(".qs-btn");
  if (!(await btn.isVisible())) {
    await page.locator("summary", { hasText: "컬럼" }).click();
    await page.locator(".cols-item", { hasText: /^✓?상태$/ }).click();
    await page.keyboard.press("Escape");
  }
  await expect(btn).toHaveText("Reopened");          // W-4 — 위 Cancelled 테스트가 Reopened 로 돌려 뒀다
  const url = page.url();

  // 사유 없는 길 — 고르면 바로 저장, 줄은 안 열린다
  await btn.click();
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("Reopened 에서 바꿀 상태");
  await expect(menu.getByRole("menuitem", { name: "Fixed" })).toHaveCount(0);   // 전이 규칙에 없는 길
  await menu.getByRole("menuitem", { name: "In Progress" }).click();
  await expect(page.getByText(`${P1.prefix}-4 상태를 In Progress 로 바꿨습니다`)).toBeVisible();
  await expect(btn).toHaveText("In Progress");
  expect(page.url()).toBe(url);
  await expect(page.locator("aside.peek")).toHaveCount(0);

  // 사유가 필요한 길 — 종결 사유 + 메모 창
  await btn.click();
  await expect(menu.getByRole("menuitem", { name: /Closed/ })).toContainText("사유");
  await menu.getByRole("menuitem", { name: /Closed/ }).click();
  const pop = page.getByRole("dialog", { name: "In Progress → Closed" });
  await expect(pop.locator("select[name=closeReason]")).toHaveValue("QA_CONFIRMED");
  await expect(pop.locator("textarea[name=note]")).toBeFocused();          // D-136-3
  await page.keyboard.type("@윤");
  await expect(pop.locator(".mention-pop li")).toHaveText([DEV.name]);   // D-136-2
  await page.keyboard.press("Escape");                                     // Esc 는 후보 목록만 닫는다 — 창은 남는다
  await expect(pop.locator(".mention-pop")).toHaveCount(0);
  await expect(pop).toBeVisible();
  await pop.locator("textarea[name=note]").fill("");
  await pop.locator("select[name=closeReason]").selectOption("NOT_AN_ISSUE");
  await pop.getByRole("button", { name: "확인" }).click();
  await expect(pop).toBeVisible();                     // 이슈 아님은 메모 필수 — 브라우저가 막는다
  await pop.locator("textarea[name=note]").fill("사양대로 동작");
  await pop.getByRole("button", { name: "확인" }).click();
  await expect(pop).toHaveCount(0);
  // 기본 목록은 이제 전체라 줄은 남고, 상태 칸이 Closed 로 바뀐다 (I-102)
  await expect(page.locator(".row-wrap", { hasText: T2 }).locator(".qs-btn")).toContainText("Closed");
  await page.goto(`${BASE}/4?history=1`);
  await expect(page.locator("ul.hist .hline", { hasText: "Closed" }).first()).toContainText("이슈 아님");
  await page.goto(BASE);   // 이력 창을 닫고 다음 단계로
});

test("I-95-1 · 화면 아래쪽 줄의 상태 메뉴는 위로 열린다 — 잘리지 않고 끝 항목까지 누를 수 있다", async () => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto(BASE);
  const row = page.locator(".row-wrap").last();
  const btn = row.locator(".qs-btn");
  // 그 줄을 화면 맨 아래에 붙인다 — 아래로는 메뉴가 들어갈 자리가 없다
  await row.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await btn.click();
  const menu = page.locator(".qs-menu");
  await expect(menu).toBeVisible();
  const r = await menu.evaluate((el) => ({ ...el.getBoundingClientRect().toJSON(), side: (el as HTMLElement).dataset.side }));
  const b = (await btn.boundingBox())!;
  expect(r.side).toBe("up");
  expect(r.bottom).toBeLessThanOrEqual(b.y);            // 단추 위에
  expect(r.top).toBeGreaterThanOrEqual(0);
  // 끝 항목이 화면 안에 있다 (예전엔 화면 밖으로 잘렸다)
  const last = await menu.locator(".qs-it").last().boundingBox();
  if (last) expect(last.y + last.height).toBeLessThanOrEqual(480);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
});

/** zip 안의 파일 이름들 — 중앙 디렉터리(0x02014b50)를 읽는다 */
function zipNames(buf: Buffer): string[] {
  const names: string[] = [];
  for (let i = 0; i + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const n = buf.readUInt16LE(i + 28), x = buf.readUInt16LE(i + 30), c = buf.readUInt16LE(i + 32);
    names.push(buf.subarray(i + 46, i + 46 + n).toString("utf-8"));
    i += 45 + n + x + c;
  }
  return names;
}

test("X-31 · X-32 · X-33 · X-34 · 첨부가 있는 이슈는 창 오른쪽에 뜨고, 체크한 것은 번호 폴더째 zip 으로 함께 받는다", async () => {
  // W-3 에 본문 첨부 둘 — 같은 이름이면 (2) 가 붙어야 한다 (X-36)
  await page.goto(`${BASE}/3`);
  await page.locator("summary.edit-btn").click();
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  await page.locator(".att-upload input[name=files]").setInputFiles([
    { name: "화면.png", mimeType: "image/png", buffer: png },
    { name: "로그.txt", mimeType: "text/plain", buffer: Buffer.from("error log") },
  ]);
  await expect(page.locator(".att")).toContainText("로그.txt");
  await page.locator(".att-upload input[name=files]").setInputFiles([
    { name: "로그.txt", mimeType: "text/plain", buffer: Buffer.from("second") },
  ]);
  await expect(page.locator(".att").getByText("로그.txt")).toHaveCount(2);

  await page.goto(BASE);
  await page.locator("a.btn-export").click();
  const dlg = page.getByRole("dialog", { name: "엑셀로 받을 열" });
  const right = dlg.getByRole("region", { name: "첨부 함께 받기" });
  const row = right.locator('li[data-seq="3"]');
  await expect(row).toContainText(`${P1.prefix}-3`);
  await expect(row).toContainText("첨부 3개");
  await expect(row.locator("input")).toBeChecked();                 // 기본 전부 체크
  await expect(dlg.getByRole("button", { name: "zip 으로 내려받기" })).toBeVisible();

  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    dlg.getByRole("button", { name: "zip 으로 내려받기" }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/\.zip$/);
  const names = zipNames(readFileSync((await dl.path())!));
  expect(names.filter((x) => x.endsWith(".xlsx"))).toHaveLength(1);
  expect(names).toEqual(expect.arrayContaining([`${P1.prefix}-3/화면.png`, `${P1.prefix}-3/로그.txt`, `${P1.prefix}-3/로그(2).txt`]));

  // 체크를 풀면 그 폴더가 빠지고, 남은 첨부가 없으면 그냥 엑셀
  await page.locator("a.btn-export").click();
  await row.locator("input").uncheck();
  await expect(dlg.getByRole("button", { name: "내려받기", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  const res = await page.request.get(`/api/issues/export?p=${P1.key}&attach=1&skip=3`);
  expect(zipNames(Buffer.from(await res.body())).filter((x) => x.startsWith(`${P1.prefix}-3/`))).toHaveLength(0);
});

test("D-48-1 · md · html 도 첨부된다 — 형식이 비어 와도 확장자로 · html 은 열리지 않고 내려받기만", async () => {
  await page.goto(`${BASE}/4`);
  await page.locator("summary.edit-btn").click();
  await page.locator(".att-upload input[name=files]").setInputFiles([
    { name: "명세.md", mimeType: "", buffer: Buffer.from("# 제목\n- 항목") },
    { name: "보고서.html", mimeType: "text/html", buffer: Buffer.from("<h1>보고서</h1><script>window.__x=1</script>") },
  ]);
  await expect(page.locator(".att")).toContainText("명세.md");
  await expect(page.locator(".att")).toContainText("보고서.html");
  const href = await page.locator(".att a", { hasText: "보고서.html" }).first().getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  const h = res.headers();
  expect(h["content-type"]).toContain("text/html");
  expect(h["content-disposition"]).toMatch(/^attachment;/);          // 우리 주소에서 열리지 않는다
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["content-security-policy"]).toBe("sandbox");
  const md = await page.locator(".att a", { hasText: "명세.md" }).first().getAttribute("href");
  expect((await page.request.get(md!)).headers()["content-type"]).toContain("text/markdown");
  // 다른 형식은 여전히 거절
  await page.locator(".att-upload input[name=files]").setInputFiles([
    { name: "실행.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
  ]);
  await expect(page.getByText(/실행\.exe — 올릴 수 없는 형식/)).toBeVisible();
});

test("D-44-1 · 첨부 업로드 줄은 수정을 안 눌러도 늘 보이고 한 줄이다 — 그대로 올라간다", async () => {
  await page.goto(`${BASE}/3`);   // X-31 뒤 — 이미 첨부가 있는 W-3 에만 더한다(X-31 은 «첨부 있는 이슈 = W-3» 을 전제)
  await expect(page.locator(".edit-wrap[open]")).toHaveCount(0);
  const bar = page.locator(".sec--att .dropzone.slim");
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(46);
  await expect(bar.locator(".k-paste")).toBeHidden();          // ⌘V 안내는 수정 중일 때만
  await page.locator(".att-upload input[name=files]").setInputFiles([
    { name: "나중첨부.txt", mimeType: "text/plain", buffer: Buffer.from("later") },
  ]);
  await expect(page.locator(".att").getByText("나중첨부.txt")).toBeVisible();
  await expect(page.locator(".edit-wrap[open]")).toHaveCount(0);
});

test("D-44-2 · 코멘트 첨부 칸은 이슈 첨부 줄과 같은 모양이다", async () => {
  await page.goto(`${BASE}/3`);
  const top = page.locator(".sec--att .dropzone.slim");
  const cmt = page.locator(".cmt-form .dropzone").first();
  await expect(cmt).toBeVisible();
  await expect(cmt).toHaveClass(/\bslim\b/);
  await expect(cmt.locator("b")).toHaveText("파일 첨부");
  await expect(cmt).toContainText("스크린샷 ⌘V");
  const look = (l: typeof top) => l.evaluate((el) => {
    const c = getComputedStyle(el);
    return [Math.round(el.getBoundingClientRect().height), c.borderTopWidth, c.borderTopStyle, c.borderTopColor, c.backgroundColor].join(" ");
  });
  expect(await look(cmt)).toBe(await look(top));
});

test("N-73-3 · 코멘트 입력칸과 거울은 글자 간격이 같아 — 칸 폭을 바꿔도 줄바꿈이 갈리지 않는다(커서가 글자에 붙는다)", async () => {
  await page.goto(`${BASE}?peek=3`);
  const form = page.locator(".peek .cmt-form").first();
  const ta = form.locator("textarea").first();
  await ta.fill("차장님 안녕하세요. CRM-1229에서는 기획안의 내용을 토대로 일치하여 QA 확인으로 종결하였습니다. " +
    "추가로 확인이 필요한 부분이 있으면 말씀 부탁드립니다. 재현 경로는 Test Action 을 참고해 주시고 로그는 첨부했습니다.");
  const mirror = form.locator(".cmt-mirror").first();
  await expect(mirror).toContainText("로그는 첨부했습니다");
  // ① 글자 간격 — 예전엔 입력칸만 normal · 거울은 body 의 -0.006em 이었다
  const spacing = (l: typeof ta) => l.evaluate((el) => getComputedStyle(el).letterSpacing);
  expect(await spacing(ta)).toBe(await spacing(mirror));
  // ② 폭을 바꿔 가며 줄 수(높이)가 같은지 — 예전엔 300~1000px 중 12곳에서 갈렸다
  const off = await form.locator(".cmt-input").first().evaluate((box) => {
    const t = box.querySelector("textarea")!, m = box.querySelector<HTMLElement>(".cmt-mirror")!;
    const bad: number[] = [];
    for (let w = 300; w <= 1000; w += 1) {
      (box as HTMLElement).style.width = `${w}px`;
      t.style.height = "auto";
      if (Math.abs(t.scrollHeight - m.scrollHeight) > 4) bad.push(w);
    }
    (box as HTMLElement).style.width = "";
    return bad;
  });
  expect(off).toEqual([]);
  await ta.fill("");
});

test("D-49-1 · 첨부 사진은 그 자리에서 크게 — 좌우로 넘기고(←→ 는 이슈가 아니라 사진) · × · Esc · 바깥 클릭으로 닫는다 · ⌘클릭은 새 탭", async () => {
  await page.goto(`${BASE}?peek=3`);
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  await page.locator(".peek .att-upload input[name=files]").setInputFiles([{ name: "둘째.png", mimeType: "image/png", buffer: png }]);
  const shots = page.locator('.peek a[data-lb="issue"]');
  await expect(shots).toHaveCount(2);
  await shots.first().click();
  const lb = page.getByRole("dialog", { name: /첨부 사진/ });
  await expect(lb).toBeVisible();
  await expect(lb.locator(".lb-pos")).toHaveText("1 / 2");
  await page.keyboard.press("ArrowRight");
  await expect(lb.locator(".lb-pos")).toHaveText("2 / 2");
  await expect(lb.locator(".lb-cap")).toContainText("둘째.png");
  await expect(page).toHaveURL(/peek=3/);                     // 이슈는 안 넘어갔다
  // D-51-2 · 내려받기는 화면이 받아 blob 으로 저장한다 — 쿠키 없이 다시 요청해 로그인 화면이 저장되던 것
  const [dl] = await Promise.all([page.waitForEvent("download"), lb.getByTitle("내려받기").click()]);
  expect(dl.url()).toMatch(/^blob:/);
  expect(dl.suggestedFilename()).toBe("둘째.png");
  const saved = await dl.createReadStream().then(async (st) => { const parts: Buffer[] = []; for await (const c of st) parts.push(c as Buffer); return Buffer.concat(parts); });
  expect(saved.subarray(0, 4).toString("hex")).toBe("89504e47");
  await page.keyboard.press("Escape");
  await expect(lb).toHaveCount(0);
  await expect(page.locator("aside.peek")).toBeVisible();     // Esc 는 사진만 — 패널은 그대로
  await shots.first().click();
  await lb.locator(".lb-x").click();
  await expect(lb).toHaveCount(0);
  await shots.first().click();
  await page.mouse.click(30, 120);                            // 어두운 바깥
  await expect(lb).toHaveCount(0);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), shots.first().click({ modifiers: ["Meta"] })]);
  await expect(lb).toHaveCount(0);
  await tab.close();
});

test("D-51-1 · 사진이 아닌 첨부(txt · md · pdf …)도 줄에 올리면 × 가 그 줄 끝에 나오고, 누르면 지워진다", async () => {
  await page.goto(`${BASE}/3`);
  const row = page.locator(".att-row", { hasText: "나중첨부.txt" });
  await row.hover();
  const del = row.locator(".att-del");
  await expect(del).toBeVisible();
  const [r, d] = [await row.boundingBox(), await del.boundingBox()];
  expect(d!.y).toBeGreaterThanOrEqual(r!.y - 1);                       // 줄 안에 있다(예전엔 절 위쪽에 떠 있었다)
  expect(d!.y + d!.height).toBeLessThanOrEqual(r!.y + r!.height + 1);
  await del.click();
  await expect(page.locator(".att-row", { hasText: "나중첨부.txt" })).toHaveCount(0);
});

test("담당자(개발)에게 알림이 간다 — 배정 · 멘션", async () => {
  await logout(page);
  await loginAs(page, DEV.loginId);
  await page.goto(`/notifications?from=${P1.key}`);
  const items = page.locator("main");
  await expect(items.getByText(T1).first()).toBeVisible();
  await expect(items.getByText(/담당/).first()).toBeVisible();
  await expect(items.getByText(/멘션|불렀/).first()).toBeVisible();
  // D-136-2 — 상태 사유에서 부르면 «멘션» (상태 변경 · 사유 수정 둘 다)
  await expect(items.getByText(/상태 변경 사유에서 이름을 불렀습니다/).first()).toBeVisible();
  await expect(items.getByText(/상태 사유에서 이름을 불렀습니다 — 더블 클릭 방지/).first()).toBeVisible();
});

test("A-116 · 이슈가 쓰는 시스템은 지울 수 없다", async () => {
  await logout(page);
  await login(page, adminCreds());
  await page.goto(`/p/${P1.key}/admin/systems`);
  const row = page.locator("tr", { has: page.locator('input[value="사용자 웹"]') });
  await expect(await rowMenuButton(row, "삭제")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(row.locator("td.num")).toHaveText("1");
});

test("A-128 · A-129-1 · 이슈가 있는 상태는 옮길 곳을 골라야 지워지고, 옮긴 이슈에 이력이 남는다", async () => {
  // (관리자로 로그인된 상태 — 위 A-116)
  await page.goto(`/p/${P1.key}/admin/statuses`);
  const f = await openAdd(page, "상태 추가");
  await f.locator("input[name=name]").fill("보류중");
  await f.locator("select[name=category]").selectOption("PENDING");
  await f.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.locator('tr[data-status="S1"]')).toBeVisible();   // 한글 이름 → 코드 S1 (A-124)
  await page.goto(`/p/${P1.key}/admin/transitions`);
  await page.getByRole("button", { name: "Open에서 보류중로 허용하기" }).click();
  await expect(page.getByRole("button", { name: "Open에서 보류중로 막기" })).toBeVisible();

  // W-3(Open) 을 보류중으로
  await page.goto(`${BASE}/3`);
  await changeStatus(page, "보류중");
  // 이 상태를 고른 저장된 링크 — 지운 뒤에도 깨지지 않아야 한다 (A-129-1)
  const stale = `${BASE}?status=S1`;

  await page.goto(`/p/${P1.key}/admin/statuses`);
  const row = page.locator('tr[data-status="S1"]');
  await expect(row.locator("td.num")).toHaveText("1");
  await row.getByRole("button", { name: "삭제" }).click();
  const dlg = page.getByRole("dialog", { name: "보류중 삭제" });
  await expect(dlg).toContainText("이슈 1건을 옮길 상태");
  await dlg.locator("select[name=moveTo]").selectOption({ label: "Open" });
  await dlg.getByRole("button", { name: "옮기고 삭제" }).click();
  await expect(page.locator('tr[data-status="S1"]')).toHaveCount(0);

  await page.goto(`${BASE}/3?history=1`);
  await expect(page.locator(".dmeta select[name=statusId] option:checked")).toHaveText("Open");
  await expect(page.locator("ul.hist .hline", { hasText: "보류중" }).first()).toContainText("Open");
  await expect(page.locator("ul.hist").getByText("상태 '보류중' 을 지우면서 옮김")).toBeVisible();

  await page.goto(stale);
  await expect(page.locator(".ddbox.on", { hasText: "S1" })).toHaveCount(0);
  await expect(page.locator("input.row-check").first()).toBeVisible();
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
