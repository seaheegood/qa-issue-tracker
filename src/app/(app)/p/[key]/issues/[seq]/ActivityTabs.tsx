"use client";

import { useState } from "react";

type Filter = "all" | "c" | "s";

/**
 * 활동의 `전체 · 코멘트 · 상태 변경` (2026-11-27 · `D-135`).
 *
 * ★ 거르는 건 **화면 안에서만** — 목록은 서버가 다 그려 보내고 여기서는 `data-filter` 만 바꾼다.
 *   CSS 가 고르지 않은 종류를 숨긴다. 서버를 다시 부르지 않으니 즉시 바뀌고,
 *   코멘트를 달아 화면이 새로 그려져도 고른 탭이 그대로 남는다.
 * ★ 숫자는 그 종류의 건수 — 코멘트는 답글까지 센다(예전 머리말 «코멘트 N건» 과 같은 셈).
 */
export function ActivityTabs({ counts, form, children }: {
  counts: { c: number; s: number };
  form: React.ReactNode;
  children: React.ReactNode;
}) {
  const [f, setF] = useState<Filter>("all");
  const tabs: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "전체", n: counts.c + counts.s },
    { key: "c", label: "코멘트", n: counts.c },
    { key: "s", label: "상태 변경", n: counts.s },
  ];
  const empty = f === "all" ? counts.c + counts.s === 0 : counts[f] === 0;

  return (
    <div className="act" data-filter={f}>
      <div className="act-tabs" role="tablist" aria-label="활동 거르기">
        {tabs.map((t) => (
          <button
            key={t.key} type="button" role="tab" aria-selected={f === t.key}
            className={f === t.key ? "on" : undefined}
            onClick={() => setF(t.key)}
          >
            {t.label} <span className="n">{t.n}</span>
          </button>
        ))}
      </div>
      {/* 상태 변경만 볼 때는 코멘트 입력칸이 어색하다 — 숨긴다(지운 것은 아니라 쓰던 글은 남는다) */}
      <div className="act-form" hidden={f === "s"}>{form}</div>
      {empty && (
        <div className="prose none">
          {f === "s" ? "아직 상태 변경이 없습니다." : f === "c" ? "아직 코멘트가 없습니다. 첫 코멘트를 남겨보세요." : "아직 활동이 없습니다. 첫 코멘트를 남겨보세요."}
        </div>
      )}
      {children}
    </div>
  );
}
