/**
 * E2E — 관리자 한 명뿐인 빈 DB 에서 처음부터 끝까지 (`e2e/`).
 *
 *     npm run test:e2e            # 출발점을 만들고(e2e/reset.ts) 전부 돈다
 *     npm run test:e2e -- --ui    # 단계를 눈으로 보며
 *     npx playwright show-report  # 실패하면 스크린샷 · 영상 · 단계별 기록
 *
 * ★ 서버를 **따로** 띄운다 — 포트 3002 · 빌드 폴더 `.next-e2e` · DB `issuetracker_e2e`.
 *   개발 서버(3001)·운영 서버(3000)와 DB 를 하나도 안 건드린다. 둘이 같이 돌아도 된다.
 * ★ 테스트는 **순서대로 한 줄로** 돈다(`workers: 1` · `fullyParallel: false`).
 *   뒤 단계가 앞 단계가 만든 것(프로젝트 → 사람 → 이슈)을 이어 쓰기 때문이다.
 */
import { existsSync, readFileSync } from "node:fs";

import { defineConfig } from "@playwright/test";

import { e2eDatabaseUrl } from "./e2e/db";

// 사용자 추가 · 초기화에 쓸 초기 비밀번호 (A-122) — `e2e/reset.ts` 가 매번 무작위로 만든다
const INITIAL = "e2e/.state/initial.json";
const initialPassword = existsSync(INITIAL) ? JSON.parse(readFileSync(INITIAL, "utf8")).password : "";

const PORT = Number(process.env.IT_E2E_PORT || 3002);
const BASE = `http://localhost:${PORT}`;
// ★ `IT_E2E_PROD=1` 이면 개발 서버 대신 **빌드해서** 띄운다 (2026-12-04 · 공개 CI).
//   새 머신의 개발 서버는 화면마다 처음 열 때 컴파일해 hydration 이 늦다 → 테스트가 화면 준비 전에 친다.
//   운영(pm2 · `next start`)과도 같은 조건이다. 빌드에 1~2분 더 든다
const PROD = process.env.IT_E2E_PROD === "1";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE,
    // 브라우저를 따로 받지 않고 이 맥의 Chrome 을 쓴다
    channel: "chrome",
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  // ★ 서버 둘 — 앱과 **가짜 지라**(`e2e/fake-jira.ts` · 3099). 진짜 지라에는 아무것도 안 만든다
  webServer: [{
    command: "npx tsx e2e/fake-jira.ts",
    url: "http://127.0.0.1:3099/__health",
    reuseExistingServer: false,
    timeout: 30_000,
  }, {
    command: PROD
      ? `npx next build && npx next start -H 127.0.0.1 -p ${PORT}`
      : `npx next dev -H 127.0.0.1 -p ${PORT}`,
    url: `${BASE}/login`,
    // ★ 이미 떠 있는 서버를 쓰지 않는다 — 그게 어느 DB 에 붙어 있는지 모른다
    reuseExistingServer: false,
    timeout: PROD ? 420_000 : 120_000,
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      IT_DIST_DIR: ".next-e2e",
      // 첨부를 디스크(storage/)가 아니라 E2E DB 에 — 개발 폴더의 첨부와 섞이지 않게
      IT_STORAGE: "db",
      // 사람마다 넣는 지라 토큰을 잠글 열쇠 — 시험 전용 고정값(진짜 토큰이 아니다)
      IT_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"),
      IT_BASE_URL: BASE,
      IT_INITIAL_PASSWORD: initialPassword,
    },
  }],
});
