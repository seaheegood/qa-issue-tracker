"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { openNotification, readAllNotifications, toggleNotificationRead } from "@/app/(app)/notifications/actions";
import { NotifAllLink } from "@/components/NotifAllLink";
import { KIND_LABEL, NOTIF_TABS, type NotifKind } from "@/lib/notif-kinds";
import { Avatar, formatDateTime } from "@/lib/ui";
import { NotifEnvelope } from "@/components/NotifEnvelope";
import { NotifViewField } from "@/components/NotifViewField";

export type PanelRow = { id: number; kind: NotifKind; title: string; read: boolean; at: string; no: string; actor: string; color: string | null };

/**
 * 벨 창 안쪽 — 종류 탭 · 안 읽음만 · 이 탭 모두 읽음 · ✓/● (2026-11-23 · 사용자 지시 · `M-106`).
 *
 * ★ 벨은 레이아웃에 있어서 탭을 누를 때 **화면을 옮기면 안 된다** → 창이 `/api/notifications/list` 에서 받아 다시 그린다.
 *   처음 열 때는 서버가 그려 넘긴 «전체» 목록을 그대로 쓴다(빈 창이 깜빡이지 않게).
 * ★ 읽음을 바꾸면 `router.refresh()` — 벨 배지 숫자(서버가 그림)도 같이 맞춘다.
 */
export function NotifPanel({ initial, counts: initialCounts, fallbackKey }: {
  initial: PanelRow[];
  counts: Record<string, number>;
  fallbackKey?: string | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [rows, setRows] = useState(initial);
  const [counts, setCounts] = useState(initialCounts);
  const [busy, setBusy] = useState(false);

  /**
   * ★ 마지막에 부른 것만 화면에 넣는다 (2026-12-04 · `M-106-1`) — 창을 열자마자 탭을 누르면
   *   «전체» 요청과 «멘션» 요청이 같이 나가고, 늦게 온 «전체» 가 멘션 목록을 덮어썼다(탭은 멘션인데 줄은 전부).
   */
  const latest = useRef(0);
  const load = useCallback(async (t: string, u: boolean) => {
    const my = ++latest.current;
    setBusy(true);
    try {
      const q = new URLSearchParams();
      if (t !== "all") q.set("kind", t);
      if (u) q.set("unread", "1");
      const res = await fetch(`/api/notifications/list?${q}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (my !== latest.current) return;
        setRows(data.rows);
        setCounts(data.counts);
      }
    } finally {
      if (my === latest.current) setBusy(false);
    }
  }, []);

  /**
   * ★ 창을 **열 때마다** 지금 탭 그대로 다시 받는다 — 알림 화면에서 읽음을 바꾼 뒤 벨을 열면
   *   예전 상태가 그대로 보였다(처음 그림을 계속 들고 있어서). 고른 탭 · 안 읽음만은 유지한다.
   */
  const root = useRef<HTMLDivElement>(null);
  const state = useRef({ tab, unreadOnly });
  useEffect(() => { state.current = { tab, unreadOnly }; }, [tab, unreadOnly]);
  useEffect(() => {
    const det = root.current?.closest("details");
    if (!det) return;
    const onToggle = () => { if (det.open) void load(state.current.tab, state.current.unreadOnly); };
    det.addEventListener("toggle", onToggle);
    return () => det.removeEventListener("toggle", onToggle);
  }, [load]);

  const pick = (t: string, u: boolean) => { setTab(t); setUnreadOnly(u); void load(t, u); };
  const after = async () => { await load(tab, unreadOnly); router.refresh(); };
  const label = NOTIF_TABS.find((t) => t.key === tab)!.label;
  const inView = counts[tab] ?? 0;
  const q = new URLSearchParams();
  if (tab !== "all") q.set("kind", tab);
  if (unreadOnly) q.set("unread", "1");

  return (
    <div ref={root} className="dd-menu nb-menu" aria-busy={busy}>
      <div className="nb-head">
        <b>알림</b>
        <span className="nb-acts">
          {/* «전부 보기» 는 고른 탭 · 안 읽음만 그대로 알림 화면으로 */}
          <NotifAllLink fallbackKey={fallbackKey} query={q.toString()} />
        </span>
      </div>

      <div className="nb-tabs" role="tablist" aria-label="알림 종류">
        {NOTIF_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={t.key === tab}
            className={`nf-tab${t.key === tab ? " on" : ""}`} onClick={() => pick(t.key, unreadOnly)}>
            {t.label}
            <span className={`nf-tn${counts[t.key] ? "" : " z"}`}>{counts[t.key] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="nb-bar">
        <button type="button" className={`nf-sw${unreadOnly ? " on" : ""}`} role="switch" aria-checked={unreadOnly}
          onClick={() => pick(tab, !unreadOnly)}>
          안 읽음만
          <span className="nf-sw-tr"><span className="nf-sw-kn" /></span>
        </button>
        <span className="nf-sp" />
        <form action={async (fd) => { await readAllNotifications(fd); await after(); }}>
          <input type="hidden" name="kind" value={tab} />
          <button type="submit" className="btn-ghost sm" disabled={inView === 0}>
            {inView > 0 ? `${tab === "all" ? "" : `${label} `}${inView}건 모두 읽음` : "모두 읽음"}
          </button>
        </form>
      </div>

      {rows.length === 0 ? (
        <p className="nb-empty">{unreadOnly ? "안 읽은 알림이 없습니다." : "알림이 없습니다."}</p>
      ) : (
        <ul className="nb-list">
          {rows.map((n) => (
            <li key={n.id} className={n.read ? "read" : "unread"}>
              {/* ★ 왼쪽 점 = 읽음 ↔ 안 읽음 (M-105 정정) */}
              <form action={async (fd) => { await toggleNotificationRead(fd); await after(); }} className="nf-mark">
                <input type="hidden" name="id" value={n.id} />
                <input type="hidden" name="read" value={n.read ? "0" : "1"} />
                <button type="submit" className="nf-dotbtn"
                  title={n.read ? "안 읽음으로 되돌리기" : "읽음으로 표시"}
                  aria-label={n.read ? "안 읽음으로 되돌리기" : "읽음으로 표시"}>
                  <NotifEnvelope read={n.read} />
                </button>
              </form>
              {/* 링크가 아니라 폼이다 — GET 이 읽음 처리를 하면 안 된다 (actions.ts 참조) */}
              <form action={openNotification} className="nf-open">
                <input type="hidden" name="id" value={n.id} />
                <NotifViewField />
                <button type="submit">
                  <span className="nb-body">
                    <span className="nb-t">
                      <span className="nb-seq">{n.no}</span>
                      {n.title}
                    </span>
                    <span className="nb-m">
                      <span className={`nb-k k-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
                      <Avatar name={n.actor} color={n.color} size={15} />
                      {n.actor}
                      <span>{formatDateTime(new Date(n.at))}</span>
                    </span>
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
