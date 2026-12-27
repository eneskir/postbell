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
import { RIGHTS, STANDINGS, type Standing } from "../../core/approval.ts";
import type { ContentGroup, ContentTag } from "../../core/contents.ts";
import type { HistoryFilter } from "../../core/history.ts";
import type { LinkProblem } from "../../core/post-link.ts";
import type { AiSwitch, Effect, Failed, Measure } from "../../core/platform-rules.ts";
import { networkOf, plannedDate, type Network, type PlannedAt, type Share, type ShareRecord, type TodayGroups, type TwoStep } from "../../core/shares.ts";
import type { Hidden } from "../../core/text-checks.ts";
import { DAY, dateOf, formatTime, timeOf, weekOf, type LocalDate, type LocalMs, type TimeOfDay } from "../../core/time.ts";
import type { PackageRejection, Review } from "../../core/packages.ts";
import type { PortErrorCode } from "../../core/port.ts";
import type { ReminderInterval, StartScreen } from "../../core/settings.ts";
import type { BrandProblem } from "../../core/today.ts";
import type { StickerName } from "../assets.gen.ts";
import type { Text } from "../text.ts";
import { coded, type Coded, type Message } from "./coded.ts";
import type { Unmade } from "../page-make.ts";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const SHORT_DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function dayAfter(day: LocalDate, today: LocalDate): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  const d = new Date(ms);
  return Math.round((ms - Date.parse(`${today}T00:00:00Z`)) / DAY) === 1 ? "yarın" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${DAYS[d.getUTCDay()]}`;
}

// The day of a content's next share: «Sıradaki» for today, «Dün», «Yarın», the weekday within the next week, else «24 Kasım».
function dayWord(day: LocalDate, today: LocalDate): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  const diff = Math.round((ms - Date.parse(`${today}T00:00:00Z`)) / DAY);
  const d = new Date(ms);
  if (diff === 0) return "Sıradaki";
  if (diff === -1) return "Dün";
  if (diff === 1) return "Yarın";
  return diff > 1 && diff < 7 ? (DAYS[d.getUTCDay()] ?? "") : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// «19 Kasım Perşembe».
function longDay(day: LocalDate): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${DAYS[d.getUTCDay()]}`;
}

// Possessive suffix after a number, by how its last word is read: «1'i», «2'si», «6'sı», «10'u», «100'ü».
const UNITS = ["", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
const TENS = ["", "u", "si", "u", "ı", "si", "ı", "i", "i", "ı"];
export function possessive(n: number): string {
  const a = Math.abs(Math.trunc(n));
  if (a === 0) return "ı";
  if (a % 10) return UNITS[a % 10] ?? "";
  if (a % 100) return TENS[(a % 100) / 10] ?? "";
  if (a % 1000) return "ü";
  if (a % 1_000_000) return "i";
  return "u";
}

// Dative suffix after a number, by how its last word is read: «1'e», «2'ye», «6'ya», «10'a», «20'ye», «100'e».
// For a version the last part is read: «0.1.1'e», «0.2.0'a».
const DATIVE_UNITS = ["a", "e", "ye", "e", "e", "e", "ya", "ye", "e", "a"]; // units 0-9
const DATIVE_TENS = ["", "a", "ye", "a", "a", "ye", "a", "e", "e", "a"]; // tens 10-90
export function dative(n: number): string {
  const a = Math.abs(Math.trunc(n));
  if (a === 0) return "a";
  if (a % 10) return DATIVE_UNITS[a % 10] ?? "e";
  if (a % 100) return DATIVE_TENS[(a % 100) / 10] ?? "a";
  if (a % 1_000_000) return "e";
  return "a";
}
const versionDative = (v: string) => `${v}'${dative(Number(v.split(".").at(-1)))}`;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["Postbell kapanmadı", "Postbell'i kapatıp yeniden dene."],
  SETUP_WRITE_FAILED: ["Dosyalar yazılamadı", "Diskte yer olduğuna bak, sonra yeniden dene."],
  SETUP_DATA_MOVE_FAILED: ["Postbell'in verisi taşınamadı", "Klasörü açık tutan pencereyi kapatıp yeniden dene."],
  SETUP_SHORTCUT_FAILED: ["Kısayol oluşturulamadı", "Yeniden dene. Sürerse bilgisayarı yeniden başlat."],
  SETUP_REGISTRY_FAILED: ["Windows kaydı yazılamadı", "Yeniden dene. Sürerse bilgisayarı yeniden başlat."],
  SETUP_OPEN_FAILED: ["Postbell açılmadı", "Postbell'i Başlat menüsünden aç."],
  UNINSTALL_DIR_LOCKED: ["Kurulum klasörü silinemedi", "Klasörü açık tutan pencereyi kapatıp yeniden dene."],
  UNINSTALL_DATA_LOCKED: ["Postbell'in verisi silinemedi", "Klasörü açık tutan pencereyi kapatıp yeniden dene."],
  UNINSTALL_VAULT_FAILED: ["Kayıtlı şifreler silinemedi", "Yeniden dene."],
  UNINSTALL_SHORTCUT_FAILED: ["Kısayol silinemedi", "Yeniden dene."],
  UNINSTALL_REGISTRY_FAILED: ["Windows kaydı silinemedi", "Yeniden dene."],
};

// Genitive after the possessive: «1'inin», «2'sinin», «6'sının», «10'unun».
export function possessiveGenitive(n: number): string {
  const p = possessive(n);
  const v = p.at(-1) ?? "ı";
  return `${p}n${v}n`;
}

// Genitive suffix after a number, from its possessive: «1'in», «2'nin», «6'nın», «10'un».
export function genitive(n: number): string {
  const p = possessive(n);
  return p.startsWith("s") ? `n${p.slice(1)}n` : `${p}n`;
}

// Locative suffix after a time: the minutes are read unless zero, else the hour: «09:00'da», «14:15'te», «18:40'ta».
const AT_UNITS = ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"]; // units 0-9
const AT_TENS = ["", "da", "de", "da", "ta", "de"]; // tens 10-50
export function atSuffix(t: TimeOfDay): string {
  const n = t % 60 || Math.floor(t / 60);
  return (n % 10 || n === 0 ? AT_UNITS[n % 10] : AT_TENS[n / 10]) ?? "da";
}

const atTime = (t: TimeOfDay) => `${formatTime(t)}'${atSuffix(t)}`;

const NO_TIME = "--:--";

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} gün`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} dk`;
  return m ? `${h} sa ${m} dk` : `${h} sa`;
}

// «9-15 Kasım 2026», «30 Kasım-6 Aralık 2026»; `year` false leaves the year out, but a range across two years names both.
function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
  const [a, b] = [new Date(`${first}T00:00:00Z`), new Date(`${last}T00:00:00Z`)];
  const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
  const [am, bm] = [MONTHS[a.getUTCMonth()], MONTHS[b.getUTCMonth()]];
  if (ay !== by) return `${a.getUTCDate()} ${am} ${ay}-${b.getUTCDate()} ${bm} ${by}`;
  const y = year ? ` ${by}` : "";
  return am === bm ? `${a.getUTCDate()}-${b.getUTCDate()} ${bm}${y}` : `${a.getUTCDate()} ${am}-${b.getUTCDate()} ${bm}${y}`;
}

const TALLY_WORDS = { approved: "onaylı", pending: "bekliyor", revision: "değişsin", held: "bekletiliyor" } satisfies Record<Standing, string>;
const MIX_WORDS = { "public-domain": "kamu malı", own: "kendi işin", recent: "yakın dönem" } satisfies Record<Rights, string>;


const FORMATS = {
  x: "X",
  "instagram-reels": "Instagram Reels",
  "instagram-post": "Instagram gönderisi",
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

// Network name with its locative suffix, by pronunciation: X is read «eks», Threads «treds», Facebook «feysbuk»,
// Bluesky «bluskay», YouTube «yutub».
const BROWSER_NAMES = { chrome: "Chrome", edge: "Edge", brave: "Brave", vivaldi: "Vivaldi" } satisfies Record<Browser, string>;
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (bulunamadı)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = {
  x: ["X", "te"],
  instagram: ["Instagram", "da"],
  threads: ["Threads", "te"],
  facebook: ["Facebook", "ta"],
  bluesky: ["Bluesky", "da"],
  tiktok: ["TikTok", "ta"],
  youtube: ["YouTube", "da"],
  pinterest: ["Pinterest", "te"],
} satisfies Record<Network, readonly [string, string]>;
const networkName = (p: Platform) => NETWORK_NAMES[networkOf(p)][0];

// A card section's name, and its locative and accusative suffixes by pronunciation: Reels is read «rils», Shorts «şorts».
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);
const SECTION_SUFFIXES = {
  x: ["te", "i"],
  "instagram-reels": ["te", "i"],
  "instagram-post": ["da", "ı"],
  threads: ["te", "i"],
  facebook: ["ta", "u"],
  bluesky: ["da", "ı"],
  tiktok: ["ta", "u"],
  "youtube-shorts": ["ta", "u"],
  youtube: ["da", "u"],
  pinterest: ["te", "i"],
} satisfies Record<EntryPlatform, readonly [string, string]>;
const sectionAt = (p: EntryPlatform) => `${sectionName(p)}'${SECTION_SUFFIXES[p][0]}`;
const networkAtOf = (n: Network) => `${NETWORK_NAMES[n][0]}'${NETWORK_NAMES[n][1]}`;
// The dative suffix, as in «X'e eklenmedi».
const NETWORK_DATIVE = { x: "e", instagram: "a", threads: "e", facebook: "a", bluesky: "a", tiktok: "a", youtube: "a", pinterest: "e" } satisfies Record<Network, string>;
// The accusative suffix, as in «Instagram'ı aç».
const NETWORK_ACCUSATIVE = { x: "i", instagram: "ı", threads: "i", facebook: "u", bluesky: "ı", tiktok: "u", youtube: "u", pinterest: "i" } satisfies Record<Network, string>;

const LANGUAGE_NAMES = { en: "İngilizce", tr: "Türkçe" } satisfies Record<Language, string>;
// A plan inside a sentence.
const planned = (p: PlannedAt) => (p.kind === "at" ? `${new Date(p.at).getUTCDate()}\u00a0${MONTHS[new Date(p.at).getUTCMonth()]}\u00a0${formatTime(timeOf(p.at))}` : `${Number(p.date.slice(8))}\u00a0${MONTHS[Number(p.date.slice(5, 7)) - 1]}, saat yok`);
const FILE_LABELS = { image: "Görsel", page: "Sayfa", video: "Video", "video-cover": "Video kapağı" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Görsel 3 taşınmış…», «Sayfa 2 ve 3 taşınmış…», «Video ve Video kapağı taşınmış…».
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS[first.kind]} ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))} taşınmış ya da silinmiş.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "Yok", app: "Doğrulama uygulaması", sms: "SMS", email: "E-posta", key: "Güvenlik anahtarı" };

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// «X», «X ve Instagram», «X, Instagram ve TikTok».
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ve ${parts.at(-1)}`);

const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) =>
  andList(["Hesap", ...(hasTimes ? ["paylaşım saatleri"] : []), ...(secret ? [secret === "password" ? "kasadaki şifresi" : "kasadaki yedek kodları"] : [])]);

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Görsel",
  cover: "Kapak",
  note: "Not sayfası",
  main: "Ana görsel",
  detail: "Ayrıntı",
  card: "Kart",
  thumbnail: "Video kapağı",
  video: "Video",
  page: "Sayfa",
} satisfies Record<AltName["role"], string>;

// «Kapak», «Not sayfası 2», «Video 2», a work's second picture «Görsel 1b».
const fileName = (name: AltName) => name.role === "page" ? `${name.n}. sayfa` : `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «2. sayfa», «2. ve 4. sayfalar».
const pageNames = (pages: readonly number[]) => (pages.length === 1 ? `${pages[0]}. sayfa` : `${andList(pages.map((n) => `${n}.`))} sayfalar`);
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// What Hesaplar calls an account on the network: on Facebook it is a Page.
const accountName = (n: Network) => (n === "facebook" ? "Facebook Sayfası" : NETWORK_NAMES[n][0]);
const accountLabel = (n: Network, language: Language | null) => (language ? `${accountName(n)} (${LANGUAGE_NAMES[language]})` : accountName(n));

// File size in base 1024 like Windows Explorer; one decimal below 10.
const SIZE_UNITS = [
  ["GB", 1024 ** 3],
  ["MB", 1024 ** 2],
  ["KB", 1024],
] as const;
export function fileSize(bytes: number): string {
  for (const [unit, factor] of SIZE_UNITS) {
    if (bytes < factor) continue;
    const v = bytes / factor;
    const n = v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
    return `${String(n).replace(".", ",")} ${unit}`;
  }
  return `${bytes} bayt`;
}

export function duration(seconds: number): string {
  const t = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(t % 60)}` : `${m}:${pad(t % 60)}`;
}

// Width / height as the platforms write it: «9:16» when it is a ratio of small whole numbers, else «1,91:1» or «1:2,35».
export function ratio(value: number): string {
  for (let d = 1; d <= 32; d++) {
    const n = Math.round(value * d);
    if (n >= 1 && n <= 32 && Math.abs(value * d - n) < 1e-9) return `${n}:${d}`;
  }
  const two = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");
  return value >= 1 ? `${two(value)}:1` : `1:${two(1 / value)}`;
}

const MEASURES = { text: "metin", hashtags: "etiket", duration: "süre", ratio: "oran", "short-side": "çözünürlük", size: "boyut" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "fazlası sığmaz",
  "one-topic": "yalnız biri konu olur",
  "extra-hidden": "fazlası görünmez",
  "all-ignored": "hiçbiri sayılmaz",
  "not-short": "Short sayılmaz",
  refused: "yüklenmez",
  "may-refuse": "yüklenmeyebilir",
} satisfies Record<Effect, string>;
// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "Markanın klasörüne yazılamıyor. Klasör salt okunur olmamalı, gönderinin dosyaları başka programda açık olmamalı.";
    case "post-disk-full":
      return "Diskte yer kalmadı. Yer açıp yeniden dene.";
    case "post-changed":
      return "Form açıkken gönderi başka yerde değişti. Kalmasını istediğin metni kopyala, sonra yeni hâlini aç.";
    case "file-missing":
      return "Eklediğin bir dosya taşınmış ya da değişmiş. Çıkarıp yeniden ekle.";
    default:
      return "Yeniden dene.";
  }
}

const count = new Intl.NumberFormat("tr-TR");
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : count.format(v));
const capital = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

// «Etiket 7 / 5: fazlası görünmez.» The bound is the end the value is past; a ratio shows its whole range.
function failedCheck(f: Failed): string {
  const label = capital(MEASURES[f.measure]);
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)}: yatay video Short sayılmaz.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  const bound =
    f.measure === "ratio" && f.min !== undefined && f.max !== undefined
      ? `${ratio(f.min)}-${ratio(f.max)}`
      : f.min !== undefined && f.value < f.min
        ? `en az ${fmt(f.min)}`
        : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound}: ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its English name on the platform.
const AI_CONTROLS = {
  setting: (name: string) => `«${name}» ayarını aç`,
  question: (name: string) => `«${name}» sorusuna «Yes» de`,
  toggle: (name: string) => `«${name}» düğmesini aç`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

// When a decision was given: «bugün 14:20», «dün 21:40», else «5 Aralık 21:40»; another year adds it.
function decidedAt(at: LocalMs, today: LocalDate): string {
  const day = dateOf(at);
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY);
  const d = new Date(at);
  const date = diff === 0 ? "bugün" : diff === 1 ? "dün" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`;
  return `${date} ${formatTime(timeOf(at))}`;
}

const TAGS = { due: "Saati geldi", skipped: "Atlandı", fileMissing: "Dosya yok", scheduled: "Zamanlandı", stale: "Orada değiştir" } as const;
const RIGHTS_NAMES = { "public-domain": "Kamu malı", own: "Kendi işin", recent: "Yakın dönem" } satisfies Record<Rights, string>;
// A credit field's name, then its form after «görselin».
const CREDIT_FIELDS = { maker: ["yapan", "yapanı"], title: ["ad", "adı"], year: ["yıl", "yılı"], source: ["kaynak", "kaynağı"] } as const satisfies Record<CreditField, readonly [string, string]>;
const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
const STATUS = {
  approved: "Onaylı",
  pending: "Onay bekliyor",
  changed: "Değişti",
  unchecked: "Okunamadı",
  revision: "Değişsin",
  held: "Bekletiliyor",
} satisfies Record<Review["kind"], string>;
// A Threads thread is written in one window as «Gönderi 1», «Gönderi 2»; X and Bluesky take a post and its replies.
const POST = (p: EntryPlatform) => (p === "threads" ? "Gönderi 1" : p === "x" || p === "bluesky" ? "Gönderi" : "Açıklama");
const REPLY = (p: EntryPlatform, i: number) => (p === "threads" ? `Gönderi ${i + 2}` : `Yanıt ${i + 1}`);
// The networks a file is posted on: by name, as «her platform» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n][0]);
  if (others.length === 0) return networks.length > 2 ? "her platform" : andList(names(networks));
  return others.length < networks.length ? `${andList(names(others))} dışında` : andList(names(networks));
};
const altLabel = (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`;
// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const num = (n: number) => n.toLocaleString("tr-TR");
  const of = (c: { n: number; max: number | null; quiet?: boolean }, unit: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [`${num(c.n)} ${unit}`, false] : [`${num(c.n)} / ${num(c.max)} ${unit}`, c.n > c.max];
  return [
    ...(f.pages ? [[`${num(f.pages.n)} ${!f.pages.images ? "dosya" : f.pages.n === 1 ? "görsel" : "sayfa"}`, false] as const] : []),
    ...(f.photos ? [of(f.photos, "görsel")] : []),
    ...(f.hashtags ? [of(f.hashtags, "etiket")] : []),
    f.length.max === null ? ([`${num(f.length.n)} karakter`, false] as const) : ([`${num(f.length.n)} / ${num(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const DECIDED = { approved: "Onayladın", revision: "Değişsin dedin", held: "Beklettin" } as const;
const WRITE_FAILED = "İçerik klasörüne yazılamıyor. Klasörün diski takılı ve\u00a0yazılabilir olmalı.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "Karar dosyasına yazılamıyor. Dosya başka bir programda açık olmamalı, dosya ve klasör salt okunur olmamalı.";
    case "decision-disk-full":
      return "Diskte yer kalmadı. Yer açıp yeniden dene.";
    case "decision-changed":
      return "Karar dosyası sen bakarken başka yerde değişti. Kart yeniden okundu.";
    case "package-changed":
      return "İçerik sen bakarken değişti. Kart yeniden okundu, yeniden bak.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "Dosyaların toplamı 8 GB'ı aşıyor, Postbell bu kadarını denetleyemiyor. Dosyaları küçült.";
    case "credit-missing":
      return "Künyede eksik var, içerik şimdilik onaylanamaz.";
    case "decision-nothing-to-undo":
      return "Geri alınacak bir karar yok.";
    case "decision-invalid":
      return "Karar dosyası hazırlanamadı.";
    case "folder-read":
      return "İçerikteki dosyalar okunamadı. Başka bir programda açıksalar kapat.";
    case "decision-rows":
    case "decision-size":
      return "Bu içeriğin karar geçmişi dolu.";
    default:
      return WRITE_FAILED;
  }
}


export const tr = {
  locale: "tr-TR",
  time: formatTime,
  meridiem: false,
  codeLine: (code: string) => `Hata kodu: ${code.toLowerCase().replaceAll("_", "-")}`,
  loading: "Yükleniyor",
  sharesLoading: "Paylaşımlar yükleniyor…",
  version: (v: string) => `Sürüm ${v}`,
  appInfoError: (code: string) => coded("Sürüm okunamadı. Uygulamayı kapatıp yeniden açın.", code),
  delay,
  lateBadge: (n: number) => `${n} gecikti`,
  pendingBadge: (n: number) => count.format(n),
  todaySummary: (total: number, late: number, unscheduled = 0) => {
    const parts = [`${total} paylaşım`];
    if (late) parts.push(`${late}'${possessive(late)} gecikti`);
    if (unscheduled) parts.push(`${unscheduled}'${possessiveGenitive(unscheduled)} saati yok`);
    return `${parts.join(", ")}.`;
  },
  page: {
    home: "Ana sayfa",
    today: "Bugün",
    contents: "İçerikler",
    calendar: "Takvim",
    approval: "Onay",
    goApproval: (n?: number) => (n === undefined ? "Onay'a git" : `Onay'a git (${count.format(n)})`),
    accounts: "Hesaplar",
    history: "Geçmiş",
    settings: "Ayarlar",
    brandNew: "Marka ekle",
    brandSettings: "Marka ayarları",
    help: "Yardım",
    board: "Tahta",
  },
  nav: {
    label: "Gezinme",
    // The narrow menu shows no count beside a name, so its tooltip says it.
    lateTip: (name: string, late: number) => `${name} · ${late} gecikti`,
    collapse: "Daralt",
    expand: "Genişlet",
    resize: "Menü genişliği",
    groupAdd: (group: string) => `${group} grubuna marka ekle`,
    groupMenu: (group: string) => `${group} grubunun menüsü`,
    brandMenu: (brand: string) => `${brand} menüsü`,
    groupName: "Grup adı",
    rename: "Yeniden adlandır",
    newGroup: "Yeni grup",
    removeGroup: "Grubu sil",
    moveToGroup: "Gruba taşı",
    ungroup: "Gruptan çıkar",
    removeBrand: "Markayı kaldır…",
    saveError: (code: string) => coded("Değişiklik kaydedilemedi. Postbell kapanınca kaybolur.", code),
  },
  crumbs: "Konum",
  window: { minimize: "Küçült", maximize: "Büyüt", close: "Kapat" },
  panel: { label: "Ayrıntı", close: "Paneli kapat" },
  nowLine: (ms: LocalMs) => {
    const d = new Date(ms);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${DAYS[d.getUTCDay()]} · ${formatTime(timeOf(ms))}`;
  },
  store: {
    errorTag: "Yüklenemedi",
    errorTitle: "Paylaşım kayıtları açılamıyor",
    errorBody: (code: string) => coded("Postbell'in kayıt dosyası okunamadı. Yeniden dene. Sürerse Postbell'i kapatıp aç.", code),
    newerBody: coded("Kayıt dosyasını Postbell'in daha yeni bir sürümü yazmış. Postbell'i güncelleyip yeniden aç.", "store-newer-version"),
    retry: "Yeniden dene",
    openSettings: "Ayarlar'ı aç",
    emptyTitle: "Henüz marka yok",
    emptyBody: "Marka ekle ve içerik klasörünü seç. Paylaşımlar burada görünür.",
  },
  brandForm: {
    groupBrand: "Marka",
    name: "Ad",
    sticker: "Çıkartma",
    stickerCurrent: (name: string) => `Seçili çıkartma: ${name}`,
    stickerPick: "Başka seç",
    stickerMenu: "Çıkartmalar",
    folder: "İçerik klasörü",
    folderHelp: "Hazır içeriklerin durduğu klasör. Seçmeden marka oluşmaz.",
    folderNone: "Seçilmedi",
    folderPick: "Klasör seç…",
    folderChange: "Değiştir…",
    groupAccounts: "Hesaplar",
    accountsLater: "Hesaplar sonra eklenir.",
    create: "Markayı oluştur",
    cancel: "Vazgeç",
    nameTaken: "Bu adla bir marka var.",
    folderTaken: (brand: string) => `Bu klasörü ${brand} markası kullanıyor.`,
    dialogError: (code: string) => coded("Klasör penceresi açılamadı. Yeniden dene.", code),
    folderHelpSettings: "Hazır içeriklerin durduğu klasör.",
    groupTimes: "Paylaşım saatleri",
    timeRow: (handle: string, format: string) => `${handle} · ${format}`,
    timeEmpty: NO_TIME,
    timeInvalid: "Saat 00:00 ile 23:59 arasında olmalı.",
    timesNoAccounts: "Hesap eklenince saatleri burada girilir.",
    groupRemove: "Markayı kaldır",
    remove: "Markayı kaldır",
    removeHelp: "Marka ve Postbell'deki kayıtları kaldırılır. İçerik klasörüne ve dosyalarına dokunulmaz.",
    removeOpen: "Kaldır…",
  },
  // A post that names an account of another brand, on its approval card and in the share panel.
  foreign: {
    title: "Metinde başka bir markanın hesabı geçiyor",
    line: (brand: string, handle: string) => `${handle}, ${brand} markasının hesabı.`,
  },
  // The label standing in a post's text for characters that do not show, and the line under the text.
  hidden: {
    label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "yazı yönü" : "gizli"}${n > 1 ? ` ×${n}` : ""}`,
    note: (n: number) => `Bu metinde ${n} gizli karakter var. Kopyaladığında ${n === 1 ? "o" : "onlar"} da gider.`,
  },
  // A post that repeats one already shared, on its approval card and in the share panel.
  repeat: {
    same: "Bu metni daha önce paylaştın",
    similar: "Çok benzer bir metin paylaştın",
    line: (title: string, p: Platform, at: LocalMs) => `"${title}", ${FORMATS[p]}, ${new Date(at).getUTCDate()} ${MONTHS[new Date(at).getUTCMonth()]}.`,
    noRepost: `"Tekrar\u00a0paylaşma" diye işaretlemiştin.`,
  },
  // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
  help: {
    guidesGroup: "Yapay zekâ rehberleri",
    eyebrow: "Yapay zekâ rehberi",
    copyRequest: "İsteği kopyala",
    requestNote: "Postbell'e bağlı yapay zekâ uygulamana yapıştır. Rehberi\u00a0kendisi okur.",
    connect: "Yapay zekâ uygulaması bağla",
    request: (id: GuideId) => `Postbell'in "${id}" rehberini benimle uygula. Önce get_guide {"id": "${id}"} ile oku, sonra bir şey yapmadan önce seçimleri benimle kararlaştır.`,
    guides: {
      "brand-rules": {
        title: "Marka için kurallar",
        summary: "Yapay zekâ uygulaman markanın görselleri ve\u00a0metinleri için kurallar önerir, sen karar verirsin.",
        steps: [
          { title: "Yapay zekâ gönderilerine bakar", body: "Onayladığın gönderileri ve diğerlerine yazdığın notları okur." },
          { title: "Kısa kurallar önerir", body: "Marka hakkında, görseller, yazı dili ve kaçınılacaklar. Yanlış olanları sohbette düzeltirsin." },
          { title: "Sen kabul edersin", body: "Öneri, sen kabul edene kadar marka ayarlarında, Marka kuralları bölümünde bekler." },
          { title: "Yeni gönderiler kurallarla başlar", body: "Yapay zekâ uygulamaları gönderi hazırlamadan önce kuralları alır. Uyan görsel yoksa sana sormaları istenir." },
        ],
      },
      "carousel-pages": {
        title: "Kaydırmalı gönderi sayfaları",
        summary: "Yapay zekâ uygulaman sayfaları yazar, Postbell onları markanın tasarımıyla görsele dönüştürür.",
        steps: [
          { title: "Tasarımı bir kez seçersin", body: "Marka ayarlarında, Sayfa tasarımı bölümünde. Seçmezsen Fotoğraf tasarımı kullanılır." },
          { title: "Gönderiyi yapay zekâyla planlarsın", body: "Konu, sayfa sayısı ve fotoğraflar. Bir gönderide en\u00a0çok 20\u00a0sayfa olur." },
          { title: "Yapay zekâ yazar ve denetler", body: "Metinleri ve fotoğrafları gönderir, biten sayfalara bakar, hataları düzeltir." },
          { title: "Gönderi Onay sayfasına gelir", body: "Bütün sayfaları orada görür, istersen metinlerini ve fotoğraflarını kendin değiştirirsin. Son\u00a0karar senin." },
        ],
      },
      "news-collector": {
        title: "Bir marka için haber topla",
        summary: "Yapay zekâ uygulaman kaynakları tarar, seçtiği haberlerden taslak yazar.",
        steps: [
          { title: "Birlikte karar verirsiniz", body: "Alan, dil, günlük gönderi sayısı ve 5\u00a0ile 20\u00a0arası kaynak." },
          { title: "Betiği yapay zekâ yazar", body: "Betik bilgisayarında çalışır. Postbell onu çalıştırmaz." },
          { title: "Listeyi görürsün", body: "En iyi 30 haber, bağlantılarıyla kısa bir listede gelir." },
          { title: "Taslaklar Onay'a düşer", body: "Yapay zekâ önce her haberin ilk kaynağını açar. Son\u00a0karar senin." },
        ],
      },
      "phone-alerts": {
        title: "Telefona onay bildirimi",
        summary: "Onay bekleyen gönderi olunca telefonuna yalnız sayı gelir.",
        steps: [
          { title: "Telefon uygulamasını seçersin", body: "Bildirim gösteren ücretsiz bir uygulama. Kendin kurarsın." },
          { title: "Kanalı yapay zekâ hazırlar", body: "Kanalın adı uzun ve rastgeledir. Kimseye verme: adı\u00a0bilen bildirimleri okuyabilir." },
          { title: "Betiği yapay zekâ yazar", body: "Betik bekleyen gönderileri yalnız sayar, değiştiremez." },
          { title: "Bir kez denersin", body: "Deneme bildirimi gelirse betiğin ne zaman çalışacağını seçersin. Bilgisayarın açık olmalı." },
        ],
      },
    },
  },
  rules: {
    group: "Marka kuralları",
    lead: "Yapay zekâ uygulamaları bu markaya gönderi hazırlamadan önce bu kuralları okur.",
    names: { about: "Marka hakkında", pictures: "Görseller", sources: "Görsellerin kaynağı", writing: "Yazı dili", avoid: "Kaçınılacaklar" },
    help: { about: "Marka ne yapar, kime seslenir", pictures: "Görsellerin nasıl olduğu, örneğin gün ışığında çekilmiş gerçekçi fotoğraflar", writing: "Üslup, uzunluk ve markanın kullandığı sözcükler", avoid: "Markanın hiç göstermediği ve söylemediği şeyler" },
    sourcesHelp: "Hiçbirini seçmezsen yapay zekâ uygulamaları her seferinde sana sorar.",
    sourceNames: { own: "Kendi dosyalarım", web: "İnternet", ai: "Yapay zekâ ile üretilenler" },
    askEachTime: "Her seferinde bana sorulsun",
    proposal: "Bir yapay zekâ uygulaması değişiklik öneriyor",
    now: (rule: string) => `Şu an: ${rule}`,
    removes: "Bu kuralı kaldırır",
    accept: "Kullan",
    decline: "İstemiyorum",
    accepted: "Marka kuralları değişti.",
    declined: "Öneri reddedildi.",
    changed: "Bir yapay zekâ uygulamasının son değişikliği",
    undone: "Değişiklik geri alındı.",
  },
  snippets: {
    group: "Hazır metinler",
    add: "Hazır metin ekle",
    help: "İmza ya da etiketler gibi sık kullandığın metinler.",
    addButton: "Ekle",
    edit: "Düzenle",
    name: "Ad",
    namePlaceholder: "İmza",
    nameEmpty: "Bir ad yaz.",
    nameTaken: "Bu adda bir hazır metin var.",
    text: "Metin",
    textEmpty: "Metni yaz.",
    always: "Yapay zekâ uygulamaları her gönderiyi bununla bitirsin",
    save: "Kaydet",
    cancel: "Vazgeç",
    remove: "Sil",
    removed: (name: string) => `${name} silindi.`,
  },
  look: {
    group: "Sayfa tasarımı",
    start: "Başlangıç görünümü",
    reset: "Değişiklikleri sıfırla",
    wasReset: "Değişiklikler sıfırlandı.",
    replaced: "Yeni görünüm, yaptığın değişikliklerin yerine geçti.",
    looks: { photo: "Fotoğraf", poster: "Afiş", book: "Kitap" },
    size: "Sayfa boyutu",
    placement: "Fotoğrafın yeri",
    placementHelp: "Kapakta ve büyük fotoğraflı sayfalarda",
    placements: { full: "Sayfayı kaplar", edge: "Sayfanın kenarına kadar", framed: "Kenar boşluklu" },
    font: "Yazı tipi",
    fontMissing: "Bu yazı tipi bu bilgisayarda yok. Başka bir yazı tipi seç.",
    colors: { paper: "Arka plan", ink: "Yazı", soft: "Fotoğraf künyesi", strong: "Büyük sayı sayfasının arka planı", onStrong: "Büyük sayı sayfasının yazısı" },
    strongEdge: "Kapağın ve büyük sayı sayfasının arka planı",
    onStrongEdge: "Kapağın ve büyük sayı sayfasının yazısı",
    darker: "Bu arka planda zor okunuyor. Daha koyu bir renk seç.",
    lighter: "Bu arka planda zor okunuyor. Daha açık bir renk seç.",
    swatch: (name: string) => `Renk seç: ${name}`,
    logo: "Kapaktaki logo",
    logoNone: "Logo yok",
    logoPick: "Dosya seç…",
    logoRemove: "Kaldır",
    logoInvalid: "Postbell bu dosyayı kullanamıyor. En çok 5\u00a0MB'lık bir PNG, JPG, WebP ya da SVG görsel seç.",
    logoMissing: "Logo dosyası artık markanın klasöründe değil. Logoyu\u00a0yeniden seç.",
    logoFailed: (code: string) => coded("Logo markanın klasörüne kaydedilemedi. Klasörün salt okunur olmadığından emin ol.", code),
    preview: "Örnek sayfalarla önizleme",
    kinds: { cover: "Kapak", photo: "Büyük fotoğraf", "text-photo": "Metin ve fotoğraf", number: "Büyük sayı", "whole-photo": "Fotoğrafın tamamı", text: "Yalnız metin" },
  },
  removeBrand: {
    title: (brand: string) => `${brand} kaldırılsın mı?`,
    body: (accounts: number) =>
      `${accounts > 0 ? `Marka, ${accounts} hesabı (kayıtlı şifreleriyle), Geçmiş'teki kayıtları ve Tahtası` : "Marka, Geçmiş'teki kayıtları ve Tahtası"} Postbell'den silinir. İçerik klasörüne ve dosyalarına dokunulmaz. Bu işlem geri alınamaz.`,
    confirm: "Markayı kaldır",
    cancel: "Vazgeç",
  },
  accounts: {
    summary: (total: number, missing: number) =>
      missing === 0 ? `${total} hesap.` : missing === total ? `${total} hesap eklenmedi.` : `${total} hesap, ${missing}'${possessive(missing)} eklenmedi.`,
    loading: "Hesaplar yükleniyor…",
    head: { network: "Platform", handle: "Kullanıcı adı", email: "E-posta", passwordLabel: "Şifre", twoStep: "2 adımlı" },
    network: accountName,
    language: (l: Language) => LANGUAGE_NAMES[l],
    // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
    label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n][0]} (${LANGUAGE_NAMES[language]})` : accountName(n)),
    none: "–",
    // Table cell: whether the account has 2-step verification; empty when the user has not said.
    twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Yok" : "Var"),
    twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
    twoStepUnset: "Belirtilmedi",
    passwordHidden: "••••••••",
    via: (n: "instagram" | "facebook") => `${NETWORK_NAMES[n][0]} ile`,
    viaProfile: "Facebook profilinle",
    openPage: "Sayfayı aç",
    pageHint: "Sayfanın kendi şifresi yok. Facebook profilinle giriş yap, sonra Sayfaya geç.",
    unreadable: "Okunamadı",
    codesStored: (n: number) => `${n} kod, kasada`,
    vaultError: (code: string) => coded("Şifre kasası açılamıyor. Hesaplar görünür, şifreler okunamıyor.", code),
    retry: "Yeniden dene",
    stepPassword: "1 · Şifreyi al",
    stepOpen: "2 · Platformu aç",
    open: "Platformu aç",
    copy: "Şifreyi kopyala",
    show: "Şifreyi göster",
    hide: "Şifreyi gizle",
    openNetwork: (n: Network) => `${NETWORK_NAMES[n][0]}'${NETWORK_ACCUSATIVE[n]} aç`,
    revealNote: "30 sn sonra gizlenir. Kopya da panodan silinir.",
    vaultErrorNote: "Kasa açılınca şifre yeniden kopyalanabilir. Platformu\u00a0şifresiz açabilirsin.",
    copied: "Şifre kopyalandı. 30 sn sonra panodan silinir.",
    copyFailed: (code: string) => coded("Şifre kopyalanamadı.", code),
    revealFailed: (code: string) => coded("Şifre okunamadı.", code),
    openFailed: (code: string) => coded("Platform açılamadı.", code),
    add: "Hesap ekle",
    emptyTitle: "İlk hesabını ekle",
    emptyBody: "Her paylaşım kendi platformundaki hesaba gider.",
    eyebrowNew: "Hesap ekle",
    eyebrowEdit: "Hesabı düzenle",
    eyebrowView: "Hesap",
    detail: { language: "Dil", pageLink: "Bağlantı", opensIn: "Tarayıcı", email: "E-posta", passwordLabel: "Şifre", twoStep: "2 adımlı", codes: "Yedek kod", recoveryEmail: "Kurtarma", note: "Not" },
    editDetails: "Bilgileri düzenle",
    openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n][0]} ${handle}`,
    newTitle: (n: Network, language: Language | null) => (n === "facebook" ? `${accountLabel(n, language)} ekle` : `${accountLabel(n, language)} hesabı ekle`),
    // `name`: the handle, or a Page's name.
    editTitle: (name: string, n: Network) => `${name} · ${accountName(n)}`,
    fieldNetwork: "Platform",
    fieldHandle: "Kullanıcı adı",
    fieldPageName: "Sayfa adı",
    fieldPageLink: "Sayfa bağlantısı",
    pageLinkEmpty: "Sayfanın bağlantısını yaz. Sayfa açıkken adres çubuğunda gördüğün adrestir.",
    pageNote: "Sayfanın kendi şifresi yok: Facebook profilinden açılır.",
    fieldLanguage: "İçerik dili",
    fieldOpensIn: "Açılacağı tarayıcı",
    defaultBrowser: "Varsayılan tarayıcı",
    // «Brave, Initech»; `name` is null when the browser no longer has the profile.
    profile: (p: NamedProfile) => profileText(p),
    fieldEmail: "E-posta",
    fieldPassword: "Şifre",
    fieldCodes: "Yedek kodlar",
    passwordKeep: "Değiştirmek için yenisini yaz",
    codesKeep: (n: number) => `${n} kod kasada. Değiştirmek için yenilerini yaz.`,
    codesPlaceholder: "Her satıra bir kod",
    vaultNote: "Şifre ve kodlar bu bilgisayarın kasasında durur.",
    vaultWriteFailed: (code: string) => coded("Şifre kasaya yazılamadı. Hesap kaydedilmedi.", code),
    vaultTooLarge: "Şifre ve kodlar kasaya sığmıyor. Bazı kodları sil.",
    vaultRemoveFailed: (code: string) => coded("Hesap kaldırıldı ama kasadaki şifresi silinemedi.", code),
    fieldTwoStep: "2 adımlı doğrulama",
    fieldRecoveryEmail: "Kurtarma e-postası",
    fieldNote: "Not",
    optional: (label: string) => `${label} (isteğe bağlı)`,
    handleEmpty: "Kullanıcı adını yaz. Hesabı Postbell'de bu adla görürsün.",
    handleTaken: "Bu hesap zaten ekli.",
    languageTaken: (n: Network, by: string) => `${networkAtOf(n)} bu dilde ${by} var. Her dil için bir hesap eklenebilir.`,
    save: "Hesabı kaydet",
    saveEdit: "Kaydet",
    cancel: "Vazgeç",
    removeOpen: "Hesabı kaldır…",
    added: (handle: string) => `${handle} eklendi.`,
    removed: (handle: string) => `${handle} kaldırıldı.`,
  },
  removeAccount: {
    title: (handle: string, n: Network) => `${handle} · ${accountName(n)} kaldırılsın mı?`,
    body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) =>
      `${removedParts(hasTimes, secret)} Postbell'den silinir. ${networkAtOf(n)}ki hesabına dokunulmaz. Bu işlem geri alınamaz.`,
    confirm: "Hesabı kaldır",
    cancel: "Vazgeç",
  },
  // Ayarlar › Bildirimler and Uygulama (`settings/V1 · default`, `· change-open`).
  settings: {
    notifyGroup: "Bildirimler",
    notifyOnTime: "Saati gelince bildir",
    reminder: "Gecikeni hatırlat",
    reminderNote: "Bu kadar geciken paylaşımı yeniden hatırlatır.",
    reminderOption: (min: ReminderInterval) => `${delay(min)} sonra`,
    morning: "Sabah özeti gönder",
    morningNote: "Günün paylaşımları tek bildirimde gelir.",
    morningTime: "Sabah özetinin saati",
    appGroup: "Uygulama",
    language: "Dil",
    languageSystem: "Windows ile aynı",
    startScreen: "Açılış ekranı",
    startScreenOption: { home: "Ana sayfa", last: "Son açık sayfa" } satisfies Record<StartScreen, string>,
    closeToTray: "Kapatınca bildirim alanına küçült",
    closeToTrayNote: "Bildirimler gelmeye devam eder.",
    shortcuts: "Klavye kısayolları",
    shortcutsNote: "Paylaşım panelinde Ctrl+C metni kopyalar, Ctrl+O paylaşım sayfasını açar, Ctrl+Enter gönderiyi paylaşıldı olarak işaretler. Geçmiş'te Ctrl+F arar.",
    aiGroup: "Yapay zekâyla gönderi hazırla",
    aiTerminalNote: "Bunu terminalde bir kez çalıştır. Sonra gönderi iste. Onay sayfasında görünür.",
    aiDesktopNote: "Settings > Developer > Edit Config içinde \"mcpServers\" altına yapıştır, sonra Claude'u yeniden başlat.",
    aiCopyCommand: "Komutu kopyala",
    aiCopyConfig: "Ayarı kopyala",
    aiAnywhere: "Yapay zekâ uygulamaları bilgisayardaki her dosyayı ve klasörü kullanabilsin",
    aiAnywhereNote: "Bir yapay zekâ uygulaması dosyalarını paylaşılanlar da dahil her klasöre kopyalayabilir.",
    aiRules: "Sohbette onayladığın marka kuralları hemen kaydedilsin",
    aiRulesNote: "Postbell sohbeti göremez, yapay zekâ uygulamasının sözüne güvenir. Son değişikliği markanın ayarlarından geri alabilirsin.",
    launchAtLogin: "Bilgisayar açılınca başlat",
    launchAtLoginNote: "Arka planda açılır.",
    launchAtLoginFailed: (code: string) => coded("Açılış kaydı yazılamadı. Windows Ayarlar › Uygulamalar › Başlangıç'tan açabilirsin.", code),
    launchAtLoginBlocked: "Postbell, Windows'un başlangıç uygulamalarında kapalı. Ayarlar › Uygulamalar › Başlangıç'tan aç.",
    removeAll: "Tüm verileri sil",
    removeAllNote: "Postbell'i Windows'tan kaldırmak kayıtlı şifreleri silmez. Önce burada sil.",
    removeAllOpen: "Hepsini sil…",
    removeAllButton: "Hepsini sil",
    removeAllTitle: "Tüm veriler silinsin mi?",
    removeAllBody: "Markalar, hesaplar, kayıtlı şifreler ve Geçmiş bu bilgisayardan silinir, Postbell kapanır. İçerik klasörlerine dokunulmaz. Bu geri alınamaz.",
    removeAllFailed: (code: string) => coded("Tüm veriler silinemedi.", code),
    recovery: "Kayıt dosyası okunamadı. Dışa aktardığın dosyayı içe aktarınca öteki ayarlar da açılır.",
    dataGroup: "Veriler",
    data: "Markalar, hesaplar, saatler ve Geçmiş",
    dataNote: "Şifreler girmez. Onlar için Kasa yedeği al. Dosya şifresiz kaydedilir.",
    export: "Dışa aktar…",
    import: "İçe aktar…",
    exported: (name: string) => `Veriler kaydedildi: ${name}`,
    exportFailed: (code: string) => coded("Dosya kaydedilemedi.", code),
    importFailed: (code: string) => coded("Dosya açılamadı.", code),
    importNotData: "Bu dosya Postbell verisi değil. Dışa aktar ile kaydettiğin dosyayı seç.",
    importNewer: "Bu dosya Postbell'in daha yeni bir sürümünden. Önce Postbell'i güncelle.",
    importTitle: "Veriler içe aktarılsın mı?",
    importBody: "Markalar, hesaplar, saatler, Geçmiş ve ayarlar dosyadakilerle değişir. Şifreler ve kasa yedeği olduğu gibi kalır.",
    importConfirm: "İçe aktar",
    importCancel: "Vazgeç",
    imported: "Veriler içe aktarıldı.",
    on: "Açık",
    off: "Kapalı",
  },
  // Ayarlar › Şifre kasası and its two dialogs (`settings/V1 · backup-dialog`, `· restore-dialog`, `· restore-error`).
  backup: {
    group: "Şifre kasası",
    row: "Kasa",
    rowNote: "Şifreler yalnız bu bilgisayarda durur.",
    // «Son yedek: 3 Kasım»; another year adds it.
    last: (at: LocalMs, today: LocalDate) => {
      const day = dateOf(at);
      const d = new Date(`${day}T00:00:00Z`);
      const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.getUTCFullYear()}`;
      return `Son yedek: ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
    },
    never: "Henüz yedek yok",
    save: "Yedek al…",
    restore: "Yedekten yükle…",
    saveTitle: "Kasanın yedeğini al",
    saveBody: "Parolayı unutursan yedek açılmaz. Postbell\u00a0parolayı saklamaz.",
    passphrase: "Yedek parolası",
    passphraseHint: "En az 12 karakter.",
    passphraseAgain: "Parolayı yeniden yaz",
    mismatch: "Parolalar aynı değil.",
    empty: "Kasada yedeklenecek şifre yok.",
    saveButton: "Yedeği kaydet…",
    saved: (n: number) => `${n} hesabın şifresi yedeğe alındı.`,
    saveFailed: (code: string) => coded("Yedek kaydedilemedi.", code),
    restoreTitle: "Yedekten yükle",
    restoreBody: "Aynı hesabın buradaki şifresi yedektekiyle değişir.",
    file: "Yedek dosyası",
    pick: "Seç…",
    restoreButton: "Yükle",
    unreadable: "Yedek açılamadı: parola yanlış ya da dosya bozuk. Kasada hiçbir şey değişmedi.",
    restored: (n: number, skipped: number) => `${n} hesabın şifresi yüklendi.${skipped > 0 ? ` ${skipped} hesap bu bilgisayarda yok.` : ""}`,
    restoreFailed: (code: string) => coded("Yedek yüklenemedi. Kasada hiçbir şey değişmedi.", code),
    restorePartial: "Yedek yüklenemedi ve bazı hesaplarda artık yedeğin şifreleri olabilir. Hesaplar sayfasından denetle.",
    pickFailed: (code: string) => coded("Yedek dosyası seçilemedi.", code),
    cancel: "Vazgeç",
    // `accounts/V1 · backup-reminder`
    reminder: (kind: "new-account" | "changed-password") =>
      kind === "new-account" ? "Yeni hesabın şifresi yedekte yok. Bilgisayar değişirse kaybolur." : "Değişen şifre yedekte yok. Bilgisayar değişirse kaybolur.",
    later: "Sonra",
  },
  notice: { details: "Ayrıntı", hideDetails: "Ayrıntıyı gizle" },
  folder: {
    tag: "Yüklenemedi",
    missingTitle: "İçerik klasörüne ulaşılamıyor",
    missingBody: "Klasör taşınmış ya da disk bağlı değil.",
    unreadableTitle: "İçerik klasörü okunamıyor",
    unreadableBody: (code: string) => coded("Postbell klasörü açamadı. Klasörün Windows izinlerine bak ya da başka klasör seç.", code),
    retry: "Yeniden dene",
    settings: "Marka ayarlarını aç",
    emptyTitle: "İçerik bekleniyor",
    emptyBody: "Onayladığın içerikler burada görünür.",
    rejected: (count: number) => (count === 1 ? "Bir paket alınmadı." : `${count} paket alınmadı.`),
    rejectedHelp: "Bu paketleri markanın klasöründe düzelt ya da yenisiyle değiştir, sonra «Yeniden dene»yi seç.",
    rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
  },
  today: {
    groups: { late: "Gecikti", upcoming: "Sırada", unscheduled: "Saat yok", finished: "Bitenler" } satisfies Record<keyof TodayGroups, string>,
    noTime: NO_TIME,
    due: TAGS.due,
    skipped: TAGS.skipped,
    scheduled: TAGS.scheduled,
    stale: TAGS.stale,
    fileMissing: TAGS.fileMissing,
    undo: "Geri al",
    undoLabel: (title: string, format: string) => `Geri al: ${title}, ${format}`,
    emptyTitle: "Bugün paylaşım yok",
    next: (at: LocalMs, today: LocalDate, brand?: string) => `Sıradaki ${dayAfter(dateOf(at), today)} ${atTime(timeOf(at))}${brand === undefined ? "" : `, ${brand}`}.`,
    later: (contents: number) => `Klasörde ${contents} içerik var.`,
    noNext: "Planlanmış başka paylaşım yok.",
    skipEarlier: "Bugünden öncekileri atla",
    openCalendar: "Takvimi aç",
    setupNotice: "Bildirim için hesap ve paylaşım saati gerekiyor.",
    setupAction: { "add-account": "Hesap ekle", "enter-times": "Saatleri gir" } satisfies Record<SetupStep, string>,
  },
  contents: {
    summary: (total: number, today: number) => (today ? `${total} içerik, ${today}'${possessive(today)} bugün.` : `${total} içerik.`),
    loading: "İçerikler yükleniyor…",
    groups: { today: "Bugün", planned: "Planlı", done: "Bitenler" } satisfies Record<ContentGroup, string>,
    shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} ${scheduled ? "tamam" : "paylaşıldı"}`,
    next: (s: Share, today: LocalDate) => {
      const time = s.plannedAt.kind === "at" ? formatTime(timeOf(s.plannedAt.at)) : NO_TIME;
      if (s.status.kind === "late" && plannedDate(s) === today) return `Gecikti ${time}`;
      return `${dayWord(plannedDate(s), today)} ${time}`;
    },
    none: "–",
    tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} gecikti` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
    eyebrow: (file: ContentFile | null) =>
      file === null
        ? "İçerik · Metin"
        : file.kind === "video" ? ["İçerik", "Video", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "İçerik · Görsel",
    // A type sample in a text-only content's thumbnail.
    textTile: "Aa",
    sharesTitle: (done: number, total: number) => `Paylaşımlar · ${done} / ${total}`,
    shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · hesap eklenmedi`),
    late: "Gecikti",
    done: "Paylaşıldı",
    goLate: (p: Platform) => `Geciken paylaşıma git: ${FORMATS[p]}`,
    goNext: (p: Platform) => `Sıradaki paylaşıma git: ${FORMATS[p]}`,
    skipLeft: "Kalan paylaşımları atla",
    skipLeftNote: "Geçmiş'ten geri alınır.",
  },
  calendar: {
    summary: (total: number, finished: number) => `Bu hafta ${total} paylaşım, ${finished}'${possessive(finished)} tamam.`,
    loading: "Takvim yükleniyor…",
    waiting: (n: number) => `Bu hafta ${n} içerik, Onay sayfasında onaylayana kadar burada görünmez.`,
    range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
    day: (date: LocalDate) => {
      const d = new Date(`${date}T00:00:00Z`);
      return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
    },
    today: "bugün",
    previous: "Önceki hafta",
    next: "Sonraki hafta",
    thisWeek: "Bugün",
    emptyTitle: "Bu hafta boş",
    emptyBody: "Başka haftaya oklarla geç.",
    noTime: "Saat yok",
    status: { late: "gecikti", due: "saati geldi", done: "paylaşıldı", skipped: "atlandı", scheduled: "zamanlandı", stale: "orada değiştir" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
  },
  approval: {
    summary: (total: number, pending: number, revision: number) => {
      const parts = [`${total} içerik`];
      if (pending) parts.push(`${pending}'${possessive(pending)} onay bekliyor`);
      if (revision) parts.push(`${revision}'${possessive(revision)} değişecek`);
      return `${parts.join(", ")}.`;
    },
    loading: "Haftalar yükleniyor…",
    // «Bu hafta · 9-15 Kasım», «Gelecek hafta · 16-22 Kasım», then «23-29 Kasım»; another year adds it.
    week: (start: LocalDate, offset: number, today: LocalDate) => {
      const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
      return offset === 0 ? `Bu hafta · ${range}` : offset === 1 ? `Gelecek hafta · ${range}` : range;
    },
    // Zeros are left out.
    tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${t[k]} ${TALLY_WORDS[k]}`).join(", "),
    mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${m[k]} ${MIX_WORDS[k]}`).join(", "),
    rights: RIGHTS_NAMES,
    risk: "Risk notu",
    repeat: "Tekrar",
    status: STATUS,
    emptyTitle: "Önümüzdeki haftalar boş",
    emptyBody: "Klasöre gelen yeni içerikler onayın için burada sıralanır.",
    // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
    move: {
      menu: "Başka güne taşı…",
      // «Pzt 23'e taşı».
      to: (day: LocalDate) => {
        const d = new Date(`${day}T00:00:00Z`);
        return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}'${dative(d.getUTCDate())} taşı`;
      },
      // «Kasım-Aralık»; a grid within one month names it alone.
      months: (first: LocalDate, last: LocalDate) => {
        const [a, b] = [MONTHS[new Date(`${first}T00:00:00Z`).getUTCMonth()] ?? "", MONTHS[new Date(`${last}T00:00:00Z`).getUTCMonth()] ?? ""];
        return a === b ? a : `${a}-${b}`;
      },
      weekdays: ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"],
      day: (day: LocalDate, current: boolean) => `${longDay(day)}${current ? ", şimdiki gün" : ""}`,
      // «19 Kasım Perşembe gününe taşındı.»: «gününe» spares the weekday's own suffix.
      moved: (day: LocalDate) => `${longDay(day)} gününe taşındı.`,
      // The card may not be open, so a change from outside says what to do on the list.
      failed: (code: WriteFailure) =>
        coded(`İçerik taşınamadı. ${code === "decision-changed" || code === "package-changed" ? "Bu pencerenin dışında değişti. Liste güncel, yeniden taşı." : decisionWhy(code)}`, code),
      undo: "Geri al",
    },
    card: {
      // «Paz 22 Kasım · X ve Instagram».
      eyebrow: (day: LocalDate, networks: readonly Network[]) => {
        // Three names would not fit the panel's top line, and the card's sections name them.
        const d = new Date(Date.parse(`${day}T00:00:00Z`));
        return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} · ${networks.length > 2 ? `${networks.length} platform` : andList(networks.map((n) => NETWORK_NAMES[n][0]))}`;
      },
      meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
      works: "Görseller",
      // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
      work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
      page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
      credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
      // «Kaynak eksik», «Yıl ve kaynak eksik».
      missing: (fields: readonly CreditField[]) => capitalize(`${andList(fields.map((f) => CREDIT_FIELDS[f][0]))} eksik`),
      section: sectionName,
      post: POST,
      reply: REPLY,
      title: "Başlık",
      // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
      pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "Dosya" : carousel(p, files) ? "Sayfalar" : "Dosyalar"),
      preview: "Yaklaşık görünüm",
      previewHint: (p: Preview) => {
        const may = "gerçek kırpma farklı olabilir.";
        switch (p.kind) {
          case "profile":
            return `İlk sayfa profil ızgarasında 3:4 kırpılır, sabitlenen gönderiler önde kalır; ${may}`;
          case "row":
            return "Threads sayfaları yan yana dizer, gerisi yana kaydırılarak görülür. Gerçek boyut farklı olabilir.";
          case "grid": {
            const name = NETWORK_NAMES[p.network][0];
            if (p.count === 1) return `${name} tek görseli kendi oranına yakın gösterir; ${may}`;
            if (p.network === "facebook") {
              if (p.count === 2) return `Facebook iki görseli yan yana dizer; ${may}`;
              if (p.count < 5) return `Facebook ilk görseli üstte, öbür ${p.count === 3 ? "ikisini" : "üçünü"} altta gösterir; ${may}`;
              return p.count === 5 ? `Facebook beş görseli ikisi üstte, üçü altta gösterir; ${may}` : `Facebook ilk beş görseli ikisi üstte, üçü altta gösterir ve beşincinin üstüne +${p.more ?? 0} yazar; ${may}`;
            }
            if (p.count === 2) return `${name} iki görseli yan yana dizer ve kırpar; ${may}`;
            return p.count === 3 ? `${name} ilk görseli solda, öbür ikisini sağda üst üste gösterir ve kırpar; ${may}` : `${name} dört görseli 2×2 dizer ve kırpar; ${may}`;
          }
        }
      },
      pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : `${files.length} ${carousel(p, files) ? "sayfa" : "dosya"}`),
      odd: (pages: readonly number[]) =>
        `${andList(pages.map((n) => `${n}.`))} sayfanın biçimi farklı. Instagram seçtiğin biçimi bütün sayfalara uygular, ${pages.length === 1 ? "bu\u00a0sayfa" : "bu\u00a0sayfalar"} kırpılır.`,
      // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
      crop: {
        button: (n: number) => `${n}. sayfayı kırp`,
        cropped: (pages: readonly number[]) => `${andList(pages.map((n) => `${n}.`))} sayfa ilk sayfanın biçimine kırpıldı.`,
        title: (n: number) => `${n}. sayfayı kırp`,
        body: "Instagram her sayfayı ilk sayfanın biçiminde gösterir. Çerçeveyi ya\u00a0da\u00a0köşelerini sürükle; ok\u00a0tuşlarını, +\u00a0ve\u00a0− tuşlarını da\u00a0kullanabilirsin.",
        area: "Kırpma alanı",
        save: "Kaydet",
        remove: "Kırpmayı kaldır",
        cancel: "Vazgeç",
        failed: "Kırpma kaydedilemedi.",
        unreadable: "Görsel okunamadı.",
      },
      alts: "Alt metinler",
      // «Kapak · Instagram», «Görsel 1 · X ve Instagram», a work's second picture «Görsel 1b · X».
      alt: altLabel,
      // «3 / 4 görsel · 113 / 280», «5 / 5 etiket · 590 / 2.200», «96 karakter».
      count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
      // The counts over their limit, as `count` writes them.
      over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
      oneTopic: (tags: Limited) => `${tags.n} etiketten yalnız ${tags.max}'i Threads'te konu olur.`,
      copy: "Kopyala",
    },
    // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
    skip: {
      skip: (p: EntryPlatform) => `${sectionName(p)}'${SECTION_SUFFIXES[p][1]} atla`,
      undo: "Geri al",
      line: (p: EntryPlatform) => `Bu içerik ${sectionAt(p)} paylaşılmayacak.`,
      // «Onaylarsan yalnız X ve Instagram'da paylaşılır.»
      only: (shared: readonly EntryPlatform[]) => `Onaylarsan yalnız ${andList([...shared.slice(0, -1).map(sectionName), ...shared.slice(-1).map(sectionAt)])} paylaşılır.`,
      failed: (p: EntryPlatform, skip: boolean) => (skip ? `${sectionName(p)} atlanamadı.` : "Atlama geri alınamadı."),
    },
    // A package changed since its approval or «Değişsin»: the block on top, the marks on the works, the files and the texts.
    changed: {
      title: (since: Since) => ({ approved: "Onaydan sonra değişti", revision: "Değişsin dedikten sonra değişti", opened: "Sen bakarken değişti" })[since],
      // «2. ve 4. sayfalar sen bakarken değişti. Gönderinin başka yerleri de değişti.»; without a picture, only that it changed.
      whileOpen: (names: readonly TargetPlace[], more: boolean) =>
        names.length === 0 ? "Sen bakarken değişti" : `${placeNames(names)} sen bakarken değişti.${more ? " Gönderinin başka yerleri de değişti." : ""}`,
      // «Üretici 1 görseli, 2 metni ve başka bilgileri değiştirdi.»; without the manifest before, only that it changed.
      body: ({ since, summary }: CardChanges) => {
        const parts = summary
          ? [
              ...(summary.pictures ? [`${summary.pictures} görseli`] : []),
              ...(summary.videos ? [`${summary.videos} videoyu`] : []),
              ...(summary.texts ? [`${summary.texts} metni`] : []),
              ...(summary.other ? ["başka bilgileri"] : []),
            ]
          : [];
        const what = parts.length > 0 ? `Üretici ${andList(parts)} değiştirdi.` : "Üretici içeriği değiştirdi.";
        return { approved: `${what} Yeniden\u00a0onaylayana kadar paylaşılmaz.`, revision: what, opened: `${what} Karar vermeden yeniden oku.` }[since];
      },
      file: "Dosya değişti",
      // «Kapak, Not sayfası 2 değişti.»
      pages: (names: readonly AltName[]) => `${names.map(fileName).join(", ")} değişti.`,
      before: (since: Since) => ({ approved: "Onayladığın hâli", revision: "Değişsin dediğin hâli", opened: "Açtığındaki hâli" })[since],
    },
    // «Karar geçmişi» at the card's end, newest first.
    history: {
      title: "Karar geçmişi",
      line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "Kararı geri aldın" : DECIDED[kind]),
      // «bugün 14:20 · 2. hâli»; an undo has only its time.
      meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · ${version}. hâli`),
      // A note whose part is no longer on the card, as when the producer removed a picture.
      gone: "Kartta olmayan bir yer",
      note: (place: string, body: string) => `${place}: ${body}`,
    },
    // A post's images shown large in place of the approval list.
    // What a page of the post shows, for the designer to change.
    page: {
      text: "Metin",
      number: "Büyük sayı",
      credit: "Künye",
      kind: "Sayfa türü",
      photo: "Fotoğraf",
      zoom: "Fotoğrafın boyutu",
      dragHint: "Yerini değiştirmek için fotoğrafı sayfanın üzerinde sürükle.",
      photoArea: "Fotoğrafın yeri. Ok tuşları fotoğrafı kaydırır, artı ve eksi boyutunu değiştirir.",
      pick: "Fotoğraf seç…",
      pickOther: "Başka fotoğraf seç…",
      larger: (px: number) => `En az ${count.format(px)}\u00a0px genişliğinde bir fotoğraf seç.`,
      photoInvalid: "Postbell bu dosyayı kullanamıyor. En çok 40\u00a0MB'lık bir PNG, JPG ya da WebP fotoğraf seç.",
      revert: "Değişiklikleri geri al",
      restore: "Değişiklikleri geri getir",
      corrected: "Değiştirildi",
      // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
      write: (whole: string) => `Sayfanın metnini yaz. Metin istemiyorsan sayfa türünü "${whole}" yap.`,
      missing: { text: "Bu sayfaya bir metin gerekiyor.", number: "Bu sayfaya bir büyük sayı gerekiyor.", photo: "Bu sayfa türüne bir fotoğraf gerekiyor." } satisfies Record<Missing, string>,
      trouble: {
        font: "Bu sayfaların yazı tipi bu bilgisayarda yok, bu yüzden sayfalar burada değiştirilemez.",
        photo: "Fotoğraf açılamıyor. Başka bir fotoğraf seç.",
        logo: "Bu sayfalardaki logo açılamıyor, bu yüzden sayfalar burada değiştirilemez.",
      } satisfies Record<Trouble, string>,
      // Why no decision can be taken yet.
      // The pages that wait for their text; a decision can be taken once they have it.
      textless: (pages: readonly number[]) => `${andList(pages.map(String))}. sayfanın metni henüz\u00a0yok.`,
      unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `${n}. sayfanın büyük sayısı yok.`, photo: `${n}. sayfanın fotoğrafı yok.`, font: `${n}. sayfa bu bilgisayarda çizilemiyor.`, logo: `${n}. sayfa bu bilgisayarda çizilemiyor.` })[why],
      lost: (pages: readonly number[]) => `${pageNames(pages)} bu pencerenin dışında değişti, bu yüzden ${pages.length === 1 ? "o sayfada" : "o sayfalarda"} yaptığın değişiklikler saklanamadı.`,
      lostText: (n: number) => `${n}. sayfa bu pencerenin dışında değişmeden önce yazdıkların`,
    },
    large: {
      pages: "Sayfalar",
      open: (name: string) => `${name}, büyük göster`,
      // Under the post's title while one image shows, with the name its notes carry.
      of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Sayfa ${p.name.n} / ${total}` : `${name} · ${n} / ${total}`),
      // The mark of an image with notes, in its button's name and tooltip.
      notes: (n: number) => `${n} not`,
      backToList: "Onay listesine dön",
      backToAll: (drawn: boolean) => (drawn ? "Bütün sayfalara dön" : "Bütün görsellere dön"),
      check: (c: PageCheck): string => {
        switch (c.code) {
          case "overflow":
            return { text: "Metin sayfaya sığmıyor.", number: "Büyük sayı sayfaya sığmıyor.", credit: "Fotoğrafın künyesi sayfaya sığmıyor." }[c.part];
          case "contrast":
            return { text: "Metin arka planın üzerinde zor okunuyor.", number: "Büyük sayı arka planın üzerinde zor okunuyor.", credit: "Fotoğrafın künyesi arka planın üzerinde zor okunuyor." }[c.part];
          case "credit":
            return "Fotoğrafın künyesi yok.";
          case "cut":
            return `Fotoğraftaki ana konunun %${c.value}'${possessive(c.value)} kesilmiş.`;
          case "covered":
            return `Fotoğraftaki ana konunun %${c.value}'${possessive(c.value)} metnin altında kalıyor.`;
          case "soft":
            return `Fotoğraf bu sayfa için küçük. ${count.format(c.value)} kat büyütüldü, bulanık görünebilir.`;
          case "small-photo":
            return "Fotoğraf bu sayfada az yer kaplıyor.";
        }
      },
    },
    // A note tied to a part of the card, written with the next decision.
    notes: {
      target: "Notun yeri",
      // The card's own names, the platform first: «Görsel 2», «X · Yanıt 1», «Alt metin · Kapak · Instagram».
      place: (p: TargetPlace): string => {
        switch (p.kind) {
          case "content":
            return "Bütün içerik";
          case "work":
            return `${ALT_ROLES.work} ${p.n}`;
          case "file":
            return fileName(p.name);
          case "title":
            return `${sectionName(p.platform)} · Başlık`;
          case "text":
            return `${sectionName(p.platform)} · ${POST(p.platform)}`;
          case "reply":
            return `${sectionName(p.platform)} · ${REPLY(p.platform, p.reply)}`;
          case "alt":
            return `Alt metin · ${altLabel(p.name, p.networks, p.others)}`;
        }
      },
      field: "Not",
      placeholder: "Not (isteğe bağlı)",
      add: "Notu ekle",
      pending: (n: number, pages: readonly number[]) => {
        const parts = [...(n > 0 ? [`${n} not`] : []), ...(pages.length > 0 ? [`${andList(pages.map(String))}. ${pages.length === 1 ? "sayfadaki değişiklik" : "sayfalardaki değişiklikler"}`] : [])];
        // «2 not ve 1 ve 3. sayfalar» would read as three things.
        return `${parts.join(pages.length > 1 ? " ile " : " ve ")} kararla birlikte kaydedilir.`;
      },
      // The way out: a decision takes no more notes once it is given.
      full: `${NOTE_LIMITS.count} not sınırına geldin. Yeni not için birini sil.`,
      label: "Notun",
      remove: "Sil",
    },
    showWeek: "Göster",
    hideWeek: "Gizle",
    decision: {
      approve: "Onayla",
      // A package changed since its approval.
      reapprove: "Yeniden onayla",
      // Why «Onayla» is closed: the credit check of `contracts/README.md`.
      blocked: (gap: CreditGap) => {
        if (gap.kind === "no-works") return "İçerikte künyesi yazılacak iş yok. Üretici ekleyince açılır.";
        const [one] = gap.works;
        if (gap.works.length === 1 && one) {
          const [only] = one.fields;
          const what = andList(one.fields.map((f) => CREDIT_FIELDS[f][1]));
          return one.fields.length === 1 && only ? `${one.n}. görselin ${what} eksik. ${capitalize(CREDIT_FIELDS[only][0])} eklenince açılır.` : `${one.n}. görselin ${what} eksik. Bunlar eklenince açılır.`;
        }
        return `${andList(gap.works.map((w) => `${w.n}.`))} görselin künyesi eksik. Künyeler eklenince açılır.`;
      },
      revise: "Değişsin",
      hold: "Beklet",
      undo: "Kararı geri al",
      retry: "Yeniden dene",
      cancel: "Vazgeç",
      busy: { approved: "Onaylanıyor", revision: "Kaydediliyor", held: "Kaydediliyor", undo: "Geri alınıyor" },
      // While the files' fingerprint is taken.
      reading: (done: number, total: number) => `Dosyalar okunuyor: ${done} / ${total}`,
      decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => `${DECIDED[state]}, ${decidedAt(at, today)}.`,
      failed: { approved: "Onay kaydedilemedi.", revision: "Karar kaydedilemedi.", held: "Karar kaydedilemedi.", undo: "Karar geri alınamadı." },
      why: decisionWhy,
      newer: "Bu içeriğin kararı Postbell'in daha yeni bir sürümüyle verilmiş. Burada değiştirilemez.",
    },
  },
  board: {
    general: "Genel",
    pick: "Tahta",
    addCard: "Kart ekle",
    addFrame: "Çerçeve ekle",
    addImage: "Görsel ekle",
    flip: "Çevir",
    imageLabel: "Görsel",
    imageFailed: (name: string) => `${name} eklenemedi: yalnız 40 MB'a ve 150 megapiksele kadar PNG, JPEG, WebP ya da GIF.`,
    dropLink: "Postbell görseli internetten indirmez: önce kaydet ya da kopyalayıp Ctrl+V ile buraya yapıştır.",
    dismiss: "Kapat",
    aiWon: "Bir yapay zekâ uygulaması tahtayı aynı anda değiştirdi; son değişikliğin kaydedilmedi. Ctrl+Z ile geri getirebilirsin.",
    request: "Gönderi iste",
    unrequest: "İsteği geri al",
    requested: "İstendi",
    inApproval: "Onayda",
    inApprovalLabel: "Gönderiyi Onay'da aç",
    requestCopied: "İstek kopyalandı. Yapay zekâ uygulamana yapıştır.",
    requestFailed: "İstek kopyalanamadı. Yeniden dene.",
    requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
      `Postbell'de ${label} tahtasındaki "${name}" ${kind === "card" ? "kartından" : "çerçevesinden"} bir gönderi hazırla. read_board {"board": "${board}"} ile oku, sonra gönderiyi create_post ile ${board === "general" ? "uygun marka için (list_brands)" : `"${board}" markası için`} yaz; "from_board": {"board": "${board}", "item": "${item}"} ver.`,
    zoomIn: "Yakınlaştır",
    zoomOut: "Uzaklaştır",
    fit: "Sığdır",
    rename: "Adını değiştir",
    edit: "Düzenle",
    duplicate: "Çoğalt",
    zoomToSelection: "Seçilene yakınlaş",
    remove: "Sil",
    selectAll: "Tümünü seç",
    copy: "Kopyala",
    cut: "Kes",
    paste: "Yapıştır",
    color: "Renk",
    colors: { none: "Renksiz", red: "Kırmızı", yellow: "Sarı", green: "Yeşil", purple: "Mor" },
    align: "Hizala",
    alignLeft: "Sola",
    alignCenter: "Yatayda ortala",
    alignRight: "Sağa",
    alignTop: "Üste",
    alignMiddle: "Dikeyde ortala",
    alignBottom: "Alta",
    distributeX: "Yatayda eşit aralıkla",
    distributeY: "Dikeyde eşit aralıkla",
    front: "Öne getir",
    back: "Arkaya gönder",
    moveTo: "Başka tahtaya taşı",
    copyTo: "Başka tahtaya kopyala",
    sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("tr-TR")} öğe ${board} tahtasına ${moved ? "taşındı" : "kopyalandı"}.`,
    sendFailed: "Öğeler öbür tahtaya yazılamadı; bu tahtada bir şey değişmedi.",
    find: "Tahtada ara",
    findPlaceholder: "Kart ya da çerçeve ara",
    findCount: (at: number, total: number) => (total === 0 ? "Sonuç yok" : `${at}/${total}`),
    cardPlaceholder: "Bir fikir yaz",
    framePlaceholder: "Adsız grup",
    frameHint: "Sürükleyerek taşı · Çift tıkla ya da Enter: adını değiştir",
    ai: "YZ",
    aiLabel: "Bir yapay zekâ uygulaması ekledi",
    cardLabel: "Fikir kartı",
    frameLabel: "Grup",
    emptyTitle: "Gelecek gönderiler için fikirler",
    emptyBody: "Kart ve\u00a0görsel ekleyip çerçevelerle grupla ya\u00a0da\u00a0bu\u00a0tahtayı bir yapay zekâ uygulamasına doldurt. Tahtadaki\u00a0hiçbir şey paylaşılmaz.",
    hint: "Boşluk ya da orta tuşla sürükleyerek gez · Ctrl + tekerlek yakınlaştırır · Ctrl+Z geri alır · Görsel bırak ya da yapıştır",
    loading: "Tahta açılıyor…",
    failed: "Bu tahta açılamadı.",
    saveFailed: "Tahta kaydedilemedi.",
    removeFailed: (code: string) => coded("Markanın tahtası silinemedi.", code),
    retry: "Yeniden dene",
  },
  history: {
    summary: (total: number, skipped: number) => {
      const n = total.toLocaleString("tr-TR");
      return skipped ? `${n} paylaşım, ${skipped.toLocaleString("tr-TR")}'${possessive(skipped)} atlandı.` : `${n} paylaşım.`;
    },
    loading: "Geçmiş yükleniyor…",
    emptyTitle: "Geçmiş boş",
    emptyBody: "Paylaştığın ya da atladığın paylaşımlar burada birikir.",
    filterLabel: "Durum",
    exportCsv: "CSV olarak kaydet",
    // Columns of the CSV file; «;» where Excel expects it for this language.
    csv: { header: ["Gün", "Saat", "Durum", "Biçim", "Marka", "Başlık", "Gönderi bağlantısı", "İşaretlenme"], shared: "Paylaşıldı", skipped: "Atlandı", scheduled: "Zamanlandı", separator: ";", file: (day: LocalDate) => `postbell-gecmis-${day}.csv` },
    searchLabel: "Ara",
    searchPlaceholder: "Başlık, marka ya da platform ara",
    noResults: (q: string) => `«${q}» ile eşleşen gönderi yok.`,
    filters: { all: "Tüm durumlar", done: "Paylaşılanlar", skipped: "Atlananlar" } satisfies Record<HistoryFilter, string>,
    noMatch: { all: "", done: "Paylaşılan yok.", skipped: "Atlanan yok." } satisfies Record<HistoryFilter, string>,
    // «Bugün», «Dün · 10 Kasım Salı», else «9 Kasım Pazartesi».
    day: (day: LocalDate, today: LocalDate) => {
      const ms = Date.parse(`${day}T00:00:00Z`);
      const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - ms) / DAY);
      const d = new Date(ms);
      const full = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${DAYS[d.getUTCDay()]}`;
      return diff === 0 ? "Bugün" : diff === 1 ? `Dün · ${full}` : full;
    },
    marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => {
      const d = new Date(at);
      return `${status === "skipped" ? "Atlandı" : status === "scheduled" ? "Zamanlandı" : "Paylaşıldı"} olarak işaretlendi: ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${formatTime(timeOf(at))}`;
    },
    gone: "İçerik yok",
    undone: "Geri alındı.",
    post: "Gönderi",
    postLabel: (title: string, format: string) => `Gönderiyi aç: ${title}, ${format}`,
    menuLabel: (title: string, format: string) => `Diğer: ${title}, ${format}`,
    openPost: "Gönderiyi aç",
    noRepost: "Tekrar paylaşma diye işaretle",
    clearMark: "İşareti kaldır",
    tag: "Tekrar paylaşma",
    repostMarked: "Tekrar paylaşma diye işaretlendi.",
    repostCleared: "İşaret kaldırıldı.",
    openFailed: "Gönderi açılamadı.",
    more: (hidden: number) => `Daha eskileri göster (${hidden.toLocaleString("tr-TR")} kayıt)`,
  },
  home: {
    emptyBody: "Haftaya bakmak için markanın takvimini aç.",
    problems: (items: readonly NamedProblem[]) => {
      return `${items.map(([n, p]) => `${n}: ${problemText(p)}`).join(". ")}.`;
    },
    // One line per package, or per brand whose folder cannot be read; none when the summary already says it all.
    problemsDetail: (items: readonly NamedProblem[]): string[] => {
      const lines = items.flatMap(([n, p]) => (p.kind === "rejected" ? p.packages.map((x) => `${n} · ${x.dir}: ${rejectionText(x.why)}`) : [`${n}: ${problemText(p)}`]));
      return items.length === 1 && items[0]?.[1].kind !== "rejected" ? [] : lines;
    },
  },
  // `many`: the shell fills {n}; several alarms can land at once, e.g. after sleep.
  notify: {
    due: (handle: string, platform: Platform) => `Saati geldi: ${handle} · ${FORMATS[platform]}`,
    late: (minutes: number, handle: string, platform: Platform) => `${delay(minutes)} gecikti: ${handle} · ${FORMATS[platform]}`,
    format: (platform: Platform) => FORMATS[platform],
    open: "Aç",
    openHome: "Ana sayfayı aç",
    snooze: "15 dk ertele",
    many: "{n} paylaşımın saati geldi",
    digest: (n: number) => `Bugün ${n} paylaşım`,
  },
  tray: {
    labels: {
      open: "Postbell'i aç",
      quit: "Çık",
      tooltip: "Postbell",
      hiddenTitle: "Postbell arka planda çalışıyor",
      hiddenBody: "Bildirimler gelmeye devam eder. Kapatmak için bildirim alanındaki Postbell simgesine sağ tıkla ve Çık'ı seç.",
    },
    // The tray menu's first line: late posts and the next one today.
    status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
      const parts = [late ? `${count.format(late)} gecikti` : "", next ? `Sıradaki: ${next.time}, ${next.format}` : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "Bugün paylaşılacak bir şey kalmadı";
    },
  },
  session: {
    start: "Haftayı zamanla",
    eyebrow: (n: number, total: number, s: Share) => `${n} / ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
    when: (p: PlannedAt) => (p.kind === "at" ? `${longDay(dateOf(p.at))} ${formatTime(timeOf(p.at))}` : `${longDay(p.date)}, saat yok`),
    shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${SHORT_DAYS[new Date(p.at).getUTCDay()]} ${new Date(p.at).getUTCDate()}, ${formatTime(timeOf(p.at))}` : `${SHORT_DAYS[new Date(`${p.date}T00:00:00Z`).getUTCDay()]} ${Number(p.date.slice(8))}`),
    later: "Sonraya bırak",
    endTitle: "Bu hafta tamam",
    endBody: (n: number) => (n === 0 ? "Bu hafta zamanlanacak gönderi kalmadı." : `${n} gönderi platformlarda saatini bekliyor.`),
    // Posts of the week no platform takes ahead of time.
    left: "Elle paylaşacakların",
    exit: "Postbell'e dön",
  },
  share: {
    eyebrow: (s: Share) =>
      [
        ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "hesap eklenmedi"]),
        s.plannedAt.kind === "at" ? formatTime(timeOf(s.plannedAt.at)) : "saat yok",
      ].join(" · "),
    late: (minutes: number) => `${delay(minutes)} gecikti`,
    noTime: "Saat yok",
    done: (t: TimeOfDay) => `Paylaşıldı · ${formatTime(t)}`,
    skipped: (t: TimeOfDay) => `Atlandı · ${formatTime(t)}`,
    noTimeNotice: (platform: Platform) => `${FORMATS[platform]} için saat girilmemiş.`,
    addTime: "Saat ekle",
    fileLine: (file: ContentFile, size: number | null) => {
      const name = file.path.slice(file.path.lastIndexOf("/") + 1);
      if (size === null) return `${name} · bulunamadı`;
      const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} x ${file.height}`;
      return [name, shape, fileSize(size)].join(" · ");
    },
    steps: {
      prepare: (n: number) => `${n} · Hazırla`,
      post: (n: number, post: number) => `${n} · Gönderi ${post}`,
      reply: (n: number, reply: number) => `${n} · Yanıt ${reply}`,
      share: (n: number) => `${n} · Paylaş`,
      mark: (n: number) => `${n} · İşaretle`,
    },
    // Threads takes every post in one window; X and Bluesky take each reply under the one before.
    threadHint: (post: number, posts: number) =>
      post < posts
        ? `Gönderi ${post - 1}'${genitive(post - 1)} altına, aynı pencerede ekle.`
        : `Gönderi ${post - 1}'${genitive(post - 1)} altına ekle, sonra ${posts === 2 ? "ikisini" : posts === 3 ? "üçünü" : "hepsini"} birden paylaş.`,
    replyHint: (reply: number) => (reply === 1 ? "Gönderinin altına yanıt olarak yaz." : `Yanıt ${reply - 1}'${genitive(reply - 1)} altına yanıt olarak yaz.`),
    copy: "Metni kopyala",
    reveal: "Dosyayı göster",
    revealMany: "Dosyaları göster",
    copyFiles: (n: number) => (n === 1 ? "Dosyayı kopyala" : "Dosyaları kopyala"),
    dragOut: (n: number) => (n === 1 ? "Tarayıcıya sürükle" : "Hepsini tarayıcıya sürükle"),
    dragHint: (n: number) => (n === 1 ? "İstersen dosyayı tarayıcıya sürükle." : "İstersen dosyaları birlikte tarayıcıya sürükle."),
    // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
    cropped: "İlk sayfanın biçimine kırpıldı",
    item: fileLabel,
    copyAlt: "Kopyala",
    missingFiles: missingLabels,
    openPage: (name: string) => `${name} Sayfasını aç`,
    opensIn: (p: NamedProfile) => (p.name === null ? "Bu hesabın tarayıcı profili bulunamadı." : `Açılacağı yer: ${profileText(p)}.`),
    open: (handle: string, platform: Platform) => `${handle} olarak ${networkAtOf(networkOf(platform))} aç`,
    accountCheck: (handle: string, platform: Platform) => `${networkAtOf(networkOf(platform))} açık hesap ${handle} mu,\u00a0bir bak.`,
    checks: {
      failed: failedCheck,
      passed: (measures: readonly Measure[]) => `${capital(andList(measures.map((m) => MEASURES[m])))} uygun.`,
      aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (yalnız telefonda)" : ""),
      page: (name: string) => `Kişisel profilinle değil, ${name} olarak paylaş.`,
      pageSwitches: (aiLabel: boolean) => (aiLabel ? "«AI label» düğmesini aç, «Share to story» ve «Boost» düğmelerini kapat." : "«AI label», «Share to story» ve «Boost» düğmelerini kapat."),
      noCrosspost: (platform: Platform) => (platform === "threads" ? "Instagram'da ya da Facebook'ta da paylaşma." : "«Share to Facebook» ve «Share to Threads» düğmelerini kapat."),
      linkPreview: "Bağlantı önizlemesini kaldır.",
      uploaded: (video: boolean) => `Bütün ${video ? "dosyalar" : "görseller"} yüklenene kadar bekle.`,
      language: (l: Language, replies: boolean) => `${replies ? "Gönderinin ve her yanıtın" : "Gönderinin"} dilini ${LANGUAGE_NAMES[l]} olarak seç.`,
    },
    addAccount: (platform: Platform) => (networkOf(platform) === "facebook" ? "Facebook Sayfasını ekle" : `${networkName(platform)} hesabını ekle`),
    noAccount: (platform: Platform) => `Bu markada ${networkName(platform)} hesabı yok.`,
    fileWait: "Önce dosyayı seç.",
    mediaNeeded: (platform: Platform) => `${networkName(platform)} için görsel ya da video gerekir. Bu gönderide hiç yok.`,
    missingNotice: "Dosya taşınmış ya da silinmiş.",
    restore: "Dosyayı seç…",
    mark: "Paylaşıldı olarak işaretle",
    link: "Gönderi bağlantısı (isteğe bağlı)",
    linkProblem: (platform: Platform, problem: LinkProblem) => {
      const n = networkOf(platform);
      const what = problem === "other-site" ? `Bu bağlantı ${NETWORK_NAMES[n][0]}'${NETWORK_DATIVE[n]} ait değil.` : problem === "too-long" ? "Bu bağlantı çok uzun." : "Bu bir https bağlantısı değil.";
      return `${what} Boş bırakabilirsin.`;
    },
    // The ablative is the locative plus «n»: «X'ten», «Instagram'dan».
    returned: (platform: Platform) => `${networkAtOf(networkOf(platform))}n döndün. Paylaştın mı?`,
    shared: "Paylaşıldı",
    notYet: "Henüz değil",
    undo: "Geri al",
    skip: "Bu paylaşımı atla",
    skipNote: "Geçmiş'ten geri alınır.",
    markScheduled: "Zamanlandı olarak işaretle",
    scheduledIt: "Zamanladım",
    // A post scheduled on its platform and moved or changed in Postbell since.
    moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `Bu gönderi ${networkAtOf(networkOf(p))} ${planned(there)} için zamanlı.\nBuradaki yeni zamanı: ${planned(here)}.`,
    edited: (p: Platform) => `Bu gönderi, sen zamanladıktan sonra değişti.\n${networkAtOf(networkOf(p))} eski hali çıkacak.`,
    changedThere: "Orada da değiştirdim",
  },
  post: {
    new: "Yeni gönderi",
    newOn: (day: LocalDate) => `${longDay(day)}: yeni gönderi`,
    eyebrowNew: "Yeni gönderi",
    eyebrowEdit: "Gönderiyi düzenle",
    title: "Kendi gönderini yaz",
    files: "Görsel ya da video",
    drop: "Görselleri ya da videoyu buraya bırak. Kopyaladığın\u00a0görseli Ctrl+V ile yapıştır.",
    pick: "Dosya seç",
    addMore: "Dosya ekle",
    dropNew: "Yeni gönderi için bırak",
    dropDay: (day: LocalDate) => `${longDay(day)} günü için bırak`,
    dropHere: "Gönderiye eklemek için bırak",
    reading: "Dosyalar okunuyor…",
    refused: (names: readonly string[]) => `Eklenemedi: ${names.join(", ")}. PNG, JPEG, WebP ya\u00a0da\u00a0GIF görsel, MP4, MOV ya\u00a0da\u00a0WebM video ekleyebilirsin.`,
    full: "Bir gönderiye en çok 20 dosya eklenir. Kalanlar eklenmedi.",
    file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} / ${of}. Yerini sol ve sağ ok tuşlarıyla değiştir.`),
    removeFile: (name: string) => `Çıkar: ${name}`,
    filesFixed: "Bu gönderide hesaplar farklı dosyalar kullanıyor. Dosyalar buradan değiştirilemez.",
    pagesFixed: "Bu görselleri Postbell çizdi, bu yüzden buraya dosya eklenemez.",
    openPages: "Sayfaları düzelt",
    toPages: "Sayfa yap",
    toPagesHint: "Her fotoğraf, markanın tasarımıyla bir sayfaya dönüşür. Sayfa\u00a0metinlerini bir sonraki adımda yazarsın.",
    unmade: (why: Unmade) => {
      switch (why.code) {
        case "font":
          return "Sayfalar yapılamadı. Markanın\u00a0sayfa tasarımındaki yazı tipi bu bilgisayarda yok. Marka\u00a0ayarlarından başka bir yazı tipi seç.";
        case "logo":
          return "Sayfalar yapılamadı. Markanın\u00a0logosu açılamıyor. Marka\u00a0ayarlarından logoyu yeniden seç.";
        case "photo":
          return `Sayfalar yapılamadı. ${why.name} açılamıyor ya\u00a0da çok büyük. Onu\u00a0çıkar ya\u00a0da en çok 40\u00a0MB'lık bir fotoğraf ekle.`;
        case "failed":
          return "Sayfalar yapılamadı. Yeniden\u00a0dene.";
      }
    },
    pagesMade: (n: number) => `${n} sayfa yapıldı. ${n === 1 ? "Metnini" : "Metinlerini"} yaz, sonra gönderiyi onayla.`,
    // Why Undo did nothing: another new post was started, or the post was decided.
    notUndone: (why: "started" | "decided") => ({ started: "Geri alınmadı. Başka bir yeni gönderiye başladın.", decided: "Geri alınmadı. Bu gönderi için karar verdin." })[why],
    text: "Metin",
    // The choice of whose text the field holds: every account's, or one's own.
    whose: "Kimin metni",
    everyone: "Tüm hesaplar için",
    only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n][0]}: ayrı metin` : `Yalnız ${NETWORK_NAMES[n][0]}`),
    sameText: "Ortak metne dön",
    insert: (name: string) => `+ ${name}`,
    accounts: "Hesaplar",
    account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n][0]} · hesap eklenmemiş` : `${NETWORK_NAMES[n][0]} · ${handle}`),
    needs: (what: "media" | "video") => (what === "media" ? "Görsel ya da video ister" : "Video ister"),
    count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
    youtubeTitle: "YouTube başlığı",
    day: "Gün",
    dayName: (day: LocalDate, today: LocalDate) => {
      const name = longDay(day);
      const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
      return diff === 0 ? `Bugün · ${name}` : diff === 1 ? `Yarın · ${name}` : name;
    },
    dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [longDay(day), ...(day === today ? ["bugün"] : []), ...(busy ? ["gönderi var"] : [])].join(", "),
    dayHint: "Her hesap kendi saatinde paylaşılır.",
    month: (day: LocalDate) => `${MONTHS[new Date(`${day}T00:00:00Z`).getUTCMonth()]} ${day.slice(0, 4)}`,
    previousMonth: "Önceki ay",
    nextMonth: "Sonraki ay",
    ai: "Görsel ya da video yapay zekâyla yapıldı",
    toCalendar: "Takvime ekle",
    toApproval: "Onaya bırak",
    save: "Kaydet",
    cancel: "Vazgeç",
    saving: "Gönderi kaydediliyor…",
    reopen: "Yeni hâlini aç",
    problem: (p: DraftProblem) => {
      switch (p.field) {
        case "networks":
          return "En az bir hesap seç.";
        case "title":
          return "YouTube başlık istiyor, yaz.";
        case "text":
          if (p.code === "empty") return "Metin yaz ya da dosya ekle.";
          return p.network === null ? "Metin çok uzun. En çok 5.000 karakter olabilir." : `${NETWORK_NAMES[p.network][0]} metni çok uzun. En çok 5.000 karakter olabilir.`;
      }
    },
    failed: (code: WriteFailure) => coded(`Gönderi kaydedilemedi. ${postWhy(code)}`, code),
    notApproved: (code: WriteFailure) => coded("Gönderi kaydedildi ama takvime eklenmedi. Onay sayfasından onayla.", code),
    added: (day: LocalDate) => `Gönderi ${longDay(day)} gününe eklendi.`,
    waiting: "Kaydedildi. Gönderi Onay sayfasında bekliyor.",
    saved: "Gönderi kaydedildi.",
    dropped: "Yazdıkların silindi.",
    // The name of a post with no words in it, such as an image named with symbols only.
    untitled: "Adsız gönderi",
    noAccountsTitle: "Önce hesap ekle",
    noAccountsBody: "Gönderiler markanın hesaplarından paylaşılır.",
    edit: "Düzenle",
    remove: "Kaldır",
    removeTitle: (title: string) => `"${title}" kaldırılsın mı?`,
    removeBody: "Gönderi ve dosyaları Geri Dönüşüm Kutusu'na taşınır. Oradan geri yükleyebilirsin.",
    removeConfirm: "Kutuya taşı",
    removed: "Gönderi Geri Dönüşüm Kutusu'na taşındı.",
    removeFailed: (code: PortErrorCode) => coded(`Gönderi kaldırılamadı. ${postWhy(code)}`, code),
  },
  toast: {
    launchOffer: "Hatırlatmalar yalnız Postbell açıkken gelir.",
    launchOfferAction: "Windows ile aç",
    launchOn: "Postbell, Windows açılınca açılacak.",
    copied: "Metin kopyalandı.",
    altCopied: "Alt metin kopyalandı.",
    copyFailed: "Metin kopyalanamadı.",
    altCopyFailed: "Alt metin kopyalanamadı.",
    done: "Paylaşıldı olarak işaretlendi.",
    skipped: "Paylaşım atlandı.",
    scheduled: "Zamanlandı olarak işaretlendi.",
    updatedThere: "Tamam, ikisi artık aynı.",
    skippedMany: (n: number) => `${n} paylaşım atlandı.`,
    fileMissing: "Dosya bulunamadı.",
    fileChanged: "Dosya değişti, içerik yeniden okunuyor. Gönderi onaylıysa Onay sayfasına döner.",
    revealFailed: "Gezgin açılamadı.",
    openFailed: "Tarayıcı açılamadı.",
    profileMissing: "Hesabın tarayıcı profili bulunamadı. Yeniden seç.",
    textDropped: (n: Network) => `Metin uzun olduğu için ${NETWORK_NAMES[n][0]}'${NETWORK_DATIVE[n]} eklenmedi. Kopyalayıp yapıştır.`,
    restored: "Dosya paketin klasörüne kopyalandı.",
    present: "Dosya yerinde.",
    fileType: (ext: string) => `Dosya türü farklı: ${ext} seçilmeli.`,
    restoreFailed: "Dosya kopyalanamadı.",
    filesCopied: "Kopyalandı. Ctrl+V ile yapıştır.",
    filesNotCopied: "Dosyalar kopyalanamadı.",
    dragFailed: "Dosyalar sürüklenemedi. Kopyalamayı dene.",
    undo: "Geri al",
  },
  formats: FORMATS,
  shortFormats: SHORT_FORMATS,
  // Sticker names: not shown; used by screen readers and the picker tooltip.
  stickerNames: {
    camera: "Kamera",
    night: "Ay",
    crown: "Taç",
    guitar: "Gitar",
    "movie-clapper": "Klaket",
    "paint-brush": "Fırça",
    balloon: "Balon",
    anchor: "Çapa",
    tv: "Televizyon",
    flashlight: "El feneri",
    frame: "Çerçeve",
    rocket: "Roket",
    fire: "Ateş",
    trophy: "Kupa",
    bot: "Robot",
    plane: "Uçak",
    "coffee-cup-1": "Kahve",
    "hot-air-balloon": "Sıcak hava balonu",
    pizza: "Pizza",
    "ice-cream": "Dondurma",
    cake: "Pasta",
    sunny: "Güneş",
    snowflake: "Kar tanesi",
    thunderstorm: "Fırtına",
  } satisfies Record<StickerName, string>,
  setup: {
    welcome: "Postbell'i kur",
    version: (v: string) => `Sürüm ${v}`,
    desktop: "Masaüstüne kısayol",
    install: "Kur",
    installing: "Kuruluyor…",
    updateTitle: (from: string) => (from ? `Postbell ${from} kurulu` : "Postbell'in eski bir sürümü kurulu"),
    updateLine: (to: string) => `${versionDative(to)} güncellenir. Markaların, hesapların ve kayıtların yerinde kalır.`,
    update: "Güncelle",
    updating: "Güncelleniyor…",
    sameTitle: (v: string) => `Postbell ${v} zaten kurulu`,
    reinstall: "Yeniden kur",
    newerTitle: "Daha yeni bir Postbell kurulu",
    newerLine: (installed: string, file: string) => `Kurulu sürüm ${installed}. Bu dosya ${file}.`,
    installed: "Postbell kuruldu",
    updated: "Postbell güncellendi",
    open: "Postbell'i aç",
    close: "Kapat",
    confirmTitle: "Postbell kaldırılsın mı?",
    confirmLine: "Marka klasörlerindeki dosyalar silinmez.",
    removeData: "Markaları, hesapları ve kayıtları da sil",
    removeDataWarning: "Şifreler de silinir; geri alınamaz.",
    remove: "Kaldır",
    removing: "Kaldırılıyor…",
    cancel: "Vazgeç",
    removed: "Postbell kaldırıldı",
    removedLine: (dataRemoved: boolean) => (dataRemoved ? "Markaların, hesapların ve kayıtların da silindi." : "Markaların, hesapların ve kayıtların yerinde kaldı. Yeniden kurunca geri gelir."),
    retry: "Yeniden dene",
    forceClose: "Postbell'i kapat",
    progress: "İlerleme",
    tag: { install: "Kurulamadı", update: "Güncellenemedi", uninstall: "Kaldırılamadı", open: "Açılamadı" },
    stateCode: "SETUP_STATE_INVALID",
    stateTitle: "Kurulum başlamadı",
    error: (uninstall: boolean, code: string) => {
      const [title, fix] = SETUP_ERRORS[code] ?? (uninstall ? ["Kaldırma tamamlanmadı", "Yeniden dene."] : ["Kurulum tamamlanmadı", "Yeniden dene. Sürerse kurulum dosyasını yeniden indir."]);
      return { title, line: coded(fix, code) };
    },
    stateLine: (code: string) => coded("Kurulum dosyasını yeniden indir.", code),
  },
  placeholder: {
    body: "Bu sayfa henüz hazır değil.",
  },
  dev: {
    app: "Uygulama",
    language: "Dil",
    store: "Kayıt dosyası",
    state: "Kayıt",
    contents: "İçerik",
    backup: "Okunamayan kaydın kopyası",
    outside: "Klasör dışı okuma",
    preview: "Önizleme",
    previewOutside: "Klasör dışı önizleme",
    languageLine: (language: string, windows: readonly string[]) => `${language} · Windows: ${windows.join(", ")}`,
    stateLine: (state: string, records: number) => `${state}, ${records} kayıt`,
    contentsLine: (contents: number, rejected: number, ms: number) => `${contents} paket, ${rejected} reddedildi, ${ms} ms`,
  },
} as const satisfies Text;

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "klasör bulunamadı" : p.kind === "unreadable" ? "klasör okunamadı" : `${p.packages.length} paket alınmadı`);

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "paket bilgisi geçerli JSON değil";
    case "unknown-version":
      return "paket bilgisinin sürümünü Postbell tanımıyor";
    case "invalid-shape":
      return `paket bilgisinde sorun var: ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "paket bilgisi okunamadı";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "paket yeni bir Postbell sürümü istiyor";
    case "brand-mismatch":
      return `başka markanın paketi: ${r.brand}`;
    case "duplicate-id":
      return `aynı içerik iki kez: ${r.id}`;
  }
}
