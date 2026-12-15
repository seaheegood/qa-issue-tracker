"use client";

import { useState } from "react";

import { parseClipboardTable } from "@/lib/tsv";

type Result = { kind: "ok"; note?: string } | { kind: "warn"; message: string } | null;

/**
 * TC 붙여넣기.
 *
 * 회사 TC 양식에서 **Precondition · Description · Expected Result** 세 칸을 복사해
 * 여기에 붙이면 **Precondition · Test Action · 기대 결과 세 칸에 하나씩** 채워진다.
 *
 * ★ 정정 (2026-10-20 · 사용자 지시 · `N-18`) — 예전엔 앞의 둘을 `[사전조건]` · `[수행]` 머리말을 붙여
 *   **한 칸**(테스트 경로)에 넣었다. 등록 화면이 칸을 셋으로 나누면서 그대로 옮긴다.
 *
 * QA 동료 피드백(FB-001):
 *   "테스트 경로 = Precondition + Description, 기대값 = Expected Result 인데
 *    이게 거의 TC 복붙이다. 엑셀 로우를 복사해서 붙이면 알아서 들어갔으면 좋겠다."
 *
 * 지금은 세 칸만 받는다. 나머지 열(우선순위·기능ID)은 프로젝트마다 순서가 달라
 * 매핑 설정이 필요하고, 그건 다음 단계다.
 */
export function TcPaste({
  preRef,
  pathRef,
  expectedRef,
  onFilled,
}: {
  preRef: React.RefObject<HTMLTextAreaElement | null>;
  pathRef: React.RefObject<HTMLTextAreaElement | null>;
  expectedRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 세 칸을 채운 뒤 — 코드로 넣은 값은 `input` 이벤트가 안 나서, 중복 확인이 따로 들어야 한다 (`N-81`) */
  onFilled?: () => void;
}) {
  const [result, setResult] = useState<Result>(null);

  const apply = (text: string) => {
    const rows = parseClipboardTable(text);

    if (rows.length === 0) {
      setResult({ kind: "warn", message: "붙여넣은 내용이 비어 있습니다." });
      return;
    }

    const cells = rows[0].map((c) => c.trim());
    if (cells.length !== 3) {
      setResult({
        kind: "warn",
        message:
          `칸이 ${cells.length}개로 읽혔습니다. ` +
          `Precondition · Description · Expected Result 세 칸만 선택해서 복사해 주세요.`,   // 화면은 글자 그대로 — `**` 가 보였다 (C-65)
      });
      return;
    }

    const [pre, desc, expected] = cells;

    if (preRef.current) preRef.current.value = pre;
    if (pathRef.current) pathRef.current.value = desc;
    if (expectedRef.current) expectedRef.current.value = expected;
    onFilled?.();

    setResult({
      kind: "ok",
      note: rows.length > 1 ? `${rows.length}행 중 첫 행만 넣었습니다.` : undefined,
    });
  };

  return (
    <div className="tcpaste">
      <textarea
        rows={2}
        value=""
        readOnly
        placeholder="여기에 TC 세 칸(Precondition · Description · Expected Result)을 붙여넣으세요 (⌘V)"
        onPaste={(e) => {
          e.preventDefault();
          apply(e.clipboardData.getData("text/plain"));
        }}
        suppressHydrationWarning
      />
      {result?.kind === "ok" && (
        <p className="tc-ok">
          ✅ Precondition · Test Action · 기대 결과를 채웠습니다. 아래에서 고칠 수 있습니다.
          {result.note && <span> {result.note}</span>}
        </p>
      )}
      {result?.kind === "warn" && <p className="login-error sm">{result.message}</p>}
    </div>
  );
}
