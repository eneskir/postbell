import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSchema, render, typeOf } from "./contract.mjs";
import { validate } from "../src/core/schema.ts";
import { manifestSchemaV2 } from "../src/core/manifest-v2.gen.ts";
import { decisionSchemaV1 } from "../src/core/decision.gen.ts";

const sha = "0".repeat(64);

const manifestV2 = {
  schemaVersion: 2,
  id: "ulm-and-munich",
  brand: "bezierhouse",
  date: "2026-12-11",
  language: "en",
  title: "Ulm and Munich",
  rights: "public-domain",
  risk: "One poster is still in copyright in some countries.",
  works: [{ id: "w1", maker: "Firstname Lastname", title: "Poster", year: "1952", source: "Museum" }],
  files: [
    { id: "x1", kind: "image", role: "work", path: "x/1.jpg", width: 1200, height: 1500, alt: "A poster.", work: "w1" },
    { id: "x2", kind: "image", role: "note", path: "x/2.jpg", width: 1200, height: 1500, alt: "A note page." },
  ],
  entries: [{ platform: "x", files: ["x1", "x2"], text: "Two posters.", aiLabel: false, replies: [{ text: "Source.", files: ["x2"] }] }],
  sources: [{ title: "Museum collection" }],
  aiUsage: { voice: false, visuals: false, text: true },
};

const decisionFile = {
  schemaVersion: 1,
  packageId: "ulm-and-munich",
  history: [
    { at: "2026-12-06T10:00:00+03:00", state: "revision", notes: [{ text: "Shorter text.", target: { kind: "reply", platform: "threads", reply: 0 } }], fingerprint: { manifest: sha, files: [] }, manifestText: "{}" },
    { at: "2026-12-06T11:00:00.250Z", state: "approved", notes: [], fingerprint: { manifest: sha, files: [{ path: "x/1.jpg", sha256: sha, size: 1, modifiedMs: 0 }] }, manifestText: "{}" },
  ],
  skipped: ["instagram-post"],
  day: "2026-12-12",
};

test("the contract generator never silently skips a rule it does not support", () => {
  assert.throws(() => checkSchema({ type: "object", additionalProperties: false, properties: { a: { type: "string", format: "uri" } } }), /CONTRACT_KEYWORD: \$\.a\.format/);
  assert.throws(() => checkSchema({ type: "object", properties: {} }), /CONTRACT_OPEN_OBJECT/);
  assert.throws(() => checkSchema({ type: "object", additionalProperties: false, required: ["b"], properties: {} }), /CONTRACT_REQUIRED_UNKNOWN/);
  assert.throws(() => checkSchema({ type: "array" }), /CONTRACT_ARRAY_ITEMS/);
});

test("type from schema: a required field has no question mark, an optional one has", () => {
  const t = typeOf({ type: "object", additionalProperties: false, required: ["a"], properties: { a: { enum: ["x", "y"] }, b: { type: "integer" } } });
  assert.match(t, /readonly a: "x" \| "y";/);
  assert.match(t, /readonly b\?: number;/);
});

test("each generated file names its schema, value and type", () => {
  const text = render({ $id: "x", type: "object", additionalProperties: false, properties: {} }, { schema: "x.schema.json", value: "xSchema", type: "X" });
  assert.match(text, /from contracts\/x\.schema\.json\./);
  assert.match(text, /export const xSchema: Schema = /);
  assert.match(text, /export type X = /);
});

test("manifest v2: a package with several images, an X reply and credits is valid", () => {
  assert.equal(validate(manifestSchemaV2, manifestV2), null);
});

test("manifest v2 has no approval field and refuses a version 1 manifest", () => {
  assert.deepEqual(validate(manifestSchemaV2, { ...manifestV2, approval: { status: "approved" } }), { path: "approval", rule: "additionalProperties" });
  assert.deepEqual(validate(manifestSchemaV2, { ...manifestV2, schemaVersion: 1 }), { path: "schemaVersion", rule: "const" });
});

test("manifest v2: a reply may be text only, but never empty", () => {
  const textOnly = [{ ...manifestV2.entries[0], replies: [{ text: "Source." }] }];
  assert.equal(validate(manifestSchemaV2, { ...manifestV2, entries: textOnly }), null);
  const empty = [{ ...manifestV2.entries[0], replies: [{ text: "", files: ["x1"] }] }];
  assert.deepEqual(validate(manifestSchemaV2, { ...manifestV2, entries: empty }), { path: "entries[0].replies[0].text", rule: "minLength" });
});

test("manifest v2: a video entry may carry a cover image and a title", () => {
  const files = [
    ...manifestV2.files,
    { id: "v1", kind: "video", role: "main", path: "video/1.mp4", width: 1080, height: 1920, durationSec: 42.5, work: "w1" },
    { id: "v1-cover", kind: "image", role: "thumbnail", path: "video/1-cover.jpg", width: 1080, height: 1920, alt: "A poster." },
  ];
  const entries = [
    ...manifestV2.entries,
    { platform: "youtube-shorts", title: "Ulm and Munich", files: ["v1", "v1-cover"], text: "Two posters.", aiLabel: true },
    { platform: "youtube", title: "Ulm and Munich, in full", files: ["v1", "v1-cover"], text: "Two posters.", aiLabel: true },
  ];
  assert.equal(validate(manifestSchemaV2, { ...manifestV2, files, entries }), null);
  const emptyTitle = [{ ...entries[1], title: "" }];
  assert.deepEqual(validate(manifestSchemaV2, { ...manifestV2, files, entries: emptyTitle }), { path: "entries[0].title", rule: "minLength" });
});

const at = (schema, path) =>
  path.split(".").reduce((node, key) => {
    const [name, ...arrays] = key.split("[]");
    return arrays.reduce((n) => n.items, name ? node.properties[name] : node);
  }, schema);

test("the platform list and the shared patterns read the same in every place they are written", () => {
  const platforms = at(manifestSchemaV2, "entries[].platform").enum;
  for (const path of ["history[].notes[].target.platform", "skipped[]"]) assert.deepEqual(at(decisionSchemaV1, path).enum, platforms, path);
  assert.equal(at(manifestSchemaV2, "entries").maxItems, platforms.length);
  assert.equal(at(decisionSchemaV1, "skipped").maxItems, platforms.length);
  const same = (schema, paths, expected) => {
    for (const path of paths) assert.equal(at(schema, path).pattern, expected, path);
  };
  const id = at(manifestSchemaV2, "files[].id").pattern;
  same(manifestSchemaV2, ["id", "brand", "works[].id", "files[].work", "entries[].files[]", "entries[].replies[].files[]"], id);
  same(decisionSchemaV1, ["packageId", "history[].notes[].target.file", "history[].notes[].target.work"], id);
  same(decisionSchemaV1, ["history[].fingerprint.files[].path"], at(manifestSchemaV2, "files[].path").pattern);
  same(decisionSchemaV1, ["day"], at(manifestSchemaV2, "date").pattern);
});

test("decision file: every row records the package it was decided on", () => {
  const { fingerprint, ...row } = decisionFile.history[0];
  assert.deepEqual(validate(decisionSchemaV1, { ...decisionFile, history: [row] }), { path: "history[0].fingerprint", rule: "required" });
});

test("decision file: history with a note target, a fingerprint and the approved text is valid", () => {
  assert.equal(validate(decisionSchemaV1, decisionFile), null);
});

test("decision file: a moment needs seconds and a time zone, a note an allowed target", () => {
  const noZone = { ...decisionFile, history: [{ ...decisionFile.history[0], at: "2026-12-06T10:00:00" }] };
  assert.deepEqual(validate(decisionSchemaV1, noZone), { path: "history[0].at", rule: "pattern" });
  const titleTarget = { ...decisionFile, history: [{ ...decisionFile.history[0], notes: [{ text: "x", target: { kind: "title", platform: "youtube" } }] }] };
  assert.equal(validate(decisionSchemaV1, titleTarget), null);
  const badTarget = { ...decisionFile, history: [{ ...decisionFile.history[0], notes: [{ text: "x", target: { kind: "caption" } }] }] };
  assert.deepEqual(validate(decisionSchemaV1, badTarget), { path: "history[0].notes[0].target.kind", rule: "enum" });
});
