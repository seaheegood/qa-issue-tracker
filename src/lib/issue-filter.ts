import type { Prisma } from "@prisma/client";


/**
 * 이슈 목록의 **필터 조립**.
 *
 * ★ 왜 컴포넌트에서 빼냈나.
 *   `/issues` 안에 지역 변수로 있던 27줄이다. 그런데 이 조건을 쓰는 곳이 셋으로 늘었다 —
 *   목록 · **엑셀 내보내기** · **저장된 필터**. 복제하면 필터가 하나 늘 때마다
 *   세 곳이 갈라지고, 그때부터 *"화면에는 441건인데 내보내면 679건"* 이 된다.
 *
 *   요구사항서 09 가 요구한 건 *"지금 보고 있는 목록 그대로"* 내보내기다.
 *   그 '그대로'를 보장하는 유일한 방법이 **같은 함수를 쓰는 것**이다.
 */
export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * ★★ **필터는 전부 다중 선택이다** (2026-09-16 · 사용자 지시 —
 *   *"각 필터는 전부 중복으로 선택이 가능해야해"*).
 *
 *   `?status=OPEN,IN_PROGRESS` 처럼 **쉼표로 잇는다.** 반복 키(`?status=A&status=B`)가
 *   아닌 이유는 `filterToQuery`·`filter-actions`·대시보드 링크가 전부
 *   `URLSearchParams.set()` 을 전제로 짜여 있기 때문이다 — 바꾸면 그 셋이 같이 깨진다.
 *
 * ⚠️ 값이 하나인 CSV 는 그냥 단일값이라, **대시보드가 보내던 `?status=OPEN` 같은
 *   링크는 그대로 유효**하다.
 */
export type IssueFilter = {
  q?: string;
  status?: string[];
  priority?: string[];
  system?: string[];
  /** ★ `"none"`(미지정)을 실제 사람과 **함께** 고를 수 있다 — `buildWhere` 가 OR 로 푼다 */
  assignee?: string[];
  reporter?: string[];
  /** 작성자 OR 담당자. 여럿이면 "그중 누구라도" */
  person?: string[];
  open?: string;
  /** ~~종결(Closed)까지 보겠다 — `?closed=1`~~ → 2026-11-18 부터 기본이 전부라 **옛 링크 호환으로 읽기만** 한다 (I-102) */
  closed?: string;
  /** ★ `"none"`(미분류)을 실제 차수와 함께 고를 수 있다 */
  round?: string[];
  platform?: string[];
  /** 환경 — 2026-09-16 신설. 목록에는 계속 있었는데 **필터가 없었다** */
  environment?: string[];
  /**
   * 재현율 — `?repro=ONCE` (FB-008).
   *
   * ★ **코드로 받는다.** `항상`·`간헐적` 같은 라벨로 받으면 문구를 다듬는 날
   *   저장된 필터와 공유한 링크가 전부 죽는다.
   */
  repro?: string[];
  /** 이 번호들만. 일괄 편집이 "방금 바꾼 그 12건" 을 가리킬 때 쓴다 */
  seq?: string[];
  /** 한 쪽에 몇 건 — `50` 또는 `100`. URL 에 남아야 공유한 링크가 같은 화면을 연다 */
  per?: string;
  /**
   * 기간 필터 (2026-11-16 · 사용자 지시 · `I-92`~`I-94`) — `?date=created&from=2026-11-10&to=2026-11-16`.
   *
   * ★ `date` 는 기준 — `created`(등록일 · 기본) 또는 `updated`(수정일). 날짜는 **한국 시각 하루** 단위다.
   * ★ `from` · `to` 는 한쪽만 있어도 된다. 둘 다 없으면 `date` 도 버린다 — 기준만 있고 기간이 없으면 필터가 아니다.
   * ★ 엑셀 내보내기 · 저장된 필터가 **여기를 그대로** 쓴다 (`X-02`). 화면과 파일이 같은 기간을 본다.
   */
  date?: string;
  from?: string;
  to?: string;
  /**
   * ★ 상대 기간 — `?range=today|7d|month` (2026-12-07 · 사용자 제보 · `I-94-1`). 빠른 선택(오늘 · 최근 7일 · 이번 달)은
   *   날짜가 아니라 **이 말을** 주소에 남긴다 — 저장된 필터를 다음 날 열어도 «그날의 오늘» 이 된다.
   *   예전엔 `from=2026-12-03&to=2026-12-03` 처럼 날짜를 박아서, 저장한 날로 굳었다.
   * ★ 걸리면 `from` · `to` 는 버린다(둘이 같이 오면 `range` 가 이긴다). 실제 날짜는 `rangeDates()` 가 **부를 때마다** 센다.
   */
  range?: RangeKey;
  /**
   * ★ NOT — `?not=1` (2026-11-18 · 사용자 지시 · `I-101`). 걸린 조건을 **하나하나 뒤집는다** —
   *   «우선순위 Major · 검색 CSV» 면 «Major 가 아니고 · CSV 가 안 들어간» 이슈. 기간 · 번호 · 미해결은 그대로다.
   */
  not?: string;
};

/** 필터 키 전체. 저장·복원·URL 조립이 전부 이 배열을 기준으로 돈다. */
export const FILTER_KEYS = [
  "q", "status", "priority", "system", "assignee",
  "reporter", "person", "open", "closed", "round", "platform", "environment",
  "repro", "seq", "per", "date", "from", "to", "range", "not",
] as const;

/** 상대 기간의 이름 — 화면의 빠른 선택과 같은 순서 */
export const RANGE_KEYS = ["today", "7d", "month"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
export const RANGE_LABEL: Record<RangeKey, string> = { today: "오늘", "7d": "최근 7일", month: "이번 달" };

/** 상대 기간 → 그 순간의 실제 날짜 (한국 시각 · 끝은 오늘) */
export function rangeDates(range: RangeKey, now = new Date()): { from: string; to: string } {
  const to = kstYmd(now);
  if (range === "today") return { from: to, to };
  if (range === "7d") return { from: kstYmd(new Date(now.getTime() - 6 * 86_400_000)), to };
  return { from: `${to.slice(0, 8)}01`, to };
}

/** 다중 선택 필터들. 화면의 드롭다운·칩이 이 목록을 기준으로 돈다. */
export const MULTI_KEYS = [
  "status", "priority", "system", "assignee", "reporter", "person",
  "round", "platform", "environment", "repro", "seq",
] as const;

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/**
 * 여러 개를 고르는 필터. `?platform=PC,MO` 처럼 쉼표로 온다.
 *
 * 반복 키(`?platform=PC&platform=MO`)가 아니라 CSV 를 쓰는 이유는 URL 조립 때문이다.
 * `URLSearchParams.set()` 으로 키 하나에 값 하나를 넣고 있어서, 반복 키로 가려면
 * `append` 로 재작성해야 한다. CSV 면 이 함수 하나로 끝난다.
 *
 * ★ 빈 배열은 undefined 로 돌려준다. `Boolean([])` 이 true 라서
 *   그냥 두면 필터가 없는데도 "필터가 걸렸다"고 판단한다.
 */
const many = (v: string | string[] | undefined) => {
  const raw = Array.isArray(v) ? v.join(",") : v;
  const list = (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return list.length ? list : undefined;
};

/** `YYYY-MM-DD` 이고 실제로 있는 날짜인가 (`2026-02-31` 은 아니다) */
const ymd = (v: string | undefined) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00+09:00`);
  return Number.isNaN(d.getTime()) || kstYmd(d) !== v ? undefined : v;
};

/** 한국 시각 기준 날짜 `YYYY-MM-DD` — 기간 필터의 «하루» 가 이것이다 */
export function kstYmd(d: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
}

/** 기간 세 값을 다듬는다 — 틀린 날짜는 버리고, 앞뒤가 바뀌었으면 바로잡고, 기간이 없으면 기준도 버린다 */
function parseRange(sp: SearchParams): Pick<IssueFilter, "date" | "from" | "to" | "range"> {
  const date = one(sp.date) === "updated" ? "updated" : "created";
  const range = one(sp.range);
  if (range && (RANGE_KEYS as readonly string[]).includes(range)) return { date, range: range as RangeKey };
  let from = ymd(one(sp.from));
  let to = ymd(one(sp.to));
  if (from && to && from > to) [from, to] = [to, from];
  if (!from && !to) return {};
  return { date, from, to };
}

/**
 * 상태 «전부 끔» 을 주소에 적는 표시값(`status=__none__` · 0건)은 **혼자 있을 때만** 뜻이 있다 (`I-103-1`).
 * ★ 다른 상태와 섞여 있으면 뺀다 — 예전에 「전체 해제」 뒤 Open 을 고르면 `__none__,OPEN` 이 되어
 *   버튼이 «상태 2종» 이라고 했다. 여기서 빼므로 **이미 저장된 필터 · 보낸 링크**도 바로잡힌다.
 */
const statusCodes = (list: string[] | undefined) =>
  list?.some((c) => c !== "__none__") ? list.filter((c) => c !== "__none__") : list;

/** 쿼리스트링 → 필터. `/issues`, 내보내기, 저장된 필터가 모두 이걸 쓴다. */
export function parseFilter(sp: SearchParams): IssueFilter {
  return {
    ...parseRange(sp),
    q: one(sp.q),
    status: statusCodes(many(sp.status)),
    priority: many(sp.priority),
    system: many(sp.system),
    assignee: many(sp.assignee),
    reporter: many(sp.reporter),
    person: many(sp.person),
    open: one(sp.open),
    closed: one(sp.closed),
    round: many(sp.round),
    platform: many(sp.platform),
    environment: many(sp.environment),
    repro: many(sp.repro),
    seq: many(sp.seq),
    per: one(sp.per),
    not: one(sp.not) === "1" ? "1" : undefined,
  };
}

/**
 * ⚠️ **키를 늘릴 때는 «세 곳»을 같이 고친다** — `IssueFilter` 타입 · `FILTER_KEYS` ·
 *   그리고 **여기.** 2026-09-17 에 `deleted`(숨긴 이슈 — 2026-11-17 없앴다)를 앞의 둘에만 넣었더니
 *   주소에 `?deleted=1` 이 있어도 **`parseFilter` 가 안 읽어** 평소 목록이 그대로 나왔다.
 *   타입은 선택값(`?`)이라 컴파일도 통과한다 — 기계가 안 잡아 주는 자리다.
 */

/** ★ `Boolean([])` 은 true 다. 배열은 길이로 판단해야 한다. */
export const hasAnyFilter = (f: IssueFilter) =>
  // `not` 은 혼자서는 아무것도 안 거른다 — 걸린 조건이 있어야 뒤집을 것이 있다 (I-101)
  Object.entries(f).some(([k, v]) => k !== "not" && (Array.isArray(v) ? v.length > 0 : Boolean(v)));

/** 필터 → 쿼리스트링. 저장된 필터를 다시 링크로 만들 때 쓴다. */
export function filterToQuery(f: IssueFilter): string {
  const p = new URLSearchParams();
  for (const k of FILTER_KEYS) {
    const v = f[k];
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      if (v.length) p.set(k, v.join(","));
    } else if (v !== "") {
      p.set(k, v);
    }
  }
  return p.toString();
}

/**
 * 필터 → Prisma 조건.
 *
 * 모든 조회는 project_id 로 먼저 좁힌다 (docs/03 6장 — 프로젝트 격리).
 */
/**
 * 필터 → Prisma 조건.
 *
 * ★ `per`(쪽 크기)는 **조회 조건이 아니라 표시 방식**이라 여기서 쓰지 않는다.
 *   그래도 FILTER_KEYS 에 넣은 이유는 URL·저장된 필터에서 살아남아야 하기 때문이다.
 */
export function buildWhere(projectId: number, f: IssueFilter): Prisma.IssueWhereInput {
  /**
   * ★★ **조건을 `AND` 배열에 쌓는다** (2026-09-16 · 다중 선택으로 바꾸면서).
   *
   *   예전에는 최상위 객체에 스프레드로 얹었다. 그래서 **같은 키를 쓰는 두 필터가
   *   서로를 덮어썼다** — `?status=OPEN&open=1` 은 뒤에 오는 `open` 이 이겼다.
   *   `q`(검색)가 최상위 `OR` 를 점유하는 것도 같은 종류의 문제였고,
   *   `person` 만 `AND` 로 피해 가고 있었다.
   *
   *   배열에 쌓으면 **서로 덮어쓸 자리가 없다.** `OR` 가 필요한 조건도
   *   `{ OR: [...] }` 한 덩어리로 밀어 넣으면 된다.
   */
  const AND: Prisma.IssueWhereInput[] = [];

  /**
   * 값 목록 + `"none"` 센티널을 함께 푼다.
   *
   * ⚠️ **`in` 하나로는 안 된다.** *"미지정 + 담당자A"* 을 고르면
   *   `assigneeId IS NULL` 과 `loginId IN (...)` 을 **OR** 로 이어야 한다.
   */
  /**
   * ★★ NOT (`?not=1` · 2026-11-18 · `I-101`) — 조건마다 **«맞는 것»(pos) 과 «아닌 것»(neg) 을 같이** 만들고 하나를 고른다.
   * ⚠️ `NOT` 을 그냥 씌우면 **비어 있는 값(NULL)이 사라진다** — SQL 에서 `NOT (NULL = 'A')` 는 참이 아니라 NULL 이다.
   *   «시스템 ≠ A» 에 시스템 없는 이슈가 빠지면 안 되므로, 비어 있을 수 있는 칸은 «비었거나 · 아니거나» 로 적는다.
   */
  const NEG = f.not === "1";
  const put = (pos: Prisma.IssueWhereInput, neg: Prisma.IssueWhereInput) => AND.push(NEG ? neg : pos);
  /** 늘 값이 있는 칸 — 그냥 NOT */
  const plain = (pos: Prisma.IssueWhereInput) => put(pos, { NOT: pos });
  /** 비어 있을 수 있는 칸 — 아닌 것 = 비었거나 · 아니거나 */
  const nullable = (pos: Prisma.IssueWhereInput, isNull: Prisma.IssueWhereInput) =>
    put(pos, { OR: [isNull, { NOT: pos }] });

  const withNone = (
    vals: string[] | undefined,
    nullWhere: Prisma.IssueWhereInput,
    listWhere: (v: string[]) => Prisma.IssueWhereInput,
  ) => {
    if (!vals?.length) return;
    const none = vals.includes("none");
    const rest = vals.filter((v) => v !== "none");
    const parts: Prisma.IssueWhereInput[] = [];
    if (none) parts.push(nullWhere);
    if (rest.length) parts.push(listWhere(rest));
    const pos = parts.length === 1 ? parts[0] : { OR: parts };
    // 아닌 것: «미지정» 을 골랐으면 비어 있지 않아야 하고, 나머지는 «비었거나 · 고른 사람이 아니거나»
    const notRest = rest.length ? { NOT: listWhere(rest) } : null;
    const neg: Prisma.IssueWhereInput = none
      ? { AND: [{ NOT: nullWhere }, ...(notRest ? [notRest] : [])] }
      : { OR: [nullWhere, notRest!] };
    put(pos, neg);
  };

  if (f.status?.length) plain({ status: { code: { in: f.status } } });
  if (f.priority?.length) plain({ priority: { code: { in: f.priority } } });
  if (f.system?.length) nullable({ system: { code: { in: f.system } } }, { systemId: null });
  if (f.environment?.length) plain({ environment: { code: { in: f.environment } } });
  if (f.reporter?.length) plain({ reporter: { loginId: { in: f.reporter } } });

  // 담당자는 '미지정'(NULL)도 고를 수 있다
  withNone(f.assignee, { assigneeId: null }, (v) => ({ assignee: { loginId: { in: v } } }));
  // 차수는 '미분류'(NULL)도 — 이관한 1,704건이 전부 거기 있다
  withNone(f.round, { roundId: null }, (v) => ({ round: { code: { in: v } } }));

  /**
   * 미해결만 — `?open=1`.
   *
   * '미해결'은 상태 하나가 아니라 **분류**(OPEN·PENDING)다.
   * `?status=OPEN` 으로는 Demand·Merge Pending 이 빠진다.
   * 대시보드의 '남은 것' 숫자가 이 링크로 온다 — 숫자와 목록이 어긋나면 안 된다.
   */
  if (f.open === "1") AND.push({ status: { category: { in: ["OPEN", "PENDING"] as const } } });

  /**
   * ~~★★ **기본은 종결(Closed)을 뺀 전부다** (2026-09-16 · 사용자 지시)~~
   * → ★★ **뒤집힘 (2026-11-18 · 사용자 지시 · `I-102`) — 기본은 전부다.** 상태를 안 골랐으면 종결까지 다 보인다.
   *   미해결만은 `?open=1`(대시보드) 또는 사이드바 · 상태 버튼에서 고른다. `?closed=1` 은 옛 링크라 **읽기만** 한다(= 전부).
   *   ⚠️ 엑셀 내보내기 · MCP `list_issues` 기본도 같이 전부가 된다(같은 함수 · X-02).
   */


  // 플랫폼은 여러 개 중 **하나라도** 맞으면 걸린다.
  // PC·AOS 를 함께 고르면 "둘 다인 이슈"가 아니라 "둘 중 하나라도인 이슈"다.
  if (f.platform?.length) {
    // 아닌 것 = 고른 플랫폼이 **하나도 없는** 이슈 (`none` 은 플랫폼이 없는 이슈도 맞는다)
    put(
      { platforms: { some: { platform: { code: { in: f.platform } } } } },
      { platforms: { none: { platform: { code: { in: f.platform } } } } },
    );
  }

  /**
   * 재현율 — `?repro=100,under,none` (FB-008 · 2026-10-19 백분율로 · `REPRO_FILTERS`).
   *
   * ★ 넘어온 값을 그대로 조건에 넣지 않는다. Prisma 는 enum 에 없는 값을 받으면
   *   **던진다** — 필터 하나 잘못 친 링크가 목록 화면 전체를 500 으로 만든다.
   *   ⚠️ 다중이 되면서 **원소마다** 걸러야 한다. 하나만 이상해도 전체가 터진다.
   */
  if (f.repro?.length) {
    // 세 갈래(100 · 미만 · 안 적힘)가 전부를 나누므로 «아닌 것» 은 **고르지 않은 갈래**다
    const branch = { "100": { reproPct: 100 }, under: { reproPct: { lt: 100 } }, none: { reproPct: null } } as const;
    const keys = Object.keys(branch) as (keyof typeof branch)[];
    const of = (ks: (keyof typeof branch)[]) => ({ OR: ks.map((k) => branch[k]) as Prisma.IssueWhereInput[] });
    const picked = keys.filter((k) => f.repro!.includes(k));
    if (picked.length) put(of(picked), of(keys.filter((k) => !picked.includes(k))));
  }

  /**
   * 번호를 콕 집어서 — `?seq=2358,2359,…`
   *
   * 일괄 편집 알림이 "방금 바꾼 그 12건" 을 정확히 가리키려고 만들었다.
   * 담당자 코드 같은 걸로 링크하면 그 사람의 **전부**가 나와서 12건이 묻힌다.
   */
  if (f.seq?.length) {
    const nums = f.seq.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (nums.length) AND.push({ seq: { in: nums } });
  }

  /**
   * 한 사람과 관련된 것 — **작성했거나 담당인** 이슈 (docs/10 §4).
   *
   * ★ reporter·assignee 를 함께 주면 AND 가 된다.
   *   `?reporter=X&assignee=X` 는 "작성자도 X이고 담당자도 X" 라서 0건이 나온다.
   *   그래서 키를 따로 둔다.
   */
  if (f.person?.length) {
    put(
      { OR: [{ reporter: { loginId: { in: f.person } } }, { assignee: { loginId: { in: f.person } } }] },
      // 아닌 것 = 작성자도 아니고 · 담당자도 아닌(담당자 없음 포함)
      { AND: [
        { NOT: { reporter: { loginId: { in: f.person } } } },
        { OR: [{ assigneeId: null }, { NOT: { assignee: { loginId: { in: f.person } } } }] },
      ] },
    );
  }

  /**
   * 기간 (`I-92`~`I-93`). ★ 한국 시각 하루 — `from` 그날 00:00 부터 `to` **다음날 00:00 전까지**.
   *   `lte to 23:59:59` 로 쓰면 그 1초 사이(밀리초)가 빠진다. 다음날 0시 «미만» 이 정확하다.
   */
  const { from: fromD, to: toD } = f.range ? rangeDates(f.range) : f;
  if (fromD || toD) {
    const field = f.date === "updated" ? "updatedAt" : "createdAt";
    const range: { gte?: Date; lt?: Date } = {};
    if (fromD) range.gte = new Date(`${fromD}T00:00:00+09:00`);
    if (toD) range.lt = new Date(new Date(`${toD}T00:00:00+09:00`).getTime() + 86_400_000);
    AND.push({ [field]: range });
  }

  if (f.q) {
    const q = f.q;
    // ★ 제목을 **맨 앞**에 둔다 (2026-09-16). 사람이 검색창에 치는 말은 대개 목록에서 본 그 제목이다.
    const nullableText = ["content", "precondition", "testPath", "expected", "legacyScreenName"] as const;
    const num = /^\d+$/.test(q) ? Number(q) : null;
    put(
      {
        OR: [
          // 숫자를 넣으면 이슈번호로도 찾는다 ('1704' → 1704번)
          ...(num !== null ? [{ seq: num }] : []),
          { title: { contains: q } },
          ...nullableText.map((k) => ({ [k]: { contains: q } })),
        ],
      },
      // 아닌 것 = 어느 칸에도 안 들어 있다. 빈 칸(NULL)은 «안 들어 있음» 으로 친다 (I-101)
      {
        AND: [
          ...(num !== null ? [{ NOT: { seq: num } }] : []),
          { NOT: { title: { contains: q } } },
          ...nullableText.map((k) => ({ OR: [{ [k]: null }, { NOT: { [k]: { contains: q } } }] })),
        ],
      },
    );
  }

  return { projectId, ...(AND.length ? { AND } : {}) };
}
