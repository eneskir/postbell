import type { NoteTarget } from "./decision.ts";
import { filesOf, takesReplies, type Content, type ContentFile, type EntryPlatform, type FileRole, type PlatformEntry, type Work } from "./manifest.ts";
import { CARD_LIMITS, hashtagCount, PLATFORM_RULES, textLength } from "./platform-rules.ts";
import { networkOf, type Network } from "./shares.ts";

// The content card: what the designer reads before deciding, top to bottom.

// A count against its limit; `max` is null where no official page gives one, and the card shows the length only.
export type Count = { readonly n: number; readonly max: number | null };
export type Limited = { readonly n: number; readonly max: number };

export type CardText = {
  // The field a note on it is tied to (phase 13).
  readonly target: NoteTarget;
  readonly text: string;
  readonly length: Count;
  // X only: the photos the post or reply carries.
  readonly photos: Limited | null;
  // Only where the platform limits hashtags.
  readonly hashtags: Limited | null;
};

// `n` follows the manifest's order of works; `file` is the work's first own image, null when it has none. A note on the
// work is tied to that image, or to the work's credit when it has none.
export type CardWork = { readonly n: number; readonly work: Work; readonly file: ContentFile | null; readonly target: NoteTarget };

export type CardSection = {
  readonly platform: EntryPlatform;
  // In posting order. On X, only the files the works above do not show.
  readonly pages: readonly ContentFile[];
  readonly title: CardText | null;
  readonly text: CardText;
  readonly replies: readonly CardText[];
};

// A work's picture is named by the work's number, and by its order among that work's pictures when the work has
// several (`part`); another picture by its order among the posted pictures of that role, and a video by its order
// among the posted videos, when there are several.
export type AltName = { readonly role: FileRole | "video"; readonly n: number | null; readonly part: number | null };

export type CardAlt = { readonly name: AltName; readonly networks: readonly Network[]; readonly field: CardText };

export type Card = {
  readonly works: readonly CardWork[];
  readonly sections: readonly CardSection[];
  readonly alts: readonly CardAlt[];
  // The networks the content is made for, in entry order.
  readonly networks: readonly Network[];
};

export const entryNetwork = (p: EntryPlatform): Network => (p === "youtube" ? "youtube" : networkOf(p));

// Where a note can be tied, named as the card names it.
export type TargetPlace =
  | { readonly kind: "content" }
  | { readonly kind: "work"; readonly n: number }
  | { readonly kind: "title" | "text"; readonly platform: EntryPlatform }
  | { readonly kind: "reply"; readonly platform: EntryPlatform; readonly reply: number }
  | { readonly kind: "alt"; readonly name: AltName; readonly networks: readonly Network[] };

export type TargetOption = { readonly target: NoteTarget; readonly place: TargetPlace };

// The note targets in the card's order: the whole content, each work, each shared platform's texts, each alt text.
export function noteTargets(card: Card, skipped: readonly EntryPlatform[]): readonly TargetOption[] {
  return [
    { target: { kind: "content" }, place: { kind: "content" } },
    ...card.works.map((w): TargetOption => ({ target: w.target, place: { kind: "work", n: w.n } })),
    ...sharedSections(card, skipped).flatMap((s): TargetOption[] => [
      ...(s.title ? [{ target: s.title.target, place: { kind: "title", platform: s.platform } } as const] : []),
      { target: s.text.target, place: { kind: "text", platform: s.platform } },
      ...s.replies.map((r, i): TargetOption => ({ target: r.target, place: { kind: "reply", platform: s.platform, reply: i } })),
    ]),
    ...card.alts.map((a): TargetOption => ({ target: a.field.target, place: { kind: "alt", name: a.name, networks: a.networks } })),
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
const limitOf = (p: EntryPlatform, measure: "text" | "hashtags") => rulesOf(p).limits.find((l) => l.measure === measure)?.max ?? null;

// `files`: an X post's or reply's own files; X takes up to four photos or one video, and a video has no photo count.
function field(p: EntryPlatform, target: NoteTarget, text: string, files: readonly ContentFile[] | null): CardText {
  const tags = limitOf(p, "hashtags");
  return {
    target,
    text,
    length: { n: textLength(text, rulesOf(p).counting), max: limitOf(p, "text") },
    photos: files && files.length > 0 && files.every((f) => f.kind === "image") ? { n: files.length, max: CARD_LIMITS.xPhotos.max } : null,
    hashtags: tags === null ? null : { n: hashtagCount(text), max: tags },
  };
}

const plain = (target: NoteTarget, text: string, max: number | null): CardText => ({ target, text, length: { n: [...text].length, max }, photos: null, hashtags: null });

function section(e: PlatformEntry, shown: ReadonlySet<ContentFile>): CardSection {
  const p = e.platform;
  const x = p === "x";
  const titled = e.title !== undefined && (p === "youtube" || p === "youtube-shorts");
  return {
    platform: p,
    pages: x ? filesOf(e).filter((f) => !shown.has(f)) : e.files,
    title: titled ? plain({ kind: "title", platform: p }, e.title, CARD_LIMITS.youtubeTitle.max) : null,
    text: field(p, { kind: "text", platform: p }, e.text, x ? e.files : null),
    replies: takesReplies(p) ? e.replies.map((r, i) => field(p, { kind: "reply", platform: p, reply: i }, r.text, x ? r.files : null)) : [],
  };
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];

// Each posted file, in the manifest's file order, with the networks that post it.
function postedFiles(c: Content): readonly (readonly [ContentFile, readonly Network[]])[] {
  const postedBy = (f: ContentFile) => unique(c.entries.filter((e) => filesOf(e).includes(f)).map((e) => entryNetwork(e.platform)));
  return c.files.map((f) => [f, postedBy(f)] as const).filter(([, nets]) => nets.length > 0);
}

// The name the card gives a file; a file that is not posted is numbered by nothing but its work.
export function fileNamer(c: Content): (f: ContentFile) => AltName {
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

export function cardOf(c: Content): Card {
  const works = c.works.map((work, i): CardWork => {
    const file = c.files.find((f) => f.work?.id === work.id && f.role === "work" && f.kind === "image") ?? null;
    return { n: i + 1, work, file, target: file ? { kind: "file", file: file.id } : { kind: "credit", work: work.id } };
  });
  const shown = new Set(works.flatMap((w) => w.file ?? []));
  const nameOf = fileNamer(c);
  const alts = postedFiles(c).flatMap(([f, networks]): CardAlt[] =>
    f.alt === undefined || f.kind !== "image" ? [] : [{ name: nameOf(f), networks, field: plain({ kind: "alt", file: f.id }, f.alt, networks.includes("x") ? CARD_LIMITS.xAlt.max : null) }],
  );

  return { works, sections: c.entries.map((e) => section(e, shown)), alts, networks: unique(c.entries.map((e) => entryNetwork(e.platform))) };
}
