import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { TEMPLATE_COLUMNS } from "@/lib/import-template";
import { masterChoices } from "@/lib/imports";
import { prisma } from "@/lib/prisma";
import { formatFull } from "@/lib/ui";
import { buildXlsxBook, type Cell } from "@/lib/xlsx";

/**
 * 이슈 대량등록 **템플릿** 내려받기 (2026-11-17 · 현장 요청 · `IM-75`~`IM-78`).
 *
 * ★ **프로젝트마다 다르다** — 우선순위 · 환경 · 플랫폼 · 시스템 이름이 프로젝트마다 다르므로
 *   «작성 안내» 시트와 엑셀 드롭다운에 **그 프로젝트의 값**을 싣는다.
 * ★ 필수 8칸은 머리글이 진한 녹색 · 흰 굵은 글씨 · 이름 끝에 `*` — 등록 화면의 필수와 같다(`N-01-6`).
 * ★ 열 이름 · 필수 여부는 `src/lib/import-template.ts` 한 곳 — 올렸을 때 자동 짝짓기와 같은 표다.
 */
export async function GET(req: Request) {
  await requireUser();
  const key = new URL(req.url).searchParams.get("p")?.toUpperCase() ?? "";
  const project = key ? await prisma.project.findUnique({ where: { key } }) : null;
  if (!project) return new NextResponse("프로젝트를 찾을 수 없습니다.", { status: 404 });

  const masters = await masterChoices(project.id);
  const names = (k: "priority" | "environment" | "platform" | "system") => masters[k].map((m) => m.name);

  const issueSheet = {
    name: "이슈",
    columns: TEMPLATE_COLUMNS.map((c) => ({
      title: c.required ? `${c.title} *` : c.title,
      width: c.width, wrap: c.wrap, required: c.required,
      list: c.list ? names(c.list) : undefined,
    })),
    rows: [] as Cell[][],
  };

  const guide = {
    name: "작성 안내",
    table: false,
    columns: [
      { title: "칸", width: 16 },
      { title: "필수", width: 8 },
      { title: "무엇을 적나", width: 40, wrap: true },
      { title: "예시", width: 40, wrap: true },
      { title: "이 프로젝트에서 쓸 수 있는 값", width: 46, wrap: true },
    ],
    rows: [
      ...TEMPLATE_COLUMNS.map((c): Cell[] => [
        c.title, c.required ? "필수" : "", c.guide,
        c.example || (c.list ? names(c.list)[0] ?? "" : ""),
        c.list ? names(c.list).join(" · ") : "",
      ]),
      [],
      ["", "", "★ 진한 녹색 머리글(이름 끝 *)이 필수입니다. 비어 있으면 그 행은 이슈로 만들어지지 않고 이유가 화면에 남습니다.", "", ""],
      ["", "", "★ 머리글 이름을 바꾸지 마세요 — 올리면 이 이름을 보고 이슈 칸을 자동으로 잇습니다.", "", ""],
      ["", "", "★ 상태는 받지 않습니다. 만든 이슈는 전부 프로젝트의 첫 상태(Open)로 들어갑니다.", "", ""],
      ["", "", "★ 플랫폼 · 재현율이 모든 행에서 같다면 비워 두고, 매핑 화면의 '전부 이 값으로' 로 한 번에 정해도 됩니다.", "", ""],
    ],
  };

  const buf = buildXlsxBook([issueSheet, guide]);
  const stamp = formatFull(new Date()).replace(/-/g, "");
  const name = `${project.key}_이슈대량등록_템플릿_${stamp}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="template.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
