import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * **미리 불러오기(prefetch)를 끈 `<Link>`** — 앱의 모든 링크는 이걸 쓴다 (2026-10-16 · C-67).
 *
 * ★ 왜. Next 는 프로덕션에서 **화면에 보이는 링크마다** 그 페이지를 미리 서버에 그려 둔다.
 *   우리 화면은 전부 동적이라 링크 하나 = 사이드바까지 다시 그리기 = DB 쿼리 10여 개다.
 *   이슈 목록 한 번 열면 줄 21개 + 사이드바 링크 = **서버 요청 38개**가 한꺼번에 나갔고,
 *   7명이 동시에 들어오면 수천 개 쿼리가 몰려 **DB 연결(10개)이 바닥나 전원 10초씩 멈췄다**
 *   (2026-10-16 7명 동시 사용 시험 · 7명 로그인 0/7 성공).
 *   ⚠️ 개발 서버(`npm run dev`)는 미리 불러오기를 안 해서 **개발 중에는 절대 안 보인다.**
 *
 * ★ 대신 누를 때 한 번 그린다 — 한 화면 서버 그리기는 50~200ms 라 체감 차이가 거의 없다.
 *   꼭 미리 불러와야 하는 링크가 생기면 그 자리에서만 `prefetch` 를 넘긴다.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
