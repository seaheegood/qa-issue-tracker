"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import Link from "@/components/Link";
import { navKeyBlocked } from "@/lib/key-guard";

/** ↑↓ 로 쪽을 넘긴 뒤 — 새 쪽이 그려지면 열린 줄을 화면 안으로 (모듈 변수라 다시 그려져도 남는다) */
let scrollPeekRow = false;

/**
 * 목록 문맥 — **보던 목록으로 돌아가기** · **이전/다음** (2026-11-17 · 앱 의견 · `I-100` · `D-131`).
 *
 * ★ 줄 링크는 언제나 `/p/{키}/issues/{번호}` 다(`I-74`). 목록의 필터 · 검색 · 정렬 · 쪽은
 *   주소에 싣지 않고 **목록이 `sessionStorage` 에 적어 둔다**(`ListMemo`). 상세는 그걸 읽는다.
 * ★ 탭마다 따로다(`sessionStorage`) — 두 탭에서 다른 필터를 보고 있어도 서로 안 섞인다.
 *   새 탭 · 공유 링크로 들어오면 적힌 게 없으니 기본 목록으로 간다.
 */
const memoKey = (projectKey: string) => `it-list:${projectKey}`;

/** 목록 화면에 둔다 — 지금 목록의 쿼리를 적는다(패널 `peek` · 이력 `history` 는 뺀다) */
export function ListMemo({ projectKey }: { projectKey: string }) {
  const sp = useSearchParams();
  useEffect(() => {
    const p = new URLSearchParams(sp.toString());
    p.delete("peek");
    p.delete("history");
    try { sessionStorage.setItem(memoKey(projectKey), p.toString()); } catch { /* 사생활 모드 등 — 없으면 기본 목록 */ }
  }, [sp, projectKey]);
  return null;
}

function readMemo(projectKey: string): string | null {
  try { return sessionStorage.getItem(memoKey(projectKey)); } catch { return null; }
}

type Pos = { prev: number | null; next: number | null; index: number | null; total: number | null };

/**
 * ‹ 이전 · 3 / 41 · 다음 › — 패널(서버가 주소를 준다)과 전체 화면(아래 `ListNav`)이 같은 모양.
 * ★ 화살표는 **SVG** 다 (2026-11-26 · 사용자 제보) — 글자 `‹ ›` 는 글꼴의 기준선을 따라 **아래로 치우쳐** 보였다.
 */
const Chevron = ({ dir }: { dir: "l" | "r" }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === "l" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
  </svg>
);

/**
 * ★★ **방향키로 넘긴다** (2026-12-01 · 사용자 지시 · `D-131-2`).
 *   ←→ = 이 ‹ › 와 같다(등록 순서) — 패널 · 전체 화면 모두.
 *   ↑↓ = **목록에서 위아래 줄**(화면에 보이는 정렬 그대로) — 사이드탭일 때만(`rows`). 쪽 끝이면 옆 쪽으로 넘어간다.
 * ★ 넘길 때는 **기록을 쌓지 않는다**(`replace`) — 스무 건을 넘겨 봐도 뒤로가기 한 번이면 패널을 열기 전으로.
 * ⚠️ 입력 중 · 드롭다운 · 메뉴 · 사유 창 · 수정 폼이 열려 있으면 안 넘긴다(`navKeyBlocked`).
 */
function useArrowKeys(prev: string | undefined, next: string | undefined, scroll: boolean, rows: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!scrollPeekRow) return;
    scrollPeekRow = false;
    document.querySelector(".rows > .row-wrap--peek")?.scrollIntoView({ block: "nearest" });
  }, [prev, next]);

  useEffect(() => {
    const go = (href: string) => router.replace(href, { scroll });
    const onKey = (e: KeyboardEvent) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      if (navKeyBlocked(e)) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const href = e.key === "ArrowLeft" ? prev : next;
        e.preventDefault();             // 끝이어도 막는다 — 가로 스크롤로 화면이 밀리지 않게
        if (href) go(href);
        return;
      }
      if (!rows) return;                // 전체 화면 상세는 ←→ 만 (사용자 결정)
      const list = document.querySelector<HTMLElement>(".rows");
      if (!list) return;
      e.preventDefault();               // 패널 · 목록이 화살표로 굴러가지 않게
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const wraps = Array.from(list.querySelectorAll<HTMLElement>(":scope > .row-wrap"));
      const cur = wraps.findIndex((w) => w.classList.contains("row-wrap--peek"));
      // 열린 이슈가 이 목록에 없으면(«목록 밖») ↓ 는 첫 줄, ↑ 는 끝 줄
      const target = cur === -1 ? wraps[dir > 0 ? 0 : wraps.length - 1] : wraps[cur + dir];
      if (target) {
        const seq = target.querySelector("a.row")?.getAttribute("href")?.split("/").pop();
        if (!seq) return;
        const sp = new URLSearchParams(window.location.search);
        sp.set("peek", seq);
        // 서버가 다시 그리기 전에 표시부터 옮긴다 — 꾹 누르고 있어도 어디쯤인지 보인다
        wraps[cur]?.classList.remove("row-wrap--peek");
        target.classList.add("row-wrap--peek");
        target.scrollIntoView({ block: "nearest" });
        go(`${window.location.pathname}?${sp}`);
        return;
      }
      // 쪽 끝 — 옆 쪽의 첫 줄(↓) · 끝 줄(↑). 주소는 서버가 미리 적어 둔다(`data-edge-*`)
      const edge = dir > 0 ? list.dataset.edgeNext : list.dataset.edgePrev;
      if (edge) { scrollPeekRow = true; go(edge); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, scroll, rows, router]);
}

export function NavArrows({ prev, next, pos, scroll = true, rows = false }: {
  prev?: string; next?: string; pos?: string; scroll?: boolean;
  /** 사이드탭이면 ↑↓ 로 목록 줄도 넘긴다 */
  rows?: boolean;
}) {
  useArrowKeys(prev, next, scroll, rows);
  return (
    <span className="inav" aria-label="이전 · 다음 이슈">
      {prev
        ? <Link className="inav-b" href={prev} scroll={scroll} title="이전 이슈 (먼저 등록된 것) · ←" aria-label="이전 이슈"><Chevron dir="l" /></Link>
        : <span className="inav-b off" aria-hidden="true"><Chevron dir="l" /></span>}
      {pos && <span className="inav-pos">{pos}</span>}
      {next
        ? <Link className="inav-b" href={next} scroll={scroll} title="다음 이슈 (나중에 등록된 것) · →" aria-label="다음 이슈"><Chevron dir="r" /></Link>
        : <span className="inav-b off" aria-hidden="true"><Chevron dir="r" /></span>}
    </span>
  );
}

/** 전체 화면 상세의 머리 줄 — `← 이슈 목록` 과 이전/다음 */
export function ListNav({ projectKey, seq }: { projectKey: string; seq: number }) {
  const base = `/p/${projectKey}/issues`;
  const [list, setList] = useState<string | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);

  useEffect(() => {
    const q = readMemo(projectKey) ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소는 하이드레이션 뒤에만 읽는다 (서버 그림과 어긋나지 않게)
    setList(q);
    const ctl = new AbortController();
    fetch(`/api/issues/neighbors?${new URLSearchParams({ p: projectKey, seq: String(seq), list: q })}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Pos | null) => { if (j) setPos(j); })
      .catch(() => { /* 화살표만 안 나온다 */ });
    return () => ctl.abort();
  }, [projectKey, seq]);

  const at = (n: number | null) => (n ? `${base}/${n}` : undefined);
  return (
    <div className="dnav">
      <Link href={list ? `${base}?${list}` : base} className="backlink">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
        이슈 목록
      </Link>
      {pos && (
        <NavArrows prev={at(pos.prev)} next={at(pos.next)}
          pos={pos.index ? `${pos.index} / ${pos.total}` : undefined} />
      )}
    </div>
  );
}

