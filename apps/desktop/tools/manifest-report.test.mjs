import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { report } from "./manifest-report.mjs";

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "contracts", "fixtures");

const EXPECTED = {
  "globex/2026-11-12/gizli-kopek": "parsed",
  "globex/2026-11-13/yesil-gok": "parsed",
  "globex/2026-11-14/missing-file": "parsed",
  "initech/2026-11-12/hidden-dog": "parsed",
  "initech/2026-11-13/green-sky": "parsed",
  "initech/2026-11-14/signature": "parsed",
  "initech/2026-11-15/missing-title": "invalid-shape title (required)",
  "initech/2026-11-15/version-3": "unknown-version 3",
  "initech/2026-11-16/carousel": "parsed",
  "initech/2026-11-16/invalid-json": "invalid-json",
  "initech/2026-11-16/not-approved": "not-approved pending",
  "initech/2026-11-17/facebook-replies": "invalid-shape entries[3].replies (not-allowed)",
  "initech/2026-11-17/five-platforms": "parsed",
  "initech/2026-11-18/text-only": "parsed",
};

test("every fixture package gives the expected result", () => {
  const rows = report(FIXTURES);
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, r.result])), EXPECTED);
});

test("a package with a missing file parses and names the file; the others miss nothing", () => {
  const rows = report(FIXTURES).filter((r) => r.result === "parsed");
  assert.deepEqual(rows.filter((r) => r.missing.length).map((r) => [r.name, r.missing]), [["globex/2026-11-14/missing-file", ["images/detail-1x1.png"]]]);
  assert.deepEqual([...new Set(rows.map((r) => r.brand))].sort(), ["globex", "initech"]);
  assert.deepEqual([...new Set(rows.map((r) => r.date))].sort(), ["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-16", "2026-11-17", "2026-11-18"]);
});

test("a parsed row names its version and, per entry, its files and replies", () => {
  const rows = Object.fromEntries(report(FIXTURES).map((r) => [r.name, r]));
  const line = (name) => [rows[name]?.version, rows[name]?.entries];
  assert.deepEqual(line("initech/2026-11-16/carousel"), [2, "x 2 files 2 replies, instagram-post 3 files"]);
  assert.deepEqual(line("initech/2026-11-18/text-only"), [2, "x 0 files 2 replies"]);
  assert.deepEqual(line("initech/2026-11-13/green-sky"), [1, "instagram-post 1 file, pinterest 1 file, x 1 file"]);
  assert.deepEqual(line("initech/2026-11-17/five-platforms"), [
    2,
    "x 2 files 2 replies, instagram-post 3 files, threads 2 files 2 replies, facebook 3 files, bluesky 2 files 1 reply",
  ]);
});
