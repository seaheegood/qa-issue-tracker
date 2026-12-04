/**
 * E2E 용 **가짜 지라** — 진짜 지라에 티켓을 만들지 않고 보내기 전 과정을 검증한다 (`e2e/04-jira.spec.ts`).
 *
 *   GET  /rest/api/3/myself   — 토큰 확인. `good-` 으로 시작하는 토큰만 통과 (accountId = `acc-<이메일 앞부분>`)
 *   POST /rest/api/3/issue    — 티켓 만들기. 받은 JSON 을 기록하고 `WEB-<n>` 을 돌려준다.
 *                               제목에 `[거부]` 가 있으면 400 + errors (지라가 칸을 거부하는 경우)
 *                               0.4초 늦게 답한다 — 두 번 누르기 시험에서 겹치게 하려고
 *   GET  /__sent               — 지금까지 받은 티켓들 (검증용)
 *   GET  /__health
 *
 * ★ 진짜 지라와 다른 점: 필드 이름·값을 검사하지 않는다. 그건 실제 토큰으로 한 건 보내 확인한다 (`docs/25`).
 */
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_JIRA_PORT || 3099);
const sent: { auth: string; fields: Record<string, unknown>; key: string }[] = [];
let n = 100;

const who = (h: string | undefined) => {
  const raw = Buffer.from(String(h ?? "").replace(/^Basic /, ""), "base64").toString();
  const i = raw.indexOf(":");
  return { email: raw.slice(0, i), token: raw.slice(i + 1) };
};

createServer((req, res) => {
  const json = (code: number, o: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.url === "/__health") return json(200, { ok: true });
  if (req.url === "/__sent") return json(200, sent);

  const { email, token } = who(req.headers.authorization);
  if (!token.startsWith("good-")) return json(401, { errorMessages: ["Unauthorized"] });

  if (req.method === "GET" && req.url === "/rest/api/3/myself") {
    return json(200, { accountId: `acc-${email.split("@")[0]}`, displayName: `지라 ${email.split("@")[0]}` });
  }
  if (req.method === "POST" && req.url === "/rest/api/3/issue") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => setTimeout(() => {
      const { fields } = JSON.parse(body) as { fields: Record<string, unknown> };
      if (String(fields.summary).includes("[거부]")) return json(400, { errorMessages: [], errors: { priority: "Priority name 'Nope' is not valid" } });
      const key = `WEB-${++n}`;
      sent.push({ auth: email, fields, key });
      json(201, { id: String(n), key });
    }, 400));
    return;
  }
  json(404, { errorMessages: ["not found"] });
}).listen(PORT, "127.0.0.1", () => console.log(`가짜 지라 :${PORT}`));
