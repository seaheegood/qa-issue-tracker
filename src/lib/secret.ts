import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { appEnv } from "@/lib/db-url";

/**
 * **DB 에 넣는 비밀값을 잠그는 한 곳** — 지금은 사용자별 지라 토큰뿐이다 (2026-10-19 · `J-33`).
 *
 * ★ 왜 암호화하나. 토큰을 평문으로 두면 **백업 덤프에 그대로 쌓인다**(`backups/` 는 같은 맥 · 10벌).
 *   그래서 예전엔 토큰을 DB 에 아예 안 두고 `.env` 공용 계정 하나만 썼다(`J-11`). 사용자마다 토큰을 받게 되면서
 *   DB 에 둘 수밖에 없어졌고, 대신 **열쇠를 DB 밖(`.env` 의 `IT_SECRET_KEY`)에** 둔다 — 백업에는 암호문만 남는다.
 *
 * ★ AES-256-GCM. 저장 모양: `v1:` + base64(iv 12바이트 · tag 16바이트 · 암호문). 버전 머리는 나중에 방식을 바꿀 때 쓴다.
 * ⚠️ **열쇠를 잃으면 저장된 토큰은 못 푼다.** 사람들이 내 계정에서 다시 등록하면 된다 — 그래서 열쇠는 백업하지 않는다(의도).
 * ⚠️ 열쇠는 `npm run secret-key` 가 `.env` 에 만든다. 값을 화면·로그·대화에 내지 않는다(절대규칙 8).
 */

function key(): Buffer | null {
  const raw = (appEnv("SECRET_KEY") ?? "").trim().replace(/^["']|["']$/g, "");
  if (!raw) return null;
  const k = Buffer.from(raw, "base64");
  return k.length === 32 ? k : null;
}

/** 열쇠가 서버에 있나 — 화면이 «등록할 수 없다» 를 말할 때 쓴다 */
export const hasSecretKey = () => key() !== null;

export function seal(plain: string): string {
  const k = key();
  if (!k) throw new Error("IT_SECRET_KEY 가 없습니다 — 서버 폴더에서 npm run secret-key 를 실행하세요.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}

/** 못 풀면 `null` — 열쇠가 바뀌었거나 값이 깨졌다. 부르는 쪽이 «다시 등록하세요» 를 말한다 */
export function unseal(sealed: string | null | undefined): string | null {
  const k = key();
  if (!k || !sealed?.startsWith("v1:")) return null;
  try {
    const buf = Buffer.from(sealed.slice(3), "base64");
    const d = createDecipheriv("aes-256-gcm", k, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
