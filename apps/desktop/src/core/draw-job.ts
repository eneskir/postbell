import { DEFAULT_LOOK, lookOf, readChoice } from "./page-look.ts";
import { parsePagesText, type PageCheck, type PageSet, type PagesError } from "./pages.ts";

// What `postbell --draw` answers with, as one line on stdout: the pages file of the pages it drew and one JPEG of them all
// in base64, the JPEG alone for a job of examples, or why it drew none.
export type DrawError =
  | PagesError
  | { readonly code: "font-missing"; readonly font: string }
  | { readonly code: "picture-unreadable"; readonly picture: string }
  | { readonly code: "logo-unreadable" }
  | { readonly code: "draw-failed"; readonly detail: string };
export type DrawAnswer = { readonly pages: string; readonly sheet: string } | { readonly sheet: string } | { readonly error: DrawError };

export type DrawJob = {
  // Holds the pictures and the logo under the names the job gives them; the pages are written there.
  readonly folder: string;
  readonly set: PageSet;
};

// A job that only shows pictures of the brand's approved posts: the names of the files in its folder.
export type ExamplesJob = { readonly folder: string; readonly examples: readonly string[] };
export const isExamplesJob = (raw: unknown): raw is ExamplesJob => isObject(raw) && "examples" in raw;

const isObject = (v: unknown): v is object => typeof v === "object" && v !== null && !Array.isArray(v);

// A job as an AI app's texts and the brand's saved look make it, held to the rules of the pages file. A page may carry the
// `file` and `checks` of an earlier drawing: both are made anew.
export function readDrawJob(raw: unknown): { readonly ok: true; readonly job: DrawJob } | { readonly ok: false; readonly error: PagesError } {
  const { folder, look, pictures, pages } = raw as { folder: string; look: unknown; pictures: unknown; pages: unknown };
  const listed = Array.isArray(pages) ? pages.map((p: unknown, i) => (isObject(p) ? { ...p, file: `page-${i + 1}.jpg`, checks: [] } : p)) : pages;
  const read = parsePagesText(JSON.stringify({ schemaVersion: 1, look: lookOf(readChoice(look) ?? DEFAULT_LOOK), pictures, pages: listed }));
  return read.ok ? { ok: true, job: { folder, set: read.set } } : read;
}

export const withDrawn = (set: PageSet, drawn: readonly { readonly file: string; readonly checks: readonly PageCheck[] }[]): PageSet => ({
  ...set,
  pages: set.pages.map((p, i) => ({ ...p, ...drawn[i]! })),
});
