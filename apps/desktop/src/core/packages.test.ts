import { test } from "node:test";
import assert from "node:assert/strict";
import { DECISION_FILE, decide, moveDay, parseMoment, serializeDecision, skipPlatform, undo, type ActionResult, type DecisionFile, type Fingerprint } from "./decision.ts";
import { fingerprintOf, listedPaths, type HashedFile } from "./fingerprint.ts";
import { parseManifestText } from "./manifest.ts";
import { DEFAULT_LOOK, lookOf } from "./page-look.ts";
import {
  folderStateOf,
  loadPackages,
  MAX_FOLDER_HASHED,
  parseFileStamp,
  parsePackageDirs,
  type BrandScan,
  type HashFiles,
  type LoadedPackages,
  type PackageDecision,
  type PackageDir,
  type PackageFile,
} from "./packages.ts";
import { serializePages } from "./pages.ts";
import { sha256Hex } from "./sha256.ts";
import type { BrandId } from "./shares.ts";
import { parseDate } from "./time.ts";

const manifest = (id: string, brand = "initech") =>
  JSON.stringify({
    schemaVersion: 1, id, brand, date: "2026-11-12", language: "en", title: id, approval: "approved",
    files: [
      { id: "main", kind: "video", role: "main", path: "main.mp4", width: 1080, height: 1920, durationSec: 30 },
      { id: "card", kind: "image", role: "card", path: "images/card.png", width: 1000, height: 1500 },
    ],
    entries: [{ platform: "x", file: "main", text: "text", aiLabel: true }],
    sources: [{ title: "source", url: "https://example.com", license: "CC0-1.0" }],
    aiUsage: { voice: false, visuals: true, text: false },
  });
const fakeSize = (path: string) => path.length;
const pkg = (dir: string, text: string | null, files = ["main.mp4", "images/card.png", "manifest.json"]): PackageDir => ({
  dir,
  manifest: text,
  files: files.map((path) => ({ path, size: fakeSize(path), modifiedMs: 0 })),
  decision: { kind: "none" },
  pages: null,
});
const B = "initech" as BrandId;

const FOLDER = "D:/brand";
// Fails the test when the loader asks the shell to hash.
const noHash: HashFiles = async () => assert.fail("hashed");
const scan = (packages: readonly PackageDir[], brand = B): BrandScan => ({ brand, folder: FOLDER, packages });
const reviews = (r: LoadedPackages) => r.packages.map((p) => [p.content.id, p.review.kind, p.decision.kind]);

test("packages become contents; a missing file is keyed by brand/content/path", async () => {
  const r = await loadPackages([scan([pkg("2026-11-12/a", manifest("a")), pkg("2026-11-12/b", manifest("b"), ["main.mp4"])])], noHash);
  assert.deepEqual(r.contents.map((c) => c.id), ["a", "b"]);
  assert.deepEqual([...r.missingFiles], ["initech/b/images/card.png"]);
  assert.deepEqual(
    [...r.stamps],
    [
      ["initech/a/main.mp4", { size: 8, modifiedMs: 0 }],
      ["initech/a/images/card.png", { size: 15, modifiedMs: 0 }],
      ["initech/b/main.mp4", { size: 8, modifiedMs: 0 }],
    ],
  );
  assert.deepEqual([...r.dirs], [["initech/a", "2026-11-12/a"], ["initech/b", "2026-11-12/b"]]);
  assert.deepEqual(r.rejected, []);
});

test("unreadable, invalid, other-brand and duplicate-id packages are rejected with their reason", async () => {
  const r = await loadPackages(
    [scan([pkg("1/unreadable", null), pkg("2/broken", "{"), pkg("3/other", manifest("c", "globex")), pkg("4/first", manifest("d")), pkg("5/second", manifest("d"))])],
    noHash,
  );
  assert.deepEqual(r.contents.map((c) => c.id), ["d"]);
  assert.deepEqual(
    r.rejected.map((x) => [x.dir, x.why.code]),
    [["1/unreadable", "manifest-unreadable"], ["2/broken", "manifest"], ["3/other", "brand-mismatch"], ["5/second", "duplicate-id"]],
  );
});

test("a post of an AI app never takes the place of another package with its id, wherever that one lies", async () => {
  const r = await loadPackages([scan([pkg("ai/launch", manifest("launch")), pkg("content/launch", manifest("launch")), pkg("air/other", manifest("other"))])], noHash);
  assert.deepEqual([...r.dirs.values()], ["air/other", "content/launch"]);
  assert.deepEqual(r.rejected.map((x) => [x.dir, x.why.code]), [["ai/launch", "duplicate-id"]]);
});

test("a version 1 package waiting for approval is listed, not shared, not rejected and holds no id; a newer version is rejected as newer", async () => {
  const raw = (id: string, patch: object) => JSON.stringify({ ...JSON.parse(manifest(id)), ...patch });
  const r = await loadPackages(
    [
      scan([
        pkg("1/pending", raw("p", { approval: "pending" })),
        pkg("2/revision", raw("r", { approval: "revision" })),
        pkg("3/v3", raw("x", { schemaVersion: 3 })),
        pkg("4/v-text", raw("x", { schemaVersion: "2" })),
        pkg("5/v-half", raw("x", { schemaVersion: 1.5 })),
        pkg("6/approved", manifest("a")),
        pkg("7/other-brand", raw("o", { brand: "globex", approval: "pending" })),
        pkg("8/approved-later", manifest("p")),
      ]),
    ],
    noHash,
  );
  assert.deepEqual(r.contents.map((c) => c.id), ["a", "p"]);
  assert.deepEqual(reviews(r), [["p", "pending", "manifest"], ["r", "revision", "manifest"], ["a", "approved", "manifest"], ["p", "approved", "manifest"]]);
  assert.deepEqual([...r.dirs], [["initech/a", "6/approved"], ["initech/p", "8/approved-later"]]);
  assert.deepEqual(
    r.rejected.map((x) => [x.dir, x.why]),
    [
      ["3/v3", { code: "newer-version", version: 3 }],
      ["4/v-text", { code: "manifest", error: { code: "unknown-version", version: "2" } }],
      ["5/v-half", { code: "manifest", error: { code: "unknown-version", version: 1.5 } }],
    ],
  );
});

test("the same id in two brands is not rejected", async () => {
  const r = await loadPackages([scan([pkg("x", manifest("same"))]), scan([pkg("x", manifest("same", "globex"))], "globex" as BrandId)], noHash);
  assert.equal(r.contents.length, 2);
});

// Version 2: a package folder on a fake disk, its decision taken by the core as the card will take it.
const T0 = 1_765_000_000_000;
const v2 = (id: string, patch: object = {}) =>
  `${JSON.stringify({
    schemaVersion: 2, id, brand: "initech", date: "2026-11-16", language: "en", title: id, rights: "own",
    files: [
      { id: "cover", kind: "image", role: "cover", path: "images/cover.png", width: 80, height: 100 },
      { id: "page", kind: "image", role: "note", path: "images/page.png", width: 80, height: 100 },
    ],
    entries: [
      { platform: "x", files: ["cover"], text: "text", aiLabel: false },
      { platform: "instagram-post", files: ["cover", "page"], text: "text", aiLabel: false },
    ],
    sources: [],
    aiUsage: { voice: false, visuals: false, text: false },
    ...patch,
  })}\n`;

type Disk = Readonly<Record<string, { readonly bytes: string; readonly modifiedMs: number }>>;
const DISK: Disk = { "images/cover.png": { bytes: "cover", modifiedMs: T0 }, "images/page.png": { bytes: "page", modifiedMs: T0 } };
const signature = (disk: Disk, path: string): HashedFile => {
  const f = disk[path];
  return f ? { path, sha256: sha256Hex(f.bytes), size: f.bytes.length, modifiedMs: f.modifiedMs } : { path, failure: "missing" };
};
const filesOn = (disk: Disk, manifestText: string, decisionText: string | null): PackageFile[] => [
  { path: "manifest.json", size: manifestText.length, modifiedMs: T0 },
  ...Object.entries(disk).map(([path, f]) => ({ path, size: f.bytes.length, modifiedMs: f.modifiedMs })),
  ...(decisionText === null ? [] : [{ path: DECISION_FILE, size: decisionText.length, modifiedMs: T0 + 9 }]),
];
const fingerprintOn = (disk: Disk, manifestText: string): Fingerprint => {
  const r = parseManifestText(manifestText);
  if (!r.ok) assert.fail(JSON.stringify(r.error));
  const listed = listedPaths(r.content);
  return fingerprintOf(manifestText, listed, filesOn(disk, manifestText, null), null, listed.map((p) => signature(disk, p)));
};
const AT = parseMoment("2026-12-06T10:00:00+03:00");
const at = (): NonNullable<typeof AT> => AT ?? assert.fail("moment");
const done = (r: ActionResult): DecisionFile => (r.ok ? r.file : assert.fail(JSON.stringify(r)));
const approve = (id: string, manifestText: string, disk = DISK, file: DecisionFile | null = null) =>
  done(decide(file, id, { state: "approved", notes: [], fingerprint: fingerprintOn(disk, manifestText), manifestText: manifestText }, at()));
const verdict = (id: string, state: "revision" | "held", manifestText: string) => {
  const fingerprint = fingerprintOn(DISK, manifestText);
  return done(decide(null, id, state === "held" ? { state, notes: [], fingerprint } : { state, notes: [], fingerprint, manifestText }, at()));
};

const v2pkg = (dir: string, manifestText: string, decision: DecisionFile | string | null, disk = DISK): PackageDir => {
  const text = decision === null || typeof decision === "string" ? decision : serializeDecision(decision);
  return { dir, manifest: manifestText, files: filesOn(disk, manifestText, text), decision: text === null ? { kind: "none" } : { kind: "text", text }, pages: null };
};

// The shell's hash over a disk, recording what it was asked.
function hashOn(disk: Disk) {
  const asked: string[][] = [];
  const hash: HashFiles = async (folder, dir, paths) => {
    assert.equal(folder, FOLDER);
    asked.push([dir, ...paths]);
    return { ok: true, value: paths.map((p) => signature(disk, p)) };
  };
  return { hash, asked };
}

test("version 2: undecided waits; approved and unchanged is shared without hashing; held or pending is not shared, and held ignores changes", async () => {
  const text = v2("a");
  const undone = done(undo(approve("u", v2("u")), at(), fingerprintOn(DISK, v2("u"))));
  const redrawn: Disk = { ...DISK, "images/page.png": { bytes: "new page", modifiedMs: T0 + 5 } };
  const r = await loadPackages(
    [
      scan([
        v2pkg("1/none", v2("n"), null),
        v2pkg("2/approved", text, approve("a", text)),
        v2pkg("3/held", v2("h"), verdict("h", "held", v2("h"))),
        v2pkg("4/undone", v2("u"), undone),
        v2pkg("5/held-changed", v2("m", { title: "new" }), verdict("m", "held", v2("m")), redrawn),
      ]),
    ],
    noHash,
  );
  assert.deepEqual(reviews(r), [["n", "pending", "none"], ["a", "approved", "read"], ["h", "held", "read"], ["u", "pending", "read"], ["m", "held", "read"]]);
  assert.deepEqual(r.contents.map((c) => c.id), ["a"]);
  assert.deepEqual([...r.dirs], [["initech/n", "1/none"], ["initech/a", "2/approved"], ["initech/h", "3/held"], ["initech/u", "4/undone"], ["initech/m", "5/held-changed"]]);
  assert.deepEqual(r.rejected, []);
});

test("version 2: a file saved again with the same bytes is hashed and stays approved; changed bytes or a changed manifest give changed", async () => {
  const text = v2("a");
  const file = approve("a", text);
  const resaved: Disk = { ...DISK, "images/page.png": { bytes: "page", modifiedMs: T0 + 5 } };
  const same = hashOn(resaved);
  const kept = await loadPackages([scan([v2pkg("a", text, file, resaved)])], same.hash);
  assert.deepEqual([reviews(kept), same.asked], [[["a", "approved", "read"]], [["a", "images/page.png"]]]);

  const redrawn: Disk = { ...DISK, "images/page.png": { bytes: "new page", modifiedMs: T0 + 5 } };
  const changed = await loadPackages([scan([v2pkg("a", text, file, redrawn)])], hashOn(redrawn).hash);
  assert.deepEqual([reviews(changed), changed.contents], [[["a", "changed", "read"]], []]);

  const retitled = await loadPackages([scan([v2pkg("a", v2("a", { title: "new" }), file)])], noHash);
  assert.deepEqual(reviews(retitled), [["a", "changed", "read"]]);
  assert.deepEqual(retitled.packages[0]?.review, { kind: "changed", since: "approved", changes: [{ kind: "field", path: "title", before: "a", after: "new" }], before: text });
  assert.deepEqual(changed.packages[0]?.review, { kind: "changed", since: "approved", changes: [{ kind: "file-changed", path: "images/page.png" }], before: text });

  const removed: Disk = { "images/cover.png": DISK["images/cover.png"]! };
  const gone = await loadPackages([scan([v2pkg("a", text, file, removed)])], noHash);
  assert.deepEqual(reviews(gone), [["a", "changed", "read"]]);
});

test("version 2: approved again after a change, the package is shared; a revision holds until the package changes", async () => {
  const before = v2("a");
  const after = v2("a", { title: "new" });
  const again = approve("a", after, DISK, approve("a", before));
  const r = await loadPackages([scan([v2pkg("1/a", after, again), v2pkg("2/r", v2("r"), verdict("r", "revision", v2("r"))), v2pkg("3/c", v2("c", { title: "new" }), verdict("c", "revision", v2("c")))])], noHash);
  assert.deepEqual(reviews(r), [["a", "approved", "read"], ["r", "revision", "read"], ["c", "changed", "read"]]);
  // A revision keeps the manifest it was given on, so its change names the fields.
  assert.deepEqual(r.packages[2]?.review, { kind: "changed", since: "revision", changes: [{ kind: "field", path: "title", before: "c", after: "new" }], before: v2("c") });
  assert.deepEqual(r.contents.map((c) => c.id), ["a"]);
});

test("version 2: a skipped platform has no entry in the shared content, and a moved day replaces its date; the listed package keeps both", async () => {
  const text = v2("a");
  const day = parseDate("2026-11-20") ?? assert.fail("day");
  const file = done(moveDay(done(skipPlatform(approve("a", text), "a", "x", true)), "a", day));
  const r = await loadPackages([scan([v2pkg("a", text, file)])], noHash);
  assert.deepEqual(r.contents.map((c) => [c.date, c.entries.map((e) => e.platform)]), [["2026-11-20", ["instagram-post"]]]);
  assert.deepEqual(r.packages.map((p) => [p.content.date, p.content.entries.map((e) => e.platform)]), [["2026-11-16", ["x", "instagram-post"]]]);
});

test("version 2: a broken, unreadable or newer decision file reads as no decision; the stamp is the scan's", async () => {
  const text = v2("a");
  const good = serializeDecision(approve("a", text));
  const scanned = (decision: PackageDir["decision"]): PackageDir => ({ ...v2pkg("a", text, good), decision });
  const cases: [PackageDir["decision"], PackageDecision][] = [
    [{ kind: "text", text: "{" }, { kind: "broken", why: { code: "invalid-decision", path: "$", rule: "json" }, stamp: { size: good.length, modifiedMs: T0 + 9 } }],
    [{ kind: "text", text: good.replace('"packageId": "a"', '"packageId": "b"') }, { kind: "broken", why: { code: "invalid-decision", path: "packageId", rule: "package" }, stamp: { size: good.length, modifiedMs: T0 + 9 } }],
    [{ kind: "too-large" }, { kind: "broken", why: { code: "too-large" }, stamp: { size: good.length, modifiedMs: T0 + 9 } }],
    [{ kind: "not-utf8" }, { kind: "broken", why: { code: "not-utf8" }, stamp: { size: good.length, modifiedMs: T0 + 9 } }],
    [{ kind: "unreadable" }, { kind: "broken", why: { code: "unreadable" }, stamp: { size: good.length, modifiedMs: T0 + 9 } }],
    [{ kind: "text", text: good.replace('"schemaVersion": 1', '"schemaVersion": 2') }, { kind: "newer" }],
  ];
  for (const [decision, expected] of cases) {
    const r = await loadPackages([scan([scanned(decision)])], noHash);
    assert.deepEqual([r.packages[0]?.decision, r.packages[0]?.review, r.contents], [expected, { kind: "pending" }, []], JSON.stringify(decision));
  }
  const listed = await loadPackages([scan([v2pkg("a", text, good)])], noHash);
  assert.deepEqual(listed.packages[0]?.decision.kind === "read" && listed.packages[0].decision.stamp, { size: good.length, modifiedMs: T0 + 9 });
});

test("version 2: a folder with more changed bytes than a reading hashes leaves the rest unchecked, and asks the shell for none of them", async () => {
  const touched: Disk = { ...DISK, "images/cover.png": { bytes: "cover", modifiedMs: T0 + 1 } };
  const huge = (dir: string, id: string): PackageDir => {
    const p = v2pkg(dir, v2(id), approve(id, v2(id)), touched);
    return { ...p, files: p.files.map((f) => (f.path === "images/cover.png" ? { ...f, size: MAX_FOLDER_HASHED - 1 } : f)) };
  };
  const asked: string[] = [];
  const failing: HashFiles = async (_, dir) => {
    asked.push(dir);
    return { ok: false, error: { code: "folder-read", detail: "locked" } };
  };
  const r = await loadPackages([scan([huge("1", "a"), huge("2", "b"), v2pkg("3", v2("c"), approve("c", v2("c")))]), { ...scan([huge("4", "a")]), folder: "other" }], failing);
  assert.deepEqual(asked, ["1", "4"], "each folder has its own limit");
  assert.deepEqual(reviews(r).map((x) => x[1]), ["unchecked", "unchecked", "approved", "unchecked"]);
});

test("version 2: when the shell cannot hash, whether the package changed is unknown and it is not shared", async () => {
  const text = v2("a");
  const touched: Disk = { ...DISK, "images/cover.png": { bytes: "cover", modifiedMs: T0 + 1 } };
  const failing: HashFiles = async () => ({ ok: false, error: { code: "folder-read", detail: "locked" } });
  const r = await loadPackages([scan([v2pkg("a", text, approve("a", text), touched)])], failing);
  assert.deepEqual([r.packages[0]?.review, r.contents], [{ kind: "unchecked", code: "folder-read" }, []]);
});

test("a decision file next to a version 1 manifest is ignored; a version 2 package holds its id, decided or not", async () => {
  const v1 = { ...pkg("1/v1", manifest("a")), decision: { kind: "text", text: "{" } } as const;
  const r = await loadPackages([scan([v1, v2pkg("2/v2", v2("a"), null), v2pkg("3/b", v2("b"), null), pkg("4/b", manifest("b"))])], noHash);
  assert.deepEqual(reviews(r), [["a", "approved", "manifest"], ["b", "pending", "none"]]);
  assert.deepEqual(r.rejected.map((x) => [x.dir, x.why.code]), [["2/v2", "duplicate-id"], ["4/b", "duplicate-id"]]);
});

test("a post is shown as drawn pages, in the order of its images, only while every image is one of them; a damaged file leaves plain images", async () => {
  const files = ["page-1.jpg", "page-2.jpg"];
  const text = v2("a").replace("images/cover.png", files[0]!).replace("images/page.png", files[1]!);
  const set = (list: readonly string[]) => serializePages({ look: lookOf(DEFAULT_LOOK), pictures: [], pages: list.map((file) => ({ file, kind: "text", text: "Words.", checks: [] })) });
  const pagesWith = async (pages: string | null) => (await loadPackages([scan([{ ...v2pkg("a", text, null), pages }])], noHash)).packages[0]?.pages;
  assert.deepEqual((await pagesWith(set(files)))?.pages.map((p) => p.file), files);
  assert.deepEqual((await pagesWith(set([...files].reverse())))?.pages.map((p) => p.file), files);
  assert.equal(await pagesWith(set(files.slice(1))), null);
  assert.equal(await pagesWith("{"), null);
  assert.equal(await pagesWith(null), null);
});

test("folder state: read, empty, missing and unreadable apart; an unregistered path counts as unreadable", () => {
  const pkg: PackageDir = { dir: "2026-11-12/a", manifest: "{}", files: [], decision: { kind: "none" }, pages: null };
  assert.deepEqual(folderStateOf({ ok: true, value: [pkg] }), { kind: "read" });
  assert.deepEqual(folderStateOf({ ok: true, value: [] }), { kind: "empty" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-missing", detail: "folder missing: D:/x" } }), { kind: "missing" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-read", detail: "Access is denied." } }), { kind: "unreadable", code: "folder-read" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-not-registered", detail: "D:/x" } }), { kind: "unreadable", code: "folder-not-registered" });
});

// Matches the Rust test `decisions_stamps_and_changes_match_the_contract`.
const DECISIONS = [{ kind: "none" }, { kind: "text", text: "{}" }, { kind: "too-large" }, { kind: "not-utf8" }, { kind: "unreadable" }];

test("the scan's answer is typed at the boundary; its decision is one of five kinds, never a bare string", () => {
  const scan = (decision: unknown, files: unknown = [{ path: "postbell-decision.json", size: 3, modifiedMs: -1501 }]) => [{ dir: "2026-11-16/carousel", manifest: "{}", files, decision, pages: null }];
  for (const decision of DECISIONS) assert.deepEqual(parsePackageDirs(scan(decision)), scan(decision), JSON.stringify(decision));
  assert.deepEqual(parsePackageDirs([]), []);
  for (const wrong of [undefined, null, "{}", { kind: "text" }, { kind: "text", text: 5 }, { kind: "missing" }, {}]) {
    assert.equal(parsePackageDirs(scan(wrong)), null, JSON.stringify(wrong));
  }
  for (const files of [[{ path: "a", size: -1, modifiedMs: 0 }], [{ path: "a", size: 1, modifiedMs: 1.5 }], [{ size: 1, modifiedMs: 0 }], [null], "a"]) {
    assert.equal(parsePackageDirs(scan({ kind: "none" }, files)), null, JSON.stringify(files));
  }
  assert.equal(parsePackageDirs([{ dir: 1, manifest: null, files: [], decision: { kind: "none" } }]), null);
  assert.equal(parsePackageDirs([{ dir: "a", manifest: 1, files: [], decision: { kind: "none" } }]), null);
  assert.equal(parsePackageDirs([{ dir: "a", manifest: null, files: [], decision: { kind: "none" }, pages: 1 }]), null);
  assert.equal(parsePackageDirs({}), null);
});

test("the write's answer is the written file's stamp", () => {
  assert.deepEqual(parseFileStamp({ size: 3, modifiedMs: -1501 }), { size: 3, modifiedMs: -1501 });
  assert.deepEqual(parseFileStamp({ size: 0, modifiedMs: 0, path: "x" }), { size: 0, modifiedMs: 0 });
  for (const wrong of [null, undefined, "3", { size: 3 }, { modifiedMs: 1 }, { size: -1, modifiedMs: 1 }, { size: 1.5, modifiedMs: 1 }, { size: 1, modifiedMs: "1" }, { size: 2 ** 53, modifiedMs: 1 }]) {
    assert.equal(parseFileStamp(wrong), null, JSON.stringify(wrong));
  }
});

test("a manifest made to break the reader costs only its own package", async () => {
  const nested = (depth: number) => `${"[".repeat(depth)}${"]".repeat(depth)}`;
  const crafted = (value: string) => manifest("bad").replace(/}$/, `,"constructor":${value}}`);
  for (const value of ["1", nested(100_000)]) {
    const r = await loadPackages([scan([pkg("a", crafted(value)), pkg("b", manifest("good"))]), scan([pkg("c", manifest("other", "globex"))], "globex" as BrandId)], noHash);
    assert.deepEqual(r.packages.map((p) => p.content.id), ["good", "other"]);
    assert.deepEqual(r.rejected, [{ brand: B, dir: "a", why: { code: "manifest", error: { code: "invalid-shape", path: "constructor", rule: "additionalProperties" } } }]);
  }
});
