import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalView, type ApprovalView } from "./approval.ts";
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
    review === "unchecked" ? { kind: "unchecked", code: "folder-read" } : review === "changed" ? { kind: "changed", since: "approved", changes: [{ kind: "manifest" }], before: null } : { kind: review };
  return { brand, dir, content: { ...testContent({ id, date, platforms: ["x"], brand }), rights, risk: null }, manifest: "", files: [], decision, review: r };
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
  assert.deepEqual(v, { weeks: [], total: 0, tally: { approved: 0, pending: 0, revision: 0, held: 0 } });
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
  assert.equal(v.weeks[0]?.rows[0]?.file.path, "main.mp4");
});
