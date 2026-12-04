"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Shot = { src: string; name: string; sub: string };

/**
 * 첨부 사진을 **그 페이지 안에서** 크게 본다 (2026-12-01 · 사용자 지시 · `D-49-1`).
 *
 * ★ 링크는 그대로 둔다(`<a href target=_blank data-lb="묶음">`) — ⌘클릭 · 가운데 클릭 · 새 탭 열기 · JS 꺼짐은
 *   예전처럼 새 탭으로 간다. 그냥 클릭만 여기서 가로챈다(`PeekLinks` 와 같은 생각).
 * ★ 줄마다 핸들러를 달지 않는다 — 문서에 위임 클릭 하나. 서버가 그린 코멘트 이미지도 같이 잡힌다.
 * ★ 넘기는 범위는 **같은 묶음**만 — 이슈 첨부끼리(`issue`), 코멘트마다 따로(`c{id}`).
 * ★ 떠 있는 동안 ←→ · Esc 는 **여기 것**이다 — 창(window) 잡기 단계에서 먼저 받아 멈춘다.
 *   그래서 사이드탭의 이슈 넘기기(D-131-2) · Esc 로 패널 닫기(D-110-6)가 같이 움직이지 않는다.
 */
export function Lightbox() {
  const [shots, setShots] = useState<Shot[] | null>(null);
  const [i, setI] = useState(0);
  const back = useRef<HTMLElement | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setShots(null);
    back.current?.focus();
  }, []);

  // 열기 — 위임 클릭
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[data-lb]");
      if (!a) return;
      e.preventDefault();
      const group = Array.from(document.querySelectorAll<HTMLAnchorElement>(`a[data-lb="${CSS.escape(a.dataset.lb!)}"]`));
      setShots(group.map((x) => ({ src: x.getAttribute("href")!, name: x.dataset.name ?? "", sub: x.dataset.sub ?? "" })));
      setI(Math.max(0, group.indexOf(a)));
      back.current = a;
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // 떠 있는 동안 — 키 · 스크롤 잠금 · 초점
  useEffect(() => {
    if (!shots) return;
    const n = shots.length;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault(); e.stopPropagation();
        if (n > 1) setI((k) => (k + (e.key === "ArrowRight" ? 1 : -1) + n) % n);
      }
    };
    window.addEventListener("keydown", onKey, true);
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    closeBtn.current?.focus();
    return () => { window.removeEventListener("keydown", onKey, true); html.style.overflow = prev; };
  }, [shots, close]);

  // 옆 사진을 미리 받아 둔다 — 넘길 때 깜빡이지 않게
  useEffect(() => {
    if (!shots || shots.length < 2) return;
    for (const d of [1, -1]) new Image().src = shots[(i + d + shots.length) % shots.length].src;
  }, [shots, i]);

  if (!shots) return null;
  const s = shots[i];
  const many = shots.length > 1;
  const go = (d: number) => setI((k) => (k + d + shots.length) % shots.length);

  return createPortal(
    <div className="lb" role="dialog" aria-modal="true" aria-label={`첨부 사진 — ${s.name}`}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="lb-top">
        {many && <span className="lb-pos">{i + 1} / {shots.length}</span>}
        <span className="lb-sp" />
        <a className="lb-btn" href={s.src} target="_blank" rel="noreferrer" title="원본을 새 탭에서">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 3h6v6M10 14L21 3M21 14v7H3V3h7" />
          </svg>
          원본
        </a>
        <a className="lb-btn" href={s.src} download={s.name} data-dl data-name={s.name} title="내려받기">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
          </svg>
          내려받기
        </a>
        <button ref={closeBtn} type="button" className="lb-x" onClick={close} aria-label="닫기" title="닫기 (Esc)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {many && (
        <button type="button" className="lb-nav prev" onClick={() => go(-1)} aria-label="이전 사진" title="이전 사진 (←)">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={s.src} className="lb-img" src={s.src} alt={s.name} onClick={(e) => e.stopPropagation()} />
      {many && (
        <button type="button" className="lb-nav next" onClick={() => go(1)} aria-label="다음 사진" title="다음 사진 (→)">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      )}

      <div className="lb-cap"><b>{s.name}</b>{s.sub && <span>{s.sub}</span>}</div>
    </div>,
    document.body,
  );
}
