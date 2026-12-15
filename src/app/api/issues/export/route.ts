import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { buildWhere, parseFilter, type SearchParams } from "@/lib/issue-filter";
import { prisma } from "@/lib/prisma";
import { CLOSE_REASON_LABEL, formatFull, issueNo, reproLabel } from "@/lib/ui";
import { EXPORT_COLUMNS, parseExportCols, type ExportColumnKey } from "@/lib/export-columns";
import { buildXlsx, type Cell } from "@/lib/xlsx";
import { ATTACH_ZIP_MAX, BODY_ATTACHMENT, isCompressed, safeEntryName } from "@/lib/export-attachments";
import { openStored } from "@/lib/storage";
import { zip, type Entry } from "@/lib/zip";

// ★ 내보내기는 API 라 라우트에 `[key]` 가 없다. 쿼리로 받는다 — `?p=SP`.
//   목록 화면이 링크를 만들 때 넣어준다.

/**
 * 엑셀 내보내기 (요구사항서 09 · docs/13 D-71~).
 *
 * ★ **지금 보고 있는 목록 그대로** 내보낸다.
 *   목록 화면과 **같은 `buildWhere()`** 를 쓴다. 조건을 복제하면 필터가 하나 늘 때마다
 *   두 곳이 갈라지고, 그때부터 *"화면엔 441건인데 파일엔 679건"* 이 된다.
 *   그래서 6번 작업의 첫 순서가 필터 추출 리팩터링이었다.
 *
 * ★ 칼럼 순서의 **기본값**은 원본 엑셀 그대로다 (docs/01 2.1 의 B~O열).
 *   2026-11-16 부터 받는 사람이 열과 순서를 고른다(`?cols=` · X-27~X-30) — 안 고르면 이 기본값.
 *   docs/01 K6 — *"엑셀과 같은 용어·같은 컬럼 순서로 시작"*. 받아 본 사람이
 *   자기가 쓰던 시트라고 알아볼 수 있어야 한다. 새로 생긴 칸은 **뒤에 붙인다.**
 *
 * ★ 세 개의 코멘트 열(개발·기획·QA)은 되살리지 않는다.
 *   지금은 한 줄의 대화다. 셋으로 쪼개면 대댓글과 시간 순서가 사라진다 —
 *   그게 P1 이었다. 대신 **건수와 링크**를 준다. 링크를 누르면 전부 보인다.
 */

// ★ 열 목록은 `src/lib/export-columns.ts` 한 곳에 있다 (열 고르기 창과 같이 쓴다 · X-27).
//   여기는 **열마다 값을 꺼내는 법**만 안다.

/** 날짜는 ISO 글자로 넣는다. 엑셀 날짜 일련번호는 시간대에서 하루씩 밀린다. */
const day = (d: Date | null) => (d ? formatFull(d) : null);

export async function GET(req: Request) {
  await requireUser();   // 로그인하지 않으면 여기서 /login 으로 튕긴다

  const key = new URL(req.url).searchParams.get("p")?.toUpperCase() ?? "";
  const project = key
    ? await prisma.project.findUnique({ where: { key } })
    : null;
  if (!project) return new NextResponse("프로젝트를 찾을 수 없습니다.", { status: 404 });

  const url = new URL(req.url);
  const sp: SearchParams = Object.fromEntries(url.searchParams.entries());
  const f = parseFilter(sp);

  const issues = await prisma.issue.findMany({
    where: buildWhere(project.id, f),
    orderBy: { seq: "asc" },
    include: {
      status: { select: { name: true } },
      priority: { select: { name: true } },
      environment: { select: { name: true } },
      system: { select: { name: true } },
      round: { select: { name: true } },
      platforms: { include: { platform: { select: { name: true } } } },
      reporter: { select: { name: true } },
      assignee: { select: { name: true } },
      _count: { select: { comments: true, attachments: true } },
    },
  });

  // ★ **`url.origin` 을 쓰면 안 된다.** `next start -H 0.0.0.0` 으로 띄우므로
  //   `req.url` 의 호스트가 **바인드 주소(`0.0.0.0`)** 다 — 내보낸 파일의 링크가
  //   `http://0.0.0.0:3000/...` 이 되어 **어느 기기에서도 안 열린다** (2026-09-11 발견).
  //   사람이 실제로 접속한 주소는 `Host` 헤더에 있다. 프록시 뒤라면 `x-forwarded-*`.
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host") || url.host;
  const proto = h.get("x-forwarded-proto") || url.protocol.replace(":", "");
  // ★ 경로도 **프로젝트를 포함해야** 한다. 멀티 프로젝트로 옮기면서 최상위 `/issues`
  //   세그먼트가 사라졌다 — `/issues/1702` 는 404 이고 `/p/SP/issues/1702` 가 맞다.
  const origin = `${proto}://${host}`;
  type Row = (typeof issues)[number];
  const VALUE: Record<ExportColumnKey, (i: Row) => Cell> = {
    seq: (i) => i.seq,
    priority: (i) => i.priority?.name ?? null,
    environment: (i) => i.environment?.name ?? null,
    system: (i) => i.system?.name ?? null,
    screen: (i) => i.legacyScreenName,
    precondition: (i) => i.precondition,
    testAction: (i) => i.testPath,
    title: (i) => i.title,
    content: (i) => i.content,
    expected: (i) => i.expected,
    qai: (i) => i.externalRef,
    reporter: (i) => i.reporter?.name ?? null,
    reportedAt: (i) => day(i.reportedAt),
    status: (i) => i.status.name,
    assignee: (i) => i.assignee?.name ?? null,
    resolvedAt: (i) => day(i.resolvedAt),
    round: (i) => i.round?.name ?? "미분류",
    platform: (i) => i.platforms.map((p) => p.platform.name).join(" · ") || null,
    foundVersion: (i) => i.foundVersion,
    fixedVersion: (i) => i.fixedVersion,
    repro: (i) => reproLabel(i.reproPct),
    closeReason: (i) => (i.closeReason ? CLOSE_REASON_LABEL[i.closeReason] : null),
    comments: (i) => i._count.comments,
    attachments: (i) => i._count.attachments,
    link: (i) => `${origin}/p/${project.key}/issues/${i.seq}`,
  };

  // ★ 고른 열 · 고른 순서 (`?cols=` · X-28). 없으면 기본 25열 전부 (X-29)
  const keys = parseExportCols(url.searchParams.get("cols"));
  const byKey = new Map(EXPORT_COLUMNS.map((c) => [c.key, c]));
  const columns = keys.map((k) => {
    const c = byKey.get(k)!;
    return { title: c.title, width: c.width, ...("wrap" in c ? { wrap: c.wrap } : {}) };
  });
  const rows: Cell[][] = issues.map((i) => keys.map((k) => VALUE[k](i)));

  const buf = buildXlsx({ name: "이슈리스트", columns, rows });

  // 파일 이름에 **오늘 날짜와 건수**를 넣는다. 다운로드 폴더에 여러 벌이 쌓였을 때
  // 어느 게 무엇인지 파일명만으로 구분돼야 한다.
  const stamp = formatFull(new Date()).replace(/-/g, "");
  const name = `${project.key}_이슈리스트_${stamp}_${rows.length}건.xlsx`;

  /**
   * ★ 첨부 함께 받기 (X-31~X-36) — `attach=1` 이면 **zip** 으로 준다: 엑셀 + 이슈 번호 폴더마다 본문 첨부.
   *   `skip=3,9` 는 창에서 체크를 푼 이슈 번호 — 기본이 «전부» 라 뺀 것만 싣는다(주소가 짧다).
   */
  if (url.searchParams.get("attach") === "1") {
    const skip = new Set((url.searchParams.get("skip") ?? "").split(",").map(Number).filter(Boolean));
    const files = await prisma.attachment.findMany({
      where: { ...BODY_ATTACHMENT, issueId: { in: issues.filter((i) => !skip.has(i.seq)).map((i) => i.id) } },
      orderBy: [{ issueId: "asc" }, { id: "asc" }],
      select: { issueId: true, fileName: true, storedPath: true, mimeType: true, sizeBytes: true },
    });
    const total = files.reduce((n, f) => n + f.sizeBytes, 0);
    if (total > ATTACH_ZIP_MAX) {
      return new NextResponse(
        `첨부가 ${Math.round(total / 1048576)} MB 로 한 번에 받을 수 있는 ${ATTACH_ZIP_MAX / 1048576} MB 를 넘습니다. 기간 · 필터로 범위를 줄이거나 일부 이슈의 체크를 풀어 주세요.`,
        { status: 413, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
    const seqOf = new Map(issues.map((i) => [i.id, i.seq]));
    const entries: Entry[] = [{ name, data: buf }];
    const used = new Map<number, Set<string>>();
    const missing: string[] = [];
    for (const f of files) {
      const folder = issueNo(project.issuePrefix, seqOf.get(f.issueId!)!);
      const data = await openStored(f.storedPath);
      if (!data) { missing.push(`${folder}/${f.fileName}`); continue; }   // 기록은 있는데 실물이 없다 — 조용히 빼지 않는다 (X-36)
      const set = used.get(f.issueId!) ?? new Set<string>();
      used.set(f.issueId!, set);
      entries.push({ name: `${folder}/${safeEntryName(f.fileName, set)}`, data, store: isCompressed(f.mimeType, f.fileName) });
    }
    if (missing.length) {
      entries.push({
        name: "_빠진_첨부.txt",
        data: Buffer.from(`기록은 있는데 파일을 찾지 못한 첨부 ${missing.length}개입니다.\r\n\r\n${missing.join("\r\n")}\r\n`, "utf-8"),
      });
    }
    const zipName = name.replace(/\.xlsx$/, ".zip");
    return new NextResponse(new Uint8Array(zip(entries)), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="issues.zip"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
        "Cache-Control": "no-store",
      },
    });
  }

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      // ★ 한글 파일명은 filename* (RFC 5987) 로 줘야 한다.
      //   filename= 만 주면 브라우저가 깨진 이름으로 저장한다. 첨부 다운로드와 같은 방식이다.
      "Content-Disposition":
        `attachment; filename="issues.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
