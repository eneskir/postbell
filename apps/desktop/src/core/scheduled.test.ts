import { test } from "node:test";
import assert from "node:assert/strict";
import { alarmsOf, digestsOf } from "./alarms.ts";
import { weekView } from "./calendar.ts";
import { contentsView } from "./contents.ts";
import { historyView } from "./history.ts";
import type { Content } from "./manifest.ts";
import { canSchedule, markScheduled, markShare, panelSteps } from "./panel-steps.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { deriveShares, fileKeyOf, todayGroups, type Account, type AccountId, type BrandId, type ContentId, type Network, type Share, type ShareRecord } from "./shares.ts";
import { emptyStore, parseStoreText, serializeStore } from "./store.ts";
import { testContent } from "./test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";
import { nextWaiting, rowTagOf } from "./today.ts";

const D = (s: string) => parseDate(s) as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const on = (d: string, t: string) => at(D(d), T(t));
const B = "initech" as BrandId;
const TODAY = D("2026-11-11");
const NOW = on("2026-11-11", "10:00");

const account = (network: Network, times: Account["times"]): Account => ({ id: `initech-${network}` as AccountId, brand: B, network, handle: "@initech", language: "en", times });
const accounts = [account("x", { x: T("18:00") }), account("bluesky", { bluesky: T("18:00") }), account("pinterest", {})];
const post = testContent({ id: "dog", date: "2026-11-12", platforms: ["x", "bluesky", "pinterest"] });

type Now = { readonly content?: Content; readonly records?: readonly ShareRecord[]; readonly now?: LocalMs; readonly size?: number | null; readonly accounts?: readonly Account[] };
function shares({ content = post, records = [], now = NOW, size = 100, accounts: list = accounts }: Now = {}): Share[] {
  const keys = content.files.map((f) => fileKeyOf(B, content.id as ContentId, f.path));
  return deriveShares({ contents: [content], accounts: list, records, now, missingFiles: new Set(size === null ? keys : []), stamps: new Map(size === null ? [] : keys.map((k) => [k, { size }])) });
}
const pick = (list: readonly Share[], platform: string) => list.find((s) => s.platform === platform)!;
const scheduled = (platform = "x"): ShareRecord => {
  const r = markScheduled(pick(shares(), platform), NOW, () => 100);
  assert.ok(r.ok);
  return r.record;
};
const changed = (over: Partial<Content["entries"][number]>): Content => ({ ...post, entries: post.entries.map((e) => ({ ...e, ...over }) as typeof e) });

test("a post scheduled on its platform waits there until its time, then counts as shared at that time", () => {
  const records = [scheduled()];
  const there = { kind: "at", at: on("2026-11-12", "18:00") } as const;
  assert.deepEqual(pick(shares({ records }), "x").status, { kind: "scheduled", at: NOW, there, moved: false, edited: false });
  assert.equal(pick(shares({ records, now: (there.at - 1) as LocalMs }), "x").status.kind, "scheduled");
  assert.deepEqual(pick(shares({ records, now: there.at }), "x").status, { kind: "done", at: there.at });
});

test("a day with no time counts to its end", () => {
  const records = [scheduled("pinterest")];
  assert.equal(pick(shares({ records, now: on("2026-11-12", "23:59") }), "pinterest").status.kind, "scheduled");
  assert.deepEqual(pick(shares({ records, now: on("2026-11-13", "00:00") }), "pinterest").status, { kind: "done", at: NOW });
});

test("a new time, a new day, another text or another file make the platform's copy old; a missing file does not", () => {
  const records = [scheduled()];
  const state = (n: Now) => {
    const st = pick(shares({ records, ...n }), "x").status;
    return st.kind === "scheduled" ? [st.moved, st.edited] : st.kind;
  };
  assert.deepEqual(state({}), [false, false]);
  assert.deepEqual(state({ accounts: [account("x", { x: T("19:00") })] }), [true, false]);
  assert.deepEqual(state({ content: { ...post, date: "2026-11-14" } }), [true, false]);
  assert.deepEqual(state({ content: changed({ text: "Another text." }) }), [false, true]);
  assert.deepEqual(state({ content: changed({ replies: [{ text: "A reply.", files: [] }] }) }), [false, true]);
  assert.deepEqual(state({ size: 101 }), [false, true], "the same name with other bytes");
  assert.deepEqual(state({ size: null }), [false, false]);
  assert.equal(state({ content: changed({ text: "Another text." }), now: on("2026-11-12", "18:00") }), "done", "out already");
});

test("saying the platform's copy was changed too clears the warning", () => {
  const content = { ...changed({ text: "Another text." }), date: "2026-11-14" };
  const old = pick(shares({ content, records: [scheduled()] }), "x");
  const again = markScheduled(old, NOW, () => 100);
  assert.ok(again.ok);
  const status = pick(shares({ content, records: [again.record] }), "x").status;
  assert.deepEqual(status, { kind: "scheduled", at: NOW, there: { kind: "at", at: on("2026-11-14", "18:00") }, moved: false, edited: false });
});

test("only a waiting post whose time is ahead can be scheduled, and never on Bluesky, which has no scheduler", () => {
  const can = (n: Now, platform = "x") => canSchedule(pick(shares(n), platform), n.now ?? NOW);
  assert.deepEqual([can({}), can({}, "pinterest"), can({}, "bluesky")], [true, true, false]);
  assert.equal(can({ now: on("2026-11-12", "18:00") }), false);
  assert.equal(can({ records: [scheduled()] }), false);
  const replies = [{ text: "More below.", files: [] }];
  assert.equal(can({ content: changed({ replies }) }), false);
  assert.equal(can({ size: null }), false);
  const s = pick(shares({ records: [scheduled()] }), "x");
  assert.deepEqual(markScheduled(s, NOW, () => 100), { ok: false, why: "finished" });
  assert.deepEqual(markShare(s, "skipped", NOW), { ok: false, why: "finished" });
  assert.deepEqual(markScheduled(pick(shares(), "x"), NOW, () => undefined), { ok: false, why: "file-missing" });
  assert.deepEqual([panelSteps(s).mark, panelSteps(s).skip], [{ kind: "done" }, false], "it can be undone");
});

test("a scheduled post reminds of nothing; it is finished for the day unless its copy is old", () => {
  const records = [scheduled()];
  const fresh = pick(shares({ records }), "x");
  const old = pick(shares({ records, content: changed({ text: "Another text." }) }), "x");
  for (const s of [fresh, old]) {
    assert.deepEqual(alarmsOf([s], [B], DEFAULT_SETTINGS), []);
    assert.deepEqual(digestsOf([s], [B], { ...DEFAULT_SETTINGS, morningNotice: true }), []);
  }
  const groups = (s: Share, day: LocalDate) => Object.entries(todayGroups([s], day)).flatMap(([name, list]) => (list.length ? [name] : []));
  assert.deepEqual([groups(fresh, TODAY), groups(fresh, D("2026-11-12"))], [[], ["finished"]]);
  assert.deepEqual(groups(old, TODAY), ["upcoming"], "an old copy shows today, whatever its day");
  assert.deepEqual([rowTagOf(fresh), rowTagOf(old)], [{ kind: "scheduled" }, { kind: "stale" }]);
  const day = todayGroups([old], TODAY);
  assert.equal(nextWaiting(day, "initech/other/x" as Share["id"]), old.id);
  assert.equal(weekView([fresh], B, D("2026-11-12")).finished, 1);
  assert.equal(weekView([old], B, D("2026-11-12")).finished, 0);
});

test("Contents counts scheduled posts beside the shared ones and points at the one whose copy is old", () => {
  const records = post.entries.map((e) => ({ ...scheduled("x"), share: `initech/dog/${e.platform}` as Share["id"] }));
  const one = { ...post, entries: post.entries.slice(0, 1) };
  const view = (content: Content) => contentsView(shares({ content, records }), B, TODAY, "en-US");
  const fresh = view(one).groups.done[0]!;
  assert.deepEqual([fresh.done, fresh.scheduled, fresh.next, fresh.goTo, fresh.tag], [0, 1, null, null, null]);
  const old = view({ ...one, date: "2026-11-14" }).groups.planned[0]!;
  assert.deepEqual([old.scheduled, old.tag, old.goTo?.platform], [0, { kind: "stale" }, "x"]);
});

test("History marks a post still waiting on its platform, and the store keeps it", () => {
  const records = [scheduled()];
  const row = (now: LocalMs) => historyView(records, shares({ records, now }), "done").days[0]!.rows[0]!.scheduled;
  assert.deepEqual([row(NOW), row(on("2026-11-12", "18:00"))], [true, false]);

  const store = { ...emptyStore(), records };
  const text = serializeStore(store);
  assert.deepEqual(parseStoreText(text), { kind: "ready", store });
  for (const [bad, rule] of [
    [text.replace('"version": 14', '"version": 12').replace(',\n    "aiRulesFromChat": false', ""), "additionalProperties"],
    [text.replace('"status": "done"', '"status": "skipped"'), "status"],
    [text.replace(/"scheduled": "[0-9a-f]+"/, '"scheduled": "yes"'), "pattern"],
  ] as const)
    assert.deepEqual(parseStoreText(bad), { kind: "unreadable", reason: "invalid-shape", path: "records[0].scheduled", rule });
});
