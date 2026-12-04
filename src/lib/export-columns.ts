/**
 * 엑셀 내보내기의 **열 목록** — 서버(`/api/issues/export`)와 열 고르기 창(`ExportButton`)이 함께 쓴다
 * (2026-11-16 · 사용자 지시 · `X-27`~`X-30`).
 *
 * ★ **열을 이 배열 한 곳에서만 정한다.** 서버와 화면이 따로 들고 있으면 열을 하나 늘린 날
 *   창에는 있는데 파일에 안 나오거나, 그 반대가 된다 (`buildWhere` 를 한 곳에 둔 것과 같은 이유).
 *   값을 꺼내는 함수는 서버에만 있다 — 이 파일은 브라우저에도 실리므로 DB 를 몰라야 한다.
 * ★ `key` 는 **바꾸지 않는다.** 사람마다 고른 열이 브라우저(`pt-export-cols`)에 이 이름으로 저장돼 있다.
 *   제목(`title`)은 바꿔도 된다.
 * ★ 기본 순서는 **원본 엑셀 그대로**다 (docs/01 2.1 의 B~O열 · K6). 새로 생긴 칸은 뒤에 붙인다.
 */
export const EXPORT_COLUMNS = [
  { key: "seq", title: "No.", width: 7 },
  { key: "priority", title: "우선순위", width: 10 },
  { key: "environment", title: "환경", width: 9 },
  { key: "system", title: "시스템", width: 15 },
  { key: "screen", title: "이슈 발생 화면", width: 20 },
  // ★ 2026-10-20 — Precondition 을 따로 받는다 (N-01-5 · X-26). `테스트 경로` 는 Test Action 이 됐다
  { key: "precondition", title: "Precondition", width: 36, wrap: true },
  { key: "testAction", title: "Test Action", width: 42, wrap: true },
  // ★ 2026-09-16 신설. `이슈 내용` **앞**이다 — 화면 목록과 같은 순서로 읽혀야 한다
  { key: "title", title: "이슈타이틀", width: 34, wrap: true },
  { key: "content", title: "이슈 내용", width: 42, wrap: true },
  { key: "expected", title: "테스트 기대값", width: 42, wrap: true },
  { key: "qai", title: "QAI #", width: 10 },
  { key: "reporter", title: "작성자", width: 10 },
  { key: "reportedAt", title: "이슈발생일", width: 12 },
  { key: "status", title: "이슈현황", width: 13 },
  { key: "assignee", title: "개발작업자", width: 11 },
  { key: "resolvedAt", title: "개발작업일", width: 12 },
  // ── 여기부터는 엑셀에 없던 칸이다
  { key: "round", title: "차수", width: 8 },
  { key: "platform", title: "플랫폼", width: 12 },
  { key: "foundVersion", title: "검출 버전", width: 11 },
  { key: "fixedVersion", title: "반영 버전", width: 11 },
  { key: "repro", title: "재현율", width: 9 },
  { key: "closeReason", title: "종결 사유", width: 12 },
  { key: "comments", title: "코멘트", width: 8 },
  { key: "attachments", title: "첨부", width: 7 },
  { key: "link", title: "링크", width: 34 },
] as const;

export type ExportColumnKey = (typeof EXPORT_COLUMNS)[number]["key"];
export const EXPORT_KEYS: readonly ExportColumnKey[] = EXPORT_COLUMNS.map((c) => c.key);

/**
 * `?cols=title,seq,…` → 내보낼 열(고른 **순서 그대로**).
 * ★ 모르는 이름 · 겹친 이름은 버린다. 하나도 안 남으면(또는 `cols` 가 없으면) **기본 전부** —
 *   옛 링크 · 저장된 필터 · JS 없는 브라우저의 `엑셀` 링크가 예전처럼 25열을 받는다 (`X-29`).
 */
export function parseExportCols(raw: string | null | undefined): ExportColumnKey[] {
  const known = new Set<string>(EXPORT_KEYS);
  const picked: ExportColumnKey[] = [];
  for (const k of (raw ?? "").split(",").map((s) => s.trim())) {
    if (known.has(k) && !picked.includes(k as ExportColumnKey)) picked.push(k as ExportColumnKey);
  }
  return picked.length ? picked : [...EXPORT_KEYS];
}
