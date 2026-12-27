import { fieldsOf, type Keep, type Move, type Page, type PageCheck, type PageKind, type PageSet, type Picture, type PostPage } from "./pages.ts";

// A page as the designer corrects it. It holds what another kind of page would show too, so that nothing is lost when the
// kind is changed there and back. Blank texts are allowed until it is saved.
export type PageDraft = {
  readonly kind: PageKind;
  readonly text: string;
  readonly number: string;
  readonly photo: { readonly path: string; readonly keep: Keep | null } | null;
  readonly credit: string;
  readonly move: Move | null;
};
// The corrected pages of a post, each by the file it was drawn into. That name comes from the drawing, so a correction
// never meets a page an AI app has drawn anew.
export type PageDrafts = ReadonlyMap<string, PageDraft>;

type Field = "text" | "number" | "picture" | "move";
export const takes = (kind: PageKind, field: Field) => fieldsOf(kind).needs.includes(field) || (fieldsOf(kind).takes ?? []).includes(field);
export const kindShowsPhoto = (kind: PageKind): boolean => takes(kind, "picture");

const pictureOf = (set: PageSet, p: Page): Picture | null => ("picture" in p ? (set.pictures.find((x) => x.id === p.picture) ?? null) : null);

export function draftOfPage(set: PageSet, p: Page): PageDraft {
  const picture = pictureOf(set, p);
  return {
    kind: p.kind,
    text: p.text ?? "",
    number: p.kind === "number" ? p.number : "",
    photo: picture && { path: picture.path, keep: picture.keep ?? null },
    credit: picture?.credit ?? "",
    move: "move" in p ? (p.move ?? null) : null,
  };
}

// What the designer had written on a page, each text of it that differs from the page's own; empty when only its photo or
// its kind was changed. Without the set every text of it counts.
export function writtenOn(set: PageSet | undefined, file: string, draft: PageDraft): readonly string[] {
  const page = set?.pages.find((p) => p.file === file);
  const before = set && page ? draftOfPage(set, page) : null;
  return ([...(draft.kind === "number" ? (["number"] as const) : []), "text", "credit"] as const).flatMap((f) => (draft[f].trim() === "" || draft[f] === before?.[f] ? [] : [draft[f]]));
}

export type Missing = "text" | "number" | "photo";
// What cannot be opened, so that a page cannot be drawn.
export type Trouble = "font" | "photo" | "logo";

// The field the page cannot be saved without; null when nothing is missing.
export function missingIn(d: PageDraft): Missing | null {
  if (kindShowsPhoto(d.kind) && !d.photo) return "photo";
  if (d.kind === "number" && d.number.trim() === "") return "number";
  return fieldsOf(d.kind).needs.includes("text") && d.text.trim() === "" ? "text" : null;
}

// What the page shows of a draft, to tell a correction from a page put back as it was.
const shown = (d: PageDraft) =>
  JSON.stringify([d.kind, d.text.trim(), d.kind === "number" ? d.number.trim() : "", ...(kindShowsPhoto(d.kind) ? [d.photo?.path, d.credit.trim(), takes(d.kind, "move") ? d.move : null] : [])]);
export const isCorrected = (set: PageSet, p: Page, d: PageDraft): boolean => shown(d) !== shown(draftOfPage(set, p));

type Shown = Omit<Picture, "id">;
const same = (a: Shown, b: Shown): boolean => JSON.stringify([a.path, a.keep, a.credit]) === JSON.stringify([b.path, b.keep, b.credit]);
const pictureIn = (d: PageDraft): Shown | null => {
  if (!kindShowsPhoto(d.kind) || !d.photo) return null;
  const credit = d.credit.trim();
  return { path: d.photo.path, ...(d.photo.keep ? { keep: d.photo.keep } : {}), ...(credit ? { credit } : {}) };
};

// The post's pages with the corrections; every page still names the file it was last drawn into.
export function corrected(set: PageSet, drafts: PageDrafts): PageSet {
  const pictures = new Map<string, Picture>();
  for (const p of set.pages) {
    const picture = pictureOf(set, p);
    const d = drafts.get(p.file);
    const wanted = d ? pictureIn(d) : picture;
    if (picture && wanted && same(picture, wanted)) pictures.set(picture.id, picture);
  }
  // A corrected credit or another photo belongs to its page only, also where two pages showed the same photo. The photo
  // keeps its id when no other page needs it, since an AI app knows it by that.
  const place = (wanted: Shown, before: string | undefined): string => {
    const known = [...pictures.values()].find((p) => same(p, wanted));
    if (known) return known.id;
    const taken = new Set([...pictures.keys(), ...set.pictures.map((p) => p.id)]);
    let n = 1;
    while (taken.has(`photo-${n}`)) n++;
    const id = before !== undefined && !pictures.has(before) ? before : `photo-${n}`;
    pictures.set(id, { id, ...wanted });
    return id;
  };
  const pages = set.pages.map((p): PostPage => {
    const d = drafts.get(p.file);
    if (!d) return p;
    const text = d.text.trim();
    const about = { file: p.file, checks: p.checks };
    if (d.kind === "number") return { kind: d.kind, number: d.number.trim(), text, ...about };
    const wanted = pictureIn(d);
    if (!wanted) return { kind: "text", text, ...about };
    const picture = place(wanted, pictureOf(set, p)?.id);
    if (d.kind === "whole-photo") return { kind: d.kind, ...(text ? { text } : {}), picture, ...about };
    return { kind: d.kind as "cover" | "photo" | "text-photo", text, picture, ...(d.move ? { move: d.move } : {}), ...about };
  });
  return { look: set.look, pictures: [...pictures.values()], pages };
}

// The designer's own photos in a post of their own need no credit; one is printed when it is written.
export const withoutCredit = (checks: readonly PageCheck[]): readonly PageCheck[] => checks.filter((c) => c.code !== "credit");

export type DrawnFile = { readonly path: string; readonly width: number; readonly height: number; readonly checks: readonly PageCheck[] };

// The pages and the post's manifest once the corrected pages are drawn; `drawn` has the new file of each by its old one.
export function withNewFiles(set: PageSet, manifest: string, drawn: ReadonlyMap<string, DrawnFile>): { readonly set: PageSet; readonly manifest: string } {
  const raw = JSON.parse(manifest) as { files: readonly { readonly path: string }[] };
  const files = raw.files.map((f) => {
    const d = drawn.get(f.path);
    return d ? { ...f, path: d.path, width: d.width, height: d.height } : f;
  });
  const pages = set.pages.map((p) => {
    const d = drawn.get(p.file);
    return d ? { ...p, file: d.path, checks: d.checks } : p;
  });
  return { set: { ...set, pages }, manifest: JSON.stringify({ ...raw, files }, null, 2) };
}
