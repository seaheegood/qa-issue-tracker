# QA Issue Tracker

> A self-hosted issue tracker that replaced a QA team's shared Excel bug list — designed, built and operated in-house.
> Next.js 16 · React 19 · TypeScript · Prisma 7 · MySQL 8.4 · Playwright · Claude (MCP)

[![checks](https://github.com/seaheegood/qa-issue-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/seaheegood/qa-issue-tracker/actions/workflows/ci.yml)

![QA Issue Tracker](docs/screenshots/cover.png)

## 무엇을 만들었나

QA 팀이 **공용 엑셀 한 장**으로 관리하던 이슈리스트를 대체하는 **웹 이슈 트래커**입니다.
이슈 등록 · 상태 관리 · 코멘트 · 첨부 · 변경 이력 · 대시보드 · 엑셀 내보내기/대량등록 · 지라 연동,
그리고 각자의 **Claude Code 로 이슈를 읽고 쓰는 MCP 연결**까지 — 기획부터 개발 · 배포 · 운영까지 직접 했습니다.

| 이슈 목록 — 상태 카드 · 필터 · 목록에서 바로 상태 변경 | 사이드탭 상세 — 코멘트와 상태 변경을 한 타임라인에 |
|---|---|
| ![이슈 목록](docs/screenshots/01-issues.png) | ![사이드탭 상세](docs/screenshots/02-detail.png) |
| **이슈 등록 — 직전 값 · 템플릿 · 비슷한 이슈 먼저 보여 주기** | **대시보드 — 모든 숫자가 그 조건의 목록으로 가는 링크** |
| ![이슈 등록](docs/screenshots/03-new.png) | ![대시보드](docs/screenshots/04-dashboard.png) |

<sub>화면의 프로젝트 · 사람 · 이슈는 전부 지어낸 예시 데이터입니다.</sub>

## 어떤 문제를 풀었나

![엑셀에서 불편했던 것 → 이렇게 바꿨다](docs/screenshots/problems.png)

## 어떻게 운영되나

![운영 구조](docs/screenshots/ops.png)

- **사내 PC 한 대에서 상시 운영** — pm2 로 띄우고, 재부팅해도 자동으로 뜹니다. 배포할 때마다 백업하고 복구까지 검증합니다
- **운영과 개발을 분리** — 개발 폴더 · 개발 DB 에서 고치고, 운영은 **태그만** 받아 배포합니다 (`npm run deploy`)
- **배포 전에는 E2E 160개** — 관리자 한 명뿐인 빈 DB 에서 시작해 프로젝트 → 사람 → 이슈 순으로 화면을 눌러 끝까지 갑니다. 이 저장소도 푸시마다 GitHub Actions 가 MySQL 을 띄워 전부 돌립니다
- **피드백 → 그날 배포** — 앱 안 «의견 보내기»(보던 화면 주소가 함께 감) → 목업으로 확인 → 수정 · 테스트 → 배포

## 설계에서 중요하게 본 것

- **상태는 코드가 아니라 데이터** — 상태 · 전이 규칙 · 우선순위를 프로젝트별 표로. 새 프로젝트는 복제해 5분 안에
- **화면의 숫자 = 눌렀을 때 나오는 건수** — 목록 · 엑셀 · 저장된 필터 · 대시보드가 같은 조건 함수(`src/lib/issue-filter.ts`)를 씁니다
- **규칙은 한 벌** — 웹 화면과 Claude(MCP)가 같은 쓰기 함수(`src/lib/ops/`)를 불러 전이 규칙 · 권한 · 이력이 똑같이 적용됩니다
- **기록은 지우지 않는다** — 변경 이력은 덧붙이기만. 세션은 DB 에(즉시 차단), 외부 토큰은 AES-GCM 으로 잠가 저장

<details>
<summary><b>직접 실행해 보기</b></summary>

준비물: Node 24 · Docker · git

```bash
git clone https://github.com/seaheegood/qa-issue-tracker.git && cd qa-issue-tracker
cp .env.example .env
docker compose up -d          # MySQL 8.4 (포트 3307)
npm ci
npm run demo                  # 예시 데이터 (빈 DB 에서만)
npm run dev                   # http://localhost:3001 · demo / demo1234
```

빈 상태로 시작하려면 `npm run demo` 대신:

```bash
npx prisma migrate deploy
npm run setup -- WEB "내 프로젝트"            # 첫 프로젝트 (이슈번호 WEB-1, WEB-2 …)
npm run user -- create admin "관리자" --admin  # 비밀번호는 프롬프트로
```

| 명령 | 하는 일 |
|---|---|
| `npm run test:e2e` | E2E — 전용 DB(`issuetracker_e2e`)를 매번 새로 만들어 전부 |
| `npm run serve` | 빌드해서 사내망에 공개 (`bash scripts/install.sh` 는 pm2 상시 구동) |
| `npm run backup` / `restore` | 백업 (임시 DB 에 부어 건수 대조) · 복구 |
| `npm run secret-key` | 지라 토큰을 잠글 열쇠를 `.env` 에 |

코드 주석의 `D-09` · `A-105` 같은 번호는 원래 저장소의 **기능 명세서 규칙 번호**이고, E2E 테스트 이름에도 같은 번호가 붙어 있습니다.

</details>

## 라이선스

MIT
