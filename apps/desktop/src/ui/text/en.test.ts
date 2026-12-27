import { test } from "node:test";
import assert from "node:assert/strict";
import type { RejectedPackage } from "../../core/packages.ts";
import { deriveShares, networkOf, type Account, type AccountId, type BrandId, type Share } from "../../core/shares.ts";
import { testContent } from "../../core/test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "../../core/time.ts";
import type { BrandProblem } from "../../core/today.ts";
import { setLanguage, text } from "../text.ts";
import { en, enGB } from "./en.ts";
import type { Preview } from "../../core/preview.ts";
const grid = (network: "x" | "bluesky" | "facebook", count: number): Preview => ({ kind: "grid", network, count, ratio: 1, columns: 1, rows: [1], cells: [], more: count > 5 ? count - 4 : null });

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
const atToday = at(today, T("14:20"));
const yesterday = at(D("2026-11-11"), T("21:40"));
const [still] = image.files;

// Sample inputs for every English function; each list covers the function's branches.
const SAMPLES: Readonly<Record<string, readonly (readonly unknown[])[]>> = {
  codeLine: [["SETUP_APP_RUNNING"]],
  version: [["0.2.0"]],
  appInfoError: [["app-info"]],
  "look.swatch": [["Background"]],
  "look.logoFailed": [["folder-missing"]],
  delay: [[5], [60], [125]],
  lateBadge: [[1], [12]],
  "nav.lateTip": [["Initech", 1]],
  pendingBadge: [[3], [1204]],
  "page.goApproval": [[], [4]],
  todaySummary: [[1, 0], [6, 1], [6, 1, 2], [1204, 0, 0]],
  time: [[T("00:05")], [T("14:20")]],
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
  "board.removeFailed": [["board-write"]],
  "board.sent": [[1, "Initech", true], [3, "General", false]],
  "board.findCount": [[0, 0], [2, 5]],
  "board.requestText": [["card", "Teaser", "General", "general", "u-1"], ["frame", "Week 1", "Initech", "initech", "f-1"]],
  "removeBrand.body": [[0], [1], [3]],
  "accounts.summary": [[1, 0], [5, 0], [3, 3], [5, 2]],
  "accounts.network": [["x"], ["threads"], ["facebook"]],
  "accounts.via": [["instagram"], ["facebook"]],
  "accounts.profile": [[{ browser: "brave", name: "Initech" }], [{ browser: "edge", name: null }]],
  "share.opensIn": [[{ browser: "brave", name: "Initech" }], [{ browser: "edge", name: null }]],
  "accounts.language": [["en"], ["tr"]],
  "accounts.label": [["instagram", null], ["instagram", "tr"]],
  "accounts.twoStepShort": [[undefined], ["none"], ["app"]],
  "accounts.twoStepName": [["none"], ["app"], ["sms"], ["email"], ["key"]],
  "accounts.codesStored": [[1], [8]],
  "accounts.vaultError": [["vault"]],
  "accounts.openNetwork": [["youtube"]],
  "toast.textDropped": [["x"], ["threads"], ["bluesky"]],
  "accounts.copyFailed": [["clipboard"]],
  "accounts.revealFailed": [["vault"]],
  "accounts.openFailed": [["open"]],
  "accounts.openLabel": [["x", "@initech"]],
  "accounts.newTitle": [["x", null], ["instagram", "en"], ["facebook", null]],
  "accounts.editTitle": [["@initech", "tiktok"], ["Initech", "facebook"]],
  "accounts.codesKeep": [[1], [8]],
  "accounts.vaultWriteFailed": [["vault"]],
  "accounts.vaultRemoveFailed": [["vault"]],
  "accounts.languageTaken": [["instagram", "@initech"]],
  "accounts.added": [["@initech"]],
  "accounts.removed": [["@initech"]],
  "foreign.line": [["Globex", "@globex"]],
  "hidden.label": [["hidden", 1], ["direction", 1], ["hidden", 3]],
  "hidden.note": [[1], [3]],
  "repeat.line": [["The dog that should not be there", "x", mid]],
  "help.request": [["brand-rules"], ["carousel-pages"], ["news-collector"], ["phone-alerts"]],
  "rules.now": [["Short and warm."]],
  "snippets.removed": [["Signature"]],
  "removeAccount.title": [["@initech", "x"]],
  "removeAccount.body": [["x", false, null], ["instagram", true, null], ["x", false, "codes"], ["pinterest", true, "password"]],
  "settings.reminderOption": [[30], [60], [120]],
  "settings.launchAtLoginFailed": [["autostart"]],
  "settings.removeAllFailed": [["data-write"]],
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
  "accounts.optional": [["Email"]],
  "today.next": [[at(D("2026-11-13"), T("09:00")), today], [at(D("2026-11-13"), T("09:00")), today, "Initech"], [at(D("2026-11-16"), T("18:30")), today]],
  "today.later": [[1], [5]],
  "contents.summary": [[1, 0], [12, 3]],
  "contents.shared": [[1, 3, 0], [1, 3, 2]],
  "contents.next": [[timed, today], [untimed, today], ...["2026-11-11", "2026-11-13", "2026-11-15", "2026-11-24"].map((d) => [byPlatform(shares(D(d)), "x"), today])],
  "contents.tag": [[{ kind: "late", count: 2 }], [{ kind: "file-missing" }], [{ kind: "due" }], [{ kind: "stale" }], [{ kind: "skipped" }]],
  "contents.eyebrow": [[video], [image.files[0]], [null]],
  "contents.sharesTitle": [[1, 3]],
  "contents.shareLine": [[timed], [noAccount]],
  "contents.goLate": [["instagram-post"]],
  "contents.goNext": [["youtube-shorts"]],
  "calendar.summary": [[1, 0], [8, 3]],
  "calendar.waiting": [[1], [7]],
  "calendar.range": [
    [D("2026-11-09"), D("2026-11-15")],
    [D("2026-11-30"), D("2026-12-06")],
    [D("2026-12-28"), D("2027-01-03")],
  ],
  "calendar.day": [[today]],
  "history.summary": [[1, 0], [1204, 31]],
  "history.day": [[today, today], [D("2026-11-11"), today], [D("2026-11-09"), today]],
  "history.marked": [["done", mid], ["skipped", mid], ["scheduled", mid]],
  "history.more": [[1], [1204]],
  "history.postLabel": [["The dog that should not be there", "X"]],
  "history.menuLabel": [["The dog that should not be there", "X"]],
  "history.noResults": [["globex"]],
  "board.imageFailed": [["photo.heic"]],
  "history.csv.file": [["2026-12-19"]],
  "tray.status": [[0, null], [2, null], [0, { time: "2:15 PM", format: "TikTok" }], [12, { time: "2:15 PM", format: "Instagram Reels" }]],
  "share.linkProblem": [["x", "other-site"], ["threads", "not-link"], ["facebook", "too-long"]],
  "home.problems": [[named.slice(0, 1)], [named.slice(2)], [named]],
  "home.problemsDetail": [[named.slice(0, 1)], [named.slice(2)], [named]],
  "toast.skippedMany": [[2]],
  "post.newOn": [["2026-11-12"]],
  "post.dropDay": [["2026-11-12"]],
  "post.refused": [[["notes.pdf"]], [["notes.pdf", "a.psd", "b.ai"]]],
  "post.file": [[1, 1, "poster.png"], [2, 3, "poster.png"]],
  "post.removeFile": [["poster.png"]],
  "post.only": [["x", true], ["instagram", false]],
  "post.insert": [["Signature"]],
  "post.account": [["x", "@initech"], ["facebook", null]],
  "post.needs": [["media"], ["video"]],
  "post.count": [[120, 280], [1204, null]],
  "post.dayName": [["2026-11-12", "2026-11-12"], ["2026-11-13", "2026-11-12"], ["2026-11-20", "2026-11-12"]],
  "post.dayLabel": [["2026-11-12", "2026-11-12", true], ["2026-11-13", "2026-11-12", false]],
  "post.month": [["2026-11-12"]],
  "post.problem": [[{ field: "networks", code: "none" }], [{ field: "title", code: "empty" }], [{ field: "text", code: "empty" }], [{ field: "text", code: "long", network: null }], [{ field: "text", code: "long", network: "x" }]],
  "post.failed": ["post-read-only", "post-disk-full", "post-changed", "file-missing", "post-write"].map((c) => [c]),
  "post.notApproved": [["package-changed"]],
  "post.added": [["2026-11-12"]],
  "post.unmade": [[{ code: "font" }], [{ code: "logo" }], [{ code: "failed" }], [{ code: "photo", name: "IMG_2041.jpg" }]],
  "post.pagesMade": [[1], [3]],
  "post.notUndone": [["started"], ["decided"]],
  "post.removeTitle": [["The hidden dog"]],
  "post.removeFailed": [["post-read-only"], ["post-write"]],
  "toast.fileType": [[".mp4"]],
  "dev.languageLine": [["en-US", ["en-US", "tr"]]],
  "dev.stateLine": [["ok", 1], ["ok", 31]],
  "dev.contentsLine": [[1, 0, 12], [24, 2, 140]],
  "approval.summary": [[1, 0, 0], [12, 3, 1]],
  "approval.week": [[D("2026-11-09"), 0, today], [D("2026-11-16"), 1, today], [D("2026-11-23"), 2, today], [D("2026-12-28"), 7, today]],
  "approval.tally": [[{ approved: 2, pending: 1, revision: 1, held: 1 }], [{ approved: 0, pending: 3, revision: 2, held: 0 }]],
  "approval.mix": [[{ "public-domain": 3, own: 1, recent: 0 }], [{ "public-domain": 0, own: 0, recent: 2 }]],
  "approval.move.to": [[D("2026-11-23")]],
  "approval.move.months": [[D("2026-11-09"), D("2026-12-06")], [D("2026-02-02"), D("2026-02-22")]],
  "approval.move.day": [[D("2026-11-20"), true], [D("2026-11-23"), false]],
  "approval.move.moved": [[D("2026-11-23")]],
  "approval.move.failed": [["decision-changed"], ["folder-write"]],
  "approval.card.eyebrow": [[D("2026-11-22"), ["x", "instagram"]], [D("2026-11-22"), ["x", "instagram", "tiktok"]]],
  "approval.card.meta": [["public-domain", { kind: "approved" }], [null, { kind: "revision" }], ["recent", { kind: "unchecked", code: "folder-read" }]],
  "approval.card.work": [[1, { title: "Entrance Ticket (Mz 456)", year: 1922 }], [2, { title: "Untitled" }]],
  "approval.card.page": [[1, "Look under the bridge"], [2, null]],
  "approval.card.credit": [[{ maker: "Firstname Lastname", source: "A museum" }, "public-domain"], [{ maker: "Firstname Lastname" }, null]],
  "approval.card.section": [["x"], ["youtube"], ["instagram-post"]],
  "approval.card.post": [["x"], ["instagram-reels"], ["threads"], ["bluesky"], ["facebook"]],
  "approval.card.reply": [["x", 0], ["bluesky", 2], ["threads", 1]],
  "approval.card.pages": [["instagram-post", [still, still]], ["x", [still, still]], ["tiktok", [video]], ["instagram-reels", [video, still]]],
  "approval.card.pageCount": [["instagram-post", [still, still], 20], ["x", [still, still], null], ["tiktok", [video], null], ["instagram-post", Array(21).fill(still), 20]],
  "approval.card.missing": [[["source"]], [["year", "source"]], [["maker", "title", "year", "source"]]],
  "approval.card.odd": [[[4]], [[4, 7]]],
  "approval.card.crop.button": [[4]],
  "approval.card.crop.cropped": [[[4]], [[4, 7]]],
  "approval.card.crop.title": [[4]],
  "approval.card.previewHint": [[grid("x", 1)], [grid("x", 2)], [grid("x", 3)], [grid("bluesky", 4)], [grid("facebook", 2)], [grid("facebook", 3)], [grid("facebook", 4)], [grid("facebook", 5)], [grid("facebook", 11)], [{ kind: "row", files: [] }], [{ kind: "profile", first: still }]],
  "approval.card.alt": [
    [{ role: "cover", n: null, part: null }, ["instagram"], ["x"]],
    [{ role: "work", n: 1, part: 2 }, ["x", "instagram"], []],
    [{ role: "work", n: 1, part: null }, ["x", "instagram", "threads"], []],
    [{ role: "cover", n: null, part: null }, ["instagram", "threads", "facebook"], ["x", "bluesky"]],
  ],
  "approval.card.over": [[{ photos: { n: 5, max: 4 }, hashtags: { n: 6, max: 5 }, length: { n: 301, max: 280 } }], [{ photos: null, hashtags: null, length: { n: 96, max: null } }]],
  "approval.card.oneTopic": [[{ n: 5, max: 1 }]],
  "approval.card.count": [
    [{ photos: { n: 3, max: 4 }, hashtags: null, length: { n: 113, max: 280 } }],
    [{ photos: null, hashtags: { n: 5, max: 5 }, length: { n: 590, max: 2200 } }],
    [{ photos: null, hashtags: null, length: { n: 96, max: null } }],
    [{ photos: null, hashtags: null, length: { n: 1, max: null } }],
    [{ pages: { n: 11, images: true }, photos: null, hashtags: { n: 5, max: 1 }, length: { n: 144, max: 500 } }],
    [{ pages: { n: 1, images: false }, photos: null, hashtags: null, length: { n: 519, max: null } }],
    [{ photos: { n: 4, max: null }, hashtags: null, length: { n: 128, max: 300 } }],
    [{ photos: { n: 1, max: null }, hashtags: null, length: { n: 204, max: 300 } }],
  ],
  "approval.skip.skip": [["x"], ["youtube"]],
  "approval.skip.line": [["instagram-post"]],
  "approval.skip.only": [[["x"]], [["x", "instagram-post"]], [["x", "tiktok", "youtube"]]],
  "approval.skip.failed": [["x", true], ["x", false]],
  "approval.changed.title": [["approved"], ["revision"], ["opened"]],
  "approval.changed.before": [["approved"], ["revision"], ["opened"]],
  "approval.changed.body": [
    [{ since: "approved", summary: { pictures: 1, videos: 0, texts: 2, other: true } }],
    [{ since: "revision", summary: { pictures: 0, videos: 1, texts: 0, other: false } }],
    [{ since: "approved", summary: null }],
  ],
  "approval.changed.pages": [[[{ role: "cover", n: null, part: null }, { role: "note", n: 2, part: null }]]],
  "approval.history.line": [["approved"], ["revision"], ["held"], ["undo"]],
  "approval.history.meta": [[atToday, today, 2], [mid, today, null], [lastYear, today, 1]],
  "approval.history.note": [["Image 2", "Too dark"]],
  "approval.page.larger": [[900], [1250]],
  "approval.page.write": [["Whole photo"]],
  "approval.page.textless": [[[1]], [[1, 2, 3]]],
  "approval.page.unfinished": (["number", "photo", "font", "logo"] as const).map((why) => [3, why]),
  "approval.page.lost": [[[1]], [[1, 2, 3]]],
  "approval.page.lostText": [[2]],
  "approval.changed.whileOpen": [
    [[], true],
    [[{ kind: "file", name: { role: "page", n: 2, part: null } }], false],
    [[{ kind: "file", name: { role: "page", n: 2, part: null } }, { kind: "file", name: { role: "page", n: 4, part: null } }], true],
    [[{ kind: "file", name: { role: "cover", n: null, part: null } }, { kind: "work", n: 2 }], false],
  ],
  "approval.large.open": [["Page 3"]],
  "approval.large.of": [
    [{ n: 3, place: { kind: "file", name: { role: "page", n: 3, part: null } } }, "Page 3", 6],
    [{ n: 3, place: { kind: "work", n: 2 } }, "Image 2", 6],
  ],
  "approval.large.notes": [[1], [3]],
  "approval.large.backToAll": [[true], [false]],
  "approval.large.check": [
    ...(["text", "number", "credit"] as const).flatMap((part) => [[{ code: "overflow", part }], [{ code: "contrast", part, value: 3.2 }]]),
    [{ code: "credit" }],
    [{ code: "cut", value: 12 }],
    [{ code: "covered", value: 12 }],
    [{ code: "soft", value: 1.6 }],
    [{ code: "small-photo", value: 340 }],
  ],
  "approval.notes.place": [
    [{ kind: "content" }],
    [{ kind: "work", n: 2 }],
    [{ kind: "file", name: { role: "page", n: 3, part: null } }],
    [{ kind: "file", name: { role: "main", n: 2, part: null } }],
    [{ kind: "title", platform: "youtube" }],
    [{ kind: "text", platform: "x" }],
    [{ kind: "text", platform: "instagram-post" }],
    [{ kind: "reply", platform: "x", reply: 0 }],
    [{ kind: "alt", name: { role: "cover", n: null, part: null }, networks: ["instagram"], others: ["x"] }],
    [{ kind: "text", platform: "threads" }],
    [{ kind: "reply", platform: "threads", reply: 0 }],
    [{ kind: "reply", platform: "bluesky", reply: 0 }],
  ],
  "approval.notes.pending": [[1, []], [3, []], [0, [3]], [0, [1, 3]], [2, [1, 3, 5]]],
  "approval.decision.reading": [[2, 1204]],
  "approval.decision.blocked": [
    [{ kind: "works", works: [{ n: 3, fields: ["source"] }] }],
    [{ kind: "works", works: [{ n: 3, fields: ["year", "source"] }] }],
    [{ kind: "works", works: [{ n: 1, fields: ["source"] }, { n: 3, fields: ["maker"] }] }],
    [{ kind: "no-works" }],
  ],
  "approval.decision.decided": [["approved", atToday, today], ["revision", yesterday, today], ["held", mid, today], ["approved", lastYear, today]],
  "approval.decision.why": [
    ...["decision-read-only", "decision-disk-full", "decision-changed", "package-changed", "decision-nothing-to-undo", "decision-invalid", "folder-read", "decision-rows"].map((c) => [c]),
    ["folder-write"],
  ],
  "notify.due": [["@initech", "x"]],
  "notify.late": [[30, "@initech", "instagram-reels"], [60, "@initech", "x"], [120, "@initech", "tiktok"]],
  "notify.format": [["instagram-post"]],
  "notify.digest": [[1], [4]],
  "share.eyebrow": [[timed], [untimed], [noAccount]],
  "share.copyFiles": [[1], [3]],
  "share.dragOut": [[1], [3]],
  "share.dragHint": [[1], [3]],
  "session.eyebrow": [[1, 6, timed], [2, 6, noAccount]],
  "session.when": [[timed.plannedAt], [untimed.plannedAt]],
  "session.shortWhen": [[timed.plannedAt], [untimed.plannedAt]],
  "session.endBody": [[0], [1], [6]],
  "share.late": [[5], [125]],
  "share.done": [[T("09:00")]],
  "share.skipped": [[T("09:00")]],
  "share.noTimeNotice": [["instagram-reels"]],
  "share.fileLine": [[video, 4_200_000], [still, 812_000], [still, 512], [video, null]],
  "share.open": [["@initech", "instagram-post"]],
  "share.accountCheck": [["@initech", "youtube-shorts"]],
  "share.checks.failed": [
    [{ measure: "hashtags", value: 7, max: 5, effect: "extra-hidden" }],
    [{ measure: "ratio", value: 16 / 9, effect: "not-short" }],
    [{ measure: "ratio", value: 3, min: 0.5, max: 1.91, effect: "refused" }],
    [{ measure: "duration", value: 2, min: 3, max: 60, effect: "refused" }],
    [{ measure: "size", value: 300 * 1024 ** 2, max: 250 * 1024 ** 2, effect: "may-refuse" }],
    [{ measure: "text", value: 3000, max: 2200, effect: "cut" }],
    [{ measure: "short-side", value: 480, min: 720, effect: "may-refuse" }],
    [{ measure: "hashtags", value: 40, max: 30, effect: "all-ignored" }],
  ],
  "share.checks.passed": [[["text"]], [["text", "hashtags", "size"]]],
  "share.checks.aiLabel": [
    [{ name: "AI-generated content", control: "setting", phoneOnly: false, source: "" }],
    [{ name: "Made with AI", control: "question", phoneOnly: true, source: "" }],
    [{ name: "AI label", control: "toggle", phoneOnly: false, source: "" }],
  ],
  "share.addAccount": [["youtube-shorts"]],
  "share.noAccount": [["instagram-reels"]],
  "share.mediaNeeded": [["instagram-post"], ["tiktok"]],
  "share.returned": [["instagram-reels"]],
  "share.moved": [["x", timed.plannedAt, untimed.plannedAt], ["instagram-reels", untimed.plannedAt, timed.plannedAt]],
  "share.edited": [["x"], ["instagram-reels"]],
  "share.steps.prepare": [[1]],
  "share.steps.post": [[2, 2]],
  "share.steps.reply": [[3, 1]],
  "share.steps.share": [[2]],
  "share.steps.mark": [[5]],
  "share.threadHint": [[2, 3], [3, 3], [2, 2], [5, 5], [10, 11]],
  "share.replyHint": [[1], [2], [6]],
  "share.item": [[{ kind: "image", n: 5 }], [{ kind: "page", n: 11 }], [{ kind: "video", n: null }], [{ kind: "video-cover", n: null }]],
  "share.missingFiles": [[[{ kind: "image", n: 3 }]], [[{ kind: "page", n: 2 }, { kind: "page", n: 3 }]], [[{ kind: "page", n: 1 }, { kind: "page", n: 6 }, { kind: "page", n: 10 }]], [[{ kind: "video", n: null }, { kind: "video-cover", n: null }]]],
  "share.openPage": [["Initech"]],
  "share.checks.page": [["Initech"]],
  "share.checks.pageSwitches": [[false], [true]],
  "share.checks.noCrosspost": [["threads"], ["instagram-post"]],
  "share.checks.uploaded": [[false], [true]],
  "share.checks.language": [["en", true], ["tr", false]],
  "setup.version": [["0.2.0"]],
  "setup.updateTitle": [["0.1.3"], [""]],
  "setup.updateLine": [["0.2.0"]],
  "setup.sameTitle": [["0.2.0"]],
  "setup.newerLine": [["0.3.0", "0.2.0"]],
  "setup.removedLine": [[true], [false]],
  "setup.error": [[false, "SETUP_APP_RUNNING"], [true, "UNINSTALL_DIR_LOCKED"], [false, "SETUP_UNKNOWN"], [true, "UNINSTALL_UNKNOWN"]],
  "setup.stateLine": [["SETUP_STATE_INVALID"]],
};

// Turkish letters, and an apostrophe that is not an English contraction («X'te», «3'ü»).
const TURKISH = /[çğıİöşüÇĞÖŞÜ]|'(?!(?:t|s|re|ll|ve|d|m)\b)/;

type Fn = (...args: readonly unknown[]) => unknown;
// Every text of one English, each function called with its samples.
function outputs(language: typeof en | typeof enGB): { path: string; text: string }[] {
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
  visit("", language);
  return out;
}

test("English texts carry no Turkish letters or suffixes", () => {
  const all = [...outputs(en), ...outputs(enGB)];
  assert.ok(all.length > 600, `only ${all.length} texts`);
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
  visit("", en);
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
  assert.equal(en.settings.reminderOption(60), "After 1 hr");
  assert.equal(en.settings.reminderOption(120), "After 2 hr");
  assert.equal(en.backup.restored(4, 1), "Passwords for 4 accounts restored. 1 account in the backup isn't on this computer.");
  assert.equal(en.backup.restored(4, 2), "Passwords for 4 accounts restored. 2 accounts in the backup aren't on this computer.");
  assert.equal(en.folder.rejected(1), "1 package not loaded.");
});

test("lists end with «and», without a comma before it", () => {
  assert.equal(en.removeAccount.body("x", false, null), "This account will be permanently deleted from Postbell. Nothing\u00a0changes on X itself.");
  assert.equal(
    en.removeAccount.body("pinterest", true, "password"),
    "This account, its posting times and its password in the vault will be permanently deleted from Postbell. Nothing\u00a0changes on Pinterest itself.",
  );
  assert.equal(
    en.removeBrand.body(1),
    "The brand, its account with any saved passwords, its History and its Board will be\u00a0permanently deleted from Postbell. The brand's content folder and files won't be touched.",
  );
});

test("dates in the United States order", () => {
  assert.equal(en.nowLine(mid), "Tuesday, November 10 · 2:20 PM");
  assert.equal(en.calendar.range(D("2026-11-09"), D("2026-11-15")), "November 9-15, 2026");
  assert.equal(en.calendar.range(D("2026-11-30"), D("2026-12-06")), "November 30-December 6, 2026");
  assert.equal(en.calendar.range(D("2026-12-28"), D("2027-01-03")), "December 28, 2026-January 3, 2027");
  assert.equal(en.calendar.day(today), "Thu 12");
  assert.equal(en.history.day(today, today), "Today");
  assert.equal(en.history.day(D("2026-11-11"), today), "Yesterday · Wednesday, November 11");
  assert.equal(en.history.day(D("2026-11-09"), today), "Monday, November 9");
  assert.equal(en.history.marked("done", mid), "Marked as shared on November 10 at 2:20 PM");
  assert.equal(en.backup.last(mid, today), "Last backup: November 10");
  assert.equal(en.backup.last(lastYear, today), "Last backup: November 3, 2025");
  assert.equal(en.today.next(at(D("2026-11-13"), T("09:00")), today), "The next post is tomorrow at 9:00 AM.");
  assert.equal(en.today.next(at(D("2026-11-16"), T("18:30")), today), "The next post is on Monday, November 16 at 6:30 PM.");
  assert.equal(en.today.next(at(D("2026-11-13"), T("09:00")), today, "Initech"), "The next post, for Initech, is tomorrow at 9:00 AM.");
  assert.equal(en.today.later(5), "The folder has 5 items.");
});

test("times in the United States: AM and PM, midnight and noon are 12", () => {
  assert.deepEqual(
    ["00:00", "00:05", "09:00", "11:59", "12:00", "12:30", "13:00", "23:59"].map((t) => en.time(T(t))),
    ["12:00 AM", "12:05 AM", "9:00 AM", "11:59 AM", "12:00 PM", "12:30 PM", "1:00 PM", "11:59 PM"],
  );
  assert.equal(en.meridiem, true);
  assert.equal(en.brandForm.timeInvalid, "Enter a time between 12:00 AM and 11:59 PM.");
  assert.equal(en.share.done(T("00:00")), "Shared · 12:00 AM");
  assert.equal(en.nowLine(at(today, T("12:00"))), "Thursday, November 12 · 12:00 PM");
});

test("dates and times in the United Kingdom order: day before month, no comma, 24 hours", () => {
  const uk = enGB;
  assert.equal(uk.locale, "en-GB");
  assert.deepEqual(
    ["00:00", "09:05", "12:00", "14:20"].map((t) => uk.time(T(t))),
    ["00:00", "09:05", "12:00", "14:20"],
  );
  assert.equal(uk.meridiem, false);
  assert.equal(uk.brandForm.timeInvalid, "Enter a time between 00:00 and 23:59.");
  assert.equal(uk.nowLine(mid), "Tuesday 10 November · 14:20");
  assert.equal(uk.calendar.range(D("2026-11-09"), D("2026-11-15")), "9-15 November 2026");
  assert.equal(uk.calendar.range(D("2026-11-30"), D("2026-12-06")), "30 November-6 December 2026");
  assert.equal(uk.calendar.range(D("2026-12-28"), D("2027-01-03")), "28 December 2026-3 January 2027");
  assert.equal(uk.calendar.day(today), "Thu 12");
  assert.equal(uk.history.day(today, today), "Today");
  assert.equal(uk.history.day(D("2026-11-11"), today), "Yesterday · Wednesday 11 November");
  assert.equal(uk.history.day(D("2026-11-09"), today), "Monday 9 November");
  assert.equal(uk.history.marked("done", mid), "Marked as shared on 10 November at 14:20");
  assert.equal(uk.backup.last(mid, today), "Last backup: 10 November");
  assert.equal(uk.backup.last(lastYear, today), "Last backup: 3 November 2025");
  assert.equal(uk.today.next(at(D("2026-11-13"), T("09:00")), today), "The next post is tomorrow at 09:00.");
  assert.equal(uk.today.next(at(D("2026-11-16"), T("18:30")), today), "The next post is on Monday 16 November at 18:30.");
  assert.equal(uk.contents.next(timed, today), "Next 09:00");
  assert.equal(uk.contents.next(byPlatform(shares(D("2026-11-24")), "x"), today), "24 Nov 09:00");
  assert.equal(uk.approval.week(D("2026-11-09"), 0, today), "This week · 9-15 November");
  assert.equal(uk.approval.week(D("2026-11-30"), 2, today), "30 November-6 December");
  assert.equal(uk.approval.week(D("2026-12-28"), 6, today), "28 December 2026-3 January 2027");
  assert.equal(uk.approval.card.eyebrow(D("2026-11-22"), ["x", "instagram", "tiktok"]), "Sun 22 Nov · 3 platforms");
  assert.equal(uk.approval.decision.decided("approved", atToday, today), "You approved it today at 14:20.");
  assert.equal(uk.approval.decision.decided("held", yesterday, today), "You put it on hold yesterday at 21:40.");
  assert.equal(uk.approval.decision.decided("held", mid, today), "You put it on hold on 10 November at 14:20.");
  assert.equal(uk.approval.decision.decided("revision", lastYear, today), "You requested changes on 3 November 2025 at 09:05.");
  assert.equal(uk.approval.history.meta(mid, today, 2), "10 November at 14:20 · version 2");
});

test("the two Englishes differ only where a date or a time is written", () => {
  const [us, uk] = [outputs(en), outputs(enGB)];
  assert.deepEqual(
    us.map((o) => o.path),
    uk.map((o) => o.path),
  );
  const DATED = /[0-9]{1,2}:[0-9]{2}|(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]|^en-/;
  assert.deepEqual(
    us.filter((o, i) => o.text !== uk[i]?.text && !DATED.test(o.text)).map((o) => `${o.path}: ${o.text}`),
    [],
  );
});

test("a content's next post fits its cell: today, near days by name, later by short date", () => {
  const next = (d: string) => en.contents.next(byPlatform(shares(D(d)), "x"), today);
  assert.equal(en.contents.next(timed, today), "Next 9:00 AM");
  assert.equal(en.contents.next(untimed, today), "Next --:--");
  assert.equal(en.contents.next({ ...timed, status: { kind: "late", lateByMin: 45 } }, today), "Late 9:00 AM");
  assert.equal(next("2026-11-11"), "Yesterday 9:00 AM");
  assert.equal(next("2026-11-13"), "Tomorrow 9:00 AM");
  assert.equal(next("2026-11-15"), "Sunday 9:00 AM");
  assert.equal(next("2026-11-24"), "Nov 24 9:00 AM");
  assert.equal(en.contents.shareLine(noAccount), "TikTok · no account added");
  assert.ok(video);
  assert.equal(en.contents.eyebrow(video), "Content · Video · 0:38");
  assert.equal(en.contents.eyebrow(null), "Content · Text");
  assert.equal(en.share.mediaNeeded("instagram-post"), "Instagram needs an image or a video. This post has none.");
});

test("a package's rejection reads as a reason after its folder", () => {
  assert.deepEqual(
    WHYS.map((w) => en.folder.rejectedItem("2026-11-12-dog", w)),
    [
      "2026-11-12-dog: couldn't read the package info",
      "2026-11-12-dog: the package info isn't valid JSON",
      "2026-11-12-dog: the package needs a newer version of Postbell",
      "2026-11-12-dog: made for another brand (ID globex)",
      "2026-11-12-dog: another package has the same content ID (dog)",
    ],
  );
  assert.equal(en.home.problems(named.slice(0, 1)), "Brand 1: folder not found.");
  assert.equal(en.home.problems(named), "Brand 1: folder not found. Brand 2: couldn't read the folder. Brand 3: 5 packages not loaded.");
});

test("approval reads in English order: weeks, days, decisions", () => {
  assert.equal(en.approval.week(D("2026-11-09"), 0, today), "This week · November 9-15");
  assert.equal(en.approval.week(D("2026-11-30"), 2, today), "November 30-December 6");
  assert.equal(en.approval.week(D("2026-12-28"), 6, today), "December 28, 2026-January 3, 2027");
  assert.equal(en.approval.card.eyebrow(D("2026-11-22"), ["x", "instagram", "tiktok"]), "Sun, Nov 22 · 3 platforms");
  assert.equal(en.approval.summary(12, 3, 1), "12 items, 3 awaiting approval, 1 with changes requested.");
  assert.equal(en.approval.tally({ approved: 2, pending: 0, revision: 1, held: 1 }), "2 approved, 1 with changes requested, 1 on hold");
  assert.equal(en.approval.mix({ "public-domain": 5, own: 1, recent: 2 }), "5 public domain, 1 own work, 2 recent works");
  assert.equal(en.approval.decision.decided("approved", atToday, today), "You approved it today at 2:20 PM.");
  assert.equal(en.approval.decision.decided("held", yesterday, today), "You put it on hold yesterday at 9:40 PM.");
  assert.equal(en.approval.decision.decided("held", mid, today), "You put it on hold on November 10 at 2:20 PM.");
  assert.equal(en.approval.decision.decided("revision", lastYear, today), "You requested changes on November 3, 2025 at 9:05 AM.");
  assert.equal(en.approval.history.meta(mid, today, 2), "November 10 at 2:20 PM · version 2");
  assert.equal(en.approval.skip.only(["x", "instagram-post", "youtube"]), "If you approve, it'll only be shared on X, Instagram and YouTube.");
  assert.deepEqual([en.approval.changed.before("approved"), en.approval.changed.before("revision")], ["The version you approved", "The version you asked to change"]);
  assert.equal(
    en.approval.changed.body({ since: "approved", summary: { pictures: 1, videos: 0, texts: 2, other: true }, pictures: new Set<string>(), more: false, works: new Set(), pages: new Map(), texts: new Map() }),
    "The producer changed 1 image, 2 pieces of text and other details. It\u00a0won't be shared until you approve it again.",
  );
  assert.equal(en.approval.card.count({ target: { kind: "content" }, text: "", length: { n: 590, max: 2200 }, photos: null, hashtags: { n: 5, max: 5 } } as never), "5 / 5 hashtags · 590 / 2,200");
});

test("share panel checks name the measure, the value and what happens", () => {
  assert.equal(en.share.checks.failed({ measure: "hashtags", value: 7, max: 5, effect: "extra-hidden" }), "Hashtags 7 / 5: the rest aren't shown.");
  assert.equal(en.share.checks.failed({ measure: "ratio", value: 3, min: 0.5, max: 1.91, effect: "refused" }), "Aspect ratio 3:1 (allowed 1:2 to 1.91:1): it won't upload.");
  assert.equal(en.share.checks.failed({ measure: "duration", value: 2, min: 3, max: 60, effect: "refused" }), "Length 0:02 / at least 0:03: it won't upload.");
  assert.equal(en.share.checks.failed({ measure: "short-side", value: 480, min: 720, effect: "may-refuse" }), "Resolution 480p / at least 720p: it may not upload.");
  assert.deepEqual([en.share.addAccount("x"), en.share.addAccount("instagram-reels"), en.share.addAccount("tiktok")], ["Add an X account", "Add an Instagram account", "Add a TikTok account"]);
  assert.equal(en.share.checks.passed(["text"]), "Text is within limits.");
  assert.equal(en.share.checks.passed(["text", "hashtags", "size"]), "Text, hashtags and size are within limits.");
  assert.ok(video);
  assert.equal(en.share.fileLine(still as never, 812_000), `${still?.path.split("/").at(-1)} · ${still?.width} x ${still?.height} · 793 KB`);
  assert.equal(en.share.fileLine(video, 4_200_000).split(" · ").at(-1), "4 MB");
  assert.equal(en.notify.late(120, "@initech", "tiktok"), "2 hr late: @initech · TikTok");
  assert.equal(en.notify.late(30, "@initech", "x"), "30 min late: @initech · X");
});

test("both English styles show the English text, Turkish the Turkish one", () => {
  const shown = () => [text.page.home, text.locale, text.time(T("14:20")), text.meridiem, text.nowLine(mid)];
  setLanguage("en-US");
  assert.deepEqual(shown(), ["Home", "en-US", "2:20 PM", true, "Tuesday, November 10 · 2:20 PM"]);
  setLanguage("en-GB");
  assert.deepEqual(shown(), ["Home", "en-GB", "14:20", false, "Tuesday 10 November · 14:20"]);
  setLanguage("tr");
  assert.deepEqual(shown(), ["Ana sayfa", "tr-TR", "14:20", false, "10 Kasım Salı · 14:20"]);
});

test("the card names Threads, Bluesky and Facebook texts, their counts and an alt text's networks", () => {
  const c = en.approval.card;
  assert.deepEqual(
    [c.post("threads"), c.reply("threads", 1), c.post("bluesky"), c.reply("bluesky", 0), c.post("facebook")],
    ["Post 1", "Post 3", "Post", "Reply 1", "Caption"],
  );
  const threads = { target: { kind: "content" }, text: "", length: { n: 144, max: 500 }, cut: null, photos: null, pages: { n: 11, images: true }, hashtags: { n: 5, max: 1 }, warning: "one-topic" } as const;
  assert.deepEqual([c.count(threads), c.over(threads), c.oneTopic(threads.hashtags)], ["11 pages · 5 / 1 hashtags · 144 / 500", ["5 / 1 hashtags"], "Only 1 of the 5 hashtags becomes a topic on Threads."]);
  assert.equal(c.count({ ...threads, pages: null, hashtags: null, photos: { n: 1, max: 4, quiet: true }, length: { n: 204, max: 300 } }), "1 image · 204 / 300");
  assert.equal(c.count({ ...threads, pages: { n: 1, images: true }, hashtags: null, length: { n: 90, max: null } }), "1 image · 90 characters");
  assert.deepEqual(c.over({ ...threads, pages: null, hashtags: null, photos: { n: 5, max: 4, quiet: false }, length: { n: 301, max: 280 } }), ["5 / 4 images", "301 / 280"]);
  assert.deepEqual(
    [c.missing(["source"]), c.missing(["year", "source"]), c.odd([4]), c.odd([4, 7])],
    ["Source missing", "Year and source missing", "Page 4 has a different shape. Instagram gives every page the orientation you choose, so it will be cropped.", "Pages 4 and 7 have a different shape. Instagram gives every page the orientation you choose, so they will be cropped."],
  );
  assert.deepEqual(
    [c.crop.button(4), c.crop.cropped([4]), c.crop.cropped([4, 7])],
    ["Crop page 4", "Page 4 is\u00a0cropped to\u00a0the first page's shape.", "Pages 4 and 7 are cropped to\u00a0the first page's shape."],
  );
  const blocked = en.approval.decision.blocked;
  assert.deepEqual(
    [blocked({ kind: "works", works: [{ n: 3, fields: ["source"] }] }), blocked({ kind: "works", works: [{ n: 3, fields: ["year", "source"] }] }), blocked({ kind: "works", works: [{ n: 1, fields: ["source"] }, { n: 3, fields: ["maker"] }] })],
    ["Image 3 is missing its source. Approve opens once it's added.", "Image 3 is missing its year and source. Approve opens once they're added.", "Images 1 and 3 are missing credit details. Approve opens once they're added."],
  );
  const work = { role: "work", n: 1, part: null } as const;
  assert.deepEqual(
    [c.alt(work, ["x", "instagram", "threads", "facebook", "bluesky"], []), c.alt({ role: "cover", n: null, part: null }, ["instagram", "threads", "facebook"], ["x", "bluesky"]), c.alt(work, ["x", "instagram"], [])],
    ["Image 1 · every platform", "Cover · not on X or Bluesky", "Image 1 · X and Instagram"],
  );
  assert.equal(en.share.checks.failed({ measure: "hashtags", value: 5, max: 1, effect: "one-topic" }), "Hashtags 5 / 1: only one becomes a topic.");
});

test("a Facebook account is called a Page wherever an account is named", () => {
  assert.deepEqual(
    [en.share.addAccount("facebook"), en.accounts.newTitle("facebook", null), en.accounts.newTitle("instagram", "en"), en.removeAccount.title("@initech", "facebook"), en.accounts.languageTaken("facebook", "@initech")],
    ["Add a Facebook Page", "Add Facebook Page", "Add Instagram (English) account", "Remove @initech · Facebook Page?", "@initech is already your Facebook Page for this language. You can add one Facebook Page per language."],
  );
});

test("share steps in English: where each post and reply goes, what each file is, which switches to set", () => {
  const s = en.share;
  assert.deepEqual(
    [s.threadHint(2, 3), s.threadHint(3, 3), s.threadHint(2, 2), s.threadHint(4, 4), s.replyHint(1), s.replyHint(3)],
    [
      "Add it under Post 1, in the same window.",
      "Add it under Post 2, then share all three at once.",
      "Add it under Post 1, then share both at once.",
      "Add it under Post 3, then share them all at once.",
      "Post it as a reply under the post.",
      "Post it as a reply under Reply 2.",
    ],
  );
  assert.deepEqual(
    [s.item({ kind: "image", n: 5 }), s.item({ kind: "page", n: 11 }), s.item({ kind: "video", n: null }), s.missingFiles([{ kind: "image", n: 3 }]), s.missingFiles([{ kind: "page", n: 2 }, { kind: "page", n: 3 }]), s.missingFiles([{ kind: "video", n: null }, { kind: "video-cover", n: null }]), s.missingFiles([{ kind: "image", n: 3 }, { kind: "video", n: null }])],
    ["Image 5", "Page 11", "Video", "Image 3 was moved or deleted.", "Pages 2 and 3 were moved or deleted.", "Video and Video cover were moved or deleted.", "Image 3 and Video were moved or deleted."],
  );
  assert.deepEqual(
    [s.checks.pageSwitches(false), s.checks.pageSwitches(true), s.checks.language("en", true), s.checks.language("en", false)],
    [
      'Turn off "AI label", "Share to story" and "Boost".',
      'Turn on "AI label", and turn off "Share to story" and "Boost".',
      "Set the language of the post and each reply to English.",
      "Set the language of the post to English.",
    ],
  );
});

test("approximate previews in English say how each network lays the files out", () => {
  const h = en.approval.card.previewHint;
  assert.deepEqual(
    [h(grid("x", 1)), h(grid("x", 3)), h(grid("bluesky", 4)), h(grid("facebook", 4)), h(grid("facebook", 5)), h(grid("facebook", 11))],
    [
      "X shows one image at about its own shape; the actual crop may differ.",
      "X shows the first image on the left and the other two stacked on the right, cropped; the actual crop may differ.",
      "Bluesky arranges four images in a 2×2 grid and crops them; the actual crop may differ.",
      "Facebook shows the first image above the other three; the actual crop may differ.",
      "Facebook shows the five images, two above three; the actual crop may differ.",
      "Facebook shows the first five images, two above three, and puts +7 on the fifth; the actual crop may differ.",
    ],
  );
});

test("moving an item to another day in both Englishes", () => {
  const [us, gb] = [en.approval.move, enGB.approval.move];
  assert.deepEqual(
    [us.to(D("2026-11-23")), us.months(D("2026-11-09"), D("2026-12-06")), us.months(D("2026-02-02"), D("2026-02-22")), us.day(D("2026-11-20"), true), us.day(D("2026-11-23"), false), us.moved(D("2026-11-23"))],
    ["Move to Mon 23", "November-December", "February", "Friday, November 20, current day", "Monday, November 23", "Moved to Monday, November 23."],
  );
  assert.deepEqual([gb.day(D("2026-11-20"), true), gb.moved(D("2026-11-23"))], ["Friday 20 November, current day", "Moved to Monday 23 November."]);
  assert.deepEqual(us.failed("decision-changed"), {
    text: "Couldn't move the item. It changed outside this window. The list is up to date now, so move it again.",
    code: "decision-changed",
  });
  assert.deepEqual(us.failed("decision-read-only").text.slice(24, 60), "Can't write to the decision file in ");
  assert.equal(us.failed("package-changed").text, "Couldn't move the item. It changed outside this window. The list is up to date now, so move it again.");
});

test("a wrong post link says why, naming the platform's site", () => {
  assert.equal(en.share.linkProblem("x", "other-site"), "This link isn't from X. You can leave it empty.");
  assert.equal(en.share.linkProblem("threads", "not-link"), "This isn't an https link. You can leave it empty.");
  assert.equal(en.share.linkProblem("facebook", "too-long"), "This link is too long. You can leave it empty.");
});
