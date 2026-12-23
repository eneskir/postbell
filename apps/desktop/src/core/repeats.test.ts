import { test } from "node:test";
import assert from "node:assert/strict";
import { repeatFinder, type Candidate } from "./repeats.ts";
import { deriveShares, type BrandId, type Share, type ShareId, type ShareRecord } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "./time.ts";

const when = (d: string, t = "09:00") => at(parseDate(d) as LocalDate, parseTime(t) as TimeOfDay);
const LETTER = "The painter hid a small dog in the lower left corner of this quiet room.";

type Old = { id: string; text: string; platform?: string; date?: string; status?: "done" | "skipped" | null; brand?: string };
const sharesOf = (...olds: Old[]): readonly Share[] => {
  const contents = olds.map(({ id, text, platform = "x", brand = "initech" }) => {
    const c = testContent({ id, platforms: [platform], brand });
    return { ...c, entries: c.entries.map((e) => ({ ...e, text })) };
  });
  const records = olds.flatMap(({ id, platform = "x", date = "2026-11-01", status = "done", brand = "initech" }): ShareRecord[] => (status ? [{ share: `${brand}/${id}/${platform}` as ShareId, status, at: when(date) }] : []));
  return deriveShares({ contents, accounts: [], records, missingFiles: new Set(), now: when("2026-11-12") });
};
const post = (text: string, over: Partial<Candidate> = {}): Candidate => ({ brand: "initech" as BrandId, content: "new", platform: "x", text, ...over });
const repeatOf = (p: Candidate, shares: readonly Share[], snippets?: readonly string[]) => repeatFinder(shares, snippets)(p);
const found = (r: ReturnType<typeof repeatOf>) => r && [r.share.content.id, r.match];

test("the same text shared before is a repeat, whatever its case, punctuation, links and hashtags", () => {
  const shares = sharesOf({ id: "old", text: LETTER });
  assert.deepEqual(found(repeatOf(post(LETTER), shares)), ["old", "same"]);
  assert.deepEqual(found(repeatOf(post(`${LETTER.toUpperCase()} https://example.com/dog #art @initech`), shares)), ["old", "same"]);
});

test("Turkish capitals and small letters say the same", () => {
  const shares = sharesOf({ id: "old", text: "Işığın altında küçük bir iz kaldı." });
  assert.deepEqual(found(repeatOf(post("IŞIĞIN ALTINDA KÜÇÜK BİR İZ KALDI."), shares)), ["old", "same"]);
});

test("a text with a word or two changed is similar; another subject is not", () => {
  const shares = sharesOf({ id: "old", text: LETTER });
  assert.deepEqual(found(repeatOf(post(LETTER.replace("small", "tiny")), shares)), ["old", "similar"]);
  assert.equal(repeatOf(post("The sky in this painting was blue once, and a cheap green pigment is to blame."), shares), null);
});

test("short texts are compared only for being the same", () => {
  const shares = sharesOf({ id: "old", text: "Look at the corner." });
  assert.deepEqual(found(repeatOf(post("Look at the corner"), shares)), ["old", "same"]);
  assert.equal(repeatOf(post("Look at the window"), shares), null);
});

test("only a post marked shared counts, on the same network, for the same brand and from another package", () => {
  assert.equal(repeatOf(post(LETTER), sharesOf({ id: "old", text: LETTER, status: "skipped" })), null);
  assert.equal(repeatOf(post(LETTER), sharesOf({ id: "old", text: LETTER, status: null })), null);
  assert.equal(repeatOf(post(LETTER), sharesOf({ id: "old", text: LETTER, platform: "tiktok" })), null);
  assert.equal(repeatOf(post(LETTER), sharesOf({ id: "old", text: LETTER, brand: "globex" })), null);
  assert.equal(repeatOf(post(LETTER, { content: "old" }), sharesOf({ id: "old", text: LETTER })), null);
  assert.deepEqual(found(repeatOf(post(LETTER, { platform: "instagram-post" }), sharesOf({ id: "old", text: LETTER, platform: "instagram-reels" }))), ["old", "same"]);
});

test("a brand's snippets and texts with nothing but links never make a repeat", () => {
  const signature = "Follow Initech for one hidden detail from an old painting every single morning.";
  const shares = sharesOf({ id: "old", text: `A green sky.\n${signature}` });
  assert.deepEqual(found(repeatOf(post(`A blue sky.\n${signature}`), shares)), ["old", "similar"]);
  assert.equal(repeatOf(post(`A blue sky.\n${signature}`), shares, [signature]), null);
  assert.equal(repeatOf(post("https://example.com #art"), sharesOf({ id: "link", text: "https://example.org #sky" })), null);
});

test("a snippet that is part of another, or ends its lines another way, still leaves the text", () => {
  const tag = "Initech";
  const signature = "Follow Initech for one hidden detail\nfrom an old painting every single morning.";
  const shares = sharesOf({ id: "old", text: `A green sky.\n${signature}` });
  assert.equal(repeatOf(post(`A blue sky.\n${signature}`), shares, [tag, signature]), null);
  assert.equal(repeatOf(post(`A blue sky.\r\n${signature.replace("\n", "\r\n")}`), shares, [signature]), null);
});

test("the same text comes before a similar one, then the latest", () => {
  const similar = LETTER.replace("small", "tiny");
  const shares = sharesOf({ id: "first", text: LETTER, date: "2026-10-01" }, { id: "second", text: LETTER, date: "2026-10-20" }, { id: "near", text: similar, date: "2026-11-05" });
  assert.deepEqual(found(repeatOf(post(LETTER), shares)), ["second", "same"]);
});
