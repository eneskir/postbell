import type { Platform } from "./manifest.ts";
import { FORMATS, type BrandId, type ContentId, type Share, type ShareId, type ShareRecord } from "./shares.ts";
import { dateOf, timeOf, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

export type HistoryFilter = "all" | "done" | "skipped";
export const HISTORY_FILTERS: readonly HistoryFilter[] = ["all", "done", "skipped"];

export type HistoryRow = {
  readonly share: ShareId;
  readonly brand: BrandId;
  readonly content: ContentId;
  // An unknown platform only comes from a hand-edited store file; the row still shows.
  readonly platform: Platform | null;
  // True when the content's package is no longer in the brand folder: the row cannot be undone.
  readonly gone: boolean;
  // A gone package's title comes from its record; null for records written before store version 2 (the row shows the content id).
  readonly title: string | null;
  readonly status: ShareRecord["status"];
  readonly markedAt: LocalMs;
  // The planned day and time; a gone package's come from its record, else the day it was marked, with no time.
  readonly day: LocalDate;
  readonly time: TimeOfDay | null;
  readonly link: string | null;
  readonly noRepost: boolean;
  // Scheduled on the platform and not out yet; a package that is gone reads as shared.
  readonly scheduled: boolean;
};

export type HistoryDay = { readonly date: LocalDate; readonly rows: readonly HistoryRow[] };

export type HistoryView = {
  readonly days: readonly HistoryDay[];
  // Counts over every record, whatever the filter.
  readonly total: number;
  readonly skipped: number;
};

function rowOf(r: ShareRecord, share: Share | undefined): HistoryRow {
  const [brand = "", content = "", platform = ""] = r.share.split("/");
  const known = FORMATS.includes(platform as Platform) ? (platform as Platform) : null;
  const base = { share: r.share, brand: brand as BrandId, content: content as ContentId, platform: known, status: r.status, markedAt: r.at };
  const planned = share?.plannedAt ?? r.planned;
  const day = planned === undefined ? dateOf(r.at) : planned.kind === "at" ? dateOf(planned.at) : planned.date;
  const time = planned?.kind === "at" ? timeOf(planned.at) : null;
  return { ...base, gone: !share, title: share?.content.title ?? r.title ?? null, day, time, link: r.link ?? null, noRepost: r.noRepost === true, scheduled: share?.status.kind === "scheduled" };
}

const order = (p: Platform | null) => (p === null ? FORMATS.length : FORMATS.indexOf(p));

// The newest whole days that reach `limit` rows; drawing every row of a long history at once is too slow (5,000 rows: about 800 ms).
export function firstDays(days: readonly HistoryDay[], limit: number): { readonly days: readonly HistoryDay[]; readonly hidden: number } {
  let shown = 0;
  let n = 0;
  while (n < days.length && shown < limit) shown += days[n++]!.rows.length;
  return { days: days.slice(0, n), hidden: days.slice(n).reduce((sum, d) => sum + d.rows.length, 0) };
}

// Case and accents do not count, so «kopek» finds «Köpek» and «i» finds «İ» and «ı».
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").toLowerCase();

// True when every word of the query is in the row's words (title, brand, format, as the interface names them).
export function matcher(query: string, words: (r: HistoryRow) => readonly string[]): (r: HistoryRow) => boolean {
  const parts = fold(query).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return () => true;
  return (r) => {
    const all = fold(words(r).join(" "));
    return parts.every((p) => all.includes(p));
  };
}

// A spreadsheet file of `rows`, the first being the header. Languages that write decimals with a comma use «;», as
// their Excel expects. A «'» goes before = + - @ at the start of a cell, so a title from a content package can never run
// as a formula. Also after a separator inside one: Excel splits the file where Windows is set to, not where we did. The
// byte order mark tells Excel the file is UTF-8.
export function csv(rows: readonly (readonly string[])[], separator: string): string {
  const cell = (v: string) => {
    const safe = v.replace(/^(?=[=+\-@\t\r])/, "'").replace(/([,;\t\r\n]"*)(?=[=+\-@])/g, "$1'");
    return safe.includes(separator) || /["\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return "\uFEFF" + rows.map((r) => r.map(cell).join(separator)).join("\r\n") + "\r\n";
}

// Newest day first; inside a day by planned time (no time last), then brand, content and format order.
export function historyView(records: readonly ShareRecord[], shares: readonly Share[], filter: HistoryFilter, match: (r: HistoryRow) => boolean = () => true): HistoryView {
  const byId = new Map(shares.map((s) => [s.id, s]));
  const rows = records.map((r) => rowOf(r, byId.get(r.share)));
  const shown = rows.filter((r) => (filter === "all" || r.status === filter) && match(r));
  const days = new Map<LocalDate, HistoryRow[]>();
  for (const r of shown) days.set(r.day, [...(days.get(r.day) ?? []), r]);
  const cmp = (a: HistoryRow, b: HistoryRow) =>
    (a.time ?? Infinity) - (b.time ?? Infinity) || a.brand.localeCompare(b.brand) || a.content.localeCompare(b.content) || order(a.platform) - order(b.platform);
  return {
    days: [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, list]) => ({ date, rows: list.sort(cmp) })),
    total: rows.length,
    skipped: rows.filter((r) => r.status === "skipped").length,
  };
}
