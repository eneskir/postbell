import type { FolderState, RejectedPackage } from "./packages.ts";
import { plannedDate, todayGroups, type BrandId, type Share, type ShareId, type TodayGroups } from "./shares.ts";
import { timeOf, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

export type DayList = {
  readonly groups: TodayGroups;
  readonly total: number;
  readonly late: number;
  readonly unscheduled: number;
};

export type TodayView = DayList & {
  // When the day is empty: the time of the first timed pending share after today, else null.
  readonly next: LocalMs | null;
  // When the day is empty and nothing timed is next but untimed shares wait on later days: the content count and the first waiting day, else null.
  readonly later: { readonly contents: number; readonly firstDay: LocalDate } | null;
};

function dayList(shares: readonly Share[], today: LocalDate): DayList {
  const groups = todayGroups(shares, today);
  const total = groups.late.length + groups.upcoming.length + groups.unscheduled.length + groups.finished.length;
  return { groups, total, late: groups.late.length, unscheduled: groups.unscheduled.length };
}

export function todayView(shares: readonly Share[], brand: BrandId, today: LocalDate): TodayView {
  const own = shares.filter((s) => s.brand === brand);
  const list = dayList(own, today);
  const first = list.total ? null : firstAfter(own, today);
  const next = first && first.plannedAt.kind === "at" ? first.plannedAt.at : null;
  const later = list.total || next !== null ? null : laterDay(own, today);
  return { ...list, next, later };
}

// Counts only the contents still waiting after today: those already shared or skipped are not ahead.
function laterDay(shares: readonly Share[], today: LocalDate): TodayView["later"] {
  let first: LocalDate | null = null;
  const waiting = new Set<string>();
  for (const s of shares) {
    const d = plannedDate(s);
    if (s.status.kind !== "upcoming" || d <= today) continue;
    waiting.add(s.content.id);
    if (first === null || d < first) first = d;
  }
  return first === null ? null : { contents: waiting.size, firstDay: first };
}

export type BrandProblem =
  | { readonly brand: BrandId; readonly kind: "missing" }
  | { readonly brand: BrandId; readonly kind: "unreadable" }
  | { readonly brand: BrandId; readonly kind: "rejected"; readonly packages: readonly RejectedPackage[] };

export type HomeView = DayList & {
  readonly problems: readonly BrandProblem[];
  // When the day is empty: the first timed pending share after today across the brands, else null.
  readonly next: Share | null;
};

export type BrandState = { readonly brand: BrandId; readonly folder: FolderState; readonly rejected: readonly RejectedPackage[] };

export function homeView(shares: readonly Share[], brands: readonly BrandState[], today: LocalDate): HomeView {
  const known = new Set(brands.map((b) => b.brand));
  const problems: BrandProblem[] = [];
  for (const b of brands) {
    if (b.folder.kind === "missing" || b.folder.kind === "unreadable") problems.push({ brand: b.brand, kind: b.folder.kind });
    else if (b.rejected.length > 0) problems.push({ brand: b.brand, kind: "rejected", packages: b.rejected });
  }
  const own = shares.filter((s) => known.has(s.brand));
  const list = dayList(own, today);
  return { ...list, problems, next: list.total ? null : firstAfter(own, today) };
}

/** The time a row shows: when it was finished, else when it is planned; `null` for a share with no time. */
export function rowTimeOf(s: Share): TimeOfDay | null {
  const st = s.status;
  if (st.kind === "done" || st.kind === "skipped") return timeOf(st.at);
  return s.plannedAt.kind === "at" ? timeOf(s.plannedAt.at) : null;
}

export type RowTag = { readonly kind: "file-missing" } | { readonly kind: "late"; readonly lateByMin: number } | { readonly kind: "due" } | { readonly kind: "skipped" };

export function rowTagOf(s: Share): RowTag | null {
  const st = s.status;
  if (st.kind === "done") return null;
  if (st.kind === "skipped") return { kind: "skipped" };
  if (s.blockers.includes("file-missing")) return { kind: "file-missing" };
  if (st.kind === "late") return { kind: "late", lateByMin: st.lateByMin };
  if (st.kind === "due") return { kind: "due" };
  return null;
}

function firstAfter(shares: readonly Share[], today: LocalDate): Share | null {
  let best: { share: Share; at: LocalMs } | null = null;
  for (const s of shares) {
    if (s.plannedAt.kind !== "at" || s.status.kind !== "upcoming" || plannedDate(s) <= today) continue;
    if (best === null || s.plannedAt.at < best.at) best = { share: s, at: s.plannedAt.at };
  }
  return best?.share ?? null;
}

/** The rows in the order a day list shows them. */
const listOrder = (g: TodayGroups): readonly Share[] => [...g.late, ...g.upcoming, ...g.unscheduled, ...g.finished];

const waiting = (s: Share) => s.status.kind !== "done" && s.status.kind !== "skipped";

/** After `current` is marked: the next row that still waits, after it in the list, else the first before it; null when none. */
export function nextWaiting(g: TodayGroups, current: ShareId): ShareId | null {
  const rows = listOrder(g);
  const i = rows.findIndex((s) => s.id === current);
  const around = i < 0 ? rows : [...rows.slice(i + 1), ...rows.slice(0, i)];
  return around.find(waiting)?.id ?? null;
}

/** The row `step` rows from `current`: with none selected, the first or the last row; null past either end. */
export function rowAt(g: TodayGroups, current: ShareId | null, step: 1 | -1): ShareId | null {
  const rows = listOrder(g);
  const i = current === null ? -1 : rows.findIndex((s) => s.id === current);
  if (i < 0) return (step === 1 ? rows[0] : rows[rows.length - 1])?.id ?? null;
  return rows[i + step]?.id ?? null;
}

/** The late shares planned on an earlier day: «Skip everything before today» skips these. */
export const lateBefore = (g: TodayGroups, today: LocalDate): readonly Share[] => g.late.filter((s) => plannedDate(s) < today);
