import "server-only";
import { randomBytes } from "node:crypto";

/**
 * Claude(MCP)로 **큰 파일** 붙이기 — 1회용 업로드 표 (2026-11-18 · `MC-46`).
 *
 * ★ 왜 — 예전 `upload_attachment` 는 파일을 **base64 글자로 Claude 가 직접 써서** 보냈다. Claude 가 한 번에 쓸 수 있는
 *   글자 수에 한계가 있어 스크린샷(수백 KB → base64 수십만 자)은 못 보냈다. 이제 Claude 는 **주소만** 받고,
 *   Claude Code 가 `curl -F file=@경로` 로 **디스크에서 서버로 바로** 보낸다 — 파일이 Claude 를 거치지 않는다.
 * ★ 표는 **10분 · 한 번만 · 그 사람 · 그 이슈**. 토큰(itk_)은 주소에 싣지 않는다 — 명령이 화면 · 기록에 남아도 위험이 짧다.
 * ★ 메모리에 둔다 — 운영은 pm2 한 프로세스다. 서버가 다시 뜨면 표가 사라질 뿐(다시 받으면 된다). `globalThis` 라
 *   개발 서버가 모듈을 다시 읽어도 유지된다.
 */
export type Ticket = {
  userId: number; projectId: number; projectKey: string; seq: number;
  /** 코멘트에 붙일 때 (MC-48) — 없으면 이슈 본문 */
  commentId?: number | null;
  exp: number;
};

const TTL_MS = 10 * 60_000;
const store: Map<string, Ticket> =
  ((globalThis as unknown as { __itUploadTickets?: Map<string, Ticket> }).__itUploadTickets ??= new Map());

export function issueTicket(t: Omit<Ticket, "exp">) {
  const now = Date.now();
  for (const [k, v] of store) if (v.exp < now) store.delete(k);   // 지난 것 정리
  const id = randomBytes(24).toString("base64url");
  store.set(id, { ...t, exp: now + TTL_MS });
  return { id, expiresAt: new Date(now + TTL_MS) };
}

/** 한 번 쓰면 사라진다. 없거나 지났으면 null */
export function takeTicket(id: string): Ticket | null {
  const t = store.get(id);
  store.delete(id);
  return t && t.exp >= Date.now() ? t : null;
}
