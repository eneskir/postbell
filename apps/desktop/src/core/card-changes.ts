import { cardOf, fileNamer, type AltName, type Card, type CardText } from "./approval-card.ts";
import { targetKey } from "./decision.ts";
import type { PackageChange } from "./fingerprint.ts";
import { parseManifestText, type Content, type EntryPlatform } from "./manifest.ts";
import type { Review } from "./packages.ts";

// A text cut where it changed: the part before, the changed words, the part after.
export type Split = readonly [head: string, changed: string, tail: string];

// `before` is null for a text the package did not have, or when the manifest before the change is not known.
export type TextChange = { readonly after: Split; readonly before: Split | null };

export type CardChanges = {
  readonly since: "approved" | "revision";
  // What the producer changed, counted; null when the manifest changed and the one before is not known.
  readonly summary: { readonly pictures: number; readonly videos: number; readonly texts: number; readonly other: boolean } | null;
  // Works with a changed picture.
  readonly works: ReadonlySet<string>;
  // The changed files a platform's files field shows, other than works' pictures, which their work marks.
  readonly pages: ReadonlyMap<EntryPlatform, readonly AltName[]>;
  // By the text's note target.
  readonly texts: ReadonlyMap<string, TextChange>;
};

// Fields a changed card text accounts for: a post, its title, a reply, an alt text.
const TEXT_FIELD = /^(entries\[[^\]]+\]\.(text|title|replies(\[\d+\](\.text)?)?)|files\[[^\]]+\]\.alt)$/;
const FILE_FIELD = /^files\[([^\]]+)\]/;

const cardTexts = (card: Card): ReadonlyMap<string, CardText> =>
  new Map([...card.sections.flatMap((s) => [...(s.title ? [s.title] : []), s.text, ...s.replies]), ...card.alts.map((a) => a.field)].map((t) => [targetKey(t.target), t]));

// Words whole, every other character alone.
const tokens = (s: string): readonly string[] => s.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gsu) ?? [];

// The stretch between the words both texts start and end with.
export function splitChange(before: string, after: string): { readonly before: Split; readonly after: Split } {
  const a = tokens(before);
  const b = tokens(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const cut = (s: readonly string[]): Split => [s.slice(0, head).join(""), s.slice(head, s.length - tail).join(""), s.slice(s.length - tail).join("")];
  return { before: cut(a), after: cut(b) };
}

export function cardChanges(content: Content, card: Card, review: Extract<Review, { readonly kind: "changed" }>): CardChanges {
  const parsed = review.before === null ? null : parseManifestText(review.before);
  const old = parsed?.ok ? parsed.content : null;
  const { changes } = review;

  // A file is known by its id in either manifest; a path neither lists stands for itself.
  const idOf = (path: string) => content.files.find((f) => f.path === path)?.id ?? old?.files.find((f) => f.path === path)?.id ?? path;
  const files = new Set<string>();
  for (const c of changes) {
    if (c.kind === "file-added" || c.kind === "file-removed" || c.kind === "file-changed") files.add(idOf(c.path));
    const field = c.kind === "field" && !TEXT_FIELD.test(c.path) ? FILE_FIELD.exec(c.path) : null;
    if (field?.[1] !== undefined) files.add(field[1]);
  }
  const fileOf = (id: string) => content.files.find((f) => f.id === id) ?? old?.files.find((f) => f.id === id);

  const texts = new Map<string, TextChange>();
  let removed = 0;
  if (old) {
    const before = cardTexts(cardOf(old));
    const now = cardTexts(card);
    for (const [key, t] of now) {
      const was = before.get(key);
      if (was === undefined) texts.set(key, { after: ["", t.text, ""], before: null });
      else if (was.text !== t.text) texts.set(key, splitChange(was.text, t.text));
    }
    removed = [...before.keys()].filter((k) => !now.has(k)).length;
  }

  const unknown = changes.some((c) => c.kind === "manifest");
  const other = changes.some((c) => c.kind === "field" && !TEXT_FIELD.test(c.path) && !FILE_FIELD.test(c.path));
  const kinds = [...files].map((id) => fileOf(id)?.kind);
  const nameOf = fileNamer(content);
  return {
    since: review.since,
    summary: unknown ? null : { pictures: kinds.filter((k) => k !== "video").length, videos: kinds.filter((k) => k === "video").length, texts: texts.size + removed, other },
    works: new Set(content.files.filter((f) => f.role === "work" && f.work && files.has(f.id)).map((f) => f.work?.id ?? "")),
    pages: new Map(
      card.sections
        .map((s) => [s.platform, s.pages.filter((f) => files.has(f.id) && !(f.role === "work" && f.work)).map(nameOf)] as const)
        .filter(([, names]) => names.length > 0),
    ),
    texts,
  };
}
