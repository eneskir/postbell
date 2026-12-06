import { test } from "node:test";
import assert from "node:assert/strict";
import type { LocalDate } from "../core/time.ts";
import { text } from "./text.ts";

const today = "2026-11-12" as LocalDate;
const week = (start: string, offset: number) => text.approval.week(start as LocalDate, offset, today);

test("week label: this week and the next are named, later weeks give the range alone", () => {
  assert.equal(week("2026-11-09", 0), "Bu hafta · 9-15 Kasım");
  assert.equal(week("2026-11-16", 1), "Gelecek hafta · 16-22 Kasım");
  assert.equal(week("2026-11-23", 2), "23-29 Kasım");
});

test("week label: a week across two months names both; another year adds it; across two years names both", () => {
  assert.equal(week("2026-11-30", 3), "30 Kasım-6 Aralık");
  assert.equal(week("2027-01-04", 8), "4-10 Ocak 2027");
  assert.equal(week("2026-12-28", 7), "28 Aralık 2026-3 Ocak 2027");
});

test("Takvim's range shares the week label's form but always names the year", () => {
  const range = (a: string, b: string) => text.calendar.range(a as LocalDate, b as LocalDate);
  assert.equal(range("2026-11-09", "2026-11-15"), "9-15 Kasım 2026");
  assert.equal(range("2026-11-30", "2026-12-06"), "30 Kasım-6 Aralık 2026");
  assert.equal(range("2026-12-28", "2027-01-03"), "28 Aralık 2026-3 Ocak 2027");
});

test("summary: the waiting and to-be-changed parts are left out at zero", () => {
  assert.equal(text.approval.summary(28, 16, 1), "28 içerik, 16'sı onay bekliyor, 1'i değişecek.");
  assert.equal(text.approval.summary(9, 0, 3), "9 içerik, 3'ü değişecek.");
  assert.equal(text.approval.summary(7, 0, 0), "7 içerik.");
});

test("week tally and mix: in their fixed order, zeros left out, nothing at all when every count is zero", () => {
  assert.equal(text.approval.tally({ approved: 2, pending: 4, revision: 0, held: 1 }), "2 onaylı, 4 bekliyor, 1 bekletiliyor");
  assert.equal(text.approval.mix({ "public-domain": 5, own: 0, recent: 2 }), "5 kamu malı, 2 yakın dönem");
  assert.equal(text.approval.mix({ "public-domain": 0, own: 0, recent: 0 }), "");
});
