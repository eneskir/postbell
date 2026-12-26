import { currentOf, DECISION_FILE, isNewerDecision, parseDecisionText, type DecisionError, type DecisionFile } from "./decision.ts";
import { changedSince, filesToHash, fingerprintOf, listedPaths, matches, type HashedFile, type PackageChange } from "./fingerprint.ts";
import { NEWEST_VERSION, parseManifestText, type Approval, type Content, type ManifestError, type ManifestResult } from "./manifest.ts";
import { drawnFrom, parsePagesText, type PageSet } from "./pages.ts";
import type { PortErrorCode, PortResult } from "./port.ts";
import { contentKeyOf, fileKeyOf, type BrandId, type ContentId, type ContentKey, type FileKey } from "./shares.ts";

// Paths use "/" and are relative to the brand folder (`dir`) and the package folder (`files`); sizes are bytes,
// `modifiedMs` milliseconds since 1970-01-01 UTC, rounded down.
export type PackageFile = { readonly path: string; readonly size: number; readonly modifiedMs: number };
export type FileStamp = Pick<PackageFile, "size" | "modifiedMs">;
// `postbell-decision.json` as the scan found it. A folder or a link at that name is `unreadable`: the scan never follows one.
export type ScannedDecision =
  | { readonly kind: "none" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "too-large" | "not-utf8" | "unreadable" };
export type PackageDir = {
  readonly dir: string;
  readonly manifest: string | null;
  readonly files: readonly PackageFile[];
  readonly decision: ScannedDecision;
  // The text of `postbell-pages.json`; null when there is none or it cannot be read.
  readonly pages: string | null;
};

export type PackageRejection =
  | { readonly code: "manifest-unreadable" }
  | { readonly code: "manifest"; readonly error: ManifestError }
  | { readonly code: "newer-version"; readonly version: number }
  | { readonly code: "brand-mismatch"; readonly brand: string }
  | { readonly code: "duplicate-id"; readonly id: string };

export type RejectedPackage = { readonly brand: BrandId; readonly dir: string; readonly why: PackageRejection };

// The decision file of a version 2 package as Postbell reads it; version 1 carries its approval in the manifest.
// `stamp`: the file's size and time as the scan listed them, the `previous` of the next write; null when it listed none.
export type PackageDecision =
  | { readonly kind: "manifest" }
  | { readonly kind: "none" }
  | { readonly kind: "read"; readonly file: DecisionFile; readonly stamp: FileStamp | null }
  // Read as no decision.
  | { readonly kind: "broken"; readonly why: { readonly code: "too-large" | "not-utf8" | "unreadable" } | DecisionError; readonly stamp: FileStamp | null }
  // From a later Postbell: left as it is, and no decision is taken on the package here.
  | { readonly kind: "newer" };

// Where a package stands with the designer; only `approved` is shared.
export type Review =
  | { readonly kind: "approved" | "pending" | "revision" | "held" }
  // The package changed since the decision in effect, an approval or a revision: it waits for the designer. `before` is the
  // manifest text that decision kept.
  | { readonly kind: "changed"; readonly since: "approved" | "revision"; readonly changes: readonly PackageChange[]; readonly before: string }
  // The shell could not hash the files whose size or time changed, so whether the package changed is unknown.
  | { readonly kind: "unchecked"; readonly code: PortErrorCode };

export type ReviewedPackage = {
  readonly brand: BrandId;
  readonly dir: string;
  readonly content: Content;
  // The manifest text and the files as the scan read them: a decision's fingerprint is taken from them.
  readonly manifest: string;
  readonly files: readonly PackageFile[];
  readonly decision: PackageDecision;
  readonly review: Review;
  // The pages the post's images were drawn from; null for plain images.
  readonly pages: PageSet | null;
};

export type LoadedPackages = {
  // Every package that parsed and was not rejected, decided or not.
  readonly packages: readonly ReviewedPackage[];
  // The approved packages as shared: on the designer's day, without the platforms the designer skipped.
  readonly contents: readonly Content[];
  // Files the manifests list: those not in the folder, and the size and modification time of those found.
  readonly missingFiles: ReadonlySet<FileKey>;
  readonly stamps: ReadonlyMap<FileKey, FileStamp>;
  // The package folder relative to the brand folder.
  readonly dirs: ReadonlyMap<ContentKey, string>;
  readonly rejected: readonly RejectedPackage[];
};

export type BrandScan = { readonly brand: BrandId; readonly folder: string; readonly packages: readonly PackageDir[] };
// The shell's `packages.hash`.
export type HashFiles = (folder: string, dir: string, paths: readonly string[]) => Promise<PortResult<readonly HashedFile[]>>;

export type FolderState =
  | { readonly kind: "read" }
  | { readonly kind: "empty" }
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable"; readonly code: PortErrorCode };

const fields = (raw: unknown) => (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;

// The shell's answer to `decisions.write`, and each file the scan lists.
export function parseFileStamp(raw: unknown): FileStamp | null {
  const { size, modifiedMs } = fields(raw);
  return Number.isSafeInteger(size) && (size as number) >= 0 && Number.isSafeInteger(modifiedMs) ? { size: size as number, modifiedMs: modifiedMs as number } : null;
}

function parseScannedDecision(raw: unknown): ScannedDecision | null {
  const { kind, text } = fields(raw);
  if (kind === "text") return typeof text === "string" ? { kind, text } : null;
  return kind === "none" || kind === "too-large" || kind === "not-utf8" || kind === "unreadable" ? { kind } : null;
}

// The shell's answer to `packages.read`.
export function parsePackageDirs(raw: unknown): readonly PackageDir[] | null {
  if (!Array.isArray(raw)) return null;
  const out: PackageDir[] = [];
  for (const p of raw) {
    const { dir, manifest, files, decision, pages } = fields(p);
    if (typeof dir !== "string" || !(manifest === null || typeof manifest === "string") || !(pages === null || typeof pages === "string") || !Array.isArray(files)) return null;
    const listed: PackageFile[] = [];
    for (const f of files) {
      const { path } = fields(f);
      const stamp = parseFileStamp(f);
      if (typeof path !== "string" || stamp === null) return null;
      listed.push({ path, ...stamp });
    }
    const scanned = parseScannedDecision(decision);
    if (scanned === null) return null;
    out.push({ dir, manifest, files: listed, decision: scanned, pages });
  }
  return out;
}

export function folderStateOf(r: PortResult<readonly PackageDir[]>): FolderState {
  if (!r.ok) return r.error.code === "folder-missing" ? { kind: "missing" } : { kind: "unreadable", code: r.error.code };
  return r.value.length === 0 ? { kind: "empty" } : { kind: "read" };
}

function decisionOf(p: PackageDir, packageId: string): PackageDecision {
  const listed = p.files.find((f) => f.path === DECISION_FILE);
  const stamp = listed ? { size: listed.size, modifiedMs: listed.modifiedMs } : null;
  switch (p.decision.kind) {
    case "none":
      return { kind: "none" };
    case "text": {
      const r = parseDecisionText(p.decision.text, packageId);
      if (r.ok) return { kind: "read", file: r.file, stamp };
      return isNewerDecision(r.error) ? { kind: "newer" } : { kind: "broken", why: r.error, stamp };
    }
    default:
      return { kind: "broken", why: { code: p.decision.kind }, stamp };
  }
}

// An approval or a revision holds while the package matches its row's fingerprint (`contracts/README.md`, «Decision file»).
async function reviewOf(approval: Approval, decision: PackageDecision, content: Content, p: PackageDir, manifest: string, folder: string, hash: HashFiles): Promise<Review> {
  if (approval.by === "manifest") return { kind: approval.state };
  const row = decision.kind === "read" ? currentOf(decision.file) : null;
  if (row === null || row.state === "pending" || row.state === "held") return { kind: row?.state ?? "pending" };
  const listed = listedPaths(content);
  const paths = filesToHash(listed, p.files, row.fingerprint);
  let hashed: readonly HashedFile[] = [];
  if (paths.length > 0) {
    const r = await hash(folder, p.dir, paths);
    if (!r.ok) return { kind: "unchecked", code: r.error.code };
    hashed = r.value;
  }
  const current = fingerprintOf(manifest, listed, p.files, row.fingerprint, hashed);
  if (matches(row.fingerprint, current)) return { kind: row.state };
  const before = row.manifestText;
  return { kind: "changed", since: row.state, changes: changedSince(row.fingerprint, before, current, manifest), before };
}

// A damaged pages file costs only what it says about the pages: the post still has its images.
function pagesOf(text: string | null, content: Content): PageSet | null {
  if (text === null) return null;
  const r = parsePagesText(text);
  return r.ok && drawnFrom(r.set, content.files) ? r.set : null;
}

function shared(content: Content, decision: PackageDecision): Content {
  if (decision.kind !== "read") return content;
  const { day, skipped } = decision.file;
  return { ...content, date: day ?? content.date, entries: content.entries.filter((e) => !skipped.includes(e.platform)) };
}

// A package is someone else's file: a manifest that breaks the reader itself costs only its own package, never the other
// brands'.
function readManifest(text: string): ManifestResult | null {
  try {
    return parseManifestText(text);
  } catch {
    return null;
  }
}

// Bytes hashed for one package at most, as the shell's `MAX_HASHED` limits one call; a decision hashes file by file, so it
// adds them up itself.
export const MAX_PACKAGE_HASHED = 8 * 1024 ** 3;

// Bytes hashed for one brand folder in a reading at most: the shell's limit is per package, and every brand waits for the
// hashes. Far above a real folder's changed files; the packages past it show as ones that could not be checked.
export const MAX_FOLDER_HASHED = 32 * 1024 ** 3;

const limited = (hash: HashFiles, packages: readonly PackageDir[]): HashFiles => {
  let left = MAX_FOLDER_HASHED;
  return async (folder, dir, paths) => {
    const wanted = new Set(paths);
    const files = packages.find((p) => p.dir === dir)?.files ?? [];
    left -= files.reduce((n, f) => (wanted.has(f.path) ? n + f.size : n), 0);
    if (left < 0) return { ok: false, error: { code: "folder-read", detail: `${dir}: too much to check in the folder` } };
    return hash(folder, dir, paths);
  };
};

// By folder, the posts AI apps write (in `ai`) last: of two packages with one id the first is kept, so a post of an AI app
// never takes another package's place.
const byAi = (p: PackageDir) => Number(p.dir.split("/")[0]?.toLowerCase() === "ai");
const inOrder = (a: PackageDir, b: PackageDir) => byAi(a) - byAi(b) || a.dir.localeCompare(b.dir);

// Hashes only the files of an approved or revised package whose size or time differ from its decision.
export async function loadPackages(scans: readonly BrandScan[], hash: HashFiles): Promise<LoadedPackages> {
  const reviewed: ReviewedPackage[] = [];
  const contents: Content[] = [];
  const missingFiles = new Set<FileKey>();
  const stamps = new Map<FileKey, FileStamp>();
  const dirs = new Map<ContentKey, string>();
  const rejected: RejectedPackage[] = [];
  for (const { brand, folder, packages } of scans) {
    const seen = new Set<string>();
    const hashIn = limited(hash, packages);
    for (const p of [...packages].sort(inOrder)) {
      const reject = (why: PackageRejection) => rejected.push({ brand, dir: p.dir, why });
      if (p.manifest === null) {
        reject({ code: "manifest-unreadable" });
        continue;
      }
      const r = readManifest(p.manifest);
      if (r === null) {
        reject({ code: "manifest-unreadable" });
        continue;
      }
      if (!r.ok) {
        const v = r.error.code === "unknown-version" ? r.error.version : null;
        reject(typeof v === "number" && Number.isInteger(v) && v > NEWEST_VERSION ? { code: "newer-version", version: v } : { code: "manifest", error: r.error });
        continue;
      }
      // A version 1 package not approved in its manifest fails with `not-approved`, the last check, so it is never a
      // `brand-mismatch`; and a package that fails holds no id (`contracts/README.md`). It is listed without its id or files.
      const fails = r.approval.by === "manifest" && r.approval.state !== "approved";
      if (r.content.brand !== brand) {
        if (!fails) reject({ code: "brand-mismatch", brand: r.content.brand });
        continue;
      }
      if (!fails) {
        if (seen.has(r.content.id)) {
          reject({ code: "duplicate-id", id: r.content.id });
          continue;
        }
        seen.add(r.content.id);
        dirs.set(contentKeyOf(brand, r.content.id as ContentId), p.dir);
        const present = new Map(p.files.map((f) => [f.path, { size: f.size, modifiedMs: f.modifiedMs }]));
        for (const f of r.content.files) {
          const key = fileKeyOf(brand, r.content.id as ContentId, f.path);
          const stamp = present.get(f.path);
          if (stamp === undefined) missingFiles.add(key);
          else stamps.set(key, stamp);
        }
      }
      const decision = r.approval.by === "manifest" ? ({ kind: "manifest" } as const) : decisionOf(p, r.content.id);
      const review = await reviewOf(r.approval, decision, r.content, p, p.manifest, folder, hashIn);
      reviewed.push({ brand, dir: p.dir, content: r.content, manifest: p.manifest, files: p.files, decision, review, pages: pagesOf(p.pages, r.content) });
      if (review.kind === "approved") contents.push(shared(r.content, decision));
    }
  }
  return { packages: reviewed, contents, missingFiles, stamps, dirs, rejected };
}
