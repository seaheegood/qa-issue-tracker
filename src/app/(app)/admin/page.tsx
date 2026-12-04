import { redirect } from "next/navigation";

// ★ 전역 관리자 탭의 첫 칸으로 (2026-10-14 · C-64). 예전엔 없는 주소 `/admin/project` 로 보내 404 였다
//   — 프로젝트 설정이 `/p/{키}/admin/project` 로 옮겨 간 뒤 이 자리만 안 따라왔다.
export default function AdminIndex() {
  redirect("/admin/projects");
}
