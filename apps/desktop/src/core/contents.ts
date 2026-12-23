import type { Content, ContentFile } from "./manifest.ts";
import { contentKeyOf, FORMATS, isMarked, isStale, markedAt, plannedDate, recordOf, type BrandId, type ContentId, type ContentKey, type Share, type ShareRecord } from "./shares.ts";
import { at, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

const LAST_MINUTE = (24 * 60 - 1) as TimeOfDay;

// `today`: something is left on a day up to today; `planned`: everything left is on a later day; `done`: nothing is left.
export type ContentGroup = "today" | "planned" | "done";
export const CONTENT_GROUPS: readonly ContentGroup[] = ["today", "planned", "done"];

export type ContentTag = { readonly kind: "late"; readonly count: number } | { readonly kind: "file-missing" } | { readonly kind: "due" } | { readonly kind: "stale" } | { readonly kind: "skipped" };

export type ContentRow = {
  readonly key: ContentKey;
  readonly brand: BrandId;
  readonly content: Content;
  // Null for a text-only content.
  readonly file: ContentFile | null;
  readonly group: ContentGroup;
  // Sorted by planned time, then format.
  readonly shares: readonly Share[];
  readonly done: number;
  // Scheduled on their platforms and not out yet.
  readonly scheduled: number;
  // The first share still left, by planned time; null when nothing is left.
  readonly next: Share | null;
  // The share Bugün should open: the first late one, else the next one when it is on Bugün; null for a planned or finished content.
  readonly goTo: Share | null;
  readonly tag: ContentTag | null;
};

export type ContentsView = {
  readonly groups: Readonly<Record<ContentGroup, readonly ContentRow[]>>;
  readonly total: number;
};

// A share with no time sorts after the timed ones of its day.
const timeKey = (s: Share): number => (s.plannedAt.kind === "at" ? s.plannedAt.at : at(s.plannedAt.date, LAST_MINUTE) + 1);
const byTime = (a: Share, b: Share) => timeKey(a) - timeKey(b) || FORMATS.indexOf(a.platform) - FORMATS.indexOf(b.platform);
const finishedAt = (r: ContentRow): number => Math.max(...r.shares.map(markedAt));

// The preview file: the package's main file, else its first; null for a text-only package, which has no files.
export const mainFile = (c: Content): ContentFile | null => c.files.find((f) => f.role === "main") ?? c.files[0] ?? null;

function tagOf(shares: readonly Share[], left: readonly Share[]): ContentTag | null {
  const late = left.filter((s) => s.status.kind === "late").length;
  if (late) return { kind: "late", count: late };
  if (left.some((s) => s.blockers.includes("file-missing"))) return { kind: "file-missing" };
  if (left.some((s) => s.status.kind === "due")) return { kind: "due" };
  if (shares.some(isStale)) return { kind: "stale" };
  if (shares.every((s) => s.status.kind === "skipped")) return { kind: "skipped" };
  return null;
}

function rowOf(key: ContentKey, shares: Share[], today: LocalDate): ContentRow {
  const first = shares[0]!;
  const sorted = shares.sort(byTime);
  const left = sorted.filter((s) => !isMarked(s));
  const done = sorted.filter((s) => s.status.kind === "done").length;
  const scheduled = sorted.filter((s) => s.status.kind === "scheduled" && !isStale(s)).length;
  const next = left[0] ?? null;
  const stale = sorted.find(isStale) ?? null;
  const group: ContentGroup = !next ? (stale ? "planned" : "done") : left.some((s) => plannedDate(s) <= today) ? "today" : "planned";
  const goTo = left.find((s) => s.status.kind === "late") ?? (group === "today" ? next : stale);
  return { key, brand: first.brand, content: first.content, file: mainFile(first.content), group, shares: sorted, done, scheduled, next, goTo, tag: tagOf(sorted, left) };
}

// `locale`: the interface's, which orders the titles of contents due at the same time.
export function contentsView(shares: readonly Share[], brand: BrandId, today: LocalDate, locale: string): ContentsView {
  const byContent = new Map<ContentKey, Share[]>();
  for (const s of shares) {
    if (s.brand !== brand) continue;
    const key = contentKeyOf(s.brand, s.content.id as ContentId);
    const list = byContent.get(key);
    if (list) list.push(s);
    else byContent.set(key, [s]);
  }
  const groups: Record<ContentGroup, ContentRow[]> = { today: [], planned: [], done: [] };
  for (const [key, list] of byContent) {
    const row = rowOf(key, list, today);
    groups[row.group].push(row);
  }
  const byNext = (a: ContentRow, b: ContentRow) => byTime(a.next!, b.next!) || a.content.title.localeCompare(b.content.title, locale);
  groups.today.sort(byNext);
  groups.planned.sort(byNext);
  groups.done.sort((a, b) => finishedAt(b) - finishedAt(a) || a.content.title.localeCompare(b.content.title, locale));
  return { groups, total: byContent.size };
}

export const contentRowOf = (view: ContentsView, key: ContentKey): ContentRow | null =>
  CONTENT_GROUPS.flatMap((g) => view.groups[g]).find((r) => r.key === key) ?? null;

// «Kalan paylaşımları atla»: a skip record for each share still left.
export const skipLeft = (row: ContentRow, when: LocalMs): ShareRecord[] => row.shares.filter((s) => !isMarked(s)).map((s) => recordOf(s, "skipped", when));
