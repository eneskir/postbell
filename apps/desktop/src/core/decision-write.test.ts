import { test } from "node:test";
import assert from "node:assert/strict";
import { DECISION_FILE, parseDecisionText, parseMoment, type Moment } from "./decision.ts";
import { asWritten, canRetry, decidable, readsAgain, skippedOf, standingDecision, writeDay, writeDecision, writeSkip, type DecidablePackage, type DecisionAction, type DecisionIo } from "./decision-write.ts";
import { loadPackages, MAX_PACKAGE_HASHED, type FileStamp, type LoadedPackages, type PackageDir, type ScannedDecision } from "./packages.ts";
import type { DecisionWrite } from "./port.ts";
import { sha256Hex } from "./sha256.ts";
import { deriveShares, networkOf, NETWORKS, type AccountId, type BrandId } from "./shares.ts";
import type { Platform } from "./manifest.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "./time.ts";

const FOLDER = "D:/brand";
const DIR = "2026-11-16/a";
const B = "initech" as BrandId;
const T0 = 1_765_000_000_000;

const manifest = (title = "a") =>
  `${JSON.stringify({
    schemaVersion: 2, id: "a", brand: "initech", date: "2026-11-16", language: "en", title, rights: "own",
    files: [
      { id: "cover", kind: "image", role: "cover", path: "images/cover.png", width: 80, height: 100 },
      { id: "page", kind: "image", role: "note", path: "images/page.png", width: 80, height: 100 },
    ],
    entries: [{ platform: "instagram-post", files: ["cover", "page"], text: "text", aiLabel: false }],
    sources: [],
    aiUsage: { voice: false, visuals: false, text: false },
  })}\n`;

const moment = (s: string): Moment => parseMoment(s) ?? assert.fail(s);
const AT = moment("2026-12-07T14:20:00+03:00");
const LATER = moment("2026-12-07T14:25:00+03:00");

// One package folder in memory: the shell's scan, hash and decision write over it.
function folder(decision: ScannedDecision = { kind: "none" }, decisionStamp: FileStamp | null = null) {
  const disk = new Map([
    ["images/cover.png", { bytes: "cover", modifiedMs: T0 }],
    ["images/page.png", { bytes: "page", modifiedMs: T0 }],
  ]);
  let text = manifest();
  let onDisk: { readonly decision: ScannedDecision; readonly stamp: FileStamp | null } = { decision, stamp: decisionStamp };
  const asked: string[][] = [];
  const writes: DecisionWrite[] = [];
  let clock = T0 + 100;
  let hashFails = false;
  let writeFails = false;
  const scan = (): PackageDir => ({
    dir: DIR,
    manifest: text,
    files: [
      { path: "manifest.json", size: text.length, modifiedMs: T0 },
      ...[...disk].map(([path, f]) => ({ path, size: f.bytes.length, modifiedMs: f.modifiedMs })),
      ...(onDisk.stamp ? [{ path: DECISION_FILE, ...onDisk.stamp }] : []),
    ],
    decision: onDisk.decision,
    pages: null,
  });
  const io: DecisionIo = {
    async hash(f, dir, paths) {
      assert.deepEqual([f, dir], [FOLDER, DIR]);
      asked.push([...paths]);
      if (hashFails) return { ok: false, error: { code: "folder-read", detail: "locked" } };
      return { ok: true, value: paths.map((path) => {
        const file = disk.get(path);
        return file ? { path, sha256: sha256Hex(file.bytes), size: file.bytes.length, modifiedMs: file.modifiedMs } : { path, failure: "missing" as const };
      }) };
    },
    async write(f, dir, change) {
      assert.deepEqual([f, dir], [FOLDER, DIR]);
      writes.push(change);
      if (writeFails) return { ok: false, error: { code: "decision-read-only", detail: "read-only" } };
      if (JSON.stringify(change.previous) !== JSON.stringify(onDisk.stamp)) return { ok: false, error: { code: "decision-changed", detail: dir } };
      const stamp = { size: change.text.length, modifiedMs: clock++ };
      onDisk = { decision: { kind: "text", text: change.text }, stamp };
      return { ok: true, value: stamp };
    },
  };
  const load = (): Promise<LoadedPackages> => loadPackages([{ brand: B, folder: FOLDER, packages: [scan()] }], io.hash);
  const pkg = async (): Promise<DecidablePackage> => decidable((await load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable");
  const steps: [number, number][] = [];
  const act = async (action: DecisionAction, at = AT) => writeDecision(io, FOLDER, await pkg(), action, at, (done, total) => steps.push([done, total]));
  const skip = async (skipIt: boolean) => writeSkip(io, FOLDER, await pkg(), "instagram-post", skipIt);
  const move = async (day: string) => writeDay(io, FOLDER, await pkg(), parseDate(day) as LocalDate);
  const file = () => (onDisk.decision.kind === "text" ? parseDecisionText(onDisk.decision.text, "a") : assert.fail("no decision file"));
  return {
    io, disk, asked, writes, steps, load, act, skip, move, pkg, file,
    setManifest: (t: string) => (text = t),
    failHash: () => (hashFails = true),
    failWrite: () => (writeFails = true),
  };
}

const approve: DecisionAction = { kind: "decide", state: "approved", notes: [] };

test("an approval hashes each listed file once, one at a time, and the package reads back approved and shared", async () => {
  const f = folder();
  assert.deepEqual(await f.act(approve), { ok: true });
  assert.deepEqual(f.asked, [["images/cover.png"], ["images/page.png"]]);
  assert.deepEqual(f.steps, [[0, 2], [1, 2], [2, 2]]);
  assert.deepEqual(f.writes.map((w) => [w.previous, w.setAside]), [[null, false]]);
  const read = f.file();
  assert.ok(read.ok);
  const row = read.file.history[0];
  assert.deepEqual([read.file.history.length, row?.state, row?.at, row?.state === "approved" && row.manifestText], [1, "approved", AT, manifest()]);
  const loaded = await f.load();
  assert.deepEqual([loaded.packages[0]?.review, loaded.contents.map((c) => c.id)], [{ kind: "approved" }, ["a"]]);
});

test("a later decision hashes only files changed since the current row and replaces the file the scan listed", async () => {
  const f = folder();
  await f.act(approve);
  f.asked.length = 0;
  f.steps.length = 0;
  assert.deepEqual(await f.act({ kind: "undo" }, LATER), { ok: true });
  assert.deepEqual([f.asked, f.steps], [[], [[0, 0]]]);
  assert.deepEqual(f.writes[1]?.previous, { size: f.writes[0]?.text.length, modifiedMs: T0 + 100 });

  f.disk.set("images/page.png", { bytes: "new page", modifiedMs: T0 + 5 });
  assert.deepEqual(await f.act({ kind: "decide", state: "revision", notes: [{ text: "Daha koyu", target: { kind: "content" } }] }, LATER), { ok: true });
  assert.deepEqual(f.asked, [["images/page.png"]]);
  const read = f.file();
  assert.ok(read.ok);
  assert.deepEqual(read.file.history.map((r) => [r.state, r.undo, r.notes.length]), [["approved", false, 0], ["pending", true, 0], ["revision", false, 1]]);
  const page = read.file.history[2]?.fingerprint.files.find((s) => s.path === "images/page.png");
  assert.equal(page?.sha256, sha256Hex("new page"));
  assert.deepEqual((await f.load()).packages[0]?.review, { kind: "revision" });
});

test("undo after a change writes pending with the package as it is now; it waits for the designer again", async () => {
  const f = folder();
  await f.act(approve);
  f.setManifest(manifest("new title"));
  assert.equal((await f.load()).packages[0]?.review.kind, "changed");
  assert.deepEqual(await f.act({ kind: "undo" }, LATER), { ok: true });
  const read = f.file();
  assert.ok(read.ok);
  assert.equal(read.file.history[1]?.fingerprint.manifest, sha256Hex(manifest("new title")));
  assert.deepEqual((await f.load()).packages[0]?.review, { kind: "pending" });
});

test("a broken decision file is set aside and the new file starts its own history", async () => {
  const stamp = { size: 1, modifiedMs: T0 + 9 };
  const f = folder({ kind: "text", text: "{" }, stamp);
  assert.deepEqual(await f.act({ kind: "decide", state: "held", notes: [] }), { ok: true });
  assert.deepEqual(f.writes.map((w) => [w.previous, w.setAside]), [[stamp, true]]);
  const read = f.file();
  assert.ok(read.ok);
  assert.deepEqual(read.file.history.map((r) => r.state), ["held"]);
});

test("a file that cannot be hashed stops the decision before anything is written", async () => {
  const f = folder();
  f.failHash();
  assert.deepEqual(await f.act(approve), { ok: false, code: "folder-read" });
  assert.deepEqual([f.asked, f.writes, f.steps], [[["images/cover.png"]], [], [[0, 2]]]);
});

test("a package with more to hash than the limit is refused before a file is read; the limit is the package's, not each file's", async () => {
  const f = folder();
  const pkg = await f.pkg();
  const sized = (size: number): DecidablePackage => ({ ...pkg, files: pkg.files.map((p) => (p.path.startsWith("images/") ? { ...p, size } : p)) });
  const act = (p: DecidablePackage) => writeDecision(f.io, FOLDER, p, approve, AT, () => undefined);
  assert.deepEqual(await act(sized(MAX_PACKAGE_HASHED / 2 + 1)), { ok: false, code: "package-files" });
  assert.deepEqual([f.asked, f.writes], [[], []]);
  // Exactly the limit goes on to the files, whose real sizes differ from these.
  assert.deepEqual(await act(sized(MAX_PACKAGE_HASHED / 2)), { ok: false, code: "package-changed" });
  assert.equal(f.asked.length, 1);
  assert.deepEqual([canRetry("package-files"), readsAgain("package-files")], [false, false]);
});

test("a decision file changed since the scan is never replaced, and the shell's write error comes back as its code", async () => {
  const f = folder();
  const stale = decidable((await f.load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable");
  await f.act(approve);
  assert.deepEqual(await writeDecision(f.io, FOLDER, stale, { kind: "decide", state: "held", notes: [] }, LATER, () => undefined), { ok: false, code: "decision-changed" });
  const read = f.file();
  assert.ok(read.ok);
  assert.deepEqual(read.file.history.map((r) => r.state), ["approved"]);

  const g = folder();
  g.failWrite();
  assert.deepEqual(await g.act(approve), { ok: false, code: "decision-read-only" });
});

test("undo with no decision is refused before writing", async () => {
  const f = folder();
  assert.deepEqual(await f.act({ kind: "undo" }), { ok: false, code: "decision-nothing-to-undo" });
  assert.deepEqual(f.writes, []);
});

test("only packages whose decision Postbell writes are decidable", async () => {
  const f = folder({ kind: "text", text: '{"schemaVersion": 2}' }, { size: 20, modifiedMs: T0 });
  const loaded = await f.load();
  assert.deepEqual([loaded.packages[0]?.decision.kind, loaded.packages[0] && decidable(loaded.packages[0])], ["newer", null]);
});

test("a file replaced, rewritten at the same size or removed after the scan stops the decision: the designer did not see it", async () => {
  for (const change of ["replaced", "rewritten", "removed"] as const) {
    const f = folder();
    const shown = decidable((await f.load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable");
    if (change === "replaced") f.disk.set("images/page.png", { bytes: "new page", modifiedMs: T0 + 5 });
    else if (change === "rewritten") f.disk.set("images/page.png", { bytes: "PAGE", modifiedMs: T0 + 5 });
    else f.disk.delete("images/page.png");
    assert.deepEqual(await writeDecision(f.io, FOLDER, shown, approve, AT, () => undefined), { ok: false, code: "package-changed" }, change);
    assert.deepEqual(f.writes, [], change);
  }
});

test("a post Postbell wrote is decided as it was written: any other change since then is refused", async () => {
  const f = folder();
  const seen = await f.pkg();
  // A corrected page: another cover and the manifest that lists it.
  const cover = { path: "images/cover.png", size: 9, modifiedMs: T0 + 10 };
  const write = () => {
    f.disk.set(cover.path, { bytes: "new cover", modifiedMs: cover.modifiedMs });
    f.setManifest(manifest("mine"));
  };
  const written = { manifest: manifest("mine"), files: [...seen.files, cover] };
  const read = async () => asWritten((await f.load()).packages[0], written);
  assert.equal(await read(), null, "not written yet");
  write();
  assert.equal((await read())?.manifest, written.manifest);
  f.disk.set("images/page.png", { bytes: "PAGE", modifiedMs: T0 + 11 });
  assert.equal(await read(), null, "another page was replaced");
  f.disk.set("images/page.png", { bytes: "page", modifiedMs: T0 });
  f.disk.set(cover.path, { bytes: "not mine!", modifiedMs: T0 + 12 });
  assert.equal(await read(), null, "the file just written was replaced");
  write();
  f.setManifest(manifest("theirs"));
  assert.equal(await read(), null, "the manifest was replaced");
  write();
  f.disk.delete("images/page.png");
  assert.equal(await read(), null, "a page is gone");
  assert.equal(asWritten(undefined, written), null);
});

test("the bar's standing decision: a decision until undone; none while pending or after the package changed", async () => {
  const f = folder();
  const standing = async () => {
    const p = decidable((await f.load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable");
    return standingDecision(p)?.state ?? null;
  };
  assert.equal(await standing(), null);
  await f.act({ kind: "decide", state: "held", notes: [] });
  assert.equal(await standing(), "held");
  await f.act({ kind: "undo" }, LATER);
  assert.equal(await standing(), null);
  await f.act(approve, LATER);
  assert.equal(await standing(), "approved");
  f.setManifest(manifest("new title"));
  assert.equal(await standing(), null);

  // An undo restores the decision below with the time it was taken, not the undo's.
  const r = folder();
  const row = async () => standingDecision(decidable((await r.load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable"));
  await r.act(approve, AT);
  await r.act({ kind: "decide", state: "revision", notes: [] }, LATER);
  await r.act({ kind: "undo" }, moment("2026-12-07T14:30:00+03:00"));
  assert.deepEqual([(await row())?.state, (await row())?.at], ["approved", AT]);

  // A file the shell cannot hash leaves the approval standing, though unchecked.
  const g = folder();
  await g.act(approve);
  g.disk.set("images/page.png", { bytes: "page", modifiedMs: T0 + 5 });
  g.failHash();
  const p = decidable((await g.load()).packages[0] ?? assert.fail("no package")) ?? assert.fail("not decidable");
  assert.deepEqual([p.review.kind, standingDecision(p)?.state], ["unchecked", "approved"]);
});

test("an approval of a content missing a credit is refused before anything is hashed or written; other decisions are not", async () => {
  const f = folder();
  f.setManifest(manifest().replace('"rights":"own"', '"rights":"recent"'));
  assert.deepEqual(await f.act(approve), { ok: false, code: "credit-missing" });
  assert.deepEqual([f.asked, f.writes], [[], []]);
  assert.equal(canRetry("credit-missing"), false);
  assert.deepEqual(await f.act({ kind: "decide", state: "revision", notes: [] }), { ok: true });
  assert.deepEqual(await f.act({ kind: "decide", state: "held", notes: [] }, LATER), { ok: true });
});

test("a failure the same action would meet again is not offered a retry; a change on disk reads the package again", () => {
  assert.deepEqual(
    (["decision-write", "decision-read-only", "folder-read", "decision-changed", "package-changed", "decision-rows", "decision-nothing-to-undo"] as const).map((c) => [c, canRetry(c), readsAgain(c)]),
    [
      ["decision-write", true, false],
      ["decision-read-only", true, false],
      ["folder-read", true, false],
      ["decision-changed", false, true],
      ["package-changed", false, true],
      ["decision-rows", false, false],
      ["decision-nothing-to-undo", false, false],
    ],
  );
});

test("a skip writes the skipped platform and leaves the history; the package's shares drop it; undoing it brings them back", async () => {
  const f = folder();
  assert.deepEqual(await f.skip(true), { ok: true });
  assert.deepEqual([f.asked, f.writes.map((w) => [w.previous, w.setAside])], [[], [[null, false]]]);
  let read = f.file();
  assert.ok(read.ok);
  assert.deepEqual([read.file.history, read.file.skipped], [[], ["instagram-post"]]);
  assert.deepEqual(skippedOf(await f.pkg()), ["instagram-post"]);

  assert.deepEqual(await f.act(approve), { ok: true });
  const loaded = await f.load();
  assert.deepEqual([loaded.packages[0]?.review, loaded.contents.map((c) => c.entries.length)], [{ kind: "approved" }, [0]]);

  assert.deepEqual(await f.skip(false), { ok: true });
  read = f.file();
  assert.ok(read.ok);
  assert.deepEqual([read.file.history.map((r) => r.state), read.file.skipped], [["approved"], []]);
  assert.deepEqual((await f.load()).contents.map((c) => c.entries.length), [1]);
});

test("a skip over a broken decision file sets it aside; a stale scan or a write error comes back as its code", async () => {
  const stamp = { size: 1, modifiedMs: T0 + 9 };
  const f = folder({ kind: "text", text: "{" }, stamp);
  assert.deepEqual(await f.skip(true), { ok: true });
  assert.deepEqual(f.writes.map((w) => [w.previous, w.setAside]), [[stamp, true]]);

  const g = folder();
  const stale = await g.pkg();
  await g.act(approve);
  assert.deepEqual(await writeSkip(g.io, FOLDER, stale, "instagram-post", true), { ok: false, code: "decision-changed" });

  const h = folder();
  h.failWrite();
  assert.deepEqual(await h.skip(true), { ok: false, code: "decision-read-only" });
});

const SHARED: readonly Platform[] = ["x", "instagram-post", "threads", "facebook", "bluesky"];
const everywhere = () =>
  manifest().replace(
    /"entries":\[.*?\],"sources"/,
    `"entries":${JSON.stringify(SHARED.map((platform) => ({ platform, files: ["cover"], text: "text", aiLabel: false })))},"sources"`,
  );
const accounts = NETWORKS.map((network) => ({
  id: `initech-${network}` as AccountId,
  brand: B,
  network,
  handle: "@initech",
  language: "en" as const,
  times: Object.fromEntries(SHARED.filter((p) => networkOf(p) === network).map((p) => [p, parseTime("09:30") as TimeOfDay])),
}));

test("a moved package is shared on its new day on every platform, keeps its decision, and moves back with no day of its own", async () => {
  const f = folder();
  f.setManifest(everywhere());
  assert.deepEqual(await f.act(approve), { ok: true });
  assert.deepEqual(await f.move("2026-11-19"), { ok: true });
  let read = f.file();
  assert.ok(read.ok);
  assert.deepEqual([read.file.day, read.file.history.map((r) => r.state)], ["2026-11-19", ["approved"]]);

  const loaded = await f.load();
  assert.deepEqual(loaded.packages[0]?.review, { kind: "approved" });
  const shares = deriveShares({ contents: loaded.contents, accounts, records: [], missingFiles: new Set(), now: at(parseDate("2026-11-10") as LocalDate, parseTime("08:00") as TimeOfDay) });
  const planned = at(parseDate("2026-11-19") as LocalDate, parseTime("09:30") as TimeOfDay);
  assert.deepEqual(
    shares.map((s) => [s.platform, s.plannedAt]),
    SHARED.map((p) => [p, { kind: "at", at: planned }]),
  );

  assert.deepEqual(await f.move("2026-11-16"), { ok: true });
  read = f.file();
  assert.ok(read.ok);
  assert.deepEqual([read.file.day, read.file.history.length], [null, 1]);
  assert.equal(f.writes.at(-1)?.text.includes('"day"'), false);
  assert.deepEqual((await f.load()).contents.map((c) => c.date), ["2026-11-16"]);
});

test("a move over a broken decision file sets it aside; a stale scan or a write error comes back as its code", async () => {
  const stamp = { size: 1, modifiedMs: T0 + 9 };
  const f = folder({ kind: "text", text: "{" }, stamp);
  assert.deepEqual(await f.move("2026-11-18"), { ok: true });
  assert.deepEqual(f.writes.map((w) => [w.previous, w.setAside]), [[stamp, true]]);

  const g = folder();
  const stale = await g.pkg();
  await g.act(approve);
  assert.deepEqual(await writeDay(g.io, FOLDER, stale, parseDate("2026-11-18") as LocalDate), { ok: false, code: "decision-changed" });

  const h = folder();
  h.failWrite();
  assert.deepEqual(await h.move("2026-11-18"), { ok: false, code: "decision-read-only" });
  assert.deepEqual(h.asked, []);
});
