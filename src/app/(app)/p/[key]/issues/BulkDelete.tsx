"use client";

import { useActionState, useEffect, useState } from "react";

import { bulkDelete, type BulkState } from "./bulk-actions";

/**
 * 고른 이슈 삭제 — 툴바의 `컬럼` **왼쪽**에, **고른 게 있을 때만** 빨간 버튼으로 (2026-11-17 · 사용자 지시 · `U-21`).
 *
 * ★ 처음엔 `일괄` 팝업 맨 아래에 넣었다 — *"일괄 팝업 안에 넣지 말고 … 선택했을 경우에 빨간색 버튼으로"* (같은 날 정정).
 *   고르는 순간 눈에 보여야 하는 일이고, 바꾸기(일괄)와 섞이면 안 되는 일이다.
 * ★ 폼은 따로 두지 않는다 — 일괄 편집의 폼(`#bulk`)에 `form="bulk"` 로 붙는다. 체크박스 · 다른 쪽에서 고른 숨은 칸(`U-16`)이
 *   이미 그 폼에 실리므로 **고른 번호가 같은 길로** 간다. `formNoValidate` — 그 폼의 «바꿀 값» 칸이 필수라서.
 * ★ 한 번 더 묻는다(`U-23`) — 버튼 아래 작은 상자. `confirm()` 은 쓰지 않는다(`D-102-2`).
 * ⚠️ 래퍼를 끼웠다 — JS 없이는 안 돈다. 확인 상자를 여는 것부터 JS 라 괜찮다.
 */
export function BulkDelete() {
  const [n, setN] = useState(0);
  const [ask, setAsk] = useState(false);
  const [state, action, pending] = useActionState<BulkState, FormData>(async (p, fd) => {
    const r = await bulkDelete(p, fd);
    if (r.done) setAsk(false);
    return r;
  }, {});

  // 고른 개수 — 체크박스는 목록(서버 컴포넌트)에 있다. 다른 쪽에서 고른 것(`.sel-off`)도 센다 (U-16)
  useEffect(() => {
    const count = () =>
      setN(document.querySelectorAll("input.row-check:checked").length + document.querySelectorAll("input.sel-off").length);
    count();
    document.addEventListener("change", count);
    document.addEventListener("it-sel", count);
    return () => {
      document.removeEventListener("change", count);
      document.removeEventListener("it-sel", count);
    };
  }, []);

  // 지우고 나면 — 고른 것을 비우고(다른 쪽에 남은 것까지) · 개수를 다시 센다 (U-25).
  //   지운 줄은 사라지지만 `change` 가 안 일어나 개수가 그대로 남는다 — 그래서 한 번 쏴 준다
  useEffect(() => {
    if (!state.done) return;
    window.dispatchEvent(new Event("it-sel-clear"));
    const t = setTimeout(() => document.dispatchEvent(new Event("change")), 0);
    return () => clearTimeout(t);
  }, [state]);

  const msg = state.error ?? state.done;
  if (n === 0 && !msg) return null;

  return (
    <div className="bdel">
      {n > 0 && (
        <button type="button" className="bdel-btn" onClick={() => setAsk((v) => !v)} aria-expanded={ask} disabled={pending}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
          </svg>
          삭제 <span className="bdel-n">{n}</span>
        </button>
      )}
      {n === 0 && msg && (
        <span className={state.error ? "bdel-msg err" : "bdel-msg"} role="status">{msg}</span>
      )}
      {ask && n > 0 && (
        <div className="bdel-pop" role="group" aria-label="일괄 삭제 확인">
          <p>
            고른 <b>{n}건</b>을 <b>완전히 지웁니다 — 되돌릴 수 없습니다.</b> 코멘트 · 첨부 · 변경 이력이 함께 사라지고,
            이슈번호는 돌아오지 않습니다. <b>내가 올린 이슈만</b> 지워집니다(관리자는 전부).
          </p>
          {state.error && <p className="bdel-err">{state.error}</p>}
          <div className="bdel-btns">
            <button type="button" className="btn-ghost sm" onClick={() => setAsk(false)}>취소</button>
            <button type="submit" form="bulk" formAction={action} formNoValidate className="bdel-btn" disabled={pending}>
              {pending ? "삭제하는 중…" : `${n}건 삭제합니다`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
