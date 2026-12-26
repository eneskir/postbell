import assert from "node:assert/strict";
import { test } from "node:test";
import { lookOf, PAGE_SIZES, START_LOOKS, type PageLook, type PageSize, type PhotoPlace } from "./page-look.ts";
import { layoutPage, showsPhoto, type MeasureText, type PagePhoto } from "./page-layout.ts";
import { shareIn } from "./page-place.ts";
import type { Page } from "./pages.ts";

// Every letter half as wide as the text is high.
const measure: MeasureText = (text, size) => text.length * size * 0.5;
const photo: PagePhoto = { width: 2400, height: 1600, keep: { left: 0.4, top: 0.3, right: 0.6, bottom: 0.7 }, credit: "Firstname Lastname, 1898" };
const logo = { width: 400, height: 100 };

const PAGES: Page[] = [
  { kind: "cover", text: "The window that was bricked up", picture: "p" },
  { kind: "photo", text: "A long wall in the old town, seen from the street in 1898.", picture: "p" },
  { kind: "text-photo", text: "The owner paid less tax for every window that was closed.", picture: "p" },
  { kind: "number", number: "45 m", text: "The wall is this long." },
  { kind: "whole-photo", text: "The whole street.", picture: "p" },
  { kind: "text", text: "Some of the windows were opened again after the tax ended." },
];

const looks = START_LOOKS.flatMap((start) =>
  (Object.keys(PAGE_SIZES) as PageSize[]).flatMap((size) => (["full", "edge", "framed"] as PhotoPlace[]).map((place): PageLook => lookOf({ start, size, photo: place }))),
);
const layout = (look: PageLook, page: Page, own: PagePhoto = photo) => layoutPage(look, page, showsPhoto(page) ? own : null, logo, measure);

test("every kind of page keeps its texts on the page and apart, in every look, size and photo place", () => {
  for (const look of looks)
    for (const page of PAGES) {
      const l = layout(look, page);
      const where = `${page.kind}, ${look.photo}, ${look.size}`;
      assert.deepEqual(l.checks.filter((c) => c.code === "overflow" || c.code === "contrast" || c.code === "credit"), [], where);
      for (const [i, t] of l.texts.entries()) {
        assert.ok(t.box.x >= look.margin && t.box.y >= 0 && t.box.y + t.box.height <= l.page.height, where);
        for (const other of l.texts.slice(i + 1)) assert.equal(shareIn(t.box, other.box), 0, where);
      }
    }
});

test("texts stand on the photo only where the photo fills the page, and there a shade lies under them", () => {
  for (const look of looks)
    for (const page of PAGES.filter(showsPhoto)) {
      const l = layout(look, page);
      const onIt = l.texts.some((t) => shareIn(t.box, l.photo!.area) > 0);
      const fills = look.photo === "full" && (page.kind === "cover" || page.kind === "photo");
      assert.equal(onIt, fills, `${page.kind}, ${look.photo}`);
      assert.equal(l.shade !== null, fills, `${page.kind}, ${look.photo}`);
    }
});

test("the logo stands on the cover only, beside the credit", () => {
  for (const look of looks)
    for (const page of PAGES) {
      const l = layout(look, page);
      assert.equal(l.logo !== null, page.kind === "cover");
      const credit = l.texts.find((t) => t.part === "credit");
      if (l.logo && credit) assert.equal(shareIn(credit.box, l.logo), 0);
    }
});

test("a photo without a credit is reported, a page without a photo needs none", () => {
  const { credit: _, ...bare } = photo;
  for (const page of PAGES) assert.equal(layout(lookOf({ start: "photo" }), page, bare).checks.some((c) => c.code === "credit"), showsPhoto(page));
});

test("a text that does not fit at its smallest size is reported", () => {
  const long = "word ".repeat(400);
  assert.deepEqual(layout(lookOf({ start: "photo" }), { kind: "text", text: long }).checks, [{ code: "overflow", part: "text" }]);
  assert.ok(layout(lookOf({ start: "photo" }), PAGES[0]!, { ...photo, credit: long }).checks.some((c) => c.code === "overflow" && c.part === "credit"));
});

test("a photo shown whole is not cropped, also when it is tall", () => {
  const l = layout(lookOf({ start: "book" }), PAGES[4]!, { ...photo, width: 1000, height: 3000 });
  assert.deepEqual(l.photo?.placed, l.photo?.area);
  assert.ok(Math.abs(l.photo!.area.width / l.photo!.area.height - 1 / 3) < 1e-9);
});
