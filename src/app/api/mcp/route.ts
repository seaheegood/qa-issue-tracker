import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { userFromBearer } from "@/lib/api-token";
import { buildMcpServer } from "@/lib/mcp/server";

/**
 * Claude(MCP) 통신구 — `POST /api/mcp` (2026-11-17 · `docs/11` 15절 `MC-02`).
 *
 *     claude mcp add -s user --transport http issuetracker http://<서버>/api/mcp --header "Authorization: Bearer itk_…"
 *
 * ★ **기존 서버에 문 하나만 더했다.** 따로 띄우는 서버가 없다 — 같은 DB · 같은 규칙 · 같은 배포.
 * ★ 상태를 들고 있지 않는다(stateless) — 요청마다 서버 · transport 를 새로 만들고 버린다.
 *   pm2 가 다시 떠도 연결이 안 깨지고, 메모리에 쌓이는 것이 없다.
 * ★ 쿠키가 아니라 **개인 토큰**으로 누구인지 안다(`userFromBearer`). 못 쓰면 `/login` 이 아니라 **JSON 401**.
 *   `proxy.ts` 가 이 경로를 통과시킨다 — 문은 여기서 지킨다.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unauthorized() {
  return Response.json(
    { error: "이슈트래커 토큰이 없거나 끊겼습니다. 웹의 «내 계정 › Claude 연결» 에서 새로 만드세요." },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="issuetracker"' } },
  );
}

async function handle(req: Request) {
  const user = await userFromBearer(req);
  if (!user) return unauthorized();
  // 들어온 주소 — `IT_BASE_URL` 이 없을 때 업로드 주소(attach_file)를 만드는 데 쓴다
  const origin = `${req.headers.get("x-forwarded-proto") ?? "http"}://${req.headers.get("host") ?? "localhost"}`;
  const server = buildMcpServer(user, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,   // stateless
    enableJsonResponse: true,        // 한 번 묻고 한 번 답한다 — 스트림을 열어 둘 일이 없다
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // 응답을 다 만든 뒤 버린다
    void transport.close();
    void server.close();
  }
}

export const POST = handle;

/**
 * ★ GET(서버 → 클라이언트 알림 스트림) · DELETE(세션 끝내기)는 **405** — stateless 라 열어 둘 스트림도, 끝낼 세션도 없다.
 *   MCP 규격이 허용하는 답이다(«SSE 를 주지 않으면 405»). 예전엔 GET 도 받아 스트림을 열자마자 닫아,
 *   서버 로그에 *"destination stream closed early"* 를 남길 수 있었다.
 */
function notAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
export const GET = notAllowed;
export const DELETE = notAllowed;
