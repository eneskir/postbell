import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContentFile, Platform, PlatformEntry } from "./manifest.ts";
import { previewOf, type Preview } from "./preview.ts";

const img = (id: string, width = 1080, height = 1440): ContentFile => ({ id, kind: "image", role: "detail", path: `${id}.png`, width, height });
const video: ContentFile = { id: "v", kind: "video", role: "main", path: "v.mp4", width: 1080, height: 1920, durationSec: 20 };
const entryOf = (platform: Platform, files: ContentFile[], replies: { text: string; files: ContentFile[] }[] = []): PlatformEntry =>
  ({ platform, files: files as [ContentFile, ...ContentFile[]], text: "Post.", aiLabel: false, replies }) as PlatformEntry;
const images = (n: number) => Array.from({ length: n }, (_, i) => img(`f${i + 1}`));
// Each cell as «n@col+cols,row+rows», with Facebook's hidden count after it.
const cells = (p: Preview | null) => (p?.kind === "grid" ? p.cells.map((c) => `${c.n}@${c.col}+${c.cols},${c.row}+${c.rowSpan}${c.more === null ? "" : ` +${c.more}`}`) : p);

test("X lays out one to four images: alone, side by side, one beside two, two by two", () => {
  assert.deepEqual(cells(previewOf(entryOf("x", images(1)))), ["1@1+1,1+1"]);
  assert.deepEqual(cells(previewOf(entryOf("x", images(2)))), ["1@1+1,1+1", "2@2+1,1+1"]);
  assert.deepEqual(cells(previewOf(entryOf("x", images(3)))), ["1@1+1,1+2", "2@2+1,1+1", "3@2+1,2+1"]);
  assert.deepEqual(cells(previewOf(entryOf("x", images(4)))), ["1@1+1,1+1", "2@2+1,1+1", "3@1+1,2+1", "4@2+1,2+1"]);
  assert.equal(previewOf(entryOf("x", images(5))), null, "how X lays out more than four was not observed");
  assert.equal(previewOf(entryOf("bluesky", images(5))), null, "Bluesky takes four");
  const four = previewOf(entryOf("x", images(4)));
  assert.deepEqual(four?.kind === "grid" && [four.ratio, four.columns, four.rows], [16 / 9, 2, [1, 1]]);
});

test("a single image keeps about its own shape, within a feed's tallest and widest", () => {
  const ratio = (f: ContentFile) => {
    const p = previewOf(entryOf("bluesky", [f]));
    return p?.kind === "grid" ? p.ratio : null;
  };
  assert.deepEqual([ratio(img("a", 1000, 1000)), ratio(img("b", 1080, 1920)), ratio(img("c", 3000, 1000))], [1, 3 / 4, 16 / 9]);
});

test("Bluesky's cells are less wide than X's", () => {
  const ratio = (n: number) => {
    const p = previewOf(entryOf("bluesky", images(n)));
    return p?.kind === "grid" ? p.ratio : null;
  };
  assert.deepEqual([ratio(2), ratio(3), ratio(4)], [2, 3 / 2, 3 / 2]);
});

test("Facebook: side by side, one above the others, then two above three with the rest counted on the fifth", () => {
  assert.deepEqual(cells(previewOf(entryOf("facebook", images(2)))), ["1@1+1,1+1", "2@2+1,1+1"]);
  assert.deepEqual(cells(previewOf(entryOf("facebook", images(3)))), ["1@1+2,1+1", "2@1+1,2+1", "3@2+1,2+1"]);
  assert.deepEqual(cells(previewOf(entryOf("facebook", images(4)))), ["1@1+6,1+1", "2@1+2,2+1", "3@3+2,2+1", "4@5+2,2+1"]);
  assert.deepEqual(cells(previewOf(entryOf("facebook", images(5)))), ["1@1+3,1+1", "2@4+3,1+1", "3@1+2,2+1", "4@3+2,2+1", "5@5+2,2+1"]);
  assert.deepEqual(cells(previewOf(entryOf("facebook", images(11)))), ["1@1+3,1+1", "2@4+3,1+1", "3@1+2,2+1", "4@3+2,2+1", "5@5+2,2+1 +7"]);
  const shape = (n: number) => {
    const p = previewOf(entryOf("facebook", images(n)));
    return p?.kind === "grid" ? [p.ratio, p.columns, p.rows, p.more] : null;
  };
  assert.deepEqual([shape(2), shape(3), shape(4), shape(5), shape(6)], [[2, 2, [1], null], [1, 2, [1, 1], null], [6 / 5, 6, [3, 2], null], [6 / 5, 6, [3, 2], null], [6 / 5, 6, [3, 2], 2]]);
});

test("Threads lines up two or more pages; Instagram shows its first page in the profile grid", () => {
  const row = previewOf(entryOf("threads", images(3)));
  assert.deepEqual(row?.kind === "row" && row.files.map((f) => f.id), ["f1", "f2", "f3"]);
  assert.equal(previewOf(entryOf("threads", images(1))), null);
  const profile = previewOf(entryOf("instagram-post", images(11)));
  assert.deepEqual(profile?.kind === "profile" && profile.first.id, "f1");
});

test("only the post's files are laid out; a post with a video and the video platforms get none", () => {
  assert.deepEqual(cells(previewOf(entryOf("x", images(2), [{ text: "R.", files: [img("r")] }]))), ["1@1+1,1+1", "2@2+1,1+1"]);
  assert.equal(previewOf(entryOf("x", [img("a"), video])), null);
  assert.equal(previewOf(entryOf("instagram-post", [video])), null, "Instagram's grid shows a video's cover, which was not observed");
  assert.equal(previewOf(entryOf("x", [img("a")], [{ text: "R.", files: [video] }]))?.kind, "grid", "a reply's video does not count");
  for (const platform of ["tiktok", "instagram-reels", "youtube-shorts", "pinterest"] as const) assert.equal(previewOf(entryOf(platform, [img("a")])), null, platform);
});
