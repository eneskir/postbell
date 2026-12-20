import { test } from "node:test";
import assert from "node:assert/strict";
import { cropCandidates, dragWidth, largestRect, moveRect, pageShapes, parseCrop, parseFoundCrops, resizeRect, type Crop, type Rect } from "./crop.ts";
import type { ContentFile } from "./manifest.ts";
import type { Sha256 } from "./sha256.ts";

const page = (id: string, width: number, height: number, kind: "image" | "video" = "image") => ({ id, kind, role: "detail", path: `images/${id}.png`, width, height }) as ContentFile;
const crop = (w: number, h: number): Crop => ({ source: "a".repeat(64) as Sha256, file: "0123456789abcdef.jpg", x: 0, y: 0, w, h });
const inside = (r: Rect, sw: number, sh: number) => r.x >= 0 && r.y >= 0 && r.x + r.w <= sw && r.y + r.h <= sh;

test("a page whose crop has the first page's shape is shown cropped and leaves the odd pages", () => {
  const pages = [page("cover", 1080, 1350), page("square", 1080, 1080), page("wide", 1440, 1080), page("same", 1080, 1350)];
  assert.deepEqual(pageShapes(pages, new Map()), { odd: [2, 3], cropped: new Map() });
  const c = crop(864, 1080);
  assert.deepEqual(pageShapes(pages, new Map([["images/square.png", c]])), { odd: [3], cropped: new Map([[2, c]]) });
  // A crop made for an earlier first page of another shape no longer fits: the page is odd again.
  assert.deepEqual(pageShapes(pages, new Map([["images/square.png", crop(1080, 608)]])).odd, [2, 3]);
  // The first page and a page of its shape never take a crop.
  assert.deepEqual(pageShapes(pages, new Map([["images/cover.png", crop(1080, 1080)], ["images/same.png", c]])).cropped, new Map());
});

test("only Instagram images of another shape are asked about, each once", () => {
  const cover = page("cover", 1080, 1350);
  const square = page("square", 1080, 1080);
  const clip = page("clip", 1920, 1080, "video");
  const entries = [
    { platform: "x", files: [cover, square] },
    { platform: "instagram-post", files: [cover, square, clip] },
    { platform: "instagram-post", files: [square, cover] },
  ];
  assert.deepEqual(cropCandidates(entries), ["images/square.png", "images/cover.png"]);
  assert.deepEqual(cropCandidates([{ platform: "instagram-post", files: [cover, page("b", 1080, 1350)] }]), []);
});

test("the largest rectangle of the first page's shape is centred and whole", () => {
  assert.deepEqual(largestRect(1080, 1080, 1080 / 1350), { x: 108, y: 0, w: 864, h: 1080 });
  assert.deepEqual(largestRect(1440, 1080, 1), { x: 180, y: 0, w: 1080, h: 1080 });
  assert.deepEqual(largestRect(100, 100, 0.8), { x: 10, y: 0, w: 80, h: 100 });
  assert.deepEqual(largestRect(1080, 1920, 1080 / 1350), { x: 0, y: 285, w: 1080, h: 1350 });
});

test("moving stops at the image's edges", () => {
  const r = { x: 108, y: 0, w: 864, h: 1080 };
  assert.deepEqual(moveRect(r, -50, 30, 1080, 1080), { ...r, x: 58 });
  assert.deepEqual(moveRect(r, 500, 0, 1080, 1080), { ...r, x: 216 });
  assert.deepEqual(moveRect(r, -500, -1, 1080, 1080), { ...r, x: 0 });
});

test("resizing keeps the shape, the fixed corner or the centre, and the image's edges", () => {
  const ratio = 0.8;
  const r = { x: 108, y: 0, w: 864, h: 1080 };
  const half = resizeRect(r, 432, ratio, 1080, 1080);
  assert.deepEqual(half, { x: 324, y: 270, w: 432, h: 540 }, "around the centre");
  assert.deepEqual(resizeRect(half, 2000, ratio, 1080, 1080), { x: 108, y: 0, w: 864, h: 1080 }, "no larger than the largest");
  assert.deepEqual(resizeRect(half, 1, ratio, 1080, 1080).w, 86, "no smaller than a tenth of the largest");
  const se = resizeRect(half, 600, ratio, 1080, 1080, "se");
  assert.deepEqual(se, { x: 324, y: 270, w: 600, h: 750 }, "the north-west corner stays");
  assert.deepEqual(resizeRect(half, 1000, ratio, 1080, 1080, "se"), { x: 324, y: 270, w: 648, h: 810 }, "the bottom edge stops it");
  const nw = resizeRect(half, 600, ratio, 1080, 1080, "nw");
  assert.deepEqual([nw.x + nw.w, nw.y + nw.h], [756, 810], "the south-east corner stays");
  for (const corner of ["nw", "ne", "sw", "se", null] as const) {
    for (const w of [1, 100, 432, 864, 5000]) {
      const out = resizeRect(half, w, ratio, 1080, 1080, corner);
      assert.ok(inside(out, 1080, 1080), `${corner} ${w}: ${JSON.stringify(out)}`);
      assert.ok(Math.abs(out.w / out.h - ratio) <= 0.01 * ratio, `${corner} ${w}: ${out.w}x${out.h}`);
    }
  }
});

test("a corner follows the pointer along its farther side", () => {
  const r = { x: 100, y: 100, w: 400, h: 500 };
  assert.equal(dragWidth(r, "se", 700, 300, 0.8), 600);
  assert.equal(dragWidth(r, "se", 300, 1100, 0.8), 800);
  assert.equal(dragWidth(r, "nw", 400, 500, 0.8), 100);
});

test("the shell's crops are read only in their exact shape", () => {
  const good = { source: "b".repeat(64), file: "fedcba9876543210.png", x: 0, y: 12, w: 80, h: 100 };
  assert.deepEqual(parseCrop(good), good);
  for (const bad of [{ ...good, source: "B".repeat(64) }, { ...good, file: "../index.json" }, { ...good, file: "fedcba9876543210.gif" }, { ...good, w: 0 }, { ...good, x: -1 }, { ...good, y: 1.5 }, null, "x"]) {
    assert.equal(parseCrop(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(parseFoundCrops([good, null], 2), [good, null]);
  assert.equal(parseFoundCrops([good], 2), null, "one answer per path");
  assert.equal(parseFoundCrops([{ ...good, w: 0 }, null], 2), null);
});
