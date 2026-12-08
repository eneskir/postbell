import { test } from "node:test";
import assert from "node:assert/strict";
import type { RejectedPackage } from "../../core/packages.ts";
import { deriveShares, networkOf, type Account, type AccountId, type BrandId, type Share } from "../../core/shares.ts";
import { testContent } from "../../core/test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "../../core/time.ts";
import type { BrandProblem } from "../../core/today.ts";
import { setLanguage, text } from "../text.ts";
import { en } from "./en.ts";
import { tr } from "./tr.ts";

const D = (s: string) => parseDate(s) as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const today = D("2026-11-12");
const brand = "initech" as BrandId;

const SPEC = { id: "dog", title: "The dog that should not be there", platforms: ["x", "instagram-reels", "tiktok"], video: true };
const [video] = testContent(SPEC).files;
const image = testContent({ id: "storm", title: "A storm painted from memory", platforms: ["pinterest"] });
const accounts: Account[] = [
  { id: "initech-x" as AccountId, brand, network: "x", handle: "@initech", language: "en", times: { x: T("09:00") } },
  { id: "initech-instagram" as AccountId, brand, network: "instagram", handle: "@initech", language: "en", times: {} },
];
const shares = (day: LocalDate) => deriveShares({ contents: [testContent({ ...SPEC, date: day })], accounts, records: [], missingFiles: new Set(), now: at(today, T("08:00")) });
const byPlatform = (list: readonly Share[], p: Share["platform"]) => list.find((s) => s.platform === p) as Share;
const [timed, untimed, noAccount] = [byPlatform(shares(today), "x"), byPlatform(shares(today), "instagram-reels"), byPlatform(shares(today), "tiktok")];

const rejected = (why: RejectedPackage["why"]): RejectedPackage => ({ brand, dir: "2026-11-12-dog", why });
const WHYS: RejectedPackage["why"][] = [
  { code: "manifest-unreadable" },
  { code: "manifest", error: { code: "invalid-json" } },
  { code: "newer-version", version: 3 },
  { code: "brand-mismatch", brand: "globex" },
  { code: "duplicate-id", id: "dog" },
];
const problems: BrandProblem[] = [
  { brand, kind: "missing" },
  { brand, kind: "unreadable" },
  { brand, kind: "rejected", packages: WHYS.map(rejected) },
];
const named = problems.map((p, i) => [`Brand ${i + 1}`, p] as const);
const mid = at(D("2026-11-10"), T("14:20"));
const lastYear = at(D("2025-11-03"), T("09:05"));

// Sample inputs for every function of the sections English has; each list covers the function's branches.
const SAMPLES: Readonly<Record<string, readonly (readonly unknown[])[]>> = {
  codeLine: [["SETUP_APP_RUNNING"]],
  version: [["0.2.0"]],
  appInfoError: [["app-info"]],
  delay: [[5], [60], [125]],
  lateBadge: [[1], [12]],
  todaySummary: [[1, 0], [6, 1], [6, 1, 2], [1204, 0, 0]],
  nowLine: [[mid]],
  "nav.groupAdd": [["Clients"]],
  "nav.groupMenu": [["Clients"]],
  "nav.brandMenu": [["Initech"]],
  "nav.saveError": [["store-write"]],
  "store.errorBody": [["store-unreadable"]],
  "brandForm.stickerCurrent": [["Camera"]],
  "brandForm.folderTaken": [["Globex"]],
  "brandForm.dialogError": [["dialog"]],
  "brandForm.timeRow": [["@initech", "X"]],
  "removeBrand.title": [["Initech"]],
  "removeBrand.body": [[0], [1], [3]],
  "accounts.summary": [[1, 0], [5, 0], [3, 3], [5, 2]],
  "accounts.network": [["x"], ["threads"]],
  "accounts.language": [["en"], ["tr"]],
  "accounts.label": [["instagram", null], ["instagram", "tr"]],
  "accounts.twoStepShort": [[undefined], ["none"], ["app"]],
  "accounts.twoStepName": [["none"], ["app"], ["sms"], ["email"], ["key"]],
  "accounts.codesStored": [[1], [8]],
  "accounts.vaultError": [["vault"]],
  "accounts.openNetwork": [["youtube"]],
  "accounts.copyFailed": [["clipboard"]],
  "accounts.revealFailed": [["vault"]],
  "accounts.openFailed": [["open"]],
  "accounts.openLabel": [["x", "@initech"]],
  "accounts.newTitle": [["x", null], ["instagram", "en"]],
  "accounts.editTitle": [["@initech", "tiktok"]],
  "accounts.codesKeep": [[1], [8]],
  "accounts.vaultWriteFailed": [["vault"]],
  "accounts.vaultRemoveFailed": [["vault"]],
  "accounts.languageTaken": [["instagram", "@initech"]],
  "accounts.added": [["@initech"]],
  "accounts.removed": [["@initech"]],
  "removeAccount.title": [["@initech", "x"]],
  "removeAccount.body": [["x", false, null], ["instagram", true, null], ["x", false, "codes"], ["pinterest", true, "password"]],
  "settings.reminderOption": [[30], [60], [120]],
  "settings.launchAtLoginFailed": [["autostart"]],
  "settings.exported": [["postbell-2026-11-12.json"]],
  "settings.exportFailed": [["write"]],
  "settings.importFailed": [["read"]],
  "backup.last": [[mid, today], [lastYear, today]],
  "backup.saved": [[1], [4]],
  "backup.saveFailed": [["write"]],
  "backup.restored": [[1, 0], [4, 1], [4, 2]],
  "backup.restoreFailed": [["vault"]],
  "backup.pickFailed": [["dialog"]],
  "backup.reminder": [["new-account"], ["changed-password"]],
  "folder.unreadableBody": [["folder"]],
  "folder.rejected": [[1], [3]],
  "folder.rejectedItem": WHYS.map((w) => ["2026-11-12-dog", w]),
  "today.undoLabel": [["The dog that should not be there", "X"]],
  "today.next": [[at(D("2026-11-13"), T("09:00")), today], [at(D("2026-11-16"), T("18:30")), today]],
  "today.later": [[1, D("2026-11-13"), today], [5, D("2026-11-20"), today]],
  "contents.summary": [[1, 0], [12, 3]],
  "contents.shared": [[1, 3]],
  "contents.next": [[timed, today], [untimed, today], ...["2026-11-11", "2026-11-13", "2026-11-15", "2026-11-24"].map((d) => [byPlatform(shares(D(d)), "x"), today])],
  "contents.tag": [[{ kind: "late", count: 2 }], [{ kind: "file-missing" }], [{ kind: "due" }], [{ kind: "skipped" }]],
  "contents.eyebrow": [[video], [image.files[0]]],
  "contents.sharesTitle": [[1, 3]],
  "contents.shareLine": [[timed], [noAccount]],
  "contents.goLate": [["instagram-post"]],
  "contents.goNext": [["youtube-shorts"]],
  "calendar.summary": [[1, 0], [8, 3]],
  "calendar.range": [
    [D("2026-11-09"), D("2026-11-15")],
    [D("2026-11-30"), D("2026-12-06")],
    [D("2026-12-28"), D("2027-01-03")],
  ],
  "calendar.day": [[today]],
  "history.summary": [[1, 0], [1204, 31]],
  "history.day": [[today, today], [D("2026-11-11"), today], [D("2026-11-09"), today]],
  "history.marked": [["done", mid], ["skipped", mid]],
  "history.more": [[1], [1204]],
  "home.problems": [[named.slice(0, 1)], [named.slice(2)], [named]],
  "home.problemsDetail": [[named.slice(0, 1)], [named.slice(2)], [named]],
  "toast.skippedMany": [[2]],
  "toast.fileType": [[".mp4"]],
  "dev.languageLine": [["en-US", ["en-US", "tr"]]],
  "dev.stateLine": [["ok", 1], ["ok", 31]],
  "dev.contentsLine": [[1, 0, 12], [24, 2, 140]],
};

// Turkish letters, and an apostrophe that is not an English contraction («X'te», «3'ü»).
const TURKISH = /[çğıİöşüÇĞÖŞÜ]|'(?!(?:t|s|re|ll|ve|d|m)\b)/;

type Fn = (...args: readonly unknown[]) => unknown;
// Every text of English's own sections, each function called with its samples; sections still lent by Turkish are left out.
function outputs(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const visit = (path: string, v: unknown) => {
    if (typeof v === "string") out.push({ path, text: v });
    else if (Array.isArray(v)) v.forEach((x, i) => visit(`${path}[${i}]`, x));
    else if (typeof v === "function") {
      const samples = SAMPLES[path];
      assert.ok(samples, `no samples for ${path}`);
      samples.forEach((args) => visit(`${path}(${args.length})`, (v as Fn)(...args)));
    } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(path ? `${path}.${k}` : k, x);
  };
  for (const [k, v] of Object.entries(en)) if (v !== tr[k as keyof typeof tr]) visit(k, v);
  return out;
}

test("English texts carry no Turkish letters or suffixes", () => {
  const all = outputs();
  assert.ok(all.length > 300, `only ${all.length} texts`);
  assert.deepEqual(
    all.filter((o) => TURKISH.test(o.text)),
    [],
  );
});

test("every sample names a function English has", () => {
  const fns = new Set<string>();
  const visit = (path: string, v: unknown) => {
    if (typeof v === "function") fns.add(path);
    else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) visit(path ? `${path}.${k}` : k, x);
  };
  for (const [k, v] of Object.entries(en)) if (v !== tr[k as keyof typeof tr]) visit(k, v);
  assert.deepEqual(
    Object.keys(SAMPLES).filter((k) => !fns.has(k)),
    [],
  );
});

test("counts: one is singular, thousands get a comma", () => {
  assert.equal(en.todaySummary(1, 0), "1 post.");
  assert.equal(en.todaySummary(6, 1, 2), "6 posts, 1 late, 2 with no time set.");
  assert.equal(en.history.summary(1204, 31), "1,204 posts, 31 skipped.");
  assert.equal(en.history.more(1), "Show older (1 entry)");
  assert.equal(en.history.more(1204), "Show older (1,204 entries)");
  assert.equal(en.accounts.summary(5, 2), "5 accounts, 2 still to add.");
  assert.equal(en.accounts.summary(1, 1), "1 account to add.");
  assert.equal(en.settings.reminderOption(60), "After 1 hour");
  assert.equal(en.settings.reminderOption(120), "After 2 hours");
  assert.equal(en.backup.restored(4, 1), "Passwords for 4 accounts restored. 1 account in the backup isn't on this computer.");
  assert.equal(en.backup.restored(4, 2), "Passwords for 4 accounts restored. 2 accounts in the backup aren't on this computer.");
  assert.equal(en.folder.rejected(1), "1 package wasn't loaded.");
});

test("lists end with «and», without a comma before it", () => {
  assert.equal(en.removeAccount.body("x", false, null), "This account will be permanently deleted from Postbell. Nothing changes on X itself.");
  assert.equal(
    en.removeAccount.body("pinterest", true, "password"),
    "This account, its posting times and its password in the vault will be permanently deleted from Postbell. Nothing changes on Pinterest itself.",
  );
  assert.equal(
    en.removeBrand.body(1),
    "The brand, its account and its post records will be permanently deleted from Postbell. The brand's content folder and files won't be touched.",
  );
});

test("dates in the United States order", () => {
  assert.equal(en.nowLine(mid), "Tuesday, November 10 · 14:20");
  assert.equal(en.calendar.range(D("2026-11-09"), D("2026-11-15")), "November 9-15, 2026");
  assert.equal(en.calendar.range(D("2026-11-30"), D("2026-12-06")), "November 30-December 6, 2026");
  assert.equal(en.calendar.range(D("2026-12-28"), D("2027-01-03")), "December 28, 2026-January 3, 2027");
  assert.equal(en.calendar.day(today), "Thu 12");
  assert.equal(en.history.day(today, today), "Today");
  assert.equal(en.history.day(D("2026-11-11"), today), "Yesterday · Wednesday, November 11");
  assert.equal(en.history.day(D("2026-11-09"), today), "Monday, November 9");
  assert.equal(en.history.marked("done", mid), "Marked as shared on November 10 at 14:20");
  assert.equal(en.backup.last(mid, today), "Last backup: November 10");
  assert.equal(en.backup.last(lastYear, today), "Last backup: November 3, 2025");
  assert.equal(en.today.next(at(D("2026-11-13"), T("09:00")), today), "The next post is tomorrow at 09:00.");
  assert.equal(en.today.next(at(D("2026-11-16"), T("18:30")), today), "The next post is on Monday, November 16 at 18:30.");
  assert.equal(en.today.later(5, D("2026-11-20"), today), "The folder has 5 items, starting on Friday, November 20.");
});

test("a content's next post fits its cell: today, near days by name, later by short date", () => {
  const next = (d: string) => en.contents.next(byPlatform(shares(D(d)), "x"), today);
  assert.equal(en.contents.next(timed, today), "Next 09:00");
  assert.equal(en.contents.next(untimed, today), "Next --:--");
  assert.equal(next("2026-11-11"), "Yesterday 09:00");
  assert.equal(next("2026-11-13"), "Tomorrow 09:00");
  assert.equal(next("2026-11-15"), "Sunday 09:00");
  assert.equal(next("2026-11-24"), "Nov 24 09:00");
  assert.equal(en.contents.shareLine(noAccount), "TikTok · no account added");
  assert.ok(video);
  assert.equal(en.contents.eyebrow(video), "Content · Video · 0:38");
});

test("a package's rejection reads as a reason after its folder", () => {
  assert.deepEqual(
    WHYS.map((w) => en.folder.rejectedItem("2026-11-12-dog", w)),
    [
      "2026-11-12-dog: couldn't read the package info",
      "2026-11-12-dog: the package info is missing or damaged",
      "2026-11-12-dog: the package needs a newer version of Postbell",
      "2026-11-12-dog: made for another brand (ID globex)",
      "2026-11-12-dog: another package has the same content ID (dog)",
    ],
  );
  assert.equal(en.home.problems(named.slice(0, 1)), "Brand 1: folder not found.");
  assert.equal(en.home.problems(named), "Postbell can't show 3 brands: Brand 1, Brand 2, Brand 3.");
});

test("both English styles show the English text, Turkish the Turkish one", () => {
  assert.equal(setLanguage("en-US"), "en-US");
  assert.equal(text.page.home, "Home");
  assert.equal(setLanguage("en-GB"), "en-GB");
  assert.equal(text.page.home, "Home");
  assert.equal(setLanguage("tr"), "tr");
  assert.equal(text.page.home, "Ana sayfa");
});
