import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentOf,
  decide,
  instantOf,
  isNewerDecision,
  momentOf,
  moveDay,
  NOTE_LIMITS,
  parseDecisionText,
  parseMoment,
  serializeDecision,
  skipPlatform,
  targetKey,
  undo,
  type ActionResult,
  type DecisionError,
  type DecisionFile,
  type Fingerprint,
  type Moment,
  type Note,
  type Row,
} from "./decision.ts";
import { decisionSchemaV1 } from "./decision.gen.ts";
import { sha256Hex } from "./sha256.ts";
import { parseDate, type LocalDate, type LocalMs } from "./time.ts";

type Verdict = Parameters<typeof decide>[2];

const ID = "hidden-dog";
const MiB = 1024 * 1024;
const MANIFEST = '{\n  "id": "hidden-dog",\n  "title": "Köşedeki köpek"\n}\n';
const CHANGED_MANIFEST = '{\n  "id": "hidden-dog",\n  "title": "Köşede saklanan köpek"\n}\n';

const moment = (s: string): Moment => {
  const m = parseMoment(s);
  if (m === null) assert.fail(`not a moment: ${s}`);
  return m;
};
const day = (s: string): LocalDate => {
  const d = parseDate(s);
  if (d === null) assert.fail(`not a day: ${s}`);
  return d;
};
const T1 = moment("2026-12-06T10:00:00+03:00");
const T2 = moment("2026-12-06T11:00:00+03:00");
const T3 = moment("2026-12-06T12:00:00+03:00");
const T4 = moment("2026-12-06T13:00:00+03:00");
const T5 = moment("2026-12-06T14:00:00+03:00");
const T6 = moment("2026-12-06T15:00:00+03:00");

const fingerprint = (manifest = MANIFEST): Fingerprint => ({
  manifest: sha256Hex(manifest),
  files: [{ path: "images/main.png", sha256: sha256Hex(`png of ${manifest}`), size: 2048, modifiedMs: 1_765_000_000_000 }],
});
const approved = (notes: readonly Note[] = []): Verdict => ({ state: "approved", notes, fingerprint: fingerprint(), manifestText: MANIFEST });
const revision = (notes: readonly Note[], manifest = CHANGED_MANIFEST): Verdict => ({ state: "revision", notes, fingerprint: fingerprint(manifest), manifestText: manifest });
const held = (): Verdict => ({ state: "held", notes: [], fingerprint: fingerprint() });

const PRAISE: Note = { text: "Lovely.", target: { kind: "content" } };
const SHORTER: Note = { text: "Shorter, please.", target: { kind: "text", platform: "x" } };

function ok(r: ActionResult): DecisionFile {
  if (!r.ok) assert.fail(`refused: ${JSON.stringify(r)}`);
  return r.file;
}

const bytes = (text: string) => new TextEncoder().encode(text).byteLength;

// Each step must add exactly one row and leave every earlier row as it was.
function steps(...actions: ((file: DecisionFile | null) => ActionResult)[]): DecisionFile {
  let file = null as DecisionFile | null;
  for (const action of actions) {
    const next = ok(action(file));
    assert.equal(next.history.length, (file?.history.length ?? 0) + 1);
    assert.deepEqual(next.history.slice(0, -1), file?.history ?? []);
    file = next;
  }
  assert.ok(file);
  return file;
}

test("no file and an empty history are no decision", () => {
  assert.equal(currentOf(null), null);
  const empty = parseDecisionText('{"schemaVersion":1,"packageId":"hidden-dog","history":[],"skipped":[]}', ID);
  assert.ok(empty.ok);
  if (!empty.ok) return;
  assert.equal(currentOf(empty.file), null);
});

test("approve, ask for a change, hold: each decision adds a row and becomes the current decision", () => {
  let file = ok(decide(null, ID, approved(), T1));
  assert.deepEqual(currentOf(file), { ...approved(), at: T1, undo: false });
  file = ok(decide(file, ID, revision([SHORTER]), T2));
  assert.deepEqual(currentOf(file), { ...revision([SHORTER]), at: T2, undo: false });
  file = ok(decide(file, ID, held(), T3));
  assert.deepEqual(currentOf(file), { ...held(), at: T3, undo: false });
  assert.deepEqual(
    file.history.map((r) => [r.state, r.at, r.undo]),
    [
      ["approved", T1, false],
      ["revision", T2, false],
      ["held", T3, false],
    ],
  );
});

test("approve, ask for a change, undo: approved is in effect again with its notes, fingerprint and manifest, and all three rows stay", () => {
  const file = steps(
    (f) => decide(f, ID, approved([PRAISE]), T1),
    (f) => decide(f, ID, revision([SHORTER]), T2),
    (f) => undo(f!, T3, fingerprint(CHANGED_MANIFEST)),
  );
  assert.deepEqual(file.history.map((r) => r.state), ["approved", "revision", "approved"]);
  assert.deepEqual(currentOf(file), { ...approved([PRAISE]), at: T3, undo: true });
});

test("a second undo leaves pending with no notes and the package as it is now; a third is refused", () => {
  const now = fingerprint(CHANGED_MANIFEST);
  const file = steps(
    (f) => decide(f, ID, approved([PRAISE]), T1),
    (f) => decide(f, ID, revision([SHORTER]), T2),
    (f) => undo(f!, T3, now),
    (f) => undo(f!, T4, now),
  );
  assert.deepEqual(currentOf(file), { state: "pending", notes: [], fingerprint: now, at: T4, undo: true });
  assert.deepEqual(undo(file, T5, now), { ok: false, reason: "nothing-to-undo" });
});

test("undo returns to the decision below the one in effect, never to one already undone", () => {
  const now = fingerprint(CHANGED_MANIFEST);
  const afterHold = steps(
    (f) => decide(f, ID, approved([PRAISE]), T1),
    (f) => decide(f, ID, revision([SHORTER]), T2),
    (f) => undo(f!, T3, now),
    (f) => decide(f, ID, held(), T4),
    (f) => undo(f!, T5, now),
  );
  assert.deepEqual(currentOf(afterHold), { ...approved([PRAISE]), at: T5, undo: true });

  const unwound = steps(
    (f) => decide(f, ID, approved([PRAISE]), T1),
    (f) => decide(f, ID, revision([SHORTER]), T2),
    (f) => decide(f, ID, held(), T3),
    (f) => undo(f!, T4, now),
    (f) => undo(f!, T5, now),
    (f) => undo(f!, T6, now),
  );
  assert.deepEqual(
    unwound.history.slice(3).map((r) => [r.state, r.undo]),
    [
      ["revision", true],
      ["approved", true],
      ["pending", true],
    ],
  );
  assert.deepEqual(unwound.history[3], { ...revision([SHORTER]), at: T4, undo: true });
});

test("undo with no decision in effect is refused", () => {
  const skippedOnly = ok(skipPlatform(null, ID, "x", true));
  assert.deepEqual(undo(skippedOnly, T1, fingerprint()), { ok: false, reason: "nothing-to-undo" });
});

test("a note on the whole package is written with the content target alone", () => {
  const file = ok(decide(null, ID, revision([PRAISE]), T1));
  assert.match(serializeDecision(file), /"target": \{\n\s+"kind": "content"\n\s+\}/);
  const read = parseDecisionText(serializeDecision(file), ID);
  assert.ok(read.ok);
  if (!read.ok) return;
  assert.deepEqual(currentOf(read.file)?.notes, [{ text: "Lovely.", target: { kind: "content" } }]);
});

test("a clock behind the last row writes the last row's moment; moments compare as instants, not as text", () => {
  let file = ok(decide(null, ID, approved(), moment("2026-12-06T10:00:00+03:00")));
  file = ok(decide(file, ID, held(), moment("2026-12-06T09:59:59.999+03:00")));
  assert.equal(file.history[1]?.at, "2026-12-06T10:00:00+03:00");
  file = ok(undo(file, moment("2026-12-06T06:00:00Z"), fingerprint()));
  assert.equal(file.history[2]?.at, "2026-12-06T10:00:00+03:00");
  // The same instant in another offset is not behind.
  file = ok(decide(file, ID, held(), moment("2026-12-06T07:00:00Z")));
  assert.equal(file.history[3]?.at, "2026-12-06T07:00:00Z");
  // Later as an instant, though its text sorts first.
  file = ok(decide(file, ID, held(), moment("2026-12-06T08:00:00+00:00")));
  assert.equal(file.history[4]?.at, "2026-12-06T08:00:00+00:00");
});

test("the 500th row is written and a decision past 500 rows is refused", () => {
  const row: Row = { ...held(), at: T1, undo: false };
  const full = (rows: number): DecisionFile => ({ packageId: ID, history: Array.from({ length: rows }, () => row), skipped: [], day: null });
  assert.equal(ok(decide(full(499), ID, held(), T2)).history.length, 500);
  assert.deepEqual(decide(full(500), ID, held(), T2), { ok: false, reason: "rows" });
  assert.deepEqual(undo(full(500), T2, fingerprint()), { ok: false, reason: "rows" });
});

test("a decision that brings the file to exactly 16 MiB is written; one byte more is refused", () => {
  const big = "m".repeat(MiB);
  const bigRow: Row = { state: "approved", notes: [], fingerprint: { manifest: sha256Hex(big), files: [] }, manifestText: big, at: T1, undo: false };
  const base: DecisionFile = { packageId: ID, history: Array.from({ length: 15 }, () => bigRow), skipped: [], day: null };
  const approveText = (length: number) => {
    const text = "m".repeat(length);
    return decide(base, ID, { state: "approved", notes: [], fingerprint: { manifest: sha256Hex(text), files: [] }, manifestText: text }, T2);
  };
  const probe = ok(approveText(2));
  const exact = 2 + 16 * MiB - bytes(serializeDecision(probe));
  assert.ok(exact > 2 && exact <= MiB, `${exact}`);
  assert.equal(bytes(serializeDecision(ok(approveText(exact)))), 16 * MiB);
  assert.deepEqual(approveText(exact + 1), { ok: false, reason: "size" });
});

test("an action never makes a file the reader rejects: it is refused with the reader's path and rule", () => {
  const refusal = (path: string, rule: string) => ({ ok: false, reason: "invalid", error: { code: "invalid-decision", path, rule } });
  assert.deepEqual(decide(null, ID, revision([{ text: "", target: { kind: "content" } }]), T1), refusal("history[0].notes[0].text", "minLength"));
  assert.deepEqual(
    decide(null, ID, { state: "approved", notes: [], fingerprint: fingerprint(), manifestText: CHANGED_MANIFEST }, T1),
    refusal("history[0].manifestText", "hash"),
  );
  const other = ok(decide(null, "other-package", held(), T1));
  assert.deepEqual(decide(other, ID, held(), T2), refusal("packageId", "package"));
});

test("skipping a platform adds it once, in the order chosen; unskipping removes it; neither adds a row", () => {
  let file = ok(skipPlatform(null, ID, "x", true));
  file = ok(skipPlatform(file, ID, "tiktok", true));
  file = ok(skipPlatform(file, ID, "x", true));
  assert.deepEqual(file.skipped, ["x", "tiktok"]);
  file = ok(skipPlatform(file, ID, "x", false));
  assert.deepEqual(file.skipped, ["tiktok"]);
  file = ok(skipPlatform(file, ID, "pinterest", false));
  assert.deepEqual(file.skipped, ["tiktok"]);
  file = ok(skipPlatform(file, ID, "x", true));
  assert.deepEqual(file.skipped, ["tiktok", "x"]);
  assert.deepEqual(file.history, []);
});

test("moving the day sets it and clearing it leaves no day in the file; the decisions stay", () => {
  let file = ok(decide(null, ID, held(), T1));
  file = ok(moveDay(file, ID, day("2026-12-12")));
  assert.equal(file.day, "2026-12-12");
  assert.match(serializeDecision(file), /"day": "2026-12-12"\n\}\n$/);
  file = ok(moveDay(file, ID, null));
  assert.equal(file.day, null);
  assert.doesNotMatch(serializeDecision(file), /"day"/);
  assert.equal(file.history.length, 1);
});

test("running the same action on the same input twice gives the same bytes", () => {
  const base = ok(decide(null, ID, approved([PRAISE]), T1));
  const actions: ((f: DecisionFile) => ActionResult)[] = [
    (f) => decide(f, ID, revision([SHORTER]), T2),
    (f) => undo(f, T2, fingerprint()),
    (f) => skipPlatform(f, ID, "youtube", true),
    (f) => moveDay(f, ID, day("2026-12-12")),
  ];
  for (const action of actions) {
    assert.equal(serializeDecision(ok(action(base))), serializeDecision(ok(action(base))));
  }
  const skippedTwice = ok(skipPlatform(ok(skipPlatform(base, ID, "youtube", true)), ID, "youtube", true));
  assert.equal(serializeDecision(skippedTwice), serializeDecision(ok(skipPlatform(base, ID, "youtube", true))));
  const movedTwice = ok(moveDay(ok(moveDay(base, ID, day("2026-12-12"))), ID, day("2026-12-12")));
  assert.equal(serializeDecision(movedTwice), serializeDecision(ok(moveDay(base, ID, day("2026-12-12")))));
});

test("written: schemaVersion first, fields in schema order, undo only when true, the manifest only on approved rows, day when set, two-space JSON ending in a newline", () => {
  const m = sha256Hex("{}");
  const a = sha256Hex("a");
  let file = ok(decide(null, ID, { state: "approved", notes: [PRAISE], fingerprint: { manifest: m, files: [] }, manifestText: "{}" }, T1));
  file = ok(
    decide(
      file,
      ID,
      {
        state: "revision",
        notes: [{ text: "Fix the third part.", target: { kind: "reply", platform: "threads", reply: 1 } }],
        fingerprint: { manifest: m, files: [{ path: "images/a.png", sha256: a, size: 3, modifiedMs: 5 }] },
        manifestText: "{}",
      },
      T2,
    ),
  );
  file = ok(undo(file, T3, fingerprint()));
  file = ok(skipPlatform(file, ID, "threads", true));
  file = ok(moveDay(file, ID, day("2026-12-12")));
  const approvedRow = (at: string, undoLine: string) => `    {
      "at": "${at}",
      "state": "approved",${undoLine}
      "notes": [
        {
          "text": "Lovely.",
          "target": {
            "kind": "content"
          }
        }
      ],
      "fingerprint": {
        "manifest": "${m}",
        "files": []
      },
      "manifestText": "{}"
    }`;
  assert.equal(
    serializeDecision(file),
    `{
  "schemaVersion": 1,
  "packageId": "hidden-dog",
  "history": [
${approvedRow("2026-12-06T10:00:00+03:00", "")},
    {
      "at": "2026-12-06T11:00:00+03:00",
      "state": "revision",
      "notes": [
        {
          "text": "Fix the third part.",
          "target": {
            "kind": "reply",
            "platform": "threads",
            "reply": 1
          }
        }
      ],
      "fingerprint": {
        "manifest": "${m}",
        "files": [
          {
            "path": "images/a.png",
            "sha256": "${a}",
            "size": 3,
            "modifiedMs": 5
          }
        ]
      },
      "manifestText": "{}"
    },
${approvedRow("2026-12-06T12:00:00+03:00", '\n      "undo": true,')}
  ],
  "skipped": [
    "threads"
  ],
  "day": "2026-12-12"
}
`,
  );
});

test("written, read and written again gives the same bytes and the same model, for every note target", () => {
  const notes: Note[] = [
    { text: "Whole package.", target: { kind: "content" } },
    { text: "Crop tighter.", target: { kind: "file", file: "main" } },
    { text: "Describe the dog.", target: { kind: "alt", file: "detail-1" } },
    { text: "Year is wrong.", target: { kind: "credit", work: "hidden-dog" } },
    { text: "Drop Pinterest's hashtags.", target: { kind: "entry", platform: "pinterest" } },
    { text: "Shorter title, ğüşıöç 🙂.", target: { kind: "title", platform: "youtube-shorts" } },
    { text: "Line one\nline two \"quoted\".", target: { kind: "text", platform: "instagram-post" } },
    { text: "First reply.", target: { kind: "reply", platform: "x", reply: 0 } },
  ];
  let file = ok(decide(null, ID, approved(), T1));
  file = ok(decide(file, ID, revision(notes), T2));
  file = ok(undo(file, T3, fingerprint()));
  file = ok(skipPlatform(file, ID, "tiktok", true));
  file = ok(moveDay(file, ID, day("2026-12-31")));
  const text = serializeDecision(file);
  const read = parseDecisionText(text, ID);
  assert.ok(read.ok);
  if (!read.ok) return;
  assert.deepEqual(read.file, file);
  assert.equal(serializeDecision(read.file), text);
});

test("a file in another key order, with undo written as false, is written back in the canonical form", () => {
  const m = sha256Hex("{}");
  const text = `{"skipped":[],"history":[{"undo":false,"fingerprint":{"files":[],"manifest":"${m}"},"notes":[{"target":{"reply":2,"platform":"x","kind":"reply"},"text":"Third reply."}],"manifestText":"{}","state":"revision","at":"2026-12-06T10:00:00Z"}],"packageId":"hidden-dog","schemaVersion":1}`;
  const read = parseDecisionText(text, ID);
  assert.ok(read.ok);
  if (!read.ok) return;
  const written = serializeDecision(read.file);
  assert.equal(
    written,
    `{
  "schemaVersion": 1,
  "packageId": "hidden-dog",
  "history": [
    {
      "at": "2026-12-06T10:00:00Z",
      "state": "revision",
      "notes": [
        {
          "text": "Third reply.",
          "target": {
            "kind": "reply",
            "platform": "x",
            "reply": 2
          }
        }
      ],
      "fingerprint": {
        "manifest": "${m}",
        "files": []
      },
      "manifestText": "{}"
    }
  ],
  "skipped": []
}
`,
  );
  const again = parseDecisionText(written, ID);
  assert.ok(again.ok);
  if (!again.ok) return;
  assert.equal(serializeDecision(again.file), written);
});

type RawRow = {
  [extra: string]: unknown;
  at: string;
  state: string;
  notes: { text: string; target: Record<string, unknown> }[];
  fingerprint: { manifest: string; files: { path: string; sha256: string; size: number; modifiedMs: number }[] };
  manifestText?: string;
};
type Raw = { schemaVersion: unknown; packageId: string; history: RawRow[]; skipped: string[]; day?: string };

// A valid file whose second row is later as an instant though its text sorts first.
const validRaw = (): Raw => ({
  schemaVersion: 1,
  packageId: ID,
  history: [
    {
      at: "2026-12-06T10:00:00+03:00",
      state: "revision",
      notes: [{ text: "Shorter text.", target: { kind: "text", platform: "x" } }],
      fingerprint: {
        manifest: sha256Hex(MANIFEST),
        files: [
          { path: "images/a.png", sha256: sha256Hex("a"), size: 1, modifiedMs: 0 },
          { path: "images/b.png", sha256: sha256Hex("b"), size: 1, modifiedMs: 0 },
        ],
      },
      manifestText: MANIFEST,
    },
    {
      at: "2026-12-06T08:00:00.250Z",
      state: "approved",
      notes: [],
      fingerprint: { manifest: sha256Hex(MANIFEST), files: [] },
      manifestText: MANIFEST,
    },
  ],
  skipped: ["instagram-post"],
  day: "2026-12-12",
});

function errorOfText(text: string, packageId = ID): DecisionError {
  const r = parseDecisionText(text, packageId);
  if (r.ok) assert.fail("expected invalid-decision");
  return r.error;
}
const errorOf = (raw: unknown, packageId = ID) => errorOfText(JSON.stringify(raw), packageId);
const failure = (path: string, rule: string): DecisionError => ({ code: "invalid-decision", path, rule });

test("a valid file is read into the model: undo false when left out, the manifest on approved rows, day as a calendar day", () => {
  const r = parseDecisionText(JSON.stringify(validRaw()), ID);
  if (!r.ok) assert.fail(JSON.stringify(r.error));
  const [first, second] = validRaw().history;
  assert.deepEqual(r.file, {
    packageId: ID,
    history: [
      { ...first, undo: false },
      { ...second, undo: false },
    ],
    skipped: ["instagram-post"],
    day: "2026-12-12",
  });
  const { day: _, ...noDay } = validRaw();
  const read = parseDecisionText(JSON.stringify(noDay), ID);
  assert.ok(read.ok && read.file.day === null);
});

test("over 16 MiB of UTF-8 is `size`, counted in bytes and checked first; 16 MiB is read", () => {
  assert.deepEqual(errorOfText("ç".repeat(8 * MiB + 1)), failure("$", "size"));
  assert.deepEqual(errorOfText("ç".repeat(8 * MiB)), failure("$", "json"));
  const text = JSON.stringify(validRaw());
  const padded = text + " ".repeat(16 * MiB - bytes(text));
  assert.equal(parseDecisionText(padded, ID).ok, true);
  assert.deepEqual(errorOfText(`${padded} `), failure("$", "size"));
});

test("text that is not JSON, or JSON after a byte order mark, is `json`", () => {
  const text = JSON.stringify(validRaw());
  assert.equal(parseDecisionText(text, ID).ok, true);
  assert.deepEqual(errorOfText(text.slice(0, -1)), failure("$", "json"));
  assert.deepEqual(errorOfText(String.fromCharCode(0xfeff) + text), failure("$", "json"));
});

test("a schemaVersion that is a whole number above 1 is `newer-version`, told apart from a broken file", () => {
  for (const version of [2, 3, 1000]) {
    const e = errorOf({ schemaVersion: version, somethingNew: true });
    assert.deepEqual(e, failure("schemaVersion", "newer-version"));
    assert.equal(isNewerDecision(e), true);
  }
  for (const version of [1.5, "2", 0, -2]) {
    const e = errorOf({ ...validRaw(), schemaVersion: version });
    assert.deepEqual(e, failure("schemaVersion", "const"), String(version));
    assert.equal(isNewerDecision(e), false);
  }
  assert.equal(isNewerDecision(errorOfText("{")), false);
});

const at = <T>(list: readonly T[], i: number): T => {
  const v = list[i];
  assert.ok(v !== undefined, `no item ${i}`);
  return v;
};
const row = (raw: Raw, i: number) => at(raw.history, i);
const target = (raw: Raw) => at(row(raw, 0).notes, 0).target;
const setTarget = (raw: Raw, t: Record<string, unknown>) => {
  at(row(raw, 0).notes, 0).target = t;
};

const cases: [string, (raw: Raw) => void, string, string][] = [
  ["a field the schema does not list", (r) => void (row(r, 0).extra = 1), "history[0].extra", "additionalProperties"],
  ["an unknown state", (r) => void (row(r, 0).state = "maybe"), "history[0].state", "enum"],
  ["an unknown target kind", (r) => setTarget(r, { kind: "caption" }), "history[0].notes[0].target.kind", "enum"],
  ["no skipped list", (r) => void delete (r as Partial<Raw>).skipped, "skipped", "required"],
  ["an empty note", (r) => void (at(row(r, 0).notes, 0).text = ""), "history[0].notes[0].text", "minLength"],
  ["a lone surrogate in a note", (r) => void (at(row(r, 0).notes, 0).text = `A ${String.fromCharCode(0xd83d)}`), "history[0].notes[0].text", "unicode"],
  ["a lone surrogate in a manifest", (r) => void (row(r, 1).manifestText = String.fromCharCode(0xdc00, 0x41)), "history[1].manifestText", "unicode"],
  ["another package's file", (r) => void (r.packageId = "other-package"), "packageId", "package"],
  ["a platform skipped twice", (r) => void (r.skipped = ["x", "tiktok", "x"]), "skipped[2]", "unique"],
  ["a day that does not exist", (r) => void (r.day = "2026-02-30"), "day", "date"],
  ["February 30", (r) => void (row(r, 0).at = "2026-02-30T10:00:00Z"), "history[0].at", "moment"],
  ["hour 24", (r) => void (row(r, 0).at = "2026-12-06T24:00:00Z"), "history[0].at", "moment"],
  ["minute 60", (r) => void (row(r, 0).at = "2026-12-06T10:60:00Z"), "history[0].at", "moment"],
  ["second 60", (r) => void (row(r, 0).at = "2026-12-06T10:00:60Z"), "history[0].at", "moment"],
  ["an offset past +14:00", (r) => void (row(r, 0).at = "2026-12-06T10:00:00+14:30"), "history[0].at", "moment"],
  ["an offset past -14:00", (r) => void (row(r, 0).at = "2026-12-06T10:00:00-14:01"), "history[0].at", "moment"],
  ["offset minute 60", (r) => void (row(r, 0).at = "2026-12-06T10:00:00+03:60"), "history[0].at", "moment"],
  ["a row earlier than the row before", (r) => void (row(r, 1).at = "2026-12-06T06:59:59.999Z"), "history[1].at", "order"],
  [
    "a row earlier than the row before, though later than the first",
    (r) => void r.history.push({ ...row(r, 0), at: "2026-12-06T08:00:00Z" }),
    "history[2].at",
    "order",
  ],
  ["a file target without its file", (r) => setTarget(r, { kind: "file" }), "history[0].notes[0].target.file", "required"],
  ["an alt target without its file", (r) => setTarget(r, { kind: "alt" }), "history[0].notes[0].target.file", "required"],
  ["a credit target without its work", (r) => setTarget(r, { kind: "credit" }), "history[0].notes[0].target.work", "required"],
  ["an entry target without its platform", (r) => setTarget(r, { kind: "entry" }), "history[0].notes[0].target.platform", "required"],
  ["a reply target without its index", (r) => setTarget(r, { kind: "reply", platform: "x" }), "history[0].notes[0].target.reply", "required"],
  ["a content target with a platform", (r) => setTarget(r, { kind: "content", platform: "x" }), "history[0].notes[0].target.platform", "not-allowed"],
  ["a file target with a work", (r) => setTarget(r, { kind: "file", file: "main", work: "main" }), "history[0].notes[0].target.work", "not-allowed"],
  ["a text target with a reply index", (r) => void (target(r).reply = 0), "history[0].notes[0].target.reply", "not-allowed"],
  ["a credit target with a file", (r) => setTarget(r, { kind: "credit", work: "w", file: "f" }), "history[0].notes[0].target.file", "not-allowed"],
  ["a reply target on TikTok", (r) => setTarget(r, { kind: "reply", platform: "tiktok", reply: 0 }), "history[0].notes[0].target.platform", "not-allowed"],
  ["a reply target on Facebook", (r) => setTarget(r, { kind: "reply", platform: "facebook", reply: 0 }), "history[0].notes[0].target.platform", "not-allowed"],
  ["a title target on X", (r) => setTarget(r, { kind: "title", platform: "x" }), "history[0].notes[0].target.platform", "not-allowed"],
  ["an approved row without its manifest", (r) => void delete row(r, 1).manifestText, "history[1].manifestText", "required"],
  ["a revision row without its manifest", (r) => void delete row(r, 0).manifestText, "history[0].manifestText", "required"],
  ["a manifest on a held row", (r) => void (row(r, 0).state = "held"), "history[0].manifestText", "not-allowed"],
  ["the old name of the manifest field", (r) => void Object.assign(row(r, 1), { approvedManifest: MANIFEST }), "history[1].approvedManifest", "additionalProperties"],
  ["a manifest on a pending row", (r) => void Object.assign(row(r, 0), { state: "pending", manifestText: MANIFEST }), "history[0].manifestText", "not-allowed"],
  ["a manifest that is not the fingerprint's", (r) => void (row(r, 1).manifestText = `${MANIFEST} `), "history[1].manifestText", "hash"],
  ["fingerprint files out of order", (r) => void row(r, 0).fingerprint.files.reverse(), "history[0].fingerprint.files[1].path", "order"],
  ["a fingerprint file twice", (r) => void (at(row(r, 0).fingerprint.files, 1).path = "images/a.png"), "history[0].fingerprint.files[1].path", "unique"],
];

for (const [name, mutate, path, rule] of cases) {
  test(`invalid-decision: ${name} fails at ${path} with ${rule}`, () => {
    const raw = validRaw();
    mutate(raw);
    assert.deepEqual(errorOf(raw), failure(path, rule));
  });
}

test("valid edge cases: titles on both YouTube platforms, the first X reply, the widest offsets, ASCII order of paths", () => {
  const valid = (mutate: (raw: Raw) => void) => {
    const raw = validRaw();
    mutate(raw);
    const r = parseDecisionText(JSON.stringify(raw), ID);
    assert.ok(r.ok, JSON.stringify(r));
  };
  valid((r) => setTarget(r, { kind: "title", platform: "youtube" }));
  valid((r) => setTarget(r, { kind: "title", platform: "youtube-shorts" }));
  valid((r) => setTarget(r, { kind: "reply", platform: "x", reply: 0 }));
  valid((r) => void (row(r, 0).at = "2026-12-06T21:00:00+14:00"));
  valid((r) => void (row(r, 0).at = "2026-12-05T17:00:00-14:00"));
  // The same instant as the row before.
  valid((r) => void (row(r, 1).at = "2026-12-06T07:00:00Z"));
  valid((r) => {
    const files = ["Z.png", "a-b.png", "a.png", "a/b.png", "a_b.png"];
    row(r, 0).fingerprint.files = files.map((path) => ({ path, sha256: sha256Hex(path), size: 1, modifiedMs: 0 }));
  });
});

test("a moment keeps its offset and compares as an instant", () => {
  const sevenUtc = Date.UTC(2026, 11, 6, 7);
  assert.equal(instantOf(moment("2026-12-06T10:00:00+03:00")), sevenUtc);
  assert.equal(instantOf(moment("2026-12-06T07:00:00Z")), sevenUtc);
  assert.equal(instantOf(moment("2026-12-05T17:00:00-14:00")), sevenUtc);
  assert.equal(instantOf(moment("2026-12-06T21:00:00+14:00")), sevenUtc);
  assert.equal(instantOf(moment("2026-12-06T07:00:00.5Z")), sevenUtc + 500);
  assert.equal(instantOf(moment("2026-12-06T07:00:00.05Z")), sevenUtc + 50);
  assert.equal(instantOf(moment("2026-12-06T07:00:00.123Z")), sevenUtc + 123);
  assert.equal(instantOf(moment("2028-02-29T00:00:00Z")), Date.UTC(2028, 1, 29));
});

test("parseMoment rejects text that is not a real moment", () => {
  for (const s of [
    "2026-12-06T10:00:00+14:30",
    "2026-12-06T10:00:00-14:01",
    "2026-12-06T10:00:00+03:60",
    "2026-12-06T24:00:00Z",
    "2026-12-06T10:60:00Z",
    "2026-12-06T10:00:60Z",
    "2026-02-30T10:00:00Z",
    "2027-02-29T10:00:00Z",
    "2026-12-06T10:00Z",
    "2026-12-06T10:00:00",
    "2026-12-06 10:00:00Z",
    "2026-12-06T10:00:00.1234Z",
    "2026-12-06T10:00:00z",
  ]) {
    assert.equal(parseMoment(s), null, s);
  }
});

test("momentOf writes local wall-clock time with its offset, seconds always present", () => {
  const local = Date.UTC(2026, 11, 6, 10) as LocalMs;
  assert.equal(momentOf(local, 180), "2026-12-06T10:00:00+03:00");
  assert.equal(momentOf(local, 0), "2026-12-06T10:00:00Z");
  assert.equal(momentOf(local, -840), "2026-12-06T10:00:00-14:00");
  assert.equal(momentOf(local, 840), "2026-12-06T10:00:00+14:00");
  assert.equal(momentOf(local, 330), "2026-12-06T10:00:00+05:30");
  assert.equal(momentOf((local + 250) as LocalMs, 180), "2026-12-06T10:00:00.250+03:00");
  assert.equal(instantOf(momentOf(local, 180)), local - 180 * 60_000);
  assert.equal(instantOf(momentOf(local, -840)), local + 840 * 60_000);
  assert.throws(() => momentOf(local, 870), RangeError);
  assert.throws(() => momentOf(local, -841), RangeError);
});

test("the note limits are the schema's: a row takes 50 notes of 2,000 characters, not one more", () => {
  const notes = decisionSchemaV1.properties?.history?.items?.properties?.notes;
  assert.deepEqual([notes?.maxItems, notes?.items?.properties?.text?.maxLength], [NOTE_LIMITS.count, NOTE_LIMITS.text]);
  const note = (text: string): Note => ({ text, target: { kind: "content" } });
  const full = Array.from({ length: NOTE_LIMITS.count }, () => note("x".repeat(NOTE_LIMITS.text)));
  assert.equal(decide(null, ID, approved(full), T1).ok, true);
  for (const over of [[...full, note("x")], [note("x".repeat(NOTE_LIMITS.text + 1))]]) {
    const r = decide(null, ID, approved(over), T1);
    assert.equal(r.ok ? "written" : r.reason, "invalid");
  }
});

test("a target's key is the same for equal targets and differs for any other", () => {
  const targets = [
    { kind: "content" },
    { kind: "file", file: "work-1" },
    { kind: "alt", file: "work-1" },
    { kind: "file", file: "work-2" },
    { kind: "credit", work: "work-1" },
    { kind: "entry", platform: "x" },
    { kind: "text", platform: "x" },
    { kind: "text", platform: "instagram-post" },
    { kind: "title", platform: "youtube" },
    { kind: "reply", platform: "x", reply: 0 },
    { kind: "reply", platform: "x", reply: 1 },
  ] as const;
  assert.equal(new Set(targets.map(targetKey)).size, targets.length);
  assert.equal(targetKey({ kind: "reply", platform: "x", reply: 1 }), targetKey(targets[10]));
});
