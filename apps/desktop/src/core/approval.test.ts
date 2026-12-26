import { test } from "node:test";
import assert from "node:assert/strict";
import { allApproved, approvalView, moveDays, movedView, nextPending, storedDay, waitingIn, type ApprovalView } from "./approval.ts";
import type { Rights } from "./manifest.ts";
import type { PackageDecision, Review, ReviewedPackage } from "./packages.ts";
import type { BrandId } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { parseDate, type LocalDate } from "./time.ts";

const D = (s: string) => parseDate(s) as LocalDate;
const P = "initech" as BrandId;
const TODAY = D("2026-11-11"); // a Wednesday

type Spec = { id: string; date: string; review?: Review["kind"]; rights?: Rights | null; brand?: BrandId; dir?: string; day?: string | null };

const pkg = ({ id, date, review = "pending", rights = "public-domain", brand = P, dir = id, day }: Spec): ReviewedPackage => {
  const decision: PackageDecision =
    day === undefined ? { kind: "none" } : { kind: "read", file: { packageId: id, history: [], skipped: [], day: day === null ? null : D(day) }, stamp: null };
  const r: Review =
    review === "unchecked" ? { kind: "unchecked", code: "folder-read" } : review === "changed" ? { kind: "changed", since: "approved", changes: [{ kind: "manifest" }], before: "{}" } : { kind: review };
  return { brand, dir, content: { ...testContent({ id, date, platforms: ["x"], brand }), rights, risk: null }, manifest: "", files: [], decision, review: r, pages: null };
};

const weeksOf = (v: ApprovalView) => v.weeks.map((w) => [w.start, w.offset, w.rows.map((r) => r.pkg.dir)]);

test("weeks start on Monday, begin with this week, and leave out a week with no package", () => {
  const v = approvalView(
    [
      pkg({ id: "sun-before", date: "2026-11-08" }),
      pkg({ id: "mon", date: "2026-11-09" }),
      pkg({ id: "sun", date: "2026-11-15" }),
      pkg({ id: "next-mon", date: "2026-11-16" }),
      pkg({ id: "in-three", date: "2026-12-01" }),
      pkg({ id: "other-brand", date: "2026-11-12", brand: "globex" as BrandId }),
    ],
    P,
    TODAY,
  );
  assert.deepEqual(weeksOf(v), [
    ["2026-11-09", 0, ["mon", "sun"]],
    ["2026-11-16", 1, ["next-mon"]],
    ["2026-11-30", 3, ["in-three"]],
  ]);
  assert.equal(v.total, 4);
});

test("no package from this week on gives no weeks", () => {
  const v = approvalView([pkg({ id: "last-week", date: "2026-11-06" })], P, TODAY);
  assert.deepEqual(v, { monday: "2026-11-09", weeks: [], total: 0, tally: { approved: 0, pending: 0, revision: 0, held: 0 } });
});

test("the tally counts the four states; a changed or unchecked package waits for the designer", () => {
  const v = approvalView(
    [
      pkg({ id: "a", date: "2026-11-16", review: "approved" }),
      pkg({ id: "b", date: "2026-11-16", review: "approved" }),
      pkg({ id: "c", date: "2026-11-17", review: "pending" }),
      pkg({ id: "d", date: "2026-11-17", review: "changed" }),
      pkg({ id: "e", date: "2026-11-18", review: "unchecked" }),
      pkg({ id: "f", date: "2026-11-18", review: "revision" }),
      pkg({ id: "g", date: "2026-11-19", review: "held" }),
      pkg({ id: "h", date: "2026-11-11", review: "approved" }),
    ],
    P,
    TODAY,
  );
  assert.deepEqual(
    v.weeks.map((w) => w.tally),
    [
      { approved: 1, pending: 0, revision: 0, held: 0 },
      { approved: 2, pending: 3, revision: 1, held: 1 },
    ],
  );
  assert.deepEqual(v.tally, { approved: 3, pending: 3, revision: 1, held: 1 }, "the summary counts every week shown");
});

test("the mix counts the three rights; a version 1 package has none and is not counted", () => {
  const v = approvalView(
    [
      pkg({ id: "a", date: "2026-11-12", rights: "public-domain" }),
      pkg({ id: "b", date: "2026-11-12", rights: "public-domain" }),
      pkg({ id: "c", date: "2026-11-13", rights: "own" }),
      pkg({ id: "d", date: "2026-11-14", rights: "recent" }),
      pkg({ id: "e", date: "2026-11-14", rights: null }),
    ],
    P,
    TODAY,
  );
  assert.deepEqual(v.weeks[0]?.mix, { "public-domain": 2, own: 1, recent: 1 });
});

test("a package sits on the designer's day when moved, else on the manifest's", () => {
  const v = approvalView(
    [
      pkg({ id: "moved-out", date: "2026-11-12", day: "2026-11-24" }),
      pkg({ id: "moved-in", date: "2026-11-05", day: "2026-11-13" }),
      pkg({ id: "not-moved", date: "2026-11-12", day: null }),
      pkg({ id: "moved-back", date: "2026-11-12", day: "2026-11-02" }),
      { ...pkg({ id: "newer", date: "2026-11-12" }), decision: { kind: "newer" } },
    ],
    P,
    TODAY,
  );
  assert.deepEqual(weeksOf(v), [
    ["2026-11-09", 0, ["newer", "not-moved", "moved-in"]],
    ["2026-11-23", 2, ["moved-out"]],
  ]);
  assert.deepEqual(
    v.weeks.flatMap((w) => w.rows.map((r) => r.day)),
    ["2026-11-12", "2026-11-12", "2026-11-13", "2026-11-24"],
  );
});

test("rows of one day go by content id, then folder: two pending version 1 packages can share an id", () => {
  const v = approvalView(
    [
      pkg({ id: "b", date: "2026-11-12", dir: "2" }),
      pkg({ id: "a", date: "2026-11-12", dir: "3", review: "pending" }),
      pkg({ id: "a", date: "2026-11-12", dir: "1", review: "pending" }),
      pkg({ id: "c", date: "2026-11-11" }),
    ],
    P,
    TODAY,
  );
  assert.deepEqual(weeksOf(v), [["2026-11-09", 0, ["c", "1", "3", "2"]]]);
});

test("a week across two months and years starts on its Monday", () => {
  const v = approvalView([pkg({ id: "new-year", date: "2027-01-01" })], P, D("2026-12-30"));
  assert.deepEqual(weeksOf(v), [["2026-12-28", 0, ["new-year"]]]);
});

test("the row's picture is the main file, as in İçerikler, even when a still is listed before it", () => {
  const video = testContent({ id: "video", date: "2026-11-12", platforms: ["tiktok"], video: true });
  const card = { ...testContent({ id: "card", platforms: ["x"] }).files[0]!, id: "card", role: "card", path: "card.png" } as const;
  const p = pkg({ id: "video", date: "2026-11-12" });
  const v = approvalView([{ ...p, content: { ...p.content, files: [card, ...video.files] } }], P, TODAY);
  assert.equal(v.weeks[0]?.rows[0]?.file?.path, "main.mp4");
});

test("a dragged row shows both weeks as they would be after the drop; a second content on a day sits beside the first", () => {
  const v = approvalView(
    [
      pkg({ id: "fri", date: "2026-11-13", review: "approved" }),
      pkg({ id: "mon", date: "2026-11-16" }),
      pkg({ id: "tue", date: "2026-11-17", rights: "recent" }),
    ],
    P,
    TODAY,
  );
  const moved = movedView(v, "fri", D("2026-11-16"));
  assert.deepEqual(weeksOf(moved), [
    ["2026-11-09", 0, []],
    ["2026-11-16", 1, ["fri", "mon", "tue"]],
  ]);
  assert.deepEqual([moved.weeks[0]?.tally, moved.weeks[0]?.mix], [{ approved: 0, pending: 0, revision: 0, held: 0 }, { "public-domain": 0, own: 0, recent: 0 }]);
  assert.deepEqual(moved.weeks[1]?.tally, { approved: 1, pending: 2, revision: 0, held: 0 });
  assert.deepEqual(moved.weeks[1]?.mix, { "public-domain": 2, own: 0, recent: 1 });
  assert.equal(moved.weeks[1]?.rows[0]?.day, "2026-11-16");
  assert.deepEqual([moved.total, moved.tally, moved.monday], [3, v.tally, v.monday]);

  const later = movedView(v, "tue", D("2026-11-25"));
  assert.deepEqual(weeksOf(later), [
    ["2026-11-09", 0, ["fri"]],
    ["2026-11-16", 1, ["mon"]],
    ["2026-11-23", 2, ["tue"]],
  ]);
  assert.deepEqual(movedView(v, "none", D("2026-11-25")), v);
});

test("the move grid holds every week the list shows, gaps too; past days and the content's own day cannot be picked", () => {
  const v = approvalView([pkg({ id: "fri", date: "2026-11-20" }), pkg({ id: "later", date: "2026-12-03" })], P, TODAY);
  assert.deepEqual(v.weeks.map((w) => w.start), ["2026-11-16", "2026-11-30"]);
  const days = moveDays(v, TODAY, D("2026-11-20"));
  assert.equal(days.length, 4 * 7);
  assert.deepEqual([days[0]?.day, days.at(-1)?.day], ["2026-11-09", "2026-12-06"]);
  assert.equal(moveDays(approvalView([pkg({ id: "thu", date: "2026-11-12" })], P, TODAY), TODAY, D("2026-11-12")).length, 7);
  assert.deepEqual(
    days.filter((d) => !d.open).map((d) => d.day),
    ["2026-11-09", "2026-11-10", "2026-11-20"],
  );
  assert.deepEqual(days.filter((d) => d.current).map((d) => d.day), ["2026-11-20"]);
  assert.equal(days.find((d) => d.day === TODAY)?.open, true);
});

test("a move back to the manifest's day stores no day; any other day is stored", () => {
  const p = pkg({ id: "a", date: "2026-11-13", day: "2026-11-16" });
  assert.equal(storedDay(p, D("2026-11-13")), null);
  assert.equal(storedDay(p, D("2026-11-17")), "2026-11-17");
});

test("the calendar's week leaves out every package not approved, on its moved day, of this brand only", () => {
  const week = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"].map(D);
  const packages = [
    pkg({ id: "approved", date: "2026-11-16", review: "approved" }),
    pkg({ id: "pending", date: "2026-11-17" }),
    pkg({ id: "revision", date: "2026-11-18", review: "revision" }),
    pkg({ id: "changed", date: "2026-11-19", review: "changed" }),
    pkg({ id: "moved-out", date: "2026-11-20", day: "2026-11-24" }),
    pkg({ id: "moved-in", date: "2026-11-25", day: "2026-11-21" }),
    pkg({ id: "other", date: "2026-11-17", brand: "globex" as BrandId }),
  ];
  assert.equal(waitingIn(packages, P, week), 4);
  assert.equal(waitingIn([], P, week), 0);
});

test("after a decision the next waiting item opens, wrapping to the top; a week approved in full folds", () => {
  const v = approvalView(
    [
      pkg({ id: "mon", date: "2026-11-09", review: "approved" }),
      pkg({ id: "tue", date: "2026-11-10" }),
      pkg({ id: "wed", date: "2026-11-11", review: "held" }),
      pkg({ id: "thu", date: "2026-11-12", review: "changed" }),
      pkg({ id: "next-mon", date: "2026-11-16", review: "approved" }),
    ],
    P,
    TODAY,
  );
  assert.equal(nextPending(v, "tue"), "thu", "held is decided; changed waits again");
  assert.equal(nextPending(v, "thu"), "tue", "past the last one it wraps");
  assert.equal(nextPending(v, "mon"), "tue");
  assert.deepEqual(v.weeks.map(allApproved), [false, true]);
});

test("a text-only package's row has no picture", () => {
  const p = pkg({ id: "news", date: "2026-11-12" });
  const v = approvalView([{ ...p, content: { ...p.content, ...testContent({ id: "news", date: "2026-11-12", platforms: ["x"], textOnly: true }) } }], P, TODAY);
  assert.equal(v.weeks[0]?.rows[0]?.file, null);
});
