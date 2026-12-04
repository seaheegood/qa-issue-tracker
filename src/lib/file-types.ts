/**
 * 올릴 수 있는 파일 형식 — **서버와 화면이 같이 쓴다** (2026-11-17 · `IM-91`).
 *
 * ★ 왜 `storage.ts` 에서 꺼냈나. `storage.ts` 는 `server-only`(디스크 · DB)라 화면이 못 부른다.
 *   그런데 zip 에서 꺼낸 파일 · 폴더에서 읽은 파일은 **브라우저가 형식을 안 붙여 준다**(`file.type === ""`).
 *   화면이 확장자로 형식을 붙여 보내야 하는데, 그 표를 화면에 따로 두면 **두 벌**이 되어
 *   한쪽만 늘린 날 *"올라간 것처럼 보이고 서버가 415"* 가 된다. 그래서 한 곳에 둔다.
 */

/** 화면에서 바로 미리보기가 되는 형식만 이미지로 친다. */
export const IMAGE_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
]);

/** 허용 형식. QA 가 실제로 붙이는 것 위주 — 스크린샷과 로그·명세 파일. */
export const ALLOWED_TYPES = new Set([
  ...IMAGE_TYPES,
  "application/pdf",
  "text/plain",
  "text/csv",
  // ★ 2026-11-26 · 사용자 지시 (D-48-1) — 명세 · 보고서를 md · html 로 주고받는다.
  //   html 은 **우리 주소에서 열리면 그 안의 스크립트가 로그인한 사람으로 돈다** — 그래서 늘 내려받기로만 준다(`/api/attachments`)
  "text/markdown",
  "text/html",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // xlsx
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // docx
]);

/** 확장자 → 형식. `ALLOWED_TYPES` 안의 것만 적는다 — 여기 없으면 못 올린다 */
const MIME_BY_EXT: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", pdf: "application/pdf",
  // 로그는 대개 `.log` 다. 내용은 글자라 txt 와 같은 형식으로 받는다
  txt: "text/plain", log: "text/plain", csv: "text/csv", zip: "application/zip",
  md: "text/markdown", markdown: "text/markdown", html: "text/html", htm: "text/html",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** 이름의 확장자로 본 형식. 모르는 확장자면 `""` */
export function mimeOfName(name: string): string {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  return MIME_BY_EXT[ext] ?? "";
}

/**
 * 파일이 들고 온 형식을 믿되, 비었거나 모르는 값이면 확장자로 본다.
 * 브라우저도 결국 확장자로 정한 값이라 믿음의 수준은 같다 — 다만 zip 안 · 폴더 안 파일에는 그 값이 없다.
 */
export function typeOf(name: string, given: string): string {
  // ★ 브라우저 · OS 마다 md 를 `text/x-markdown` · `""` 로 주기도 한다 — 모르는 값이면 확장자로 (D-48-1)
  return ALLOWED_TYPES.has(given) ? given : mimeOfName(name);
}
