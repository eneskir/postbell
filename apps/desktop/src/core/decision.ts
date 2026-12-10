import { decisionSchemaV1, type DecisionFileV1 } from "./decision.gen.ts";
import { illFormedPath, type EntryPlatform } from "./manifest.ts";
import { validate } from "./schema.ts";
import { sha256Hex, type Sha256 } from "./sha256.ts";
import { parseDate, type LocalDate, type LocalMs } from "./time.ts";

// A real moment with its offset from UTC: YYYY-MM-DDTHH:MM:SS[.fff](Z|±HH:MM).
export type Moment = string & { readonly __brand: "Moment" };

export type NoteTarget =
  | { readonly kind: "content" }
  | { readonly kind: "file" | "alt"; readonly file: string }
  | { readonly kind: "credit"; readonly work: string }
  | { readonly kind: "entry" | "text"; readonly platform: EntryPlatform }
  | { readonly kind: "title"; readonly platform: "youtube" | "youtube-shorts" }
  | { readonly kind: "reply"; readonly platform: ReplyPlatform; readonly reply: number };

// The platforms whose entries take `replies`.
export type ReplyPlatform = "x" | "threads" | "bluesky";
export const REPLY_PLATFORMS: readonly ReplyPlatform[] = ["x", "threads", "bluesky"];

export type Note = { readonly text: string; readonly target: NoteTarget };

// A row's notes as `contracts/decision.schema.json` bounds them.
export const NOTE_LIMITS = { count: 50, text: 2000 } as const;

// The same string for equal targets.
export function targetKey(t: NoteTarget): string {
  switch (t.kind) {
    case "content":
      return t.kind;
    case "file":
    case "alt":
      return `${t.kind}:${t.file}`;
    case "credit":
      return `${t.kind}:${t.work}`;
    case "entry":
    case "text":
    case "title":
      return `${t.kind}:${t.platform}`;
    case "reply":
      return `${t.kind}:${t.platform}:${t.reply}`;
  }
}

export type FileSignature = { readonly path: string; readonly sha256: Sha256; readonly size: number; readonly modifiedMs: number };
export type Fingerprint = { readonly manifest: Sha256; readonly files: readonly FileSignature[] };

export type Decision =
  | { readonly state: "approved"; readonly notes: readonly Note[]; readonly fingerprint: Fingerprint; readonly manifestText: string }
  | { readonly state: "revision"; readonly notes: readonly Note[]; readonly fingerprint: Fingerprint; readonly manifestText: string }
  | { readonly state: "held"; readonly notes: readonly Note[]; readonly fingerprint: Fingerprint }
  | { readonly state: "pending"; readonly notes: readonly Note[]; readonly fingerprint: Fingerprint };

export type Row = Decision & { readonly at: Moment; readonly undo: boolean };

export type DecisionFile = {
  readonly packageId: string;
  // Oldest first; the last row is the current decision.
  readonly history: readonly Row[];
  readonly skipped: readonly EntryPlatform[];
  readonly day: LocalDate | null;
};

export type DecisionError = { readonly code: "invalid-decision"; readonly path: string; readonly rule: string };
export type DecisionResult = { readonly ok: true; readonly file: DecisionFile } | { readonly ok: false; readonly error: DecisionError };

export type ActionResult =
  | { readonly ok: true; readonly file: DecisionFile }
  | { readonly ok: false; readonly reason: "rows" | "size" | "nothing-to-undo" }
  | { readonly ok: false; readonly reason: "invalid"; readonly error: DecisionError };

export const DECISION_FILE = "postbell-decision.json";
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_ROWS = 500;
const MAX_OFFSET_MIN = 14 * 60;

type TargetField = "file" | "work" | "platform" | "reply";
const TARGET_FIELDS: readonly TargetField[] = ["file", "work", "platform", "reply"];
// Each kind's fields in schema order, and the platforms a kind is limited to.
const TARGETS: Readonly<Record<NoteTarget["kind"], { readonly fields: readonly TargetField[]; readonly platforms?: readonly EntryPlatform[] }>> = {
  content: { fields: [] },
  file: { fields: ["file"] },
  alt: { fields: ["file"] },
  credit: { fields: ["work"] },
  entry: { fields: ["platform"] },
  title: { fields: ["platform"], platforms: ["youtube", "youtube-shorts"] },
  text: { fields: ["platform"] },
  reply: { fields: ["platform", "reply"], platforms: REPLY_PLATFORMS },
};

const MOMENT = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,3}))?(?:Z|([+-])([0-9]{2}):([0-9]{2}))$/;

// UTC milliseconds, or null when `s` is not a real moment.
function instant(s: string): number | null {
  const m = MOMENT.exec(s);
  if (!m) return null;
  const num = (i: number) => Number(m[i] ?? "0");
  const [hour, minute, second, offsetHour, offsetMinute] = [num(2), num(3), num(4), num(7), num(8)];
  const offset = (m[6] === "-" ? -1 : 1) * (offsetHour * 60 + offsetMinute);
  if (parseDate(m[1] ?? "") === null || hour > 23 || minute > 59 || second > 59) return null;
  if (offsetMinute > 59 || Math.abs(offset) > MAX_OFFSET_MIN) return null;
  const ms = Number((m[5] ?? "").padEnd(3, "0"));
  return Date.parse(`${m[1]}T00:00:00Z`) + ((hour * 60 + minute - offset) * 60 + second) * 1000 + ms;
}

export function parseMoment(s: string): Moment | null {
  return instant(s) === null ? null : (s as Moment);
}

export function instantOf(m: Moment): number {
  return instant(m) as number;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

// `offsetMin` is minutes east of UTC (Turkey: 180), the opposite sign of Date.getTimezoneOffset().
export function momentOf(local: LocalMs, offsetMin: number): Moment {
  const iso = new Date(local).toISOString();
  const abs = Math.abs(offsetMin);
  const zone = offsetMin === 0 ? "Z" : `${offsetMin < 0 ? "-" : "+"}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
  const text = `${iso.slice(0, iso.endsWith(".000Z") ? 19 : 23)}${zone}`;
  const moment = parseMoment(text);
  if (moment === null) throw new RangeError(`${text} is not a moment`);
  return moment;
}

const invalid = (path: string, rule: string): { readonly ok: false; readonly error: DecisionError } => ({
  ok: false,
  error: { code: "invalid-decision", path, rule },
});

// A file from a later Postbell: Postbell leaves it as it is and does not decide on its package.
export const isNewerDecision = (error: DecisionError) => error.rule === "newer-version";

const byteSize = (text: string) => new TextEncoder().encode(text).byteLength;

export function parseDecisionText(text: string, packageId: string): DecisionResult {
  if (byteSize(text) > MAX_BYTES) return invalid("$", "size");
  let raw: unknown;
  try {
    // JSON.parse also rejects a leading BOM: U+FEFF is not JSON whitespace.
    raw = JSON.parse(text);
  } catch {
    return invalid("$", "json");
  }
  const version = typeof raw === "object" && raw !== null ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (typeof version === "number" && Number.isInteger(version) && version > 1) return invalid("schemaVersion", "newer-version");
  const violation = validate(decisionSchemaV1, raw);
  if (violation) return invalid(violation.path, violation.rule);
  return fromV1(raw as DecisionFileV1, packageId);
}

type TargetV1 = DecisionFileV1["history"][number]["notes"][number]["target"];

function targetFailure(t: TargetV1, path: string): DecisionResult | null {
  const rule = TARGETS[t.kind];
  for (const field of TARGET_FIELDS) {
    const needed = rule.fields.includes(field);
    if (needed && t[field] === undefined) return invalid(`${path}.${field}`, "required");
    if (!needed && t[field] !== undefined) return invalid(`${path}.${field}`, "not-allowed");
  }
  if (rule.platforms && !rule.platforms.includes(t.platform as EntryPlatform)) return invalid(`${path}.platform`, "not-allowed");
  return null;
}

function fromV1(f: DecisionFileV1, packageId: string): DecisionResult {
  const illFormed = illFormedPath(f, "");
  if (illFormed) return invalid(illFormed, "unicode");
  if (f.packageId !== packageId) return invalid("packageId", "package");
  const repeat = f.skipped.findIndex((p, i) => f.skipped.indexOf(p) !== i);
  if (repeat >= 0) return invalid(`skipped[${repeat}]`, "unique");
  const day = f.day === undefined ? null : parseDate(f.day);
  if (f.day !== undefined && day === null) return invalid("day", "date");

  const history: Row[] = [];
  let previous = -Infinity;
  for (const [i, r] of f.history.entries()) {
    const at = `history[${i}]`;
    const when = instant(r.at);
    if (when === null) return invalid(`${at}.at`, "moment");
    if (when < previous) return invalid(`${at}.at`, "order");
    previous = when;
    for (const [j, n] of r.notes.entries()) {
      const failure = targetFailure(n.target, `${at}.notes[${j}].target`);
      if (failure) return failure;
    }
    const files = r.fingerprint.files;
    for (const [k, file] of files.entries()) {
      const before = files[k - 1]?.path;
      if (before === undefined) continue;
      if (file.path === before) return invalid(`${at}.fingerprint.files[${k}].path`, "unique");
      if (file.path < before) return invalid(`${at}.fingerprint.files[${k}].path`, "order");
    }

    const notes = r.notes as readonly Note[];
    const fingerprint = r.fingerprint as Fingerprint;
    const text = r.manifestText;
    let decision: Decision;
    if (r.state === "approved" || r.state === "revision") {
      if (text === undefined) return invalid(`${at}.manifestText`, "required");
      if (sha256Hex(text) !== fingerprint.manifest) return invalid(`${at}.manifestText`, "hash");
      decision = { state: r.state, notes, fingerprint, manifestText: text };
    } else {
      if (text !== undefined) return invalid(`${at}.manifestText`, "not-allowed");
      decision = { state: r.state, notes, fingerprint };
    }
    history.push({ ...decision, at: r.at as Moment, undo: r.undo === true });
  }
  return { ok: true, file: { packageId: f.packageId, history, skipped: f.skipped, day } };
}

export function currentOf(file: DecisionFile | null): Decision | null {
  return file?.history.at(-1) ?? null;
}

function targetJson(t: NoteTarget): TargetV1 {
  const values = t as Readonly<Record<string, unknown>>;
  return Object.fromEntries([["kind", t.kind], ...TARGETS[t.kind].fields.map((f) => [f, values[f]])]) as TargetV1;
}

// Schema key order, `undo` only when true, `manifestText` only on approved and revision rows, `day` only when set.
export function serializeDecision(file: DecisionFile): string {
  const json: DecisionFileV1 = {
    schemaVersion: 1,
    packageId: file.packageId,
    history: file.history.map((r) => ({
      at: r.at,
      state: r.state,
      ...(r.undo ? { undo: true } : {}),
      notes: r.notes.map((n) => ({ text: n.text, target: targetJson(n.target) })),
      fingerprint: {
        manifest: r.fingerprint.manifest,
        files: r.fingerprint.files.map((s) => ({ path: s.path, sha256: s.sha256, size: s.size, modifiedMs: s.modifiedMs })),
      },
      ...(r.state === "approved" || r.state === "revision" ? { manifestText: r.manifestText } : {}),
    })),
    skipped: file.skipped,
    ...(file.day === null ? {} : { day: file.day }),
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

const empty = (packageId: string): DecisionFile => ({ packageId, history: [], skipped: [], day: null });

// Every action's file goes through the reader, so Postbell never writes a file it would set aside as broken.
function commit(next: DecisionFile, packageId: string): ActionResult {
  if (next.history.length > MAX_ROWS) return { ok: false, reason: "rows" };
  const text = serializeDecision(next);
  if (byteSize(text) > MAX_BYTES) return { ok: false, reason: "size" };
  const read = parseDecisionText(text, packageId);
  return read.ok ? read : { ok: false, reason: "invalid", error: read.error };
}

function append(file: DecisionFile, packageId: string, decision: Decision, at: Moment, undo: boolean): ActionResult {
  const last = file.history.at(-1);
  // A clock behind the last row writes the last row's moment, so the rows stay in order.
  const when = last && instantOf(at) < instantOf(last.at) ? last.at : at;
  return commit({ ...file, history: [...file.history, { ...decision, at: when, undo }] }, packageId);
}

export function decide(
  file: DecisionFile | null,
  packageId: string,
  decision: Exclude<Decision, { readonly state: "pending" }>,
  at: Moment,
): ActionResult {
  return append(file ?? empty(packageId), packageId, decision, at, false);
}

// Replays the history as a stack: a decision pushes, an undo pops. The top is the decision in effect.
export function decisionsInEffect(history: readonly Row[]): readonly Row[] {
  const stack: Row[] = [];
  for (const row of history) {
    if (row.undo) stack.pop();
    else stack.push(row);
  }
  return stack;
}

// Restores the decision below the one in effect, or writes `pending` for the package as it is now.
export function undo(file: DecisionFile, at: Moment, current: Fingerprint): ActionResult {
  const stack = decisionsInEffect(file.history);
  if (stack.length === 0) return { ok: false, reason: "nothing-to-undo" };
  const restored = stack.at(-2) ?? { state: "pending", notes: [], fingerprint: current };
  return append(file, file.packageId, restored, at, true);
}

export function skipPlatform(file: DecisionFile | null, packageId: string, platform: EntryPlatform, skip: boolean): ActionResult {
  const base = file ?? empty(packageId);
  const skipped = !skip
    ? base.skipped.filter((p) => p !== platform)
    : base.skipped.includes(platform)
      ? base.skipped
      : [...base.skipped, platform];
  return commit({ ...base, skipped }, packageId);
}

export function moveDay(file: DecisionFile | null, packageId: string, day: LocalDate | null): ActionResult {
  return commit({ ...(file ?? empty(packageId)), day }, packageId);
}
