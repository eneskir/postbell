import { test } from "node:test";
import assert from "node:assert/strict";
import type { Platform } from "../core/manifest.ts";
import { deriveShares, FORMATS, networkOf, type Account, type AccountId, type BrandId } from "../core/shares.ts";
import { testContent } from "../core/test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "../core/time.ts";
import { text } from "./text.ts";

const day = parseDate("2026-11-11") as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const brand = "initech" as BrandId;
const times = { x: "09:00", "instagram-reels": "14:15", "instagram-post": "16:00", tiktok: "18:30", "youtube-shorts": "19:00", pinterest: "20:00" } satisfies Record<Platform, string>;

const accounts: Account[] = [...new Set(FORMATS.map(networkOf))].map((network) => ({
  id: `initech-${network}` as AccountId,
  brand,
  network,
  handle: "@initech",
  language: "en",
  times: Object.fromEntries(FORMATS.filter((p) => networkOf(p) === network).map((p) => [p, T(times[p])])),
}));
const shares = deriveShares({ contents: [testContent({ id: "mirror", platforms: FORMATS })], accounts, records: [], missingFiles: new Set(), now: at(day, T("08:00")) });
const shareOf = (p: Platform) => {
  const s = shares.find((x) => x.platform === p);
  if (!s) throw new Error(p);
  return s;
};

test("return question: each network with its ablative suffix", () => {
  const asked: Record<Platform, string> = {
    x: "X'ten döndün. Paylaştın mı?",
    "instagram-reels": "Instagram'dan döndün. Paylaştın mı?",
    "instagram-post": "Instagram'dan döndün. Paylaştın mı?",
    tiktok: "TikTok'tan döndün. Paylaştın mı?",
    "youtube-shorts": "YouTube'dan döndün. Paylaştın mı?",
    pinterest: "Pinterest'ten döndün. Paylaştın mı?",
  };
  for (const p of FORMATS) assert.equal(text.share.returned(p), asked[p], p);
  assert.deepEqual([text.share.shared, text.share.notYet], ["Paylaşıldı", "Henüz değil"]);
});

test("panel bar: handle, short platform name and time on every platform", () => {
  const bar: Record<Platform, string> = {
    x: "@initech · X · 09:00",
    "instagram-reels": "@initech · Reels · 14:15",
    "instagram-post": "@initech · Instagram · 16:00",
    tiktok: "@initech · TikTok · 18:30",
    "youtube-shorts": "@initech · Shorts · 19:00",
    pinterest: "@initech · Pinterest · 20:00",
  };
  assert.equal(shares.length, FORMATS.length);
  for (const p of FORMATS) assert.equal(text.share.eyebrow(shareOf(p)), bar[p], p);
});

test("the calendar's compact card names the platform as the panel bar does", () => {
  for (const p of FORMATS) assert.equal(text.shortFormats[p], text.share.eyebrow(shareOf(p)).split(" · ")[1], p);
});
