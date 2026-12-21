import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContentFile, Platform, PlatformEntry } from "./manifest.ts";
import { markShare, nextReturnStep, panelSteps, shareFlow, type ReturnEvent, type ReturnStep, type ShareFlow, type StepFile } from "./panel-steps.ts";
import { deriveShares, fileKeyOf, shareIdOf, type Account, type AccountId, type BrandId, type ContentId, type Share } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "./time.ts";

const day = parseDate("2026-11-11") as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const NOW = at(day, T("14:20"));
const B = "initech" as BrandId;

const content = testContent({ id: "dog", platforms: ["x", "tiktok"], video: true });
const accounts: Account[] = [{ id: "initech-x" as AccountId, brand: B, network: "x", handle: "@initech", language: "en", times: { x: T("09:00") } }];

function share(platform: "x" | "tiktok", opts: { missing?: boolean; status?: "done" | "skipped" } = {}): Share {
  const id = shareIdOf(B, "dog" as ContentId, platform);
  const all = deriveShares({
    contents: [content],
    accounts,
    records: opts.status ? [{ share: id, status: opts.status, at: NOW }] : [],
    missingFiles: new Set(opts.missing ? [fileKeyOf(B, "dog" as ContentId, "main.mp4")] : []),
    now: NOW,
  });
  const s = all.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
}

test("unblocked share: every step ready, marking works", () => {
  const s = share("x");
  assert.deepEqual(panelSteps(s), { share: { kind: "ready" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("a post link is kept only on a share marked shared", () => {
  const s = share("x");
  const url = "https://x.com/initech/status/1";
  assert.deepEqual(markShare(s, "done", NOW, url), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt, link: url } });
  assert.deepEqual(markShare(s, "skipped", NOW, url), { ok: true, record: { share: s.id, status: "skipped", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("missing file: share blocked; marking and skipping still write the same record", () => {
  const s = share("x", { missing: true });
  assert.deepEqual(panelSteps(s), { share: { kind: "blocked", reason: "file-missing" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
  assert.equal(markShare(s, "skipped", NOW).ok, true);
});

test("missing account: the share blocker is the account (it comes first when the file is missing too); marking works", () => {
  const s = share("tiktok", { missing: true });
  assert.deepEqual(panelSteps(s), { share: { kind: "blocked", reason: "account-missing" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("account without a time: the share is unscheduled, marking works and records the planned day", () => {
  const tiktok: Account = { id: "initech-tt" as AccountId, brand: B, network: "tiktok", handle: "@initech", language: "en", times: {} };
  const s = deriveShares({ contents: [content], accounts: [...accounts, tiktok], records: [], missingFiles: new Set(), now: NOW }).find((x) => x.platform === "tiktok");
  assert.ok(s);
  assert.equal(s.plannedAt.kind, "unscheduled");
  assert.deepEqual(panelSteps(s).mark, { kind: "ready" });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("finished share: mark step done, no skip, no second mark", () => {
  for (const status of ["done", "skipped"] as const) {
    const s = share("x", { status });
    assert.deepEqual([panelSteps(s).mark, panelSteps(s).skip], [{ kind: "done" }, false], status);
    assert.deepEqual(markShare(s, "skipped", NOW), { ok: false, why: "finished" });
  }
});

const after = (events: readonly ReturnEvent[]) => events.reduce<ReturnStep>(nextReturnStep, "idle");

test("return question: asked after opening and coming back, never on focus alone", () => {
  assert.equal(after(["opened"]), "opened");
  assert.equal(after(["opened", "focused"]), "asking");
  assert.equal(after(["opened", "focused", "focused"]), "asking");
  assert.equal(after(["focused"]), "idle");
  assert.equal(after(["focused", "focused"]), "idle");
});

test("return question: an answer closes it; opening again hides it until the next return", () => {
  assert.equal(after(["opened", "focused", "answered"]), "idle");
  assert.equal(after(["opened", "focused", "answered", "focused"]), "idle");
  assert.equal(after(["opened", "focused", "opened"]), "opened");
  assert.equal(after(["opened", "focused", "opened", "focused"]), "asking");
  assert.equal(after(["answered"]), "idle");
  assert.equal(after(["opened", "answered"]), "opened");
});

const img = (id: string, alt?: string): ContentFile => ({ id, kind: "image", role: "detail", path: `${id}.png`, width: 1080, height: 1440, ...(alt === undefined ? {} : { alt }) });
const entryOf = (platform: Platform, files: ContentFile[], replies: { text: string; files: ContentFile[] }[] = []): PlatformEntry =>
  ({ platform, files, text: "Post.", aiLabel: false, replies }) as PlatformEntry;
const label = (f: StepFile) => `${f.label.kind}${f.label.n ?? ""}:${f.file.id}`;
// Each step as «at kind», with its post's text and labelled files.
const shape = (flow: ShareFlow) =>
  flow.steps.map((s) => {
    const head = `${s.at} ${s.kind}${s.kind === "post" ? ` ${s.n}/${s.of}` : s.kind === "reply" ? ` ${s.n}` : ""}`;
    return s.kind === "share" || s.kind === "mark" ? head : `${head} ${s.post.text} [${s.post.files.map(label).join(" ")}]`;
  });

test("X and Bluesky post the replies after sharing, Threads every post before it; images are numbered across them", () => {
  const replies = [{ text: "Reply one.", files: [img("e")] }, { text: "Reply two.", files: [] }];
  for (const platform of ["x", "bluesky"] as const) {
    const flow = shareFlow(entryOf(platform, [img("a", "A."), img("b"), img("c"), img("d")], replies));
    assert.deepEqual(shape(flow), ["1 prepare Post. [image1:a image2:b image3:c image4:d]", "2 share", "3 reply 1 Reply one. [image5:e]", "4 reply 2 Reply two. []", "5 mark"], platform);
    assert.equal(flow.listed, true);
  }
  const threads = shareFlow(entryOf("threads", [img("a"), img("b"), img("c")], replies));
  assert.deepEqual(shape(threads), ["1 post 1/3 Post. [page1:a page2:b page3:c]", "2 post 2/3 Reply one. [page4:e]", "3 post 3/3 Reply two. []", "4 share", "5 mark"]);
});

test("a single post is prepared, whatever the platform", () => {
  for (const platform of ["threads", "x", "instagram-post", "tiktok"] as const) assert.deepEqual(shape(shareFlow(entryOf(platform, [img("a")]))), ["1 prepare Post. [" + (platform === "threads" || platform === "instagram-post" ? "page1" : "image1") + ":a]", "2 share", "3 mark"], platform);
});

test("files are listed when there are several or one has an alt text; one file without one keeps the preview", () => {
  const facebook = shareFlow(entryOf("facebook", Array.from({ length: 11 }, (_, i) => img(`p${i + 1}`))));
  assert.deepEqual([facebook.steps.length, facebook.files.map(label).at(-1), facebook.listed], [3, "image11:p11", true], "a Page's files are images, not «pages»");
  assert.equal(shareFlow(entryOf("x", [img("a")])).listed, false);
  assert.equal(shareFlow(entryOf("x", [img("a", "Alt.")])).listed, true);
  assert.equal(shareFlow(entryOf("x", [img("a")], [{ text: "R.", files: [img("b")] }])).listed, true, "a reply's file counts");
});

test("a video and its cover go by their role, unnumbered", () => {
  const video: ContentFile = { id: "v", kind: "video", role: "main", path: "v.mp4", width: 1080, height: 1920, durationSec: 20 };
  const cover: ContentFile = { id: "c", kind: "image", role: "thumbnail", path: "c.png", width: 1080, height: 1920 };
  assert.deepEqual(shareFlow(entryOf("instagram-reels", [video, cover])).files.map(label), ["video:v", "video-cover:c"]);
});

test("a text-only thread has only text steps; a platform that needs a picture or video blocks sharing it", () => {
  const replies = [{ text: "Reply one.", files: [] }, { text: "Reply two.", files: [] }];
  const flow = shareFlow(entryOf("x", [], replies));
  assert.deepEqual(shape(flow), ["1 prepare Post. []", "2 share", "3 reply 1 Reply one. []", "4 reply 2 Reply two. []", "5 mark"]);
  assert.deepEqual([flow.files, flow.listed], [[], false]);

  const news = testContent({ id: "news", platforms: ["x", "threads", "facebook", "bluesky", "instagram-post", "instagram-reels", "tiktok", "youtube-shorts", "pinterest"], textOnly: true });
  const all = deriveShares({ contents: [news], accounts, records: [], missingFiles: new Set(), now: NOW });
  const blocked = all.filter((s) => s.blockers.includes("media-missing")).map((s) => s.platform);
  assert.deepEqual(blocked, ["instagram-post", "instagram-reels", "tiktok", "youtube-shorts", "pinterest"]);
  const x = all.find((s) => s.platform === "x");
  assert.deepEqual(x && panelSteps(x).share, { kind: "ready" });
  const instagram = all.find((s) => s.platform === "instagram-post");
  assert.deepEqual(instagram && panelSteps(instagram), { share: { kind: "blocked", reason: "media-missing" }, mark: { kind: "ready" }, skip: true }, "before the missing account");
});
