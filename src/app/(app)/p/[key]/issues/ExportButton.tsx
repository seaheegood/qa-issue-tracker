"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { EXPORT_COLUMNS, EXPORT_KEYS, type ExportColumnKey } from "@/lib/export-columns";

/**
 * 툴바의 `엑셀` — 누르면 **열 고르기 창**이 뜬다 (2026-11-16 · 사용자 지시 · `X-27`~`X-30`).
 *
 * ★ **어떤 이슈**를 뽑을지는 필터가 정하고(`X-01`), **어떤 열**을 넣을지는 여기서 정한다.
 * ★ 바닥은 그냥 링크다 — JS 가 없으면(또는 ⌘클릭이면) 예전처럼 **25열 전부** 내려받는다.
 *   JS 가 있으면 클릭을 가로채 창을 연다 (`PeekLinks` 와 같은 점진적 향상).
 * ★ 고른 열과 순서는 **이 브라우저에** 남는다(`pt-export-cols`). 다음에 열면 그대로 시작한다.
 *   열 목록이 늘면 새 열은 **켜진 채 맨 뒤에**, 없어진 열은 조용히 빠진다.
 */
type Item = { key: ExportColumnKey; on: boolean };
type AttachItem = { seq: number; label: string; count: number; bytes: number };
const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const STORE = "pt-export-cols";
const TITLE = new Map(EXPORT_COLUMNS.map((c) => [c.key, c.title]));
const DEFAULT: Item[] = EXPORT_KEYS.map((key) => ({ key, on: true }));

function load(): Item[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "null") as Item[] | null;
    if (!Array.isArray(raw)) return DEFAULT;
    const known = new Set<string>(EXPORT_KEYS);
    const kept = raw.filter((x) => known.has(x.key)).map((x) => ({ key: x.key, on: !!x.on }));
    const seen = new Set(kept.map((x) => x.key));
    return [...kept, ...EXPORT_KEYS.filter((k) => !seen.has(k)).map((key) => ({ key, on: true }))];
  } catch {
    return DEFAULT;   // 시크릿 모드 등 — 기본값으로
  }
}

export function ExportButton({ href, title }: { href: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>(DEFAULT);
  const [drag, setDrag] = useState<number | null>(null);
  // ── 첨부 함께 받기 (X-31~X-36) — 창이 열릴 때 지금 필터의 «첨부 있는 이슈» 를 받아 온다
  const [attach, setAttach] = useState<{ items: AttachItem[]; max: number } | null>(null);
  const [attachOn, setAttachOn] = useState(true);
  const [off, setOff] = useState<Set<number>>(new Set());   // 체크를 푼 이슈 번호 — 기본은 전부 켬
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Esc 로 닫는다 (`S-05` 와 같은 약속)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const n = items.filter((x) => x.on).length;
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    setItems((cur) => {
      const next = [...cur];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });
  };
  const setAll = (on: boolean) => setItems((cur) => cur.map((x) => ({ ...x, on })));

  const picked = attach?.items.filter((x) => !off.has(x.seq)) ?? [];
  const withAttach = attachOn && picked.length > 0;
  const pickedBytes = picked.reduce((s, x) => s + x.bytes, 0);
  const tooBig = withAttach && !!attach && pickedBytes > attach.max;

  const openDialog = () => {
    setItems(load());
    setOpen(true);
    setAttach(null); setOff(new Set()); setAttachOn(true); setErr(null);
    fetch(href.replace("/api/issues/export?", "/api/issues/export/attachments?"))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setAttach(j ? { items: j.items, max: j.max } : { items: [], max: 0 }))
      .catch(() => setAttach({ items: [], max: 0 }));
  };

  /**
   * ★ 링크로 넘기지 않고 **fetch 로 받아 저장**한다 — 묶음은 몇 초 걸리므로 «만드는 중…» 을 보여 주고,
   *   서버가 거절하면(상한 초과 413 등) 그 이유를 창에 띄우기 위해서다.
   */
  const download = async () => {
    if (n === 0 || tooBig) return;
    try { localStorage.setItem(STORE, JSON.stringify(items)); } catch { /* 저장이 막혀도 받기는 된다 */ }
    const cols = items.filter((x) => x.on).map((x) => x.key).join(",");
    const skip = attach?.items.filter((x) => off.has(x.seq)).map((x) => x.seq).join(",") ?? "";
    const url = `${href}&cols=${cols}${withAttach ? `&attach=1${skip ? `&skip=${skip}` : ""}` : ""}`;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(url);
      if (!res.ok) { setErr((await res.text()) || `내려받지 못했습니다 (${res.status})`); return; }
      const cd = res.headers.get("Content-Disposition") ?? "";
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? (withAttach ? "issues.zip" : "issues.xlsx"));
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      setOpen(false);
    } catch {
      setErr("내려받지 못했습니다 — 서버에 닿지 않습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <a
        className="btn-export"
        href={href}
        title={title}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          openDialog();
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
        </svg>
        엑셀
      </a>

      {/* ★ `<body>` 에 그린다 — 툴바(sticky · z-index)가 쌓임 맥락을 만들어, 안에 두면
          딤이 사이드바를 못 덮고 창이 툴바 층에 갇힌다 (`.peek:has(.modal-back)` 와 같은 함정) */}
      {open && createPortal(
        <div className="modal-back">
          <button type="button" className="modal-scrim" aria-label="닫기" onClick={() => setOpen(false)} />
          <div className="modal export-modal" role="dialog" aria-modal="true" aria-label="엑셀로 받을 열">
            <header className="modal-head">
              <h2>엑셀 내려받기 <span className="cnt">{n} / {items.length}열</span></h2>
              <button type="button" className="modal-x" aria-label="닫기" title="닫기 (Esc)" onClick={() => setOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <div className="export-split">
            <section className="export-left" aria-label="엑셀로 받을 열">
            <div className="export-tools">
              <button type="button" className="btn-ghost sm" onClick={() => setAll(true)}>전부</button>
              <button type="button" className="btn-ghost sm" onClick={() => setAll(false)}>모두 해제</button>
              <button type="button" className="btn-ghost sm" onClick={() => setItems(DEFAULT)}>기본값으로</button>
              <span className="export-hint">끌거나 화살표로 순서를 바꿉니다 · 위에서부터 엑셀의 왼쪽 열</span>
            </div>
            <ol className="modal-body export-cols">
              {items.map((it, i) => (
                <li
                  key={it.key}
                  className={`${it.on ? "on" : ""}${drag === i ? " dragging" : ""}`}
                  data-key={it.key}
                  draggable
                  onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(e) => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i); } }}
                  onDragEnd={() => setDrag(null)}
                >
                  <span className="export-grip" aria-hidden="true">
                    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
                      <circle cx="2.5" cy="2.5" r="1.3" /><circle cx="7.5" cy="2.5" r="1.3" />
                      <circle cx="2.5" cy="7" r="1.3" /><circle cx="7.5" cy="7" r="1.3" />
                      <circle cx="2.5" cy="11.5" r="1.3" /><circle cx="7.5" cy="11.5" r="1.3" />
                    </svg>
                  </span>
                  <label>
                    {/* 목록의 줄 체크박스와 **같은 부품** — 크기 · 모양 · 체크 표시가 한 벌이다 (C-check) */}
                    <input
                      type="checkbox" className="c-check" checked={it.on}
                      onChange={() => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}
                    />
                    {TITLE.get(it.key)}
                  </label>
                  <span className="export-move">
                    <button type="button" aria-label={`${TITLE.get(it.key)} 위로`} title="위로" disabled={i === 0} onClick={() => move(i, i - 1)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg>
                    </button>
                    <button type="button" aria-label={`${TITLE.get(it.key)} 아래로`} title="아래로" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            </section>

            {/* ── 오른쪽 — 첨부 함께 받기 (X-31~X-36) ── */}
            <section className="export-right" aria-label="첨부 함께 받기">
              <label className="export-attach-all">
                <input type="checkbox" className="c-check" checked={attachOn && !!attach?.items.length}
                  disabled={!attach?.items.length} onChange={() => setAttachOn((v) => !v)} />
                <b>첨부 함께 받기</b>
                <span className="export-hint">이슈 본문 첨부만 · 이슈 번호가 폴더 이름</span>
              </label>
              {!attach ? (
                <p className="export-empty">첨부를 세는 중…</p>
              ) : attach.items.length === 0 ? (
                <p className="export-empty">지금 필터의 이슈에는 첨부가 없습니다 — 엑셀만 받습니다.</p>
              ) : (
                <>
                  <p className="export-sum">
                    {picked.length}건 · 첨부 {picked.reduce((s, x) => s + x.count, 0)}개 · {mb(pickedBytes)}
                    <span>
                      <button type="button" className="linkish" onClick={() => setOff(new Set())}>전부</button>
                      {" · "}
                      <button type="button" className="linkish" onClick={() => setOff(new Set(attach.items.map((x) => x.seq)))}>모두 해제</button>
                    </span>
                  </p>
                  <ul className={`export-attach${attachOn ? "" : " off"}`}>
                    {attach.items.map((x) => (
                      <li key={x.seq} data-seq={x.seq}>
                        <label>
                          <input type="checkbox" className="c-check" disabled={!attachOn} checked={!off.has(x.seq)}
                            onChange={() => setOff((cur) => { const s = new Set(cur); if (s.has(x.seq)) s.delete(x.seq); else s.add(x.seq); return s; })} />
                          <svg className="export-folder" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                          </svg>
                          <span className="export-folder-name">{x.label}</span>
                          <span className="export-attach-n">첨부 {x.count}개 · {mb(x.bytes)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            </div>

            <footer className="export-foot">
              <span className={err || tooBig ? "export-err" : undefined}>
                {err ?? (tooBig
                  ? `첨부가 ${mb(pickedBytes)} 로 한 번에 받을 수 있는 ${mb(attach!.max)} 를 넘습니다 — 범위를 줄이세요`
                  : n === 0 ? "열을 하나 이상 고르세요"
                  : `${n}개 열 · 걸린 필터의 이슈만${withAttach ? ` · 첨부 ${picked.length}건 → zip` : ""}`)}
              </span>
              <button type="button" className="btn-primary" disabled={n === 0 || busy || tooBig} onClick={download}>
                {busy ? "만드는 중…" : withAttach ? "zip 으로 내려받기" : "내려받기"}
              </button>
            </footer>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
