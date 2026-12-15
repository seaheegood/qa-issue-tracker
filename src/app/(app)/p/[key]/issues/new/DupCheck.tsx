"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { issueNo } from "@/lib/ui";

/**
 * 등록 화면의 중복 확인 — «비슷한 이슈»(노란 박스)와 «이미 있는 이슈»(빨간 박스)
 * (2026-10-29 · FB-014 · `N-81`~`N-83` · `docs/29` v2 목업 1·2·3).
 *
 * ★ **화면은 알리기만 한다.** 등록 버튼을 막지 않는다 — 막는 건 서버(`createIssue`)다.
 *   화면에서 막으면 JS 를 끈 브라우저 · 동시에 누른 두 사람이 그대로 통과한다 (`N-80`).
 * ★ **등록을 기다리게 하지 않는다.** 찾기는 옆에서 따로 돈다 — 응답이 늦어도 등록은 지금처럼 된다 (`P-3`).
 */

export type Hit = { seq: number; title: string; status: string; closed: boolean };
type Item = Hit & { score: number };
type Result = { items: Item[]; exact: Hit | null };

/** 입력이 멈춘 뒤 이만큼 기다렸다 찾는다 — 한 글자마다 부르지 않게 */
const DEBOUNCE_MS = 400;
/** 이 네 칸이 바뀔 때만 다시 찾는다 (`src/lib/dup-key.ts` 의 네 칸) */
const WATCHED = new Set(["title", "precondition", "testPath", "expected"]);

export function useDupCheck(formRef: React.RefObject<HTMLFormElement | null>, projectKey: string) {
  const [result, setResult] = useState<Result>({ items: [], exact: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<AbortController | null>(null);

  const run = useCallback(async () => {
    const form = formRef.current;
    if (!form) return;
    const get = (n: string) => String(new FormData(form).get(n) ?? "");
    const title = get("title");
    if (title.trim().length < 2) {
      setResult({ items: [], exact: null });
      return;
    }
    // 앞의 요청이 늦게 도착해 새 결과를 덮지 않게 — 새로 부르면 앞의 것은 버린다
    inflight.current?.abort();
    const ctl = new AbortController();
    inflight.current = ctl;
    try {
      const res = await fetch("/api/issues/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p: projectKey, title,
          precondition: get("precondition"), testPath: get("testPath"), expected: get("expected"),
        }),
        signal: ctl.signal,
      });
      if (!res.ok) return;   // 찾기가 실패해도 등록은 된다 — 조용히 넘긴다
      setResult((await res.json()) as Result);
    } catch {
      /* 끊김 · 취소 — 등록과 무관하다 */
    }
  }, [formRef, projectKey]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(run, DEBOUNCE_MS);
  }, [run]);

  /** 폼의 `onInput` — 네 칸에서 온 입력만 */
  const onInput = useCallback((e: React.FormEvent<HTMLFormElement>) => {
    const name = (e.target as HTMLInputElement).name;
    if (WATCHED.has(name)) schedule();
  }, [schedule]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    inflight.current?.abort();
  }, []);

  return { result, onInput, schedule, run };
}

/** 주소는 프로젝트 키(`/p/WEB/issues/3`), 보이는 번호는 약자(`W-3` · `issueNo`) — 목록 · 상세와 같다 */
const href = (projectKey: string, seq: number) => `/p/${projectKey}/issues/${seq}`;

/** 노란 박스 — 제목 바로 아래 (`N-81`) */
export function SimilarList({ items, exact, projectKey, prefix }: {
  items: Item[]; exact: Hit | null; projectKey: string; prefix: string | null;
}) {
  if (items.length === 0) return null;
  return (
    <section className="dupsim" aria-live="polite" data-testid="similar">
      <header>
        <b>⚠ 비슷한 이슈 {items.length}건</b>
        <span>등록은 막지 않습니다 · 누르면 새 탭</span>
      </header>
      <ul>
        {items.map((i) => (
          <li key={i.seq}>
            {/* ★ 새 탭 — 같은 탭에서 열면 쓰던 폼이 날아간다 (`N-82`) */}
            <a href={href(projectKey, i.seq)} target="_blank" rel="noopener">
              <code>{issueNo(prefix, i.seq)}</code>
              <span className="dupsim-t">{i.title}</span>
              {exact?.seq === i.seq && <span className="dupsim-exact">완전 일치</span>}
              <span className={i.closed ? "dupsim-st closed" : "dupsim-st"}>{i.status}</span>
              <span className="dupsim-pct">{Math.round(i.score * 100)}%</span>
              <span aria-hidden>↗</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 빨간 박스 — 등록 버튼 바로 위 (`N-79`·`N-83`).
 *
 * 두 때가 있다 — 문구만 다르다.
 *   - `rejected`: 서버가 **방금 거절했다** (등록을 눌렀다)
 *   - 아니면: 누르기 **전에** 네 칸이 같은 이슈를 찾았다 — *"등록하면 거절됩니다"* (1차 경고)
 */
export function DupBox({ hit, projectKey, prefix, rejected }: {
  hit: Hit; projectKey: string; prefix: string | null; rejected: boolean;
}) {
  const ref = issueNo(prefix, hit.seq);
  return (
    <section className="dupbox" role="alert" data-testid="dupbox">
      <b>
        ⛔ {rejected ? "등록하지 않았습니다" : "이미 등록된 이슈입니다 — 등록하면 거절됩니다"}
        {hit.closed && " · 닫힌 이슈와 같습니다"}
      </b>
      {/* ⚠️ 번호 뒤에 조사를 붙이지 않는다 (`D-55-1`) */}
      <p>
        이슈타이틀 · Precondition · Test Action · 기대 결과가 모두 같은 이슈: <code>{ref}</code> ({hit.status})
        {hit.closed && <><br />다시 생긴 문제라면 새로 올리지 말고 원본을 Reopen 하세요.</>}
      </p>
      <a href={href(projectKey, hit.seq)} target="_blank" rel="noopener">{ref} 열기 ↗</a>
    </section>
  );
}
