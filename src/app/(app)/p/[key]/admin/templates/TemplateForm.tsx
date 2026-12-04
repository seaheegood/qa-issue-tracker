"use client";

import { useState } from "react";

import { AdminSection } from "@/components/admin/AdminSection";
import { RowMenu } from "@/components/admin/RowMenu";
import { ProjectField } from "@/components/ProjectField";
import { toast } from "@/components/Toast";

import { saveTemplate, toggleTemplate } from "../actions";
import { DeleteButton } from "../DeleteButton";

/**
 * 이슈 템플릿 (2026-12-03 다시 짬 · 사용자 지시 · 목업 `templates.html` · `A-119-2`).
 *
 * ★ **목록은 한 줄씩** — 이름 · 미리 채워질 값(칩) · Test Action 첫 줄 · 사용 스위치 · ⋯.
 *   예전엔 템플릿마다 긴 폼이 통째로 펼쳐져 있어 둘만 돼도 화면이 끝없이 길었다.
 * ★ **누르면 그 자리에서 편집기** — 왼쪽 글 칸(Precondition · Test Action · 기대 결과), 오른쪽 값.
 *   [+ 템플릿 추가] 도 같은 편집기가 맨 위에 열린다.
 * ★ 칸을 따로 저장하지 않는다 — 한 번에 저장(«이름만 바뀐 중간 상태» 를 만들지 않는다).
 */
type Opt = { id: number; name: string };
type Masters = { rounds: Opt[]; priorities: Opt[]; environments: Opt[]; systems: Opt[]; platforms: { code: string; name: string }[] };
export type Tpl = {
  id: number; name: string; precondition: string | null; testPath: string | null; expected: string | null;
  foundVersion: string | null; screenName: string | null;
  roundId: number | null; priorityId: number | null; environmentId: number | null; systemId: number | null;
  platformCodes: unknown; isActive: boolean;
};

function Pick({ label, name, opts, cur }: { label: string; name: string; opts: Opt[]; cur: number | null }) {
  return (
    <label className="te-row">
      <span>{label}</span>
      <select name={name} defaultValue={cur ?? ""} suppressHydrationWarning>
        <option value="">— 안 채움</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

function Editor({ t, masters, close }: { t: Tpl | null; masters: Masters; close: () => void }) {
  const picked = (t?.platformCodes as string[] | null) ?? [];
  const [plats, setPlats] = useState<string[]>(picked);
  return (
    <form className="tpl-card te" action={async (fd) => { await saveTemplate(fd); toast(t ? "템플릿을 저장했습니다" : "템플릿을 만들었습니다"); close(); }}>
      <ProjectField />
      {t && <input type="hidden" name="id" value={t.id} />}
      {plats.map((c) => <input key={c} type="hidden" name="platform" value={c} />)}
      <div className="te-head">
        <input name="name" defaultValue={t?.name ?? ""} required maxLength={60} placeholder="템플릿 이름 (예: 콘솔 2차 회귀)"
          aria-label="이름" autoFocus={!t} suppressHydrationWarning />
        <span>고를 때 보이는 이름</span>
      </div>
      <div className="te-body">
        <div className="te-left">
          <label>
            <span>Precondition</span>
            <textarea name="precondition" rows={2} defaultValue={t?.precondition ?? ""} placeholder={"1. 관리자 콘솔 로그인"} suppressHydrationWarning />
          </label>
          <label>
            <span>Test Action <b className="tpl-star">가장 큰 절감</b></span>
            <textarea name="testPath" rows={4} defaultValue={t?.testPath ?? ""} placeholder={"1. 관리자 콘솔 로그인\n2. \n3. "} suppressHydrationWarning />
          </label>
          <label>
            <span>기대 결과</span>
            <textarea name="expected" rows={2} defaultValue={t?.expected ?? ""} placeholder="자주 쓰는 형식이 있으면 (비워도 됩니다)" suppressHydrationWarning />
          </label>
        </div>
        <div className="te-right">
          <Pick label="시스템" name="systemId" opts={masters.systems} cur={t?.systemId ?? null} />
          <Pick label="차수" name="roundId" opts={masters.rounds} cur={t?.roundId ?? null} />
          <Pick label="우선순위" name="priorityId" opts={masters.priorities} cur={t?.priorityId ?? null} />
          <Pick label="환경" name="environmentId" opts={masters.environments} cur={t?.environmentId ?? null} />
          <div className="te-row te-plats">
            <span>플랫폼</span>
            <div role="group" aria-label="플랫폼">
              {masters.platforms.map((p) => {
                const on = plats.includes(p.code);
                return (
                  <button key={p.code} type="button" className={on ? "on" : undefined} aria-pressed={on}
                    onClick={() => setPlats(on ? plats.filter((x) => x !== p.code) : [...plats, p.code])}>{p.name}</button>
                );
              })}
            </div>
          </div>
          <label className="te-row">
            <span>검출 버전</span>
            <input name="foundVersion" defaultValue={t?.foundVersion ?? ""} maxLength={50} placeholder="예: v1.2.0" suppressHydrationWarning />
          </label>
          <label className="te-row">
            <span>화면</span>
            <input name="screenName" defaultValue={t?.screenName ?? ""} maxLength={255} placeholder="예: 상품 목록" suppressHydrationWarning />
          </label>
        </div>
      </div>
      <div className="te-foot">
        <span>비워 둔 칸은 직전에 등록한 값으로 채워집니다</span>
        <span className="adm-btns">
          <button type="button" className="btn-ghost" onClick={close}>취소</button>
          <button type="submit" className="btn-primary">{t ? "저장" : "만들기"}</button>
        </span>
      </div>
    </form>
  );
}

export function TemplateBoard({ templates, mastersOf, fresh }: {
  templates: Tpl[];
  /** 템플릿마다 고를 수 있는 것 — 켜진 것 + 그 템플릿이 이미 고른 값 (A-71) */
  mastersOf: Record<number, Masters>;
  /** 새 템플릿 — 켜진 것만 (A-70) */
  fresh: Masters;
}) {
  const [open, setOpen] = useState<number | "new" | null>(templates.length === 0 ? "new" : null);
  const close = () => setOpen(null);
  const nameOf = (opts: Opt[], id: number | null) => (id ? opts.find((o) => o.id === id)?.name : null);

  return (
    <AdminSection title="이슈 템플릿" count={templates.length}
      sub="등록 화면에서 고르면 적어 둔 칸이 미리 채워집니다 · 비워 둔 칸은 직전에 등록한 값으로"
      tools={open === "new"
        ? <button type="button" className="btn-ghost adm-add" onClick={close}>닫기</button>
        : <button type="button" className="btn-primary adm-add" onClick={() => setOpen("new")}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            템플릿 추가
          </button>}>
      {open === "new" && <div className="adm-addline tpl-new"><Editor t={null} masters={fresh} close={close} /></div>}
      {templates.length > 0 && (
        <div className="tpl-list">
          {templates.map((t) => {
            const m = mastersOf[t.id];
            if (open === t.id) return <Editor key={t.id} t={t} masters={m} close={close} />;
            const chips = [
              nameOf(m.systems, t.systemId), nameOf(m.rounds, t.roundId), nameOf(m.priorities, t.priorityId), nameOf(m.environments, t.environmentId),
              ...((t.platformCodes as string[] | null) ?? []).map((c) => m.platforms.find((p) => p.code === c)?.name ?? c),
            ].filter(Boolean) as string[];
            const first = (t.testPath ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2).join(" → ");
            return (
              <div key={t.id} className={`tpl-row${t.isActive ? "" : " off"}`}>
                <button type="button" className="tpl-open" onClick={() => setOpen(t.id)} title="눌러서 고치기">
                  <b>{t.name}</b>
                  {!t.isActive && <span className="tpl-off">안 씀</span>}
                  {chips.length > 0 && <span className="tpl-chips">{chips.map((c, i) => <span key={i}>{c}</span>)}</span>}
                  {first && <span className="tpl-first">Test Action · {first}</span>}
                </button>
                <form action={toggleTemplate}>
                  <ProjectField />
                  <input type="hidden" name="id" value={t.id} />
                  <button type="submit" className={`toggle${t.isActive ? " on" : ""}`} title={t.isActive ? "쓰지 않기" : "다시 쓰기"} aria-label={t.isActive ? "쓰지 않기" : "다시 쓰기"}>
                    <span className="knob" />
                  </button>
                </form>
                <RowMenu>
                  <button type="button" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setOpen(t.id); }}>고치기</button>
                  <DeleteButton kind="template" id={t.id} name={t.name} inMenu />
                </RowMenu>
              </div>
            );
          })}
        </div>
      )}
    </AdminSection>
  );
}
