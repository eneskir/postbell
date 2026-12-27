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

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const SHORT_DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const SHORT_MONTHS = ["Jan.", "Feb.", "Mär.", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);

// «12. November», «Donnerstag, 12. November», «3. November 2025»; the clock is 24-hour.
const clock = (t: TimeOfDay) => formatTime(t);
// «12. November».
const monthDay = (d: Date) => `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]}`;
// «24. Nov.».
const shortMonthDay = (d: Date) => `${d.getUTCDate()}. ${SHORT_MONTHS[d.getUTCMonth()]}`;
// «Donnerstag, 12. November».
const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]}, ${monthDay(d)}`;
// «So, 22. Nov.».
const shortDay = (d: Date) => `${SHORT_DAYS[d.getUTCDay()]}, ${shortMonthDay(d)}`;
// «3. November 2025».
const withYear = (date: string, year: number | string) => `${date} ${year}`;

// «morgen», else «am Donnerstag, 12. November».
const dayAfter = (day: LocalDate, today: LocalDate) => (daysFrom(today, day) === 1 ? "morgen" : `am ${fullDay(utc(day))}`);

// The day of a content's next post, short for its narrow cell: «Heute» for today, «Gestern», «Morgen», the weekday
// within the next week, else «24. Nov.».
function dayWord(day: LocalDate, today: LocalDate): string {
  const diff = daysFrom(today, day);
  const d = utc(day);
  if (diff === 0) return "Heute";
  if (diff === -1) return "Gestern";
  if (diff === 1) return "Morgen";
  return diff > 1 && diff < 7 ? (DAYS[d.getUTCDay()] ?? "") : shortMonthDay(d);
}

// «9.–15. November 2026», «30. November–6. Dezember 2026»; `year` false leaves the year out, but a range across two years
// names both.
function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
  const [a, b] = [utc(first), utc(last)];
  const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
  if (ay !== by) return `${withYear(monthDay(a), ay)}–${withYear(monthDay(b), by)}`;
  const range = a.getUTCMonth() !== b.getUTCMonth() ? `${monthDay(a)}–${monthDay(b)}` : `${a.getUTCDate()}.–${monthDay(b)}`;
  return year ? withYear(range, by) : range;
}

// When a decision was given: «heute um 14:20», «gestern um 21:40», else «5. Dezember um 21:40»; another year adds it.
function decidedAt(at: LocalMs, today: LocalDate): string {
  const day = dateOf(at);
  const diff = daysFrom(day, today);
  const date = diff === 0 ? "heute" : diff === 1 ? "gestern" : day.slice(0, 4) === today.slice(0, 4) ? monthDay(new Date(at)) : withYear(monthDay(new Date(at)), day.slice(0, 4));
  return `${date}, ${clock(timeOf(at))}`;
}
// The same in a sentence: a date takes «am».
const decidedOn = (at: LocalMs, today: LocalDate) => {
  const when = decidedAt(at, today);
  return when.startsWith("heute") || when.startsWith("gestern") ? when : `am ${when}`;
};

// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "In den Ordner der Marke kann nicht geschrieben werden. Er darf nicht schreibgeschützt sein, und kein anderes Programm darf die Dateien des Beitrags geöffnet haben.";
    case "post-disk-full":
      return "Der\u00a0Speicher ist voll. Gib etwas Platz frei und versuche es erneut.";
    case "post-changed":
      return "Er\u00a0wurde außerhalb dieses Formulars geändert, während du ihn geöffnet hattest. Kopiere den Text, den du behalten willst, und öffne dann die neue Version.";
    case "file-missing":
      return "Eine hinzugefügte Datei wurde verschoben oder geändert. Entferne sie und füge sie neu hinzu.";
    default:
      return "Versuche es erneut.";
  }
}

const count = new Intl.NumberFormat("de");
// «1 Beitrag», «1.204 Beiträge».
const plural = (n: number, one: string, many: string) => `${count.format(n)} ${n === 1 ? one : many}`;

const NO_TIME = "--:--";
const TAGS = { due: "Jetzt fällig", skipped: "Übersprungen", fileMissing: "Datei fehlt", scheduled: "Dort geplant", stale: "Dort ändern" } as const;

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} ${d === 1 ? "Tag" : "Tage"}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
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
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (nicht gefunden)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", facebook: "Facebook", bluesky: "Bluesky", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "EN", tr: "TR" } satisfies Record<Language, string>;
// A plan inside a sentence.
const planned = (p: PlannedAt) => (p.kind === "at" ? `${monthDay(new Date(p.at))}, ${clock(timeOf(p.at))}` : `${monthDay(utc(p.date))}, ohne Zeit`).replaceAll(" ", "\u00a0");
const FILE_LABELS = { image: "Bild", page: "Seite", video: "Video", "video-cover": "Videocover" } satisfies Record<FileLabel["kind"], string>;
const FILE_LABELS_MANY = { image: "Bilder", page: "Seiten", video: "Videos", "video-cover": "Videocover" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Bild 3 wurde verschoben…», «Seiten 2 und 3 wurden verschoben…», «Video und Videocover wurden verschoben…».
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  if (rest.length === 0) return `${fileLabel(first)} wurde verschoben oder gelöscht.`;
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS_MANY[first.kind]} ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))} wurden verschoben oder gelöscht.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "Keine", app: "Authenticator-App", sms: "SMS", email: "E-Mail", key: "Sicherheitsschlüssel" };

// «X», «X und Instagram», «X, Instagram und TikTok».
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} und ${parts.at(-1)}`);
const orList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} oder ${parts.at(-1)}`);

// What an account on the network is called: on Facebook it is a Page.
const ACCOUNT_NAMES = { ...NETWORK_NAMES, facebook: "Facebook-Seite" } satisfies Record<Network, string>;
const accountNoun = (n: Network) => (n === "facebook" ? ACCOUNT_NAMES[n] : `${NETWORK_NAMES[n]}-Konto`);
const accountLabel = (n: Network, language: Language | null) => (language ? `${ACCOUNT_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]);

// A card section's name: the format's short name, and YouTube for a long video.
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Bild",
  cover: "Cover",
  note: "Notizseite",
  main: "Hauptbild",
  detail: "Detail",
  card: "Karte",
  thumbnail: "Videocover",
  video: "Video",
  page: "Seite",
} satisfies Record<AltName["role"], string>;

// «Cover», «Notizseite 2», «Video 2», a work's second picture «Bild 1b».
const fileName = (name: AltName) => `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «Seite 2», «Seiten 2 und 4».
const pageNames = (pages: readonly number[]) => `${pages.length === 1 ? "Seite" : "Seiten"} ${andList(pages.map(String))}`;
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// A Threads thread is written in one window as «Beitrag 1», «Beitrag 2»; X and Bluesky take a post and its replies.
const postName = (p: EntryPlatform) => (p === "threads" ? "Post 1" : p === "x" || p === "bluesky" ? "Post" : "Text");
const replyName = (p: EntryPlatform, i: number) => (p === "threads" ? `Post ${i + 2}` : `Antwort ${i + 1}`);

// The networks a file is posted on: by name, as «alle Plattformen» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n]);
  if (others.length === 0) return networks.length > 2 ? "alle Plattformen" : names(networks).join(" + ");
  return others.length < networks.length ? `ohne ${orList(names(others))}` : names(networks).join(" + ");
};

// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const of = (c: { n: number; max: number | null; quiet?: boolean }, one: string, many: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [plural(c.n, one, many), false] : [`${count.format(c.n)} / ${count.format(c.max)} ${many}`, c.n > c.max];
  return [
    ...(f.pages ? [[f.pages.images ? (f.pages.n === 1 ? plural(f.pages.n, "Bild", "Bilder") : plural(f.pages.n, "Seite", "Seiten")) : plural(f.pages.n, "Datei", "Dateien"), false] as const] : []),
    ...(f.photos ? [of(f.photos, "Bild", "Bilder")] : []),
    ...(f.hashtags ? [of(f.hashtags, "Hashtag", "Hashtags")] : []),
    f.length.max === null ? ([plural(f.length.n, "Zeichen", "Zeichen"), false] as const) : ([`${count.format(f.length.n)} / ${count.format(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const RIGHTS_NAMES = { "public-domain": "Gemeinfrei", own: "Eigenes Werk", recent: "Neueres Werk" } satisfies Record<Rights, string>;
const CREDIT_FIELDS = { maker: "Urheberschaft", title: "Titel", year: "Jahr", source: "Quelle" } satisfies Record<CreditField, string>;
// «1 eigenes Werk», «2 neuere Werke»; public domain takes no plural.
const MIX_WORDS = { "public-domain": () => "gemeinfrei", own: (n: number) => (n === 1 ? "eigenes Werk" : "eigene Werke"), recent: (n: number) => (n === 1 ? "neueres Werk" : "neuere Werke") } satisfies Record<Rights, (n: number) => string>;
const TALLY_WORDS = { approved: "freigegeben", pending: "ausstehend", revision: "mit Änderungswunsch", held: "zurückgestellt" } satisfies Record<Standing, string>;
const STATUS = {
  approved: "Freigegeben",
  pending: "Ausstehend",
  changed: "Geändert",
  unchecked: "Nicht lesbar",
  revision: "Änderungen angefordert",
  held: "Zurückgestellt",
} satisfies Record<Review["kind"], string>;

const DECIDED = { approved: "Du hast es freigegeben", revision: "Du hast Änderungen angefordert", held: "Du hast es zurückgestellt" } as const;
// The same with its time in the sentence: «Du hast es heute um 14:20 freigegeben.»
const DECIDED_AT = {
  approved: (when: string) => `Freigabe ${when}`,
  revision: (when: string) => `Änderungen ${when}`,
  held: (when: string) => `Später ${when}`,
} as const;
const WRITE_FAILED = "Im Inhaltsordner kann nicht geschrieben werden. Prüfe,\u00a0ob das Laufwerk verbunden ist und der Ordner nicht schreibgeschützt ist.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "In die Entscheidungsdatei im Ordner dieses Inhalts kann nicht geschrieben werden. Prüfe,\u00a0ob ein anderes Programm sie geöffnet hat und ob Datei und Ordner nicht schreibgeschützt sind.";
    case "decision-disk-full":
      return "Der Speicher ist voll. Gib etwas Platz frei und versuche es erneut.";
    case "decision-changed":
      return "Die Entscheidung zu diesem Inhalt wurde außerhalb dieses Fensters geändert, während du ihn geöffnet hattest. Die Karte ist jetzt aktuell, prüfe sie also noch einmal.";
    case "package-changed":
      return "Der Inhalt hat sich geändert, während du ihn geöffnet hattest. Die Karte ist jetzt aktuell, prüfe sie also noch einmal.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "Die Dateien sind zusammen größer als 8 GB, das kann Postbell nicht prüfen. Ersetze sie durch kleinere.";
    case "credit-missing":
      return "Es fehlen Quellenangaben, daher kann der Inhalt noch nicht freigegeben werden.";
    case "decision-nothing-to-undo":
      return "Es gibt keine Entscheidung, die du rückgängig machen kannst.";
    case "decision-invalid":
      return "Deine Entscheidung konnte nicht zum Speichern vorbereitet werden.";
    case "folder-read":
      return "Die Dateien dieses Inhalts konnten nicht gelesen werden. Schließe sie, falls ein anderes Programm sie geöffnet hat.";
    case "decision-rows":
    case "decision-size":
      return "Der Entscheidungsverlauf dieses Inhalts ist voll, daher können keine weiteren Entscheidungen gespeichert werden.";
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
    return `${String(v < 10 ? Math.round(v * 10) / 10 : Math.round(v)).replace(".", ",")} ${unit}`;
  }
  return plural(bytes, "Byte", "Byte");
}

// Width / height as the platforms write it: «9:16» when it is a ratio of small whole numbers, else «1,91:1» or «1:2,35».
function ratio(value: number): string {
  for (let d = 1; d <= 32; d++) {
    const n = Math.round(value * d);
    if (n >= 1 && n <= 32 && Math.abs(value * d - n) < 1e-9) return `${n}:${d}`;
  }
  const two = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");
  return value >= 1 ? `${two(value)}:1` : `1:${two(1 / value)}`;
}

const MEASURES = { text: "Text", hashtags: "Hashtags", duration: "Länge", ratio: "Seitenverhältnis", "short-side": "Auflösung", size: "Größe" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "der Rest wird abgeschnitten",
  "one-topic": "nur einer wird zum Thema",
  "extra-hidden": "der Rest wird nicht angezeigt",
  "all-ignored": "keiner davon zählt",
  "not-short": "es zählt nicht als Short",
  refused: "es wird nicht hochgeladen",
  "may-refuse": "es wird eventuell nicht hochgeladen",
} satisfies Record<Effect, string>;
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : m === "short-side" ? `${v}p` : count.format(v));

// «Hashtags 7 / 5: der Rest wird nicht angezeigt.» The bound is the end the value is past; a ratio shows its whole range, «3:1 (erlaubt: 1:2 bis 1,91:1)».
function failedCheck(f: Failed): string {
  const label = MEASURES[f.measure];
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)}: Ein Querformat-Video zählt nicht als Short.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  if (f.measure === "ratio" && f.min !== undefined && f.max !== undefined) return `${label} ${fmt(f.value)} (erlaubt: ${ratio(f.min)} bis ${ratio(f.max)}): ${EFFECTS[f.effect]}.`;
  const bound = f.min !== undefined && f.value < f.min ? `mind. ${fmt(f.min)}` : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound}: ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its English name on the platform.
const AI_CONTROLS = {
  setting: (name: string) => `Aktiviere die Einstellung „${name}“`,
  question: (name: string) => `Antworte bei „${name}“ mit „Ja“`,
  toggle: (name: string) => `Aktiviere „${name}“`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["Postbell ist noch geöffnet", "Schließe Postbell und versuche es erneut."],
  SETUP_WRITE_FAILED: ["Die Dateien konnten nicht geschrieben werden", "Prüfe,\u00a0ob genug Speicherplatz frei ist, und versuche es erneut."],
  SETUP_DATA_MOVE_FAILED: ["Die Daten von Postbell konnten nicht verschoben werden", "Schließe alle Fenster, in denen der Ordner geöffnet ist, und versuche es erneut."],
  SETUP_SHORTCUT_FAILED: ["Die Verknüpfung konnte nicht erstellt werden", "Versuche es erneut. Falls es weiter nicht klappt, starte den Computer neu."],
  SETUP_REGISTRY_FAILED: ["Die Windows-Registry konnte nicht beschrieben werden", "Versuche es erneut. Falls es weiter nicht klappt, starte den Computer neu."],
  SETUP_OPEN_FAILED: ["Postbell wurde nicht geöffnet", "Öffne Postbell über das Startmenü."],
  UNINSTALL_DIR_LOCKED: ["Der Installationsordner konnte nicht gelöscht werden", "Schließe alle Fenster, in denen der Ordner geöffnet ist, und versuche es erneut."],
  UNINSTALL_DATA_LOCKED: ["Die Daten von Postbell konnten nicht gelöscht werden", "Schließe alle Fenster, in denen der Ordner geöffnet ist, und versuche es erneut."],
  UNINSTALL_VAULT_FAILED: ["Die gespeicherten Passwörter konnten nicht gelöscht werden", "Versuche es erneut."],
  UNINSTALL_SHORTCUT_FAILED: ["Die Verknüpfung konnte nicht gelöscht werden", "Versuche es erneut."],
  UNINSTALL_REGISTRY_FAILED: ["Postbell konnte nicht aus der Windows-Registry entfernt werden", "Versuche es erneut."],
};

export const de = {
  locale: "de",
  // A time of day as this language writes it, and whether its time field reads AM and PM.
  time: formatTime,
  meridiem: false,
  codeLine: (code: string) => `Fehlercode: ${code.toLowerCase().replaceAll("_", "-")}`,
  loading: "Wird geladen",
  sharesLoading: "Beiträge werden geladen…",
  version: (v: string) => `Version ${v}`,
  appInfoError: (code: string) => coded("Die Version konnte nicht gelesen werden. Schließe die App und öffne sie erneut.", code),
  delay,
  lateBadge: (n: number) => `${n} verspätet`,
  pendingBadge: (n: number) => count.format(n),
  todaySummary: (total: number, late: number, unscheduled = 0) => {
    const parts = [plural(total, "Beitrag", "Beiträge")];
    if (late) parts.push(`${count.format(late)} verspätet`);
    if (unscheduled) parts.push(`${count.format(unscheduled)} ohne Uhrzeit`);
    return `${parts.join(", ")}.`;
  },
  page: {
    home: "Start",
    today: "Heute",
    contents: "Inhalte",
    calendar: "Kalender",
    approval: "Freigabe",
    goApproval: (n?: number) => (n === undefined ? "Zur Freigabe" : `Zur Freigabe (${count.format(n)})`),
    accounts: "Konten",
    history: "Verlauf",
    settings: "Einstellungen",
    brandNew: "Marke hinzufügen",
    brandSettings: "Markeneinstellungen",
    help: "Hilfe",
    board: "Board",
  },
  nav: {
    label: "Navigation",
    // The narrow menu shows no count beside a name, so its tooltip says it.
    lateTip: (name: string, late: number) => `${name} · ${late} verspätet`,
    collapse: "Einklappen",
    expand: "Ausklappen",
    resize: "Menübreite",
    groupAdd: (group: string) => `Marke zu ${group} hinzufügen`,
    groupMenu: (group: string) => `Menü der Gruppe ${group}`,
    brandMenu: (brand: string) => `Menü ${brand}`,
    groupName: "Gruppenname",
    rename: "Umbenennen",
    newGroup: "Neue Gruppe",
    removeGroup: "Gruppe löschen",
    moveToGroup: "In Gruppe verschieben",
    ungroup: "Aus Gruppe entfernen",
    removeBrand: "Marke entfernen…",
    saveError: (code: string) => coded("Die Änderung konnte nicht gespeichert werden. Sie geht verloren, wenn Postbell geschlossen wird.", code),
  },
  crumbs: "Brotkrumennavigation",
  window: { minimize: "Minimieren", maximize: "Maximieren", close: "Schließen" },
  panel: { label: "Details", close: "Details schließen" },
  nowLine: (ms: LocalMs) => `${fullDay(new Date(ms))} · ${clock(timeOf(ms))}`,
  store: {
    errorTag: "Laden fehlgeschlagen",
    errorTitle: "Deine Beitragsdaten lassen sich nicht öffnen",
    errorBody: (code: string) => coded("Postbell konnte die Datei, in der sie liegen, nicht lesen. Versuche es erneut oder starte die App neu, falls es so bleibt.", code),
    newerBody: coded("Diese Beitragsdaten wurden von einer neueren Version von Postbell geschrieben. Aktualisiere die App und starte sie neu.", "store-newer-version"),
    retry: "Erneut versuchen",
    openSettings: "Einstellungen öffnen",
    emptyTitle: "Noch keine Marken",
    emptyBody: "Füge eine Marke hinzu und wähle ihren Inhaltsordner. Ihre Beiträge erscheinen dann hier.",
  },
  brandForm: {
    groupBrand: "Marke",
    name: "Name",
    sticker: "Sticker",
    stickerCurrent: (name: string) => `Aktueller Sticker: ${name}`,
    stickerPick: "Anderen wählen",
    stickerMenu: "Sticker",
    folder: "Inhaltsordner",
    folderHelp: "Der Ordner mit den Inhalten, die zum Posten bereit sind. Ohne ihn kannst du die Marke nicht anlegen.",
    folderNone: "Keiner gewählt",
    folderPick: "Ordner wählen…",
    folderChange: "Ändern…",
    groupAccounts: "Konten",
    accountsLater: "Konten kannst du später hinzufügen.",
    create: "Marke anlegen",
    cancel: "Abbrechen",
    nameTaken: "Eine Marke mit diesem Namen gibt es schon.",
    folderTaken: (brand: string) => `${brand} nutzt diesen Ordner bereits.`,
    dialogError: (code: string) => coded("Die Ordnerauswahl konnte nicht geöffnet werden. Versuche es erneut.", code),
    folderHelpSettings: "Der Ordner mit den Inhalten, die zum Posten bereit sind.",
    groupTimes: "Postingzeiten",
    timeRow: (handle: string, format: string) => `${handle} · ${format}`,
    timeEmpty: NO_TIME,
    timeInvalid: "Gib eine Uhrzeit zwischen 00:00 und 23:59 ein.",
    timesNoAccounts: "Füge ein Konto hinzu, um hier seine Postingzeiten festzulegen.",
    groupRemove: "Entfernen",
    remove: "Marke entfernen",
    removeHelp: "Entfernt die Marke und ihre Daten aus Postbell. Ihr Inhaltsordner und die Dateien bleiben unberührt.",
    removeOpen: "Entfernen…",
  },
  // A post that names an account of another brand, on its approval card and in the share panel.
  foreign: {
    title: "Dieser Beitrag nennt das Konto einer anderen Marke",
    line: (brand: string, handle: string) => `${handle} gehört zu ${brand}.`,
  },
  // The label standing in a post's text for characters that do not show, and the line under the text.
  hidden: {
    label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "Textrichtung" : "versteckt"}${n > 1 ? ` ×${n}` : ""}`,
    note: (n: number) => `${plural(n, "verstecktes Zeichen", "versteckte Zeichen")} in diesem Text. Beim Kopieren ${n === 1 ? "kommt es" : "kommen sie"} mit.`,
  },
  // A post that repeats one already shared, on its approval card and in the share panel.
  repeat: {
    same: "Diesen Text hast du schon geteilt",
    similar: "Du hast einen sehr ähnlichen Text geteilt",
    line: (title: string, p: Platform, at: LocalMs) => `„${title}“, ${FORMATS[p]}, ${monthDay(new Date(at))}.`,
    noRepost: "Du hast ihn als „Nicht erneut posten“ markiert.",
  },
  // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
  help: {
    guidesGroup: "KI-Anleitungen",
    eyebrow: "KI-Anleitung",
    copyRequest: "Anfrage kopieren",
    requestNote: "Füge sie in eine mit Postbell verbundene KI-App ein. Die App liest die Anleitung selbst.",
    connect: "KI-App verbinden",
    request: (id: GuideId) => `Hilf mir mit der Postbell-Anleitung "${id}". Lies sie mit get_guide {"id": "${id}"} und stimme die Entscheidungen mit mir ab, bevor du etwas baust.`,
    guides: {
      "brand-rules": {
        title: "Regeln für eine Marke",
        summary: "Deine KI-App schlägt vor, wie Bilder und Texte einer Marke sein sollen, und du entscheidest.",
        steps: [
          { title: "Die KI-App sieht sich deine Beiträge an", body: "Sie liest die Beiträge, die du freigegeben hast, und deine Notizen zu anderen." },
          { title: "Sie schlägt kurze Regeln vor", body: "Was die Marke ist, ihre Bilder, ihre Texte und was zu\u00a0vermeiden ist. Du korrigierst sie im Chat." },
          { title: "Du übernimmst sie", body: "Der Vorschlag wartet in den Markeneinstellungen unter Markenregeln, bis du ihn übernimmst." },
          { title: "Neue Beiträge beginnen mit den Regeln", body: "KI-Apps bekommen die Regeln, bevor sie einen Beitrag erstellen. Passt kein Bild, sollen sie dich\u00a0fragen." },
        ],
      },
      "carousel-pages": {
        title: "Seiten für ein Karussell",
        summary: "Deine KI-App schreibt die Seiten, und Postbell macht daraus Bilder im Design deiner Marke.",
        steps: [
          { title: "Du wählst einmal ein Design", body: "In den Markeneinstellungen unter Seitendesign. Ohne Auswahl nimmt Postbell das Design Foto." },
          { title: "Du planst den Beitrag mit der KI-App", body: "Das Thema, die Zahl der Seiten und die Fotos. Ein\u00a0Beitrag hat höchstens 20\u00a0Seiten." },
          { title: "Die KI-App schreibt und prüft", body: "Sie schickt Texte und Fotos, sieht sich die fertigen Seiten an und behebt Fehler." },
          { title: "Der Beitrag erscheint unter Freigabe", body: "Dort siehst du jede Seite und kannst Text und Foto selbst ändern. Du\u00a0entscheidest." },
        ],
      },
      "news-collector": {
        title: "News für eine Marke sammeln",
        summary: "Deine KI-App durchsucht Quellen und schreibt aus ihrer Auswahl Beitragsentwürfe.",
        steps: [
          { title: "Ihr entscheidet gemeinsam", body: "Thema, Sprache, Beiträge pro Tag und 5 bis 20 Quellen." },
          { title: "Die KI-App schreibt ein Skript", body: "Es läuft auf deinem Computer. Postbell führt es\u00a0nicht aus." },
          { title: "Du siehst die Liste", body: "Die 30 besten Meldungen kommen als kurze Liste mit Links." },
          { title: "Entwürfe landen unter Freigabe", body: "Die App öffnet zuerst die Originalquelle jeder Meldung. Du entscheidest." },
        ],
      },
      "phone-alerts": {
        title: "Handy-Hinweis zur Freigabe",
        summary: "Warten Beiträge auf Freigabe, bekommt dein Handy nur die Anzahl.",
        steps: [
          { title: "Du wählst eine Handy-App", body: "Eine kostenlose App, die Hinweise anzeigt. Du\u00a0installierst sie selbst." },
          { title: "Die KI-App richtet einen Kanal ein", body: "Sein Name ist lang und zufällig. Behalte ihn für dich: Wer ihn kennt, kann die Hinweise lesen." },
          { title: "Die KI-App schreibt ein Skript", body: "Es zählt nur wartende Beiträge. Es kann sie nicht ändern." },
          { title: "Du testest es einmal", body: "Kommt der Testhinweis an, wählst du, wann geprüft wird. Dein Computer muss an sein." },
        ],
      },
    },
  },
  rules: {
    group: "Markenregeln",
    lead: "KI-Apps lesen diese Regeln, bevor sie einen Beitrag für diese Marke erstellen.",
    names: { about: "Über die Marke", pictures: "Bilder", sources: "Woher Bilder kommen", writing: "Texte", avoid: "Was zu vermeiden ist" },
    help: { about: "Was die Marke ist und wen sie anspricht", pictures: "Wie die Bilder aussehen, etwa realistische Fotos bei Tageslicht", writing: "Ton, Länge und Wörter, die die Marke verwendet", avoid: "Was die Marke nie zeigt oder sagt" },
    sourcesHelp: "Wenn du nichts auswählst, fragen dich KI-Apps jedes Mal.",
    sourceNames: { own: "Meine eigenen Dateien", web: "Das Internet", ai: "Mit KI erstellt" },
    askEachTime: "Mich jedes Mal fragen",
    proposal: "Eine KI-App schlägt eine Änderung vor",
    now: (rule: string) => `Jetzt: ${rule}`,
    removes: "Entfernt diese Regel",
    accept: "Übernehmen",
    decline: "Nein, danke",
    accepted: "Markenregeln geändert.",
    declined: "Vorschlag abgelehnt.",
    changed: "Letzte Änderung durch eine KI-App",
    undone: "Die Änderung wurde rückgängig gemacht.",
  },
  snippets: {
    group: "Textbausteine",
    add: "Textbaustein hinzufügen",
    help: "Texte, die du oft brauchst, etwa eine Signatur oder Hashtags.",
    addButton: "Hinzufügen",
    edit: "Bearbeiten",
    name: "Name",
    namePlaceholder: "Signatur",
    nameEmpty: "Gib einen Namen ein.",
    nameTaken: "Es gibt schon einen Textbaustein mit diesem Namen.",
    text: "Text",
    textEmpty: "Gib den Text ein.",
    always: "KI-Apps beenden jeden Beitrag damit",
    save: "Speichern",
    cancel: "Abbrechen",
    remove: "Löschen",
    removed: (name: string) => `${name} gelöscht.`,
  },
  look: {
    group: "Seitendesign",
    start: "Vorlage",
    reset: "Zurücksetzen",
    wasReset: "Änderungen zurückgesetzt.",
    replaced: "Die neue Vorlage hat deine Änderungen ersetzt.",
    looks: { photo: "Foto", poster: "Plakat", book: "Buch" },
    size: "Seitengröße",
    placement: "Position des Fotos",
    placementHelp: "Auf Titelseiten und Seiten mit großem Foto",
    placements: { full: "Füllt die Seite", edge: "Bis an die Kanten", framed: "Mit Rand" },
    font: "Schriftart",
    fontMissing: "Diese Schriftart ist auf diesem Computer nicht vorhanden. Wähle eine andere.",
    colors: { paper: "Hintergrund", ink: "Text", soft: "Bildnachweis", strong: "Hintergrund der Seiten mit großer Zahl", onStrong: "Text auf Seiten mit großer Zahl" },
    strongEdge: "Hintergrund von Titelseiten und Seiten mit großer Zahl",
    onStrongEdge: "Text auf Titelseiten und Seiten mit großer Zahl",
    darker: "Auf diesem Hintergrund schwer lesbar. Wähle eine dunklere Farbe.",
    lighter: "Auf diesem Hintergrund schwer lesbar. Wähle eine hellere Farbe.",
    swatch: (name: string) => `Farbe wählen: ${name}`,
    logo: "Logo auf Titelseiten",
    logoNone: "Kein Logo",
    logoPick: "Datei wählen…",
    logoRemove: "Entfernen",
    logoInvalid: "Postbell kann diese Datei nicht verwenden. Wähle ein PNG-, JPG-, WebP- oder SVG-Bild mit höchstens 5\u00a0MB.",
    logoMissing: "Die Logodatei ist nicht mehr im Ordner der Marke. Wähle\u00a0sie erneut.",
    logoFailed: (code: string) => coded("Das Logo konnte nicht im Ordner der Marke gespeichert werden. Prüfe, ob der Ordner schreibgeschützt ist.", code),
    preview: "Vorschau mit Beispielseiten",
    kinds: { cover: "Titelseite", photo: "Großes Foto", "text-photo": "Text und Foto", number: "Große Zahl", "whole-photo": "Ganzes Foto", text: "Nur Text" },
  },
  removeBrand: {
    title: (brand: string) => `${brand} entfernen?`,
    body: (accounts: number) =>
      `${accounts > 0 ? `Die Marke, ${accounts === 1 ? "ihr Konto" : `ihre ${plural(accounts, "Konto", "Konten")}`} samt gespeicherter Passwörter, ihr Verlauf und ihr Board` : "Die Marke, ihr Verlauf und ihr Board"} werden dauerhaft aus Postbell gelöscht. Der Inhaltsordner der Marke und die Dateien bleiben unberührt.`,
    confirm: "Marke entfernen",
    cancel: "Abbrechen",
  },
  accounts: {
    summary: (total: number, missing: number) =>
      missing === 0 ? `${plural(total, "Konto", "Konten")}.` : missing === total ? `${plural(total, "Konto", "Konten")} zu ergänzen.` : `${plural(total, "Konto", "Konten")}, ${count.format(missing)} noch zu ergänzen.`,
    loading: "Konten werden geladen…",
    head: { network: "Plattform", handle: "Nutzername", email: "E-Mail", passwordLabel: "Passwort", twoStep: "2FA" },
    network: (n: Network) => ACCOUNT_NAMES[n],
    language: (l: Language) => LANGUAGE_NAMES[l],
    // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
    label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]),
    none: "–",
    // Table cell: whether the account has 2-step verification; empty when the user has not said.
    twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Aus" : "An"),
    twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
    twoStepUnset: "Nicht angegeben",
    passwordHidden: "••••••••",
    via: (n: "instagram" | "facebook") => `Via ${NETWORK_NAMES[n]}`,
    viaProfile: "Via dein Facebook-Profil",
    openPage: "Seite öffnen",
    pageHint: "Die Seite hat kein eigenes Passwort. Melde dich mit deinem Facebook-Profil an und wechsle dann zur Seite.",
    unreadable: "Nicht lesbar",
    codesStored: (n: number) => `${plural(n, "Code", "Codes")} im Tresor`,
    vaultError: (code: string) => coded("Der Passwort-Tresor lässt sich nicht öffnen. Du siehst deine Konten weiterhin, aber nicht ihre Passwörter.", code),
    retry: "Erneut versuchen",
    stepPassword: "1 · Passwort holen",
    stepOpen: "2 · Plattform öffnen",
    open: "Plattform öffnen",
    copy: "Passwort kopieren",
    show: "Passwort anzeigen",
    hide: "Passwort verbergen",
    openNetwork: (n: Network) => `${NETWORK_NAMES[n]} öffnen`,
    revealNote: "Nach 30 Sekunden wird das Passwort wieder verborgen. Ein kopiertes Passwort wird auch aus der Zwischenablage gelöscht.",
    vaultErrorNote: "Zum Kopieren des Passworts wird der Tresor gebraucht. Die\u00a0Plattform kannst du trotzdem öffnen.",
    copied: "Passwort kopiert. In 30 Sekunden wird es aus der Zwischenablage gelöscht.",
    copyFailed: (code: string) => coded("Das Passwort konnte nicht kopiert werden.", code),
    revealFailed: (code: string) => coded("Das Passwort konnte nicht gelesen werden.", code),
    openFailed: (code: string) => coded("Die Plattform konnte nicht geöffnet werden.", code),
    add: "Neues Konto",
    emptyTitle: "Füge dein erstes Konto hinzu",
    emptyBody: "Jeder Beitrag erscheint unter dem Konto, für das er gedacht ist.",
    eyebrowNew: "Konto hinzufügen",
    eyebrowEdit: "Konto bearbeiten",
    eyebrowView: "Konto",
    detail: { language: "Sprache", pageLink: "Seitenlink", opensIn: "Browser", email: "E-Mail", passwordLabel: "Passwort", twoStep: "2FA", codes: "Backup-Codes", recoveryEmail: "Recovery", note: "Notiz" },
    editDetails: "Details bearbeiten",
    openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
    newTitle: (n: Network, language: Language | null) => (n === "facebook" ? `${accountLabel(n, language)} hinzufügen` : `Konto hinzufügen: ${accountLabel(n, language)}`),
    // `name`: the handle, or a Page's name.
    editTitle: (name: string, n: Network) => `${name} · ${ACCOUNT_NAMES[n]}`,
    fieldNetwork: "Plattform",
    fieldHandle: "Nutzername",
    fieldPageName: "Seitenname",
    fieldPageLink: "Seitenlink",
    pageLinkEmpty: "Gib den Link der Seite ein. Es ist die Adresse, die du siehst, wenn die Seite geöffnet ist.",
    pageNote: "Eine Seite hat kein eigenes Passwort: Du öffnest sie über dein Facebook-Profil.",
    fieldLanguage: "Sprache der Inhalte",
    fieldOpensIn: "Browser",
    defaultBrowser: "Standardbrowser",
    // «Brave, Initech»; `name` is null when the browser no longer has the profile.
    profile: (p: NamedProfile) => profileText(p),
    fieldEmail: "E-Mail",
    fieldPassword: "Passwort",
    fieldCodes: "Backup-Codes",
    passwordKeep: "Gib ein neues ein, um es zu ändern",
    codesKeep: (n: number) => `${plural(n, "Code", "Codes")} im Tresor. Gib neue ein, um sie zu ersetzen.`,
    codesPlaceholder: "Ein Code pro Zeile",
    vaultNote: "Passwort und Codes bleiben im Tresor dieses Computers.",
    vaultWriteFailed: (code: string) => coded("Das Passwort konnte nicht in den Tresor geschrieben werden, daher wurde das Konto nicht gespeichert.", code),
    vaultTooLarge: "Passwort und Codes passen nicht in den Tresor. Entferne einige Codes.",
    vaultRemoveFailed: (code: string) => coded("Das Konto wurde entfernt, aber sein Passwort konnte nicht aus dem Tresor gelöscht werden.", code),
    fieldTwoStep: "Bestätigung in 2 Schritten",
    fieldRecoveryEmail: "E-Mail zur Wiederherstellung",
    fieldNote: "Notiz",
    optional: (label: string) => `${label} (optional)`,
    handleEmpty: "Gib den Nutzernamen ein. Unter diesem Namen siehst du\u00a0das Konto.",
    handleTaken: "Dieses Konto ist schon hinzugefügt.",
    languageTaken: (n: Network, by: string) => `${by} ist für diese Sprache schon eingetragen. Pro\u00a0Sprache ist nur ${n === "facebook" ? "eine Seite" : "ein Konto"} möglich.`,
    save: "Konto speichern",
    saveEdit: "Speichern",
    cancel: "Abbrechen",
    removeOpen: "Konto entfernen…",
    added: (handle: string) => `${handle} hinzugefügt.`,
    removed: (handle: string) => `${handle} entfernt.`,
  },
  removeAccount: {
    title: (handle: string, n: Network) => `${handle} · ${ACCOUNT_NAMES[n]} entfernen?`,
    body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) => {
      const parts = ["Dieses Konto", ...(hasTimes ? ["seine Postingzeiten"] : []), ...(secret ? [secret === "password" ? "sein Passwort im\u00a0Tresor" : "seine Backup-Codes im\u00a0Tresor"] : [])];
      return `${andList(parts)} ${parts.length === 1 ? "wird" : "werden"} dauerhaft aus Postbell gelöscht. Auf\u00a0${NETWORK_NAMES[n]} selbst ändert sich nichts.`;
    },
    confirm: "Konto entfernen",
    cancel: "Abbrechen",
  },
  // Settings › Notifications and App (`settings/V1 · default`, `· change-open`).
  settings: {
    notifyGroup: "Benachrichtigungen",
    notifyOnTime: "Benachrichtige mich, wenn es Zeit zum Posten ist",
    reminder: "Erinnere mich an verspätete Beiträge",
    reminderNote: "Postbell erinnert dich, wenn ein Beitrag so spät dran ist.",
    reminderOption: (min: ReminderInterval) => `Nach ${delay(min)}`,
    morning: "Morgens eine Übersicht senden",
    morningNote: "Eine Benachrichtigung mit den Beiträgen des Tages.",
    morningTime: "Uhrzeit der Morgenübersicht",
    appGroup: "App",
    language: "Sprache",
    languageSystem: "Wie Windows",
    startScreen: "Startseite",
    startScreenOption: { home: "Start", last: "Zuletzt geöffnet" } satisfies Record<StartScreen, string>,
    closeToTray: "Beim Schließen in den Infobereich minimieren",
    closeToTrayNote: "Benachrichtigungen kommen weiter an.",
    shortcuts: "Tastenkürzel",
    shortcutsNote: "Im Teilen-Bereich kopiert Strg+C die Beschreibung, Strg+O öffnet die Teilen-Seite und Strg+Enter markiert den Beitrag als geteilt. Im Verlauf sucht Strg+F.",
    aiGroup: "Beiträge mit KI vorbereiten",
    aiTerminalNote: "Führe das einmal in einem Terminal aus. Bitte dann um einen Beitrag. Er erscheint unter Freigabe.",
    aiDesktopNote: "Füge es in Settings > Developer > Edit Config unter \"mcpServers\" ein und starte Claude neu.",
    aiCopyCommand: "Befehl kopieren",
    aiCopyConfig: "Einstellung kopieren",
    aiAnywhere: "KI-Apps Dateien und Ordner überall auf diesem Computer nutzen lassen",
    aiAnywhereNote: "Eine KI-App könnte deine Dateien dann in jeden Ordner kopieren, auch in freigegebene.",
    aiRules: "KI-Apps Markenregeln speichern lassen, denen du im Chat zustimmst",
    aiRulesNote: "Postbell sieht deinen Chat nicht und verlässt sich auf die KI-App. Die letzte Änderung kannst du in den Einstellungen der Marke rückgängig machen.",
    launchAtLogin: "Mit Windows starten",
    launchAtLoginNote: "Startet im Hintergrund.",
    launchAtLoginFailed: (code: string) => coded("Die Starteinstellung konnte nicht gespeichert werden. Du kannst Postbell in den Windows-Einstellungen unter Apps > Autostart einschalten.", code),
    launchAtLoginBlocked: "Postbell ist in den Windows-Autostart-Apps ausgeschaltet. Schalte es unter Einstellungen > Apps > Autostart ein.",
    removeAll: "Alle Daten löschen",
    removeAllNote: "Beim Deinstallieren von Postbell über Windows bleiben gespeicherte Passwörter erhalten. Lösche sie vorher hier.",
    removeAllOpen: "Alles löschen…",
    removeAllButton: "Alles löschen",
    removeAllTitle: "Alle Daten löschen?",
    removeAllBody: "Marken, Konten, gespeicherte Passwörter und der Verlauf werden von diesem Computer gelöscht, und Postbell wird geschlossen. Inhaltsordner bleiben unberührt. Das lässt sich nicht rückgängig machen.",
    removeAllFailed: (code: string) => coded("Die Daten konnten nicht gelöscht werden.", code),
    recovery: "Deine Daten konnten nicht gelesen werden, daher ist der Rest der Einstellungen ausgeschaltet. Falls du sie vorher exportiert hast, importiere diese Datei, um ihn wieder einzuschalten.",
    dataGroup: "Daten",
    data: "Marken, Konten, Postingzeiten und Verlauf",
    dataNote: "Passwörter sind nicht enthalten. Sichere dafür den Tresor. Die Datei wird unverschlüsselt gespeichert.",
    export: "Exportieren…",
    import: "Importieren…",
    exported: (name: string) => `Daten gespeichert: ${name}`,
    exportFailed: (code: string) => coded("Die Datei konnte nicht gespeichert werden.", code),
    importFailed: (code: string) => coded("Die Datei konnte nicht geöffnet werden.", code),
    importNotData: "Diese Datei enthält keine Postbell-Daten. Wähle eine Datei, die du mit „Exportieren“ gespeichert hast.",
    importNewer: "Diese Datei stammt aus einer neueren Version von Postbell. Aktualisiere Postbell zuerst.",
    importTitle: "Daten importieren?",
    importBody: "Deine Marken, Konten, Postingzeiten, dein Verlauf und deine Einstellungen werden durch die Daten aus der Datei ersetzt. Passwörter und die Tresor-Sicherung bleiben unverändert.",
    importConfirm: "Importieren",
    importCancel: "Abbrechen",
    imported: "Daten importiert.",
    on: "An",
    off: "Aus",
  },
  // Settings › Password vault and its two dialogs (`settings/V1 · backup-dialog`, `· restore-dialog`, `· restore-error`).
  backup: {
    group: "Passwort-Tresor",
    row: "Tresor",
    rowNote: "Passwörter bleiben nur auf diesem Computer.",
    // «Letzte Sicherung: 3. November»; another year adds it.
    last: (at: LocalMs, today: LocalDate) => {
      const day = dateOf(at);
      const date = monthDay(utc(day));
      return `Letzte Sicherung: ${day.slice(0, 4) === today.slice(0, 4) ? date : withYear(date, day.slice(0, 4))}`;
    },
    never: "Noch keine Sicherung",
    save: "Sichern…",
    restore: "Aus Sicherung wiederherstellen…",
    saveTitle: "Tresor sichern",
    saveBody: "Wenn du die Passphrase vergisst, kannst du die Sicherung nicht öffnen. Postbell speichert die Passphrase nicht.",
    passphrase: "Passphrase für die Sicherung",
    passphraseHint: "Mindestens 12 Zeichen.",
    passphraseAgain: "Passphrase noch einmal eingeben",
    mismatch: "Die Passphrasen stimmen nicht überein.",
    empty: "Im Tresor sind keine Passwörter zum Sichern.",
    saveButton: "Sicherung speichern…",
    saved: (n: number) => `Passwörter für ${plural(n, "Konto", "Konten")} gesichert.`,
    saveFailed: (code: string) => coded("Die Sicherung konnte nicht gespeichert werden.", code),
    restoreTitle: "Aus Sicherung wiederherstellen",
    restoreBody: "Bei Konten, die an beiden Orten vorkommen, ersetzen die Passwörter aus der Sicherung die auf diesem Computer.",
    file: "Sicherungsdatei",
    pick: "Wählen…",
    restoreButton: "Wiederherstellen",
    unreadable: "Die Sicherung konnte nicht geöffnet werden. Die Passphrase ist falsch oder die Datei ist beschädigt. Im Tresor wurde nichts geändert.",
    restored: (n: number, skipped: number) =>
      `Passwörter für ${plural(n, "Konto", "Konten")} wiederhergestellt.${skipped > 0 ? ` ${plural(skipped, "Konto", "Konten")} aus der Sicherung ${skipped === 1 ? "ist" : "sind"} nicht auf diesem Computer.` : ""}`,
    restoreFailed: (code: string) => coded("Die Sicherung konnte nicht wiederhergestellt werden. Im Tresor wurde nichts geändert.", code),
    restorePartial: "Die Sicherung konnte nicht wiederhergestellt werden, und bei manchen Konten stehen jetzt womöglich die Passwörter aus der Sicherung. Prüfe sie auf der Seite Konten.",
    pickFailed: (code: string) => coded("Die Dateiauswahl konnte nicht geöffnet werden.", code),
    cancel: "Abbrechen",
    // `accounts/V1 · backup-reminder`
    reminder: (kind: "new-account" | "changed-password") =>
      kind === "new-account"
        ? "Das Passwort des neuen Kontos ist nicht gesichert. Es geht verloren, wenn du den Computer wechselst."
        : "Dieses Passwort wurde seit deiner letzten Sicherung geändert, daher ist es nicht in der Sicherung. Es geht verloren, wenn du den Computer wechselst.",
    later: "Später",
  },
  notice: { details: "Details", hideDetails: "Details ausblenden" },
  folder: {
    tag: "Laden fehlgeschlagen",
    missingTitle: "Der Inhaltsordner ist nicht erreichbar",
    missingBody: "Der Ordner wurde vielleicht verschoben, oder sein Laufwerk ist nicht verbunden.",
    unreadableTitle: "Der Inhaltsordner lässt sich nicht lesen",
    unreadableBody: (code: string) => coded("Prüfe die Windows-Berechtigungen des Ordners oder wähle einen anderen Ordner.", code),
    retry: "Erneut versuchen",
    settings: "Markeneinstellungen öffnen",
    emptyTitle: "Warten auf Inhalte",
    emptyBody: "Inhalte, die du freigibst, erscheinen hier.",
    rejected: (n: number) => `${plural(n, "Paket", "Pakete")} nicht geladen.`,
    rejectedHelp: "Repariere oder ersetze diese Pakete im Ordner der Marke und wähle dann „Erneut versuchen“.",
    rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
  },
  today: {
    groups: { late: "Verspätet", upcoming: "Als Nächstes", unscheduled: "Ohne Zeit", finished: "Erledigt" } satisfies Record<keyof TodayGroups, string>,
    noTime: NO_TIME,
    due: TAGS.due,
    skipped: TAGS.skipped,
    scheduled: TAGS.scheduled,
    stale: TAGS.stale,
    fileMissing: TAGS.fileMissing,
    undo: "Rückgängig",
    undoLabel: (title: string, format: string) => `„${title}“ (${format}) rückgängig machen`,
    emptyTitle: "Heute keine Beiträge",
    next: (at: LocalMs, today: LocalDate, brand?: string) => `Der nächste Beitrag${brand === undefined ? "" : ` für ${brand}`} ist ${dayAfter(dateOf(at), today)} um ${clock(timeOf(at))}.`,
    later: (contents: number) => `Im Ordner ${contents === 1 ? "liegt" : "liegen"} ${plural(contents, "Inhalt", "Inhalte")}.`,
    noNext: "Es sind keine weiteren Beiträge geplant.",
    skipEarlier: "Alle vor heute überspringen",
    openCalendar: "Kalender öffnen",
    setupNotice: "Für Benachrichtigungen brauchst du ein Konto und eine Postingzeit.",
    setupAction: { "add-account": "Konto hinzufügen", "enter-times": "Postingzeiten festlegen" } satisfies Record<SetupStep, string>,
  },
  contents: {
    summary: (total: number, today: number) => (today ? `${plural(total, "Inhalt", "Inhalte")}, ${count.format(today)} heute.` : `${plural(total, "Inhalt", "Inhalte")}.`),
    loading: "Inhalte werden geladen…",
    groups: { today: "Heute", planned: "Geplant", done: "Erledigt" } satisfies Record<ContentGroup, string>,
    shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} ${scheduled ? "erledigt" : "geteilt"}`,
    next: (s: Share, today: LocalDate) => {
      const time = s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : NO_TIME;
      if (s.status.kind === "late" && plannedDate(s) === today) return `Verspätet ${time}`;
      return `${dayWord(plannedDate(s), today)} ${time}`;
    },
    none: "–",
    tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} verspätet` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
    eyebrow: (file: ContentFile | null) =>
      file === null
        ? "Inhalt · Text"
        : file.kind === "video" ? ["Inhalt", "Video", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Inhalt · Bild",
    // A type sample in a text-only content's thumbnail.
    textTile: "Aa",
    sharesTitle: (done: number, total: number) => `Beiträge · ${done} / ${total}`,
    shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · kein Konto`),
    late: "Verspätet",
    done: "Geteilt",
    goLate: (p: Platform) => `Zum verspäteten Beitrag (${FORMATS[p]})`,
    goNext: (p: Platform) => `Zum nächsten Beitrag (${FORMATS[p]})`,
    skipLeft: "Restliche Beiträge überspringen",
    skipLeftNote: "Im\u00a0Verlauf änderbar.",
  },
  calendar: {
    summary: (total: number, finished: number) => `${plural(total, "Beitrag", "Beiträge")} diese Woche, ${finished ? `${count.format(finished)} erledigt` : "noch keiner erledigt"}.`,
    loading: "Kalender wird geladen…",
    waiting: (n: number) => `${plural(n, "Inhalt", "Inhalte")} diese Woche ${n === 1 ? "wird" : "werden"} erst angezeigt, wenn du ${n === 1 ? "ihn" : "sie"} unter Freigabe freigibst.`,
    range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
    day: (date: LocalDate) => {
      const d = utc(date);
      return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
    },
    today: "heute",
    previous: "Vorherige Woche",
    next: "Nächste Woche",
    thisWeek: "Heute",
    emptyTitle: "Diese Woche nichts",
    emptyBody: "Mit den Pfeilen gelangst du zu einer anderen Woche.",
    noTime: "Ohne Zeit",
    status: { late: "verspätet", due: "fällig", done: "geteilt", skipped: "übersprungen", scheduled: "geplant", stale: "dort ändern" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
  },
  approval: {
    summary: (total: number, pending: number, revision: number) => {
      const parts = [plural(total, "Inhalt", "Inhalte")];
      if (pending) parts.push(`${count.format(pending)} ${TALLY_WORDS.pending}`);
      if (revision) parts.push(`${count.format(revision)} ${TALLY_WORDS.revision}`);
      return `${parts.join(", ")}.`;
    },
    loading: "Wochen werden geladen…",
    // «Diese Woche · 9.–15. November», «Nächste Woche · 16.–22. November», then «23.–29. November»; another year adds it.
    week: (start: LocalDate, offset: number, today: LocalDate) => {
      const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
      return offset === 0 ? `Diese Woche · ${range}` : offset === 1 ? `Nächste Woche · ${range}` : range;
    },
    // Zeros are left out.
    tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${count.format(t[k])} ${TALLY_WORDS[k]}`).join(", "),
    mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${count.format(m[k])} ${MIX_WORDS[k](m[k])}`).join(", "),
    rights: RIGHTS_NAMES,
    risk: "Risiko",
    repeat: "Doppelt",
    status: STATUS,
    emptyTitle: "Nichts in den kommenden Wochen",
    emptyBody: "Neue Inhalte im Ordner erscheinen hier zur Freigabe.",
    // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
    move: {
      menu: "Anderer Tag…",
      to: (day: LocalDate) => {
        const d = utc(day);
        return `Auf ${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}. verschieben`;
      },
      // «November–Dezember»; a grid within one month names it alone.
      months: (first: LocalDate, last: LocalDate) => {
        const [a, b] = [MONTHS[utc(first).getUTCMonth()] ?? "", MONTHS[utc(last).getUTCMonth()] ?? ""];
        return a === b ? a : `${a}–${b}`;
      },
      weekdays: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
      day: (day: LocalDate, current: boolean) => (current ? `${fullDay(utc(day))}, aktueller Tag` : fullDay(utc(day))),
      moved: (day: LocalDate) => `Auf ${fullDay(utc(day))} verschoben.`,
      // The card may not be open, so a change from outside says what to do on the list.
      failed: (code: WriteFailure) =>
        coded(`Der Inhalt konnte nicht verschoben werden. ${code === "decision-changed" || code === "package-changed" ? "Er wurde außerhalb dieses Fensters geändert. Die Liste ist jetzt aktuell, verschiebe ihn also noch einmal." : decisionWhy(code)}`, code),
      undo: "Rückgängig",
    },
    card: {
      // «So, 22. Nov. · X und Instagram».
      eyebrow: (day: LocalDate, networks: readonly Network[]) => {
        // Three names would not fit the panel's top line, and the card's sections name them.
        const d = utc(day);
        return `${shortDay(d)} · ${networks.length > 2 ? `${networks.length} Plattformen` : andList(networks.map((n) => NETWORK_NAMES[n]))}`;
      },
      meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
      works: "Bilder",
      // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
      work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
      page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
      credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
      // «Quelle fehlt», «Jahr und Quelle fehlen».
      missing: (fields: readonly CreditField[]) => `${andList(fields.map((f) => CREDIT_FIELDS[f]))} ${fields.length === 1 ? "fehlt" : "fehlen"}`,
      section: sectionName,
      post: postName,
      reply: replyName,
      title: "Titel",
      // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
      pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "Datei" : carousel(p, files) ? "Seiten" : "Dateien"),
      preview: "Ungefähre Vorschau",
      previewHint: (p: Preview) => {
        const may = "der tatsächliche Zuschnitt kann abweichen.";
        switch (p.kind) {
          case "profile":
            return `Die erste Seite wird im Profilraster auf 3:4 zugeschnitten, angeheftete Beiträge stehen davor; ${may}`;
          case "row":
            return "Threads zeigt die Seiten in einer Reihe, den Rest erreichst du durch seitliches Wischen; die tatsächliche Größe kann abweichen.";
          case "grid": {
            const name = NETWORK_NAMES[p.network];
            if (p.count === 1) return `${name} zeigt ein Bild in etwa seiner eigenen Form; ${may}`;
            if (p.network === "facebook") {
              if (p.count === 2) return `Facebook zeigt die zwei Bilder nebeneinander; ${may}`;
              if (p.count < 5) return `Facebook zeigt das erste Bild über den anderen ${p.count === 3 ? "beiden" : "drei"}; ${may}`;
              return p.count === 5 ? `Facebook zeigt die fünf Bilder, zwei oben und drei unten; ${may}` : `Facebook zeigt die ersten fünf Bilder, zwei oben und drei unten, und legt +${p.more ?? 0} auf das fünfte; ${may}`;
            }
            if (p.count === 2) return `${name} legt die zwei Bilder nebeneinander und schneidet sie zu; ${may}`;
            return p.count === 3 ? `${name} zeigt das erste Bild links und die anderen beiden übereinander rechts, zugeschnitten; ${may}` : `${name} ordnet vier Bilder in einem 2×2-Raster an und schneidet sie zu; ${may}`;
          }
        }
      },
      pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : carousel(p, files) ? plural(files.length, "Seite", "Seiten") : plural(files.length, "Datei", "Dateien")),
      odd: (pages: readonly number[]) =>
        pages.length === 1
          ? `Seite ${pages[0]} hat eine andere Form. Instagram gibt jeder Seite die Ausrichtung, die du\u00a0wählst, daher wird sie zugeschnitten.`
          : `Seiten ${andList(pages.map(String))} haben eine andere Form. Instagram gibt jeder Seite die Ausrichtung, die du\u00a0wählst, daher werden sie zugeschnitten.`,
      // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
      crop: {
        button: (n: number) => `Seite ${n} zuschneiden`,
        cropped: (pages: readonly number[]) =>
          pages.length === 1 ? `Seite ${pages[0]} ist auf die Form der ersten Seite zugeschnitten.` : `Seiten ${andList(pages.map(String))} sind auf die Form der ersten Seite zugeschnitten.`,
        title: (n: number) => `Seite ${n} zuschneiden`,
        body: "Instagram zeigt jede Seite in\u00a0der Form der ersten Seite. Ziehe den Rahmen oder seine Ecken oder nutze die Pfeiltasten, +\u00a0und\u00a0−.",
        area: "Zuschnittbereich",
        save: "Speichern",
        remove: "Zuschnitt entfernen",
        cancel: "Abbrechen",
        failed: "Der Zuschnitt konnte nicht gespeichert werden.",
        unreadable: "Das Bild konnte nicht gelesen werden.",
      },
      alts: "Alt-Text",
      // «Cover · Instagram», «Bild 1 · X und Instagram», a work's second picture «Bild 1b · X».
      alt: (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`,
      // «3 / 4 Bilder · 113 / 280», «5 / 5 Hashtags · 590 / 2.200», «11 Seiten · 96 Zeichen».
      count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
      // The counts over their limit, as `count` writes them.
      over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
      oneTopic: (tags: Limited) => `Nur ${count.format(tags.max)} der ${count.format(tags.n)} Hashtags ${tags.max === 1 ? "wird" : "werden"} bei Threads zum Thema.`,
      copy: "Kopieren",
    },
    // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
    skip: {
      skip: (p: EntryPlatform) => `${sectionName(p)} überspringen`,
      undo: "Rückgängig",
      line: (p: EntryPlatform) => `Dieser Inhalt wird nicht auf ${sectionName(p)} geteilt.`,
      // «Wenn du freigibst, wird er nur auf X und Instagram geteilt.»
      only: (shared: readonly EntryPlatform[]) => `Wenn du freigibst, wird er nur auf ${andList(shared.map(sectionName))} geteilt.`,
      failed: (p: EntryPlatform, skip: boolean) => (skip ? `${sectionName(p)} konnte nicht übersprungen werden.` : "Das Überspringen konnte nicht rückgängig gemacht werden."),
    },
    // A package changed since its approval or a change request: the block on top, the marks on the works, the files and the texts.
    changed: {
      title: (since: Since) => ({ approved: "Nach deiner Freigabe geändert", revision: "Nach deiner Änderungsanfrage geändert", opened: "Geändert, während du ihn geöffnet hattest" })[since],
      // «Seiten 2 und 4 wurden geändert, während du diesen Beitrag geöffnet hattest. …»; without a picture, only that it changed.
      whileOpen: (names: readonly TargetPlace[], more: boolean) =>
        names.length === 0
          ? "Geändert, während du ihn geöffnet hattest"
          : `${placeNames(names)} ${names.length === 1 ? "wurde" : "wurden"} geändert, während du diesen Beitrag geöffnet hattest.${more ? " Auch anderes darin wurde geändert." : ""}`,
      // «Der Ersteller hat 1 Bild, 2 Texte und weitere Details geändert.»; without the manifest before, only that it changed.
      body: ({ since, summary }: CardChanges) => {
        const parts = summary
          ? [
              ...(summary.pictures ? [plural(summary.pictures, "Bild", "Bilder")] : []),
              ...(summary.videos ? [plural(summary.videos, "Video", "Videos")] : []),
              ...(summary.texts ? [plural(summary.texts, "Text", "Texte")] : []),
              ...(summary.other ? ["weitere Details"] : []),
            ]
          : [];
        const what = parts.length > 0 ? `Der Ersteller hat ${andList(parts)} geändert.` : "Der Ersteller hat den Inhalt geändert.";
        return { approved: `${what} Er wird erst geteilt, wenn du ihn erneut freigibst.`, revision: what, opened: `${what} Lies ihn noch einmal, bevor du entscheidest.` }[since];
      },
      file: "Datei geändert",
      // «Geändert: Cover und Notizseite 2.»
      pages: (names: readonly AltName[]) => `Geändert: ${andList(names.map(fileName))}.`,
      before: (since: Since) => ({ approved: "Die Version, die du freigegeben hast", revision: "Die Version, für die du Änderungen angefordert hast", opened: "Die Version, die du geöffnet hast" })[since],
    },
    // «Entscheidungsverlauf» at the card's end, newest first.
    history: {
      title: "Entscheidungsverlauf",
      line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "Du hast die Entscheidung rückgängig gemacht" : DECIDED[kind]),
      // «heute um 14:20 · Version 2»; an undo has only its time.
      meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · Version ${version}`),
      // A note whose part is no longer on the card, as when the producer removed a picture.
      gone: "Ein Teil, der nicht mehr auf der Karte ist",
      note: (place: string, body: string) => `${place}: ${body}`,
    },
    // A post's images shown large in place of the approval list.
    // What a page of the post shows, for the designer to change.
    page: {
      text: "Text",
      number: "Große Zahl",
      credit: "Bildnachweis",
      kind: "Seitenart",
      photo: "Foto",
      zoom: "Größe des Fotos",
      dragHint: "Zieh das Foto auf der Seite, um es zu verschieben.",
      photoArea: "Position des Fotos. Pfeiltasten verschieben das Foto, Plus und Minus ändern seine Größe.",
      pick: "Foto wählen…",
      pickOther: "Anderes Foto wählen…",
      larger: (px: number) => `Wähle ein Foto, das mindestens ${count.format(px)}\u00a0px breit ist.`,
      photoInvalid: "Postbell kann diese Datei nicht verwenden. Wähle ein PNG-, JPG- oder WebP-Foto mit höchstens 40\u00a0MB.",
      revert: "Änderungen verwerfen",
      restore: "Änderungen wiederherstellen",
      corrected: "Geändert",
      // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
      write: (whole: string) => `Schreib den Text der Seite. Soll sie ohne Text bleiben, wähle als Seitenart „${whole}“.`,
      missing: { text: "Diese Seite braucht einen Text.", number: "Diese Seite braucht eine große Zahl.", photo: "Diese Seitenart braucht ein Foto." } satisfies Record<Missing, string>,
      trouble: {
        font: "Die Schriftart dieser Seiten ist auf diesem Computer nicht vorhanden, deshalb lassen sie sich hier nicht ändern.",
        photo: "Das Foto lässt sich nicht öffnen. Wähle ein anderes.",
        logo: "Das Logo auf diesen Seiten lässt sich nicht öffnen, deshalb lassen sie sich hier nicht ändern.",
      } satisfies Record<Trouble, string>,
      // Why no decision can be taken yet.
      // The pages that wait for their text; a decision can be taken once they have it.
      textless: (pages: readonly number[]) => `${pages.length === 1 ? "Auf Seite" : "Auf den Seiten"} ${andList(pages.map(String))} fehlt noch der Text.`,
      unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `Seite ${n} hat keine große Zahl.`, photo: `Seite ${n} hat kein Foto.`, font: `Seite ${n} lässt sich auf diesem Computer nicht zeichnen.`, logo: `Seite ${n} lässt sich auf diesem Computer nicht zeichnen.` })[why],
      lost: (pages: readonly number[]) => `${pageNames(pages)} ${pages.length === 1 ? "wurde" : "wurden"} außerhalb dieses Fensters geändert, deshalb gingen deine Änderungen daran verloren.`,
      lostText: (n: number) => `Was du auf Seite ${n} geschrieben hattest, bevor sie außerhalb dieses Fensters geändert wurde`,
    },
    large: {
      pages: "Seiten",
      open: (name: string) => `${name}, groß anzeigen`,
      // Under the post's title while one image shows, with the name its notes carry.
      of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Seite ${p.name.n} von ${total}` : `${name} · ${n} von ${total}`),
      // The mark of an image with notes, in its button's name and tooltip.
      notes: (n: number) => plural(n, "Notiz", "Notizen"),
      backToList: "Zurück zur Freigabeliste",
      backToAll: (drawn: boolean) => (drawn ? "Zurück zu allen Seiten" : "Zurück zu allen Bildern"),
      check: (c: PageCheck): string => {
        switch (c.code) {
          case "overflow":
            return { text: "Der Text passt nicht auf die Seite.", number: "Die große Zahl passt nicht auf die Seite.", credit: "Der Bildnachweis passt nicht auf die Seite." }[c.part];
          case "contrast":
            return { text: "Der Text ist auf diesem Hintergrund schwer lesbar.", number: "Die große Zahl ist auf diesem Hintergrund schwer lesbar.", credit: "Der Bildnachweis ist auf diesem Hintergrund schwer lesbar." }[c.part];
          case "credit":
            return "Das Foto hat keinen Bildnachweis.";
          case "cut":
            return `Das Hauptmotiv ist zu ${c.value}\u00a0% abgeschnitten.`;
          case "covered":
            return `Der Text verdeckt ${c.value}\u00a0% des Hauptmotivs.`;
          case "soft":
            return `Das Foto ist zu klein für diese Seite. Es wurde ${count.format(c.value)}-fach vergrößert und kann unscharf wirken.`;
          case "small-photo":
            return "Das Foto nimmt auf dieser Seite wenig Platz ein.";
        }
      },
    },
    // A note tied to a part of the card, written with the next decision.
    notes: {
      target: "Notiz zu",
      // The card's own names, the platform first: «Bild 2», «X · Antwort 1», «Alt-Text · Cover · Instagram».
      place: (p: TargetPlace): string => {
        switch (p.kind) {
          case "content":
            return "Der ganze Inhalt";
          case "work":
            return `${ALT_ROLES.work} ${p.n}`;
          case "file":
            return fileName(p.name);
          case "title":
            return `${sectionName(p.platform)} · Titel`;
          case "text":
            return `${sectionName(p.platform)} · ${postName(p.platform)}`;
          case "reply":
            return `${sectionName(p.platform)} · ${replyName(p.platform, p.reply)}`;
          case "alt":
            return `Alt · ${fileName(p.name)} · ${postedOn(p.networks, p.others)}`;
        }
      },
      field: "Notiz",
      placeholder: "Notiz (optional)",
      add: "Notiz hinzufügen",
      pending: (n: number, pages: readonly number[]) => {
        const parts = [...(n > 0 ? [plural(n, "Notiz", "Notizen")] : []), ...(pages.length > 0 ? [`deine ${pages.length === 1 ? "Änderung an Seite" : "Änderungen an den Seiten"} ${andList(pages.map(String))}`] : [])];
        return `${capital(parts.join(" und "))} ${n + pages.length === 1 ? "wird" : "werden"} mit deiner Entscheidung gespeichert.`;
      },
      // The way out: a decision takes no more notes once it is given.
      full: `Du hast das Limit von ${NOTE_LIMITS.count} Notizen erreicht. Lösche eine, um eine neue hinzuzufügen.`,
      label: "Deine Notiz",
      remove: "Löschen",
    },
    showWeek: "Anzeigen",
    hideWeek: "Ausblenden",
    decision: {
      approve: "Freigeben",
      // A package changed since its approval.
      reapprove: "Erneut freigeben",
      // Why Approve stays closed: the credit check (`contracts/README.md`).
      blocked: (gap: CreditGap) => {
        if (gap.kind === "no-works") return "Der Inhalt nennt keine Werke, die genannt werden müssen. Freigeben geht erst, wenn der Ersteller sie ergänzt.";
        const [one] = gap.works;
        if (gap.works.length === 1 && one) return `Bei Bild ${one.n} fehlt: ${andList(one.fields.map((f) => CREDIT_FIELDS[f]))}. Freigeben geht erst nach dem Ergänzen.`;
        return `Bei den Bildern ${andList(gap.works.map((w) => String(w.n)))} fehlen Quellenangaben. Freigeben geht erst nach dem Ergänzen.`;
      },
      revise: "Änderungen anfordern",
      hold: "Später",
      undo: "Entscheidung zurücknehmen",
      retry: "Erneut versuchen",
      cancel: "Abbrechen",
      busy: { approved: "Wird freigegeben", revision: "Wird gespeichert", held: "Wird gespeichert", undo: "Wird rückgängig gemacht" },
      // While the files' fingerprint is taken.
      reading: (done: number, total: number) => `Dateien werden gelesen: ${count.format(done)} / ${count.format(total)}`,
      decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => DECIDED_AT[state](decidedOn(at, today)),
      failed: { approved: "Die Freigabe konnte nicht gespeichert werden.", revision: "Die Entscheidung konnte nicht gespeichert werden.", held: "Die Entscheidung konnte nicht gespeichert werden.", undo: "Die Entscheidung konnte nicht zurückgenommen werden." },
      why: decisionWhy,
      newer: "Die Entscheidung zu diesem Inhalt wurde in einer neueren Version von Postbell getroffen und lässt sich hier nicht ändern.",
    },
  },
  board: {
    general: "Allgemein",
    pick: "Board",
    addCard: "Karte hinzufügen",
    addFrame: "Rahmen hinzufügen",
    addImage: "Bild hinzufügen",
    flip: "Spiegeln",
    imageLabel: "Bild",
    imageFailed: (name: string) => `${name} konnte nicht hinzugefügt werden: nur PNG, JPEG, WebP oder GIF bis 40 MB und 150 Megapixel.`,
    dropLink: "Postbell lädt keine Bilder herunter: Speichere es zuerst oder kopiere es und füge es hier mit Strg+V ein.",
    dismiss: "Schließen",
    aiWon: "Eine KI-App hat dieses Board im selben Moment geändert, deine letzte Änderung wurde nicht übernommen. Strg+Z holt sie zurück.",
    request: "Beitrag anfordern",
    unrequest: "Anfrage zurücknehmen",
    requested: "Angefordert",
    inApproval: "In der Freigabe",
    inApprovalLabel: "Beitrag in der Freigabe öffnen",
    requestCopied: "Anfrage kopiert. Füge sie in deine KI-App ein.",
    requestFailed: "Die Anfrage konnte nicht kopiert werden. Versuche es noch einmal.",
    requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
      `Erstelle in Postbell einen Beitrag aus ${kind === "card" ? "der Karte" : "dem Rahmen"} „${name}“ auf dem Board ${label}. Lies das Board mit read_board {"board": "${board}"} und schreibe den Beitrag dann mit create_post für ${board === "general" ? "die passende Marke (list_brands)" : `die Marke "${board}"`}, mit "from_board": {"board": "${board}", "item": "${item}"}.`,
    zoomIn: "Vergrößern",
    zoomOut: "Verkleinern",
    fit: "Einpassen",
    rename: "Umbenennen",
    edit: "Bearbeiten",
    duplicate: "Duplizieren",
    zoomToSelection: "Auf Auswahl zoomen",
    remove: "Löschen",
    selectAll: "Alles auswählen",
    copy: "Kopieren",
    cut: "Ausschneiden",
    paste: "Einfügen",
    color: "Farbe",
    colors: { none: "Keine Farbe", red: "Rot", yellow: "Gelb", green: "Grün", purple: "Lila" },
    align: "Ausrichten",
    alignLeft: "Links",
    alignCenter: "Horizontal zentrieren",
    alignRight: "Rechts",
    alignTop: "Oben",
    alignMiddle: "Vertikal zentrieren",
    alignBottom: "Unten",
    distributeX: "Horizontal verteilen",
    distributeY: "Vertikal verteilen",
    front: "Nach vorne",
    back: "Nach hinten",
    moveTo: "Auf anderes Board verschieben",
    copyTo: "Auf anderes Board kopieren",
    sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("de-DE")} ${n === 1 ? "Element" : "Elemente"} ${moved ? "verschoben" : "kopiert"} nach „${board}“.`,
    sendFailed: "Die Elemente konnten nicht auf das andere Board geschrieben werden; hier hat sich nichts geändert.",
    find: "Auf dem Board suchen",
    findPlaceholder: "Suchen",
    findCount: (at: number, total: number) => (total === 0 ? "Keine Treffer" : `${at}/${total}`),
    cardPlaceholder: "Eine Idee notieren",
    framePlaceholder: "Gruppe ohne Namen",
    frameHint: "Ziehen zum Verschieben · Doppelklick oder Eingabe: umbenennen",
    ai: "KI",
    aiLabel: "Von einer KI-App hinzugefügt",
    cardLabel: "Ideenkarte",
    frameLabel: "Gruppe",
    emptyTitle: "Ideen für kommende Beiträge",
    emptyBody: "Füge Karten und Bilder hinzu, gruppiere sie in\u00a0Rahmen, oder lass eine KI-App dieses Board füllen. Nichts\u00a0auf einem Board wird geteilt.",
    hint: "Mit Leertaste oder mittlerer Maustaste ziehen, um dich zu bewegen · Strg + Mausrad zoomt · Strg+Z macht rückgängig · Bilder ablegen oder einfügen",
    loading: "Board wird geöffnet…",
    failed: "Dieses Board konnte nicht geöffnet werden.",
    saveFailed: "Das Board konnte nicht gespeichert werden.",
    removeFailed: (code: string) => coded("Das Board der Marke konnte nicht gelöscht werden.", code),
    retry: "Erneut versuchen",
  },
  history: {
    summary: (total: number, skipped: number) => (skipped ? `${plural(total, "Beitrag", "Beiträge")}, ${count.format(skipped)} übersprungen.` : `${plural(total, "Beitrag", "Beiträge")}.`),
    loading: "Verlauf wird geladen…",
    emptyTitle: "Noch kein Verlauf",
    emptyBody: "Beiträge, die du teilst oder überspringst, erscheinen hier.",
    filterLabel: "Status",
    exportCsv: "Als CSV speichern",
    // Columns of the CSV file; «;» where Excel expects it for this language.
    csv: { header: ["Tag", "Uhrzeit", "Status", "Format", "Marke", "Titel", "Beitragslink", "Markiert am"], shared: "Geteilt", skipped: "Übersprungen", scheduled: "Geplant", separator: ";", file: (day: LocalDate) => `postbell-verlauf-${day}.csv` },
    searchLabel: "Suchen",
    searchPlaceholder: "Titel, Marke oder Plattform suchen",
    noResults: (q: string) => `Keine Beiträge zu „${q}“.`,
    filters: { all: "Alle Status", done: "Geteilt", skipped: "Übersprungen" } satisfies Record<HistoryFilter, string>,
    noMatch: { all: "", done: "Noch nichts geteilt.", skipped: "Noch nichts übersprungen." } satisfies Record<HistoryFilter, string>,
    // «Heute», «Gestern · Dienstag, 10. November», else «Montag, 9. November».
    day: (day: LocalDate, today: LocalDate) => {
      const diff = daysFrom(today, day);
      const full = fullDay(utc(day));
      return diff === 0 ? "Heute" : diff === -1 ? `Gestern · ${full}` : full;
    },
    marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => `Als ${status === "skipped" ? "übersprungen" : status === "scheduled" ? "geplant" : "geteilt"} markiert am ${monthDay(new Date(at))} um ${clock(timeOf(at))}`,
    gone: "Fehlt",
    undone: "Rückgängig gemacht.",
    post: "Beitrag",
    postLabel: (title: string, format: string) => `Beitrag „${title}“ öffnen (${format})`,
    menuLabel: (title: string, format: string) => `Mehr für „${title}“ (${format})`,
    openPost: "Beitrag öffnen",
    noRepost: "Als „Nicht erneut posten“ markieren",
    clearMark: "Markierung entfernen",
    tag: "Nicht erneut posten",
    repostMarked: "Als „Nicht erneut posten“ markiert.",
    repostCleared: "Markierung entfernt.",
    openFailed: "Der Beitrag konnte nicht geöffnet werden.",
    more: (hidden: number) => `Ältere anzeigen (${plural(hidden, "Eintrag", "Einträge")})`,
  },
  home: {
    emptyBody: "Öffne den Kalender einer Marke, um die Woche zu sehen.",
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
    due: (handle: string, platform: Platform) => `Zeit zum Posten: ${handle} · ${FORMATS[platform]}`,
    late: (minutes: number, handle: string, platform: Platform) => `${delay(minutes)} verspätet: ${handle} · ${FORMATS[platform]}`,
    format: (platform: Platform) => FORMATS[platform],
    open: "Öffnen",
    openHome: "Start öffnen",
    snooze: "15 Min. später",
    many: "Es ist Zeit für {n} Beiträge",
    digest: (n: number) => (n === 1 ? "Heute 1 Beitrag" : `Heute ${n} Beiträge`),
  },
  tray: {
    labels: {
      open: "Postbell öffnen",
      quit: "Beenden",
      tooltip: "Postbell",
      hiddenTitle: "Postbell läuft im Hintergrund",
      hiddenBody: "Du bekommst weiterhin Benachrichtigungen. Zum Beenden klicke mit der rechten Maustaste auf das Postbell-Symbol im Infobereich und wähle Beenden.",
    },
    // The tray menu's first line: late posts and the next one today.
    status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
      const parts = [late ? `${count.format(late)} verspätet` : "", next ? `Als Nächstes: ${next.time}, ${next.format}` : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "Heute ist nichts mehr zu teilen";
    },
  },
  session: {
    start: "Woche planen",
    eyebrow: (n: number, total: number, s: Share) => `${n} von ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
    when: (p: PlannedAt) => (p.kind === "at" ? `${fullDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${fullDay(utc(p.date))}, ohne Zeit`),
    shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${shortDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${shortDay(utc(p.date))}`),
    later: "Später",
    endTitle: "Die Woche ist geplant",
    endBody: (n: number) => (n === 0 ? "Diese Woche ist kein Beitrag mehr zu planen." : n === 1 ? "1 Beitrag wartet auf seiner Plattform." : `${n} Beiträge warten auf ihren Plattformen.`),
    // Posts of the week no platform takes ahead of time.
    left: "Selbst zu teilen",
    exit: "Zurück zu Postbell",
  },
  share: {
    eyebrow: (s: Share) =>
      [
        ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "kein Konto"]),
        s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : "keine Zeit",
      ].join(" · "),
    late: (minutes: number) => `${delay(minutes)} verspätet`,
    noTime: "Keine Zeit",
    done: (t: TimeOfDay) => `Geteilt · ${clock(t)}`,
    skipped: (t: TimeOfDay) => `Übersprungen · ${clock(t)}`,
    noTimeNotice: (platform: Platform) => `Für ${FORMATS[platform]} ist keine Postingzeit\u00a0festgelegt.`,
    addTime: "Zeit festlegen",
    fileLine: (file: ContentFile, size: number | null) => {
      const name = file.path.slice(file.path.lastIndexOf("/") + 1);
      if (size === null) return `${name} · nicht gefunden`;
      const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} x ${file.height}`;
      return [name, shape, fileSize(size)].join(" · ");
    },
    steps: {
      prepare: (n: number) => `${n} · Vorbereiten`,
      post: (n: number, post: number) => `${n} · Beitrag ${post}`,
      reply: (n: number, reply: number) => `${n} · Antwort ${reply}`,
      share: (n: number) => `${n} · Teilen`,
      mark: (n: number) => `${n} · Markieren`,
    },
    // Threads takes every post in one window; X and Bluesky take each reply under the one before.
    threadHint: (post: number, posts: number) =>
      post < posts ? `Füge ihn unter Beitrag ${post - 1} im selben Fenster hinzu.` : `Füge ihn unter Beitrag ${post - 1} hinzu und teile dann ${posts === 2 ? "beide" : posts === 3 ? "alle drei" : "alle"} auf einmal.`,
    replyHint: (reply: number) => (reply === 1 ? "Poste ihn als Antwort unter dem Beitrag." : `Poste ihn als Antwort unter Antwort ${reply - 1}.`),
    copy: "Beschreibung kopieren",
    reveal: "Im Ordner zeigen",
    revealMany: "Im Ordner zeigen",
    copyFiles: (n: number) => (n === 1 ? "Datei kopieren" : "Dateien kopieren"),
    dragOut: (n: number) => (n === 1 ? "In den Browser ziehen" : "Alle zusammen in den Browser ziehen"),
    dragHint: (n: number) => (n === 1 ? "Du kannst die Datei auch in den Browser ziehen." : "Du kannst die Dateien auch zusammen in den Browser ziehen."),
    // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
    cropped: "Wie die erste Seite zugeschnitten",
    item: fileLabel,
    copyAlt: "Kopieren",
    missingFiles: missingLabels,
    openPage: (name: string) => `Seite ${name} öffnen`,
    opensIn: (p: NamedProfile) => (p.name === null ? "Das Browserprofil dieses Kontos wurde nicht gefunden." : `Öffnet sich in ${profileText(p)}.`),
    open: (handle: string, platform: Platform) => `${NETWORK_NAMES[networkOf(platform)]} als ${handle} öffnen`,
    accountCheck: (handle: string, platform: Platform) => `Prüfe,\u00a0ob du bei ${NETWORK_NAMES[networkOf(platform)]} als ${handle} angemeldet bist.`,
    checks: {
      failed: failedCheck,
      passed: (measures: readonly Measure[]) => `${andList(measures.map((m) => MEASURES[m]))} ${measures.length === 1 ? "liegt" : "liegen"} im\u00a0erlaubten Rahmen.`,
      aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (nur in der Handy-App)" : ""),
      page: (name: string) => `Poste als ${name}, nicht mit deinem Profil.`,
      pageSwitches: (aiLabel: boolean) => (aiLabel ? "Aktiviere „KI-Kennzeichnung“ und deaktiviere „In Story teilen“ und „Bewerben“." : "Deaktiviere „KI-Kennzeichnung“, „In Story teilen“ und „Bewerben“."),
      noCrosspost: (platform: Platform) => (platform === "threads" ? "Teile ihn nicht auch auf Instagram oder Facebook." : "Deaktiviere „Auf Facebook teilen“ und „Auf Threads teilen“."),
      linkPreview: "Entferne die Linkvorschau.",
      uploaded: (video: boolean) => `Warte, bis ${video ? "jede Datei" : "jedes Bild"} hochgeladen ist.`,
      language: (l: Language, replies: boolean) => `Stelle die Sprache des Beitrags${replies ? " und jeder Antwort" : ""} auf ${LANGUAGE_NAMES[l]} ein.`,
    },
    addAccount: (platform: Platform) => `${accountNoun(networkOf(platform))} hinzufügen`,
    noAccount: (platform: Platform) => `Diese Marke hat kein ${NETWORK_NAMES[networkOf(platform)]}-Konto.`,
    fileWait: "Wähle zuerst die Datei.",
    mediaNeeded: (platform: Platform) => `${NETWORK_NAMES[networkOf(platform)]} braucht ein Bild oder ein Video. Dieser Beitrag hat keins.`,
    missingNotice: "Die Datei wurde verschoben oder gelöscht.",
    restore: "Datei wählen…",
    mark: "Als geteilt markieren",
    link: "Beitragslink (optional)",
    linkProblem: (platform: Platform, problem: LinkProblem) =>
      `${problem === "other-site" ? `Dieser Link ist nicht von ${NETWORK_NAMES[networkOf(platform)]}.` : problem === "too-long" ? "Dieser Link ist zu lang." : "Das ist kein https-Link."} Du kannst das Feld leer lassen.`,
    returned: (platform: Platform) => `Du bist zurück von ${NETWORK_NAMES[networkOf(platform)]}. Hast du geteilt?`,
    shared: "Ja, geteilt",
    notYet: "Noch nicht",
    undo: "Rückgängig",
    skip: "Diesen Beitrag überspringen",
    skipNote: "Im\u00a0Verlauf änderbar.",
    markScheduled: "Als geplant markieren",
    scheduledIt: "Geplant",
    // A post scheduled on its platform and moved or changed in Postbell since.
    moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `${NETWORK_NAMES[networkOf(p)]} veröffentlicht diesen Beitrag am\u00a0${planned(there)}.\nHier gilt jetzt: ${planned(here)}.`,
    edited: (p: Platform) => `Der Beitrag wurde geändert, nachdem du ihn geplant hast.\n${NETWORK_NAMES[networkOf(p)]} veröffentlicht die alte Fassung.`,
    changedThere: "Dort auch geändert",
  },
  post: {
    new: "Neuer Beitrag",
    newOn: (day: LocalDate) => `Neuer Beitrag am ${fullDay(utc(day))}`,
    eyebrowNew: "Neuer Beitrag",
    eyebrowEdit: "Beitrag bearbeiten",
    title: "Eigenen Beitrag schreiben",
    files: "Bilder oder Video",
    drop: "Zieh Bilder oder ein Video hierher, oder füge ein kopiertes Bild mit Strg+V ein.",
    pick: "Dateien auswählen",
    addMore: "Weitere hinzufügen",
    dropNew: "Loslassen für einen neuen Beitrag",
    dropDay: (day: LocalDate) => `Loslassen für einen Beitrag am ${fullDay(utc(day))}`,
    dropHere: "Loslassen, um sie dem Beitrag hinzuzufügen",
    reading: "Dateien werden gelesen…",
    refused: (names: readonly string[]) => `Nicht hinzugefügt: ${names.join(", ")}. Möglich sind Bilder als PNG, JPEG, WebP oder GIF und Videos als MP4, MOV oder WebM.`,
    full: "Ein Beitrag fasst bis zu 20 Dateien. Die übrigen wurden weggelassen.",
    file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} von ${of}. Mit den Pfeiltasten links und rechts verschieben.`),
    removeFile: (name: string) => `${name} entfernen`,
    filesFixed: "Die Konten in diesem Beitrag verwenden verschiedene Dateien. Hier lassen sie sich nicht ändern.",
    pagesFixed: "Postbell hat diese Bilder gezeichnet, deshalb kannst du hier keine Dateien hinzufügen.",
    openPages: "Seiten bearbeiten",
    toPages: "Seiten erstellen",
    toPagesHint: "Aus\u00a0jedem Foto wird eine Seite im\u00a0Stil der\u00a0Marke. Den\u00a0Text jeder Seite schreibst du\u00a0im\u00a0nächsten Schritt.",
    unmade: (why: Unmade) => {
      switch (why.code) {
        case "font":
          return "Die\u00a0Seiten konnten nicht erstellt werden. Die\u00a0Schriftart im\u00a0Seitendesign der\u00a0Marke fehlt auf\u00a0diesem Computer. Wähle\u00a0in\u00a0den\u00a0Markeneinstellungen eine andere.";
        case "logo":
          return "Die\u00a0Seiten konnten nicht erstellt werden. Das\u00a0Logo der\u00a0Marke lässt sich nicht öffnen. Wähle\u00a0es\u00a0in\u00a0den\u00a0Markeneinstellungen neu\u00a0aus.";
        case "photo":
          return `Die\u00a0Seiten konnten nicht erstellt werden. ${why.name} lässt sich nicht öffnen oder ist\u00a0zu\u00a0groß. Entferne\u00a0die\u00a0Datei oder füge ein\u00a0Foto mit\u00a0höchstens 40\u00a0MB hinzu.`;
        case "failed":
          return "Die\u00a0Seiten konnten nicht erstellt werden. Versuche\u00a0es\u00a0noch einmal.";
      }
    },
    pagesMade: (n: number) => (n === 1 ? "1 Seite erstellt. Schreib ihren Text und gib den Beitrag dann frei." : `${n} Seiten erstellt. Schreib ihre Texte und gib den Beitrag dann frei.`),
    // Why Undo did nothing: another new post was started, or the post was decided.
    notUndone: (why: "started" | "decided") => ({ started: "Nicht rückgängig gemacht. Du hast schon einen anderen neuen Beitrag angefangen.", decided: "Nicht rückgängig gemacht. Du hast über diesen Beitrag schon entschieden." })[why],
    text: "Text",
    // The choice of whose text the field holds: every account's, or one's own.
    whose: "Wessen Text",
    everyone: "Für alle Konten",
    only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n]}: eigener Text` : `Nur ${NETWORK_NAMES[n]}`),
    sameText: "Gemeinsamen Text verwenden",
    insert: (name: string) => `+ ${name}`,
    accounts: "Konten",
    account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n]} · kein Konto hinzugefügt` : `${NETWORK_NAMES[n]} · ${handle}`),
    needs: (what: "media" | "video") => (what === "media" ? "Braucht Bild oder Video" : "Braucht ein Video"),
    count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
    youtubeTitle: "YouTube-Titel",
    day: "Tag",
    dayName: (day: LocalDate, today: LocalDate) => {
      const name = fullDay(utc(day));
      const diff = daysFrom(today, day);
      return diff === 0 ? `Heute · ${name}` : diff === 1 ? `Morgen · ${name}` : name;
    },
    dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [fullDay(utc(day)), ...(day === today ? ["heute"] : []), ...(busy ? ["hat einen Beitrag"] : [])].join(", "),
    dayHint: "Jedes Konto postet zu seiner eigenen Uhrzeit.",
    month: (day: LocalDate) => `${MONTHS[utc(day).getUTCMonth()]} ${day.slice(0, 4)}`,
    previousMonth: "Voriger Monat",
    nextMonth: "Nächster Monat",
    ai: "Bild oder Video wurde mit KI erstellt",
    toCalendar: "In den Kalender",
    toApproval: "Zur Freigabe",
    save: "Speichern",
    cancel: "Abbrechen",
    saving: "Beitrag wird gespeichert…",
    reopen: "Neue Version öffnen",
    problem: (p: DraftProblem) => {
      switch (p.field) {
        case "networks":
          return "Wähle mindestens ein Konto.";
        case "title":
          return "Schreib den Titel, den YouTube verlangt.";
        case "text":
          if (p.code === "empty") return "Schreib einen Text oder füge eine Datei hinzu.";
          return p.network === null ? "Der Text ist zu lang. Erlaubt sind 5.000 Zeichen." : `Der Text für ${NETWORK_NAMES[p.network]} ist zu lang. Erlaubt sind 5.000 Zeichen.`;
      }
    },
    failed: (code: WriteFailure) => coded(`Der Beitrag konnte nicht gespeichert werden. ${postWhy(code)}`, code),
    notApproved: (code: WriteFailure) => coded("Der Beitrag ist gespeichert, steht aber noch nicht im Kalender. Gib ihn auf der Seite „Freigabe“ frei.", code),
    added: (day: LocalDate) => `Beitrag für ${fullDay(utc(day))} hinzugefügt.`,
    waiting: "Gespeichert. Der Beitrag wartet auf der Seite „Freigabe“.",
    saved: "Beitrag gespeichert.",
    dropped: "Deine Änderungen wurden verworfen.",
    // The name of a post with no words in it, such as an image named with symbols only.
    untitled: "Beitrag ohne Titel",
    noAccountsTitle: "Füge zuerst ein Konto hinzu",
    noAccountsBody: "Beiträge werden von den Konten der Marke geteilt.",
    edit: "Bearbeiten",
    remove: "Entfernen",
    removeTitle: (title: string) => `„${title}“ entfernen?`,
    removeBody: "Der Beitrag und seine Dateien kommen in den Papierkorb. Dort kannst du sie wiederherstellen.",
    removeConfirm: "In den Papierkorb",
    removed: "Beitrag in den Papierkorb verschoben.",
    removeFailed: (code: PortErrorCode) => coded(`Der Beitrag konnte nicht entfernt werden. ${postWhy(code)}`, code),
  },
  toast: {
    launchOffer: "Erinnerungen kommen nur, solange Postbell geöffnet ist.",
    launchOfferAction: "Mit Windows öffnen",
    launchOn: "Postbell öffnet sich beim Start von Windows.",
    copied: "Beschreibung kopiert.",
    altCopied: "Alt-Text kopiert.",
    copyFailed: "Die Beschreibung konnte nicht kopiert werden.",
    altCopyFailed: "Der Alt-Text konnte nicht kopiert werden.",
    done: "Als geteilt markiert.",
    skipped: "Beitrag übersprungen.",
    scheduled: "Als geplant markiert.",
    updatedThere: "Beide sind jetzt gleich.",
    skippedMany: (n: number) => `${plural(n, "Beitrag", "Beiträge")} übersprungen.`,
    fileMissing: "Datei nicht gefunden.",
    fileChanged: "Die Datei hat sich geändert, der Inhalt wird neu gelesen. Ein freigegebener Beitrag geht zurück zur Freigabe.",
    revealFailed: "Der Explorer konnte nicht geöffnet werden.",
    openFailed: "Der Browser konnte nicht geöffnet werden.",
    profileMissing: "Das Browserprofil des Kontos wurde nicht gefunden. Wähle es neu aus.",
    textDropped: (n: Network) => `Die Beschreibung ist zu lang, um sie bei ${NETWORK_NAMES[n]} automatisch einzufügen. Kopiere sie und füge sie dort selbst ein.`,
    restored: "Datei in den Ordner des Pakets kopiert.",
    present: "Die Datei ist schon vorhanden.",
    fileType: (ext: string) => `Falscher Dateityp. Wähle eine Datei mit der Endung ${ext}.`,
    restoreFailed: "Die Datei konnte nicht kopiert werden.",
    filesCopied: "Kopiert. Mit Strg+V einfügen.",
    filesNotCopied: "Die Dateien konnten nicht kopiert werden.",
    dragFailed: "Die Dateien ließen sich nicht ziehen. Versuch es mit Kopieren.",
    undo: "Rückgängig",
  },
  formats: FORMATS,
  shortFormats: SHORT_FORMATS,
  // Sticker names: not shown; used by screen readers and the picker tooltip.
  stickerNames: {
    camera: "Kamera",
    night: "Mond",
    crown: "Krone",
    guitar: "Gitarre",
    "movie-clapper": "Filmklappe",
    "paint-brush": "Pinsel",
    balloon: "Luftballon",
    anchor: "Anker",
    tv: "Fernseher",
    flashlight: "Taschenlampe",
    frame: "Rahmen",
    rocket: "Rakete",
    fire: "Feuer",
    trophy: "Pokal",
    bot: "Roboter",
    plane: "Flugzeug",
    "coffee-cup-1": "Kaffee",
    "hot-air-balloon": "Heißluftballon",
    pizza: "Pizza",
    "ice-cream": "Eis",
    cake: "Kuchen",
    sunny: "Sonne",
    snowflake: "Schneeflocke",
    thunderstorm: "Gewitter",
  } satisfies Record<StickerName, string>,
  setup: {
    welcome: "Postbell installieren",
    version: (v: string) => `Version ${v}`,
    desktop: "Desktop-Verknüpfung erstellen",
    install: "Installieren",
    installing: "Wird installiert…",
    updateTitle: (from: string) => (from ? `Postbell ${from} ist installiert` : "Eine ältere Version von Postbell ist installiert"),
    updateLine: (to: string) => `Sie wird auf ${to} aktualisiert. Deine Marken, Konten und Daten bleiben erhalten.`,
    update: "Aktualisieren",
    updating: "Wird aktualisiert…",
    sameTitle: (v: string) => `Postbell ${v} ist schon installiert`,
    reinstall: "Neu installieren",
    newerTitle: "Eine neuere Version von Postbell ist installiert",
    newerLine: (installed: string, file: string) => `Installiert ist Version ${installed}. Dieses Installationsprogramm hat Version ${file}.`,
    installed: "Postbell ist installiert",
    updated: "Postbell wurde aktualisiert",
    open: "Postbell öffnen",
    close: "Schließen",
    confirmTitle: "Postbell deinstallieren?",
    confirmLine: "Dateien in deinen Markenordnern werden nicht gelöscht.",
    removeData: "Auch Marken, Konten und Daten löschen",
    removeDataWarning: "Auch Passwörter werden gelöscht; das lässt sich nicht rückgängig machen.",
    remove: "Deinstallieren",
    removing: "Wird deinstalliert…",
    cancel: "Abbrechen",
    removed: "Postbell wurde deinstalliert",
    removedLine: (dataRemoved: boolean) =>
      dataRemoved ? "Deine Marken, Konten und Daten wurden ebenfalls gelöscht." : "Deine Marken, Konten und Daten wurden behalten. Sie sind wieder\u00a0da,\u00a0wenn du Postbell erneut installierst.",
    retry: "Erneut versuchen",
    forceClose: "Für mich schließen",
    progress: "Fortschritt",
    tag: { install: "Installation fehlgeschlagen", update: "Aktualisierung fehlgeschlagen", uninstall: "Deinstallation fehlgeschlagen", open: "Öffnen fehlgeschlagen" },
    stateCode: "SETUP_STATE_INVALID",
    stateTitle: "Das Setup wurde nicht gestartet",
    error: (uninstall: boolean, code: string) => {
      const [title, fix] =
        SETUP_ERRORS[code] ?? (uninstall ? ["Die Deinstallation wurde nicht abgeschlossen", "Versuche es erneut."] : ["Das Setup wurde nicht abgeschlossen", "Versuche es erneut. Falls es weiter nicht klappt, lade das Installationsprogramm neu herunter."]);
      return { title, line: coded(fix, code) };
    },
    stateLine: (code: string) => coded("Lade das Installationsprogramm neu herunter.", code),
  },
  placeholder: {
    body: "Diese Seite ist noch nicht fertig.",
  },
  dev: {
    app: "App",
    language: "Sprache",
    store: "Datendatei",
    state: "Daten",
    contents: "Inhalte",
    backup: "Kopie der nicht lesbaren Daten",
    outside: "Liest außerhalb des Ordners",
    preview: "Vorschau",
    previewOutside: "Vorschauen außerhalb des Ordners",
    languageLine: (language: string, windows: readonly string[]) => `${language} · Windows: ${windows.join(", ")}`,
    stateLine: (state: string, records: number) => `${state}, ${plural(records, "Datensatz", "Datensätze")}`,
    contentsLine: (contents: number, rejected: number, ms: number) => `${plural(contents, "Paket", "Pakete")}, ${count.format(rejected)} abgelehnt, ${ms} ms`,
  },
} as const;

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "Ordner nicht gefunden" : p.kind === "unreadable" ? "Ordner nicht lesbar" : `${plural(p.packages.length, "Paket", "Pakete")} nicht geladen`);

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "die Paketinfo ist kein gültiges JSON";
    case "unknown-version":
      return "die Paketinfo hat eine Version, die Postbell nicht kennt";
    case "invalid-shape":
      return `die Paketinfo hat ein Problem bei ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "die Paketinfo konnte nicht gelesen werden";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "das Paket braucht eine neuere Version von Postbell";
    case "brand-mismatch":
      return `für eine andere Marke gemacht (ID ${r.brand})`;
    case "duplicate-id":
      return `ein anderes Paket hat dieselbe Inhalts-ID (${r.id})`;
  }
}
