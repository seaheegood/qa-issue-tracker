/**
 * ⑥ 이슈 대량등록 — 중복 행 (2026-10-29 · FB-014 · `IM-72`~`IM-74`).
 *
 * ③ 이 남긴 이슈를 이어 쓴다 — W-1(Closed) · W-3(Open). 엑셀 다섯 줄 중
 * 이미 있는 이슈와 같은 줄 둘 · 파일 안에서 겹친 줄 하나를 빼고 **두 줄만** 만든다.
 */
import { expect, test, type Page } from "@playwright/test";

import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

import { openXlsx } from "../src/lib/xlsx-read";
import { buildXlsx } from "../src/lib/xlsx";
import { zip } from "../src/lib/zip";

import { acceptDialogs, collectErrors, loginAs, P1, QA } from "./helpers";

test.describe.configure({ mode: "serial" });

let page: Page;
let errors: string[];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  acceptDialogs(page);
  errors = collectErrors(page);
  await loginAs(page, QA.loginId);
});
test.afterAll(async () => {
  await page.close();
});

const HEAD = ["이슈타이틀", "Precondition", "Test Action", "기대 결과", "문제 현상"];
const NEW_A = ["장바구니 수량에 0 이 들어간다", "", "1. 수량에 0 입력", "1 로 돌아온다", "0 이 저장된다"];
const ROWS = [
  // 2줄 — W-3 과 네 칸이 같다 (열린 원본)
  ["검색 결과가 비어 보인다", "로그인한 상태", "1. 검색창에 '가방' 입력\n2. 엔터", '"가방" 결과 목록이 보인다', "빈 화면"],
  NEW_A,   // 3줄 — 새 이슈
  NEW_A,   // 4줄 — 3줄과 같다 (파일 안 중복)
  // 5줄 — W-1 과 같다 (닫힌 원본)
  ["로그인 버튼이 두 번 눌린다", "", "1. 메인 진입\n2. 로그인", "한 번만 처리된다", "두 번 처리된다"],
  ["주문 내역이 두 번 보인다", "", "1. 주문 내역 진입", "한 번만 보인다", "같은 주문이 두 줄"],   // 6줄 — 새 이슈
];

/** 매핑 화면에서 «이슈 칸 ← 엑셀 열» 을 고른다. 감춘 열은 이름 뒤에 ` (감춘 열)` 이 붙어 글자로 고른다 */
async function pickCol(field: string, col: string) {
  const sel = page.getByLabel(`${field} 로 쓸 열`);
  const value = await sel.locator("option", { hasText: col }).first().getAttribute("value");
  await sel.selectOption(value!);
}

test("IM-72 · IM-73 · IM-74 · 중복 행은 미리보기에서 빠지고, 등록해도 두 줄만 만들어진다", async () => {
  const buffer = buildXlsx({
    name: "이슈",
    columns: HEAD.map((title) => ({ title, width: 24, wrap: true })),
    rows: ROWS,
  });

  // ★ IM-88 · IM-90 — 첫 화면의 [등록하기] → «새로 등록». 템플릿이 아니라 시트 · 머리글을 고른다
  await page.goto(`/p/${P1.key}/imports`);
  await page.getByRole("link", { name: "등록하기" }).first().click();
  await expect(page).toHaveURL(/\/imports\/new/);
  await page.locator("input[name=file]").setInputFiles({
    name: "중복확인.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
  await page.getByRole("button", { name: "다음 — 등록 화면으로" }).click();
  await page.locator("input[name=headerRow]").fill("1");
  await page.locator("input[name=dataRow]").fill("2");
  await page.getByRole("button", { name: "가져오기 — 등록 화면으로" }).click();
  await expect(page).toHaveURL(/\/imports\/\d+\/mapping/);       // 열 설정이 아니라 곧장 등록 화면

  // 넣을 프로젝트는 미리 정해져 있다 (IM-88) · 필수가 안 이어졌으니 칸 잇기가 펼쳐져 있다 (IM-89)
  await expect(page.getByLabel("이슈를 넣을 프로젝트")).toHaveValue(P1.key);
  await expect(page.locator(".imp-steps li.cur")).toContainText("칸 잇기");
  await expect(page.getByLabel("이슈타이틀 로 쓸 열")).toBeVisible();

  await pickCol("이슈타이틀", "이슈타이틀");
  await pickCol("Precondition", "Precondition");
  await pickCol("Test Action", "Test Action");
  await pickCol("기대 결과", "기대 결과");
  await pickCol("문제 현상", "문제 현상");
  await page.getByLabel("우선순위 기본값").selectOption({ index: 1 });
  await page.getByLabel("테스트 환경 기본값").selectOption({ index: 1 });
  // ★ 2026-11-17 — 플랫폼 · 재현율도 필수 (IM-80)
  await page.getByLabel("플랫폼 기본값").selectOption({ index: 1 });
  await page.getByLabel("재현율(%) 기본값").fill("100");
  await page.getByRole("button", { name: "매핑 저장" }).click();

  // 미리보기 — 등록할 때와 같은 판정 (IM-74)
  await expect(page.getByText("지금 등록하면 2건이 만들어집니다.")).toBeVisible();
  await expect(page.getByText("3건은 중복이라 빠집니다")).toBeVisible();
  await page.getByRole("button", { name: "이슈 2건 등록" }).click();
  await expect(page.locator(".imp-commit")).toContainText("2건을 만들었습니다");
  await expect(page.locator(".imp-commit")).toContainText("그중 중복 3건");

  // 줄마다 이유가 남는다 (IM-73)
  await page.reload();
  const fails = page.locator(".imp-fails");
  await expect(fails.locator("li", { hasText: "2줄" })).toContainText(`이미 등록된 이슈입니다 — 이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같은 이슈: ${P1.prefix}-3`);
  await expect(fails.locator("li", { hasText: "4줄" })).toContainText("이 파일의 3줄과");
  await expect(fails.locator("li", { hasText: "5줄" })).toContainText("닫힌 이슈와 같습니다");
  await expect(fails.locator("li", { hasText: "5줄" })).toContainText("Reopen");

  // 만든 두 줄은 목록에 있다
  await page.goto(`/p/${P1.key}/issues?q=${encodeURIComponent("장바구니 수량에 0")}`);
  await expect(page.getByText(NEW_A[0])).toHaveCount(1);
});

/** zip(xlsx) 안의 파일 하나를 꺼낸다 — 머리글 스타일 · 드롭다운처럼 값 리더가 안 보여 주는 것을 보려고 */
function zipEntry(buf: Buffer, want: string): string {
  for (let i = 0; i + 30 <= buf.length; ) {
    if (buf.readUInt32LE(i) !== 0x04034b50) break;
    const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18);
    const n = buf.readUInt16LE(i + 26), x = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + n).toString("utf-8");
    const data = buf.subarray(i + 30 + n + x, i + 30 + n + x + size);
    if (name === want) return (method === 8 ? inflateRawSync(data) : data).toString("utf-8");
    i += 30 + n + x + size;
  }
  return "";
}

test("IM-75 · IM-76 · IM-77 · IM-78 · 템플릿 — 필수 8칸은 진하게 · 작성 안내 · 이 프로젝트의 드롭다운", async () => {
  await page.goto(`/p/${P1.key}/imports`);
  // 흰 버튼 «템플릿 다운로드» · 채운 버튼 «등록하기» 가 제목 오른쪽에 나란히 (IM-88 정정)
  await expect(page.locator(".imp-head a.btn-ghost")).toHaveText(/템플릿 다운로드/);
  await expect(page.locator(".imp-head a.btn-primary")).toHaveText(/등록하기/);
  const href = await page.getByRole("link", { name: "템플릿 다운로드" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  const buf = Buffer.from(await res.body());
  const wb = openXlsx(buf);
  expect(wb.sheets.map((x) => x.name)).toEqual(["이슈", "작성 안내"]);
  const head = wb.readSheet("이슈").rows[0];
  const required = head.filter((h) => h.endsWith(" *")).map((h) => h.replace(/ \*$/, ""));
  expect(required).toEqual(["이슈타이틀", "문제 현상", "Test Action", "기대 결과", "우선순위", "테스트 환경", "플랫폼", "재현율(%)"]);
  // 필수 머리글 = 스타일 3(진한 녹색 · 흰 굵은 글씨), 선택 = 1
  const xml = zipEntry(buf, "xl/worksheets/sheet1.xml");
  expect(xml).toMatch(/<c r="A1" s="3"/);
  expect(xml).toMatch(/<c r="C1" s="1"/);   // Precondition — 선택
  // 이 프로젝트의 우선순위가 드롭다운으로
  expect(xml).toContain("<dataValidation");
  expect(xml).toContain("Critical,Major,Normal,Minor");
  // 작성 안내 — 우선순위 줄에 쓸 수 있는 값
  const guide = wb.readSheet("작성 안내").rows;
  expect(guide.find((r) => r[0] === "우선순위")?.[4]).toContain("Critical");
});

test("IM-79 · IM-80 · 템플릿 그대로 올리면 칸이 자동으로 이어지고, 필수가 빈 행은 그 행만 실패한다", async () => {
  const res = await page.request.get(`/api/imports/template?p=${P1.key}`);
  const head = openXlsx(Buffer.from(await res.body())).readSheet("이슈").rows[0];
  const at = (t: string) => head.findIndex((h) => h.replace(/ \*$/, "") === t);
  const row = (v: Record<string, string>) => head.map((_, i) => Object.entries(v).find(([k]) => at(k) === i)?.[1] ?? "");
  const OK = { "이슈타이틀": "템플릿으로 올린 이슈", "문제 현상": "버튼이 안 눌린다", "Test Action": "1. 버튼 누름", "기대 결과": "눌린다", "우선순위": "Major", "테스트 환경": "개발(Dev)", "플랫폼": "PC", "재현율(%)": "50%" };
  const buffer = buildXlsx({
    name: "이슈",
    columns: head.map((title) => ({ title, width: 20 })),
    rows: [row(OK), row({ ...OK, "이슈타이틀": "기대 결과가 빈 이슈", "기대 결과": "" })],
  });

  // ★ IM-88 — 템플릿이면 시트 · 머리글을 묻지 않고 **곧장 등록 화면**으로
  await page.goto(`/p/${P1.key}/imports/new`);
  await page.locator("input[name=file]").setInputFiles({
    name: "템플릿.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer,
  });
  await page.getByRole("button", { name: "다음 — 등록 화면으로" }).click();
  await expect(page).toHaveURL(/\/imports\/\d+\/mapping/);
  // ★ 손대지 않아도 이미 이어져 있다 (IM-79) — 칸 잇기는 접힌 요약 (IM-89)
  const mapPanel = page.locator("details.imp-map-panel");
  await expect(mapPanel).not.toHaveAttribute("open", "");
  await expect(mapPanel.locator("summary")).toContainText("필수 칸이 모두 이어졌습니다.");
  for (const f of ["이슈타이틀", "문제 현상", "Test Action", "기대 결과", "우선순위", "테스트 환경", "플랫폼", "재현율(%)"]) {
    await expect(page.getByLabel(`${f} 로 쓸 열`).locator("option:checked")).toContainText(f);
  }
  await expect(page.locator(".imp-steps li.done")).toHaveCount(3);   // 대상 · 칸 잇기 · 첨부(없음)
  await expect(page.getByText("지금 등록하면 1건이 만들어집니다.")).toBeVisible();
  await page.getByRole("button", { name: "이슈 1건 등록" }).click();
  await expect(page.locator(".imp-commit")).toContainText("1건을 만들었습니다");
  await page.reload();
  await expect(page.locator(".imp-fails li", { hasText: "3줄" })).toContainText("기대 결과 칸이 비어 있습니다");

  await page.goto(`/p/${P1.key}/issues?q=${encodeURIComponent("템플릿으로 올린 이슈")}`);
  await expect(page.getByText("템플릿으로 올린 이슈")).toBeVisible();
});

test("IM-81 · IM-82 · IM-83 · IM-85 · IM-86 · 첨부 파일명 열 + 여러 파일 올리기 — 이름으로 짝지어 이슈마다 붙는다", async () => {
  const res = await page.request.get(`/api/imports/template?p=${P1.key}`);
  const head = openXlsx(Buffer.from(await res.body())).readSheet("이슈").rows[0];
  expect(head).toContain("첨부 파일명");
  const at = (t: string) => head.findIndex((h) => h.replace(/ \*$/, "") === t);
  const row = (v: Record<string, string>) => head.map((_, i) => Object.entries(v).find(([k]) => at(k) === i)?.[1] ?? "");
  const base = { "문제 현상": "깨진다", "Test Action": "1. 연다", "기대 결과": "안 깨진다", "우선순위": "Normal", "테스트 환경": "개발(Dev)", "플랫폼": "PC", "재현율(%)": "100" };
  const buffer = buildXlsx({
    name: "이슈",
    columns: head.map((title) => ({ title, width: 20 })),
    rows: [
      row({ ...base, "이슈타이틀": "첨부 둘이 붙는 이슈", "첨부 파일명": "화면.png, 로그.txt" }),
      row({ ...base, "이슈타이틀": "첨부 하나가 없는 이슈", "첨부 파일명": "화면.png\n없는파일.pdf" }),
    ],
  });

  // ★ IM-90 — «새로 등록» 에서 엑셀 칸과 첨부 칸에 따로 넣는다. 첨부는 저장된 뒤 한 파일씩 올라간다
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  await page.goto(`/p/${P1.key}/imports/new`);
  await page.locator("input[name=file]").setInputFiles({ name: "첨부.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  await page.getByLabel("첨부 파일", { exact: true }).setInputFiles([
    { name: "화면.png", mimeType: "image/png", buffer: png },
    { name: "로그.txt", mimeType: "text/plain", buffer: Buffer.from("log") },
    { name: "남는.txt", mimeType: "text/plain", buffer: Buffer.from("extra") },
  ]);
  await expect(page.locator(".imp-foot")).toContainText("엑셀 1개 · 첨부 3개");
  await page.getByRole("button", { name: "다음 — 등록 화면으로" }).click();
  await expect(page).toHaveURL(/\/imports\/\d+\/mapping/);
  await expect(page.getByLabel("첨부 파일명 로 쓸 열").locator("option:checked")).toContainText("첨부 파일명");   // 자동 연결

  const box = page.getByRole("region", { name: "첨부 올리기" });
  await expect(box).toContainText("행에 적힌 이름 3개");
  await expect(box).toContainText("올린 파일 3개 중 2개가 짝지어짐");
  await expect(box).toContainText("어느 행에도 없는 파일 1개");
  await expect(box.locator('li[data-file="남는.txt"]')).toContainText("어느 행에도 없음");
  await expect(page.locator(".imp-table tr", { hasText: "첨부 둘이 붙는 이슈" })).toContainText("2/2");
  await expect(page.locator(".imp-table tr", { hasText: "첨부 하나가 없는 이슈" })).toContainText("1/2 (없는파일.pdf 없음)");

  // 같은 이름을 다시 올리면 바꾼다 (IM-84) — 개수는 그대로
  await box.getByLabel("대량등록 첨부", { exact: true }).setInputFiles([{ name: "로그.txt", mimeType: "text/plain", buffer: Buffer.from("log v2") }]);
  await expect(box).toContainText("올린 파일 3개 중 2개가 짝지어짐");

  await page.getByRole("button", { name: "이슈 2건 등록" }).click();
  await expect(page.locator(".imp-commit")).toContainText("첨부 3개를 붙였습니다");
  await expect(page.locator(".imp-commit")).toContainText("못 찾은 첨부 1개");
  await expect(page.locator(".imp-commit")).toContainText("없는파일.pdf");

  await page.goto(`/p/${P1.key}/issues?q=${encodeURIComponent("첨부 둘이 붙는 이슈")}`);
  await page.getByText("첨부 둘이 붙는 이슈").click();
  await expect(page.locator(".att")).toContainText("로그.txt");
  await expect(page.locator(".att img, .att a", { hasText: /화면/ }).or(page.locator('.att img[alt*="화면"]'))).not.toHaveCount(0);
});

test("IM-91 · IM-92 · IM-93 · IM-94 · zip 은 풀고 · 폴더째 넣고 · 맥 한글 이름도 짝이 맞는다", async () => {
  const res = await page.request.get(`/api/imports/template?p=${P1.key}`);
  const head = openXlsx(Buffer.from(await res.body())).readSheet("이슈").rows[0];
  const at = (t: string) => head.findIndex((h) => h.replace(/ \*$/, "") === t);
  const row = (v: Record<string, string>) => head.map((_, i) => Object.entries(v).find(([k]) => at(k) === i)?.[1] ?? "");
  const base = { "문제 현상": "깨진다", "Test Action": "1. 연다", "기대 결과": "안 깨진다", "우선순위": "Normal", "테스트 환경": "개발(Dev)", "플랫폼": "PC", "재현율(%)": "100" };
  const buffer = buildXlsx({
    name: "이슈",
    columns: head.map((title) => ({ title, width: 20 })),
    rows: [
      // 경로를 적어도 끝 이름으로 맞춘다 (IM-91) · zip 이름이 적혀 있으면 그 zip 이 첨부다 (IM-92)
      row({ ...base, "이슈타이틀": "zip 에서 나온 증거", "첨부 파일명": "증거/증거화면.png, 로그묶음.zip" }),
      row({ ...base, "이슈타이틀": "하위 폴더 안의 증거", "첨부 파일명": "깊은곳.txt" }),
      row({ ...base, "이슈타이틀": "폴더째 넣은 증거", "첨부 파일명": "폴더파일.txt" }),
    ],
  });
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  // ★ 맥의 Finder 가 만든 zip 처럼 — 이름이 **풀어쓴 자모(NFD)** · `__MACOSX` · `.DS_Store` 가 섞여 있다
  const bundle = zip([
    { name: "묶음/", data: Buffer.alloc(0) },
    { name: "묶음/증거화면.png".normalize("NFD"), data: png, store: true },
    { name: "묶음/하위/깊은곳.txt".normalize("NFD"), data: Buffer.from("deep ".repeat(200)) },
    { name: "묶음/.DS_Store", data: Buffer.from("junk") },
    { name: "__MACOSX/묶음/._증거화면.png", data: Buffer.from("junk") },
  ]);
  const kept = zip([{ name: "안.txt", data: Buffer.from("inner") }]);

  await page.goto(`/p/${P1.key}/imports/new`);
  await page.locator("input[name=file]").setInputFiles({ name: "묶음.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  await page.getByLabel("첨부 파일", { exact: true }).setInputFiles([
    { name: "묶음.zip", mimeType: "application/zip", buffer: bundle },
    { name: "로그묶음.zip", mimeType: "application/zip", buffer: kept },
  ]);
  await expect(page.locator(".imp-chip.zip")).toHaveCount(2);
  await page.getByRole("button", { name: "다음 — 등록 화면으로" }).click();
  await expect(page).toHaveURL(/\/imports\/\d+\/mapping/);

  const box = page.getByRole("region", { name: "첨부 올리기" });
  // 묶음.zip 은 풀렸고(안의 둘 · 찌꺼기 없음) · 로그묶음.zip 은 그대로 · 폴더파일.txt 만 아직
  await expect(box).toContainText("올린 파일 3개 중 3개가 짝지어짐");
  await expect(box.locator('li[data-file="증거화면.png"]')).toContainText("✓");
  await expect(box.locator('li[data-file="깊은곳.txt"]')).toContainText("✓");
  await expect(box.locator('li[data-file="로그묶음.zip"]')).toContainText("✓");
  await expect(box.locator('li[data-file="묶음.zip"]')).toHaveCount(0);
  await expect(box).not.toContainText("DS_Store");
  await expect(box).toContainText("폴더파일.txt — 아직 안 올림");

  // 폴더째 — 숨김 파일은 거른다 (IM-93)
  const dir = mkdtempSync(join(tmpdir(), "it-e2e-folder-"));
  mkdirSync(join(dir, "증거폴더"));
  writeFileSync(join(dir, "증거폴더", "폴더파일.txt".normalize("NFD")), "folder");
  writeFileSync(join(dir, "증거폴더", ".숨김.txt"), "hidden");
  await box.getByLabel("대량등록 첨부 폴더").setInputFiles(join(dir, "증거폴더"));
  await expect(box).toContainText("올린 파일 4개 중 4개가 짝지어짐");
  await expect(box).not.toContainText("숨김");

  await page.getByRole("button", { name: "이슈 3건 등록" }).click();
  await expect(page.locator(".imp-commit")).toContainText("첨부 4개를 붙였습니다");
  await expect(page.locator(".imp-commit")).not.toContainText("못 찾은 첨부");
});

test("브라우저 오류가 없다", async () => {
  expect(errors).toEqual([]);
});
