import { test } from "node:test";
import assert from "node:assert/strict";
import { canSkip, cardOf, noteTargets, sharedSections, sharingOnly, type CardText, type TargetPlace } from "./approval-card.ts";
import { parseManifest, type Content } from "./manifest.ts";
import { DEFAULT_LOOK, lookOf } from "./page-look.ts";
import type { PageSet } from "./pages.ts";
import type { Sha256 } from "./sha256.ts";
import { testContent } from "./test-content.ts";

const image = (id: string, role: string, extra: object = {}) => ({ id, kind: "image", role, path: `images/${id}.png`, width: 1080, height: 1440, ...extra });

function v2(over: Record<string, unknown> = {}): Content {
  const r = parseManifest({
    schemaVersion: 2,
    id: "initech-2026-11-16-carousel",
    brand: "initech",
    date: "2026-11-16",
    language: "en",
    title: "Two paintings",
    rights: "public-domain",
    works: [
      { id: "field", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum" },
      { id: "harbor", maker: "Firstname Lastname", title: "Blue Harbor", year: "c. 1925", source: "Sample museum" },
    ],
    files: [
      image("cover", "cover", { alt: "Title page." }),
      image("note-1", "note", { alt: "A note on the field.", work: "field" }),
      image("work-1", "work", { alt: "A green field.", work: "field" }),
      image("work-2", "work", { alt: "A blue harbor.", work: "harbor" }),
      image("unposted", "detail", { alt: "Not in any entry." }),
    ],
    entries: [
      { platform: "x", files: ["work-1", "work-2"], text: "Two coasts 🌊 #art", aiLabel: false, replies: [{ text: "Where.", files: ["note-1"] }, { text: "Both in the museum." }] },
      { platform: "instagram-post", files: ["cover", "work-1", "work-2"], text: "Swipe. #art #coast #sea", aiLabel: false },
    ],
    sources: [{ title: "Sample museum", url: "https://example.com", license: "CC0-1.0" }],
    aiUsage: { voice: false, visuals: false, text: false },
    ...over,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.content;
}

const counts = (t: CardText) => [t.length, t.photos, t.hashtags];

test("works are numbered in manifest order, each with its own work picture, not a note about it", () => {
  const card = cardOf(v2());
  assert.deepEqual(
    card.works.map((w) => [w.n, w.work.title, w.file?.id ?? null]),
    [
      [1, "Green Field", "work-1"],
      [2, "Blue Harbor", "work-2"],
    ],
  );
});

test("X shows only the files the works do not show and counts its photos and weighted length; another platform shows its pages and hashtags", () => {
  const [x, ig] = cardOf(v2()).sections;
  assert.equal(x?.platform, "x");
  assert.deepEqual(x?.pages.map((f) => f.id), ["note-1"]);
  // The emoji counts 2 on X.
  assert.deepEqual(counts(x!.text), [{ n: 18, max: 280 }, { n: 2, max: 20, quiet: false }, null]);
  assert.deepEqual(x?.replies.map(counts), [
    [{ n: 6, max: 280 }, { n: 1, max: 20, quiet: false }, null],
    [{ n: 19, max: 280 }, null, null],
  ]);
  assert.deepEqual(x?.replies.map((r) => r.target), [
    { kind: "reply", platform: "x", reply: 0 },
    { kind: "reply", platform: "x", reply: 1 },
  ]);
  assert.equal(ig?.platform, "instagram-post");
  assert.deepEqual(ig?.pages.map((f) => f.id), ["cover", "work-1", "work-2"]);
  assert.deepEqual(counts(ig!.text), [{ n: 23, max: 2200 }, null, { n: 3, max: 5 }]);
  assert.deepEqual(ig?.replies, []);
  assert.equal(ig?.title, null);
});

test("alt texts follow the file order, once each, with the networks that post them and X's limit only where X posts them", () => {
  const card = cardOf(v2());
  assert.deepEqual(
    card.alts.map((a) => [a.field.target, a.name, a.networks, a.field.length]),
    [
      [{ kind: "alt", file: "cover" }, { role: "cover", n: null, part: null }, ["instagram"], { n: 11, max: null }],
      [{ kind: "alt", file: "note-1" }, { role: "note", n: null, part: null }, ["x"], { n: 20, max: 1000 }],
      [{ kind: "alt", file: "work-1" }, { role: "work", n: 1, part: null }, ["x", "instagram"], { n: 14, max: 1000 }],
      [{ kind: "alt", file: "work-2" }, { role: "work", n: 2, part: null }, ["x", "instagram"], { n: 14, max: 1000 }],
    ],
  );
  assert.deepEqual(card.networks, ["x", "instagram"]);
});

test("pictures of one role other than a work are numbered among the posted ones, with or without alt text, only when there are several", () => {
  const c = v2({
    files: [
      image("note-0", "note"),
      image("note-1", "note", { alt: "One." }),
      image("note-2", "note", { alt: "Two." }),
      image("note-9", "note", { alt: "Not posted." }),
      image("cover", "cover", { alt: "Title." }),
      image("work-1", "work", { work: "field" }),
    ],
    entries: [{ platform: "instagram-post", files: ["cover", "note-0", "note-1", "note-2", "work-1"], text: "t", aiLabel: false }],
  });
  assert.deepEqual(
    cardOf(c).alts.map((a) => a.name),
    [
      { role: "note", n: 2, part: null },
      { role: "note", n: 3, part: null },
      { role: "cover", n: null, part: null },
    ],
  );
  // A work with no picture of its own shows none.
  assert.deepEqual(
    cardOf(c).works.map((w) => w.file?.id ?? null),
    ["work-1", null],
  );
});

test("a version 1 package has no works or alt texts; its X photo is the main file", () => {
  const card = cardOf(testContent({ id: "v1", platforms: ["x", "instagram-reels"] }));
  assert.deepEqual(card.works, []);
  assert.deepEqual(card.alts, []);
  assert.deepEqual(counts(card.sections[0]!.text), [{ n: 4, max: 280 }, { n: 1, max: 20, quiet: false }, null]);
  assert.deepEqual(card.sections[0]?.pages.map((f) => f.id), ["main"]);
  assert.deepEqual(card.sections[1]?.pages.map((f) => f.id), ["main"]);
});

test("an X video shows on X with no photo count, and a long YouTube video counts its title and description in characters", () => {
  const c = v2({
    files: [
      { id: "film", kind: "video", role: "main", path: "film.mp4", width: 1920, height: 1080, durationSec: 600 },
      image("still", "detail"),
    ],
    works: [],
    entries: [
      { platform: "x", files: ["film"], text: "Watch.", aiLabel: false, replies: [{ text: "Both.", files: ["still"] }] },
      { platform: "youtube", files: ["film"], title: "Gün ışığı", text: "Açıklama #ğ", aiLabel: false },
    ],
  });
  const [x, yt] = cardOf(c).sections;
  assert.equal(x?.text.photos, null);
  assert.deepEqual(x?.pages.map((f) => f.id), ["film", "still"]);
  assert.deepEqual(yt?.title && [yt.title.target, yt.title.length], [{ kind: "title", platform: "youtube" }, { n: 9, max: 100 }]);
  assert.deepEqual(counts(yt!.text), [{ n: 11, max: 5000 }, null, { n: 1, max: 60 }]);
  assert.deepEqual(cardOf(c).networks, ["x", "youtube"]);
});

test("a work's alt text takes the work's number whatever the file order, and a network posting twice is named once", () => {
  const c = v2({
    files: [image("work-2", "work", { alt: "Harbor.", work: "harbor" }), image("work-1", "work", { alt: "Field.", work: "field" })],
    entries: [
      { platform: "instagram-post", files: ["work-2", "work-1"], text: "t", aiLabel: false },
      { platform: "instagram-reels", files: ["work-2"], text: "t", aiLabel: false },
    ],
  });
  const card = cardOf(c);
  assert.deepEqual(
    card.alts.map((a) => [a.field.target, a.name.n, a.networks]),
    [
      [{ kind: "alt", file: "work-2" }, 2, ["instagram"]],
      [{ kind: "alt", file: "work-1" }, 1, ["instagram"]],
    ],
  );
  assert.deepEqual(card.networks, ["instagram"]);
});

test("a work with two pictures shows its first image and names their alt texts apart; a video never stands for a work", () => {
  const c = v2({
    works: [{ id: "field", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum" }],
    files: [
      { id: "clip", kind: "video", role: "work", path: "clip.mp4", width: 1080, height: 1920, durationSec: 9, work: "field" },
      image("whole", "work", { alt: "The whole field.", work: "field" }),
      image("close", "work", { alt: "A close look.", work: "field" }),
    ],
    entries: [{ platform: "instagram-post", files: ["whole", "close"], text: "t", aiLabel: false }],
  });
  const card = cardOf(c);
  assert.equal(card.works[0]?.file?.id, "whole");
  const second = cardOf({ ...c, entries: c.entries.map((e) => ({ ...e, files: e.files.slice(1) })) });
  assert.equal(second.works[0]?.file?.id, "close", "the picture that is posted, not one kept beside it");
  assert.equal(noteTargets(second, []).filter((o) => o.place.kind === "work").length, 1);
  assert.deepEqual(
    card.alts.map((a) => a.name),
    [
      { role: "work", n: 1, part: 1 },
      { role: "work", n: 1, part: 2 },
    ],
  );
});

test("X counts photos only when every file of the post is an image", () => {
  const c = v2({
    works: [],
    files: [image("a", "detail"), { id: "film", kind: "video", role: "main", path: "film.mp4", width: 1920, height: 1080, durationSec: 9 }],
    entries: [{ platform: "x", files: ["a", "film"], text: "Mixed.", aiLabel: false, replies: [] }],
  });
  assert.equal(cardOf(c).sections[0]?.text.photos, null);
});

test("Threads and Bluesky replies are their own note targets, counted by their own rules, their photos without X's limit", () => {
  const replied = (platform: string) => ({ platform, files: ["work-1"], text: "Two coasts.", aiLabel: false, replies: [{ text: "Where.", files: ["note-1"] }, { text: "Both." }] });
  const card = cardOf(v2({ entries: [replied("x"), replied("threads"), replied("bluesky"), { platform: "facebook", files: ["cover"], text: "Two coasts.", aiLabel: false }] }));
  assert.deepEqual(
    card.sections.map((s) => [s.platform, s.replies.map((r) => r.target), s.replies[0]?.length.max ?? null, s.replies[0]?.photos ?? null]),
    [
      ["x", [{ kind: "reply", platform: "x", reply: 0 }, { kind: "reply", platform: "x", reply: 1 }], 280, { n: 1, max: 20, quiet: false }],
      ["threads", [{ kind: "reply", platform: "threads", reply: 0 }, { kind: "reply", platform: "threads", reply: 1 }], 500, { n: 1, max: null, quiet: false }],
      ["facebook", [], null, null],
      ["bluesky", [{ kind: "reply", platform: "bluesky", reply: 0 }, { kind: "reply", platform: "bluesky", reply: 1 }], 300, { n: 1, max: 4, quiet: true }],
    ],
  );
  const family = String.fromCodePoint(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
  const bluesky = cardOf(v2({ entries: [{ platform: "bluesky", files: ["work-1"], text: family.repeat(300), aiLabel: false }] })).sections[0];
  assert.deepEqual(bluesky?.text.length, { n: 300, max: 300 }, "Bluesky counts a family emoji as one character");
  const keys = noteTargets(card, []).map((o) => JSON.stringify(o.target));
  assert.equal(new Set(keys).size, keys.length, "no two fields share a target");
});

const FIVE = [
  { platform: "x", files: ["work-1", "work-2"], text: "Two coasts. #art", aiLabel: false },
  { platform: "instagram-post", files: ["cover", "work-1", "work-2", "note-1"], text: "Swipe. #art #coast", aiLabel: false },
  { platform: "threads", files: ["cover", "work-1", "work-2"], text: "Two coasts. #art #coast", aiLabel: false, replies: [{ text: "Where. #sea" }, { text: "Both.", files: ["note-1"] }] },
  { platform: "facebook", files: ["cover", "work-1", "work-2", "note-1"], text: "Two coasts. #art #coast", aiLabel: false },
  { platform: "bluesky", files: ["work-1", "work-2"], text: "Two coasts. #art #coast", aiLabel: false, replies: [{ text: "Where.", files: ["note-1"] }] },
];

test("the credit check: every field the rights need, blank counts as missing, own needs only a title, version 1 none", () => {
  assert.equal(cardOf(v2()).credit, null);
  const works = (over: object) => [{ id: "field", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum", ...over }, { id: "harbor", maker: "Firstname Lastname", title: "Blue Harbor", year: "c. 1925" }];
  const card = cardOf(v2({ works: works({ year: " " }) }));
  assert.deepEqual(card.credit, { kind: "works", works: [{ n: 1, fields: ["year"] }, { n: 2, fields: ["source"] }] });
  assert.deepEqual(card.works.map((w) => w.missing), [["year"], ["source"]]);
  for (const field of ["maker", "title", "year", "source"]) {
    const full: Record<string, string> = { id: "field", maker: "M", title: "T", year: "Y", source: "S" };
    const { [field]: _left, ...without } = full;
    const gap = cardOf(v2({ works: [without, { id: "harbor", maker: "M", title: "T", year: "Y", source: "S" }] })).credit;
    assert.deepEqual(gap, { kind: "works", works: [{ n: 1, fields: [field] }] }, field);
  }
  assert.equal(cardOf(v2({ rights: "own", works: [{ id: "field", title: "Green Field" }, { id: "harbor", title: "Blue Harbor" }] })).credit, null);
  assert.deepEqual(cardOf(v2({ rights: "own", works: [{ id: "field" }, { id: "harbor", title: "Blue Harbor" }] })).credit, { kind: "works", works: [{ n: 1, fields: ["title"] }] });
  const bare = { works: [], files: [image("cover", "cover")], entries: [{ platform: "instagram-post", files: ["cover"], text: "Swipe.", aiLabel: false }] };
  assert.deepEqual([cardOf(v2({ ...bare, rights: "recent" })).credit, cardOf(v2({ ...bare, rights: "own" })).credit], [{ kind: "no-works" }, null]);
  assert.equal(cardOf({ ...v2(bare), rights: null }).credit, null, "version 1 has no works and no credit check");
  assert.equal(cardOf({ ...v2({ works: works({ year: " " }) }), rights: null }).credit, null, "version 1 has no rights");
});

test("a text over its limit is cut where the first character that does not fit starts; one at the limit is not", () => {
  const x = (text: string) => cardOf(v2({ entries: [{ platform: "x", files: ["work-1"], text, aiLabel: false, replies: [] }] })).sections[0]!.text;
  assert.deepEqual([x("a".repeat(280)).cut, x("a".repeat(281)).cut], [null, 280]);
  // X counts CJK as 2: the 141st character no longer fits.
  assert.equal(x("字".repeat(141)).cut, 140);
  const threads = (text: string) => cardOf(v2({ entries: [{ platform: "threads", files: ["work-1"], text, aiLabel: false, replies: [] }] })).sections[0]!.text;
  // An emoji counts its 4 UTF-8 bytes on Threads.
  assert.deepEqual([threads("a".repeat(500)).cut, threads(`${"a".repeat(497)}🌊`).cut, threads(`${"a".repeat(496)}🌊`).cut], [null, 497, null]);
  const longAlt = "a".repeat(1001);
  assert.equal(cardOf(v2({ files: [image("cover", "cover", { alt: "Title page." }), image("note-1", "note", { work: "field" }), image("work-1", "work", { alt: longAlt, work: "field" }), image("work-2", "work", { work: "harbor" }), image("unposted", "detail")] })).alts.find((a) => a.field.text === longAlt)?.field.cut, 1000);
});

test("Instagram names the pages, videos too, whose shape differs from the first; Bluesky counts its photos against 4", () => {
  const files = [image("cover", "cover"), image("work-1", "work", { work: "field", width: 1080, height: 1080 }), image("work-2", "work", { work: "harbor", width: 1086, height: 1440 }), image("note-1", "note", { work: "field", width: 1440, height: 1080 })];
  const card = cardOf(v2({ files, entries: [{ platform: "instagram-post", files: ["cover", "work-1", "work-2", "note-1"], text: "Swipe.", aiLabel: false }] }));
  assert.deepEqual(card.sections[0]!.odd, [2, 4], "within 1% is the same shape");
  const clip = { id: "clip", kind: "video", role: "detail", path: "clip.mp4", width: 1920, height: 1080, durationSec: 5 };
  const withVideo = (order: string[]) => cardOf(v2({ files: [...files, clip], entries: [{ platform: "instagram-post", files: order, text: "Swipe.", aiLabel: false }] })).sections[0]!.odd;
  assert.deepEqual([withVideo(["cover", "clip", "work-2"]), withVideo(["clip", "note-1"])], [[2], [2]], "a video among the pages, or first");
  const x = cardOf(v2({ files, entries: [{ platform: "x", files: ["cover", "note-1"], text: "Two.", aiLabel: false, replies: [] }] })).sections[0]!;
  assert.deepEqual(x.odd, [], "only Instagram has one orientation for a post");
  const many = Array.from({ length: 5 }, (_, i) => image(`p${i}`, "detail"));
  const bluesky = cardOf(v2({ works: [], rights: "own", files: many, entries: [{ platform: "bluesky", files: many.map((f) => f.id), text: "Five.", aiLabel: false, replies: [] }] })).sections[0]!.text;
  assert.deepEqual(bluesky.photos, { n: 5, max: 4, quiet: true });
});

test("an Instagram page cropped to the first page's shape drops out of the odd pages and shows cropped", () => {
  const files = [image("cover", "cover"), image("work-1", "work", { work: "field", width: 1080, height: 1080 }), image("work-2", "work", { work: "harbor", width: 1440, height: 1080 })];
  const content = v2({ files, entries: [{ platform: "instagram-post", files: ["cover", "work-1", "work-2"], text: "Swipe.", aiLabel: false }] });
  const crop = { source: "c".repeat(64) as Sha256, file: "0123456789abcdef.png", x: 135, y: 0, w: 810, h: 1080 };
  assert.deepEqual(cardOf(content).sections[0]!.odd, [2, 3]);
  const s = cardOf(content, new Map([["images/work-1.png", crop]])).sections[0]!;
  assert.deepEqual([s.odd, [...s.cropped]], [[3], [[2, crop]]]);
  // A crop of a file X also posts changes nothing on X.
  const x = cardOf(v2({ files, entries: [{ platform: "x", files: ["cover", "work-1"], text: "Two.", aiLabel: false, replies: [] }] }), new Map([["images/work-1.png", crop]])).sections[0]!;
  assert.deepEqual([x.odd, x.cropped.size], [[], 0]);
});

test("Threads, Facebook and Bluesky show no page a section above shows, and their first text counts the files", () => {
  const ids = (card: ReturnType<typeof cardOf>) => card.sections.map((s) => [s.platform, s.pages.map((f) => f.id)]);
  assert.deepEqual(ids(cardOf(v2({ entries: FIVE }))), [["x", []], ["instagram-post", ["cover", "work-1", "work-2", "note-1"]], ["threads", []], ["facebook", []], ["bluesky", []]]);
  assert.deepEqual(
    ids(cardOf(v2({ entries: [FIVE[0], FIVE[2], FIVE[3], FIVE[4]] }))),
    [["x", []], ["threads", ["cover", "note-1"]], ["facebook", []], ["bluesky", []]],
    "without Instagram, Threads shows what the works do not, and Facebook nothing again",
  );
  assert.deepEqual(
    ids(cardOf(v2({ entries: [FIVE[4], FIVE[3], FIVE[2], FIVE[1], FIVE[0]] }))),
    [["instagram-post", ["cover", "work-1", "work-2", "note-1"]], ["x", []], ["threads", []], ["facebook", []], ["bluesky", []]],
    "in any manifest order, Threads, Facebook and Bluesky come after the others, in that order",
  );
  const [, , threads, facebook, bluesky] = cardOf(v2({ entries: FIVE })).sections;
  const media = (t: CardText | undefined) => [t?.pages ?? null, t?.photos ?? null];
  assert.deepEqual(
    [media(threads?.text), media(threads?.replies[0]), media(threads?.replies[1]), media(facebook?.text), media(bluesky?.text), media(bluesky?.replies[0])],
    [
      [{ n: 3, images: true }, null],
      [null, null],
      [null, { n: 1, max: null, quiet: false }],
      [{ n: 4, images: true }, null],
      [null, { n: 2, max: 4, quiet: true }],
      [null, { n: 1, max: 4, quiet: true }],
    ],
  );
  const video = { id: "clip", kind: "video", role: "main", path: "clip.mp4", width: 1080, height: 1920, durationSec: 12 };
  const mixed = cardOf(v2({ files: [video, image("cover", "cover", { alt: "Title page." })], works: [], entries: [{ platform: "facebook", files: ["clip", "cover"], text: "Clip.", aiLabel: false }] }));
  assert.deepEqual(mixed.sections[0]?.text.pages, { n: 2, images: false }, "a video among them makes them files, not pages");
});

test("Threads makes one hashtag a topic: a text with more is warned, one without any shows no hashtag count", () => {
  const [, instagram, threads, facebook, bluesky] = cardOf(v2({ entries: FIVE })).sections;
  const tags = (t: CardText | undefined) => [t?.hashtags ?? null, t?.warning ?? null];
  assert.deepEqual(
    [tags(threads?.text), tags(threads?.replies[0]), tags(threads?.replies[1]), tags(instagram?.text), tags(facebook?.text), tags(bluesky?.text)],
    [[{ n: 2, max: 1 }, "one-topic"], [{ n: 1, max: 1 }, null], [null, null], [{ n: 2, max: 5 }, null], [null, null], [null, null]],
  );
});

test("an alt text knows the card's networks that do not post its picture", () => {
  const card = cardOf(v2({ entries: FIVE }));
  assert.deepEqual(
    card.alts.map((a) => [a.field.target.kind === "alt" && a.field.target.file, a.networks, a.others]),
    [
      ["cover", ["instagram", "threads", "facebook"], ["x", "bluesky"]],
      ["note-1", ["instagram", "threads", "facebook", "bluesky"], ["x"]],
      ["work-1", ["x", "instagram", "threads", "facebook", "bluesky"], []],
      ["work-2", ["x", "instagram", "threads", "facebook", "bluesky"], []],
    ],
  );
  const alt = noteTargets(card, []).find((o) => o.place.kind === "alt");
  assert.deepEqual(alt?.place.kind === "alt" && alt.place.others, ["x", "bluesky"]);
});

test("note targets follow the card: the whole content, each posted picture, each platform's texts, each posted alt text", () => {
  const place = (p: TargetPlace) => (p.kind === "alt" ? `alt ${p.name.role} ${p.name.n ?? ""}` : p.kind === "content" ? p.kind : p.kind === "work" ? `work ${p.n}` : p.kind === "file" ? `file ${p.name.role} ${p.name.n ?? ""}` : p.kind === "reply" ? `reply ${p.platform} ${p.reply}` : `${p.kind} ${p.platform}`);
  assert.deepEqual(
    noteTargets(cardOf(v2()), []).map((o) => [place(o.place), o.target]),
    [
      ["content", { kind: "content" }],
      ["file cover ", { kind: "file", file: "cover" }],
      ["work 1", { kind: "file", file: "work-1" }],
      ["work 2", { kind: "file", file: "work-2" }],
      ["file note ", { kind: "file", file: "note-1" }],
      ["text x", { kind: "text", platform: "x" }],
      ["reply x 0", { kind: "reply", platform: "x", reply: 0 }],
      ["reply x 1", { kind: "reply", platform: "x", reply: 1 }],
      ["text instagram-post", { kind: "text", platform: "instagram-post" }],
      ["alt cover ", { kind: "alt", file: "cover" }],
      ["alt note ", { kind: "alt", file: "note-1" }],
      ["alt work 1", { kind: "alt", file: "work-1" }],
      ["alt work 2", { kind: "alt", file: "work-2" }],
    ],
  );
});

test("the large view shows each posted image once: the longest post's order, then the others; no video and nothing unposted", () => {
  const pictures = (c: Content) => cardOf(c).pictures.map((p) => [p.n, p.file.id]);
  assert.deepEqual(pictures(v2()), [[1, "cover"], [2, "work-1"], [3, "work-2"], [4, "note-1"]]);
  const film = { id: "film", kind: "video", role: "main", path: "film.mp4", width: 1080, height: 1920, durationSec: 20 };
  assert.deepEqual(pictures(v2({ works: [], rights: "own", files: [film], entries: [{ platform: "tiktok", files: ["film"], text: "Watch.", aiLabel: false }] })), []);
});

test("a drawn post lists its pages by their own words and credit, names them by number and does not show them again on X", () => {
  const files = ["a", "b", "c"].map((id) => image(id, "main"));
  const ids = files.map((f) => f.id);
  const content = v2({ rights: "own", works: [], files, entries: ["x", "instagram-post"].map((platform) => ({ platform, files: ids, text: "Text.", aiLabel: false, replies: [] })).map(({ replies, ...e }) => (e.platform === "x" ? { ...e, replies } : e)) });
  const keep = { left: 0, top: 0, right: 1, bottom: 1 };
  const set: PageSet = {
    look: lookOf(DEFAULT_LOOK),
    pictures: [{ id: "bridge", path: "postbell-picture-0000000000000000.jpg", keep, credit: "Photo: Firstname Lastname, CC0" }],
    pages: [
      { file: "images/a.png", kind: "cover", text: "Look under the bridge and count its seven low arches", picture: "bridge", checks: [{ code: "soft", value: 1.6 }] },
      { file: "images/b.png", kind: "whole-photo", picture: "bridge", checks: [] },
      { file: "images/c.png", kind: "number", number: "235 m", text: "between the towers", checks: [] },
    ],
  };
  const card = cardOf(content, undefined, set);
  assert.deepEqual(
    card.pages.map((p) => [p.n, p.file.id, p.title, p.credit]),
    [
      [1, "a", "Look under the bridge and count…", "Photo: Firstname Lastname, CC0"],
      [2, "b", null, "Photo: Firstname Lastname, CC0"],
      [3, "c", "235 m between the towers", null],
    ],
  );
  assert.deepEqual(card.sections.map((s) => [s.platform, s.pages.length]), [["x", 0], ["instagram-post", 3]]);
  assert.deepEqual(noteTargets(card, []).slice(1, 4).map((o) => o.place), [1, 2, 3].map((n) => ({ kind: "file", name: { role: "page", n, part: null } })));
  assert.deepEqual(card.pictures.map((p) => p.checks), [[{ code: "soft", value: 1.6 }], [], []]);
  assert.deepEqual([cardOf(content).pages, cardOf(content).credit], [[], null]);
  const some = cardOf({ ...content, entries: content.entries.map((e) => ({ ...e, files: [e.files[2]!, e.files[0]!] })) }, undefined, set);
  assert.deepEqual(some.pictures.map((p) => [p.n, p.file.id]), [[1, "a"], [2, "b"], [3, "c"]], "a page keeps its number when a platform leaves pages out or posts them in another order");
});

test("a work with no picture of its own takes notes on its credit; a YouTube title is a target of its own", () => {
  const card = cardOf(
    v2({
      files: [image("work-1", "work", { work: "field" })],
      entries: [{ platform: "instagram-post", files: ["work-1"], text: "One.", aiLabel: false }],
    }),
  );
  assert.deepEqual(card.works.map((w) => w.target), [{ kind: "file", file: "work-1" }, { kind: "credit", work: "harbor" }]);
  const yt = v2({
    files: [{ id: "film", kind: "video", role: "main", path: "film.mp4", width: 1920, height: 1080, durationSec: 600 }],
    works: [],
    entries: [{ platform: "youtube", files: ["film"], title: "A title", text: "A description.", aiLabel: false }],
  });
  assert.deepEqual(noteTargets(cardOf(yt), []).map((o) => o.target), [{ kind: "content" }, { kind: "title", platform: "youtube" }, { kind: "text", platform: "youtube" }]);
});

test("a skipped platform's texts take no new notes, and the last shared platform cannot be skipped", () => {
  const card = cardOf(v2());
  const platforms = (skipped: readonly ("x" | "instagram-post")[]) => [sharedSections(card, skipped).map((s) => s.platform), card.sections.map((s) => canSkip(card, skipped, s.platform))];
  assert.deepEqual(platforms([]), [["x", "instagram-post"], [true, true]]);
  assert.deepEqual(platforms(["x"]), [["instagram-post"], [false, false]]);
  assert.deepEqual(platforms(["instagram-post"]), [["x"], [false, false]]);
  assert.deepEqual(
    noteTargets(card, ["x"]).map((o) => o.target.kind + ("platform" in o.target ? ` ${o.target.platform}` : "")),
    ["content", "file", "file", "file", "file", "text instagram-post", "alt", "alt", "alt", "alt"],
  );
  const one = cardOf(v2({ entries: [{ platform: "instagram-post", files: ["work-1"], text: "One.", aiLabel: false }] }));
  assert.equal(canSkip(one, [], "instagram-post"), false);
});

test("the bar names where an approval shares only while some, not all, of the card's platforms are skipped", () => {
  const card = cardOf(v2());
  assert.deepEqual(
    [sharingOnly(card, []), sharingOnly(card, ["x"]), sharingOnly(card, ["tiktok"]), sharingOnly(card, ["x", "instagram-post"])],
    [null, ["instagram-post"], null, null],
  );
});
