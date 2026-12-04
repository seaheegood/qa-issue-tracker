"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

import { toast } from "@/components/Toast";
import { CLOSE_NEEDS_NOTE, CLOSE_REASON_LABEL, CLOSE_REASONS, type CloseReason } from "@/lib/ui";

import { changeStatus } from "./[seq]/actions";

/**
 * 목록의 상태 칸 — **누르면 그 자리에서 상태를 바꾼다** (2026-11-17 · 사용자 지시 · `I-95`~`I-98`).
 *
 * ★ 모양은 상세 머리의 상태 배지와 같다(상태 색 13% 바탕 · 28% 테두리 · 읽히는 글자색 — `Badge`).
 *   올리면 진해지고 ⌄ 가 나와 **버튼이라는 걸** 말한다.
 * ★ 줄 전체가 링크(`a.row`)라 이 칸은 `<button>` 이 아니라 `span role="button"` 이다 — `<a>` 안에
 *   `<button>` 을 두면 HTML 이 거부한다(하이드레이션 오류). 누르면 `preventDefault` 로 **줄이 열리지 않게** 막고,
 *   사이드 패널 승격(`PeekLinks`)은 `data-row-action` 을 보고 물러난다.
 * ★ 메뉴 · 사유 창은 `<body>` 에 그린다 — 링크 안에 두면 그 안의 클릭이 줄을 연다.
 * ★ 저장은 상세 화면과 **같은 서버 액션**(`changeStatus`) — 전이 규칙 · 사유 · 반영 버전 · 알림 · 이력이 한 벌이다.
 */
export type QuickOption = {
  id: number; name: string; color: string;
  requireNote: boolean; noteLabel: string | null; noteHint: string | null;
  asksCloseReason: boolean; needsVersion: boolean;
};

export function QuickStatus({ seq, label, projectKey, current, options, style }: {
  seq: number; label: string; projectKey: string;
  current: { name: string; color: string };
  /** 지금 상태에서 **갈 수 있는** 곳만 (전이 규칙) */
  options: QuickOption[];
  style: React.CSSProperties;
}) {
  const router = useRouter();
  const ref = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<QuickOption | null>(null);
  const [popAt, setPopAt] = useState({ left: 0, top: 0 });
  const [reason, setReason] = useState<CloseReason>("QA_CONFIRMED");
  const [busy, setBusy] = useState(false);

  // 바깥 클릭 · Esc · 굴리기 — 닫는다
  useEffect(() => {
    if (!menu && !picked) return;
    const close = () => { setMenu(null); setPicked(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest(".qs-menu, .qs-pop") && !ref.current?.contains(t)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    if (!picked) window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu, picked]);

  const open = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (menu || picked) { setMenu(null); setPicked(null); return; }
    const r = ref.current!.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4 });
  };

  const save = async (opt: QuickOption, fd?: FormData) => {
    const data = fd ?? new FormData();
    data.set("projectKey", projectKey);
    data.set("seq", String(seq));
    data.set("statusId", String(opt.id));
    setBusy(true);
    const res = await changeStatus({}, data);
    setBusy(false);
    if (res.error) { toast(res.error, "error"); return; }
    setMenu(null); setPicked(null);
    toast(`${label} 상태를 ${opt.name} 로 바꿨습니다`);
    router.refresh();
  };

  const choose = (opt: QuickOption) => {
    if (opt.requireNote || opt.asksCloseReason || opt.needsVersion) {
      // 사유 팝오버는 배지 바로 아래 — 렌더 중에 ref 를 읽지 않게 여기서 잰다
      const r = ref.current?.getBoundingClientRect();
      setPopAt(r ? { left: Math.min(r.left, window.innerWidth - 360), top: r.bottom + 4 } : { left: 0, top: 0 });
      setPicked(opt);
      setReason("QA_CONFIRMED");
      setMenu(null);
    } else {
      void save(opt);
    }
  };

  /**
   * ⚠️ 포털은 DOM 으로는 `<body>` 에 있지만 **React 이벤트는 React 트리를 따라** 올라간다 —
   *   메뉴를 누르면 그 클릭이 줄 링크(`<Link>`)의 onClick 까지 가서 **상세로 넘어갔다** (2026-11-17 E2E 로 잡음).
   *   포털의 뿌리에서 끊는다.
   */
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const needNote = picked ? picked.requireNote || (picked.asksCloseReason && CLOSE_NEEDS_NOTE[reason]) : false;

  return (
    <>
      <span
        ref={ref}
        role="button"
        tabIndex={0}
        data-row-action=""
        className={`qs-btn${menu || picked ? " open" : ""}`}
        style={style}
        title="상태 바꾸기"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={`상태 ${current.name} — 바꾸기`}
        onClick={open}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") open(e); }}
      >
        {current.name}
        <svg className="qs-caret" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>

      {menu && createPortal(
        <div className="qs-menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={stop}>
          <div className="qs-h">{current.name} 에서 바꿀 상태</div>
          {options.length === 0 && <div className="qs-empty">갈 수 있는 상태가 없습니다 (전이 규칙)</div>}
          {options.map((o) => (
            <button key={o.id} type="button" role="menuitem" className="qs-it" disabled={busy} onClick={() => choose(o)}>
              <span className="qs-dot" style={{ background: o.color }} />
              {o.name}
              {(o.requireNote || o.asksCloseReason || o.needsVersion) && <span className="qs-tag">사유</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}

      {picked && createPortal(
        <form
          className="qs-pop"
          role="dialog"
          aria-label={`${current.name} → ${picked.name}`}
          style={popAt}
          onClick={stop}
          onSubmit={(e) => { e.preventDefault(); void save(picked, new FormData(e.currentTarget)); }}
        >
          <b className="qs-pop-h">{current.name} <span>→</span> {picked.name}</b>
          {picked.asksCloseReason && (
            <label className="qs-field">
              <span>종결 사유</span>
              <select name="closeReason" value={reason} onChange={(e) => setReason(e.target.value as CloseReason)}>
                {CLOSE_REASONS.map((r) => <option key={r} value={r}>{CLOSE_REASON_LABEL[r]}</option>)}
              </select>
            </label>
          )}
          {picked.asksCloseReason && reason === "DUPLICATE" && (
            <label className="qs-field">
              <span>원본 이슈 번호</span>
              <input name="dupOf" type="number" min={1} required placeholder="예: 12" />
            </label>
          )}
          {picked.needsVersion && (
            <label className="qs-field">
              <span>어느 버전에 반영됐나요?</span>
              <input name="fixedVersion" required maxLength={50} placeholder="예: v1.2.0" autoFocus />
            </label>
          )}
          <label className="qs-field">
            <span>{picked.noteLabel ?? (needNote ? "사유" : "메모 (선택)")}</span>
            {picked.noteHint && <em>{picked.noteHint}</em>}
            <textarea name="note" rows={3} required={needNote} autoFocus={!picked.needsVersion} />
          </label>
          <span className="qs-btns">
            <button type="button" className="btn-ghost sm" onClick={() => setPicked(null)}>취소</button>
            <button type="submit" className="btn-primary sm" disabled={busy}>{busy ? "저장 중…" : "확인"}</button>
          </span>
        </form>,
        document.body,
      )}
    </>
  );
}
