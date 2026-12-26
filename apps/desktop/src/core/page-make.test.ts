import { test } from "node:test";
import assert from "node:assert/strict";
import { manifestOf, newDraft } from "./draft.ts";
import { parseManifest, type ContentFile } from "./manifest.ts";
import { corrected, isCorrected, missingIn } from "./page-edit.ts";
import { lookOf } from "./page-look.ts";
import { canBePages, madePages, pagesOfPhotos, startingDrafts } from "./page-make.ts";
import { pagesIn, parsePagesText, serializePages } from "./pages.ts";

const photo = (n: number) => `postbell-picture-${String(n).repeat(16)}.jpg`;
const drawn = (n: number) => ({ path: `page-${n}-${"a".repeat(16)}.jpg`, width: 1080, height: 1350, checks: [{ code: "soft", value: 1.4 }] as const });
const made = madePages(pagesOfPhotos(lookOf({ start: "book", logo: "postbell-logo.png" }), [photo(1), photo(2), photo(1)]), [drawn(1), drawn(2), drawn(3)]);
const file = (path: string, kind: ContentFile["kind"] = "image"): ContentFile => ({ id: "a", kind, role: "main", path, width: 10, height: 10 });

test("only photos can become pages", () => {
  assert.ok(canBePages([file("a.png"), file("b.JPG"), file("c.jpeg"), file("d.webp")]));
  for (const files of [[], [file("a.gif")], [file("a.png"), file("b.mp4", "video")], [file("png")]]) assert.equal(canBePages(files), false);
});

test("photos become a post of pages that is complete without a word, a photo added twice being kept once", () => {
  const read = parsePagesText(serializePages(made.set));
  assert.ok(read.ok);
  assert.deepEqual(read.set.pages.map((p) => [p.kind, "picture" in p && p.picture]), [["whole-photo", "photo-1"], ["whole-photo", "photo-2"], ["whole-photo", "photo-1"]]);
  assert.deepEqual(read.set.pictures.map((p) => p.path), [photo(1), photo(2)]);
  const draft = { ...newDraft([], "initech" as never, "2026-11-14" as never, 0 as never), networks: ["instagram"] as const, files: made.files };
  const manifest = parseManifest(manifestOf(draft, { id: "2026-11-14-walk", brand: "initech", title: "Walk" }));
  assert.ok(manifest.ok);
  assert.equal(pagesIn(read.set, manifest.content.files)?.pages.length, 3);
});

test("the pages open as a cover and large photos that wait for their texts", () => {
  const drafts = startingDrafts(made.set);
  assert.deepEqual([...drafts.values()].map((d) => [d.kind, missingIn(d)]), [["cover", "text"], ["photo", "text"], ["photo", "text"]]);
  const written = new Map([...drafts].map(([f, d], i) => [f, { ...d, text: `Text ${i + 1}` }]));
  const next = corrected(made.set, written);
  assert.ok(parsePagesText(serializePages(next)).ok);
  assert.deepEqual(next.pages.map((p) => [p.kind, p.text]), [["cover", "Text 1"], ["photo", "Text 2"], ["photo", "Text 3"]]);
});

test("words written on a page before are on the page its photo becomes, whatever its place", () => {
  const drafts = [...startingDrafts(made.set, [undefined, { text: "The cover's text", credit: "Firstname Lastname" }]).values()];
  assert.deepEqual(drafts.map((d) => [d.kind, d.text, d.credit]), [["cover", "", ""], ["photo", "The cover's text", "Firstname Lastname"], ["photo", "", ""]]);
});

test("a page left without a text on purpose, as a whole photo, is finished", () => {
  const [page] = made.set.pages;
  const whole = { ...startingDrafts(made.set).get(page!.file)!, kind: "whole-photo" } as const;
  assert.equal(missingIn(whole), null);
  assert.equal(isCorrected(made.set, page!, whole), false);
});
