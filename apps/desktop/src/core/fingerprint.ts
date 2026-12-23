import type { FileSignature, Fingerprint } from "./decision.ts";
import type { Content } from "./manifest.ts";
import type { PackageFile } from "./packages.ts";
import { sha256Hex, type Sha256 } from "./sha256.ts";

// The shell's answer for one requested path: its signature when it was hashed, or why it has none.
export type HashedFile = FileSignature | { readonly path: string; readonly failure: "missing" | "not-file" };

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
type JsonObject = { readonly [key: string]: Json };

// `before` or `after` is undefined where the field is absent on that side.
export type PackageChange =
  | { readonly kind: "file-added" | "file-removed" | "file-changed"; readonly path: string }
  | { readonly kind: "field"; readonly path: string; readonly before: Json | undefined; readonly after: Json | undefined }
  | { readonly kind: "manifest" };

const byPath = <T extends { readonly path: string }>(items: readonly T[]): ReadonlyMap<string, T> => new Map(items.map((i) => [i.path, i]));

export function listedPaths(content: Content): readonly string[] {
  return [...new Set(content.files.map((f) => f.path))];
}

const unchanged = (signature: FileSignature | undefined, file: PackageFile): signature is FileSignature =>
  signature !== undefined && signature.size === file.size && signature.modifiedMs === file.modifiedMs;

export function filesToHash(listed: readonly string[], scanned: readonly PackageFile[], previous: Fingerprint | null): readonly string[] {
  const scan = byPath(scanned);
  const before = byPath(previous?.files ?? []);
  return listed.filter((path) => {
    const file = scan.get(path);
    return file !== undefined && !unchanged(before.get(path), file);
  });
}

// `hashed` answers at least `filesToHash` of the same arguments. A file gone by the time it was hashed is not in the folder.
export function fingerprintOf(
  manifestText: string,
  listed: readonly string[],
  scanned: readonly PackageFile[],
  previous: Fingerprint | null,
  hashed: readonly HashedFile[],
): Fingerprint {
  const scan = byPath(scanned);
  const before = byPath(previous?.files ?? []);
  const fresh = byPath(hashed);
  const files: FileSignature[] = [];
  for (const path of [...new Set(listed)].sort()) {
    const answer = fresh.get(path);
    const file = scan.get(path);
    const kept = before.get(path);
    if (answer !== undefined) {
      if (!("failure" in answer)) files.push(answer);
    } else if (file !== undefined) {
      if (!unchanged(kept, file)) throw new RangeError(`${path} changed since the previous fingerprint and was not hashed`);
      files.push(kept);
    }
  }
  return { manifest: sha256Hex(manifestText), files };
}

// Size and time do not count: they only spare hashing.
export function matches(a: Fingerprint, b: Fingerprint): boolean {
  const content = new Map(a.files.map((f) => [f.path, f.sha256]));
  return a.manifest === b.manifest && a.files.length === b.files.length && b.files.every((f) => content.get(f.path) === f.sha256);
}

// Empty exactly when the fingerprints match. Fields need the decided manifest to be JSON; otherwise a changed manifest is one item.
export function changedSince(fingerprint: Fingerprint, manifestText: string, current: Fingerprint, currentManifestText: string): readonly PackageChange[] {
  const manifest = fingerprint.manifest === current.manifest ? [] : manifestChanges(manifestText, currentManifestText);
  return [...manifest, ...fileChanges(fingerprint.files, current.files)];
}

function fileChanges(before: readonly FileSignature[], after: readonly FileSignature[]): PackageChange[] {
  const old = byPath(before);
  const now = byPath(after);
  return [...new Set([...old.keys(), ...now.keys()])].sort().flatMap((path): PackageChange[] => {
    const a = old.get(path);
    const b = now.get(path);
    if (a === undefined) return [{ kind: "file-added", path }];
    if (b === undefined) return [{ kind: "file-removed", path }];
    return a.sha256 === b.sha256 ? [] : [{ kind: "file-changed", path }];
  });
}

const isArray = (v: Json | undefined): v is readonly Json[] => Array.isArray(v);
const isObject = (v: Json | undefined): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
// A key the object lacks is absent, never a prototype member such as `constructor`.
const own = (o: JsonObject, key: string): Json | undefined => (Object.hasOwn(o, key) ? o[key] : undefined);

function parseJson(text: string): Json | undefined {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
}

// Far more than a rewritten post has; past it the changes are one item, as a list of thousands helps no one and a decided
// text of 16 MiB could make millions.
const MAX_CHANGES = 1000;

function manifestChanges(decided: string, currentText: string): PackageChange[] {
  const before = parseJson(decided);
  const after = parseJson(currentText);
  const fields: PackageChange[] = [];
  if (isObject(before) && isObject(after)) diff(before, after, "", fields);
  return fields.length > 0 && fields.length <= MAX_CHANGES ? fields : [{ kind: "manifest" }];
}

// Top-level arrays whose items have an identity: keyed by it, a reorder is no change.
const IDENTITY: ReadonlyMap<string, string> = new Map([
  ["entries", "platform"],
  ["files", "id"],
  ["works", "id"],
]);

// Null when the array has no identity, or an item lacks it or repeats it; the array is then compared by index.
function keyed(items: readonly Json[], key: string | undefined): ReadonlyMap<string, Json> | null {
  if (key === undefined) return null;
  const map = new Map<string, Json>();
  for (const item of items) {
    const id = isObject(item) ? own(item, key) : undefined;
    if (typeof id !== "string" || map.has(id)) return null;
    map.set(id, item);
  }
  return map;
}

const indexed = (items: readonly Json[]): ReadonlyMap<string, Json> => new Map(items.map((v, i) => [String(i), v]));

function diff(before: Json | undefined, after: Json | undefined, path: string, out: PackageChange[]): void {
  if (before === after || out.length > MAX_CHANGES) return;
  if (isObject(before) && isObject(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) diff(own(before, key), own(after, key), path ? `${path}.${key}` : key, out);
    return;
  }
  if (isArray(before) && isArray(after)) {
    const key = IDENTITY.get(path);
    const [ka, kb] = [keyed(before, key), keyed(after, key)];
    const [a, b] = ka && kb ? [ka, kb] : [indexed(before), indexed(after)];
    for (const k of new Set([...a.keys(), ...b.keys()])) diff(a.get(k), b.get(k), `${path}[${k}]`, out);
    return;
  }
  out.push({ kind: "field", path, before, after });
}

const SHA256 = /^[0-9a-f]{64}$/;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

// The shell's answer to `packages.hash`: one item per requested path, in the same order.
export function parseHashedFiles(raw: unknown, paths: readonly string[]): readonly HashedFile[] | null {
  if (!Array.isArray(raw) || raw.length !== paths.length) return null;
  const out: HashedFile[] = [];
  for (const [i, item] of raw.entries()) {
    const { path, sha256, size, modifiedMs, failure } = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (typeof path !== "string" || path !== paths[i]) return null;
    if (failure === "missing" || failure === "not-file") out.push({ path, failure });
    else if (failure === undefined && typeof sha256 === "string" && SHA256.test(sha256) && isCount(size) && Number.isSafeInteger(modifiedMs)) {
      out.push({ path, sha256: sha256 as Sha256, size, modifiedMs: modifiedMs as number });
    } else return null;
  }
  return out;
}
