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

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const SHORT_DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const SHORT_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const utc = (day: LocalDate) => new Date(`${day}T00:00:00Z`);
const daysFrom = (today: LocalDate, day: LocalDate) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Brazilian dates: «quinta-feira, 12 de novembro · 14:20», lowercase names, day before month, 24-hour clock.
function dates() {
  const clock = (t: TimeOfDay) => formatTime(t);
  // «12 de novembro».
  const monthDay = (d: Date) => `${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`;
  // «24 nov».
  const shortMonthDay = (d: Date) => `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  // «quinta-feira, 12 de novembro».
  const fullDay = (d: Date) => `${DAYS[d.getUTCDay()]}, ${monthDay(d)}`;
  // «dom, 22 nov».
  const shortDay = (d: Date) => `${SHORT_DAYS[d.getUTCDay()]}, ${shortMonthDay(d)}`;
  // «3 de novembro de 2025».
  const withYear = (date: string, year: number | string) => `${date} de ${year}`;

  // «amanhã», else «quinta-feira, 12 de novembro»; after «para» or «a partir de».
  // «amanhã», else «na quinta-feira, 12 de novembro» («no sábado», «no domingo»).
  const dayOn = (day: LocalDate, today: LocalDate) => {
    if (daysFrom(today, day) === 1) return "amanhã";
    const wd = utc(day).getUTCDay();
    return `${wd === 0 || wd === 6 ? "no" : "na"} ${fullDay(utc(day))}`;
  };

  // The day of a content's next post, short for its narrow cell: «Hoje», «Ontem», «Amanhã», the weekday within the next
  // week, else «24 nov».
  function dayWord(day: LocalDate, today: LocalDate): string {
    const diff = daysFrom(today, day);
    const d = utc(day);
    if (diff === 0) return "Hoje";
    if (diff === -1) return "Ontem";
    if (diff === 1) return "Amanhã";
    return diff > 1 && diff < 7 ? capitalize(SHORT_DAYS[d.getUTCDay()] ?? "") : shortMonthDay(d);
  }

  // «9 a 15 de novembro de 2026», «30 de novembro a 6 de dezembro de 2026»; `year` false leaves the year out, but a range
  // across two years names both.
  function dateRange(first: LocalDate, last: LocalDate, year: boolean): string {
    const [a, b] = [utc(first), utc(last)];
    const [ay, by] = [a.getUTCFullYear(), b.getUTCFullYear()];
    if (ay !== by) return `${withYear(monthDay(a), ay)} a ${withYear(monthDay(b), by)}`;
    const range = a.getUTCMonth() !== b.getUTCMonth() ? `${monthDay(a)} a ${monthDay(b)}` : `${a.getUTCDate()} a ${monthDay(b)}`;
    return year ? withYear(range, by) : range;
  }

  // When a decision was given: «hoje às 14:20», «ontem às 21:40», else «5 de dezembro às 21:40»; another year adds it.
  function decidedAt(at: LocalMs, today: LocalDate): string {
    const day = dateOf(at);
    const diff = daysFrom(day, today);
    const date = diff === 0 ? "hoje" : diff === 1 ? "ontem" : day.slice(0, 4) === today.slice(0, 4) ? monthDay(new Date(at)) : withYear(monthDay(new Date(at)), day.slice(0, 4));
    return `${date} às ${clock(timeOf(at))}`;
  }
  // The same in a sentence: a date takes «em».
  const decidedOn = (at: LocalMs, today: LocalDate) => {
    const when = decidedAt(at, today);
    return when.startsWith("hoje") || when.startsWith("ontem") ? when : `em ${when}`;
  };

  return { clock, meridiem: false, monthDay, fullDay, shortDay, withYear, dayOn, dayWord, dateRange, decidedAt, decidedOn };
}

// Why a post could not be written or removed.
function postWhy(code: WriteFailure): string {
  switch (code) {
    case "post-read-only":
      return "Não foi possível gravar na pasta da marca. Confira se ela não é somente leitura e se nenhum outro programa está usando os arquivos da publicação.";
    case "post-disk-full":
      return "O disco está cheio. Libere espaço e tente de novo.";
    case "post-changed":
      return "Ela mudou fora deste formulário enquanto você a mantinha aberta. Copie o texto que quer manter e abra a nova versão.";
    case "file-missing":
      return "Um arquivo que você adicionou foi movido ou alterado. Remova-o e adicione de novo.";
    default:
      return "Tente de novo.";
  }
}

const count = new Intl.NumberFormat("pt-BR");
// «1 publicação», «1.204 publicações».
const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;

const NO_TIME = "--:--";
const TAGS = { due: "Na hora", skipped: "Pulada", fileMissing: "Arquivo ausente", scheduled: "Agendada", stale: "Mudar lá" } as const;

// From a day on, whole days: «3 days» reads faster than «73 hr 12 min».
function delay(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  if (d) return `${d} ${d === 1 ? "dia" : "dias"}`;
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
const profileText = (p: NamedProfile) => (p.name === null ? `${BROWSER_NAMES[p.browser]} (não encontrado)` : `${BROWSER_NAMES[p.browser]}, ${p.name}`);
const NETWORK_NAMES = { x: "X", instagram: "Instagram", threads: "Threads", facebook: "Facebook", bluesky: "Bluesky", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest" } satisfies Record<Network, string>;
const LANGUAGE_NAMES = { en: "inglês", tr: "turco" } satisfies Record<Language, string>;
const FILE_LABELS = { image: "Imagem", page: "Página", video: "Vídeo", "video-cover": "Capa do vídeo" } satisfies Record<FileLabel["kind"], string>;
const FILE_LABELS_MANY = { image: "Imagens", page: "Páginas", video: "Vídeos", "video-cover": "Capas do vídeo" } satisfies Record<FileLabel["kind"], string>;
const fileLabel = (l: FileLabel) => `${FILE_LABELS[l.kind]}${l.n === null ? "" : ` ${l.n}`}`;
// «Imagem 3: arquivo movido ou excluído.», «Páginas 2 e 3: arquivos movidos ou excluídos.», «Vídeo e Capa do vídeo: ...».
function missingLabels(labels: readonly FileLabel[]): string {
  const [first, ...rest] = labels;
  if (first === undefined) return "";
  if (rest.length === 0) return `${fileLabel(first)}: arquivo movido ou excluído.`;
  const same = first.n !== null && rest.every((l) => l.kind === first.kind);
  return `${same ? `${FILE_LABELS_MANY[first.kind]} ${andList(labels.map((l) => String(l.n)))}` : andList(labels.map(fileLabel))}: arquivos movidos ou excluídos.`;
}
const TWO_STEP_NAMES: Record<TwoStep, string> = { none: "Nenhuma", app: "App autenticador", sms: "SMS", email: "E-mail", key: "Chave de segurança" };

// «X», «X e Instagram», «X, Instagram e TikTok».
const andList = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`);

// «Esta conta será excluída», «Esta conta e seus horários de publicação serão excluídos».
const removedParts = (hasTimes: boolean, secret: "password" | "codes" | null) => {
  const parts = ["Esta conta", ...(hasTimes ? ["seus horários de publicação"] : []), ...(secret ? [secret === "password" ? "sua senha no\u00a0cofre" : "seus códigos de backup no\u00a0cofre"] : [])];
  return `${andList(parts)} ${parts.length === 1 ? "será excluída" : "serão excluídos"}`;
};

// What an account on the network is called: on Facebook it is a Page.
const ACCOUNT_NAMES = { ...NETWORK_NAMES, facebook: "Página do Facebook" } satisfies Record<Network, string>;
// «conta do X», «Página do Facebook».
const accountNoun = (n: Network) => (n === "facebook" ? ACCOUNT_NAMES[n] : `conta do ${NETWORK_NAMES[n]}`);
const accountLabel = (n: Network, language: Language | null) => (language ? `${ACCOUNT_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]);

// A card section's name: the format's short name, and YouTube for a long video.
const sectionName = (p: EntryPlatform) => (p === "youtube" ? "YouTube" : SHORT_FORMATS[p]);
// «no X», «nos Reels».
const inSection = (p: EntryPlatform) => `${p === "instagram-reels" || p === "youtube-shorts" ? "nos" : "no"} ${sectionName(p)}`;

const carousel = (p: EntryPlatform, files: readonly ContentFile[]) => p !== "x" && files.every((f) => f.kind === "image");

// A file's name on the content card, by its role in the package.
const ALT_ROLES = {
  work: "Imagem",
  cover: "Capa",
  note: "Página de notas",
  main: "Imagem principal",
  detail: "Detalhe",
  card: "Cartão",
  thumbnail: "Capa do vídeo",
  video: "Vídeo",
  page: "Página",
} satisfies Record<AltName["role"], string>;

// «Capa», «Página de notas 2», «Vídeo 2», a work's second picture «Imagem 1b».
const fileName = (name: AltName) => `${ALT_ROLES[name.role]}${name.n === null ? "" : ` ${name.n}`}${name.part === null ? "" : String.fromCharCode(96 + name.part)}`;
// «A página 2», «As páginas 2 e 4».
const pageNames = (pages: readonly number[]) => `${pages.length === 1 ? "A página" : "As páginas"} ${andList(pages.map(String))}`;
// Changed pictures in one name: drawn pages by their numbers, others each by its own name.
const placeNames = (places: readonly TargetPlace[]) => {
  const pages = places.flatMap((p) => (p.kind === "file" && p.name.role === "page" && p.name.n !== null ? [p.name.n] : []));
  return pages.length === places.length ? pageNames(pages) : andList(places.map((p) => (p.kind === "file" ? fileName(p.name) : p.kind === "work" ? `${ALT_ROLES.work} ${p.n}` : "")));
};

// A Threads thread is written in one window as «Post 1», «Post 2»; X and Bluesky take a post and its replies.
const postName = (p: EntryPlatform) => (p === "threads" ? "Post 1" : p === "x" || p === "bluesky" ? "Post" : "Legenda");
const replyName = (p: EntryPlatform, i: number) => (p === "threads" ? `Post ${i + 2}` : `Resposta ${i + 1}`);

// The networks a file is posted on: by name, as «todas as plataformas» when three or more all post it, or by the few that do not.
const postedOn = (networks: readonly Network[], others: readonly Network[]) => {
  const names = (list: readonly Network[]) => list.map((n) => NETWORK_NAMES[n]);
  if (others.length === 0) return networks.length > 2 ? "todas as plataformas" : andList(names(networks));
  return others.length < networks.length ? `exceto ${andList(names(others))}` : andList(names(networks));
};

// A text's counts in the card's order, each with whether it is over its limit.
function counts(f: CardText): readonly (readonly [string, boolean])[] {
  const of = (c: { n: number; max: number | null; quiet?: boolean }, one: string, many: string): readonly [string, boolean] =>
    c.max === null || (c.quiet === true && c.n <= c.max) ? [plural(c.n, one, many), false] : [`${count.format(c.n)} / ${count.format(c.max)} ${many}`, c.n > c.max];
  return [
    ...(f.pages ? [[plural(f.pages.n, !f.pages.images ? "arquivo" : f.pages.n === 1 ? "imagem" : "página"), false] as const] : []),
    ...(f.photos ? [of(f.photos, "imagem", "imagens")] : []),
    ...(f.hashtags ? [of(f.hashtags, "hashtag", "hashtags")] : []),
    f.length.max === null ? ([plural(f.length.n, "caractere"), false] as const) : ([`${count.format(f.length.n)} / ${count.format(f.length.max)}`, f.length.n > f.length.max] as const),
  ];
}

const RIGHTS_NAMES = { "public-domain": "Público", own: "Obra própria", recent: "Obra recente" } satisfies Record<Rights, string>;
const CREDIT_FIELDS = { maker: "autor", title: "título", year: "ano", source: "fonte" } satisfies Record<CreditField, string>;
// «1 obra própria», «2 obras recentes»; public domain takes no plural.
const MIX_WORDS = {
  "public-domain": () => "domínio público",
  own: (n: number) => (n === 1 ? "obra própria" : "obras próprias"),
  recent: (n: number) => (n === 1 ? "obra recente" : "obras recentes"),
} satisfies Record<Rights, (n: number) => string>;
const TALLY_WORDS = {
  approved: (n: number) => (n === 1 ? "aprovado" : "aprovados"),
  pending: () => "aguardando aprovação",
  revision: () => "com alterações pedidas",
  held: () => "em espera",
} satisfies Record<Standing, (n: number) => string>;
const STATUS = {
  approved: "Aprovado",
  pending: "Pendente",
  changed: "Alterado",
  unchecked: "Ilegível",
  revision: "Alterações pedidas",
  held: "Em espera",
} satisfies Record<Review["kind"], string>;

const DECIDED = { approved: "Você aprovou", revision: "Você pediu alterações", held: "Você pôs em espera" } as const;
const WRITE_FAILED = "Não foi possível gravar na pasta de conteúdo. Confira se o disco está conectado e se a pasta não é\u00a0somente leitura.";

// What is wrong with a decision file write and how to fix it; the code line follows.
function decisionWhy(code: WriteFailure): string {
  switch (code) {
    case "decision-read-only":
      return "Não foi possível gravar o arquivo de decisão na pasta do item. Confira se nenhum outro programa o está usando e se o arquivo e a pasta não são somente leitura.";
    case "decision-disk-full":
      return "O disco está cheio. Libere espaço e tente de novo.";
    case "decision-changed":
      return "A decisão deste item foi alterada fora desta janela enquanto você a mantinha aberta. O\u00a0cartão já está atualizado, então confira de novo.";
    case "package-changed":
      return "O conteúdo mudou enquanto você o mantinha aberto. O\u00a0cartão já está atualizado, então confira de novo.";
    case "post-read-only":
    case "post-disk-full":
      return postWhy(code);
    case "package-files":
      return "Os arquivos somam mais de 8 GB, e o Postbell não consegue verificá-los. Troque-os por arquivos menores.";
    case "credit-missing":
      return "Faltam alguns dados de crédito, então o conteúdo ainda não pode ser aprovado.";
    case "decision-nothing-to-undo":
      return "Não há decisão para desfazer.";
    case "decision-invalid":
      return "Não foi possível preparar sua decisão para salvar.";
    case "folder-read":
      return "Não foi possível ler os arquivos do item. Se outro programa os estiver usando, feche-o.";
    case "decision-rows":
    case "decision-size":
      return "O histórico de decisões deste item está cheio, então não dá para salvar mais decisões.";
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
    return `${count.format(v < 10 ? Math.round(v * 10) / 10 : Math.round(v))} ${unit}`;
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

const MEASURES = { text: "texto", hashtags: "hashtags", duration: "duração", ratio: "proporção", "short-side": "resolução", size: "tamanho" } satisfies Record<Measure, string>;
const EFFECTS = {
  cut: "o excedente é cortado",
  "one-topic": "só uma vira tópico",
  "extra-hidden": "as demais não aparecem",
  "all-ignored": "nenhuma conta",
  "not-short": "não conta como Short",
  refused: "o envio é recusado",
  "may-refuse": "o envio pode ser recusado",
} satisfies Record<Effect, string>;
const measureValue = (m: Measure, v: number) => (m === "duration" ? duration(v) : m === "ratio" ? ratio(v) : m === "size" ? fileSize(v) : m === "short-side" ? `${v}p` : count.format(v));

// «Hashtags 7 / 5: as demais não aparecem.» The bound is the end the value is past; a ratio shows its whole range, «3:1 (permitido: 1:2 a 1,91:1)».
function failedCheck(f: Failed): string {
  const label = capitalize(MEASURES[f.measure]);
  if (f.measure === "ratio" && f.effect === "not-short") return `${label} ${ratio(f.value)}: um vídeo na horizontal não conta como Short.`;
  const fmt = (v: number) => measureValue(f.measure, v);
  if (f.measure === "ratio" && f.min !== undefined && f.max !== undefined) return `${label} ${fmt(f.value)} (permitido: ${ratio(f.min)} a ${ratio(f.max)}): ${EFFECTS[f.effect]}.`;
  const bound = f.min !== undefined && f.value < f.min ? `mínimo ${fmt(f.min)}` : fmt(f.max ?? 0);
  return `${label} ${fmt(f.value)} / ${bound}: ${EFFECTS[f.effect]}.`;
}

// The creator's AI control, by its name on the platform.
const AI_CONTROLS = {
  setting: (name: string) => `Ative a configuração "${name}"`,
  question: (name: string) => `Responda "Sim" a "${name}"`,
  toggle: (name: string) => `Ative "${name}"`,
} satisfies Record<AiSwitch["control"], (name: string) => string>;

const SETUP_ERRORS: Readonly<Record<string, readonly [title: string, fix: string]>> = {
  SETUP_APP_RUNNING: ["O Postbell ainda está aberto", "Feche o Postbell e tente de novo."],
  SETUP_WRITE_FAILED: ["Não foi possível gravar os arquivos", "Confira se o disco tem espaço livre e tente de novo."],
  SETUP_DATA_MOVE_FAILED: ["Não foi possível mover os dados do Postbell", "Feche as janelas que estão com a pasta aberta e tente de novo."],
  SETUP_SHORTCUT_FAILED: ["Não foi possível criar o atalho", "Tente de novo. Se continuar, reinicie o computador."],
  SETUP_REGISTRY_FAILED: ["Não foi possível gravar no Registro do Windows", "Tente de novo. Se continuar, reinicie o computador."],
  SETUP_OPEN_FAILED: ["O Postbell não abriu", "Abra o Postbell pelo menu Iniciar."],
  UNINSTALL_DIR_LOCKED: ["Não foi possível excluir a pasta de instalação", "Feche as janelas que estão com a pasta aberta e tente de novo."],
  UNINSTALL_DATA_LOCKED: ["Não foi possível excluir os dados do Postbell", "Feche as janelas que estão com a pasta aberta e tente de novo."],
  UNINSTALL_VAULT_FAILED: ["Não foi possível excluir as senhas salvas", "Tente de novo."],
  UNINSTALL_SHORTCUT_FAILED: ["Não foi possível excluir o atalho", "Tente de novo."],
  UNINSTALL_REGISTRY_FAILED: ["Não foi possível remover o Postbell do Registro do Windows", "Tente de novo."],
};

// Brazilian Portuguese: day before month, lowercase names, 24-hour clock.
function portuguese() {
  const { clock, meridiem, monthDay, fullDay, shortDay, withYear, dayOn, dayWord, dateRange, decidedAt, decidedOn } = dates();
  // A plan inside a sentence.
  const planned = (p: PlannedAt) => (p.kind === "at" ? `${monthDay(new Date(p.at))}, ${clock(timeOf(p.at))}` : `${monthDay(utc(p.date))}, sem horário`).replaceAll(" ", "\u00a0");
  return {
    locale: "pt-BR",
    // A time of day as this language writes it, and whether its time field reads AM and PM.
    time: clock,
    meridiem,
    codeLine: (code: string) => `Código do erro: ${code.toLowerCase().replaceAll("_", "-")}`,
    loading: "Carregando",
    sharesLoading: "Carregando publicações…",
    version: (v: string) => `Versão ${v}`,
    appInfoError: (code: string) => coded("Não foi possível ler a versão. Feche o app e abra de novo.", code),
    delay,
    lateBadge: (n: number) => `${n} em atraso`,
    pendingBadge: (n: number) => count.format(n),
    todaySummary: (total: number, late: number, unscheduled = 0) => {
      const parts = [plural(total, "publicação", "publicações")];
      if (late) parts.push(`${count.format(late)} em atraso`);
      if (unscheduled) parts.push(`${count.format(unscheduled)} sem horário`);
      return `${parts.join(", ")}.`;
    },
    page: {
      home: "Início",
      today: "Hoje",
      contents: "Conteúdos",
      calendar: "Calendário",
      approval: "Aprovação",
      goApproval: (n?: number) => (n === undefined ? "Ir para Aprovação" : `Ir para Aprovação (${count.format(n)})`),
      accounts: "Contas",
      history: "Histórico",
      settings: "Configurações",
      brandNew: "Adicionar marca",
      brandSettings: "Configurações da marca",
      help: "Ajuda",
      board: "Quadro",
    },
    nav: {
      label: "Navegação",
      // The narrow menu shows no count beside a name, so its tooltip says it.
      lateTip: (name: string, late: number) => `${name} · ${late} em atraso`,
      collapse: "Recolher",
      expand: "Expandir",
      resize: "Largura do menu",
      groupAdd: (group: string) => `Adicionar marca ao grupo ${group}`,
      groupMenu: (group: string) => `Menu do grupo ${group}`,
      brandMenu: (brand: string) => `Menu de ${brand}`,
      groupName: "Nome do grupo",
      rename: "Renomear",
      newGroup: "Novo grupo",
      removeGroup: "Excluir grupo",
      moveToGroup: "Mover para o grupo",
      ungroup: "Tirar do grupo",
      removeBrand: "Remover marca…",
      saveError: (code: string) => coded("Não foi possível salvar a mudança. Ela será perdida quando o Postbell fechar.", code),
    },
    crumbs: "Caminho",
    window: { minimize: "Minimizar", maximize: "Maximizar", close: "Fechar" },
    panel: { label: "Detalhes", close: "Fechar painel" },
    nowLine: (ms: LocalMs) => `${capitalize(fullDay(new Date(ms)))} · ${clock(timeOf(ms))}`,
    store: {
      errorTag: "Falha ao carregar",
      errorTitle: "Não foi possível abrir seus registros",
      errorBody: (code: string) => coded("O Postbell não conseguiu ler o arquivo onde guarda os registros. Tente de novo ou reinicie o app se continuar.", code),
      newerBody: coded("Uma versão mais nova do Postbell gravou estes registros. Atualize o app e reinicie.", "store-newer-version"),
      retry: "Tentar de novo",
      openSettings: "Abrir Configurações",
      emptyTitle: "Nenhuma marca ainda",
      emptyBody: "Adicione uma marca e escolha a pasta de conteúdo dela. As publicações aparecem aqui.",
    },
    brandForm: {
      groupBrand: "Marca",
      name: "Nome",
      sticker: "Figurinha",
      stickerCurrent: (name: string) => `Figurinha atual: ${name}`,
      stickerPick: "Escolher outra",
      stickerMenu: "Figurinhas",
      folder: "Pasta de conteúdo",
      folderHelp: "A pasta com o conteúdo pronto para publicar. Sem ela, não dá para criar a marca.",
      folderNone: "Nenhuma escolhida",
      folderPick: "Escolher pasta…",
      folderChange: "Alterar…",
      groupAccounts: "Contas",
      accountsLater: "Você pode adicionar contas depois.",
      create: "Criar marca",
      cancel: "Cancelar",
      nameTaken: "Já existe uma marca com este nome.",
      folderTaken: (brand: string) => `${brand} já usa esta pasta.`,
      dialogError: (code: string) => coded("Não foi possível abrir o seletor de pastas. Tente de novo.", code),
      folderHelpSettings: "A pasta com o conteúdo pronto para publicar.",
      groupTimes: "Horários de publicação",
      timeRow: (handle: string, format: string) => `${handle} · ${format}`,
      timeEmpty: NO_TIME,
      timeInvalid: "Digite um horário entre 00:00 e 23:59.",
      timesNoAccounts: "Adicione uma conta para definir os horários dela aqui.",
      groupRemove: "Remover",
      remove: "Remover marca",
      removeHelp: "Remove a marca e os registros dela do Postbell. A pasta de conteúdo e os arquivos não são alterados.",
      removeOpen: "Remover…",
    },
    // A post that names an account of another brand, on its approval card and in the share panel.
    foreign: {
      title: "Esta publicação menciona a conta de outra marca",
      line: (brand: string, handle: string) => `${handle} é de ${brand}.`,
    },
    // The label standing in a post's text for characters that do not show, and the line under the text.
    hidden: {
      label: (kind: Hidden["kind"], n: number) => `${kind === "direction" ? "direção do texto" : "oculto"}${n > 1 ? ` ×${n}` : ""}`,
      note: (n: number) => `${plural(n, "caractere oculto", "caracteres ocultos")} neste texto. Ao copiar, ${n === 1 ? "ele vai" : "eles vão"} junto.`,
    },
    // A post that repeats one already shared, on its approval card and in the share panel.
    repeat: {
      same: "Você já compartilhou este texto",
      similar: "Você compartilhou um texto muito parecido",
      line: (title: string, p: Platform, at: LocalMs) => `"${title}", ${FORMATS[p]}, ${monthDay(new Date(at))}.`,
      noRepost: `Você\u00a0marcou como "Não repostar".`,
    },
    // Short forms of the guides an AI app reads through `get_guide`; `request` is what the designer pastes into it.
    help: {
      guidesGroup: "Guias para IA",
      eyebrow: "Guia para IA",
      copyRequest: "Copiar pedido",
      requestNote: "Cole em um app de IA conectado ao Postbell. O\u00a0app lê\u00a0o\u00a0guia sozinho.",
      connect: "Conectar um app de IA",
      request: (id: GuideId) => `Me ajude com o guia "${id}" do Postbell. Leia com get_guide {"id": "${id}"} e combine as escolhas comigo antes de criar qualquer coisa.`,
      guides: {
        "brand-rules": {
          title: "Regras para uma marca",
          summary: "Seu app de IA sugere como devem ser as imagens e\u00a0os\u00a0textos de uma marca, e você decide.",
          steps: [
            { title: "O app de IA olha suas publicações", body: "Ele lê as publicações que você aprovou e as notas que você escreveu em outras." },
            { title: "Ele sugere regras curtas", body: "O que a marca é, suas imagens, seus textos e o que evitar. Você corrige as regras no chat." },
            { title: "Você aceita as regras", body: "A sugestão espera em Configurações da marca, em\u00a0Regras da marca, até você aceitar." },
            { title: "Novas publicações partem das regras", body: "Os apps de IA recebem as regras antes de criar uma publicação. Se nenhuma imagem servir, eles devem perguntar a\u00a0você." },
          ],
        },
        "carousel-pages": {
          title: "Páginas para um carrossel",
          summary: "Seu app de IA escreve as páginas, e o Postbell as\u00a0transforma em imagens com o design da\u00a0sua marca.",
          steps: [
            { title: "Você escolhe um design uma vez", body: "Em Configurações da marca, em Design das páginas. Sem escolha, o Postbell usa o design Foto." },
            { title: "Você planeja a publicação com o app de IA", body: "O tema, o número de páginas e as fotos. Uma\u00a0publicação tem no máximo 20\u00a0páginas." },
            { title: "O app de IA escreve e confere", body: "Ele envia os textos e as fotos, olha as páginas prontas e corrige os erros." },
            { title: "A publicação chega em Aprovação", body: "Lá você vê todas as páginas e pode alterar o texto e a foto. A\u00a0decisão é sua." },
          ],
        },
        "news-collector": {
          title: "Reunir notícias para uma marca",
          summary: "Seu app de IA percorre fontes e escreve rascunhos com o que escolhe.",
          steps: [
            { title: "Vocês decidem juntos", body: "O tema, o idioma, as publicações por dia e\u00a0de\u00a05 a\u00a020\u00a0fontes." },
            { title: "O app de IA escreve um script", body: "Ele roda no seu computador. O Postbell não o executa." },
            { title: "Você vê a lista", body: "As 30 melhores notícias chegam em uma lista curta com seus links." },
            { title: "Os rascunhos chegam em Aprovação", body: "O app abre antes a fonte original de cada notícia. A\u00a0decisão é sua." },
          ],
        },
        "phone-alerts": {
          title: "Aviso de aprovação no celular",
          summary: "Quando há publicações para aprovar, seu celular recebe só o número.",
          steps: [
            { title: "Você escolhe um app de celular", body: "Um app gratuito que mostra avisos. Você\u00a0mesmo instala." },
            { title: "O app de IA prepara um canal", body: "O nome é longo e aleatório. Não compartilhe: quem\u00a0souber pode ler os avisos." },
            { title: "O app de IA escreve um script", body: "Ele só conta as publicações em espera. Não\u00a0pode\u00a0alterá-las." },
            { title: "Você testa uma vez", body: "Se o aviso de teste chegar, escolha quando verificar. O computador precisa estar ligado." },
          ],
        },
      },
    },
    rules: {
      group: "Regras da marca",
      lead: "Apps de IA leem estas regras antes de criar uma publicação para esta marca.",
      names: { about: "Sobre a marca", pictures: "Imagens", sources: "De onde vêm as imagens", writing: "Textos", avoid: "O que evitar" },
      help: { about: "O que a marca é e com quem ela fala", pictures: "Como as imagens são, por exemplo fotos realistas à luz do dia", writing: "Tom, tamanho e palavras que a marca usa", avoid: "O que a marca nunca mostra nem diz" },
      sourcesHelp: "Se você não escolher nenhuma opção, os apps de IA perguntam a você toda vez.",
      sourceNames: { own: "Meus arquivos", web: "A internet", ai: "Feitas com IA" },
      askEachTime: "Perguntar a mim toda vez",
      proposal: "Um app de IA sugere uma mudança",
      now: (rule: string) => `Agora: ${rule}`,
      removes: "Remove esta regra",
      accept: "Usar",
      decline: "Não, obrigado",
      accepted: "As regras da marca mudaram.",
      declined: "Sugestão recusada.",
      changed: "Última mudança feita por um app de IA",
      undone: "A mudança foi desfeita.",
    },
    snippets: {
      group: "Textos salvos",
      add: "Adicionar um texto",
      help: "Textos que você usa sempre, como uma assinatura ou hashtags.",
      addButton: "Adicionar",
      edit: "Editar",
      name: "Nome",
      namePlaceholder: "Assinatura",
      nameEmpty: "Digite um nome.",
      nameTaken: "Já existe um texto com este nome.",
      text: "Texto",
      textEmpty: "Digite o texto.",
      always: "Apps de IA terminam cada publicação com isto",
      save: "Salvar",
      cancel: "Cancelar",
      remove: "Excluir",
      removed: (name: string) => `${name} excluído.`,
    },
    look: {
      group: "Design das páginas",
      start: "Estilo inicial",
      reset: "Descartar alterações",
      wasReset: "Alterações descartadas.",
      replaced: "O novo estilo substituiu suas alterações.",
      looks: { photo: "Foto", poster: "Pôster", book: "Livro" },
      size: "Tamanho da página",
      placement: "Posição da foto",
      placementHelp: "Em capas e páginas com foto grande",
      placements: { full: "Preenche a página", edge: "Até as bordas", framed: "Com margens" },
      font: "Fonte",
      fontMissing: "Esta fonte não está neste computador. Escolha outra.",
      colors: { paper: "Fundo", ink: "Texto", soft: "Crédito da foto", strong: "Fundo das páginas com número em destaque", onStrong: "Texto das páginas com número em destaque" },
      strongEdge: "Fundo das capas e páginas com número em destaque",
      onStrongEdge: "Texto das capas e páginas com número em destaque",
      darker: "Difícil de ler sobre este fundo. Tente uma cor mais escura.",
      lighter: "Difícil de ler sobre este fundo. Tente uma cor mais clara.",
      swatch: (name: string) => `Escolher cor: ${name}`,
      logo: "Logo nas capas",
      logoNone: "Sem logo",
      logoPick: "Escolher arquivo…",
      logoRemove: "Remover",
      logoInvalid: "O Postbell não consegue usar este arquivo. Escolha uma imagem PNG, JPG, WebP ou SVG de até 5\u00a0MB.",
      logoMissing: "O arquivo do logo não está mais na\u00a0pasta da marca. Escolha-o\u00a0de\u00a0novo.",
      logoFailed: (code: string) => coded("Não foi possível salvar o logo na pasta da marca. Verifique se a pasta não é somente leitura.", code),
      preview: "Prévia com páginas de exemplo",
      kinds: { cover: "Capa", photo: "Foto grande", "text-photo": "Texto e foto", number: "Número em destaque", "whole-photo": "Foto inteira", text: "Só texto" },
    },
    removeBrand: {
      title: (brand: string) => `Remover ${brand}?`,
      body: (accounts: number) =>
        `${accounts > 0 ? `A marca, ${accounts === 1 ? "a conta dela" : `as ${plural(accounts, "conta")} dela`} com as senhas salvas, o Histórico e o Quadro` : "A marca, o Histórico e o Quadro"} serão excluídos do Postbell para sempre. A pasta de conteúdo e os arquivos da marca não serão alterados.`,
      confirm: "Remover marca",
      cancel: "Cancelar",
    },
    accounts: {
      summary: (total: number, missing: number) =>
        missing === 0 ? `${plural(total, "conta")}.` : missing === total ? `${plural(total, "conta")} para adicionar.` : `${plural(total, "conta")}, ${count.format(missing)} ainda por adicionar.`,
      loading: "Carregando contas…",
      head: { network: "Plataforma", handle: "Usuário", email: "E-mail", passwordLabel: "Senha", twoStep: "2 etapas" },
      network: (n: Network) => ACCOUNT_NAMES[n],
      language: (l: Language) => LANGUAGE_NAMES[l],
      // A table cell. With the language, a Page is only «Facebook», so the language is not cut off.
      label: (n: Network, language: Language | null) => (language ? `${NETWORK_NAMES[n]} (${LANGUAGE_NAMES[language]})` : ACCOUNT_NAMES[n]),
      none: "–",
      // Table cell: whether the account has 2-step verification; empty when the user has not said.
      twoStepShort: (t: TwoStep | undefined) => (t === undefined ? "–" : t === "none" ? "Não" : "Sim"),
      twoStepName: (t: TwoStep) => TWO_STEP_NAMES[t],
      twoStepUnset: "Não definido",
      passwordHidden: "••••••••",
      via: (n: "instagram" | "facebook") => `Via ${NETWORK_NAMES[n]}`,
      viaProfile: "Pelo seu perfil do Facebook",
      openPage: "Abrir a Página",
      pageHint: "A Página não tem senha própria. Entre com seu perfil do\u00a0Facebook e depois troque para a Página.",
      unreadable: "Ilegível",
      codesStored: (n: number) => `${plural(n, "código")} no cofre`,
      vaultError: (code: string) => coded("Não foi possível abrir o cofre de senhas. Você ainda vê suas contas, mas não as senhas.", code),
      retry: "Tentar de novo",
      stepPassword: "1 · Pegar a senha",
      stepOpen: "2 · Abrir a plataforma",
      open: "Abrir plataforma",
      copy: "Copiar senha",
      show: "Mostrar senha",
      hide: "Ocultar senha",
      openNetwork: (n: Network) => `Abrir ${NETWORK_NAMES[n]}`,
      revealNote: "A senha some de novo após 30 segundos. Uma senha copiada também é apagada da área de transferência.",
      vaultErrorNote: "Para copiar a senha, é preciso abrir o cofre. Você ainda pode abrir a plataforma sem ela.",
      copied: "Senha copiada. Ela será apagada da área de transferência em 30 segundos.",
      copyFailed: (code: string) => coded("Não foi possível copiar a senha.", code),
      revealFailed: (code: string) => coded("Não foi possível ler a senha.", code),
      openFailed: (code: string) => coded("Não foi possível abrir a plataforma.", code),
      add: "Nova conta",
      emptyTitle: "Adicione sua primeira conta",
      emptyBody: "Cada publicação aparece na conta a que se destina.",
      eyebrowNew: "Adicionar conta",
      eyebrowEdit: "Editar conta",
      eyebrowView: "Conta",
      detail: { language: "Idioma", pageLink: "Página", opensIn: "Navegador", email: "E-mail", passwordLabel: "Senha", twoStep: "2 etapas", codes: "Backup", recoveryEmail: "Reserva", note: "Nota" },
      editDetails: "Editar detalhes",
      openLabel: (n: Network, handle: string) => `${NETWORK_NAMES[n]} ${handle}`,
      newTitle: (n: Network, language: Language | null) => `Adicionar ${n === "facebook" ? ACCOUNT_NAMES[n] : `conta do ${NETWORK_NAMES[n]}`}${language ? ` (${LANGUAGE_NAMES[language]})` : ""}`,
      // `name`: the handle, or a Page's name.
      editTitle: (name: string, n: Network) => `${name} · ${ACCOUNT_NAMES[n]}`,
      fieldNetwork: "Plataforma",
      fieldHandle: "Usuário",
      fieldPageName: "Nome da Página",
      fieldPageLink: "Link da Página",
      pageLinkEmpty: "Digite o link da Página. É o endereço que aparece quando a Página está aberta.",
      pageNote: "Uma Página não tem senha própria: você a abre pelo seu perfil do Facebook.",
      fieldLanguage: "Idioma do conteúdo",
      fieldOpensIn: "Navegador",
      defaultBrowser: "Navegador padrão",
      // «Brave, Initech»; `name` is null when the browser no longer has the profile.
      profile: (p: NamedProfile) => profileText(p),
      fieldEmail: "E-mail",
      fieldPassword: "Senha",
      fieldCodes: "Códigos de backup",
      passwordKeep: "Digite uma nova para trocar",
      codesKeep: (n: number) => (n === 1 ? "1 código no cofre. Digite um novo para substituí-lo." : `${plural(n, "código")} no cofre. Digite novos para substituí-los.`),
      codesPlaceholder: "Um código por linha",
      vaultNote: "A senha e os códigos ficam no cofre deste computador.",
      vaultWriteFailed: (code: string) => coded("Não foi possível gravar a senha no cofre, então a conta não foi salva.", code),
      vaultTooLarge: "A senha e os códigos não cabem no cofre. Remova alguns códigos.",
      vaultRemoveFailed: (code: string) => coded("A conta foi removida, mas a senha dela não pôde ser excluída do cofre.", code),
      fieldTwoStep: "Verificação em 2 etapas",
      fieldRecoveryEmail: "E-mail de recuperação",
      fieldNote: "Nota",
      optional: (label: string) => `${label} (opcional)`,
      handleEmpty: "Digite o usuário. É o nome com que você verá esta conta.",
      handleTaken: "Esta conta já foi adicionada.",
      languageTaken: (n: Network, by: string) => `${by} já é sua ${accountNoun(n)} neste idioma. Você\u00a0pode adicionar uma ${accountNoun(n)} por idioma.`,
      save: "Salvar conta",
      saveEdit: "Salvar",
      cancel: "Cancelar",
      removeOpen: "Remover conta…",
      added: (handle: string) => `${handle} adicionada.`,
      removed: (handle: string) => `${handle} removida.`,
    },
    removeAccount: {
      title: (handle: string, n: Network) => `Remover ${handle} · ${ACCOUNT_NAMES[n]}?`,
      body: (n: Network, hasTimes: boolean, secret: "password" | "codes" | null) =>
        `${removedParts(hasTimes, secret)} do Postbell para sempre. Nada muda no ${NETWORK_NAMES[n]} em si.`,
      confirm: "Remover conta",
      cancel: "Cancelar",
    },
    // Settings › Notifications and App (`settings/V1 · default`, `· change-open`).
    settings: {
      notifyGroup: "Notificações",
      notifyOnTime: "Avisar na hora de publicar",
      reminder: "Lembrar de publicações atrasadas",
      reminderNote: "O Postbell avisa quando uma publicação chega a este atraso.",
      reminderOption: (min: ReminderInterval) => `Após ${delay(min)}`,
      morning: "Enviar um resumo de manhã",
      morningNote: "Uma notificação com as publicações do dia.",
      morningTime: "Horário do resumo da manhã",
      appGroup: "App",
      language: "Idioma",
      languageSystem: "Igual ao Windows",
      startScreen: "Página inicial",
      startScreenOption: { home: "Início", last: "Onde você parou" } satisfies Record<StartScreen, string>,
      closeToTray: "Minimizar para a bandeja ao fechar",
      closeToTrayNote: "As notificações continuam.",
      shortcuts: "Atalhos de teclado",
      shortcutsNote: "No painel de compartilhamento, Ctrl+C copia a legenda, Ctrl+O abre a página de compartilhamento e Ctrl+Enter marca o post como compartilhado. No histórico, Ctrl+F pesquisa.",
      aiGroup: "Prepare publicações com IA",
      aiTerminalNote: "Execute uma vez em um terminal. Depois peça uma publicação. Ela aparece em Aprovação.",
      aiDesktopNote: "Em Settings > Developer > Edit Config, cole dentro de \"mcpServers\" e reinicie o Claude.",
      aiCopyCommand: "Copiar comando",
      aiCopyConfig: "Copiar configuração",
      aiAnywhere: "Permitir que apps de IA usem arquivos e pastas de todo o computador",
      aiAnywhereNote: "Um app de IA poderia copiar seus arquivos para qualquer pasta, inclusive as compartilhadas.",
      aiRules: "Permitir que apps de IA salvem as regras da marca que você aceitar no chat",
      aiRulesNote: "O Postbell não vê o seu chat e confia no que o app de IA diz. Você pode desfazer a última mudança nas configurações da marca.",
      launchAtLogin: "Abrir quando o Windows iniciar",
      launchAtLoginNote: "Abre em segundo plano.",
      launchAtLoginFailed: (code: string) => coded("Não foi possível salvar a opção de inicialização. Você pode ativar o Postbell em Configurações do Windows > Aplicativos > Inicialização.", code),
      launchAtLoginBlocked: "O Postbell está desativado nos apps de inicialização do Windows. Ative em Configurações > Aplicativos > Inicialização.",
      removeAll: "Excluir todos os dados",
      removeAllNote: "Desinstalar o Postbell pelo Windows mantém as senhas salvas. Exclua-as aqui antes.",
      removeAllOpen: "Excluir tudo…",
      removeAllButton: "Excluir tudo",
      removeAllTitle: "Excluir todos os dados?",
      removeAllBody: "Marcas, contas, senhas salvas e Histórico serão excluídos deste computador, e o Postbell fecha. As\u00a0pastas de\u00a0conteúdo não são alteradas. Isso não pode ser desfeito.",
      removeAllFailed: (code: string) => coded("Não foi possível excluir todos os dados.", code),
      recovery: "Não foi possível ler seus registros, então o resto das Configurações está desligado. Se você já exportou seus registros, importe esse arquivo para religar.",
      dataGroup: "Dados",
      data: "Marcas, contas, horários de publicação e Histórico",
      dataNote: "As senhas não entram. Para elas, faça o backup do cofre. O arquivo é salvo sem criptografia.",
      export: "Exportar…",
      import: "Importar…",
      exported: (name: string) => `Dados salvos: ${name}`,
      exportFailed: (code: string) => coded("Não foi possível salvar o arquivo.", code),
      importFailed: (code: string) => coded("Não foi possível abrir o arquivo.", code),
      importNotData: "Este arquivo não é de dados do Postbell. Escolha um arquivo que você salvou com Exportar.",
      importNewer: "Este arquivo é de uma versão mais nova do Postbell. Atualize o Postbell primeiro.",
      importTitle: "Importar dados?",
      importBody: "Suas marcas, contas, horários de publicação, Histórico e\u00a0configurações serão trocados pelos do arquivo. As\u00a0senhas e o backup do cofre não mudam.",
      importConfirm: "Importar",
      importCancel: "Cancelar",
      imported: "Dados importados.",
      on: "Ligado",
      off: "Desligado",
    },
    // Settings › Password vault and its two dialogs (`settings/V1 · backup-dialog`, `· restore-dialog`, `· restore-error`).
    backup: {
      group: "Cofre de senhas",
      row: "Cofre",
      rowNote: "As senhas ficam só neste computador.",
      // «Último backup: 3 de novembro»; another year adds it.
      last: (at: LocalMs, today: LocalDate) => {
        const day = dateOf(at);
        const date = monthDay(utc(day));
        return `Último backup: ${day.slice(0, 4) === today.slice(0, 4) ? date : withYear(date, day.slice(0, 4))}`;
      },
      never: "Nenhum backup ainda",
      save: "Fazer backup…",
      restore: "Restaurar backup…",
      saveTitle: "Fazer backup do cofre",
      saveBody: "Se você esquecer a senha do backup, não vai conseguir abri-lo. O Postbell não guarda essa senha.",
      passphrase: "Senha do backup",
      passphraseHint: "Pelo menos 12 caracteres.",
      passphraseAgain: "Digite a senha de novo",
      mismatch: "As senhas não são iguais.",
      empty: "O cofre não tem senhas para fazer backup.",
      saveButton: "Salvar backup…",
      saved: (n: number) => `Backup feito das senhas de ${plural(n, "conta")}.`,
      saveFailed: (code: string) => coded("Não foi possível salvar o backup.", code),
      restoreTitle: "Restaurar backup",
      restoreBody: "Nas contas que existem nos dois lugares, as senhas do\u00a0backup substituem as deste computador.",
      file: "Arquivo de backup",
      pick: "Escolher…",
      restoreButton: "Restaurar",
      unreadable: "Não foi possível abrir o backup. A senha está errada ou o arquivo está danificado. Nada mudou no cofre.",
      restored: (n: number, skipped: number) =>
        `Senhas de ${plural(n, "conta")} restauradas.${skipped > 0 ? ` ${plural(skipped, "conta")} do backup ${skipped === 1 ? "não está" : "não estão"} neste computador.` : ""}`,
      restoreFailed: (code: string) => coded("Não foi possível restaurar o backup. Nada mudou no cofre.", code),
      restorePartial: "Não foi possível restaurar o backup, e algumas contas podem ter ficado com as senhas do backup. Confira na página Contas.",
      pickFailed: (code: string) => coded("Não foi possível abrir o seletor de arquivos.", code),
      cancel: "Cancelar",
      // `accounts/V1 · backup-reminder`
      reminder: (kind: "new-account" | "changed-password") =>
        kind === "new-account"
          ? "A senha da conta nova não está no backup. Ela será perdida se você trocar de computador."
          : "Esta senha mudou desde o último backup, então o backup não a tem. Ela será perdida se você trocar de computador.",
      later: "Depois",
    },
    notice: { details: "Detalhes", hideDetails: "Ocultar detalhes" },
    folder: {
      tag: "Falha ao carregar",
      missingTitle: "Não foi possível acessar a pasta de conteúdo",
      missingBody: "A pasta pode ter sido movida, ou o disco dela pode não estar conectado.",
      unreadableTitle: "Não foi possível ler a pasta de conteúdo",
      unreadableBody: (code: string) => coded("Confira as permissões da pasta no Windows ou escolha outra pasta.", code),
      retry: "Tentar de novo",
      settings: "Abrir configurações da marca",
      emptyTitle: "Esperando conteúdo",
      emptyBody: "O conteúdo que você aprovar aparece aqui.",
      rejected: (n: number) => `${plural(n, "pacote")} não ${n === 1 ? "carregado" : "carregados"}.`,
      rejectedHelp: "Corrija ou troque estes pacotes na pasta da marca e escolha Tentar de novo.",
      rejectedItem: (dir: string, why: PackageRejection) => `${dir}: ${rejectionText(why)}`,
    },
    today: {
      groups: { late: "Atrasadas", upcoming: "A seguir", unscheduled: "Sem horário", finished: "Concluídas" } satisfies Record<keyof TodayGroups, string>,
      noTime: NO_TIME,
      due: TAGS.due,
      skipped: TAGS.skipped,
      scheduled: TAGS.scheduled,
      stale: TAGS.stale,
      fileMissing: TAGS.fileMissing,
      undo: "Desfazer",
      undoLabel: (title: string, format: string) => `Desfazer "${title}" (${format})`,
      emptyTitle: "Nenhuma publicação hoje",
      next: (at: LocalMs, today: LocalDate, brand?: string) => `A próxima publicação${brand === undefined ? "" : `, para ${brand},`} é ${dayOn(dateOf(at), today)} às ${clock(timeOf(at))}.`,
      later: (contents: number) => `A pasta tem ${plural(contents, "item", "itens")}.`,
      noNext: "Nenhuma outra publicação planejada.",
      skipEarlier: "Pular tudo antes de hoje",
      openCalendar: "Abrir calendário",
      setupNotice: "As notificações precisam de uma conta e de um horário de publicação.",
      setupAction: { "add-account": "Adicionar conta", "enter-times": "Definir horários" } satisfies Record<SetupStep, string>,
    },
    contents: {
      summary: (total: number, today: number) => (today ? `${plural(total, "item", "itens")}, ${count.format(today)} hoje.` : `${plural(total, "item", "itens")}.`),
      loading: "Carregando conteúdos…",
      groups: { today: "Hoje", planned: "Planejados", done: "Concluídos" } satisfies Record<ContentGroup, string>,
      shared: (done: number, total: number, scheduled: number) => `${done + scheduled} / ${total} feitas`,
      next: (s: Share, today: LocalDate) => {
        const time = s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : NO_TIME;
        if (s.status.kind === "late" && plannedDate(s) === today) return `Atrasada ${time}`;
        return `${dayWord(plannedDate(s), today)} ${time}`;
      },
      none: "–",
      tag: (t: ContentTag) => (t.kind === "late" ? `${t.count} em atraso` : t.kind === "file-missing" ? TAGS.fileMissing : t.kind === "due" ? TAGS.due : t.kind === "stale" ? TAGS.stale : TAGS.skipped),
      eyebrow: (file: ContentFile | null) =>
        file === null
          ? "Conteúdo · Texto"
          : file.kind === "video" ? ["Conteúdo", "Vídeo", ...(file.durationSec === undefined ? [] : [duration(file.durationSec)])].join(" · ") : "Conteúdo · Imagem",
      // A type sample in a text-only content's thumbnail.
      textTile: "Aa",
      sharesTitle: (done: number, total: number) => `Publicações · ${done} / ${total}`,
      shareLine: (s: Share) => (s.account ? `${s.account.handle} · ${FORMATS[s.platform]}` : `${FORMATS[s.platform]} · sem conta`),
      late: "Atrasada",
      done: "Compartilhada",
      goLate: (p: Platform) => `Ir para a publicação atrasada (${FORMATS[p]})`,
      goNext: (p: Platform) => `Ir para a próxima publicação (${FORMATS[p]})`,
      skipLeft: "Pular as publicações restantes",
      skipLeftNote: "Desfazer no\u00a0Histórico.",
    },
    calendar: {
      summary: (total: number, finished: number) =>
        `${plural(total, "publicação", "publicações")} nesta semana, ${finished ? `${count.format(finished)} ${finished === 1 ? "concluída" : "concluídas"}` : "nenhuma concluída ainda"}.`,
      loading: "Carregando calendário…",
      waiting: (n: number) => `${plural(n, "item", "itens")} desta semana ${n === 1 ? "não aparece" : "não aparecem"} até você ${n === 1 ? "aprová-lo" : "aprová-los"} na página Aprovação.`,
      range: (first: LocalDate, last: LocalDate) => dateRange(first, last, true),
      day: (date: LocalDate) => {
        const d = utc(date);
        return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
      },
      today: "hoje",
      previous: "Semana anterior",
      next: "Próxima semana",
      thisWeek: "Hoje",
      emptyTitle: "Nada nesta semana",
      emptyBody: "Use as setas para ir a outra semana.",
      noTime: "Sem hora",
      status: { late: "atrasada", due: "na hora", done: "feita", skipped: "pulada", scheduled: "agendada", stale: "mudar lá" } satisfies Record<Exclude<Share["status"]["kind"], "upcoming"> | "stale", string>,
    },
    approval: {
      summary: (total: number, pending: number, revision: number) => {
        const parts = [plural(total, "item", "itens")];
        if (pending) parts.push(`${count.format(pending)} ${TALLY_WORDS.pending()}`);
        if (revision) parts.push(`${count.format(revision)} ${TALLY_WORDS.revision()}`);
        return `${parts.join(", ")}.`;
      },
      loading: "Carregando semanas…",
      // «Esta semana · 9 a 15 de novembro», «Próxima semana · 16 a 22 de novembro», then «23 a 29 de novembro»; another year adds it.
      week: (start: LocalDate, offset: number, today: LocalDate) => {
        const range = dateRange(start, weekOf(start)[6]!, start.slice(0, 4) !== today.slice(0, 4));
        return offset === 0 ? `Esta semana · ${range}` : offset === 1 ? `Próxima semana · ${range}` : range;
      },
      // Zeros are left out.
      tally: (t: Readonly<Record<Standing, number>>) => STANDINGS.filter((k) => t[k]).map((k) => `${count.format(t[k])} ${TALLY_WORDS[k](t[k])}`).join(", "),
      mix: (m: Readonly<Record<Rights, number>>) => RIGHTS.filter((k) => m[k]).map((k) => `${count.format(m[k])} ${MIX_WORDS[k](m[k])}`).join(", "),
      rights: RIGHTS_NAMES,
      risk: "Risco",
      repeat: "Repetido",
      status: STATUS,
      emptyTitle: "Nada nas próximas semanas",
      emptyBody: "O conteúdo novo que chegar à pasta fica aqui, esperando sua aprovação.",
      // Moving an item to another day: the row's menu, its day grid, the box beside a dragged row and the toast.
      move: {
        menu: "Mover para outro dia…",
        to: (day: LocalDate) => {
          const d = utc(day);
          return `Mover para ${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
        },
        // «novembro-dezembro»; a grid within one month names it alone.
        months: (first: LocalDate, last: LocalDate) => {
          const [a, b] = [MONTHS[utc(first).getUTCMonth()] ?? "", MONTHS[utc(last).getUTCMonth()] ?? ""];
          return a === b ? a : `${a}-${b}`;
        },
        weekdays: ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"],
        day: (day: LocalDate, current: boolean) => (current ? `${capitalize(fullDay(utc(day)))}, dia atual` : capitalize(fullDay(utc(day)))),
        moved: (day: LocalDate) => `Movido para ${fullDay(utc(day))}.`,
        // The card may not be open, so a change from outside says what to do on the list.
        failed: (code: WriteFailure) =>
          coded(`Não foi possível mover o item. ${code === "decision-changed" || code === "package-changed" ? "Ele mudou fora desta janela. A lista já está atualizada, então mova de novo." : decisionWhy(code)}`, code),
        undo: "Desfazer",
      },
      card: {
        // «dom, 22 nov · X e Instagram».
        eyebrow: (day: LocalDate, networks: readonly Network[]) => {
          // Three names would not fit the panel's top line, and the card's sections name them.
          const d = utc(day);
          return `${shortDay(d)} · ${networks.length > 2 ? `${networks.length} plataformas` : andList(networks.map((n) => NETWORK_NAMES[n]))}`;
        },
        meta: (rights: Rights | null, review: Review) => [...(rights ? [RIGHTS_NAMES[rights]] : []), STATUS[review.kind]].join(" · "),
        works: "Imagens",
        // «1. Entrance Ticket (Mz 456), 1922»; a missing title or year is left out.
        work: (n: number, w: Work) => `${n}. ${[w.title, w.year].filter(Boolean).join(", ")}`,
        page: (n: number, title: string | null) => (title === null ? fileName({ role: "page", n, part: null }) : `${n}. ${title}`),
        credit: (w: Work, rights: Rights | null) => [w.maker, w.source, rights && RIGHTS_NAMES[rights]].filter(Boolean).join(" · "),
        // «Fonte ausente», «Ano e fonte ausentes».
        missing: (fields: readonly CreditField[]) => capitalize(`${andList(fields.map((f) => CREDIT_FIELDS[f]))} ${fields.length === 1 ? "ausente" : "ausentes"}`),
        section: sectionName,
        post: postName,
        reply: replyName,
        title: "Título",
        // Only an image carousel has pages; X's own files, a video with its cover or one file do not.
        pages: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "Arquivo" : carousel(p, files) ? "Páginas" : "Arquivos"),
        preview: "Prévia aproximada",
        previewHint: (p: Preview) => {
          const may = "o recorte real pode ser diferente.";
          switch (p.kind) {
            case "profile":
              return `A primeira página é cortada em 3:4 na grade do perfil, e os posts fixados ficam na frente; ${may}`;
            case "row":
              return "O Threads alinha as páginas em uma fileira, e você rola para o lado para ver o resto; o tamanho real pode ser diferente.";
            case "grid": {
              const name = NETWORK_NAMES[p.network];
              if (p.count === 1) return `O ${name} mostra uma imagem quase no formato original; ${may}`;
              if (p.network === "facebook") {
                if (p.count === 2) return `O Facebook põe as duas imagens lado a lado; ${may}`;
                if (p.count < 5) return `O Facebook mostra a primeira imagem acima ${p.count === 3 ? "das outras duas" : "das outras três"}; ${may}`;
                return p.count === 5 ? `O Facebook mostra as cinco imagens, duas em cima e três embaixo; ${may}` : `O Facebook mostra as cinco primeiras imagens, duas em cima e três embaixo, e põe +${p.more ?? 0} na quinta; ${may}`;
              }
              if (p.count === 2) return `O ${name} põe as duas imagens lado a lado e as corta; ${may}`;
              return p.count === 3 ? `O ${name} mostra a primeira imagem à esquerda e as outras duas empilhadas à direita, cortadas; ${may}` : `O ${name} organiza quatro imagens em uma grade 2×2 e as corta; ${may}`;
            }
          }
        },
        pageCount: (p: EntryPlatform, files: readonly ContentFile[]) => (files.length === 1 ? "" : carousel(p, files) ? plural(files.length, "página") : plural(files.length, "arquivo")),
        odd: (pages: readonly number[]) =>
          pages.length === 1
            ? `A página ${pages[0]} tem um formato diferente. O Instagram aplica a todas as páginas a orientação que você escolher, então ela será cortada.`
            : `As páginas ${andList(pages.map(String))} têm um formato diferente. O Instagram aplica a todas as páginas a orientação que você escolher, então elas serão cortadas.`,
        // A page of another shape, cropped in Postbell: the card's buttons and line, and the crop window.
        crop: {
          button: (n: number) => `Cortar a página ${n}`,
          cropped: (pages: readonly number[]) =>
            pages.length === 1 ? `A\u00a0página ${pages[0]} está cortada no\u00a0formato da\u00a0primeira.` : `As\u00a0páginas ${andList(pages.map(String))} estão cortadas no\u00a0formato da\u00a0primeira.`,
          title: (n: number) => `Cortar a página ${n}`,
          body: "O\u00a0Instagram mostra todas as\u00a0páginas no\u00a0formato da\u00a0primeira. Arraste o\u00a0quadro ou\u00a0os\u00a0cantos dele, ou\u00a0use as\u00a0setas, +\u00a0e\u00a0−.",
          area: "Área de corte",
          save: "Salvar",
          remove: "Remover corte",
          cancel: "Cancelar",
          failed: "Não foi possível salvar o corte.",
          unreadable: "Não foi possível ler a imagem.",
        },
        alts: "Texto alternativo",
        // «Capa · Instagram», «Imagem 1 · X e Instagram», a work's second picture «Imagem 1b · X».
        alt: (name: AltName, networks: readonly Network[], others: readonly Network[]) => `${fileName(name)} · ${postedOn(networks, others)}`,
        // «3 / 4 imagens · 113 / 280», «5 / 5 hashtags · 590 / 2.200», «11 páginas · 96 caracteres».
        count: (f: CardText) => counts(f).map(([part]) => part).join(" · "),
        // The counts over their limit, as `count` writes them.
        over: (f: CardText) => counts(f).flatMap(([part, over]) => (over ? [part] : [])),
        oneTopic: (tags: Limited) => `Só ${count.format(tags.max)} das ${count.format(tags.n)} hashtags ${tags.max === 1 ? "vira" : "viram"} tópico no Threads.`,
        copy: "Copiar",
      },
      // A platform left out of the sharing: the section header's button, the line the section becomes, the bar's line.
      skip: {
        skip: (p: EntryPlatform) => `Pular ${sectionName(p)}`,
        undo: "Desfazer",
        line: (p: EntryPlatform) => `Este item não será compartilhado ${inSection(p)}.`,
        // «Se você aprovar, ele será compartilhado só no X e no Instagram.»
        only: (shared: readonly EntryPlatform[]) => `Se você aprovar, ele será compartilhado só\u00a0${andList(shared.map(inSection))}.`,
        failed: (p: EntryPlatform, skip: boolean) => (skip ? `Não foi possível pular ${sectionName(p)}.` : "Não foi possível desfazer."),
      },
      // A package changed since its approval or a change request: the block on top, the marks on the works, the files and the texts.
      changed: {
        title: (since: Since) => ({ approved: "Alterado depois da sua aprovação", revision: "Alterado depois do seu pedido de alterações", opened: "Alterado enquanto você estava com ele aberto" })[since],
        // «As páginas 2 e 4 mudaram enquanto esta publicação estava aberta. …»; without a picture, only that it changed.
        whileOpen: (names: readonly TargetPlace[], more: boolean) =>
          names.length === 0
            ? "Alterado enquanto você estava com ele aberto"
            : `${placeNames(names)} ${names.length === 1 ? "mudou" : "mudaram"} enquanto esta publicação estava aberta.${more ? " Outras partes também mudaram." : ""}`,
        // «O produtor alterou 1 imagem, 2 textos e outros detalhes.»; without the manifest before, only that it changed.
        body: ({ since, summary }: CardChanges) => {
          const parts = summary
            ? [
                ...(summary.pictures ? [plural(summary.pictures, "imagem", "imagens")] : []),
                ...(summary.videos ? [plural(summary.videos, "vídeo")] : []),
                ...(summary.texts ? [plural(summary.texts, "texto")] : []),
                ...(summary.other ? ["outros detalhes"] : []),
              ]
            : [];
          const what = parts.length > 0 ? `O produtor alterou ${andList(parts)}.` : "O produtor alterou o conteúdo.";
          return { approved: `${what} Ele não será compartilhado até você aprovar de novo.`, revision: what, opened: `${what} Leia de novo antes de decidir.` }[since];
        },
        file: "Arquivo alterado",
        // «Mudanças em: Capa e Página de notas 2.»
        pages: (names: readonly AltName[]) => `Mudanças em: ${andList(names.map(fileName))}.`,
        before: (since: Since) => ({ approved: "A versão que você aprovou", revision: "A versão que você pediu para alterar", opened: "A versão que você abriu" })[since],
      },
      // «Histórico de decisões» at the card's end, newest first.
      history: {
        title: "Histórico de decisões",
        line: (kind: HistoryLine["kind"]) => (kind === "undo" ? "Você desfez a decisão" : DECIDED[kind]),
        // «hoje às 14:20 · versão 2»; an undo has only its time.
        meta: (at: LocalMs, today: LocalDate, version: number | null) => (version === null ? decidedAt(at, today) : `${decidedAt(at, today)} · versão ${version}`),
        // A note whose part is no longer on the card, as when the producer removed a picture.
        gone: "Uma parte que não está mais no cartão",
        note: (place: string, body: string) => `${place}: ${body}`,
      },
      // A post's images shown large in place of the approval list.
      // What a page of the post shows, for the designer to change.
      page: {
        text: "Texto",
        number: "Número em destaque",
        credit: "Crédito da foto",
        kind: "Tipo de página",
        photo: "Foto",
        zoom: "Tamanho da foto",
        dragHint: "Arraste a foto na página para movê-la.",
        photoArea: "Posição da foto. As setas movem a foto; mais e menos mudam o tamanho.",
        pick: "Escolher foto…",
        pickOther: "Escolher outra foto…",
        larger: (px: number) => `Escolha uma foto com pelo menos ${count.format(px)}\u00a0px de largura.`,
        photoInvalid: "O Postbell não consegue usar este arquivo. Escolha uma foto PNG, JPG ou WebP de até 40\u00a0MB.",
        revert: "Desfazer alterações",
        restore: "Refazer alterações",
        corrected: "Alterada",
        // Under the text of a page that has none yet; `whole` is the kind of page that needs none.
        write: (whole: string) => `Escreva o texto da página. Para deixar a página sem texto, escolha o tipo "${whole}".`,
        missing: { text: "Esta página precisa de um texto.", number: "Esta página precisa de um número em destaque.", photo: "Este tipo de página precisa de uma foto." } satisfies Record<Missing, string>,
        trouble: {
          font: "A fonte destas páginas não está neste computador, por isso elas não podem ser alteradas aqui.",
          photo: "Não foi possível abrir a foto. Escolha outra.",
          logo: "Não foi possível abrir o logo destas páginas, por isso elas não podem ser alteradas aqui.",
        } satisfies Record<Trouble, string>,
        // Why no decision can be taken yet.
        // The pages that wait for their text; a decision can be taken once they have it.
        textless: (pages: readonly number[]) => `Falta o texto ${pages.length === 1 ? "da página" : "das páginas"} ${andList(pages.map(String))}.`,
        unfinished: (n: number, why: Exclude<Missing, "text"> | Trouble) => ({ number: `A página ${n} não tem número em destaque.`, photo: `A página ${n} não tem foto.`, font: `A página ${n} não pode ser desenhada neste computador.`, logo: `A página ${n} não pode ser desenhada neste computador.` })[why],
        lost: (pages: readonly number[]) => `${pageNames(pages)} ${pages.length === 1 ? "mudou" : "mudaram"} fora desta janela, por isso as alterações que você fez ${pages.length === 1 ? "nela" : "nelas"} não foram mantidas.`,
        lostText: (n: number) => `O que você escreveu na página ${n} antes de ela mudar fora desta janela`,
      },
      large: {
        pages: "Páginas",
        open: (name: string) => `${name}, ver em tamanho grande`,
        // Under the post's title while one image shows, with the name its notes carry.
        of: ({ n, place: p }: CardPicture, name: string, total: number) => (p.kind === "file" && p.name.role === "page" ? `Página ${p.name.n} de ${total}` : `${name} · ${n} de ${total}`),
        // The mark of an image with notes, in its button's name and tooltip.
        notes: (n: number) => plural(n, "nota"),
        backToList: "Voltar à lista de aprovação",
        backToAll: (drawn: boolean) => (drawn ? "Voltar a todas as páginas" : "Voltar a todas as imagens"),
        check: (c: PageCheck): string => {
          switch (c.code) {
            case "overflow":
              return { text: "O texto não cabe na página.", number: "O número grande não cabe na página.", credit: "O crédito da foto não cabe na página." }[c.part];
            case "contrast":
              return { text: "O texto está difícil de ler sobre este fundo.", number: "O número grande está difícil de ler sobre este fundo.", credit: "O crédito da foto está difícil de ler sobre este fundo." }[c.part];
            case "credit":
              return "A foto não tem crédito.";
            case "cut":
              return `O corte tirou ${c.value}% do assunto principal.`;
            case "covered":
              return `O texto cobre ${c.value}% do assunto principal.`;
            case "soft":
              return `A foto é pequena demais para esta página. Foi\u00a0ampliada ${count.format(c.value)}\u00a0vezes e pode ficar borrada.`;
            case "small-photo":
              return "A foto ocupa pouco espaço nesta página.";
          }
        },
      },
      // A note tied to a part of the card, written with the next decision.
      notes: {
        target: "Nota sobre",
        // The card's own names, the platform first: «Imagem 2», «X · Resposta 1», «Alt · Capa · Instagram».
        place: (p: TargetPlace): string => {
          switch (p.kind) {
            case "content":
              return "O item inteiro";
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
        add: "Adicionar nota",
        pending: (n: number, pages: readonly number[]) => {
          const parts = [...(n > 0 ? [plural(n, "nota")] : []), ...(pages.length > 0 ? [`${pages.length === 1 ? "sua alteração na página" : "suas alterações nas páginas"} ${andList(pages.map(String))}`] : [])];
          return `${capitalize(parts.join(" e "))} ${n + pages.length === 1 ? "será salva" : "serão salvas"} com sua decisão.`;
        },
        // The way out: a decision takes no more notes once it is given.
        full: `Você chegou ao limite de ${NOTE_LIMITS.count} notas. Exclua uma para adicionar outra.`,
        label: "Sua nota",
        remove: "Excluir",
      },
      showWeek: "Mostrar",
      hideWeek: "Ocultar",
      decision: {
        approve: "Aprovar",
        // A package changed since its approval.
        reapprove: "Aprovar de novo",
        // Why Approve stays closed: the credit check (`contracts/README.md`).
        blocked: (gap: CreditGap) => {
          if (gap.kind === "no-works") return "O conteúdo não lista obras para creditar. Aprovar\u00a0só\u00a0é\u00a0liberado quando o produtor as incluir.";
          const [one] = gap.works;
          if (gap.works.length === 1 && one) return `A imagem ${one.n} está sem ${andList(one.fields.map((f) => CREDIT_FIELDS[f]))}. Aprovar só é liberado quando ${one.fields.length === 1 ? "esse dado for incluído" : "esses dados forem incluídos"}.`;
          return `As imagens ${andList(gap.works.map((w) => String(w.n)))} estão sem dados de crédito. Aprovar só é liberado quando forem incluídos.`;
        },
        revise: "Pedir alterações",
        hold: "Pôr em espera",
        undo: "Desfazer decisão",
        retry: "Tentar de novo",
        cancel: "Cancelar",
        busy: { approved: "Aprovando", revision: "Salvando", held: "Salvando", undo: "Desfazendo" },
        // While the files' fingerprint is taken.
        reading: (done: number, total: number) => `Lendo arquivos: ${count.format(done)} / ${count.format(total)}`,
        decided: (state: keyof typeof DECIDED, at: LocalMs, today: LocalDate) => `${DECIDED[state]} ${decidedOn(at, today)}.`,
        failed: { approved: "Não foi possível salvar a aprovação.", revision: "Não foi possível salvar a decisão.", held: "Não foi possível salvar a decisão.", undo: "Não foi possível desfazer a decisão." },
        why: decisionWhy,
        newer: "A decisão deste item foi tomada em uma versão mais nova do Postbell, então não dá para alterá-la aqui.",
      },
    },
    board: {
      general: "Geral",
      pick: "Quadro",
      addCard: "Adicionar cartão",
      addFrame: "Adicionar moldura",
      addImage: "Adicionar imagem",
      flip: "Espelhar",
      imageLabel: "Imagem",
      imageFailed: (name: string) => `Não foi possível adicionar ${name}: só PNG, JPEG, WebP ou GIF de até 40 MB e 150 megapixels.`,
      dropLink: "O Postbell não baixa imagens: salve primeiro, ou copie e cole aqui com Ctrl+V.",
      dismiss: "Fechar",
      aiWon: "Um app de IA mudou este quadro no mesmo momento, e sua última mudança não foi salva. Ctrl+Z a traz de volta.",
      request: "Pedir uma publicação",
      unrequest: "Desfazer o pedido",
      requested: "Pedida",
      inApproval: "Em Aprovação",
      inApprovalLabel: "Abrir a publicação em Aprovação",
      requestCopied: "Pedido copiado. Cole no seu app de IA.",
      requestFailed: "Não foi possível copiar o pedido. Tente de novo.",
      requestText: (kind: "card" | "frame", name: string, label: string, board: string, item: string) =>
        `Crie uma publicação no Postbell a partir ${kind === "card" ? "do cartão" : "da moldura"} “${name}” do quadro ${label}. Leia o quadro com read_board {"board": "${board}"} e depois escreva a publicação com create_post para ${board === "general" ? "a marca adequada (list_brands)" : `a marca "${board}"`}, com "from_board": {"board": "${board}", "item": "${item}"}.`,
      zoomIn: "Aumentar zoom",
      zoomOut: "Diminuir zoom",
      fit: "Ajustar",
      rename: "Renomear",
      edit: "Editar",
      duplicate: "Duplicar",
      zoomToSelection: "Aproximar da seleção",
      remove: "Excluir",
      selectAll: "Selecionar tudo",
      copy: "Copiar",
      cut: "Recortar",
      paste: "Colar",
      color: "Cor",
      colors: { none: "Sem cor", red: "Vermelho", yellow: "Amarelo", green: "Verde", purple: "Roxo" },
      align: "Alinhar",
      alignLeft: "À esquerda",
      alignCenter: "Centralizar na horizontal",
      alignRight: "À direita",
      alignTop: "Em cima",
      alignMiddle: "Centralizar na vertical",
      alignBottom: "Embaixo",
      distributeX: "Distribuir na horizontal",
      distributeY: "Distribuir na vertical",
      front: "Trazer para a frente",
      back: "Enviar para trás",
      moveTo: "Mover para outro quadro",
      copyTo: "Copiar para outro quadro",
      sent: (n: number, board: string, moved: boolean) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "item" : "itens"} ${moved ? (n === 1 ? "movido" : "movidos") : n === 1 ? "copiado" : "copiados"} para ${board}.`,
      sendFailed: "Não foi possível gravar os itens no outro quadro; nada mudou aqui.",
      find: "Buscar no quadro",
      findPlaceholder: "Buscar",
      findCount: (at: number, total: number) => (total === 0 ? "Nenhum resultado" : `${at}/${total}`),
      cardPlaceholder: "Escreva uma ideia",
      framePlaceholder: "Grupo sem nome",
      frameHint: "Arraste para mover · Clique duas vezes ou Enter para renomear",
      ai: "IA",
      aiLabel: "Adicionado por um app de IA",
      cardLabel: "Cartão de ideia",
      frameLabel: "Grupo",
      emptyTitle: "Ideias para as próximas publicações",
      emptyBody: "Adicione cartões e\u00a0imagens, agrupe-os\u00a0em\u00a0molduras, ou\u00a0peça a\u00a0um\u00a0app de\u00a0IA\u00a0para preencher este quadro. Nada\u00a0em\u00a0um\u00a0quadro é\u00a0compartilhado.",
      hint: "Arraste com Espaço ou o botão do meio para se mover · Ctrl + roda dá zoom · Ctrl+Z desfaz · Solte ou cole imagens",
      loading: "Abrindo o quadro…",
      failed: "Não foi possível abrir este quadro.",
      saveFailed: "Não foi possível salvar o quadro.",
      removeFailed: (code: string) => coded("Não foi possível excluir o quadro da marca.", code),
      retry: "Tentar de novo",
    },
    history: {
      summary: (total: number, skipped: number) =>
        skipped ? `${plural(total, "publicação", "publicações")}, ${count.format(skipped)} ${skipped === 1 ? "pulada" : "puladas"}.` : `${plural(total, "publicação", "publicações")}.`,
      loading: "Carregando histórico…",
      emptyTitle: "Nenhum histórico ainda",
      emptyBody: "As publicações que você compartilhar ou pular aparecem aqui.",
      filterLabel: "Status",
      exportCsv: "Exportar CSV",
      // Columns of the CSV file; «;» where Excel expects it for this language.
      csv: { header: ["Dia", "Hora", "Status", "Formato", "Marca", "Título", "Link do post", "Marcado em"], shared: "Compartilhado", skipped: "Pulado", scheduled: "Agendado", separator: ";", file: (day: LocalDate) => `postbell-historico-${day}.csv` },
      searchLabel: "Pesquisar",
      searchPlaceholder: "Pesquisar título, marca ou plataforma",
      noResults: (q: string) => `Nenhum post corresponde a “${q}”.`,
      filters: { all: "Todos os status", done: "Compartilhadas", skipped: "Puladas" } satisfies Record<HistoryFilter, string>,
      noMatch: { all: "", done: "Nada compartilhado ainda.", skipped: "Nada pulado ainda." } satisfies Record<HistoryFilter, string>,
      // «Hoje», «Ontem · terça-feira, 10 de novembro», else «Segunda-feira, 9 de novembro».
      day: (day: LocalDate, today: LocalDate) => {
        const diff = daysFrom(today, day);
        const full = capitalize(fullDay(utc(day)));
        return diff === 0 ? "Hoje" : diff === -1 ? `Ontem · ${fullDay(utc(day))}` : full;
      },
      marked: (status: ShareRecord["status"] | "scheduled", at: LocalMs) => `Marcada como ${status === "skipped" ? "pulada" : status === "scheduled" ? "agendada" : "compartilhada"} em ${monthDay(new Date(at))} às ${clock(timeOf(at))}`,
      gone: "Ausente",
      undone: "Desfeito.",
      post: "Publicação",
      postLabel: (title: string, format: string) => `Abrir a publicação "${title}" (${format})`,
      menuLabel: (title: string, format: string) => `Mais ações para "${title}" (${format})`,
      openPost: "Abrir publicação",
      noRepost: `Marcar como "Não repostar"`,
      clearMark: "Remover marca",
      tag: "Não repostar",
      repostMarked: `Marcada como "Não repostar".`,
      repostCleared: "Marca removida.",
      openFailed: "Não foi possível abrir a publicação.",
      more: (hidden: number) => `Mostrar anteriores (${plural(hidden, "registro")})`,
    },
    home: {
      emptyBody: "Abra o calendário de uma marca para ver a semana.",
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
      late: (minutes: number, handle: string, platform: Platform) => `Atraso de ${delay(minutes)}: ${handle} · ${FORMATS[platform]}`,
      format: (platform: Platform) => FORMATS[platform],
      open: "Abrir",
      openHome: "Abrir Início",
      snooze: "Adiar 15 min",
      many: "Hora de {n} publicações",
      digest: (n: number) => (n === 1 ? "Hoje, 1 publicação" : `Hoje, ${n} publicações`),
    },
    tray: {
      labels: {
        open: "Abrir o Postbell",
        quit: "Sair",
        tooltip: "Postbell",
        hiddenTitle: "O Postbell está rodando em segundo plano",
        hiddenBody: "Você continua recebendo notificações. Para sair, clique com o botão direito no ícone do Postbell na bandeja do sistema e escolha Sair.",
      },
      // The tray menu's first line: late posts and the next one today.
      status: (late: number, next: { readonly time: string; readonly format: string } | null) => {
        const parts = [late ? `${count.format(late)} atrasados` : "", next ? `Próximo: ${next.time}, ${next.format}` : ""].filter(Boolean);
        return parts.length ? parts.join(" · ") : "Nada mais para compartilhar hoje";
      },
    },
    session: {
      start: "Agendar a semana",
      eyebrow: (n: number, total: number, s: Share) => `${n} de ${total} · ${s.account ? `${s.account.handle} · ` : ""}${SHORT_FORMATS[s.platform]}`,
      when: (p: PlannedAt) => (p.kind === "at" ? `${capitalize(fullDay(utc(dateOf(p.at))))}, ${clock(timeOf(p.at))}` : `${capitalize(fullDay(utc(p.date)))}, sem horário`),
      shortWhen: (p: PlannedAt) => (p.kind === "at" ? `${shortDay(utc(dateOf(p.at)))}, ${clock(timeOf(p.at))}` : `${shortDay(utc(p.date))}`),
      later: "Depois",
      endTitle: "Semana pronta",
      endBody: (n: number) => (n === 0 ? "Nenhuma publicação para agendar nesta semana." : n === 1 ? "1 publicação espera na plataforma dela." : `${n} publicações esperam nas plataformas delas.`),
      // Posts of the week no platform takes ahead of time.
      left: "Para compartilhar à mão",
      exit: "Voltar ao Postbell",
    },
    share: {
      eyebrow: (s: Share) =>
        [
          ...(s.account ? [s.account.handle, SHORT_FORMATS[s.platform]] : [SHORT_FORMATS[s.platform], "sem conta"]),
          s.plannedAt.kind === "at" ? clock(timeOf(s.plannedAt.at)) : "sem horário",
        ].join(" · "),
      late: (minutes: number) => `${delay(minutes)} de atraso`,
      noTime: "Sem hora",
      done: (t: TimeOfDay) => `Compartilhada · ${clock(t)}`,
      skipped: (t: TimeOfDay) => `Pulada · ${clock(t)}`,
      noTimeNotice: (platform: Platform) => `Nenhum horário de publicação definido para ${FORMATS[platform]}.`,
      addTime: "Definir horário",
      fileLine: (file: ContentFile, size: number | null) => {
        const name = file.path.slice(file.path.lastIndexOf("/") + 1);
        if (size === null) return `${name} · não encontrado`;
        const shape = file.kind === "video" && file.durationSec !== undefined ? duration(file.durationSec) : `${file.width} x ${file.height}`;
        return [name, shape, fileSize(size)].join(" · ");
      },
      steps: {
        prepare: (n: number) => `${n} · Preparar`,
        post: (n: number, post: number) => `${n} · Post ${post}`,
        reply: (n: number, reply: number) => `${n} · Resposta ${reply}`,
        share: (n: number) => `${n} · Compartilhar`,
        mark: (n: number) => `${n} · Marcar`,
      },
      // Threads takes every post in one window; X and Bluesky take each reply under the one before.
      threadHint: (post: number, posts: number) =>
        post < posts
          ? `Adicione abaixo do Post ${post - 1}, na mesma janela.`
          : `Adicione abaixo do Post ${post - 1} e compartilhe ${posts === 2 ? "os dois" : posts === 3 ? "os três" : "todos"} de uma vez.`,
      replyHint: (reply: number) => (reply === 1 ? "Publique como resposta ao post." : `Publique como resposta à Resposta ${reply - 1}.`),
      copy: "Copiar legenda",
      reveal: "Mostrar na pasta",
      revealMany: "Mostrar na pasta",
      copyFiles: (n: number) => (n === 1 ? "Copiar arquivo" : "Copiar arquivos"),
      dragOut: (n: number) => (n === 1 ? "Arraste para o navegador" : "Arraste todos para o navegador"),
      dragHint: (n: number) => (n === 1 ? "Você também pode arrastar o arquivo para o navegador." : "Você também pode arrastar os arquivos juntos para o navegador."),
      // A cropped page's row: its copy is in Postbell's data folder, which «Show in folder» opens.
      cropped: "Cortada como a primeira página",
      item: fileLabel,
      copyAlt: "Copiar",
      missingFiles: missingLabels,
      openPage: (name: string) => `Abrir a Página ${name}`,
      opensIn: (p: NamedProfile) => (p.name === null ? "O perfil de navegador desta conta não foi encontrado." : `Abre em ${profileText(p)}.`),
      open: (handle: string, platform: Platform) => `Abrir ${NETWORK_NAMES[networkOf(platform)]} como ${handle}`,
      accountCheck: (handle: string, platform: Platform) => `Confira se você entrou no ${NETWORK_NAMES[networkOf(platform)]} como ${handle}.`,
      checks: {
        failed: failedCheck,
        passed: (measures: readonly Measure[]) => `${capitalize(andList(measures.map((m) => MEASURES[m])))} ${measures.length === 1 ? "está dentro do limite" : "estão dentro dos limites"}.`,
        aiLabel: (s: AiSwitch) => AI_CONTROLS[s.control](s.name) + (s.phoneOnly ? " (só no app do celular)" : ""),
        page: (name: string) => `Publique como ${name}, não como seu perfil.`,
        pageSwitches: (aiLabel: boolean) => (aiLabel ? 'Ative "Rótulo de IA" e desative "Compartilhar no story" e "Impulsionar".' : 'Desative "Rótulo de IA", "Compartilhar no story" e "Impulsionar".'),
        noCrosspost: (platform: Platform) => (platform === "threads" ? "Não compartilhe também no Instagram nem no Facebook." : 'Desative "Compartilhar no Facebook" e\u00a0"Compartilhar no Threads".'),
        linkPreview: "Remova a prévia do link.",
        uploaded: (video: boolean) => `Espere ${video ? "todos os arquivos serem enviados" : "todas as imagens serem enviadas"}.`,
        language: (l: Language, replies: boolean) => `Defina o idioma ${replies ? "do post e de cada resposta" : "do post"} como ${LANGUAGE_NAMES[l]}.`,
      },
      addAccount: (platform: Platform) => `Adicionar ${accountNoun(networkOf(platform))}`,
      noAccount: (platform: Platform) => `Esta marca não tem conta do ${NETWORK_NAMES[networkOf(platform)]}.`,
      fileWait: "Escolha o arquivo primeiro.",
      mediaNeeded: (platform: Platform) => `O ${NETWORK_NAMES[networkOf(platform)]} precisa de uma imagem ou de um vídeo. Esta publicação não tem nenhum.`,
      missingNotice: "O arquivo foi movido ou excluído.",
      restore: "Escolher arquivo…",
      mark: "Marcar como compartilhada",
      link: "Link da publicação (opcional)",
      linkProblem: (platform: Platform, problem: LinkProblem) =>
        `${problem === "other-site" ? `Este link não é do ${NETWORK_NAMES[networkOf(platform)]}.` : problem === "too-long" ? "Este link é longo demais." : "Este não é um link https."} Você pode deixar em branco.`,
      returned: (platform: Platform) => `Você voltou do ${NETWORK_NAMES[networkOf(platform)]}. Compartilhou?`,
      shared: "Sim, compartilhei",
      notYet: "Ainda não",
      undo: "Desfazer",
      skip: "Pular esta publicação",
      skipNote: "Desfazer no\u00a0Histórico.",
      markScheduled: "Marcar como agendada",
      scheduledIt: "Agendei",
      // A post scheduled on its platform and moved or changed in Postbell since.
      moved: (p: Platform, there: PlannedAt, here: PlannedAt) => `O ${NETWORK_NAMES[networkOf(p)]} vai publicar em\u00a0${planned(there)}.\nAqui o novo horário é:\u00a0${planned(here)}.`,
      edited: (p: Platform) => `A publicação mudou depois que você a\u00a0agendou.\nO ${NETWORK_NAMES[networkOf(p)]} vai publicar a versão antiga.`,
      changedThere: "Já mudei lá",
    },
    post: {
      new: "Nova publicação",
      newOn: (day: LocalDate) => `Nova publicação em ${fullDay(utc(day))}`,
      eyebrowNew: "Nova publicação",
      eyebrowEdit: "Editar publicação",
      title: "Escreva sua publicação",
      files: "Imagens ou vídeo",
      drop: "Solte imagens ou um vídeo aqui, ou cole uma imagem copiada com Ctrl+V.",
      pick: "Escolher arquivos",
      addMore: "Adicionar mais",
      dropNew: "Solte para criar uma publicação",
      dropDay: (day: LocalDate) => `Solte para criar uma publicação em ${fullDay(utc(day))}`,
      dropHere: "Solte para adicionar à publicação",
      reading: "Lendo os arquivos…",
      refused: (names: readonly string[]) => `Não foi possível adicionar ${names.join(", ")}. Use uma imagem PNG, JPEG, WebP ou GIF, ou um vídeo MP4, MOV ou WebM.`,
      full: "Uma publicação tem no máximo 20 arquivos. Os demais ficaram de fora.",
      file: (n: number, of: number, name: string) => (of === 1 ? name : `${name}, ${n} de ${of}. Mova com as setas para a esquerda e para a direita.`),
      removeFile: (name: string) => `Remover ${name}`,
      filesFixed: "As contas desta publicação usam arquivos diferentes, por isso eles não podem ser alterados aqui.",
      pagesFixed: "O Postbell desenhou estas imagens, por isso você não pode adicionar arquivos aqui.",
      openPages: "Editar páginas",
      toPages: "Criar páginas",
      toPagesHint: "Cada foto vira uma\u00a0página no\u00a0estilo da\u00a0marca. Na\u00a0próxima etapa, você\u00a0escreve o\u00a0texto de\u00a0cada página.",
      unmade: (why: Unmade) => {
        switch (why.code) {
          case "font":
            return "Não\u00a0foi\u00a0possível criar as\u00a0páginas. A\u00a0fonte do\u00a0design de\u00a0páginas da\u00a0marca não\u00a0está neste computador. Escolha\u00a0outra nas\u00a0configurações da\u00a0marca.";
          case "logo":
            return "Não\u00a0foi\u00a0possível criar as\u00a0páginas. Não\u00a0dá\u00a0para abrir o\u00a0logo da\u00a0marca. Escolha\u00a0o\u00a0logo de\u00a0novo nas\u00a0configurações da\u00a0marca.";
          case "photo":
            return `Não\u00a0foi\u00a0possível criar as\u00a0páginas. O\u00a0arquivo ${why.name} não\u00a0abre ou\u00a0é\u00a0grande demais. Remova-o\u00a0ou\u00a0adicione uma\u00a0foto de\u00a0até\u00a040\u00a0MB.`;
          case "failed":
            return "Não\u00a0foi\u00a0possível criar as\u00a0páginas. Tente\u00a0de\u00a0novo.";
        }
      },
      pagesMade: (n: number) => (n === 1 ? "1 página criada. Escreva o texto dela e depois aprove a publicação." : `${n} páginas criadas. Escreva os textos delas e depois aprove a publicação.`),
      // Why Undo did nothing: another new post was started, or the post was decided.
      notUndone: (why: "started" | "decided") => ({ started: "Nada foi desfeito. Você já começou outra publicação nova.", decided: "Nada foi desfeito. Você já tomou uma decisão sobre esta publicação." })[why],
      text: "Texto",
      // The choice of whose text the field holds: every account's, or one's own.
      whose: "Texto de",
      everyone: "Para todas as contas",
      only: (n: Network, own: boolean) => (own ? `${NETWORK_NAMES[n]}: texto próprio` : `Só ${NETWORK_NAMES[n]}`),
      sameText: "Usar o texto comum",
      insert: (name: string) => `+ ${name}`,
      accounts: "Contas",
      account: (n: Network, handle: string | null) => (handle === null ? `${NETWORK_NAMES[n]} · nenhuma conta adicionada` : `${NETWORK_NAMES[n]} · ${handle}`),
      needs: (what: "media" | "video") => (what === "media" ? "Precisa de imagem ou vídeo" : "Precisa de um vídeo"),
      count: (n: number, max: number | null) => (max === null ? count.format(n) : `${count.format(n)} / ${count.format(max)}`),
      youtubeTitle: "Título do YouTube",
      day: "Dia",
      dayName: (day: LocalDate, today: LocalDate) => {
        const name = capitalize(fullDay(utc(day)));
        const diff = daysFrom(today, day);
        return diff === 0 ? `Hoje · ${name}` : diff === 1 ? `Amanhã · ${name}` : name;
      },
      dayLabel: (day: LocalDate, today: LocalDate, busy: boolean) => [capitalize(fullDay(utc(day))), ...(day === today ? ["hoje"] : []), ...(busy ? ["tem uma publicação"] : [])].join(", "),
      dayHint: "Cada conta publica no próprio horário.",
      month: (day: LocalDate) => capitalize(`${MONTHS[utc(day).getUTCMonth()]} de ${day.slice(0, 4)}`),
      previousMonth: "Mês anterior",
      nextMonth: "Próximo mês",
      ai: "A imagem ou o vídeo foi feito com IA",
      toCalendar: "Pôr no calendário",
      toApproval: "Deixar pendente",
      save: "Salvar",
      cancel: "Cancelar",
      saving: "Salvando a publicação…",
      reopen: "Abrir a nova versão",
      problem: (p: DraftProblem) => {
        switch (p.field) {
          case "networks":
            return "Escolha pelo menos uma conta.";
          case "title":
            return "Escreva o título que o YouTube pede.";
          case "text":
            if (p.code === "empty") return "Escreva um texto ou adicione um arquivo.";
            return p.network === null ? "O texto é longo demais. O máximo é de 5.000 caracteres." : `O texto do ${NETWORK_NAMES[p.network]} é longo demais. O máximo é de 5.000 caracteres.`;
        }
      },
      failed: (code: WriteFailure) => coded(`Não foi possível salvar a publicação. ${postWhy(code)}`, code),
      notApproved: (code: WriteFailure) => coded("A publicação foi salva, mas ainda não está no calendário. Aprove-a na página Aprovação.", code),
      added: (day: LocalDate) => `Publicação adicionada em ${fullDay(utc(day))}.`,
      waiting: "Salva. A publicação está esperando na página Aprovação.",
      saved: "Publicação salva.",
      dropped: "Suas alterações foram descartadas.",
      // The name of a post with no words in it, such as an image named with symbols only.
      untitled: "Publicação sem título",
      noAccountsTitle: "Adicione uma conta primeiro",
      noAccountsBody: "As publicações saem das contas da marca.",
      edit: "Editar",
      remove: "Remover",
      removeTitle: (title: string) => `Remover "${title}"?`,
      removeBody: "A publicação e os arquivos dela vão para a Lixeira. Você\u00a0pode restaurá-los de lá.",
      removeConfirm: "Mover para a Lixeira",
      removed: "Publicação movida para a Lixeira.",
      removeFailed: (code: PortErrorCode) => coded(`Não foi possível remover a publicação. ${postWhy(code)}`, code),
    },
    toast: {
      launchOffer: "Os lembretes só chegam com o Postbell aberto.",
      launchOfferAction: "Abrir com o Windows",
      launchOn: "O Postbell vai abrir quando o Windows iniciar.",
      copied: "Legenda copiada.",
      altCopied: "Texto alternativo copiado.",
      copyFailed: "Não foi possível copiar a legenda.",
      altCopyFailed: "Não foi possível copiar o texto alternativo.",
      done: "Marcada como compartilhada.",
      skipped: "Publicação pulada.",
      scheduled: "Marcada como agendada.",
      updatedThere: "Pronto: agora são iguais.",
      skippedMany: (n: number) => `${plural(n, "publicação pulada", "publicações puladas")}.`,
      fileMissing: "Arquivo não encontrado.",
      fileChanged: "O arquivo mudou e o conteúdo está sendo lido de novo. Uma publicação aprovada volta para Aprovação.",
      revealFailed: "Não foi possível abrir o Explorador de Arquivos.",
      openFailed: "Não foi possível abrir o navegador.",
      profileMissing: "O perfil de navegador da conta não foi encontrado. Escolha de novo.",
      textDropped: (n: Network) => `A legenda é longa demais para ser preenchida automaticamente no ${NETWORK_NAMES[n]}. Copie e cole lá você mesmo.`,
      restored: "Arquivo copiado para a pasta do pacote.",
      present: "O arquivo já está no lugar.",
      fileType: (ext: string) => `Tipo de arquivo errado. Escolha um arquivo terminado em ${ext}.`,
      restoreFailed: "Não foi possível copiar o arquivo.",
      filesCopied: "Copiado. Cole com Ctrl+V.",
      filesNotCopied: "Não foi possível copiar os arquivos.",
      dragFailed: "Não foi possível arrastar os arquivos. Tente copiar.",
      undo: "Desfazer",
    },
    formats: FORMATS,
    shortFormats: SHORT_FORMATS,
    // Sticker names: not shown; used by screen readers and the picker tooltip.
    stickerNames: {
      camera: "Câmera",
      night: "Lua",
      crown: "Coroa",
      guitar: "Guitarra",
      "movie-clapper": "Claquete",
      "paint-brush": "Pincel",
      balloon: "Balão",
      anchor: "Âncora",
      tv: "TV",
      flashlight: "Lanterna",
      frame: "Moldura",
      rocket: "Foguete",
      fire: "Fogo",
      trophy: "Troféu",
      bot: "Robô",
      plane: "Avião",
      "coffee-cup-1": "Café",
      "hot-air-balloon": "Balão de ar quente",
      pizza: "Pizza",
      "ice-cream": "Sorvete",
      cake: "Bolo",
      sunny: "Sol",
      snowflake: "Floco de neve",
      thunderstorm: "Tempestade",
    } satisfies Record<StickerName, string>,
    setup: {
      welcome: "Instalar o Postbell",
      version: (v: string) => `Versão ${v}`,
      desktop: "Criar atalho na área de trabalho",
      install: "Instalar",
      installing: "Instalando…",
      updateTitle: (from: string) => (from ? `O Postbell ${from} está instalado` : "Uma versão mais antiga do Postbell está instalada"),
      updateLine: (to: string) => `Ele será atualizado para a ${to}. Suas marcas, contas e registros continuam como estão.`,
      update: "Atualizar",
      updating: "Atualizando…",
      sameTitle: (v: string) => `O Postbell ${v} já está instalado`,
      reinstall: "Reinstalar",
      newerTitle: "Há um Postbell mais novo instalado",
      newerLine: (installed: string, file: string) => `A versão instalada é a ${installed}. Este instalador é da versão ${file}.`,
      installed: "O Postbell foi instalado",
      updated: "O Postbell foi atualizado",
      open: "Abrir o Postbell",
      close: "Fechar",
      confirmTitle: "Desinstalar o Postbell?",
      confirmLine: "Os arquivos das pastas das suas marcas não serão excluídos.",
      removeData: "Excluir também marcas, contas e registros",
      removeDataWarning: "As senhas também são excluídas; não dá para desfazer.",
      remove: "Desinstalar",
      removing: "Desinstalando…",
      cancel: "Cancelar",
      removed: "O Postbell foi desinstalado",
      removedLine: (dataRemoved: boolean) =>
        dataRemoved ? "Suas marcas, contas e registros também foram excluídos." : "Suas marcas, contas e registros foram mantidos. Eles voltam se você instalar o Postbell de novo.",
      retry: "Tentar de novo",
      forceClose: "Fechar para mim",
      progress: "Progresso",
      tag: { install: "Falha ao instalar", update: "Falha ao atualizar", uninstall: "Falha ao desinstalar", open: "Falha ao abrir" },
      stateCode: "SETUP_STATE_INVALID",
      stateTitle: "A instalação não começou",
      error: (uninstall: boolean, code: string) => {
        const [title, fix] =
          SETUP_ERRORS[code] ?? (uninstall ? ["A desinstalação não terminou", "Tente de novo."] : ["A instalação não terminou", "Tente de novo. Se continuar, baixe uma cópia nova do instalador."]);
        return { title, line: coded(fix, code) };
      },
      stateLine: (code: string) => coded("Baixe uma cópia nova do instalador.", code),
    },
    placeholder: {
      body: "Esta página ainda não está pronta.",
    },
    dev: {
      app: "App",
      language: "Idioma",
      store: "Arquivo de registros",
      state: "Registros",
      contents: "Conteúdos",
      backup: "Cópia dos registros ilegíveis",
      outside: "Leituras fora da pasta",
      preview: "Prévia",
      previewOutside: "Prévias fora da pasta",
      languageLine: (language: string, windows: readonly string[]) => `${language} · Windows: ${windows.join(", ")}`,
      stateLine: (state: string, records: number) => `${state}, ${plural(records, "registro")}`,
      contentsLine: (contents: number, rejected: number, ms: number) => `${plural(contents, "pacote")}, ${count.format(rejected)} ${rejected === 1 ? "rejeitado" : "rejeitados"}, ${ms} ms`,
    },
  } as const;
}

export const ptBR = portuguese();

type NamedProblem = readonly [name: string, problem: BrandProblem];

const problemText = (p: BrandProblem) => (p.kind === "missing" ? "pasta não encontrada" : p.kind === "unreadable" ? "não foi possível ler a pasta" : `${plural(p.packages.length, "pacote")} não ${p.packages.length === 1 ? "carregado" : "carregados"}`);

function manifestErrorText(e: ManifestError): string {
  switch (e.code) {
    case "invalid-json":
      return "as informações do pacote não são um JSON válido";
    case "unknown-version":
      return "as informações do pacote têm uma versão que o Postbell não conhece";
    case "invalid-shape":
      return `as informações do pacote têm um problema em ${e.path}`;
  }
}

function rejectionText(r: PackageRejection): string {
  switch (r.code) {
    case "manifest-unreadable":
      return "não foi possível ler as informações do pacote";
    case "manifest":
      return manifestErrorText(r.error);
    case "newer-version":
      return "o pacote precisa de uma versão mais nova do Postbell";
    case "brand-mismatch":
      return `feito para outra marca (ID ${r.brand})`;
    case "duplicate-id":
      return `outro pacote tem o mesmo ID de conteúdo (${r.id})`;
  }
}
