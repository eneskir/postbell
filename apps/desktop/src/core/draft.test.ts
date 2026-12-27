import assert from "node:assert/strict";
import { test } from "node:test";
import { blank, draftOf, draftProblems, editedManifest, editedTitle, fileNameOf, fitOf, inLanguage, languagesOf, manifestOf, moveFile, newDraft, onNewFiles, postIdOf, postingOn, takenIds, titleOf, writtenHere, type PostDraft } from "./draft.ts";
import { parseManifest, type Content, type ContentFile } from "./manifest.ts";
import { NETWORKS, type Account, type AccountId, type BrandId, type Network, type ShareId, type Times } from "./shares.ts";
import { parseLocal, type LocalDate, type TimeOfDay } from "./time.ts";

const day = "2026-11-12" as LocalDate;
const image = (id: string): ContentFile => ({ id, kind: "image", role: "main", path: `${id}.png`, width: 1080, height: 1350 });
const video: ContentFile = { id: "clip", kind: "video", role: "main", path: "clip.mp4", width: 1080, height: 1920, durationSec: 12.5 };
const draft = (d: Partial<PostDraft> = {}): PostDraft => ({ files: [], text: "Hello", own: {}, networks: NETWORKS, title: "", language: "en", date: day, ai: false, ...d });
const parsed = (raw: unknown): Content => {
  const r = parseManifest(JSON.parse(JSON.stringify(raw)));
  assert.ok(r.ok, JSON.stringify(r));
  return r.content;
};
const platforms = (d: PostDraft) => parsed(manifestOf(d, { id: "a", brand: "initech", title: "A" })).entries.map((e) => e.platform);

test("the files decide the format: text alone, a picture, one video, a carousel", () => {
  assert.deepEqual(platforms(draft()), ["x", "threads", "facebook", "bluesky"]);
  assert.deepEqual(platforms(draft({ files: [image("a")] })), ["x", "instagram-post", "threads", "facebook", "bluesky", "pinterest"]);
  assert.deepEqual(platforms(draft({ files: [video], title: "T" })), ["x", "instagram-reels", "threads", "facebook", "bluesky", "tiktok", "youtube-shorts", "pinterest"]);
  assert.deepEqual(fitOf("instagram", [video, image("a")]), { format: "instagram-post" });
  assert.deepEqual(fitOf("tiktok", [image("a")]), { needs: "video" });
});

test("a video platform posts the video alone", () => {
  const c = parsed(manifestOf(draft({ files: [image("a"), video], networks: ["tiktok", "x"] }), { id: "a", brand: "initech", title: "A" }));
  assert.deepEqual(c.entries.map((e) => [e.platform, e.files.map((f) => f.id)]), [["x", ["a", "clip"]], ["tiktok", ["clip"]]]);
});

test("an account's own text goes to it alone, and the AI switch to every account", () => {
  const c = parsed(manifestOf(draft({ networks: ["x", "threads"], own: { x: "Short" }, ai: true }), { id: "a", brand: "initech", title: "A" }));
  assert.deepEqual(c.entries.map((e) => [e.text, e.aiLabel]), [["Short", true], ["Hello", true]]);
  assert.equal(c.aiUsage.visuals, true);
});

test("a draft says what it lacks", () => {
  assert.deepEqual(draftProblems(draft({ networks: ["instagram"] })), [{ field: "networks", code: "none" }]);
  assert.deepEqual(draftProblems(draft({ networks: ["x"], text: "  " })), [{ field: "text", code: "empty" }]);
  assert.deepEqual(draftProblems(draft({ networks: ["x"], text: "", files: [image("a")] })), []);
  assert.deepEqual(draftProblems(draft({ networks: ["youtube"], files: [video] })), [{ field: "title", code: "empty" }]);
  assert.deepEqual(draftProblems(draft({ networks: ["x", "threads"], text: "a".repeat(5001), own: { x: "ok" } })), [{ field: "text", code: "long", network: null }]);
  assert.deepEqual(draftProblems(draft({ networks: ["x"], text: "a".repeat(5001), own: { x: "ok" } })), []);
  assert.deepEqual(postingOn(draft({ networks: ["tiktok", "x"] })), ["x"]);
});

test("the name is the first line, else the file's, and the id is new in the brand", () => {
  assert.equal(titleOf(draft({ text: "\n  Yeni   seri\nikinci" }), null, "Post"), "Yeni seri");
  assert.equal(titleOf(draft({ text: "" }), "poster son.png", "Post"), "poster son");
  assert.equal(titleOf(draft({ text: "" }), null, "Post"), "Post");
  const long = titleOf(draft({ text: "word ".repeat(40) }), null, "Post");
  assert.ok([...long].length <= 80 && long.endsWith("word…"));
  assert.equal(postIdOf(draft(), "Yeni şık seri", new Set()), "2026-11-12-yeni-sik-seri");
  assert.equal(postIdOf(draft(), "🎉", new Set(["2026-11-12-post"])), "2026-11-12-post-2");
  const [one, other] = ["initech/a/x", "globex/b/x"].map((share) => ({ share: share as ShareId }));
  assert.deepEqual([...takenIds("initech" as BrandId, ["c"], [one!, other!])], ["c", "a"], "a post removed after it was shared keeps its id, or a new one would show as shared");
});

test("a post read back into the form and saved unchanged is the same manifest", () => {
  const raw = JSON.parse(JSON.stringify(manifestOf(draft({ files: [image("a"), video], own: { x: "Short" }, title: "Film" }), { id: "a", brand: "initech", title: "Hello" })));
  const c = parsed(raw);
  const before = draftOf(c, day);
  assert.equal(before.filesShared, true);
  assert.deepEqual(before.draft.own, { x: "Short" });
  assert.deepEqual(JSON.parse(JSON.stringify(editedManifest(raw, before, before.draft, c.title))), raw);
});

test("an edit changes what the form shows and keeps the rest", () => {
  const raw = {
    ...JSON.parse(JSON.stringify(manifestOf(draft({ files: [image("a")], networks: ["x", "instagram"] }), { id: "a", brand: "initech", title: "Given" }))),
    risk: "none",
    sources: [{ title: "s" }],
  };
  raw.entries[0].replies = [{ text: "Second" }];
  raw.entries[1].aiLabel = true;
  const c = parsed(raw);
  const before = draftOf(c, day);
  const d: PostDraft = { ...before.draft, text: "New", files: [...before.draft.files, image("b")], networks: ["x", "instagram", "bluesky"] };
  assert.equal(editedTitle(c, before, d, "Post"), "Given");
  const after = parsed(editedManifest(raw, before, d, "Given"));
  assert.deepEqual(after.entries.map((e) => [e.platform, e.text, e.files.length, e.replies.length, e.aiLabel]), [
    ["x", "New", 2, 1, false],
    ["instagram-post", "New", 2, 0, true],
    ["bluesky", "New", 2, 0, false],
  ]);
  assert.equal(after.risk, "none");
  assert.equal(after.sources.length, 1);
});

test("an unfinished form keeps what was written in it when only the post's images were drawn anew", () => {
  const raw = JSON.parse(JSON.stringify(manifestOf(draft({ files: [image("a"), image("b")] }), { id: "a", brand: "initech", title: "Hello" })));
  const files = raw.files.map((f: object, i: number) => (i === 0 ? { ...f, path: "a-new.jpg", width: 800 } : f));
  const later = { ...raw, files };
  const d: PostDraft = { ...draft({ files: [image("b"), image("a"), image("c")] }), text: "Unsaved" };
  const next = onNewFiles(d, JSON.stringify(raw), JSON.stringify(later), parsed(later).files);
  assert.equal(next?.text, "Unsaved");
  assert.deepEqual(next?.files.map((f) => f.path), ["b.png", "a-new.jpg", "c.png"]);
  assert.equal(onNewFiles(d, JSON.stringify(raw), JSON.stringify({ ...later, title: "Other" }), parsed(later).files), null);
  assert.equal(onNewFiles(d, JSON.stringify(raw), JSON.stringify({ ...raw, files: files.slice(1) }), parsed(later).files), null);
});

test("a post whose platforms use different files keeps them; only its texts and accounts change", () => {
  const base = manifestOf(draft({ files: [image("a")], networks: ["x", "instagram", "threads"] }), { id: "a", brand: "initech", title: "Hello" });
  const raw = JSON.parse(JSON.stringify({ ...base, files: [...base.files, image("b")] }));
  raw.entries[1].files = ["b"];
  const c = parsed(raw);
  const before = draftOf(c, day);
  assert.equal(before.filesShared, false);
  const d: PostDraft = { ...before.draft, text: "New", networks: ["x", "instagram"] };
  assert.equal(editedTitle(c, before, d, "Post"), "New");
  const after = parsed(editedManifest(raw, before, d, "New"));
  assert.deepEqual(after.entries.map((e) => [e.platform, e.text, e.files.map((f) => f.id)]), [["x", "New", ["a"]], ["instagram-post", "New", ["b"]]]);
});

test("only a package Postbell wrote is edited", () => {
  const files = (path: string) => [{ path: "manifest.json" }, { path }];
  assert.equal(writtenHere("posts/a", files("postbell-post.json")), true);
  assert.equal(writtenHere("ai/a", files("postbell-ai.json")), true);
  assert.equal(writtenHere("posts/a", files("postbell-ai.json")), false);
  assert.equal(writtenHere("week/a", files("postbell-post.json")), false);
  assert.equal(writtenHere("posts/a/b", files("postbell-post.json")), false);
  assert.equal(writtenHere("", files("postbell-post.json")), false);
});

test("a file keeps its name as far as the folder allows, and never takes another's", () => {
  assert.deepEqual(fileNameOf("Yeni Afiş (son).PNG", new Set()), { id: "yeni-afis-son", path: "yeni-afis-son.png", kind: "image" });
  assert.equal(fileNameOf("a.png", new Set(["a"]))?.path, "a-2.png");
  assert.equal(fileNameOf("CON.mp4", new Set())?.path, "video-con.mp4");
  assert.equal(fileNameOf("postbell-post.png", new Set())?.path, "image-postbell-post.png");
  assert.equal(fileNameOf("🎉.webm", new Set())?.path, "video.webm");
  for (const name of ["a.pdf", "a", "png", "a.png.exe"]) assert.equal(fileNameOf(name, new Set()), null, name);
});

const brand = "initech" as BrandId;
const account = (network: Network, language: "en" | "tr", times: Times = {}): Account => ({ id: `${network}-${language}` as AccountId, brand, network, handle: "@initech", language, times });

test("a new post starts with the accounts of the brand's main language, on the first day one of them can still post", () => {
  const nine = 540 as TimeOfDay;
  const accounts = [account("instagram", "tr"), account("instagram", "en", { "instagram-post": nine }), account("x", "en", { x: nine }), { ...account("tiktok", "tr"), brand: "globex" as BrandId }];
  const early = newDraft(accounts, brand, null, parseLocal("2026-11-12T08:59")!);
  assert.deepEqual([early.language, early.networks, early.date], ["en", ["x", "instagram"], "2026-11-12"]);
  // One account's time has passed: today's post would start out late.
  assert.equal(newDraft(accounts, brand, null, parseLocal("2026-11-12T09:00")!).date, "2026-11-13");
  assert.equal(newDraft(accounts, brand, day, parseLocal("2026-12-01T09:00")!).date, day);
  assert.equal(newDraft([account("x", "en")], brand, null, parseLocal("2026-11-12T23:00")!).date, "2026-11-12");
  assert.deepEqual(newDraft([], brand, null, parseLocal("2026-11-12T23:00")!).networks, []);
  // X has one account, which posts in both languages.
  assert.deepEqual(languagesOf(accounts, brand), ["en", "tr"]);
  assert.deepEqual(inLanguage(early, accounts, brand, "tr").networks, ["x", "instagram"]);
  assert.deepEqual(inLanguage({ ...early, networks: ["x"] }, accounts, brand, "tr").networks, ["x"]);
  assert.deepEqual(inLanguage({ ...early, networks: ["pinterest"] }, accounts, brand, "tr").networks, ["x", "instagram"]);
});

test("a file moves to another's place, and a post with nothing written is blank", () => {
  const d = draft({ files: [image("a"), image("b"), image("c")], text: " " });
  const order = (from: number, to: number) => moveFile(d, from, to).files.map((f) => f.id).join("");
  assert.deepEqual([order(0, 2), order(2, 0), order(1, 1), order(0, -1), order(2, 3)], ["bca", "cab", "abc", "abc", "abc"]);
  assert.equal(blank(d), false);
  assert.equal(blank(draft({ text: " \n" })), true);
  assert.equal(blank(draft({ text: "", own: { x: "Hi" } })), false);
});
