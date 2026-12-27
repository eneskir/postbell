import { profileKey, type BrowserProfile, type FoundProfile } from "../../core/browsers.ts";
import { parseAppInfo } from "../../core/app-info.ts";
import { passphraseLongEnough } from "../../core/backup.ts";
import { BOARD_SAMPLE, sampleImageUrl } from "./fake-board.ts";
import type { Crop } from "../../core/crop.ts";
import { DECISION_FILE } from "../../core/decision.ts";
import type { Language } from "../../core/manifest.ts";
import type { FileStamp, PackageDir } from "../../core/packages.ts";
import { parseAlarmTarget, type AlarmPlan, type HandedFile, type Port, type PortErrorCode, type PortResult, type TrayTexts } from "../../core/port.ts";
import { sha256Hex } from "../../core/sha256.ts";
import type { Account, AccountDetails, AccountId, BrandId, Network, ShareId, Times } from "../../core/shares.ts";
import type { PostPrint } from "../../core/post-print.ts";
import type { BrandRules } from "../../core/brand-rules.ts";
import { emptyStore, serializeStore, STORE_VERSION, withRecord, type StoreFile } from "../../core/store.ts";
import type { LookChoice } from "../../core/page-look.ts";
import { at, DAY, dateOf, parseDate, parseTime, type LocalDate, type TimeOfDay } from "../../core/time.ts";
import { localNow } from "../clock.ts";
import { PAGE_SAMPLES } from "../page-samples.ts";
import { isCardScene, isPageShape, pagesPackage, weekPackages } from "./fake-weeks.ts";

const ROOT = "../../../../../contracts/fixtures/";
const manifests = import.meta.glob<string>("../../../../../contracts/fixtures/**/manifest.json", { query: "?raw", import: "default", eager: true });
const fileUrls = import.meta.glob<string>("../../../../../contracts/fixtures/**/*", { query: "?url", import: "default", eager: true });
const fileTexts = import.meta.glob<string>("../../../../../contracts/fixtures/**/*", { query: "?raw", import: "default", eager: true });
const files = Object.keys(fileUrls);
const fixturePath = (folder: string) => `${ROOT}${folder.replace(/^fixtures\//, "")}/`;
// Every fixture file has this modification time, so a second fingerprint hashes nothing.
const FIXTURE_MODIFIED_MS = Date.UTC(2026, 10, 10, 9);
// `?open=error`: Explorer and the browser fail to open.
const openScenario = () => new URLSearchParams(location.search).get("open");
const restored = new Set<string>();
// Decision files written in this session by package folder; the scan returns them. `setAside` keeps no broken copy here.
const decisions = new Map<string, { readonly text: string; readonly stamp: FileStamp }>();

function packagesOf(brandFolder: string): PackageDir[] {
  const prefix = fixturePath(brandFolder);
  return Object.entries(manifests)
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, text]): PackageDir => {
      const dir = path.slice(prefix.length, -"/manifest.json".length);
      const own = `${prefix}${dir}/`;
      const listed = files.filter((f) => f.startsWith(own)).map((f) => ({ path: f.slice(own.length), size: fileTexts[f]?.length ?? 0, modifiedMs: FIXTURE_MODIFIED_MS }));
      return { dir, manifest: text, files: listed, decision: { kind: "none" }, pages: null };
    });
}

// The decision file the scan lists for each package folder it returned, before this session wrote any.
const scannedStamps = new Map<string, FileStamp | null>();
// The files the last scan listed for each package folder; a week package's files have no fixture text.
const scannedFiles = new Map<string, ReadonlyMap<string, FileStamp>>();

// A package as the scan would list it after this session's decision writes.
function withWritten(folder: string, p: PackageDir): PackageDir {
  const own = `${fixturePath(folder)}${p.dir}/`;
  if (!scannedStamps.has(own)) scannedStamps.set(own, p.files.find((f) => f.path === DECISION_FILE) ?? null);
  scannedFiles.set(own, new Map(p.files.map((f) => [f.path, { size: f.size, modifiedMs: f.modifiedMs }])));
  const written = decisions.get(own);
  if (!written) return p;
  return { ...p, files: [...p.files.filter((f) => f.path !== DECISION_FILE), { path: DECISION_FILE, ...written.stamp }], decision: { kind: "text", text: written.text } };
}

// `?decision=`: busy (the fourth file hashed for a decision never answers), write-error (every decision write fails).
const decisionScenario = () => new URLSearchParams(location.search).get("decision");
let decisionHashes = 0;
// The fake store's saves so far: its `rev`.
let saves = 0;

const fixtureFolders = [...new Set(Object.keys(manifests).map((p) => `fixtures/${p.slice(ROOT.length).split("/")[0]}`))];

const T = (s: string) => parseTime(s) as TimeOfDay;
const account = (network: Network, times: Times, language: Language = "en", details: AccountDetails = {}): Account => ({
  id: `initech-${network}${language === "en" ? "" : `-${language}`}` as AccountId,
  brand: "initech" as BrandId,
  network,
  handle: language === "en" ? "@initech" : `@initech.${language}`,
  language,
  times,
  ...details,
});
// `?store=browser`: Initech's X account opens in a Brave profile, its Instagram account in one that is gone.
const FAKE_PROFILES: readonly FoundProfile[] = [
  { browser: "chrome", profile: "Default", name: "Firstname" },
  { browser: "brave", profile: "Default", name: "Initech" },
  { browser: "brave", profile: "Profile 1", name: "Globex" },
];
// `?snippets`: Initech has two snippets.
const FAKE_SNIPPETS = [
  { id: "signature", name: "Signature", text: "Drawn by hand in the studio. Prints at example.com", always: true },
  { id: "tags", name: "Hashtags", text: "#illustration #poster #printmaking", always: false },
];
// `?rules` (or `?rules=proposed|changed`): Initech has rules, with a change an AI app proposed or made.
const FAKE_RULES: BrandRules = { set: { about: "A letterpress studio that shows how its prints are made.", pictures: "Real photos in daylight: hands, ink and paper up close. No people looking at the camera.", sources: ["own", "web"], avoid: "Stock photos, slogans" } };
const fakeRules = new URLSearchParams(globalThis.location?.search).get("rules");
const FAKE_RULE_STATES: Readonly<Record<string, BrandRules>> = {
  proposed: { ...FAKE_RULES, proposed: { change: { pictures: "Real photos in daylight: hands, ink and paper up close. One color stands out in each.", writing: "Short and warm. Name the paper and the ink.", avoid: "" }, why: "You asked for shorter texts on three posts." } },
  changed: { ...FAKE_RULES, changed: { pictures: "Real photos", writing: "" } },
};
// `?look=gone-font|gone-logo`: Initech's look names a font or a logo file that is not there.
const FAKE_LOOKS: Readonly<Record<string, LookChoice>> = { "gone-font": { start: "poster", font: "No Such Font" }, "gone-logo": { start: "poster", logo: "postbell-logo.png" } };
const fakeLook = FAKE_LOOKS[new URLSearchParams(globalThis.location?.search).get("look") ?? ""];
let store: StoreFile = {
  ...emptyStore(),
  brands: [
    { id: "initech" as BrandId, name: "Initech", sticker: "camera", folder: "fixtures/initech", ...(new URLSearchParams(globalThis.location?.search).has("snippets") ? { snippets: FAKE_SNIPPETS } : {}), ...(fakeLook ? { pageLook: fakeLook } : {}), ...(fakeRules === null ? {} : { rules: FAKE_RULE_STATES[fakeRules] ?? FAKE_RULES }) },
    { id: "globex" as BrandId, name: "Globex", sticker: "night", folder: "fixtures/globex" },
  ],
  groups: [{ id: "musteri-a", name: "Müşteri A", open: true, brands: ["globex" as BrandId] }],
  accounts: [
    account("x", { x: T("09:00") }, "en", { email: "initech@example.com", twoStep: "app" }),
    account("instagram", { "instagram-reels": T("14:15") }, "en", {
      email: "initech@example.com",
      twoStep: "app",
      recoveryEmail: "kurtarma@example.com",
      note: "Creator hesabı; Threads buna bağlı",
    }),
    account("instagram", { "instagram-reels": T("14:45") }, "tr"),
    account("threads", { threads: T("17:00") }, "en", { email: "initech@example.com", twoStep: "app" }),
    { ...account("facebook", { facebook: T("17:30") }), name: "Initech" },
    { ...account("bluesky", { bluesky: T("18:00") }, "en", { email: "initech@example.com", twoStep: "app" }), handle: "@initech.bsky.social" },
    account("tiktok", { tiktok: T("18:30") }, "en", { email: "video@example.com", twoStep: "sms" }),
    account("youtube", { "youtube-shorts": T("19:00") }, "en", { email: "video@example.com", twoStep: "app" }),
    account("pinterest", { pinterest: T("20:00") }, "en", { email: "initech@example.com", twoStep: "none" }),
  ],
};

// Made-up passwords only; every fake account except Instagram (Türkçe), Threads and the Facebook Page has one, and Instagram has 8 backup codes.
const FAKE_PASSWORD = "ornek-sifre-123";
const vault = new Map<string, { readonly password: string | null; readonly codes: readonly string[] }>(
  ["initech-x", "initech-instagram", "initech-bluesky", "initech-tiktok", "initech-youtube", "initech-pinterest"].map((id) => [
    id,
    { password: FAKE_PASSWORD, codes: id === "initech-instagram" ? ["1111 2222", "3333 4444", "5555 6666", "7777 8888", "9999 0000", "1212 3434", "5656 7878", "9090 1212"] : [] },
  ]),
);
// The fake backup file: what `backup.save` wrote last, or one made from the starting entries.
type FakeEntry = { readonly password: string | null; readonly codes: readonly string[] };
const FAKE_PASSPHRASE = "ornek-parola-uzun";
let backupFile = { passphrase: FAKE_PASSPHRASE, entries: new Map<string, FakeEntry>(vault) };
let backupPicked = false;
// `?backup=cancel`: every backup dialog is cancelled; `?backup=write`: saving fails; `?backup=partial`: a restore fails
// and an entry could not go back.
const backupScenario = () => new URLSearchParams(location.search).get("backup");
const dataScenario = () => new URLSearchParams(location.search).get("data");
// `?vault=error`: the Credential Manager cannot be opened.
const vaultDown = (): { ok: false; error: { code: "vault-unavailable"; detail: string } } | null =>
  new URLSearchParams(location.search).get("vault") === "error" ? { ok: false, error: { code: "vault-unavailable", detail: "fake shell: ?vault=error" } } : null;

// The fixture with broken JSON stays as it is.
function withSevenTags(manifest: string): string {
  let m: { entries?: { platform: string; text: string }[] };
  try {
    m = JSON.parse(manifest);
  } catch {
    return manifest;
  }
  for (const e of m.entries ?? []) if (e.platform === "instagram-reels") e.text += " #arthistory #painting #mirror #portrait #museum #art #history";
  return JSON.stringify(m);
}

// `?store=repeat`: the X texts of a shared, a waiting and a pending package say nearly the same.
const REPEATED = "The painter hid a small dog in the lower left corner of this quiet room.";
function withRepeatedText(manifest: string): string {
  let m: { id?: string; entries?: { platform: string; text: string }[] };
  try {
    m = JSON.parse(manifest);
  } catch {
    return manifest;
  }
  for (const e of m.entries ?? []) if (e.platform === "x") e.text = m.id?.endsWith("green-sky") ? REPEATED.replace("small", "tiny") : /(hidden-dog|five-platforms)$/.test(m.id ?? "") ? REPEATED : e.text;
  return JSON.stringify(m);
}

// `?store=foreign`: the X texts name Globex's account and hold characters that do not show.
// `window.fakeRewrite`: an AI app writes the X texts anew, and draws pages 3 and 5 of `?packages=pages` anew, or with
// "files" makes them plain images; the next reading finds them.
const FOREIGN = "Drawn with @globex.studio\u200b\u200b in one \u202eafternoon\u202c.";
function withText(manifest: string, platform: string, change: (text: string) => string): string {
  let m: { entries?: { platform: string; text: string }[] };
  try {
    m = JSON.parse(manifest);
  } catch {
    return manifest;
  }
  for (const e of m.entries ?? []) if (e.platform === platform) e.text = change(e.text);
  return JSON.stringify(m);
}
async function scanBrand(folder: string): Promise<PortResult<readonly PackageDir[]>> {
  const r = await scanFixtures(folder);
  const foreign = new URLSearchParams(location.search).get("store") === "foreign";
  const how = (window as { fakeRewrite?: true | "files" }).fakeRewrite;
  const rewritten = how !== undefined;
  if (!r.ok || folder !== "fixtures/initech" || !(foreign || rewritten)) return r;
  const text = (t: string) => `${rewritten ? t.replace("kept", "never threw away") : t}${foreign ? `\n${FOREIGN}` : ""}`;
  // A page drawn anew is another file.
  const anew = (t: string) => (rewritten ? t.replace(/page-([35])[.]jpg/g, "page-0$1.jpg") : t);
  return {
    ok: true,
    value: r.value.map((p) => {
      const manifest = p.manifest && withText(p.manifest, "x", text);
      return p.pages ? { ...p, manifest: manifest && anew(manifest), pages: how === "files" ? null : anew(p.pages), files: p.files.map((f) => ({ ...f, path: anew(f.path) })) } : { ...p, manifest };
    }),
  };
}

// The package folders of a registered brand folder as the fixtures give them.
async function scanFixtures(folder: string): Promise<PortResult<readonly PackageDir[]>> {
  if (!store.brands.some((b) => b.folder === folder)) return { ok: false, error: { code: "folder-not-registered", detail: folder } };
  // `?packages=`: missing (folder missing), unreadable, empty, future (future days only), no-files (manifests only), wait (never resolves), mixed (only Globex missing),
  // over (Reels texts carry 7 hashtags, over Instagram's 5), weeks (Initech: four weeks of decided and pending packages, `fake-weeks.ts`),
  // a card scene of `fake-weeks.ts` (weeks with one full content for the card frames), pages (the weeks with a post of
  // `count` images, `shape` tall, reel, wide or mixed; drawn from a pages file unless `drawn=no`).
  const scenario = new URLSearchParams(location.search).get("packages");
  if (scenario === "wait") return new Promise(() => undefined);
  if (scenario === "weeks" && folder === "fixtures/initech") return { ok: true, value: weekPackages("initech") };
  if (isCardScene(scenario) && folder === "fixtures/initech") return { ok: true, value: weekPackages("initech", scenario) };
  if (scenario === "pages" && folder === "fixtures/initech") {
    const q = new URLSearchParams(location.search);
    const shape = q.get("shape");
    return { ok: true, value: [...weekPackages("initech"), pagesPackage("initech", Number(q.get("count") ?? 6), isPageShape(shape) ? shape : "tall", q.get("drawn") !== "no")] };
  }
  if (scenario === "over") return { ok: true, value: packagesOf(folder).map((p) => ({ ...p, manifest: p.manifest && withSevenTags(p.manifest) })) };
  if (new URLSearchParams(location.search).get("store") === "repeat") return { ok: true, value: packagesOf(folder).map((p) => ({ ...p, manifest: p.manifest && withRepeatedText(p.manifest) })) };
  if (scenario === "mixed" && folder === "fixtures/globex") return { ok: false, error: { code: "folder-missing", detail: `folder missing: ${folder}` } };
  if (scenario === "no-files") {
    const own = (p: PackageDir, f: string) => `${fixturePath(folder)}${p.dir}/${f}`;
    return { ok: true, value: packagesOf(folder).map((p) => ({ ...p, files: p.files.filter((f) => f.path === "manifest.json" || restored.has(own(p, f.path))) })) };
  }
  if (scenario === "missing") return { ok: false, error: { code: "folder-missing", detail: `folder missing: ${folder}` } };
  if (scenario === "unreadable") return { ok: false, error: { code: "folder-read", detail: "Access is denied. (os error 5)" } };
  if (scenario === "empty") return { ok: true, value: [] };
  if (scenario === "future") return { ok: true, value: packagesOf(folder).filter((p) => p.dir.slice(0, 10) > dateOf(localNow())) };
  return { ok: true, value: packagesOf(folder) };
}

// A stored file's name from a sum of its bytes: enough for a test.
function byteName(bytes: Uint8Array): string {
  let sum = bytes.length;
  for (let i = 0; i < bytes.length; i += 97) sum = (sum * 31 + bytes[i]!) % 0xffffffff;
  return sum.toString(16).padStart(16, "0").slice(-16);
}

// Crops in memory, in `window.postbellCrops`: the index by the page file's hash, an object URL per stored image, and
// the last one revealed.
type FakeCrops = { index: Map<string, Crop>; files: Record<string, string>; revealed: string | null };
function cropStore(): FakeCrops {
  const w = window as { postbellCrops?: FakeCrops };
  w.postbellCrops ??= { index: new Map(), files: {}, revealed: null };
  return w.postbellCrops;
}

// Posts written in this session, by `fixtures/<brand>/<dir>/`. `?post=`: fail (every write), full (no room for the files),
// changed (the post changed on disk), slow (each part takes a while). `window.fakeExport`: their images are saved anew in
// another program.
type FakePost = { folder: string; dir: string; manifest: string | null; pages: string | null; stamp: FileStamp; marker: string; files: Map<string, { parts: Uint8Array[]; size: number; url: string | null; done: boolean; modifiedMs: number }> };
const writtenPosts = new Map<string, FakePost>();
const writtenLogos = new Map<string, string>();
const removedPosts = new Set<string>();
const postScenario = () => new URLSearchParams(location.search).get("post");
const postRefused = (code: PortErrorCode) => ({ ok: false, error: { code, detail: `fake shell: ?post=${postScenario() ?? ""}` } }) as const;
const FILE_TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

// The scan with this session's posts: a new one is added, an edited or removed one replaces the fixture's.
function withPosts(folder: string, list: readonly PackageDir[]): readonly PackageDir[] {
  const own = (dir: string) => `${fixturePath(folder)}${dir}/`;
  const posts = [...writtenPosts.values()].filter((p) => p.folder === folder && p.manifest !== null);
  const kept = list
    .filter((p) => !removedPosts.has(own(p.dir)))
    .map((p) => {
      const edited = posts.find((x) => x.dir === p.dir);
      if (!edited) return p;
      const added = [...edited.files].filter(([, f]) => f.done).map(([path, f]) => ({ path, size: f.size, modifiedMs: f.modifiedMs }));
      return { ...p, manifest: edited.manifest, pages: edited.pages ?? p.pages, files: [...p.files.filter((f) => f.path !== "manifest.json" && !edited.files.has(f.path)), { path: "manifest.json", ...edited.stamp }, ...added] };
    });
  const added = posts
    .filter((p) => !list.some((x) => x.dir === p.dir) && !removedPosts.has(own(p.dir)))
    .map((p): PackageDir => ({
      dir: p.dir,
      manifest: p.manifest,
      files: [{ path: "manifest.json", ...p.stamp }, { path: p.marker, size: 2, modifiedMs: p.stamp.modifiedMs }, ...[...p.files].filter(([, f]) => f.done).map(([path, f]) => ({ path, size: f.size, modifiedMs: f.modifiedMs + ((window as { fakeExport?: true }).fakeExport ? 1000 : 0) }))],
      decision: { kind: "none" },
      pages: p.pages,
    }));
  return [...kept, ...added];
}

// A post's page of `?packages=pages` shows one of the look samples' photos.
function samplePage(path: string): string | null {
  const n = /-pages\/(?:page|postbell-picture)-0*(\d+)\.jpg$/.exec(path)?.[1];
  const photos = Object.values(PAGE_SAMPLES).flatMap((s) => Object.values(s.photos).map((p) => p.url));
  return n === undefined ? null : (photos[Number(n) % photos.length] ?? null);
}

type FakeBoards = Record<string, { text: string; rev: string }>;
function boards(): FakeBoards {
  const w = window as { postbellBoards?: FakeBoards };
  w.postbellBoards ??= new URLSearchParams(location.search).get("board") === "sample" ? { general: { text: BOARD_SAMPLE, rev: "sample" } } : {};
  return w.postbellBoards;
}

// The post at `dir` in this session, made from the fixture's when it is first edited.
function openPost(folder: string, dir: string): FakePost {
  const key = `${fixturePath(folder)}${dir}/`;
  const post = writtenPosts.get(key) ?? { folder, dir, manifest: null, pages: null, stamp: { size: 0, modifiedMs: 0 }, marker: "postbell-post.json", files: new Map() };
  writtenPosts.set(key, post);
  return post;
}
function writtenFile(folder: string, path: string): string | null {
  for (const p of writtenPosts.values()) if (p.folder === folder && path.startsWith(`${p.dir}/`)) return p.files.get(path.slice(p.dir.length + 1))?.url ?? null;
  return null;
}

export const fakePort: Port = {
  async appInfo() {
    // `?packaged`: a Store install, which offers «Tüm verileri sil».
    const packaged = new URLSearchParams(location.search).has("packaged");
  return parseAppInfo({ name: "Postbell", version: "0.0.0-fake", packaged, ...(packaged && { mcpPath: "D:\\Local Data\\Microsoft\\WindowsApps\\postbell.exe" }) });
  },
  async ready() {},
  async selfTest() {
    return { active: false, addRecord: false };
  },
  packages: {
    async read(folder) {
      const r = await scanBrand(folder);
      return r.ok ? { ok: true, value: withPosts(folder, r.value).map((p) => withWritten(folder, p)) } : r;
    },
    // The sha256 of the text Vite gives for the file, which for an image is not its bytes; a file with no fixture text
    // that the scan listed hashes its path, with the scanned size and time.
    async hash(folder, dir, paths) {
      if (!store.brands.some((b) => b.folder === folder)) return { ok: false, error: { code: "folder-not-registered", detail: folder } };
      if (decisionScenario() === "busy" && paths.length === 1 && ++decisionHashes > 3) return new Promise(() => undefined);
      const base = `${fixturePath(folder)}${dir ? `${dir}/` : ""}`;
      return {
        ok: true,
        value: paths.map((path) => {
          const text = fileTexts[`${base}${path}`];
          if (text !== undefined) return { path, sha256: sha256Hex(text), size: text.length, modifiedMs: FIXTURE_MODIFIED_MS };
          const listed = scannedFiles.get(base)?.get(path);
          return listed ? { path, sha256: sha256Hex(`${base}${path}`), ...listed } : { path, failure: "missing" };
        }),
      };
    },
  },
  decisions: {
    async write(folder, dir, { text, previous }) {
      const own = `${fixturePath(folder)}${dir}/`;
      if (!store.brands.some((b) => b.folder === folder) || !scannedStamps.has(own)) return { ok: false, error: { code: "folder-not-registered", detail: `${folder} ${dir}` } };
      if (decisionScenario() === "write-error") return { ok: false, error: { code: "decision-write", detail: "fake shell: ?decision=write-error" } };
      const onDisk = decisions.get(own)?.stamp ?? scannedStamps.get(own) ?? null;
      if (onDisk?.size !== previous?.size || onDisk?.modifiedMs !== previous?.modifiedMs) return { ok: false, error: { code: "decision-changed", detail: dir } };
      const stamp = { size: new TextEncoder().encode(text).byteLength, modifiedMs: Date.now() };
      decisions.set(own, { text, stamp });
      return { ok: true, value: stamp };
    },
  },
  posts: {
    async begin(folder, _brand, id) {
      if (postScenario() === "fail") return postRefused("post-read-only");
      const key = `${fixturePath(folder)}posts/${id}/`;
      if (writtenPosts.has(key)) return { ok: false, error: { code: "post-exists", detail: id } };
      removedPosts.delete(key);
      writtenPosts.set(key, { folder, dir: `posts/${id}`, manifest: null, pages: null, stamp: { size: 0, modifiedMs: 0 }, marker: "postbell-post.json", files: new Map() });
      return { ok: true, value: undefined };
    },
    async put({ folder, dir, name, offset, last }, bytes) {
      if (postScenario() === "slow") await new Promise((r) => setTimeout(r, 1500));
      if (postScenario() === "full") return postRefused("post-disk-full");
      const post = openPost(folder, dir);
      const file = offset === 0 ? { parts: [], size: 0, url: null, done: false, modifiedMs: 0 } : post.files.get(name);
      if (!file || file.size !== offset || file.done) return { ok: false, error: { code: "post-write", detail: name } };
      file.parts.push(bytes.slice());
      file.size += bytes.byteLength;
      if (last) {
        file.done = true;
        file.modifiedMs = Date.now();
        file.url = URL.createObjectURL(new Blob(file.parts as BlobPart[], { type: FILE_TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "" }));
      }
      post.files.set(name, file);
      return { ok: true, value: last ? { size: file.size, modifiedMs: file.modifiedMs } : null };
    },
    async save(folder, dir, manifest, previous, pages) {
      if (postScenario() === "changed" && previous) return postRefused("post-changed");
      const post = openPost(folder, dir);
      post.manifest = manifest;
      post.pages = pages ?? post.pages;
      // The shell gives a new post the brand's logo its pages carry.
      const logo = writtenLogos.get(folder);
      const name = pages === null || previous ? undefined : (JSON.parse(pages) as { look: { logo?: string } }).look.logo;
      if (name && logo) post.files.set(name, { parts: [], size: 1, url: logo, done: true, modifiedMs: Date.now() });
      post.stamp = { size: new TextEncoder().encode(manifest).byteLength, modifiedMs: Date.now() };
      return { ok: true, value: undefined };
    },
    async discard(folder, dir) {
      writtenPosts.delete(`${fixturePath(folder)}${dir}/`);
      return { ok: true, value: undefined };
    },
    async remove(folder, dir) {
      if (postScenario() === "fail") return postRefused("post-read-only");
      const key = `${fixturePath(folder)}${dir}/`;
      writtenPosts.delete(key);
      removedPosts.add(key);
      return { ok: true, value: undefined };
    },
  },
  logos: {
    async save(folder, extension, bytes) {
      if (postScenario() === "fail") return postRefused("post-read-only");
      writtenLogos.set(folder, URL.createObjectURL(new Blob([bytes.slice()], { type: FILE_TYPES[extension] ?? "" })));
      return { ok: true, value: `postbell-logo.${extension}` };
    },
  },
  fonts: {
    // The last one is not a font of any computer: the window leaves it out.
    list: async () => ({ ok: true, value: ["Arial", "Bahnschrift", "Consolas", "Franklin Gothic Medium", "Georgia", "Palatino Linotype", "Segoe UI", "Times New Roman", "No Such Font"] }),
  },
  files: {
    // A file not in the fixtures fails to load, as a file the real shell cannot read does.
    url: (folder, path) => (path.startsWith("postbell-logo.") ? writtenLogos.get(folder) : undefined) ?? writtenFile(folder, path) ?? fileUrls[`${fixturePath(folder)}${path}`] ?? samplePage(path) ?? "data:,",
    async reveal(folder, files) {
      if (openScenario() === "error") return { ok: false, error: { code: "open-failed", detail: "fake shell: ?open=error" } };
      if (openScenario() === "changed") return { ok: false, error: { code: "file-changed", detail: "fake shell: ?open=changed" } };
      const missing = files.find((f) => !(`${fixturePath(folder)}${f.path}` in fileUrls) && writtenFile(folder, f.path) === null);
      if (missing) return { ok: false, error: { code: "file-missing", detail: missing.path } };
      (window as { postbellRevealed?: readonly string[] }).postbellRevealed = files.map((f) => f.path);
      return { ok: true, value: undefined };
    },
    // The files last dragged or copied are kept in `window.postbellHanded`; `?open=error` refuses them.
    async drag(folder, files) {
      const r = await fakePort.files.copy(folder, files);
      return r.ok ? { ok: true, value: true } : r;
    },
    async copy(_folder, files) {
      if (openScenario() === "error") return { ok: false, error: { code: "shell-unavailable", detail: "fake shell: ?open=error" } };
      (window as { postbellHanded?: readonly HandedFile[] }).postbellHanded = files;
      return { ok: true, value: undefined };
    },
    // The files last shown are kept in `window.postbellRevealed`.
    // `?open=`: cancel, type (wrong file type), error (write fails); changed (Show file finds another file).
    async restore(folder, path) {
      const key = `${fixturePath(folder)}${path}`;
      const scenario = openScenario();
      if (scenario === "cancel") return { ok: true, value: "cancelled" };
      if (scenario === "type") return { ok: false, error: { code: "file-type", detail: path.slice(path.lastIndexOf(".")) } };
      if (scenario === "error") return { ok: false, error: { code: "file-write", detail: "fake shell: ?open=error" } };
      if (restored.has(key) || new URLSearchParams(location.search).get("packages") !== "no-files") return { ok: true, value: "present" };
      restored.add(key);
      return { ok: true, value: "copied" };
    },
  },
  // The last request is kept in `window.postbellOpened`. `?open=`: error (open fails), long (text too long for the URL).
  links: {
    async openSharePage(platform, text, { page, opensIn }) {
      (window as { postbellOpened?: { platform: string; text: string; page?: string; opensIn?: BrowserProfile } }).postbellOpened = { platform, text, page, opensIn };
      if (opensIn && !FAKE_PROFILES.some((p) => profileKey(p) === profileKey(opensIn))) return { ok: false, error: { code: "profile-missing", detail: profileKey(opensIn) } };
      if (openScenario() === "error") return { ok: false, error: { code: "open-failed", detail: "fake shell: ?open=error" } };
      return { ok: true, value: openScenario() === "long" ? "text-dropped" : "opened" };
    },
    profiles: async () => ({ ok: true, value: FAKE_PROFILES }),
    // The last post opened is kept in `window.postbellPost`.
    async openPost(platform, url) {
      (window as { postbellPost?: { platform: string; url: string } }).postbellPost = { platform, url };
      if (openScenario() === "error") return { ok: false, error: { code: "open-failed", detail: "fake shell: ?open=error" } };
      return { ok: true, value: undefined };
    },
  },
  // `?folder=`: cancel, error (dialog fails).
  dialogs: {
    async pickFolder() {
      const scenario = new URLSearchParams(location.search).get("folder");
      if (scenario === "cancel") return { ok: true, value: null };
      if (scenario === "error") return { ok: false, error: { code: "dialog-failed", detail: "fake shell: ?folder=error" } };
      return { ok: true, value: fixtureFolders.find((f) => !store.brands.some((b) => b.folder === f)) ?? "fixtures/bos-klasor" };
    },
  },
  window: {
    async minimize() {},
    async toggleMaximize() {},
    async close() {},
    async session() {},
  },
  // The last plan is kept in `window.postbellAlarms`; dispatch a `postbell-alarm-open` CustomEvent to simulate a click (`detail: null` is the grouped one).
  alarms: {
    async set(plan) {
      (window as { postbellAlarms?: AlarmPlan }).postbellAlarms = plan;
      return { ok: true, value: undefined };
    },
    onOpen(open) {
      const on = (e: Event) => open(parseAlarmTarget((e as CustomEvent<unknown>).detail));
      window.addEventListener("postbell-alarm-open", on);
      return () => window.removeEventListener("postbell-alarm-open", on);
    },
  },
  // The last call is kept in `window.postbellTray`.
  tray: {
    async set(texts, hideOnClose) {
      (window as { postbellTray?: { texts: TrayTexts; hideOnClose: boolean } }).postbellTray = { texts, hideOnClose };
      return { ok: true, value: undefined };
    },
  },
  // The last value is kept in `window.postbellAutostart`. `?autostart=fail`: the Run key cannot be written; `blocked`: a Store
  // package's startup task is turned off in Windows.
  autostart: {
    async set(on) {
      const mode = new URLSearchParams(location.search).get("autostart");
      if (mode === "fail") return { ok: false, error: { code: "autostart-failed", detail: "fake shell: ?autostart=fail" } };
      if (mode === "blocked" && on) return { ok: false, error: { code: "autostart-blocked", detail: "fake shell: ?autostart=blocked" } };
      (window as { postbellAutostart?: boolean }).postbellAutostart = on;
      return { ok: true, value: undefined };
    },
  },
  // The last saved file is kept in `window.postbellData`. The opened file is this store with «Gecikeni hatırlat» at 1 hour,
  // «Son açık sayfa» and «Bilgisayar açılınca başlat» on. `?data=`: cancel, fail (the file cannot be written or read),
  // bad (not a data file), newer (from a newer Postbell).
  // In memory, in `window.postbellBoards`; `?board=sample` starts the general board with ideas, so a test can also play an AI app by changing it.
  boards: {
    async read(board) {
      const t = boards()[board];
      return { ok: true, value: t ? { text: t.text, rev: t.rev } : { text: null, rev: null } };
    },
    async write(board, text, previous) {
      const all = boards();
      if ((all[board]?.rev ?? null) !== previous) return { ok: false, error: { code: "board-changed", detail: "fake shell: changed" } };
      const rev = String(Date.now()) + Math.random().toString(36).slice(2, 6);
      all[board] = { text, rev };
      return { ok: true, value: rev };
    },
    async remove(board) {
      delete boards()[board];
      return { ok: true, value: undefined };
    },
    // An object URL per image, kept in `window.postbellBoardImages`; a byte sum names it, enough for a test.
    async putImage(bytes) {
      const ext = bytes[0] === 0x89 ? "png" : bytes[0] === 0xff ? "jpg" : bytes[0] === 0x47 ? "gif" : bytes[0] === 0x52 ? "webp" : null;
      if (!ext) return { ok: false, error: { code: "board-image", detail: "fake shell: not an image" } };
      const blob = new Blob([bytes.slice()]);
      const bitmap = await createImageBitmap(blob).catch(() => null);
      if (!bitmap) return { ok: false, error: { code: "board-image", detail: "fake shell: unreadable image" } };
      const file = `${byteName(bytes)}.${ext}`;
      const w = window as { postbellBoardImages?: Record<string, string> };
      (w.postbellBoardImages ??= {})[file] = URL.createObjectURL(blob);
      return { ok: true, value: { file, width: bitmap.width, height: bitmap.height } };
    },
    imageUrl: (file) => (window as { postbellBoardImages?: Record<string, string> }).postbellBoardImages?.[file] ?? sampleImageUrl(file),
  },
  // Pages are hashed as `packages.hash` hashes them here. `?crop=fail`: saving fails; `?crop=changed`: the page changed.
  crops: {
    async find(folder, dir, paths) {
      const r = await fakePort.packages.hash(folder, dir, paths);
      if (!r.ok) return r;
      // A new object at each reading, as from the shell.
      return { ok: true, value: r.value.map((h) => ("sha256" in h ? structuredClone(cropStore().index.get(h.sha256) ?? null) : null)) };
    },
    async put({ folder, dir, path, stamp, x, y, w, h }, bytes) {
      const refused = (detail: string) => ({ ok: false, error: { code: "crop-image", detail: `fake shell: ${detail}` } }) as const;
      if (new URLSearchParams(location.search).get("crop") === "fail") return { ok: false, error: { code: "crop-write", detail: "fake shell: ?crop=fail" } };
      const ext = bytes[0] === 0x89 ? "png" : bytes[0] === 0xff ? "jpg" : null;
      if (!ext) return refused("not a PNG or JPEG");
      const blob = new Blob([bytes.slice()], { type: ext === "png" ? "image/png" : "image/jpeg" });
      const bitmap = await createImageBitmap(blob).catch(() => null);
      if (!bitmap || bitmap.width !== w || bitmap.height !== h) return refused("not the crop's size");
      const r = await fakePort.packages.hash(folder, dir, [path]);
      if (!r.ok) return r;
      const page = r.value[0];
      if (!page || !("sha256" in page)) return { ok: false, error: { code: "file-missing", detail: path } };
      const changed = new URLSearchParams(location.search).get("crop") === "changed" || page.size !== stamp?.size || page.modifiedMs !== stamp.modifiedMs;
      if (changed) return { ok: false, error: { code: "file-changed", detail: path } };
      const crop: Crop = { source: page.sha256, x, y, w, h, file: `${byteName(bytes)}.${ext}` };
      const store = cropStore();
      store.files[crop.file] ??= URL.createObjectURL(blob);
      store.index.set(page.sha256, crop);
      return { ok: true, value: crop };
    },
    async remove(source) {
      cropStore().index.delete(source);
      return { ok: true, value: undefined };
    },
    url: (file) => cropStore().files[file] ?? "data:,",
    async reveal(file) {
      if (openScenario() === "error") return { ok: false, error: { code: "open-failed", detail: "fake shell: ?open=error" } };
      if (!(file in cropStore().files)) return { ok: false, error: { code: "file-missing", detail: file } };
      cropStore().revealed = file;
      return { ok: true, value: undefined };
    },
  },
  data: {
    async save(name, text) {
      const scenario = dataScenario();
      if (scenario === "cancel") return { ok: true, value: null };
      if (scenario === "fail") return { ok: false, error: { code: "data-write", detail: "fake shell: ?data=fail" } };
      (window as { postbellData?: { name: string; text: string } }).postbellData = { name, text };
      return { ok: true, value: name };
    },
    async open() {
      const scenario = dataScenario();
      if (scenario === "cancel") return { ok: true, value: null };
      if (scenario === "fail") return { ok: false, error: { code: "data-read", detail: "fake shell: ?data=fail" } };
      if (scenario === "bad") return { ok: true, value: "{ not a data file" };
      if (scenario === "newer") return { ok: true, value: JSON.stringify({ version: 99 }) };
      return { ok: true, value: serializeStore({ ...store, settings: { ...store.settings, reminderInterval: 60, startScreen: "last", launchAtLogin: true } }) };
    },
    async keep() {
      (window as { postbellKept?: number }).postbellKept = ((window as { postbellKept?: number }).postbellKept ?? 0) + 1;
      return { ok: true, value: undefined };
    },
    // The real shell quits; the fake one only marks it in `window.postbellRemovedAll`.
    async removeAll() {
      (window as { postbellRemovedAll?: boolean }).postbellRemovedAll = true;
      return { ok: true, value: undefined };
    },
  },
  vault: {
    async status(accounts) {
      return vaultDown() ?? { ok: true, value: accounts.map((account) => ({ account, password: (vault.get(account)?.password ?? null) !== null, codes: vault.get(account)?.codes.length ?? 0 })) };
    },
    async write(account, { password, codes, replace }) {
      const down = vaultDown();
      if (down) return down;
      const old = replace ? { password: null, codes: [] } : (vault.get(account) ?? { password: null, codes: [] });
      const next = { password: password === null ? old.password : password || null, codes: codes ?? old.codes };
      if (next.password === null && next.codes.length === 0) vault.delete(account);
      else vault.set(account, next);
      return { ok: true, value: undefined };
    },
    async password(account) {
      const p = vault.get(account)?.password;
      return vaultDown() ?? (p ? { ok: true, value: p } : { ok: false, error: { code: "vault-not-found", detail: account } });
    },
    async copy(account) {
      return vaultDown() ?? (vault.get(account)?.password ? { ok: true, value: undefined } : { ok: false, error: { code: "vault-not-found", detail: account } });
    },
    async remove(account) {
      const down = vaultDown();
      if (down) return down;
      vault.delete(account);
      return { ok: true, value: undefined };
    },
  },
  backup: {
    async save(accounts, passphrase) {
      if (!passphraseLongEnough(passphrase)) return { ok: false, error: { code: "backup-passphrase-short", detail: "fake shell" } };
      const down = vaultDown();
      if (down) return down;
      if (backupScenario() === "cancel") return { ok: true, value: null };
      const entries = new Map(accounts.flatMap((a) => (vault.has(a.id) ? [[a.id, vault.get(a.id)!] as const] : [])));
      if (entries.size === 0) return { ok: false, error: { code: "backup-empty", detail: "fake shell" } };
      if (backupScenario() === "write") return { ok: false, error: { code: "backup-write", detail: "fake shell: ?backup=write" } };
      backupFile = { passphrase, entries };
      return { ok: true, value: { count: entries.size, created: Date.now() } };
    },
    async pick() {
      backupPicked = backupScenario() !== "cancel";
      return { ok: true, value: backupPicked ? "D:\\Yedek\\postbell-kasa-2026-11-12.age" : null };
    },
    async restore(passphrase, accounts) {
      if (!backupPicked) return { ok: false, error: { code: "backup-not-picked", detail: "fake shell" } };
      if (passphrase !== backupFile.passphrase) return { ok: false, error: { code: "backup-unreadable", detail: "fake shell" } };
      const down = vaultDown();
      if (down) return down;
      if (backupScenario() === "partial") return { ok: false, error: { code: "backup-partial", detail: "fake shell: ?backup=partial" } };
      const done = { changed: 0, added: 0, skipped: 0 };
      for (const [id, entry] of backupFile.entries) {
        if (!accounts.includes(id as AccountId)) done.skipped += 1;
        else {
          done[vault.has(id) ? "changed" : "added"] += 1;
          vault.set(id, entry);
        }
      }
      return { ok: true, value: done };
    },
  },
  store: {
    // `?store=`: missing (first run), corrupt, newer (newer version), wait (never resolves), groups (extra closed empty group), finished (done and skipped records),
    // backup (last backup on 3 Kasım and a new account since, as `accounts/V1 · backup-reminder` and `settings/V1 · default`),
    // threads (a Threads account with no password of its own, which signs in with Instagram), post-time (Instagram posts at 18:30, as in the share frames), no-times (no posting time anywhere), no-instagram (no Instagram account).
    async load() {
      const scenario = new URLSearchParams(location.search).get("store");
      if (scenario === "wait") return new Promise(() => undefined);
      if (scenario === "missing") store = emptyStore();
      if (scenario === "backup" && store.backup.last === undefined) store = { ...store, backup: { last: at(parseDate("2026-11-03") as LocalDate, T("10:00")), pending: "new-account" } };
      if (scenario === "threads" && !store.accounts.some((a) => a.network === "threads")) store = { ...store, accounts: [...store.accounts, account("threads", {})] };
      if (scenario === "no-instagram") store = { ...store, accounts: store.accounts.filter((a) => a.network !== "instagram") };
      if (scenario === "post-time")
        store = { ...store, accounts: store.accounts.map((a) => (a.id === "initech-instagram" ? { ...a, times: { ...a.times, "instagram-post": T("18:30") } } : a)) };
      if (scenario === "no-page") store = { ...store, accounts: store.accounts.filter((a) => a.network !== "facebook") };
      if (scenario === "no-times") store = { ...store, accounts: store.accounts.map((a) => ({ ...a, times: {} })) };
      if (scenario === "groups" && !store.groups.some((g) => g.id === "musteri-b"))
        store = { ...store, groups: [...store.groups, { id: "musteri-b", name: "Müşteri B", open: false, brands: [] }] };
      if ((scenario === "finished" || scenario === "history") && store.records.length === 0) {
        const day = parseDate("2026-11-12") as LocalDate;
        const id = (p: string) => `initech/initech-2026-11-12-hidden-dog/${p}` as ShareId;
        store = withRecord(store, { share: id("instagram-reels"), status: "done", at: at(day, T("09:05")), link: "https://www.instagram.com/reel/ABC123/" });
        store = withRecord(store, { share: id("tiktok"), status: "skipped", at: at(day, T("10:00")) });
      }
      if (scenario === "browser")
        store = { ...store, accounts: store.accounts.map((a) => (a.id === "initech-x" ? { ...a, opensIn: { browser: "brave", profile: "Default" } } : a.id === "initech-instagram" ? { ...a, opensIn: { browser: "brave", profile: "Profile 3" } } : a)) };
      if (scenario === "foreign" && !store.accounts.some((a) => a.brand === "globex"))
        store = { ...store, accounts: [...store.accounts, { ...account("instagram", {}), id: "globex-instagram" as AccountId, brand: "globex" as BrandId, handle: "@globex.studio" }] };
      // `repeat`: Green sky went out on X earlier and is marked «Don't repost»; two others' X texts say nearly the same.
      if (scenario === "repeat" && store.records.length === 0)
        store = withRecord(store, { share: "initech/initech-2026-11-13-green-sky/x" as ShareId, status: "done", at: at(parseDate("2026-11-04") as LocalDate, T("09:02")), noRepost: true });
      // `scheduled`: two posts given to their platforms and changed here since, one to another time and one in its text.
      if (scenario === "scheduled" && store.records.length === 0) {
        const old = (share: string, date: string, time: string) => ({ share: share as ShareId, status: "done" as const, at: at(parseDate("2026-11-11") as LocalDate, T("16:00")), planned: { kind: "at" as const, at: at(parseDate(date) as LocalDate, T(time)) }, scheduled: "0000000000000000" as PostPrint });
        store = withRecord(store, old("initech/initech-2026-11-12-hidden-dog/tiktok", "2026-11-12", "21:00"));
        store = withRecord(store, old("initech/initech-2026-11-13-green-sky/x", "2026-11-13", "09:00"));
      }
      // `many`: 5,000 records of old contents over 100 days, for the history timing.
      if (scenario === "many" && store.records.length === 0) {
        const platforms = ["x", "instagram-reels", "tiktok", "youtube-shorts", "pinterest"];
        const first = at(parseDate("2026-08-04") as LocalDate, T("09:00"));
        const records = Array.from({ length: 5000 }, (_, i) => ({
          share: `initech/initech-old-${Math.floor(i / 5)}/${platforms[i % 5]}` as ShareId,
          status: i % 7 ? ("done" as const) : ("skipped" as const),
          at: (first + Math.floor(i / 50) * DAY) as typeof first,
        }));
        store = { ...store, records };
      }
      // `history`: also records of earlier days whose packages are no longer in the folders, and one of Globex.
      if (scenario === "history" && store.records.length === 2) {
        const rec = (share: string, status: "done" | "skipped", date: string, time: string) => ({ share: share as ShareId, status, at: at(parseDate(date) as LocalDate, T(time)) });
        for (const r of [
          rec("globex/globex-2026-11-12-gizli-kopek/x", "done", "2026-11-12", "09:20"),
          rec("initech/initech-2026-11-11-old-letter/x", "done", "2026-11-11", "09:02"),
          rec("initech/initech-2026-11-11-old-letter/tiktok", "done", "2026-11-11", "18:41"),
          rec("initech/initech-2026-11-11-old-letter/pinterest", "skipped", "2026-11-11", "20:10"),
          rec("initech/initech-2026-11-09-first-light/x", "done", "2026-11-09", "09:00"),
        ])
          store = withRecord(store, r);
      }
      const text = scenario === "missing" ? null : scenario === "corrupt" ? "{bozuk" : scenario === "newer" ? JSON.stringify({ version: STORE_VERSION + 1 }) : serializeStore(store);
      return { ok: true, value: { path: "bellek (sahte kabuk)", text, rev: text === null ? null : String(saves) } };
    },
    async stamp() {
      return { ok: true, value: String(saves) };
    },
    // No AI app writes the fake shell's store, so a save never finds it changed.
    async save(next) {
      store = next;
      saves++;
      return { ok: true, value: String(saves) };
    },
    async backup() {
      return { ok: false, error: { code: "store-backup", detail: "no files in the fake shell" } };
    },
  },
};
