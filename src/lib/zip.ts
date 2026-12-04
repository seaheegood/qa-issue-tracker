import { deflateRawSync } from "node:zlib";

/**
 * 아주 작은 ZIP 작성기 — **새 라이브러리 없이** (2026-08 엑셀 내보내기 때 `xlsx.ts` 안에 만들었다).
 *
 * ★ 2026-11-17 — 엑셀 + 첨부 묶음(X-31~X-36)도 이걸 쓰려고 꺼냈다. xlsx 도 결국 zip 이다.
 * ⚠️ **메모리에 통째로 만든다**(스트리밍 아님) · ZIP64 없음(4 GB 한도). 그래서 첨부 묶음은 상한을 둔다(`ATTACH_ZIP_MAX`).
 *
 * ZIP 은 [파일 데이터]* + [중앙 디렉터리] + [끝 기록] 이다.
 * 각 항목의 CRC32 와 위치를 중앙 디렉터리가 가리킨다.
 */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/**
 * zip 에 넣을 파일 하나.
 * `store` 면 압축하지 않고 담는다 — png · jpg 같은 **이미 압축된** 파일은 다시 압축해도 크기가 거의 같고 CPU 만 쓴다.
 */
export type Entry = { name: string; data: Buffer; store?: boolean };

export function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = Buffer.from(e.name, "utf-8");
    const method = e.store ? 0 : 8;        // 0 = 그대로 · 8 = deflate
    const comp = e.store ? e.data : deflateRawSync(e.data);
    const crc = crc32(e.data);

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);    // 로컬 헤더 서명
    local.writeUInt16LE(20, 4);            // 필요한 버전
    local.writeUInt16LE(0x0800, 6);        // ★ 이름이 UTF-8 이라는 플래그. 없으면 한글 파일명이 깨진다
    local.writeUInt16LE(method, 8);        // 압축 방식
    local.writeUInt16LE(0, 10);            // 시각 — 0 으로 고정한다. 같은 내용이면 같은 파일이 나온다
    local.writeUInt16LE(0x21, 12);         // 날짜 (1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);     // 이 항목의 로컬 헤더가 파일 어디에 있나
    name.copy(central, 46);

    locals.push(local, comp);
    centrals.push(central);
    offset += local.length + comp.length;
  }

  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, cd, end]);
}

