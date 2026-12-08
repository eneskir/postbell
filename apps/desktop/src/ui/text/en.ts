import type { ContentFile, Language, Platform } from "../../core/manifest.ts";
import type { SetupStep } from "../../core/accounts.ts";
import type { ContentGroup, ContentTag } from "../../core/contents.ts";
import type { HistoryFilter } from "../../core/history.ts";
import type { PackageRejection } from "../../core/packages.ts";
import type { ReminderInterval, StartScreen } from "../../core/settings.ts";
import { plannedDate, type Network, type Share, type ShareRecord, type TodayGroups, type TwoStep } from "../../core/shares.ts";
import { DAY, dateOf, formatTime, timeOf, type LocalDate, type LocalMs } from "../../core/time.ts";
import type { BrandProblem } from "../../core/today.ts";
import type { StickerName } from "../assets.gen.ts";
import type { Text } from "../text.ts";
import { coded } from "./coded.ts";
import { duration, tr } from "./tr.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
// «November 12»
const monthDay = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
// «Thursday, November 12»
const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]}, ${monthDay(d)}`;

// «tomorrow», else «on Thursday, November 12».
function dayAfter(day: LocalDate, today: LocalDate): string {
  return daysFrom(today, day) === 1 ? "tomorrow" : `on ${fullDay(utc(day))}`;
}

// The day of a content's next post, short for its narrow cell: «Next» for today, «Yesterday», «Tomorrow», the weekday within
// the next week, else «Nov 24».
function dayWord(day: LocalDate, today: LocalDate): string {
  const diff = daysFrom(today, day);
  const d = utc(day);
  if (diff === 0) return "Next";
  if (diff === -1) return "Yesterday";
  if (diff === 1) return "Tomorrow";
  return diff > 1 && diff < 7 ? (DAYS[d.getUTCDay()] ?? "") : `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

const count = new Intl.NumberFormat("en-US");
// «1 post», «1,204 posts».
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;

const NO_TIME = "--:--";
const TAGS = { due: "Due now", skipped: "Skipped", fileMissing: "File missing" } as const;

function delay(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

// «November 9-15, 2026», «November 30-December 6, 2026»; `year` false leaves the year out, but a range across two years names
// both.
function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
  const [a, b] = [utc(first), utc(last)];
  const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
  if (ay !== by) return `${monthDay(a)}, ${ay}-${monthDay(b)}, ${by}`;
  const y = year ? `, ${by}` : "";
  return a.getUTCMonth() === b.getUTCMonth() ? `${monthDay(a)}-${b.getUTCDate()}${y}` : `${monthDay(a)}-${monthDay(b)}${y}`;
}

const FORMATS = {
  x: "X",
  "instagram-reels": "Instagram Reels",
  "instagram-post": "Instagram Post",
  tiktok: "TikTok",
  "youtube-shorts": "YouTube Shorts",
  pinterest: "Pinterest",
} satisfies Record<Platform, string>;
// Where room is short (the calendar's compact card, the panel bar); each name still tells the platform.
const SHORT_FORMATS = {
  x: "X",
  "instagram-reels": "Reels",
  "instagram-post": "Instagram",
  tiktok: "TikTok",
  "youtube-shorts": "Shorts",
  pinterest: "Pinterest",
} satisfies Record<Platform, string>;

const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "English", tr: "Turkish" } satisfies Record<Language, string>;
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "None", app: "Authenticator app", sms: "SMS", email: "Email", key: "Security key" };

// «X», «X and Instagram», «X, Instagram and TikTok».
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) =>
  andList([
    "This account",
    ...(hasTimes ? ["its posting times"] : []),
    ...(secret ? [secret === "password" ? "its password in the vault" : "its backup codes in the vault"] : []),
  ]);

const accountLabel = (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : NETWORK_NAMES[n]);

export const en = {
  locale: "en-US",
  codeLine: (code: string) => `Error code: ${code.toLowerCase().replaceAll("_", "-")}`,
  loading: "Loading",
  sharesLoading: "Loading posts…",
  version: (v: string) => `Version ${v}`,
  appInfoError: (code: string) => coded("Couldn't read the version. Close the app and open it again.", code),
  delay,
  lateBadge: (n: number) => `${n} late`,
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
    accounts: "Accounts",
    history: "History",
    settings: "Settings",
    brandNew: "Add brand",
    brandSettings: "Brand settings",
  },
  nav: {
    label: "Navigation",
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
  nowLine: (ms: LocalMs) => `${fullDay(new Date(ms))} · ${formatTime(timeOf(ms))}`,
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
    folderPick: "Choose folder",
    folderChange: "Change",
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
    timeInvalid: "Enter a time between 00:00 and 23:59.",
    timesNoAccounts: "Add an account to set its posting times here.",
    groupRemove: "Remove",
    remove: "Remove brand",
    removeHelp: "Removes the brand and its records from Postbell. Its content folder and files aren't touched.",
    removeOpen: "Remove…",
  },
  removeBrand: {
    title: (brand: string) => `Remove ${brand}?`,
    body: (accounts: number) =>
      `${accounts > 0 ? `The brand, ${accounts === 1 ? "its account" : `its ${plural(accounts, "account")}`} and its post records` : "The brand and its post records"} will be permanently deleted from Postbell. The brand's content folder and files won't be touched.`,
    confirm: "Remove brand",
    cancel: "Cancel",
  },
  accounts: {
    summary: (total: number, missing: number) =>
      missing === 0 ? `${plural(total, "account")}.` : missing === total ? `${plural(total, "account")} to add.` : `${plural(total, "account")}, ${count.format(missing)} still to add.`,
    loading: "Loading accounts…",
    head: { network: "Platform", handle: "Username", email: "Email", passwordLabel: "Password", twoStep: "2-step" },
    network: (n: Network) => NETWORK_NAMES[n],
    language: (l: Language) => LANGUAGE_NAMES[l],
    label: accountLabel,
    none: "–",
    // Table cell: whether the account has 2-step verification; empty when the user has not said.
    twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Off" : "On"),
    twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
    twoStepUnset: "Not set",
    passwordHidden: "••••••••",
    withInstagram: "Instagram login",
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
    detail: { language: "Language", email: "Email", passwordLabel: "Password", twoStep: "2-step", codes: "Backup codes", recoveryEmail: "Recovery", note: "Note" },
    editDetails: "Edit details",
    openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
    newTitle: (n: Network, language: Language | null) => `Add ${accountLabel(n, language)} account`,
    editTitle: (handle: string, n: Network) => `${handle} · ${NETWORK_NAMES[n]}`,
    fieldNetwork: "Platform",
    fieldHandle: "Username",
    fieldLanguage: "Content language",
    fieldEmail: "Email",
    fieldPassword: "Password",
    fieldCodes: "Backup codes",
    passwordKeep: "Type a new one to change it",
    codesKeep: (n: number) => `${plural(n, "code")} in the vault. Type new ones to replace them.`,
    codesPlaceholder: "One code per line",
    vaultNote: "The password and codes stay in this computer's vault.",
    vaultWriteFailed: (code: string) => coded("Couldn't write the password to the vault, so the account wasn't saved.", code),
    vaultTooLarge: "The password and codes don't fit in the vault. Shorten the codes.",
    vaultRemoveFailed: (code: string) => coded("The account was removed, but its password couldn't be deleted from the vault.", code),
    fieldTwoStep: "2-step verification",
    fieldRecoveryEmail: "Recovery email",
    fieldNote: "Note",
    optional: "Optional",
    handleEmpty: "Enter the username. It's the name you'll see this account under.",
    handleTaken: "This account is already added.",
    languageTaken: (n: Network, by: string) => `${by} is already your ${NETWORK_NAMES[n]} account for this language. You can add one ${NETWORK_NAMES[n]} account per language.`,
    save: "Save account",
    saveEdit: "Save",
    cancel: "Cancel",
    removeOpen: "Remove account…",
    added: (handle: string) => `${handle} added.`,
    removed: (handle: string) => `${handle} removed.`,
  },
  removeAccount: {
    title: (handle: string, n: Network) => `Remove ${handle} · ${NETWORK_NAMES[n]}?`,
    body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) =>
      `${removedParts(hasTimes, secret)} will be permanently deleted from Postbell. Nothing changes on ${NETWORK_NAMES[n]} itself.`,
    confirm: "Remove account",
    cancel: "Cancel",
  },
  // Settings › Notifications and App (`settings/V1 · default`, `· change-open`).
  settings: {
    notifyGroup: "Notifications",
    notifyOnTime: "Notify me when it's time to post",
    reminder: "Remind me of late posts",
    reminderNote: "Postbell reminds you when a post is this late.",
    reminderOption: (min: ReminderInterval) => (min < 60 ? `After ${min} minutes` : `After ${plural(min / 60, "hour")}`),
    appGroup: "App",
    startScreen: "Start page",
    startScreenOption: { home: "Home", last: "Where you left off" } satisfies Record<StartScreen, string>,
    closeToTray: "Minimize to tray when closed",
    closeToTrayNote: "Notifications keep coming.",
    launchAtLogin: "Open when Windows starts",
    launchAtLoginNote: "Opens in the background.",
    launchAtLoginFailed: (code: string) => coded("Couldn't save the startup setting.", code),
    recovery: "Couldn't read your records, so the rest of Settings is off. If you exported your records before, import that file to turn it back on.",
    dataGroup: "Data",
    data: "Brands, accounts, posting times and History",
    dataNote: "Passwords aren't included. The file is saved unencrypted.",
    export: "Export",
    import: "Import",
    exported: (name: string) => `Data saved: ${name}`,
    exportFailed: (code: string) => coded("Couldn't save the file.", code),
    importFailed: (code: string) => coded("Couldn't open the file.", code),
    importNotData: "This file isn't Postbell data.",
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
      const year = day.slice(0, 4) === today.slice(0, 4) ? "" : `, ${day.slice(0, 4)}`;
      return `Last backup: ${monthDay(utc(day))}${year}`;
    },
    never: "No backup yet",
    save: "Back up",
    restore: "Restore from backup",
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
    restoreButton: "Restore",
    unreadable: "Couldn't open the backup. The passphrase is wrong or the file is damaged. Nothing in the vault changed.",
    restored: (n: number, skipped: number) =>
      `Passwords for ${plural(n, "account")} restored.${skipped > 0 ? ` ${plural(skipped, "account")} in the backup ${skipped === 1 ? "isn't" : "aren't"} on this computer.` : ""}`,
    restoreFailed: (code: string) => coded("Couldn't restore the backup. Nothing in the vault changed.", code),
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
    rejected: (n: number) => (n === 1 ? "1 package wasn't loaded." : `${count.format(n)} packages weren't loaded.`),
    rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
  },
  today: {
    groups: { late: "Late", upcoming: "Up next", unscheduled: "No time", finished: "Done" } satisfies Record<keyof TodayGroups, string>,
    noTime: NO_TIME,
    due: TAGS.due,
    skipped: TAGS.skipped,
    fileMissing: TAGS.fileMissing,
    undo: "Undo",
    undoLabel: (title: string, format: string) => `Undo "${title}" (${format})`,
    emptyTitle: "Nothing today",
    next: (at: LocalMs, today: LocalDate) => `The next post is ${dayAfter(dateOf(at), today)} at ${formatTime(timeOf(at))}.`,
    later: (contents: number, first: LocalDate, today: LocalDate) =>
      contents === 1 ? `The folder has 1 item, planned for ${dayAfter(first, today)}.` : `The folder has ${plural(contents, "item")}, starting ${dayAfter(first, today)}.`,
    noNext: "No other posts are planned.",
    openCalendar: "Open calendar",
    setupNotice: "Notifications need an account and a posting time.",
    setupAction: { "add-account": "Add account", "enter-times": "Set posting times" } satisfies Record<SetupStep, string>,
  },
  contents: {
    summary: (total: number, today: number) => (today ? `${plural(total, "item")}, ${count.format(today)} today.` : `${plural(total, "item")}.`),
    loading: "Loading content…",
    groups: { today: "Today", planned: "Planned", done: "Done" } satisfies Record<ContentGroup, string>,
    shared: (done: number, total: number) => `${done} / ${total} shared`,
    next: (s: Share, today: LocalDate) => {
      const time = s.plannedAt.kind === "at" ? formatTime(timeOf(s.plannedAt.at)) : NO_TIME;
      return `${dayWord(plannedDate(s), today)} ${time}`;
    },
    none: "–",
    tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} late` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : TAGS.skipped),
    eyebrow: (file: ContentFile) =>
      file.kind === "video" ? ["Content", "Video", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Content · Image",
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
    status: { late: "late", due: "due now", done: "shared", skipped: "skipped" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming">, string>,
  },
  approval: tr.approval,
  history: {
    summary: (total: number, skipped: number) => (skipped ? `${plural(total, "post")}, ${count.format(skipped)} skipped.` : `${plural(total, "post")}.`),
    loading: "Loading history…",
    emptyTitle: "No history yet",
    emptyBody: "Posts you share or skip show up here.",
    filterLabel: "Status",
    filters: { all: "All statuses", done: "Shared", skipped: "Skipped" } satisfies Record<HistoryFilter, string>,
    noMatch: { all: "", done: "Nothing shared yet.", skipped: "Nothing skipped yet." } satisfies Record<HistoryFilter, string>,
    // «Today», «Yesterday · Tuesday, November 10», else «Monday, November 9».
    day: (day: LocalDate, today: LocalDate) => {
      const diff = daysFrom(today, day);
      const full = fullDay(utc(day));
      return diff === 0 ? "Today" : diff === -1 ? `Yesterday · ${full}` : full;
    },
    marked: (status: ShareRecord["status"], at: LocalMs) => `Marked as ${status === "done" ? "shared" : "skipped"} on ${monthDay(new Date(at))} at ${formatTime(timeOf(at))}`,
    gone: "The content is no longer in the folder, so this can't be undone.",
    undone: "Undone.",
    more: (hidden: number) => `Show older (${plural(hidden, "entry", "entries")})`,
  },
  home: {
    emptyTitle: "No posts today",
    emptyBody: "Open a brand's calendar to see the week.",
    problems: (items: readonly NamedProblem[]) => {
      const [only] = items;
      return items.length === 1 && only ? `${only[0]}: ${problemText(only[1])}.` : `Postbell can't show ${plural(items.length, "brand")}: ${items.map(([n]) => n).join(", ")}.`;
    },
    // One line per package, or per brand whose folder cannot be read; none when the summary already says it all.
    problemsDetail: (items: readonly NamedProblem[]): string[] => {
      const lines = items.flatMap(([n, p]) => (p.kind === "rejected" ? p.packages.map((x) => `${n} · ${x.dir}: ${rejectionText(x.why)}`) : [`${n}: ${problemText(p)}`]));
      return items.length === 1 && items[0]?.[1].kind !== "rejected" ? [] : lines;
    },
  },
  notify: tr.notify,
  tray: tr.tray,
  share: tr.share,
  toast: {
    copied: "Caption copied.",
    copyFailed: "Couldn't copy the caption.",
    done: "Marked as shared.",
    skipped: "Post skipped.",
    skippedMany: (n: number) => `${plural(n, "post")} skipped.`,
    fileMissing: "File not found.",
    revealFailed: "Couldn't open File Explorer.",
    openFailed: "Couldn't open the browser.",
    textDropped: "The caption is too long to fill in on X automatically. Copy it and paste it there yourself.",
    restored: "File copied to the package's folder.",
    present: "The file is already in place.",
    fileType: (ext: string) => `Wrong file type. Choose a file ending in ${ext}.`,
    restoreFailed: "Couldn't copy the file.",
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
  setup: tr.setup,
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
} as const satisfies Text;

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "folder not found" : p.kind === "unreadable" ? "couldn't read the folder" : `${plural(p.packages.length, "package")} not loaded`);

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "couldn't read the package info";
    case "manifest":
      return "the package info is missing or damaged";
    case "newer-version":
      return "the package needs a newer version of Postbell";
    case "brand-mismatch":
      return `made for another brand (ID ${r.brand})`;
    case "duplicate-id":
      return `another package has the same content ID (${r.id})`;
  }
}
