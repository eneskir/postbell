import { test } from "node:test";
import assert from "node:assert/strict";
import { folderStateOf, loadPackages, parseFileStamp, parsePackageDirs, type PackageDir } from "./packages.ts";
import type { BrandId } from "./shares.ts";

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
});
const B = "initech" as BrandId;

test("packages become contents; a missing file is keyed by brand/content/path", () => {
  const r = loadPackages([{ brand: B, packages: [pkg("2026-11-12/a", manifest("a")), pkg("2026-11-12/b", manifest("b"), ["main.mp4"])] }]);
  assert.deepEqual(r.contents.map((c) => c.id), ["a", "b"]);
  assert.deepEqual([...r.missingFiles], ["initech/b/images/card.png"]);
  assert.deepEqual(
    [...r.sizes],
    [
      ["initech/a/main.mp4", 8],
      ["initech/a/images/card.png", 15],
      ["initech/b/main.mp4", 8],
    ],
  );
  assert.deepEqual([...r.dirs], [["initech/a", "2026-11-12/a"], ["initech/b", "2026-11-12/b"]]);
  assert.deepEqual(r.rejected, []);
});

test("unreadable, invalid, other-brand and duplicate-id packages are rejected with their reason", () => {
  const r = loadPackages([
    {
      brand: B,
      packages: [
        pkg("1/unreadable", null),
        pkg("2/broken", "{"),
        pkg("3/other", manifest("c", "globex")),
        pkg("4/first", manifest("d")),
        pkg("5/second", manifest("d")),
      ],
    },
  ]);
  assert.deepEqual(r.contents.map((c) => c.id), ["d"]);
  assert.deepEqual(
    r.rejected.map((x) => [x.dir, x.why.code]),
    [["1/unreadable", "manifest-unreadable"], ["2/broken", "manifest"], ["3/other", "brand-mismatch"], ["5/second", "duplicate-id"]],
  );
});

test("a package waiting for approval is skipped, not rejected; a newer version is rejected as newer, a malformed version as broken", () => {
  const raw = (patch: object) => JSON.stringify({ ...JSON.parse(manifest("x")), ...patch });
  const r = loadPackages([
    {
      brand: B,
      packages: [
        pkg("1/pending", raw({ approval: "pending" })),
        pkg("2/revision", raw({ approval: "revision" })),
        pkg("3/v3", raw({ schemaVersion: 3 })),
        pkg("4/v-text", raw({ schemaVersion: "2" })),
        pkg("5/v-half", raw({ schemaVersion: 1.5 })),
      ],
    },
  ]);
  assert.deepEqual(r.contents, []);
  assert.deepEqual(
    r.rejected.map((x) => [x.dir, x.why]),
    [
      ["3/v3", { code: "newer-version", version: 3 }],
      ["4/v-text", { code: "manifest", error: { code: "unknown-version", version: "2" } }],
      ["5/v-half", { code: "manifest", error: { code: "unknown-version", version: 1.5 } }],
    ],
  );
});

test("a version 2 package waits for its decision file: neither a content nor rejected, and it does not hold its id", () => {
  const v2 = JSON.stringify({
    schemaVersion: 2, id: "a", brand: "initech", date: "2026-11-12", language: "en", title: "a", rights: "own",
    files: [{ id: "main", kind: "image", role: "main", path: "main.png", width: 10, height: 10 }],
    entries: [{ platform: "x", files: ["main"], text: "text", aiLabel: false }],
    sources: [],
    aiUsage: { voice: false, visuals: false, text: false },
  });
  const r = loadPackages([{ brand: B, packages: [pkg("1/v2", v2, ["main.png"]), pkg("2/v1", manifest("a"))] }]);
  assert.deepEqual(r.contents.map((c) => c.id), ["a"]);
  assert.deepEqual([...r.dirs], [["initech/a", "2/v1"]]);
  assert.deepEqual(r.rejected, []);
});

test("the same id in two brands is not rejected", () => {
  const r = loadPackages([
    { brand: B, packages: [pkg("x", manifest("same"))] },
    { brand: "globex" as BrandId, packages: [pkg("x", manifest("same", "globex"))] },
  ]);
  assert.equal(r.contents.length, 2);
});

test("folder state: read, empty, missing and unreadable apart; an unregistered path counts as unreadable", () => {
  const pkg: PackageDir = { dir: "2026-11-12/a", manifest: "{}", files: [], decision: { kind: "none" } };
  assert.deepEqual(folderStateOf({ ok: true, value: [pkg] }), { kind: "read" });
  assert.deepEqual(folderStateOf({ ok: true, value: [] }), { kind: "empty" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-missing", detail: "folder missing: D:/x" } }), { kind: "missing" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-read", detail: "Access is denied." } }), { kind: "unreadable", code: "folder-read" });
  assert.deepEqual(folderStateOf({ ok: false, error: { code: "folder-not-registered", detail: "D:/x" } }), { kind: "unreadable", code: "folder-not-registered" });
});

// Matches the Rust test `decisions_stamps_and_changes_match_the_contract`.
const DECISIONS = [{ kind: "none" }, { kind: "text", text: "{}" }, { kind: "too-large" }, { kind: "not-utf8" }, { kind: "unreadable" }];

test("the scan's answer is typed at the boundary; its decision is one of five kinds, never a bare string", () => {
  const scan = (decision: unknown, files: unknown = [{ path: "postbell-decision.json", size: 3, modifiedMs: -1501 }]) => [{ dir: "2026-11-16/carousel", manifest: "{}", files, decision }];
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
  assert.equal(parsePackageDirs({}), null);
});

test("the write's answer is the written file's stamp", () => {
  assert.deepEqual(parseFileStamp({ size: 3, modifiedMs: -1501 }), { size: 3, modifiedMs: -1501 });
  assert.deepEqual(parseFileStamp({ size: 0, modifiedMs: 0, path: "x" }), { size: 0, modifiedMs: 0 });
  for (const wrong of [null, undefined, "3", { size: 3 }, { modifiedMs: 1 }, { size: -1, modifiedMs: 1 }, { size: 1.5, modifiedMs: 1 }, { size: 1, modifiedMs: "1" }, { size: 2 ** 53, modifiedMs: 1 }]) {
    assert.equal(parseFileStamp(wrong), null, JSON.stringify(wrong));
  }
});
