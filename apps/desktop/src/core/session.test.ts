import { test } from "node:test";
import assert from "node:assert/strict";
import { markScheduled } from "./panel-steps.ts";
import { putOff, sessionView, type Session } from "./session.ts";
import { deriveShares, fileKeyOf, type Account, type AccountId, type BrandId, type ContentId, type Network, type Share, type ShareRecord } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { at, parseDate, parseTime, weekOf, type LocalDate, type LocalMs, type TimeOfDay } from "./time.ts";

const D = (s: string) => parseDate(s) as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const on = (d: string, t: string) => at(D(d), T(t));
const B = "initech" as BrandId;
const NOW = on("2026-11-11", "10:00");

const account = (network: Network, times: Account["times"]): Account => ({ id: `initech-${network}` as AccountId, brand: B, network, handle: "@initech", language: "en", times });
const accounts = [account("x", { x: T("18:00") }), account("pinterest", { pinterest: T("09:00") }), account("bluesky", { bluesky: T("12:00") })];
const posts = [
  testContent({ id: "dog", date: "2026-11-12", platforms: ["x", "pinterest", "bluesky"] }),
  testContent({ id: "sky", date: "2026-11-13", platforms: ["x", "pinterest"] }),
  testContent({ id: "far", date: "2026-11-20", platforms: ["x"] }),
];
function shares({ records = [], now = NOW, missing = [] }: { records?: readonly ShareRecord[]; now?: LocalMs; missing?: readonly string[] } = {}): Share[] {
  const files = posts.flatMap((c) => c.files.map((f) => ({ c, key: fileKeyOf(B, c.id as ContentId, f.path) })));
  const gone = new Set(files.filter(({ c }) => missing.includes(c.id)).map(({ key }) => key));
  return deriveShares({ contents: posts, accounts, records, now, missingFiles: gone, stamps: new Map(files.map(({ key }) => [key, { size: 100 }])) });
}
const week: Session = { brand: B, days: weekOf(D("2026-11-11")), later: [] };
const nameOf = (s: Share | null) => s && `${s.content.id}/${s.platform}`;
const scheduled = (s: Share): ShareRecord => {
  const r = markScheduled(s, NOW, () => 100);
  assert.ok(r.ok);
  return r.record;
};

test("a session goes account by account, each in the order of its times, until the week is on the platforms", () => {
  const records: ShareRecord[] = [];
  const seen: string[] = [];
  for (let v = sessionView(shares(), week, NOW); v.current; v = sessionView(shares({ records }), week, NOW)) {
    seen.push(`${nameOf(v.current)} ${v.done}/${v.total}`);
    records.push(scheduled(v.current));
  }
  assert.deepEqual(seen, ["dog/pinterest 0/4", "sky/pinterest 1/4", "dog/x 2/4", "sky/x 3/4"]);
  const end = sessionView(shares({ records }), week, NOW);
  assert.deepEqual([end.waiting, end.done, end.total, end.left.map(nameOf)], [0, 4, 4, ["dog/bluesky"]]);
});

test("a post put off waits behind the others and comes back", () => {
  const first = sessionView(shares(), week, NOW).current!;
  const once = putOff(week, first.id);
  const second = sessionView(shares(), once, NOW).current!;
  assert.deepEqual([nameOf(first), nameOf(second)], ["dog/pinterest", "sky/pinterest"]);
  const all = shares().filter((s) => s.id !== first.id).reduce((w, s) => putOff(w, s.id), once);
  assert.equal(sessionView(shares(), all, NOW).current!.id, first.id);
  assert.equal(sessionView(shares(), putOff(all, first.id), NOW).current!.id === first.id, false);
});

test("a session leaves out what is past, another brand's and what is already handled, and names what it cannot schedule", () => {
  assert.equal(nameOf(sessionView(shares({ now: on("2026-11-12", "20:00") }), week, on("2026-11-12", "20:00")).current), "sky/pinterest");
  assert.equal(sessionView(shares(), { ...week, brand: "globex" as BrandId }, NOW).total, 0);
  const missing = sessionView(shares({ missing: ["sky"] }), week, NOW);
  assert.deepEqual([missing.total, missing.left.map(nameOf)], [2, ["dog/bluesky", "sky/pinterest", "sky/x"]]);
});

test("a post whose account is not in Postbell is named at the end, not brought up", () => {
  const contents = [testContent({ id: "dog", date: "2026-11-12", platforms: ["x", "instagram-post"] })];
  const stamps = new Map(contents.flatMap((c) => c.files.map((f) => [fileKeyOf(B, c.id as ContentId, f.path), { size: 100 }] as const)));
  const v = sessionView(deriveShares({ contents, accounts, records: [], now: NOW, missingFiles: new Set(), stamps }), week, NOW);
  assert.deepEqual([nameOf(v.current), v.total, v.left.map(nameOf)], ["dog/x", 1, ["dog/instagram-post"]]);
});

test("a post changed after it was scheduled comes back into the session", () => {
  const s = shares().find((x) => nameOf(x) === "dog/x")!;
  const old = { ...scheduled(s), planned: { kind: "at", at: on("2026-11-12", "17:00") } as const };
  const v = sessionView(shares({ records: [old] }), week, NOW);
  assert.deepEqual([v.done, v.total], [0, 4]);
});
