import "server-only";

import { appEnv } from "@/lib/db-url";
import { prisma } from "@/lib/prisma";
import { seal, unseal } from "@/lib/secret";
import { stepsOf, type StepGroup } from "@/lib/test-steps";

/**
 * 지라(Jira Cloud) 로 **보내는** 일을 아는 **한 곳**.
 *
 * ★★ **미리보기와 실제 전송이 같은 함수(`buildPayload`)로 만든 같은 JSON** 이어야
 *   미리보기가 증거가 된다 (`J-25`). `buildWhere()` · `people()` 와 같은 이유로 한 곳이다.
 *
 * ★ 범위는 **우리 → 지라 단방향**뿐이다 (`docs/21` ❷). 받아오기·양방향은 «정본이 둘» 이 되므로 만들지 않는다.
 *
 * ★★ **2026-10-19 개정 (사용자 지시)**
 *   ① **보낸 사람의 토큰으로 보낸다** — 지라 «보고자» 가 그 사람이 된다. 토큰은 내 계정에서 각자 등록(`J-33`).
 *      예전의 공용 계정(`IT_JIRA_EMAIL` · `IT_JIRA_TOKEN`)은 없앴다.
 *   ② 본문은 **팀의 지라 등록 틀** 그대로 — 테스트 환경 · Precondition · Test Action · 문제 현상 · 기대 결과 · 발생빈도 (`J-32`)
 *   ③ **담당자도 지라에 넣는다** — 그 사람이 지라를 연결했을 때만. 아니면 비운다(지어내지 않는다 · `J-35`)
 *   ④ 기한 · 시작 날짜 · End date = 발생일 (`J-34`)
 */

/** 보낼 값을 만드는 데 필요한 우리 쪽 이슈. **화면이 가진 것만** 받는다. */
export type JiraSource = {
  seq: number;
  /** 화면에 보이는 번호 (`PT-1702`). 지라 본문 끝에 적는다 */
  no: string;
  title: string;
  content: string | null;
  precondition: string | null;
  testPath: string | null;
  expected: string | null;
  priorityId: number;
  environmentName: string;
  platformNames: string[];
  reproPct: number | null;
  foundVersion: string | null;
  reporterName: string;
  reportedAt: Date;
  /** 담당자의 지라 accountId — 지라를 연결한 사람일 때만 (`J-35`) */
  assigneeAccountId: string | null;
};

export type JiraConfig = {
  baseUrl: string;
  jiraProjectKey: string;
  issueTypeId: string;
  labels: string | null;
  categoryFieldId: string | null;
  categoryValue: string | null;
  defaultParentKey: string | null;
  priorityMap: string | null;
  startDateFieldId: string | null;
  endDateFieldId: string | null;
  isActive: boolean;
};

/** 지라 사이트 주소를 견줄 모양 — 끝의 `/` 와 대소문자를 턴다 */
export const siteKey = (u: string | null | undefined) => (u ?? "").trim().replace(/\/+$/, "").toLowerCase();

/**
 * 우리 앱의 겉주소. 지라 본문에 **되돌아오는 링크**를 적는 데 쓴다 (`IT_BASE_URL`).
 * 안 주면 링크 없이 번호만 적는다 — **틀린 링크를 적는 것보다 낫다** (`J-19`).
 */
export function ourBaseUrl(): string | null {
  const v = (appEnv("BASE_URL") ?? "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
  return v || null;
}

/** 지라 티켓을 여는 주소. `https://…/browse/PROJ-123` */
export function browseUrl(baseUrl: string | null | undefined, jiraKey: string): string | null {
  const b = (baseUrl ?? "").replace(/\/+$/, "");
  if (!b || !jiraKey) return null;
  return `${b}/browse/${encodeURIComponent(jiraKey)}`;
}

// ★ 키 모양·우선순위 등급은 **클라이언트도 본다** → `lib/jira-const.ts` 에 있다.
export { JIRA_KEY_RE, JIRA_PRIORITIES, normalizeJiraKey } from "./jira-const";

/** `{"3":"Highest"}` → Map. ⚠️ 깨진 JSON 이 저장돼 있어도 **화면이 죽지 않게** 빈 Map */
export function parsePriorityMap(json: string | null | undefined): Map<number, string> {
  const m = new Map<number, string>();
  if (!json) return m;
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      const id = Number(k);
      if (Number.isInteger(id) && typeof v === "string" && v) m.set(id, v);
    }
  } catch {
    // 조용히 빈 Map. 우선순위를 못 보내는 것은 티켓 생성을 막을 일이 아니다.
  }
  return m;
}

/** 한국 시각 기준 날짜 `2026-10-16` — `toISOString()` 은 UTC 라 오전 9시 전이 전날이 된다 (`C-40-3`) */
const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
/** 본문에 적는 짧은 날짜 `10/16` */
const md = (d: Date) => {
  const [, m, dd] = ymd(d).split("-");
  return `${Number(m)}/${Number(dd)}`;
};

// ── ADF (지라 본문 형식) ───────────────────────────────────
//
// ⚠️ Jira Cloud 의 `description` 은 평문이 아니라 **ADF(JSON)** 다. 문자열을 넣으면 400.
// ⚠️ ADF 의 `text` 노드에는 줄바꿈을 못 넣는다 — 줄마다 목록 항목이나 문단으로 나눈다.

type Adf = Record<string, unknown>;
const text = (t: string, strong = false): Adf => (strong ? { type: "text", text: t, marks: [{ type: "strong" }] } : { type: "text", text: t });
const para = (...c: Adf[]): Adf => ({ type: "paragraph", content: c });
const item = (...c: Adf[]): Adf => ({ type: "listItem", content: c });
const bullets = (lines: string[]): Adf => ({ type: "bulletList", content: lines.map((l) => item(para(text(l)))) });
/** 하위 번호 목록 — 지라가 a. b. 로 그린다 */
const numbered = (lines: string[]): Adf => ({ type: "orderedList", attrs: { order: 1 }, content: lines.map((l) => item(para(text(l)))) });
const lines = (s: string | null | undefined) => (s ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
const orDash = (a: string[]) => (a.length ? a : ["—"]);
/** 단계 칸 — 묶음 하나(소제목 없음)면 예전처럼 번호 목록 하나, 여럿이면 «굵은 소제목 + 묶음마다 1부터» (D-01-6) */
const stepBlocks = (groups: StepGroup[]): Adf[] =>
  groups.length === 0 ? [numbered(["—"])]
    : groups.flatMap((g) => (g.title ? [para(text(g.title, true)), numbered(g.items)] : [numbered(g.items)]));

// ── 보낼 JSON 만들기 ──────────────────────────────────────

export type JiraPayload = { fields: Record<string, unknown> };

/**
 * 지라에 보낼 JSON. **미리보기와 실제 전송이 이 함수 하나를 쓴다** (`J-25`).
 *
 * 본문 — 팀의 지라 등록 틀 (`J-32`):
 *   1. 테스트 환경 :  ◦ 테스트 서버/버전(일자) : {검출 버전} · {환경} ({발생일})   ◦ 플랫폼 : {플랫폼}
 *   2. Precondition :  a. b. …      ← Precondition 칸 (2026-10-20 따로 받는다 · 옛 글은 `[사전조건]` 머리말)
 *   3. Test Action :   a. b. …      ← Test Action 칸
 *   4. 문제 현상 :     ◦ …          ← 이슈 내용
 *   5. 기대 결과 :     ◦ …
 *   6. 발생빈도 : 100%
 *   그 아래 한 줄 — 우리 이슈로 돌아오는 링크 · 우리 쪽 등록자
 *
 * ★ **제목은 이슈 제목 그대로** (`J-18`). 앞에 붙는 꼬리표(`[1차]` 등)는 작성자가 직접 적는다 — 사용자 결정.
 * ★ **보고자는 보내지 않는다** — 보낸 사람의 토큰으로 보내므로 지라가 그 사람을 보고자로 넣는다.
 */
export function buildPayload(src: JiraSource, cfg: JiraConfig, opts: { ourUrl?: string | null } = {}): JiraPayload {
  const steps = stepsOf(src.precondition, src.testPath);
  const server = [src.foundVersion, src.environmentName].filter(Boolean).join(" · ");

  const body: Adf[] = [
    {
      type: "orderedList",
      attrs: { order: 1 },
      content: [
        item(para(text("테스트 환경 :", true)), bullets([
          `테스트 서버/버전(일자) : ${server} (${md(src.reportedAt)})`,
          `플랫폼 : ${src.platformNames.join(", ") || "—"}`,
        ])),
        item(para(text("Precondition :", true)), ...stepBlocks(steps.preGroups)),
        item(para(text("Test Action :", true)), ...stepBlocks(steps.actionGroups)),
        item(para(text("문제 현상 :", true)), bullets(orDash(lines(src.content)))),
        item(para(text("기대 결과 :", true)), bullets(orDash(lines(src.expected)))),
        item(para(text("발생빈도 : ", true), text(src.reproPct != null ? `${src.reproPct}%` : "—"))),
      ],
    },
    para(
      text("IssueTracker "),
      opts.ourUrl ? { ...text(src.no), marks: [{ type: "link", attrs: { href: opts.ourUrl } }] } : text(src.no),
      text(` · 등록 ${src.reporterName}`),
    ),
  ];

  const fields: Record<string, unknown> = {
    project: { key: cfg.jiraProjectKey },
    issuetype: { id: cfg.issueTypeId },
    summary: src.title.slice(0, 250),
    description: { type: "doc", version: 1, content: body },
    // 기한 · 시작 날짜 · End date = 발생일 (J-34)
    duedate: ymd(src.reportedAt),
  };

  if (cfg.startDateFieldId) fields[cfg.startDateFieldId] = ymd(src.reportedAt);
  if (cfg.endDateFieldId) fields[cfg.endDateFieldId] = ymd(src.reportedAt);

  const labels = (cfg.labels ?? "").split(",").map((s) => s.trim().replace(/\s+/g, "_")).filter(Boolean);
  if (labels.length > 0) fields.labels = labels;

  const pri = parsePriorityMap(cfg.priorityMap).get(src.priorityId);
  if (pri) fields.priority = { name: pri };

  // 에픽은 프로젝트 설정 하나 — 그 테스트의 에픽 아래에 만든다 (사용자 결정)
  const parent = (cfg.defaultParentKey ?? "").trim().toUpperCase();
  if (parent) fields.parent = { key: parent };

  // ⚠️ 필드 ID 와 값 **둘 다** 있어야 보낸다. 반쪽이면 400 이다.
  if (cfg.categoryFieldId && cfg.categoryValue) fields[cfg.categoryFieldId] = { value: cfg.categoryValue };

  if (src.assigneeAccountId) fields.assignee = { accountId: src.assigneeAccountId };

  return { fields };
}

// ── 사용자별 토큰 (J-33) ───────────────────────────────────

export type JiraAuth = { email: string; token: string; accountId: string };

/**
 * 그 사람이 등록한 지라 토큰을 푼다. 못 쓰면 **왜 못 쓰는지**를 돌려준다 — 화면이 그대로 말한다.
 * ⚠️ 토큰 값은 이 함수 밖으로는 `fetch` 의 헤더로만 나간다. 로그·화면·이력에 싣지 않는다.
 */
export async function jiraAuthFor(userId: number, siteUrl: string): Promise<JiraAuth | { problem: string }> {
  const c = await prisma.userJiraCredential.findUnique({ where: { userId } });
  if (!c) return { problem: "내 계정 › 지라 연결에서 지라 토큰을 먼저 등록하세요." };
  if (siteKey(c.siteUrl) !== siteKey(siteUrl)) {
    return { problem: `등록한 지라 주소(${c.siteUrl})가 이 프로젝트의 지라 주소와 다릅니다. 내 계정에서 다시 등록하세요.` };
  }
  const token = unseal(c.tokenSealed);
  if (!token) return { problem: "저장된 토큰을 풀 수 없습니다(서버 열쇠가 바뀌었을 수 있습니다). 내 계정에서 다시 등록하세요." };
  return { email: c.email, token, accountId: c.accountId };
}

const basic = (email: string, token: string) => `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;

/**
 * 토큰이 진짜인지 지라에 묻는다 — `GET /rest/api/3/myself`. 맞으면 지라 계정 ID · 이름을 돌려준다.
 * ★ 등록할 때 한 번 확인한다. 틀린 토큰을 저장해 두면 보낼 때 가서야 401 을 맞는다.
 */
export async function verifyJiraAccount(siteUrl: string, email: string, token: string):
  Promise<{ ok: true; accountId: string; displayName: string | null } | { ok: false; message: string }> {
  let res: Response;
  try {
    res = await fetch(`${siteUrl.replace(/\/+$/, "")}/rest/api/3/myself`, {
      headers: { Authorization: basic(email, token), Accept: "application/json" },
      signal: AbortSignal.timeout(15_000), cache: "no-store",
    });
  } catch (e) {
    return { ok: false, message: `지라에 닿지 못했습니다 (${e instanceof Error ? e.message : String(e)}). 주소와 사내망·VPN 을 확인하세요.` };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, message: "지라가 이메일 또는 토큰을 받아들이지 않았습니다. 지라 로그인 이메일과 API 토큰을 다시 확인하세요." };
  if (!res.ok) return { ok: false, message: `지라가 거부했습니다 — ${res.status} ${jiraError(await res.text())}` };
  try {
    const o = (await res.json()) as { accountId?: string; displayName?: string };
    if (!o.accountId) return { ok: false, message: "지라 응답에 계정 ID 가 없습니다." };
    return { ok: true, accountId: o.accountId, displayName: o.displayName ?? null };
  } catch {
    return { ok: false, message: "지라 응답을 읽지 못했습니다 — 지라 주소가 맞는지 확인하세요." };
  }
}

/** 토큰 저장 — 암호문 · 끝 4자리만 */
export function sealToken(token: string) {
  return { tokenSealed: seal(token), tokenLast4: token.slice(-4) };
}

// ── 실제로 보내기 ──────────────────────────────────────────

export type JiraSendResult =
  | { ok: true; key: string; url: string | null }
  | { ok: false; message: string; status?: number };

/**
 * 티켓 하나를 만든다. ⚠️ 타임아웃 15초를 **우리가** 건다 — 무엇이 몇 초에 끊겼는지 그대로 올린다.
 * ⚠️ 실패 메시지에 지라의 `errors` 를 담는다 — 어느 칸이 문제인지 지라가 정확히 말해 준다.
 */
export async function createJiraIssue(payload: JiraPayload, cfg: JiraConfig, auth: JiraAuth): Promise<JiraSendResult> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/rest/api/3/issue`, {
      method: "POST",
      headers: { Authorization: basic(auth.email, auth.token), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (e) {
    return { ok: false, message: `지라에 닿지 못했습니다 (${e instanceof Error ? e.message : String(e)}). 주소와 사내망·VPN 을 확인하세요.` };
  }
  const raw = await res.text();
  if (!res.ok) return { ok: false, status: res.status, message: `${res.status} ${jiraError(raw)}` };
  let key = "";
  try {
    key = String((JSON.parse(raw) as { key?: string }).key ?? "");
  } catch {
    // 200 인데 JSON 이 아니면 프록시가 가로챈 것이다
  }
  if (!key) return { ok: false, message: "티켓은 만들어졌을 수 있으나 키를 읽지 못했습니다. 지라에서 확인하고 키를 손으로 적어 두세요." };
  return { ok: true, key, url: browseUrl(cfg.baseUrl, key) };
}

/** 지라의 오류 본문을 사람이 읽을 한 줄로 */
export function jiraError(raw: string): string {
  try {
    const o = JSON.parse(raw) as { errorMessages?: string[]; errors?: Record<string, string> };
    const parts = [...(o.errorMessages ?? []), ...Object.entries(o.errors ?? {}).map(([k, v]) => `${k}: ${v}`)];
    if (parts.length > 0) return parts.join(" · ").slice(0, 500);
  } catch {
    // 아래로
  }
  return (raw || "본문 없음").slice(0, 300);
}

// ── 화면이 쓰는 조회 ──────────────────────────────────────

/**
 * 이슈 상세가 지라 상자를 그리는 데 필요한 것 한 벌 (전체 페이지 · 사이드 패널 두 곳이 쓴다).
 * ★ 설정도 키도 없으면 `null` — 지라 절 자체를 안 그린다.
 */
export async function jiraBoxData(projectId: number, jiraKey: string | null, meId: number) {
  const cfg = await prisma.jiraSetting.findUnique({
    where: { projectId },
    select: { baseUrl: true, isActive: true, defaultParentKey: true },
  });
  if (!cfg && !jiraKey) return null;
  const mine = await prisma.userJiraCredential.findUnique({ where: { userId: meId }, select: { siteUrl: true } });
  return {
    active: cfg?.isActive ?? false,
    hasToken: !!mine && !!cfg && siteKey(mine.siteUrl) === siteKey(cfg.baseUrl),
    epicKey: cfg?.defaultParentKey ?? null,
    url: jiraKey ? browseUrl(cfg?.baseUrl, jiraKey) : null,
  };
}
