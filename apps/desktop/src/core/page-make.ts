import { withDrawn } from "./draw-job.ts";
import type { ContentFile } from "./manifest.ts";
import { draftOfPage, type DrawnFile, type PageDraft, type PageDrafts } from "./page-edit.ts";
import type { PageLook } from "./page-look.ts";
import type { PageSet } from "./pages.ts";

const PHOTO = /[.](?:png|jpe?g|webp)$/i;

// Whether a post's files can become pages: photos only, no animation and no video.
export const canBePages = (files: readonly ContentFile[]): boolean => files.length > 0 && files.every((f) => PHOTO.test(f.path));

// One page for each photo, in order. Each shows its photo whole, the only kind of page that needs no text: the post is
// complete before a word is written. `paths` names the photos in the post's folder.
export function pagesOfPhotos(look: PageLook, paths: readonly string[]): PageSet {
  const unique = [...new Set(paths)];
  return {
    look,
    pictures: unique.map((path, i) => ({ id: `photo-${i + 1}`, path })),
    pages: paths.map((path, i) => ({ kind: "whole-photo", picture: `photo-${unique.indexOf(path) + 1}`, file: `page-${i + 1}.jpg`, checks: [] })),
  };
}

// The pages in their files, and those files as the manifest lists them.
export function madePages(set: PageSet, drawn: readonly DrawnFile[]): { readonly set: PageSet; readonly files: readonly ContentFile[] } {
  return {
    set: withDrawn(set, drawn.map(({ path, checks }) => ({ file: path, checks }))),
    files: drawn.map(({ path, width, height }, i) => ({ id: `page-${i + 1}`, kind: "image", role: "main", path, width, height })),
  };
}

// What was written on a page, for when its photo becomes a page again.
export type Words = Pick<PageDraft, "text" | "credit">;

// What the designer finds when the pages open: a cover and large photos that wait for their texts, or have the `words`
// already written for a page, by its place.
export const startingDrafts = (set: PageSet, words: readonly (Words | undefined)[] = []): PageDrafts =>
  new Map(set.pages.map((p, i) => [p.file, { ...draftOfPage(set, p), ...words[i], kind: i === 0 ? "cover" : "photo" }]));
