"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * 쪽을 넘겨도 **고른 것이 남는다** (2026-11-17 · 앱 의견 · `U-15` 정정 · `U-16`).
 *
 * ★ 줄 체크박스는 여전히 서버가 그린 평범한 `<input>` 이다(`U-02`). 여기서는 고른 번호를
 *   `sessionStorage` 에 적어 두고, **이 쪽에 없는 번호**는 숨은 `<input name="seq" form="bulk">` 로
 *   일괄 폼에 함께 싣는다 — 폼은 예전처럼 브라우저가 낸다.
 * ★ **필터 · 검색을 바꾸면 풀린다.** 안 보이는 이슈가 고른 채로 남아 있다가 바뀌는 사고를 막는다.
 *   쪽 · 쪽당 수 · 정렬 · 패널은 «같은 목록» 으로 본다 (서명에서 뺀다).
 * ★ 탭마다 따로다(`sessionStorage`). 일괄 편집이 끝나면 비운다(`it-sel-clear`).
 * ★ 바뀌면 `it-sel` 이벤트를 보낸다 — 고른 개수(`BulkBar`) · 전체 선택(`SelectAllCheck`)이 다시 센다.
 */
const NOT_FILTER = new Set(["page", "per", "peek", "history", "sort", "dir"]);
const storeKey = (projectKey: string) => `it-sel:${projectKey}`;

type Saved = { sig: string; seqs: number[] };

export function SelectionMemo({ projectKey }: { projectKey: string }) {
  const sp = useSearchParams();
  const sig = Array.from(sp.entries())
    .filter(([k]) => !NOT_FILTER.has(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`).join("&");
  const [off, setOff] = useState<number[]>([]);
  const [tick, setTick] = useState(0);

  // ⚠️ 숨은 칸이 **그려진 뒤에** 알린다 — 상태를 바꾼 그 자리에서 보내면 세는 쪽이 옛 DOM 을 센다
  useEffect(() => { document.dispatchEvent(new Event("it-sel")); }, [off, tick]);

  useEffect(() => {
    let saved: Saved | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(storeKey(projectKey)) ?? "null"); } catch { /* 없으면 빈 것 */ }
    const set = new Set<number>(saved && saved.sig === sig ? saved.seqs : []);
    const rows = () => Array.from(document.querySelectorAll<HTMLInputElement>("input.row-check"));

    // 이 쪽에 그려진 줄 중 전에 골랐던 것을 다시 체크한다
    for (const c of rows()) if (set.has(Number(c.value))) c.checked = true;

    const refresh = () => {
      const here = new Set(rows().map((c) => Number(c.value)));
      setOff([...set].filter((n) => !here.has(n)).sort((a, b) => b - a));
      try { sessionStorage.setItem(storeKey(projectKey), JSON.stringify({ sig, seqs: [...set] })); } catch { /* 적지 못하면 이 쪽만 */ }
      setTick((t) => t + 1);
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement | null;
      if (!t?.matches?.("input.row-check")) return;
      const n = Number(t.value);
      if (t.checked) set.add(n); else set.delete(n);
      refresh();
    };
    const onClear = () => {
      set.clear();
      for (const c of rows()) c.checked = false;
      refresh();
    };
    refresh();
    document.addEventListener("change", onChange);
    window.addEventListener("it-sel-clear", onClear);
    return () => {
      document.removeEventListener("change", onChange);
      window.removeEventListener("it-sel-clear", onClear);
    };
  }, [sp, sig, projectKey]);

  return (
    <>
      {off.map((n) => (
        <input key={n} type="hidden" name="seq" value={n} form="bulk" className="sel-off" />
      ))}
    </>
  );
}
