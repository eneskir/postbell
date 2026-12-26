import { illFormedPath } from "./manifest.ts";
import type { PageLook } from "./page-look.ts";
import { pagesSchemaV1, type PagesFileV1 } from "./pages.gen.ts";
import { validate } from "./schema.ts";

type PageV1 = PagesFileV1["pages"][number];
export type PageKind = PageV1["kind"];
// The main subject's box in the picture, as shares of its width and height.
export type Keep = NonNullable<PagesFileV1["pictures"][number]["keep"]>;
// The designer's change to a photo's place: shares of its area on the page, and a zoom on top of the automatic one.
export type Move = NonNullable<PageV1["move"]>;
export type Picture = PagesFileV1["pictures"][number];

type OnPhoto = { readonly picture: string; readonly move?: Move };
export type Page =
  | ({ readonly kind: "cover" | "photo" | "text-photo"; readonly text: string } & OnPhoto)
  | { readonly kind: "whole-photo"; readonly text?: string; readonly picture: string }
  | { readonly kind: "number"; readonly number: string; readonly text: string }
  | { readonly kind: "text"; readonly text: string };

export type PagePart = "text" | "number" | "credit";
// What the drawing found wrong with a page. `value` is a contrast ratio, a share of the main subject in percent, how many
// times a photo is enlarged, or a photo's height in pixels.
export type PageCheck =
  | { readonly code: "overflow"; readonly part: PagePart }
  | { readonly code: "contrast"; readonly part: PagePart; readonly value: number }
  | { readonly code: "credit" }
  | { readonly code: "cut" | "covered" | "soft" | "small-photo"; readonly value: number };

const CHECK_FIELDS: Readonly<Record<PageCheck["code"], readonly ("part" | "value")[]>> = {
  overflow: ["part"],
  contrast: ["part", "value"],
  credit: [],
  cut: ["value"],
  covered: ["value"],
  soft: ["value"],
  "small-photo": ["value"],
};

// `file` is the drawn page among the post's files.
export type PostPage = Page & { readonly file: string; readonly checks: readonly PageCheck[] };

export type PageSet = {
  readonly look: PageLook;
  readonly pictures: readonly Picture[];
  readonly pages: readonly PostPage[];
};

export type PagesError = { readonly code: "invalid-pages"; readonly path: string; readonly rule: string };
export type PagesResult = { readonly ok: true; readonly set: PageSet } | { readonly ok: false; readonly error: PagesError };

export const PAGES_FILE = "postbell-pages.json";

type Field = "text" | "number" | "picture" | "move";
const FIELDS: readonly Field[] = ["text", "number", "picture", "move"];
const PAGE_FIELDS: Readonly<Record<PageKind, { readonly needs: readonly Field[]; readonly takes?: readonly Field[] }>> = {
  cover: { needs: ["text", "picture"], takes: ["move"] },
  photo: { needs: ["text", "picture"], takes: ["move"] },
  "text-photo": { needs: ["text", "picture"], takes: ["move"] },
  number: { needs: ["number", "text"] },
  "whole-photo": { needs: ["picture"], takes: ["text"] },
  text: { needs: ["text"] },
};
export const fieldsOf = (kind: PageKind): (typeof PAGE_FIELDS)[PageKind] => PAGE_FIELDS[kind];
export const PAGE_KINDS = Object.keys(PAGE_FIELDS) as readonly PageKind[];

const invalid = (path: string, rule: string): { readonly ok: false; readonly error: PagesError } => ({ ok: false, error: { code: "invalid-pages", path, rule } });

export function parsePagesText(text: string): PagesResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid("$", "json");
  }
  const version = typeof raw === "object" && raw !== null ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (typeof version === "number" && Number.isInteger(version) && version > 1) return invalid("schemaVersion", "newer-version");
  const violation = validate(pagesSchemaV1, raw);
  if (violation) return invalid(violation.path, violation.rule);
  const f = raw as PagesFileV1;
  const illFormed = illFormedPath(f, "");
  if (illFormed) return invalid(illFormed, "unicode");

  const pictures = new Set<string>();
  for (const [i, p] of f.pictures.entries()) {
    if (pictures.has(p.id)) return invalid(`pictures[${i}].id`, "unique");
    if (p.keep && p.keep.left >= p.keep.right) return invalid(`pictures[${i}].keep.right`, "order");
    if (p.keep && p.keep.top >= p.keep.bottom) return invalid(`pictures[${i}].keep.bottom`, "order");
    pictures.add(p.id);
  }
  const files = new Set<string>();
  for (const [i, p] of f.pages.entries()) {
    const { needs, takes = [] } = PAGE_FIELDS[p.kind];
    for (const field of FIELDS) {
      if (p[field] === undefined && needs.includes(field)) return invalid(`pages[${i}].${field}`, "required");
      if (p[field] !== undefined && !needs.includes(field) && !takes.includes(field)) return invalid(`pages[${i}].${field}`, "not-allowed");
    }
    if (p.picture !== undefined && !pictures.has(p.picture)) return invalid(`pages[${i}].picture`, "reference");
    const file = p.file.toLowerCase();
    if (files.has(file)) return invalid(`pages[${i}].file`, "unique");
    files.add(file);
    for (const [j, c] of p.checks.entries()) {
      for (const field of ["part", "value"] as const) {
        const needed = CHECK_FIELDS[c.code].includes(field);
        if (needed !== (c[field] !== undefined)) return invalid(`pages[${i}].checks[${j}].${field}`, needed ? "required" : "not-allowed");
      }
    }
  }
  return { ok: true, set: { look: f.look, pictures: f.pictures, pages: f.pages as readonly PostPage[] } };
}

// Schema key order, so that the same pages always give the same bytes.
export function serializePages({ look, pictures, pages }: PageSet): string {
  const { font, small, sizes, colors } = look;
  const json: PagesFileV1 = {
    schemaVersion: 1,
    look: {
      size: look.size,
      photo: look.photo,
      margin: look.margin,
      gap: look.gap,
      font: { name: font.name, weight: font.weight, lead: font.lead },
      small: { name: small.name, weight: small.weight },
      sizes: { cover: sizes.cover, photo: sizes.photo, text: sizes.text, number: sizes.number, words: sizes.words, caption: sizes.caption },
      colors: { paper: colors.paper, ink: colors.ink, soft: colors.soft, strong: colors.strong, onStrong: colors.onStrong },
      ...(look.logo === undefined ? {} : { logo: look.logo }),
    },
    pictures: pictures.map((p) => ({
      id: p.id,
      path: p.path,
      ...(p.keep === undefined ? {} : { keep: { left: p.keep.left, top: p.keep.top, right: p.keep.right, bottom: p.keep.bottom } }),
      ...(p.credit === undefined ? {} : { credit: p.credit }),
    })),
    pages: pages.map((p: PageV1) => ({
      file: p.file,
      kind: p.kind,
      ...(p.text === undefined ? {} : { text: p.text }),
      ...(p.number === undefined ? {} : { number: p.number }),
      ...(p.picture === undefined ? {} : { picture: p.picture }),
      ...(p.move === undefined ? {} : { move: { x: p.move.x, y: p.move.y, zoom: p.move.zoom } }),
      checks: p.checks.map((c) => ({ code: c.code, ...(c.part === undefined ? {} : { part: c.part }), ...(c.value === undefined ? {} : { value: c.value }) })),
    })),
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

const TITLE_MAX = 36;
// A page's own first words, to name it in a list; null for a photo without words.
export function pageTitle(p: Page): string | null {
  const text = p.kind === "number" ? `${p.number} ${p.text}` : p.text;
  // A page being corrected may have no text yet.
  if (!text?.trim()) return null;
  const words = text.split(/\s+/);
  const upTo = (n: number) => words.slice(0, n).join(" ");
  let n = words.length;
  while (n > 1 && upTo(n).length > TITLE_MAX) n--;
  // A cut after a short word reads as if the next one were missing; half a line is kept all the same.
  while (n > 1 && n < words.length && words[n - 1]!.length < 4 && upTo(n - 1).length >= TITLE_MAX / 2) n--;
  const title = upTo(n);
  const chars = [...title];
  if (chars.length > TITLE_MAX) return `${chars.slice(0, TITLE_MAX).join("")}…`;
  return n < words.length ? `${title.replace(/[.,:;]$/, "")}…` : title;
}

// The pages the post's files are, in the files' order: the designer may have moved some or left some out. Null once a
// file is no page: the post then counts as plain images.
export function pagesIn(set: PageSet, files: readonly { readonly path: string }[]): PageSet | null {
  const pages = files.flatMap((f) => set.pages.find((p) => p.file === f.path) ?? []);
  return pages.length > 0 && pages.length === files.length ? { ...set, pages } : null;
}
