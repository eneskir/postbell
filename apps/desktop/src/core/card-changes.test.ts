import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "./approval-card.ts";
import { cardChanges, changeBetween, splitChange } from "./card-changes.ts";
import type { Fingerprint } from "./decision.ts";
import { changedSince } from "./fingerprint.ts";
import { parseManifestText } from "./manifest.ts";
import type { ReviewedPackage } from "./packages.ts";
import { sha256Hex } from "./sha256.ts";
import type { BrandId } from "./shares.ts";

const image = (id: string, role: string, extra: object = {}) => ({ id, kind: "image", role, path: `images/${id}.png`, width: 1080, height: 1440, ...extra });
const BASE = {
  schemaVersion: 2,
  id: "initech-2026-11-16-collages",
  brand: "initech",
  date: "2026-11-16",
  language: "en",
  title: "Paper collages",
  rights: "public-domain",
  works: [
    { id: "w1", maker: "Firstname Lastname", title: "Ticket Study", year: "1922", source: "Sample museum" },
    { id: "w2", maker: "Firstname Lastname", title: "Continental", year: "1926", source: "Sample museum" },
  ],
  files: [
    image("cover", "cover", { alt: "Title page." }),
    image("work-1", "work", { alt: "A ticket.", work: "w1" }),
    image("work-2", "work", { alt: "A continental.", work: "w2" }),
    image("note-1", "note", { work: "w1" }),
    image("note-2", "note", { work: "w2" }),
  ],
  entries: [
    { platform: "x", files: ["work-1", "work-2"], text: "Small collages he called Merz drawings, Mz for short.\n#collage", aiLabel: false, replies: [{ text: "Both in the museum." }] },
    { platform: "instagram-post", files: ["cover", "work-1", "work-2", "note-1", "note-2"], text: "Swipe. #collage", aiLabel: false },
  ],
  sources: [{ title: "Sample museum", url: "https://example.com", license: "CC0-1.0" }],
  aiUsage: { voice: false, visuals: false, text: false },
};
type Manifest = typeof BASE;

const textOf = (m: object) => JSON.stringify(m, null, 2);
const contentOf = (text: string) => {
  const r = parseManifestText(text);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.content;
};
const fingerprint = (text: string, files: Readonly<Record<string, string>>): Fingerprint => ({
  manifest: sha256Hex(text),
  files: Object.entries(files)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, bytes]) => ({ path, sha256: sha256Hex(bytes), size: 1, modifiedMs: 1 })),
});
const FILES = Object.fromEntries(BASE.files.map((f) => [f.path, f.id]));

// The package decided on as `before` with `thenFiles`, then read as `after` with `nowFiles`.
function changed(before: Manifest, after: Manifest, nowFiles: Readonly<Record<string, string>> = FILES, since: "approved" | "revision" = "approved", thenFiles = FILES) {
  const [b, a] = [textOf(before), textOf(after)];
  const content = contentOf(a);
  const card = cardOf(content);
  return cardChanges(content, card, { since, changes: changedSince(fingerprint(b, thenFiles), b, fingerprint(a, nowFiles), a), before: b });
}

test("the changed words are cut out whole on both sides", () => {
  assert.deepEqual(splitChange("Merz drawings, Mz for short.\n#merz", "Merz drawings, or Mz.\n#merz"), {
    before: ["Merz drawings, ", "Mz for short", ".\n#merz"],
    after: ["Merz drawings, ", "or Mz", ".\n#merz"],
  });
  assert.deepEqual(splitChange("He kept the cat.", "He kept the cats."), { before: ["He kept the ", "cat", "."], after: ["He kept the ", "cats", "."] });
  assert.deepEqual(splitChange("one two", "one three two"), { before: ["one ", "", "two"], after: ["one ", "three ", "two"] });
  assert.deepEqual(splitChange("Sea 🌊 now", "Sea 🌊🌊 now"), { before: ["Sea 🌊", "", " now"], after: ["Sea 🌊", "🌊", " now"] });
});

test("the Figma frame: one work's picture and one text changed after approval", () => {
  const after = { ...BASE, entries: [{ ...BASE.entries[0]!, text: "Small collages he called Merz drawings, or Mz.\n#collage" }, BASE.entries[1]!] };
  const c = changed(BASE, after, { ...FILES, "images/work-2.png": "new picture" });
  assert.deepEqual(c.summary, { pictures: 1, videos: 0, texts: 1, other: false });
  assert.deepEqual([[...c.pictures], c.more], [["work-2"], true]);
  assert.deepEqual([...c.works], ["w2"]);
  assert.deepEqual([...c.pages], []);
  assert.deepEqual([...c.texts], [["text:x", { before: ["Small collages he called Merz drawings, ", "Mz for short", ".\n#collage"], after: ["Small collages he called Merz drawings, ", "or Mz", ".\n#collage"] }]]);
});

test("a changed cover or note page is named in each platform's files field that shows it; a work's picture is not", () => {
  const c = changed(BASE, BASE, { ...FILES, "images/cover.png": "new", "images/note-2.png": "new", "images/work-1.png": "new" });
  assert.deepEqual(c.summary, { pictures: 3, videos: 0, texts: 0, other: false });
  assert.deepEqual([[...c.pictures].sort(), c.more], [["cover", "note-2", "work-1"], false]);
  assert.deepEqual([...c.works], ["w1"]);
  assert.deepEqual([...c.pages], [["instagram-post", [{ role: "cover", n: null, part: null }, { role: "note", n: 2, part: null }]]]);
});

test("a title or a credit counts as other; an added reply and a changed alt as texts", () => {
  const after = {
    ...BASE,
    title: "Paper collages, again",
    works: [BASE.works[0]!, { ...BASE.works[1]!, year: "1927" }],
    files: BASE.files.map((f) => (f.id === "cover" ? { ...f, alt: "Title page, new." } : f)),
    entries: [{ ...BASE.entries[0]!, replies: [...(BASE.entries[0]!.replies ?? []), { text: "Sources below." }] }, BASE.entries[1]!],
  };
  const c = changed(BASE, after);
  assert.deepEqual(c.summary, { pictures: 0, videos: 0, texts: 2, other: true });
  assert.deepEqual(c.texts.get("reply:x:1"), { after: ["", "Sources below.", ""], before: null });
  assert.deepEqual(c.texts.get("alt:cover"), { before: ["Title page", "", "."], after: ["Title page", ", new", "."] });
});

test("a picture moved to a new path is one picture; a removed reply is a text", () => {
  const after = {
    ...BASE,
    files: BASE.files.map((f) => (f.id === "work-1" ? { ...f, path: "images/work-1-v2.png" } : f)),
    entries: [{ ...BASE.entries[0]!, replies: [] }, BASE.entries[1]!],
  };
  const { "images/work-1.png": _, ...rest } = FILES;
  const c = changed(BASE, after, { ...rest, "images/work-1-v2.png": "work-1 v2" });
  assert.deepEqual(c.summary, { pictures: 1, videos: 0, texts: 1, other: false });
  assert.deepEqual([...c.works], ["w1"]);
});

test("after «Değişsin» the changes are counted as after an approval, and a Threads part is its own text", () => {
  const threads = { platform: "threads", files: ["work-1"], text: "Small collages.", aiLabel: false, replies: [{ text: "Both in the museum." }] };
  const before = { ...BASE, entries: [...BASE.entries, threads] };
  const after = { ...before, title: "Paper collages, again", entries: [...BASE.entries, { ...threads, replies: [{ text: "Both in the Sample museum." }] }] };
  const c = changed(before, after, { ...FILES, "images/work-2.png": "new" }, "revision");
  assert.deepEqual([c.since, c.summary, [...c.works], [...c.texts.keys()]], ["revision", { pictures: 1, videos: 0, texts: 1, other: true }, ["w2"], ["reply:threads:0"]]);
  assert.deepEqual(c.texts.get("reply:threads:0"), { before: ["Both in the ", "", "museum."], after: ["Both in the ", "Sample ", "museum."] });
  const files = changed(BASE, BASE, { ...FILES, "images/work-2.png": "new" }, "revision");
  assert.deepEqual(files.summary, { pictures: 1, videos: 0, texts: 0, other: false });
});

test("a picture newly posted or no longer posted counts as a picture; its alt counts only where its text changed", () => {
  const posted = { ...BASE, entries: [{ ...BASE.entries[0]!, files: ["work-1", "work-2", "cover"] }, { ...BASE.entries[1]!, files: ["cover", "work-1", "work-2", "note-1"] }] };
  const c = changed(BASE, posted);
  assert.deepEqual(c.summary, { pictures: 2, videos: 0, texts: 0, other: false });
  // The cover is new on X only; Instagram posted it already.
  assert.deepEqual([...c.pages], [["x", [{ role: "cover", n: null, part: null }]]]);
  const noteAlt = { ...BASE, files: BASE.files.map((f) => (f.id === "note-2" ? { ...f, alt: "A note." } : f)), entries: [{ ...BASE.entries[0]!, files: ["work-1", "work-2", "note-2"] }, BASE.entries[1]!] };
  const before = { ...BASE, files: BASE.files.map((f) => (f.id === "note-2" ? { ...f, alt: "A note, old." } : f)) };
  const d = changed(before, noteAlt);
  assert.deepEqual(d.summary, { pictures: 1, videos: 0, texts: 1, other: false });
  assert.deepEqual(d.texts.get("alt:note-2"), { before: ["A note", ", old", "."], after: ["A note", "", "."] });
  // Not posted before, so not on the card, yet the same alt text: no text changed.
  const unposted = { ...noteAlt, entries: [BASE.entries[0]!, { ...BASE.entries[1]!, files: ["cover", "work-1", "work-2", "note-1"] }] };
  const e = changed(unposted, noteAlt);
  assert.deepEqual([e.summary, e.texts.size], [{ pictures: 1, videos: 0, texts: 0, other: false }, 0]);
});

test("a page newly posted on Threads is named on Threads, though Instagram above shows it", () => {
  const threads = { platform: "threads", files: ["note-1"], text: "Swipe.", aiLabel: false, replies: [] };
  const before = { ...BASE, entries: [...BASE.entries, threads] };
  const after = { ...BASE, entries: [...BASE.entries, { ...threads, files: ["cover", "note-1"] }] };
  const c = changed(before as Manifest, after as Manifest);
  assert.deepEqual(c.summary, { pictures: 1, videos: 0, texts: 0, other: false });
  assert.deepEqual([...c.pages], [["threads", [{ role: "cover", n: null, part: null }]]]);
});

test("a reordered post counts as other; a removed picture takes its alt text with it", () => {
  const reordered = { ...BASE, entries: [{ ...BASE.entries[0]!, files: ["work-2", "work-1"] }, BASE.entries[1]!] };
  assert.deepEqual(changed(BASE, reordered).summary, { pictures: 0, videos: 0, texts: 0, other: true });
  const removed = {
    ...BASE,
    files: BASE.files.filter((f) => f.id !== "cover"),
    entries: [BASE.entries[0]!, { ...BASE.entries[1]!, files: ["work-1", "work-2", "note-1", "note-2"] }],
  };
  const { "images/cover.png": _, ...rest } = FILES;
  assert.deepEqual(changed(BASE, removed, rest).summary, { pictures: 1, videos: 0, texts: 0, other: false });
});

test("a changed video is named Video, numbered among the posted videos", () => {
  const video = (id: string, extra: object = {}) => ({ id, kind: "video", role: "main", path: `videos/${id}.mp4`, width: 1080, height: 1920, durationSec: 20, ...extra });
  const clips = {
    ...BASE,
    files: [...BASE.files, video("clip-1"), video("clip-2"), image("poster", "thumbnail")],
    entries: [BASE.entries[0]!, { ...BASE.entries[1]!, files: ["clip-1", "clip-2", "poster"] }],
  };
  const files = { ...FILES, "videos/clip-1.mp4": "1", "videos/clip-2.mp4": "2", "images/poster.png": "p" };
  const two = changed(clips, clips, { ...files, "videos/clip-1.mp4": "new", "videos/clip-2.mp4": "new" }, "approved", files);
  assert.deepEqual(two.summary, { pictures: 0, videos: 2, texts: 0, other: false });
  assert.deepEqual(two.pages.get("instagram-post"), [{ role: "video", n: 1, part: null }, { role: "video", n: 2, part: null }]);
  const one = { ...clips, entries: [BASE.entries[0]!, { ...BASE.entries[1]!, files: ["clip-1", "poster"] }] };
  const c = changed(one, one, { ...files, "videos/clip-1.mp4": "new", "images/poster.png": "new" }, "approved", files);
  assert.deepEqual(c.pages.get("instagram-post"), [{ role: "video", n: null, part: null }, { role: "thumbnail", n: null, part: null }]);
});

const reading = (m: Manifest, sizes: Readonly<Record<string, number>> = {}, extra: readonly string[] = []): ReviewedPackage => ({
  brand: "initech" as BrandId,
  dir: "ai/collages",
  content: contentOf(textOf(m)),
  manifest: textOf(m),
  files: [...Object.keys(FILES), ...extra].map((path) => ({ path, size: sizes[path] ?? 1, modifiedMs: 1 })),
  decision: { kind: "none" },
  pages: null,
  review: { kind: "pending" },
});

test("a post read again as it was has no change, whatever Postbell wrote beside it", () => {
  const opened = reading(BASE);
  assert.equal(changeBetween(opened, opened), null);
  assert.equal(changeBetween(opened, reading(BASE, {}, ["postbell-decision.json"])), null);
});

test("a text and a picture changed while the card was open are marked against the version it opened with", () => {
  const after = { ...BASE, entries: [{ ...BASE.entries[0]!, text: "Small collages he named Merz drawings, Mz for short.\n#collage" }, BASE.entries[1]!] };
  const now = reading(after, { "images/work-2.png": 2 });
  const change = changeBetween(reading(BASE), now);
  assert.ok(change);
  const c = cardChanges(now.content, cardOf(now.content), change);
  assert.equal(c.since, "opened");
  assert.deepEqual(c.summary, { pictures: 1, videos: 0, texts: 1, other: false });
  assert.deepEqual([...c.texts.values()].map((x) => x.after[1]), ["named"]);
  assert.deepEqual([...c.works], ["w2"]);
});
