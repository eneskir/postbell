import { test } from "node:test";
import assert from "node:assert/strict";
import type { Account, AccountId, BrandId, ShareId, ShareRecord } from "./shares.ts";
import { updateBrand } from "./brands.ts";
import { LANGUAGE_SETTINGS } from "./language.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { canWrite, dataFileName, emptyStore, importedStore, parseStoreText, serializeStore, STORE_VERSION, withNoRepost, withoutRecord, withRecord, type StoreFile } from "./store.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "./time.ts";

const NOW = at(parseDate("2026-11-11") as LocalDate, parseTime("14:20") as TimeOfDay);
const full: StoreFile = withRecord(
  {
    ...emptyStore(),
    brands: [{ id: "initech" as BrandId, name: "Initech", sticker: "camera", folder: "D:/content/initech" }],
    groups: [{ id: "musteriler", name: "Müşteriler", open: true, brands: ["initech" as BrandId] }],
    accounts: [
      {
        id: "initech-instagram-tr" as AccountId,
        brand: "initech" as BrandId,
        network: "instagram",
        handle: "@initech.tr",
        language: "tr",
        times: { "instagram-post": parseTime("12:00") as TimeOfDay, "instagram-reels": parseTime("09:00") as TimeOfDay },
      },
    ],
    sidebar: { collapsed: false, width: 240, openBrands: ["initech" as BrandId] },
  },
  { share: "initech/hidden-dog/x" as ShareId, status: "done", at: NOW },
);

const FILE = `{
  "version": 14,
  "brands": [
    {
      "id": "initech",
      "name": "Initech",
      "sticker": "camera",
      "folder": "D:/content/initech"
    }
  ],
  "groups": [
    {
      "id": "musteriler",
      "name": "Müşteriler",
      "open": true,
      "brands": [
        "initech"
      ]
    }
  ],
  "accounts": [
    {
      "id": "initech-instagram-tr",
      "brand": "initech",
      "network": "instagram",
      "handle": "@initech.tr",
      "language": "tr",
      "times": {
        "instagram-reels": "09:00",
        "instagram-post": "12:00"
      }
    }
  ],
  "records": [
    {
      "share": "initech/hidden-dog/x",
      "status": "done",
      "at": "2026-11-11T14:20"
    }
  ],
  "settings": {
    "notifyOnTime": true,
    "reminderInterval": 30,
    "startScreen": "home",
    "launchAtLogin": false,
    "closeToTray": true,
    "language": "system",
    "aiFilesAnywhere": false,
    "aiRulesFromChat": false,
    "morningNotice": true,
    "morningTime": "09:00"
  },
  "sidebar": {
    "collapsed": false,
    "width": 240,
    "openBrands": [
      "initech"
    ]
  },
  "backup": {},
  "lastPage": {
    "kind": "home"
  }
}
`;
// The same store as version 13 wrote it: no setting for rules agreed to in a chat.
const RULES_TEXT = ',\n    "aiRulesFromChat": false';
const V13 = FILE.replace('"version": 14', '"version": 13').replace(RULES_TEXT, "");
// The same store as version 12 wrote it: nothing of what version 13 added is in it.
const V12 = V13.replace('"version": 13', '"version": 12');
// The same store as version 11 wrote it: no morning notice settings.
const MORNING_TEXT = ',\n    "morningNotice": true,\n    "morningTime": "09:00"';
const V11 = FILE.replace(RULES_TEXT, "").replace('"version": 14', '"version": 11').replace(MORNING_TEXT, "");
// The same store as version 10 wrote it: no AI file setting.
const AI_TEXT = ',\n    "aiFilesAnywhere": false';
const V10 = V11.replace('"version": 11', '"version": 10').replace(AI_TEXT, "");
const SETTINGS_TEXT = /"settings": \{\n[^}]*\}/;
const LAST_PAGE_TEXT = /,\n {2}"lastPage": \{\n[^}]*\}/;
// The same store as version 5 wrote it: no interface language.
const V5 = V10.replace('"version": 10', '"version": 5').replace(',\n    "language": "system"', "");
// The same store as an older version wrote it: no settings or last page, and before version 3 no backup state.
const older = (v: 1 | 2 | 3, text = FILE) => {
  const t = text.replace(RULES_TEXT, "").replace('"version": 14', `"version": ${v}`).replace(SETTINGS_TEXT, '"settings": {}').replace(LAST_PAGE_TEXT, "");
  return v === 3 ? t : t.replace(',\n  "backup": {}', "");
};

test("store file: the written text matches the hand-written format and parses back to the same store", () => {
  assert.equal(serializeStore(full), FILE);
  assert.deepEqual(parseStoreText(FILE), { kind: "ready", store: full });
});

test("no file means first launch; the empty store is writable", () => {
  const s = parseStoreText(null);
  assert.deepEqual(s, { kind: "empty" });
  assert.equal(canWrite(s), true);
  assert.equal(parseStoreText(serializeStore(emptyStore())).kind, "ready");
});

test("a broken file is unreadable and not writable", () => {
  const cases: Array<[string, unknown]> = [
    ["{broken", { kind: "unreadable", reason: "invalid-json" }],
    [FILE.replace('"collapsed": false', '"collapsed": "no"'), { kind: "unreadable", reason: "invalid-shape", path: "sidebar.collapsed", rule: "type" }],
    [FILE.replace('"width": 240', '"width": 600'), { kind: "unreadable", reason: "invalid-shape", path: "sidebar.width", rule: "maximum" }],
    [FILE.replace('"width": 240', '"width": 200'), { kind: "unreadable", reason: "invalid-shape", path: "sidebar.width", rule: "minimum" }],
    [FILE.replace('      "initech"\n    ]\n  },', '      "other"\n    ]\n  },'), { kind: "unreadable", reason: "invalid-shape", path: "sidebar.openBrands[0]", rule: "brand-ref" }],
    [FILE.replace('"open": true', '"open": "yes"'), { kind: "unreadable", reason: "invalid-shape", path: "groups[0].open", rule: "type" }],
    [
      FILE.replace('"groups": [\n', '"groups": [\n    {\n      "id": "musteriler",\n      "name": "Second",\n      "open": false,\n      "brands": []\n    },\n'),
      { kind: "unreadable", reason: "invalid-shape", path: "groups[1].id", rule: "unique" },
    ],
    [
      FILE.replace('"groups": [\n', '"groups": [\n    {\n      "id": "other-group",\n      "name": "Other",\n      "open": false,\n      "brands": ["initech"]\n    },\n'),
      { kind: "unreadable", reason: "invalid-shape", path: "groups[1].brands[0]", rule: "unique" },
    ],
    [FILE.replace("2026-11-11T14:20", "2026-02-30T14:20"), { kind: "unreadable", reason: "invalid-shape", path: "records[0].at", rule: "calendar" }],
    [FILE.replace('"instagram-reels": "09:00"', '"instagram-reels": "24:00"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].times.instagram-reels", rule: "pattern" }],
    [FILE.replace('"instagram-reels": "09:00"', '"tiktok": "09:00"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].times.tiktok", rule: "network" }],
    [FILE.replace('"network": "instagram"', '"network": "instagram-reels"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].network", rule: "enum" }],
    [FILE.replace('"network": "instagram"', '"network": "threads"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].times.instagram-reels", rule: "network" }],
    [FILE.replace('"language": "tr"', '"language": "de"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].language", rule: "enum" }],
    [FILE.replace('"brand": "initech"', '"brand": "other"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].brand", rule: "brand-ref" }],
    [
      FILE.replace('"accounts": [\n', '"accounts": [\n    {"id": "initech-instagram-tr", "brand": "initech", "network": "x", "handle": "@p", "language": "en", "times": {}},\n'),
      { kind: "unreadable", reason: "invalid-shape", path: "accounts[1].id", rule: "unique" },
    ],
    [FILE.replace('        "initech"\n', '        "other"\n'), { kind: "unreadable", reason: "invalid-shape", path: "groups[0].brands[0]", rule: "brand-ref" }],
    [FILE.replace('"sticker": "camera"', '"sticker": "Camera"'), { kind: "unreadable", reason: "invalid-shape", path: "brands[0].sticker", rule: "pattern" }],
    [FILE.replace('      "sticker": "camera",\n', ""), { kind: "unreadable", reason: "invalid-shape", path: "brands[0].sticker", rule: "required" }],
    [FILE.replace('"closeToTray": true', '"closeToTray": true, "unknown": 1'), { kind: "unreadable", reason: "invalid-shape", path: "settings.unknown", rule: "additionalProperties" }],
  ];
  for (const [text, expected] of cases) {
    const s = parseStoreText(text);
    assert.deepEqual(s, expected);
    assert.equal(canWrite(s), false);
  }
});

test("an unknown (newer) version is newer-version whatever its shape, and not writable", () => {
  for (const text of [`{"version": ${STORE_VERSION + 1}}`, '{"version": 109, "brands": "new shape"}']) {
    const s = parseStoreText(text);
    assert.equal(s.kind, "newer-version");
    assert.equal(canWrite(s), false);
  }
  assert.deepEqual(parseStoreText(V10.replace('"version": 10', '"version": 0')), { kind: "unreadable", reason: "invalid-shape", path: "version", rule: "const" });
});

test("one record per share: marking again replaces the old one", () => {
  const skipped = withRecord(full, { share: "initech/hidden-dog/x" as ShareId, status: "skipped", at: NOW });
  assert.equal(skipped.records.length, 1);
  assert.equal(skipped.records[0]?.status, "skipped");
});

test("version 7: Threads, Facebook and Bluesky accounts with their times are stored and read back the same", () => {
  const added = (["threads", "facebook", "bluesky"] as const).map((n) => ({ id: `initech-${n}` as AccountId, brand: "initech" as BrandId, network: n, handle: "@initech", language: "en" as const, times: { [n]: parseTime("18:30") as TimeOfDay } }));
  const s: StoreFile = { ...full, accounts: [...full.accounts, ...added] };
  assert.deepEqual(parseStoreText(serializeStore(s)), { kind: "ready", store: s });
});

test("version 8: a Facebook Page's name is stored and read back the same, and refused in a version 7 file", () => {
  const page = { id: "initech-facebook" as AccountId, brand: "initech" as BrandId, network: "facebook" as const, handle: "@initech", language: "en" as const, times: {}, name: "Initech" };
  const s: StoreFile = { ...full, accounts: [...full.accounts, page] };
  const text = serializeStore(s);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: s });
  const found = parseStoreText(text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 7').replace(MORNING_TEXT, "").replace(AI_TEXT, ""));
  assert.deepEqual([found.kind, found.kind === "unreadable" && found.reason === "invalid-shape" ? found.rule : null], ["unreadable", "additionalProperties"]);
  const old = JSON.parse(text.replace(RULES_TEXT, "").replace(MORNING_TEXT, "").replace(AI_TEXT, "")) as { version: number; accounts: Record<string, unknown>[] };
  const { name: _, ...rest } = page;
  old.version = 7;
  old.accounts[old.accounts.length - 1] = { ...rest, email: "name@example.com", twoStep: "app", recoveryEmail: "name@example.com", note: "kept" };
  assert.deepEqual(parseStoreText(JSON.stringify(old)), { kind: "ready", store: { ...full, accounts: [...full.accounts, { ...rest, note: "kept" }] } }, "a version 7 Facebook account becomes a Page: its sign-in fields are not read");
});

test("undo removes the record; without a record the same object returns (no write)", () => {
  const id = "initech/hidden-dog/x" as ShareId;
  const marked = withRecord(full, { share: id, status: "done", at: NOW });
  const undone = withoutRecord(marked, id);
  assert.equal(undone.records.some((r) => r.share === id), false);
  assert.equal(undone.records.length, marked.records.length - 1);
  assert.equal(withoutRecord(undone, id), undone);
});

test("version 1 to 10 files read with the default settings and are written back as the current version", () => {
  for (const v of [1, 2, 3] as const) assert.deepEqual(parseStoreText(older(v)), { kind: "ready", store: full });
  assert.deepEqual(parseStoreText(V5.replace('"version": 5', '"version": 4')), { kind: "ready", store: full }, "version 4 has every field but the language");
  assert.deepEqual(parseStoreText(V5), { kind: "ready", store: full }, "version 5 has every field but the language");
  assert.deepEqual(parseStoreText(V10.replace('"version": 10', '"version": 6')), { kind: "ready", store: full }, "version 6 has every field");
  assert.deepEqual(parseStoreText(V10.replace('"version": 10', '"version": 7')), { kind: "ready", store: full }, "version 7 has every field");
  assert.deepEqual(parseStoreText(V10.replace('"version": 10', '"version": 8')), { kind: "ready", store: full }, "version 8 has every field");
  assert.deepEqual(parseStoreText(V10.replace('"version": 10', '"version": 9')), { kind: "ready", store: full }, "version 9 has every field");
  assert.deepEqual(parseStoreText(V10), { kind: "ready", store: full }, "version 10 has every field but the AI file setting, which is off");
  assert.deepEqual(full.settings, DEFAULT_SETTINGS);
  assert.equal(serializeStore(full), FILE);
});

test("version 3: the backup state is stored and read back the same, and checked", () => {
  const s: StoreFile = { ...full, backup: { last: NOW, pending: "changed-password", later: true } };
  const text = serializeStore(s);
  assert.match(text, /"backup": \{\n    "last": "2026-11-11T14:20",\n    "pending": "changed-password",\n    "later": true\n  \}/);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: s });
  const cases: Array<[string, unknown]> = [
    [text.replace('"pending": "changed-password"', '"pending": "lost"'), { kind: "unreadable", reason: "invalid-shape", path: "backup.pending", rule: "enum" }],
    [text.replace('"later": true', '"later": false'), { kind: "unreadable", reason: "invalid-shape", path: "backup.later", rule: "const" }],
    [text.replace('"last": "2026-11-11T14:20"', '"last": "2026-02-30T14:20"'), { kind: "unreadable", reason: "invalid-shape", path: "backup.last", rule: "calendar" }],
    [older(3, text).replace('"version": 3', '"version": 2'), { kind: "unreadable", reason: "invalid-shape", path: "backup", rule: "additionalProperties" }],
    [older(2).replace('"version": 2', '"version": 3'), { kind: "unreadable", reason: "invalid-shape", path: "backup", rule: "required" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

const detailed: Account = {
  ...full.accounts[0]!,
  email: "name@example.com",
  twoStep: "app",
  recoveryEmail: "recovery@example.com",
  note: "Creator account; Threads uses it",
};
const titled: ShareRecord = { share: "initech/hidden-dog/x" as ShareId, status: "done", at: NOW, title: "Hidden dog", planned: { kind: "at", at: NOW } };
const unscheduled: ShareRecord = { share: "initech/hidden-dog/tiktok" as ShareId, status: "skipped", at: NOW, title: "Hidden dog", planned: { kind: "unscheduled", date: parseDate("2026-11-10") as LocalDate } };

test("version 2: account details and the record's title and planned time are stored and read back the same", () => {
  const s: StoreFile = { ...full, accounts: [detailed], records: [titled, unscheduled] };
  const text = serializeStore(s);
  assert.match(text, /"twoStep": "app"/);
  assert.match(text, /"planned": "2026-11-11T14:20"/);
  assert.match(text, /"planned": "2026-11-10"/);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: s });
});

test("version 2 fields are refused in a version 1 file, and checked in a version 2 file", () => {
  const text = serializeStore({ ...full, accounts: [detailed], records: [titled] });
  const cases: Array<[string, unknown]> = [
    [older(1, text), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].email", rule: "additionalProperties" }],
    [text.replace('"twoStep": "app"', '"twoStep": "pigeon"'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].twoStep", rule: "enum" }],
    [text.replace('"note": "Creator account; Threads uses it"', '"note": ""'), { kind: "unreadable", reason: "invalid-shape", path: "accounts[0].note", rule: "minLength" }],
    [text.replace('"planned": "2026-11-11T14:20"', '"planned": "2026-02-30T14:20"'), { kind: "unreadable", reason: "invalid-shape", path: "records[0].planned", rule: "calendar" }],
    [text.replace('"planned": "2026-11-11T14:20"', '"planned": "tomorrow"'), { kind: "unreadable", reason: "invalid-shape", path: "records[0].planned", rule: "pattern" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("version 4: changed settings are stored and read back the same; an absent one takes its default", () => {
  const s: StoreFile = { ...full, settings: { notifyOnTime: false, reminderInterval: 120, startScreen: "last", launchAtLogin: true, closeToTray: false, language: "en-GB", aiFilesAnywhere: true, aiRulesFromChat: true, morningNotice: false, morningTime: parseTime("07:30") as TimeOfDay } };
  assert.deepEqual(parseStoreText(serializeStore(s)), { kind: "ready", store: s });
  const partial = FILE.replace(SETTINGS_TEXT, '"settings": {"reminderInterval": 60}');
  assert.deepEqual(parseStoreText(partial), { kind: "ready", store: { ...full, settings: { ...DEFAULT_SETTINGS, reminderInterval: 60 } } });
  const cases: Array<[string, unknown]> = [
    [FILE.replace('"reminderInterval": 30', '"reminderInterval": 45'), { kind: "unreadable", reason: "invalid-shape", path: "settings.reminderInterval", rule: "enum" }],
    [FILE.replace('"startScreen": "home"', '"startScreen": "calendar"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.startScreen", rule: "enum" }],
    [FILE.replace('"closeToTray": true', '"closeToTray": "yes"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.closeToTray", rule: "type" }],
    [V10.replace('"version": 10', '"version": 3').replace(LAST_PAGE_TEXT, ""), { kind: "unreadable", reason: "invalid-shape", path: "settings.notifyOnTime", rule: "additionalProperties" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("version 6: the interface language is stored and read back the same, and checked", () => {
  for (const language of LANGUAGE_SETTINGS) {
    const s: StoreFile = { ...full, settings: { ...DEFAULT_SETTINGS, language } };
    assert.deepEqual(parseStoreText(serializeStore(s)), { kind: "ready", store: s });
  }
  const cases: Array<[string, unknown]> = [
    [FILE.replace('"language": "system"', '"language": "en"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.language", rule: "enum" }],
    [FILE.replace('"language": "system"', '"language": "de-DE"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.language", rule: "enum" }],
    [V10.replace('"version": 10', '"version": 5'), { kind: "unreadable", reason: "invalid-shape", path: "settings.language", rule: "additionalProperties" }],
    [V10.replace('"version": 10', '"version": 9').replace('"language": "system"', '"language": "de"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.language", rule: "enum" }],
  ];
  for (const l of ["de", "es", "fr", "pt-BR"]) assert.equal((parseStoreText(FILE.replace('"language": "system"', `"language": "${l}"`)) as { store: StoreFile }).store.settings.language, l, `keeps ${l}`);
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("version 4: the last page is stored and read back the same, and checked", () => {
  const initech = "initech" as BrandId;
  for (const lastPage of [{ kind: "brand", brand: initech, page: "calendar" }, { kind: "brand", brand: initech, page: "approval" }, { kind: "brand-settings", brand: initech }, { kind: "history" }] as const) {
    const s: StoreFile = { ...full, lastPage };
    assert.deepEqual(parseStoreText(serializeStore(s)), { kind: "ready", store: s });
  }
  assert.deepEqual(parseStoreText(FILE.replace(LAST_PAGE_TEXT, "")), { kind: "ready", store: full }, "no last page is Ana sayfa");
  const page = (json: string) => FILE.replace(LAST_PAGE_TEXT, `,\n  "lastPage": ${json}`);
  const cases: Array<[string, unknown]> = [
    [page('{"kind": "brand", "brand": "initech"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage", rule: "kind" }],
    [page('{"kind": "home", "brand": "initech"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage", rule: "kind" }],
    [page('{"kind": "brand-settings", "brand": "initech", "page": "today"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage", rule: "kind" }],
    [page('{"kind": "brand", "brand": "other", "page": "today"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage.brand", rule: "brand-ref" }],
    [page('{"kind": "brand-new"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage.kind", rule: "enum" }],
    [page('{"kind": "brand", "brand": "initech", "page": "settings"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage.page", rule: "enum" }],
    [older(3).replace('"backup": {}', '"backup": {},\n  "lastPage": {"kind": "home"}'), { kind: "unreadable", reason: "invalid-shape", path: "lastPage", rule: "additionalProperties" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("Veriler: the file is named by the day, and an import keeps this computer's vault backup state and Run value", () => {
  assert.equal(dataFileName(parseDate("2026-11-23") as LocalDate), "postbell-veriler-2026-11-23.json");
  const here: StoreFile = { ...full, backup: { last: at(parseDate("2026-11-03") as LocalDate, parseTime("10:00") as TimeOfDay) }, settings: { ...DEFAULT_SETTINGS, launchAtLogin: true } };
  const file: StoreFile = { ...emptyStore(), settings: { ...DEFAULT_SETTINGS, reminderInterval: 60, launchAtLogin: false, language: "en-GB" }, backup: { pending: "new-account" } };
  assert.deepEqual(importedStore(here, file), { ...file, backup: here.backup, settings: { ...file.settings, launchAtLogin: true } });
  assert.equal(importedStore({ ...here, settings: { ...here.settings, language: "tr" } }, file).settings.language, "en-GB", "the file's interface language comes with it");
  assert.deepEqual(parseStoreText(serializeStore(full)), { kind: "ready", store: full }, "an exported file reads back as the same store");
});

test("version 11: the AI file setting is stored and read back the same, off by default, refused in a version 10 file, and never imported", () => {
  const on: StoreFile = { ...full, settings: { ...DEFAULT_SETTINGS, aiFilesAnywhere: true } };
  assert.equal(DEFAULT_SETTINGS.aiFilesAnywhere, false);
  assert.match(serializeStore(on), /"aiFilesAnywhere": true/);
  assert.deepEqual(parseStoreText(serializeStore(on)), { kind: "ready", store: on });
  assert.equal((parseStoreText(V10) as { store: StoreFile }).store.settings.aiFilesAnywhere, false, "an older file reads with it off");
  const cases: Array<[string, unknown]> = [
    [FILE.replace('"aiFilesAnywhere": false', '"aiFilesAnywhere": "yes"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.aiFilesAnywhere", rule: "type" }],
    [FILE.replace(RULES_TEXT, "").replace('"version": 14', '"version": 10').replace(MORNING_TEXT, ""), { kind: "unreadable", reason: "invalid-shape", path: "settings.aiFilesAnywhere", rule: "additionalProperties" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
  assert.equal(importedStore(full, on).settings.aiFilesAnywhere, false, "a file from elsewhere never turns it on");
  assert.equal(importedStore(on, full).settings.aiFilesAnywhere, true, "nor off");
  assert.equal(importedStore(null, on).settings.aiFilesAnywhere, false);
});

test("version 11: a brand an AI app made keeps its mark through a save, an import keeps it, and a brand without it is the designer's", () => {
  const ai: StoreFile = { ...full, brands: [{ ...full.brands[0]!, madeBy: "ai" }] };
  const text = serializeStore(ai);
  assert.equal(text, FILE.replace('"folder": "D:/content/initech"', '"folder": "D:/content/initech",\n      "madeBy": "ai"'));
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: ai });
  assert.equal((parseStoreText(FILE) as { store: StoreFile }).store.brands[0]?.madeBy, undefined);
  assert.equal(importedStore(full, ai).brands[0]?.madeBy, "ai", "the file's marks come with it");
  assert.equal(importedStore(ai, full).brands[0]?.madeBy, "ai", "a file cannot take away the mark a folder has here");
  const cases: Array<[string, unknown]> = [
    [text.replace('"madeBy": "ai"', '"madeBy": "designer"'), { kind: "unreadable", reason: "invalid-shape", path: "brands[0].madeBy", rule: "enum" }],
    [text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 10').replace(MORNING_TEXT, "").replace(AI_TEXT, ""), { kind: "unreadable", reason: "invalid-shape", path: "brands[0].madeBy", rule: "additionalProperties" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("an import trusts a brand's folder only when the designer set it on this computer, and choosing it again sets it", () => {
  const brand = full.brands[0]!;
  const moved: StoreFile = { ...full, brands: [{ ...brand, folder: "C:/Users/someone/private" }] };
  assert.equal(importedStore(full, moved).brands[0]?.madeBy, "ai", "another folder under a known brand");
  assert.equal(importedStore(null, full).brands[0]?.madeBy, "ai", "a new computer");
  const spelled: StoreFile = { ...full, brands: [{ ...brand, id: "other" as BrandId, folder: "d:\\content\\initech\\" }], accounts: [], records: [] };
  assert.equal(importedStore(full, spelled).brands[0]?.madeBy, undefined, "the same folder spelled another way");
  const set = updateBrand(importedStore(null, full), brand.id, { folder: brand.folder });
  assert.ok(set.ok);
  assert.deepEqual(set.store.brands[0], brand);
});

test("version 12: the morning notice is on at 09:00 in an older file, kept as set, imported, and refused in a version 11 file", () => {
  assert.deepEqual(parseStoreText(V11), { kind: "ready", store: full });
  const early: StoreFile = { ...full, settings: { ...DEFAULT_SETTINGS, morningNotice: false, morningTime: parseTime("07:30") as TimeOfDay } };
  const text = serializeStore(early);
  assert.match(text, /"morningNotice": false,\n {4}"morningTime": "07:30"/);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: early });
  assert.deepEqual(importedStore(full, early).settings, early.settings);
  const cases: Array<[string, unknown]> = [
    [FILE.replace(RULES_TEXT, "").replace('"version": 14', '"version": 11'), { kind: "unreadable", reason: "invalid-shape", path: "settings.morningNotice", rule: "additionalProperties" }],
    [text.replace('"07:30"', '"7:30"'), { kind: "unreadable", reason: "invalid-shape", path: "settings.morningTime", rule: "pattern" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("version 12: a brand's snippets are stored and read back the same, within their limits, and refused in a version 11 file", () => {
  const sign = { id: "signature", name: "İmza", text: "Initech\nMade by hand", always: true };
  const tags = { id: "tags", name: "Tags", text: "#paper", always: false };
  const withSnippets = (snippets: readonly (typeof sign)[]): StoreFile => ({ ...full, brands: [{ ...full.brands[0]!, snippets }] });
  const two = withSnippets([sign, tags]);
  const text = serializeStore(two);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: two });
  assert.equal(serializeStore(withSnippets([])), FILE, "no snippets leave nothing in the file");
  assert.deepEqual(importedStore(full, two).brands, two.brands);
  const most = Array.from({ length: 20 }, (_, i) => ({ ...tags, id: `s-${i}`, text: "x".repeat(500) }));
  assert.equal(parseStoreText(serializeStore(withSnippets(most))).kind, "ready");
  const list = "brands[0].snippets";
  const cases: Array<[string, unknown]> = [
    [text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 11').replace(MORNING_TEXT, ""), { kind: "unreadable", reason: "invalid-shape", path: list, rule: "additionalProperties" }],
    [serializeStore(withSnippets([...most, tags])), { kind: "unreadable", reason: "invalid-shape", path: list, rule: "maxItems" }],
    [serializeStore(withSnippets([{ ...tags, text: "x".repeat(501) }])), { kind: "unreadable", reason: "invalid-shape", path: `${list}[0].text`, rule: "maxLength" }],
    [serializeStore(withSnippets([{ ...tags, name: "" }])), { kind: "unreadable", reason: "invalid-shape", path: `${list}[0].name`, rule: "minLength" }],
    [serializeStore(withSnippets([sign, tags, { ...tags, text: "#other" }])), { kind: "unreadable", reason: "invalid-shape", path: `${list}[2].id`, rule: "unique" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("version 13: a brand's page look is stored and read back the same; a damaged one costs only the look", () => {
  const pageLook = { start: "poster", photo: "framed", font: "Georgia", colors: { paper: "#101010" }, logo: "postbell-logo.webp" } as const;
  const s: StoreFile = { ...full, brands: [{ ...full.brands[0]!, pageLook }] };
  const text = serializeStore(s);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: s });
  assert.deepEqual(importedStore(full, s).brands, s.brands);
  for (const [from, to] of [['"poster"', '"neon"'], ['"#101010"', '"red"'], ['"postbell-logo.webp"', '"../logo.svg"'], ['"framed"', "3"], ['"font"', '"typeface"']] as const)
    assert.deepEqual(parseStoreText(text.replace(from, to)), { kind: "ready", store: { ...full, brands: [full.brands[0]!] } }, to);
  const old = text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 12');
  assert.deepEqual(parseStoreText(old), { kind: "unreadable", reason: "invalid-shape", path: "brands[0].pageLook", rule: "additionalProperties" });
});

test("Veriler: with no readable store, an import gives the file's data with a first launch's backup state and Run value", () => {
  const file: StoreFile = { ...full, settings: { ...DEFAULT_SETTINGS, launchAtLogin: true }, backup: { pending: "new-account" } };
  const imported = importedStore(null, file);
  assert.deepEqual(imported, { ...file, brands: file.brands.map((b) => ({ ...b, madeBy: "ai" })), backup: {}, settings: { ...file.settings, launchAtLogin: false } });
  assert.deepEqual(parseStoreText(serializeStore(imported)), { kind: "ready", store: imported }, "the result is a store that can be written and read back");
});

test("version 9: a post link and the «do not share again» mark are stored and read back the same, refused in a version 8 file and checked", () => {
  const linked: ShareRecord = { ...titled, link: "https://x.com/initech/status/1", noRepost: true };
  const s: StoreFile = { ...full, records: [linked, unscheduled] };
  const text = serializeStore(s);
  assert.ok(text.includes('"link": "https://x.com/initech/status/1",' + "\n" + '      "noRepost": true'), text);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store: s });
  const cases: Array<[string, unknown]> = [
    [text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 8').replace(MORNING_TEXT, "").replace(AI_TEXT, ""), { kind: "unreadable", reason: "invalid-shape", path: "records[0].link", rule: "additionalProperties" }],
    [text.replace("https://x.com/", "https://instagram.com/"), { kind: "unreadable", reason: "invalid-shape", path: "records[0].link", rule: "link" }],
    [text.replace("https://x.com/", "http://x.com/"), { kind: "unreadable", reason: "invalid-shape", path: "records[0].link", rule: "pattern" }],
    [text.replace('"noRepost": true', '"noRepost": false'), { kind: "unreadable", reason: "invalid-shape", path: "records[0].noRepost", rule: "const" }],
    [text.replace('"status": "done"', '"status": "skipped"'), { kind: "unreadable", reason: "invalid-shape", path: "records[0].link", rule: "link" }],
    [serializeStore({ ...s, records: [{ ...unscheduled, noRepost: true }] }), { kind: "unreadable", reason: "invalid-shape", path: "records[0].noRepost", rule: "status" }],
    [text.replace("hidden-dog/x", "hidden-dog/myspace"), { kind: "unreadable", reason: "invalid-shape", path: "records[0].link", rule: "link" }],
  ];
  for (const [t, expected] of cases) assert.deepEqual(parseStoreText(t), expected);
});

test("the «do not share again» mark is set and cleared on one record only", () => {
  const s: StoreFile = { ...full, records: [titled, unscheduled] };
  const marked = withNoRepost(s, titled.share, true);
  assert.deepEqual(marked.records, [{ ...titled, noRepost: true }, unscheduled]);
  assert.deepEqual(withNoRepost(marked, titled.share, false).records, [titled, unscheduled]);
  assert.deepEqual(withNoRepost(s, "initech/none/x" as ShareId, true).records, s.records);
  assert.deepEqual(withoutRecord(marked, titled.share).records, [unscheduled], "undo takes the mark with the record");
});

test("version 13: an account's browser profile is stored and read back the same, a Page's too, and refused in a version 12 file", () => {
  const opensIn = { browser: "brave", profile: "Profile 2" } as const;
  const page = { id: "initech-facebook" as AccountId, brand: "initech" as BrandId, network: "facebook" as const, handle: "@initech.page", language: "en" as const, times: {}, name: "Initech", opensIn };
  const store = { ...full, accounts: [...full.accounts.map((a) => ({ ...a, opensIn })), page] };
  const text = serializeStore(store);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store });
  assert.deepEqual(parseStoreText(V12), { kind: "ready", store: full });
  const at = "accounts[0].opensIn";
  for (const [bad, path, rule] of [
    [text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 12'), at, "additionalProperties"],
    [text.replace('"browser": "brave"', '"browser": "netscape"'), `${at}.browser`, "enum"],
    [text.replace('"profile": "Profile 2"', '"profile": "Profile 2/.."'), `${at}.profile`, "pattern"],
  ] as const)
    assert.deepEqual(parseStoreText(bad), { kind: "unreadable", reason: "invalid-shape", path, rule });
});

test("version 14: a brand's rules are stored and read back the same, without empty parts, within their limits, and refused in a version 13 file", () => {
  const rules = {
    set: { about: "A bakery", pictures: "Real photos", sources: ["own", "web"], avoid: "Stock photos" },
    changed: { pictures: "", sources: [] },
    proposed: { change: { writing: "Short" }, why: "Three notes asked for it" },
    declined: { avoid: "" },
  } as const;
  const store: StoreFile = { ...full, brands: [{ ...full.brands[0]!, rules }] };
  const text = serializeStore(store);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store });
  assert.deepEqual(parseStoreText(V13), { kind: "ready", store: full });
  assert.equal(importedStore(full, store).brands[0]?.rules, rules, "a data file brings the rules with it");
  const empty = text.replace(/"rules": \{[^]*?\n {6}\}/, '"rules": {"set": {"about": "", "sources": []}, "proposed": {"change": {}}}');
  assert.deepEqual(parseStoreText(empty), { kind: "ready", store: full });
  const at = "brands[0].rules";
  for (const [bad, path, rule] of [
    [text.replace(RULES_TEXT, "").replace('"version": 14', '"version": 13'), at, "additionalProperties"],
    [text.replace('"A bakery"', `"${"x".repeat(601)}"`), `${at}.set.about`, "maxLength"],
    [text.replace('"web"', '"stock"'), `${at}.set.sources[1]`, "enum"],
    [text.replace('"Three notes asked for it"', '""'), `${at}.proposed.why`, "minLength"],
  ] as const)
    assert.deepEqual(parseStoreText(bad), { kind: "unreadable", reason: "invalid-shape", path, rule });
});

test("version 14: rules agreed to in a chat are saved only where the designer turned it on, which no file does", () => {
  const on: StoreFile = { ...full, settings: { ...DEFAULT_SETTINGS, aiRulesFromChat: true } };
  assert.deepEqual(parseStoreText(serializeStore(on)), { kind: "ready", store: on });
  assert.equal((parseStoreText(V13) as { store: StoreFile }).store.settings.aiRulesFromChat, false);
  assert.equal(importedStore(full, on).settings.aiRulesFromChat, false);
  assert.equal(importedStore(null, on).settings.aiRulesFromChat, false);
  assert.equal(importedStore(on, full).settings.aiRulesFromChat, true);
});
