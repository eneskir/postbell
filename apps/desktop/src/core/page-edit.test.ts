import { test } from "node:test";
import assert from "node:assert/strict";
import { corrected, draftOfPage, isCorrected, missingIn, withNewFiles, type PageDraft, writtenOn } from "./page-edit.ts";
import { lookOf } from "./page-look.ts";
import { PAGE_KINDS, parsePagesText, serializePages, type PageSet } from "./pages.ts";

const keep = { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 };
const path = (n: number) => `postbell-picture-${String(n).repeat(16)}.jpg`;
const file = (n: number) => `page-${n}-${"a".repeat(16)}.jpg`;
const set: PageSet = {
  look: lookOf({ start: "photo" }),
  pictures: [
    { id: "street", path: path(1), keep, credit: "Firstname Lastname, 1898" },
    { id: "park", path: path(2), keep },
  ],
  pages: [
    { kind: "cover", text: "A walk", picture: "street", move: { x: 0.1, y: 0, zoom: 1.2 }, file: file(1), checks: [] },
    { kind: "photo", text: "The same street", picture: "street", file: file(2), checks: [] },
    { kind: "whole-photo", picture: "park", file: file(3), checks: [{ code: "credit" }] },
    { kind: "number", number: "45 minutes", text: "is all it takes.", file: file(4), checks: [] },
  ],
};
const change = (n: number, part: Partial<PageDraft>) => corrected(set, new Map([[file(n), { ...draftOfPage(set, set.pages[n - 1]!), ...part }]]));
const readable = (s: PageSet) => parsePagesText(serializePages(s)).ok;

test("pages put back as they were are no correction and give the same pages", () => {
  for (const p of set.pages) assert.equal(isCorrected(set, p, draftOfPage(set, p)), false);
  assert.deepEqual(corrected(set, new Map(set.pages.map((p) => [p.file, draftOfPage(set, p)]))), set);
});

test("a corrected text changes its page only", () => {
  const next = change(2, { text: " An hour later \n" });
  assert.deepEqual(next, { ...set, pages: set.pages.map((p, i) => (i === 1 ? { ...p, text: "An hour later" } : p)) });
});

test("a credit corrected on one page leaves the other page with the same photo as it was", () => {
  const next = change(2, { credit: "Name Two" });
  assert.deepEqual(next.pictures.map((p) => [p.id, p.credit]), [["street", "Firstname Lastname, 1898"], ["park", undefined], ["photo-1", "Name Two"]]);
  assert.deepEqual(next.pages.map((p) => ("picture" in p ? p.picture : null)), ["street", "photo-1", "park", null]);
  assert.ok(readable(next));
});

test("a photo only one page shows keeps its id when its credit is corrected or another photo is picked", () => {
  assert.deepEqual(change(3, { credit: "Name Two" }).pictures[1], { id: "park", path: path(2), keep, credit: "Name Two" });
  const other = change(3, { photo: { path: path(3), keep: null }, credit: "" });
  assert.deepEqual(other.pictures[1], { id: "park", path: path(3) });
  assert.ok(readable(other));
});

test("a shared photo keeps its id on the page that still shows it when another page gets a new photo", () => {
  const other = { ...draftOfPage(set, set.pages[0]!), photo: { path: path(3), keep: null }, credit: "" };
  const text = { ...draftOfPage(set, set.pages[1]!), text: "An hour later" };
  const next = corrected(set, new Map([[file(1), other], [file(2), text]]));
  assert.deepEqual(next.pictures.map((p) => [p.id, p.path]), [["street", path(1)], ["park", path(2)], ["photo-1", path(3)]]);
  assert.deepEqual(next.pages.map((p) => ("picture" in p ? p.picture : null)), ["photo-1", "street", "park", null]);
});

test("another kind of page takes what it shows and forgets nothing until it is saved", () => {
  for (const kind of PAGE_KINDS) {
    const next = change(1, { kind, number: "7" });
    assert.equal(next.pages[0]!.kind, kind);
    assert.ok(readable(next), kind);
  }
  const words = change(1, { kind: "text" });
  assert.deepEqual(words.pages[0], { kind: "text", text: "A walk", file: file(1), checks: [] });
  assert.ok(isCorrected(set, set.pages[0]!, { ...draftOfPage(set, set.pages[0]!), kind: "text" }));
});

test("the words of a page that is gone are the ones the designer wrote, not the page's own", () => {
  const d = draftOfPage(set, set.pages[0]!);
  assert.deepEqual(writtenOn(set, file(1), d), []);
  assert.deepEqual(writtenOn(set, file(1), { ...d, move: { zoom: 2, x: 0, y: 0 } }), []);
  assert.deepEqual(writtenOn(set, file(1), { ...d, text: "Mine" }), ["Mine"]);
  assert.deepEqual(writtenOn(set, file(1), { ...d, text: " ", credit: "Firstname Lastname" }), ["Firstname Lastname"]);
  assert.deepEqual(writtenOn(set, file(1), { ...d, kind: "number", number: "7" }), ["7"]);
  assert.deepEqual(writtenOn(set, file(1), { ...d, number: "7" }), [], "another kind of page does not show it");
});

test("a page cannot be saved without what its kind needs", () => {
  const d = draftOfPage(set, set.pages[0]!);
  assert.equal(missingIn(d), null);
  assert.equal(missingIn({ ...d, text: "  " }), "text");
  assert.equal(missingIn({ ...d, kind: "whole-photo", text: "" }), null);
  assert.equal(missingIn({ ...d, kind: "number" }), "number");
  assert.equal(missingIn({ ...d, photo: null }), "photo");
  assert.equal(missingIn({ ...d, kind: "text", photo: null }), null);
});

test("a corrected page gets a new file and every other file and field of the post stays", () => {
  const manifest = JSON.stringify({ id: "a", files: set.pages.map((p, i) => ({ id: `page-${i + 1}`, path: p.file, width: 1080, height: 1350, alt: "x" })), more: [1] });
  const drawn = { path: `page-2-${"b".repeat(16)}.jpg`, width: 1080, height: 1440, checks: [{ code: "credit" } as const] };
  const next = withNewFiles(set, manifest, new Map([[file(2), drawn]]));
  assert.deepEqual(next.set.pages.map((p) => p.file), [file(1), drawn.path, file(3), file(4)]);
  assert.deepEqual(next.set.pages[1]!.checks, drawn.checks);
  const before = JSON.parse(manifest);
  before.files[1] = { ...before.files[1], path: drawn.path, height: 1440 };
  assert.deepEqual(JSON.parse(next.manifest), before);
});
