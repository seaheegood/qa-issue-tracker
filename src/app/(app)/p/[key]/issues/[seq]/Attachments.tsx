"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ProjectField } from "@/components/ProjectField";
import { isIssueEditOpen } from "@/lib/edit-open";

import { formatBytes } from "@/lib/format";

import { deleteAttachment, uploadAttachments, type UploadState } from "./actions";

export type AttachmentRow = {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
  uploadedBy: { name: string };
};

const isImage = (t: string) => t.startsWith("image/");
/** 안내 문구용 상한(MB). 서버의 실제 검사는 `storage.ts` 의 `MAX_BYTES` 다 — 여기는 글자만 */
const MAX_MB = 10;

/**
 * 첨부파일.
 *
 * ★ 붙여넣기(⌘V)를 최우선으로 만들었다.
 *   엑셀에서 스크린샷 첨부가 0.9% 에 그친 이유는 "파일로 저장 → 찾아서 첨부"가 번거로웠기 때문이다.
 *   화면을 캡처하면 클립보드에 들어가므로, 그대로 붙일 수 있으면 단계가 두 개 사라진다.
 *   드래그앤드롭과 파일 선택도 함께 지원한다.
 */
export function Attachments({
  seq,
  rows,
}: {
  seq: number;
  rows: AttachmentRow[];
}) {
  const [state, action, pending] = useActionState<UploadState, FormData>(uploadAttachments, {});
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [dragging, setDragging] = useState(false);

  // 파일이 정해지면 바로 올린다. '업로드' 버튼을 또 누르게 하지 않는다.
  const submitWith = (files: FileList | File[]) => {
    if (!inputRef.current || files.length === 0) return;
    const dt = new DataTransfer();
    for (const f of Array.from(files)) dt.items.add(f);
    inputRef.current.files = dt.files;
    formRef.current?.requestSubmit();
  };

  // ⌘V 로 붙여넣으면 올라간다 — 단 **수정 폼이 열려 있을 때만.**
  //
  // ★ 2026-09-16 개정. 예전엔 이 리스너가 **포커스 없는 ⌘V 를 늘 독차지**했다.
  //   업로드 칸을 수정할 때만 보이게 바꾸면서(사용자 지시), **보이지도 않는 칸으로
  //   파일이 올라가는** 꼴이 된다. 닫혀 있으면 코멘트 첨부에 양보한다.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // 다른 칸이 이미 가져갔다. 같은 파일을 두 번 올리지 않는다.
      if (e.defaultPrevented) return;
      // 업로드 칸이 안 보이면 내 것이 아니다 (판정은 한 곳에서 — edit-open.ts)
      if (!isIssueEditOpen()) return;
      const t = e.target as HTMLElement | null;
      // 글을 쓰는 중이면 가로채지 않는다
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        submitWith(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // 이미지가 먼저, 그 외 파일은 아래 리스트로 (D-64)
  const images = rows.filter((a) => isImage(a.mimeType));
  const files = rows.filter((a) => !isImage(a.mimeType));

  return (
    <div className="att">
      {/* ★★ **업로드 칸은 늘 보인다 — 한 줄로 얇게** (2026-11-30 · 사용자 지시 · `D-44-1`).
          *"이슈를 등록한 다음 첨부를 나중에 추가하는 경우가 많은데, 수정 누르고 첨부하고 저장하는 게 너무 비효율적"*.
          2026-09-16 에 *"수정할 때만"* 으로 숨겼던 것을 뒤집는다 — 대신 자리를 덜 먹게 한 줄(44px)로 · 색은 원래 그대로.
          ⌘V 안내(`.k-paste`)는 수정 중일 때만 — 수정 폼이 닫혀 있으면 포커스 없는 ⌘V 는 코멘트 첨부의 몫이다(`edit-open.ts`). */}
      <div className="att-upload">
      <form ref={formRef} action={action}>
      <ProjectField />
        <input type="hidden" name="seq" value={seq} />
        <input
          ref={inputRef}
          type="file"
          name="files"
          multiple
          hidden
          onChange={(e) => e.target.files && submitWith(e.target.files)}
          suppressHydrationWarning
        />
        <div
          className={`dropzone slim${dragging ? " over" : ""}${pending ? " busy" : ""}`}
          role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            submitWith(e.dataTransfer.files);
          }}
        >
          {pending ? (
            <span>올리는 중…</span>
          ) : (
            <>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
              </svg>
              <b>파일 첨부</b>
              <em>클릭하거나 끌어다 놓기<span className="k-paste"> · 스크린샷 ⌘V</span> · {Math.floor(MAX_MB)}MB 까지</em>
            </>
          )}
        </div>
      </form>
      </div>

      {state.error && <p className="login-error">{state.error}</p>}

      {/*
        ★ **이미지와 그 외를 나눠서 보여준다** (`D-64` · 2026-09-11 · 파일럿 제보 3-③).
          예전엔 한 격자에 섞어 놨다 — 이미지는 미리보기가 뜨고 문서는 아이콘이라
          **구분은 됐지만 줄이 들쭉날쭉**했고, 스크린샷을 훑어보려면 문서 카드를
          건너뛰며 봐야 했다. 기대값은 *"이미지는 미리보기, 그 외는 파일 리스트"* 였다.
          ★ 스크린샷이 먼저다 — QA 가 첨부를 여는 이유의 대부분이 그림이기 때문이다.
      */}
      {images.length > 0 && (
        <div className="att-list">
          {images.map((a) => (
            <div className="att-item" key={a.id}>
              <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" className="att-main"
                data-lb="issue" data-name={a.fileName} data-sub={`${formatBytes(a.sizeBytes)} · ${a.uploadedBy.name}`}>
                {isImage(a.mimeType) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/attachments/${a.id}`} alt={a.fileName} loading="lazy" />
                ) : (
                  <span className="att-file">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <path d="M14 2v6h6" />
                    </svg>
                  </span>
                )}
                <span className="att-meta">
                  <span className="att-name">{a.fileName}</span>
                  <span className="att-sub">
                    {formatBytes(a.sizeBytes)} · {a.uploadedBy.name}
                  </span>
                </span>
              </a>
              <form action={deleteAttachment}>
      <ProjectField />
                <input type="hidden" name="seq" value={seq} />
                <input type="hidden" name="id" value={a.id} />
                <button type="submit" className="att-del" title="삭제" aria-label="첨부 삭제">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </form>
            </div>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <ul className="att-files">
          {files.map((a) => (
            <li className="att-row" key={a.id}>
              {/* 올린 사람은 툴팁으로 — 줄에는 **이름과 크기만** 남긴다 (D-64-1) */}
              <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" data-dl data-name={a.fileName}
                 title={`${a.fileName} · ${formatBytes(a.sizeBytes)} · ${a.uploadedBy.name}`}>
                {/* ⚠️ `.att-file` 을 쓰면 안 된다 — 그건 **격자용 104px 타일**(회색 배경)이라
                    리스트 줄 뒤에 세로로 긴 상자가 깔린다 (D-64-2) */}
                <span className="att-ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6" />
                  </svg>
                </span>
                <span className="att-name">{a.fileName}</span>
                <span className="att-sub">{formatBytes(a.sizeBytes)}</span>
              </a>
              <form action={deleteAttachment}>
                <ProjectField />
                <input type="hidden" name="seq" value={seq} />
                <input type="hidden" name="id" value={a.id} />
                <button type="submit" className="att-del" title="삭제" aria-label="첨부 삭제">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
