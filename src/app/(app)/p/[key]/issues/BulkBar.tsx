"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ProjectField } from "@/components/ProjectField";

import { CLOSE_NEEDS_NOTE, CLOSE_REASON_LABEL, CLOSE_REASONS, type CloseReason } from "@/lib/ui";

import { bulkEdit, bulkStatus, previewBulkStatus, type BulkState, type BulkStatusPlan, type BulkStatusState } from "./bulk-actions";
import { MentionNote } from "./[seq]/MentionNote";

/**
 * 여러 건 한꺼번에 바꾸기 (요구사항서 09).
 *
 * ★ **JS 가 없어도 동작한다.**
 *   체크박스는 목록 안(서버 컴포넌트)에 있고, HTML 의 `form="bulk"` 속성으로
 *   멀리 있는 이 폼에 붙는다. 폼 제출은 브라우저가 한다 —
 *   JS 가 없을 때 사라지는 건 **고른 개수 표시**뿐이다.
 *   (`/admin/transitions` 의 Reason 표가 쓰는 것과 같은 패턴이다)
 *
 * ★ 목록 542줄은 **서버 컴포넌트 그대로** 둔다. 클라이언트는 이 바 하나뿐이다.
 *
 * ~~★ **상태는 여기 없다.**~~ → ★★ **2026-11-17 들어왔다** (앱 의견 · `U-17`~`U-20`).
 *   담당자·차수·우선순위·플랫폼은 그대로 한 번에 바뀐다. **상태만 두 걸음** —
 *   `미리보기` 로 «N건 바뀜 · M건 막힘(번호 · 이유)» 와 받아야 할 칸을 먼저 보이고, 되는 것만 바꾼다.
 */
type Opt = { id: number; code?: string; name: string };

export function BulkBar({
  members, rounds, priorities, platforms, statuses,
}: {
  members: { id: number; name: string }[];
  rounds: Opt[];
  priorities: Opt[];
  platforms: { code: string; name: string }[];
  statuses: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState<BulkState, FormData>(bulkEdit, {});
  // 상태는 두 걸음 — 미리보기(plan) → 저장(bulkStatus) (U-17)
  const [sState, sAction, sPending] = useActionState<BulkStatusState, FormData>(bulkStatus, {});
  const [saved, setSaved] = useState<{ key: string; plan: BulkStatusPlan } | null>(null);
  const [planning, setPlanning] = useState(false);
  const [statusId, setStatusId] = useState("");
  const [reason, setReason] = useState<CloseReason>("QA_CONFIRMED");
  const formRef = useRef<HTMLFormElement>(null);
  const [field, setField] = useState("assignee");
  const [n, setN] = useState(0);

  // 고른 개수. 체크박스는 이 컴포넌트 밖(목록)에 있어서 document 에서 센다.
  // ★ 다른 쪽에서 고른 것(`SelectionMemo` 의 숨은 칸 `.sel-off`)도 센다 (U-16)
  const [offPage, setOffPage] = useState(0);
  useEffect(() => {
    const count = () => {
      const off = document.querySelectorAll("input.sel-off").length;
      setOffPage(off);
      setN(document.querySelectorAll<HTMLInputElement>("input.row-check:checked").length + off);
    };
    count();
    document.addEventListener("change", count);
    document.addEventListener("it-sel", count);
    return () => {
      document.removeEventListener("change", count);
      document.removeEventListener("it-sel", count);
    };
  }, [state.done, sState.done]);

  // 바꾸고 나면 고른 것을 비운다 — 다른 쪽에 남은 것까지 (U-16)
  useEffect(() => {
    if (state.done) window.dispatchEvent(new Event("it-sel-clear"));
  }, [state.done]);
  useEffect(() => {
    if (sState.done) window.dispatchEvent(new Event("it-sel-clear"));
  }, [sState.done]);
  // ★ 고른 것 · 상태 · 항목이 바뀌거나 저장이 끝나면 미리보기는 낡았다 — 열쇠가 다르면 없는 것으로 본다
  const planKey = `${n}|${statusId}|${field}|${sState.done ?? ""}`;
  const plan = saved?.key === planKey ? saved.plan : null;
  const setPlan = (p: BulkStatusPlan | null) => setSaved(p ? { key: planKey, plan: p } : null);

  const preview = async () => {
    if (!formRef.current) return;
    setPlanning(true);
    setPlan(await previewBulkStatus(new FormData(formRef.current)));
    setPlanning(false);
  };
  const needNote = !!plan?.needs && (!!plan.needs.note || (plan.needs.closeReason && CLOSE_NEEDS_NOTE[reason]));

  const opts: Opt[] =
    field === "assignee" ? members : field === "round" ? rounds : priorities;

  return (
    <details className="dd bulk">
      <summary title="여러 건 한꺼번에 바꾸기">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
        </svg>
        일괄
        {n > 0 && <span className="bk-n">{n}</span>}
      </summary>

      <div className="dd-menu bulk-menu">
        <p className="bk-head">
          {n > 0
            ? <><b>{n}건</b> 을 한꺼번에 바꿉니다.{offPage > 0 && <> (다른 쪽에서 고른 {offPage}건 포함)</>}</>
            : <>왼쪽에서 <b>이슈를 고르세요.</b> 쪽을 넘겨도 고른 것이 남습니다.</>}
          {n > 100 && <em className="bk-over">한 번에 100건까지입니다 — {n - 100}건을 풀어 주세요.</em>}
          <span>상태는 <b>미리보기</b>로 바뀌는 것 · 막히는 것을 먼저 보여 주고, 되는 것만 바꿉니다.</span>
        </p>

        <form action={action} id="bulk" className="bk-form" ref={formRef}>
      <ProjectField />
          <select
            name="field" value={field}
            onChange={(e) => setField(e.target.value)}
            suppressHydrationWarning
          >
            <option value="assignee">담당자</option>
            <option value="round">차수</option>
            <option value="priority">우선순위</option>
            <option value="platform">플랫폼</option>
            <option value="status">상태</option>
          </select>

          {field === "status" ? (
            <select name="statusId" value={statusId} onChange={(e) => setStatusId(e.target.value)} required suppressHydrationWarning>
              <option value="" disabled>— 어느 상태로</option>
              {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : field === "platform" ? (
            <fieldset className="bk-plats">
              {platforms.map((p) => (
                <label key={p.code}>
                  <input type="checkbox" name="platform" value={p.code} suppressHydrationWarning />
                  {p.name}
                </label>
              ))}
            </fieldset>
          ) : (
            /* ★ 첫 항목을 '고르세요' 로 둔다.
               담당자에 '— 담당자 없음' 이 기본으로 걸려 있으면, 아무것도 안 고르고
               누른 사람이 12건의 담당자를 통째로 지운다. 비우는 건 일부러 골라야 한다. */
            <select name="value" defaultValue="" required suppressHydrationWarning>
              <option value="" disabled>— 고르세요</option>
              {opts.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
              {field === "assignee" && <option value="__none">담당자 없음으로 비우기</option>}
              {field === "round" && <option value="__none">미분류로 되돌리기</option>}
            </select>
          )}

          {field !== "status" ? (
            <button type="submit" className="btn-primary sm" disabled={pending || n === 0}>
              {pending ? "바꾸는 중…" : n > 0 ? `${n}건 바꾸기` : "바꾸기"}
            </button>
          ) : !plan || plan.error ? (
            <button type="button" className="btn-primary sm" disabled={planning || n === 0 || !statusId} onClick={preview}>
              {planning ? "살펴보는 중…" : "미리보기"}
            </button>
          ) : (
            /* ★ 미리보기 — 바뀌는 것 · 막히는 것 · 받아야 할 칸 (U-18) */
            <div className="bk-plan" data-testid="bulk-plan">
              <p className="bk-plan-h">
                <b>{plan.movable!.length}건</b> 이 <b>{plan.to!.name}</b> 로 바뀝니다
                {plan.same!.length > 0 && <> · {plan.same!.length}건은 이미 {plan.to!.name}</>}
                {plan.blocked!.length > 0 && <> · <b>{plan.blocked!.length}건은 못 바뀝니다</b></>}
              </p>
              {plan.blocked!.length > 0 && <BlockedList rows={plan.blocked!} />}
              {plan.movable!.length > 0 && (
                <>
                  {plan.needs!.closeReason && (
                    <label className="bk-f">
                      <span>종결 사유</span>
                      <select name="closeReason" value={reason} onChange={(e) => setReason(e.target.value as CloseReason)}>
                        {CLOSE_REASONS.filter((r) => r !== "DUPLICATE").map((r) => <option key={r} value={r}>{CLOSE_REASON_LABEL[r]}</option>)}
                      </select>
                      <em>‘중복’ 은 원본이 이슈마다 달라 한 건씩 닫습니다</em>
                    </label>
                  )}
                  {plan.needs!.fixedVersion && (
                    <label className="bk-f">
                      <span>반영 버전 <em>아직 없는 이슈에 적습니다</em></span>
                      <input name="fixedVersion" required maxLength={50} placeholder="예: v1.2.0" autoComplete="off" />
                    </label>
                  )}
                  <label className="bk-f">
                    <span>{plan.needs!.note ?? (needNote ? "사유" : "메모 (선택)")} <em>바뀌는 이슈 전부에 같이 남습니다</em></span>
                    {/* `@` 로 부르면 사람마다 한 통 — 누르면 바뀐 N건 (D-136-2) */}
                    <MentionNote name="note" people={members.map((m) => m.name)} rows={3} required={needNote} autoFocus={!plan.needs!.fixedVersion} />
                  </label>
                  <span className="bk-plan-btns">
                    <button type="button" className="btn-ghost sm" onClick={() => setPlan(null)}>다시 고르기</button>
                    <button type="submit" formAction={sAction} className="btn-primary sm" disabled={sPending}>
                      {sPending ? "바꾸는 중…" : `${plan.movable!.length}건 바꾸기`}
                    </button>
                  </span>
                </>
              )}
            </div>
          )}
        </form>

        {state.error && <p className="login-error sm">{state.error}</p>}
        {state.done && <p className="bk-done">{state.done}</p>}
        {plan?.error && <p className="login-error sm">{plan.error}</p>}
        {sState.error && <p className="login-error sm">{sState.error}</p>}
        {sState.done && <p className="bk-done">{sState.done}</p>}
        {sState.blocked && sState.blocked.length > 0 && <BlockedList rows={sState.blocked} />}

        <p className="bk-note">
          바뀐 건마다 <b>변경 이력</b>이 남고, 구독자에게는 <b>묶어서 한 통</b>만 갑니다.
        </p>
      </div>
    </details>
  );
}

/** 막힌 번호와 이유 — 많으면 앞의 8건만 펼치고 나머지는 건수로 */
function BlockedList({ rows }: { rows: { seq: number; reason: string }[] }) {
  const shown = rows.slice(0, 8);
  return (
    <ul className="bk-blocked" data-testid="bulk-blocked">
      {shown.map((r) => <li key={r.seq}><b>#{r.seq}</b> {r.reason}</li>)}
      {rows.length > shown.length && <li>… 외 {rows.length - shown.length}건</li>}
    </ul>
  );
}
