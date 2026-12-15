/**
 * 아주 작은 ZIP **읽기** — 새 라이브러리 없이 (2026-11-17 · `IM-91`). 쓰기는 `zip.ts`.
 *
 * ★ **브라우저에서 돈다.** 대량등록 첨부를 zip 으로 받으면 화면이 풀어서 **한 파일씩** 올린다 —
 *   서버가 풀면 zip 통째(수십 MB)가 한 요청으로 가서 파일 하나 상한(10 MB)에 걸리고,
 *   진행도 `n / m` 으로 못 보여 준다. 압축 풀기는 브라우저 내장 `DecompressionStream("deflate-raw")`.
 *
 * ★ 파일을 통째로 메모리에 읽지 않는다 — `Blob.slice` 로 끝 기록 → 중앙 디렉터리 → 항목마다 필요한 곳만.
 *
 * ZIP 은 [로컬 머리 + 데이터]* + [중앙 디렉터리] + [끝 기록] 이다 (`zip.ts` 머리말 참고).
 * 이름 · 크기 · 위치는 **중앙 디렉터리**를 믿는다 — 로컬 머리의 크기는 비어 있을 수 있다(데이터 기술자 방식).
 *
 * ⚠️ 이름의 글자 — 이게 제일 까다롭다:
 *   - 플래그 11번 비트가 켜져 있으면 UTF-8 (요즘 맥 · 윈도 11)
 *   - 아니면 Info-ZIP 유니코드 경로 확장(0x7075)이 있으면 그것
 *   - 그것도 없으면 UTF-8 로 읽어 보고, 깨지면 **CP949**(한국어 윈도의 «압축 폴더» 가 그렇게 만든다)
 */

export type ZipEntry = {
  /** zip 안의 경로 그대로 (`증거/화면.png`) */
  path: string;
  method: number;
  encrypted: boolean;
  compSize: number;
  size: number;
  localOffset: number;
  lastModified: number;
};

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64_LOC = 0x07064b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

async function bytes(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

function decodeName(raw: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder("utf-8").decode(raw);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    try { return new TextDecoder("euc-kr").decode(raw); } catch { return new TextDecoder("utf-8").decode(raw); }
  }
}

/** DOS 날짜 · 시각 → ms */
function dosTime(date: number, time: number): number {
  const d = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  return Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
}

/** 중앙 디렉터리를 읽어 항목 목록을. zip 이 아니면 throw */
export async function listZip(blob: Blob): Promise<ZipEntry[]> {
  // ── 끝 기록 — 뒤에서 찾는다 (뒤에 주석이 최대 64 KB 붙을 수 있다)
  const tailLen = Math.min(blob.size, 22 + 0xffff);
  const tail = await bytes(blob, blob.size - tailLen, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("zip 파일이 아니거나 깨졌습니다");

  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);

  // ── ZIP64 — 항목 65,535개 · 4 GB 를 넘으면 진짜 값은 따로 있다
  if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && tail.getUint32(loc, true) === SIG_EOCD64_LOC) {
      const at = Number(tail.getBigUint64(loc + 8, true));
      const rec = await bytes(blob, at, at + 56);
      count = Number(rec.getBigUint64(32, true));
      cdSize = Number(rec.getBigUint64(40, true));
      cdOffset = Number(rec.getBigUint64(48, true));
    }
  }

  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const out: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== SIG_CEN) break;
    const flags = cd.getUint16(p + 8, true);
    const method = cd.getUint16(p + 10, true);
    const time = cd.getUint16(p + 12, true);
    const date = cd.getUint16(p + 14, true);
    let compSize = cd.getUint32(p + 20, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let localOffset = cd.getUint32(p + 42, true);

    const rawName = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen);
    let path = decodeName(rawName, (flags & 0x0800) !== 0);

    // 확장 필드 — ZIP64 크기(0x0001) · 유니코드 경로(0x7075)
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.getUint16(e, true);
      const len = cd.getUint16(e + 2, true);
      let q = e + 4;
      if (id === 0x0001) {
        if (size === 0xffffffff) { size = Number(cd.getBigUint64(q, true)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (localOffset === 0xffffffff) { localOffset = Number(cd.getBigUint64(q, true)); }
      } else if (id === 0x7075 && len > 5) {
        path = new TextDecoder("utf-8").decode(new Uint8Array(cd.buffer, cd.byteOffset + q + 5, len - 5));
      }
      e += 4 + len;
    }

    out.push({
      path, method, compSize, size, localOffset,
      encrypted: (flags & 1) !== 0,
      lastModified: dosTime(date, time),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** 항목 하나를 풀어 Blob 으로. 저장(0) · deflate(8) 만 — 그 밖의 방식은 throw */
export async function readEntry(blob: Blob, e: ZipEntry): Promise<Blob> {
  if (e.encrypted) throw new Error("암호가 걸려 있습니다");
  const head = await bytes(blob, e.localOffset, e.localOffset + 30);
  if (head.getUint32(0, true) !== SIG_LOC) throw new Error("zip 안의 위치가 맞지 않습니다");
  const start = e.localOffset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + e.compSize);
  if (e.method === 0) return data;
  if (e.method === 8) {
    const stream = data.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).blob();
  }
  throw new Error(`지원하지 않는 압축 방식입니다(${e.method})`);
}
