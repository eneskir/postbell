import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContentFile, PlatformEntry } from "./manifest.ts";
import { checklistOf, hashtagCount, PLATFORM_RULES, textLength, xLength, type Checklist } from "./platform-rules.ts";

const video = (width: number, height: number, durationSec: number): ContentFile => ({ id: "main", kind: "video", role: "main", path: "main.mp4", width, height, durationSec });
const image = (width: number, height: number): ContentFile => ({ id: "card", kind: "image", role: "card", path: "card.png", width, height });
const entry = (platform: PlatformEntry["platform"], file: ContentFile, text = "", aiLabel = false): PlatformEntry => ({ platform, file, text, aiLabel });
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

test("plain text counts code points and YouTube counts UTF-8 bytes", () => {
  assert.equal(textLength("ğ👍", "chars"), 2);
  assert.equal(textLength("ğ", "bytes"), 2);
  assert.equal(textLength("a", "bytes"), 1);
});

test("a hashtag follows a space or punctuation and holds a letter", () => {
  assert.equal(hashtagCount("#sanat ve #çiçek, (#gece) #2026 x#y &#39; #a_1"), 4);
  assert.equal(hashtagCount("hiç yok"), 0);
});

test("X: a 150-second video is over 140 seconds, its ratio fits, and no AI switch is listed", () => {
  const checks = checklistOf(entry("x", video(1080, 1920, 150), "metin", true), 600 * 1024 * 1024);
  assert.deepEqual(measured(checks), { text: true, duration: false, size: false, ratio: true });
  assert.deepEqual(todos(checks), ["account"]);
});

test("Instagram Reels: a vertical 1080p video fits, and the AI label is a phone-only to-do", () => {
  const checks = checklistOf(entry("instagram-reels", video(1080, 1920, 30), "#a #b", true), undefined);
  assert.deepEqual(measured(checks), { text: true, hashtags: true, duration: true, ratio: true, "short-side": true });
  const ai = checks.todos.find((c) => c.todo === "ai-label");
  assert.deepEqual(ai && "aiSwitch" in ai ? [ai.aiSwitch.name, ai.aiSwitch.phoneOnly] : null, ["Add AI label", true]);
  assert.equal(measured(checklistOf(entry("instagram-reels", video(540, 960, 30), "#a #b #c #d #e #f"), undefined)).hashtags, false);
  assert.equal(measured(checklistOf(entry("instagram-reels", video(540, 960, 30)), undefined))["short-side"], false);
});

test("Instagram post: 3:4 is the tallest image, a video gets only text checks", () => {
  assert.equal(measured(checklistOf(entry("instagram-post", image(1080, 1440)), undefined)).ratio, true);
  assert.equal(measured(checklistOf(entry("instagram-post", image(1080, 1920)), undefined)).ratio, false);
  assert.deepEqual(measured(checklistOf(entry("instagram-post", video(1080, 1350, 20)), undefined)), { text: true, hashtags: true });
});

test("YouTube Shorts: wider than square or over 3 minutes fails; Pinterest: under 4 seconds fails", () => {
  assert.deepEqual(measured(checklistOf(entry("youtube-shorts", video(1920, 1080, 181)), undefined)), { text: true, hashtags: true, duration: false, ratio: false });
  assert.equal(measured(checklistOf(entry("pinterest", video(1080, 1920, 3)), undefined)).duration, false);
  assert.equal(measured(checklistOf(entry("pinterest", image(1000, 1500)), 21 * 1024 * 1024)).size, false);
});

test("TikTok: only the duration is measured; no AI label to-do when the entry does not need one", () => {
  const checks = checklistOf(entry("tiktok", video(1080, 1920, 61 * 60), "x".repeat(5000)), undefined);
  assert.deepEqual(measured(checks), { duration: false });
  assert.deepEqual(todos(checks), ["account"]);
});

test("the Figma example: Reels with 7 hashtags lists two to-dos, one failed row and what passed, in rule order", () => {
  const caption = "Look closely. #arthistory #painting #mirror #portrait #museum #art #history";
  const list = checklistOf(entry("instagram-reels", video(1080, 1920, 41), caption, true), 26 * 1024 * 1024);
  assert.deepEqual(todos(list), ["account", "ai-label"]);
  assert.deepEqual(list.failed, [{ measure: "hashtags", value: 7, min: undefined, max: 5, effect: "extra-hidden" }]);
  assert.deepEqual(list.passed, ["text", "duration", "ratio", "short-side"]);
});

test("a failed row carries both ends of its limit and the platform's effect", () => {
  assert.deepEqual(checklistOf(entry("pinterest", video(1080, 1920, 3)), undefined).failed, [{ measure: "duration", value: 3, min: 4, max: 300, effect: "refused" }]);
  const shorts = checklistOf(entry("youtube-shorts", video(1920, 1080, 181), "#a ".repeat(61)), undefined);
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
  assert.deepEqual(checklistOf(entry("x", image(1200, 675)), undefined).passed, ["text"]);
  assert.deepEqual(checklistOf(entry("x", image(1200, 675)), 1024).passed, ["text", "size"]);
});
