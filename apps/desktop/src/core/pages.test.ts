import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOOK, lookOf, START_LOOKS } from "./page-look.ts";
import { PAGE_KINDS, pagesIn, pageTitle, parsePagesText, serializePages, type PageKind, type PageSet } from "./pages.ts";

const PICTURE = `postbell-picture-${"0".repeat(16)}.jpg`;
const keep = { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 };
const set: PageSet = {
  look: lookOf(DEFAULT_LOOK),
  pictures: [{ id: "bridge", path: PICTURE, keep, credit: "Photo: Firstname Lastname, CC0" }],
  pages: [
    { file: "page-1.jpg", kind: "cover", text: "Köprünün altına bak", picture: "bridge", checks: [{ code: "contrast", part: "text", value: 3.2 }, { code: "soft", value: 1.6 }] },
    { file: "page-2.jpg", kind: "photo", text: "Below it run trains.", picture: "bridge", move: { x: 0.1, y: -0.2, zoom: 1.5 }, checks: [] },
    { file: "page-3.jpg", kind: "text-photo", text: "It has seven low arches.", picture: "bridge", checks: [] },
    { file: "page-4.jpg", kind: "number", number: "235 m", text: "between the towers", checks: [] },
    { file: "page-5.jpg", kind: "whole-photo", picture: "bridge", checks: [{ code: "credit" }] },
    { file: "page-6.jpg", kind: "text", text: "Ships pass at the towers.", checks: [] },
  ],
};

// The set's file with one page or one picture changed, as another program could leave it.
const withPage = (page: object) => JSON.stringify({ ...JSON.parse(serializePages(set)), pages: [{ checks: [], ...page }] });
const withPicture = (change: object) => JSON.stringify({ ...JSON.parse(serializePages(set)), pictures: [{ ...set.pictures[0], ...change }] });
const errorOf = (text: string) => {
  const r = parsePagesText(text);
  return r.ok ? null : `${r.error.path} ${r.error.rule}`;
};

test("pages written and read back are the same, byte for byte", () => {
  const text = serializePages(set);
  const read = parsePagesText(text);
  assert.ok(read.ok);
  assert.deepEqual(read.set, set);
  assert.equal(serializePages(read.set), text);
});

test("every starting look, page size and own choice is a look the pages file takes", () => {
  for (const start of START_LOOKS) {
    const look = lookOf({ start, size: "1080x1440", photo: "framed", font: "Georgia", colors: { ink: "#000000" }, logo: "postbell-logo.png" });
    const read = parsePagesText(serializePages({ ...set, look }));
    assert.ok(read.ok);
    assert.deepEqual(read.set.look, look);
  }
});

test("a look keeps what its brand did not change", () => {
  const poster = lookOf({ start: "poster" });
  const look = lookOf({ start: "poster", colors: { ink: "#eeeeee" }, font: "Georgia" });
  assert.deepEqual(look.colors, { ...poster.colors, ink: "#eeeeee" });
  assert.deepEqual([look.font.name, look.font.weight, look.small.name], ["Georgia", poster.font.weight, "Georgia"]);
  assert.deepEqual(look.sizes, poster.sizes);
  assert.deepEqual(lookOf({ start: "poster", font: poster.font.name }), poster);
});

test("a page has what its kind needs and nothing else", () => {
  const file = "page-1.jpg";
  const missing: Record<PageKind, string> = { cover: "text", photo: "text", "text-photo": "text", number: "text", "whole-photo": "picture", text: "text" };
  for (const kind of PAGE_KINDS) assert.equal(errorOf(withPage({ file, kind })), `pages[0].${missing[kind]} required`);
  assert.equal(errorOf(withPage({ file, kind: "number", text: "between the towers" })), "pages[0].number required");
  assert.equal(errorOf(withPage({ file, kind: "cover", text: "A bridge" })), "pages[0].picture required");
  assert.equal(errorOf(withPage({ file, kind: "text", text: "A bridge", number: "7" })), "pages[0].number not-allowed");
  assert.equal(errorOf(withPage({ file, kind: "whole-photo", picture: "bridge", move: { x: 0, y: 0, zoom: 1 } })), "pages[0].move not-allowed");
  assert.equal(errorOf(withPage({ file, kind: "collage", text: "A bridge" })), "pages[0].kind enum");
});

test("a damaged pages file is refused with its place and rule", () => {
  assert.equal(errorOf("{"), "$ json");
  assert.equal(errorOf("[]"), "$ type");
  assert.equal(errorOf(JSON.stringify({ ...JSON.parse(serializePages(set)), schemaVersion: 2, more: true })), "schemaVersion newer-version");
  assert.equal(errorOf(withPage({ file: "page-1.jpg", kind: "whole-photo", picture: "tower" })), "pages[0].picture reference");
  assert.equal(errorOf(withPage({ file: "../page-1.jpg", kind: "text", text: "A bridge" })), "pages[0].file pattern");
  assert.equal(errorOf(withPage({ file: "page-1.jpg", kind: "text", text: `A ${String.fromCharCode(0xd83d)}` })), "pages[0].text unicode");
  assert.equal(errorOf(withPicture({ path: "bridge.jpg" })), "pictures[0].path pattern");
  assert.equal(errorOf(withPicture({ keep: { ...keep, right: keep.left } })), "pictures[0].keep.right order");
  assert.equal(errorOf(withPicture({ keep: { ...keep, bottom: 0 } })), "pictures[0].keep.bottom order");
  const twice = JSON.parse(serializePages(set));
  assert.equal(errorOf(JSON.stringify({ ...twice, pictures: [twice.pictures[0], twice.pictures[0]] })), "pictures[1].id unique");
  assert.equal(errorOf(JSON.stringify({ ...twice, pages: [twice.pages[0], { ...twice.pages[1], file: "PAGE-1.jpg" }] })), "pages[1].file unique");
  assert.equal(errorOf(JSON.stringify({ ...twice, pages: Array.from({ length: 21 }, () => twice.pages[5]) })), "pages maxItems");
});

test("a check has what its code needs and nothing else", () => {
  const withCheck = (check: object) => errorOf(withPage({ file: "page-1.jpg", kind: "text", text: "A bridge", checks: [check] }));
  assert.equal(withCheck({ code: "overflow", part: "text" }), null);
  assert.equal(withCheck({ code: "overflow" }), "pages[0].checks[0].part required");
  assert.equal(withCheck({ code: "cut" }), "pages[0].checks[0].value required");
  assert.equal(withCheck({ code: "credit", value: 1 }), "pages[0].checks[0].value not-allowed");
});

test("a font name cannot leave its place in a style", () => {
  for (const name of ['Arial", serif', "Arial\n", ""]) {
    const text = serializePages({ ...set, look: { ...set.look, font: { ...set.look.font, name } } });
    assert.match(errorOf(text) ?? "", /^look\.font\.name /);
  }
});

test("a post's files are its pages only while they are the same, in the same order", () => {
  const files = set.pages.map((p) => ({ path: p.file }));
  const kept = (list: typeof files) => pagesIn(set, list)?.pages.map((p) => p.file) ?? null;
  assert.deepEqual(pagesIn(set, files), set);
  assert.deepEqual(kept(files.slice(1)), files.slice(1).map((f) => f.path));
  assert.deepEqual(kept([...files].reverse()), files.map((f) => f.path).reverse());
  assert.equal(kept([...files.slice(0, 5), { path: "other.jpg" }]), null);
  assert.equal(kept([]), null);
});

test("a page is named by its first words, not cut after a short word, and never by a few letters", () => {
  const title = (text: string) => pageTitle({ kind: "text", text });
  assert.equal(title("Look under the bridge"), "Look under the bridge");
  assert.equal(title(" "), null);
  assert.equal(title("Look under the bridge and count its seven low arches"), "Look under the bridge and count…");
  assert.equal(title("It is not the end of the war but the start of a long peace"), "It is not the end of…");
  assert.equal(title("He had to go to the top of the old wall and look out"), "He had to go to the…");
  assert.equal(title("Donaudampfschifffahrtsgesellschaftskapitän"), "Donaudampfschifffahrtsgesellschaftsk…");
});
