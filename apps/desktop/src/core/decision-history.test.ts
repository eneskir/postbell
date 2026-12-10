import { test } from "node:test";
import assert from "node:assert/strict";
import { historyOf } from "./decision-history.ts";
import { decide, parseMoment, undo, type DecisionFile, type Fingerprint, type Moment, type Note } from "./decision.ts";
import { sha256Hex } from "./sha256.ts";

const moment = (s: string): Moment => parseMoment(s) ?? assert.fail(s);
const MANIFEST = '{\n  "id": "merz"\n}\n';
const fingerprint = (manifest: string, file = "a"): Fingerprint => ({
  manifest: sha256Hex(manifest),
  files: [{ path: "images/a.png", sha256: sha256Hex(file), size: 1, modifiedMs: 1 }],
});
const V1 = fingerprint(MANIFEST);
const V2 = fingerprint(MANIFEST, "b");
const NOTES: readonly Note[] = [
  { text: "Kırpma sağ kenardaki bileti kesiyor.", target: { kind: "file", file: "work-2" } },
  { text: "Kaynaklar ayrı satırda olsun.", target: { kind: "reply", platform: "x", reply: 0 } },
];
const ok = (r: ReturnType<typeof decide>): DecisionFile => (r.ok ? r.file : assert.fail(JSON.stringify(r)));

test("the history is newest first; each decision names the package state it was given on, an undo only its time", () => {
  let f = ok(decide(null, "merz", { state: "approved", notes: [], fingerprint: V1, manifestText: MANIFEST }, moment("2026-12-05T21:30:00+03:00")));
  f = ok(undo(f, moment("2026-12-05T21:38:00+03:00"), V1));
  f = ok(decide(f, "merz", { state: "revision", notes: NOTES, fingerprint: V1, manifestText: MANIFEST }, moment("2026-12-05T21:40:00+03:00")));
  f = ok(decide(f, "merz", { state: "approved", notes: [], fingerprint: V2, manifestText: MANIFEST }, moment("2026-12-07T14:20:00+03:00")));
  f = ok(decide(f, "merz", { state: "held", notes: [], fingerprint: V1 }, moment("2026-12-07T14:30:00+03:00")));
  assert.deepEqual(
    historyOf(f).map((l) => (l.kind === "undo" ? [l.kind, l.at.slice(11, 16)] : [l.kind, l.at.slice(11, 16), l.version, l.notes.length])),
    [
      ["held", "14:30", 1, 0],
      ["approved", "14:20", 2, 0],
      ["revision", "21:40", 1, 2],
      ["undo", "21:38"],
      ["approved", "21:30", 1, 0],
    ],
  );
  const revision = historyOf(f)[2];
  assert.deepEqual(revision?.kind === "revision" && revision.notes, NOTES);
});

test("an undo that restores an earlier decision is an undo line too; an empty history has no lines", () => {
  let f = ok(decide(null, "merz", { state: "approved", notes: [], fingerprint: V1, manifestText: MANIFEST }, moment("2026-12-05T21:30:00+03:00")));
  f = ok(decide(f, "merz", { state: "held", notes: [], fingerprint: V1 }, moment("2026-12-05T21:31:00+03:00")));
  f = ok(undo(f, moment("2026-12-05T21:32:00+03:00"), V1));
  assert.deepEqual(historyOf(f).map((l) => l.kind), ["undo", "held", "approved"]);
  assert.deepEqual(historyOf({ packageId: "merz", history: [], skipped: [], day: null }), []);
});
