import { NextResponse, type NextRequest } from "next/server";

/**
 * 로그인 안 한 요청을 로그인 화면으로 돌린다.
 *
 * ⚠️ Next.js 16 부터 `middleware.ts` 는 **`proxy.ts` 로 이름이 바뀌었다.**
 *    함수 이름도 middleware → proxy. 예전 이름도 동작하지만 경고가 뜬다.
 *
 * ⚠️ 여기서는 **쿠키가 있는지만** 본다. 세션이 진짜 유효한지는 검사하지 않는다.
 *    이 파일은 Edge 런타임에서 도는데 Prisma(=DB 연결)를 쓸 수 없기 때문이다.
 *
 * 진짜 검증은 (app)/layout.tsx 의 requireUser() 가 DB를 보고 한다.
 * 즉 여기는 "빠른 1차 거름망"이고, 실제 자물쇠는 레이아웃에 있다.
 * 쿠키만 위조해서는 아무것도 못 본다.
 */
/**
 * 로그인 없이 지나가는 경로.
 *
 * ★ `/api/diag` 는 **자기 자신이 문을 지킨다** — `IT_DIAG_KEY` 가 없으면 404,
 *   열쇠가 틀려도 404 다. 여기서 막으면 «DB 에 왜 못 붙는지» 를 보려는 진단이
 *   **DB 를 보는 로그인에 막히는** 앞뒤가 뒤바뀐 상태가 된다 (2026-09-20 에 실제로 겪었다).
 */
// ★ `/api/mcp` — Claude(MCP) 통신구 (2026-11-17 · MC-02). 쿠키가 아니라 **토큰**으로 스스로 확인하고,
//   못 쓰면 `/login` 이 아니라 JSON 401 을 낸다 — Claude 는 브라우저가 아니다.
const PUBLIC_PATHS = ["/login", "/api/diag", "/api/mcp"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // ⚠️ 경로 **단위로** 맞춘다 — 예전 `startsWith` 는 `/api/mcpx` · `/loginx` 까지 열어 줬다
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  if (!req.cookies.get("it_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  // ★ 지금 주소를 서버에 넘긴다 — 레이아웃은 주소를 못 본다. 임시 비밀번호인 사람을
  //   `내 계정` 밖으로 못 나가게 하려면 `requireUser()` 가 어디서 불렸는지 알아야 한다 (L-20)
  const headers = new Headers(req.headers);
  headers.set("x-it-path", pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // 정적 파일과 내부 경로는 건너뛴다
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
