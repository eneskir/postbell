import { decide, DECISION_FILE, serializeDecision, undo, type ActionResult, type Decision, type Fingerprint, type Moment, type Note } from "../../core/decision.ts";
import type { Rights } from "../../core/manifest.ts";
import type { PackageDir } from "../../core/packages.ts";
import { DEFAULT_LOOK, lookOf } from "../../core/page-look.ts";
import { serializePages, type PageCheck, type PostPage } from "../../core/pages.ts";
import { sha256Hex } from "../../core/sha256.ts";

type State = "approved" | "pending" | "revision" | "held";
type Spec = readonly [date: string, title: string, rights: Rights, state: State, risk?: true];

// The rows of the Figma frame `approval/V1 · week`: four weeks from 9 November, seven packages each.
const WEEKS: readonly Spec[] = [
  ["2026-11-09", "A face under the varnish", "public-domain", "approved"],
  ["2026-11-10", "The unfinished hand", "public-domain", "approved"],
  ["2026-11-11", "The dog that should not be there", "public-domain", "approved"],
  ["2026-11-11", "The self-portrait hidden in the mirror", "public-domain", "approved"],
  ["2026-11-11", "A storm painted from memory", "recent", "approved", true],
  ["2026-11-12", "The painter who signed twice", "public-domain", "approved"],
  ["2026-11-13", "A blue that cost more than gold", "public-domain", "approved"],
  ["2026-11-16", "The saint with three left feet", "public-domain", "approved"],
  ["2026-11-17", "A ceiling painted lying down", "public-domain", "approved"],
  ["2026-11-18", "The poster that was banned twice", "recent", "revision", true],
  ["2026-11-19", "Gold leaf over a mistake", "public-domain", "approved"],
  ["2026-11-20", "The model who never sat", "recent", "pending", true],
  ["2026-11-21", "A map of a city that never existed", "public-domain", "held"],
  ["2026-11-22", "The color that faded first", "public-domain", "pending"],
  ["2026-11-23", "The window bricked up later", "public-domain", "pending"],
  ["2026-11-24", "Three versions of one portrait", "public-domain", "pending"],
  ["2026-11-25", "Sketches from the night shift", "own", "pending"],
  ["2026-11-26", "The poster nobody could read", "recent", "pending", true],
  ["2026-11-27", "A winter garden with no snow", "public-domain", "pending"],
  ["2026-11-28", "The frame that outlived its painting", "public-domain", "pending"],
  ["2026-11-29", "Ink that turned brown", "public-domain", "pending"],
  ["2026-11-30", "The bridge seen from a boat", "public-domain", "pending"],
  ["2026-12-01", "A letter hidden in the canvas", "public-domain", "pending"],
  ["2026-12-02", "Blue before it had a name", "public-domain", "pending"],
  ["2026-12-03", "The painter's cat, in every room", "public-domain", "pending"],
  ["2026-12-04", "A portrait cut in half", "recent", "pending", true],
  ["2026-12-05", "The last commission", "public-domain", "pending"],
  ["2026-12-06", "Shadows that point the wrong way", "public-domain", "pending"],
];

const MODIFIED_MS = Date.UTC(2026, 10, 8, 9);
const IMAGE = "image.png";
const IMAGE_SIZE = 1000;
const DECIDED_AT = "2026-11-08T10:00:00+03:00" as Moment;

// A full content for the card frames: works with credits, an X post and replies, Instagram pages, alt texts.
// The structure and text lengths of the Figma frames' two contents; the texts are the sample's own.
type CardSpec = {
  readonly title: string;
  readonly rights: Rights;
  readonly risk?: string;
  readonly works: readonly (readonly [title: string, year: string, source: string])[];
  // The X post carries the first `inPost` works, the reply the rest.
  readonly inPost: number;
  readonly post: string;
  readonly reply: string;
  readonly caption: string;
  // The cover's alt text; null for none.
  readonly cover: string | null;
  // Threads, a Facebook Page and Bluesky as well: the hashtag Threads' first post adds, and the thread's last post.
  readonly five?: { readonly tag: string; readonly notes: string };
  // A page drawn square among the 3:4 ones.
  readonly square?: string;
};
const MAKER = "Firstname Lastname";
const COLLAGES: CardSpec = {
  title: "Paper collages from one city",
  rights: "public-domain",
  works: [
    ["Ticket Study No. 4", "1922", "Sample Collage Museum, via Sample Commons"],
    ["Study No. 59. Continental", "1926", "Sample Commons"],
    ["Untitled (Collage with Train Ticket)", "1927", "Sample Commons"],
  ],
  inPost: 3,
  post: "Firstname Lastname, one city, 1922-1927. Small collages of tickets he kept for years.\n#firstname #collage #paper #dadaism",
  reply:
    "All three by Firstname Lastname.\n1. Ticket Study No. 4, 1922. Sample Collage Museum, via Sample Commons\n2. Study No. 59. Continental, 1926. Sample Commons\n3. Untitled (Collage with Train Ticket), 1927. Commons",
  caption:
    "Firstname Lastname, one city, 1922-1927. Small collages of tickets he kept for years.\n1. Firstname Lastname, Ticket Study No. 4, 1922. Sample Collage Museum, via Sample Commons\n2. Firstname Lastname, Study No. 59. Continental, 1926. Sample Commons\n3. Firstname Lastname, Untitled (Collage with Train Ticket), 1927. Sample Commons\nNotes from:\n1. Sample Collage Museum, Sample City\n2. Catalogue no. 1370, via a sample auction record, and Sample Papers no. 14, Collage: Type and Typography\n3. Catalogue no. 1515, via a sample auction record\n#firstname #collage #paper #dadaism #arthistory",
  cover: "Firstname Lastname, one city, 1922-1927. Small collages of tickets he kept for years, sample.",
};
const POSTERS: CardSpec = {
  title: "Posters from two cities, 1949-1972",
  rights: "recent",
  works: [
    ["Jazz", "c. 1950", "Sample Museum"],
    ["Physics of Everyday Life", "1949-51", "Sample Museum"],
    ["Household Goods", "c. 1951", "Sample Museum"],
    ["Games 1972, swimming", "1972", "Sample Museum"],
    ["Games 1972, fencing", "1972", "Sample Museum"],
  ],
  inPost: 4,
  post: "Firstname Lastname, two cities, 1949-1972. Evening-class posters, then the Games.\n#firstname #games1972 #posterdesign #graphicdesign",
  reply:
    "All five by Firstname Lastname.\n1. Jazz, c. 1950\n2. Physics of Everyday Life, 1949-51\n3. Household Goods, c. 1951\n4. Games 1972, swimming, 1972\n5. Games 1972, fencing, 1972\nSource: Sample Museum (@samplemuseum).",
  caption:
    "Firstname Lastname, two cities, 1949-1972. Evening-class posters, then the Games.\n1. Firstname Lastname, Jazz, c. 1950. Sample\n2. Firstname Lastname, Physics of Everyday Life, 1949-51. Sample\n3. Firstname Lastname, Household Goods, c. 1951. Sample\n4. Firstname Lastname, Games 1972, swimming, 1972. Sample\n5. Firstname Lastname, Games 1972, fencing, 1972. Sample\nNotes from:\n1. Sample Archive\n2. Sample Archive\n3. Sample Archive\n4. Sample Magazine, 2021\n5. Firstname Lastname, quoted in Sample Magazine, 2021\n#firstname #games1972 #posterdesign #graphicdesign #designhistory",
  cover: "Firstname Lastname, two cities, 1949-1972. Evening-class posters, then the Games, sample.",
};
const RISK_NOTE = "2. ve 3. görsel müzayede kayıtlarından alınmış. Bu iki görselin notları da o kayıtlardaki eser tanımından.";

// `?packages=card`, `card-risk`, `card-carousel`: the Figma card frames' content in place of one pending row;
// `card-history`: the collages approved with the history of the frame `approval/V1 · decision · history`;
// `card-changed`, `card-changed-revision`: approved, or «Değişsin», then the X post and the second work's picture changed;
// `card-fewer`: the collages without the cover's alt text, for a note on it that the card no longer shows.
// `card-five`: the posters on five platforms, as in the frames `approval/V1 · card-threads`, `· card-facebook` and `· card-bluesky`.
// `card-over`, `card-credit-missing`, `card-ratio`: the frames `approval/V1 · card · over`, `· credit-missing`, `· ratio`.
// `share-five`: the posters approved for today, as in the share frames `today/V2 · carousel-x`, `· threads`, `· facebook`.
export type CardScene =
  | "card"
  | "card-risk"
  | "card-carousel"
  | "card-five"
  | "card-over"
  | "card-credit-missing"
  | "card-ratio"
  | "card-history"
  | "card-changed"
  | "card-changed-revision"
  | "card-fewer"
  | "share-five";
const FIVE: CardSpec = {
  ...POSTERS,
  five: { tag: "#designhistory", notes: "Notes from:\n1. Sample Archive\n2. Sample Archive\n3. Sample Archive\n4. Sample Magazine, 2021\n5. Firstname Lastname, quoted in Sample Magazine, 2021" },
};
const CARD_ROWS: Readonly<Record<CardScene, readonly [date: string, spec: CardSpec]>> = {
  card: ["2026-11-22", COLLAGES],
  "card-risk": ["2026-11-22", { ...COLLAGES, risk: RISK_NOTE }],
  "card-carousel": ["2026-11-20", POSTERS],
  "card-five": ["2026-11-20", FIVE],
  "share-five": ["2026-11-12", FIVE],
  "card-over": ["2026-11-22", { ...COLLAGES, reply: `${COLLAGES.reply}\nAll three are in the public domain and free to share. Each source links to the image's own page.` }],
  "card-credit-missing": ["2026-11-22", { ...COLLAGES, works: COLLAGES.works.map(([title, year, source], i) => [title, year, i === 2 ? "" : source] as const) }],
  "card-ratio": ["2026-11-22", { ...COLLAGES, square: "note-2" }],
  "card-history": ["2026-11-22", COLLAGES],
  "card-changed": ["2026-11-22", COLLAGES],
  "card-changed-revision": ["2026-11-22", COLLAGES],
  "card-fewer": ["2026-11-22", { ...COLLAGES, cover: null }],
};

export const isCardScene = (s: string | null): s is CardScene => s !== null && Object.hasOwn(CARD_ROWS, s);

// The collages as decided on: the X post said «saved», and the second work's picture had other bytes, so the fake
// shell hashes it again.
function changedDecision(id: string, base: object, files: readonly { path: string; size: number; modifiedMs: number }[], state: "approved" | "revision"): string {
  const earlier = JSON.stringify(cardManifest(base, { ...COLLAGES, post: COLLAGES.post.replace("kept", "saved") }));
  const fingerprint: Fingerprint = {
    manifest: sha256Hex(earlier),
    files: files
      .filter((f) => f.path !== "manifest.json")
      .map((f) => (f.path === "work-2.png" ? { ...f, modifiedMs: f.modifiedMs - 1, sha256: sha256Hex("earlier picture") } : { ...f, sha256: sha256Hex(f.path) }))
      .sort((a, b) => (a.path < b.path ? -1 : 1)),
  };
  const decision: Decision = { state, notes: [], fingerprint, manifestText: earlier };
  return serializeDecision({ packageId: id, history: [{ ...decision, at: "2026-11-10T21:30:00+03:00" as Moment, undo: false }], skipped: [], day: null });
}

// Approved as it is now: the fingerprint matches the scan by size and time, so nothing is hashed.
function approvedDecision(id: string, manifest: string, files: readonly { path: string; size: number; modifiedMs: number }[]): string {
  const fingerprint: Fingerprint = { manifest: sha256Hex(manifest), files: files.filter((f) => f.path !== "manifest.json").map((f) => ({ ...f, sha256: sha256Hex(f.path) })).sort((a, b) => (a.path < b.path ? -1 : 1)) };
  const r = decide(null, id, { state: "approved", notes: [], fingerprint, manifestText: manifest }, "2026-11-11T21:30:00+03:00" as Moment);
  if (!r.ok) throw new Error(`fake approval: ${r.reason}`);
  return serializeDecision(r.file);
}

// Approved, undone, «Değişsin» with two notes on an earlier manifest, then approved on today's at 14:20.
function historyDecision(id: string, manifest: string, files: readonly { path: string; size: number; modifiedMs: number }[]): string {
  const now: Fingerprint = { manifest: sha256Hex(manifest), files: files.filter((f) => f.path !== "manifest.json").map((f) => ({ ...f, sha256: sha256Hex(f.path) })).sort((a, b) => (a.path < b.path ? -1 : 1)) };
  const earlier = `${manifest} `;
  const before: Fingerprint = { ...now, manifest: sha256Hex(earlier) };
  const notes: readonly Note[] = [
    { text: "Kırpma sağ kenardaki bileti kesiyor.", target: { kind: "file", file: "work-2" } },
    { text: "Kaynaklar ayrı satırda olsun.", target: { kind: "reply", platform: "x", reply: 0 } },
  ];
  const ok = (r: ActionResult) => {
    if (!r.ok) throw new Error(`fake history: ${r.reason}`);
    return r.file;
  };
  let f = ok(decide(null, id, { state: "approved", notes: [], fingerprint: before, manifestText: earlier }, "2026-11-05T21:30:00+03:00" as Moment));
  f = ok(undo(f, "2026-11-05T21:38:00+03:00" as Moment, before));
  f = ok(decide(f, id, { state: "revision", notes, fingerprint: before, manifestText: earlier }, "2026-11-05T21:40:00+03:00" as Moment));
  f = ok(decide(f, id, { state: "approved", notes: [], fingerprint: now, manifestText: manifest }, "2026-11-12T14:20:00+03:00" as Moment));
  return serializeDecision(f);
}

const PAGE = { kind: "image", width: 1080, height: 1440 } as const;
function cardManifest(base: object, s: CardSpec) {
  const works = s.works.map(([title, year, source], i) => ({ id: `work-${i + 1}`, maker: MAKER, title, year, ...(source === "" ? {} : { source }) }));
  const workFiles = works.map((w, i) => ({ ...PAGE, id: `work-${i + 1}`, role: "work", path: `work-${i + 1}.png`, alt: `${w.title}. ${MAKER}, ${w.year}.`, work: w.id }));
  const notes = works.map((w, i) => ({ ...PAGE, id: `note-${i + 1}`, role: "note", path: `note-${i + 1}.png`, work: w.id, ...(s.square === `note-${i + 1}` ? { height: PAGE.width } : {}) }));
  const ids = (fs: readonly { id: string }[]) => fs.map((f) => f.id);
  return {
    ...base,
    title: s.title,
    rights: s.rights,
    ...(s.risk ? { risk: s.risk } : {}),
    works,
    files: [{ ...PAGE, id: "cover", role: "cover", path: "cover.png", ...(s.cover === null ? {} : { alt: s.cover }) }, ...workFiles, ...notes],
    entries: [
      { platform: "x", files: ids(workFiles.slice(0, s.inPost)), text: s.post, aiLabel: false, replies: [{ text: s.reply, ...(workFiles.length > s.inPost ? { files: ids(workFiles.slice(s.inPost)) } : {}) }] },
      { platform: "instagram-post", files: ["cover", ...ids(workFiles), ...ids(notes)], text: s.caption, aiLabel: false },
      ...(s.five
        ? [
            { platform: "threads", files: ["cover", ...ids(workFiles), ...ids(notes)], text: `${s.post} ${s.five.tag}`, aiLabel: false, replies: [{ text: s.caption.split("\n").slice(1, 1 + works.length).join("\n") }, { text: s.five.notes }] },
            { platform: "facebook", files: ["cover", ...ids(workFiles), ...ids(notes)], text: s.caption, aiLabel: false },
            {
              platform: "bluesky",
              files: ids(workFiles.slice(0, s.inPost)),
              text: s.post,
              aiLabel: false,
              replies: [{ text: s.reply, ...(workFiles.length > s.inPost ? { files: ids(workFiles.slice(s.inPost)) } : {}) }, { text: s.five.notes }],
            },
          ]
        : []),
    ],
  };
}

// `?packages=weeks`: version 2 packages whose image is not in the folder; a decided one matches its decision without hashing.
export function weekPackages(brand: string, scene: CardScene | null = null): PackageDir[] {
  const card = scene && CARD_ROWS[scene];
  return WEEKS.map(([date, title, rights, state, risk], i) => {
    const id = `${brand}-${date}-${String(i + 1).padStart(2, "0")}`;
    const base = { schemaVersion: 2, id, brand, date, language: "en", sources: [{ title: "Sample museum, collection page", url: "https://example.com/collection/1", license: "CC0-1.0" }], aiUsage: { voice: false, visuals: false, text: false } };
    const asCard = card && card[0] === date && (state === "pending" || scene === "share-five") ? cardManifest(base, card[1]) : null;
    const manifest = JSON.stringify(
      asCard ?? {
        ...base,
        title,
        rights,
        ...(risk ? { risk: "Eserin yılı kaynakta yaklaşık verilmiş." } : {}),
        files: [{ id: "image", kind: "image", role: "main", path: IMAGE, width: 1080, height: 1350, alt: title }],
        entries: [{ platform: "x", files: ["image"], text: title, aiLabel: false }],
      },
    );
    const paths = asCard ? asCard.files.map((f) => f.path) : [IMAGE];
    const files = [{ path: "manifest.json", size: manifest.length, modifiedMs: MODIFIED_MS }, ...paths.map((path) => ({ path, size: IMAGE_SIZE, modifiedMs: MODIFIED_MS }))];
    if (asCard && (scene === "card-history" || scene === "card-changed" || scene === "card-changed-revision")) {
      const text = scene === "card-history" ? historyDecision(id, manifest, files) : changedDecision(id, base, files, scene === "card-changed" ? "approved" : "revision");
      return { dir: id, manifest, files: [...files, { path: DECISION_FILE, size: text.length, modifiedMs: MODIFIED_MS }], decision: { kind: "text", text }, pages: null };
    }
    if (asCard && scene === "share-five") {
      const text = approvedDecision(id, manifest, files);
      return { dir: id, manifest, files: [...files, { path: DECISION_FILE, size: text.length, modifiedMs: MODIFIED_MS }], decision: { kind: "text", text }, pages: null };
    }
    if (state === "pending") return { dir: id, manifest, files, decision: { kind: "none" }, pages: null };
    const fingerprint = { manifest: sha256Hex(manifest), files: [{ path: IMAGE, sha256: sha256Hex(id), size: IMAGE_SIZE, modifiedMs: MODIFIED_MS }] };
    const decision: Decision = state === "held" ? { state, notes: [], fingerprint } : { state, notes: [], fingerprint, manifestText: manifest };
    const text = serializeDecision({ packageId: id, history: [{ ...decision, at: DECIDED_AT, undo: false }], skipped: [], day: null });
    return { dir: id, manifest, files: [...files, { path: DECISION_FILE, size: text.length, modifiedMs: MODIFIED_MS }], decision: { kind: "text", text }, pages: null };
  });
}

const SHAPES = { tall: [[1080, 1350]], reel: [[1080, 1920]], wide: [[1080, 566]], mixed: [[1080, 1350], [1080, 566], [1080, 1080], [1080, 1920]] } as const;
export type PageShape = keyof typeof SHAPES;
export const isPageShape = (s: string | null): s is PageShape => s !== null && Object.hasOwn(SHAPES, s);
const PAGE_TEXTS = ["Look under the bridge", "It has seven low arches. Boats have passed under them since the river was straightened.", "Trains run below the road, so close that the lamps shake.", "between the towers", "The bridge in its first winter.", "Next time, stop halfway and look down."];
// The sentence the text check draws attention to on page 3, and one page each with the other checks.
const PAGE_CHECKS: Readonly<Record<number, readonly PageCheck[]>> = { 3: [{ code: "soft", value: 1.6 }], 8: [{ code: "covered", value: 12 }, { code: "small-photo", value: 340 }], 9: [{ code: "cut", value: 12 }] };

// `?packages=pages`: one post of `count` images beside the four weeks; `drawn`: made from a pages file, as an AI app's.
export function pagesPackage(brand: string, count: number, shape: PageShape, drawn: boolean): PackageDir {
  const id = `${brand}-2026-11-20-pages`;
  const files = Array.from({ length: count }, (_, i) => {
    const sizes = SHAPES[shape];
    const [width, height] = sizes[i % sizes.length]!;
    return { id: `page-${i + 1}`, kind: "image", role: "main", path: `page-${i + 1}.jpg`, width, height } as const;
  });
  const ids = files.map((f) => f.id);
  const manifest = JSON.stringify({
    schemaVersion: 2, id, brand, date: "2026-11-20", language: "en", title: "Under the bridge", rights: "own", files,
    entries: [
      { platform: "x", files: ids, text: "What stands under the bridge?", aiLabel: false },
      { platform: "instagram-post", files: ids, text: "What stands under the bridge? Swipe to go down to the water.", aiLabel: false },
    ],
    sources: [{ title: "Sample museum, collection page", url: "https://example.com/collection/1", license: "CC0-1.0" }],
    aiUsage: { voice: false, visuals: false, text: true },
  });
  const kinds = ["cover", "photo", "text-photo", "number", "whole-photo", "text"] as const;
  const pages: PostPage[] = files.map((f, i) => {
    const [kind, text] = [kinds[i % kinds.length]!, PAGE_TEXTS[i % PAGE_TEXTS.length]!];
    const base = { file: f.path, checks: PAGE_CHECKS[i + 1] ?? [] };
    if (kind === "number") return { ...base, kind, number: "235 m", text };
    if (kind === "text") return { ...base, kind, text };
    return { ...base, kind, text, picture: "bridge" };
  });
  const set = { look: lookOf(DEFAULT_LOOK), pictures: [{ id: "bridge", path: "postbell-picture-0000000000000000.jpg", keep: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 }, credit: "Photo: Firstname Lastname, Sample Museum, CC0" }], pages };
  return {
    dir: `ai/${id}`,
    manifest,
    files: ["manifest.json", "postbell-ai.json", ...(drawn ? set.pictures.map((p) => p.path) : []), ...files.map((f) => f.path)].map((path) => ({ path, size: path.endsWith(".jpg") ? IMAGE_SIZE : manifest.length, modifiedMs: MODIFIED_MS })),
    decision: { kind: "none" },
    pages: drawn ? serializePages(set) : null,
  };
}
