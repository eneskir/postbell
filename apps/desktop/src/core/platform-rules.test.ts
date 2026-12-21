import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContentFile, Platform, PlatformEntry } from "./manifest.ts";
import { checklistOf, hashtagCount, overAt, PLATFORM_RULES, textLength, xLength, type Checklist, type Counting } from "./platform-rules.ts";

const video = (width: number, height: number, durationSec: number): ContentFile => ({ id: "main", kind: "video", role: "main", path: "main.mp4", width, height, durationSec });
const image = (width: number, height: number): ContentFile => ({ id: "card", kind: "image", role: "card", path: "card.png", width, height });
const entry = (platform: Platform, file: ContentFile, text = "", aiLabel = false): PlatformEntry<Platform> => ({ platform, files: [file], text, aiLabel, replies: [] });
// Every file the same size; none when `n` is undefined.
const bytes = (n?: number) => () => n;
// Each measure checked, true when it passed; a measure is never both a failed row and in the passed row.
const measured = (list: Checklist) => {
  const failed = list.failed.map((f) => f.measure);
  assert.ok(!list.passed.some((m) => failed.includes(m)), "a measure is either failed or passed");
  return { ...Object.fromEntries(list.passed.map((m) => [m, true])), ...Object.fromEntries(failed.map((m) => [m, false])) };
};
const todos = (list: Checklist) => list.todos.map((t) => t.todo);

test("every limit has an https source and a min or a max", () => {
  for (const [platform, rules] of Object.entries(PLATFORM_RULES)) {
    for (const l of rules.limits) {
      assert.match(l.source, /^https:\/\//, platform);
      assert.ok(l.min !== undefined || l.max !== undefined, `${platform} ${l.measure}`);
    }
    if (rules.aiSwitch) assert.match(rules.aiSwitch.source, /^https:\/\//, platform);
    if (rules.aiSwitch) assert.ok(rules.aiSwitch.name.trim(), platform);
  }
});

test("a file meets at most one limit per measure, so each measure is one row", () => {
  const kinds = Object.keys({ video: true, image: true } satisfies Record<ContentFile["kind"], true>);
  for (const [platform, rules] of Object.entries(PLATFORM_RULES))
    for (const kind of kinds) {
      const measures = rules.limits.filter((l) => l.kind === undefined || l.kind === kind).map((l) => l.measure);
      assert.equal(new Set(measures).size, measures.length, `${platform} ${kind}`);
    }
});

test("X counts Latin and Turkish letters 1, CJK 2, an emoji sequence 2 and a link 23", () => {
  assert.equal(xLength("Merhaba çağ ışık"), 16);
  assert.equal(xLength("日本"), 4);
  assert.equal(xLength("👍"), 2);
  assert.equal(xLength("👨‍👩‍👧"), 2, "a ZWJ family is one emoji");
  assert.equal(xLength("bak https://example.com/a/very/long/path?x=1"), 4 + 23);
  assert.equal(xLength("é"), 1, "measured after NFC");
  assert.equal(xLength("a".repeat(280)), 280);
});

test("plain text counts code points, and a YouTube description counts them too", () => {
  assert.equal(textLength("ğ👍", "chars"), 2);
  const family = String.fromCodePoint(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
  assert.deepEqual([textLength(`${family} e\u0301`, "graphemes"), textLength(`${family} e\u0301`, "chars")], [3, 8], "Bluesky counts what a reader sees as one character");
  assert.deepEqual([textLength("ğa👍", "emoji-bytes"), textLength(family, "emoji-bytes"), PLATFORM_RULES.threads.counting], [6, 18, "emoji-bytes"], "Threads counts an emoji as its UTF-8 bytes");
  const flag = String.fromCodePoint(0x1f1f9, 0x1f1f7);
  assert.deepEqual(["1\ufe0f\u20e3", flag, "\u00a9", "\u00a9\ufe0f", "1"].map((s) => textLength(s, "emoji-bytes")), [7, 8, 1, 5, 1], "a keycap and a flag are emoji; a bare \u00a9 and a digit are not");
});

test("a Shorts description of 5,000 Turkish letters fits; one more is cut", () => {
  const short = video(1080, 1920, 30);
  assert.equal(measured(checklistOf(entry("youtube-shorts", short, "ğ".repeat(5000)), bytes())).text, true);
  assert.deepEqual(checklistOf(entry("youtube-shorts", short, "ğ".repeat(5001)), bytes()).failed, [{ measure: "text", value: 5001, min: undefined, max: 5000, effect: "cut" }]);
});

test("a hashtag follows a space or punctuation and holds a letter", () => {
  assert.equal(hashtagCount("#sanat ve #çiçek, (#gece) #2026 x#y &#39; #a_1"), 4);
  assert.equal(hashtagCount("hiç yok"), 0);
});

test("X: a 150-second video is over 140 seconds, its ratio fits, and no AI switch is listed", () => {
  const checks = checklistOf(entry("x", video(1080, 1920, 150), "metin", true), bytes(600 * 1024 * 1024));
  assert.deepEqual(measured(checks), { text: true, duration: false, size: false, ratio: true });
  assert.deepEqual(todos(checks), ["account"]);
});

test("Instagram Reels: a vertical 1080p video fits, and the AI label is a phone-only to-do", () => {
  const checks = checklistOf(entry("instagram-reels", video(1080, 1920, 30), "#a #b", true), bytes());
  assert.deepEqual(measured(checks), { text: true, hashtags: true, duration: true, ratio: true, "short-side": true });
  const ai = checks.todos.find((c) => c.todo === "ai-label");
  assert.deepEqual(ai && "aiSwitch" in ai ? [ai.aiSwitch.name, ai.aiSwitch.phoneOnly] : null, ["Add AI label", true]);
  assert.equal(measured(checklistOf(entry("instagram-reels", video(540, 960, 30), "#a #b #c #d #e #f"), bytes())).hashtags, false);
  assert.equal(measured(checklistOf(entry("instagram-reels", video(540, 960, 30)), bytes()))["short-side"], false);
});

test("Instagram post: 3:4 is the tallest image, a video gets only text checks", () => {
  assert.equal(measured(checklistOf(entry("instagram-post", image(1080, 1440)), bytes())).ratio, true);
  assert.equal(measured(checklistOf(entry("instagram-post", image(1080, 1920)), bytes())).ratio, false);
  assert.deepEqual(measured(checklistOf(entry("instagram-post", video(1080, 1350, 20)), bytes())), { text: true, hashtags: true });
});

test("YouTube Shorts: wider than square or over 3 minutes fails; Pinterest: under 4 seconds fails", () => {
  assert.deepEqual(measured(checklistOf(entry("youtube-shorts", video(1920, 1080, 181)), bytes())), { text: true, hashtags: true, duration: false, ratio: false });
  assert.equal(measured(checklistOf(entry("pinterest", video(1080, 1920, 3)), bytes())).duration, false);
  assert.equal(measured(checklistOf(entry("pinterest", image(1000, 1500)), bytes(21 * 1024 * 1024))).size, false);
});

test("TikTok: only the duration is measured; no AI label to-do when the entry does not need one", () => {
  const checks = checklistOf(entry("tiktok", video(1080, 1920, 61 * 60), "x".repeat(5000)), bytes());
  assert.deepEqual(measured(checks), { duration: false });
  assert.deepEqual(todos(checks), ["account"]);
});

test("the Figma example: Reels with 7 hashtags lists two to-dos, one failed row and what passed, in rule order", () => {
  const caption = "Look closely. #arthistory #painting #mirror #portrait #museum #art #history";
  const list = checklistOf(entry("instagram-reels", video(1080, 1920, 41), caption, true), bytes(26 * 1024 * 1024));
  assert.deepEqual(todos(list), ["account", "ai-label"]);
  assert.deepEqual(list.failed, [{ measure: "hashtags", value: 7, min: undefined, max: 5, effect: "extra-hidden" }]);
  assert.deepEqual(list.passed, ["text", "duration", "ratio", "short-side"]);
});

test("a failed row carries both ends of its limit and the platform's effect", () => {
  assert.deepEqual(checklistOf(entry("pinterest", video(1080, 1920, 3)), bytes()).failed, [{ measure: "duration", value: 3, min: 4, max: 300, effect: "refused" }]);
  const shorts = checklistOf(entry("youtube-shorts", video(1920, 1080, 181), "#a ".repeat(61)), bytes());
  assert.deepEqual(
    shorts.failed.map((f) => [f.measure, f.effect]),
    [
      ["hashtags", "all-ignored"],
      ["duration", "not-short"],
      ["ratio", "not-short"],
    ],
  );
});

test("without the file's size, size is neither failed nor passed", () => {
  assert.deepEqual(checklistOf(entry("x", image(1200, 675)), bytes()).passed, ["text"]);
  assert.deepEqual(checklistOf(entry("x", image(1200, 675)), bytes(1024)).passed, ["text", "size"]);
});

test("a limit fails once, with the value of the first file that breaks it", () => {
  const post: PlatformEntry<Platform> = { platform: "instagram-post", files: [image(1080, 1350), image(1080, 1920), image(1080, 2400)], text: "", aiLabel: false, replies: [] };
  const list = checklistOf(post, bytes());
  assert.deepEqual(list.failed, [{ measure: "ratio", value: 1080 / 1920, min: 3 / 4, max: 1.91, effect: "may-refuse" }]);
  assert.deepEqual(list.passed, ["text", "hashtags"]);
});

test("file limits read the replies' files too, each file by its own kind and size", () => {
  const big = { ...image(1200, 675), id: "big", path: "big.png" };
  const thread: PlatformEntry<Platform> = { platform: "x", files: [image(1200, 675)], text: "", aiLabel: false, replies: [{ text: "more", files: [big] }] };
  const sizes = new Map([["card.png", 1024], ["big.png", 6 * 1024 * 1024]]);
  const list = checklistOf(thread, (f) => sizes.get(f.path));
  assert.deepEqual(list.failed, [{ measure: "size", value: 6 * 1024 * 1024, min: undefined, max: 5 * 1024 * 1024, effect: "refused" }]);
  assert.deepEqual(list.passed, ["text"], "no video, so no video limit");
  assert.deepEqual(checklistOf(thread, (f) => (f.path === "card.png" ? 1024 : undefined)).passed, ["text", "size"], "one file's size is enough to measure");
});

// `overAt` halves the text, which holds only while a prefix never counts more than the whole.
test("a prefix never counts more than the whole, and the cut is the first grapheme that does not fit", () => {
  const pieces = ["a", " ", "字", "🌊", "👨‍👩‍👧", "é", "🇹🇷", "https://example.com/page", "www.example.com", "\n", "ğ"];
  let seed = 7;
  const pick = () => pieces[(seed = (seed * 48271) % 2147483647) % pieces.length]!;
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const counting of ["x-weighted", "emoji-bytes", "graphemes", "chars"] as const satisfies readonly Counting[]) {
    for (let i = 0; i < 300; i++) {
      const text = Array.from({ length: 1 + (i % 40) }, pick).join("");
      const ends = [...graphemes.segment(text)].map((g) => g.index + g.segment.length);
      const whole = textLength(text, counting);
      for (const end of ends) assert.ok(textLength(text.slice(0, end), counting) <= whole, `${counting}: ${JSON.stringify(text)}`);
      if (whole < 2) continue;
      const max = Math.floor(whole / 2);
      const cut = overAt(text, counting, max);
      assert.ok(cut !== null && (cut === 0 || ends.includes(cut)), `${counting}: cut ${cut} not on a grapheme`);
      assert.ok(textLength(text.slice(0, cut), counting) <= max);
      const next = ends.find((e) => e > cut);
      assert.ok(next === undefined || textLength(text.slice(0, next), counting) > max);
    }
  }
});

test("each composer's own to-dos: Instagram's and Threads' sister apps, Threads' link card, a Page's switches, uploads, Bluesky's language", () => {
  const todos = (e: PlatformEntry<Platform>) => checklistOf(e, bytes()).todos;
  assert.deepEqual(todos(entry("instagram-post", image(1080, 1440))), [{ todo: "account" }, { todo: "no-crosspost" }]);
  assert.deepEqual(todos(entry("threads", image(1080, 1440))), [{ todo: "account" }, { todo: "uploaded", video: false }, { todo: "no-crosspost" }, { todo: "link-preview" }]);
  assert.deepEqual(todos(entry("threads", video(1080, 1920, 20)))[1], { todo: "uploaded", video: true });
  assert.deepEqual(todos(entry("facebook", image(1080, 1440))), [{ todo: "page" }, { todo: "page-switches", aiLabel: false }, { todo: "uploaded", video: false }]);
  assert.deepEqual(todos(entry("facebook", image(1080, 1440), "metin", true))[1], { todo: "page-switches", aiLabel: true });
  assert.deepEqual(todos(entry("bluesky", image(1080, 1440))), [{ todo: "account" }, { todo: "language", replies: false }]);
  assert.deepEqual(todos({ ...entry("bluesky", image(1080, 1440)), replies: [{ text: "R.", files: [] }] })[1], { todo: "language", replies: true });
  assert.deepEqual(todos(entry("x", image(1080, 1440))), [{ todo: "account" }], "X and the video platforms add none");
});

test("a text-only post is measured by its text alone and has no upload to wait for", () => {
  const textOnly = (platform: Platform, text: string): PlatformEntry<Platform> => ({ platform, files: [], text, aiLabel: false, replies: [] });
  assert.deepEqual(measured(checklistOf(textOnly("x", "Short news."), bytes())), { text: true });
  assert.deepEqual(measured(checklistOf(textOnly("x", "a".repeat(281)), bytes())), { text: false });
  assert.deepEqual(measured(checklistOf(textOnly("instagram-post", "#a #b #c #d #e #f"), bytes())), { text: true, hashtags: false });
  assert.deepEqual(todos(checklistOf(textOnly("threads", "News."), bytes())), ["account", "no-crosspost", "link-preview"]);
  assert.deepEqual(todos(checklistOf(textOnly("facebook", "News."), bytes())), ["page", "page-switches"]);
});
