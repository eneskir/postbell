import type { Browser, NamedProfile } from "../../core/browsers.ts";
import type { GuideId } from "../../core/guides.ts";
import type { FileLabel } from "../../core/panel-steps.ts";
import type { Preview } from "../../core/preview.ts";
import type { AltName, CardPicture, CardText, CreditField, CreditGap, Limited, TargetPlace } from "../../core/approval-card.ts";
import type { Missing, Trouble } from "../../core/page-edit.ts";
import type { PageCheck } from "../../core/pages.ts";
import { NOTE_LIMITS } from "../../core/decision.ts";
import type { HistoryLine } from "../../core/decision-history.ts";
import type { CardChanges, Since } from "../../core/card-changes.ts";
import type { WriteFailure } from "../../core/decision-write.ts";
import type { DraftProblem } from "../../core/draft.ts";
import type { ContentFile, EntryPlatform, Language, ManifestError, Platform, Rights, Work } from "../../core/manifest.ts";
import type { SetupStep } from "../../core/accounts.ts";
import type { ContentGroup, ContentTag } from "../../core/contents.ts";
import type { HistoryFilter } from "../../core/history.ts";
import type { LinkProblem } from "../../core/post-link.ts";
import { RIGHTS, STANDINGS, type Standing } from "../../core/approval.ts";
import type { AiSwitch, Effect, Failed, Measure } from "../../core/platform-rules.ts";
import type { PackageRejection, Review } from "../../core/packages.ts";
import type { PortErrorCode } from "../../core/port.ts";
import type { ReminderInterval, StartScreen } from "../../core/settings.ts";
import { networkOf, plannedDate, type Network, type PlannedAt, type Share, type ShareRecord, type TodayGroups, type TwoStep } from "../../core/shares.ts";
import type { Hidden } from "../../core/text-checks.ts";
import { DAY, dateOf, formatTime, timeOf, weekOf, type LocalDate, type LocalMs, type TimeOfDay } from "../../core/time.ts";
import type { BrandProblem } from "../../core/today.ts";
import type { StickerName } from "../assets.gen.ts";
import { coded } from "./coded.ts";
import { duration } from "./tr.ts";
import type { Unmade } from "../page-make.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);

// The two Englishes differ only here, in the order of a date and in the clock: US «Thursday, November 12 · 2:20 PM», UK
// «Thursday 12 November · 14:20».
function dates(uk: boolean) {
  const meridiem = !uk;
  // «2:20 PM», «12:05 AM»; the UK keeps the 24-hour clock.
  const clock = (t: TimeOfDay) => {
    if (!meridiem) return formatTime(t);
    const h = Math.floor(t / 60);
    return `${h % 12 === 0 ? 12 : h % 12}:${String(t % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  // «November 12», «12 November».
  const monthDay = (d: Date) => (uk ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`);
  // «Nov 24», «24 Nov».
  const shortMonthDay = (d: Date) => (uk ? `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}` : `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`);
  // «Thursday, November 12», «Thursday 12 November».
  const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]}${uk ? "" : ","} ${monthDay(d)}`;
  // «Sun, Nov 22», «Sun 22 Nov».
  const shortDay = (d: Date) => `${SHORT_DAYS[d.getUTCDay()]}${uk ? "" : ","} ${shortMonthDay(d)}`;
  // «November 3, 2025», «3 November 2025».
  const withYear = (date: string, year: number | string) => `${date}${uk ? "" : ","} ${year}`;

  // «tomorrow», else «on Thursday, November 12».
  const dayAfter = (day: LocalDate, today: LocalDate) => (daysFrom(today, day) === 1 ? "tomorrow" : `on ${fullDay(utc(day))}`);

  // The day of a content's next post, short for its narrow cell: «Next» for today, «Yesterday», «Tomorrow», the weekday
  // within the next week, else «Nov 24».
  function dayWord(day: LocalDate, today: LocalDate): string {
    const diff = daysFrom(today, day);
    const d = utc(day);
    if (diff === 0) return "Next";
    if (diff === -1) return "Yesterday";
    if (diff === 1) return "Tomorrow";
    return diff > 1 && diff < 7 ? (DAYS[d.getUTCDay()] ?? "") : shortMonthDay(d);
  }

  // «November 9-15, 2026», «November 30-December 6, 2026», in the UK «9-15 November 2026»; `year` false leaves the year
  // out, but a range across two years names both.
  function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
    const [a, b] = [utc(first), utc(last)];
    const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
    if (ay !== by) return `${withYear(monthDay(a), ay)}-${withYear(monthDay(b), by)}`;
    const range = a.getUTCMonth() !== b.getUTCMonth() ? `${monthDay(a)}-${monthDay(b)}` : uk ? `${a.getUTCDate()}-${monthDay(b)}` : `${monthDay(a)}-${b.getUTCDate()}`;
    return year ? withYear(range, by) : range;
  }

  // When a decision was given: «today at 2:20 PM», «yesterday at 9:40 PM», else «December 5 at 9:40 PM»; another year
  // adds it.
  function decidedAt(at: LocalMs, today: LocalDate): string {
    const day = dateOf(at);
    const diff = daysFrom(day, today);
    const date = diff === 0 ? "today" : diff === 1 ? "yesterday" : day.slice(0, 4) === today.slice(0, 4) ? monthDay(new Date(at)) : withYear(monthDay(new Date(at)), day.slice(0, 4));
    return `${date} at ${clock(timeOf(at))}`;
  }
  // The same in a sentence: a date takes «on».
  const decidedOn = (at: LocalMs, today: LocalDate) => {
    const when = decidedAt(at, today);
    return when.startsWith("today") || when.startsWith("yesterday") ? when : `on ${when}`;
  };

  return { clock, meridiem, monthDay, fullDay, shortDay, withYear, dayAfter, dayWord, dateRange, decidedAt, decidedOn };
}

// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "Can't write to the brand's folder. Make sure it isn't read-only and no other program has the post's files open.";
    case "post-disk-full":
      return "The disk is full. Free up some space and try again.";
    case "post-changed":
      return "It changed outside this form while you had it open. Copy the text you want to keep, then open the new version.";
    case "file-missing":
      return "A file you added was moved or changed. Remove it and add it again.";
    default:
      return "Try again.";
  }
}

const count = new Intl.NumberFormat("en-US");
// «1 post», «1,204 posts».
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;

const NO_TIME = "--:--";
const TAGS = { due: "Due now", skipped: "Skipped", fileMissing: "File missing", scheduled: "Scheduled", stale: "Update there" } as const;

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} ${d === 1 ? "day" : "days"}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

const FORMATS = {
  x: "X",
  "instagram-reels": "Instagram Reels",
  "instagram-post": "Instagram Post",
  threads: "Threads",
  facebook: "Facebook",
  bluesky: "Bluesky",
  tiktok: "TikTok",
  "youtube-shorts": "YouTube Shorts",
  pinterest: "Pinterest",
} satisfies Record<Platform, string>;
// Where room is short (the calendar's compact card, the panel bar); each name still tells the platform.
const SHORT_FORMATS = {
  x: "X",
  "instagram-reels": "Reels",
  "instagram-post": "Instagram",
  threads: "Threads",
  facebook: "Facebook",
  bluesky: "Bluesky",
  tiktok: "TikTok",
  "youtube-shorts": "Shorts",
  pinterest: "Pinterest",
} satisfies Record<Platform, string>;

const BROWSER_NAMES = { chrome: "Chrome", edge: "Edge", brave: "Brave", vivaldi: "Vivaldi" } satisfies Record<Browser, string>;
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (not found)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", facebook: "Facebook", bluesky: "Bluesky", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "English", tr: "Turkish" } satisfies Record<Language, string>;
const FILE_LABELS = { image: "Image", page: "Page", video: "Video", "video-cover": "Video cover" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Image 3 was moved…», «Pages 2 and 3 were moved…», «Video and Video cover were moved…».
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  if (rest.length === 0) return `${fileLabel(first)} was moved or deleted.`;
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS[first.kind]}s ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))} were moved or deleted.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "None", app: "Authenticator app", sms: "SMS", email: "Email", key: "Security key" };

// «X», «X and Instagram», «X, Instagram and TikTok».
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) =>
  andList([
    "This account",
    ...(hasTimes ? ["its posting times"] : []),
    ...(secret ? [secret === "password" ? "its password in the vault" : "its backup codes in the vault"] : []),
  ]);

// «an X account», «a TikTok account»: the article follows the name's first sound.
const ARTICLES = { x: "an", instagram: "an", threads: "a", facebook: "a", bluesky: "a", tiktok: "a", youtube: "a", pinterest: "a" } satisfies Record<Network, "a" | "an">;
// What an account on the network is called: on Facebook it is a Page.
const ACCOUNT_NAMES = { ...NETWORK_NAMES, facebook: "Facebook Page" } satisfies Record<Network, string>;
const accountNoun = (n: Network) => (n === "facebook" ? ACCOUNT_NAMES[n] : `${NETWORK_NAMES[n]} account`);
const anAccount = (n: Network) => `${ARTICLES[n]} ${accountNoun(n)}`;
const accountLabel = (n: Network, language: Language | null) => (language ? `${ACCOUNT_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]);

// A card section's name: the format's short name, and YouTube for a long video.
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Image",
  cover: "Cover",
  note: "Note page",
  main: "Main image",
  detail: "Detail",
  card: "Card",
  thumbnail: "Video cover",
  video: "Video",
  page: "Page",
} satisfies Record<AltName["role"], string>;

// «Cover», «Note page 2», «Video 2», a work's second picture «Image 1b».
const fileName = (name: AltName) => `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «Page 2», «Pages 2 and 4».
const pageNames = (pages: readonly number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${andList(pages.map(String))}`;
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// A Threads thread is written in one window as «Post 1», «Post 2»; X and Bluesky take a post and its replies.
const postName = (p: EntryPlatform) => (p === "threads" ? "Post 1" : p === "x" || p === "bluesky" ? "Post" : "Caption");
const replyName = (p: EntryPlatform, i: number) => (p === "threads" ? `Post ${i + 2}` : `Reply ${i + 1}`);

// The networks a file is posted on: by name, as «every platform» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n]);
  if (others.length === 0) return networks.length > 2 ? "every platform" : andList(names(networks));
  return others.length < networks.length ? `not on ${orList(names(others))}` : andList(names(networks));
};
const orList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} or ${parts.at(-1)}`);

// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const of = (c: { n: number; max: number | null; quiet?: boolean }, one: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [plural(c.n, one), false] : [`${count.format(c.n)} / ${count.format(c.max)} ${one}s`, c.n > c.max];
  return [
    ...(f.pages ? [[plural(f.pages.n, !f.pages.images ? "file" : f.pages.n === 1 ? "image" : "page"), false] as const] : []),
    ...(f.photos ? [of(f.photos, "image")] : []),
    ...(f.hashtags ? [of(f.hashtags, "hashtag")] : []),
    f.length.max === null ? ([plural(f.length.n, "character"), false] as const) : ([`${count.format(f.length.n)} / ${count.format(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const RIGHTS_NAMES = { "public-domain": "Public domain", own: "Own work", recent: "Recent work" } satisfies Record<Rights, string>;
const CREDIT_FIELDS = { maker: "maker", title: "title", year: "year", source: "source" } satisfies Record<CreditField, string>;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// «1 own work», «2 recent works»; public domain takes no plural.
const MIX_WORDS = { "public-domain": () => "public domain", own: (n: number) => (n === 1 ? "own work" : "own works"), recent: (n: number) => (n === 1 ? "recent work" : "recent works") } satisfies Record<Rights, (n: number) => string>;
const TALLY_WORDS = { approved: "approved", pending: "awaiting approval", revision: "with changes requested", held: "on hold" } satisfies Record<Standing, string>;
const STATUS = {
  approved: "Approved",
  pending: "Awaiting approval",
  changed: "Changed",
  unchecked: "Couldn't read",
  revision: "Changes requested",
  held: "On hold",
} satisfies Record<Review["kind"], string>;

const DECIDED = { approved: "You approved it", revision: "You requested changes", held: "You put it on hold" } as const;
const WRITE_FAILED = "Can't write to the content folder. Make sure its drive is\u00a0connected and the folder isn't read-only.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "Can't write to the decision file in the item's folder. Make sure no other program has it open, and that the file and the folder aren't read-only.";
    case "decision-disk-full":
      return "The disk is full. Free up some space and try again.";
    case "decision-changed":
      return "This item's decision was changed from outside this window while you had it open. The card is\u00a0up to date now, so check it again.";
    case "package-changed":
      return "The content changed while you had it open. The card is\u00a0up to date now, so check it again.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "The files add up to more than 8 GB, too much for Postbell to check. Replace them with smaller ones.";
    case "credit-missing":
      return "Some credit details are missing, so the content can't be approved yet.";
    case "decision-nothing-to-undo":
      return "There's no decision to undo.";
    case "decision-invalid":
      return "Couldn't prepare your decision for saving.";
    case "folder-read":
      return "Couldn't read the item's files. If another program has them open, close it.";
    case "decision-rows":
    case "decision-size":
      return "The decision history for this item is full, so no more decisions can be saved for it.";
    default:
      return WRITE_FAILED;
  }
}


// File size in base 1024 like Windows Explorer; one decimal below 10.
const SIZE_UNITS = [
  ["GB", 1024 ** 3],
  ["MB", 1024 ** 2],
  ["KB", 1024],
] as const;
function fileSize(bytes: number): string {
  for (const [unit, factor] of SIZE_UNITS) {
    if (bytes < factor) continue;
    const v = bytes / factor;
    return `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ${unit}`;
  }
  return plural(bytes, "byte");
}

// Width / height as the platforms write it: «9:16» when it is a ratio of small whole numbers, else «1.91:1» or «1:2.35».
function ratio(value: number): string {
  for (let d = 1; d <= 32; d++) {
    const n = Math.round(value * d);
    if (n >= 1 && n <= 32 && Math.abs(value * d - n) < 1e-9) return `${n}:${d}`;
  }
  const two = (v: number) => String(Math.round(v * 100) / 100);
  return value >= 1 ? `${two(value)}:1` : `1:${two(1 / value)}`;
}

const MEASURES = { text: "text", hashtags: "hashtags", duration: "length", ratio: "aspect ratio", "short-side": "resolution", size: "size" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "the rest is cut off",
  "one-topic": "only one becomes a topic",
  "extra-hidden": "the rest aren't shown",
  "all-ignored": "none of them count",
  "not-short": "it won't count as a Short",
  refused: "it won't upload",
  "may-refuse": "it may not upload",
} satisfies Record<Effect, string>;
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : m === "short-side" ? `${v}p` : count.format(v));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// «Hashtags 7 / 5: the rest aren't shown.» The bound is the end the value is past; a ratio shows its whole range, «3:1 (allowed 1:2 to 1.91:1)».
function failedCheck(f: Failed): string {
  const label = capital(MEASURES[f.measure]);
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)}: a landscape video won't count as a Short.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  if (f.measure === "ratio" && f.min !== undefined && f.max !== undefined) return `${label} ${fmt(f.value)} (allowed ${ratio(f.min)} to ${ratio(f.max)}): ${EFFECTS[f.effect]}.`;
  const bound = f.min !== undefined && f.value < f.min ? `at least ${fmt(f.min)}` : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound}: ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its English name on the platform.
const AI_CONTROLS = {
  setting: (name: string) => `Turn on the "${name}" setting`,
  question: (name: string) => `Answer "Yes" to "${name}"`,
  toggle: (name: string) => `Turn on "${name}"`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["Postbell is still open", "Close Postbell and try again."],
  SETUP_WRITE_FAILED: ["Couldn't write the files", "Make sure the disk has free space, then try again."],
  SETUP_DATA_MOVE_FAILED: ["Couldn't move Postbell's data", "Close any window that has the folder open, then try again."],
  SETUP_SHORTCUT_FAILED: ["Couldn't create the shortcut", "Try again. If it keeps happening, restart your computer."],
  SETUP_REGISTRY_FAILED: ["Couldn't write to the Windows registry", "Try again. If it keeps happening, restart your computer."],
  SETUP_OPEN_FAILED: ["Postbell didn't open", "Open Postbell from the Start menu."],
  UNINSTALL_DIR_LOCKED: ["Couldn't delete the install folder", "Close any window that has the folder open, then try again."],
  UNINSTALL_DATA_LOCKED: ["Couldn't delete Postbell's data", "Close any window that has the folder open, then try again."],
  UNINSTALL_VAULT_FAILED: ["Couldn't delete the saved passwords", "Try again."],
  UNINSTALL_SHORTCUT_FAILED: ["Couldn't delete the shortcut", "Try again."],
  UNINSTALL_REGISTRY_FAILED: ["Couldn't remove Postbell from the Windows registry", "Try again."],
};

// English (US) and English (UK): one text, two ways to write a date and a time.
function english(locale: "en-US" | "en-GB") {
  const { clock, meridiem, monthDay, fullDay, shortDay, withYear, dayAfter, dayWord, dateRange, decidedAt, decidedOn } = dates(locale === "en-GB");
  // A plan inside a sentence.
  const planned = (p: PlannedAt) => (p.kind === "at" ? `${monthDay(new Date(p.at))}, ${clock(timeOf(p.at))}` : `${monthDay(utc(p.date))}, no time`).replaceAll(" ", "\u00a0");
  return {
    locale,
    // A time of day as this language writes it, and whether its time field reads AM and PM.
    time: clock,
    meridiem,
    codeLine: (code: string) => `Error code: ${code.toLowerCase().replaceAll("_", "-")}`,
    loading: "Loading",
    sharesLoading: "Loading posts…",
    version: (v: string) => `Version ${v}`,
    appInfoError: (code: string) => coded("Couldn't read the version. Close the app and open it again.", code),
    delay,
    lateBadge: (n: number) => `${n} late`,
    pendingBadge: (n: number) => count.format(n),
    todaySummary: (total: number, late: number, unscheduled = 0) => {
      const parts = [plural(total, "post")];
      if (late) parts.push(`${count.format(late)} late`);
      if (unscheduled) parts.push(`${count.format(unscheduled)} with no time set`);
      return `${parts.join(", ")}.`;
    },
    page: {
      home: "Home",
      today: "Today",
      contents: "Content",
      calendar: "Calendar",
      approval: "Approval",
      goApproval: (n?: number) => (n === undefined ? "Go to Approval" : `Go to Approval (${count.format(n)})`),
      accounts: "Accounts",
      history: "History",
      settings: "Settings",
      brandNew: "Add brand",
      brandSettings: "Brand settings",
      help: "Help",
      board: "Board",
    },
    nav: {
      label: "Navigation",
      // The narrow menu shows no count beside a name, so its tooltip says it.
      lateTip: (name: string, late: number) => `${name} · ${late} late`,
      collapse: "Collapse",
      expand: "Expand",
      resize: "Menu width",
      groupAdd: (group: string) => `Add a brand to ${group}`,
      groupMenu: (group: string) => `${group} group menu`,
      brandMenu: (brand: string) => `${brand} menu`,
      groupName: "Group name",
      rename: "Rename",
      newGroup: "New group",
      removeGroup: "Delete group",
      moveToGroup: "Move to group",
      ungroup: "Remove from group",
      removeBrand: "Remove brand…",
      saveError: (code: string) => coded("Couldn't save the change. It will be lost when Postbell closes.", code),
    },
    crumbs: "Breadcrumb",
    window: { minimize: "Minimize", maximize: "Maximize", close: "Close" },
    panel: { label: "Details", close: "Close panel" },
    nowLine: (ms: LocalMs) => `${fullDay(new Date(ms))} · ${clock(timeOf(ms))}`,
    store: {
      errorTag: "Couldn't load",
      errorTitle: "Can't open your post records",
      errorBody: (code: string) => coded("Postbell couldn't read the file it keeps them in. Try again, or restart the app if it keeps happening.", code),
      newerBody: coded("A newer version of Postbell wrote these records. Update the app and restart it.", "store-newer-version"),
      retry: "Try again",
      openSettings: "Open Settings",
      emptyTitle: "No brands yet",
      emptyBody: "Add a brand and choose its content folder. Its posts will show up here.",
    },
    brandForm: {
      groupBrand: "Brand",
      name: "Name",
      sticker: "Sticker",
      stickerCurrent: (name: string) => `Current sticker: ${name}`,
      stickerPick: "Choose another",
      stickerMenu: "Stickers",
      folder: "Content folder",
      folderHelp: "The folder that holds content ready to post. You can't create the brand without it.",
      folderNone: "None chosen",
      folderPick: "Choose folder…",
      folderChange: "Change…",
      groupAccounts: "Accounts",
      accountsLater: "You can add accounts later.",
      create: "Create brand",
      cancel: "Cancel",
      nameTaken: "A brand with this name already exists.",
      folderTaken: (brand: string) => `${brand} already uses this folder.`,
      dialogError: (code: string) => coded("Couldn't open the folder picker. Try again.", code),
      folderHelpSettings: "The folder that holds content ready to post.",
      groupTimes: "Posting times",
      timeRow: (handle: string, format: string) => `${handle} · ${format}`,
      timeEmpty: NO_TIME,
      timeInvalid: meridiem ? "Enter a time between 12:00 AM and 11:59 PM." : "Enter a time between 00:00 and 23:59.",
      timesNoAccounts: "Add an account to set its posting times here.",
      groupRemove: "Remove",
      remove: "Remove brand",
      removeHelp: "Removes the brand and its records from Postbell. Its content folder and files aren't touched.",
      removeOpen: "Remove…",
    },
    // A post that names an account of another brand, on its approval card and in the share panel.
    foreign: {
      title: "This post names another brand's account",
      line: (brand: string, handle: string) => `${handle} belongs to ${brand}.`,
    },
    // The label standing in a post's text for characters that do not show, and the line under the text.
    hidden: {
      label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "text direction" : "hidden"}${n > 1 ? ` ×${n}` : ""}`,
      note: (n: number) => `${plural(n, "hidden character")} in this text. Copying takes ${n === 1 ? "it" : "them"} along.`,
    },
    // A post that repeats one already shared, on its approval card and in the share panel.
    repeat: {
      same: "You already shared this text",
      similar: "You shared a very similar text",
      line: (title: string, p: Platform, at: LocalMs) => `"${title}", ${FORMATS[p]}, ${monthDay(new Date(at))}.`,
      noRepost: `You marked it "Don't repost".`,
    },
    // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
    help: {
      guidesGroup: "AI guides",
      eyebrow: "AI guide",
      copyRequest: "Copy request",
      requestNote: "Paste it into an AI app connected to Postbell. The app reads the guide itself.",
      connect: "Connect an AI app",
      request: (id: GuideId) => `Help me with Postbell's guide "${id}". Read it with get_guide {"id": "${id}"}, then agree on its choices with me before you build anything.`,
      guides: {
        "brand-rules": {
          title: "Rules for a brand",
          summary: "Your AI app suggests what a brand's pictures and texts should be like, and you decide.",
          steps: [
            { title: "The AI app looks at your posts", body: "It reads the posts you approved and the notes you wrote on others." },
            { title: "It suggests short rules", body: "What the brand is, its pictures, its writing and what to\u00a0avoid. You correct them in the chat." },
            { title: "You accept them", body: "The suggestion waits in Brand settings, under Brand rules, until you accept it." },
            { title: "New posts start from the rules", body: "AI apps get the rules before they make a post. If\u00a0no\u00a0picture fits, they are told to ask\u00a0you." },
          ],
        },
        "carousel-pages": {
          title: "Pages for a carousel",
          summary: "Your AI app writes the pages, and Postbell turns them into images in your brand's look.",
          steps: [
            { title: "You choose a look once", body: "In Brand settings, under Page design. Without\u00a0a\u00a0choice, Postbell uses its Photo look." },
            { title: "You plan the post with the AI app", body: "The topic, the number of pages and the photos. A\u00a0post has at most 20\u00a0pages." },
            { title: "The AI app writes and checks", body: "It sends the texts and photos, looks at the finished pages and corrects mistakes." },
            { title: "The post comes to the Approval page", body: "You see every page there, and can change its text and photo yourself. You\u00a0make the final call." },
          ],
        },
        "news-collector": {
          title: "Collect news for a brand",
          summary: "Your AI app scans sources and drafts posts from what it picks.",
          steps: [
            { title: "You decide together", body: "The field, the language, how many posts a day and 5\u00a0to 20\u00a0sources." },
            { title: "The AI app writes a script", body: "It runs on your computer. Postbell does not run it." },
            { title: "You see the list", body: "The 30 best stories come as a short list with their links." },
            { title: "Drafts land on Approval", body: "The AI app opens each story's original source first. You\u00a0make the final call." },
          ],
        },
        "phone-alerts": {
          title: "Phone alert for waiting posts",
          summary: "When posts wait for approval, your phone shows only how many.",
          steps: [
            { title: "You pick a phone app", body: "A free app that shows alerts. You install it yourself." },
            { title: "The AI app sets up a channel", body: "Its name is long and random. Keep it to yourself: anyone who knows it may read the alerts." },
            { title: "The AI app writes a script", body: "It only counts waiting posts. It cannot change them." },
            { title: "You try it once", body: "If the test alert arrives, choose when it checks. Your\u00a0computer must be on." },
          ],
        },
      },
    },
    rules: {
      group: "Brand rules",
      lead: "AI apps read these rules before they make a post for this brand.",
      names: { about: "About the brand", pictures: "Pictures", sources: "Where pictures come from", writing: "Writing", avoid: "What to avoid" },
      help: { about: "What the brand is and who it speaks to", pictures: "What the pictures are like, such as realistic photos in daylight", writing: "Tone, length and words the brand uses", avoid: "What the brand never shows or says" },
      sourcesHelp: "If you choose none, AI apps ask you each time.",
      sourceNames: { own: "My own files", web: "The internet", ai: "Made with AI" },
      askEachTime: "Ask me each time",
      proposal: "An AI app suggests a change",
      now: (rule: string) => `Now: ${rule}`,
      removes: "Removes this rule",
      accept: "Use it",
      decline: "No, thanks",
      accepted: "Brand rules changed.",
      declined: "Suggestion turned down.",
      changed: "Last change by an AI app",
      undone: "The change was undone.",
    },
    snippets: {
      group: "Snippets",
      add: "Add a snippet",
      help: "Text you use again and again, such as a signature or hashtags.",
      addButton: "Add",
      edit: "Edit",
      name: "Name",
      namePlaceholder: "Signature",
      nameEmpty: "Enter a name.",
      nameTaken: "A snippet with this name already exists.",
      text: "Text",
      textEmpty: "Enter the text.",
      always: "AI apps end every post with this",
      save: "Save",
      cancel: "Cancel",
      remove: "Delete",
      removed: (name: string) => `${name} deleted.`,
    },
    look: {
      group: "Page design",
      start: "Starting look",
      reset: "Reset changes",
      wasReset: "Changes reset.",
      replaced: "The new look replaced your changes.",
      looks: { photo: "Photo", poster: "Poster", book: "Book" },
      size: "Page size",
      placement: "Photo placement",
      placementHelp: "On covers and large photo pages",
      placements: { full: "Fills the page", edge: "To the page edges", framed: "Inside margins" },
      font: "Font",
      fontMissing: "This font isn't on this computer. Choose another one.",
      colors: { paper: "Background", ink: "Text", soft: "Photo credit", strong: "Background of big number pages", onStrong: "Text on big number pages" },
      strongEdge: "Background of covers and big number pages",
      onStrongEdge: "Text on covers and big number pages",
      darker: "Hard to read on its background. Try a darker color.",
      lighter: "Hard to read on its background. Try a lighter color.",
      swatch: (name: string) => `Choose a color: ${name}`,
      logo: "Logo on covers",
      logoNone: "No logo",
      logoPick: "Choose file…",
      logoRemove: "Remove",
      logoInvalid: "Postbell can't use this file. Choose a PNG, JPG, WebP or SVG image of 5\u00a0MB or less.",
      logoMissing: "The logo file is no longer in the brand's folder. Choose\u00a0a\u00a0logo again.",
      logoFailed: (code: string) => coded("Couldn't save the logo in the brand's folder. Make sure the folder isn't read-only.", code),
      preview: "Preview with sample pages",
      kinds: { cover: "Cover", photo: "Large photo", "text-photo": "Text and photo", number: "Big number", "whole-photo": "Whole photo", text: "Text only" },
    },
    removeBrand: {
      title: (brand: string) => `Remove ${brand}?`,
      body: (accounts: number) =>
        `${accounts > 0 ? `The brand, ${accounts === 1 ? "its account" : `its ${plural(accounts, "account")}`} with any saved passwords, its History and its Board` : "The brand, its History and its Board"} will be\u00a0permanently deleted from Postbell. The brand's content folder and files won't be touched.`,
      confirm: "Remove brand",
      cancel: "Cancel",
    },
    accounts: {
      summary: (total: number, missing: number) =>
        missing === 0 ? `${plural(total, "account")}.` : missing === total ? `${plural(total, "account")} to add.` : `${plural(total, "account")}, ${count.format(missing)} still to add.`,
      loading: "Loading accounts…",
      head: { network: "Platform", handle: "Username", email: "Email", passwordLabel: "Password", twoStep: "2-step" },
      network: (n: Network) => ACCOUNT_NAMES[n],
      language: (l: Language) => LANGUAGE_NAMES[l],
      // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
      label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]),
      none: "–",
      // Table cell: whether the account has 2-step verification; empty when the user has not said.
      twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Off" : "On"),
      twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
      twoStepUnset: "Not set",
      passwordHidden: "••••••••",
      via: (n: "instagram" | "facebook") => `Via ${NETWORK_NAMES[n]}`,
      viaProfile: "Via your Facebook profile",
      openPage: "Open the Page",
      pageHint: "The Page has no password of its own. Sign in with your Facebook profile, then switch to the Page.",
      unreadable: "Couldn't read",
      codesStored: (n: number) => `${plural(n, "code")} in the vault`,
      vaultError: (code: string) => coded("Can't open the password vault. You can still see your accounts, but not their passwords.", code),
      retry: "Try again",
      stepPassword: "1 · Get the password",
      stepOpen: "2 · Open the platform",
      open: "Open platform",
      copy: "Copy password",
      show: "Show password",
      hide: "Hide password",
      openNetwork: (n: Network) => `Open ${NETWORK_NAMES[n]}`,
      revealNote: "The password is hidden again after 30 seconds. A copied password is also cleared from the clipboard.",
      vaultErrorNote: "Copying the password needs the vault. You can still open the platform without it.",
      copied: "Password copied. It will be cleared from the clipboard in 30 seconds.",
      copyFailed: (code: string) => coded("Couldn't copy the password.", code),
      revealFailed: (code: string) => coded("Couldn't read the password.", code),
      openFailed: (code: string) => coded("Couldn't open the platform.", code),
      add: "Add account",
      emptyTitle: "Add your first account",
      emptyBody: "Each post shows up under the account it's for.",
      eyebrowNew: "Add account",
      eyebrowEdit: "Edit account",
      eyebrowView: "Account",
      detail: { language: "Language", pageLink: "Page link", opensIn: "Opens in", email: "Email", passwordLabel: "Password", twoStep: "2-step", codes: "Backup codes", recoveryEmail: "Recovery", note: "Note" },
      editDetails: "Edit details",
      openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
      newTitle: (n: Network, language: Language | null) => (n === "facebook" ? `Add ${accountLabel(n, language)}` : `Add ${accountLabel(n, language)} account`),
      // `name`: the handle, or a Page's name.
      editTitle: (name: string, n: Network) => `${name} · ${ACCOUNT_NAMES[n]}`,
      fieldNetwork: "Platform",
      fieldHandle: "Username",
      fieldPageName: "Page name",
      fieldPageLink: "Page link",
      pageLinkEmpty: "Enter the Page's link. It's the address you see when the Page is open.",
      pageNote: "A Page has no password of its own: you open it from your Facebook profile.",
      fieldLanguage: "Content language",
      fieldOpensIn: "Browser",
      defaultBrowser: "Default browser",
      // «Brave, Initech»; `name` is null when the browser no longer has the profile.
      profile: (p: NamedProfile) => profileText(p),
      fieldEmail: "Email",
      fieldPassword: "Password",
      fieldCodes: "Backup codes",
      passwordKeep: "Type a new one to change it",
      codesKeep: (n: number) => `${plural(n, "code")} in the vault. Type new ones to replace them.`,
      codesPlaceholder: "One code per line",
      vaultNote: "The password and codes stay in this computer's vault.",
      vaultWriteFailed: (code: string) => coded("Couldn't write the password to the vault, so the account wasn't saved.", code),
      vaultTooLarge: "The password and codes don't fit in the vault. Remove some codes.",
      vaultRemoveFailed: (code: string) => coded("The account was removed, but its password couldn't be deleted from the vault.", code),
      fieldTwoStep: "2-step verification",
      fieldRecoveryEmail: "Recovery email",
      fieldNote: "Note",
      optional: (label: string) => `${label} (optional)`,
      handleEmpty: "Enter the username. It's the name you'll see this account under.",
      handleTaken: "This account is already added.",
      languageTaken: (n: Network, by: string) => `${by} is already your ${accountNoun(n)} for this language. You can add one ${accountNoun(n)} per language.`,
      save: "Save account",
      saveEdit: "Save",
      cancel: "Cancel",
      removeOpen: "Remove account…",
      added: (handle: string) => `${handle} added.`,
      removed: (handle: string) => `${handle} removed.`,
    },
    removeAccount: {
      title: (handle: string, n: Network) => `Remove ${handle} · ${ACCOUNT_NAMES[n]}?`,
      body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) =>
        `${removedParts(hasTimes, secret)} will be permanently deleted from Postbell. Nothing\u00a0changes on ${NETWORK_NAMES[n]} itself.`,
      confirm: "Remove account",
      cancel: "Cancel",
    },
    // Settings › Notifications and App (`settings/V1 · default`, `· change-open`).
    settings: {
      notifyGroup: "Notifications",
      notifyOnTime: "Notify me when it's time to post",
      reminder: "Remind me of late posts",
      reminderNote: "Postbell reminds you when a post is this late.",
      reminderOption: (min: ReminderInterval) => `After ${delay(min)}`,
      morning: "Send a morning summary",
      morningNote: "One notification with the day's posts.",
      morningTime: "Morning summary time",
      appGroup: "App",
      language: "Language",
      languageSystem: "Same as Windows",
      startScreen: "Start page",
      startScreenOption: { home: "Home", last: "Where you left off" } satisfies Record<StartScreen, string>,
      closeToTray: "Minimize to tray when closed",
      closeToTrayNote: "Notifications keep coming.",
      shortcuts: "Keyboard shortcuts",
      shortcutsNote: "In the share panel, Ctrl+C copies the caption, Ctrl+O opens the share page and Ctrl+Enter marks the post as shared. In History, Ctrl+F searches.",
      aiGroup: "Prepare posts with AI",
      aiTerminalNote: "Run this once in a terminal. Then ask it for a post. It shows up on Approval.",
      aiDesktopNote: "In Settings > Developer > Edit Config, paste it inside \"mcpServers\", then restart Claude.",
      aiCopyCommand: "Copy command",
      aiCopyConfig: "Copy setting",
      aiAnywhere: "Let AI apps use files and folders anywhere on this computer",
      aiAnywhereNote: "An AI app could then copy your files to any folder, including shared ones.",
      aiRules: "Let AI apps save brand rules you agree to in the chat",
      aiRulesNote: "Postbell can't see your chat, so it trusts what the AI app says. You can undo the last change in the brand's settings.",
      launchAtLogin: "Open when Windows starts",
      launchAtLoginNote: "Opens in the background.",
      launchAtLoginFailed: (code: string) => coded("Couldn't save the startup setting. You can turn Postbell on in Windows Settings > Apps > Startup.", code),
      launchAtLoginBlocked: "Postbell is turned off in Windows startup apps. Turn it on in Settings > Apps > Startup.",
      removeAll: "Delete all data",
      removeAllNote: "Uninstalling Postbell from Windows keeps saved passwords. Delete them here first.",
      removeAllOpen: "Delete all…",
      removeAllButton: "Delete all",
      removeAllTitle: "Delete all data?",
      removeAllBody: "Brands, accounts, saved passwords and History are deleted from this computer, and Postbell closes. Content folders aren't touched. This can't be undone.",
      removeAllFailed: (code: string) => coded("Couldn't delete all data.", code),
      recovery: "Couldn't read your records, so the rest of Settings is off. If you exported your records before, import that file to turn it back on.",
      dataGroup: "Data",
      data: "Brands, accounts, posting times and History",
      dataNote: "Passwords aren't included. Back up the vault for those. The file is saved unencrypted.",
      export: "Export…",
      import: "Import…",
      exported: (name: string) => `Data saved: ${name}`,
      exportFailed: (code: string) => coded("Couldn't save the file.", code),
      importFailed: (code: string) => coded("Couldn't open the file.", code),
      importNotData: "This file isn't Postbell data. Choose a file you saved with Export.",
      importNewer: "This file is from a newer version of Postbell. Update Postbell first.",
      importTitle: "Import data?",
      importBody: "Your brands, accounts, posting times, History and settings will be replaced with the ones in the file. Passwords and the vault backup won't change.",
      importConfirm: "Import",
      importCancel: "Cancel",
      imported: "Data imported.",
      on: "On",
      off: "Off",
    },
    // Settings › Password vault and its two dialogs (`settings/V1 · backup-dialog`, `· restore-dialog`, `· restore-error`).
    backup: {
      group: "Password vault",
      row: "Vault",
      rowNote: "Passwords stay on this computer only.",
      // «Last backup: November 3»; another year adds it.
      last: (at: LocalMs, today: LocalDate) => {
        const day = dateOf(at);
        const date = monthDay(utc(day));
        return `Last backup: ${day.slice(0, 4) === today.slice(0, 4) ? date : withYear(date, day.slice(0, 4))}`;
      },
      never: "No backup yet",
      save: "Back up…",
      restore: "Restore from backup…",
      saveTitle: "Back up the vault",
      saveBody: "If you forget the passphrase, you can't open the backup. Postbell doesn't store the passphrase.",
      passphrase: "Backup passphrase",
      passphraseHint: "At least 12 characters.",
      passphraseAgain: "Type the passphrase again",
      mismatch: "The passphrases don't match.",
      empty: "The vault has no passwords to back up.",
      saveButton: "Save backup…",
      saved: (n: number) => `Passwords for ${plural(n, "account")} backed up.`,
      saveFailed: (code: string) => coded("Couldn't save the backup.", code),
      restoreTitle: "Restore from backup",
      restoreBody: "For accounts in both places, the passwords in the backup will replace the ones on this computer.",
      file: "Backup file",
      pick: "Choose…",
      restoreButton: "Restore",
      unreadable: "Couldn't open the backup. The passphrase is\u00a0wrong or the file is\u00a0damaged. Nothing in the vault changed.",
      restored: (n: number, skipped: number) =>
        `Passwords for ${plural(n, "account")} restored.${skipped > 0 ? ` ${plural(skipped, "account")} in the backup ${skipped === 1 ? "isn't" : "aren't"} on this computer.` : ""}`,
      restoreFailed: (code: string) => coded("Couldn't restore the backup. Nothing in the vault changed.", code),
      restorePartial: "Couldn't restore the backup, and some accounts may now have the backup's passwords. Check them on the Accounts page.",
      pickFailed: (code: string) => coded("Couldn't open the file picker.", code),
      cancel: "Cancel",
      // `accounts/V1 · backup-reminder`
      reminder: (kind: "new-account" | "changed-password") =>
        kind === "new-account"
          ? "The new account's password isn't backed up. It will be lost if you change computers."
          : "This password has changed since your last backup, so the backup doesn't have it. It will be lost if you change computers.",
      later: "Later",
    },
    notice: { details: "Details", hideDetails: "Hide details" },
    folder: {
      tag: "Couldn't load",
      missingTitle: "Can't reach the content folder",
      missingBody: "The folder may have moved, or its drive may not be connected.",
      unreadableTitle: "Can't read the content folder",
      unreadableBody: (code: string) => coded("Check the folder's Windows permissions, or choose another folder.", code),
      retry: "Try again",
      settings: "Open brand settings",
      emptyTitle: "Waiting for content",
      emptyBody: "Content you approve shows up here.",
      rejected: (n: number) => `${plural(n, "package")} not loaded.`,
      rejectedHelp: "Fix or replace these packages in the brand's folder, then choose Try again.",
      rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
    },
    today: {
      groups: { late: "Late", upcoming: "Up next", unscheduled: "No time", finished: "Done" } satisfies Record<keyof TodayGroups, string>,
      noTime: NO_TIME,
      due: TAGS.due,
      skipped: TAGS.skipped,
      scheduled: TAGS.scheduled,
      stale: TAGS.stale,
      fileMissing: TAGS.fileMissing,
      undo: "Undo",
      undoLabel: (title: string, format: string) => `Undo "${title}" (${format})`,
      emptyTitle: "No posts today",
      next: (at: LocalMs, today: LocalDate, brand?: string) => `The next post${brand === undefined ? "" : `, for ${brand},`} is ${dayAfter(dateOf(at), today)} at ${clock(timeOf(at))}.`,
      later: (contents: number) => `The folder has ${plural(contents, "item")}.`,
      noNext: "No other posts are planned.",
      skipEarlier: "Skip all before today",
      openCalendar: "Open calendar",
      setupNotice: "Notifications need an account and a posting time.",
      setupAction: { "add-account": "Add account", "enter-times": "Set posting times" } satisfies Record<SetupStep, string>,
    },
    contents: {
      summary: (total: number, today: number) => (today ? `${plural(total, "item")}, ${count.format(today)} today.` : `${plural(total, "item")}.`),
      loading: "Loading content…",
      groups: { today: "Today", planned: "Planned", done: "Done" } satisfies Record<ContentGroup, string>,
      shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} ${scheduled ? "done" : "shared"}`,
      next: (s: Share, today: LocalDate) => {
        const time = s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : NO_TIME;
        if (s.status.kind === "late" && plannedDate(s) === today) return `Late ${time}`;
        return `${dayWord(plannedDate(s), today)} ${time}`;
      },
      none: "–",
      tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} late` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
      eyebrow: (file: ContentFile | null) =>
        file === null
          ? "Content · Text"
          : file.kind === "video" ? ["Content", "Video", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Content · Image",
      // A type sample in a text-only content's thumbnail.
      textTile: "Aa",
      sharesTitle: (done: number, total: number) => `Posts · ${done} / ${total}`,
      shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · no account added`),
      late: "Late",
      done: "Shared",
      goLate: (p: Platform) => `Go to the late post (${FORMATS[p]})`,
      goNext: (p: Platform) => `Go to the next post (${FORMATS[p]})`,
      skipLeft: "Skip the remaining posts",
      skipLeftNote: "You can undo this in History.",
    },
    calendar: {
      summary: (total: number, finished: number) => `${plural(total, "post")} this week, ${finished ? `${count.format(finished)} done` : "none done yet"}.`,
      loading: "Loading calendar…",
      waiting: (n: number) => `${plural(n, "item")} this week ${n === 1 ? "isn't" : "aren't"} shown until you approve ${n === 1 ? "it" : "them"} on the Approval page.`,
      range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
      day: (date: LocalDate) => {
        const d = utc(date);
        return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
      },
      today: "today",
      previous: "Previous week",
      next: "Next week",
      thisWeek: "Today",
      emptyTitle: "Nothing this week",
      emptyBody: "Use the arrows to go to another week.",
      noTime: "No time",
      status: { late: "late", due: "due now", done: "shared", skipped: "skipped", scheduled: "scheduled", stale: "update there" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
    },
    approval: {
      summary: (total: number, pending: number, revision: number) => {
        const parts = [plural(total, "item")];
        if (pending) parts.push(`${count.format(pending)} ${TALLY_WORDS.pending}`);
        if (revision) parts.push(`${count.format(revision)} ${TALLY_WORDS.revision}`);
        return `${parts.join(", ")}.`;
      },
      loading: "Loading weeks…",
      // «This week · November 9-15», «Next week · November 16-22», then «November 23-29»; another year adds it.
      week: (start: LocalDate, offset: number, today: LocalDate) => {
        const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
        return offset === 0 ? `This week · ${range}` : offset === 1 ? `Next week · ${range}` : range;
      },
      // Zeros are left out.
      tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${count.format(t[k])} ${TALLY_WORDS[k]}`).join(", "),
      mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${count.format(m[k])} ${MIX_WORDS[k](m[k])}`).join(", "),
      rights: RIGHTS_NAMES,
      risk: "Risk note",
      repeat: "Repeat",
      status: STATUS,
      emptyTitle: "Nothing in the coming weeks",
      emptyBody: "New content that arrives in the folder lines up here for your approval.",
      // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
      move: {
        menu: "Move to another day…",
        to: (day: LocalDate) => {
          const d = utc(day);
          return `Move to ${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
        },
        // «November-December»; a grid within one month names it alone.
        months: (first: LocalDate, last: LocalDate) => {
          const [a, b] = [MONTHS[utc(first).getUTCMonth()] ?? "", MONTHS[utc(last).getUTCMonth()] ?? ""];
          return a === b ? a : `${a}-${b}`;
        },
        weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        day: (day: LocalDate, current: boolean) => (current ? `${fullDay(utc(day))}, current day` : fullDay(utc(day))),
        moved: (day: LocalDate) => `Moved to ${fullDay(utc(day))}.`,
        // The card may not be open, so a change from outside says what to do on the list.
        failed: (code: WriteFailure) =>
          coded(`Couldn't move the item. ${code === "decision-changed" || code === "package-changed" ? "It changed outside this window. The list is up to date now, so move it again." : decisionWhy(code)}`, code),
        undo: "Undo",
      },
      card: {
        // «Sun, Nov 22 · X and Instagram».
        eyebrow: (day: LocalDate, networks: readonly Network[]) => {
          // Three names would not fit the panel's top line, and the card's sections name them.
          const d = utc(day);
          return `${shortDay(d)} · ${networks.length > 2 ? `${networks.length} platforms` : andList(networks.map((n) => NETWORK_NAMES[n]))}`;
        },
        meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
        works: "Images",
        // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
        work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
        page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
        credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
        // «Source missing», «Year and source missing».
        missing: (fields: readonly CreditField[]) => capitalize(`${andList(fields.map((f) => CREDIT_FIELDS[f]))} missing`),
        section: sectionName,
        post: postName,
        reply: replyName,
        title: "Title",
        // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
        pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "File" : carousel(p, files) ? "Pages" : "Files"),
        preview: "Approximate preview",
        previewHint: (p: Preview) => {
          const may = "the actual crop may differ.";
          switch (p.kind) {
            case "profile":
              return `The first page is cropped to 3:4 in the profile grid, and pinned posts stay in front; ${may}`;
            case "row":
              return "Threads lines up the pages in a row and you scroll sideways for the rest; the actual size may differ.";
            case "grid": {
              const name = NETWORK_NAMES[p.network];
              if (p.count === 1) return `${name} shows one image at about its own shape; ${may}`;
              if (p.network === "facebook") {
                if (p.count === 2) return `Facebook puts the two images side by side; ${may}`;
                if (p.count < 5) return `Facebook shows the first image above the other ${p.count === 3 ? "two" : "three"}; ${may}`;
                return p.count === 5 ? `Facebook shows the five images, two above three; ${may}` : `Facebook shows the first five images, two above three, and puts +${p.more ?? 0} on the fifth; ${may}`;
              }
              if (p.count === 2) return `${name} puts the two images side by side and crops them; ${may}`;
              return p.count === 3 ? `${name} shows the first image on the left and the other two stacked on the right, cropped; ${may}` : `${name} arranges four images in a 2×2 grid and crops them; ${may}`;
            }
          }
        },
        pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : plural(files.length, carousel(p, files) ? "page" : "file")),
        odd: (pages: readonly number[]) =>
          pages.length === 1
            ? `Page ${pages[0]} has a different shape. Instagram gives every page the orientation you choose, so it will be cropped.`
            : `Pages ${andList(pages.map(String))} have a different shape. Instagram gives every page the orientation you choose, so they will be cropped.`,
        // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
        crop: {
          button: (n: number) => `Crop page ${n}`,
          cropped: (pages: readonly number[]) =>
            pages.length === 1 ? `Page ${pages[0]} is\u00a0cropped to\u00a0the first page's shape.` : `Pages ${andList(pages.map(String))} are cropped to\u00a0the first page's shape.`,
          title: (n: number) => `Crop page ${n}`,
          body: "Instagram shows every page in\u00a0the first page's shape. Drag the frame or\u00a0its corners, or\u00a0use the arrow keys, +\u00a0and\u00a0−.",
          area: "Crop area",
          save: "Save",
          remove: "Remove crop",
          cancel: "Cancel",
          failed: "Couldn't save the crop.",
          unreadable: "Couldn't read the image.",
        },
        alts: "Alt text",
        // «Cover · Instagram», «Image 1 · X and Instagram», a work's second picture «Image 1b · X».
        alt: (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`,
        // «3 / 4 images · 113 / 280», «5 / 5 hashtags · 590 / 2,200», «11 pages · 96 characters».
        count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
        // The counts over their limit, as `count` writes them.
        over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
        oneTopic: (tags: Limited) => `Only ${count.format(tags.max)} of the ${count.format(tags.n)} hashtags becomes a topic on Threads.`,
        copy: "Copy",
      },
      // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
      skip: {
        skip: (p: EntryPlatform) => `Skip ${sectionName(p)}`,
        undo: "Undo",
        line: (p: EntryPlatform) => `This item won't be shared on ${sectionName(p)}.`,
        // «If you approve, it'll only be shared on X and Instagram.»
        only: (shared: readonly EntryPlatform[]) => `If you approve, it'll only be shared on ${andList(shared.map(sectionName))}.`,
        failed: (p: EntryPlatform, skip: boolean) => (skip ? `Couldn't skip ${sectionName(p)}.` : "Couldn't undo the skip."),
      },
      // A package changed since its approval or a change request: the block on top, the marks on the works, the files and the texts.
      changed: {
        title: (since: Since) => ({ approved: "Changed after you approved it", revision: "Changed after you requested changes", opened: "Changed while you had it open" })[since],
        // «Pages 2 and 4 changed while you had this post open. Other parts of it changed too.»; without a picture, only that it changed.
        whileOpen: (names: readonly TargetPlace[], more: boolean) =>
          names.length === 0 ? "Changed while you had it open" : `${placeNames(names)} changed while you had this post open.${more ? " Other parts of it changed too." : ""}`,
        // «The producer changed 1 image, 2 pieces of text and other details.»; without the manifest before, only that it changed.
        body: ({ since, summary }: CardChanges) => {
          const parts = summary
            ? [
                ...(summary.pictures ? [plural(summary.pictures, "image")] : []),
                ...(summary.videos ? [plural(summary.videos, "video")] : []),
                ...(summary.texts ? [plural(summary.texts, "piece of text", "pieces of text")] : []),
                ...(summary.other ? ["other details"] : []),
              ]
            : [];
          const what = parts.length > 0 ? `The producer changed ${andList(parts)}.` : "The producer changed the content.";
          return { approved: `${what} It\u00a0won't be shared until you approve it again.`, revision: what, opened: `${what} Read it again before you decide.` }[since];
        },
        file: "File changed",
        // «Changed: Cover and Note page 2.»
        pages: (names: readonly AltName[]) => `Changed: ${andList(names.map(fileName))}.`,
        before: (since: Since) => ({ approved: "The version you approved", revision: "The version you asked to change", opened: "The version you opened" })[since],
      },
      // «Decision history» at the card's end, newest first.
      history: {
        title: "Decision history",
        line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "You undid the decision" : DECIDED[kind]),
        // «today at 14:20 · version 2»; an undo has only its time.
        meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · version ${version}`),
        // A note whose part is no longer on the card, as when the producer removed a picture.
        gone: "A part no longer on the card",
        note: (place: string, body: string) => `${place}: ${body}`,
      },
      // A post's images shown large in place of the approval list.
      // What a page of the post shows, for the designer to change.
      page: {
        text: "Text",
        number: "Large number",
        credit: "Photo credit",
        kind: "Page type",
        photo: "Photo",
        zoom: "Photo size",
        dragHint: "Drag the photo on the page to move it.",
        photoArea: "Photo position. Arrow keys move the photo, plus and minus change its size.",
        pick: "Choose photo…",
        pickOther: "Choose another photo…",
        larger: (px: number) => `Choose a photo at least ${count.format(px)}\u00a0px wide.`,
        photoInvalid: "Postbell can't use this file. Choose a PNG, JPG or WebP photo of 40\u00a0MB or less.",
        revert: "Undo changes",
        restore: "Redo changes",
        corrected: "Changed",
        // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
        write: (whole: string) => `Write the page's text. To leave the page without text, set its type to "${whole}".`,
        missing: { text: "This page needs text.", number: "This page needs a large number.", photo: "This page type needs a photo." } satisfies Record<Missing, string>,
        trouble: {
          font: "The font of these pages isn't on this computer, so they can't be changed here.",
          photo: "The photo can't be opened. Choose another one.",
          logo: "The logo on these pages can't be opened, so they can't be changed here.",
        } satisfies Record<Trouble, string>,
        // Why no decision can be taken yet.
        // The pages that wait for their text; a decision can be taken once they have it.
        textless: (pages: readonly number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${andList(pages.map(String))} still ${pages.length === 1 ? "needs its" : "need their"} text.`,
        unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `Page ${n} has no large number.`, photo: `Page ${n} has no photo.`, font: `Page ${n} can't be drawn on this computer.`, logo: `Page ${n} can't be drawn on this computer.` })[why],
        lost: (pages: readonly number[]) => `${pageNames(pages)} changed outside this window, so your changes to ${pages.length === 1 ? "it" : "them"} weren't kept.`,
        lostText: (n: number) => `What you wrote on page ${n} before it changed outside this window`,
      },
      large: {
        pages: "Pages",
        open: (name: string) => `${name}, show large`,
        // Under the post's title while one image shows, with the name its notes carry.
        of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Page ${p.name.n} of ${total}` : `${name} · ${n} of ${total}`),
        // The mark of an image with notes, in its button's name and tooltip.
        notes: (n: number) => plural(n, "note"),
        backToList: "Back to the approval list",
        backToAll: (drawn: boolean) => (drawn ? "Back to all pages" : "Back to all images"),
        check: (c: PageCheck): string => {
          switch (c.code) {
            case "overflow":
              return { text: "The text doesn't fit on the page.", number: "The large number doesn't fit on the page.", credit: "The photo credit doesn't fit on the page." }[c.part];
            case "contrast":
              return { text: "The text is hard to read on its background.", number: "The large number is hard to read on its background.", credit: "The photo credit is hard to read on its background." }[c.part];
            case "credit":
              return "The photo has no credit.";
            case "cut":
              return `${c.value}% of the main subject is cut off.`;
            case "covered":
              return `The text covers ${c.value}% of the main subject.`;
            case "soft":
              return `The photo is too small for this page. It was enlarged ${count.format(c.value)}\u00a0times and may look blurry.`;
            case "small-photo":
              return "The photo takes up little of this page.";
          }
        },
      },
      // A note tied to a part of the card, written with the next decision.
      notes: {
        target: "Note on",
        // The card's own names, the platform first: «Image 2», «X · Reply 1», «Alt text · Cover · Instagram».
        place: (p: TargetPlace): string => {
          switch (p.kind) {
            case "content":
              return "The whole item";
            case "work":
              return `${ALT_ROLES.work} ${p.n}`;
            case "file":
              return fileName(p.name);
            case "title":
              return `${sectionName(p.platform)} · Title`;
            case "text":
              return `${sectionName(p.platform)} · ${postName(p.platform)}`;
            case "reply":
              return `${sectionName(p.platform)} · ${replyName(p.platform, p.reply)}`;
            case "alt":
              return `Alt text · ${fileName(p.name)} · ${postedOn(p.networks, p.others)}`;
          }
        },
        field: "Note",
        placeholder: "Note (optional)",
        add: "Add note",
        pending: (n: number, pages: readonly number[]) => {
          const parts = [...(n > 0 ? [plural(n, "note")] : []), ...(pages.length > 0 ? [`your ${pages.length === 1 ? "change to page" : "changes to pages"} ${andList(pages.map(String))}`] : [])];
          return `${capital(parts.join(" and "))} will be saved with your decision.`;
        },
        // The way out: a decision takes no more notes once it is given.
        full: `You've reached the limit of ${NOTE_LIMITS.count} notes. Delete one to add another.`,
        label: "Your note",
        remove: "Delete",
      },
      showWeek: "Show",
      hideWeek: "Hide",
      decision: {
        approve: "Approve",
        // A package changed since its approval.
        reapprove: "Approve again",
        // Why Approve stays closed: the credit check (`contracts/README.md`).
        blocked: (gap: CreditGap) => {
          if (gap.kind === "no-works") return "The content lists no works to credit. Approve opens once the producer adds them.";
          const [one] = gap.works;
          if (gap.works.length === 1 && one) return `Image ${one.n} is missing its ${andList(one.fields.map((f) => CREDIT_FIELDS[f]))}. Approve opens once ${one.fields.length === 1 ? "it's" : "they're"} added.`;
          return `Images ${andList(gap.works.map((w) => String(w.n)))} are missing credit details. Approve opens once they're added.`;
        },
        revise: "Request changes",
        hold: "Put on hold",
        undo: "Undo decision",
        retry: "Try again",
        cancel: "Cancel",
        busy: { approved: "Approving", revision: "Saving", held: "Saving", undo: "Undoing" },
        // While the files' fingerprint is taken.
        reading: (done: number, total: number) => `Reading files: ${count.format(done)} / ${count.format(total)}`,
        decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => `${DECIDED[state]} ${decidedOn(at, today)}.`,
        failed: { approved: "Couldn't save the approval.", revision: "Couldn't save the decision.", held: "Couldn't save the decision.", undo: "Couldn't undo the decision." },
        why: decisionWhy,
        newer: "This item's decision was made in a newer version of Postbell, so it can't be changed here.",
      },
    },
    board: {
      general: "General",
      pick: "Board",
      addCard: "Add card",
      addFrame: "Add frame",
      addImage: "Add image",
      flip: "Flip",
      imageLabel: "Image",
      imageFailed: (name: string) => `${name} could not be added: only PNG, JPEG, WebP or GIF up to 40 MB and 150 megapixels.`,
      dropLink: "Postbell does not download images: save it first, or copy it and paste it here with Ctrl+V.",
      dismiss: "Dismiss",
      aiWon: "An AI app changed this board at the same moment, so your last change was not kept. Ctrl+Z brings it back.",
      request: "Request a post",
      unrequest: "Undo request",
      requested: "Requested",
      inApproval: "In Approval",
      inApprovalLabel: "Open the post on Approval",
      requestCopied: "Request copied. Paste it into your AI app.",
      requestFailed: "The request could not be copied. Try again.",
      requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
        `Make a post in Postbell from the ${kind} "${name}" on the ${label} board. Read it with read_board {"board": "${board}"}, then write the post with create_post for ${board === "general" ? "the brand it fits (list_brands)" : `the brand "${board}"`}, with "from_board": {"board": "${board}", "item": "${item}"}.`,
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      fit: "Fit",
      rename: "Rename",
      edit: "Edit",
      duplicate: "Duplicate",
      zoomToSelection: "Zoom to selection",
      remove: "Delete",
      selectAll: "Select all",
      copy: "Copy",
      cut: "Cut",
      paste: "Paste",
      color: "Color",
      colors: { none: "No color", red: "Red", yellow: "Yellow", green: "Green", purple: "Purple" },
      align: "Align",
      alignLeft: "Left",
      alignCenter: "Center horizontally",
      alignRight: "Right",
      alignTop: "Top",
      alignMiddle: "Center vertically",
      alignBottom: "Bottom",
      distributeX: "Space evenly across",
      distributeY: "Space evenly down",
      front: "Bring to front",
      back: "Send to back",
      moveTo: "Move to board",
      copyTo: "Copy to board",
      sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("en-US")} ${n === 1 ? "item" : "items"} ${moved ? "moved" : "copied"} to ${board}.`,
      sendFailed: "The items could not be written to the other board; nothing changed here.",
      find: "Find on board",
      findPlaceholder: "Find a card or frame",
      findCount: (at: number, total: number) => (total === 0 ? "No matches" : `${at}/${total}`),
      cardPlaceholder: "Write an idea",
      framePlaceholder: "Untitled group",
      frameHint: "Drag to move · Double-click or Enter to rename",
      ai: "AI",
      aiLabel: "Added by an AI app",
      cardLabel: "Idea card",
      frameLabel: "Group",
      emptyTitle: "Ideas for posts to come",
      emptyBody: "Add cards and images, group them in\u00a0frames, or\u00a0ask an\u00a0AI\u00a0app to\u00a0fill this board. Nothing\u00a0on\u00a0a\u00a0board is\u00a0shared.",
      hint: "Drag with Space or the middle button to move around · Ctrl + scroll zooms · Ctrl+Z undoes · Drop or paste images",
      loading: "Opening the board…",
      failed: "This board could not be opened.",
      saveFailed: "The board could not be saved.",
      removeFailed: (code: string) => coded("The brand's board couldn't be deleted.", code),
      retry: "Try again",
    },
    history: {
      summary: (total: number, skipped: number) => (skipped ? `${plural(total, "post")}, ${count.format(skipped)} skipped.` : `${plural(total, "post")}.`),
      loading: "Loading history…",
      emptyTitle: "No history yet",
      emptyBody: "Posts you share or skip show up here.",
      filterLabel: "Status",
      exportCsv: "Export CSV",
      // Columns of the CSV file; «;» where Excel expects it for this language.
      csv: { header: ["Day", "Time", "Status", "Format", "Brand", "Title", "Post link", "Marked at"], shared: "Shared", skipped: "Skipped", scheduled: "Scheduled", separator: ",", file: (day: LocalDate) => `postbell-history-${day}.csv` },
      searchLabel: "Search",
      searchPlaceholder: "Search title, brand or platform",
      noResults: (q: string) => `No posts match "${q}".`,
      filters: { all: "All statuses", done: "Shared", skipped: "Skipped" } satisfies Record<HistoryFilter, string>,
      noMatch: { all: "", done: "Nothing shared yet.", skipped: "Nothing skipped yet." } satisfies Record<HistoryFilter, string>,
      // «Today», «Yesterday · Tuesday, November 10», else «Monday, November 9».
      day: (day: LocalDate, today: LocalDate) => {
        const diff = daysFrom(today, day);
        const full = fullDay(utc(day));
        return diff === 0 ? "Today" : diff === -1 ? `Yesterday · ${full}` : full;
      },
      marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => `Marked as ${status === "skipped" ? "skipped" : status === "scheduled" ? "scheduled" : "shared"} on ${monthDay(new Date(at))} at ${clock(timeOf(at))}`,
      gone: "Missing",
      undone: "Undone.",
      post: "Post",
      postLabel: (title: string, format: string) => `Open the post for "${title}" (${format})`,
      menuLabel: (title: string, format: string) => `More for "${title}" (${format})`,
      openPost: "Open post",
      noRepost: `Mark as "Don't repost"`,
      clearMark: "Remove mark",
      tag: "Don't repost",
      repostMarked: `Marked as "Don't repost".`,
      repostCleared: "Mark removed.",
      openFailed: "Couldn't open the post.",
      more: (hidden: number) => `Show older (${plural(hidden, "entry", "entries")})`,
    },
    home: {
      emptyBody: "Open a brand's calendar to see the week.",
      problems: (items: readonly NamedProblem[]) => {
        return `${items.map(([n, p]) => `${n}: ${problemText(p)}`).join(". ")}.`;
      },
      // One line per package, or per brand whose folder cannot be read; none when the summary already says it all.
      problemsDetail: (items: readonly NamedProblem[]): string[] => {
        const lines = items.flatMap(([n, p]) => (p.kind === "rejected" ? p.packages.map((x) => `${n} · ${x.dir}: ${rejectionText(x.why)}`) : [`${n}: ${problemText(p)}`]));
        return items.length === 1 && items[0]?.[1].kind !== "rejected" ? [] : lines;
      },
    },
    notify: {
      due: (handle: string, platform: Platform) => `Time to post: ${handle} · ${FORMATS[platform]}`,
      late: (minutes: number, handle: string, platform: Platform) => `${delay(minutes)} late: ${handle} · ${FORMATS[platform]}`,
      format: (platform: Platform) => FORMATS[platform],
      open: "Open",
      openHome: "Open Home",
      snooze: "Snooze 15 min",
      many: "It's time for {n} posts",
      digest: (n: number) => (n === 1 ? "1 post today" : `${n} posts today`),
    },
    tray: {
      labels: {
        open: "Open Postbell",
        quit: "Quit",
        tooltip: "Postbell",
        hiddenTitle: "Postbell is running in the background",
        hiddenBody: "You'll still get notifications. To quit, right-click the Postbell icon in the system tray and choose Quit.",
      },
      // The tray menu's first line: late posts and the next one today.
      status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
        const parts = [late ? `${count.format(late)} late` : "", next ? `Next: ${next.time}, ${next.format}` : ""].filter(Boolean);
        return parts.length ? parts.join(" · ") : "Nothing left to share today";
      },
    },
    session: {
      start: "Schedule the week",
      eyebrow: (n: number, total: number, s: Share) => `${n} of ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
      when: (p: PlannedAt) => (p.kind === "at" ? `${fullDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${fullDay(utc(p.date))}, no time`),
      shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${shortDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${shortDay(utc(p.date))}`),
      later: "Later",
      endTitle: "That's the week",
      endBody: (n: number) => (n === 0 ? "No posts left to schedule this week." : `${n} ${n === 1 ? "post is" : "posts are"} waiting on ${n === 1 ? "its platform" : "their platforms"}.`),
      // Posts of the week no platform takes ahead of time.
      left: "To share by hand",
      exit: "Back to Postbell",
    },
    share: {
      eyebrow: (s: Share) =>
        [
          ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "no account added"]),
          s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : "no time",
        ].join(" · "),
      late: (minutes: number) => `${delay(minutes)} late`,
      noTime: "No time",
      done: (t: TimeOfDay) => `Shared · ${clock(t)}`,
      skipped: (t: TimeOfDay) => `Skipped · ${clock(t)}`,
      noTimeNotice: (platform: Platform) => `No posting time set for ${FORMATS[platform]}.`,
      addTime: "Set a time",
      fileLine: (file: ContentFile, size: number | null) => {
        const name = file.path.slice(file.path.lastIndexOf("/") + 1);
        if (size === null) return `${name} · not found`;
        const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} x ${file.height}`;
        return [name, shape, fileSize(size)].join(" · ");
      },
      steps: {
        prepare: (n: number) => `${n} · Prepare`,
        post: (n: number, post: number) => `${n} · Post ${post}`,
        reply: (n: number, reply: number) => `${n} · Reply ${reply}`,
        share: (n: number) => `${n} · Share`,
        mark: (n: number) => `${n} · Mark`,
      },
      // Threads takes every post in one window; X and Bluesky take each reply under the one before.
      threadHint: (post: number, posts: number) =>
        post < posts ? `Add it under Post ${post - 1}, in the same window.` : `Add it under Post ${post - 1}, then share ${posts === 2 ? "both" : posts === 3 ? "all three" : "them all"} at once.`,
      replyHint: (reply: number) => (reply === 1 ? "Post it as a reply under the post." : `Post it as a reply under Reply ${reply - 1}.`),
      copy: "Copy caption",
      reveal: "Show in folder",
      revealMany: "Show in folder",
      copyFiles: (n: number) => (n === 1 ? "Copy file" : "Copy files"),
      dragOut: (n: number) => (n === 1 ? "Drag it into your browser" : "Drag them all into your browser"),
      dragHint: (n: number) => (n === 1 ? "You can also drag the file into your browser." : "You can also drag the files into your browser, all at once."),
      // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
      cropped: "Cropped to the first page's shape",
      item: fileLabel,
      copyAlt: "Copy",
      missingFiles: missingLabels,
      openPage: (name: string) => `Open the ${name} Page`,
      opensIn: (p: NamedProfile) => (p.name === null ? "This account's browser profile wasn't found." : `Opens in ${profileText(p)}.`),
      open: (handle: string, platform: Platform) => `Open ${NETWORK_NAMES[networkOf(platform)]} as ${handle}`,
      accountCheck: (handle: string, platform: Platform) => `Make sure you're signed in\u00a0to\u00a0${NETWORK_NAMES[networkOf(platform)]} as\u00a0${handle}.`,
      checks: {
        failed: failedCheck,
        passed: (measures: readonly Measure[]) => `${capital(andList(measures.map((m) => MEASURES[m])))} ${measures.length === 1 ? "is" : "are"} within limits.`,
        aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (phone app only)" : ""),
        page: (name: string) => `Post as ${name}, not as your profile.`,
        pageSwitches: (aiLabel: boolean) => (aiLabel ? 'Turn on "AI label", and turn off "Share to story" and "Boost".' : 'Turn off "AI label", "Share to story" and "Boost".'),
        noCrosspost: (platform: Platform) => (platform === "threads" ? "Don't share it to Instagram or Facebook too." : 'Turn off "Share to Facebook" and "Share to Threads".'),
        linkPreview: "Remove the link preview.",
        uploaded: (video: boolean) => `Wait until every ${video ? "file" : "image"} has uploaded.`,
        language: (l: Language, replies: boolean) => `Set the language of the post${replies ? " and each reply" : ""} to ${LANGUAGE_NAMES[l]}.`,
      },
      addAccount: (platform: Platform) => `Add ${anAccount(networkOf(platform))}`,
      noAccount: (platform: Platform) => `This brand has no ${NETWORK_NAMES[networkOf(platform)]} account.`,
      fileWait: "Choose the file first.",
      mediaNeeded: (platform: Platform) => `${NETWORK_NAMES[networkOf(platform)]} needs an image or a video. This post has none.`,
      missingNotice: "The file was moved or deleted.",
      restore: "Choose file…",
      mark: "Mark as shared",
      link: "Post link (optional)",
      linkProblem: (platform: Platform, problem: LinkProblem) =>
        `${problem === "other-site" ? `This link isn't from ${NETWORK_NAMES[networkOf(platform)]}.` : problem === "too-long" ? "This link is too long." : "This isn't an https link."} You can leave it empty.`,
      returned: (platform: Platform) => `You're back from ${NETWORK_NAMES[networkOf(platform)]}. Did you share it?`,
      shared: "Yes, shared",
      notYet: "Not yet",
      undo: "Undo",
      skip: "Skip this post",
      skipNote: "You can undo this in History.",
      markScheduled: "Mark as scheduled",
      scheduledIt: "Scheduled it",
      // A post scheduled on its platform and moved or changed in Postbell since.
      moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `${NETWORK_NAMES[networkOf(p)]} will post this on\u00a0${planned(there)}.\nIts\u00a0time here is now ${planned(here)}.`,
      edited: (p: Platform) => `This post changed after you scheduled it.\n${NETWORK_NAMES[networkOf(p)]} will post the old version.`,
      changedThere: "I changed it there",
    },
    post: {
      new: "New post",
      newOn: (day: LocalDate) => `New post on ${fullDay(utc(day))}`,
      eyebrowNew: "New post",
      eyebrowEdit: "Edit post",
      title: "Write your own post",
      files: "Images or video",
      drop: "Drop images or a video here, or paste a copied image with Ctrl+V.",
      pick: "Choose files",
      addMore: "Add more",
      dropNew: "Drop to start a new post",
      dropDay: (day: LocalDate) => `Drop to start a post for ${fullDay(utc(day))}`,
      dropHere: "Drop to add to the post",
      reading: "Reading files…",
      refused: (names: readonly string[]) => `Couldn't add ${andList(names)}. Use a PNG, JPEG, WebP or GIF image, or an MP4, MOV or WebM video.`,
      full: "A post holds up to 20 files. The rest were left out.",
      file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} of ${of}. Move it with the left and right arrow keys.`),
      removeFile: (name: string) => `Remove ${name}`,
      filesFixed: "The accounts in this post use different files, so the files can't be changed here.",
      pagesFixed: "Postbell drew these images, so you can't add files here.",
      openPages: "Edit pages",
      toPages: "Make pages",
      toPagesHint: "Each photo becomes a page in the brand's style. In\u00a0the next step, you write the text on each page.",
      unmade: (why: Unmade) => {
        switch (why.code) {
          case "font":
            return "Couldn't make the pages. The\u00a0font in the brand's page design isn't on this computer. Choose\u00a0another font in the brand settings.";
          case "logo":
            return "Couldn't make the pages. The\u00a0brand's logo can't be opened. Choose\u00a0it again in the brand settings.";
          case "photo":
            return `Couldn't make the pages. ${why.name} can't be opened or is too large. Remove\u00a0it, or add a photo of 40\u00a0MB or less.`;
          case "failed":
            return "Couldn't make the pages. Try\u00a0again.";
        }
      },
      pagesMade: (n: number) => `${n === 1 ? "1 page" : `${n} pages`} made. Write ${n === 1 ? "its" : "their"} text, then approve the post.`,
      // Why Undo did nothing: another new post was started, or the post was decided.
      notUndone: (why: "started" | "decided") => ({ started: "Nothing was undone. You've started another new post.", decided: "Nothing was undone. You've already decided on this post." })[why],
      text: "Text",
      // The choice of whose text the field holds: every account's, or one's own.
      whose: "Whose text",
      everyone: "For all accounts",
      only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n]}: own text` : `Only ${NETWORK_NAMES[n]}`),
      sameText: "Use the shared text",
      insert: (name: string) => `+ ${name}`,
      accounts: "Accounts",
      account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n]} · no account added` : `${NETWORK_NAMES[n]} · ${handle}`),
      needs: (what: "media" | "video") => (what === "media" ? "Needs an image or video" : "Needs a video"),
      count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
      youtubeTitle: "YouTube title",
      day: "Day",
      dayName: (day: LocalDate, today: LocalDate) => {
        const name = fullDay(utc(day));
        const diff = daysFrom(today, day);
        return diff === 0 ? `Today · ${name}` : diff === 1 ? `Tomorrow · ${name}` : name;
      },
      dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [fullDay(utc(day)), ...(day === today ? ["today"] : []), ...(busy ? ["has a post"] : [])].join(", "),
      dayHint: "Each account posts at its own time.",
      month: (day: LocalDate) => `${MONTHS[utc(day).getUTCMonth()]} ${day.slice(0, 4)}`,
      previousMonth: "Previous month",
      nextMonth: "Next month",
      ai: "The image or video was made with AI",
      toCalendar: "Add to calendar",
      toApproval: "Leave for approval",
      save: "Save",
      cancel: "Cancel",
      saving: "Saving the post…",
      reopen: "Open the new version",
      problem: (p: DraftProblem) => {
        switch (p.field) {
          case "networks":
            return "Choose at least one account.";
          case "title":
            return "Write the title YouTube asks for.";
          case "text":
            if (p.code === "empty") return "Write a text or add a file.";
            return p.network === null ? "The text is too long. Keep it under 5,000 characters." : `The text for ${NETWORK_NAMES[p.network]} is too long. Keep it under 5,000 characters.`;
        }
      },
      failed: (code: WriteFailure) => coded(`Couldn't save the post. ${postWhy(code)}`, code),
      notApproved: (code: WriteFailure) => coded("The post is saved but not on the calendar yet. Approve it on the Approval page.", code),
      added: (day: LocalDate) => `Post added to ${fullDay(utc(day))}.`,
      waiting: "Saved. The post is waiting on the Approval page.",
      saved: "Post saved.",
      dropped: "Your changes were dropped.",
      // The name of a post with no words in it, such as an image named with symbols only.
      untitled: "Untitled post",
      noAccountsTitle: "Add an account first",
      noAccountsBody: "Posts go out from the brand's accounts.",
      edit: "Edit",
      remove: "Remove",
      removeTitle: (title: string) => `Remove "${title}"?`,
      removeBody: "The post and its files go to the Recycle Bin. You can restore them from there.",
      removeConfirm: "Move to Recycle Bin",
      removed: "Post moved to the Recycle Bin.",
      removeFailed: (code: PortErrorCode) => coded(`Couldn't remove the post. ${postWhy(code)}`, code),
    },
    toast: {
      launchOffer: "Reminders come only while Postbell is open.",
      launchOfferAction: "Open with Windows",
      launchOn: "Postbell will open when Windows starts.",
      copied: "Caption copied.",
      altCopied: "Alt text copied.",
      copyFailed: "Couldn't copy the caption.",
      altCopyFailed: "Couldn't copy the alt text.",
      done: "Marked as shared.",
      skipped: "Post skipped.",
      scheduled: "Marked as scheduled.",
      updatedThere: "Got it: both match now.",
      skippedMany: (n: number) => `${plural(n, "post")} skipped.`,
      fileMissing: "File not found.",
      fileChanged: "The file changed, so the content is being read again. An approved post goes back to Approval.",
      revealFailed: "Couldn't open File Explorer.",
      openFailed: "Couldn't open the browser.",
      profileMissing: "The account's browser profile wasn't found. Pick it again.",
      textDropped: (n: Network) => `The caption is too long to fill in on ${NETWORK_NAMES[n]} automatically. Copy it and paste it there yourself.`,
      restored: "File copied to the package's folder.",
      present: "The file is already in place.",
      fileType: (ext: string) => `Wrong file type. Choose a file ending in ${ext}.`,
      restoreFailed: "Couldn't copy the file.",
      filesCopied: "Copied. Paste with Ctrl+V.",
      filesNotCopied: "Couldn't copy the files.",
      dragFailed: "Couldn't drag the files. Try copying them.",
      undo: "Undo",
    },
    formats: FORMATS,
    shortFormats: SHORT_FORMATS,
    // Sticker names: not shown; used by screen readers and the picker tooltip.
    stickerNames: {
      camera: "Camera",
      night: "Moon",
      crown: "Crown",
      guitar: "Guitar",
      "movie-clapper": "Clapperboard",
      "paint-brush": "Paintbrush",
      balloon: "Balloon",
      anchor: "Anchor",
      tv: "TV",
      flashlight: "Flashlight",
      frame: "Frame",
      rocket: "Rocket",
      fire: "Fire",
      trophy: "Trophy",
      bot: "Robot",
      plane: "Plane",
      "coffee-cup-1": "Coffee",
      "hot-air-balloon": "Hot air balloon",
      pizza: "Pizza",
      "ice-cream": "Ice cream",
      cake: "Cake",
      sunny: "Sun",
      snowflake: "Snowflake",
      thunderstorm: "Storm",
    } satisfies Record<StickerName, string>,
    setup: {
      welcome: "Install Postbell",
      version: (v: string) => `Version ${v}`,
      desktop: "Create a desktop shortcut",
      install: "Install",
      installing: "Installing…",
      updateTitle: (from: string) => (from ? `Postbell ${from} is installed` : "An older version of Postbell is installed"),
      updateLine: (to: string) => `It will be updated to ${to}. Your brands, accounts and records stay as\u00a0they are.`,
      update: "Update",
      updating: "Updating…",
      sameTitle: (v: string) => `Postbell ${v} is already installed`,
      reinstall: "Reinstall",
      newerTitle: "A newer Postbell is installed",
      newerLine: (installed: string, file: string) => `The installed version is ${installed}. This installer is version ${file}.`,
      installed: "Postbell is installed",
      updated: "Postbell has been updated",
      open: "Open Postbell",
      close: "Close",
      confirmTitle: "Uninstall Postbell?",
      confirmLine: "Files in your brand folders won't be deleted.",
      removeData: "Also delete brands, accounts and records",
      removeDataWarning: "Passwords are deleted too; this can't be undone.",
      remove: "Uninstall",
      removing: "Uninstalling…",
      cancel: "Cancel",
      removed: "Postbell has been uninstalled",
      removedLine: (dataRemoved: boolean) =>
        dataRemoved ? "Your brands, accounts and records were deleted too." : "Your brands, accounts and records were kept. They'll come back if you install Postbell again.",
      retry: "Try again",
      forceClose: "Close it for me",
      progress: "Progress",
      tag: { install: "Couldn't install", update: "Couldn't update", uninstall: "Couldn't uninstall", open: "Couldn't open" },
      stateCode: "SETUP_STATE_INVALID",
      stateTitle: "Setup didn't start",
      error: (uninstall: boolean, code: string) => {
        const [title, fix] =
          SETUP_ERRORS[code] ?? (uninstall ? ["Uninstall didn't finish", "Try again."] : ["Setup didn't finish", "Try again. If it keeps happening, download a fresh copy of the installer."]);
        return { title, line: coded(fix, code) };
      },
      stateLine: (code: string) => coded("Download a fresh copy of the installer.", code),
    },
    placeholder: {
      body: "This page isn't ready yet.",
    },
    dev: {
      app: "App",
      language: "Language",
      store: "Records file",
      state: "Records",
      contents: "Content",
      backup: "Copy of the unreadable records",
      outside: "Reads outside the folder",
      preview: "Preview",
      previewOutside: "Previews outside the folder",
      languageLine: (language: string, windows: readonly string[]) => `${language} · Windows: ${windows.join(", ")}`,
      stateLine: (state: string, records: number) => `${state}, ${plural(records, "record")}`,
      contentsLine: (contents: number, rejected: number, ms: number) => `${plural(contents, "package")}, ${count.format(rejected)} rejected, ${ms} ms`,
    },
  } as const;
}

export const en = english("en-US");
export const enGB = english("en-GB");

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "folder not found" : p.kind === "unreadable" ? "couldn't read the folder" : `${plural(p.packages.length, "package")} not loaded`);

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "the package info isn't valid JSON";
    case "unknown-version":
      return "the package info has a version Postbell doesn't know";
    case "invalid-shape":
      return `the package info has a problem at ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "couldn't read the package info";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "the package needs a newer version of Postbell";
    case "brand-mismatch":
      return `made for another brand (ID ${r.brand})`;
    case "duplicate-id":
      return `another package has the same content ID (${r.id})`;
  }
}
