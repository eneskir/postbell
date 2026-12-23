import { test } from "node:test";
import assert from "node:assert/strict";
import { currentOf, decide, parseDecisionText, parseMoment, serializeDecision, type Fingerprint } from "./decision.ts";
import { changedSince, filesToHash, fingerprintOf, listedPaths, matches, parseHashedFiles, type HashedFile } from "./fingerprint.ts";
import { parseManifest, parseManifestText, type Content } from "./manifest.ts";
import type { PackageFile } from "./packages.ts";
import { sha256Hex } from "./sha256.ts";

const ID = "carousel";
const T0 = 1_765_000_000_000;

type Manifest = Record<string, unknown> & { files: Record<string, unknown>[]; entries: Record<string, unknown>[]; works: Record<string, unknown>[] };

// "images/B.png" sorts before "images/a.png" in ASCII and after it in a locale order.
const manifest = (): Manifest => ({
  schemaVersion: 2,
  id: ID,
  brand: "initech",
  date: "2026-11-16",
  language: "en",
  title: "Two paintings",
  rights: "public-domain",
  risk: "The year is approximate.",
  works: [{ id: "green-field", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum" }],
  files: [
    { id: "cover", kind: "image", role: "cover", path: "images/a.png", width: 80, height: 100, alt: "Title page." },
    { id: "work-1", kind: "image", role: "work", path: "images/2.png", width: 100, height: 100, alt: "A green field.", work: "green-field" },
    { id: "note-1", kind: "image", role: "note", path: "images/B.png", width: 160, height: 90, alt: "A note page." },
    { id: "spare", kind: "image", role: "detail", path: "images/1.png", width: 10, height: 10 },
  ],
  entries: [
    { platform: "x", files: ["work-1"], text: "Two paintings.", aiLabel: false, replies: [{ text: "Where it was painted.", files: ["note-1"] }] },
    { platform: "instagram-post", files: ["cover", "work-1", "note-1"], text: "Swipe for the note.", aiLabel: false },
  ],
  sources: [{ title: "Sample museum", url: "https://example.com/1", license: "CC0-1.0" }],
  aiUsage: { voice: false, visuals: false, text: false },
});

const textOf = (m: Manifest) => `${JSON.stringify(m, null, 2)}\n`;
const TEXT = textOf(manifest());

function contentOf(text: string): Content {
  const r = parseManifestText(text);
  if (!r.ok) assert.fail(JSON.stringify(r.error));
  return r.content;
}

type Disk = ReadonlyMap<string, { readonly bytes: string; readonly modifiedMs: number }>;

const disk = (entries: Record<string, string>, modifiedMs = T0): Disk =>
  new Map(Object.entries(entries).map(([path, bytes]) => [path, { bytes, modifiedMs }]));
const FILES = { "manifest.json": TEXT, "postbell-decision.json": "{}", "images/a.png": "cover", "images/2.png": "work", "images/B.png": "note", "images/1.png": "spare" };

const scanOf = (d: Disk): PackageFile[] => [...d].map(([path, f]) => ({ path, size: f.bytes.length, modifiedMs: f.modifiedMs }));
const hashOf = (d: Disk, paths: readonly string[]): HashedFile[] =>
  paths.map((path) => {
    const f = d.get(path);
    return f ? { path, sha256: sha256Hex(f.bytes), size: f.bytes.length, modifiedMs: f.modifiedMs } : { path, failure: "missing" };
  });

// The loader's steps: list, ask the shell to hash what may have changed, build.
function scan(text: string, d: Disk, previous: Fingerprint | null): { readonly fingerprint: Fingerprint; readonly hashed: readonly string[] } {
  const listed = listedPaths(contentOf(text));
  const scanned = scanOf(d);
  const hashed = filesToHash(listed, scanned, previous);
  return { fingerprint: fingerprintOf(text, listed, scanned, previous, hashOf(d, hashed)), hashed };
}

const withFile = (d: Disk, path: string, bytes: string | null, modifiedMs: number): Disk => {
  const next = new Map(d);
  if (bytes === null) next.delete(path);
  else next.set(path, { bytes, modifiedMs });
  return next;
};

test("listed paths are the manifest's distinct file paths, used by an entry or not", () => {
  assert.deepEqual(listedPaths(contentOf(TEXT)), ["images/a.png", "images/2.png", "images/B.png", "images/1.png"]);
  const v1 = parseManifest({
    schemaVersion: 1, id: "v1", brand: "initech", date: "2026-11-11", language: "en", title: "v1", approval: "approved",
    files: [{ id: "a", kind: "image", role: "main", path: "main.png", width: 1, height: 1 }, { id: "b", kind: "image", role: "card", path: "main.png", width: 1, height: 1 }],
    entries: [{ platform: "x", file: "a", text: "t", aiLabel: false }],
    sources: [{ title: "s", url: "https://example.com", license: "CC0-1.0" }],
    aiUsage: { voice: false, visuals: false, text: false },
  });
  assert.ok(v1.ok);
  assert.deepEqual(listedPaths(v1.content), ["main.png"]);
});

test("a fingerprint has every listed file in the folder, in ASCII order, and round-trips through the decision file", () => {
  const { fingerprint } = scan(TEXT, withFile(disk(FILES), "images/1.png", null, 0), null);
  assert.equal(fingerprint.manifest, sha256Hex(TEXT));
  assert.deepEqual(fingerprint.files, [
    { path: "images/2.png", sha256: sha256Hex("work"), size: 4, modifiedMs: T0 },
    { path: "images/B.png", sha256: sha256Hex("note"), size: 4, modifiedMs: T0 },
    { path: "images/a.png", sha256: sha256Hex("cover"), size: 5, modifiedMs: T0 },
  ]);
  const at = parseMoment("2026-12-06T10:00:00+03:00");
  assert.ok(at);
  const decided = decide(null, ID, { state: "approved", notes: [], fingerprint, manifestText: TEXT }, at);
  assert.ok(decided.ok, JSON.stringify(decided));
  const read = parseDecisionText(serializeDecision(decided.file), ID);
  assert.ok(read.ok, JSON.stringify(read));
  assert.deepEqual(currentOf(read.file)?.fingerprint, fingerprint);
});

test("only a listed file that is new or changed in size or time is hashed", () => {
  const first = scan(TEXT, disk(FILES), null);
  assert.deepEqual(first.hashed, ["images/a.png", "images/2.png", "images/B.png", "images/1.png"]);
  const previous = first.fingerprint;
  let d = withFile(disk(FILES), "images/2.png", "work", T0 + 1);
  d = withFile(d, "images/B.png", "note!", T0);
  d = withFile(d, "images/1.png", null, 0);
  d = withFile(d, "manifest.json", "changed", T0 + 9);
  const later = { ...previous, files: previous.files.filter((f) => f.path !== "images/a.png") };
  assert.deepEqual(filesToHash(listedPaths(contentOf(TEXT)), scanOf(d), later), ["images/a.png", "images/2.png", "images/B.png"]);
  assert.deepEqual(scan(TEXT, disk(FILES), previous).hashed, []);
});

test("the same bytes saved again are hashed once more and change nothing", () => {
  const before = scan(TEXT, disk(FILES), null).fingerprint;
  const resaved = withFile(disk(FILES), "images/2.png", "work", T0 + 60_000);
  const after = scan(TEXT, resaved, before);
  assert.deepEqual(after.hashed, ["images/2.png"]);
  assert.ok(matches(before, after.fingerprint));
  assert.deepEqual(changedSince(before, TEXT, after.fingerprint, TEXT), []);
  assert.deepEqual(scan(TEXT, resaved, after.fingerprint).hashed, [], "the new time is kept, so the next scan hashes nothing");
});

test("one replaced image is exactly that file, content changed", () => {
  const before = scan(TEXT, disk(FILES), null).fingerprint;
  const after = scan(TEXT, withFile(disk(FILES), "images/2.png", "new work", T0 + 1), before).fingerprint;
  assert.equal(matches(before, after), false);
  assert.deepEqual(changedSince(before, TEXT, after, TEXT), [{ kind: "file-changed", path: "images/2.png" }]);
});

test("a file that arrived and a file that went are told apart", () => {
  const before = scan(TEXT, withFile(disk(FILES), "images/1.png", null, 0), null).fingerprint;
  const after = scan(TEXT, withFile(disk(FILES), "images/B.png", null, 0), before).fingerprint;
  assert.deepEqual(changedSince(before, TEXT, after, TEXT), [
    { kind: "file-added", path: "images/1.png" },
    { kind: "file-removed", path: "images/B.png" },
  ]);
});

const edited = (change: (m: Manifest) => void): string => {
  const m = manifest();
  change(m);
  return textOf(m);
};
const fp = (text: string) => scan(text, disk(FILES), null).fingerprint;

test("a text edit after approval is that field, with its text before and after", () => {
  const text = edited((m) => (m.entries[0]!.text = "Two paintings, years apart."));
  const [approved, current] = [fp(TEXT), fp(text)];
  assert.deepEqual(changedSince(approved, TEXT, current, text), [
    { kind: "field", path: "entries[x].text", before: "Two paintings.", after: "Two paintings, years apart." },
  ]);
});

test("field paths name entries by platform, files and works by id, and other arrays by index", () => {
  const text = edited((m) => {
    delete m.risk;
    m.works[0]!.year = "c. 1911";
    m.files[0]!.alt = "Cover page.";
    (m.entries[0]!.replies as { text: string }[])[0]!.text = "Painted on the coast.";
    m.entries.push({ platform: "pinterest", files: ["cover"], text: "Pin", aiLabel: false });
    (m.sources as { url: string }[])[0]!.url = "https://example.com/2";
  });
  const [approved, current] = [fp(TEXT), fp(text)];
  const pin = { platform: "pinterest", files: ["cover"], text: "Pin", aiLabel: false };
  assert.deepEqual(changedSince(approved, TEXT, current, text), [
    { kind: "field", path: "risk", before: "The year is approximate.", after: undefined },
    { kind: "field", path: "works[green-field].year", before: "1911", after: "c. 1911" },
    { kind: "field", path: "files[cover].alt", before: "Title page.", after: "Cover page." },
    { kind: "field", path: "entries[x].replies[0].text", before: "Where it was painted.", after: "Painted on the coast." },
    { kind: "field", path: "entries[pinterest]", before: undefined, after: pin },
    { kind: "field", path: "sources[0].url", before: "https://example.com/1", after: "https://example.com/2" },
  ]);
});

test("reordering entries, files or works changes no field; reordering a carousel does", () => {
  const reordered = edited((m) => {
    m.entries.reverse();
    m.files.reverse();
    m.works.push({ id: "blue-harbor", title: "Blue Harbor" });
  });
  const base = edited((m) => m.works.unshift({ id: "blue-harbor", title: "Blue Harbor" }));
  const [before, after] = [fp(base), fp(reordered)];
  assert.equal(matches(before, after), false, "the manifest bytes differ");
  assert.deepEqual(changedSince(before, base, after, reordered), [{ kind: "manifest" }]);
  const carousel = edited((m) => (m.entries[1]!.files = ["work-1", "cover", "note-1"]));
  const [approved, current] = [fp(TEXT), fp(carousel)];
  assert.deepEqual(changedSince(approved, TEXT, current, carousel), [
    { kind: "field", path: "entries[instagram-post].files[0]", before: "cover", after: "work-1" },
    { kind: "field", path: "entries[instagram-post].files[1]", before: "work-1", after: "cover" },
  ]);
});

test("when the decided text is not JSON, a changed manifest is one item", () => {
  const text = edited((m) => (m.title = "Two paintings, retitled"));
  const before = scan(TEXT, disk(FILES), null).fingerprint;
  const after = scan(text, withFile(disk(FILES), "images/a.png", "new cover", T0 + 1), before).fingerprint;
  assert.deepEqual(changedSince(before, "not json", after, text), [{ kind: "manifest" }, { kind: "file-changed", path: "images/a.png" }]);
});

test("a decided text with more changes than a list can show is one item", () => {
  const extra = (n: number) => `${TEXT.trimEnd().slice(0, -1)},\n  "extra": ${JSON.stringify(Array.from({ length: n }, (_, i) => i))}\n}\n`;
  const [many, few] = [extra(200_000), extra(2)];
  const before = (text: string) => ({ ...fp(TEXT), manifest: sha256Hex(text) });
  const text = edited((m) => (m.title = "Two paintings, retitled"));
  assert.equal(changedSince(before(few), few, fp(text), text).length, 2);
  const now = JSON.stringify({ extra: Array.from({ length: 200_000 }, (_, i) => i + 1) });
  assert.deepEqual(changedSince(before(many), many, before(now), now).filter((c) => c.kind === "field" || c.kind === "manifest"), [{ kind: "manifest" }]);
});

test("a field named like an object member is compared as data", () => {
  const text = `${TEXT.trimEnd().slice(0, -1)},\n  "constructor": "x"\n}\n`;
  const approved = fp(TEXT);
  const current = { ...approved, manifest: sha256Hex(text) };
  assert.deepEqual(changedSince(approved, TEXT, current, text), [{ kind: "field", path: "constructor", before: undefined, after: "x" }]);
});

test("an identity array whose items lack or repeat their identity is compared by index", () => {
  const broken = edited((m) => (m.files[1]!.id = "cover"));
  const text = edited((m) => (m.files[1]!.alt = "A field."));
  const approved = { ...fp(TEXT), manifest: sha256Hex(broken) };
  assert.deepEqual(changedSince(approved, broken, fp(text), text), [
    { kind: "field", path: "files[1].id", before: "cover", after: "work-1" },
    { kind: "field", path: "files[1].alt", before: "A green field.", after: "A field." },
  ]);
});

test("a match compares the manifest and each listed file's content, not size or time", () => {
  const a = fp(TEXT);
  const touched = { ...a, files: [...a.files].reverse().map((f) => ({ ...f, size: f.size + 1, modifiedMs: f.modifiedMs + 1 })) };
  assert.ok(matches(a, touched));
  assert.equal(matches(a, { ...a, manifest: sha256Hex("other") }), false);
  assert.equal(matches(a, { ...a, files: a.files.slice(1) }), false);
  assert.equal(matches({ ...a, files: a.files.slice(1) }, a), false);
  assert.equal(matches(a, { ...a, files: a.files.map((f, i) => (i === 0 ? { ...f, sha256: sha256Hex("x") } : f)) }), false);
});

test("building keeps an unchanged file's earlier item, leaves out a file gone before hashing and refuses an unhashed change", () => {
  const listed = ["images/1.png", "images/2.png"];
  const scanned = scanOf(disk({ "images/1.png": "one", "images/2.png": "two" }));
  const kept = { path: "images/1.png", sha256: sha256Hex("as hashed before"), size: 3, modifiedMs: T0 };
  const previous: Fingerprint = { manifest: sha256Hex(TEXT), files: [kept] };
  const built = fingerprintOf(TEXT, listed, scanned, previous, [{ path: "images/2.png", failure: "missing" }]);
  assert.deepEqual(built.files, [kept]);
  assert.throws(() => fingerprintOf(TEXT, listed, scanned, null, []), RangeError);
});

test("the shell's hash answer is taken only with one valid item per requested path, in order", () => {
  // Matches the Rust test `hashed_and_scanned_files_serialize_to_the_contract`.
  const abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  assert.equal(sha256Hex("abc"), abc);
  const raw = [
    { path: "images/a.png", sha256: abc, size: 3, modifiedMs: -1501 },
    { path: "images", failure: "not-file" },
    { path: "a.png", failure: "missing" },
  ];
  const paths = ["images/a.png", "images", "a.png"];
  assert.deepEqual(parseHashedFiles(raw, paths), raw);
  const bad = (i: number, item: unknown) => raw.map((x, j) => (j === i ? item : x));
  for (const wrong of [
    [...raw].reverse(),
    raw.slice(0, 2),
    "[]",
    bad(0, { ...raw[0], sha256: abc.toUpperCase() }),
    bad(0, { ...raw[0], size: -1 }),
    bad(0, { ...raw[0], modifiedMs: 1.5 }),
    bad(0, { path: "images/a.png", sha256: abc, size: 3 }),
    bad(0, { ...raw[0], failure: "missing-ish" }),
    bad(1, { path: "images", failure: "gone" }),
    bad(2, null),
  ]) {
    assert.equal(parseHashedFiles(wrong, paths), null, JSON.stringify(wrong));
  }
});

test("a text-only package is fingerprinted by its manifest alone, and a changed text is its field", () => {
  const m = { ...manifest(), works: [], rights: "own", files: [], entries: [{ platform: "x", files: [], text: "News.", aiLabel: false, replies: [{ text: "More." }] }] };
  const text = textOf(m);
  const before = scan(text, disk({ "manifest.json": text, "postbell-decision.json": "{}" }), null);
  assert.deepEqual([before.hashed, before.fingerprint], [[], { manifest: sha256Hex(text), files: [] }]);
  assert.ok(matches(before.fingerprint, scan(text, disk({ "manifest.json": text }), before.fingerprint).fingerprint));
  const edited = textOf({ ...m, entries: [{ ...m.entries[0]!, text: "Newer." }] });
  const after = scan(edited, disk({ "manifest.json": edited }), before.fingerprint).fingerprint;
  assert.equal(matches(before.fingerprint, after), false);
  assert.deepEqual(changedSince(before.fingerprint, text, after, edited), [{ kind: "field", path: "entries[x].text", before: "News.", after: "Newer." }]);
});
