import { zip } from "@/lib/zip";

/**
 * 최소한의 `.xlsx` 쓰기 — **라이브러리 없이**.
 *
 * ★ 왜 직접 쓰나.
 *   이 프로젝트의 런타임 의존성은 7개다. 엑셀 라이브러리(`exceljs` 등)는 그 하나로
 *   1MB 넘게 들어오고 빌드가 느려진다. 우리가 필요한 건 **표 한 장**이다 —
 *   수식도, 차트도, 이미지도 없다.
 *
 * ★ 왜 CSV 로 타협하지 않았나.
 *   요구사항서 09 가 *"현재 시트와 같은 칼럼 구성"* 을 요구한다. 그리고 테스트 경로는
 *   **줄바꿈이 들어 있는 긴 글**이다 — CSV 로 내보내면 엑셀이 행을 쪼개는 사고가 난다.
 *   한글 CSV 는 맥 엑셀에서 인코딩도 자주 깨진다.
 *
 * `.xlsx` 는 사실 **XML 몇 장을 담은 ZIP**이다. 우리가 쓰는 건 그중 다섯 장뿐이다:
 *
 *   [Content_Types].xml        어떤 파일이 들어 있는지
 *   _rels/.rels                시작점이 workbook.xml 이라는 표시
 *   xl/workbook.xml            시트 목록
 *   xl/_rels/workbook.xml.rels 시트 파일이 어디 있는지
 *   xl/worksheets/sheet1.xml   ★ 실제 표
 *   xl/styles.xml              머리글 굵게 · 긴 글 줄바꿈
 *
 * 문자열은 `sharedStrings.xml` 없이 **inline string**(`t="inlineStr"`)으로 넣는다.
 * 파일이 조금 커지는 대신 사전 테이블을 관리할 필요가 없어 틀릴 여지가 줄어든다.
 */

export type Cell = string | number | null | undefined;

/** XML 에서 깨지면 안 되는 다섯 글자. */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
   .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
   // 엑셀은 XML 1.0 제어문자를 거부한다. 실데이터에 \x0b 같은 게 섞여 들어온 적이 있다.
   .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");

/** 0 → A, 25 → Z, 26 → AA. 열 번호를 엑셀 이름으로. */
function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  }
  return s;
}

function cellXml(v: Cell, ref: string, style: number): string {
  const s = style ? ` s="${style}"` : "";
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number" && Number.isFinite(v)) {
    return `<c r="${ref}"${s}><v>${v}</v></c>`;
  }
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
}

// ── ZIP ────────────────────────────────────────────────────
// ★ 2026-11-17 — `src/lib/zip.ts` 로 옮겼다. 엑셀 + 첨부를 한 묶음으로 내려받을 때(X-31~) 같은 작성기를 쓴다.

// ── 시트 ───────────────────────────────────────────────────

/** 시트 n 장의 목록 (2026-11-17 — 대량등록 템플릿이 «이슈» · «작성 안내» 두 장이 필요해졌다) */
const ct = (n: number) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${Array.from({ length: n }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n")}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const wbRels = (n: number) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${Array.from({ length: n }, (_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("\n")}
<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

/**
 * 스타일 네 가지만 둔다.
 *   0  기본
 *   1  머리글 — 굵게 + 회색 배경 + 가운데
 *   2  긴 글 — 줄바꿈. 테스트 경로·이슈 내용이 한 줄로 뻗으면 아무도 못 읽는다
 *   3  ★ **필수 머리글** — 진한 녹색 바탕 + 흰 굵은 글씨 (2026-11-17 · 대량등록 템플릿 `IM-76`)
 */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFF3F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF166534"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export type SheetSpec = {
  name: string;
  /**
   * 열 정의 — 제목, 너비(엑셀 문자 단위), 긴 글인가.
   * `required` 면 머리글을 **진한 녹색 · 흰 굵은 글씨**로 (대량등록 템플릿의 필수 칸 · `IM-76`)
   * `list` 면 그 열의 데이터 칸에 **엑셀 드롭다운**(데이터 유효성 · 경고만 — 다른 값도 칠 수 있다 · `IM-78`)
   */
  columns: { title: string; width: number; wrap?: boolean; required?: boolean; list?: string[] }[];
  rows: Cell[][];
  /** 머리글 고정 · 자동 필터 (기본 켬) — 안내 시트처럼 표가 아닌 장은 끈다 */
  table?: boolean;
};

/** 드롭다운 목록 — 엑셀은 글자 그대로 쓴 목록을 **255자**까지만 받는다. 넘거나 쉼표가 든 값이 있으면 드롭다운을 안 단다 */
function validationXml(columns: SheetSpec["columns"]): string {
  const items = columns.flatMap((c, i) => {
    const vals = c.list?.filter(Boolean) ?? [];
    if (!vals.length || vals.some((v) => /[,"]/.test(v))) return [];
    const formula = `"${vals.join(",")}"`;
    if (formula.length > 255) return [];
    const col = colName(i);
    return [`<dataValidation type="list" allowBlank="1" showDropDown="0" showErrorMessage="1" errorStyle="warning" ` +
      `errorTitle="목록에 없는 값" error="이 프로젝트에 없는 값입니다. 그래도 넣으면 매핑 화면에서 다시 고릅니다." ` +
      `sqref="${col}2:${col}2000"><formula1>${esc(formula)}</formula1></dataValidation>`];
  });
  return items.length ? `<dataValidations count="${items.length}">${items.join("")}</dataValidations>` : "";
}

function sheetXml(sheet: SheetSpec, first: boolean): string {
  const { columns, rows } = sheet;
  const table = sheet.table !== false;
  const last = colName(columns.length - 1);
  const cols = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`)
    .join("");
  const header =
    `<row r="1" ht="22" customHeight="1">` +
    columns.map((c, i) => cellXml(c.title, `${colName(i)}1`, c.required ? 3 : 1)).join("") +
    `</row>`;
  const body = rows
    .map((r, ri) => {
      const n = ri + 2;
      const cells = columns
        .map((c, ci) => cellXml(r[ci], `${colName(ci)}${n}`, c.wrap ? 2 : 0))
        .join("");
      return `<row r="${n}">${cells}</row>`;
    })
    .join("");
  // 머리글 고정 + 자동 필터. 1,704행짜리 시트에서 이게 없으면 못 쓴다 —
  // 엑셀에서 K3(자유로운 필터/정렬)로 지켜야 할 강점으로 꼽은 것이다 (docs/01).
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView${first ? ` tabSelected="1"` : ""} workbookViewId="0">` +
    (table ? `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>` : "") +
    `</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${header}${body}</sheetData>` +
    (table ? `<autoFilter ref="A1:${last}${rows.length + 1}"/>` : "") +
    validationXml(columns) +
    `</worksheet>`;
}

/** 시트 한 장 — 이슈 내보내기 (예전 그대로) */
export function buildXlsx(sheet: SheetSpec): Buffer {
  return buildXlsxBook([sheet]);
}

/** 시트 여러 장 (2026-11-17 · 대량등록 템플릿) */
export function buildXlsxBook(sheets: SheetSpec[]): Buffer {
  const wb =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;

  const b = (s: string) => Buffer.from(s, "utf-8");
  return zip([
    { name: "[Content_Types].xml", data: b(ct(sheets.length)) },
    { name: "_rels/.rels", data: b(RELS) },
    { name: "xl/workbook.xml", data: b(wb) },
    { name: "xl/_rels/workbook.xml.rels", data: b(wbRels(sheets.length)) },
    { name: "xl/styles.xml", data: b(STYLES) },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: b(sheetXml(sh, i === 0)) })),
  ]);
}
