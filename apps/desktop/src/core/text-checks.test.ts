import { test } from "node:test";
import assert from "node:assert/strict";
import type { Brand } from "./store.ts";
import type { Account, AccountId, BrandId } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { foreignAccounts, hiddenIn, piecesOf } from "./text-checks.ts";

const brand = (id: string, name: string): Brand => ({ id: id as BrandId, name, sticker: "camera", folder: `C:/${id}` });
const BRANDS = [brand("initech", "Initech"), brand("globex", "Globex")];
const account = (of: string, network: Account["network"], handle: string): Account => ({ id: `${of}-${network}` as AccountId, brand: of as BrandId, network, handle, language: "en", times: {} });
const ACCOUNTS = [account("initech", "x", "@initech"), account("globex", "instagram", "@globex.studio"), account("globex", "bluesky", "@globex.bsky.social")];

function named(text: string, over: { title?: string; reply?: string; accounts?: readonly Account[]; on?: "x" | "tiktok" } = {}) {
  const c = testContent({ id: "one", platforms: ["x", "tiktok"], brand: "initech" });
  const content = { ...c, entries: c.entries.map((e) => (e.platform === "x" ? { ...e, text, ...(over.title === undefined ? {} : { title: over.title }), replies: over.reply === undefined ? [] : [{ text: over.reply, files: [] }] } : { ...e, text: "Nothing." })) };
  return foreignAccounts(content, [over.on ?? "x"], "initech", BRANDS, over.accounts ?? ACCOUNTS).map((f) => `${f.brand} ${f.handle}`);
}

test("a mention or a profile link of another brand's account is found, whatever its case", () => {
  assert.deepEqual(named("New work with @Globex.Studio."), ["Globex @globex.studio"]);
  assert.deepEqual(named("See https://www.instagram.com/globex.studio/ today"), ["Globex @globex.studio"]);
  assert.deepEqual(named("bsky.app/profile/globex.bsky.social"), ["Globex @globex.bsky.social"]);
  assert.deepEqual(named("Nothing here.", { reply: "More at @globex.studio" }), ["Globex @globex.studio"]);
  assert.deepEqual(named("Nothing here.", { title: "With @globex.studio" }), ["Globex @globex.studio"]);
});

test("each account is named once", () => {
  assert.deepEqual(named("@globex.studio and @globex.studio, instagram.com/globex.studio"), ["Globex @globex.studio"]);
});

test("the brand's own account, an unknown one, a longer one and an e-mail address are no warning", () => {
  assert.deepEqual(named("By @initech, thanks to @museum and @globex.studio2"), []);
  assert.deepEqual(named("Write to name@example.com", { accounts: [account("globex", "threads", "@example.com")] }), []);
  assert.deepEqual(named("By @studio", { accounts: [account("initech", "x", "@studio"), account("globex", "x", "@studio")] }), []);
});

test("only the texts of the given platforms count", () => {
  assert.deepEqual(named("With @globex.studio", { on: "tiktok" }), []);
});

const kinds = (text: string) => hiddenIn(text).map((h) => `${h.kind} ${h.at}+${h.n}`);

test("characters that do not show are found with their place, a run of them as one", () => {
  assert.deepEqual(kinds("New\u200b work"), ["hidden 3+1"]);
  assert.deepEqual(kinds("New\u2060\u2060\ufeff work\u00ad"), ["hidden 3+3", "hidden 11+1"]);
  assert.deepEqual(kinds("Read \u202ethis\u202c"), ["direction 5+1", "direction 10+1"]);
  assert.deepEqual(kinds("a\u{e0041}\u{e0042}b"), ["hidden 1+2"]);
});

test("plain text, line breaks, emoji and flags hold none", () => {
  assert.deepEqual(kinds("Işık, çizgi & gölge.\r\n\tİkinci satır 👩‍🎨 ❤️‍🔥 👍🏽 🏳️‍🌈 🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f} ✍️"), []);
});

test("joiners and marks that Persian, Hindi and Arabic need are not hidden characters", () => {
  assert.deepEqual(kinds("می‌خواهم"), []);
  assert.deepEqual(kinds("क्‍ष"), []);
  assert.deepEqual(kinds("مرحبا Postbell\u200f!"), []);
  assert.deepEqual(kinds("plain\u200f text"), ["direction 5+1"]);
  assert.deepEqual(kinds("la\u200dtin"), ["hidden 2+1"]);
});

test("one that keeps an empty line is left out", () => {
  assert.deepEqual(kinds("First\n\u200b\nSecond"), []);
  assert.deepEqual(kinds("First\n\u200b\u200b\nSecond"), ["hidden 6+2"]);
});

test("a cut inside an emoji makes no hidden character", () => {
  const text = "By 👩‍🎨\u200b now";
  const hidden = hiddenIn(text);
  assert.deepEqual(hidden.map((h) => h.at), [8]);
  assert.deepEqual(piecesOf(text, hidden, 0, 5), [{ text: text.slice(0, 5) }]);
  assert.deepEqual(piecesOf(text, hidden, 5), [{ text: text.slice(5, 8) }, { hidden: hidden[0] }, { text: " now" }]);
  assert.deepEqual(piecesOf("plain", []), [{ text: "plain" }]);
});
