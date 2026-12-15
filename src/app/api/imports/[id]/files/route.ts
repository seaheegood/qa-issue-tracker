import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { typeOf } from "@/lib/file-types";
import { attachKey, attachmentNamesOf, baseName } from "@/lib/import-map";
import { cellsOf } from "@/lib/imports";
import { prisma } from "@/lib/prisma";
import { ALLOWED_TYPES, deleteFile, formatBytes, MAX_BYTES, saveBytes } from "@/lib/storage";

/**
 * 대량등록 첨부 올리기 · 지우기 (2026-11-17 · `IM-82`~`IM-87`).
 *
 * ★ **서버 액션이 아니라 라우트**다 — 서버 액션은 본문이 12 MB 에서 끊겨(`next.config.ts`) 여러 파일을 한 번에 못 받는다.
 *   화면이 **한 파일씩** 여기로 보낸다. 파일마다 형식 · 크기 검사는 이슈 첨부와 같다(`ALLOWED_TYPES` · `MAX_BYTES`).
 * ★ 같은 이름(대소문자 무시)을 다시 올리면 **바꾼다** — 옛 실물을 지운다 (`IM-84`).
 * ★ 목록 하나에 합계 300 MB 까지 (`IM-87`).
 * ★ 이름은 **경로를 떼고 완성형 한글로** 둔다(`baseName` · `IM-91`) — 폴더 · zip 에서 온 이름이 맥의 풀어쓴 자모여도
 *   행에 적힌 이름과 같은 열쇠(`attachKey`)가 된다. 형식이 비어 오면(zip · 폴더 안 파일) 확장자로 본다.
 */
const LIST_MAX = 300 * 1024 * 1024;

async function listOf(req: Request, params: Promise<{ id: string }>) {
  const { id } = await params;
  const key = new URL(req.url).searchParams.get("p")?.toUpperCase() ?? "";
  const project = key ? await prisma.project.findUnique({ where: { key }, select: { id: true, key: true } }) : null;
  if (!project) return null;
  const list = await prisma.importedList.findFirst({ where: { id: Number(id), projectId: project.id }, select: { id: true } });
  return list ? { project, list } : null;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const found = await listOf(req, params);
  if (!found) return NextResponse.json({ error: "목록을 찾을 수 없습니다." }, { status: 404 });

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name) return NextResponse.json({ error: "파일이 없습니다." }, { status: 400 });
  const name = baseName(file.name).slice(0, 255);
  const type = typeOf(name, file.type);
  if (!name) return NextResponse.json({ error: "파일 이름이 없습니다." }, { status: 400 });
  if (!ALLOWED_TYPES.has(type)) {
    return NextResponse.json({ error: `${name} — 올릴 수 없는 형식입니다 (그림 · pdf · txt · csv · md · html · zip · xlsx · docx).` }, { status: 415 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: `${name} — ${formatBytes(MAX_BYTES)} 를 넘습니다.` }, { status: 413 });
  }

  const existing = await prisma.importedFile.findMany({ where: { listId: found.list.id }, select: { id: true, fileName: true, storedPath: true, sizeBytes: true } });
  const same = existing.find((f) => attachKey(f.fileName) === attachKey(name));
  const total = existing.reduce((n, f) => n + (f.id === same?.id ? 0 : f.sizeBytes), 0) + file.size;
  if (total > LIST_MAX) {
    return NextResponse.json({ error: `이 목록의 첨부가 ${formatBytes(LIST_MAX)} 를 넘습니다. 나눠서 올려 주세요.` }, { status: 413 });
  }

  // 바로잡은 형식으로 저장한다 — 저장 확장자도 형식에서 나온다
  const storedPath = await saveBytes(found.project.key, Buffer.from(await file.arrayBuffer()), type);
  if (same) {
    await prisma.importedFile.update({
      where: { id: same.id },
      data: { fileName: name, storedPath, mimeType: type, sizeBytes: file.size, uploadedById: user.id, createdAt: new Date() },
    });
    await deleteFile(same.storedPath);
  } else {
    await prisma.importedFile.create({
      data: { listId: found.list.id, fileName: name, storedPath, mimeType: type, sizeBytes: file.size, uploadedById: user.id },
    });
  }
  return NextResponse.json({ ok: true, name, replaced: !!same });
}

/**
 * 행들이 적은 첨부 이름의 **열쇠** — 화면이 zip 을 풀지 말지 정하려고 묻는다 (`IM-92`).
 * 엑셀에 `로그.zip` 이 적혀 있으면 그 zip 은 풀지 않고 그대로 첨부다.
 * ★ 행을 이슈로 만들어 보지는 않는다(미리보기와 달리 값 대조 없이) — 이름이 적혀 있느냐만 본다.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const found = await listOf(req, params);
  if (!found) return NextResponse.json({ error: "목록을 찾을 수 없습니다." }, { status: 404 });
  const col = await prisma.importedColumn.findFirst({
    where: { listId: found.list.id, targetField: "attachments" },
    select: { sourceIndex: true },
  });
  if (!col) return NextResponse.json({ wanted: [] });
  const rows = await prisma.importedRow.findMany({ where: { listId: found.list.id, issueId: null }, select: { cells: true } });
  const wanted = new Set<string>();
  for (const r of rows) {
    for (const n of attachmentNamesOf((cellsOf(r.cells)[String(col.sourceIndex)] ?? "").trim())) wanted.add(attachKey(n));
  }
  return NextResponse.json({ wanted: [...wanted] });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const found = await listOf(req, params);
  if (!found) return NextResponse.json({ error: "목록을 찾을 수 없습니다." }, { status: 404 });
  const fid = Number(new URL(req.url).searchParams.get("fid"));
  const row = await prisma.importedFile.findFirst({ where: { id: fid, listId: found.list.id } });
  if (!row) return NextResponse.json({ error: "파일을 찾을 수 없습니다." }, { status: 404 });
  await prisma.importedFile.delete({ where: { id: row.id } });
  await deleteFile(row.storedPath);
  return NextResponse.json({ ok: true });
}
