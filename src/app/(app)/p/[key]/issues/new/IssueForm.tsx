"use client";

import Link from "@/components/Link";
import { ProjectField } from "@/components/ProjectField";
import { useActionState, useEffect, useRef, useState } from "react";

import { FilePicker } from "@/components/FilePicker";
import { TcPaste } from "@/components/TcPaste";
import { byTeam } from "@/lib/ui";
import { ACTION_PLACEHOLDER, PRE_PLACEHOLDER } from "@/lib/test-steps";

import { createIssue, type NewIssueState } from "./actions";
import { DupBox, SimilarList, useDupCheck } from "./DupCheck";

type Opt = { code: string; name: string; color?: string };
type Member = { id: number; name: string; team: { name: string; color: string } | null };

export function IssueForm({
  priorities,
  environments,
  systems,
  rounds,
  platforms,
  members,
  screens,
  defaults,
  reporterName,
  projectKey,
  issuePrefix,
  panel,
}: {
  /** 사이드탭에서 열렸을 때 (N-01-8) — 취소는 패널 닫기 · 등록 뒤 목록의 그 이슈로 */
  panel?: { close: string; back: string };
  projectKey: string;
  /** 이슈번호 약자 — «비슷한 이슈» 의 번호를 목록과 같은 모양(`W-3`)으로 */
  issuePrefix: string | null;
  priorities: Opt[];
  environments: Opt[];
  systems: Opt[];
  rounds: Opt[];
  platforms: Opt[];
  members: Member[];
  screens: string[];
  defaults: {
    priority: string; environment: string; system: string; screen: string | null;
    round: string; foundVersion: string; platforms: string[];
    /** ★ 템플릿이 채우는 긴 글 셋. 직전값 채움에는 없던 것이다 */
    precondition: string; testPath: string; expected: string;
  };
  reporterName: string;
}) {
  const [state, action, pending] = useActionState<NewIssueState, FormData>(createIssue, {});

  /**
   * 화면에 채워 넣을 값.
   *
   * 서버가 오류와 함께 **적었던 값을 돌려주면** 그걸 쓰고, 아니면 직전값 기본 채움(N-02)을 쓴다.
   * React 19 는 `<form action={서버액션}>
      <ProjectField />` 이 끝나면 폼을 비우기 때문에,
   * 이게 없으면 필수값에 걸릴 때마다 길게 적은 재현 경로를 다시 쳐야 한다.
   */
  const v = state.values;
  const init = {
    title: v?.title ?? "",
    content: v?.content ?? "",
    precondition: v?.precondition ?? defaults.precondition,
    testPath: v?.testPath ?? defaults.testPath,
    expected: v?.expected ?? defaults.expected,
    foundVersion: v?.foundVersion ?? defaults.foundVersion,
    screen: v?.screen ?? defaults.screen ?? "",
    externalRef: v?.externalRef ?? "",
    repro: v?.repro ?? "",
    round: v ? v.round : defaults.round,
    priority: v?.priority || defaults.priority,
    environment: v?.environment || defaults.environment,
    system: v?.system || defaults.system,
    assignee: v?.assignee ?? "",
    platforms: v?.platforms ?? defaults.platforms,
  };

  // 오류가 올 때마다 값을 다시 심어야 하므로 폼을 새로 마운트한다.
  const formKey = state.error ? `e${state.error}` : "new";
  const formRef = useRef<HTMLFormElement>(null);
  const preRef = useRef<HTMLTextAreaElement>(null);
  const pathRef = useRef<HTMLTextAreaElement>(null);
  const expectedRef = useRef<HTMLTextAreaElement>(null);

  // ★ 중복 확인 (2026-10-29 · FB-014 · `N-81`~`N-83`) — 알리기만 한다. 막는 건 서버다
  const dup = useDupCheck(formRef, projectKey);
  // 서버가 방금 «중복이라 거절» 했나 — 그 뒤로 무엇이든 고치기 시작하면 «누르기 전 경고» 문구로 돌아간다.
  // ★ 결과(`state`) 하나마다 «고쳤나» 를 기억한다 — 효과 안에서 setState 를 부르지 않으려고
  const [editedFor, setEditedFor] = useState<NewIssueState | null>(null);
  const rejected = !!state.dup && editedFor !== state;
  const { run } = dup;
  useEffect(() => {
    // 거절돼 값이 다시 심겼으면 그 값으로 바로 한 번 찾는다 — 노란 박스가 비지 않게
    if (state.values) run();
  }, [state, run]);
  const hit = dup.result.exact ?? (rejected ? state.dup ?? null : null);

  // ⌘Enter / Ctrl+Enter 로 등록. 엑셀은 Enter 한 번이면 다음 줄로 넘어간다 —
  // 마우스로 버튼을 찾아 누르게 하면 그만큼 느려진다 (P-3).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      key={formKey} ref={formRef} action={action} className="newissue"
      onInput={(e) => { setEditedFor(state); dup.onInput(e); }}
    >
      <ProjectField />
      {/* 사이드탭에서 등록하면 목록의 그 이슈 패널로 돌아간다 (N-01-8) */}
      {panel && <input type="hidden" name="back" value={panel.back} />}

      {/* ★★ **차례 (2026-10-20 · 사용자 지시 · N-01-5)** — 지라 등록 틀과 같은 순서로 위에서 아래로 읽힌다.
          이슈타이틀 → 테스트 환경 · 플랫폼 → 우선순위 · 재현율 → Precondition → Test Action → 문제 현상 → 기대 결과
          → 그 밖의 선택 칸(차수 · 검출 버전 · 시스템 · 담당자 · 화면 · QAI · 첨부).
          ★ 필수는 위에 몰리고 선택은 아래로 — 위에서부터 채우다 «선택» 이 나오면 거기서 등록해도 된다 (P-3). */}

      {/* ★ **맨 위가 제목이다** (2026-09-16 · N-01 개정). 목록·알림·엑셀·지라 제목이 전부 이 한 줄이다.
          `<input>` 인 이유 — 여러 줄을 허용하면 그 순간 제목이 아니라 본문이 된다. */}
      <label className="field">
        <span>이슈타이틀 <b className="req">필수</b></span>
        <input
          name="title" type="text" required maxLength={200} autoFocus
          defaultValue={init.title}
          placeholder="한 줄로 — 목록과 지라 제목이 이 줄입니다"
          suppressHydrationWarning
        />
      </label>

      {/* ★ 비슷한 이슈 — 제목 바로 아래 (`N-81`) */}
      <SimilarList items={dup.result.items} exact={dup.result.exact} projectKey={projectKey} prefix={issuePrefix} />

      {/* 테스트 환경 · 플랫폼 — 지라 «1. 테스트 환경» 에 같이 적히는 둘 */}
      <div className="ni-pair">
        <label className="field">
          <span>테스트 환경 <b className="req">필수</b></span>
          <select name="environment" defaultValue={init.environment} suppressHydrationWarning>
            {environments.map((e) => (
              <option key={e.code} value={e.code}>{e.name}</option>
            ))}
          </select>
        </label>

        {/* 플랫폼은 여러 개를 고를 수 있다. 같은 현상이 둘에서 나면 이슈를 쪼개지 말고 둘 다 체크한다 */}
        <fieldset className="field platset">
          <legend>플랫폼 <b className="req">최소 1개</b> <em>재현된 것만</em></legend>
          <div className="platrow">
            {platforms.map((pf) => (
              <label key={pf.code} className="platbox">
                <input
                  type="checkbox"
                  name="platform"
                  value={pf.code}
                  defaultChecked={init.platforms.includes(pf.code)}
                  suppressHydrationWarning
                />
                <span>{pf.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="ni-pair">
        <label className="field">
          <span>우선순위 <b className="req">필수</b></span>
          <select name="priority" defaultValue={init.priority} suppressHydrationWarning>
            {priorities.map((p) => (
              <option key={p.code} value={p.code}>{p.name}</option>
            ))}
          </select>
        </label>

        {/* ★ 재현율 = 지라의 «발생빈도» — 우선순위 **바로 옆**이다 (FB-008). 둘 다 "얼마나 급하게 봐야 하나" 를 정한다.
            ★ 기본값을 두지 않는다. 100 이 미리 적혀 있으면 **안 적고 넘긴 것**과
              **정말 항상 재현되는 것**이 같은 값이 되어 이 칸으로 아무것도 못 거른다 (U-05). */}
        <label className="field">
          <span>재현율(%) <b className="req">필수</b> <em>지라의 발생빈도</em></span>
          <span className="pct-in">
            <input
              name="repro" type="number" inputMode="numeric" min={1} max={100} step={1} required
              defaultValue={init.repro} placeholder="예: 100" suppressHydrationWarning
            />
            <span aria-hidden>%</span>
          </span>
        </label>
      </div>

      {/* ★ TC 세 칸 → 아래 세 칸에 **하나씩** (2026-10-20 · N-18 정정). 예전엔 앞의 둘을 머리말을 붙여 한 칸에 넣었다 */}
      <div className="field">
        <span>
          TC 붙여넣기 <em>Precondition · Test Action · 기대 결과가 한 번에 채워집니다</em>
        </span>
        <TcPaste preRef={preRef} pathRef={pathRef} expectedRef={expectedRef} onFilled={dup.schedule} />
      </div>

      <label className="field">
        <span>Precondition <em>선택 — 사전 조건이 없으면 비워 두세요</em></span>
        <textarea ref={preRef} name="precondition" rows={3} defaultValue={init.precondition} placeholder={PRE_PLACEHOLDER} suppressHydrationWarning />
      </label>

      <label className="field">
        <span>Test Action <b className="req">필수</b></span>
        <textarea ref={pathRef} name="testPath" rows={4} required defaultValue={init.testPath} placeholder={ACTION_PLACEHOLDER} suppressHydrationWarning />
      </label>

      <label className="field">
        <span>문제 현상 <b className="req">필수</b></span>
        <textarea
          name="content"
          defaultValue={init.content}
          rows={4}
          required
          placeholder="무엇이 잘못됐는지 — 예: [마스킹 해제] 버튼 미노출"
          suppressHydrationWarning
        />
      </label>

      <label className="field">
        <span>기대 결과 <b className="req">필수</b></span>
        <textarea ref={expectedRef} name="expected" rows={3} required defaultValue={init.expected} placeholder="원래 어떻게 동작해야 하는지 — 예: [마스킹 해제] 버튼 노출" suppressHydrationWarning />
      </label>

      {/* ── 여기부터 선택 ── */}
      <div className="ni-grid ni-optional">
        <label className="field">
          {/* ★ 차수 · 검출 버전은 **선택** (2026-10-20 · 사용자 지시 · N-01-6) */}
          <span>차수 <em>선택</em></span>
          <select name="round" defaultValue={init.round} suppressHydrationWarning>
            <option value="">— 없음</option>
            {rounds.map((r) => (
              <option key={r.code} value={r.code}>{r.name}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>검출 버전 <em>선택</em></span>
          <input
            name="foundVersion"
            defaultValue={init.foundVersion}
            placeholder="예: v0.7"
            autoComplete="off"
            maxLength={50}
            suppressHydrationWarning
          />
        </label>

        <label className="field">
          <span>시스템 <em>선택</em></span>
          {/* ★ 제어 컴포넌트로 만들지 **않는다** — React 19 의 폼 자동 리셋에 물리는 걸 피한다 (C-24 · FB-003) */}
          <select name="system" defaultValue={init.system} suppressHydrationWarning>
            <option value="">— 없음</option>
            {systems.map((s) => (
              <option key={s.code} value={s.code}>{s.name}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>담당자 <em>선택</em></span>
          <select name="assignee" defaultValue={init.assignee} suppressHydrationWarning>
            <option value="">미지정</option>
            {/* ★ 팀으로 묶는다 — 후보가 **활성 사용자 전원**이 됐다 (2026-09-11) */}
            {byTeam(members).map((g) => (
              <optgroup key={g.team} label={g.team}>
                {g.people.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      <label className="field">
        <span>
          이슈 발생 화면 <em>선택 — 이미 쓰인 이름이 있으면 골라 주세요. 표기가 갈리면 나중에 묶을 수 없습니다</em>
        </span>
        <input
          name="screen"
          list="screen-options"
          defaultValue={init.screen}
          placeholder="예: 상품 목록"
          autoComplete="off"
          suppressHydrationWarning
        />
        <datalist id="screen-options">
          {screens.map((s) => <option key={s} value={s} />)}
        </datalist>
      </label>

      <label className="field ni-half">
        <span>QAI # <em>선택</em></span>
        <input name="externalRef" defaultValue={init.externalRef} placeholder="#2735" autoComplete="off" suppressHydrationWarning />
      </label>

      <div className="field">
        <span>첨부 <em>선택</em></span>
        <FilePicker scopeRef={formRef} primary />
      </div>

      {/* ★ 네 칸이 같은 이슈 — 등록 버튼 바로 위 (`N-79`·`N-83`). 서버 거절이면 같은 상자가 «등록하지 않았습니다» 로 */}
      {hit && <DupBox hit={hit} projectKey={projectKey} prefix={issuePrefix} rejected={rejected} />}
      {state.error && !state.dup && <p className="login-error">{state.error}</p>}

      <div className="ni-foot">
        <p className="ni-auto">
          작성자 <b>{reporterName}</b> · 발생일 <b>오늘</b> · 상태 <b>Open</b>
          <br />
          <span>이 셋은 자동으로 기록됩니다. 입력할 필요가 없습니다.</span>
        </p>
        <div className="ni-btns">
          <Link href={panel?.close ?? `/p/${projectKey}/issues`} className="btn-ghost" scroll={!panel}>취소</Link>
          <button type="submit" className="btn-primary" disabled={pending}>
            {pending ? "등록 중…" : "등록"}
            <kbd>⌘↵</kbd>
          </button>
        </div>
      </div>
    </form>
  );
}
