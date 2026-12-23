import { filesOf, type Content, type EntryPlatform, type Language, type Platform, type PlatformEntry } from "./manifest.ts";
import type { BrowserProfile } from "./browsers.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { at, dateOf, MINUTE, parseDate, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

export type BrandId = string & { readonly __brand: "BrandId" };
export type AccountId = string & { readonly __brand: "AccountId" };
export type ContentId = string & { readonly __brand: "ContentId" };
// Stored in the store file, so the format must stay stable.
export type ShareId = string & { readonly __brand: "ShareId" };

export const shareIdOf = (brand: BrandId, content: ContentId, platform: Platform) => `${brand}/${content}/${platform}` as ShareId;

export type ContentKey = string & { readonly __brand: "ContentKey" };
export const contentKeyOf = (brand: BrandId, content: ContentId) => `${brand}/${content}` as ContentKey;

export type FileKey = string & { readonly __brand: "FileKey" };
export const fileKeyOf = (brand: BrandId, content: ContentId, path: string) => `${brand}/${content}/${path}` as FileKey;

// A package `platform` is a format of a network.
export type Network = "x" | "instagram" | "threads" | "facebook" | "bluesky" | "tiktok" | "youtube" | "pinterest";
// A Record so that each network is listed exactly once.
const NETWORK_SET: Readonly<Record<Network, true>> = { x: true, instagram: true, threads: true, facebook: true, bluesky: true, tiktok: true, youtube: true, pinterest: true };
export const NETWORKS = Object.keys(NETWORK_SET) as readonly Network[];
const NETWORK_OF: Readonly<Record<Platform, Network>> = {
  x: "x",
  "instagram-reels": "instagram",
  "instagram-post": "instagram",
  threads: "threads",
  facebook: "facebook",
  bluesky: "bluesky",
  tiktok: "tiktok",
  "youtube-shorts": "youtube",
  pinterest: "pinterest",
};
export const networkOf = (p: Platform): Network => NETWORK_OF[p];
export const FORMATS = Object.keys(NETWORK_OF) as readonly Platform[];
const isSharePlatform = (p: EntryPlatform): p is Platform => (FORMATS as readonly EntryPlatform[]).includes(p);
export const formatsOf = (n: Network): readonly Platform[] => FORMATS.filter((p) => NETWORK_OF[p] === n);

export type Times = Partial<Readonly<Record<Platform, TimeOfDay>>>;

export const TWO_STEP = ["none", "app", "sms", "email", "key"] as const;
export type TwoStep = (typeof TWO_STEP)[number];

// The fields that are not secret; a field the user left empty is absent. Passwords and backup codes live in the vault.
// A Facebook account is a Page: it has a name and no sign-in of its own.
export const isPage = (n: Network) => n === "facebook";

export type AccountDetails = {
  // A Page's name; only a Page has one, and it has none of the sign-in fields.
  readonly name?: string;
  readonly email?: string;
  readonly twoStep?: TwoStep;
  readonly recoveryEmail?: string;
  readonly note?: string;
  // The browser profile the account is signed in to; absent opens the default browser.
  readonly opensIn?: BrowserProfile;
};

export type Account = AccountDetails & {
  readonly id: AccountId;
  readonly brand: BrandId;
  readonly network: Network;
  readonly handle: string;
  readonly language: Language;
  readonly times: Times; // only `formatsOf(network)`, checked at the store boundary
};

export const accountFor = (accounts: readonly Account[], brand: BrandId, platform: Platform, language: Language): Account | null => accountOn(accounts, brand, networkOf(platform), language);

// A network's only account posts in every language.
export function accountOn(accounts: readonly Account[], brand: BrandId, network: Network, language: Language): Account | null {
  const same = accounts.filter((a) => a.brand === brand && a.network === network);
  if (same.length === 1) return same[0]!;
  return same.find((a) => a.language === language) ?? null;
}

// `title` and `planned` are copied from the share when it is marked, so Geçmiş can still name a share whose package is
// gone; records written before store version 2 have neither.
export type ShareRecord = {
  readonly share: ShareId;
  readonly status: "done" | "skipped";
  readonly at: LocalMs;
  readonly title?: string;
  readonly planned?: PlannedAt;
  // The post's address, typed when it was marked shared; checked by `postLinkOf`.
  readonly link?: string;
  // Taken down after a complaint: the share is not offered again; undoing the record takes the mark with it.
  readonly noRepost?: true;
};

export type PlannedAt = { readonly kind: "at"; readonly at: LocalMs } | { readonly kind: "unscheduled"; readonly date: LocalDate };

export type ShareStatus =
  | { readonly kind: "upcoming" }
  | { readonly kind: "due" }
  | { readonly kind: "late"; readonly lateByMin: number }
  | { readonly kind: "done"; readonly at: LocalMs }
  | { readonly kind: "skipped"; readonly at: LocalMs };

// `media-missing`: a post with no file on a platform that posts only a picture or a video.
export type ShareBlocker = "media-missing" | "file-missing" | "account-missing";

// The platforms that post text on its own; the others need at least one picture or video.
const TEXT_POSTS: ReadonlySet<Platform> = new Set(["x", "threads", "facebook", "bluesky"]);
export const postsText = (p: Platform): boolean => TEXT_POSTS.has(p);

export type Share = {
  readonly id: ShareId;
  readonly content: Content;
  readonly brand: BrandId;
  readonly platform: Platform;
  readonly entry: PlatformEntry<Platform>;
  readonly account: Account | null;
  readonly plannedAt: PlannedAt;
  readonly status: ShareStatus;
  readonly blockers: readonly ShareBlocker[];
};

export type DeriveInput = {
  readonly contents: readonly Content[];
  readonly accounts: readonly Account[];
  readonly records: readonly ShareRecord[];
  readonly missingFiles: ReadonlySet<FileKey>;
  readonly now: LocalMs;
  // «Gecikeni hatırlat»: a share this many minutes past its time is late.
  readonly lateAfterMin?: number;
};

export const recordOf = (s: Share, status: ShareRecord["status"], at: LocalMs, link?: string): ShareRecord => ({
  share: s.id,
  status,
  at,
  title: s.content.title,
  planned: s.plannedAt,
  ...(link === undefined ? {} : { link }),
});

export function statusOf(planned: PlannedAt, record: ShareRecord | undefined, now: LocalMs, lateAfterMin: number): ShareStatus {
  if (record) return { kind: record.status, at: record.at };
  if (planned.kind === "unscheduled") return { kind: "upcoming" };
  if (now < planned.at) return { kind: "upcoming" };
  const lateByMin = Math.floor((now - planned.at) / MINUTE);
  return lateByMin < lateAfterMin ? { kind: "due" } : { kind: "late", lateByMin };
}

export function deriveShares(input: DeriveInput): Share[] {
  const records = new Map(input.records.map((r) => [r.share, r]));
  const out: Share[] = [];
  for (const content of input.contents) {
    const brand = content.brand as BrandId;
    const date = parseDate(content.date);
    if (!date) throw new Error(`SHARES_DATE_INVALID: ${content.id}`);
    for (const entry of content.entries.filter((e): e is PlatformEntry<Platform> => isSharePlatform(e.platform))) {
      const id = shareIdOf(brand, content.id as ContentId, entry.platform);
      const account = accountFor(input.accounts, brand, entry.platform, content.language);
      const time = account?.times[entry.platform];
      const plannedAt: PlannedAt = time === undefined ? { kind: "unscheduled", date } : { kind: "at", at: at(date, time) };
      const blockers: ShareBlocker[] = [];
      if (entry.files.length === 0 && !TEXT_POSTS.has(entry.platform)) blockers.push("media-missing");
      if (filesOf(entry).some((f) => input.missingFiles.has(fileKeyOf(brand, content.id as ContentId, f.path)))) blockers.push("file-missing");
      if (!account) blockers.push("account-missing");
      out.push({
        id,
        content,
        brand,
        platform: entry.platform,
        entry,
        account,
        plannedAt,
        status: statusOf(plannedAt, records.get(id), input.now, input.lateAfterMin ?? DEFAULT_SETTINGS.reminderInterval),
        blockers,
      });
    }
  }
  return out;
}

export const plannedDate = (s: Share): LocalDate => (s.plannedAt.kind === "at" ? dateOf(s.plannedAt.at) : s.plannedAt.date);

export type TodayGroups = {
  readonly late: readonly Share[];
  readonly upcoming: readonly Share[];
  readonly unscheduled: readonly Share[];
  readonly finished: readonly Share[];
};

const sortKey = (s: Share): number => (s.plannedAt.kind === "at" ? s.plannedAt.at : Number.MAX_SAFE_INTEGER);
const finishedAt = (s: Share): number => (s.status.kind === "done" || s.status.kind === "skipped" ? s.status.at : 0);
const byContent = (a: Share, b: Share) =>
  a.content.id.localeCompare(b.content.id) || FORMATS.indexOf(a.platform) - FORMATS.indexOf(b.platform) || a.id.localeCompare(b.id);
const byTime = (a: Share, b: Share) => sortKey(a) - sortKey(b) || byContent(a, b);

export function todayGroups(shares: readonly Share[], today: LocalDate): TodayGroups {
  const late: Share[] = [];
  const upcoming: Share[] = [];
  const unscheduled: Share[] = [];
  const finished: Share[] = [];
  for (const s of shares) {
    const day = plannedDate(s);
    const k = s.status.kind;
    if (k === "late") late.push(s);
    else if (k === "done" || k === "skipped") {
      if (day === today) finished.push(s);
    } else if (s.plannedAt.kind === "unscheduled") {
      if (day <= today) unscheduled.push(s);
    } else if (day === today || k === "due") upcoming.push(s);
  }
  return {
    late: late.sort(byTime),
    upcoming: upcoming.sort(byTime),
    unscheduled: unscheduled.sort(byContent),
    finished: finished.sort((a, b) => finishedAt(a) - finishedAt(b) || byContent(a, b)),
  };
}

export function lateCount(shares: readonly Share[], brand: BrandId): number {
  return shares.filter((s) => s.brand === brand && s.status.kind === "late").length;
}
