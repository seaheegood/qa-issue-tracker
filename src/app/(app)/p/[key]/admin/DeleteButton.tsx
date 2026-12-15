"use client";

import { ProjectField } from "@/components/ProjectField";

import { deleteSetting, type DeletableKind } from "./actions";

/**
 * 설정값 삭제 버튼 (A-115~A-119).
 *
 * ★ **쓰는 이슈가 있으면 누를 수 없다** — 그 이슈가 어디 것인지 알 수 없게 되기 때문이다.
 *   이유를 `title` 로 말하고, 대신 `사용` 을 끄라고 한다. 서버도 같은 조건으로 거부한다.
 */
export function DeleteButton({
  kind, id, name, used = 0, lastActive = false, inMenu = false,
}: {
  /** ⋯ 메뉴 안 (C-76) — 메뉴 항목 모양 · 막혔으면 이유를 글로 */
  inMenu?: boolean;
  kind: DeletableKind;
  id: number;
  name: string;
  /** 이 값을 쓰는 이슈 수 */
  used?: number;
  /** 켜진 마지막 하나인가 (차수·플랫폼 — 등록 필수값) */
  lastActive?: boolean;
}) {
  const blocked = used > 0
    ? `이슈 ${used.toLocaleString()}건이 쓰고 있어 지울 수 없습니다 — 사용을 끄세요`
    : lastActive
      ? "켜진 마지막 하나는 지울 수 없습니다 — 0개가 되면 이슈를 등록할 수 없습니다"
      : null;

  return (
    <form
      action={deleteSetting}
      onSubmit={(e) => {
        if (!confirm(`'${name}' 을(를) 지울까요?\n이 프로젝트의 설정에서 사라지고 되돌릴 수 없습니다.`)) {
          e.preventDefault();
        }
      }}
    >
      <ProjectField />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={inMenu ? "danger" : "btn-ghost sm danger"} disabled={!!blocked} title={blocked ?? "지우기"}>
        삭제
      </button>
      {inMenu && blocked && <span className="rm-note">{blocked}</span>}
    </form>
  );
}
