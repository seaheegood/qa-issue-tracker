/**
 * E2E 공통 — 로그인 · 단계 사이에 넘기는 값.
 *
 * ★ 단계(파일)는 **앞 단계가 만든 것을 이어 쓴다** — 프로젝트 → 사람 → 이슈.
 *   파일 사이에 넘길 값(새로 만든 사람의 비밀번호 등)은 `e2e/.state/` 에 적는다.
 *   `.gitignore` 다. 비밀번호를 화면 출력이나 로그에 찍지 않는다 (절대규칙 8).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page } from "@playwright/test";

const STATE = join(__dirname, ".state");

/** 이 스위트가 만드는 것들의 이름 — 전부 지어낸 값이다 */
export const P1 = { key: "WEB", name: "웹 리뉴얼", prefix: "W" };
export const P2 = { key: "APP", name: "앱 2.0", prefix: "A" };
export const TEAMS = { qa: "품질팀", dev: "개발팀" };
export const QA = { loginId: "qa.han", name: "한큐에이" };
export const DEV = { loginId: "dev.yoon", name: "윤개발" };
export const TEMP = { loginId: "temp.seo", name: "서임시" };

type Creds = { loginId: string; password: string };

export function adminCreds(): Creds {
  return JSON.parse(readFileSync(join(STATE, "admin.json"), "utf8"));
}

/** 앞 단계가 만든 계정의 비밀번호를 적고 읽는다 */
export function savePassword(loginId: string, password: string) {
  const f = join(STATE, "people.json");
  const all = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  all[loginId] = password;
  writeFileSync(f, JSON.stringify(all));
}
/** 사용자 추가 · 초기화가 넣는 초기 비밀번호 (`A-122` · `e2e/reset.ts` 가 만든다) */
export function initialPassword(): string {
  return JSON.parse(readFileSync(join(STATE, "initial.json"), "utf8")).password;
}
export function passwordOf(loginId: string): string {
  const all = JSON.parse(readFileSync(join(STATE, "people.json"), "utf8"));
  if (!all[loginId]) throw new Error(`${loginId} 의 비밀번호가 없습니다 — 앞 단계(02)가 돌았나요?`);
  return all[loginId];
}

export async function login(page: Page, c: Creds) {
  await page.goto("/login");
  await page.fill("input[name=loginId]", c.loginId);
  await page.fill("input[name=password]", c.password);
  await page.click("button[type=submit]");
  await expect(page).not.toHaveURL(/\/login/);
}

export async function loginAs(page: Page, loginId: string) {
  await login(page, { loginId, password: passwordOf(loginId) });
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "로그아웃" }).first().click();
  await expect(page).toHaveURL(/\/login/);
}

/** 확인 창(`confirm`)에 전부 «확인» 을 누른다 */
export function acceptDialogs(page: Page) {
  page.on("dialog", (d) => d.accept());
}

/** 화면에 안 잡힌 브라우저 오류를 모은다 — 테스트 끝에 0건인지 본다 */
export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

/** 서버 액션이 끝나고 화면이 다시 그려질 때까지 */
export async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
}

/**
 * 고르는 즉시 저장되는 칸(`onChange → requestSubmit`)을 바꾸고 **서버 액션 응답까지** 기다린다.
 *
 * ★ `networkidle` 만으로는 안 된다 — 요청이 시작되기 **전에** 조용하다고 판단해 버린다.
 *   그 뒤에 `reload()` 하면 날아가던 요청이 끊겨 *"저장이 안 됐다"* 처럼 보인다 (실제로 겪었다).
 */
export async function pickAndSave(page: Page, select: Locator, value: string | { label: string }) {
  // 서버 액션 요청에는 `next-action` 머리글이 붙는다
  const done = page.waitForResponse((r) => !!r.request().headers()["next-action"]);
  await select.selectOption(value);
  await done;
}

/** 설정 화면(C-76) — 머리의 [+ …추가] 를 눌러 추가 줄을 연다. 이미 열려 있으면 그대로 */
export async function openAdd(page: Page, label: string | RegExp) {
  const line = page.locator(".adm-addline");
  if (await line.count()) return line;
  await page.locator(".adm-head").getByRole("button", { name: label }).click();
  await expect(line).toBeVisible();
  return line;
}

/** 설정 화면 머리의 개수(제목 옆 숫자) */
export function admCount(page: Page, title?: string) {
  const head = title ? page.locator(".adm-head", { has: page.locator("h2", { hasText: title }) }) : page.locator(".adm-head").first();
  return head.locator(".adm-n");
}

/** 줄 끝 ⋯ 메뉴를 열고 그 안의 버튼 */
export async function rowMenuButton(row: Locator, name: string | RegExp) {
  const menu = row.locator("details.rowmenu");
  if (!(await menu.getAttribute("open").then((v) => v !== null))) await menu.locator("summary").click();
  return menu.getByRole("button", { name });
}
