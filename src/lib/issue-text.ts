/**
 * 이슈 **본문 수정 폼**이 다루는 아홉 칸 (2026-10-20 Precondition 추가) — 서버(`updateIssueText`)와 화면(`IssueEditor`)이 같이 쓴다.
 *
 * ★ 왜 한 곳에 두나 (2026-10-02 · `D-127`~`D-129`).
 *   같은 이슈를 두 사람이 고칠 때 **칸마다** 세 값을 견준다 —
 *   «내가 고치기 시작한 값(base)» · «내가 보낸 값» · «지금 DB 의 값».
 *   서버와 화면이 **서로 다르게 다듬으면**(한쪽만 `trim` 하거나 자르는 길이가 다르면)
 *   끝에 붙은 빈칸 하나가 *"남이 고쳤다"* 로 읽힌다. 다듬는 규칙은 여기 하나뿐이다.
 *
 * ⚠️ `"use server"` 도 `server-only` 도 붙이지 않는다 — 화면이 가져다 쓴다.
 */

export type IssueText = {
  title: string | null;
  content: string | null;
  precondition: string | null;
  testPath: string | null;
  expected: string | null;
  legacyScreenName: string | null;
  externalRef: string | null;
  foundVersion: string | null;
  fixedVersion: string | null;
};

export type IssueTextKey = keyof IssueText;

/**
 * 칸마다 — 폼의 `name` · 길이 상한 · 이력에 적는 키 · 사람이 읽는 이름.
 *
 * ⚠️ `history` 는 **영문 스네이크만.** 표시 이름은 화면(`HistoryList`)이 맡는다.
 *   한글을 섞어 저장하면 나중에 이름을 바꿀 때 과거 이력을 못 읽는다.
 * ⚠️ `form` 이 키와 다른 건 `screen` 하나다 (`legacyScreenName` — 엑셀 시절 이름의 흔적).
 */
export const ISSUE_TEXT_FIELDS = [
  { key: "title",            form: "title",        max: 200,  history: "title",         label: "이슈타이틀" },
  { key: "precondition",     form: "precondition", max: 2000, history: "precondition",  label: "Precondition" },
  { key: "testPath",         form: "testPath",     max: 2000, history: "test_path",     label: "Test Action" },
  { key: "content",          form: "content",      max: 5000, history: "content",       label: "문제 현상" },
  { key: "expected",         form: "expected",     max: 3000, history: "expected",      label: "기대 결과" },
  { key: "legacyScreenName", form: "screen",       max: 200,  history: "screen",        label: "이슈 발생 화면" },
  { key: "externalRef",      form: "externalRef",  max: 50,   history: "external_ref",  label: "QAI #" },
  { key: "foundVersion",     form: "foundVersion", max: 50,   history: "found_version", label: "검출 버전" },
  { key: "fixedVersion",     form: "fixedVersion", max: 50,   history: "fixed_version", label: "반영 버전" },
] as const satisfies readonly {
  key: IssueTextKey; form: string; max: number; history: string; label: string;
}[];

/**
 * 한 칸을 다듬는다 — 줄바꿈을 `\n` 으로 맞추고, 앞뒤 빈칸을 떼고, 상한에서 자르고, 비면 `null`.
 *
 * ⚠️⚠️ **줄바꿈을 맞추지 않으면 여러 줄짜리 칸이 전부 «건드린 칸» 이 된다** (2026-10-02 에 겪었다).
 *   브라우저는 폼을 보낼 때 `<textarea>` 의 줄바꿈을 **`\r\n` 으로 바꿔** 보낸다 (HTML 규격).
 *   그런데 화면이 들고 있는 값과 `base` 는 `\n` 이다. 글자는 똑같은데 서버에서는
 *   *"내 값 ≠ base"* 가 되어 — 안 건드린 테스트 경로가 **고친 것으로 읽히고**,
 *   그 사이 남이 그 칸을 고쳤으면 **있지도 않은 충돌**로 저장이 막힌다.
 *   곁가지로, 예전에는 같은 이유로 *"테스트 경로 — 수정함"* 이 이력에 **거짓으로** 남았다.
 */
export function normalizeText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/\r\n?/g, "\n").trim().slice(0, max) || null;
}

/** 여덟 칸을 한꺼번에. `raw` 의 키는 **모델 키**(`legacyScreenName` …)다. */
export function normalizeIssueText(raw: Partial<Record<IssueTextKey, unknown>>): IssueText {
  const out = {} as IssueText;
  for (const f of ISSUE_TEXT_FIELDS) out[f.key] = normalizeText(raw[f.key], f.max);
  return out;
}

/**
 * 폼이 숨겨 보낸 `base`(JSON)를 읽는다. 못 읽으면 `null`.
 *
 * ⚠️ 여덟 칸이 **전부** 있어야 한다. 하나라도 빠지면 그 칸은 *"비어 있던 것"* 으로 읽혀
 *   남의 글을 조용히 덮는다 — 그럴 바엔 저장을 거절하는 쪽이 낫다.
 */
export function parseIssueTextBase(raw: unknown): IssueText | null {
  if (typeof raw !== "string" || !raw) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  for (const f of ISSUE_TEXT_FIELDS) {
    const v = rec[f.key];
    if (v !== null && typeof v !== "string") return null;
  }
  return normalizeIssueText(rec);
}
