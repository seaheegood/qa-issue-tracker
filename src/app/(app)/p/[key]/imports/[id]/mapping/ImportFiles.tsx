"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { AttachDrop } from "../../AttachDrop";
import { prepare, uploadAll } from "../../attach-client";

/**
 * 대량등록 «첨부 올리기» (2026-11-17 · `IM-82`~`IM-87` · `IM-91`~`IM-95`).
 *
 * ★ 끌어다 놓거나 골라서 **여러 개 · 폴더째 · zip** — 그래도 서버에는 **한 파일씩** 보낸다
 *   (서버 액션 12 MB 상한 · 하나가 실패해도 나머지는 올라간다). 진행은 `n / m`.
 * ★ zip 은 화면이 풀어서 안의 파일을 올린다. 단 행에 **그 zip 이름이 적혀 있으면** 풀지 않는다 (`IM-92`).
 * ★ 행의 `첨부 파일명` 과 **이름으로** 짝을 맞춘다 — 짝이 없는 파일은 «어느 행에도 없음» 으로 보인다.
 */
export type StagedFile = { id: number; name: string; size: string; used: boolean };

export function ImportFiles({ projectKey, listId, files, wanted, wantedKeys, missing, mapped }: {
  projectKey: string;
  listId: number;
  files: StagedFile[];
  /** 행들이 적은 파일 이름 수(겹친 건 하나로) */
  wanted: number;
  /** 행들이 적은 이름의 열쇠(`attachKey`) — zip 을 풀지 말지 정한다 */
  wantedKeys: string[];
  /** 적혀 있는데 아직 안 올린 이름 (앞부분만) */
  missing: string[];
  /** `첨부 파일명` 열을 이었나 */
  mapped: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const url = `/api/imports/${listId}/files?p=${encodeURIComponent(projectKey)}`;

  const upload = async (raw: File[]) => {
    if (!raw.length) return;
    setErrors([]);
    setBusy("준비하는 중…");
    const keys = new Set(wantedKeys);
    const { files: ready, notes: n } = await prepare(raw, (k) => keys.has(k));
    setNotes(n);
    const errs = await uploadAll(url, ready, (done, all) => setBusy(`올리는 중… ${Math.min(done + 1, all)} / ${all}`));
    setBusy(null);
    setErrors(errs);
    router.refresh();
  };

  const remove = async (id: number) => {
    await fetch(`${url}&fid=${id}`, { method: "DELETE" });
    router.refresh();
  };

  const used = files.filter((f) => f.used).length;
  return (
    <section className="imp-panel imp-files" aria-label="첨부 올리기">
      <h4 className="imp-panel-h">
        <b>첨부</b>
        <span className="imp-dim">이름으로 짝지음 · 이슈 본문 첨부로 붙습니다</span>
      </h4>
      {!mapped && (
        <p className="imp-dim imp-panel-p">
          <b>첨부 파일명</b> 열을 잇지 않았습니다 — 위 «칸 잇기» 에서 이으면 행마다 적힌 이름으로 붙습니다.
        </p>
      )}
      <AttachDrop onFiles={(l) => void upload(l)} busy={busy} label="대량등록 첨부" />
      {notes.length > 0 && <ul className="imp-notes">{notes.map((e) => <li key={e}>{e}</li>)}</ul>}
      {errors.length > 0 && <ul className="imp-err">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      {(wanted > 0 || files.length > 0) && (
        <p className="imp-sum">
          행에 적힌 이름 <b>{wanted}</b>개 · 올린 파일 <b>{files.length}</b>개 중 <b>{used}</b>개가 짝지어짐
          {files.length - used > 0 && <> · <span className="imp-bad">어느 행에도 없는 파일 {files.length - used}개</span></>}
          {missing.length > 0 && <> · <span className="imp-bad">아직 안 올린 이름 {missing.length}개</span></>}
        </p>
      )}
      {(files.length > 0 || missing.length > 0) && (
        <ul className="imp-chips imp-file-chips">
          {files.map((f) => (
            <li key={f.id} data-file={f.name} className={`imp-chip${f.used ? "" : " off"}`} title={f.size}>
              <span className="imp-chip-n">{f.name}</span>
              <span className="imp-chip-s">{f.used ? "✓" : "— 어느 행에도 없음"}</span>
              <button type="button" className="imp-chip-x" onClick={() => void remove(f.id)} aria-label={`${f.name} 빼기`} title="빼기">×</button>
            </li>
          ))}
          {missing.slice(0, 20).map((n) => (
            <li key={`m-${n}`} className="imp-chip miss">{n} — 아직 안 올림</li>
          ))}
          {missing.length > 20 && <li className="imp-chip miss">…그 밖에 {missing.length - 20}개</li>}
        </ul>
      )}
    </section>
  );
}
