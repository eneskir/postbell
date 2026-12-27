import { titledFormat, type Content, type ContentFile, type EntryPlatform, type Language, type Platform } from "./manifest.ts";
import { slug, uniqueId } from "./names.ts";
import { accountOn, networkOf, NETWORKS, postsText, type Account, type BrandId, type Network, type ShareRecord } from "./shares.ts";
import { addDays, dateOf, timeOf, type LocalDate, type LocalMs } from "./time.ts";

// Limits of `contracts/manifest-v2.schema.json`.
export const POST_TEXT_MAX = 5000;
export const POST_TITLE_MAX = 300;
export const POST_FILES_MAX = 20;
const TITLE_LINE = 80;

// The folder of the brand's folder that holds the posts written in Postbell, and the marker in each of them; `ai` holds the
// ones an AI app wrote (`src-tauri/src/mcp.rs`).
export const POSTS_DIR = "posts";
const MARKERS: Readonly<Record<string, string>> = { [POSTS_DIR]: "postbell-post.json", ai: "postbell-ai.json" };

// A package Postbell wrote, for the designer or an AI app: the only ones the designer edits or removes here. The pipeline
// that wrote any other would write it again.
export function writtenHere(dir: string, files: readonly { readonly path: string }[]): boolean {
  const [top, id, ...rest] = dir.split("/");
  const marker = top === undefined ? undefined : MARKERS[top];
  return marker !== undefined && id !== undefined && rest.length === 0 && files.some((f) => f.path === marker);
}

// Written by the designer in the post form, not by an AI app.
export const byDesigner = (dir: string): boolean => dir.startsWith(`${POSTS_DIR}/`);

const EXTENSIONS: Readonly<Record<string, ContentFile["kind"]>> = { png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", mp4: "video", m4v: "video", mov: "video", webm: "video" };
export const POST_FILE_TYPES = Object.keys(EXTENSIONS).map((e) => `.${e}`).join(",");

// Names Windows keeps for devices, which no file can have.
const DEVICES = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

// The id and the name in the post's folder of a file added as `name`; null for a kind no post takes. `taken` holds the
// ids of the post's files, the ones just taken out included, as a saved file is never written over.
export function fileNameOf(name: string, taken: ReadonlySet<string>): { readonly id: string; readonly path: string; readonly kind: ContentFile["kind"] } | null {
  const dot = name.lastIndexOf(".");
  const ext = name.slice(dot + 1).toLowerCase();
  const kind = dot < 0 ? undefined : EXTENSIONS[ext];
  if (!kind) return null;
  const base = slug(name.slice(0, dot), kind);
  const id = uniqueId(DEVICES.test(base) || base.startsWith("postbell") ? `${kind}-${base}`.slice(0, 36) : base, taken);
  return { id, path: `${id}.${ext}`, kind };
}

export type PostDraft = {
  // In posting order, the same for every account.
  readonly files: readonly ContentFile[];
  readonly text: string;
  // An account's own text; the others post `text`.
  readonly own: Readonly<Partial<Record<Network, string>>>;
  readonly networks: readonly Network[];
  // YouTube's title.
  readonly title: string;
  readonly language: Language;
  readonly date: LocalDate;
  // An AI made the picture or the video.
  readonly ai: boolean;
};

export const textOf = (d: PostDraft, n: Network): string => d.own[n] ?? d.text;

// How a post of these files goes out on a network, or what it lacks there. One video is a Reel on Instagram; Postbell
// shares YouTube's Shorts only, and TikTok's upload page takes videos only.
export type Fit = { readonly format: Platform } | { readonly needs: "media" | "video" };
export function fitOf(n: Network, files: readonly ContentFile[]): Fit {
  const video = files.some((f) => f.kind === "video");
  switch (n) {
    case "instagram":
      if (files.length === 0) return { needs: "media" };
      return { format: files.length === 1 && video ? "instagram-reels" : "instagram-post" };
    case "tiktok":
      return video ? { format: "tiktok" } : { needs: "video" };
    case "youtube":
      return video ? { format: "youtube-shorts" } : { needs: "video" };
    default: {
      return files.length > 0 || postsText(n) ? { format: n } : { needs: "media" };
    }
  }
}

// The files a format takes: a video platform posts the first video alone.
const filesFor = (p: Platform, files: readonly ContentFile[]): readonly ContentFile[] =>
  p === "tiktok" || p === "youtube-shorts" ? files.filter((f) => f.kind === "video").slice(0, 1) : files;

export type DraftProblem =
  | { readonly field: "networks"; readonly code: "none" }
  | { readonly field: "text"; readonly code: "empty" }
  | { readonly field: "text"; readonly code: "long"; readonly network: Network | null }
  | { readonly field: "title"; readonly code: "empty" };

// The networks a post of the brand in the language has an account on.
export const networksIn = (accounts: readonly Account[], brand: BrandId, language: Language): readonly Network[] => NETWORKS.filter((n) => accountOn(accounts, brand, n, language) !== null);

// The languages of the brand's accounts, the one with the most accounts first.
export function languagesOf(accounts: readonly Account[], brand: BrandId): readonly Language[] {
  const counts = new Map<Language, number>();
  for (const a of accounts) if (a.brand === brand) counts.set(a.language, (counts.get(a.language) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([l]) => l);
}

// A new post goes to every account of the brand's main language. Without a day given it takes today, or tomorrow once an
// account's time has passed, so no post starts out late.
export function newDraft(accounts: readonly Account[], brand: BrandId, day: LocalDate | null, now: LocalMs): PostDraft {
  const language = languagesOf(accounts, brand)[0] ?? "en";
  const networks = networksIn(accounts, brand, language);
  const times = networks.flatMap((n) => Object.values(accountOn(accounts, brand, n, language)?.times ?? {}));
  const today = dateOf(now);
  const passed = times.some((t) => t <= timeOf(now));
  return { files: [], text: "", own: {}, networks, title: "", language, date: day ?? (passed ? addDays(today, 1) : today), ai: false };
}

// The same post in another language: the accounts chosen that have it, or all of them when none does.
export function inLanguage(d: PostDraft, accounts: readonly Account[], brand: BrandId, language: Language): PostDraft {
  const open = networksIn(accounts, brand, language);
  const kept = d.networks.filter((n) => open.includes(n));
  return { ...d, language, networks: kept.length > 0 ? kept : open };
}

// Nothing in it that would be lost.
export const blank = (d: PostDraft): boolean => d.files.length === 0 && [d.text, d.title, ...Object.values(d.own)].every((t) => t.trim() === "");

// The file at `from` takes the place of the one at `to`.
export function moveFile(d: PostDraft, from: number, to: number): PostDraft {
  const file = d.files[from];
  if (!file || to < 0 || to >= d.files.length) return d;
  const files = d.files.filter((_, i) => i !== from);
  return { ...d, files: [...files.slice(0, to), file, ...files.slice(to)] };
}

// The networks chosen that the files fit; one that stops fitting stays chosen but posts nothing.
export const postingOn = (d: PostDraft): readonly Network[] => NETWORKS.filter((n) => d.networks.includes(n) && "format" in fitOf(n, d.files));

const tooLong = (t: string) => [...t].length > POST_TEXT_MAX;

export function draftProblems(d: PostDraft): DraftProblem[] {
  const out: DraftProblem[] = [];
  const on = postingOn(d);
  if (on.length === 0) out.push({ field: "networks", code: "none" });
  if (d.files.length === 0 && (on.length === 0 ? d.text.trim() === "" : on.some((n) => textOf(d, n).trim() === ""))) out.push({ field: "text", code: "empty" });
  if (tooLong(d.text) && on.some((n) => d.own[n] === undefined)) out.push({ field: "text", code: "long", network: null });
  for (const n of on) if (d.own[n] !== undefined && tooLong(d.own[n])) out.push({ field: "text", code: "long", network: n });
  if (on.includes("youtube") && d.title.trim() === "") out.push({ field: "title", code: "empty" });
  return out;
}

// The name lists show: the first line written, else the first file's own name.
export function titleOf(d: PostDraft, fileName: string | null, fallback: string): string {
  const line = [d.title, d.text, ...postingOn(d).map((n) => textOf(d, n))].flatMap((t) => t.split(/\r?\n/)).find((l) => l.trim() !== "");
  const name = fileName?.replace(/\.[^.]*$/, "");
  const chars = [...(line ?? name ?? "").trim().replace(/\s+/g, " ")];
  if (chars.length === 0) return fallback;
  if (chars.length <= TITLE_LINE) return chars.join("");
  const cut = chars.slice(0, TITLE_LINE - 1).join("");
  const word = cut.lastIndexOf(" ");
  return `${word > TITLE_LINE / 2 ? cut.slice(0, word) : cut}…`;
}

// The ids no new post of a brand may take: its posts' own, and those of posts shared before and gone since.
export const takenIds = (brand: BrandId, posts: readonly string[], records: readonly Pick<ShareRecord, "share">[]): Set<string> =>
  new Set([...posts, ...records.map((r) => r.share.split("/")).flatMap(([of, id]) => (of === brand && id ? [id] : []))]);

export const postIdOf = (d: PostDraft, title: string, taken: ReadonlySet<string>): string => uniqueId(`${d.date}-${slug(title, "post")}`, taken);

const entriesOf = (d: PostDraft) =>
  postingOn(d).flatMap((n) => {
    const fit = fitOf(n, d.files);
    if (!("format" in fit)) return [];
    const platform = fit.format;
    return [{ platform, files: filesFor(platform, d.files).map((f) => f.id), ...(titledFormat(platform) ? { title: d.title.trim() } : {}), text: textOf(d, n), aiLabel: d.ai }];
  });

const fileEntry = ({ work: _, ...f }: ContentFile) => f;

// The manifest of a new post.
export function manifestOf(d: PostDraft, post: { readonly id: string; readonly brand: string; readonly title: string }) {
  return {
    schemaVersion: 2,
    id: post.id,
    brand: post.brand,
    date: d.date,
    language: d.language,
    title: post.title,
    rights: "own",
    files: d.files.map(fileEntry),
    entries: entriesOf(d),
    sources: [],
    aiUsage: { voice: false, visuals: d.ai, text: false },
  };
}

// A post as the form shows it. When its platforms post different files, which the form cannot show, `filesShared` is off:
// the files stay as they are, and no account can be added.
export type EditedDraft = { readonly draft: PostDraft; readonly filesShared: boolean };

export function draftOf(c: Content, day: LocalDate): EditedDraft {
  const shared = c.entries.filter((e): e is typeof e & { platform: Platform } => e.platform !== "youtube");
  const longest = shared.reduce<readonly ContentFile[]>((a, e) => (e.files.length > a.length ? e.files : a), []);
  const same = shared.every((e) => {
    const expected = filesFor(e.platform, longest);
    return e.files.length === expected.length && e.files.every((f, i) => f.id === expected[i]?.id);
  });
  const networks = NETWORKS.filter((n) => shared.some((e) => networkOf(e.platform) === n));
  // Two formats of one network, a Reel and a post, are two entries that one account's text cannot stand for.
  const once = networks.length === c.entries.length;
  const counts = new Map<string, number>();
  for (const e of shared) counts.set(e.text, (counts.get(e.text) ?? 0) + 1);
  const text = [...counts].reduce<readonly [string, number]>((a, b) => (b[1] > a[1] ? b : a), ["", 0])[0];
  return {
    filesShared: same && once && c.files.length === longest.length,
    draft: {
      files: longest,
      text,
      own: Object.fromEntries(shared.filter((e) => e.text !== text).map((e) => [networkOf(e.platform), e.text])),
      networks,
      title: c.entries.find((e) => e.title !== undefined)?.title ?? "",
      language: c.language,
      date: day,
      ai: c.aiUsage.visuals,
    },
  };
}

// A name the form made follows the text; one the writer gave stays.
export const editedTitle = (c: Content, before: EditedDraft, d: PostDraft, fallback: string): string =>
  c.title === titleOf(before.draft, null, "") ? titleOf(d, null, fallback) : c.title;

// The draft of an unfinished form over the post as it is now, when only its images were drawn anew since the form opened;
// null when more changed. Both manifests are texts `parseManifest` accepted, `files` the files of the later one.
export function onNewFiles(d: PostDraft, was: string, now: string, files: readonly ContentFile[]): PostDraft | null {
  const rest = (manifest: string) => {
    const m = JSON.parse(manifest) as { readonly files: readonly Readonly<Record<string, unknown>>[] };
    return JSON.stringify({ ...m, files: m.files.map(({ path: _p, width: _w, height: _h, ...f }) => f) });
  };
  return rest(was) === rest(now) ? { ...d, files: d.files.map((f) => files.find((x) => x.id === f.id) ?? f) } : null;
}

type RawManifest = Readonly<Record<string, unknown>> & { readonly entries: readonly (Readonly<Record<string, unknown>> & { readonly platform: EntryPlatform; readonly text: string })[] };

// The manifest of an edited post. What the form does not show, such as a thread's replies, a file's work or the sources,
// stays as it was; `raw` is the manifest as read, which `parseManifest` accepted.
export function editedManifest(raw: unknown, before: EditedDraft, d: PostDraft, title: string) {
  const m = raw as RawManifest;
  const on = postingOn(d);
  if (!before.filesShared) {
    const entries = m.entries
      .filter((e) => e.platform === "youtube" || d.networks.includes(networkOf(e.platform)))
      .map((e) => {
        if (e.platform === "youtube") return e;
        const n = networkOf(e.platform);
        // An entry whose text the form did not change keeps its own, also where one network has two entries.
        const text = textOf(d, n) === textOf(before.draft, n) ? e.text : textOf(d, n);
        return { ...e, text, ...(titledFormat(e.platform) ? { title: d.title.trim() } : {}) };
      });
    return { ...m, title, entries };
  }
  const kept = new Map(m.entries.map((e) => [e.platform, e]));
  const files = m["files"] as readonly { readonly id: string }[];
  const entries = entriesOf({ ...d, networks: on }).map((e) => {
    const old = kept.get(e.platform);
    return old ? { ...old, ...e, aiLabel: d.ai === before.draft.ai ? old["aiLabel"] : d.ai } : e;
  });
  return {
    ...m,
    title,
    files: d.files.map((f) => files.find((x) => x.id === f.id) ?? fileEntry(f)),
    entries,
    aiUsage: { ...(m["aiUsage"] as object), visuals: d.ai },
  };
}
