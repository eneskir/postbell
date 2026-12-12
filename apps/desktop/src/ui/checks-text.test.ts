import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContentFile, Platform, PlatformEntry } from "../core/manifest.ts";
import { checklistOf, PLATFORM_RULES } from "../core/platform-rules.ts";
import { setLanguage, text } from "./text.ts";
import { ratio } from "./text/tr.ts";

setLanguage("tr");

const MB = 1024 * 1024;
const video = (width: number, height: number, durationSec: number): ContentFile => ({ id: "main", kind: "video", role: "main", path: "main.mp4", width, height, durationSec });
const image = (width: number, height: number): ContentFile => ({ id: "card", kind: "image", role: "card", path: "card.png", width, height });
const entry = (platform: Platform, file: ContentFile, caption = "", aiLabel = false): PlatformEntry<Platform> => ({ platform, files: [file], text: caption, aiLabel, replies: [] });
// The rows below the account to-do, as the panel writes them.
const rows = (e: PlatformEntry<Platform>, size?: number) => {
  const list = checklistOf(e, () => size);
  return [
    ...list.todos.flatMap((t) => (t.todo === "ai-label" ? [text.share.checks.aiLabel(t.aiSwitch)] : [])),
    ...list.failed.map(text.share.checks.failed),
    ...(list.passed.length ? [text.share.checks.passed(list.passed)] : []),
  ];
};

test("the Figma frames' rows: Reels with 7 hashtags, and X that fits", () => {
  const caption = "Look closely at the mirror behind her. The painter left a second face there. #arthistory #painting #mirror #portrait #museum #art #history";
  assert.deepEqual(rows(entry("instagram-reels", video(1080, 1920, 41), caption, true), 26 * MB), [
    "«Add AI label» düğmesini aç (yalnız telefonda)",
    "Etiket 7 / 5: fazlası görünmez.",
    "Metin, süre, oran ve çözünürlük uygun.",
  ]);
  assert.deepEqual(rows(entry("x", video(1080, 1920, 38), "Look at the bottom corner. #arthistory"), 24 * MB), ["Metin, süre, boyut ve oran uygun."]);
  assert.deepEqual(rows(entry("pinterest", image(1000, 1500), "A storm."), 2 * MB), ["Metin ve boyut uygun."]);
});

test("a failed row names the value, the end it is past and what the platform does", () => {
  assert.deepEqual(rows(entry("x", video(1080, 1920, 151), "a".repeat(312)), 31 * MB), ["Metin 312 / 280: fazlası sığmaz.", "Süre 2:31 / 2:20: yüklenmez.", "Boyut ve oran uygun."]);
  assert.deepEqual(rows(entry("pinterest", video(1080, 1920, 3))), ["Süre 0:03 / en az 0:04: yüklenmez.", "Metin ve oran uygun."]);
  assert.deepEqual(rows(entry("youtube-shorts", video(1920, 1080, 204), "#a ".repeat(64)), undefined), [
    "Etiket 64 / 60: hiçbiri sayılmaz.",
    "Süre 3:24 / 3:00: Short sayılmaz.",
    "Oran 16:9: yatay video Short sayılmaz.",
    "Metin uygun.",
  ]);
  assert.deepEqual(rows(entry("instagram-reels", video(540, 960, 30)), undefined), ["Çözünürlük 540 / en az 720: yüklenmeyebilir.", "Metin, etiket, süre ve oran uygun."]);
  assert.deepEqual(rows(entry("instagram-post", image(1080, 2400), "x".repeat(2350))), ["Metin 2.350 / 2.200: fazlası sığmaz.", "Oran 9:20 / 3:4-1,91:1: yüklenmeyebilir.", "Etiket uygun."]);
  assert.deepEqual(rows(entry("x", image(1200, 675)), 6 * MB), ["Boyut 6 MB / 5 MB: yüklenmez.", "Metin uygun."]);
});

test("ratios read as the platforms write them", () => {
  assert.deepEqual([9 / 16, 1080 / 1920, 1920 / 1080, 1 / 3, 3, 1, 1.91, 1366 / 768, 600 / 1410].map(ratio), ["9:16", "9:16", "16:9", "1:3", "3:1", "1:1", "1,91:1", "1,78:1", "1:2,35"]);
});

test("each platform's AI to-do names its own control", () => {
  const lines = Object.fromEntries(Object.entries(PLATFORM_RULES).flatMap(([p, r]) => (r.aiSwitch ? [[p, text.share.checks.aiLabel(r.aiSwitch)]] : [])));
  assert.deepEqual(lines, {
    "instagram-reels": "«Add AI label» düğmesini aç (yalnız telefonda)",
    "instagram-post": "«Add AI label» düğmesini aç (yalnız telefonda)",
    tiktok: "«AI-generated content» ayarını aç",
    "youtube-shorts": "«AI use» sorusuna «Yes» de",
    pinterest: "«Mark as AI-Modified» düğmesini aç",
  });
});
