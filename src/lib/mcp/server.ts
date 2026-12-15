import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { SessionUser } from "@/lib/auth";
import { getIssue, listIssues, listIssueTitles, listProjects, OpError, projectByKey, projectOptions } from "@/lib/ops/read";
import { ATTACH_TEXT_MAX, readAttachment } from "@/lib/ops/extra";
import {
  addCommentTool, bulkStatusTool, bulkUpdateTool, changeStatusTool, createIssueTool, editCommentTool,
  attachFileTool, MCP_UPLOAD_MAX, notificationsTool, readNotificationsTool, savedFiltersTool, savedFilterQuery,
  sendToJiraTool, setFieldsTool, setJiraKeyTool, updateIssueTextTool, uploadAttachmentTool,
} from "@/lib/mcp/write-tools";

/**
 * 이슈트래커 MCP 서버 — 도구 목록 (2026-11-17 · `docs/11` 15절).
 *
 * ★ 도구는 **웹과 같은 함수**(`src/lib/ops/*`)를 부른다. 여기에는 규칙을 두지 않는다 — 입력 모양과 설명만.
 * ★ 설명은 **한국어** — 쓰는 사람이 한국어로 시키고, Claude 가 그 말과 도구를 잇는다.
 *   값을 지어내지 않게, 코드가 필요한 칸은 *"project_options 로 확인"* 을 적어 둔다.
 * ★ 요청마다 새로 만든다(stateless) — 누가 부르는지(`user`)를 도구가 안다.
 */
type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type Result = { content: Content[]; isError?: boolean };

const ok = (data: unknown): Result => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (msg: string): Result => ({ content: [{ type: "text", text: msg }], isError: true });

/** 규칙에 걸린 것(`OpError`)은 사람 말로 돌려주고, 그 밖의 오류는 서버 로그에만 남긴다 */
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    return ok(await fn());
  } catch (e) {
    if (e instanceof OpError) return fail(e.message);
    console.error("[mcp]", e);
    return fail("서버 오류로 처리하지 못했습니다. 잠시 뒤 다시 시도하거나 웹에서 확인하세요.");
  }
}

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const projectArg = z.string().describe("프로젝트 키 (예: WEB). 모르면 list_projects");
const codes = (what: string) => z.array(z.string()).optional().describe(`${what} — 코드 여럿 (project_options 로 확인)`);

export function buildMcpServer(user: SessionUser, origin = "") {
  const server = new McpServer(
    { name: "issuetracker", version: "1.0.0" },
    {
      instructions:
        `사내 이슈트래커입니다. 지금 사용자: ${user.name}(${user.loginId}).\n` +
        "이슈 번호는 `W-12` 처럼 접두어-번호로 보이지만, 도구에는 프로젝트 키와 숫자 seq 를 따로 넣습니다.\n" +
        "상태 · 우선순위 · 환경 · 플랫폼 · 차수 · 사람 값은 지어내지 말고 project_options 에서 고르세요.\n" +
        "★ 이슈를 등록하기 전에는 **항상 중복부터 확인**하세요 (create_issue 전, 사용자가 따로 말하지 않아도):\n" +
        "  1) list_issue_titles 로 그 프로젝트의 이슈 제목을 받아 **뜻으로** 비교 — 표현이 달라도 같은 증상 · 같은 화면 · 같은 동작이면 후보.\n" +
        "  2) 후보는 get_issue 로 열어 재현 절차 · 플랫폼 · 환경 · 기대 결과까지 비교. 플랫폼 · 화면이 다르면 따로 고쳐야 하는 별개 이슈일 수 있다.\n" +
        "  3) 결과를 사용자에게 먼저 보여 주고 물으세요 — 같은 이슈면 등록하지 말고 그 번호를 알려 주고, 종결된 것이면 Reopen 을, 진행 중이면 코멘트 추가를 제안.\n" +
        "     후보가 없거나 사용자가 «별개» 라고 하면 그때 create_issue. 판단 근거(어느 번호와 무엇이 같고 다른지)를 짧게 적으세요.",
    },
  );

  server.registerTool("list_projects", {
    title: "프로젝트 목록",
    description: "이슈트래커의 프로젝트 목록(키 · 이름 · 이슈 번호 접두어 · 이슈 수). 프로젝트 키를 모를 때 먼저 부르세요.",
    annotations: READ,
  }, () => run(() => listProjects()));

  server.registerTool("project_options", {
    title: "프로젝트의 선택지",
    description:
      "한 프로젝트에서 쓸 수 있는 값 — 상태(코드 · 이름 · 분류) · 상태 전이 규칙(어디서 어디로 · 사유 필요 여부) · " +
      "우선순위 · 테스트 환경 · 시스템 · 플랫폼 · 차수 · 사람(loginId) · 종결 사유. 필터나 입력에 넣을 코드는 여기서 고릅니다.",
    inputSchema: { project: projectArg },
    annotations: READ,
  }, ({ project }) => run(() => projectOptions(project)));

  server.registerTool("list_issues", {
    title: "이슈 목록",
    description:
      "웹의 이슈 목록과 같은 조건 · 같은 차례로 이슈를 찾습니다. 기본은 **종결까지 전부**, 번호 내림차순, 한 쪽 50건. 미해결만은 unresolvedOnly. " +
      "결과의 total 이 웹 화면의 건수와 같습니다. 내 이슈는 assignee 에 내 loginId 를 넣으세요.",
    inputSchema: {
      project: projectArg,
      q: z.string().optional().describe("검색어 — 제목 · 본문 · 사전조건 · Test Action · 기대 결과 · 화면명. 숫자만 넣으면 그 번호도"),
      status: codes("상태"), priority: codes("우선순위"), environment: codes("테스트 환경"),
      system: codes("시스템"), platform: codes("플랫폼"), round: codes("차수 (미분류는 none)"),
      assignee: z.array(z.string()).optional().describe("담당자 loginId 여럿 (미지정은 none)"),
      reporter: z.array(z.string()).optional().describe("작성자 loginId 여럿"),
      seq: z.array(z.number().int()).optional().describe("이 번호들만"),
      includeClosed: z.boolean().optional().describe("(옛 인자 — 기본이 이미 전부라 넣지 않아도 됩니다)"),
      unresolvedOnly: z.boolean().optional().describe("미해결(OPEN · PENDING 분류)만"),
      not: z.boolean().optional().describe("걸린 조건(상태 · 우선순위 · … · 검색어)을 하나하나 뒤집기 — 예: priority=[MAJOR] + not → Major 가 아닌 이슈. 기간 · seq · unresolvedOnly 는 그대로"),
      sort: z.enum(["seq", "pri", "title", "created", "updated", "reported"]).optional().describe("정렬 기준 (기본 seq)"),
      dir: z.enum(["asc", "desc"]).optional().describe("기본 desc"),
      page: z.number().int().min(1).optional(),
      perPage: z.number().int().min(1).max(100).optional().describe("기본 50 · 최대 100"),
      savedFilter: z.string().optional().describe("저장된 필터 이름 — 그 조건을 먼저 깔고 위의 값으로 덮습니다 (list_saved_filters)"),
    },
    annotations: READ,
  }, ({ savedFilter, ...args }) => run(async () =>
    listIssues({ ...args, baseQuery: savedFilter ? await savedFilterQuery(user, args.project, savedFilter) : undefined })));

  // ★ 중복 확인용 제목 목록 (2026-11-19 · MC-15) — 서버는 넓게 주고, 뜻으로 고르는 건 Claude 가 한다
  server.registerTool("list_issue_titles", {
    title: "이슈 제목 목록 (중복 확인용)",
    description:
      "프로젝트의 이슈를 한 줄씩 «번호 [상태] 플랫폼 | 이슈타이틀» 로 **거르지 않고** 줍니다(번호 내림차순 · 종결 포함). " +
      "이슈를 등록하기 전 중복 확인에 쓰세요 — 키워드 검색(list_issues q)은 다른 말로 쓴 같은 문제를 놓칩니다. " +
      "이슈가 아주 많으면 unresolvedOnly 나 closedWithinDays 로 줄이세요. 의심되는 것은 get_issue 로 열어 비교.",
    inputSchema: {
      project: projectArg,
      unresolvedOnly: z.boolean().optional().describe("미해결(OPEN · PENDING 분류)만"),
      closedWithinDays: z.number().int().min(1).optional().describe("종결된 이슈는 최근 N일 안에 바뀐 것만 (미해결 · 처리됨은 전부)"),
      limit: z.number().int().min(1).max(5000).optional().describe("최대 줄 수 (기본 3000)"),
    },
    annotations: READ,
  }, (args) => run(() => listIssueTitles(args)));

  server.registerTool("get_issue", {
    title: "이슈 상세",
    description:
      "이슈 하나의 전부 — 제목 · Precondition · Test Action · 문제 현상 · 기대 결과 · 속성 · 코멘트(답글 포함) · 첨부 목록 · " +
      "지금 상태에서 갈 수 있는 상태(nextStatuses). history=true 면 변경 이력도. 첨부 내용은 get_attachment 로(이미지 · 로그).  'W-12' 는 project=W 의 키가 아니라 접두어이니, " +
      "프로젝트 키를 모르면 list_projects 의 issuePrefix 로 찾으세요.",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자 (W-12 → 12)"),
      history: z.boolean().optional().describe("변경 이력까지"),
    },
    annotations: READ,
  }, (args) => run(() => getIssue(args)));

  // ── 2단계 · 등록 · 수정 (2026-11-17 · MC-21~MC-25) ─────────────────────────
  const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
  const text = (what: string) => z.string().describe(what);

  server.registerTool("create_issue", {
    title: "이슈 등록",
    description:
      "새 이슈를 등록합니다 — 웹 등록 화면과 같은 규칙(필수 8칸 · 끈 값 거부 · 중복 차단 · 지라 자동 전송). " +
      "필수: title · content(문제 현상) · testAction · expected · reproPct(1~100) · priority · environment · platforms(1개 이상). " +
      "값(우선순위 · 환경 · 플랫폼 · 시스템 · 차수)은 project_options 의 코드나 이름으로. " +
      "이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같은 이슈가 이미 있으면 등록하지 않고 그 번호를 알려 줍니다. " +
      "★ 부르기 전에 list_issue_titles 로 뜻이 같은 이슈가 있는지 먼저 확인하고 사용자에게 보여 주세요(서버 안내문의 순서). " +
      "등록하기 전에 사용자에게 내용을 한 번 보여 주고 확인받으세요. 스크린샷 등 첨부는 등록한 뒤 attach_file 로.",
    inputSchema: {
      project: projectArg,
      title: text("이슈타이틀 — 한 줄 (최대 200자)"),
      content: text("문제 현상 — 무엇이 잘못됐는지"),
      testAction: text("Test Action — 재현 절차. 메뉴 진입부터 번호를 붙여 줄마다"),
      expected: text("기대 결과 — 원래 어떻게 동작해야 하는지"),
      precondition: z.string().optional().describe("Precondition — 사전 조건 (선택)"),
      reproPct: z.number().int().min(1).max(100).describe("재현율 % (1~100) — 항상이면 100"),
      priority: text("우선순위 코드 또는 이름"),
      environment: text("테스트 환경 코드 또는 이름"),
      platforms: z.array(z.string()).min(1).describe("재현된 플랫폼 코드 또는 이름 (1개 이상)"),
      system: z.string().optional().describe("시스템 (선택)"),
      round: z.string().optional().describe("차수 (선택)"),
      assignee: z.string().optional().describe("담당자 loginId (선택)"),
      foundVersion: z.string().optional().describe("검출 버전 (선택)"),
      screen: z.string().optional().describe("이슈 발생 화면 (선택)"),
      qai: z.string().optional().describe("QAI # (선택)"),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, (args) => run(() => createIssueTool(user, args)));

  server.registerTool("update_issue_text", {
    title: "이슈 본문 수정",
    description:
      "이슈의 글 칸을 고칩니다 — 바꿀 칸만 changes 에 넣으세요(안 넣은 칸은 그대로). " +
      "version 에는 get_issue 가 준 version 을 그대로 넣습니다. 읽은 뒤에 누가 본문을 고쳤으면 덮어쓰지 않고 거절합니다 — 그때는 다시 get_issue. " +
      "칸 이름: title · precondition · testAction · content(문제 현상) · expected · screen · qai · foundVersion · fixedVersion. 제목은 비울 수 없습니다.",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자"),
      version: text("get_issue 의 version"),
      changes: z.object({
        title: z.string().optional(), precondition: z.string().nullable().optional(),
        testAction: z.string().nullable().optional(), content: z.string().nullable().optional(),
        expected: z.string().nullable().optional(), screen: z.string().nullable().optional(),
        qai: z.string().nullable().optional(), foundVersion: z.string().nullable().optional(),
        fixedVersion: z.string().nullable().optional(),
      }).describe("바꿀 칸만 — 비우려면 null"),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => updateIssueTextTool(user, args)));

  server.registerTool("set_fields", {
    title: "이슈 속성 변경",
    description:
      "이슈의 속성을 바꿉니다 — 넣은 것만 바뀝니다. priority · environment · system · round 는 코드나 이름(system · round 를 비우려면 none), " +
      "assignee 는 loginId(비우려면 none), reproPct 는 1~100, platforms 는 고른 것으로 통째로 바꿉니다. " +
      "상태는 여기서 못 바꿉니다(전이 규칙 · 사유가 있어 별도 도구로).",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자"),
      priority: z.string().optional(), environment: z.string().optional(),
      system: z.string().optional(), round: z.string().optional(),
      assignee: z.string().optional(), reproPct: z.number().int().min(1).max(100).optional(),
      platforms: z.array(z.string()).min(1).optional(),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => setFieldsTool(user, args)));

  // ── 3단계 · 코멘트 · 상태 (2026-11-17 · MC-30~MC-33) ─────────────────────────
  server.registerTool("add_comment", {
    title: "코멘트 달기",
    description:
      "이슈에 코멘트를 답니다(웹과 같이 작성자 · 시각은 자동). replyTo 에 코멘트 id 를 넣으면 그 코멘트의 답글(답글의 답글은 안 됨). " +
      "본문에 `@이름` 을 쓰면 그 사람에게 알림이 갑니다(project_options 의 people 의 이름). " +
      "고친 내용을 남길 때는 원인 · 수정 내용 · 커밋/PR · 확인 방법을 짧게 정리하세요. " +
      "★ 코멘트에 파일(스크린샷 등)을 붙이려면 이 도구가 돌려준 commentId 를 attach_file 의 commentId 에 넣으세요 — 안 넣으면 이슈 본문 첨부가 됩니다.",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자"),
      body: text("코멘트 본문 (최대 2만 자)"),
      replyTo: z.number().int().optional().describe("답글이면 부모 코멘트 id (get_issue 의 comments[].id)"),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, (args) => run(() => addCommentTool(user, args)));

  server.registerTool("edit_comment", {
    title: "내 코멘트 고치기",
    description: "내가 쓴 코멘트의 본문을 고칩니다(남의 것은 못 고침). 고치기 전 글은 변경 이력에 남고, 화면에 «수정됨» 이 붙습니다. 지우기는 웹에서만.",
    inputSchema: {
      project: projectArg,
      commentId: z.number().int().describe("get_issue 의 comments[].id"),
      body: text("새 본문"),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => editCommentTool(user, args)));

  server.registerTool("change_status", {
    title: "상태 변경",
    description:
      "이슈의 상태를 바꿉니다 — 웹과 같은 전이 규칙. 갈 수 있는 상태와 사유 필요 여부는 get_issue 의 nextStatuses 를 먼저 보세요. " +
      "사유가 필요한 길(requireNote)이면 note 에 noteLabel 의 내용을 적고, Fixed 로 갈 때 반영 버전이 아직 없으면 fixedVersion 이 필요합니다. " +
      "Closed 로 갈 때는 closeReason(QA_CONFIRMED · NOT_AN_ISSUE · DUPLICATE · ON_HOLD — 이름도 됨)이 필요하고, " +
      "QA확인완료 외에는 note 도 필요합니다. DUPLICATE 면 duplicateOf 에 원본 번호의 숫자. 바꾸기 전에 사용자에게 확인받으세요.",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자"),
      status: text("바꿀 상태 — 코드 또는 이름 (예: FIXED · Fixed)"),
      note: z.string().optional().describe("사유 · 메모 (전이가 요구하면 필수)"),
      fixedVersion: z.string().optional().describe("반영 버전 (Fixed 로 갈 때 · 아직 없으면 필수)"),
      closeReason: z.string().optional().describe("종결 사유 (Closed 로 갈 때)"),
      duplicateOf: z.number().int().optional().describe("중복이면 원본 이슈 번호의 숫자"),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => changeStatusTool(user, args)));

  // ── 4단계 · 일괄 · 첨부 · 지라 · 저장된 필터 · 알림 (2026-11-17 · MC-40~MC-44) ─────
  const seqs = z.array(z.number().int().min(1)).min(1).max(100).describe("이슈 번호의 숫자들 (최대 100건)");

  server.registerTool("bulk_update", {
    title: "일괄 편집",
    description:
      "여러 이슈의 담당자 · 차수 · 우선순위 · 플랫폼을 한꺼번에 바꿉니다(웹의 «일괄»과 같음 · 최대 100건 · 이미 그 값인 건 건너뜀). " +
      "value 는 코드 · 이름 · loginId(비우기는 none), field=platform 이면 platforms 에 고른 것 전부(통째로 바꿈). 바꾸기 전에 사용자에게 확인받으세요.",
    inputSchema: {
      project: projectArg, seqs,
      field: z.enum(["assignee", "round", "priority", "platform"]),
      value: z.string().optional().describe("assignee 는 loginId · round/priority 는 코드나 이름 · 비우기는 none"),
      platforms: z.array(z.string()).optional().describe("field=platform 일 때"),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => bulkUpdateTool(user, args)));

  server.registerTool("bulk_change_status", {
    title: "일괄 상태 변경",
    description:
      "여러 이슈의 상태를 한꺼번에 — 웹과 같이 **되는 것만** 바뀌고, 전이 규칙에 막힌 건 번호와 이유를 돌려줍니다. " +
      "먼저 apply 없이 불러 미리보기(바뀔 것 · 막힌 것 · 필요한 칸 needs)를 사용자에게 보여 주고, 확인받은 뒤 apply=true 로 다시 부르세요. " +
      "note · fixedVersion · closeReason 은 바뀌는 이슈 전부에 같이 남습니다. 종결 사유 DUPLICATE 는 일괄로 못 합니다.",
    inputSchema: {
      project: projectArg, seqs,
      status: text("바꿀 상태 — 코드 또는 이름"),
      apply: z.boolean().optional().describe("true 면 실제로 바꿈. 없으면 미리보기만"),
      note: z.string().optional(), fixedVersion: z.string().optional(), closeReason: z.string().optional(),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => bulkStatusTool(user, args)));

  server.registerTool("upload_attachment", {
    title: "첨부 올리기",
    description:
      "**아주 작은 파일**(수 KB — 짧은 로그 조각 등)만 base64 로 직접 붙입니다. " +
      "스크린샷 · 이미지 · 큰 로그처럼 **디스크에 있는 파일은 attach_file 을 쓰세요** — base64 를 직접 쓰면 길이 한계로 실패합니다. " +
      `최대 ${Math.round(MCP_UPLOAD_MAX / 1024 / 1024)}MB · 웹과 같은 허용 형식. 변경 이력에 남습니다.`,
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1),
      fileName: text("파일 이름 (확장자 포함 — 형식을 여기서도 봅니다)"),
      contentBase64: text("파일 내용 base64"),
      mimeType: z.string().optional().describe("모르면 비워 두세요 — 확장자로 정합니다"),
      commentId: z.number().int().optional().describe("코멘트에 붙일 때 — add_comment 가 돌려준 commentId(내가 쓴 코멘트만). 없으면 이슈 본문 첨부"),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, (args) => run(() => uploadAttachmentTool(user, args)));

  server.registerTool("attach_file", {
    title: "파일 붙이기 (스크린샷 등)",
    description:
      "디스크에 있는 파일(스크린샷 PNG · JPG · 로그 · PDF · 엑셀 등 · 최대 10MB)을 이슈 본문에 붙입니다. " +
      "이 도구는 **1회용 업로드 주소와 curl 명령**을 돌려줍니다 — 받은 `run` 명령을 **Bash 로 그대로 실행**하세요(파일이 Claude 를 거치지 않고 서버로 바로 갑니다). " +
      "출력이 'OK — …' 면 붙은 것입니다. 주소는 10분 · 한 번만. 사용자가 채팅에 붙여 넣은 이미지는 파일이 아니라서 못 보냅니다 — 파일 경로(예: ~/Desktop/스크린샷.png)를 물어보세요. " +
      "새 이슈에 붙이려면 create_issue 다음에 부르세요. " +
      "★ **코멘트에 붙이려면 commentId** 를 넣으세요(add_comment 가 돌려준 값 · 내가 쓴 코멘트만) — 없으면 이슈 본문 첨부가 됩니다. " +
      "사용자가 «댓글/코멘트에 첨부» 라고 하면 반드시 commentId 를 넣습니다.",
    inputSchema: {
      project: projectArg,
      seq: z.number().int().min(1).describe("이슈 번호의 숫자"),
      path: text("붙일 파일의 경로 (절대 경로 — 예: /Users/<나>/Desktop/screen.png)"),
      commentId: z.number().int().optional().describe("코멘트에 붙일 때 — add_comment 가 돌려준 commentId. 없으면 이슈 본문 첨부"),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, (args) => run(() => attachFileTool(user, { ...args, serverUrl: origin })));

  server.registerTool("send_to_jira", {
    title: "지라로 보내기",
    description:
      "이슈를 지라 티켓으로 보냅니다 — **내 지라 연결(내 계정 › 지라 연결)** 로, 프로젝트 설정의 에픽 아래에(웹의 [지라로 보내기]와 같음). " +
      "지라를 연결하지 않았거나 연동이 꺼져 있으면 보내지 않고 이유와 보냈을 내용을 돌려줍니다.",
    inputSchema: { project: projectArg, seq: z.number().int().min(1) },
    annotations: { ...WRITE, idempotentHint: false, openWorldHint: true },
  }, (args) => run(() => sendToJiraTool(user, args)));

  server.registerTool("set_jira_key", {
    title: "지라 키 적어 두기",
    description: "이미 지라에 있는 티켓 키(예: PROJ-123)를 이 이슈에 이어 둡니다(토큰 불필요). 빈 문자열이면 연결을 끊습니다. 이 앱에서 보낸 티켓은 못 바꿉니다.",
    inputSchema: { project: projectArg, seq: z.number().int().min(1), jiraKey: z.string() },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => setJiraKeyTool(user, args)));

  server.registerTool("list_saved_filters", {
    title: "저장된 필터",
    description: "이 프로젝트에서 쓸 수 있는 저장된 필터(내 것 + 공유된 것) — 이름을 list_issues 의 savedFilter 에 넣으면 그 조건으로 찾습니다.",
    inputSchema: { project: projectArg },
    annotations: READ,
  }, (args) => run(() => savedFiltersTool(user, args)));

  server.registerTool("list_notifications", {
    title: "내 알림",
    description: "내게 온 알림(담당 배정 · 코멘트 · 멘션 · 상태 변경 · 종결) — 최신순. unreadOnly=true 면 안 읽은 것만. kind 로 종류만(웹 알림 화면의 탭과 같다). 안 읽은 수(unread)도 같이.",
    inputSchema: {
      unreadOnly: z.boolean().optional(),
      kind: z.enum(["mention", "status", "comment", "assigned"]).optional().describe("종류 — mention(멘션) · status(상태 변경 · 종결) · comment(코멘트) · assigned(담당 배정)"),
      limit: z.number().int().min(1).max(100).optional().describe("기본 30"),
    },
    annotations: READ,
  }, (args) => run(() => notificationsTool(user, args)));

  server.registerTool("mark_notifications_read", {
    title: "알림 읽음",
    description: "내 알림을 읽음으로 — ids 를 주면 그것만, 없으면 전부.",
    inputSchema: { ids: z.array(z.number().int()).optional() },
    annotations: { ...WRITE, idempotentHint: true },
  }, (args) => run(() => readNotificationsTool(user, args)));

  // ── 첨부 내용 보기 (2026-11-17 · MC-45) ─────────────────────────────────────
  server.registerTool("get_attachment", {
    title: "첨부 내용 보기",
    description:
      "첨부 하나의 내용을 봅니다 — 스크린샷 같은 이미지(PNG · JPEG · GIF · WebP · 5MB 까지)는 이미지 그대로, " +
      `로그 · TXT · CSV · MD · HTML 은 글자로(앞 ${Math.round(ATTACH_TEXT_MAX / 1024)}KB 까지). PDF · 엑셀 · 워드 · zip 은 아직 정보만 돌려줍니다. ` +
      "id 는 get_issue 의 attachments[].id (코멘트 첨부는 comments[].attachments[].id).",
    inputSchema: {
      project: projectArg,
      attachmentId: z.number().int().min(1).describe("첨부 id"),
    },
    annotations: READ,
  }, async ({ project, attachmentId }) => {
    try {
      const p = await projectByKey(project);
      const v = await readAttachment(p, attachmentId);
      if (!v) return fail(`첨부 ${attachmentId} 가 ${p.key} 프로젝트에 없습니다. get_issue 의 attachments[].id 를 확인하세요.`);
      const meta = { content: [{ type: "text" as const, text: JSON.stringify(v.meta) }] };
      if (v.kind === "image") return { content: [...meta.content, { type: "image" as const, data: v.base64, mimeType: v.mimeType }] };
      if (v.kind === "text") {
        return { content: [...meta.content, { type: "text" as const, text: v.text + (v.truncated ? `\n\n…(앞 ${Math.round(ATTACH_TEXT_MAX / 1024)}KB 까지만 — 나머지는 웹에서)` : "") }] };
      }
      return { content: [...meta.content, { type: "text" as const, text: v.reason }] };
    } catch (e) {
      if (e instanceof OpError) return fail(e.message);
      console.error("[mcp]", e);
      return fail("서버 오류로 첨부를 열지 못했습니다.");
    }
  });

  return server;
}
