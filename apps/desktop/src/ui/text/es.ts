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

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const SHORT_DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const SHORT_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// «a las 14:20», but «a la 01:20».
const atTime = (t: TimeOfDay) => `${t >= 60 && t < 120 ? "a la" : "a las"} ${formatTime(t)}`;

// «jueves, 12 de noviembre»; a day in a sentence keeps the lowercase weekday, a title takes `capitalize`.
const clock = formatTime;
// «12 de noviembre».
const monthDay = (d: Date) => `${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`;
// «24 nov».
const shortMonthDay = (d: Date) => `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
// «jueves, 12 de noviembre».
const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]}, ${monthDay(d)}`;
// «dom, 22 nov».
const shortDay = (d: Date) => `${SHORT_DAYS[d.getUTCDay()]}, ${shortMonthDay(d)}`;
// «3 de noviembre de 2025».
const withYear = (date: string, year: number | string) => `${date} de ${year}`;

// «mañana», else «el jueves, 12 de noviembre».
const dayAfter = (day: LocalDate, today: LocalDate) => (daysFrom(today, day) === 1 ? "mañana" : `el ${fullDay(utc(day))}`);
// «a partir de mañana», else «a partir del jueves, 12 de noviembre».

// The day of a content's next post, short for its narrow cell: «Hoy» for today, «Ayer», «Mañana», the weekday within the
// next week, else «24 nov».
function dayWord(day: LocalDate, today: LocalDate): string {
  const diff = daysFrom(today, day);
  const d = utc(day);
  if (diff === 0) return "Hoy";
  if (diff === -1) return "Ayer";
  if (diff === 1) return "Mañana";
  return diff > 1 && diff < 7 ? capitalize(DAYS[d.getUTCDay()] ?? "") : shortMonthDay(d);
}

// «9-15 de noviembre de 2026», «30 de noviembre-6 de diciembre de 2026»; `year` false leaves the year out, but a range
// across two years names both.
function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
  const [a, b] = [utc(first), utc(last)];
  const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
  if (ay !== by) return `${withYear(monthDay(a), ay)}-${withYear(monthDay(b), by)}`;
  const range = a.getUTCMonth() !== b.getUTCMonth() ? `${monthDay(a)}-${monthDay(b)}` : `${a.getUTCDate()}-${monthDay(b)}`;
  return year ? withYear(range, by) : range;
}

// When a decision was given: «hoy a las 14:20», «ayer a las 21:40», else «5 de diciembre a las 21:40»; another year adds it.
function decidedAt(at: LocalMs, today: LocalDate): string {
  const day = dateOf(at);
  const diff = daysFrom(day, today);
  const date = diff === 0 ? "hoy" : diff === 1 ? "ayer" : day.slice(0, 4) === today.slice(0, 4) ? monthDay(new Date(at)) : withYear(monthDay(new Date(at)), day.slice(0, 4));
  return `${date} ${atTime(timeOf(at))}`;
}
// The same in a sentence: a date takes «el».
const decidedOn = (at: LocalMs, today: LocalDate) => {
  const when = decidedAt(at, today);
  return when.startsWith("hoy") || when.startsWith("ayer") ? when : `el ${when}`;
};

// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "No se puede escribir en la carpeta de la marca. Comprueba que no sea de solo lectura y que ningún otro programa tenga abiertos los archivos de la publicación.";
    case "post-disk-full":
      return "El disco está lleno. Libera espacio e inténtalo de nuevo.";
    case "post-changed":
      return "Cambió fuera de este formulario mientras lo tenías abierto. Copia el texto que quieras conservar y abre la nueva versión.";
    case "file-missing":
      return "Un archivo que añadiste se movió o cambió. Quítalo y añádelo otra vez.";
    default:
      return "Inténtalo de nuevo.";
  }
}

const count = new Intl.NumberFormat("es");
// «1 publicación», «1204 publicaciones».
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;
const POSTS = (n: number) => plural(n, "publicación", "publicaciones");
const ITEMS = (n: number) => plural(n, "contenido");
const PACKAGES = (n: number) => plural(n, "paquete");
const ACCOUNTS = (n: number) => plural(n, "cuenta");
const CODES = (n: number) => plural(n, "código");
// «atrasada», «atrasadas».
const late = (n: number) => (n === 1 ? "atrasada" : "atrasadas");

const NO_TIME = "--:--";
const TAGS = { due: "Toca ahora", skipped: "Omitida", fileMissing: "Falta el archivo", scheduled: "Programada", stale: "Cambiar allí" } as const;

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} ${d === 1 ? "día" : "días"}`;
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
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (no encontrado)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", facebook: "Facebook", bluesky: "Bluesky", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "inglés", tr: "turco" } satisfies Record<Language, string>;
// A plan inside a sentence.
const planned = (p: PlannedAt) => (p.kind === "at" ? `${monthDay(new Date(p.at))}, ${clock(timeOf(p.at))}` : `${monthDay(utc(p.date))}, sin hora`).replaceAll(" ", "\u00a0");
const FILE_LABELS = { image: "Imagen", page: "Página", video: "Video", "video-cover": "Portada del video" } satisfies Record<FileLabel["kind"], string>;
const FILE_LABELS_PLURAL = { image: "Imágenes", page: "Páginas", video: "Videos", "video-cover": "Portadas del video" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Imagen 3 se movió…», «Imágenes 2 y 3 se movieron…», «Video y Portada del video se movieron…».
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  if (rest.length === 0) return `${fileLabel(first)} se movió o se eliminó.`;
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS_PLURAL[first.kind]} ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))} se movieron o se eliminaron.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "Ninguno", app: "App de autenticación", sms: "SMS", email: "Correo", key: "Llave de seguridad" };

// «X», «X y TikTok», «X, TikTok e Instagram»: «y» becomes «e» before a word that starts with i.
const andList = (parts: readonly string[]) => {
  const last = parts.at(-1) ?? "";
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(", ")} ${/^(i(?![aeou])|hi(?![aeou]))/i.test(last) ? "e" : "y"} ${last}`;
};
// «X ni Instagram», «X, Threads ni Instagram».
const norList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ni ${parts.at(-1)}`);

const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) =>
  andList([
    "Esta cuenta",
    ...(hasTimes ? ["sus horarios de publicación"] : []),
    ...(secret ? [secret === "password" ? "su contraseña en la bóveda" : "sus códigos de respaldo en la bóveda"] : []),
  ]);

// What an account on the network is called: on Facebook it is a Page. Both nouns are feminine («una cuenta», «una Página»).
const ACCOUNT_NAMES = { ...NETWORK_NAMES, facebook: "Página de Facebook" } satisfies Record<Network, string>;
const accountNoun = (n: Network) => (n === "facebook" ? ACCOUNT_NAMES[n] : `cuenta de ${NETWORK_NAMES[n]}`);
const anAccount = (n: Network) => `una ${accountNoun(n)}`;
const accountLabel = (n: Network, language: Language | null) => (language ? `${ACCOUNT_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]);

// A card section's name: the format's short name, and YouTube for a long video.
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Imagen",
  cover: "Portada",
  note: "Página de notas",
  main: "Imagen principal",
  detail: "Detalle",
  card: "Tarjeta",
  thumbnail: "Portada del video",
  video: "Video",
  page: "Página",
} satisfies Record<AltName["role"], string>;

// «Portada», «Página de notas 2», «Video 2», a work's second picture «Imagen 1b».
const fileName = (name: AltName) => `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «La página 2», «Las páginas 2 y 4».
const pageNames = (pages: readonly number[]) => `${pages.length === 1 ? "La página" : "Las páginas"} ${andList(pages.map(String))}`;
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// A Threads thread is written in one window as «Publicación 1», «Publicación 2»; X and Bluesky take a post and its replies.
const postName = (p: EntryPlatform) => (p === "threads" ? "Post 1" : p === "x" || p === "bluesky" ? "Post" : "Descripción");
const replyName = (p: EntryPlatform, i: number) => (p === "threads" ? `Post ${i + 2}` : `Respuesta ${i + 1}`);

// The networks a file is posted on: by name, as «todas las plataformas» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n]);
  if (others.length === 0) return networks.length > 2 ? "todas las plataformas" : andList(names(networks));
  return others.length < networks.length ? `sin ${norList(names(others))}` : names(networks).join(" + ");
};

// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const of = (c: { n: number; max: number | null; quiet?: boolean }, one: string, many: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [plural(c.n, one, many), false] : [`${count.format(c.n)} / ${count.format(c.max)} ${many}`, c.n > c.max];
  return [
    ...(f.pages
      ? [[!f.pages.images ? plural(f.pages.n, "archivo") : f.pages.n === 1 ? plural(f.pages.n, "imagen", "imágenes") : plural(f.pages.n, "página"), false] as const]
      : []),
    ...(f.photos ? [of(f.photos, "imagen", "imágenes")] : []),
    ...(f.hashtags ? [of(f.hashtags, "hashtag", "hashtags")] : []),
    f.length.max === null ? ([plural(f.length.n, "carácter", "caracteres"), false] as const) : ([`${count.format(f.length.n)} / ${count.format(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const RIGHTS_NAMES = { "public-domain": "Público", own: "Obra propia", recent: "Obra reciente" } satisfies Record<Rights, string>;
const CREDIT_FIELDS = { maker: "autor", title: "título", year: "año", source: "fuente" } satisfies Record<CreditField, string>;
// «1 obra propia», «2 obras recientes»; public domain takes no plural.
const MIX_WORDS = { "public-domain": () => "dominio público", own: (n: number) => (n === 1 ? "obra propia" : "obras propias"), recent: (n: number) => (n === 1 ? "obra reciente" : "obras recientes") } satisfies Record<Rights, (n: number) => string>;
const TALLY_WORDS = {
  approved: (n: number) => (n === 1 ? "aprobado" : "aprobados"),
  pending: (n: number) => (n === 1 ? "pendiente de aprobación" : "pendientes de aprobación"),
  revision: () => "con cambios solicitados",
  held: () => "en espera",
} satisfies Record<Standing, (n: number) => string>;
const STATUS = {
  approved: "Aprobado",
  pending: "Pendiente",
  changed: "Modificado",
  unchecked: "No se pudo leer",
  revision: "Cambios solicitados",
  held: "En espera",
} satisfies Record<Review["kind"], string>;

const DECIDED = { approved: "Lo aprobaste", revision: "Pediste cambios", held: "Lo pusiste en espera" } as const;
const WRITE_FAILED = "No se puede escribir en la\u00a0carpeta de contenido. Comprueba que su unidad esté conectada y que la\u00a0carpeta no sea de solo lectura.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "No se puede escribir en el archivo de decisión de la carpeta del contenido. Comprueba que ningún otro programa lo tenga abierto y que el archivo y la carpeta no sean de solo lectura.";
    case "decision-disk-full":
      return "El disco está lleno. Libera espacio e inténtalo de nuevo.";
    case "decision-changed":
      return "La decisión de este contenido se cambió desde fuera de esta ventana mientras lo tenías abierto. La tarjeta ya está actualizada, así que revísala de nuevo.";
    case "package-changed":
      return "El contenido cambió mientras lo tenías abierto. La tarjeta ya está actualizada, así que revísala de nuevo.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "Los archivos suman más de 8 GB y Postbell no puede comprobarlos. Sustitúyelos por otros más pequeños.";
    case "credit-missing":
      return "Faltan algunos datos de crédito, así que el contenido aún no se puede aprobar.";
    case "decision-nothing-to-undo":
      return "No hay ninguna decisión que deshacer.";
    case "decision-invalid":
      return "No se pudo preparar tu decisión para guardarla.";
    case "folder-read":
      return "No se pudieron leer los archivos del contenido. Si otro programa los tiene abiertos, ciérralo.";
    case "decision-rows":
    case "decision-size":
      return "El historial de decisiones de este contenido está lleno, así que no se pueden guardar más decisiones.";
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
    return `${v < 10 ? count.format(Math.round(v * 10) / 10) : Math.round(v)} ${unit}`;
  }
  return plural(bytes, "byte");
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

const MEASURES = { text: "texto", hashtags: "hashtags", duration: "duración", ratio: "relación de aspecto", "short-side": "resolución", size: "tamaño" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "el resto se corta",
  "one-topic": "solo uno se convierte en tema",
  "extra-hidden": "el resto no se muestra",
  "all-ignored": "ninguno cuenta",
  "not-short": "no contará como Short",
  refused: "no se subirá",
  "may-refuse": "puede que no se suba",
} satisfies Record<Effect, string>;
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : m === "short-side" ? `${v}p` : count.format(v));

// «Hashtags 7 / 5: el resto no se muestra.» The bound is the end the value is past; a ratio shows its whole range, «3:1 (permitido de 1:2 a 1,91:1)».
function failedCheck(f: Failed): string {
  const label = capitalize(MEASURES[f.measure]);
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)}: un video horizontal no contará como Short.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  if (f.measure === "ratio" && f.min !== undefined && f.max !== undefined) return `${label} ${fmt(f.value)} (permitido de ${ratio(f.min)} a ${ratio(f.max)}): ${EFFECTS[f.effect]}.`;
  const bound = f.min !== undefined && f.value < f.min ? `mínimo ${fmt(f.min)}` : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound}: ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its name on the platform.
const AI_CONTROLS = {
  setting: (name: string) => `Activa el ajuste "${name}"`,
  question: (name: string) => `Responde "Sí" a "${name}"`,
  toggle: (name: string) => `Activa "${name}"`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["Postbell sigue abierto", "Cierra Postbell e inténtalo de nuevo."],
  SETUP_WRITE_FAILED: ["No se pudieron escribir los archivos", "Comprueba que el disco tenga espacio libre e inténtalo de nuevo."],
  SETUP_DATA_MOVE_FAILED: ["No se pudieron mover los datos de Postbell", "Cierra las ventanas que tengan la carpeta abierta e inténtalo de nuevo."],
  SETUP_SHORTCUT_FAILED: ["No se pudo crear el acceso directo", "Inténtalo de nuevo. Si sigue pasando, reinicia el equipo."],
  SETUP_REGISTRY_FAILED: ["No se pudo escribir en el registro de Windows", "Inténtalo de nuevo. Si sigue pasando, reinicia el equipo."],
  SETUP_OPEN_FAILED: ["Postbell no se abrió", "Abre Postbell desde el menú Inicio."],
  UNINSTALL_DIR_LOCKED: ["No se pudo borrar la carpeta de instalación", "Cierra las ventanas que tengan la carpeta abierta e inténtalo de nuevo."],
  UNINSTALL_DATA_LOCKED: ["No se pudieron borrar los datos de Postbell", "Cierra las ventanas que tengan la carpeta abierta e inténtalo de nuevo."],
  UNINSTALL_VAULT_FAILED: ["No se pudieron borrar las contraseñas guardadas", "Inténtalo de nuevo."],
  UNINSTALL_SHORTCUT_FAILED: ["No se pudo borrar el acceso directo", "Inténtalo de nuevo."],
  UNINSTALL_REGISTRY_FAILED: ["No se pudo quitar Postbell del registro de Windows", "Inténtalo de nuevo."],
};

// Spanish (neutral, for Spain and Latin America): informal «tú», 24-hour clock, day before month.
function spanish() {
  return {
    locale: "es",
    // A time of day as this language writes it, and whether its time field reads AM and PM.
    time: clock,
    meridiem: false,
    codeLine: (code: string) => `Código de error: ${code.toLowerCase().replaceAll("_", "-")}`,
    loading: "Cargando",
    sharesLoading: "Cargando publicaciones…",
    version: (v: string) => `Versión ${v}`,
    appInfoError: (code: string) => coded("No se pudo leer la versión. Cierra la app y ábrela de nuevo.", code),
    delay,
    lateBadge: (n: number) => `${n} ${late(n)}`,
    pendingBadge: (n: number) => count.format(n),
    todaySummary: (total: number, lateCount: number, unscheduled = 0) => {
      const parts = [POSTS(total)];
      if (lateCount) parts.push(`${count.format(lateCount)} ${late(lateCount)}`);
      if (unscheduled) parts.push(`${count.format(unscheduled)} sin hora`);
      return `${parts.join(", ")}.`;
    },
    page: {
      home: "Inicio",
      today: "Hoy",
      contents: "Contenidos",
      calendar: "Calendario",
      approval: "Aprobación",
      goApproval: (n?: number) => (n === undefined ? "Ir a Aprobación" : `Ir a Aprobación (${count.format(n)})`),
      accounts: "Cuentas",
      history: "Historial",
      settings: "Ajustes",
      brandNew: "Agregar marca",
      brandSettings: "Ajustes de la marca",
      help: "Ayuda",
      board: "Tablero",
    },
    nav: {
      label: "Navegación",
      // The narrow menu shows no count beside a name, so its tooltip says it.
      lateTip: (name: string, n: number) => `${name} · ${n} ${late(n)}`,
      collapse: "Contraer",
      expand: "Expandir",
      resize: "Ancho del menú",
      groupAdd: (group: string) => `Agregar una marca a ${group}`,
      groupMenu: (group: string) => `Menú del grupo ${group}`,
      brandMenu: (brand: string) => `Menú de ${brand}`,
      groupName: "Nombre del grupo",
      rename: "Renombrar",
      newGroup: "Nuevo grupo",
      removeGroup: "Eliminar grupo",
      moveToGroup: "Mover al grupo",
      ungroup: "Quitar del grupo",
      removeBrand: "Quitar marca…",
      saveError: (code: string) => coded("No se pudo guardar el cambio. Se perderá al cerrar Postbell.", code),
    },
    crumbs: "Ruta de navegación",
    window: { minimize: "Minimizar", maximize: "Maximizar", close: "Cerrar" },
    panel: { label: "Detalles", close: "Cerrar panel" },
    nowLine: (ms: LocalMs) => `${capitalize(fullDay(new Date(ms)))} · ${clock(timeOf(ms))}`,
    store: {
      errorTag: "No se pudo cargar",
      errorTitle: "No se pueden abrir tus registros de publicaciones",
      errorBody: (code: string) => coded("Postbell no pudo leer el archivo donde los guarda. Inténtalo de nuevo o reinicia la app si sigue pasando.", code),
      newerBody: coded("Una versión más reciente de\u00a0Postbell escribió estos registros. Actualiza la app y reiníciala.", "store-newer-version"),
      retry: "Reintentar",
      openSettings: "Abrir Ajustes",
      emptyTitle: "Aún no hay marcas",
      emptyBody: "Agrega una marca y elige su carpeta de contenido. Sus publicaciones aparecerán aquí.",
    },
    brandForm: {
      groupBrand: "Marca",
      name: "Nombre",
      sticker: "Sticker",
      stickerCurrent: (name: string) => `Sticker actual: ${name}`,
      stickerPick: "Elegir otro",
      stickerMenu: "Stickers",
      folder: "Carpeta de contenido",
      folderHelp: "La carpeta con el contenido listo para publicar. Sin ella no puedes crear la marca.",
      folderNone: "Ninguna elegida",
      folderPick: "Elegir carpeta…",
      folderChange: "Cambiar…",
      groupAccounts: "Cuentas",
      accountsLater: "Puedes agregar cuentas más tarde.",
      create: "Crear marca",
      cancel: "Cancelar",
      nameTaken: "Ya existe una marca con este nombre.",
      folderTaken: (brand: string) => `${brand} ya usa esta carpeta.`,
      dialogError: (code: string) => coded("No se pudo abrir el selector de carpetas. Inténtalo de nuevo.", code),
      folderHelpSettings: "La carpeta con el contenido listo para publicar.",
      groupTimes: "Horarios de publicación",
      timeRow: (handle: string, format: string) => `${handle} · ${format}`,
      timeEmpty: NO_TIME,
      timeInvalid: "Escribe una hora entre 00:00 y 23:59.",
      timesNoAccounts: "Agrega una cuenta para fijar aquí sus horarios de publicación.",
      groupRemove: "Quitar",
      remove: "Quitar marca",
      removeHelp: "Quita la marca y sus registros de Postbell. Su carpeta de contenido y sus archivos no se tocan.",
      removeOpen: "Quitar…",
    },
    // A post that names an account of another brand, on its approval card and in the share panel.
    foreign: {
      title: "Esta publicación menciona la cuenta de otra marca",
      line: (brand: string, handle: string) => `${handle} es de ${brand}.`,
    },
    // The label standing in a post's text for characters that do not show, and the line under the text.
    hidden: {
      label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "dirección del texto" : "oculto"}${n > 1 ? ` ×${n}` : ""}`,
      note: (n: number) => `${plural(n, "carácter oculto", "caracteres ocultos")} en este texto. Al copiarlo, también se ${n === 1 ? "copia" : "copian"}.`,
    },
    // A post that repeats one already shared, on its approval card and in the share panel.
    repeat: {
      same: "Ya compartiste este texto",
      similar: "Compartiste un texto muy parecido",
      line: (title: string, p: Platform, at: LocalMs) => `"${title}", ${FORMATS[p]}, ${monthDay(new Date(at))}.`,
      noRepost: `La\u00a0marcaste como "No republicar".`,
    },
    // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
    help: {
      guidesGroup: "Guías para IA",
      eyebrow: "Guía para IA",
      copyRequest: "Copiar petición",
      requestNote: "Pégala en una app de IA conectada a Postbell. La\u00a0app\u00a0lee la\u00a0guía por su cuenta.",
      connect: "Conectar una app de IA",
      request: (id: GuideId) => `Ayúdame con la guía "${id}" de Postbell. Léela con get_guide {"id": "${id}"} y acuerda las decisiones conmigo antes de crear nada.`,
      guides: {
        "brand-rules": {
          title: "Reglas para una marca",
          summary: "Tu app de IA sugiere cómo deben ser las imágenes y\u00a0los\u00a0textos de una marca, y tú decides.",
          steps: [
            { title: "La app de IA mira tus publicaciones", body: "Lee las publicaciones que aprobaste y las notas que escribiste en otras." },
            { title: "Sugiere reglas cortas", body: "Qué es la marca, sus imágenes, sus textos y qué evitar. Tú las corriges en el chat." },
            { title: "Tú las aceptas", body: "La sugerencia espera en Ajustes de la marca, en\u00a0Reglas de la marca, hasta que la aceptes." },
            { title: "Las publicaciones nuevas parten de las reglas", body: "Las apps de IA reciben las reglas antes de crear una publicación. Si ninguna imagen encaja, deben preguntarte." },
          ],
        },
        "carousel-pages": {
          title: "Páginas para un carrusel",
          summary: "Tu app de IA escribe las páginas y Postbell las convierte en imágenes con el diseño de tu marca.",
          steps: [
            { title: "Eliges un diseño una vez", body: "En Ajustes de la marca, en Diseño de páginas. Si\u00a0no\u00a0eliges ninguno, Postbell usa el diseño Foto." },
            { title: "Planificas la publicación con la app de IA", body: "El tema, el número de páginas y las fotos. Una\u00a0publicación tiene 20\u00a0páginas como máximo." },
            { title: "La app de IA escribe y revisa", body: "Envía los textos y las fotos, mira las páginas terminadas y corrige los errores." },
            { title: "La publicación llega a Aprobación", body: "Allí ves todas las páginas y puedes cambiar su texto y su foto. Tú\u00a0decides." },
          ],
        },
        "news-collector": {
          title: "Reunir noticias para una marca",
          summary: "Tu app de IA revisa fuentes y escribe borradores con lo que elige.",
          steps: [
            { title: "Lo decidís juntos", body: "El tema, el idioma, las publicaciones al día y\u00a0de\u00a05 a\u00a020\u00a0fuentes." },
            { title: "La app de IA escribe un script", body: "Se ejecuta en tu equipo. Postbell no lo ejecuta." },
            { title: "Ves la lista", body: "Las 30 mejores noticias llegan en una lista corta con sus enlaces." },
            { title: "Los borradores llegan a Aprobación", body: "La app abre antes la fuente original de cada noticia. Tú decides." },
          ],
        },
        "phone-alerts": {
          title: "Aviso de pendientes en el móvil",
          summary: "Cuando hay publicaciones por aprobar, tu móvil recibe solo el número.",
          steps: [
            { title: "Eliges una app para el móvil", body: "Una app gratuita que muestra avisos. La instalas tú." },
            { title: "La app de IA prepara un canal", body: "Su nombre es largo y aleatorio. No lo compartas: quien lo sepa puede leer los avisos." },
            { title: "La app de IA escribe un script", body: "Solo cuenta las publicaciones en espera. No\u00a0puede cambiarlas." },
            { title: "Lo pruebas una vez", body: "Si llega el aviso de prueba, eliges cuándo se\u00a0comprueba. El equipo debe estar encendido." },
          ],
        },
      },
    },
    rules: {
      group: "Reglas de la marca",
      lead: "Las apps de IA leen estas reglas antes de crear una publicación para esta marca.",
      names: { about: "Sobre la marca", pictures: "Imágenes", sources: "De dónde vienen las imágenes", writing: "Textos", avoid: "Qué evitar" },
      help: { about: "Qué es la marca y a quién le habla", pictures: "Cómo son las imágenes, por ejemplo fotos realistas con luz natural", writing: "Tono, extensión y palabras que usa la marca", avoid: "Lo que la marca nunca muestra ni dice" },
      sourcesHelp: "Si no eliges ninguna opción, las apps de IA te preguntan cada vez.",
      sourceNames: { own: "Mis archivos", web: "Internet", ai: "Hechas con IA" },
      askEachTime: "Preguntarme cada vez",
      proposal: "Una app de IA sugiere un cambio",
      now: (rule: string) => `Ahora: ${rule}`,
      removes: "Quita esta regla",
      accept: "Usar",
      decline: "No, gracias",
      accepted: "Se cambiaron las reglas de la marca.",
      declined: "Sugerencia rechazada.",
      changed: "Último cambio de una app de IA",
      undone: "Se deshizo el cambio.",
    },
    snippets: {
      group: "Textos guardados",
      add: "Agregar un texto",
      help: "Textos que usas a menudo, como una firma o hashtags.",
      addButton: "Agregar",
      edit: "Editar",
      name: "Nombre",
      namePlaceholder: "Firma",
      nameEmpty: "Escribe un nombre.",
      nameTaken: "Ya hay un texto con este nombre.",
      text: "Texto",
      textEmpty: "Escribe el texto.",
      always: "Las apps de IA terminan cada publicación con esto",
      save: "Guardar",
      cancel: "Cancelar",
      remove: "Eliminar",
      removed: (name: string) => `Se eliminó ${name}.`,
    },
    look: {
      group: "Diseño de páginas",
      start: "Estilo inicial",
      reset: "Descartar cambios",
      wasReset: "Cambios descartados.",
      replaced: "El nuevo estilo ha reemplazado tus cambios.",
      looks: { photo: "Foto", poster: "Cartel", book: "Libro" },
      size: "Tamaño de página",
      placement: "Posición de la foto",
      placementHelp: "En portadas y páginas con foto grande",
      placements: { full: "Llena la página", edge: "Hasta los bordes", framed: "Con márgenes" },
      font: "Fuente",
      fontMissing: "Esta fuente no está en este equipo. Elige otra.",
      colors: { paper: "Fondo", ink: "Texto", soft: "Crédito de la foto", strong: "Fondo de las páginas con número destacado", onStrong: "Texto de las páginas con número destacado" },
      strongEdge: "Fondo de portadas y páginas con número destacado",
      onStrongEdge: "Texto de portadas y páginas con número destacado",
      darker: "Difícil de leer sobre este fondo. Prueba un color más oscuro.",
      lighter: "Difícil de leer sobre este fondo. Prueba un color más claro.",
      swatch: (name: string) => `Elegir color: ${name}`,
      logo: "Logo en las portadas",
      logoNone: "Sin logo",
      logoPick: "Elegir archivo…",
      logoRemove: "Quitar",
      logoInvalid: "Postbell no puede usar este archivo. Elige\u00a0una imagen PNG, JPG, WebP o SVG de\u00a0hasta 5\u00a0MB.",
      logoMissing: "El archivo del logo ya no está en la carpeta de la marca. Elígelo de nuevo.",
      logoFailed: (code: string) => coded("No se ha podido guardar el logo en la carpeta de la marca. Comprueba que la carpeta no sea de solo lectura.", code),
      preview: "Vista previa con páginas de ejemplo",
      kinds: { cover: "Portada", photo: "Foto grande", "text-photo": "Texto y foto", number: "Número destacado", "whole-photo": "Foto completa", text: "Solo texto" },
    },
    removeBrand: {
      title: (brand: string) => `¿Quitar ${brand}?`,
      body: (accounts: number) =>
        `${accounts > 0 ? `La marca, ${accounts === 1 ? "su cuenta" : `sus ${ACCOUNTS(accounts)}`} con sus contraseñas guardadas, su Historial y su Tablero` : "La marca, su Historial y su Tablero"} se eliminarán de Postbell de forma permanente. La carpeta de contenido y los archivos de la marca no se tocarán.`,
      confirm: "Quitar marca",
      cancel: "Cancelar",
    },
    accounts: {
      summary: (total: number, missing: number) =>
        missing === 0 ? `${ACCOUNTS(total)}.` : missing === total ? `${ACCOUNTS(total)} por agregar.` : `${ACCOUNTS(total)}, ${count.format(missing)} por agregar.`,
      loading: "Cargando cuentas…",
      head: { network: "Plataforma", handle: "Usuario", email: "Correo", passwordLabel: "Contraseña", twoStep: "2 pasos" },
      network: (n: Network) => ACCOUNT_NAMES[n],
      language: (l: Language) => capitalize(LANGUAGE_NAMES[l]),
      // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
      label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]),
      none: "–",
      // Table cell: whether the account has 2-step verification; empty when the user has not said.
      twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "No" : "Sí"),
      twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
      twoStepUnset: "Sin definir",
      passwordHidden: "••••••••",
      via: (n: "instagram" | "facebook") => `Vía ${NETWORK_NAMES[n]}`,
      viaProfile: "Vía tu perfil de Facebook",
      openPage: "Abrir la Página",
      pageHint: "La Página no tiene contraseña propia. Inicia sesión con tu\u00a0perfil de Facebook y luego cambia a la Página.",
      unreadable: "Ilegible",
      codesStored: (n: number) => `${CODES(n)} en la bóveda`,
      vaultError: (code: string) => coded("No se puede abrir la bóveda de contraseñas. Aún puedes ver tus cuentas, pero no\u00a0sus contraseñas.", code),
      retry: "Reintentar",
      stepPassword: "1 · Obtén la contraseña",
      stepOpen: "2 · Abre la plataforma",
      open: "Abrir plataforma",
      copy: "Copiar contraseña",
      show: "Mostrar contraseña",
      hide: "Ocultar contraseña",
      openNetwork: (n: Network) => `Abrir ${NETWORK_NAMES[n]}`,
      revealNote: "La contraseña se vuelve a ocultar a los 30 segundos. Una\u00a0contraseña copiada también se borra del portapapeles.",
      vaultErrorNote: "Para copiar la contraseña hace falta la bóveda. Aún puedes abrir la plataforma sin ella.",
      copied: "Contraseña copiada. Se borrará del portapapeles en 30 segundos.",
      copyFailed: (code: string) => coded("No se pudo copiar la contraseña.", code),
      revealFailed: (code: string) => coded("No se pudo leer la contraseña.", code),
      openFailed: (code: string) => coded("No se pudo abrir la plataforma.", code),
      add: "Nueva cuenta",
      emptyTitle: "Agrega tu primera cuenta",
      emptyBody: "Cada publicación aparece en la cuenta a la que pertenece.",
      eyebrowNew: "Agregar cuenta",
      eyebrowEdit: "Editar cuenta",
      eyebrowView: "Cuenta",
      detail: { language: "Idioma", pageLink: "Enlace", opensIn: "Navegador", email: "Correo", passwordLabel: "Clave", twoStep: "2 pasos", codes: "Códigos", recoveryEmail: "Alterno", note: "Nota" },
      editDetails: "Editar datos",
      openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
      newTitle: (n: Network, language: Language | null) => (n === "facebook" ? `Agregar ${accountLabel(n, language)}` : `Agregar cuenta de ${accountLabel(n, language)}`),
      // `name`: the handle, or a Page's name.
      editTitle: (name: string, n: Network) => `${name} · ${ACCOUNT_NAMES[n]}`,
      fieldNetwork: "Plataforma",
      fieldHandle: "Usuario",
      fieldPageName: "Nombre de la Página",
      fieldPageLink: "Enlace de la Página",
      pageLinkEmpty: "Escribe el enlace de la Página. Es la dirección que ves al abrirla.",
      pageNote: "Una Página no tiene contraseña propia: la abres desde tu\u00a0perfil de Facebook.",
      fieldLanguage: "Idioma del contenido",
      fieldOpensIn: "Navegador",
      defaultBrowser: "Navegador predeterminado",
      // «Brave, Initech»; `name` is null when the browser no longer has the profile.
      profile: (p: NamedProfile) => profileText(p),
      fieldEmail: "Correo",
      fieldPassword: "Contraseña",
      fieldCodes: "Códigos de respaldo",
      passwordKeep: "Escribe una nueva para cambiarla",
      codesKeep: (n: number) => `${CODES(n)} en la bóveda. Escribe otros para reemplazarlos.`,
      codesPlaceholder: "Un código por línea",
      vaultNote: "La contraseña y los códigos se quedan en la bóveda de\u00a0este equipo.",
      vaultWriteFailed: (code: string) => coded("No se pudo guardar la contraseña en la bóveda, así que la cuenta no se guardó.", code),
      vaultTooLarge: "La contraseña y los códigos no caben en la bóveda. Quita algunos códigos.",
      vaultRemoveFailed: (code: string) => coded("Se quitó la cuenta, pero no se pudo borrar su contraseña de la bóveda.", code),
      fieldTwoStep: "Verificación en 2 pasos",
      fieldRecoveryEmail: "Correo de recuperación",
      fieldNote: "Nota",
      optional: (label: string) => `${label} (opcional)`,
      handleEmpty: "Escribe el usuario. Es el nombre con el que verás esta cuenta.",
      handleTaken: "Esta cuenta ya está agregada.",
      languageTaken: (n: Network, by: string) => `${by} ya es tu ${accountNoun(n)} para este idioma. Solo puedes agregar una ${accountNoun(n)} por idioma.`,
      save: "Guardar cuenta",
      saveEdit: "Guardar",
      cancel: "Cancelar",
      removeOpen: "Quitar cuenta…",
      added: (handle: string) => `${handle} agregada.`,
      removed: (handle: string) => `${handle} quitada.`,
    },
    removeAccount: {
      title: (handle: string, n: Network) => `¿Quitar ${handle} · ${ACCOUNT_NAMES[n]}?`,
      body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) =>
        `${removedParts(hasTimes, secret)} ${hasTimes || secret ? "se eliminarán" : "se eliminará"} de Postbell de forma permanente. No cambia nada en ${NETWORK_NAMES[n]}.`,
      confirm: "Quitar cuenta",
      cancel: "Cancelar",
    },
    // Settings › Notifications and App.
    settings: {
      notifyGroup: "Notificaciones",
      notifyOnTime: "Avisarme cuando sea hora de publicar",
      reminder: "Recordarme las publicaciones atrasadas",
      reminderNote: "Postbell te avisa cuando una publicación lleva este retraso.",
      reminderOption: (min: ReminderInterval) => `Después de ${delay(min)}`,
      morning: "Enviar un resumen por la mañana",
      morningNote: "Una notificación con las publicaciones del día.",
      morningTime: "Hora del resumen de la mañana",
      appGroup: "App",
      language: "Idioma",
      languageSystem: "Igual que Windows",
      startScreen: "Página de inicio",
      startScreenOption: { home: "Inicio", last: "Donde lo dejaste" } satisfies Record<StartScreen, string>,
      closeToTray: "Minimizar a la bandeja al cerrar",
      closeToTrayNote: "Las notificaciones siguen llegando.",
      shortcuts: "Atajos de teclado",
      shortcutsNote: "En el panel de compartir, Ctrl+C copia el texto, Ctrl+O abre la página para compartir y Ctrl+Enter marca la publicación como compartida. En el historial, Ctrl+F busca.",
      aiGroup: "Prepara publicaciones con IA",
      aiTerminalNote: "Ejecútalo una vez en una terminal. Luego pide una publicación. Aparece en Aprobación.",
      aiDesktopNote: "En Settings > Developer > Edit Config, pégalo dentro de \"mcpServers\" y reinicia Claude.",
      aiCopyCommand: "Copiar comando",
      aiCopyConfig: "Copiar ajuste",
      aiAnywhere: "Permitir que las apps de IA usen archivos y carpetas de todo el equipo",
      aiAnywhereNote: "Una app de IA podría copiar tus archivos a cualquier carpeta, también a las compartidas.",
      aiRules: "Permitir que las apps de IA guarden las reglas de marca que aceptes en el chat",
      aiRulesNote: "Postbell no puede ver tu chat, así que confía en lo que dice la app de IA. Puedes deshacer el último cambio en los ajustes de la marca.",
      launchAtLogin: "Abrir al iniciar Windows",
      launchAtLoginNote: "Se abre en segundo plano.",
      launchAtLoginFailed: (code: string) => coded("No se pudo guardar el ajuste de inicio. Puedes activar Postbell en Configuración de Windows > Aplicaciones > Inicio.", code),
      launchAtLoginBlocked: "Postbell está desactivado en las apps de inicio de Windows. Actívalo en Configuración > Aplicaciones > Inicio.",
      removeAll: "Borrar todos los datos",
      removeAllNote: "Al desinstalar Postbell desde Windows, las contraseñas guardadas se conservan. Bórralas antes desde aquí.",
      removeAllOpen: "Borrar todo…",
      removeAllButton: "Borrar todo",
      removeAllTitle: "¿Borrar todos los datos?",
      removeAllBody: "Se\u00a0borrarán de este equipo las marcas, las cuentas, las contraseñas guardadas y el Historial, y Postbell se\u00a0cerrará. Las carpetas de contenido no\u00a0se\u00a0tocan. Esta acción no\u00a0se\u00a0puede deshacer.",
      removeAllFailed: (code: string) => coded("No se pudieron borrar todos los datos.", code),
      recovery: "No se pudieron leer tus registros, así que el resto de Ajustes está desactivado. Si exportaste tus registros antes, importa ese archivo para reactivarlo.",
      dataGroup: "Datos",
      data: "Marcas, cuentas, horarios de publicación e Historial",
      dataNote: "Las contraseñas no se incluyen. Para ellas, haz una copia de la bóveda. El archivo se guarda sin cifrar.",
      export: "Exportar…",
      import: "Importar…",
      exported: (name: string) => `Datos guardados: ${name}`,
      exportFailed: (code: string) => coded("No se pudo guardar el archivo.", code),
      importFailed: (code: string) => coded("No se pudo abrir el archivo.", code),
      importNotData: "Este archivo no contiene datos de Postbell. Elige un archivo que hayas guardado con Exportar.",
      importNewer: "Este archivo es de una versión más reciente de\u00a0Postbell. Actualiza Postbell primero.",
      importTitle: "¿Importar datos?",
      importBody: "Tus marcas, cuentas, horarios de publicación, Historial y\u00a0ajustes se reemplazarán por los del archivo. Las\u00a0contraseñas y la copia de la bóveda no cambian.",
      importConfirm: "Importar",
      importCancel: "Cancelar",
      imported: "Datos importados.",
      on: "Activado",
      off: "Desactivado",
    },
    // Settings › Password vault and its two dialogs.
    backup: {
      group: "Bóveda de contraseñas",
      row: "Bóveda",
      rowNote: "Las contraseñas se quedan solo en este equipo.",
      // «Última copia: 3 de noviembre»; another year adds it.
      last: (at: LocalMs, today: LocalDate) => {
        const day = dateOf(at);
        const date = monthDay(utc(day));
        return `Última copia: ${day.slice(0, 4) === today.slice(0, 4) ? date : withYear(date, day.slice(0, 4))}`;
      },
      never: "Aún sin copia",
      save: "Hacer copia…",
      restore: "Restaurar copia…",
      saveTitle: "Copia de seguridad de la bóveda",
      saveBody: "Si olvidas la frase de contraseña, no podrás abrir la copia. Postbell no la guarda.",
      passphrase: "Frase de contraseña de la copia",
      passphraseHint: "Mínimo 12 caracteres.",
      passphraseAgain: "Repite la frase de contraseña",
      mismatch: "Las frases de contraseña no coinciden.",
      empty: "La bóveda no tiene contraseñas para copiar.",
      saveButton: "Guardar copia…",
      saved: (n: number) => `Se copiaron las contraseñas de ${ACCOUNTS(n)}.`,
      saveFailed: (code: string) => coded("No se pudo guardar la copia.", code),
      restoreTitle: "Restaurar copia",
      restoreBody: "En las cuentas que estén en ambos lados, las contraseñas de la copia reemplazarán a las de este equipo.",
      file: "Archivo de la copia",
      pick: "Elegir…",
      restoreButton: "Restaurar",
      unreadable: "No se pudo abrir la copia. La frase de contraseña es incorrecta o\u00a0el\u00a0archivo está dañado. No cambió nada en la bóveda.",
      restored: (n: number, skipped: number) =>
        `Se restauraron las contraseñas de ${ACCOUNTS(n)}.${skipped > 0 ? ` ${ACCOUNTS(skipped)} de la copia ${skipped === 1 ? "no está" : "no están"} en este equipo.` : ""}`,
      restoreFailed: (code: string) => coded("No se pudo restaurar la copia. No cambió nada en la bóveda.", code),
      restorePartial: "No se\u00a0pudo restaurar la\u00a0copia y es\u00a0posible que algunas cuentas ya\u00a0tengan las contraseñas de la\u00a0copia. Revísalas\u00a0en\u00a0la\u00a0página Cuentas.",
      pickFailed: (code: string) => coded("No se pudo abrir el selector de archivos.", code),
      cancel: "Cancelar",
      reminder: (kind: "new-account" | "changed-password") =>
        kind === "new-account"
          ? "La contraseña de la cuenta nueva no está en la copia. Se perderá si cambias de equipo."
          : "Esta contraseña cambió desde tu última copia, así que la copia no la tiene. Se perderá si cambias de equipo.",
      later: "Más tarde",
    },
    notice: { details: "Detalles", hideDetails: "Ocultar detalles" },
    folder: {
      tag: "No se pudo cargar",
      missingTitle: "No se puede acceder a la carpeta de contenido",
      missingBody: "Puede que la carpeta se haya movido o que su unidad no esté conectada.",
      unreadableTitle: "No se puede leer la carpeta de contenido",
      unreadableBody: (code: string) => coded("Revisa los permisos de Windows de la carpeta o elige otra.", code),
      retry: "Reintentar",
      settings: "Abrir ajustes de la marca",
      emptyTitle: "Esperando contenido",
      emptyBody: "El contenido que apruebes aparece aquí.",
      rejected: (n: number) => `${PACKAGES(n)} sin cargar.`,
      rejectedHelp: "Corrige o reemplaza estos paquetes en la carpeta de la marca y elige Reintentar.",
      rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
    },
    today: {
      groups: { late: "Atrasadas", upcoming: "Próximas", unscheduled: "Sin hora", finished: "Hechas" } satisfies Record<keyof TodayGroups, string>,
      noTime: NO_TIME,
      due: TAGS.due,
      skipped: TAGS.skipped,
      scheduled: TAGS.scheduled,
      stale: TAGS.stale,
      fileMissing: TAGS.fileMissing,
      undo: "Deshacer",
      undoLabel: (title: string, format: string) => `Deshacer "${title}" (${format})`,
      emptyTitle: "No hay publicaciones hoy",
      next: (at: LocalMs, today: LocalDate, brand?: string) => `La próxima publicación${brand === undefined ? "" : `, para ${brand},`} es ${dayAfter(dateOf(at), today)} ${atTime(timeOf(at))}.`,
      later: (contents: number) => `La carpeta tiene ${ITEMS(contents)}.`,
      noNext: "No hay más publicaciones previstas.",
      skipEarlier: "Omitir todo lo anterior a hoy",
      openCalendar: "Abrir calendario",
      setupNotice: "Las notificaciones necesitan una cuenta y un horario de publicación.",
      setupAction: { "add-account": "Agregar cuenta", "enter-times": "Fijar horarios" } satisfies Record<SetupStep, string>,
    },
    contents: {
      summary: (total: number, today: number) => (today ? `${ITEMS(total)}, ${count.format(today)} hoy.` : `${ITEMS(total)}.`),
      loading: "Cargando contenidos…",
      groups: { today: "Hoy", planned: "Planificados", done: "Hechos" } satisfies Record<ContentGroup, string>,
      shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} ${scheduled ? "hechas" : "compartidas"}`,
      next: (s: Share, today: LocalDate) => {
        const time = s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : NO_TIME;
        if (s.status.kind === "late" && plannedDate(s) === today) return `Atrasada ${time}`;
        return `${dayWord(plannedDate(s), today)} ${time}`;
      },
      none: "–",
      tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} ${late(t.count)}` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
      eyebrow: (file: ContentFile | null) =>
        file === null
          ? "Contenido · Texto"
          : file.kind === "video" ? ["Contenido", "Video", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Contenido · Imagen",
      // A type sample in a text-only content's thumbnail.
      textTile: "Aa",
      sharesTitle: (done: number, total: number) => `Publicaciones · ${done} / ${total}`,
      shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · sin cuenta`),
      late: "Atrasada",
      done: "Compartida",
      goLate: (p: Platform) => `Ir a la publicación atrasada (${FORMATS[p]})`,
      goNext: (p: Platform) => `Ir a la próxima publicación (${FORMATS[p]})`,
      skipLeft: "Omitir las publicaciones restantes",
      skipLeftNote: "Anular\u00a0en\u00a0Historial.",
    },
    calendar: {
      summary: (total: number, finished: number) => `${POSTS(total)} esta semana, ${finished ? `${count.format(finished)} ${finished === 1 ? "hecha" : "hechas"}` : "ninguna hecha aún"}.`,
      loading: "Cargando calendario…",
      waiting: (n: number) => `${ITEMS(n)} de esta semana no se ${n === 1 ? "muestra" : "muestran"} hasta que ${n === 1 ? "lo" : "los"} apruebes en la página Aprobación.`,
      range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
      day: (date: LocalDate) => {
        const d = utc(date);
        return `${capitalize(SHORT_DAYS[d.getUTCDay()] ?? "")} ${d.getUTCDate()}`;
      },
      today: "hoy",
      previous: "Semana anterior",
      next: "Semana siguiente",
      thisWeek: "Hoy",
      emptyTitle: "Nada esta semana",
      emptyBody: "Usa las flechas para ir a otra semana.",
      noTime: "Sin hora",
      status: { late: "atrasada", due: "toca ahora", done: "compartida", skipped: "omitida", scheduled: "programada", stale: "cambiar allí" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
    },
    approval: {
      summary: (total: number, pending: number, revision: number) => {
        const parts = [ITEMS(total)];
        if (pending) parts.push(`${count.format(pending)} ${TALLY_WORDS.pending(pending)}`);
        if (revision) parts.push(`${count.format(revision)} ${TALLY_WORDS.revision()}`);
        return `${parts.join(", ")}.`;
      },
      loading: "Cargando semanas…",
      // «Esta semana · 9-15 de noviembre», «Próxima semana · 16-22 de noviembre», then «23-29 de noviembre»; another year adds it.
      week: (start: LocalDate, offset: number, today: LocalDate) => {
        const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
        return offset === 0 ? `Esta semana · ${range}` : offset === 1 ? `Próxima semana · ${range}` : range;
      },
      // Zeros are left out.
      tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${count.format(t[k])} ${TALLY_WORDS[k](t[k])}`).join(", "),
      mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${count.format(m[k])} ${MIX_WORDS[k](m[k])}`).join(", "),
      rights: RIGHTS_NAMES,
      risk: "Riesgo",
      repeat: "Repetido",
      status: STATUS,
      emptyTitle: "Nada en las próximas semanas",
      emptyBody: "El contenido nuevo que llegue a la carpeta aparecerá aquí para que lo apruebes.",
      // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
      move: {
        menu: "Mover a otro día…",
        to: (day: LocalDate) => {
          const d = utc(day);
          return `Mover a ${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
        },
        // «noviembre-diciembre»; a grid within one month names it alone.
        months: (first: LocalDate, last: LocalDate) => {
          const [a, b] = [MONTHS[utc(first).getUTCMonth()] ?? "", MONTHS[utc(last).getUTCMonth()] ?? ""];
          return a === b ? a : `${a}-${b}`;
        },
        weekdays: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
        day: (day: LocalDate, current: boolean) => (current ? `${capitalize(fullDay(utc(day)))}, día actual` : capitalize(fullDay(utc(day)))),
        moved: (day: LocalDate) => `Movido al ${fullDay(utc(day))}.`,
        // The card may not be open, so a change from outside says what to do on the list.
        failed: (code: WriteFailure) =>
          coded(`No se pudo mover el contenido. ${code === "decision-changed" || code === "package-changed" ? "Cambió fuera de esta ventana. La lista ya está actualizada, así que muévelo otra vez." : decisionWhy(code)}`, code),
        undo: "Deshacer",
      },
      card: {
        // «Dom, 22 nov · X e Instagram».
        eyebrow: (day: LocalDate, networks: readonly Network[]) => {
          // Three names would not fit the panel's top line, and the card's sections name them.
          const d = utc(day);
          return `${capitalize(shortDay(d))} · ${networks.length > 2 ? `${networks.length} plataformas` : andList(networks.map((n) => NETWORK_NAMES[n]))}`;
        },
        meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
        works: "Imágenes",
        // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
        work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
        page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
        credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
        // «Falta fuente», «Faltan año y fuente».
        missing: (fields: readonly CreditField[]) => capitalize(`${fields.length === 1 ? "falta" : "faltan"} ${andList(fields.map((f) => CREDIT_FIELDS[f]))}`),
        section: sectionName,
        post: postName,
        reply: replyName,
        title: "Título",
        // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
        pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "Archivo" : carousel(p, files) ? "Páginas" : "Archivos"),
        preview: "Vista previa aproximada",
        previewHint: (p: Preview) => {
          const may = "el recorte real puede variar.";
          switch (p.kind) {
            case "profile":
              return `La primera página se recorta a 3:4 en la cuadrícula del perfil y las publicaciones fijadas van delante; ${may}`;
            case "row":
              return "Threads alinea las páginas en una fila y se desliza hacia un lado para ver el resto; el tamaño real puede variar.";
            case "grid": {
              const name = NETWORK_NAMES[p.network];
              if (p.count === 1) return `${name} muestra una imagen con una forma parecida a la suya; ${may}`;
              if (p.network === "facebook") {
                if (p.count === 2) return `Facebook coloca las dos imágenes una al lado de la otra; ${may}`;
                if (p.count < 5) return `Facebook muestra la primera imagen sobre ${p.count === 3 ? "las otras dos" : "las otras tres"}; ${may}`;
                return p.count === 5 ? `Facebook muestra las cinco imágenes, dos arriba y tres abajo; ${may}` : `Facebook muestra las cinco primeras imágenes, dos arriba y tres abajo, y pone +${p.more ?? 0} sobre la quinta; ${may}`;
              }
              if (p.count === 2) return `${name} coloca las dos imágenes una al lado de la otra y las recorta; ${may}`;
              return p.count === 3
                ? `${name} muestra la primera imagen a la izquierda y las otras dos apiladas a la derecha, recortadas; ${may}`
                : `${name} organiza cuatro imágenes en una cuadrícula de 2×2 y las recorta; ${may}`;
            }
          }
        },
        pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : plural(files.length, carousel(p, files) ? "página" : "archivo")),
        odd: (pages: readonly number[]) =>
          pages.length === 1
            ? `La página ${pages[0]} tiene una forma distinta. Instagram\u00a0da\u00a0a\u00a0todas las páginas la orientación que elijas, así que se\u00a0recortará.`
            : `Las páginas ${andList(pages.map(String))} tienen una forma distinta. Instagram\u00a0da\u00a0a\u00a0todas las páginas la orientación que elijas, así que se\u00a0recortarán.`,
        // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
        crop: {
          button: (n: number) => `Recortar la página ${n}`,
          cropped: (pages: readonly number[]) =>
            pages.length === 1 ? `La\u00a0página ${pages[0]} está recortada con la\u00a0forma de\u00a0la\u00a0primera.` : `Las páginas ${andList(pages.map(String))} están recortadas con la\u00a0forma de\u00a0la\u00a0primera.`,
          title: (n: number) => `Recortar la página ${n}`,
          body: "Instagram muestra todas las páginas con la\u00a0forma de\u00a0la\u00a0primera. Arrastra el\u00a0marco o\u00a0sus esquinas, o\u00a0usa las flechas, +\u00a0y\u00a0−.",
          area: "Área de recorte",
          save: "Guardar",
          remove: "Quitar el recorte",
          cancel: "Cancelar",
          failed: "No se pudo guardar el recorte.",
          unreadable: "No se pudo leer la imagen.",
        },
        alts: "Texto alternativo",
        // «Portada · Instagram», «Imagen 1 · X e Instagram», a work's second picture «Imagen 1b · X».
        alt: (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`,
        // «3 / 4 imágenes · 113 / 280», «5 / 5 hashtags · 590 / 2200», «11 páginas · 96 caracteres».
        count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
        // The counts over their limit, as `count` writes them.
        over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
        oneTopic: (tags: Limited) => `Solo ${count.format(tags.max)} de los ${count.format(tags.n)} hashtags ${tags.max === 1 ? "se convierte" : "se convierten"} en tema en Threads.`,
        copy: "Copiar",
      },
      // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
      skip: {
        skip: (p: EntryPlatform) => `Omitir ${sectionName(p)}`,
        undo: "Deshacer",
        line: (p: EntryPlatform) => `Este contenido no se compartirá en ${sectionName(p)}.`,
        // «Si lo apruebas, solo se compartirá en X e Instagram.»
        only: (shared: readonly EntryPlatform[]) => `Si lo apruebas, solo se compartirá en ${andList(shared.map(sectionName))}.`,
        failed: (p: EntryPlatform, skip: boolean) => (skip ? `No se pudo omitir ${sectionName(p)}.` : "No se pudo deshacer la omisión."),
      },
      // A package changed since its approval or a change request: the block on top, the marks on the works, the files and the texts.
      changed: {
        title: (since: Since) => ({ approved: "Cambió después de que lo aprobaras", revision: "Cambió después de que pidieras cambios", opened: "Cambió mientras lo tenías abierto" })[since],
        // «Las páginas 2 y 4 cambiaron mientras tenías abierta esta publicación. …»; without a picture, only that it changed.
        whileOpen: (names: readonly TargetPlace[], more: boolean) =>
          names.length === 0
            ? "Cambió mientras lo tenías abierto"
            : `${placeNames(names)} ${names.length === 1 ? "cambió" : "cambiaron"} mientras tenías abierta esta publicación.${more ? " También cambiaron otras partes." : ""}`,
        // «El productor cambió 1 imagen, 2 textos y otros detalles.»; without the manifest before, only that it changed.
        body: ({ since, summary }: CardChanges) => {
          const parts = summary
            ? [
                ...(summary.pictures ? [plural(summary.pictures, "imagen", "imágenes")] : []),
                ...(summary.videos ? [plural(summary.videos, "video")] : []),
                ...(summary.texts ? [plural(summary.texts, "texto")] : []),
                ...(summary.other ? ["otros detalles"] : []),
              ]
            : [];
          const what = parts.length > 0 ? `El productor cambió ${andList(parts)}.` : "El productor cambió el contenido.";
          return { approved: `${what} No se\u00a0compartirá hasta que lo apruebes de\u00a0nuevo.`, revision: what, opened: `${what} Vuelve a leerlo antes de decidir.` }[since];
        },
        file: "Archivo cambiado",
        // «Cambiaron: Portada y Página de notas 2.»
        pages: (names: readonly AltName[]) => `Cambiaron: ${andList(names.map(fileName))}.`,
        before: (since: Since) => ({ approved: "La versión que aprobaste", revision: "La versión en la que pediste cambios", opened: "La versión que abriste" })[since],
      },
      // «Historial de decisiones» at the card's end, newest first.
      history: {
        title: "Historial de decisiones",
        line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "Deshiciste la decisión" : DECIDED[kind]),
        // «hoy a las 14:20 · versión 2»; an undo has only its time.
        meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · versión ${version}`),
        // A note whose part is no longer on the card, as when the producer removed a picture.
        gone: "Una parte que ya no está en la tarjeta",
        note: (place: string, body: string) => `${place}: ${body}`,
      },
      // A post's images shown large in place of the approval list.
      // What a page of the post shows, for the designer to change.
      page: {
        text: "Texto",
        number: "Número destacado",
        credit: "Crédito de la foto",
        kind: "Tipo de página",
        photo: "Foto",
        zoom: "Tamaño de la foto",
        dragHint: "Arrastra la foto en la página para moverla.",
        photoArea: "Posición de la foto. Las flechas mueven la foto; más y menos cambian su tamaño.",
        pick: "Elegir foto…",
        pickOther: "Elegir otra foto…",
        larger: (px: number) => `Elige\u00a0una\u00a0foto de al menos ${count.format(px)}\u00a0px de ancho.`,
        photoInvalid: "Postbell no puede usar este archivo. Elige una foto PNG, JPG o WebP de hasta 40\u00a0MB.",
        revert: "Deshacer cambios",
        restore: "Rehacer cambios",
        corrected: "Cambiada",
        // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
        write: (whole: string) => `Escribe el texto de la página. Si no quieres texto, elige el tipo de página «${whole}».`,
        missing: { text: "Esta página necesita un texto.", number: "Esta página necesita un número destacado.", photo: "Este tipo de página necesita una foto." } satisfies Record<Missing, string>,
        trouble: {
          font: "La fuente de estas páginas no está en este equipo, así que aquí no se pueden cambiar.",
          photo: "La foto no se puede abrir. Elige otra.",
          logo: "El logo de estas páginas no se puede abrir, así que aquí no se pueden cambiar.",
        } satisfies Record<Trouble, string>,
        // Why no decision can be taken yet.
        // The pages that wait for their text; a decision can be taken once they have it.
        textless: (pages: readonly number[]) => `Falta el texto de ${pages.length === 1 ? "la página" : "las páginas"} ${andList(pages.map(String))}.`,
        unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `La página ${n} no tiene número destacado.`, photo: `La página ${n} no tiene foto.`, font: `La página ${n} no se puede dibujar en este equipo.`, logo: `La página ${n} no se puede dibujar en este equipo.` })[why],
        lost: (pages: readonly number[]) => `${pageNames(pages)} ${pages.length === 1 ? "cambió" : "cambiaron"} fuera de esta ventana, así que no se conservaron los cambios que hiciste en ${pages.length === 1 ? "ella" : "ellas"}.`,
        lostText: (n: number) => `Lo que escribiste en la página ${n} antes de que cambiara fuera de esta ventana`,
      },
      large: {
        pages: "Páginas",
        open: (name: string) => `${name}, ver en grande`,
        // Under the post's title while one image shows, with the name its notes carry.
        of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Página ${p.name.n} de ${total}` : `${name} · ${n} de ${total}`),
        // The mark of an image with notes, in its button's name and tooltip.
        notes: (n: number) => plural(n, "nota"),
        backToList: "Volver a la lista de aprobación",
        backToAll: (drawn: boolean) => (drawn ? "Volver a todas las páginas" : "Volver a todas las imágenes"),
        check: (c: PageCheck): string => {
          switch (c.code) {
            case "overflow":
              return { text: "El texto no cabe en la página.", number: "El número grande no cabe en la página.", credit: "El crédito de la foto no cabe en la página." }[c.part];
            case "contrast":
              return { text: "El texto se lee mal sobre su fondo.", number: "El número grande se lee mal sobre su fondo.", credit: "El crédito de la foto se lee mal sobre su fondo." }[c.part];
            case "credit":
              return "La foto no tiene crédito.";
            case "cut":
              return `El ${c.value}\u00a0% del motivo principal queda cortado.`;
            case "covered":
              return `El texto tapa el ${c.value}\u00a0% del motivo principal.`;
            case "soft":
              return `La foto es demasiado pequeña para esta página. Se\u00a0ha\u00a0ampliado ${count.format(c.value)}\u00a0veces y puede verse borrosa.`;
            case "small-photo":
              return "La foto ocupa poco espacio en esta página.";
          }
        },
      },
      // A note tied to a part of the card, written with the next decision.
      notes: {
        target: "Nota sobre",
        // The card's own names, the platform first: «Imagen 2», «X · Respuesta 1», «Texto alternativo · Portada · Instagram».
        place: (p: TargetPlace): string => {
          switch (p.kind) {
            case "content":
              return "Todo el contenido";
            case "work":
              return `${ALT_ROLES.work} ${p.n}`;
            case "file":
              return fileName(p.name);
            case "title":
              return `${sectionName(p.platform)} · Título`;
            case "text":
              return `${sectionName(p.platform)} · ${postName(p.platform)}`;
            case "reply":
              return `${sectionName(p.platform)} · ${replyName(p.platform, p.reply)}`;
            case "alt":
              return `Alt · ${fileName(p.name)} · ${postedOn(p.networks, p.others)}`;
          }
        },
        field: "Nota",
        placeholder: "Nota (opcional)",
        add: "Agregar nota",
        pending: (n: number, pages: readonly number[]) => {
          const parts = [...(n > 0 ? [plural(n, "nota")] : []), ...(pages.length > 0 ? [`${pages.length === 1 ? "tu cambio en la página" : "tus cambios en las páginas"} ${andList(pages.map(String))}`] : [])];
          return `${capitalize(parts.join(" y "))} se ${n + pages.length === 1 ? "guardará" : "guardarán"} con tu decisión.`;
        },
        // The way out: a decision takes no more notes once it is given.
        full: `Llegaste al límite de ${NOTE_LIMITS.count} notas. Elimina una para agregar otra.`,
        label: "Tu nota",
        remove: "Eliminar",
      },
      showWeek: "Mostrar",
      hideWeek: "Ocultar",
      decision: {
        approve: "Aprobar",
        // A package changed since its approval.
        reapprove: "Aprobar otra vez",
        // Why Approve stays closed: the credit check (`contracts/README.md`).
        blocked: (gap: CreditGap) => {
          if (gap.kind === "no-works") return "El contenido no indica obras a las que dar crédito. Aprobar se habilita cuando el productor las agregue.";
          const [one] = gap.works;
          if (gap.works.length === 1 && one)
            return `A la imagen ${one.n} le ${one.fields.length === 1 ? "falta" : "faltan"} ${andList(one.fields.map((f) => CREDIT_FIELDS[f]))}. Aprobar se habilita cuando se ${one.fields.length === 1 ? "agregue" : "agreguen"}.`;
          return `A las imágenes ${andList(gap.works.map((w) => String(w.n)))} les faltan datos de crédito. Aprobar se habilita cuando se agreguen.`;
        },
        revise: "Pedir cambios",
        hold: "Poner en espera",
        undo: "Deshacer decisión",
        retry: "Reintentar",
        cancel: "Cancelar",
        busy: { approved: "Aprobando", revision: "Guardando", held: "Guardando", undo: "Deshaciendo" },
        // While the files' fingerprint is taken.
        reading: (done: number, total: number) => `Leyendo archivos: ${count.format(done)} / ${count.format(total)}`,
        decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => `${DECIDED[state]} ${decidedOn(at, today)}.`,
        failed: { approved: "No se pudo guardar la aprobación.", revision: "No se pudo guardar la decisión.", held: "No se pudo guardar la decisión.", undo: "No se pudo deshacer la decisión." },
        why: decisionWhy,
        newer: "La decisión de este contenido se tomó en una versión más reciente de\u00a0Postbell, así que no se puede cambiar aquí.",
      },
    },
    board: {
      general: "General",
      pick: "Tablero",
      addCard: "Añadir tarjeta",
      addFrame: "Añadir marco",
      addImage: "Añadir imagen",
      flip: "Voltear",
      imageLabel: "Imagen",
      imageFailed: (name: string) => `No se pudo añadir ${name}: solo PNG, JPEG, WebP o GIF de hasta 40 MB y 150 megapíxeles.`,
      dropLink: "Postbell no descarga imágenes: guárdala primero, o cópiala y pégala aquí con Ctrl+V.",
      dismiss: "Cerrar",
      aiWon: "Una app de IA cambió este tablero en el mismo momento y tu último cambio no se guardó. Ctrl+Z lo recupera.",
      request: "Pedir una publicación",
      unrequest: "Retirar la petición",
      requested: "Pedida",
      inApproval: "En Aprobación",
      inApprovalLabel: "Abrir la publicación en Aprobación",
      requestCopied: "Petición copiada. Pégala en tu app de IA.",
      requestFailed: "No se pudo copiar la petición. Inténtalo de nuevo.",
      requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
        `Crea una publicación en Postbell a partir ${kind === "card" ? "de la tarjeta" : "del marco"} «${name}» del tablero ${label}. Lee el tablero con read_board {"board": "${board}"} y luego escribe la publicación con create_post para ${board === "general" ? "la marca que encaje (list_brands)" : `la marca "${board}"`}, con "from_board": {"board": "${board}", "item": "${item}"}.`,
      zoomIn: "Acercar",
      zoomOut: "Alejar",
      fit: "Ajustar",
      rename: "Cambiar nombre",
      edit: "Editar",
      duplicate: "Duplicar",
      zoomToSelection: "Acercar a la selección",
      remove: "Eliminar",
      selectAll: "Seleccionar todo",
      copy: "Copiar",
      cut: "Cortar",
      paste: "Pegar",
      color: "Color",
      colors: { none: "Sin color", red: "Rojo", yellow: "Amarillo", green: "Verde", purple: "Morado" },
      align: "Alinear",
      alignLeft: "A la izquierda",
      alignCenter: "Centrar en horizontal",
      alignRight: "A la derecha",
      alignTop: "Arriba",
      alignMiddle: "Centrar en vertical",
      alignBottom: "Abajo",
      distributeX: "Repartir en horizontal",
      distributeY: "Repartir en vertical",
      front: "Traer al frente",
      back: "Enviar al fondo",
      moveTo: "Mover a otro tablero",
      copyTo: "Copiar a otro tablero",
      sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("es-ES")} ${n === 1 ? "elemento" : "elementos"} ${moved ? (n === 1 ? "movido" : "movidos") : n === 1 ? "copiado" : "copiados"} a ${board}.`,
      sendFailed: "No se pudieron escribir los elementos en el otro tablero; aquí no cambió nada.",
      find: "Buscar en el tablero",
      findPlaceholder: "Buscar una tarjeta o un marco",
      findCount: (at: number, total: number) => (total === 0 ? "Sin resultados" : `${at}/${total}`),
      cardPlaceholder: "Escribe una idea",
      framePlaceholder: "Grupo sin nombre",
      frameHint: "Arrastra para mover · Doble clic o Intro para cambiar el nombre",
      ai: "IA",
      aiLabel: "Añadida por una app de IA",
      cardLabel: "Tarjeta de idea",
      frameLabel: "Grupo",
      emptyTitle: "Ideas para próximas publicaciones",
      emptyBody: "Añade tarjetas e\u00a0imágenes, agrúpalas en\u00a0marcos, o\u00a0pide a\u00a0una app de\u00a0IA\u00a0que llene este tablero. Nada\u00a0de\u00a0un\u00a0tablero se\u00a0comparte.",
      hint: "Arrastra con Espacio o el botón central para moverte · Ctrl + rueda hace zoom · Ctrl+Z deshace · Suelta o pega imágenes",
      loading: "Abriendo el tablero…",
      failed: "No se pudo abrir este tablero.",
      saveFailed: "No se pudo guardar el tablero.",
      removeFailed: (code: string) => coded("No se pudo eliminar el tablero de la marca.", code),
      retry: "Reintentar",
    },
    history: {
      summary: (total: number, skipped: number) => (skipped ? `${POSTS(total)}, ${count.format(skipped)} ${skipped === 1 ? "omitida" : "omitidas"}.` : `${POSTS(total)}.`),
      loading: "Cargando historial…",
      emptyTitle: "Aún no hay historial",
      emptyBody: "Las publicaciones que compartas u omitas aparecen aquí.",
      filterLabel: "Estado",
      exportCsv: "Exportar CSV",
      // Columns of the CSV file; «;» where Excel expects it for this language.
      csv: { header: ["Día", "Hora", "Estado", "Formato", "Marca", "Título", "Enlace de la publicación", "Marcado el"], shared: "Compartido", skipped: "Omitido", scheduled: "Programado", separator: ";", file: (day: LocalDate) => `postbell-historial-${day}.csv` },
      searchLabel: "Buscar",
      searchPlaceholder: "Buscar título, marca o plataforma",
      noResults: (q: string) => `Ninguna publicación coincide con «${q}».`,
      filters: { all: "Todos los estados", done: "Compartidas", skipped: "Omitidas" } satisfies Record<HistoryFilter, string>,
      noMatch: { all: "", done: "Aún no has compartido nada.", skipped: "Aún no has omitido nada." } satisfies Record<HistoryFilter, string>,
      // «Hoy», «Ayer · martes, 10 de noviembre», else «Lunes, 9 de noviembre».
      day: (day: LocalDate, today: LocalDate) => {
        const diff = daysFrom(today, day);
        const full = fullDay(utc(day));
        return diff === 0 ? "Hoy" : diff === -1 ? `Ayer · ${full}` : capitalize(full);
      },
      marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => `Marcada como ${status === "skipped" ? "omitida" : status === "scheduled" ? "programada" : "compartida"} el ${monthDay(new Date(at))} ${atTime(timeOf(at))}`,
      gone: "Falta",
      undone: "Deshecho.",
      post: "Publicación",
      postLabel: (title: string, format: string) => `Abrir la publicación de "${title}" (${format})`,
      menuLabel: (title: string, format: string) => `Más opciones de "${title}" (${format})`,
      openPost: "Abrir publicación",
      noRepost: `Marcar como "No republicar"`,
      clearMark: "Quitar marca",
      tag: "No republicar",
      repostMarked: `Marcada como "No republicar".`,
      repostCleared: "Marca quitada.",
      openFailed: "No se pudo abrir la publicación.",
      more: (hidden: number) => `Mostrar anteriores (${plural(hidden, "entrada")})`,
    },
    home: {
      emptyBody: "Abre el calendario de una marca para ver la semana.",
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
      due: (handle: string, platform: Platform) => `Hora de publicar: ${handle} · ${FORMATS[platform]}`,
      late: (minutes: number, handle: string, platform: Platform) => `${delay(minutes)} de retraso: ${handle} · ${FORMATS[platform]}`,
      format: (platform: Platform) => FORMATS[platform],
      open: "Abrir",
      openHome: "Abrir Inicio",
      snooze: "Posponer 15 min",
      many: "Es hora de {n} publicaciones",
      digest: (n: number) => (n === 1 ? "Hoy, 1 publicación" : `Hoy, ${n} publicaciones`),
    },
    tray: {
      labels: {
        open: "Abrir Postbell",
        quit: "Salir",
        tooltip: "Postbell",
        hiddenTitle: "Postbell se está ejecutando en segundo plano",
        hiddenBody: "Seguirás recibiendo notificaciones. Para salir, haz clic con el botón derecho en el icono de Postbell de la bandeja del sistema y elige Salir.",
      },
      // The tray menu's first line: late posts and the next one today.
      status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
        const parts = [late ? `${count.format(late)} con retraso` : "", next ? `Siguiente: ${next.time}, ${next.format}` : ""].filter(Boolean);
        return parts.length ? parts.join(" · ") : "No queda nada por compartir hoy";
      },
    },
    session: {
      start: "Programar la semana",
      eyebrow: (n: number, total: number, s: Share) => `${n} de ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
      when: (p: PlannedAt) => (p.kind === "at" ? `${capitalize(fullDay(utc(dateOf(p.at))))}, ${clock(timeOf(p.at))}` : `${capitalize(fullDay(utc(p.date)))}, sin hora`),
      shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${shortDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${shortDay(utc(p.date))}`),
      later: "Más tarde",
      endTitle: "Semana lista",
      endBody: (n: number) => (n === 0 ? "No quedan publicaciones por programar esta semana." : n === 1 ? "1 publicación espera en su plataforma." : `${n} publicaciones esperan en sus plataformas.`),
      // Posts of the week no platform takes ahead of time.
      left: "Para compartir a mano",
      exit: "Volver a Postbell",
    },
    share: {
      eyebrow: (s: Share) =>
        [
          ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "sin cuenta"]),
          s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : "sin hora",
        ].join(" · "),
      late: (minutes: number) => `${delay(minutes)} de retraso`,
      noTime: "Sin hora",
      done: (t: TimeOfDay) => `Compartida · ${clock(t)}`,
      skipped: (t: TimeOfDay) => `Omitida · ${clock(t)}`,
      noTimeNotice: (platform: Platform) => `${FORMATS[platform]} no tiene hora fijada.`,
      addTime: "Fijar hora",
      fileLine: (file: ContentFile, size: number | null) => {
        const name = file.path.slice(file.path.lastIndexOf("/") + 1);
        if (size === null) return `${name} · no encontrado`;
        const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} x ${file.height}`;
        return [name, shape, fileSize(size)].join(" · ");
      },
      steps: {
        prepare: (n: number) => `${n} · Preparar`,
        post: (n: number, post: number) => `${n} · Publicación ${post}`,
        reply: (n: number, reply: number) => `${n} · Respuesta ${reply}`,
        share: (n: number) => `${n} · Compartir`,
        mark: (n: number) => `${n} · Marcar`,
      },
      // Threads takes every post in one window; X and Bluesky take each reply under the one before.
      threadHint: (post: number, posts: number) =>
        post < posts
          ? `Agrégala debajo de la Publicación ${post - 1}, en la misma ventana.`
          : `Agrégala debajo de la Publicación ${post - 1} y comparte ${posts === 2 ? "las dos" : posts === 3 ? "las tres" : "todas"} a\u00a0la vez.`,
      replyHint: (reply: number) => (reply === 1 ? "Publícala como respuesta debajo de la publicación." : `Publícala como respuesta debajo de Respuesta ${reply - 1}.`),
      copy: "Copiar descripción",
      reveal: "Mostrar en carpeta",
      revealMany: "Mostrar en carpeta",
      copyFiles: (n: number) => (n === 1 ? "Copiar archivo" : "Copiar archivos"),
      dragOut: (n: number) => (n === 1 ? "Arrástralo al navegador" : "Arrástralos todos al navegador"),
      dragHint: (n: number) => (n === 1 ? "También puedes arrastrar el archivo al navegador." : "También puedes arrastrar los archivos juntos al navegador."),
      // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
      cropped: "Recortada como la primera página",
      item: fileLabel,
      copyAlt: "Copiar",
      missingFiles: missingLabels,
      openPage: (name: string) => `Abrir la Página de ${name}`,
      opensIn: (p: NamedProfile) => (p.name === null ? "No se encontró el perfil de navegador de esta cuenta." : `Se abre en ${profileText(p)}.`),
      open: (handle: string, platform: Platform) => `Abrir ${NETWORK_NAMES[networkOf(platform)]} como ${handle}`,
      accountCheck: (handle: string, platform: Platform) => `Comprueba que iniciaste sesión en ${NETWORK_NAMES[networkOf(platform)]} como ${handle}.`,
      checks: {
        failed: failedCheck,
        passed: (measures: readonly Measure[]) => `${capitalize(andList(measures.map((m) => MEASURES[m])))} ${measures.length === 1 ? "está dentro del límite" : "están dentro de los límites"}.`,
        aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (solo en la app del teléfono)" : ""),
        page: (name: string) => `Publica como ${name}, no como tu perfil.`,
        pageSwitches: (aiLabel: boolean) =>
          aiLabel ? 'Activa "Etiqueta de IA" y desactiva "Compartir en\u00a0tu\u00a0historia" y "Promocionar".' : 'Desactiva "Etiqueta de IA", "Compartir en\u00a0tu\u00a0historia" y "Promocionar".',
        noCrosspost: (platform: Platform) => (platform === "threads" ? "No lo compartas también en\u00a0Instagram ni\u00a0en\u00a0Facebook." : 'Desactiva "Compartir en Facebook" y "Compartir en Threads".'),
        linkPreview: "Quita la vista previa del enlace.",
        uploaded: (video: boolean) => `Espera a que se ${video ? "haya subido cada archivo" : "hayan subido todas las imágenes"}.`,
        language: (l: Language, replies: boolean) => `Pon el idioma de la publicación${replies ? " y de cada respuesta" : ""} en ${LANGUAGE_NAMES[l]}.`,
      },
      addAccount: (platform: Platform) => `Agregar ${anAccount(networkOf(platform))}`,
      noAccount: (platform: Platform) => `Esta marca no tiene una cuenta de ${NETWORK_NAMES[networkOf(platform)]}.`,
      fileWait: "Elige primero el archivo.",
      mediaNeeded: (platform: Platform) => `${NETWORK_NAMES[networkOf(platform)]} necesita una imagen o un video. Esta publicación no tiene ninguno.`,
      missingNotice: "El archivo se movió o se eliminó.",
      restore: "Elegir archivo…",
      mark: "Marcar como compartida",
      link: "Enlace de la publicación (opcional)",
      linkProblem: (platform: Platform, problem: LinkProblem) =>
        `${problem === "other-site" ? `Este enlace no es de ${NETWORK_NAMES[networkOf(platform)]}.` : problem === "too-long" ? "Este enlace es demasiado largo." : "Esto no es un enlace https."} Puedes dejarlo vacío.`,
      returned: (platform: Platform) => `Volviste de ${NETWORK_NAMES[networkOf(platform)]}. ¿La compartiste?`,
      shared: "Sí, compartida",
      notYet: "Todavía no",
      undo: "Deshacer",
      skip: "Omitir esta publicación",
      skipNote: "Anular\u00a0en\u00a0Historial.",
      markScheduled: "Marcar como programada",
      scheduledIt: "La programé",
      // A post scheduled on its platform and moved or changed in Postbell since.
      moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `${NETWORK_NAMES[networkOf(p)]} la\u00a0publicará el\u00a0${planned(there)}.\nAquí su nueva hora es: ${planned(here)}.`,
      edited: (p: Platform) => `La publicación cambió después de\u00a0que la\u00a0programaras.\n${NETWORK_NAMES[networkOf(p)]} publicará la versión anterior.`,
      changedThere: "Ya la cambié allí",
    },
    post: {
      new: "Nueva publicación",
      newOn: (day: LocalDate) => `Nueva publicación el ${fullDay(utc(day))}`,
      eyebrowNew: "Nueva publicación",
      eyebrowEdit: "Editar publicación",
      title: "Escribe tu propia publicación",
      files: "Imágenes o video",
      drop: "Suelta aquí imágenes o un video, o pega una imagen copiada con Ctrl+V.",
      pick: "Elegir archivos",
      addMore: "Añadir más",
      dropNew: "Suelta para crear una publicación",
      dropDay: (day: LocalDate) => `Suelta para crear una publicación el ${fullDay(utc(day))}`,
      dropHere: "Suelta para añadir a la publicación",
      reading: "Leyendo archivos…",
      refused: (names: readonly string[]) => `No se pudo añadir: ${names.join(", ")}. Usa una imagen PNG, JPEG, WebP o GIF, o un video MP4, MOV o WebM.`,
      full: "Una publicación admite hasta 20 archivos. El resto no se añadió.",
      file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} de ${of}. Muévelo con las flechas izquierda y derecha.`),
      removeFile: (name: string) => `Quitar ${name}`,
      filesFixed: "Las cuentas de esta publicación usan archivos distintos, así que aquí no se pueden cambiar.",
      pagesFixed: "Postbell dibujó estas imágenes, así que aquí no puedes añadir archivos.",
      openPages: "Editar páginas",
      toPages: "Crear páginas",
      toPagesHint: "Cada foto se\u00a0convierte en\u00a0una\u00a0página con\u00a0el\u00a0estilo de\u00a0la\u00a0marca. En\u00a0el\u00a0paso siguiente escribes el\u00a0texto de\u00a0cada página.",
      unmade: (why: Unmade) => {
        switch (why.code) {
          case "font":
            return "No\u00a0se\u00a0pudieron crear las\u00a0páginas. La\u00a0fuente del\u00a0diseño de\u00a0páginas de\u00a0la\u00a0marca no\u00a0está en\u00a0este equipo. Elige\u00a0otra en\u00a0los\u00a0ajustes de\u00a0la\u00a0marca.";
          case "logo":
            return "No\u00a0se\u00a0pudieron crear las\u00a0páginas. No\u00a0se\u00a0puede abrir el\u00a0logo de\u00a0la\u00a0marca. Vuelve\u00a0a\u00a0elegirlo en\u00a0los\u00a0ajustes de\u00a0la\u00a0marca.";
          case "photo":
            return `No\u00a0se\u00a0pudieron crear las\u00a0páginas. El\u00a0archivo ${why.name} no\u00a0se\u00a0puede abrir o\u00a0es\u00a0demasiado grande. Quítalo\u00a0o\u00a0añade una\u00a0foto de\u00a040\u00a0MB como máximo.`;
          case "failed":
            return "No\u00a0se\u00a0pudieron crear las\u00a0páginas. Inténtalo\u00a0de\u00a0nuevo.";
        }
      },
      pagesMade: (n: number) => (n === 1 ? "1 página creada. Escribe su texto y después aprueba la publicación." : `${n} páginas creadas. Escribe sus textos y después aprueba la publicación.`),
      // Why Undo did nothing: another new post was started, or the post was decided.
      notUndone: (why: "started" | "decided") => ({ started: "No se deshizo nada. Ya empezaste otra publicación nueva.", decided: "No se deshizo nada. Ya tomaste una decisión sobre esta publicación." })[why],
      text: "Texto",
      // The choice of whose text the field holds: every account's, or one's own.
      whose: "Texto de",
      everyone: "Para todas las cuentas",
      only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n]}: texto propio` : `Solo ${NETWORK_NAMES[n]}`),
      sameText: "Usar el texto común",
      insert: (name: string) => `+ ${name}`,
      accounts: "Cuentas",
      account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n]} · sin cuenta añadida` : `${NETWORK_NAMES[n]} · ${handle}`),
      needs: (what: "media" | "video") => (what === "media" ? "Necesita imagen o video" : "Necesita un video"),
      count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
      youtubeTitle: "Título de YouTube",
      day: "Día",
      dayName: (day: LocalDate, today: LocalDate) => {
        const name = capitalize(fullDay(utc(day)));
        const diff = daysFrom(today, day);
        return diff === 0 ? `Hoy · ${name}` : diff === 1 ? `Mañana · ${name}` : name;
      },
      dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [capitalize(fullDay(utc(day))), ...(day === today ? ["hoy"] : []), ...(busy ? ["tiene una publicación"] : [])].join(", "),
      dayHint: "Cada cuenta publica a su propia hora.",
      month: (day: LocalDate) => capitalize(`${MONTHS[utc(day).getUTCMonth()]} de ${day.slice(0, 4)}`),
      previousMonth: "Mes anterior",
      nextMonth: "Mes siguiente",
      ai: "La imagen o el video se hizo con IA",
      toCalendar: "Añadir al calendario",
      toApproval: "Dejar pendiente",
      save: "Guardar",
      cancel: "Cancelar",
      saving: "Guardando la publicación…",
      reopen: "Abrir la nueva versión",
      problem: (p: DraftProblem) => {
        switch (p.field) {
          case "networks":
            return "Elige al menos una cuenta.";
          case "title":
            return "Escribe el título que pide YouTube.";
          case "text":
            if (p.code === "empty") return "Escribe un texto o añade un archivo.";
            return p.network === null ? "El texto es demasiado largo. El máximo son 5.000 caracteres." : `El texto de ${NETWORK_NAMES[p.network]} es demasiado largo. El máximo son 5.000 caracteres.`;
        }
      },
      failed: (code: WriteFailure) => coded(`No se pudo guardar la publicación. ${postWhy(code)}`, code),
      notApproved: (code: WriteFailure) => coded("La publicación se guardó, pero aún no está en el calendario. Apruébala en la página Aprobación.", code),
      added: (day: LocalDate) => `Publicación añadida al ${fullDay(utc(day))}.`,
      waiting: "Guardada. La publicación espera en la página Aprobación.",
      saved: "Publicación guardada.",
      dropped: "Se descartaron tus cambios.",
      // The name of a post with no words in it, such as an image named with symbols only.
      untitled: "Publicación sin título",
      noAccountsTitle: "Añade primero una cuenta",
      noAccountsBody: "Las publicaciones salen de las cuentas de la marca.",
      edit: "Editar",
      remove: "Quitar",
      removeTitle: (title: string) => `¿Quitar «${title}»?`,
      removeBody: "La publicación y sus archivos van a la Papelera de\u00a0reciclaje. Puedes restaurarlos desde allí.",
      removeConfirm: "Mover a la Papelera",
      removed: "Publicación movida a la Papelera de reciclaje.",
      removeFailed: (code: PortErrorCode) => coded(`No se pudo quitar la publicación. ${postWhy(code)}`, code),
    },
    toast: {
      launchOffer: "Los recordatorios solo llegan con Postbell abierto.",
      launchOfferAction: "Abrir con Windows",
      launchOn: "Postbell se abrirá al iniciar Windows.",
      copied: "Descripción copiada.",
      altCopied: "Texto alternativo copiado.",
      copyFailed: "No se pudo copiar la descripción.",
      altCopyFailed: "No se pudo copiar el texto alternativo.",
      done: "Marcada como compartida.",
      skipped: "Publicación omitida.",
      scheduled: "Marcada como programada.",
      updatedThere: "Listo: ahora coinciden.",
      skippedMany: (n: number) => `${POSTS(n)} ${n === 1 ? "omitida" : "omitidas"}.`,
      fileMissing: "Archivo no encontrado.",
      fileChanged: "El archivo cambió y el contenido se está leyendo de nuevo. Una publicación aprobada vuelve a Aprobación.",
      revealFailed: "No se pudo abrir el Explorador de archivos.",
      openFailed: "No se pudo abrir el navegador.",
      profileMissing: "No se encontró el perfil de navegador de la cuenta. Elígelo de nuevo.",
      textDropped: (n: Network) => `La descripción es demasiado larga para rellenarla automáticamente en ${NETWORK_NAMES[n]}. Cópiala y pégala allí manualmente.`,
      restored: "Archivo copiado a la carpeta del paquete.",
      present: "El archivo ya está en su sitio.",
      fileType: (ext: string) => `Tipo de archivo incorrecto. Elige un archivo que termine en ${ext}.`,
      restoreFailed: "No se pudo copiar el archivo.",
      filesCopied: "Copiado. Pega con Ctrl+V.",
      filesNotCopied: "No se pudieron copiar los archivos.",
      dragFailed: "No se pudieron arrastrar los archivos. Prueba a copiarlos.",
      undo: "Deshacer",
    },
    formats: FORMATS,
    shortFormats: SHORT_FORMATS,
    // Sticker names: not shown; used by screen readers and the picker tooltip.
    stickerNames: {
      camera: "Cámara",
      night: "Luna",
      crown: "Corona",
      guitar: "Guitarra",
      "movie-clapper": "Claqueta",
      "paint-brush": "Pincel",
      balloon: "Globo",
      anchor: "Ancla",
      tv: "TV",
      flashlight: "Linterna",
      frame: "Marco",
      rocket: "Cohete",
      fire: "Fuego",
      trophy: "Trofeo",
      bot: "Robot",
      plane: "Avión",
      "coffee-cup-1": "Café",
      "hot-air-balloon": "Globo aerostático",
      pizza: "Pizza",
      "ice-cream": "Helado",
      cake: "Pastel",
      sunny: "Sol",
      snowflake: "Copo de nieve",
      thunderstorm: "Tormenta",
    } satisfies Record<StickerName, string>,
    setup: {
      welcome: "Instalar Postbell",
      version: (v: string) => `Versión ${v}`,
      desktop: "Crear un acceso directo en el escritorio",
      install: "Instalar",
      installing: "Instalando…",
      updateTitle: (from: string) => (from ? `Postbell ${from} está instalado` : "Hay una versión anterior de Postbell instalada"),
      updateLine: (to: string) => `Se actualizará a ${to}. Tus marcas, cuentas y registros se quedan como están.`,
      update: "Actualizar",
      updating: "Actualizando…",
      sameTitle: (v: string) => `Postbell ${v} ya está instalado`,
      reinstall: "Reinstalar",
      newerTitle: "Hay una versión más reciente de\u00a0Postbell instalada",
      newerLine: (installed: string, file: string) => `La versión instalada es la ${installed}. Este instalador es la versión ${file}.`,
      installed: "Postbell está instalado",
      updated: "Postbell se actualizó",
      open: "Abrir Postbell",
      close: "Cerrar",
      confirmTitle: "¿Desinstalar Postbell?",
      confirmLine: "Los archivos de las carpetas de tus marcas no se borrarán.",
      removeData: "Borrar también marcas, cuentas y registros",
      removeDataWarning: "También se borran las contraseñas; no se puede deshacer.",
      remove: "Desinstalar",
      removing: "Desinstalando…",
      cancel: "Cancelar",
      removed: "Postbell se desinstaló",
      removedLine: (dataRemoved: boolean) =>
        dataRemoved ? "También se borraron tus marcas, cuentas y registros." : "Se conservaron tus marcas, cuentas y registros. Volverán si instalas Postbell otra vez.",
      retry: "Reintentar",
      forceClose: "Ciérralo por mí",
      progress: "Progreso",
      tag: { install: "No se pudo instalar", update: "No se pudo actualizar", uninstall: "No se pudo desinstalar", open: "No se pudo abrir" },
      stateCode: "SETUP_STATE_INVALID",
      stateTitle: "La instalación no se inició",
      error: (uninstall: boolean, code: string) => {
        const [title, fix] =
          SETUP_ERRORS[code] ??
          (uninstall ? ["La desinstalación no terminó", "Inténtalo de nuevo."] : ["La instalación no terminó", "Inténtalo de nuevo. Si sigue pasando, descarga una copia nueva del instalador."]);
        return { title, line: coded(fix, code) };
      },
      stateLine: (code: string) => coded("Descarga una copia nueva del instalador.", code),
    },
    placeholder: {
      body: "Esta página aún no está lista.",
    },
    dev: {
      app: "App",
      language: "Idioma",
      store: "Archivo de registros",
      state: "Registros",
      contents: "Contenidos",
      backup: "Copia de los registros ilegibles",
      outside: "Lee fuera de la carpeta",
      preview: "Vista previa",
      previewOutside: "Vistas previas fuera de la carpeta",
      languageLine: (language: string, windows: readonly string[]) => `${language} · Windows: ${windows.join(", ")}`,
      stateLine: (state: string, records: number) => `${state}, ${plural(records, "registro")}`,
      contentsLine: (contents: number, rejected: number, ms: number) => `${PACKAGES(contents)}, ${count.format(rejected)} rechazados, ${ms} ms`,
    },
  } as const;
}

export const es = spanish();

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "carpeta no encontrada" : p.kind === "unreadable" ? "no se pudo leer la carpeta" : `${PACKAGES(p.packages.length)} sin cargar`);

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "la información del paquete no es un JSON válido";
    case "unknown-version":
      return "la información del paquete tiene una versión que Postbell no conoce";
    case "invalid-shape":
      return `la información del paquete tiene un problema en ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "no se pudo leer la información del paquete";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "el paquete necesita una versión más reciente de\u00a0Postbell";
    case "brand-mismatch":
      return `hecho para otra marca (ID ${r.brand})`;
    case "duplicate-id":
      return `otro paquete tiene el mismo ID de contenido (${r.id})`;
  }
}
