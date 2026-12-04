/**
 * **Precondition · Test Action** 을 목록(줄) 둘로 읽는다 (2026-10-19 · `D-01-4` · `J-32`).
 *
 * ★★ 정정 (2026-10-20 · 사용자 지시 · `N-01-5`) — **칸을 둘로 나눴다** (`issues.precondition` 신설).
 *   아래의 *«한 칸에 머리말로»* 는 하루 쓰고 뒤집혔다. 머리말을 빼먹으면 지라에 전부 Test Action 으로 갔다.
 *   이제 정본은 두 칸이고, 머리말 읽기(`splitSteps`)는 **옛 모양으로 남은 글의 대비책**이다 —
 *   대량등록으로 들어온 글이나 Test Action 칸에 머리말을 그대로 적은 경우. `stepsOf` 를 쓴다.
 *
 * ★ 왜 한 칸인가. 사용자 결정 — *"기입은 함께되지만 머리말을 기준으로 지라에 자동할당"*.
 *   TC 붙여넣기(`N-18`)가 이미 `[사전조건]` · `[수행]` 머리말로 한 칸에 채워 넣는다.
 *   칸을 둘로 쪼개면 붙여넣기 · 템플릿 · 대량등록 · 기존 이슈가 전부 따라 바뀌어야 한다.
 *   그래서 **적는 곳은 그대로 두고, 읽는 곳(상세 · 지라)이 나눠 읽는다.**
 *
 * 머리말 — 줄 하나가 통째로 이것이면 된다 (대괄호·콜론은 있어도 없어도):
 *   Precondition : `[사전조건]` · `[Precondition]` · `사전조건:` · `Precondition :`
 *   Test Action  : `[수행]` · `[Test Action]` · `수행:` · `Test Action :`
 * 머리말이 하나도 없으면 **전부 Test Action** 으로 본다 — 예전 이슈는 거의 «진입 경로» 였다.
 *
 * ⚠️ 클라이언트에서도 쓴다 — `server-only` 를 붙이지 않는다.
 */

const PRE = /^\s*\[?\s*(사전\s*조건|precondition)\s*\]?\s*:?\s*$/i;
const ACT = /^\s*\[?\s*(수행|test\s*action)\s*\]?\s*:?\s*$/i;

/**
 * 단계 묶음 — 빈 줄로 나뉜 한 덩어리 (2026-12-02 · 사용자 제보 · `D-01-6`).
 * `title` 은 묶음 첫 줄이 번호 없는 글이고 그 아래가 번호 줄일 때(예: `[케이스 1 — 음수]`). 번호는 묶음마다 1부터.
 */
export type StepGroup = { title?: string; items: string[] };
/** `pre` · `action` 은 예전 그대로 **한 줄씩 편 목록**(제목 줄 포함) — 길이를 보는 곳들이 쓴다. 그리기는 `*Groups` */
export type Steps = { pre: string[]; action: string[]; preGroups: StepGroup[]; actionGroups: StepGroup[] };

const NUMBERED = /^\s*(?:\d{1,3}[.)]|[a-zA-Z][.)]|[-•·*])\s*/;

/** 앞의 번호·기호를 떼어 낸다 — `1.` · `a.` · `-` · `•` (화면 · 지라는 번호를 목록이 다시 매긴다) */
function clean(line: string) {
  return line.replace(NUMBERED, "").trim();
}

/**
 * ★★ **적은 모양을 살려 읽는다** (2026-12-02 · 사용자 제보 · `D-01-6`).
 *   예전엔 빈 줄을 버리고 모든 줄을 한 목록에 넣어 1부터 다시 매겼다 — 케이스 셋을 적으면
 *   `[케이스 1 — 음수]` 까지 단계로 세어져 1~18 이 됐다. 이제
 *   · **빈 줄 = 묶음 구분**, 번호는 묶음마다 1부터
 *   · 묶음 첫 줄이 번호 없는 글이고 **그 아래가 번호 줄이면 소제목**
 *   · 빈 줄 없이 번호 줄 다음에 «번호 없는 줄 + 번호 줄» 이 오면 거기서 새 묶음(소제목)
 *   · 번호가 하나도 없는 글(예전 이슈 대부분)은 **예전과 똑같이** 한 목록
 */
export function splitSteps(text: string | null | undefined): Steps {
  const out: Steps = { pre: [], action: [], preGroups: [], actionGroups: [] };
  if (!text) return out;
  const all = text.replace(/\r\n?/g, "\n").split("\n");
  let cur: "pre" | "action" = "action";
  let g: StepGroup = { items: [] };

  const close = () => {
    if (g.title && g.items.length === 0) g.items.push(g.title), delete g.title;   // 제목만 남았으면 그냥 한 줄
    if (g.items.length) out[cur === "pre" ? "preGroups" : "actionGroups"].push(g.title ? { title: g.title, items: g.items } : { items: g.items });
    g = { items: [] };
  };
  /** 같은 묶음 안에서(빈 줄 · 머리말 전까지) 다음 글 줄이 번호 줄인가 */
  const nextNumbered = (i: number) => {
    for (let j = i + 1; j < all.length; j++) {
      const l = all[j];
      if (!l.trim() || PRE.test(l) || ACT.test(l)) return false;
      return NUMBERED.test(l);
    }
    return false;
  };

  all.forEach((line, i) => {
    if (PRE.test(line)) { close(); cur = "pre"; return; }
    if (ACT.test(line)) { close(); cur = "action"; return; }
    if (!line.trim()) { close(); return; }
    const numbered = NUMBERED.test(line);
    const v = clean(line);
    if (!v) return;
    out[cur].push(v);
    if (!numbered && nextNumbered(i)) {
      if (g.items.length || g.title) close();    // 앞 묶음을 닫고
      g.title = v;                                // 소제목으로 시작
      return;
    }
    g.items.push(v);
  });
  close();
  return out;
}

/**
 * 화면 · 지라가 쓰는 것 — Precondition 칸이 있으면 두 칸을 그대로, 없으면 Test Action 칸을 머리말로 나눠 읽는다.
 * ★ 상세와 지라가 **같은 함수**를 쓴다 (`J-25` 와 같은 이유 — 둘이 다르게 읽으면 미리보기가 거짓말을 한다).
 */
export function stepsOf(precondition: string | null | undefined, testPath: string | null | undefined): Steps {
  const fromAction = splitSteps(testPath);
  const pre = splitSteps(precondition);
  return {
    pre: [...pre.pre, ...pre.action, ...fromAction.pre],
    action: fromAction.action,
    preGroups: [...pre.preGroups, ...pre.actionGroups, ...fromAction.preGroups],
    actionGroups: fromAction.actionGroups,
  };
}

/** 등록 화면 · 수정 폼의 자리표시 */
export const PRE_PLACEHOLDER = "1. 관리자 계정으로 로그인\n2. 상품 1개 이상 등록";
export const ACTION_PLACEHOLDER = "1. 메뉴 진입\n2. 버튼 클릭";
