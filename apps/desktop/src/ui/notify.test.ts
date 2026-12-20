import { test } from "node:test";
import assert from "node:assert/strict";
import { alarmsOf, digestsOf } from "../core/alarms.ts";
import { DEFAULT_SETTINGS } from "../core/settings.ts";
import { parseAlarmTarget } from "../core/port.ts";
import { deriveShares, type Account, type AccountId, type BrandId } from "../core/shares.ts";
import { testContent } from "../core/test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type LocalMs, type TimeOfDay } from "../core/time.ts";
import { instantOf, localNow } from "./clock.ts";
import { alarmPlan } from "./notify.ts";
import { setLanguage, text } from "./text.ts";

setLanguage("tr");

const P = "initech" as BrandId;
const day = parseDate("2026-11-12") as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;

const content = (id: string, title: string, platforms: readonly string[]) => testContent({ id, title, platforms, brand: P, date: day });

const accounts: Account[] = [
  { id: "p-x" as AccountId, brand: P, network: "x", handle: "@initech", language: "en", times: { x: T("09:00") } },
  { id: "p-tt" as AccountId, brand: P, network: "tiktok", handle: "@initech", language: "en", times: { tiktok: T("18:30") } },
];

test("notification texts match the design; local time becomes a real instant; the format is the shell's contract", () => {
  const shares = deriveShares({
    contents: [content("dog", "The dog that should not be there", ["x"]), content("mirror", "The self-portrait hidden in the mirror", ["tiktok"])],
    accounts,
    records: [],
    missingFiles: new Set(),
    now: at(day, T("08:00")),
  });
  const plan = alarmPlan(alarmsOf(shares, [P], DEFAULT_SETTINGS), digestsOf(shares, [P], DEFAULT_SETTINGS), shares, () => "Initech", (l) => l + 1);
  assert.deepEqual(
    plan.alarms.map((a) => [a.title, a.body, a.label]),
    [
      ["Saati geldi: @initech · X", "The dog that should not be there", "X"],
      ["30 dakika gecikti: @initech · X", "The dog that should not be there", "X"],
      ["Saati geldi: @initech · TikTok", "The self-portrait hidden in the mirror", "TikTok"],
      ["30 dakika gecikti: @initech · TikTok", "The self-portrait hidden in the mirror", "TikTok"],
    ],
  );
  // Must match `plan_parses_the_ui_contract` in `src-tauri/src/alarms.rs`.
  assert.deepEqual(plan.alarms[0], {
    id: "initech/dog/x#due",
    at: at(day, T("09:00")) + 1,
    title: "Saati geldi: @initech · X",
    body: "The dog that should not be there",
    brand: "Initech",
    label: "X",
    target: { brand: "initech", share: "initech/dog/x" },
  });
  // Must match `digest_opens_home_without_buttons` in `src-tauri/src/alarms.rs`.
  assert.deepEqual(plan.digests, [{ id: "digest:2026-11-12", at: at(day, T("09:00")) + 1, title: "Bugün 2 paylaşım", body: "Initech: X 09:00, TikTok 18:30." }]);
  assert.deepEqual(plan.texts, { open: "Aç", openHome: "Ana sayfayı aç", many: "{n} paylaşımın saati geldi", snooze: "15 dk ertele" });
  const hour = alarmPlan(alarmsOf(shares, [P], { notifyOnTime: true, reminderInterval: 60 }), [], shares, () => "Initech", (l) => l);
  assert.equal(hour.alarms[1]?.title, "1 saat gecikti: @initech · X");
});

test("tray texts use the shell's format", () => {
  // Must match `texts_parse_the_ui_contract` in `src-tauri/src/tray.rs`.
  assert.equal(
    JSON.stringify({ open: text.tray.labels.open, quit: text.tray.labels.quit, tooltip: text.tray.labels.tooltip, status: text.tray.status(2, { time: "14:15", format: "TikTok" }), hiddenTitle: text.tray.labels.hiddenTitle, hiddenBody: text.tray.labels.hiddenBody }),
    `{"open":"Postbell'i aç","quit":"Çık","tooltip":"Postbell","status":"2 gecikti · Sıradaki: 14:15, TikTok","hiddenTitle":"Postbell arka planda çalışıyor","hiddenBody":"Bildirimler gelmeye devam eder. Kapatmak için bildirim alanındaki Postbell simgesine sağ tıkla ve Çık'ı seç."}`,
  );
});

test("local wall-clock time converts to a real instant and back", () => {
  const local = at(day, T("14:20"));
  const instant = instantOf(local);
  const d = new Date(instant);
  assert.deepEqual([d.getHours(), d.getMinutes(), d.getDate()], [14, 20, 12]);
  assert.equal(localNow(d), local as LocalMs);
});

test("a target from the shell is validated at the boundary: invalid means Home", () => {
  assert.deepEqual(parseAlarmTarget({ brand: "initech", share: "initech/dog/x" }), { brand: "initech", share: "initech/dog/x" });
  assert.equal(parseAlarmTarget(null), null);
  assert.equal(parseAlarmTarget({ brand: "initech" }), null);
  assert.equal(parseAlarmTarget("initech"), null);
});
