import type { ReactNode } from "react";

/**
 * 검색어와 맞는 부분을 `<mark className="hl">` 로 감싼다 (2026-11-17 의견 · `I-99`).
 *
 * ★ 서버의 검색(`buildWhere` 의 `contains`)과 같은 뜻 — **글자 그대로**, 대소문자만 무시한다.
 *   단어를 쪼개거나 비슷한 말을 찾지 않는다. 화면이 강조한 곳 = 검색이 맞춘 곳이어야 한다.
 * ★ 문자열만 받는다. HTML 을 만들지 않으니 이스케이프 걱정이 없다.
 */
export function highlight(text: string, q: string | undefined | null): ReactNode {
  const needle = q?.trim();
  if (!needle || !text) return text;
  const hay = text.toLowerCase();
  const n = needle.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  for (let i = hay.indexOf(n); i !== -1; i = hay.indexOf(n, at)) {
    if (i > at) out.push(text.slice(at, i));
    out.push(<mark key={i} className="hl">{text.slice(i, i + n.length)}</mark>);
    at = i + n.length;
  }
  if (out.length === 0) return text;
  if (at < text.length) out.push(text.slice(at));
  return out;
}
