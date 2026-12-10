import { manifestSchemaV1, type ManifestV1 } from "./manifest.gen.ts";
import { manifestSchemaV2, type ManifestV2 } from "./manifest-v2.gen.ts";
import { validate } from "./schema.ts";
import { parseDate } from "./time.ts";

// Every platform an entry may name.
export type EntryPlatform = ManifestV2["entries"][number]["platform"];
// The platforms Postbell makes a share for: all but `youtube`, a long video that Postbell reads but does not share.
export type Platform = Exclude<EntryPlatform, "youtube">;
// The platforms whose entries take `replies`.
export const REPLY_PLATFORMS = ["x", "threads", "bluesky"] as const satisfies readonly EntryPlatform[];
export type ReplyPlatform = (typeof REPLY_PLATFORMS)[number];
export const takesReplies = (p: EntryPlatform): p is ReplyPlatform => (REPLY_PLATFORMS as readonly EntryPlatform[]).includes(p);
export type Language = ManifestV1["language"];
// A Record so that a missing or extra contract language fails to compile.
const LANGUAGE_SET: Readonly<Record<Language, true>> = { en: true, tr: true };
export const LANGUAGES = Object.keys(LANGUAGE_SET) as readonly Language[];
export type Rights = ManifestV2["rights"];
export type FileRole = ManifestV2["files"][number]["role"];
export type Work = NonNullable<ManifestV2["works"]>[number];
export type Source = ManifestV2["sources"][number];
export type AiUsage = ManifestV1["aiUsage"];

export type ContentFile = {
  readonly id: string;
  readonly kind: ManifestV2["files"][number]["kind"];
  readonly role: FileRole;
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly durationSec?: number;
  readonly alt?: string;
  readonly work?: Work;
};

export type Reply = { readonly text: string; readonly files: readonly ContentFile[] };

export type PlatformEntry<P extends EntryPlatform = EntryPlatform> = {
  readonly platform: P;
  // In posting order.
  readonly files: readonly [ContentFile, ...ContentFile[]];
  readonly title?: string;
  readonly text: string;
  readonly aiLabel: boolean;
  readonly replies: readonly Reply[];
};

// The entry's files, then each reply's, in posting order.
export const filesOf = (e: PlatformEntry): readonly ContentFile[] => [...e.files, ...e.replies.flatMap((r) => r.files)];

export type Content = {
  readonly id: string;
  readonly brand: string;
  readonly date: string;
  readonly title: string;
  readonly language: Language;
  // Null for version 1, which has no rights field.
  readonly rights: Rights | null;
  readonly risk: string | null;
  readonly works: readonly Work[];
  readonly files: readonly ContentFile[];
  readonly entries: readonly PlatformEntry[];
  readonly sources: readonly Source[];
  readonly aiUsage: AiUsage;
};

export type ManifestError =
  | { readonly code: "invalid-json" }
  | { readonly code: "unknown-version"; readonly version: unknown }
  | { readonly code: "invalid-shape"; readonly path: string; readonly rule: string };

// A version 1 package carries its approval in the manifest; a version 2 package is decided in its decision file.
export type Approval = { readonly by: "manifest"; readonly state: ManifestV1["approval"] } | { readonly by: "decision" };

export type ManifestResult = { readonly ok: true; readonly content: Content; readonly approval: Approval } | { readonly ok: false; readonly error: ManifestError };

export const NEWEST_VERSION = 2;

const shape = (path: string, rule: string): ManifestResult => ({ ok: false, error: { code: "invalid-shape", path, rule } });

// JSON can carry lone surrogates (`\ud83d`): JS strings keep them, the shell's Rust strings reject them.
export function illFormedPath(value: unknown, path: string): string | null {
  if (typeof value === "string") return /\p{Cs}/u.test(value) ? path : null;
  const children: [string, unknown][] = Array.isArray(value)
    ? value.map((v, i) => [`${path}[${i}]`, v])
    : typeof value === "object" && value !== null
      ? Object.entries(value).map(([k, v]) => [path ? `${path}.${k}` : k, v])
      : [];
  for (const [p, v] of children) {
    const bad = illFormedPath(v, p);
    if (bad) return bad;
  }
  return null;
}

export function parseManifestText(text: string): ManifestResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: { code: "invalid-json" } };
  }
  return parseManifest(raw);
}

export function parseManifest(raw: unknown): ManifestResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return shape("$", "type");
  if (!("schemaVersion" in raw)) return shape("schemaVersion", "required");
  const version = (raw as { schemaVersion: unknown }).schemaVersion;
  if (version !== 1 && version !== 2) return { ok: false, error: { code: "unknown-version", version } };

  const violation = validate(version === 1 ? manifestSchemaV1 : manifestSchemaV2, raw);
  if (violation) return shape(violation.path, violation.rule);
  const m = raw as ManifestV1 | ManifestV2;

  const illFormed = illFormedPath(m, "");
  if (illFormed) return shape(illFormed, "unicode");
  if (parseDate(m.date) === null) return shape("date", "date");
  return m.schemaVersion === 1 ? fromV1(m) : fromV2(m);
}

function fromV1(m: ManifestV1): ManifestResult {
  const files = new Map<string, ContentFile>();
  for (const [i, f] of m.files.entries()) {
    if (files.has(f.id)) return shape(`files[${i}].id`, "unique");
    if (f.kind === "video" && f.durationSec === undefined) return shape(`files[${i}].durationSec`, "required");
    files.set(f.id, f);
  }
  const platforms = new Set<Platform>();
  const entries: PlatformEntry[] = [];
  for (const [i, e] of m.entries.entries()) {
    if (platforms.has(e.platform)) return shape(`entries[${i}].platform`, "unique");
    const file = files.get(e.file);
    if (!file) return shape(`entries[${i}].file`, "reference");
    platforms.add(e.platform);
    entries.push({ platform: e.platform, files: [file], text: e.text, aiLabel: e.aiLabel, replies: [] });
  }

  return {
    ok: true,
    approval: { by: "manifest", state: m.approval },
    content: {
      id: m.id,
      brand: m.brand,
      date: m.date,
      title: m.title,
      language: m.language,
      rights: null,
      risk: null,
      works: [],
      files: m.files,
      entries,
      sources: m.sources,
      aiUsage: m.aiUsage,
    },
  };
}

const TITLED: ReadonlySet<EntryPlatform> = new Set(["youtube", "youtube-shorts"]);
// Postbell's own files and the manifest share the package folder with the listed files.
const reserved = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return name === "manifest.json" || name.startsWith("postbell-");
};

function fromV2(m: ManifestV2): ManifestResult {
  const works = new Map<string, Work>();
  for (const [i, w] of (m.works ?? []).entries()) {
    if (works.has(w.id)) return shape(`works[${i}].id`, "unique");
    works.set(w.id, w);
  }

  const files = new Map<string, ContentFile>();
  const paths = new Set<string>();
  for (const [i, f] of m.files.entries()) {
    const at = `files[${i}]`;
    // The schema keeps paths ASCII, so lower case is a path with letter case ignored.
    const path = f.path.toLowerCase();
    const { work: workId, ...file } = f;
    const work = workId === undefined ? undefined : works.get(workId);
    if (files.has(f.id)) return shape(`${at}.id`, "unique");
    if (paths.has(path)) return shape(`${at}.path`, "unique");
    if (workId !== undefined && !work) return shape(`${at}.work`, "reference");
    if (f.role === "work" && !work) return shape(`${at}.work`, "required");
    if (f.kind === "video" && f.durationSec === undefined) return shape(`${at}.durationSec`, "required");
    if (f.kind !== "image" && f.alt !== undefined) return shape(`${at}.alt`, "not-allowed");
    if (f.kind !== "video" && f.durationSec !== undefined) return shape(`${at}.durationSec`, "not-allowed");
    if (f.role === "thumbnail" && f.kind !== "image") return shape(`${at}.role`, "not-allowed");
    if (reserved(f.path)) return shape(`${at}.path`, "not-allowed");
    paths.add(path);
    files.set(f.id, work ? { ...file, work } : file);
  }

  const platforms = new Set<EntryPlatform>();
  const entries: PlatformEntry[] = [];
  for (const [i, e] of m.entries.entries()) {
    const at = `entries[${i}]`;
    if (platforms.has(e.platform)) return shape(`${at}.platform`, "unique");
    const titled = TITLED.has(e.platform);
    if (titled && e.title === undefined) return shape(`${at}.title`, "required");
    if (!titled && e.title !== undefined) return shape(`${at}.title`, "not-allowed");
    if (!takesReplies(e.platform) && e.replies !== undefined) return shape(`${at}.replies`, "not-allowed");

    // A thumbnail is a video's cover: one per entry, beside a video, never in a reply.
    const hasVideo = e.files.some((id) => files.get(id)?.kind === "video");
    const used = new Set<string>();
    let thumbnail = false;
    const take = (ids: readonly string[], base: string, reply: boolean): ContentFile[] | ManifestResult => {
      const taken: ContentFile[] = [];
      for (const [j, id] of ids.entries()) {
        const p = `${base}[${j}]`;
        const f = files.get(id);
        if (!f) return shape(p, "reference");
        const isThumbnail = f.role === "thumbnail";
        if (used.has(id) || (isThumbnail && !reply && thumbnail)) return shape(p, "unique");
        if (isThumbnail && (reply || !hasVideo)) return shape(p, "not-allowed");
        thumbnail ||= isThumbnail;
        used.add(id);
        taken.push(f);
      }
      return taken;
    };

    const own = take(e.files, `${at}.files`, false);
    if (!Array.isArray(own)) return own;
    const [first, ...rest] = own;
    // The schema's minItems, repeated so that the type knows the list is not empty.
    if (!first) return shape(`${at}.files`, "minItems");
    const replies: Reply[] = [];
    for (const [k, r] of (e.replies ?? []).entries()) {
      const taken = take(r.files ?? [], `${at}.replies[${k}].files`, true);
      if (!Array.isArray(taken)) return taken;
      replies.push({ text: r.text, files: taken });
    }
    platforms.add(e.platform);
    entries.push({
      platform: e.platform,
      files: [first, ...rest],
      ...(e.title === undefined ? {} : { title: e.title }),
      text: e.text,
      aiLabel: e.aiLabel,
      replies,
    });
  }

  return {
    ok: true,
    approval: { by: "decision" },
    content: {
      id: m.id,
      brand: m.brand,
      date: m.date,
      title: m.title,
      language: m.language,
      rights: m.rights,
      risk: m.risk ?? null,
      works: m.works ?? [],
      files: [...files.values()],
      entries,
      sources: m.sources,
      aiUsage: m.aiUsage,
    },
  };
}
