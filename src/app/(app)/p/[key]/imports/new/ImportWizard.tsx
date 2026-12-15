"use client";

import Link from "@/components/Link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { attachKey } from "@/lib/import-map";

import { importAction } from "../actions";
import { AttachDrop } from "../AttachDrop";
import { isZip, prepare, uploadAll, wantedKeys } from "../attach-client";
import { WIZARD_START, type SheetSummary } from "../wizard-types";

/**
 * 엑셀 업로드 마법사 — 두 걸음.
 *
 *   1) 파일 고르기        → 서버가 열어서 시트 목록과 앞부분을 돌려준다
 *   2) 시트 · 헤더 행 · 데이터 시작 행 고르기 → 저장
 *
 * ★ **폼이 하나다.** `<input type=file>` 을 계속 살려 두고 걸음만 바꾼다.
 *   그래서 2걸음에서도 같은 파일이 함께 올라가고, 서버에 임시 파일을 둘 필요가 없다.
 *
 * ⚠️⚠️ **그런데 React 19 는 폼 액션이 끝나면 폼을 스스로 되돌린다(reset).**
 *   1걸음이 끝나는 순간 파일 칸이 **비워졌다.** 그 칸은 `required` 이고 이때는 `hidden`
 *   이라, 2걸음에서 `가져오기` 를 누르면 브라우저가 *"invalid form control is not
 *   focusable"* 로 제출을 **조용히 막는다** — 화면에는 아무 일도 안 일어난다.
 *   **버튼이 죽은 것처럼 보이고 왜인지 알 방법이 없다** (2026-09-11 점검에서 발견).
 *
 *   그래서 고른 파일을 **React 가 들고 있다가** 렌더 뒤에 다시 꽂는다 (`IM-41`).
 *   `required` 도 1걸음에서만 건다 — 혹시 다시 꽂는 데 실패해도
 *   **말없이 막히는 대신 서버가 사람 말로 된 오류를 돌려주게** 한다 (`IM-42`).
 *
 * ★ **헤더 행을 1행으로 박지 않는다.** 실파일 32개 시트를 훑어 보니 1행인 쪽이
 *   오히려 소수였다 — 제목·담당자 블록이 위에 얹힌 시트가 흔하다.
 *   그래서 앞부분을 **보여주고 고르게** 한다. 짐작한 값은 기본값일 뿐이다.
 */
export function ImportWizard({ projectKey }: { projectKey: string }) {
  const [state, action, pending] = useActionState(importAction, WIZARD_START);
  const configuring = state.step === "configure";
  const router = useRouter();

  const [picked, setPicked] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // ★ 첨부는 **화면이 들고 있다가** 목록이 저장되면 한 파일씩 올린다 (IM-90) — 서버 액션 본문 12 MB 상한을 피한다
  const [attach, setAttach] = useState<File[]>([]);
  const [upload, setUpload] = useState<{ done: number; all: number; errors: string[] } | null>(null);

  useEffect(() => {
    const el = fileRef.current;
    if (!el || !picked || el.files?.length) return;
    const dt = new DataTransfer();
    dt.items.add(picked);
    el.files = dt.files;
  });

  // 저장되면 → 첨부를 올리고 → 등록 화면으로
  const started = useRef(false);
  useEffect(() => {
    if (state.step !== "saved" || started.current) return;
    started.current = true;
    const { listId, href } = state;
    void (async () => {
      const url = `/api/imports/${listId}/files?p=${encodeURIComponent(projectKey)}`;
      let errors: string[] = [];
      if (attach.length) {
        // ★ zip 은 여기서 푼다 — 다만 엑셀에 그 zip 이름이 적혀 있으면 그대로 (IM-92). 그래서 목록이 저장된 **뒤에** 묻는다
        setUpload({ done: 0, all: 0, errors });
        const wanted = attach.some(isZip) ? await wantedKeys(url) : new Set<string>();
        const { files, notes } = await prepare(attach, (k) => wanted.has(k));
        errors = await uploadAll(url, files, (done, all) => setUpload({ done, all, errors: notes }));
        setUpload({ done: files.length, all: files.length, errors: [...notes, ...errors] });
      }
      // 실패한 첨부가 있어도 넘어간다 — 등록 화면의 «첨부» 에서 다시 넣을 수 있다
      router.push(href);
    })();
  }, [state, attach, projectKey, router]);

  const addAttach = (incoming: File[]) => {
    setAttach((cur) => {
      // 같은 이름은 바꾼다 (IM-84 와 같은 규칙 · 열쇠는 attachKey — 맥의 풀어쓴 한글도 같은 이름)
      const keys = new Set(incoming.map((n) => attachKey(n.name)));
      return [...cur.filter((f) => !keys.has(attachKey(f.name))), ...incoming];
    });
  };
  const busy = pending || state.step === "saved";

  return (
    <form action={action} className="imp-wiz" data-step={state.step}>
      <input type="hidden" name="projectKey" value={projectKey} />
      <input type="hidden" name="step" value={configuring ? "save" : "analyze"} />

      {/* ★ 칸 둘 — 엑셀(필수 · 한 개) · 첨부(선택 · 여러 개) (2026-11-17 · IM-90) */}
      <div className="imp-zones">
        <div className="imp-zone">
          <h3>1. 엑셀 파일 <span className="imp-ztag">필수</span></h3>
          <p>템플릿을 채운 .xlsx 한 개. 고객사 양식도 됩니다 — 그때는 다음에 시트 · 머리글 줄을 고릅니다.</p>
          {/* ★ 지우지 않고 감춘다. 없애면 2걸음에서 파일이 함께 안 올라간다. */}
          <div hidden={configuring}>
            <FilePick inputRef={fileRef} onPick={setPicked} required={!configuring} />
          </div>
          {configuring && <Configure sheets={state.sheets} fileName={state.fileName} pending={busy} />}
        </div>

        <div className="imp-zone">
          <h3>2. 첨부 파일 <span className="imp-ztag opt">선택</span></h3>
          <p>엑셀의 <b>첨부 파일명</b> 칸에 적은 이름과 같은 파일을 놓으세요 — 여러 개 · 폴더째 · zip 모두 됩니다. 이름으로 이슈마다 나눠 붙입니다.</p>
          <AttachPick files={attach} onAdd={addAttach} onRemove={(n) => setAttach((cur) => cur.filter((f) => f.name !== n))} busy={state.step === "saved"} />
        </div>
      </div>

      {state.error && <p className="imp-err">{state.error}</p>}
      {upload && upload.errors.length > 0 && <ul className="imp-err">{upload.errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      <div className="imp-foot">
        <span className="imp-dim">
          {picked ? `엑셀 1개` : "엑셀을 고르세요"}{attach.length ? ` · 첨부 ${attach.length}개 · ${size(attach.reduce((n, f) => n + f.size, 0))}` : ""}
          {configuring && <> · <Link href={`/p/${projectKey}/imports/new`}>다른 파일로 다시 시작</Link></>}
        </span>
        <button className="btn-primary" disabled={busy || !picked}>
          {state.step === "saved"
            ? upload && upload.all > 0 ? `첨부 올리는 중… ${Math.min(upload.done + 1, upload.all)} / ${upload.all}` : upload ? "첨부 준비 중…" : "넘어가는 중…"
            : pending ? "여는 중…" : configuring ? "가져오기 — 등록 화면으로 ›" : "다음 — 등록 화면으로 ›"}
        </button>
      </div>
    </form>
  );
}

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

function FilePick({ inputRef, onPick, required }: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (f: File | null) => void;
  required: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const take = (files: FileList | null) => {
    const f = files?.[0] ?? null;
    if (!f) return;
    if (inputRef.current && inputRef.current.files !== files) {
      const dt = new DataTransfer();
      dt.items.add(f);
      inputRef.current.files = dt.files;
    }
    onPick(f);
    setFile(f);
  };
  return (
    <>
      <label
        className={`imp-drop${over ? " over" : ""}`}
        hidden={!!file}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
      >
        <input type="file" name="file" accept=".xlsx" ref={inputRef} required={required} onChange={(e) => take(e.target.files)} />
        <svg className="imp-drop-ico" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M8 13l3 4M11 13l-3 4M14 17h3" />
        </svg>
        <span className="imp-drop-t">엑셀 파일을 끌어다 놓거나 눌러서 고르기</span>
        <span className="imp-drop-s">.xlsx · 10 MB 까지</span>
      </label>
      {file && (
        <div className="imp-picked">
          <span className="imp-xls" aria-hidden>XLS</span>
          <span className="imp-picked-t"><b>{file.name}</b><span className="imp-dim">{size(file.size)}</span></span>
          <button type="button" className="btn-ghost sm" onClick={() => inputRef.current?.click()}>바꾸기</button>
        </div>
      )}
    </>
  );
}

/** 한 번에 보여 줄 칩 수 — 폴더 하나에 수백 개가 들어 있을 수 있다 */
const CHIP_MAX = 40;

function AttachPick({ files, onAdd, onRemove, busy }: {
  files: File[];
  onAdd: (l: File[]) => void;
  onRemove: (name: string) => void;
  busy: boolean;
}) {
  return (
    <>
      <AttachDrop onFiles={onAdd} busy={busy ? "올리는 중…" : null} />
      {files.length > 0 && (
        <ul className="imp-chips imp-file-chips">
          {files.slice(0, CHIP_MAX).map((f) => (
            <li key={f.name} className={`imp-chip${isZip(f) ? " zip" : ""}`} data-file={f.name} title={size(f.size)}>
              {isZip(f) && <span className="imp-chip-tag">zip</span>}
              <span className="imp-chip-n">{f.name}</span>
              <button type="button" className="imp-chip-x" onClick={() => onRemove(f.name)} aria-label={`${f.name} 빼기`}>×</button>
            </li>
          ))}
          {files.length > CHIP_MAX && <li className="imp-chip off">…그 밖에 {files.length - CHIP_MAX}개</li>}
        </ul>
      )}
      <p className="imp-note-s">어느 이슈에 붙는지는 다음 화면에서 행마다 보여 줍니다. 거기서 더 넣거나 뺄 수 있습니다.</p>
    </>
  );
}

function Configure({
  sheets, fileName, pending,
}: { sheets: SheetSummary[]; fileName: string; pending: boolean }) {
  // 행이 가장 많은 시트를 먼저 보여준다. 실제 데이터가 있는 시트일 확률이 가장 높다 —
  // 고객사 파일도 첫 시트는 14행짜리 `Summary` 였고 데이터는 두 번째 시트에 있었다.
  const initial = sheets.reduce((a, b) => (b.rowCount > a.rowCount ? b : a), sheets[0]);
  const [sheetName, setSheetName] = useState(initial.name);
  const sheet = sheets.find((s) => s.name === sheetName) ?? initial;

  const [headerRow, setHeaderRow] = useState(initial.headerGuess);
  const [dataRow, setDataRow] = useState(initial.headerGuess + 1);

  const pickSheet = (n: string) => {
    const s = sheets.find((x) => x.name === n);
    if (!s) return;
    setSheetName(n);
    setHeaderRow(s.headerGuess);
    setDataRow(s.headerGuess + 1);
  };

  const header = sheet.preview[headerRow - 1] ?? [];
  const cols = Math.max(sheet.colCount, header.length);

  return (
    <>
      <p className="imp-file">
        <b>{fileName}</b> · 시트 {sheets.length}개
      </p>

      <div className="imp-grid">
        <label className="field">
          <span>시트</span>
          <select name="sheet" value={sheetName} onChange={(e) => pickSheet(e.target.value)}>
            {sheets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}{s.hidden ? " (숨김)" : ""} — {s.rowCount.toLocaleString()}행 × {s.colCount}열
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>목록 이름</span>
          <input
            name="name"
            maxLength={120}
            placeholder={`${fileName.replace(/\.xlsx$/i, "")} · ${sheetName}`}
          />
        </label>

        <label className="field imp-num">
          <span>머리글 줄</span>
          <input
            type="number" name="headerRow" min={1} max={Math.max(sheet.rowCount, 1)}
            value={headerRow}
            onChange={(e) => setHeaderRow(Number(e.target.value))}
          />
        </label>

        <label className="field imp-num">
          <span>데이터 시작 줄</span>
          <input
            type="number" name="dataRow" min={2} max={Math.max(sheet.rowCount, 2)}
            value={dataRow}
            onChange={(e) => setDataRow(Number(e.target.value))}
          />
        </label>
      </div>

      {/* ★ 데이터 시작 줄이 머리글 바로 아래라는 보장이 없다.
          고객사 파일은 2행이 `예시` 행이었다 — 그대로 가져오면 없는 이슈가 한 건 생긴다. */}
      <p className="admin-hint imp-note">
        아래 표에서 <b>줄을 눌러</b> 정할 수 있습니다. 머리글 바로 아래가 데이터가 아닐 수 있으니
        (<code>예시</code> 줄이 끼어 있는 파일이 실제로 있습니다) 눈으로 확인하세요.
      </p>

      <div className="tablewrap imp-prev">
        <table className="admin-table">
          <thead>
            <tr>
              <th className="imp-rn">줄</th>
              <th className="imp-mark" />
              {Array.from({ length: cols }, (_, i) => (
                <th key={i}>{header[i] || <span className="imp-dim">—</span>}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.preview.map((row, i) => {
              const n = i + 1;
              const isHeader = n === headerRow;
              const isFirst = n === dataRow;
              return (
                <tr key={n} className={isHeader ? "imp-r-head" : isFirst ? "imp-r-first" : undefined}>
                  <td className="imp-rn">{n}</td>
                  <td className="imp-mark">
                    <button type="button" className="imp-tag" onClick={() => setHeaderRow(n)}
                      aria-pressed={isHeader} title="이 줄을 머리글로">머리글</button>
                    <button type="button" className="imp-tag" onClick={() => setDataRow(n)}
                      aria-pressed={isFirst} title="이 줄부터 데이터로">여기부터</button>
                  </td>
                  {Array.from({ length: cols }, (_, c) => (
                    <td key={c} className="imp-cell"><span className="imp-clamp">{row[c] ?? ""}</span></td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sheet.rowCount > sheet.preview.length && (
        <p className="admin-hint">
          앞 {sheet.preview.length}줄만 보여줍니다. 전체 {sheet.rowCount.toLocaleString()}줄 중
          <b> {Math.max(sheet.rowCount - dataRow + 1, 0).toLocaleString()}줄</b>을 가져옵니다.
        </p>
      )}

      {/* 버튼은 아래 한 곳(«가져오기 — 등록 화면으로») — 첨부도 함께 올려야 해서 (IM-90) */}
    </>
  );
}
