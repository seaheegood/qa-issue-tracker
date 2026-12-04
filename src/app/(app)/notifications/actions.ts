"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { readAllIn, setNotifRead } from "@/lib/notif-query";
import { prisma } from "@/lib/prisma";

/**
 * 알림 읽음 처리.
 *
 * ★ **폼 버튼이지 링크가 아니다.**
 *   `<a>` 로 두고 이슈 화면에서 읽음 처리하면 **GET 이 데이터를 바꾸는** 모양이 된다.
 *   새로고침·프리페치·크롤러가 전부 읽음 처리를 일으킨다.
 *   대신 새 탭으로 여는 건 안 된다 — 알림은 한 번 보고 지나가는 것이라 감수한다.
 */
export async function openNotification(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get("id"));
  const n = await prisma.notification.findUnique({
    where: { id },
    include: { issue: { select: { seq: true, project: { select: { key: true } } } } },
  });
  // 남의 알림은 못 연다. id 를 바꿔 넣어도 여기서 막힌다.
  if (!n || n.userId !== user.id) redirect("/notifications");

  if (!n.readAt) {
    await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  }
  revalidatePath("/notifications");
  // ★ 일괄 편집 알림은 이슈 하나가 아니라 **그 N건의 목록**을 가리킨다.
  //   href 는 우리가 만든 값이라 열린 리다이렉트 걱정이 없지만, 그래도 앱 안 경로만 허용한다.
  // ★ 여는 방식을 따른다 (2026-11-26 · M-108) — 사이드탭이면 목록 위 패널(`?peek=`), 전체화면이면 상세 페이지.
  //   폼이 `view` 를 싣지 않으면(JS 없음) 예전처럼 상세 페이지.
  //   ⚠️ 저장된 주소가 **이슈 하나**(`/p/키/issues/번호`)면 그것도 이슈로 본다 — 예시 데이터(`seed-demo`)가 모든 알림에
  //   이 주소를 적어 두어, 저장된 주소를 그대로 따르면 여는 방식이 무시됐다 (2026-11-26 · 개발 서버에서 재현)
  const panel = fd.get("view") === "panel";
  const safe = n.href && n.href.startsWith("/") && !n.href.startsWith("//") ? n.href : null;
  const one = safe ? /^\/p\/([^/?#]+)\/issues\/(\d+)$/.exec(safe) : null;
  const key = one ? one[1] : n.issue.project.key;
  const seq = one ? Number(one[2]) : n.issue.seq;
  /**
   * ★ 같은 프로젝트 목록을 보던 중이면 **그 필터 · 정렬 · 쪽을 그대로 두고** 패널만 연다 (2026-11-26 · 사용자 결정 · M-108-1).
   *   다른 프로젝트면 그 프로젝트의 기본 목록 — 지금 필터를 다른 프로젝트에 옮겨 걸 수 없다.
   *   뒤로가기는 보던 주소(필터 포함)로 돌아간다 — 서버 액션의 리다이렉트는 기록을 하나 더 쌓는다.
   */
  const panelUrl = () => {
    const raw = String(fd.get("from") ?? "");
    const base = `/p/${key}/issues`;
    if (raw.startsWith("/") && !raw.startsWith("//")) {
      const u = new URL(raw, "http://x");
      if (u.pathname === base) {
        u.searchParams.delete("history");
        u.searchParams.set("peek", String(seq));
        return `${base}?${u.searchParams.toString()}`;
      }
    }
    return `${base}?peek=${seq}`;
  };
  const to = safe && !one
    ? safe                                             // 일괄 알림 — «N건 목록»
    : panel
      ? panelUrl()
      : `/p/${key}/issues/${seq}`;
  redirect(to);
}

/**
 * 모두 읽음 — ★ **지금 걸린 조건(종류 탭 · 프로젝트)의 안 읽은 것만** (2026-11-23 · `M-104`).
 *   폼이 `kind` · `p` 를 싣지 않으면(벨의 예전 버튼 등) 예전처럼 전부다.
 *   배지를 0으로 만드는 유일한 방법이 하나하나 누르는 것이면 아무도 안 쓴다.
 */
export async function readAllNotifications(fd?: FormData) {
  const user = await requireUser();
  const tab = fd ? String(fd.get("kind") ?? "") || null : null;
  const project = fd ? String(fd.get("p") ?? "") || null : null;
  await readAllIn(user.id, { tab, project });
  revalidatePath("/", "layout");
}

/** 한 건 읽음 · 안 읽음 토글 — 열지 않고 (`M-105`). 내 알림만 */
export async function toggleNotificationRead(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await setNotifRead(user.id, id, fd.get("read") === "1");
  revalidatePath("/", "layout");
}

/**
 * 구독 켜고 끄기 (요구사항서 05).
 *
 * ★ 끌 때 **행을 지우지 않는다.** `muted = true` 로 남긴다.
 *   지우면 다음 코멘트에서 자동 규칙이 다시 붙여서 **해제 버튼이 거짓말**이 된다.
 *   요구서가 못박은 지점이다 — *"해제가 쉬워야 합니다. 안 그러면 알림이 소음이 됩니다."*
 */
export async function toggleWatch(fd: FormData) {
  const user = await requireUser();
  const seq = Number(fd.get("seq"));
  // ★ `seq` 는 **프로젝트별**이다. 프로젝트를 안 보고 findFirst 하면
  //   다른 프로젝트의 같은 번호를 건드린다.
  const key = String(fd.get("projectKey") ?? "").toUpperCase();
  const issue = key
    ? await prisma.issue.findFirst({
        where: { seq, project: { key } }, select: { id: true, project: { select: { key: true } } },
      })
    : null;
  if (!issue) return;

  const cur = await prisma.issueWatcher.findUnique({
    where: { issueId_userId: { issueId: issue.id, userId: user.id } },
  });
  await prisma.issueWatcher.upsert({
    where: { issueId_userId: { issueId: issue.id, userId: user.id } },
    create: { issueId: issue.id, userId: user.id },
    update: { muted: !cur?.muted },
  });
  revalidatePath(`/p/${issue.project.key}/issues/${seq}`);
}
