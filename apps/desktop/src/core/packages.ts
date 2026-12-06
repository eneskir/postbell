import { NEWEST_VERSION, parseManifestText, type Content, type ManifestError } from "./manifest.ts";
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
export type PackageDir = { readonly dir: string; readonly manifest: string | null; readonly files: readonly PackageFile[]; readonly decision: ScannedDecision };

export type PackageRejection =
  | { readonly code: "manifest-unreadable" }
  | { readonly code: "manifest"; readonly error: ManifestError }
  | { readonly code: "newer-version"; readonly version: number }
  | { readonly code: "brand-mismatch"; readonly brand: string }
  | { readonly code: "duplicate-id"; readonly id: string };

export type RejectedPackage = { readonly brand: BrandId; readonly dir: string; readonly why: PackageRejection };

export type LoadedPackages = {
  readonly contents: readonly Content[];
  // Files the manifests list: those not in the folder, and the byte size of those found.
  readonly missingFiles: ReadonlySet<FileKey>;
  readonly sizes: ReadonlyMap<FileKey, number>;
  // The package folder relative to the brand folder.
  readonly dirs: ReadonlyMap<ContentKey, string>;
  readonly rejected: readonly RejectedPackage[];
};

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
    const { dir, manifest, files, decision } = fields(p);
    if (typeof dir !== "string" || !(manifest === null || typeof manifest === "string") || !Array.isArray(files)) return null;
    const listed: PackageFile[] = [];
    for (const f of files) {
      const { path } = fields(f);
      const stamp = parseFileStamp(f);
      if (typeof path !== "string" || stamp === null) return null;
      listed.push({ path, ...stamp });
    }
    const scanned = parseScannedDecision(decision);
    if (scanned === null) return null;
    out.push({ dir, manifest, files: listed, decision: scanned });
  }
  return out;
}

export function folderStateOf(r: PortResult<readonly PackageDir[]>): FolderState {
  if (!r.ok) return r.error.code === "folder-missing" ? { kind: "missing" } : { kind: "unreadable", code: r.error.code };
  return r.value.length === 0 ? { kind: "empty" } : { kind: "read" };
}

export function loadPackages(scans: readonly { readonly brand: BrandId; readonly packages: readonly PackageDir[] }[]): LoadedPackages {
  const contents: Content[] = [];
  const missingFiles = new Set<FileKey>();
  const sizes = new Map<FileKey, number>();
  const dirs = new Map<ContentKey, string>();
  const rejected: RejectedPackage[] = [];
  for (const { brand, packages } of scans) {
    const seen = new Set<string>();
    for (const p of [...packages].sort((a, b) => a.dir.localeCompare(b.dir))) {
      const reject = (why: PackageRejection) => rejected.push({ brand, dir: p.dir, why });
      if (p.manifest === null) {
        reject({ code: "manifest-unreadable" });
        continue;
      }
      const r = parseManifestText(p.manifest);
      // A package waiting for approval is no error; it shows once approved.
      if (!r.ok && r.error.code === "not-approved") continue;
      if (!r.ok) {
        const v = r.error.code === "unknown-version" ? r.error.version : null;
        reject(typeof v === "number" && Number.isInteger(v) && v > NEWEST_VERSION ? { code: "newer-version", version: v } : { code: "manifest", error: r.error });
        continue;
      }
      // A version 2 package is approved in its decision file, which this loader does not read: it waits.
      if (r.approvedBy === "decision") continue;
      if (r.content.brand !== brand) {
        reject({ code: "brand-mismatch", brand: r.content.brand });
        continue;
      }
      if (seen.has(r.content.id)) {
        reject({ code: "duplicate-id", id: r.content.id });
        continue;
      }
      seen.add(r.content.id);
      dirs.set(contentKeyOf(brand, r.content.id as ContentId), p.dir);
      const present = new Map(p.files.map((f) => [f.path, f.size]));
      for (const f of r.content.files) {
        const key = fileKeyOf(brand, r.content.id as ContentId, f.path);
        const size = present.get(f.path);
        if (size === undefined) missingFiles.add(key);
        else sizes.set(key, size);
      }
      contents.push(r.content);
    }
  }
  return { contents, missingFiles, sizes, dirs, rejected };
}
