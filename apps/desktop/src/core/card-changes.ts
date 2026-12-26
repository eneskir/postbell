import { cardOf, fileNamer, type AltName, type Card, type CardText } from "./approval-card.ts";
import { targetKey, type Fingerprint, type NoteTarget } from "./decision.ts";
import { changedSince, listedPaths, type PackageChange } from "./fingerprint.ts";
import { filesOf, parseManifestText, type Content, type EntryPlatform } from "./manifest.ts";
import type { ReviewedPackage } from "./packages.ts";
import { sha256Hex, type Sha256 } from "./sha256.ts";

// A text cut where it changed: the part before, the changed words, the part after.
export type Split = readonly [head: string, changed: string, tail: string];

// `before` is null for a text the package did not have, or when the manifest before the change cannot be read.
export type TextChange = { readonly after: Split; readonly before: Split | null };

// What the package is compared with: the version the designer approved or asked to change, or the one the card opened with.
export type Since = "approved" | "revision" | "opened";
// `before`: the manifest text of that version. A package's `changed` review is one of these.
export type Change = { readonly since: Since; readonly changes: readonly PackageChange[]; readonly before: string };

export type CardChanges = {
  readonly since: Since;
  // What the producer changed, counted; null when the manifest changed and the one before cannot be read.
  readonly summary: { readonly pictures: number; readonly videos: number; readonly texts: number; readonly other: boolean } | null;
  // The card's changed pictures, by their file's id.
  readonly pictures: ReadonlySet<string>;
  // Whether something else changed too.
  readonly more: boolean;
  // Works with a changed picture.
  readonly works: ReadonlySet<string>;
  // The changed files a platform's files field shows, other than works' pictures, which their work marks.
  readonly pages: ReadonlyMap<EntryPlatform, readonly AltName[]>;
  // By the text's note target.
  readonly texts: ReadonlyMap<string, TextChange>;
};

const cardTexts = (card: Card): readonly CardText[] => [...card.sections.flatMap((s) => [...(s.title ? [s.title] : []), s.text, ...s.replies]), ...card.alts.map((a) => a.field)];

// A card text's field: its path as `changedSince` names it, and its text in `c`, undefined where `c` has none.
function textField(t: NoteTarget, c: Content): { readonly path: string; readonly text: string | undefined } | null {
  switch (t.kind) {
    case "text":
    case "title":
    case "reply": {
      const e = c.entries.find((x) => x.platform === t.platform);
      if (t.kind === "reply") return { path: `entries[${t.platform}].replies[${t.reply}].text`, text: e?.replies[t.reply]?.text };
      return { path: `entries[${t.platform}].${t.kind}`, text: e?.[t.kind] };
    }
    case "alt":
      return { path: `files[${t.file}].alt`, text: c.files.find((f) => f.id === t.file)?.alt };
    case "content":
    case "file":
    case "credit":
    case "entry":
      return null;
  }
}

// The platforms that post each file.
const postings = (c: Content): ReadonlyMap<string, ReadonlySet<string>> =>
  new Map(c.files.map((f) => [f.id, new Set(c.entries.filter((e) => filesOf(e).includes(f)).map((e) => e.platform))]));

const FILE_FIELD = /^files\[([^\]]+)\](.*)$/;
const POSTING = /^entries\[([^\]]+)\](?:\.replies\[\d+\])?\.files(?:\[|$)/;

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

// What changed between two readings of a package, null when nothing did. No file is hashed for it: another size or time is a
// changed file.
export function changeBetween(opened: ReviewedPackage, now: ReviewedPackage): Change | null {
  const listed = new Set([...listedPaths(opened.content), ...listedPaths(now.content)]);
  const read = (p: ReviewedPackage): Fingerprint => ({
    manifest: sha256Hex(p.manifest),
    files: p.files.filter((f) => listed.has(f.path)).map((f) => ({ ...f, sha256: `${f.size} ${f.modifiedMs}` as Sha256 })),
  });
  const changes = opened === now ? [] : changedSince(read(opened), opened.manifest, read(now), now.manifest);
  return changes.length > 0 ? { since: "opened", changes, before: opened.manifest } : null;
}

export function cardChanges(content: Content, card: Card, review: Change): CardChanges {
  const parsed = parseManifestText(review.before);
  const old = parsed.ok ? parsed.content : null;
  const { changes } = review;
  const now = cardTexts(card);
  const was = old ? cardTexts(cardOf(old)) : [];

  // Each card text against the same field before, wherever the card showed it then.
  const texts = new Map<string, TextChange>();
  let removed = 0;
  if (old) {
    for (const t of now) {
      const before = textField(t.target, old)?.text;
      if (before === undefined) texts.set(targetKey(t.target), { after: ["", t.text, ""], before: null });
      else if (before !== t.text) texts.set(targetKey(t.target), splitChange(before, t.text));
    }
    // An alt text that left with its picture is counted as the picture.
    const gone = (t: NoteTarget) => t.kind === "alt" && !content.files.some((f) => f.id === t.file);
    removed = was.filter((t) => textField(t.target, content)?.text === undefined && !gone(t.target)).length;
  }

  // A file is known by its id in either manifest; a path neither lists stands for itself.
  const idOf = (path: string) => content.files.find((f) => f.path === path)?.id ?? old?.files.find((f) => f.path === path)?.id ?? path;
  const files = new Set<string>();
  // A file a platform posts now and did not before, or the other way round: changed for that platform.
  const reposted = new Map<string, ReadonlySet<string>>();
  if (old) {
    const [then, posted] = [postings(old), postings(content)];
    for (const id of new Set([...then.keys(), ...posted.keys()])) {
      const [a, b] = [then.get(id) ?? new Set<string>(), posted.get(id) ?? new Set<string>()];
      const moved = new Set([...a, ...b].filter((p) => a.has(p) !== b.has(p)));
      if (moved.size > 0) reposted.set(id, moved);
    }
  }
  const repostedOn = (p: string) => [...reposted.values()].some((s) => s.has(p));

  const textPaths = [...now, ...was].flatMap((t) => textField(t.target, content)?.path ?? []);
  let other = false;
  for (const c of changes) {
    if (c.kind === "file-added" || c.kind === "file-removed" || c.kind === "file-changed") files.add(idOf(c.path));
    if (c.kind !== "field" || textPaths.includes(c.path)) continue;
    const file = FILE_FIELD.exec(c.path);
    const posting = POSTING.exec(c.path);
    if (file?.[1] !== undefined && file[2] !== ".alt") files.add(file[1]);
    else if (posting?.[1] !== undefined) other ||= !repostedOn(posting[1]);
    // A reply or an entry added or removed whole is counted by its texts and files.
    else other ||= !textPaths.some((p) => p.startsWith(`${c.path}.`) || p.startsWith(`${c.path}[`));
  }

  const shownOn = (id: string, p: EntryPlatform) => files.has(id) || reposted.get(id)?.has(p) === true;
  const kinds = [...new Set([...files, ...reposted.keys()])].map((id) => (content.files.find((f) => f.id === id) ?? old?.files.find((f) => f.id === id))?.kind);
  const unknown = changes.some((c) => c.kind === "manifest") || (old === null && changes.some((c) => c.kind === "field"));
  const nameOf = fileNamer(content, card.pages.length > 0);
  const pictures = new Set(card.pictures.map((p) => p.file.id).filter((id) => files.has(id) || reposted.has(id)));
  return {
    since: review.since,
    summary: unknown ? null : { pictures: kinds.filter((k) => k !== "video").length, videos: kinds.filter((k) => k === "video").length, texts: texts.size + removed, other },
    pictures,
    more: unknown || other || texts.size + removed > 0 || kinds.length > pictures.size,
    works: new Set(content.files.flatMap((f) => (f.role === "work" && f.work && (files.has(f.id) || reposted.has(f.id)) ? [f.work.id] : []))),
    // A section that newly posts a page a section above shows names it too.
    pages: new Map(
      card.sections
        .map((s) => {
          const entry = content.entries.find((e) => e.platform === s.platform);
          const newHere = (entry ? filesOf(entry) : []).filter((f) => !s.pages.includes(f) && reposted.get(f.id)?.has(s.platform) === true);
          return [s.platform, [...s.pages.filter((f) => shownOn(f.id, s.platform)), ...newHere].filter((f) => !(f.role === "work" && f.work)).map(nameOf)] as const;
        })
        .filter(([, names]) => names.length > 0),
    ),
    texts,
  };
}
