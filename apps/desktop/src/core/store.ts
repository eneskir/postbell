import { LANGUAGES, type Platform } from "./manifest.ts";
import { BROWSERS, PROFILE_PATTERN, type BrowserProfile } from "./browsers.ts";
import { readChoice, trimChoice, type LookChoice } from "./page-look.ts";
import { PICTURE_SOURCES, RULE_FIELDS, RULE_TEXT_MAX, RULE_WHY_MAX, trimRules, type BrandRules } from "./brand-rules.ts";
import { folderKey } from "./names.ts";
import { validate, type Schema } from "./schema.ts";
import { LINK_MAX, postLinkOf } from "./post-link.ts";
import { PRINT_PATTERN, type PostPrint } from "./post-print.ts";
import { LANGUAGE_SETTINGS } from "./language.ts";
import { BRAND_PAGES, DEFAULT_SETTINGS, HOME, REMINDER_INTERVALS, START_SCREENS, type BrandPage, type Place, type Settings } from "./settings.ts";
import { FORMATS, formatsOf, isPage, NETWORKS, TWO_STEP, type Account, type AccountDetails, type AccountId, type BrandId, type Network, type PlannedAt, type ShareId, type ShareRecord, type Times, type TwoStep } from "./shares.ts";
import { formatLocal, formatTime, parseDate, parseLocal, parseTime, TIME_PATTERN, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

// Version 2 added the account details (e-mail, 2-step type, recovery e-mail, note) and the title and planned time on
// records; version 3 the vault backup state; version 4 the app settings and the last open page; version 5 the Onay
// page as a last page; version 6 the interface language; version 7 the Facebook and Bluesky networks and the Threads,
// Facebook and Bluesky share times; version 8 an account's name (a Facebook Page's); version 10 German, Spanish,
// French and Portuguese as interface languages; version 11 the setting that lets AI apps use files anywhere, off in
// an older file, and the mark on a brand an AI app made; version 12 a brand's snippets and the morning notice's switch
// and time; version 13 an account's browser profile, the mark on a post scheduled on its platform and a brand's page
// look; version 14 a brand's rules for AI apps and the setting that lets one save rules agreed to in its chat, off in an
// older file. An older file reads with the newer fields at their defaults; the next save writes the current version.
export const STORE_VERSION = 14;
// The interface languages before version 10.
const LANGUAGE_SETTINGS_V6 = ["system", "en-US", "en-GB", "tr"];

// Text the designer keeps for a brand's posts, such as a signature or a hashtag set; `always` asks an AI app to end
// every post's text with it.
export type Snippet = { readonly id: string; readonly name: string; readonly text: string; readonly always: boolean };
export const SNIPPETS_MAX = 20;
export const SNIPPET_TEXT_MAX = 500;

export type Brand = {
  readonly id: BrandId;
  readonly name: string;
  // An unknown sticker name falls back to one derived from the id, so the file stays readable.
  readonly sticker: string;
  readonly folder: string;
  // Set by `postbell --mcp` on a brand it adds: that folder was the AI app's choice, so it widens no AI file access.
  // Dropped when the designer sets the folder in the window.
  readonly madeBy?: "ai";
  // Absent when there are none.
  readonly snippets?: readonly Snippet[];
  // Absent: the default look.
  readonly pageLook?: LookChoice;
  // Absent when there are none and none are proposed.
  readonly rules?: BrandRules;
};
export type Group = { readonly id: string; readonly name: string; readonly open: boolean; readonly brands: readonly BrandId[] };
export type Sidebar = { readonly collapsed: boolean; readonly width: number; readonly openBrands: readonly BrandId[] };
// `last`: when the last vault backup was saved. `pending`: what changed in the vault since then, for the reminder on
// Hesaplar; a new account outranks a changed password. `later`: the reminder was put off until the next change.
export type BackupPending = "new-account" | "changed-password";
export const BACKUP_PENDING: readonly BackupPending[] = ["new-account", "changed-password"];
export type BackupState = { readonly last?: LocalMs; readonly pending?: BackupPending; readonly later?: true };

export type StoreFile = {
  readonly version: typeof STORE_VERSION;
  readonly brands: readonly Brand[];
  readonly groups: readonly Group[];
  readonly accounts: readonly Account[];
  readonly records: readonly ShareRecord[];
  readonly settings: Settings;
  readonly sidebar: Sidebar;
  readonly backup: BackupState;
  // Where «Açılış ekranı: Son açık sayfa» opens.
  readonly lastPage: Place;
};

export const EMAIL_MAX = 254;
export const NOTE_MAX = 500;
export const NAME_MAX = 80;

export const SIDEBAR_MIN = 224;
export const SIDEBAR_DEFAULT = 240;
export const SIDEBAR_MAX = 280;

export const emptyStore = (): StoreFile => ({
  version: STORE_VERSION,
  brands: [],
  groups: [],
  accounts: [],
  records: [],
  settings: DEFAULT_SETTINGS,
  sidebar: { collapsed: false, width: SIDEBAR_DEFAULT, openBrands: [] },
  backup: {},
  lastPage: HOME,
});

const SLUG = "^[a-z0-9]+(?:-[a-z0-9]+)*$";
const str = (maxLength: number, extra: Partial<Schema> = {}): Schema => ({ type: "string", minLength: 1, maxLength, ...extra });
const obj = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const LOCAL_MINUTE = "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$";
const LOCAL_DAY = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";

const accountV1: Record<string, Schema> = {
  id: str(80, { pattern: SLUG }),
  brand: str(40, { pattern: SLUG }),
  network: { type: "string", enum: NETWORKS },
  handle: str(100),
  language: { type: "string", enum: LANGUAGES },
  times: obj(Object.fromEntries(FORMATS.map((p) => [p, { type: "string", pattern: TIME_PATTERN }])), []),
};
const accountV2: Record<string, Schema> = { ...accountV1, email: str(EMAIL_MAX), twoStep: { type: "string", enum: TWO_STEP }, recoveryEmail: str(EMAIL_MAX), note: str(NOTE_MAX) };
const accountV8: Record<string, Schema> = { ...accountV2, name: str(NAME_MAX) };
const accountV13: Record<string, Schema> = { ...accountV8, opensIn: obj({ browser: { type: "string", enum: BROWSERS }, profile: str(20, { pattern: PROFILE_PATTERN }) }) };
const recordV1: Record<string, Schema> = {
  share: str(200, { pattern: "^[a-z0-9-]+/[a-z0-9-]+/[a-z-]+$" }),
  status: { type: "string", enum: ["done", "skipped"] },
  at: { type: "string", pattern: LOCAL_MINUTE },
};
const recordV2: Record<string, Schema> = { ...recordV1, title: str(300), planned: { type: "string", pattern: `${LOCAL_MINUTE}|${LOCAL_DAY}` } };
const recordV9: Record<string, Schema> = { ...recordV2, link: str(LINK_MAX, { pattern: "^https://" }), noRepost: { type: "boolean", const: true } };
const recordV13: Record<string, Schema> = { ...recordV9, scheduled: str(16, { pattern: PRINT_PATTERN }) };

type Version = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
const backupSchema = obj({ last: { type: "string", pattern: LOCAL_MINUTE }, pending: { type: "string", enum: BACKUP_PENDING }, later: { type: "boolean", const: true } }, []);
// An absent setting takes its default, so a file needs only the ones it changed.
const settingsSchema = (version: Version): Schema => obj(
  {
    notifyOnTime: { type: "boolean" },
    reminderInterval: { type: "integer", enum: REMINDER_INTERVALS },
    startScreen: { type: "string", enum: START_SCREENS },
    launchAtLogin: { type: "boolean" },
    closeToTray: { type: "boolean" },
    ...(version >= 6 ? { language: { type: "string", enum: version >= 10 ? LANGUAGE_SETTINGS : LANGUAGE_SETTINGS_V6 } } : {}),
    ...(version >= 11 ? { aiFilesAnywhere: { type: "boolean" } } : {}),
    ...(version >= 12 ? { morningNotice: { type: "boolean" }, morningTime: { type: "string", pattern: TIME_PATTERN } } : {}),
    ...(version >= 14 ? { aiRulesFromChat: { type: "boolean" } } : {}),
  },
  [],
);
const snippetSchema = obj({ id: str(40, { pattern: SLUG }), name: str(NAME_MAX), text: str(SNIPPET_TEXT_MAX), always: { type: "boolean" } });
const ruleText: Schema = { type: "string", maxLength: RULE_TEXT_MAX };
const rulesSchema = obj(Object.fromEntries(RULE_FIELDS.map((f) => [f, f === "sources" ? { type: "array", maxItems: PICTURE_SOURCES.length, items: { type: "string", enum: PICTURE_SOURCES } } : ruleText])), []);
const brandRulesSchema = obj({ set: rulesSchema, changed: rulesSchema, proposed: obj({ change: rulesSchema, why: str(RULE_WHY_MAX) }, ["change"]), declined: rulesSchema }, ["set"]);
// Which fields a kind takes is checked in `placeOf`.
const PLACE_KINDS: readonly Place["kind"][] = ["home", "history", "settings", "brand", "brand-settings"];
const placeSchema = obj({ kind: { type: "string", enum: PLACE_KINDS }, brand: str(40, { pattern: SLUG }), page: { type: "string", enum: BRAND_PAGES } }, ["kind"]);

const storeSchema = (version: Version): Schema => {
  const base: Record<string, Schema> = {
  version: { type: "integer", const: version },
  brands: {
    type: "array",
    items: obj(
      {
        id: str(40, { pattern: SLUG }),
        name: str(80),
        sticker: str(40, { pattern: SLUG }),
        folder: str(1000),
        ...(version >= 11 ? { madeBy: { type: "string", enum: ["ai"] } } : {}),
        ...(version >= 12 ? { snippets: { type: "array", minItems: 1, maxItems: SNIPPETS_MAX, items: snippetSchema } } : {}),
        // Read leniently (`readChoice`): a damaged look costs the brand its look, never the whole store.
        ...(version >= 13 ? { pageLook: {} } : {}),
        ...(version >= 14 ? { rules: brandRulesSchema } : {}),
      },
      ["id", "name", "sticker", "folder"],
    ),
  },
  groups: {
    type: "array",
    items: obj({ id: str(40, { pattern: SLUG }), name: str(80), open: { type: "boolean" }, brands: { type: "array", items: str(40, { pattern: SLUG }) } }),
  },
  accounts: { type: "array", items: version === 1 ? obj(accountV1) : obj(version >= 13 ? accountV13 : version >= 8 ? accountV8 : accountV2, Object.keys(accountV1)) },
  records: { type: "array", items: version === 1 ? obj(recordV1) : obj(version >= 13 ? recordV13 : version >= 9 ? recordV9 : recordV2, Object.keys(recordV1)) },
  settings: version >= 4 ? settingsSchema(version) : obj({}, []),
  sidebar: obj({
    collapsed: { type: "boolean" },
    width: { type: "integer", minimum: SIDEBAR_MIN, maximum: SIDEBAR_MAX },
    openBrands: { type: "array", items: str(40, { pattern: SLUG }) },
  }),
  };
  if (version < 3) return obj(base);
  const withBackup = { ...base, backup: backupSchema };
  return version === 3 ? obj(withBackup) : obj({ ...withBackup, lastPage: placeSchema }, [...Object.keys(withBackup)]);
};

export type StoreState =
  | { readonly kind: "empty" }
  | { readonly kind: "ready"; readonly store: StoreFile }
  | { readonly kind: "unreadable"; readonly reason: "invalid-json" | "invalid-shape"; readonly path?: string; readonly rule?: string }
  | { readonly kind: "newer-version"; readonly version: number };

export const canWrite = (s: StoreState): boolean => s.kind === "empty" || s.kind === "ready";

export function parseStoreText(text: string | null): StoreState {
  if (text === null) return { kind: "empty" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "unreadable", reason: "invalid-json" };
  }
  const version = typeof raw === "object" && raw !== null ? (raw as { version?: unknown }).version : undefined;
  if (typeof version === "number" && Number.isInteger(version) && version > STORE_VERSION) return { kind: "newer-version", version };
  const numbered = typeof version === "number" && Number.isInteger(version) && version >= 1;
  const v = validate(storeSchema(numbered ? (version as Version) : STORE_VERSION), raw);
  if (v) return { kind: "unreadable", reason: "invalid-shape", path: v.path, rule: v.rule };
  const r = raw as RawStore;
  const records: ShareRecord[] = [];
  for (const [i, rec] of r.records.entries()) {
    const at = parseLocal(rec.at);
    if (at === null) return { kind: "unreadable", reason: "invalid-shape", path: `records[${i}].at`, rule: "calendar" };
    const planned = rec.planned === undefined ? undefined : parsePlanned(rec.planned);
    if (planned === null) return { kind: "unreadable", reason: "invalid-shape", path: `records[${i}].planned`, rule: "calendar" };
    // A link is checked against its share's platform, as when it was typed; only a shared post has a link or a mark.
    const platform = FORMATS.find((p) => p === rec.share.split("/")[2]);
    const link = rec.link === undefined ? null : platform && rec.status === "done" ? postLinkOf(platform, rec.link) : undefined;
    if (link !== null && (link?.kind !== "link" || link.url !== rec.link)) return { kind: "unreadable", reason: "invalid-shape", path: `records[${i}].link`, rule: "link" };
    if (rec.noRepost && rec.status !== "done") return { kind: "unreadable", reason: "invalid-shape", path: `records[${i}].noRepost`, rule: "status" };
    if (rec.scheduled !== undefined && rec.status !== "done") return { kind: "unreadable", reason: "invalid-shape", path: `records[${i}].scheduled`, rule: "status" };
    records.push({
      share: rec.share as ShareId,
      status: rec.status,
      at,
      ...(rec.title === undefined ? {} : { title: rec.title }),
      ...(planned ? { planned } : {}),
      ...(rec.link === undefined ? {} : { link: rec.link }),
      ...(rec.noRepost ? { noRepost: true as const } : {}),
      ...(rec.scheduled === undefined ? {} : { scheduled: rec.scheduled as PostPrint }),
    });
  }
  const brands: Brand[] = [];
  for (const [i, b] of r.brands.entries()) {
    if (brands.some((x) => x.id === b.id)) return { kind: "unreadable", reason: "invalid-shape", path: `brands[${i}].id`, rule: "unique" };
    const snippets = b.snippets?.map((x) => ({ id: x.id, name: x.name, text: x.text, always: x.always }));
    const twice = snippets?.findIndex((x, j) => snippets.findIndex((y) => y.id === x.id) !== j) ?? -1;
    if (twice >= 0) return { kind: "unreadable", reason: "invalid-shape", path: `brands[${i}].snippets[${twice}].id`, rule: "unique" };
    const pageLook = readChoice(b.pageLook);
    const rules = b.rules && trimRules(b.rules);
    brands.push({ id: b.id as BrandId, name: b.name, sticker: b.sticker, folder: b.folder, ...(b.madeBy ? { madeBy: b.madeBy } : {}), ...(snippets ? { snippets } : {}), ...(pageLook ? { pageLook } : {}), ...(rules ? { rules } : {}) });
  }
  const known = new Set<string>(brands.map((b) => b.id));
  const groupIds = new Set<string>();
  const grouped = new Set<string>();
  for (const [i, g] of r.groups.entries()) {
    if (groupIds.has(g.id)) return { kind: "unreadable", reason: "invalid-shape", path: `groups[${i}].id`, rule: "unique" };
    groupIds.add(g.id);
    for (const [j, b] of g.brands.entries()) {
      if (!known.has(b)) return { kind: "unreadable", reason: "invalid-shape", path: `groups[${i}].brands[${j}]`, rule: "brand-ref" };
      if (grouped.has(b)) return { kind: "unreadable", reason: "invalid-shape", path: `groups[${i}].brands[${j}]`, rule: "unique" };
      grouped.add(b);
    }
  }
  const accounts: Account[] = [];
  for (const [i, a] of r.accounts.entries()) {
    if (accounts.some((x) => x.id === a.id)) return { kind: "unreadable", reason: "invalid-shape", path: `accounts[${i}].id`, rule: "unique" };
    if (!known.has(a.brand)) return { kind: "unreadable", reason: "invalid-shape", path: `accounts[${i}].brand`, rule: "brand-ref" };
    const own = formatsOf(a.network);
    const times: Partial<Record<Platform, TimeOfDay>> = {};
    for (const [p, t] of Object.entries(a.times)) {
      if (!own.includes(p as Platform)) return { kind: "unreadable", reason: "invalid-shape", path: `accounts[${i}].times.${p}`, rule: "network" };
      times[p as Platform] = parseTime(t) as TimeOfDay;
    }
    accounts.push({ id: a.id as AccountId, brand: a.brand as BrandId, network: a.network, handle: a.handle, language: a.language, times, ...detailsOf(a.network, a) });
  }
  for (const [i, b] of r.sidebar.openBrands.entries())
    if (!known.has(b)) return { kind: "unreadable", reason: "invalid-shape", path: `sidebar.openBrands[${i}]`, rule: "brand-ref" };
  const last = r.backup?.last === undefined ? undefined : parseLocal(r.backup.last);
  if (last === null) return { kind: "unreadable", reason: "invalid-shape", path: "backup.last", rule: "calendar" };
  const lastPage = r.lastPage === undefined ? HOME : placeOf(r.lastPage);
  if (lastPage === null) return { kind: "unreadable", reason: "invalid-shape", path: "lastPage", rule: "kind" };
  if ("brand" in lastPage && !known.has(lastPage.brand)) return { kind: "unreadable", reason: "invalid-shape", path: "lastPage.brand", rule: "brand-ref" };
  return {
    kind: "ready",
    store: {
      version: STORE_VERSION,
      brands,
      groups: r.groups.map((g) => ({ id: g.id, name: g.name, open: g.open, brands: g.brands as BrandId[] })),
      accounts,
      records,
      settings: settingsOf(r.settings),
      sidebar: { collapsed: r.sidebar.collapsed, width: r.sidebar.width, openBrands: r.sidebar.openBrands as BrandId[] },
      backup: { ...(last ? { last } : {}), ...(r.backup?.pending ? { pending: r.backup.pending } : {}), ...(r.backup?.later ? { later: true as const } : {}) },
      lastPage,
    },
  };
}

// An older version is the current one without the newer fields.
type RawStore = {
  brands: { id: string; name: string; sticker: string; folder: string; madeBy?: "ai"; snippets?: Snippet[]; pageLook?: unknown; rules?: BrandRules }[];
  groups: { id: string; name: string; open: boolean; brands: string[] }[];
  accounts: ({ id: string; brand: string; network: Network; handle: string; language: Account["language"]; times: Record<string, string> } & RawDetails)[];
  records: { share: string; status: "done" | "skipped"; at: string; title?: string; planned?: string; link?: string; noRepost?: true; scheduled?: string }[];
  settings: RawSettings;
  sidebar: { collapsed: boolean; width: number; openBrands: string[] };
  backup?: { last?: string; pending?: BackupPending; later?: true };
  lastPage?: RawPlace;
};
type RawSettings = Partial<Omit<Settings, "morningTime">> & { morningTime?: string };
type RawDetails = { name?: string; email?: string; twoStep?: TwoStep; recoveryEmail?: string; note?: string; opensIn?: BrowserProfile };
type RawPlace = { kind: Place["kind"]; brand?: string; page?: BrandPage };

function settingsOf({ morningTime, ...rest }: RawSettings): Settings {
  return { ...DEFAULT_SETTINGS, ...rest, ...(morningTime === undefined ? {} : { morningTime: parseTime(morningTime) as TimeOfDay }) };
}

// A brand place needs its brand, a brand page also its page; the others take neither.
function placeOf(p: RawPlace): Place | null {
  switch (p.kind) {
    case "home":
    case "history":
    case "settings":
      return p.brand === undefined && p.page === undefined ? { kind: p.kind } : null;
    case "brand":
      return p.brand !== undefined && p.page !== undefined ? { kind: "brand", brand: p.brand as BrandId, page: p.page } : null;
    case "brand-settings":
      return p.brand !== undefined && p.page === undefined ? { kind: "brand-settings", brand: p.brand as BrandId } : null;
  }
}

// An absent field stays absent, so a store read back equals the one written. A Page keeps no sign-in field, so
// a Facebook account saved with sign-in fields before version 8 reads without them; another account keeps no name.
function detailsOf(network: Network, d: AccountDetails): AccountDetails {
  const opensIn = d.opensIn === undefined ? {} : { opensIn: { browser: d.opensIn.browser, profile: d.opensIn.profile } };
  if (isPage(network)) return { ...(d.name === undefined ? {} : { name: d.name }), ...(d.note === undefined ? {} : { note: d.note }), ...opensIn };
  return {
    ...(d.email === undefined ? {} : { email: d.email }),
    ...(d.twoStep === undefined ? {} : { twoStep: d.twoStep }),
    ...(d.recoveryEmail === undefined ? {} : { recoveryEmail: d.recoveryEmail }),
    ...(d.note === undefined ? {} : { note: d.note }),
    ...opensIn,
  };
}

function parsePlanned(s: string): PlannedAt | null {
  if (s.includes("T")) {
    const at = parseLocal(s);
    return at === null ? null : { kind: "at", at };
  }
  const date = parseDate(s);
  return date === null ? null : { kind: "unscheduled", date };
}

const plannedText = (p: PlannedAt): string => (p.kind === "at" ? formatLocal(p.at) : p.date);

const timesText = (t: Times): Record<string, string> =>
  Object.fromEntries(FORMATS.flatMap((p) => (t[p] === undefined ? [] : [[p, formatTime(t[p])]])));

export function serializeStore(s: StoreFile): string {
  const raw = {
    version: s.version,
    brands: s.brands.map((b) => ({ id: b.id, name: b.name, sticker: b.sticker, folder: b.folder, ...(b.madeBy ? { madeBy: b.madeBy } : {}), ...(b.snippets?.length ? { snippets: b.snippets.map((x) => ({ id: x.id, name: x.name, text: x.text, always: x.always })) } : {}), ...(b.pageLook ? { pageLook: trimChoice(b.pageLook) } : {}), ...(b.rules ? { rules: trimRules(b.rules) ?? undefined } : {}) })),
    groups: s.groups.map((g) => ({ id: g.id, name: g.name, open: g.open, brands: g.brands })),
    accounts: s.accounts.map((a) => ({ id: a.id, brand: a.brand, network: a.network, handle: a.handle, language: a.language, times: timesText(a.times), ...detailsOf(a.network, a) })),
    records: s.records.map((r) => ({
      share: r.share,
      status: r.status,
      at: formatLocal(r.at),
      ...(r.title === undefined ? {} : { title: r.title }),
      ...(r.planned === undefined ? {} : { planned: plannedText(r.planned) }),
      ...(r.link === undefined ? {} : { link: r.link }),
      ...(r.noRepost ? { noRepost: true } : {}),
      ...(r.scheduled === undefined ? {} : { scheduled: r.scheduled }),
    })),
    settings: {
      notifyOnTime: s.settings.notifyOnTime,
      reminderInterval: s.settings.reminderInterval,
      startScreen: s.settings.startScreen,
      launchAtLogin: s.settings.launchAtLogin,
      closeToTray: s.settings.closeToTray,
      language: s.settings.language,
      aiFilesAnywhere: s.settings.aiFilesAnywhere,
      aiRulesFromChat: s.settings.aiRulesFromChat,
      morningNotice: s.settings.morningNotice,
      morningTime: formatTime(s.settings.morningTime),
    },
    sidebar: { collapsed: s.sidebar.collapsed, width: s.sidebar.width, openBrands: s.sidebar.openBrands },
    backup: {
      ...(s.backup.last === undefined ? {} : { last: formatLocal(s.backup.last) }),
      ...(s.backup.pending === undefined ? {} : { pending: s.backup.pending }),
      ...(s.backup.later ? { later: true } : {}),
    },
    lastPage: { kind: s.lastPage.kind, ...("brand" in s.lastPage ? { brand: s.lastPage.brand } : {}), ...(s.lastPage.kind === "brand" ? { page: s.lastPage.page } : {}) },
  };
  return `${JSON.stringify(raw, null, 2)}\n`;
}

// «Veriler»: the exported file is the store itself, named by the day.
export const dataFileName = (day: LocalDate): string => `postbell-veriler-${day}.json`;

// An import replaces everything except this computer's own state: the vault backup record, the Run value and what
// AI apps may do, which a file from elsewhere must never widen. A folder the designer has not set here counts as one an AI
// app named, so it opens nothing to AI apps until the designer chooses it in the brand's settings.
// With no readable store that state is unknown, so it starts as on a first launch.
export const importedStore = (current: StoreFile | null, file: StoreFile): StoreFile => {
  const here = current ?? emptyStore();
  const set = new Set(here.brands.filter((b) => !b.madeBy).map((b) => folderKey(b.folder)));
  const brands = file.brands.map((b): Brand => (set.has(folderKey(b.folder)) ? b : { ...b, madeBy: "ai" }));
  return { ...file, brands, backup: here.backup, settings: { ...file.settings, launchAtLogin: here.settings.launchAtLogin, aiFilesAnywhere: here.settings.aiFilesAnywhere, aiRulesFromChat: here.settings.aiRulesFromChat } };
};

export const withRecord = (s: StoreFile, r: ShareRecord): StoreFile => ({
  ...s,
  records: [...s.records.filter((x) => x.share !== r.share), r],
});

// Marks a share «do not share again», or clears the mark; a share with no record is left as it is.
export const withNoRepost = (s: StoreFile, share: ShareId, on: boolean): StoreFile => ({
  ...s,
  records: s.records.map((r) => {
    if (r.share !== share) return r;
    const { noRepost: _, ...rest } = r;
    return on ? { ...rest, noRepost: true } : rest;
  }),
});

// Undo removes the record with any «do not share again» mark on it.
export const withoutRecord = (s: StoreFile, share: ShareId): StoreFile =>
  s.records.some((x) => x.share === share) ? { ...s, records: s.records.filter((x) => x.share !== share) } : s;
