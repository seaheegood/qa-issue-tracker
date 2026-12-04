/**
 * 알림 **종류 탭** — 알림 화면 · 벨 창 · MCP 가 같이 쓰는 한 벌 (2026-11-23 · 앱 의견 · `M-101`).
 *
 * ★ 클라이언트(벨 창)도 읽으므로 서버 전용 코드(prisma)를 넣지 않는다.
 * ★ «상태 변경» 탭은 `STATUS` + `CLOSED` 다 — 종결도 상태가 바뀐 것이라, 따로 두면 «상태 변경» 탭에서 종결이 빠져 보인다.
 */
export type NotifKind = "STATUS" | "CLOSED" | "COMMENT" | "ASSIGNED" | "MENTION";

export const KIND_LABEL: Record<NotifKind, string> = {
  STATUS: "상태 변경",
  CLOSED: "종결",
  COMMENT: "코멘트",
  ASSIGNED: "담당 배정",
  MENTION: "멘션",
};

export const NOTIF_TABS: { key: string; label: string; kinds: NotifKind[] | null }[] = [
  { key: "all", label: "전체", kinds: null },
  { key: "mention", label: "멘션", kinds: ["MENTION"] },
  { key: "status", label: "상태 변경", kinds: ["STATUS", "CLOSED"] },
  { key: "comment", label: "코멘트", kinds: ["COMMENT"] },
  { key: "assigned", label: "담당 배정", kinds: ["ASSIGNED"] },
];

/** 주소의 `kind` 값 → 알려진 탭 키(모르는 값은 `all`) */
export function notifTab(key: string | null | undefined) {
  return NOTIF_TABS.find((t) => t.key === key) ?? NOTIF_TABS[0];
}
