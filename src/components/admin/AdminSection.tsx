"use client";

import { createContext, useContext, useState } from "react";

/**
 * 설정 화면의 한 덩어리 — **제목 · 개수 · 한 줄 설명 · [+ 추가]** (2026-12-03 · 사용자 지시 · `C-76`).
 *
 * ★ 긴 설명 문단을 걷어내고 같은 틀로 맞춘다. 꼭 필요한 주의는 `info`(제목 옆 ⓘ 툴팁)로.
 * ★ [+ 추가] 를 누르면 표 **바로 위에 한 줄짜리 입력**이 열린다(`add`). 폼은 `useAddPanel()` 로
 *   닫기를 받아 [취소] 를 그리고, 저장되면 스스로 닫는다.
 */
const Ctx = createContext<{ close: () => void } | null>(null);
/** 추가 줄 안의 폼이 «닫기» 를 받는다 */
export function useAddPanel() { return useContext(Ctx); }

export function AdminSection({ title, count, sub, info, addLabel, add, children, tools, defaultOpen = false }: {
  title: string;
  count?: number | string;
  sub?: React.ReactNode;
  /** 제목 옆 ⓘ 에 올리면 보이는 주의 */
  info?: string;
  addLabel?: string;
  add?: React.ReactNode;
  /** 머리 오른쪽, [+ 추가] 앞에 놓을 것(검색칸 등) */
  tools?: React.ReactNode;
  children?: React.ReactNode;
  /** 처음부터 추가 줄을 연다 — 목록이 비어 있을 때 (예: 첫 프로젝트) */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="adm">
      <header className="adm-head">
        <h2>
          {title}
          {count !== undefined && <span className="adm-n">{count}</span>}
        </h2>
        {info && <span className="adm-info" title={info} aria-label={info}>i</span>}
        <span className="adm-sp" />
        {tools}
        {add && addLabel && (open ? (
          <button type="button" className="btn-ghost adm-add" onClick={() => setOpen(false)}>닫기</button>
        ) : (
          <button type="button" className="btn-primary adm-add" onClick={() => setOpen(true)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            {addLabel}
          </button>
        ))}
      </header>
      {sub && <p className="adm-sub">{sub}</p>}
      {open && add && (
        <Ctx.Provider value={{ close: () => setOpen(false) }}>
          <div className="adm-addline">{add}</div>
        </Ctx.Provider>
      )}
      {children}
    </section>
  );
}

/** 추가 줄 끝의 [취소] [추가] — 나란히 (사용자 지시) */
export function AddButtons({ pending, label = "추가" }: { pending?: boolean; label?: string }) {
  const panel = useAddPanel();
  return (
    <span className="adm-btns">
      {panel && <button type="button" className="btn-ghost" onClick={panel.close}>취소</button>}
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? "추가 중…" : label}</button>
    </span>
  );
}
