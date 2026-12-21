import { test } from "node:test";
import assert from "node:assert/strict";
import { parseManifest, parseManifestText } from "./manifest.ts";
import { manifestSchemaV1 } from "./manifest.gen.ts";

const valid = () => ({
  schemaVersion: 1,
  id: "initech-2026-11-12-hidden-dog",
  brand: "initech",
  date: "2026-11-12",
  language: "en",
  title: "The dog hiding in the corner",
  approval: "approved",
  files: [
    { id: "main", kind: "video", role: "main", path: "main.mp4", width: 1080, height: 1920, durationSec: 42.5 },
    { id: "card", kind: "image", role: "card", path: "images/card-16x9.png", width: 160, height: 90 },
  ],
  entries: [
    { platform: "tiktok", file: "main", text: "Look at the lower left corner first.", aiLabel: true },
    { platform: "x", file: "card", text: "Look at the lower left corner first.", aiLabel: false },
  ],
  sources: [{ title: "Sample museum, artwork page", url: "https://example.com/artwork/1", license: "CC0-1.0" }],
  aiUsage: { voice: true, visuals: false, text: true },
});

const errorOf = (raw: unknown) => {
  const r = parseManifest(raw);
  assert.equal(r.ok, false, "expected an error");
  return r.ok ? null : r.error;
};

test("a version 1 package becomes entries of one file and no replies, approved by its manifest", () => {
  const r = parseManifest(valid());
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.approval, { by: "manifest", state: "approved" });
  assert.equal(r.content.brand, "initech");
  assert.equal(r.content.date, "2026-11-12");
  assert.deepEqual([r.content.rights, r.content.risk, r.content.works], [null, null, []]);
  const [main, card] = valid().files;
  assert.deepEqual(r.content.entries, [
    { platform: "tiktok", files: [main], text: "Look at the lower left corner first.", aiLabel: true, replies: [] },
    { platform: "x", files: [card], text: "Look at the lower left corner first.", aiLabel: false, replies: [] },
  ]);
});

test("missing field: invalid-shape with the field path", () => {
  const m = valid() as Record<string, unknown>;
  delete m.title;
  assert.deepEqual(errorOf(m), { code: "invalid-shape", path: "title", rule: "required" });
});

test("every required top-level field fails with its own path when removed", () => {
  for (const key of manifestSchemaV1.required ?? []) {
    if (key === "schemaVersion") continue;
    const m = valid() as Record<string, unknown>;
    delete m[key];
    assert.deepEqual(errorOf(m), { code: "invalid-shape", path: key, rule: "required" }, key);
  }
});

test("a version other than 1 or 2 gives unknown-version; version 2 judges a package by its own schema", () => {
  assert.deepEqual(errorOf({ ...valid(), schemaVersion: 3, title: 7 }), { code: "unknown-version", version: 3 });
  assert.deepEqual(errorOf({ ...valid(), schemaVersion: 2 }), { code: "invalid-shape", path: "rights", rule: "required" });
  assert.deepEqual(errorOf({ ...valid(), schemaVersion: "1" }), { code: "unknown-version", version: "1" });
  const m = valid() as Record<string, unknown>;
  delete m.schemaVersion;
  assert.deepEqual(errorOf(m), { code: "invalid-shape", path: "schemaVersion", rule: "required" });
});

test("an unapproved version 1 package parses with its approval; a broken shape is still an error", () => {
  for (const state of ["pending", "revision"] as const) {
    const r = parseManifest({ ...valid(), approval: state });
    assert.deepEqual(r.ok && r.approval, { by: "manifest", state });
  }
  const m = { ...valid(), approval: "pending" } as Record<string, unknown>;
  delete m.title;
  assert.equal(errorOf(m)?.code, "invalid-shape");
});

test("rules the schema cannot express: calendar date, file reference, duplicates, video duration", () => {
  assert.deepEqual(errorOf({ ...valid(), date: "2026-02-30" }), { code: "invalid-shape", path: "date", rule: "date" });
  const v = valid();
  assert.deepEqual(errorOf({ ...v, entries: [{ ...v.entries[0], file: "missing" }] }), { code: "invalid-shape", path: "entries[0].file", rule: "reference" });
  assert.deepEqual(errorOf({ ...v, entries: [v.entries[0], v.entries[0]] }), { code: "invalid-shape", path: "entries[1].platform", rule: "unique" });
  assert.deepEqual(errorOf({ ...v, files: [v.files[0], v.files[0]] }), { code: "invalid-shape", path: "files[1].id", rule: "unique" });
  const { durationSec: _, ...noDuration } = v.files[0]!;
  assert.deepEqual(errorOf({ ...v, files: [noDuration, v.files[1]] }), { code: "invalid-shape", path: "files[0].durationSec", rule: "required" });
});

test("a lone surrogate (JSON escape \\ud83d) fails the unicode rule; a paired emoji passes", () => {
  const text = JSON.stringify(valid()).replace('"The dog hiding in the corner"', '"The dog \\ud83d"');
  assert.deepEqual(parseManifestText(text), { ok: false, error: { code: "invalid-shape", path: "title", rule: "unicode" } });
  const v = valid();
  assert.deepEqual(errorOf({ ...v, entries: [v.entries[0], { ...v.entries[1], text: "x \udc36 y" }] }), { code: "invalid-shape", path: "entries[1].text", rule: "unicode" });
  assert.deepEqual(errorOf({ ...v, sources: [{ ...v.sources[0], title: "\ud83d\ud83d" }] }), { code: "invalid-shape", path: "sources[0].title", rule: "unicode" });
  const ok = parseManifestText(JSON.stringify({ ...v, title: "Dog 🐶 🐶" }));
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.content.title, "Dog 🐶 🐶");
});

test("rejected at the boundary: unknown platform, extra field, path leaving the folder, non-https source", () => {
  const v = valid();
  assert.deepEqual(errorOf({ ...v, entries: [{ ...v.entries[0], platform: "facebook" }] }), { code: "invalid-shape", path: "entries[0].platform", rule: "enum" });
  assert.deepEqual(errorOf({ ...v, extra: 1 }), { code: "invalid-shape", path: "extra", rule: "additionalProperties" });
  assert.deepEqual(errorOf({ ...v, files: [{ ...v.files[0], path: "../main.mp4" }, v.files[1]] }), { code: "invalid-shape", path: "files[0].path", rule: "pattern" });
  assert.deepEqual(errorOf({ ...v, files: [{ ...v.files[0], path: "C:/main.mp4" }, v.files[1]] }), { code: "invalid-shape", path: "files[0].path", rule: "pattern" });
  assert.deepEqual(errorOf({ ...v, sources: [{ ...v.sources[0], url: "http://example.com" }] }), { code: "invalid-shape", path: "sources[0].url", rule: "pattern" });
  assert.deepEqual(errorOf({ ...v, files: [{ ...v.files[0], width: 10.5 }, v.files[1]] }), { code: "invalid-shape", path: "files[0].width", rule: "type" });
});

test("broken JSON text gives invalid-json; a non-object value gives invalid-shape", () => {
  assert.deepEqual(parseManifestText('{"schemaVersion": 1,'), { ok: false, error: { code: "invalid-json" } });
  assert.deepEqual(errorOf([]), { code: "invalid-shape", path: "$", rule: "type" });
  assert.equal(parseManifestText(JSON.stringify(valid())).ok, true);
});

// Loose types so that each rule test can break one field of a valid version 2 package.
type Raw = Record<string, unknown>;
type V2 = Raw & {
  date: string;
  works: Raw[];
  files: Raw[];
  entries: (Raw & { platform: string; files: string[]; replies?: (Raw & { files?: string[] })[] })[];
};

const validV2 = (): V2 => ({
  schemaVersion: 2,
  id: "initech-2026-11-16-carousel",
  brand: "initech",
  date: "2026-11-16",
  language: "en",
  title: "Two paintings of the same coast",
  rights: "public-domain",
  risk: "İkinci eserin yılı kaynakta yaklaşık verilmiş.",
  works: [
    { id: "w1", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum" },
    { id: "w2", maker: "Firstname Lastname", title: "Blue Harbor", year: "c. 1925", source: "Sample museum" },
  ],
  files: [
    { id: "cover", kind: "image", role: "cover", path: "images/cover.png", width: 80, height: 100, alt: "Title page." },
    { id: "work-1", kind: "image", role: "work", path: "images/work-1.png", width: 100, height: 100, alt: "A green field.", work: "w1" },
    { id: "work-2", kind: "image", role: "work", path: "images/work-2.png", width: 80, height: 100, alt: "A blue harbor.", work: "w2" },
    { id: "note-1", kind: "image", role: "note", path: "images/note-1.png", width: 160, height: 90, alt: "A note page.", work: "w1" },
    { id: "film", kind: "video", role: "main", path: "film.mp4", width: 1920, height: 1080, durationSec: 600 },
    { id: "film-cover", kind: "image", role: "thumbnail", path: "images/film-cover.png", width: 1920, height: 1080, alt: "A harbor at dusk." },
  ],
  entries: [
    {
      platform: "x",
      files: ["work-1", "work-2"],
      text: "Two paintings.",
      aiLabel: false,
      replies: [{ text: "Where the field was painted.", files: ["note-1"] }, { text: "Both are in the Sample museum." }],
    },
    { platform: "instagram-post", files: ["cover", "work-1", "work-2"], text: "Swipe for the second one.", aiLabel: false },
    { platform: "youtube", title: "Two paintings, in full", files: ["film", "film-cover"], text: "", aiLabel: true },
  ],
  sources: [{ title: "Sample museum, collection page", url: "https://example.com/collection/1" }],
  aiUsage: { voice: false, visuals: false, text: false },
});

test("version 2: every field lands in the model, works resolved on files, replies with their files, approved by a decision", () => {
  const r = parseManifest(validV2());
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.approval, { by: "decision" });
  const [w1, w2] = validV2().works;
  const c = r.content;
  assert.deepEqual([c.rights, c.risk, c.works], ["public-domain", "İkinci eserin yılı kaynakta yaklaşık verilmiş.", [w1, w2]]);
  const work1 = { id: "work-1", kind: "image", role: "work", path: "images/work-1.png", width: 100, height: 100, alt: "A green field.", work: w1 };
  const work2 = { id: "work-2", kind: "image", role: "work", path: "images/work-2.png", width: 80, height: 100, alt: "A blue harbor.", work: w2 };
  const note1 = { id: "note-1", kind: "image", role: "note", path: "images/note-1.png", width: 160, height: 90, alt: "A note page.", work: w1 };
  const cover = { id: "cover", kind: "image", role: "cover", path: "images/cover.png", width: 80, height: 100, alt: "Title page." };
  assert.deepEqual(c.files.slice(0, 4), [cover, work1, work2, note1]);
  assert.deepEqual(c.entries[0], {
    platform: "x",
    files: [work1, work2],
    text: "Two paintings.",
    aiLabel: false,
    replies: [
      { text: "Where the field was painted.", files: [note1] },
      { text: "Both are in the Sample museum.", files: [] },
    ],
  });
  assert.deepEqual(c.entries[1], { platform: "instagram-post", files: [cover, work1, work2], text: "Swipe for the second one.", aiLabel: false, replies: [] });
  assert.deepEqual(
    [c.entries[2]?.platform, c.entries[2]?.title, c.entries[2]?.files.map((f) => f.id), c.entries[2]?.aiLabel],
    ["youtube", "Two paintings, in full", ["film", "film-cover"], true],
  );
  assert.deepEqual(c.sources, [{ title: "Sample museum, collection page", url: "https://example.com/collection/1" }]);

  const { risk: _, works: __, ...bare } = validV2();
  const own = parseManifest({ ...bare, rights: "own", files: [cover], entries: [{ platform: "instagram-post", files: ["cover"], text: "", aiLabel: false }] });
  assert.deepEqual(own.ok ? [own.content.rights, own.content.risk, own.content.works] : own.error, ["own", null, []]);
});

test("version 2 has no approval field: a decision file holds it", () => {
  assert.deepEqual(errorOf({ ...validV2(), approval: "approved" }), { code: "invalid-shape", path: "approval", rule: "additionalProperties" });
});

const at = <T>(list: readonly T[] | undefined, i: number): T => {
  const item = list?.[i];
  assert.ok(item !== undefined, `no item ${i}`);
  return item;
};

// One row per version 2 parser rule: how to break it, then the path and the rule of the failure.
const V2_RULES: readonly (readonly [string, (m: V2) => void, string, string])[] = [
  ["a lone surrogate in a reply", (m) => void (at(at(m.entries, 0).replies, 1).text = "Both \ud83d"), "entries[0].replies[1].text", "unicode"],
  ["a day not in the calendar", (m) => void (m.date = "2026-02-29"), "date", "date"],
  ["two works with one id", (m) => void (at(m.works, 1).id = "w1"), "works[1].id", "unique"],
  ["two files with one id", (m) => void (at(m.files, 3).id = "work-2"), "files[3].id", "unique"],
  ["two paths that differ only in letter case", (m) => void (at(m.files, 2).path = "Images/WORK-1.png"), "files[2].path", "unique"],
  ["two entries for one platform", (m) => void (at(m.entries, 1).platform = "x"), "entries[1].platform", "unique"],
  ["a file used by the entry and again by its reply", (m) => void (at(at(m.entries, 0).replies, 1).files = ["work-2"]), "entries[0].replies[1].files[0]", "unique"],
  [
    "two thumbnails in one entry",
    (m) => {
      m.files.push({ id: "film-cover-2", kind: "image", role: "thumbnail", path: "images/film-cover-2.png", width: 1920, height: 1080 });
      at(m.entries, 2).files.push("film-cover-2");
    },
    "entries[2].files[2]",
    "unique",
  ],
  ["an entry file not in files", (m) => void (at(m.entries, 1).files[2] = "work-3"), "entries[1].files[2]", "reference"],
  ["a reply file not in files", (m) => void (at(at(m.entries, 0).replies, 0).files = ["note-2"]), "entries[0].replies[0].files[0]", "reference"],
  ["a file's work not in works", (m) => void (at(m.files, 3).work = "w3"), "files[3].work", "reference"],
  ["a work file without its work", (m) => void delete at(m.files, 2).work, "files[2].work", "required"],
  ["a video without a duration", (m) => void delete at(m.files, 4).durationSec, "files[4].durationSec", "required"],
  ["a YouTube entry without a title", (m) => void delete at(m.entries, 2).title, "entries[2].title", "required"],
  [
    "a YouTube Shorts entry without a title",
    (m) => {
      const shorts = at(m.entries, 2);
      shorts.platform = "youtube-shorts";
      delete shorts.title;
    },
    "entries[2].title",
    "required",
  ],
  ["replies on Instagram, even empty", (m) => void (at(m.entries, 1).replies = []), "entries[1].replies", "not-allowed"],
  ["a title off YouTube", (m) => void (at(m.entries, 0).title = "Two paintings"), "entries[0].title", "not-allowed"],
  ["alt text on a video", (m) => void (at(m.files, 4).alt = "A harbor."), "files[4].alt", "not-allowed"],
  ["a duration on an image", (m) => void (at(m.files, 0).durationSec = 5), "files[0].durationSec", "not-allowed"],
  [
    "a thumbnail that is a video",
    (m) => {
      const cover = at(m.files, 5);
      delete cover.alt;
      Object.assign(cover, { kind: "video", durationSec: 1 });
    },
    "files[5].role",
    "not-allowed",
  ],
  ["a thumbnail in an entry without a video", (m) => void at(m.entries, 1).files.push("film-cover"), "entries[1].files[3]", "not-allowed"],
  [
    "a thumbnail in a reply, even beside a video",
    (m) => {
      at(m.entries, 0).files.push("film");
      at(at(m.entries, 0).replies, 1).files = ["film-cover"];
    },
    "entries[0].replies[1].files[0]",
    "not-allowed",
  ],
  ["a file named manifest.json in any letter case", (m) => void (at(m.files, 3).path = "notes/Manifest.JSON"), "files[3].path", "not-allowed"],
  ["a postbell-* file in any letter case", (m) => void (at(m.files, 3).path = "POSTBELL-decision.json"), "files[3].path", "not-allowed"],
];

for (const [name, breakIt, path, rule] of V2_RULES)
  test(`version 2 ${rule}: ${name}`, () => {
    const m = validV2();
    breakIt(m);
    assert.deepEqual(errorOf(m), { code: "invalid-shape", path, rule });
  });

test("version 2 may list no files: a text-only X thread parses; version 1 still needs a file", () => {
  const common = { id: "news", brand: "initech", date: "2026-11-18", language: "en", title: "News", sources: [], aiUsage: { voice: false, visuals: false, text: false } };
  const r = parseManifest({
    ...common, schemaVersion: 2, rights: "own", files: [],
    entries: [{ platform: "x", files: [], text: "News.", aiLabel: false, replies: [{ text: "Part two." }, { text: "Part three." }] }],
  });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.content.files, []);
  assert.deepEqual(r.content.entries.map((e) => [e.platform, e.files.length, e.replies.map((x) => x.files.length)]), [["x", 0, [0, 0]]]);
  const v1 = parseManifest({ ...common, schemaVersion: 1, approval: "approved", files: [], entries: [], sources: [{ title: "s", url: "https://example.com", license: "CC0-1.0" }] });
  assert.equal(v1.ok, false);
});
