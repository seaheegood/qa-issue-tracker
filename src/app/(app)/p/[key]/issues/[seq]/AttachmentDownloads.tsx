"use client";

import { useEffect } from "react";

import { toast } from "@/components/Toast";

/**
 * 첨부 **내려받기는 화면이 직접 받아서 저장한다** (2026-12-01 · 사용자 제보 · `D-51-2`).
 *
 * ★ 왜 — 사진 창의 `내려받기` 로 받은 파일이 «손상된 파일» 이었다. 열어 보니 **로그인 화면 HTML** 이 `.png` 이름으로
 *   저장돼 있었다. 브라우저(내장 브라우저 등)가 내려받기를 **로그인 쿠키 없이 다시 요청**해서, 서버(`proxy.ts`)가
 *   로그인 화면으로 돌려보낸 것이다. 화면에 보이는 사진은 쿠키를 달고 받으므로 멀쩡했다.
 * ★ 그래서 링크를 브라우저에 맡기지 않고 **이 페이지가 `fetch`(같은 쿠키)로 받아 `blob:` 주소로 저장**한다 —
 *   다시 요청할 일이 없다. 받은 게 로그인 화면이면(세션 만료) 저장하지 않고 알린다 — 깨진 파일을 남기지 않는다.
 * ★ 대상은 `a[data-dl]` — 사진 창의 내려받기 · 사진이 아닌 첨부 줄 · 코멘트 파일. ⌘클릭 · 가운데 클릭은 브라우저에 그대로.
 * ★ 링크(`href` · `download`)는 그대로 둔다 — JS 가 없으면 예전처럼 받는다.
 */
export function AttachmentDownloads() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[data-dl]");
      if (!a) return;
      e.preventDefault();
      void save(a.getAttribute("href")!, a.dataset.name || a.getAttribute("download") || "attachment");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}

async function save(href: string, name: string) {
  try {
    const r = await fetch(href, { credentials: "same-origin" });
    // 로그인으로 돌려보내졌으면(세션 만료) 그 화면을 파일로 남기지 않는다
    if (!r.ok || r.redirected || new URL(r.url).pathname.startsWith("/login")) {
      toast(r.status === 404 || r.status === 410 ? "파일을 찾을 수 없습니다" : "내려받지 못했습니다 — 다시 로그인한 뒤 해 주세요", "error");
      return;
    }
    const url = URL.createObjectURL(await r.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    toast("내려받지 못했습니다 — 연결을 확인해 주세요", "error");
  }
}
