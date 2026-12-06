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
  // The row's picture: the main file, as in İçerikler.
  readonly file: ContentFile;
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
export function approvalView(packages: readonly ReviewedPackage[], brand: BrandId, today: LocalDate): ApprovalView {
  const monday = weekOf(today)[0]!;
  const rows = packages
    .filter((p) => p.brand === brand)
    .map((pkg) => ({ pkg, day: dayOf(pkg), file: mainFile(pkg.content) }))
    .filter((r) => r.day >= monday)
    .sort(byDay);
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
  return { weeks, total: rows.length, tally: count(rows).tally };
}
