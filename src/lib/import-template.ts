import type { TargetField } from "@/lib/import-map";

/**
 * 이슈 대량등록 **템플릿**의 열 — 한 곳에서 정한다 (2026-11-17 · 현장 요청 · `IM-75`~`IM-80`).
 *
 * ★ 템플릿 엑셀(`/api/imports/template`) · 올렸을 때의 **자동 짝짓기**(`guessField`) · 필수 검사(`REQUIRED_FIELDS`)가
 *   이 표를 같이 쓴다. 갈라 두면 템플릿에 «필수» 라고 적어 놓고 등록에서는 안 막는 일이 생긴다.
 * ★ 이름은 **등록 화면의 이름**을 쓴다(지라 틀 · `D-01-4`). 옛 이름 · 흔한 다른 이름은 `aliases` 로 받는다.
 */
export type TemplateColumn = {
  field: TargetField;
  title: string;
  required: boolean;
  width: number;
  wrap?: boolean;
  /** 이 프로젝트의 값 목록으로 엑셀 드롭다운을 달 칸 */
  list?: "priority" | "environment" | "platform" | "system";
  /** 작성 안내 시트의 설명 · 예시 */
  guide: string;
  example: string;
  aliases?: string[];
};

export const TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  { field: "title", title: "이슈타이틀", required: true, width: 34, wrap: true, guide: "목록에 보이는 한 줄", example: "로그인 버튼을 두 번 누르면 주문이 두 번 들어간다", aliases: ["제목", "이슈 타이틀", "타이틀"] },
  { field: "content", title: "문제 현상", required: true, width: 40, wrap: true, guide: "실제로 일어난 일", example: "주문 내역에 같은 주문이 두 줄 생긴다", aliases: ["이슈내용", "이슈 내용", "내용", "현상", "실제 결과"] },
  { field: "precondition", title: "Precondition", required: false, width: 30, wrap: true, guide: "사전 조건 (없으면 비워 둔다)", example: "로그인한 상태", aliases: ["사전조건", "사전 조건"] },
  { field: "testPath", title: "Test Action", required: true, width: 40, wrap: true, guide: "재현 순서 — 줄을 바꿔 1. 2. 3.", example: "1. 장바구니 진입\n2. 주문하기를 빠르게 두 번 누름", aliases: ["Test Action (테스트 경로)", "테스트 경로", "재현 경로", "재현 절차", "테스트 절차"] },
  { field: "expected", title: "기대 결과", required: true, width: 36, wrap: true, guide: "원래 이렇게 돼야 한다", example: "주문이 한 번만 들어간다", aliases: ["테스트 기대값", "기대값", "기대 값", "예상 결과"] },
  { field: "priority", title: "우선순위", required: true, width: 12, list: "priority", guide: "이 프로젝트의 우선순위 이름 (드롭다운)", example: "", aliases: [] },
  { field: "environment", title: "테스트 환경", required: true, width: 14, list: "environment", guide: "이 프로젝트의 환경 이름 (드롭다운)", example: "", aliases: ["환경"] },
  { field: "platform", title: "플랫폼", required: true, width: 10, list: "platform", guide: "한 칸에 하나 (드롭다운)", example: "", aliases: [] },
  { field: "reproRate", title: "재현율(%)", required: true, width: 10, guide: "숫자 — 100 · 50 · 50%", example: "100", aliases: ["재현율", "재현 율", "발생빈도"] },
  { field: "system", title: "시스템", required: false, width: 14, list: "system", guide: "이 프로젝트의 시스템 이름 (드롭다운)", example: "", aliases: [] },
  { field: "foundVersion", title: "검출 버전", required: false, width: 12, guide: "발견한 빌드 · 버전", example: "1.4.2", aliases: ["버전", "발견 버전"] },
  { field: "legacyScreenName", title: "화면명", required: false, width: 16, guide: "이슈가 난 화면", example: "주문 > 장바구니", aliases: ["화면", "이슈 발생 화면", "메뉴"] },
  { field: "externalRef", title: "QAI #", required: false, width: 10, guide: "다른 시스템의 번호", example: "", aliases: ["QAI", "외부 번호"] },
  { field: "reporter", title: "작성자", required: false, width: 10, guide: "우리 계정 이름 · 아이디. 못 맞추면 올린 사람", example: "", aliases: [] },
  { field: "reportedAt", title: "발생일", required: false, width: 12, guide: "YYYY-MM-DD. 비우면 오늘", example: "", aliases: ["이슈발생일", "등록일", "발견일"] },
  { field: "attachments", title: "첨부 파일명", required: false, width: 28, wrap: true, guide: "붙일 파일 이름 — 쉼표로 여러 개. 실물은 등록 단계의 «첨부 올리기» 에 한꺼번에 끌어다 놓는다 (이름으로 짝을 맞춘다)", example: "화면.png, 로그.txt", aliases: ["첨부", "첨부파일", "첨부 파일", "첨부파일명"] },
] as const;

/** 대량등록이 행마다 검사하는 필수 8칸 — 등록 화면과 같다 (`N-01-6` · `IM-80`) */
export const REQUIRED_FIELDS: readonly TargetField[] = TEMPLATE_COLUMNS.filter((c) => c.required).map((c) => c.field);

const norm = (s: string) => s.toLowerCase().replace(/[\s()[\]{}<>_\-./,·:;'"`*%#]/g, "");
const BY_NAME = new Map<string, TargetField>();
for (const c of TEMPLATE_COLUMNS) {
  for (const n of [c.title, ...(c.aliases ?? [])]) {
    if (!BY_NAME.has(norm(n))) BY_NAME.set(norm(n), c.field);
  }
}

/**
 * 머리글 → 이슈 칸 (자동 짝짓기 · `IM-79`). **글자가 같을 때만** — 공백 · 괄호 · 기호 · `*` 만 털고 본다.
 * 비슷한 말로 추측하지 않는다(`IM-55`). 못 맞추면 `null` — 사람이 고른다.
 */
export function guessField(header: string): TargetField | null {
  return BY_NAME.get(norm(header)) ?? null;
}
