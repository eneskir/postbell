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

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const SHORT_DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const SHORT_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// «1er» for the first of a month, else the number.
const dayNum = (n: number) => (n === 1 ? "1er" : String(n));

// Dates as French writes them: «jeudi 12 novembre · 14:20», the clock on 24 hours, weekday and month in lowercase.
function dates() {
  const clock = (t: TimeOfDay) => formatTime(t);
  // «12 novembre».
  const monthDay = (d: Date) => `${dayNum(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]}`;
  // «24 nov.».
  const shortMonthDay = (d: Date) => `${dayNum(d.getUTCDate())} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  // «jeudi 12 novembre».
  const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]} ${monthDay(d)}`;
  // «dim. 22 nov.».
  const shortDay = (d: Date) => `${SHORT_DAYS[d.getUTCDay()]} ${shortMonthDay(d)}`;
  // «3 novembre 2025».
  const withYear = (date: string, year: number | string) => `${date} ${year}`;

  // «demain», else «le jeudi 12 novembre».
  const dayAfter = (day: LocalDate, today: LocalDate) => (daysFrom(today, day) === 1 ? "demain" : `le ${fullDay(utc(day))}`);

  // The day of a content's next post, short for its narrow cell: «Auj.» for today, «Hier», «Demain», the weekday within the
  // next week, else «24 nov.».
  function dayWord(day: LocalDate, today: LocalDate): string {
    const diff = daysFrom(today, day);
    const d = utc(day);
    if (diff === 0) return "Auj.";
    if (diff === -1) return "Hier";
    if (diff === 1) return "Demain";
    return diff > 1 && diff < 7 ? capital(DAYS[d.getUTCDay()] ?? "") : shortMonthDay(d);
  }

  // «9-15 novembre 2026», «30 novembre-6 décembre 2026»; `year` false leaves the year out, but a range across two years names both.
  function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
    const [a, b] = [utc(first), utc(last)];
    const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
    if (ay !== by) return `${withYear(monthDay(a), ay)}-${withYear(monthDay(b), by)}`;
    const range = a.getUTCMonth() !== b.getUTCMonth() ? `${monthDay(a)}-${monthDay(b)}` : `${dayNum(a.getUTCDate())}-${monthDay(b)}`;
    return year ? withYear(range, by) : range;
  }

  // When a decision was given: «aujourd'hui à 14:20», «hier à 21:40», else «5 décembre à 21:40»; another year adds it.
  function decidedAt(at: LocalMs, today: LocalDate): string {
    const day = dateOf(at);
    const diff = daysFrom(day, today);
    const date = diff === 0 ? "aujourd'hui" : diff === 1 ? "hier" : day.slice(0, 4) === today.slice(0, 4) ? monthDay(new Date(at)) : withYear(monthDay(new Date(at)), day.slice(0, 4));
    return `${date} à\u00a0${clock(timeOf(at))}`;
  }
  // The same in a sentence: a date takes «le».
  const decidedOn = (at: LocalMs, today: LocalDate) => {
    const when = decidedAt(at, today);
    return when.startsWith("aujourd'hui") || when.startsWith("hier") ? when : `le ${when}`;
  };

  return { clock, meridiem: false, monthDay, fullDay, shortDay, withYear, dayAfter, dayWord, dateRange, decidedAt, decidedOn };
}

// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "Impossible d'écrire dans le dossier de la marque. Vérifiez qu'il n'est pas en lecture seule et qu'aucun autre programme n'a ouvert les fichiers de la publication.";
    case "post-disk-full":
      return "Le disque est plein. Libérez de l'espace et réessayez.";
    case "post-changed":
      return "Elle a changé hors de ce formulaire pendant que vous l'aviez ouverte. Copiez le texte à garder, puis ouvrez la nouvelle version.";
    case "file-missing":
      return "Un fichier ajouté a été déplacé ou modifié. Retirez-le et ajoutez-le de nouveau.";
    default:
      return "Réessayez.";
  }
}

const count = new Intl.NumberFormat("fr");
const oneDecimal = new Intl.NumberFormat("fr", { maximumFractionDigits: 1 });
// «0 publication», «1 publication», «1 204 publications»: French keeps zero singular.
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n < 2 ? one : many}`;

const NO_TIME = "--:--";
const TAGS = { due: "À publier", skipped: "Ignorée", fileMissing: "Fichier manquant", scheduled: "Programmée", stale: "À changer là-bas" } as const;

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} ${d === 1 ? "jour" : "jours"}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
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
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (introuvable)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", facebook: "Facebook", bluesky: "Bluesky", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "anglais", tr: "turc" } satisfies Record<Language, string>;
const FILE_LABELS = { image: "Image", page: "Page", video: "Vidéo", "video-cover": "Couverture vidéo" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Image 3 a été déplacée…», «Pages 2 et 3 ont été déplacées…», «Vidéo et Couverture vidéo ont été déplacées…» (all feminine).
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  if (rest.length === 0) return `${fileLabel(first)} a été déplacée ou supprimée.`;
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS[first.kind]}s ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))} ont été déplacées ou supprimées.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "Aucune", app: "Application d'authentification", sms: "SMS", email: "E-mail", key: "Clé de sécurité" };

// «X», «X et Instagram», «X, Instagram et TikTok».
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} et\u00a0${parts.at(-1)}`);

const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) => [
  "Ce compte",
  ...(hasTimes ? ["ses horaires de\u00a0publication"] : []),
  ...(secret ? [secret === "password" ? "son mot de\u00a0passe dans le coffre" : "ses codes de\u00a0secours dans le coffre"] : []),
];

// What an account on the network is called: on Facebook it is a Page.
const ACCOUNT_NAMES = { ...NETWORK_NAMES, facebook: "Page Facebook" } satisfies Record<Network, string>;
const accountNoun = (n: Network) => (n === "facebook" ? ACCOUNT_NAMES[n] : `compte ${NETWORK_NAMES[n]}`);
// «un compte X», «une Page Facebook».
const anAccount = (n: Network) => `${n === "facebook" ? "une" : "un"} ${accountNoun(n)}`;
const accountLabel = (n: Network, language: Language | null) => (language ? `${ACCOUNT_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]);

// A card section's name: the format's short name, and YouTube for a long video.
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Image",
  cover: "Cover",
  note: "Page de note",
  main: "Image principale",
  detail: "Détail",
  card: "Carte",
  thumbnail: "Couverture vidéo",
  video: "Vidéo",
  page: "Page",
} satisfies Record<AltName["role"], string>;

// «Couverture», «Page de note 2», «Vidéo 2», a work's second picture «Image 1b».
const fileName = (name: AltName) => `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «La page 2», «Les pages 2 et 4».
const pageNames = (pages: readonly number[]) => `${pages.length === 1 ? "La page" : "Les pages"} ${andList(pages.map(String))}`;
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// A Threads thread is written in one window as «Publication 1», «Publication 2»; X and Bluesky take a post and its replies.
const postName = (p: EntryPlatform) => (p === "threads" ? "Post 1" : p === "x" || p === "bluesky" ? "Publication" : "Légende");
const replyName = (p: EntryPlatform, i: number) => (p === "threads" ? `Publication ${i + 2}` : `Réponse ${i + 1}`);

// The networks a file is posted on: by name, as «toutes les plateformes» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n]);
  if (others.length === 0) return networks.length > 2 ? "toutes les plateformes" : andList(names(networks));
  return others.length < networks.length ? `sans ${orList(names(others))}` : andList(names(networks));
};
const orList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ou ${parts.at(-1)}`);

// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const of = (c: { n: number; max: number | null; quiet?: boolean }, one: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [plural(c.n, one), false] : [`${count.format(c.n)} / ${count.format(c.max)} ${one}${c.max > 1 ? "s" : ""}`, c.n > c.max];
  return [
    ...(f.pages ? [[plural(f.pages.n, !f.pages.images ? "fichier" : f.pages.n === 1 ? "image" : "page"), false] as const] : []),
    ...(f.photos ? [of(f.photos, "image")] : []),
    ...(f.hashtags ? [of(f.hashtags, "hashtag")] : []),
    f.length.max === null ? ([plural(f.length.n, "caractère"), false] as const) : ([`${count.format(f.length.n)} / ${count.format(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const RIGHTS_NAMES = { "public-domain": "Libre", own: "Original", recent: "Œuvre récente" } satisfies Record<Rights, string>;
const CREDIT_FIELDS = { maker: "auteur", title: "titre", year: "année", source: "source" } satisfies Record<CreditField, string>;
// «1 œuvre originale», «2 œuvres récentes»; public domain takes no plural.
const MIX_WORDS = {
  "public-domain": () => "domaine public",
  own: (n: number) => (n < 2 ? "œuvre originale" : "œuvres originales"),
  recent: (n: number) => (n < 2 ? "œuvre récente" : "œuvres récentes"),
} satisfies Record<Rights, (n: number) => string>;
const TALLY_WORDS = {
  approved: (n: number) => (n < 2 ? "validé" : "validés"),
  pending: () => "en attente de validation",
  revision: () => "avec modifications demandées",
  held: (n: number) => (n < 2 ? "suspendu" : "suspendus"),
} satisfies Record<Standing, (n: number) => string>;
const STATUS = {
  approved: "Validé",
  pending: "À valider",
  changed: "Modifié",
  unchecked: "Illisible",
  revision: "Modifications demandées",
  held: "Suspendu",
} satisfies Record<Review["kind"], string>;

const DECIDED = { approved: "Validé", revision: "Modifications demandées", held: "Mis de côté" } as const;
const WRITE_FAILED = "Impossible d'écrire dans le dossier de contenu. Vérifiez\u00a0que son disque est connecté et que le dossier n'est pas en lecture seule.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "Impossible d'écrire le fichier de décision dans le dossier du contenu. Vérifiez\u00a0qu'aucun autre programme ne l'a ouvert, et que le fichier et le dossier ne sont pas en lecture seule.";
    case "decision-disk-full":
      return "Le disque est plein. Libérez de l'espace et réessayez.";
    case "decision-changed":
      return "La décision de ce contenu a été modifiée hors de cette fenêtre pendant que vous l'aviez ouverte. La fiche est à jour, vérifiez-la de nouveau.";
    case "package-changed":
      return "Le contenu a changé pendant que vous l'aviez ouvert. La fiche est à jour, vérifiez-la de nouveau.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "Les fichiers dépassent 8 Go au total, Postbell ne peut pas les vérifier. Remplacez-les par des fichiers plus petits.";
    case "credit-missing":
      return "Des informations de crédit manquent, ce contenu ne peut donc pas encore être validé.";
    case "decision-nothing-to-undo":
      return "Il n'y a aucune décision à annuler.";
    case "decision-invalid":
      return "Impossible de préparer votre décision pour l'enregistrement.";
    case "folder-read":
      return "Impossible de lire les fichiers du contenu. Si un autre programme les a ouverts, fermez-le.";
    case "decision-rows":
    case "decision-size":
      return "L'historique des décisions de ce contenu est plein, aucune autre décision ne peut y être enregistrée.";
    default:
      return WRITE_FAILED;
  }
}


// File size in base 1024 like Windows Explorer (Go, Mo, Ko); one decimal below 10.
const SIZE_UNITS = [
  ["Go", 1024 ** 3],
  ["Mo", 1024 ** 2],
  ["Ko", 1024],
] as const;
function fileSize(bytes: number): string {
  for (const [unit, factor] of SIZE_UNITS) {
    if (bytes < factor) continue;
    const v = bytes / factor;
    return `${v < 10 ? oneDecimal.format(v) : count.format(Math.round(v))} ${unit}`;
  }
  return plural(bytes, "octet");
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

const MEASURES = { text: "texte", hashtags: "hashtags", duration: "durée", ratio: "proportions", "short-side": "résolution", size: "taille" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "le reste est coupé",
  "one-topic": "un seul devient un sujet",
  "extra-hidden": "les autres ne sont pas affichés",
  "all-ignored": "aucun n'est pris en compte",
  "not-short": "elle ne comptera pas comme un Short",
  refused: "l'envoi sera refusé",
  "may-refuse": "l'envoi risque d'être refusé",
} satisfies Record<Effect, string>;
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : m === "short-side" ? `${v}p` : count.format(v));

// «Hashtags 7 / 5 : les autres ne sont pas affichés.» The bound is the end the value is past; a ratio shows its whole range, «3:1 (autorisé de 1:2 à 1,91:1)».
function failedCheck(f: Failed): string {
  const label = capital(MEASURES[f.measure]);
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)} : une vidéo en format paysage ne comptera pas comme un Short.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  if (f.measure === "ratio" && f.min !== undefined && f.max !== undefined) return `${label} ${fmt(f.value)} (autorisé de ${ratio(f.min)} à ${ratio(f.max)}) : ${EFFECTS[f.effect]}.`;
  const bound = f.min !== undefined && f.value < f.min ? `au moins ${fmt(f.min)}` : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound} : ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its name on the platform (kept as the platform writes it).
const AI_CONTROLS = {
  setting: (name: string) => `Activez le réglage « ${name} »`,
  question: (name: string) => `Répondez « Oui » à « ${name} »`,
  toggle: (name: string) => `Activez « ${name} »`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["Postbell est toujours ouvert", "Fermez Postbell et réessayez."],
  SETUP_WRITE_FAILED: ["Impossible d'écrire les fichiers", "Vérifiez que le disque a de l'espace libre, puis réessayez."],
  SETUP_DATA_MOVE_FAILED: ["Impossible de déplacer les données de Postbell", "Fermez toute fenêtre qui a ce dossier ouvert, puis réessayez."],
  SETUP_SHORTCUT_FAILED: ["Impossible de créer le raccourci", "Réessayez. Si le problème persiste, redémarrez votre ordinateur."],
  SETUP_REGISTRY_FAILED: ["Impossible d'écrire dans le registre Windows", "Réessayez. Si le problème persiste, redémarrez votre ordinateur."],
  SETUP_OPEN_FAILED: ["Postbell ne s'est pas ouvert", "Ouvrez Postbell depuis le menu Démarrer."],
  UNINSTALL_DIR_LOCKED: ["Impossible de supprimer le dossier d'installation", "Fermez toute fenêtre qui a ce dossier ouvert, puis réessayez."],
  UNINSTALL_DATA_LOCKED: ["Impossible de supprimer les données de Postbell", "Fermez toute fenêtre qui a ce dossier ouvert, puis réessayez."],
  UNINSTALL_VAULT_FAILED: ["Impossible de supprimer les mots de passe enregistrés", "Réessayez."],
  UNINSTALL_SHORTCUT_FAILED: ["Impossible de supprimer le raccourci", "Réessayez."],
  UNINSTALL_REGISTRY_FAILED: ["Impossible de retirer Postbell du registre Windows", "Réessayez."],
};

// French.
function french() {
  const { clock, meridiem, monthDay, fullDay, shortDay, withYear, dayAfter, dayWord, dateRange, decidedAt, decidedOn } = dates();
  // A plan inside a sentence.
  const planned = (p: PlannedAt) => (p.kind === "at" ? `${monthDay(new Date(p.at))}, ${clock(timeOf(p.at))}` : `${monthDay(utc(p.date))}, sans heure`).replaceAll(" ", "\u00a0");
  return {
    locale: "fr",
    // A time of day as this language writes it, and whether its time field reads AM and PM.
    time: clock,
    meridiem,
    codeLine: (code: string) => `Code d'erreur : ${code.toLowerCase().replaceAll("_", "-")}`,
    loading: "Chargement",
    sharesLoading: "Chargement des publications…",
    version: (v: string) => `Version ${v}`,
    appInfoError: (code: string) => coded("Impossible de lire la version. Fermez l'application et rouvrez-la.", code),
    delay,
    lateBadge: (n: number) => `${n} en retard`,
    pendingBadge: (n: number) => count.format(n),
    todaySummary: (total: number, late: number, unscheduled = 0) => {
      const parts = [plural(total, "publication")];
      if (late) parts.push(`${count.format(late)} en retard`);
      if (unscheduled) parts.push(`${count.format(unscheduled)} sans heure`);
      return `${parts.join(", ")}.`;
    },
    page: {
      home: "Accueil",
      today: "Aujourd'hui",
      contents: "Contenus",
      calendar: "Calendrier",
      approval: "Validation",
      goApproval: (n?: number) => (n === undefined ? "Aller à Validation" : `Aller à Validation (${count.format(n)})`),
      accounts: "Comptes",
      history: "Historique",
      settings: "Paramètres",
      brandNew: "Ajouter une marque",
      brandSettings: "Paramètres de la marque",
      help: "Aide",
      board: "Tableau",
    },
    nav: {
      label: "Navigation",
      // The narrow menu shows no count beside a name, so its tooltip says it.
      lateTip: (name: string, late: number) => `${name} · ${late} en retard`,
      collapse: "Replier",
      expand: "Déployer",
      resize: "Largeur du menu",
      groupAdd: (group: string) => `Ajouter une marque à ${group}`,
      groupMenu: (group: string) => `Menu du groupe ${group}`,
      brandMenu: (brand: string) => `Menu ${brand}`,
      groupName: "Nom du groupe",
      rename: "Renommer",
      newGroup: "Nouveau groupe",
      removeGroup: "Supprimer le groupe",
      moveToGroup: "Déplacer vers un groupe",
      ungroup: "Retirer du groupe",
      removeBrand: "Retirer la marque…",
      saveError: (code: string) => coded("Impossible d'enregistrer la modification. Elle sera perdue à la fermeture de Postbell.", code),
    },
    crumbs: "Fil d'Ariane",
    window: { minimize: "Réduire", maximize: "Agrandir", close: "Fermer" },
    panel: { label: "Détails", close: "Fermer le panneau" },
    nowLine: (ms: LocalMs) => `${capital(fullDay(new Date(ms)))} · ${clock(timeOf(ms))}`,
    store: {
      errorTag: "Chargement impossible",
      errorTitle: "Impossible d'ouvrir vos données",
      errorBody: (code: string) => coded("Postbell n'a pas pu lire le fichier qui les contient. Réessayez, ou redémarrez l'application si le problème persiste.", code),
      newerBody: coded("Une version plus récente de Postbell a écrit ces données. Mettez l'application à jour et redémarrez-la.", "store-newer-version"),
      retry: "Réessayer",
      openSettings: "Ouvrir les paramètres",
      emptyTitle: "Aucune marque",
      emptyBody: "Ajoutez une marque et choisissez son dossier de contenu. Ses publications apparaîtront ici.",
    },
    brandForm: {
      groupBrand: "Marque",
      name: "Nom",
      sticker: "Sticker",
      stickerCurrent: (name: string) => `Sticker actuel : ${name}`,
      stickerPick: "Changer",
      stickerMenu: "Stickers",
      folder: "Dossier de contenu",
      folderHelp: "Le dossier qui contient les contenus prêts à publier. Il est nécessaire pour créer la marque.",
      folderNone: "Aucun dossier",
      folderPick: "Choisir un dossier…",
      folderChange: "Modifier…",
      groupAccounts: "Comptes",
      accountsLater: "Vous pourrez ajouter des comptes plus tard.",
      create: "Créer la marque",
      cancel: "Annuler",
      nameTaken: "Une marque porte déjà ce nom.",
      folderTaken: (brand: string) => `${brand} utilise déjà ce dossier.`,
      dialogError: (code: string) => coded("Impossible d'ouvrir le sélecteur de dossier. Réessayez.", code),
      folderHelpSettings: "Le dossier qui contient les contenus prêts à publier.",
      groupTimes: "Horaires de publication",
      timeRow: (handle: string, format: string) => `${handle} · ${format}`,
      timeEmpty: NO_TIME,
      timeInvalid: "Saisissez une heure entre 00:00 et 23:59.",
      timesNoAccounts: "Ajoutez un compte pour définir ici ses horaires de\u00a0publication.",
      groupRemove: "Retirer",
      remove: "Retirer la marque",
      removeHelp: "Retire la marque et ses données de Postbell. Son dossier de contenu et ses fichiers ne sont pas modifiés.",
      removeOpen: "Retirer…",
    },
    // A post that names an account of another brand, on its approval card and in the share panel.
    foreign: {
      title: "Cette publication mentionne le compte d'une autre marque",
      line: (brand: string, handle: string) => `${handle} appartient à ${brand}.`,
    },
    // The label standing in a post's text for characters that do not show, and the line under the text.
    hidden: {
      label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "sens du texte" : "masqué"}${n > 1 ? ` ×${n}` : ""}`,
      note: (n: number) => `${plural(n, "caractère masqué", "caractères masqués")} dans ce texte. La copie ${n < 2 ? "l'emporte" : "les emporte"} aussi.`,
    },
    // A post that repeats one already shared, on its approval card and in the share panel.
    repeat: {
      same: "Vous avez déjà partagé ce texte",
      similar: "Vous avez partagé un texte très proche",
      line: (title: string, p: Platform, at: LocalMs) => `«\u00a0${title}\u00a0», ${FORMATS[p]}, ${monthDay(new Date(at))}.`,
      noRepost: "Vous\u00a0l'avez marquée «\u00a0Ne pas republier\u00a0».",
    },
    // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
    help: {
      guidesGroup: "Guides pour IA",
      eyebrow: "Guide pour IA",
      copyRequest: "Copier la demande",
      requestNote: "Collez-la dans une app d'IA connectée à Postbell. L'app lit le\u00a0guide elle-même.",
      connect: "Connecter une app d'IA",
      request: (id: GuideId) => `Aidez-moi à suivre le guide "${id}" de Postbell. Lisez-le avec get_guide {"id": "${id}"}, puis décidez des choix avec moi avant de créer quoi que ce soit.`,
      guides: {
        "brand-rules": {
          title: "Des règles pour une marque",
          summary: "Votre app d'IA propose comment doivent être les images et les textes d'une marque, et vous décidez.",
          steps: [
            { title: "L'app d'IA regarde vos publications", body: "Elle lit les publications que vous avez validées et les notes que vous avez écrites sur d'autres." },
            { title: "Elle propose des règles courtes", body: "Ce qu'est la marque, ses images, ses textes et\u00a0ce\u00a0qu'il faut éviter. Vous les corrigez dans le\u00a0chat." },
            { title: "Vous les acceptez", body: "La proposition attend dans Paramètres de\u00a0la\u00a0marque, sous Règles de la marque, jusqu'à ce que vous l'acceptiez." },
            { title: "Les nouvelles publications partent des règles", body: "Les apps d'IA reçoivent les règles avant de créer une publication. Si aucune image ne convient, elles doivent vous demander." },
          ],
        },
        "carousel-pages": {
          title: "Des pages pour un carrousel",
          summary: "Votre app d'IA rédige les pages et Postbell en fait des images avec le design de votre marque.",
          steps: [
            { title: "Vous choisissez un design une fois", body: "Dans Paramètres de la marque, sous Design des pages. Sans choix, Postbell utilise le design Photo." },
            { title: "Vous préparez la publication avec l'app d'IA", body: "Le sujet, le nombre de pages et les photos. Une\u00a0publication compte 20\u00a0pages au maximum." },
            { title: "L'app d'IA rédige et vérifie", body: "Elle envoie les textes et les photos, regarde les pages terminées et corrige les erreurs." },
            { title: "La publication arrive dans Validation", body: "Vous y voyez toutes les pages et pouvez modifier leur texte et leur photo. La\u00a0décision vous revient." },
          ],
        },
        "news-collector": {
          title: "Des actualités pour une marque",
          summary: "Votre app d'IA parcourt des sources et rédige des brouillons à partir de sa sélection.",
          steps: [
            { title: "Vous décidez ensemble", body: "Le sujet, la langue, le nombre de publications par jour et 5 à 20 sources." },
            { title: "L'app d'IA écrit un script", body: "Il s'exécute sur votre ordinateur. Postbell\u00a0ne\u00a0l'exécute pas." },
            { title: "Vous voyez la liste", body: "Les 30 meilleures actualités arrivent dans une courte liste avec leurs liens." },
            { title: "Les brouillons arrivent dans Validation", body: "L'app ouvre d'abord la source d'origine de chaque actualité. La décision vous revient." },
          ],
        },
        "phone-alerts": {
          title: "Alerte de validation sur téléphone",
          summary: "Quand des publications attendent, votre téléphone reçoit seulement leur nombre.",
          steps: [
            { title: "Vous choisissez une app mobile", body: "Une app gratuite qui affiche des alertes. Vous\u00a0l'installez vous-même." },
            { title: "L'app d'IA prépare un canal", body: "Son nom est long et aléatoire. Gardez-le pour vous\u00a0: qui le connaît peut lire les alertes." },
            { title: "L'app d'IA écrit un script", body: "Il compte seulement les publications en attente. Il\u00a0ne\u00a0peut pas les modifier." },
            { title: "Vous essayez une fois", body: "Si l'alerte de test arrive, choisissez quand vérifier. L'ordinateur doit être allumé." },
          ],
        },
      },
    },
    rules: {
      group: "Règles de la marque",
      lead: "Les apps d'IA lisent ces règles avant de créer une publication pour cette marque.",
      names: { about: "À propos de la marque", pictures: "Images", sources: "D'où viennent les images", writing: "Textes", avoid: "Ce qu'il faut éviter" },
      help: { about: "Ce qu'est la marque et à qui elle s'adresse", pictures: "À quoi les images ressemblent, par exemple des photos réalistes à la lumière du jour", writing: "Le ton, la longueur et les mots que la marque emploie", avoid: "Ce que la marque ne montre et ne dit jamais" },
      sourcesHelp: "Si vous ne choisissez rien, les apps d'IA vous demandent chaque fois.",
      sourceNames: { own: "Mes fichiers", web: "Internet", ai: "Créées avec l'IA" },
      askEachTime: "Me demander chaque fois",
      proposal: "Une app d'IA propose un changement",
      now: (rule: string) => `Actuellement : ${rule}`,
      removes: "Supprime cette règle",
      accept: "Utiliser",
      decline: "Non, merci",
      accepted: "Les règles de la marque ont changé.",
      declined: "Proposition refusée.",
      changed: "Dernier changement d'une app d'IA",
      undone: "Le changement a été annulé.",
    },
    snippets: {
      group: "Textes enregistrés",
      add: "Ajouter un texte",
      help: "Des textes que vous utilisez souvent, comme une signature ou des hashtags.",
      addButton: "Ajouter",
      edit: "Modifier",
      name: "Nom",
      namePlaceholder: "Signature",
      nameEmpty: "Saisissez un nom.",
      nameTaken: "Un texte porte déjà ce nom.",
      text: "Texte",
      textEmpty: "Saisissez le texte.",
      always: "Les apps d'IA terminent chaque publication par ce texte",
      save: "Enregistrer",
      cancel: "Annuler",
      remove: "Supprimer",
      removed: (name: string) => `${name} supprimé.`,
    },
    look: {
      group: "Design des pages",
      start: "Style de départ",
      reset: "Réinitialiser",
      wasReset: "Modifications réinitialisées.",
      replaced: "Le nouveau style a remplacé vos modifications.",
      looks: { photo: "Photo", poster: "Affiche", book: "Livre" },
      size: "Format des pages",
      placement: "Position de la photo",
      placementHelp: "Sur les couvertures et les pages à\u00a0grande photo",
      placements: { full: "Pleine page", edge: "Jusqu'aux bords", framed: "Avec marges" },
      font: "Police",
      fontMissing: "Cette police n'est pas sur cet ordinateur. Choisissez-en\u00a0une\u00a0autre.",
      colors: { paper: "Fond", ink: "Texte", soft: "Crédit photo", strong: "Fond des pages à\u00a0chiffre clé", onStrong: "Texte des pages à\u00a0chiffre clé" },
      strongEdge: "Fond des couvertures et des pages à\u00a0chiffre clé",
      onStrongEdge: "Texte des couvertures et des pages à\u00a0chiffre clé",
      darker: "Difficile à lire sur ce fond. Essayez une couleur plus foncée.",
      lighter: "Difficile à lire sur ce fond. Essayez une couleur plus claire.",
      swatch: (name: string) => `Choisir une couleur : ${name}`,
      logo: "Logo sur les couvertures",
      logoNone: "Aucun logo",
      logoPick: "Choisir un fichier…",
      logoRemove: "Retirer",
      logoInvalid: "Postbell ne peut pas utiliser ce fichier. Choisissez une image PNG, JPG, WebP ou SVG de 5\u00a0Mo maximum.",
      logoMissing: "Le fichier du logo n'est plus dans le\u00a0dossier de\u00a0la\u00a0marque. Choisissez-le\u00a0à\u00a0nouveau.",
      logoFailed: (code: string) => coded("Impossible d'enregistrer le logo dans le dossier de la marque. Vérifiez que le dossier n'est pas en lecture seule.", code),
      preview: "Aperçu avec des pages d'exemple",
      kinds: { cover: "Couverture", photo: "Grande photo", "text-photo": "Texte et photo", number: "Chiffre clé", "whole-photo": "Photo entière", text: "Texte seul" },
    },
    removeBrand: {
      title: (brand: string) => `Retirer ${brand} ?`,
      body: (accounts: number) =>
        `${accounts > 0 ? `La marque, ${accounts === 1 ? "son compte" : `ses ${plural(accounts, "compte")}`} avec leurs mots de passe enregistrés, son Historique et son Tableau seront supprimés` : "La marque, son Historique et son Tableau seront supprimés"} définitivement de Postbell. Le dossier de contenu et les fichiers de la marque ne seront pas modifiés.`,
      confirm: "Retirer la marque",
      cancel: "Annuler",
    },
    accounts: {
      summary: (total: number, missing: number) =>
        missing === 0 ? `${plural(total, "compte")}.` : missing === total ? `${plural(total, "compte")} à ajouter.` : `${plural(total, "compte")}, ${count.format(missing)} à ajouter.`,
      loading: "Chargement des comptes…",
      head: { network: "Plateforme", handle: "Identifiant", email: "E-mail", passwordLabel: "Mdp", twoStep: "2 étapes" },
      network: (n: Network) => ACCOUNT_NAMES[n],
      language: (l: Language) => LANGUAGE_NAMES[l],
      // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
      label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]),
      none: "–",
      // Table cell: whether the account has 2-step verification; empty when the user has not said.
      twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Non" : "Oui"),
      twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
      twoStepUnset: "Non renseignée",
      passwordHidden: "••••••••",
      via: (n: "instagram" | "facebook") => `Via ${NETWORK_NAMES[n]}`,
      viaProfile: "Via votre profil Facebook",
      openPage: "Ouvrir la Page",
      pageHint: "La Page n'a pas de mot de passe propre. Utilisez\u00a0votre profil Facebook pour vous connecter, puis passez à la Page.",
      unreadable: "Illisible",
      codesStored: (n: number) => `${plural(n, "code")} dans le coffre`,
      vaultError: (code: string) => coded("Impossible d'ouvrir le coffre des mots de passe. Vous pouvez toujours voir vos comptes, mais pas leurs mots de passe.", code),
      retry: "Réessayer",
      stepPassword: "1 · Récupérer le mot de passe",
      stepOpen: "2 · Ouvrir la plateforme",
      open: "Ouvrir la plateforme",
      copy: "Copier le mot de passe",
      show: "Afficher le mot de passe",
      hide: "Masquer le mot de passe",
      openNetwork: (n: Network) => `Ouvrir ${NETWORK_NAMES[n]}`,
      revealNote: "Le mot de passe est de nouveau masqué après 30 secondes. Un mot de passe copié est aussi effacé du presse-papiers.",
      vaultErrorNote: "Copier le mot de passe nécessite le coffre. Vous pouvez quand même ouvrir la plateforme sans lui.",
      copied: "Mot de passe copié. Il sera effacé du presse-papiers dans 30 secondes.",
      copyFailed: (code: string) => coded("Impossible de copier le mot de passe.", code),
      revealFailed: (code: string) => coded("Impossible de lire le mot de passe.", code),
      openFailed: (code: string) => coded("Impossible d'ouvrir la plateforme.", code),
      add: "Ajouter",
      emptyTitle: "Ajoutez votre premier compte",
      emptyBody: "Chaque publication apparaît sous le compte auquel elle est destinée.",
      eyebrowNew: "Ajouter un compte",
      eyebrowEdit: "Modifier le compte",
      eyebrowView: "Compte",
      detail: { language: "Langue", pageLink: "Page", opensIn: "Navigateur", email: "E-mail", passwordLabel: "Mdp", twoStep: "2 étapes", codes: "Secours", recoveryEmail: "Secours", note: "Note" },
      editDetails: "Modifier",
      openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
      newTitle: (n: Network, language: Language | null) => (n === "facebook" ? `Ajouter une ${accountLabel(n, language)}` : `Ajouter un compte ${accountLabel(n, language)}`),
      // `name`: the handle, or a Page's name.
      editTitle: (name: string, n: Network) => `${name} · ${ACCOUNT_NAMES[n]}`,
      fieldNetwork: "Plateforme",
      fieldHandle: "Identifiant",
      fieldPageName: "Nom de la Page",
      fieldPageLink: "Lien de la Page",
      pageLinkEmpty: "Saisissez le lien de la Page. C'est l'adresse affichée quand la Page est ouverte.",
      pageNote: "Une Page n'a pas de mot de passe propre : vous l'ouvrez depuis votre profil Facebook.",
      fieldLanguage: "Langue du contenu",
      fieldOpensIn: "Navigateur",
      defaultBrowser: "Navigateur par défaut",
      // «Brave, Initech»; `name` is null when the browser no longer has the profile.
      profile: (p: NamedProfile) => profileText(p),
      fieldEmail: "E-mail",
      fieldPassword: "Mot de passe",
      fieldCodes: "Codes de secours",
      passwordKeep: "Saisissez-en un nouveau pour le changer",
      codesKeep: (n: number) => `${plural(n, "code")} dans le coffre. Saisissez-en de nouveaux pour les remplacer.`,
      codesPlaceholder: "Un code par ligne",
      vaultNote: "Le mot de\u00a0passe et les codes restent dans le coffre de\u00a0cet ordinateur.",
      vaultWriteFailed: (code: string) => coded("Impossible d'écrire le mot de passe dans le coffre, le compte n'a donc pas été enregistré.", code),
      vaultTooLarge: "Le mot de\u00a0passe et les codes ne tiennent pas dans le coffre. Retirez quelques codes.",
      vaultRemoveFailed: (code: string) => coded("Le compte a été retiré, mais son mot de passe n'a pas pu être supprimé du coffre.", code),
      fieldTwoStep: "Vérification en 2 étapes",
      fieldRecoveryEmail: "E-mail de secours",
      fieldNote: "Note",
      optional: (label: string) => `${label} (facultatif)`,
      handleEmpty: "Saisissez l'identifiant : c'est le nom sous lequel vous verrez ce compte.",
      handleTaken: "Ce compte est déjà ajouté.",
      languageTaken: (n: Network, by: string) =>
        `${by} est déjà votre ${accountNoun(n)} pour cette langue. Vous ne pouvez ajouter qu'${n === "facebook" ? "une" : "un"} ${accountNoun(n)} par langue.`,
      save: "Enregistrer le compte",
      saveEdit: "Enregistrer",
      cancel: "Annuler",
      removeOpen: "Retirer le compte…",
      added: (handle: string) => `${handle} ajouté.`,
      removed: (handle: string) => `${handle} retiré.`,
    },
    removeAccount: {
      title: (handle: string, n: Network) => `Retirer ${handle} · ${ACCOUNT_NAMES[n]} ?`,
      body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) => {
        const parts = removedParts(hasTimes, secret);
        return `${andList(parts)} ${parts.length > 1 ? "seront supprimés" : "sera supprimé"} définitivement de Postbell. Rien ne change sur ${NETWORK_NAMES[n]} lui-même.`;
      },
      confirm: "Retirer le compte",
      cancel: "Annuler",
    },
    // Settings › Notifications and App (`settings/V1 · default`, `· change-open`).
    settings: {
      notifyGroup: "Notifications",
      notifyOnTime: "Me prévenir quand il est l'heure de publier",
      reminder: "Me rappeler les publications en retard",
      reminderNote: "Postbell vous le rappelle quand une publication a ce retard.",
      reminderOption: (min: ReminderInterval) => `Après ${delay(min)}`,
      morning: "Envoyer un résumé le matin",
      morningNote: "Une notification avec les publications du jour.",
      morningTime: "Heure du résumé du matin",
      appGroup: "Application",
      language: "Langue",
      languageSystem: "Comme Windows",
      startScreen: "Page de démarrage",
      startScreenOption: { home: "Accueil", last: "Là où vous étiez" } satisfies Record<StartScreen, string>,
      closeToTray: "Réduire dans la zone de notification à la fermeture",
      closeToTrayNote: "Les notifications continuent.",
      shortcuts: "Raccourcis clavier",
      shortcutsNote: "Dans le panneau de partage, Ctrl+C copie la légende, Ctrl+O ouvre la page de partage et Ctrl+Entrée marque la publication comme partagée. Dans l'historique, Ctrl+F lance la recherche.",
      aiGroup: "Préparer des publications avec l'IA",
      aiTerminalNote: "Exécutez-la une fois dans un terminal. Demandez ensuite une publication. Elle apparaît dans Validation.",
      aiDesktopNote: "Dans Settings > Developer > Edit Config, collez-le dans \"mcpServers\", puis redémarrez Claude.",
      aiCopyCommand: "Copier la commande",
      aiCopyConfig: "Copier le réglage",
      aiAnywhere: "Autoriser les apps d'IA à utiliser les fichiers et dossiers de tout l'ordinateur",
      aiAnywhereNote: "Une app d'IA pourrait alors copier vos fichiers dans n'importe quel dossier, y compris les dossiers partagés.",
      aiRules: "Autoriser les apps d'IA à enregistrer les règles de marque que vous acceptez dans le chat",
      aiRulesNote: "Postbell ne voit pas votre chat et se fie à ce que dit l'app d'IA. Vous pouvez annuler le dernier changement dans les paramètres de la marque.",
      launchAtLogin: "Ouvrir au démarrage de Windows",
      launchAtLoginNote: "S'ouvre en arrière-plan.",
      launchAtLoginFailed: (code: string) => coded("Impossible d'enregistrer le réglage de démarrage. Vous pouvez activer Postbell dans Paramètres Windows > Applications > Démarrage.", code),
      launchAtLoginBlocked: "Postbell est désactivé dans les applications de démarrage de Windows. Activez-le dans Paramètres > Applications > Démarrage.",
      removeAll: "Supprimer toutes les données",
      removeAllNote: "Désinstaller Postbell de Windows conserve les mots de passe enregistrés. Supprimez-les d'abord ici.",
      removeAllOpen: "Tout supprimer…",
      removeAllButton: "Tout supprimer",
      removeAllTitle: "Supprimer toutes les données ?",
      removeAllBody: "Les marques, comptes, mots de passe enregistrés et\u00a0l'historique sont supprimés de cet ordinateur, et Postbell se ferme. Les dossiers de contenu ne sont pas modifiés. Cette action est irréversible.",
      removeAllFailed: (code: string) => coded("Impossible de supprimer toutes les données.", code),
      recovery: "Impossible de lire vos données, le reste des Paramètres est donc désactivé. Si vous les avez déjà exportées, importez ce fichier pour le réactiver.",
      dataGroup: "Données",
      data: "Marques, comptes, horaires de publication et historique",
      dataNote: "Les mots de passe ne sont pas inclus. Pour eux, sauvegardez le coffre. Le fichier n'est pas chiffré.",
      export: "Exporter…",
      import: "Importer…",
      exported: (name: string) => `Données enregistrées : ${name}`,
      exportFailed: (code: string) => coded("Impossible d'enregistrer le fichier.", code),
      importFailed: (code: string) => coded("Impossible d'ouvrir le fichier.", code),
      importNotData: "Ce fichier ne contient pas de données Postbell. Choisissez un fichier enregistré avec Exporter.",
      importNewer: "Ce fichier vient d'une version plus récente de Postbell. Mettez d'abord Postbell à jour.",
      importTitle: "Importer les données ?",
      importBody: "Vos marques, comptes, horaires de publication, historique et paramètres seront remplacés par ceux du\u00a0fichier. Les mots de passe et la sauvegarde du\u00a0coffre ne\u00a0changent pas.",
      importConfirm: "Importer",
      importCancel: "Annuler",
      imported: "Données importées.",
      on: "Activé",
      off: "Désactivé",
    },
    // Settings › Password vault and its two dialogs (`settings/V1 · backup-dialog`, `· restore-dialog`, `· restore-error`).
    backup: {
      group: "Coffre des mots de passe",
      row: "Coffre",
      rowNote: "Les mots de passe restent uniquement sur cet ordinateur.",
      // «Dernière sauvegarde : 3 novembre»; another year adds it.
      last: (at: LocalMs, today: LocalDate) => {
        const day = dateOf(at);
        const date = monthDay(utc(day));
        return `Dernière sauvegarde : ${day.slice(0, 4) === today.slice(0, 4) ? date : withYear(date, day.slice(0, 4))}`;
      },
      never: "Aucune sauvegarde",
      save: "Sauvegarder…",
      restore: "Restaurer une sauvegarde…",
      saveTitle: "Sauvegarder le coffre",
      saveBody: "Si vous oubliez la phrase secrète, vous ne pourrez plus ouvrir la sauvegarde. Postbell ne la conserve pas.",
      passphrase: "Phrase secrète de la sauvegarde",
      passphraseHint: "12 caractères minimum.",
      passphraseAgain: "Saisissez à nouveau la phrase secrète",
      mismatch: "Les phrases secrètes ne correspondent pas.",
      empty: "Le coffre ne contient aucun mot de passe à sauvegarder.",
      saveButton: "Enregistrer la sauvegarde…",
      saved: (n: number) => `Mots de passe de ${plural(n, "compte")} sauvegardés.`,
      saveFailed: (code: string) => coded("Impossible d'enregistrer la sauvegarde.", code),
      restoreTitle: "Restaurer une sauvegarde",
      restoreBody: "Pour les comptes présents aux deux endroits, les\u00a0mots de\u00a0passe de\u00a0la sauvegarde remplaceront ceux de\u00a0cet ordinateur.",
      file: "Fichier de sauvegarde",
      pick: "Choisir…",
      restoreButton: "Restaurer",
      unreadable: "Impossible d'ouvrir la sauvegarde. La phrase secrète est incorrecte ou le fichier est endommagé. Le coffre n'a pas changé.",
      restored: (n: number, skipped: number) =>
        `Mots de passe de ${plural(n, "compte")} restaurés.${skipped > 0 ? ` ${plural(skipped, "compte")} de la sauvegarde ${skipped === 1 ? "n'est" : "ne sont"} pas sur cet ordinateur.` : ""}`,
      restoreFailed: (code: string) => coded("Impossible de restaurer la sauvegarde. Le coffre n'a pas changé.", code),
      restorePartial: "Impossible de restaurer la sauvegarde, et certains comptes peuvent maintenant avoir les mots de passe de la sauvegarde. Vérifiez\u00a0ces comptes dans la page Comptes.",
      pickFailed: (code: string) => coded("Impossible d'ouvrir le sélecteur de fichier.", code),
      cancel: "Annuler",
      // `accounts/V1 · backup-reminder`
      reminder: (kind: "new-account" | "changed-password") =>
        kind === "new-account"
          ? "Le mot de passe du nouveau compte n'est pas sauvegardé. Il sera perdu si vous changez d'ordinateur."
          : "Ce mot de passe a changé depuis votre dernière sauvegarde, qui ne le contient donc pas. Il sera perdu si vous changez d'ordinateur.",
      later: "Plus tard",
    },
    notice: { details: "Détails", hideDetails: "Masquer les détails" },
    folder: {
      tag: "Chargement impossible",
      missingTitle: "Dossier de contenu introuvable",
      missingBody: "Le dossier a peut-être été déplacé, ou son disque n'est pas connecté.",
      unreadableTitle: "Dossier de contenu illisible",
      unreadableBody: (code: string) => coded("Vérifiez les autorisations Windows du dossier, ou choisissez-en un autre.", code),
      retry: "Réessayer",
      settings: "Ouvrir les paramètres de la marque",
      emptyTitle: "En attente de contenu",
      emptyBody: "Les contenus que vous validez apparaissent ici.",
      rejected: (n: number) => `${plural(n, "paquet non chargé", "paquets non chargés")}.`,
      rejectedHelp: "Corrigez ou remplacez ces paquets dans le dossier de la marque, puis choisissez Réessayer.",
      rejectedItem: (dir: string, why: PackageRejection) => `${dir} : ${rejectionText(why)}`,
    },
    today: {
      groups: { late: "En retard", upcoming: "À venir", unscheduled: "Sans heure", finished: "Terminées" } satisfies Record<keyof TodayGroups, string>,
      noTime: NO_TIME,
      due: TAGS.due,
      skipped: TAGS.skipped,
      scheduled: TAGS.scheduled,
      stale: TAGS.stale,
      fileMissing: TAGS.fileMissing,
      undo: "Annuler",
      undoLabel: (title: string, format: string) => `Annuler « ${title} » (${format})`,
      emptyTitle: "Aucune publication aujourd'hui",
      next: (at: LocalMs, today: LocalDate, brand?: string) => `La prochaine publication${brand === undefined ? "" : `, pour ${brand},`} est ${dayAfter(dateOf(at), today)} à ${clock(timeOf(at))}.`,
      later: (contents: number) => `Le dossier contient ${plural(contents, "contenu")}.`,
      noNext: "Aucune autre publication n'est prévue.",
      skipEarlier: "Ignorer tout avant aujourd'hui",
      openCalendar: "Ouvrir le calendrier",
      setupNotice: "Les notifications nécessitent un compte et un horaire de publication.",
      setupAction: { "add-account": "Ajouter un compte", "enter-times": "Définir les horaires" } satisfies Record<SetupStep, string>,
    },
    contents: {
      summary: (total: number, today: number) => (today ? `${plural(total, "contenu")}, ${count.format(today)} aujourd'hui.` : `${plural(total, "contenu")}.`),
      loading: "Chargement des contenus…",
      groups: { today: "Aujourd'hui", planned: "Prévus", done: "Terminés" } satisfies Record<ContentGroup, string>,
      shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} ${scheduled ? "terminées" : "partagées"}`,
      next: (s: Share, today: LocalDate) => {
        const time = s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : NO_TIME;
        if (s.status.kind === "late" && plannedDate(s) === today) return `En retard ${time}`;
        return `${dayWord(plannedDate(s), today)} ${time}`;
      },
      none: "–",
      tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} en retard` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
      eyebrow: (file: ContentFile | null) =>
        file === null
          ? "Contenu · Texte"
          : file.kind === "video" ? ["Contenu", "Vidéo", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Contenu · Image",
      // A type sample in a text-only content's thumbnail.
      textTile: "Aa",
      sharesTitle: (done: number, total: number) => `Publications · ${done} / ${total}`,
      shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · sans compte`),
      late: "En retard",
      done: "Partagée",
      goLate: (p: Platform) => `Aller à la publication en retard (${FORMATS[p]})`,
      goNext: (p: Platform) => `Aller à la publication suivante (${FORMATS[p]})`,
      skipLeft: "Ignorer les publications restantes",
      skipLeftNote: "Annulable ensuite.",
    },
    calendar: {
      summary: (total: number, finished: number) => `${plural(total, "publication")} cette semaine, ${finished ? `${count.format(finished)} terminée${finished > 1 ? "s" : ""}` : "aucune terminée"}.`,
      loading: "Chargement du calendrier…",
      waiting: (n: number) => `${plural(n, "contenu")} de cette semaine ${n === 1 ? "n'est" : "ne sont"} pas affiché${n === 1 ? "" : "s"} tant que vous ne ${n === 1 ? "le" : "les"} validez pas dans la page Validation.`,
      range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
      day: (date: LocalDate) => {
        const d = utc(date);
        return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
      },
      today: "aujourd'hui",
      previous: "Semaine précédente",
      next: "Semaine suivante",
      thisWeek: "Aujourd'hui",
      emptyTitle: "Rien cette semaine",
      emptyBody: "Utilisez les flèches pour changer de semaine.",
      noTime: "Sans heure",
      status: { late: "en retard", due: "à publier", done: "partagée", skipped: "ignorée", scheduled: "programmée", stale: "à changer" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
    },
    approval: {
      summary: (total: number, pending: number, revision: number) => {
        const parts = [plural(total, "contenu")];
        if (pending) parts.push(`${count.format(pending)} ${TALLY_WORDS.pending()}`);
        if (revision) parts.push(`${count.format(revision)} ${TALLY_WORDS.revision()}`);
        return `${parts.join(", ")}.`;
      },
      loading: "Chargement des semaines…",
      // «Cette semaine · 9-15 novembre», «Semaine prochaine · 16-22 novembre», then «23-29 novembre»; another year adds it.
      week: (start: LocalDate, offset: number, today: LocalDate) => {
        const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
        return offset === 0 ? `Cette semaine · ${range}` : offset === 1 ? `Semaine prochaine · ${range}` : range;
      },
      // Zeros are left out.
      tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${count.format(t[k])} ${TALLY_WORDS[k](t[k])}`).join(", "),
      mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${count.format(m[k])} ${MIX_WORDS[k](m[k])}`).join(", "),
      rights: RIGHTS_NAMES,
      risk: "Risque",
      repeat: "Répété",
      status: STATUS,
      emptyTitle: "Rien dans les semaines à venir",
      emptyBody: "Les nouveaux contenus ajoutés au dossier apparaissent ici, en attente de votre validation.",
      // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
      move: {
        menu: "Changer de jour…",
        to: (day: LocalDate) => {
          const d = utc(day);
          return `Déplacer au ${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
        },
        // «novembre-décembre»; a grid within one month names it alone.
        months: (first: LocalDate, last: LocalDate) => {
          const [a, b] = [MONTHS[utc(first).getUTCMonth()] ?? "", MONTHS[utc(last).getUTCMonth()] ?? ""];
          return a === b ? a : `${a}-${b}`;
        },
        weekdays: ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"],
        day: (day: LocalDate, current: boolean) => (current ? `${fullDay(utc(day))}, jour actuel` : fullDay(utc(day))),
        moved: (day: LocalDate) => `Déplacé au ${fullDay(utc(day))}.`,
        // The card may not be open, so a change from outside says what to do on the list.
        failed: (code: WriteFailure) =>
          coded(`Impossible de déplacer le contenu. ${code === "decision-changed" || code === "package-changed" ? "Il a changé hors de cette fenêtre. La liste est à jour, déplacez-le de nouveau." : decisionWhy(code)}`, code),
        undo: "Annuler",
      },
      card: {
        // «dim. 22 nov. · X et Instagram».
        eyebrow: (day: LocalDate, networks: readonly Network[]) => {
          // Three names would not fit the panel's top line, and the card's sections name them.
          const d = utc(day);
          return `${shortDay(d)} · ${networks.length > 2 ? `${networks.length} plateformes` : andList(networks.map((n) => NETWORK_NAMES[n]))}`;
        },
        meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
        works: "Images",
        // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
        work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
        page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
        credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
        // «Source à renseigner», «Année et source à renseigner».
        missing: (fields: readonly CreditField[]) => capital(`${andList(fields.map((f) => CREDIT_FIELDS[f]))} à renseigner`),
        section: sectionName,
        post: postName,
        reply: replyName,
        title: "Titre",
        // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
        pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "Fichier" : carousel(p, files) ? "Pages" : "Fichiers"),
        preview: "Aperçu approximatif",
        previewHint: (p: Preview) => {
          const may = "le recadrage réel peut différer.";
          switch (p.kind) {
            case "profile":
              return `La première page est recadrée en 3:4 dans la grille du profil, et les publications épinglées passent devant ; ${may}`;
            case "row":
              return "Threads aligne les pages sur une ligne et on fait défiler sur le côté pour voir la suite ; la taille réelle peut différer.";
            case "grid": {
              const name = NETWORK_NAMES[p.network];
              if (p.count === 1) return `${name} affiche une image à peu près dans sa forme d'origine ; ${may}`;
              if (p.network === "facebook") {
                if (p.count === 2) return `Facebook place les deux images côte à côte ; ${may}`;
                if (p.count < 5) return `Facebook affiche la première image au-dessus ${p.count === 3 ? "des deux autres" : "des trois autres"} ; ${may}`;
                return p.count === 5
                  ? `Facebook affiche les cinq images, deux au-dessus de trois ; ${may}`
                  : `Facebook affiche les cinq premières images, deux au-dessus de trois, et met +${p.more ?? 0} sur la cinquième ; ${may}`;
              }
              if (p.count === 2) return `${name} place les deux images côte à côte et les recadre ; ${may}`;
              return p.count === 3
                ? `${name} affiche la première image à gauche et les deux autres empilées à droite, recadrées ; ${may}`
                : `${name} dispose les quatre images en grille 2×2 et les recadre ; ${may}`;
            }
          }
        },
        pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : plural(files.length, carousel(p, files) ? "page" : "fichier")),
        odd: (pages: readonly number[]) =>
          pages.length === 1
            ? `La page ${pages[0]} a\u00a0une forme différente. Instagram impose à\u00a0chaque page l'orientation que vous choisissez, elle sera donc recadrée.`
            : `Les pages ${andList(pages.map(String))} ont une forme différente. Instagram impose à\u00a0chaque page l'orientation que vous choisissez, elles seront donc recadrées.`,
        // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
        crop: {
          button: (n: number) => `Recadrer la page ${n}`,
          cropped: (pages: readonly number[]) =>
            pages.length === 1 ? `La\u00a0page ${pages[0]} est recadrée à\u00a0la\u00a0forme de\u00a0la\u00a0première.` : `Les pages ${andList(pages.map(String))} sont recadrées à\u00a0la\u00a0forme de\u00a0la\u00a0première.`,
          title: (n: number) => `Recadrer la page ${n}`,
          body: "Instagram affiche chaque page dans la\u00a0forme de\u00a0la\u00a0première. Faites glisser le\u00a0cadre ou\u00a0ses coins, ou\u00a0utilisez les flèches, +\u00a0et\u00a0−.",
          area: "Zone de recadrage",
          save: "Enregistrer",
          remove: "Retirer le recadrage",
          cancel: "Annuler",
          failed: "Impossible d'enregistrer le recadrage.",
          unreadable: "Impossible de lire l'image.",
        },
        alts: "Texte alternatif",
        // «Couverture · Instagram», «Image 1 · X et Instagram», a work's second picture «Image 1b · X».
        alt: (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`,
        // «3 / 4 images · 113 / 280», «5 / 5 hashtags · 590 / 2 200», «11 pages · 96 caractères».
        count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
        // The counts over their limit, as `count` writes them.
        over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
        oneTopic: (tags: Limited) =>
          tags.max === 1
            ? `Seul 1 des ${count.format(tags.n)} hashtags devient un sujet sur Threads.`
            : `Seuls ${count.format(tags.max)} des ${count.format(tags.n)} hashtags deviennent un sujet sur Threads.`,
        copy: "Copier",
      },
      // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
      skip: {
        skip: (p: EntryPlatform) => `Ignorer ${sectionName(p)}`,
        undo: "Annuler",
        line: (p: EntryPlatform) => `Ce contenu ne sera pas partagé sur ${sectionName(p)}.`,
        // «Si vous validez, il ne sera partagé que sur X et Instagram.»
        only: (shared: readonly EntryPlatform[]) => `Si vous validez, il ne sera partagé que sur ${andList(shared.map(sectionName))}.`,
        failed: (p: EntryPlatform, skip: boolean) => (skip ? `Impossible d'ignorer ${sectionName(p)}.` : "Impossible d'annuler."),
      },
      // A package changed since its approval or a change request: the block on top, the marks on the works, the files and the texts.
      changed: {
        title: (since: Since) => ({ approved: "Modifié après votre validation", revision: "Modifié après votre demande de modifications", opened: "Modifié pendant que vous l'aviez ouvert" })[since],
        // «Les pages 2 et 4 ont changé pendant que cette publication était ouverte. …»; without a picture, only that it changed.
        whileOpen: (names: readonly TargetPlace[], more: boolean) =>
          names.length === 0
            ? "Modifié pendant que vous l'aviez ouvert"
            : `${placeNames(names)} ${names.length === 1 ? "a" : "ont"} changé pendant que cette publication était ouverte.${more ? " D'autres parties ont changé aussi." : ""}`,
        // «Le producteur a modifié 1 image, 2 textes et d'autres détails.»; without the manifest before, only that it changed.
        body: ({ since, summary }: CardChanges) => {
          const parts = summary
            ? [
                ...(summary.pictures ? [plural(summary.pictures, "image")] : []),
                ...(summary.videos ? [plural(summary.videos, "vidéo")] : []),
                ...(summary.texts ? [plural(summary.texts, "texte")] : []),
                ...(summary.other ? ["d'autres détails"] : []),
              ]
            : [];
          const what = parts.length > 0 ? `Le producteur a modifié ${andList(parts)}.` : "Le producteur a modifié le contenu.";
          return { approved: `${what} Il ne sera pas partagé tant que vous ne l'aurez pas validé de nouveau.`, revision: what, opened: `${what} Relisez-le avant de décider.` }[since];
        },
        file: "Fichier modifié",
        // «Éléments modifiés : Couverture et Page de note 2.»
        pages: (names: readonly AltName[]) => `Éléments modifiés : ${andList(names.map(fileName))}.`,
        before: (since: Since) => ({ approved: "La version que vous avez validée", revision: "La version à modifier", opened: "La version que vous avez ouverte" })[since],
      },
      // «Historique des décisions» at the card's end, newest first.
      history: {
        title: "Historique des décisions",
        line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "Vous avez annulé la décision" : DECIDED[kind]),
        // «aujourd'hui à 14:20 · version 2»; an undo has only its time.
        meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · version ${version}`),
        // A note whose part is no longer on the card, as when the producer removed a picture.
        gone: "Un élément qui n'est plus sur la fiche",
        note: (place: string, body: string) => `${place} : ${body}`,
      },
      // A post's images shown large in place of the approval list.
      // What a page of the post shows, for the designer to change.
      page: {
        text: "Texte",
        number: "Chiffre clé",
        credit: "Crédit photo",
        kind: "Type de page",
        photo: "Photo",
        zoom: "Taille de la photo",
        dragHint: "Faites glisser la photo sur la page pour la déplacer.",
        photoArea: "Position de la photo. Les flèches déplacent la photo, plus et moins changent sa taille.",
        pick: "Choisir une photo…",
        pickOther: "Choisir une autre photo…",
        larger: (px: number) => `Choisissez\u00a0une\u00a0photo d'au moins ${count.format(px)}\u00a0px de large.`,
        photoInvalid: "Postbell ne peut pas utiliser ce fichier. Choisissez une photo PNG, JPG ou WebP de 40\u00a0Mo maximum.",
        revert: "Annuler les modifications",
        restore: "Rétablir les modifications",
        corrected: "Modifiée",
        // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
        write: (whole: string) => `Écrivez le texte de la page. Pour la laisser sans texte, choisissez le type de page «\u00a0${whole}\u00a0».`,
        missing: { text: "Cette page a besoin d'un texte.", number: "Cette page a besoin d'un chiffre clé.", photo: "Ce type de page a besoin d'une photo." } satisfies Record<Missing, string>,
        trouble: {
          font: "La police de ces pages n'est pas sur cet ordinateur, elles ne peuvent donc pas être modifiées ici.",
          photo: "La photo ne s'ouvre pas. Choisissez-en une autre.",
          logo: "Le logo de ces pages ne s'ouvre pas, elles ne peuvent donc pas être modifiées ici.",
        } satisfies Record<Trouble, string>,
        // Why no decision can be taken yet.
        // The pages that wait for their text; a decision can be taken once they have it.
        textless: (pages: readonly number[]) => `Il manque le texte ${pages.length === 1 ? "de la page" : "des pages"} ${andList(pages.map(String))}.`,
        unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `La page ${n} n'a pas de chiffre clé.`, photo: `La page ${n} n'a pas de photo.`, font: `La page ${n} ne peut pas être dessinée sur cet ordinateur.`, logo: `La page ${n} ne peut pas être dessinée sur cet ordinateur.` })[why],
        lost: (pages: readonly number[]) => `${pageNames(pages)} ${pages.length === 1 ? "a" : "ont"} changé hors de cette fenêtre, vos modifications sur ${pages.length === 1 ? "cette page" : "ces pages"} n'ont donc pas été gardées.`,
        lostText: (n: number) => `Ce que vous aviez écrit sur la page ${n} avant qu'elle ne\u00a0change hors de cette fenêtre`,
      },
      large: {
        pages: "Pages",
        open: (name: string) => `${name}, afficher en grand`,
        // Under the post's title while one image shows, with the name its notes carry.
        of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Page ${p.name.n} sur ${total}` : `${name} · ${n} sur ${total}`),
        // The mark of an image with notes, in its button's name and tooltip.
        notes: (n: number) => plural(n, "note"),
        backToList: "Retour à la liste de validation",
        backToAll: (drawn: boolean) => (drawn ? "Retour à toutes les pages" : "Retour à toutes les images"),
        check: (c: PageCheck): string => {
          switch (c.code) {
            case "overflow":
              return { text: "Le texte ne tient pas sur la page.", number: "Le grand chiffre ne tient pas sur la page.", credit: "Le crédit photo ne tient pas sur la page." }[c.part];
            case "contrast":
              return { text: "Le texte est difficile à lire sur ce fond.", number: "Le grand chiffre est difficile à lire sur ce fond.", credit: "Le crédit photo est difficile à lire sur ce fond." }[c.part];
            case "credit":
              return "La photo n'a pas de crédit.";
            case "cut":
              return `Le sujet principal est coupé à ${c.value}\u00a0%.`;
            case "covered":
              return `Le texte cache ${c.value}\u00a0% du sujet principal.`;
            case "soft":
              return `La photo est trop petite pour cette page. Agrandie\u00a0${count.format(c.value)}\u00a0fois, elle peut paraître floue.`;
            case "small-photo":
              return "La photo occupe peu de place sur cette page.";
          }
        },
      },
      // A note tied to a part of the card, written with the next decision.
      notes: {
        target: "Note sur",
        // The card's own names, the platform first: «Image 2», «X · Réponse 1», «Alt · Couverture · Instagram».
        place: (p: TargetPlace): string => {
          switch (p.kind) {
            case "content":
              return "Tout le contenu";
            case "work":
              return `${ALT_ROLES.work} ${p.n}`;
            case "file":
              return fileName(p.name);
            case "title":
              return `${sectionName(p.platform)} · Titre`;
            case "text":
              return `${sectionName(p.platform)} · ${postName(p.platform)}`;
            case "reply":
              return `${sectionName(p.platform)} · ${replyName(p.platform, p.reply)}`;
            case "alt":
              return `Alt · ${fileName(p.name)} · ${postedOn(p.networks, p.others)}`;
          }
        },
        field: "Note",
        placeholder: "Note (facultatif)",
        add: "Ajouter une note",
        pending: (n: number, pages: readonly number[]) => {
          const parts = [...(n > 0 ? [plural(n, "note")] : []), ...(pages.length > 0 ? [`${pages.length === 1 ? "votre modification de la page" : "vos modifications des pages"} ${andList(pages.map(String))}`] : [])];
          return `${capital(parts.join(" et "))} ${n + pages.length === 1 ? "sera enregistrée" : "seront enregistrées"} avec votre décision.`;
        },
        // The way out: a decision takes no more notes once it is given.
        full: `Vous avez atteint la limite de ${NOTE_LIMITS.count} notes. Supprimez-en une pour en ajouter une autre.`,
        label: "Votre note",
        remove: "Supprimer",
      },
      showWeek: "Afficher",
      hideWeek: "Masquer",
      decision: {
        approve: "Valider",
        // A package changed since its approval.
        reapprove: "Valider de nouveau",
        // Why Valider stays closed: the credit check (`contracts/README.md`).
        blocked: (gap: CreditGap) => {
          if (gap.kind === "no-works") return "Ce contenu ne liste aucune œuvre à créditer. Vous\u00a0pourrez valider quand le producteur en\u00a0aura ajouté.";
          const [one] = gap.works;
          if (gap.works.length === 1 && one) return `Image ${one.n} : ${andList(one.fields.map((f) => CREDIT_FIELDS[f]))} à renseigner. Vous pourrez valider une fois cela fait.`;
          return `Images ${andList(gap.works.map((w) => String(w.n)))} : crédits à renseigner. Vous pourrez valider une fois cela fait.`;
        },
        revise: "À modifier",
        hold: "Plus tard",
        undo: "Annuler la décision",
        retry: "Réessayer",
        cancel: "Annuler",
        busy: { approved: "Validation", revision: "Enregistrement", held: "Enregistrement", undo: "Annulation" },
        // While the files' fingerprint is taken.
        reading: (done: number, total: number) => `Lecture des fichiers : ${count.format(done)} / ${count.format(total)}`,
        decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => `${DECIDED[state]} ${decidedOn(at, today)}.`,
        failed: {
          approved: "Impossible d'enregistrer la validation.",
          revision: "Impossible d'enregistrer la décision.",
          held: "Impossible d'enregistrer la décision.",
          undo: "Impossible d'annuler la décision.",
        },
        why: decisionWhy,
        newer: "La décision de ce contenu a été prise dans une version plus récente de Postbell, elle ne peut donc pas être modifiée ici.",
      },
    },
    board: {
      general: "Général",
      pick: "Tableau",
      addCard: "Ajouter une carte",
      addFrame: "Ajouter un cadre",
      addImage: "Ajouter une image",
      flip: "Retourner",
      imageLabel: "Image",
      imageFailed: (name: string) => `Impossible d'ajouter ${name}\u00a0: uniquement PNG, JPEG, WebP ou GIF jusqu'à 40\u00a0Mo et 150\u00a0mégapixels.`,
      dropLink: "Postbell ne télécharge pas les images\u00a0: enregistrez-la d'abord, ou copiez-la et collez-la ici avec Ctrl+V.",
      dismiss: "Fermer",
      aiWon: "Une app d'IA a modifié ce tableau au même moment\u00a0: votre dernière modification n'a pas été gardée. Ctrl+Z la rétablit.",
      request: "Demander une publication",
      unrequest: "Annuler la demande",
      requested: "Demandée",
      inApproval: "En validation",
      inApprovalLabel: "Ouvrir la publication dans Validation",
      requestCopied: "Demande copiée. Collez-la dans votre app d'IA.",
      requestFailed: "La demande n'a pas pu être copiée. Réessayez.",
      requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
        `Créez une publication dans Postbell à partir ${kind === "card" ? "de la carte" : "du cadre"} «\u00a0${name}\u00a0» du tableau ${label}. Lisez le tableau avec read_board {"board": "${board}"}, puis écrivez la publication avec create_post pour ${board === "general" ? "la marque qui convient (list_brands)" : `la marque "${board}"`}, avec "from_board": {"board": "${board}", "item": "${item}"}.`,
      zoomIn: "Zoom avant",
      zoomOut: "Zoom arrière",
      fit: "Ajuster",
      rename: "Renommer",
      edit: "Modifier",
      duplicate: "Dupliquer",
      zoomToSelection: "Zoomer sur la sélection",
      remove: "Supprimer",
      selectAll: "Tout sélectionner",
      copy: "Copier",
      cut: "Couper",
      paste: "Coller",
      color: "Couleur",
      colors: { none: "Sans couleur", red: "Rouge", yellow: "Jaune", green: "Vert", purple: "Violet" },
      align: "Aligner",
      alignLeft: "À gauche",
      alignCenter: "Centrer horizontalement",
      alignRight: "À droite",
      alignTop: "En haut",
      alignMiddle: "Centrer verticalement",
      alignBottom: "En bas",
      distributeX: "Répartir horizontalement",
      distributeY: "Répartir verticalement",
      front: "Mettre au premier plan",
      back: "Mettre à l’arrière-plan",
      moveTo: "Déplacer vers un tableau",
      copyTo: "Copier vers un tableau",
      sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("fr-FR")} ${n === 1 ? "élément" : "éléments"} ${moved ? (n === 1 ? "déplacé" : "déplacés") : n === 1 ? "copié" : "copiés"} vers ${board}.`,
      sendFailed: "Impossible d’écrire les éléments dans l’autre tableau ; rien n’a changé ici.",
      find: "Rechercher dans le tableau",
      findPlaceholder: "Rechercher",
      findCount: (at: number, total: number) => (total === 0 ? "Aucun résultat" : `${at}/${total}`),
      cardPlaceholder: "Écrire une idée",
      framePlaceholder: "Groupe sans nom",
      frameHint: "Faites glisser pour déplacer · Double-clic ou Entrée pour renommer",
      ai: "IA",
      aiLabel: "Ajoutée par une app d'IA",
      cardLabel: "Carte d'idée",
      frameLabel: "Groupe",
      emptyTitle: "Des idées pour les prochaines publications",
      emptyBody: "Ajoutez des cartes et\u00a0des images, regroupez-les dans des cadres, ou\u00a0demandez à\u00a0une app d'IA\u00a0de\u00a0remplir ce\u00a0tableau. Rien\u00a0sur un\u00a0tableau n'est partagé.",
      hint: "Faites glisser avec Espace ou le bouton du milieu pour vous déplacer · Ctrl + molette zoome · Ctrl+Z annule · Déposez ou collez des images",
      loading: "Ouverture du tableau…",
      failed: "Impossible d'ouvrir ce tableau.",
      saveFailed: "Impossible d'enregistrer le tableau.",
      removeFailed: (code: string) => coded("Impossible de supprimer le tableau de la marque.", code),
      retry: "Réessayer",
    },
    history: {
      summary: (total: number, skipped: number) => (skipped ? `${plural(total, "publication")}, ${count.format(skipped)} ignorée${skipped > 1 ? "s" : ""}.` : `${plural(total, "publication")}.`),
      loading: "Chargement de l'historique…",
      emptyTitle: "Pas encore d'historique",
      emptyBody: "Les publications que vous partagez ou ignorez apparaissent ici.",
      filterLabel: "Statut",
      exportCsv: "Exporter en CSV",
      // Columns of the CSV file; «;» where Excel expects it for this language.
      csv: { header: ["Jour", "Heure", "Statut", "Format", "Marque", "Titre", "Lien de la publication", "Marqué le"], shared: "Partagé", skipped: "Ignoré", scheduled: "Programmé", separator: ";", file: (day: LocalDate) => `postbell-historique-${day}.csv` },
      searchLabel: "Rechercher",
      searchPlaceholder: "Rechercher un titre, une marque ou une plateforme",
      noResults: (q: string) => `Aucune publication ne correspond à « ${q} ».`,
      filters: { all: "Tous les statuts", done: "Partagées", skipped: "Ignorées" } satisfies Record<HistoryFilter, string>,
      noMatch: { all: "", done: "Rien n'a encore été partagé.", skipped: "Rien n'a encore été ignoré." } satisfies Record<HistoryFilter, string>,
      // «Aujourd'hui», «Hier · Mardi 10 novembre», else «Lundi 9 novembre».
      day: (day: LocalDate, today: LocalDate) => {
        const diff = daysFrom(today, day);
        const full = capital(fullDay(utc(day)));
        return diff === 0 ? "Aujourd'hui" : diff === -1 ? `Hier · ${full}` : full;
      },
      marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => `Marquée comme ${status === "skipped" ? "ignorée" : status === "scheduled" ? "programmée" : "partagée"} le ${monthDay(new Date(at))} à ${clock(timeOf(at))}`,
      gone: "Absent",
      undone: "Annulé.",
      post: "Publication",
      postLabel: (title: string, format: string) => `Ouvrir la publication « ${title} » (${format})`,
      menuLabel: (title: string, format: string) => `Plus d'options pour « ${title} » (${format})`,
      openPost: "Ouvrir la publication",
      noRepost: `Marquer « Ne pas republier »`,
      clearMark: "Retirer la marque",
      tag: "Ne pas republier",
      repostMarked: `Marquée « Ne pas republier ».`,
      repostCleared: "Marque retirée.",
      openFailed: "Impossible d'ouvrir la publication.",
      more: (hidden: number) => `Afficher les plus anciennes (${plural(hidden, "entrée")})`,
    },
    home: {
      emptyBody: "Ouvrez le calendrier d'une marque pour voir la semaine.",
      problems: (items: readonly NamedProblem[]) => {
        return `${items.map(([n, p]) => `${n} : ${problemText(p)}`).join(". ")}.`;
      },
      // One line per package, or per brand whose folder cannot be read; none when the summary already says it all.
      problemsDetail: (items: readonly NamedProblem[]): string[] => {
        const lines = items.flatMap(([n, p]) => (p.kind === "rejected" ? p.packages.map((x) => `${n} · ${x.dir} : ${rejectionText(x.why)}`) : [`${n} : ${problemText(p)}`]));
        return items.length === 1 && items[0]?.[1].kind !== "rejected" ? [] : lines;
      },
    },
    notify: {
      due: (handle: string, platform: Platform) => `C'est l'heure de publier : ${handle} · ${FORMATS[platform]}`,
      late: (minutes: number, handle: string, platform: Platform) => `${delay(minutes)} de retard : ${handle} · ${FORMATS[platform]}`,
      format: (platform: Platform) => FORMATS[platform],
      open: "Ouvrir",
      openHome: "Ouvrir l'accueil",
      snooze: "Reporter de 15 min",
      many: "C'est l'heure de {n} publications",
      digest: (n: number) => (n === 1 ? "Aujourd'hui, 1 publication" : `Aujourd'hui, ${n} publications`),
    },
    tray: {
      labels: {
        open: "Ouvrir Postbell",
        quit: "Quitter",
        tooltip: "Postbell",
        hiddenTitle: "Postbell s'exécute en arrière-plan",
        hiddenBody: "Vous recevrez toujours les notifications. Pour quitter, faites un clic droit sur l'icône Postbell dans la zone de notification et choisissez Quitter.",
      },
      // The tray menu's first line: late posts and the next one today.
      status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
        const parts = [late ? `${count.format(late)} en retard` : "", next ? `Ensuite : ${next.time}, ${next.format}` : ""].filter(Boolean);
        return parts.length ? parts.join(" · ") : "Plus rien à partager aujourd'hui";
      },
    },
    session: {
      start: "Programmer la semaine",
      eyebrow: (n: number, total: number, s: Share) => `${n} sur ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
      when: (p: PlannedAt) => (p.kind === "at" ? `${capitalize(fullDay(utc(dateOf(p.at))))}, ${clock(timeOf(p.at))}` : `${capitalize(fullDay(utc(p.date)))}, sans heure`),
      shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${shortDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${shortDay(utc(p.date))}`),
      later: "Plus tard",
      endTitle: "Semaine programmée",
      endBody: (n: number) => (n === 0 ? "Plus rien à programmer cette semaine." : n === 1 ? "1 publication attend sur sa plateforme." : `${n} publications attendent sur leurs plateformes.`),
      // Posts of the week no platform takes ahead of time.
      left: "À partager à la main",
      exit: "Revenir à Postbell",
    },
    share: {
      eyebrow: (s: Share) =>
        [
          ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "sans compte"]),
          s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : "sans heure",
        ].join(" · "),
      late: (minutes: number) => `${delay(minutes)} de retard`,
      noTime: "Sans heure",
      done: (t: TimeOfDay) => `Partagée · ${clock(t)}`,
      skipped: (t: TimeOfDay) => `Ignorée · ${clock(t)}`,
      noTimeNotice: (platform: Platform) => `Aucun horaire de\u00a0publication défini pour ${FORMATS[platform]}.`,
      addTime: "Définir un horaire",
      fileLine: (file: ContentFile, size: number | null) => {
        const name = file.path.slice(file.path.lastIndexOf("/") + 1);
        if (size === null) return `${name} · introuvable`;
        const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} × ${file.height}`;
        return [name, shape, fileSize(size)].join(" · ");
      },
      steps: {
        prepare: (n: number) => `${n} · Préparer`,
        post: (n: number, post: number) => `${n} · Publication ${post}`,
        reply: (n: number, reply: number) => `${n} · Réponse ${reply}`,
        share: (n: number) => `${n} · Partager`,
        mark: (n: number) => `${n} · Marquer`,
      },
      // Threads takes every post in one window; X and Bluesky take each reply under the one before.
      threadHint: (post: number, posts: number) =>
        post < posts
          ? `Ajoutez-la sous la publication ${post - 1}, dans la même fenêtre.`
          : `Ajoutez-la sous la publication ${post - 1}, puis ${posts === 2 ? "partagez les deux" : posts === 3 ? "partagez les trois" : "partagez-les toutes"} d'un coup.`,
      replyHint: (reply: number) => (reply === 1 ? "Publiez-la en réponse à la publication." : `Publiez-la en réponse à la réponse ${reply - 1}.`),
      copy: "Copier la légende",
      reveal: "Afficher dans le dossier",
      revealMany: "Afficher dans le dossier",
      copyFiles: (n: number) => (n === 1 ? "Copier le fichier" : "Copier les fichiers"),
      dragOut: (n: number) => (n === 1 ? "Faites-le glisser dans le navigateur" : "Faites-les glisser ensemble dans le navigateur"),
      dragHint: (n: number) => (n === 1 ? "Vous pouvez aussi faire glisser le fichier dans le navigateur." : "Vous pouvez aussi faire glisser les fichiers ensemble dans le navigateur."),
      // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
      cropped: "Recadrée comme la première page",
      item: fileLabel,
      copyAlt: "Copier",
      missingFiles: missingLabels,
      openPage: (name: string) => `Ouvrir la Page ${name}`,
      opensIn: (p: NamedProfile) => (p.name === null ? "Le profil de navigateur de ce compte est introuvable." : `S'ouvre dans ${profileText(p)}.`),
      open: (handle: string, platform: Platform) => `Ouvrir ${NETWORK_NAMES[networkOf(platform)]}\u00a0en tant que ${handle}`,
      accountCheck: (handle: string, platform: Platform) => `Vérifiez que vous êtes connecté à ${NETWORK_NAMES[networkOf(platform)]}\u00a0en tant que ${handle}.`,
      checks: {
        failed: failedCheck,
        passed: (measures: readonly Measure[]) => `${capital(andList(measures.map((m) => MEASURES[m])))} :\u00a0dans\u00a0les limites.`,
        aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (application mobile uniquement)" : ""),
        page: (name: string) => `Publiez en tant que ${name}, pas avec votre profil.`,
        pageSwitches: (aiLabel: boolean) =>
          aiLabel ? "Activez « AI label », et désactivez « Share to story » et « Boost »." : "Désactivez « AI label », « Share to story » et « Boost ».",
        noCrosspost: (platform: Platform) =>
          platform === "threads" ? "Ne la partagez pas aussi sur Instagram ou Facebook." : "Désactivez « Share to Facebook » et « Share to Threads ».",
        linkPreview: "Supprimez l'aperçu du lien.",
        uploaded: (video: boolean) => (video ? "Attendez que le fichier soit envoyé." : "Attendez que toutes les images soient envoyées."),
        language: (l: Language, replies: boolean) => `Réglez la langue de la publication${replies ? " et de chaque réponse" : ""} sur ${LANGUAGE_NAMES[l]}.`,
      },
      addAccount: (platform: Platform) => `Ajouter ${anAccount(networkOf(platform))}`,
      noAccount: (platform: Platform) => `Cette marque n'a pas de compte ${NETWORK_NAMES[networkOf(platform)]}.`,
      fileWait: "Choisissez d'abord le fichier.",
      mediaNeeded: (platform: Platform) => `${NETWORK_NAMES[networkOf(platform)]} demande une image ou une vidéo. Cette publication n'en a pas.`,
      missingNotice: "Le fichier a été déplacé ou supprimé.",
      restore: "Choisir le fichier…",
      mark: "Marquer comme partagée",
      link: "Lien de la publication (facultatif)",
      linkProblem: (platform: Platform, problem: LinkProblem) =>
        `${problem === "other-site" ? `Ce lien ne vient pas de ${NETWORK_NAMES[networkOf(platform)]}.` : problem === "too-long" ? "Ce lien est trop long." : "Ce n'est pas un lien https."} Vous pouvez le laisser vide.`,
      returned: (platform: Platform) => `Vous revenez de ${NETWORK_NAMES[networkOf(platform)]}. L'avez-vous partagée ?`,
      shared: "Oui, partagée",
      notYet: "Pas encore",
      undo: "Annuler",
      skip: "Ignorer cette publication",
      skipNote: "Annulable ensuite.",
      markScheduled: "Marquer comme programmée",
      scheduledIt: "Programmée",
      // A post scheduled on its platform and moved or changed in Postbell since.
      moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `${NETWORK_NAMES[networkOf(p)]} la\u00a0publiera le\u00a0${planned(there)}.\nIci, elle est maintenant prévue le\u00a0${planned(here)}.`,
      edited: (p: Platform) => `La publication a changé après sa\u00a0programmation.\n${NETWORK_NAMES[networkOf(p)]} publiera l'ancienne version.`,
      changedThere: "Changée là-bas aussi",
    },
    post: {
      new: "Nouvelle publication",
      newOn: (day: LocalDate) => `Nouvelle publication le ${fullDay(utc(day))}`,
      eyebrowNew: "Nouvelle publication",
      eyebrowEdit: "Modifier la publication",
      title: "Écrivez votre publication",
      files: "Images ou vidéo",
      drop: "Déposez des images ou une vidéo ici, ou collez une image copiée avec Ctrl+V.",
      pick: "Choisir des fichiers",
      addMore: "Ajouter",
      dropNew: "Déposez pour créer une publication",
      dropDay: (day: LocalDate) => `Déposez pour créer une publication le ${fullDay(utc(day))}`,
      dropHere: "Déposez pour ajouter à la publication",
      reading: "Lecture des fichiers…",
      refused: (names: readonly string[]) => `Impossible d'ajouter ${names.join(", ")}. Utilisez une image PNG, JPEG, WebP ou GIF, ou une vidéo MP4, MOV ou WebM.`,
      full: "Une publication contient 20 fichiers au maximum. Les autres n'ont pas été ajoutés.",
      file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} sur ${of}. Déplacez-le avec les flèches gauche et droite.`),
      removeFile: (name: string) => `Retirer ${name}`,
      filesFixed: "Les comptes de cette publication utilisent des fichiers différents\u00a0: ils ne peuvent pas être modifiés ici.",
      pagesFixed: "Postbell a dessiné ces images, vous ne pouvez donc pas ajouter de fichiers ici.",
      openPages: "Modifier les pages",
      toPages: "Créer des pages",
      toPagesHint: "Chaque photo devient une\u00a0page dans le\u00a0style de\u00a0la\u00a0marque. À\u00a0l'étape suivante, vous écrivez le\u00a0texte de\u00a0chaque page.",
      unmade: (why: Unmade) => {
        switch (why.code) {
          case "font":
            return "Impossible de\u00a0créer les\u00a0pages. La\u00a0police choisie pour les\u00a0pages de\u00a0la\u00a0marque n'est pas\u00a0sur\u00a0cet\u00a0ordinateur. Choisissez-en\u00a0une\u00a0autre dans les\u00a0paramètres de\u00a0la\u00a0marque.";
          case "logo":
            return "Impossible de\u00a0créer les\u00a0pages. Le\u00a0logo de\u00a0la\u00a0marque ne\u00a0s'ouvre pas. Choisissez-le\u00a0à\u00a0nouveau dans les\u00a0paramètres de\u00a0la\u00a0marque.";
          case "photo":
            return `Impossible de\u00a0créer les\u00a0pages. Le\u00a0fichier ${why.name} ne\u00a0s'ouvre pas\u00a0ou\u00a0est\u00a0trop volumineux. Retirez-le\u00a0ou\u00a0ajoutez une\u00a0photo de\u00a040\u00a0Mo maximum.`;
          case "failed":
            return "Impossible de\u00a0créer les\u00a0pages. Réessayez.";
        }
      },
      pagesMade: (n: number) => (n === 1 ? "1 page créée. Écrivez son texte, puis validez la publication." : `${n} pages créées. Écrivez leurs textes, puis validez la publication.`),
      // Why Undo did nothing: another new post was started, or the post was decided.
      notUndone: (why: "started" | "decided") => ({ started: "Rien n'a été annulé. Vous avez commencé une autre publication.", decided: "Rien n'a été annulé. Vous avez déjà pris une décision sur cette publication." })[why],
      text: "Texte",
      // The choice of whose text the field holds: every account's, or one's own.
      whose: "Texte de",
      everyone: "Pour tous les comptes",
      only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n]}\u00a0: texte propre` : `${NETWORK_NAMES[n]} seulement`),
      sameText: "Utiliser le texte commun",
      insert: (name: string) => `+ ${name}`,
      accounts: "Comptes",
      account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n]} · aucun compte ajouté` : `${NETWORK_NAMES[n]} · ${handle}`),
      needs: (what: "media" | "video") => (what === "media" ? "Image ou vidéo requise" : "Vidéo requise"),
      count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
      youtubeTitle: "Titre YouTube",
      day: "Jour",
      dayName: (day: LocalDate, today: LocalDate) => {
        const name = capitalize(fullDay(utc(day)));
        const diff = daysFrom(today, day);
        return diff === 0 ? `Aujourd'hui · ${name}` : diff === 1 ? `Demain · ${name}` : name;
      },
      dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [capitalize(fullDay(utc(day))), ...(day === today ? ["aujourd'hui"] : []), ...(busy ? ["a une publication"] : [])].join(", "),
      dayHint: "Chaque compte publie à sa propre heure.",
      month: (day: LocalDate) => capitalize(`${MONTHS[utc(day).getUTCMonth()]} ${day.slice(0, 4)}`),
      previousMonth: "Mois précédent",
      nextMonth: "Mois suivant",
      ai: "L'image ou la vidéo a été créée avec l'IA",
      toCalendar: "Ajouter au calendrier",
      toApproval: "Laisser à valider",
      save: "Enregistrer",
      cancel: "Annuler",
      saving: "Enregistrement de la publication…",
      reopen: "Ouvrir la nouvelle version",
      problem: (p: DraftProblem) => {
        switch (p.field) {
          case "networks":
            return "Choisissez au moins un compte.";
          case "title":
            return "Écrivez le titre demandé par YouTube.";
          case "text":
            if (p.code === "empty") return "Écrivez un texte ou ajoutez un fichier.";
            return p.network === null ? "Le texte est trop long. Le maximum est de 5\u00a0000 caractères." : `Le texte pour ${NETWORK_NAMES[p.network]} est trop long. Le maximum est de 5\u00a0000 caractères.`;
        }
      },
      failed: (code: WriteFailure) => coded(`Impossible d'enregistrer la publication. ${postWhy(code)}`, code),
      notApproved: (code: WriteFailure) => coded("La publication est enregistrée, mais pas encore dans le calendrier. Validez-la sur la page Validation.", code),
      added: (day: LocalDate) => `Publication ajoutée au ${fullDay(utc(day))}.`,
      waiting: "Enregistrée. La publication attend sur la page Validation.",
      saved: "Publication enregistrée.",
      dropped: "Vos modifications ont été abandonnées.",
      // The name of a post with no words in it, such as an image named with symbols only.
      untitled: "Publication sans titre",
      noAccountsTitle: "Ajoutez d'abord un compte",
      noAccountsBody: "Les publications partent des comptes de la marque.",
      edit: "Modifier",
      remove: "Retirer",
      removeTitle: (title: string) => `Retirer «\u00a0${title}\u00a0»\u00a0?`,
      removeBody: "La publication et ses fichiers vont dans la Corbeille. Vous\u00a0pouvez les restaurer depuis celle-ci.",
      removeConfirm: "Mettre à la Corbeille",
      removed: "Publication mise à la Corbeille.",
      removeFailed: (code: PortErrorCode) => coded(`Impossible de retirer la publication. ${postWhy(code)}`, code),
    },
    toast: {
      launchOffer: "Les rappels n'arrivent que si Postbell est ouvert.",
      launchOfferAction: "Ouvrir avec Windows",
      launchOn: "Postbell s'ouvrira au démarrage de Windows.",
      copied: "Légende copiée.",
      altCopied: "Texte alternatif copié.",
      copyFailed: "Impossible de copier la légende.",
      altCopyFailed: "Impossible de copier le texte alternatif.",
      done: "Marquée comme partagée.",
      skipped: "Publication ignorée.",
      scheduled: "Marquée comme programmée.",
      updatedThere: "Les deux correspondent maintenant.",
      skippedMany: (n: number) => `${plural(n, "publication ignorée", "publications ignorées")}.`,
      fileMissing: "Fichier introuvable.",
      fileChanged: "Le fichier a changé, le contenu est relu. Une publication validée retourne dans Validation.",
      revealFailed: "Impossible d'ouvrir l'Explorateur de fichiers.",
      openFailed: "Impossible d'ouvrir le navigateur.",
      profileMissing: "Le profil de navigateur du compte est introuvable. Choisissez-le à nouveau.",
      textDropped: (n: Network) => `La légende est trop longue pour être remplie automatiquement sur ${NETWORK_NAMES[n]}. Copiez-la et collez-la vous-même.`,
      restored: "Fichier copié dans le dossier du paquet.",
      present: "Le fichier est déjà en place.",
      fileType: (ext: string) => `Mauvais type de fichier. Choisissez un fichier se terminant par ${ext}.`,
      restoreFailed: "Impossible de copier le fichier.",
      filesCopied: "Copié. Collez avec Ctrl+V.",
      filesNotCopied: "Impossible de copier les fichiers.",
      dragFailed: "Impossible de faire glisser les fichiers. Essayez de les copier.",
      undo: "Annuler",
    },
    formats: FORMATS,
    shortFormats: SHORT_FORMATS,
    // Sticker names: not shown; used by screen readers and the picker tooltip.
    stickerNames: {
      camera: "Appareil photo",
      night: "Lune",
      crown: "Couronne",
      guitar: "Guitare",
      "movie-clapper": "Clap",
      "paint-brush": "Pinceau",
      balloon: "Ballon",
      anchor: "Ancre",
      tv: "Télé",
      flashlight: "Lampe torche",
      frame: "Cadre",
      rocket: "Fusée",
      fire: "Feu",
      trophy: "Trophée",
      bot: "Robot",
      plane: "Avion",
      "coffee-cup-1": "Café",
      "hot-air-balloon": "Montgolfière",
      pizza: "Pizza",
      "ice-cream": "Glace",
      cake: "Gâteau",
      sunny: "Soleil",
      snowflake: "Flocon",
      thunderstorm: "Orage",
    } satisfies Record<StickerName, string>,
    setup: {
      welcome: "Installer Postbell",
      version: (v: string) => `Version ${v}`,
      desktop: "Créer un raccourci sur le Bureau",
      install: "Installer",
      installing: "Installation…",
      updateTitle: (from: string) => (from ? `Postbell ${from} est installé` : "Une ancienne version de Postbell est installée"),
      updateLine: (to: string) => `Elle sera mise à jour vers ${to}. Vos marques, comptes et\u00a0données restent inchangés.`,
      update: "Mettre à jour",
      updating: "Mise à jour…",
      sameTitle: (v: string) => `Postbell ${v} est déjà installé`,
      reinstall: "Réinstaller",
      newerTitle: "Une version plus récente de Postbell est installée",
      newerLine: (installed: string, file: string) => `La version installée est ${installed}. Cet installateur est en version ${file}.`,
      installed: "Postbell est installé",
      updated: "Postbell a été mis à jour",
      open: "Ouvrir Postbell",
      close: "Fermer",
      confirmTitle: "Désinstaller Postbell ?",
      confirmLine: "Les fichiers de vos dossiers de marque ne seront pas supprimés.",
      removeData: "Supprimer aussi les marques, comptes et données",
      removeDataWarning: "Les mots de passe sont aussi supprimés ; c'est irréversible.",
      remove: "Désinstaller",
      removing: "Désinstallation…",
      cancel: "Annuler",
      removed: "Postbell a été désinstallé",
      removedLine: (dataRemoved: boolean) =>
        dataRemoved ? "Vos marques, comptes et données ont aussi été supprimés." : "Vos marques, comptes et données ont été conservés. Vous les retrouverez si vous réinstallez Postbell.",
      retry: "Réessayer",
      forceClose: "Le fermer pour moi",
      progress: "Progression",
      tag: { install: "Installation impossible", update: "Mise à jour impossible", uninstall: "Désinstallation impossible", open: "Ouverture impossible" },
      stateCode: "SETUP_STATE_INVALID",
      stateTitle: "L'installation n'a pas démarré",
      error: (uninstall: boolean, code: string) => {
        const [title, fix] =
          SETUP_ERRORS[code] ??
          (uninstall
            ? ["La désinstallation n'est pas terminée", "Réessayez."]
            : ["L'installation n'est pas terminée", "Réessayez. Si le problème persiste, téléchargez une nouvelle copie de l'installateur."]);
        return { title, line: coded(fix, code) };
      },
      stateLine: (code: string) => coded("Téléchargez une nouvelle copie de l'installateur.", code),
    },
    placeholder: {
      body: "Cette page n'est pas encore prête.",
    },
    dev: {
      app: "Application",
      language: "Langue",
      store: "Fichier de données",
      state: "Données",
      contents: "Contenus",
      backup: "Copie des données illisibles",
      outside: "Lectures hors du dossier",
      preview: "Aperçu",
      previewOutside: "Aperçus hors du dossier",
      languageLine: (language: string, windows: readonly string[]) => `${language} · Windows : ${windows.join(", ")}`,
      stateLine: (state: string, records: number) => `${state}, ${plural(records, "enregistrement")}`,
      contentsLine: (contents: number, rejected: number, ms: number) => `${plural(contents, "paquet")}, ${count.format(rejected)} rejeté${rejected > 1 ? "s" : ""}, ${ms} ms`,
    },
  } as const;
}

export const fr = french();

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "dossier introuvable" : p.kind === "unreadable" ? "dossier illisible" : plural(p.packages.length, "paquet non chargé", "paquets non chargés"));

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "les infos du paquet ne sont pas du JSON valide";
    case "unknown-version":
      return "les infos du paquet ont une version que Postbell ne connaît pas";
    case "invalid-shape":
      return `les infos du paquet ont un problème à ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "impossible de lire les infos du paquet";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "le paquet nécessite une version plus récente de Postbell";
    case "brand-mismatch":
      return `conçu pour une autre marque (ID ${r.brand})`;
    case "duplicate-id":
      return `un autre paquet a le même ID de contenu (${r.id})`;
  }
}
