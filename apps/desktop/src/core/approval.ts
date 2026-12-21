import { mainFile } from "./contents.ts";
import type { ContentFile, Rights } from "./manifest.ts";
import type { Review, ReviewedPackage } from "./packages.ts";
import type { BrandId } from "./shares.ts";
import { DAY, weekOf, type LocalDate } from "./time.ts";

// The week tally's four states, in its order.
export type Standing = "approved" | "pending" | "revision" | "held";
export const STANDINGS: readonly Standing[] = ["approved", "pending", "revision", "held"];

// A package changed since its decision, or one whose files could not be checked, waits for the designer.
const STANDING_OF = {
  approved: "approved",
  pending: "pending",
  changed: "pending",
  unchecked: "pending",
  revision: "revision",
  held: "held",
} as const satisfies Record<Review["kind"], Standing>;

export const standingOf = (r: Review): Standing => STANDING_OF[r.kind];

// The mix line's order.
export const RIGHTS: readonly Rights[] = ["public-domain", "own", "recent"];

export type ApprovalRow = {
  readonly pkg: ReviewedPackage;
  // The designer's day when moved, else the manifest's.
  readonly day: LocalDate;
  // The row's picture: the main file, as in İçerikler; null for a text-only package.
  readonly file: ContentFile | null;
};

export type ApprovalWeek = {
  // The Monday.
  readonly start: LocalDate;
  // Weeks after this one: 0 is this week.
  readonly offset: number;
  // By day, then content id, then folder: a pending version 1 package holds no id, so two rows can share one.
  readonly rows: readonly ApprovalRow[];
  readonly tally: Readonly<Record<Standing, number>>;
  // A version 1 package has no rights and is not counted.
  readonly mix: Readonly<Record<Rights, number>>;
};

export type ApprovalView = {
  // This week's Monday.
  readonly monday: LocalDate;
  // This week and the later ones that hold a package; a week with none is left out.
  readonly weeks: readonly ApprovalWeek[];
  readonly total: number;
  readonly tally: Readonly<Record<Standing, number>>;
};

export function dayOf(p: ReviewedPackage): LocalDate {
  const moved = p.decision.kind === "read" ? p.decision.file.day : null;
  return moved ?? (p.content.date as LocalDate);
}

const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

function count(rows: readonly ApprovalRow[]) {
  const tally = zeros(STANDINGS);
  const mix = zeros(RIGHTS);
  for (const r of rows) {
    tally[standingOf(r.pkg.review)]++;
    if (r.pkg.content.rights !== null) mix[r.pkg.content.rights]++;
  }
  return { tally, mix };
}

const byDay = (a: ApprovalRow, b: ApprovalRow) =>
  a.day.localeCompare(b.day) || a.pkg.content.id.localeCompare(b.pkg.content.id) || a.pkg.dir.localeCompare(b.pkg.dir);

// The brand's packages from this week's Monday on; days before it are past and are not decided here.
// Packages of these days the calendar leaves out: anything not approved is not shared yet.
export function waitingIn(packages: readonly ReviewedPackage[], brand: BrandId, days: readonly LocalDate[]): number {
  return packages.filter((p) => p.brand === brand && p.review.kind !== "approved" && days.includes(dayOf(p))).length;
}

export function approvalView(packages: readonly ReviewedPackage[], brand: BrandId, today: LocalDate): ApprovalView {
  const monday = weekOf(today)[0]!;
  return viewOf(
    packages.filter((p) => p.brand === brand).map((pkg) => ({ pkg, day: dayOf(pkg), file: mainFile(pkg.content) })),
    monday,
  );
}

// The view as it would be with one package on another day: the weeks' counts while a row is dragged. A week the move
// empties stays, with nothing in it, so its label can say so before the drop.
export function movedView(view: ApprovalView, dir: string, day: LocalDate): ApprovalView {
  const moved = viewOf(
    view.weeks.flatMap((w) => w.rows).map((r) => (r.pkg.dir === dir ? { ...r, day } : r)),
    view.monday,
  );
  const emptied = view.weeks.filter((w) => !moved.weeks.some((m) => m.start === w.start)).map((w) => ({ ...w, rows: [], ...count([]) }));
  return { ...moved, weeks: [...moved.weeks, ...emptied].sort((a, b) => a.start.localeCompare(b.start)) };
}

function viewOf(all: readonly ApprovalRow[], monday: LocalDate): ApprovalView {
  const rows = all.filter((r) => r.day >= monday).sort(byDay);
  const byWeek = new Map<LocalDate, ApprovalRow[]>();
  for (const r of rows) {
    const start = weekOf(r.day)[0]!;
    const list = byWeek.get(start);
    if (list) list.push(r);
    else byWeek.set(start, [r]);
  }
  const weeks = [...byWeek].map(([start, list]) => ({
    start,
    offset: Math.round((Date.parse(`${start}T00:00:00Z`) - Date.parse(`${monday}T00:00:00Z`)) / (7 * DAY)),
    rows: list,
    ...count(list),
  }));
  return { monday, weeks, total: rows.length, tally: count(rows).tally };
}

// The days a content can move to: every week the list shows, from this week's Monday to the last week's Sunday. A day
// before today, or the content's own day, cannot be picked.
export type MoveDay = { readonly day: LocalDate; readonly open: boolean; readonly current: boolean };
export function moveDays(view: ApprovalView, today: LocalDate, current: LocalDate): readonly MoveDay[] {
  const monday = Date.parse(`${view.monday}T00:00:00Z`);
  const last = Date.parse(`${view.weeks.at(-1)?.start ?? view.monday}T00:00:00Z`);
  return Array.from({ length: Math.round((last - monday) / DAY) + 7 }, (_, i) => {
    const day = new Date(monday + i * DAY).toISOString().slice(0, 10) as LocalDate;
    return { day, open: day >= today && day !== current, current: day === current };
  });
}

// A move back to the manifest's own day leaves the decision file with no day of its own.
export const storedDay = (p: ReviewedPackage, day: LocalDate): LocalDate | null => (day === p.content.date ? null : day);

// After a decision: the next row still waiting for one, after `dir` in the list, else the first before it; null when none.
export function nextPending(view: ApprovalView, dir: string): string | null {
  const rows = view.weeks.flatMap((w) => w.rows);
  const i = rows.findIndex((r) => r.pkg.dir === dir);
  const around = i < 0 ? rows : [...rows.slice(i + 1), ...rows.slice(0, i)];
  return around.find((r) => standingOf(r.pkg.review) === "pending")?.pkg.dir ?? null;
}

// A week whose every row is approved: the list folds it, so what still waits comes first.
export const allApproved = (w: ApprovalWeek): boolean => w.rows.length > 0 && w.tally.approved === w.rows.length;
