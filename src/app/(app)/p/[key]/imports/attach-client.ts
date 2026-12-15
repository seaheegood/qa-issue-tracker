"use client";

import { ALLOWED_TYPES, typeOf } from "@/lib/file-types";
import { attachKey, baseName } from "@/lib/import-map";
import { listZip, readEntry } from "@/lib/zip-read";

/**
 * 대량등록 첨부 — **무엇을 놓든 파일 목록으로** (2026-11-17 · `IM-91`~`IM-95`).
 *
 *   파일 여러 개 · 폴더(하위 폴더까지) · zip → 이름으로 짝지을 **낱개 파일들**
 *
 * 놓는 곳은 둘이다 — «새로 등록» 의 `2. 첨부 파일`(ImportWizard) · 등록 화면의 «첨부»(ImportFiles).
 * 둘이 같은 함수를 쓴다. 갈라 두면 한쪽에서만 zip 이 풀린다.
 */

/** 맥 · 윈도가 몰래 넣는 파일 · 숨김 파일. 짝지을 대상이 아니다 */
export function isJunk(path: string): boolean {
  return path.normalize("NFC").split(/[\\/]/).some((seg) =>
    seg === "__MACOSX" || (seg.startsWith(".") && seg !== "." && seg !== "..")
    || /^(thumbs\.db|desktop\.ini)$/i.test(seg),
  );
}

export const isZip = (f: File) => /\.zip$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed";

/** 폴더를 골랐을 때(`webkitdirectory`) — 경로가 `webkitRelativePath` 에 있다 */
export function filesFromInput(list: FileList | null): File[] {
  return Array.from(list ?? []).filter((f) => !isJunk(f.webkitRelativePath || f.name));
}

/**
 * 끌어다 놓은 것 — 폴더면 **하위 폴더까지** 펼친다.
 *
 * ⚠️ `dataTransfer.files` 만 보면 폴더는 **크기 0 짜리 가짜 파일 하나**로 온다(크롬). 그대로 올리면 415.
 *   그래서 `items[].webkitGetAsEntry()` 로 들어간다.
 * ⚠️ 그 항목들은 **drop 이벤트가 끝나면 비워진다.** 첫 `await` 전에 전부 꺼내 둬야 한다 — 이 함수는
 *   이벤트 안에서 **동기로** 불러야 하고, 펼치기는 돌려준 Promise 가 한다.
 */
export function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const entries = Array.from(dt.items ?? [])
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry?.() ?? null);
  if (!entries.length || entries.some((e) => !e)) {
    // 항목 API 가 없는 브라우저 — 파일만 받는다
    return Promise.resolve(Array.from(dt.files).filter((f) => f.size > 0 || f.type).filter((f) => !isJunk(f.name)));
  }
  return (async () => {
    const out: File[] = [];
    for (const e of entries as FileSystemEntry[]) await walk(e, out);
    return out;
  })();
}

async function walk(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (isJunk(entry.name)) return;
  if (entry.isFile) {
    const f = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
    out.push(f);
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // ★ `readEntries` 는 **한 번에 다 주지 않는다**(크롬은 100개씩). 빈 배열이 올 때까지 다시 부른다
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) break;
      for (const c of batch) await walk(c, out);
    }
  }
}

export type Prepared = {
  files: File[];
  /** 사람에게 보여 줄 한 줄들 — 무엇을 풀었고 무엇을 뺐는지 */
  notes: string[];
};

/**
 * 올리기 직전에 — zip 을 풀고, 형식을 붙이고, 같은 이름을 하나로.
 *
 * ★ zip 을 **풀지 않는** 경우가 하나 있다 — 엑셀의 `첨부 파일명` 에 **그 zip 이름이 적혀 있으면**
 *   (`로그.zip`) 그 zip 자체가 첨부다. `keepZip` 이 그걸 판단한다(행에 적힌 이름들의 열쇠).
 * ★ 같은 이름이 여러 번 나오면 **뒤의 것** 하나만 (서버도 같은 이름은 바꾼다 · `IM-84`).
 */
export async function prepare(raw: File[], keepZip: (key: string) => boolean): Promise<Prepared> {
  const notes: string[] = [];
  const picked = new Map<string, File>();
  const dupNames = new Set<string>();
  const bad: string[] = [];
  let zips = 0;
  let fromZip = 0;

  const put = (name: string, body: Blob, given: string, lastModified: number) => {
    const base = baseName(name);
    const type = typeOf(base, given);
    if (!ALLOWED_TYPES.has(type)) { bad.push(base); return; }
    const k = attachKey(base);
    if (picked.has(k)) dupNames.add(base);
    picked.set(k, body instanceof File && body.name === base && body.type === type
      ? body
      : new File([body], base, { type, lastModified }));
  };

  for (const f of raw) {
    if (isZip(f) && !keepZip(attachKey(f.name))) {
      try {
        const entries = (await listZip(f)).filter((e) => !e.path.endsWith("/") && !isJunk(e.path));
        zips++;
        for (const e of entries) {
          try {
            put(e.path, await readEntry(f, e), "", e.lastModified);
            fromZip++;
          } catch (err) {
            notes.push(`${f.name} 안의 ${baseName(e.path)} — ${(err as Error).message}`);
          }
        }
      } catch (err) {
        notes.push(`${f.name} — ${(err as Error).message}`);
      }
      continue;
    }
    put(f.name, f, f.type, f.lastModified);
  }

  if (zips) notes.unshift(`zip ${zips}개를 풀었습니다 — 안의 파일 ${fromZip}개`);
  if (bad.length) notes.push(`올릴 수 없는 형식 ${bad.length}개는 뺐습니다 — ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? " …" : ""}`);
  if (dupNames.size) notes.push(`같은 이름이 여러 번 나온 파일은 마지막 것만 — ${[...dupNames].slice(0, 5).join(", ")}${dupNames.size > 5 ? " …" : ""}`);
  return { files: [...picked.values()], notes };
}

/**
 * 한 파일씩 올린다 (`IM-82`) — 서버 액션 12 MB 상한을 피하고, 하나가 실패해도 나머지는 올라간다.
 * 돌려주는 것은 실패한 이유들.
 */
export async function uploadAll(
  url: string,
  files: File[],
  onProgress: (done: number, all: number) => void,
): Promise<string[]> {
  const errors: string[] = [];
  for (let i = 0; i < files.length; i++) {
    onProgress(i, files.length);
    const fd = new FormData();
    fd.set("file", files[i]);
    try {
      const res = await fetch(url, { method: "POST", body: fd });
      if (!res.ok) errors.push((await res.json().catch(() => null))?.error ?? `${files[i].name} — 올리지 못했습니다`);
    } catch {
      errors.push(`${files[i].name} — 서버에 닿지 않습니다`);
    }
  }
  onProgress(files.length, files.length);
  return errors;
}

/** 행들이 적은 첨부 이름의 열쇠 — 저장된 목록에 묻는다 (zip 을 풀지 말지 정하려고) */
export async function wantedKeys(url: string): Promise<Set<string>> {
  try {
    const res = await fetch(url);
    if (!res.ok) return new Set();
    return new Set(((await res.json()) as { wanted?: string[] }).wanted ?? []);
  } catch {
    return new Set();
  }
}
