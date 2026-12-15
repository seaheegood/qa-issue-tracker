"use client";

import { useRef, useState } from "react";

import { filesFromDrop, filesFromInput } from "./attach-client";

/**
 * 대량등록 첨부를 **놓는 곳** — «새로 등록» 과 등록 화면이 같이 쓴다 (2026-11-17 · `IM-91`~`IM-93`).
 *
 *   끌어다 놓기 : 파일 여러 개 · 폴더(하위까지) · zip 을 섞어서
 *   `파일 고르기` : 여러 개 (zip 포함)
 *   `폴더 고르기` : 폴더 하나를 통째로 (`webkitdirectory`)
 *
 * ★ 칸 전체를 누르면 «파일 고르기» 와 같다. 버튼 둘은 그 안에 있지만 **클릭이 칸으로 새지 않게** 막는다 —
 *   안 막으면 `폴더 고르기` 를 눌렀는데 파일 창이 하나 더 뜬다.
 * ★ 여기서는 **모으기만** 한다 — zip 풀기 · 형식 · 같은 이름은 올리기 직전 `prepare()` 가.
 */
export function AttachDrop({ onFiles, busy, label = "첨부 파일" }: {
  onFiles: (files: File[]) => void;
  /** 올리는 중이면 그 문구 (칸이 잠긴다) */
  busy?: string | null;
  /** 파일 입력칸의 aria-label — E2E 가 이 이름으로 찾는다 */
  label?: string;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = (el: HTMLInputElement | null) => { if (!busy) el?.click(); };

  return (
    <div
      className={`imp-adrop${over ? " over" : ""}${busy ? " busy" : ""}`}
      role="button"
      tabIndex={0}
      aria-busy={!!busy}
      onClick={() => pick(files.current)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(files.current); } }}
      onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (busy) return;
        // ⚠️ 이벤트 안에서 동기로 — 항목은 이벤트가 끝나면 비워진다 (filesFromDrop 주석)
        void filesFromDrop(e.dataTransfer).then((l) => { if (l.length) onFiles(l); });
      }}
    >
      <svg className="imp-adrop-ico" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M17 8l-5-5-5 5" /><path d="M12 3v12" />
      </svg>
      <span className="imp-adrop-t">{busy ?? "파일 · 폴더 · zip 을 끌어다 놓기"}</span>
      <span className="imp-adrop-s">그림 · pdf · txt · log · csv · md · html · zip · xlsx · docx · 하나에 10 MB · zip 은 풀어서 안의 파일을 짝지음</span>
      <span className="imp-adrop-btns" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <button type="button" className="btn-ghost sm" disabled={!!busy} onClick={() => pick(files.current)}>파일 고르기</button>
        <button type="button" className="btn-ghost sm" disabled={!!busy} onClick={() => pick(folder.current)}>폴더 고르기</button>
      </span>
      {/* name 을 주지 않는다 — 서버 액션(엑셀)과 같이 보내지 않고, 저장된 뒤 한 파일씩 올린다 */}
      <input ref={files} type="file" multiple hidden aria-label={label}
        onChange={(e) => { const l = filesFromInput(e.target.files); e.target.value = ""; if (l.length) onFiles(l); }} />
      <input ref={folder} type="file" multiple hidden aria-label={`${label} 폴더`}
        {...{ webkitdirectory: "", directory: "" }}
        onChange={(e) => { const l = filesFromInput(e.target.files); e.target.value = ""; if (l.length) onFiles(l); }} />
    </div>
  );
}
