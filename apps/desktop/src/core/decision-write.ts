import { currentOf, decide, decisionsInEffect, moveDay, serializeDecision, skipPlatform, undo, type ActionResult, type Moment, type Note, type Row } from "./decision.ts";
import { filesToHash, fingerprintOf, listedPaths, type HashedFile } from "./fingerprint.ts";
import { storedDay } from "./approval.ts";
import { creditGap } from "./approval-card.ts";
import type { EntryPlatform } from "./manifest.ts";
import { MAX_PACKAGE_HASHED, type PackageDecision, type PackageFile, type ReviewedPackage } from "./packages.ts";
import type { Port, PortErrorCode } from "./port.ts";
import type { LocalDate } from "./time.ts";

export type DecisionAction =
  | { readonly kind: "decide"; readonly state: "approved" | "revision" | "held"; readonly notes: readonly Note[] }
  | { readonly kind: "undo" };

// A package whose decision Postbell writes: not a version 1 package, whose approval is in its manifest, and not one
// whose decision file comes from a later Postbell.
export type DecidablePackage = ReviewedPackage & { readonly decision: Extract<PackageDecision, { readonly kind: "none" | "read" | "broken" }> };

export const decidable = (p: ReviewedPackage): DecidablePackage | null =>
  p.decision.kind === "none" || p.decision.kind === "read" || p.decision.kind === "broken" ? (p as DecidablePackage) : null;

// The decision that stands until undone, with the time it was taken, also after an undo restored it. A package changed
// since its approval or revision waits for a new decision.
export type StandingRow = Exclude<Row, { readonly state: "pending" }>;
export function standingDecision(pkg: DecidablePackage): StandingRow | null {
  const row = pkg.decision.kind === "read" ? decisionsInEffect(pkg.decision.file.history).at(-1) : undefined;
  return row && row.state !== "pending" && pkg.review.kind !== "changed" ? row : null;
}

// Postbell writes its decision, and none stands yet.
export function undecided(p: ReviewedPackage | null): boolean {
  const pkg = p && decidable(p);
  return pkg !== null && standingDecision(pkg) === null;
}

export const skippedOf = (pkg: DecidablePackage): readonly EntryPlatform[] => (pkg.decision.kind === "read" ? pkg.decision.file.skipped : []);

// `package-changed`: a listed file differs from the scan the card shows, so the decision would cover what the designer
// did not see. `credit-missing`: an approval of a content whose credits lack a field its rights need (`contracts/README.md`).
// `package-files`: more to hash than `MAX_PACKAGE_HASHED`.
// `page-unfinished`: a page the designer corrected lacks something it needs, or cannot be drawn.
// The others are the decision file's limits (500 rows, 16 MiB) and actions the core refuses.
const REFUSALS = ["package-changed", "package-files", "credit-missing", "page-unfinished", "decision-rows", "decision-size", "decision-invalid", "decision-nothing-to-undo"] as const;
export type WriteFailure = PortErrorCode | (typeof REFUSALS)[number];
export type WriteOutcome = { readonly ok: true } | { readonly ok: false; readonly code: WriteFailure };

// The same action fails again after a refusal, or after a change on disk since the scan; the package is read again instead.
export const canRetry = (code: WriteFailure): boolean => code !== "decision-changed" && !(REFUSALS as readonly string[]).includes(code);
export const readsAgain = (code: WriteFailure): boolean => code === "decision-changed" || code === "package-changed";

export type DecisionIo = { readonly hash: Port["packages"]["hash"]; readonly write: Port["decisions"]["write"] };

// Files hashed so far of those to hash; called with 0 before the first.
export type Progress = (done: number, total: number) => void;

const REASON = { rows: "decision-rows", size: "decision-size", invalid: "decision-invalid", "nothing-to-undo": "decision-nothing-to-undo" } as const;

// Fingerprints the package as the card shows it: the scanned manifest, and the files whose size or time differ from the
// current row's hashed one at a time; then writes the decision file over the one the scan listed, setting a broken one aside.
export async function writeDecision(io: DecisionIo, folder: string, pkg: DecidablePackage, action: DecisionAction, at: Moment, progress: Progress): Promise<WriteOutcome> {
  if (action.kind === "decide" && action.state === "approved" && creditGap(pkg.content) !== null) return { ok: false, code: "credit-missing" };
  const file = pkg.decision.kind === "read" ? pkg.decision.file : null;
  const listed = listedPaths(pkg.content);
  const previous = currentOf(file)?.fingerprint ?? null;
  const paths = filesToHash(listed, pkg.files, previous);
  const scanned = new Map(pkg.files.map((f) => [f.path, f]));
  if (paths.reduce((n, path) => n + (scanned.get(path)?.size ?? 0), 0) > MAX_PACKAGE_HASHED) return { ok: false, code: "package-files" };
  const hashed: HashedFile[] = [];
  progress(0, paths.length);
  for (const path of paths) {
    const r = await io.hash(folder, pkg.dir, [path]);
    if (!r.ok) return { ok: false, code: r.error.code };
    for (const h of r.value) {
      const s = scanned.get(h.path);
      if ("failure" in h || h.size !== s?.size || h.modifiedMs !== s.modifiedMs) return { ok: false, code: "package-changed" };
      hashed.push(h);
    }
    progress(hashed.length, paths.length);
  }
  const fingerprint = fingerprintOf(pkg.manifest, listed, pkg.files, previous, hashed);

  let result: ActionResult;
  if (action.kind === "undo") result = file ? undo(file, at, fingerprint) : { ok: false, reason: "nothing-to-undo" };
  else if (action.state === "held") result = decide(file, pkg.content.id, { state: "held", notes: action.notes, fingerprint }, at);
  else result = decide(file, pkg.content.id, { state: action.state, notes: action.notes, fingerprint, manifestText: pkg.manifest }, at);
  return save(io, folder, pkg, result);
}

// A post Postbell just wrote: its manifest, and the files as the designer saw them, each one written since after its
// earlier version.
export type Written = { readonly manifest: string; readonly files: readonly PackageFile[] };

// The package read again after that write; null when another program changed it meanwhile, since a decision on it would
// cover what the designer did not see.
export function asWritten(now: ReviewedPackage | undefined, written: Written): DecidablePackage | null {
  if (now?.manifest !== written.manifest) return null;
  const seen = new Map(written.files.map((f) => [f.path, f]));
  const found = new Map(now.files.map((f) => [f.path, f]));
  const same = (path: string) => seen.get(path)?.size === found.get(path)?.size && seen.get(path)?.modifiedMs === found.get(path)?.modifiedMs;
  return listedPaths(now.content).every(same) ? decidable(now) : null;
}

// Skips a platform, or shares it again, in the decision file the scan listed; the history stays as it is. Nothing is
// hashed: a skip covers no files.
export async function writeSkip(io: Pick<DecisionIo, "write">, folder: string, pkg: DecidablePackage, platform: EntryPlatform, skip: boolean): Promise<WriteOutcome> {
  return save(io, folder, pkg, skipPlatform(pkg.decision.kind === "read" ? pkg.decision.file : null, pkg.content.id, platform, skip));
}

// Moves the package to another day in the decision file the scan listed, or back to its manifest's day; nothing is hashed.
export async function writeDay(io: Pick<DecisionIo, "write">, folder: string, pkg: DecidablePackage, day: LocalDate): Promise<WriteOutcome> {
  return save(io, folder, pkg, moveDay(pkg.decision.kind === "read" ? pkg.decision.file : null, pkg.content.id, storedDay(pkg, day)));
}

async function save(io: Pick<DecisionIo, "write">, folder: string, pkg: DecidablePackage, result: ActionResult): Promise<WriteOutcome> {
  if (!result.ok) return { ok: false, code: REASON[result.reason] };
  const stamp = pkg.decision.kind === "none" ? null : pkg.decision.stamp;
  const written = await io.write(folder, pkg.dir, { text: serializeDecision(result.file), previous: stamp, setAside: pkg.decision.kind === "broken" });
  return written.ok ? { ok: true } : { ok: false, code: written.error.code };
}
