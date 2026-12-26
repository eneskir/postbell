import { NO_CROPS, pageShapes, type Crop, type PageCrops } from "./crop.ts";
import { targetKey, type NoteTarget } from "./decision.ts";
import { filesOf, takesReplies, type Content, type ContentFile, type EntryPlatform, type FileRole, type PlatformEntry, type Rights, type Work } from "./manifest.ts";
import { CARD_LIMITS, hashtagCount, overAt, PLATFORM_RULES, textLength } from "./platform-rules.ts";
import { pageTitle, type PageCheck, type PageSet } from "./pages.ts";
import { previewOf, type Preview } from "./preview.ts";
import { networkOf, type Network } from "./shares.ts";

// The content card: what the designer reads before deciding, top to bottom.

// A count against its limit; `max` is null where no official page gives one, and the card shows the length only.
export type Count = { readonly n: number; readonly max: number | null };
export type Limited = { readonly n: number; readonly max: number };
// A file count; `quiet` shows the limit only once it is passed.
export type Media = Count & { readonly quiet: boolean };

export type CardText = {
  // The field a note on it is tied to (phase 13).
  readonly target: NoteTarget;
  readonly text: string;
  readonly length: Count;
  // Where the text passes its length limit: the index of the first character that does not fit.
  readonly cut: number | null;
  // X, Bluesky and a Threads post after the first: the photos the post or reply carries.
  readonly photos: Media | null;
  // Threads' first post and Facebook: the files the post carries, which the section may not show again.
  readonly pages: { readonly n: number; readonly images: boolean } | null;
  // Only where the platform limits hashtags; on Threads only when the text has one.
  readonly hashtags: Limited | null;
  // Threads makes one hashtag of a post its topic; set when the text has more.
  readonly warning: "one-topic" | null;
};

// `n` follows the manifest's order of works; `file` is the work's first own image, null when it has none. A note on the
// work is tied to that image, or to the work's credit when it has none. `missing`: its credit fields the rights need.
export type CardWork = { readonly n: number; readonly work: Work; readonly file: ContentFile | null; readonly target: NoteTarget; readonly missing: readonly CreditField[] };

// The contract's credit check (`contracts/README.md`): what a work's credit needs by the content's rights.
export type CreditField = "maker" | "title" | "year" | "source";
const CREDIT: Readonly<Record<Rights, readonly CreditField[]>> = { "public-domain": ["maker", "title", "year", "source"], recent: ["maker", "title", "year", "source"], own: ["title"] };
// Why «Onayla» stays closed: the works with credit fields missing, or no works where the rights need a credit.
export type CreditGap = { readonly kind: "works"; readonly works: readonly { readonly n: number; readonly fields: readonly CreditField[] }[] } | { readonly kind: "no-works" };
const missingOf = (w: Work, rights: Rights | null): readonly CreditField[] => (rights === null ? [] : CREDIT[rights].filter((f) => (w[f] ?? "").trim() === ""));
// Version 1 has no rights and no credit check.
export function creditGap(c: Content): CreditGap | null {
  if (c.rights === null) return null;
  if (c.works.length === 0) return c.rights === "own" ? null : { kind: "no-works" };
  const works = c.works.map((w, i) => ({ n: i + 1, fields: missingOf(w, c.rights) })).filter((w) => w.fields.length > 0);
  return works.length > 0 ? { kind: "works", works } : null;
}

export type CardSection = {
  readonly platform: EntryPlatform;
  // In posting order. On X, only the files the works above do not show; on Threads, Facebook and Bluesky, only the
  // files nothing above shows, since they come after every other section and post the pages of the sections before them.
  readonly pages: readonly ContentFile[];
  // Instagram: the pages, counted from 1, whose shape differs from the first page's, since one orientation covers all,
  // and the pages a crop of the first page's shape fixes, shown cropped (`pageShapes`).
  readonly odd: readonly number[];
  readonly cropped: ReadonlyMap<number, Crop>;
  readonly title: CardText | null;
  readonly text: CardText;
  readonly replies: readonly CardText[];
  readonly preview: Preview | null;
};

// A work's picture is named by the work's number, and by its order among that work's pictures when the work has
// several (`part`); another picture by its order among the posted pictures of that role, and a video by its order
// among the posted videos, when there are several. A drawn page is named by its number.
export type AltName = { readonly role: FileRole | "video" | "page"; readonly n: number | null; readonly part: number | null };

// An image the post carries, for the large view: `n` is its place among them, a drawn page's own number.
export type CardPicture = { readonly n: number; readonly file: ContentFile; readonly target: NoteTarget; readonly place: TargetPlace; readonly checks: readonly PageCheck[] };

// A drawn page in the card's list: its first words, and the credit its photo carries.
export type CardPage = { readonly n: number; readonly file: ContentFile; readonly target: NoteTarget; readonly title: string | null; readonly credit: string | null };

// `others`: the card's networks that do not post the file.
export type CardAlt = { readonly name: AltName; readonly networks: readonly Network[]; readonly others: readonly Network[]; readonly field: CardText };

export type Card = {
  readonly pictures: readonly CardPicture[];
  // Empty for a post of plain images.
  readonly pages: readonly CardPage[];
  readonly works: readonly CardWork[];
  readonly sections: readonly CardSection[];
  readonly alts: readonly CardAlt[];
  // The networks the content is made for, in entry order.
  readonly networks: readonly Network[];
  // Null when the credit check passes.
  readonly credit: CreditGap | null;
};

export const entryNetwork = (p: EntryPlatform): Network => (p === "youtube" ? "youtube" : networkOf(p));

// Where a note can be tied, named as the card names it.
export type TargetPlace =
  | { readonly kind: "content" }
  | { readonly kind: "work"; readonly n: number }
  // Another picture.
  | { readonly kind: "file"; readonly name: AltName }
  | { readonly kind: "title" | "text"; readonly platform: EntryPlatform }
  | { readonly kind: "reply"; readonly platform: EntryPlatform; readonly reply: number }
  | { readonly kind: "alt"; readonly name: AltName; readonly networks: readonly Network[]; readonly others: readonly Network[] };

export type TargetOption = { readonly target: NoteTarget; readonly place: TargetPlace };

// The note targets in the card's order: the whole content, each picture, each work without one, each shared platform's
// texts, each alt text.
export function noteTargets(card: Card, skipped: readonly EntryPlatform[]): readonly TargetOption[] {
  const pictures = new Set(card.pictures.map((p) => targetKey(p.target)));
  return [
    { target: { kind: "content" }, place: { kind: "content" } },
    ...card.pictures.map((p): TargetOption => ({ target: p.target, place: p.place })),
    ...card.works.filter((w) => !pictures.has(targetKey(w.target))).map((w): TargetOption => ({ target: w.target, place: { kind: "work", n: w.n } })),
    ...sharedSections(card, skipped).flatMap((s): TargetOption[] => [
      ...(s.title ? [{ target: s.title.target, place: { kind: "title", platform: s.platform } } as const] : []),
      { target: s.text.target, place: { kind: "text", platform: s.platform } },
      ...s.replies.map((r, i): TargetOption => ({ target: r.target, place: { kind: "reply", platform: s.platform, reply: i } })),
    ]),
    ...card.alts.map((a): TargetOption => ({ target: a.field.target, place: { kind: "alt", name: a.name, networks: a.networks, others: a.others } })),
  ];
}

export const sharedSections = (card: Card, skipped: readonly EntryPlatform[]): readonly CardSection[] => card.sections.filter((s) => !skipped.includes(s.platform));

// The platforms an approval still shares on, named while some of the card's sections are skipped; null when none is,
// and when a decision file Postbell did not write skips them all.
export function sharingOnly(card: Card, skipped: readonly EntryPlatform[]): readonly EntryPlatform[] | null {
  const shared = sharedSections(card, skipped).map((s) => s.platform);
  return shared.length > 0 && shared.length < card.sections.length ? shared : null;
}

// The last shared section cannot be skipped: sharing nowhere is Değişsin or Beklet.
export const canSkip = (card: Card, skipped: readonly EntryPlatform[], platform: EntryPlatform): boolean =>
  !skipped.includes(platform) && sharedSections(card, skipped).some((s) => s.platform !== platform);

// A long video's description and hashtags fall under the same pages as a Short's.
const rulesOf = (p: EntryPlatform) => PLATFORM_RULES[p === "youtube" ? "youtube-shorts" : p];
const limitOf = (p: EntryPlatform, measure: "text" | "hashtags") => rulesOf(p).limits.find((l) => l.measure === measure);

// `files`: the post's or reply's own files. X takes up to 20 photos or one video, and a video has no photo count.
function field(p: EntryPlatform, target: NoteTarget, text: string, files: readonly ContentFile[]): CardText {
  const tags = limitOf(p, "hashtags");
  const n = hashtagCount(text);
  const oneTopic = tags?.effect === "one-topic";
  const images = files.length > 0 && files.every((f) => f.kind === "image");
  const first = target.kind === "text";
  const carousel = (p === "threads" && first) || p === "facebook";
  const max = limitOf(p, "text")?.max ?? null;
  const counting = rulesOf(p).counting;
  return {
    target,
    text,
    length: { n: textLength(text, counting), max },
    cut: max === null ? null : overAt(text, counting, max),
    photos: !images
      ? null
      : p === "x"
        ? { n: files.length, max: CARD_LIMITS.xPhotos.max, quiet: false }
        : p === "bluesky"
          ? { n: files.length, max: CARD_LIMITS.blueskyPhotos.max, quiet: true }
          : p === "threads" && !first
            ? { n: files.length, max: null, quiet: false }
            : null,
    pages: carousel && files.length > 0 ? { n: files.length, images } : null,
    hashtags: tags?.max === undefined || (oneTopic && n === 0) ? null : { n, max: tags.max },
    warning: oneTopic && tags.max !== undefined && n > tags.max ? "one-topic" : null,
  };
}

const plain = (target: NoteTarget, text: string, max: number | null): CardText => ({
  target,
  text,
  length: { n: [...text].length, max },
  cut: max === null ? null : overAt(text, "chars", max),
  photos: null,
  pages: null,
  hashtags: null,
  warning: null,
});

// `works`: the files the works or the list of pages show; `above`: those and the pages of the sections above.
function section(e: PlatformEntry, works: ReadonlySet<ContentFile>, above: ReadonlySet<ContentFile>, crops: PageCrops): CardSection {
  const p = e.platform;
  const titled = e.title !== undefined && (p === "youtube" || p === "youtube-shorts");
  const shown = p === "x" ? works : p === "threads" || p === "facebook" || p === "bluesky" ? above : null;
  const pages = shown ? filesOf(e).filter((f) => !shown.has(f)) : e.files;
  return {
    platform: p,
    pages,
    ...(p === "instagram-post" ? pageShapes(pages, crops) : { odd: [], cropped: NO_CROPPED }),
    title: titled ? plain({ kind: "title", platform: p }, e.title, CARD_LIMITS.youtubeTitle.max) : null,
    text: field(p, { kind: "text", platform: p }, e.text, e.files),
    replies: takesReplies(p) ? e.replies.map((r, i) => field(p, { kind: "reply", platform: p, reply: i }, r.text, r.files)) : [],
    preview: previewOf(e),
  };
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];
const NO_CROPPED: ReadonlyMap<number, Crop> = new Map();

// Sections that reuse the pages above come last, in this order; the others keep the manifest's order (index -1).
const LATER: readonly EntryPlatform[] = ["threads", "facebook", "bluesky"];

// Each posted file, in the manifest's file order, with the networks that post it.
function postedFiles(c: Content): readonly (readonly [ContentFile, readonly Network[]])[] {
  const postedBy = (f: ContentFile) => unique(c.entries.filter((e) => filesOf(e).includes(f)).map((e) => entryNetwork(e.platform)));
  return c.files.map((f) => [f, postedBy(f)] as const).filter(([, nets]) => nets.length > 0);
}

// The name the card gives a file; a file that is not posted is numbered by nothing but its work. `drawn`: the files are
// drawn pages.
export function fileNamer(c: Content, drawn: boolean): (f: ContentFile) => AltName {
  if (drawn) return (f) => ({ role: "page", n: c.files.indexOf(f) + 1, part: null });
  const posted = postedFiles(c).map(([f]) => f);
  const order = (f: ContentFile, same: (g: ContentFile) => boolean) => {
    const list = posted.filter(same);
    return list.length > 1 && list.includes(f) ? list.indexOf(f) + 1 : null;
  };
  return (f) => {
    if (f.kind === "video") return { role: "video", n: order(f, (g) => g.kind === "video"), part: null };
    const work = f.role === "work" ? f.work : undefined;
    const image = (g: ContentFile) => g.kind === "image";
    if (work) return { role: f.role, n: c.works.findIndex((w) => w.id === work.id) + 1, part: order(f, (g) => image(g) && g.role === "work" && g.work?.id === work.id) };
    return { role: f.role, n: order(f, (g) => image(g) && g.role === f.role), part: null };
  };
}

// The posted images: those of the post with the most, in its order, then the others in the manifest's.
function postedImages(c: Content): readonly ContentFile[] {
  const images = (list: readonly ContentFile[]) => list.filter((f) => f.kind === "image");
  const longest = c.entries.map((e) => images(e.files)).reduce((a, b) => (b.length > a.length ? b : a), []);
  return unique([...longest, ...images(postedFiles(c).map(([f]) => f))]);
}

// `crops`: the package's page crops by file path, as the shell found them. `set`: the pages its images were drawn from.
export function cardOf(c: Content, crops: PageCrops = NO_CROPS, set: PageSet | null = null): Card {
  const posted = new Set(postedFiles(c).map(([f]) => f));
  const works = c.works.map((work, i): CardWork => {
    const files = c.files.filter((f) => f.work?.id === work.id && f.role === "work" && f.kind === "image");
    const file = files.find((f) => posted.has(f)) ?? files[0] ?? null;
    return { n: i + 1, work, file, target: file ? { kind: "file", file: file.id } : { kind: "credit", work: work.id }, missing: missingOf(work, c.rights) };
  });
  const pages = (set?.pages ?? []).flatMap((p, i): CardPage[] => {
    const file = c.files[i];
    const picture = "picture" in p ? set?.pictures.find((x) => x.id === p.picture) : undefined;
    return file ? [{ n: i + 1, file, target: { kind: "file", file: file.id }, title: pageTitle(p), credit: picture?.credit ?? null }] : [];
  });
  const shown = new Set([...works.flatMap((w) => w.file ?? []), ...pages.map((p) => p.file)]);
  const nameOf = fileNamer(c, set !== null);
  const pictures = (set ? pages.map((p) => p.file) : postedImages(c)).map((file, i): CardPicture => {
    const work = set ? undefined : works.find((w) => w.file === file);
    return {
      n: i + 1,
      file,
      target: { kind: "file", file: file.id },
      place: work ? { kind: "work", n: work.n } : { kind: "file", name: nameOf(file) },
      checks: set?.pages[c.files.indexOf(file)]?.checks ?? [],
    };
  });
  const all = unique(c.entries.map((e) => entryNetwork(e.platform)));
  const alts = postedFiles(c).flatMap(([f, networks]): CardAlt[] =>
    f.alt === undefined || f.kind !== "image"
      ? []
      : [{ name: nameOf(f), networks, others: all.filter((n) => !networks.includes(n)), field: plain({ kind: "alt", file: f.id }, f.alt, networks.includes("x") ? CARD_LIMITS.xAlt.max : null) }],
  );
  const above = new Set(shown);
  const sections = [...c.entries].sort((a, b) => LATER.indexOf(a.platform) - LATER.indexOf(b.platform)).map((e) => {
    const s = section(e, shown, above, crops);
    for (const f of s.pages) above.add(f);
    return s;
  });
  return { pictures, pages, works, sections, alts, networks: all, credit: creditGap(c) };
}
